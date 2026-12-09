import { requireUser } from "../../../../../server/auth";
import { requireMember } from "../../../../../server/access";
import { getSql } from "../../../../../server/db";
import { route } from "../../../../../server/errors";
import { billingSummary } from "../../../../../server/billing/accounts";

type Ctx = { params: Promise<{ companyId: string }> };

/** The company's plan, its status and the saved card, for Wallet. */
export const GET = route(async (_request: Request, ctx: Ctx) => {
  const user = await requireUser();
  const { companyId } = await ctx.params;
  const sql = getSql();
  await requireMember(sql, user.id, companyId);
  return Response.json({ billing: await billingSummary(sql, companyId) }, { headers: { "cache-control": "no-store" } });
});
