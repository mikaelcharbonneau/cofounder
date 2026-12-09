/**
 * An in-memory stand-in for the parts of Stripe the app uses (see StripeApi in
 * src/server/billing/config.ts). It keeps objects in maps, returns them in the
 * shape of the pinned API version, and has helpers that play the customer's
 * side: paying a Checkout session, renewing or canceling a subscription.
 */
import type Stripe from "stripe";
import type { StripeApi } from "../../src/server/billing/config";

type AnyObj = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

class FakeStripeError extends Error {
  constructor(
    message: string,
    readonly type: string,
    readonly code?: string,
    readonly statusCode = 400
  ) {
    super(message);
  }
}

const now = () => Math.floor(Date.now() / 1000);
const MONTH = 30 * 24 * 3600;
const clone = <T>(v: T): T => structuredClone(v);

export class FakeStripe {
  calls: { method: string; params?: unknown; options?: unknown }[] = [];
  customers = new Map<string, AnyObj>();
  products = new Map<string, AnyObj>();
  prices = new Map<string, AnyObj>();
  sessions = new Map<string, AnyObj>();
  subscriptions = new Map<string, AnyObj>();
  invoiceMap = new Map<string, AnyObj>();
  intents = new Map<string, AnyObj>();
  methods = new Map<string, AnyObj>();
  portalConfigs = new Map<string, AnyObj>();
  /** Customers whose card is declined from now on. */
  declining = new Set<string>();
  /** Customers whose bank asks for 3-D Secure on off-session charges. */
  needsAuth = new Set<string>();
  private idempotent = new Map<string, AnyObj>();
  private seq = 0;
  /** Ids stay unique across fakes, since tests share one database. */
  private readonly tag = Math.random().toString(36).slice(2, 8);

  private id(prefix: string) {
    this.seq += 1;
    return `${prefix}_test_${this.tag}${this.seq.toString().padStart(4, "0")}`;
  }

  private log(method: string, params?: unknown, options?: unknown) {
    this.calls.push({ method, params, options });
  }

  callsTo(method: string) {
    return this.calls.filter((c) => c.method === method);
  }

  private once<T extends AnyObj>(options: { idempotencyKey?: string } | undefined, make: () => T): T {
    const key = options?.idempotencyKey;
    if (key && this.idempotent.has(key)) return clone(this.idempotent.get(key)) as T;
    const out = make();
    if (key) this.idempotent.set(key, clone(out));
    return out;
  }

  private missing(what: string, id: string): never {
    throw new FakeStripeError(`No such ${what}: '${id}'`, "StripeInvalidRequestError", "resource_missing", 404);
  }

  private get<T extends AnyObj>(map: Map<string, T>, what: string, id: string): T {
    const v = map.get(id);
    if (!v) this.missing(what, id);
    return v;
  }

  private newCard(customer: string, brand = "visa", last4 = "4242") {
    const pm = { id: this.id("pm"), object: "payment_method", type: "card", customer, card: { brand, last4 } };
    this.methods.set(pm.id, pm);
    return pm;
  }

  private list<T>(data: T[]) {
    return { object: "list", data: clone(data), has_more: false, url: "/v1/fake" };
  }

  private makeInvoice(sub: AnyObj, reason: string, lines: { amount: number; price: string }[]) {
    const amountDue = Math.max(0, lines.reduce((s, l) => s + l.amount, 0));
    const invoice = {
      id: this.id("in"),
      object: "invoice",
      number: `FAKE-${this.seq}`,
      customer: sub.customer,
      status: "paid",
      billing_reason: reason,
      amount_paid: amountDue,
      parent: { type: "subscription_details", subscription_details: { subscription: sub.id, metadata: sub.metadata } },
      lines: {
        object: "list",
        has_more: false,
        data: lines.map((l) => ({
          id: this.id("il"),
          object: "line_item",
          amount: l.amount,
          pricing: { type: "price_details", price_details: { price: l.price, product: this.prices.get(l.price)?.product } },
        })),
      },
    };
    this.invoiceMap.set(invoice.id, invoice);
    sub.latest_invoice = invoice.id;
    return invoice;
  }

  private chargeCard(customer: string, offSession: boolean) {
    if (this.declining.has(customer)) {
      throw new FakeStripeError("Your card was declined.", "StripeCardError", "card_declined", 402);
    }
    if (offSession && this.needsAuth.has(customer)) {
      throw new FakeStripeError(
        "This payment requires additional user action.",
        "StripeCardError",
        "authentication_required",
        402
      );
    }
  }

  // -------------------------------------------------------------------------
  // Customer-side helpers
  // -------------------------------------------------------------------------

  /** The customer pays a Checkout session. Returns the session. */
  pay(sessionId: string, card: { brand?: string; last4?: string } = {}) {
    const session = this.get(this.sessions, "checkout session", sessionId);
    if (session.status !== "open") throw new Error(`session ${sessionId} is ${session.status}`);
    this.chargeCard(session.customer, false);
    const pm = this.newCard(session.customer, card.brand, card.last4);
    if (session.mode === "payment") {
      const amount = session._line_items[0].price_data.unit_amount;
      const pi = {
        id: this.id("pi"),
        object: "payment_intent",
        amount,
        amount_received: amount,
        currency: "usd",
        customer: session.customer,
        payment_method: pm.id,
        status: "succeeded",
        metadata: { ...(session._payment_intent_data?.metadata ?? {}) },
      };
      this.intents.set(pi.id, pi);
      Object.assign(session, { status: "complete", payment_status: "paid", payment_intent: pi.id });
    } else {
      const priceId = session._line_items[0].price;
      const price = this.get(this.prices, "price", priceId);
      const sub: AnyObj = {
        id: this.id("sub"),
        object: "subscription",
        customer: session.customer,
        status: "active",
        cancel_at_period_end: false,
        cancel_at: null,
        default_payment_method: pm.id,
        metadata: { ...(session._subscription_data?.metadata ?? {}) },
        items: {
          object: "list",
          data: [{ id: this.id("si"), price: clone(price), current_period_end: now() + MONTH }],
        },
        latest_invoice: null,
      };
      this.subscriptions.set(sub.id, sub);
      this.makeInvoice(sub, "subscription_create", [{ amount: price.unit_amount, price: priceId }]);
      Object.assign(session, { status: "complete", payment_status: "paid", subscription: sub.id });
    }
    return clone(session);
  }

  /** A new billing period: a paid renewal invoice at the current price. */
  renew(subscriptionId: string) {
    const sub = this.get(this.subscriptions, "subscription", subscriptionId);
    const item = sub.items.data[0];
    item.current_period_end += MONTH;
    return clone(this.makeInvoice(sub, "subscription_cycle", [{ amount: item.price.unit_amount, price: item.price.id }]));
  }

  setStatus(subscriptionId: string, status: string) {
    const sub = this.get(this.subscriptions, "subscription", subscriptionId);
    sub.status = status;
  }

  /** An event for an object, as a webhook would deliver it. */
  event(type: string, object: AnyObj) {
    return { id: this.id("evt"), object: "event", type, data: { object: clone(object) } };
  }

  // -------------------------------------------------------------------------
  // The API (StripeApi)
  // -------------------------------------------------------------------------

  api(): StripeApi {
    const self = this; // eslint-disable-line @typescript-eslint/no-this-alias
    const api = {
      customers: {
        async create(params: AnyObj, options?: AnyObj) {
          self.log("customers.create", params, options);
          return self.once(options, () => {
            const c = { id: self.id("cus"), object: "customer", ...params };
            self.customers.set(c.id, c);
            return clone(c);
          });
        },
      },
      checkout: {
        sessions: {
          async create(params: AnyObj) {
            self.log("checkout.sessions.create", params);
            if (!params.customer) throw new Error("fake: sessions need a customer here");
            const s = {
              id: self.id("cs"),
              object: "checkout.session",
              url: "",
              mode: params.mode,
              status: "open",
              payment_status: "unpaid",
              customer: params.customer,
              client_reference_id: params.client_reference_id ?? null,
              metadata: params.metadata ?? {},
              subscription: null,
              payment_intent: null,
              success_url: params.success_url,
              cancel_url: params.cancel_url,
              _line_items: params.line_items,
              _payment_intent_data: params.payment_intent_data,
              _subscription_data: params.subscription_data,
            };
            s.url = `https://checkout.stripe.test/c/pay/${s.id}`;
            self.sessions.set(s.id, s);
            return clone(s);
          },
          async retrieve(id: string, params?: AnyObj) {
            self.log("checkout.sessions.retrieve", { id, ...params });
            const s = clone(self.get(self.sessions, "checkout session", id));
            if (params?.expand?.includes("payment_intent") && s.payment_intent) {
              s.payment_intent = clone(self.get(self.intents, "payment intent", s.payment_intent));
            }
            return s;
          },
          async expire(id: string) {
            self.log("checkout.sessions.expire", { id });
            const s = self.get(self.sessions, "checkout session", id);
            if (s.status !== "open") {
              throw new FakeStripeError("Only open sessions can be expired.", "StripeInvalidRequestError");
            }
            s.status = "expired";
            return clone(s);
          },
        },
      },
      subscriptions: {
        async retrieve(id: string, params?: AnyObj) {
          self.log("subscriptions.retrieve", { id, ...params });
          const sub = clone(self.get(self.subscriptions, "subscription", id));
          if (params?.expand?.includes("default_payment_method") && sub.default_payment_method) {
            sub.default_payment_method = clone(self.methods.get(sub.default_payment_method) ?? null);
          }
          return sub;
        },
        async update(id: string, params: AnyObj) {
          self.log("subscriptions.update", { id, ...params });
          const sub = self.get(self.subscriptions, "subscription", id);
          const item = sub.items.data[0];
          const next = params.items?.[0]?.price ? self.get(self.prices, "price", params.items[0].price) : item.price;
          if (params.proration_behavior === "always_invoice" && next.id !== item.price.id) {
            // Half the period is left: credit half the old price, charge half the new one.
            self.chargeCard(sub.customer, false);
            const old = item.price;
            item.price = clone(next);
            self.makeInvoice(sub, "subscription_update", [
              { amount: -Math.round(old.unit_amount / 2), price: old.id },
              { amount: Math.round(next.unit_amount / 2), price: next.id },
            ]);
          } else {
            item.price = clone(next);
          }
          if (params.metadata) sub.metadata = { ...params.metadata };
          return clone(sub);
        },
      },
      invoices: {
        async retrieve(id: string) {
          self.log("invoices.retrieve", { id });
          return clone(self.get(self.invoiceMap, "invoice", id));
        },
        async listLineItems(id: string) {
          return self.list(self.get(self.invoiceMap, "invoice", id).lines.data);
        },
      },
      paymentIntents: {
        async create(params: AnyObj, options?: AnyObj) {
          self.log("paymentIntents.create", params, options);
          return self.once(options, () => {
            self.chargeCard(params.customer, Boolean(params.off_session));
            const pi = {
              id: self.id("pi"),
              object: "payment_intent",
              amount: params.amount,
              amount_received: params.amount,
              currency: params.currency,
              customer: params.customer,
              payment_method: params.payment_method,
              status: "succeeded",
              metadata: params.metadata ?? {},
            };
            self.intents.set(pi.id, pi);
            return clone(pi);
          });
        },
        async retrieve(id: string) {
          return clone(self.get(self.intents, "payment intent", id));
        },
      },
      paymentMethods: {
        async retrieve(id: string) {
          return clone(self.get(self.methods, "payment method", id));
        },
      },
      products: {
        async retrieve(id: string) {
          return clone(self.get(self.products, "product", id));
        },
        async create(params: AnyObj) {
          self.log("products.create", params);
          if (self.products.has(params.id)) {
            throw new FakeStripeError("Product already exists.", "StripeInvalidRequestError", "resource_already_exists");
          }
          const p: AnyObj = { object: "product", ...params };
          self.products.set(p.id, p);
          return clone(p);
        },
      },
      prices: {
        async list(params: AnyObj) {
          const keys: string[] = params.lookup_keys ?? [];
          return self.list([...self.prices.values()].filter((p) => p.active && keys.includes(p.lookup_key)));
        },
        async retrieve(id: string) {
          return clone(self.get(self.prices, "price", id));
        },
        async create(params: AnyObj) {
          self.log("prices.create", params);
          if ([...self.prices.values()].some((p) => p.lookup_key === params.lookup_key)) {
            throw new FakeStripeError("A price already uses that lookup key.", "StripeInvalidRequestError");
          }
          const p = { id: self.id("price"), object: "price", active: true, ...params };
          self.prices.set(p.id, p);
          return clone(p);
        },
      },
      billingPortal: {
        configurations: {
          async list() {
            return self.list([...self.portalConfigs.values()]);
          },
          async create(params: AnyObj) {
            self.log("billingPortal.configurations.create", params);
            const c = { id: self.id("bpc"), object: "billing_portal.configuration", active: true, ...params };
            self.portalConfigs.set(c.id, c);
            return clone(c);
          },
        },
        sessions: {
          async create(params: AnyObj) {
            self.log("billingPortal.sessions.create", params);
            return { id: self.id("bps"), object: "billing_portal.session", url: "https://billing.stripe.test/p/session", ...params };
          },
        },
      },
    };
    return api as unknown as StripeApi;
  }
}

export type { Stripe };
