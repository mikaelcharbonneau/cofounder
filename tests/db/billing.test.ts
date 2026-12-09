/**
 * Stripe billing against an in-memory Stripe (tests/helpers/fake-stripe.ts):
 * plan checkout, credit from paid invoices, top-ups, plan changes, the portal,
 * auto-recharge, webhooks, and the simulated mode used for local development.
 */
import assert from "node:assert/strict";
import { after, afterEach, before, beforeEach, describe, test } from "node:test";
import Stripe from "stripe";
import { createCompanySchema } from "../../src/lib/schemas";
import { PLANS } from "../../src/lib/plans";
import { HttpError } from "../../src/server/errors";
import { createCompany, createDemoCompany, loadWorkspace } from "../../src/server/workspace";
import { addCredit, billingBlocker, billingSummary } from "../../src/server/billing/accounts";
import { billingMode, verifyWebhook, type StripeApi } from "../../src/server/billing/config";
import {
  billingPortalUrl,
  changePlan,
  createPlanCheckout,
  createTopUpCheckout,
  simulatedCheckout,
} from "../../src/server/billing/checkout";
import { fulfillCheckoutSession } from "../../src/server/billing/fulfill";
import { AUTO_TOP_UP_DAILY_LIMIT, maybeAutoTopUp } from "../../src/server/billing/auto-top-up";
import { handleStripeEvent } from "../../src/server/billing/webhook";
import { planPrices } from "../../src/server/billing/prices";
import { createTestDatabase, createUser, type TestDatabase } from "../helpers/db";
import { FakeStripe } from "../helpers/fake-stripe";

let db: TestDatabase;
let owner: { id: string; email: string; name: string };

before(async () => {
  db = await createTestDatabase();
  owner = await createUser(db.sql, "owner@example.com", "Olive Owner");
});
after(async () => {
  await db?.drop();
});

const input = (over: Record<string, unknown> = {}) =>
  createCompanySchema.parse({
    name: `Billing Co ${Math.random().toString(36).slice(2, 8)}`,
    tagline: "Testing money.",
    domain: "",
    goalTitle: "First customer",
    goalTarget: 1,
    ...over,
  });

const BASE = "https://app.test";

async function rejectsWith(promise: Promise<unknown>, status: number, code?: string) {
  await assert.rejects(promise, (error: unknown) => {
    assert.ok(error instanceof HttpError, `expected HttpError, got ${error}`);
    assert.equal(error.status, status);
    if (code) assert.equal(error.code, code);
    return true;
  });
}

async function credits(companyId: string) {
  const [row] = await db.sql`select credits_cents from companies where id = ${companyId}`;
  return Number(row.credits_cents);
}

async function ledger(companyId: string) {
  return db.sql`
    select kind, amount_cents::float8 as amount, note, stripe_ref from wallet_transactions
    where company_id = ${companyId} order by created_at, id
  `;
}

const sessionIdOf = (url: string) => url.split("/").pop()!;

describe("simulated billing (no Stripe key, not production)", () => {
  test("is the default outside production, and off in production", () => {
    assert.equal(billingMode({ NODE_ENV: "test" }), "simulated");
    assert.equal(billingMode({ NODE_ENV: "production" }), "off");
    assert.equal(billingMode({ NODE_ENV: "production", COFOUNDER_SIMULATED_BILLING: "1" }), "simulated");
    assert.equal(billingMode({ NODE_ENV: "development", COFOUNDER_SIMULATED_BILLING: "0" }), "off");
    assert.equal(billingMode({ NODE_ENV: "production", STRIPE_SECRET_KEY: "sk_test_x" }), "stripe");
  });

  test("top-ups add credit without a card, plans switch without credit", async () => {
    const id = await createCompany(db.sql, owner, input());
    const start = await credits(id);
    assert.equal(start, PLANS.Starter.includedCreditCents);
    await simulatedCheckout(db.sql, id, { kind: "top_up", amountCents: 2500 }, owner.id);
    await simulatedCheckout(db.sql, id, { kind: "plan", plan: "Scale" }, owner.id);
    assert.equal(await credits(id), start + 2500);
    assert.equal((await loadWorkspace(db.sql, id)).plan, "Scale");
    const summary = await billingSummary(db.sql, id, "simulated");
    assert.equal(summary.active, true);
    assert.equal(summary.mode, "simulated");
    assert.equal(await billingBlocker(db.sql, id, "simulated"), null);
  });

  test("off mode blocks the agent and reports no plan", async () => {
    const id = await createCompany(db.sql, owner, input());
    assert.match((await billingBlocker(db.sql, id, "off"))!, /Billing isn't set up/);
    assert.equal((await billingSummary(db.sql, id, "off")).active, false);
  });
});

describe("Stripe billing", () => {
  let fake: FakeStripe;
  let stripe: StripeApi;
  const savedKey = process.env.STRIPE_SECRET_KEY;

  beforeEach(() => {
    process.env.STRIPE_SECRET_KEY = "sk_test_fake";
    fake = new FakeStripe();
    stripe = fake.api();
  });
  afterEach(() => {
    if (savedKey === undefined) delete process.env.STRIPE_SECRET_KEY;
    else process.env.STRIPE_SECRET_KEY = savedKey;
  });

  const ctx = (companyId: string) => ({ companyId, user: owner, baseUrl: BASE });

  /** A company on a paid plan. */
  async function subscribed(plan: "Starter" | "Scale" = "Starter") {
    const id = await createCompany(db.sql, owner, input({ plan }));
    const url = await createPlanCheckout(db.sql, stripe, { ...ctx(id), plan });
    fake.pay(sessionIdOf(url));
    await fulfillCheckoutSession(db.sql, stripe, sessionIdOf(url), id);
    return id;
  }

  test("a new company starts with no credit and no plan, and the agent asks for one", async () => {
    const id = await createCompany(db.sql, owner, input());
    assert.equal(await credits(id), 0);
    assert.equal((await ledger(id)).length, 0);
    const summary = await billingSummary(db.sql, id);
    assert.deepEqual(
      { mode: summary.mode, status: summary.status, active: summary.active, testMode: summary.testMode },
      { mode: "stripe", status: "none", active: false, testMode: true }
    );
    assert.match((await billingBlocker(db.sql, id))!, /Pick a plan in Wallet/);
  });

  test("demo companies get no free credit either", async () => {
    const id = await createDemoCompany(db.sql, owner);
    assert.equal(await credits(id), 0);
  });

  test("plan checkout: one customer, prices created once, returns to Wallet", async () => {
    const id = await createCompany(db.sql, owner, input({ name: "Rocket Shop" }));
    const url = await createPlanCheckout(db.sql, stripe, { ...ctx(id), plan: "Scale" });
    assert.match(url, /^https:\/\/checkout\.stripe\.test\//);
    const [create] = fake.callsTo("checkout.sessions.create");
    const params = create.params as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
    assert.equal(params.mode, "subscription");
    assert.equal(params.metadata.company_id, id);
    assert.equal(params.success_url, `${BASE}/os/c/rocket-shop/wallet?checkout=success&session_id={CHECKOUT_SESSION_ID}`);
    assert.equal(params.cancel_url, `${BASE}/os/c/rocket-shop/wallet?checkout=canceled`);
    const prices = await planPrices(stripe);
    assert.equal(params.line_items[0].price, prices.Scale);
    assert.equal(fake.prices.get(prices.Scale)!.unit_amount, 20_000);
    assert.equal(fake.prices.get(prices.Starter)!.unit_amount, 2_000);

    // Opening checkout again expires the first session and reuses the customer.
    const again = await createPlanCheckout(db.sql, stripe, { ...ctx(id), plan: "Scale" });
    assert.notEqual(again, url);
    assert.equal(fake.sessions.get(sessionIdOf(url))!.status, "expired");
    assert.equal(fake.customers.size, 1);
    assert.equal(fake.callsTo("prices.create").length, 2);
  });

  test("paying for a plan starts it and adds its credit once, however often it is fulfilled", async () => {
    const id = await createCompany(db.sql, owner, input({ plan: "Scale" }));
    const url = await createPlanCheckout(db.sql, stripe, { ...ctx(id), plan: "Scale" });
    const session = fake.pay(sessionIdOf(url), { brand: "mastercard", last4: "4444" });

    const first = await fulfillCheckoutSession(db.sql, stripe, session.id, id);
    assert.equal(first.creditedCents, PLANS.Scale.includedCreditCents);
    // The browser's return, the webhook and a retried webhook all land on the same payment.
    await fulfillCheckoutSession(db.sql, stripe, session.id, id);
    await handleStripeEvent(db.sql, stripe, fake.event("checkout.session.completed", session));
    const sub = fake.subscriptions.get(session.subscription)!;
    await handleStripeEvent(db.sql, stripe, fake.event("invoice.paid", { id: sub.latest_invoice }));
    await handleStripeEvent(db.sql, stripe, fake.event("customer.subscription.created", sub));

    assert.equal(await credits(id), PLANS.Scale.includedCreditCents);
    const rows = await ledger(id);
    assert.equal(rows.length, 1);
    assert.equal(rows[0].kind, "plan_credit");
    assert.equal(rows[0].stripe_ref, sub.latest_invoice);

    const summary = await billingSummary(db.sql, id);
    assert.equal(summary.status, "active");
    assert.equal(summary.active, true);
    assert.equal(summary.plan, "Scale");
    assert.deepEqual(summary.card, { brand: "mastercard", last4: "4444" });
    assert.ok(summary.currentPeriodEnd && Date.parse(summary.currentPeriodEnd) > Date.now());
    assert.equal(await billingBlocker(db.sql, id), null);

    await rejectsWith(createPlanCheckout(db.sql, stripe, { ...ctx(id), plan: "Starter" }), 409, "plan_active");
  });

  test("a plan paid in another tab is picked up instead of opening a second checkout", async () => {
    const id = await createCompany(db.sql, owner, input());
    const url = await createPlanCheckout(db.sql, stripe, { ...ctx(id), plan: "Starter" });
    fake.pay(sessionIdOf(url)); // paid, but no webhook or return yet
    await rejectsWith(createPlanCheckout(db.sql, stripe, { ...ctx(id), plan: "Starter" }), 409, "plan_active");
    assert.equal(fake.subscriptions.size, 1);
    assert.equal(await credits(id), PLANS.Starter.includedCreditCents);
  });

  test("a checkout session can only be fulfilled for its own company", async () => {
    const a = await createCompany(db.sql, owner, input());
    const b = await createCompany(db.sql, owner, input());
    const url = await createPlanCheckout(db.sql, stripe, { ...ctx(a), plan: "Starter" });
    fake.pay(sessionIdOf(url));
    await rejectsWith(fulfillCheckoutSession(db.sql, stripe, sessionIdOf(url), b), 404);
    assert.equal(await credits(b), 0);
  });

  test("top-ups need a plan, then add exactly what was paid", async () => {
    const noPlan = await createCompany(db.sql, owner, input());
    await rejectsWith(createTopUpCheckout(db.sql, stripe, { ...ctx(noPlan), amountCents: 5000 }), 409, "no_plan");

    const id = await subscribed();
    const url = await createTopUpCheckout(db.sql, stripe, { ...ctx(id), amountCents: 5000 });
    const create = fake.callsTo("checkout.sessions.create").at(-1)!.params as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
    assert.equal(create.mode, "payment");
    assert.equal(create.payment_intent_data.setup_future_usage, "off_session");
    assert.equal(create.line_items[0].price_data.unit_amount, 5000);

    const session = fake.pay(sessionIdOf(url));
    await handleStripeEvent(db.sql, stripe, fake.event("payment_intent.succeeded", { id: session.payment_intent }));
    await handleStripeEvent(db.sql, stripe, fake.event("checkout.session.completed", session));
    const back = await fulfillCheckoutSession(db.sql, stripe, session.id, id);
    assert.equal(back.creditedCents, 0, "already credited by the webhook");
    assert.equal(await credits(id), PLANS.Starter.includedCreditCents + 5000);
    const topUps = (await ledger(id)).filter((r) => r.kind === "top_up");
    assert.equal(topUps.length, 1);
    assert.equal(topUps[0].amount, 5000);
  });

  test("an unpaid checkout adds nothing", async () => {
    const id = await subscribed();
    const url = await createTopUpCheckout(db.sql, stripe, { ...ctx(id), amountCents: 2500 });
    const out = await fulfillCheckoutSession(db.sql, stripe, sessionIdOf(url), id);
    assert.equal(out.creditedCents, 0);
    assert.equal(await credits(id), PLANS.Starter.includedCreditCents);
  });

  test("upgrading charges the prorated difference now and adds prorated credit", async () => {
    const id = await subscribed("Starter");
    await changePlan(db.sql, stripe, id, "Scale");
    // Fake proration: half a month left, so -$10 Starter + $100 Scale = $90 paid, 60% of it as credit.
    const expected = PLANS.Starter.includedCreditCents + (-1000 * 0.6 + 10_000 * 0.6);
    assert.equal(await credits(id), expected);
    assert.equal((await loadWorkspace(db.sql, id)).plan, "Scale");
    const update = fake.callsTo("subscriptions.update").at(-1)!.params as Record<string, unknown>;
    assert.equal(update.proration_behavior, "always_invoice");
    assert.equal(update.payment_behavior, "error_if_incomplete");
    assert.match((await ledger(id)).at(-1)!.note, /upgrade credit/);
  });

  test("downgrading takes effect at renewal with no new credit", async () => {
    const id = await subscribed("Scale");
    await changePlan(db.sql, stripe, id, "Starter");
    assert.equal(await credits(id), PLANS.Scale.includedCreditCents);
    assert.equal((await loadWorkspace(db.sql, id)).plan, "Starter");
    const update = fake.callsTo("subscriptions.update").at(-1)!.params as Record<string, unknown>;
    assert.equal(update.proration_behavior, "none");

    // The next renewal is billed (and credited) at Starter terms.
    const sub = [...fake.subscriptions.values()].find((s) => s.metadata.company_id === id)!;
    const invoice = fake.renew(sub.id);
    await handleStripeEvent(db.sql, stripe, fake.event("invoice.paid", invoice));
    await handleStripeEvent(db.sql, stripe, fake.event("invoice.paid", invoice));
    assert.equal(await credits(id), PLANS.Scale.includedCreditCents + PLANS.Starter.includedCreditCents);
  });

  test("a declined upgrade leaves the plan as it was", async () => {
    const id = await subscribed("Starter");
    const account = (await db.sql`select stripe_customer_id from billing_accounts where company_id = ${id}`)[0];
    fake.declining.add(String(account.stripe_customer_id));
    await rejectsWith(changePlan(db.sql, stripe, id, "Scale"), 402, "payment_failed");
    assert.equal((await loadWorkspace(db.sql, id)).plan, "Starter");
    assert.equal(await credits(id), PLANS.Starter.includedCreditCents);
  });

  test("changing plan needs an active plan", async () => {
    const id = await createCompany(db.sql, owner, input());
    await rejectsWith(changePlan(db.sql, stripe, id, "Scale"), 409, "no_plan");
  });

  test("cancellation and failed payments stop the agent; old subscription events don't override a new plan", async () => {
    const id = await subscribed();
    const sub = [...fake.subscriptions.values()].find((s) => s.metadata.company_id === id)!;

    fake.setStatus(sub.id, "past_due");
    await handleStripeEvent(db.sql, stripe, fake.event("customer.subscription.updated", sub));
    assert.equal(await billingBlocker(db.sql, id), null, "past due keeps working while Stripe retries");

    fake.setStatus(sub.id, "unpaid");
    await handleStripeEvent(db.sql, stripe, fake.event("customer.subscription.updated", sub));
    assert.match((await billingBlocker(db.sql, id))!, /didn't go through/);

    fake.setStatus(sub.id, "canceled");
    await handleStripeEvent(db.sql, stripe, fake.event("customer.subscription.deleted", sub));
    assert.match((await billingBlocker(db.sql, id))!, /plan has ended/);
    assert.equal((await billingSummary(db.sql, id)).active, false);

    // Subscribe again; a late event about the old subscription changes nothing.
    const url = await createPlanCheckout(db.sql, stripe, { ...ctx(id), plan: "Starter" });
    fake.pay(sessionIdOf(url));
    await fulfillCheckoutSession(db.sql, stripe, sessionIdOf(url), id);
    await handleStripeEvent(db.sql, stripe, fake.event("customer.subscription.deleted", sub));
    assert.equal((await billingSummary(db.sql, id)).status, "active");
  });

  test("the billing portal uses this app's settings, created once", async () => {
    const noPlan = await createCompany(db.sql, owner, input());
    await rejectsWith(billingPortalUrl(db.sql, stripe, noPlan, BASE), 409, "no_plan");
    const id = await subscribed();
    const url = await billingPortalUrl(db.sql, stripe, id, BASE);
    await billingPortalUrl(db.sql, stripe, id, BASE);
    assert.match(url, /^https:\/\/billing\.stripe\.test\//);
    assert.equal(fake.callsTo("billingPortal.configurations.create").length, 1);
    const params = fake.callsTo("billingPortal.sessions.create")[0].params as Record<string, string>;
    assert.match(params.return_url, /^https:\/\/app\.test\/os\/c\/[a-z0-9-]+\/wallet$/);
  });

  describe("auto-recharge", () => {
    async function lowOnCredit(rule = { enabled: true, thresholdCents: 500, amountCents: 2500 }) {
      const id = await subscribed();
      await db.sql`update companies set credits_cents = 100, auto_top_up = ${db.sql.json(rule)} where id = ${id}`;
      return id;
    }

    test("charges the saved card once when credit drops below the threshold", async () => {
      const id = await lowOnCredit();
      const out = await maybeAutoTopUp(db.sql, stripe, id);
      assert.equal(out.status, "charged");
      assert.equal(await credits(id), 2600);
      const pi = fake.callsTo("paymentIntents.create")[0];
      assert.equal((pi.params as Record<string, unknown>).off_session, true);
      assert.ok((pi.options as { idempotencyKey?: string }).idempotencyKey?.startsWith(`cofounder-auto-top-up-${id}-`));
      // Above the threshold now: nothing more.
      assert.equal((await maybeAutoTopUp(db.sql, stripe, id)).status, "skipped");
      // The webhook for the same payment doesn't add it twice.
      await handleStripeEvent(db.sql, stripe, fake.event("payment_intent.succeeded", { id: (out as { paymentIntentId: string }).paymentIntentId }));
      assert.equal(await credits(id), 2600);
      assert.equal((await ledger(id)).filter((r) => r.kind === "auto_top_up").length, 1);
    });

    test("stays off when the rule is off, there's no plan, or the daily limit is reached", async () => {
      const off = await lowOnCredit({ enabled: false, thresholdCents: 500, amountCents: 2500 });
      assert.deepEqual(await maybeAutoTopUp(db.sql, stripe, off), { status: "skipped", reason: "off" });

      const noPlan = await createCompany(db.sql, owner, input());
      await db.sql`update companies set auto_top_up = ${db.sql.json({ enabled: true, thresholdCents: 500, amountCents: 2500 })} where id = ${noPlan}`;
      assert.deepEqual(await maybeAutoTopUp(db.sql, stripe, noPlan), { status: "skipped", reason: "no active plan" });

      const busy = await lowOnCredit();
      for (let i = 0; i < AUTO_TOP_UP_DAILY_LIMIT; i++) {
        await db.sql`insert into wallet_transactions (company_id, kind, amount_cents) values (${busy}, 'auto_top_up', 1)`;
      }
      assert.deepEqual(await maybeAutoTopUp(db.sql, stripe, busy), { status: "skipped", reason: "daily limit reached" });
      assert.equal(fake.callsTo("paymentIntents.create").length, 0);
    });

    test("only one attempt runs at a time", async () => {
      const id = await lowOnCredit();
      await db.sql`update billing_accounts set auto_top_up_started_at = now() where company_id = ${id}`;
      assert.deepEqual(await maybeAutoTopUp(db.sql, stripe, id), { status: "skipped", reason: "already in progress" });
    });

    test("a decline pauses it until a payment goes through", async () => {
      const id = await lowOnCredit();
      const [account] = await db.sql`select stripe_customer_id from billing_accounts where company_id = ${id}`;
      fake.declining.add(String(account.stripe_customer_id));
      const out = await maybeAutoTopUp(db.sql, stripe, id);
      assert.deepEqual(out, { status: "failed", error: "Your card was declined." });
      assert.equal((await billingSummary(db.sql, id)).autoTopUpError, "Your card was declined.");
      fake.declining.delete(String(account.stripe_customer_id));
      assert.deepEqual(await maybeAutoTopUp(db.sql, stripe, id), { status: "skipped", reason: "paused after a failed charge" });

      // A manual top-up with a working card clears the pause.
      const url = await createTopUpCheckout(db.sql, stripe, { ...ctx(id), amountCents: 1000 });
      fake.pay(sessionIdOf(url));
      await fulfillCheckoutSession(db.sql, stripe, sessionIdOf(url), id);
      assert.equal((await billingSummary(db.sql, id)).autoTopUpError, null);
      await db.sql`update companies set credits_cents = 100 where id = ${id}`;
      await db.sql`update billing_accounts set auto_top_up_started_at = null where company_id = ${id}`;
      assert.equal((await maybeAutoTopUp(db.sql, stripe, id)).status, "charged");
    });

    test("a bank that asks for confirmation pauses it with a clear reason", async () => {
      const id = await lowOnCredit();
      const [account] = await db.sql`select stripe_customer_id from billing_accounts where company_id = ${id}`;
      fake.needsAuth.add(String(account.stripe_customer_id));
      const out = await maybeAutoTopUp(db.sql, stripe, id);
      assert.equal(out.status, "failed");
      assert.match((await billingSummary(db.sql, id)).autoTopUpError!, /bank asked for confirmation/);
    });
  });

  describe("webhooks", () => {
    test("verify Stripe's signature", async () => {
      const secret = "whsec_test_secret";
      const payload = JSON.stringify({ id: "evt_1", object: "event", type: "invoice.paid", data: { object: { id: "in_1" } } });
      const header = await Stripe.webhooks.generateTestHeaderStringAsync({ payload, secret });
      const event = await verifyWebhook(payload, header, secret);
      assert.equal(event.type, "invoice.paid");
      await assert.rejects(verifyWebhook(payload.replace("in_1", "in_2"), header, secret));
      await assert.rejects(verifyWebhook(payload, header, "whsec_other"));
      await assert.rejects(verifyWebhook(payload, null, secret));
    });

    test("ignore other event types and objects that belong to no company here", async () => {
      assert.equal(await handleStripeEvent(db.sql, stripe, fake.event("customer.created", { id: "cus_x" })), "ignored");
      // A session from some other app on the same Stripe account.
      const other = await stripe.checkout.sessions.create({ mode: "payment", customer: "cus_other", success_url: "x" });
      assert.equal(await handleStripeEvent(db.sql, stripe, fake.event("checkout.session.completed", other)), "ignored");
    });
  });

  test("a saved Link wallet (no card digits) still counts as the auto-recharge method", async () => {
    const id = await subscribed();
    await db.sql`
      update billing_accounts set payment_method_id = 'pm_link', card_brand = 'link', card_last4 = null
      where company_id = ${id}
    `;
    assert.deepEqual((await billingSummary(db.sql, id)).card, { brand: "link", last4: "" });
  });

  test("credit ledger refs are unique: the same payment can't be credited twice", async () => {
    const id = await createCompany(db.sql, owner, input());
    const first = await addCredit(db.sql, { companyId: id, cents: 100, kind: "top_up", note: "x", stripeRef: "pi_dup" });
    const second = await addCredit(db.sql, { companyId: id, cents: 100, kind: "top_up", note: "x", stripeRef: "pi_dup" });
    assert.deepEqual([first, second], [true, false]);
    assert.equal(await credits(id), 100);
  });
});

describe("row-level security for billing", () => {
  test("members can read their billing account but not write it, nor set the plan", async () => {
    const id = await createCompany(db.sql, owner, input());
    await db.sql`insert into billing_accounts (company_id, stripe_customer_id) values (${id}, 'cus_rls')`;
    const stranger = await createUser(db.sql);
    const result = await db.sql
      .begin(async (tx) => {
        await tx.unsafe("set local role authenticated");
        const claims = async (sub: string) =>
          tx`select set_config('request.jwt.claims', ${JSON.stringify({ sub, role: "authenticated" })}, true)`;
        await claims(owner.id);
        const own = (await tx`select stripe_customer_id from billing_accounts where company_id = ${id}`).length;
        // No write policy: row-level security hides the row from updates.
        const write = (
          await tx`update billing_accounts set subscription_status = 'active' where company_id = ${id} returning 1`
        ).length;
        let plan = "ok";
        try {
          await tx.savepoint((sp) => sp`update companies set plan = 'Scale' where id = ${id}`);
        } catch (error) {
          plan = (error as { code?: string }).code ?? "error";
        }
        await claims(stranger.id);
        const other = (await tx`select 1 from billing_accounts where company_id = ${id}`).length;
        throw { rollback: { own, write, plan, other } };
      })
      .catch((e: { rollback?: unknown }) => {
        if (!e.rollback) throw e;
        return e.rollback;
      });
    assert.deepEqual(result, { own: 1, write: 0, plan: "42501", other: 0 });
  });
});
