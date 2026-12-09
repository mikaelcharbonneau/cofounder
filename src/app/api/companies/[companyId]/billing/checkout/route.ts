import { requireUser } from "../../../../../../server/auth";
import { requireBillingManager, requireMember } from "../../../../../../server/access";
import { getSql } from "../../../../../../server/db";
import { ConfigError, route } from "../../../../../../server/errors";
import { loadWorkspace } from "../../../../../../server/workspace";
import { billingSummary } from "../../../../../../server/billing/accounts";
import { appUrl, billingMode, getStripe } from "../../../../../../server/billing/config";
import {
  createPlanCheckout,
  createTopUpCheckout,
  simulatedCheckout,
} from "../../../../../../server/billing/checkout";
import { checkoutRequestSchema, type CheckoutResponse } from "../../../../../../lib/billing";

type Ctx = { params: Promise<{ companyId: string }> };

/**
 * Pay for a plan or buy credit. With Stripe this returns the Checkout page to
 * send the browser to; credit is added once Stripe confirms the payment.
 */
export const POST = route(async (request: Request, ctx: Ctx) => {
  const user = await requireUser();
  const { companyId } = await ctx.params;
  const sql = getSql();
  requireBillingManager(await requireMember(sql, user.id, companyId));
  const body = checkoutRequestSchema.parse(await request.json());
  const mode = billingMode();

  if (mode === "off") throw new ConfigError("Billing isn't set up on this deployment. Add STRIPE_SECRET_KEY to turn it on.");
  if (mode === "simulated") {
    await simulatedCheckout(sql, companyId, body, user.id);
    const response: CheckoutResponse = {
      company: await loadWorkspace(sql, companyId),
      billing: await billingSummary(sql, companyId, mode),
    };
    return Response.json(response);
  }

  const stripe = getStripe();
  const ctxBase = { companyId, user, baseUrl: appUrl(request) };
  const url =
    body.kind === "plan"
      ? await createPlanCheckout(sql, stripe, { ...ctxBase, plan: body.plan })
      : await createTopUpCheckout(sql, stripe, { ...ctxBase, amountCents: body.amountCents });
  const response: CheckoutResponse = { url, billing: await billingSummary(sql, companyId, mode) };
  return Response.json(response);
});
