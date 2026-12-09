import { requireUser } from "../../../../../../server/auth";
import { requireBillingManager, requireMember } from "../../../../../../server/access";
import { getSql } from "../../../../../../server/db";
import { HttpError, route } from "../../../../../../server/errors";
import { appUrl, billingMode, getStripe } from "../../../../../../server/billing/config";
import { billingPortalUrl } from "../../../../../../server/billing/checkout";

type Ctx = { params: Promise<{ companyId: string }> };

/** A Stripe billing portal link: update the card, download invoices, cancel the plan. */
export const POST = route(async (request: Request, ctx: Ctx) => {
  const user = await requireUser();
  const { companyId } = await ctx.params;
  const sql = getSql();
  requireBillingManager(await requireMember(sql, user.id, companyId));
  if (billingMode() !== "stripe") {
    throw new HttpError(409, "Billing management needs Stripe, which isn't set up on this deployment.", "not_configured");
  }
  return Response.json({ url: await billingPortalUrl(sql, getStripe(), companyId, appUrl(request)) });
});
