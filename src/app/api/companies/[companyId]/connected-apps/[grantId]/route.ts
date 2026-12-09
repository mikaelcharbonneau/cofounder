import { requireUser } from "../../../../../../server/auth";
import { requireMember } from "../../../../../../server/access";
import { getSql } from "../../../../../../server/db";
import { route } from "../../../../../../server/errors";
import { revokeConnectedApp } from "../../../../../../server/api/credentials";

type Ctx = { params: Promise<{ companyId: string; grantId: string }> };

/** Disconnect an app that signed in with OAuth (Claude.ai, ChatGPT…): its tokens stop working at once. */
export const DELETE = route(async (_request: Request, ctx: Ctx) => {
  const user = await requireUser();
  const { companyId, grantId } = await ctx.params;
  const sql = getSql();
  const role = await requireMember(sql, user.id, companyId);
  await revokeConnectedApp(sql, { companyId, grantId, actor: { id: user.id, role } });
  return Response.json({ ok: true });
});
