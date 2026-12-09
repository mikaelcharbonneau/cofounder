import { requireUser } from "../../../../../../server/auth";
import { requireBillingManager, requireMember } from "../../../../../../server/access";
import { getSql } from "../../../../../../server/db";
import { ConfigError, route } from "../../../../../../server/errors";
import { loadWorkspace } from "../../../../../../server/workspace";
import { billingSummary } from "../../../../../../server/billing/accounts";
import { billingMode, getStripe } from "../../../../../../server/billing/config";
import { changePlan, simulatedChangePlan } from "../../../../../../server/billing/checkout";
import { changePlanRequestSchema } from "../../../../../../lib/billing";

type Ctx = { params: Promise<{ companyId: string }> };

/** Switch between Starter and Scale on an active plan. */
export const POST = route(async (request: Request, ctx: Ctx) => {
  const user = await requireUser();
  const { companyId } = await ctx.params;
  const sql = getSql();
  requireBillingManager(await requireMember(sql, user.id, companyId));
  const { plan } = changePlanRequestSchema.parse(await request.json());
  const mode = billingMode();
  if (mode === "off") throw new ConfigError("Billing isn't set up on this deployment. Add STRIPE_SECRET_KEY to turn it on.");
  if (mode === "simulated") await simulatedChangePlan(sql, companyId, plan);
  else await changePlan(sql, getStripe(), companyId, plan);
  return Response.json({
    company: await loadWorkspace(sql, companyId),
    billing: await billingSummary(sql, companyId, mode),
  });
});
