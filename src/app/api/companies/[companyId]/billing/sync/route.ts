import { requireUser } from "../../../../../../server/auth";
import { requireMember } from "../../../../../../server/access";
import { getSql } from "../../../../../../server/db";
import { route } from "../../../../../../server/errors";
import { loadWorkspace } from "../../../../../../server/workspace";
import { billingSummary } from "../../../../../../server/billing/accounts";
import { billingMode, getStripe } from "../../../../../../server/billing/config";
import { fulfillCheckoutSession } from "../../../../../../server/billing/fulfill";
import { syncCheckoutRequestSchema } from "../../../../../../lib/billing";

type Ctx = { params: Promise<{ companyId: string }> };

/**
 * Called by the browser on its way back from Checkout, so the plan and credit
 * show up without waiting for the webhook. Safe to repeat: each payment is
 * credited once.
 */
export const POST = route(async (request: Request, ctx: Ctx) => {
  const user = await requireUser();
  const { companyId } = await ctx.params;
  const sql = getSql();
  await requireMember(sql, user.id, companyId);
  const { sessionId } = syncCheckoutRequestSchema.parse(await request.json());
  const mode = billingMode();
  if (mode === "stripe") await fulfillCheckoutSession(sql, getStripe(), sessionId, companyId);
  return Response.json({
    company: await loadWorkspace(sql, companyId),
    billing: await billingSummary(sql, companyId, mode),
  });
});
