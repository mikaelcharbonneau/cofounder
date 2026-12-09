import { z } from "zod";
import { requireUser } from "../../../../../../server/auth";
import { requireMember } from "../../../../../../server/access";
import { getSql } from "../../../../../../server/db";
import { route } from "../../../../../../server/errors";
import { resolveApproval } from "../../../../../../server/approvals";
import { loadWorkspace } from "../../../../../../server/workspace";
import { safeTimeZone } from "../../../../../../lib/time";

type Ctx = { params: Promise<{ companyId: string; approvalId: string }> };

const bodySchema = z.object({ approve: z.boolean(), timeZone: z.string().max(64).optional() }).strict();

/** Approve or decline a step the agent prepared. */
export const POST = route(async (request: Request, ctx: Ctx) => {
  const user = await requireUser();
  const { companyId, approvalId } = await ctx.params;
  const sql = getSql();
  await requireMember(sql, user.id, companyId);
  const body = bodySchema.parse(await request.json());
  await resolveApproval(sql, {
    companyId,
    approvalId,
    approve: body.approve,
    userId: user.id,
    timeZone: safeTimeZone(body.timeZone),
  });
  return Response.json({ company: await loadWorkspace(sql, companyId) });
});
