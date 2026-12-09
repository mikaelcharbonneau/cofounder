import { requireUser } from "../../../../../../server/auth";
import { requireMember } from "../../../../../../server/access";
import { getSql } from "../../../../../../server/db";
import { route } from "../../../../../../server/errors";
import { revokeApiKey } from "../../../../../../server/api/credentials";

type Ctx = { params: Promise<{ companyId: string; keyId: string }> };

/** Revoke an API key. It stops working on the next request. */
export const DELETE = route(async (_request: Request, ctx: Ctx) => {
  const user = await requireUser();
  const { companyId, keyId } = await ctx.params;
  const sql = getSql();
  const role = await requireMember(sql, user.id, companyId);
  await revokeApiKey(sql, { companyId, keyId, actor: { id: user.id, role } });
  return Response.json({ ok: true });
});
