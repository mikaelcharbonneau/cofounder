import { requireUser } from "../../../../server/auth";
import { requireMember } from "../../../../server/access";
import { getSql } from "../../../../server/db";
import { route } from "../../../../server/errors";
import { applyWorkspacePatch, loadWorkspace } from "../../../../server/workspace";
import { workspacePatchSchema } from "../../../../lib/schemas";

type Ctx = { params: Promise<{ companyId: string }> };

export const GET = route(async (_request: Request, ctx: Ctx) => {
  const user = await requireUser();
  const { companyId } = await ctx.params;
  const sql = getSql();
  await requireMember(sql, user.id, companyId);
  return Response.json({ company: await loadWorkspace(sql, companyId) }, { headers: { "cache-control": "no-store" } });
});

/** Save a member's edits: changed company fields and changed or removed records. */
export const PATCH = route(async (request: Request, ctx: Ctx) => {
  const user = await requireUser();
  const { companyId } = await ctx.params;
  const sql = getSql();
  await requireMember(sql, user.id, companyId);
  const patch = workspacePatchSchema.parse(await request.json());
  await applyWorkspacePatch(sql, companyId, patch);
  return Response.json({ ok: true });
});
