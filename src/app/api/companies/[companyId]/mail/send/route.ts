import { requireUser } from "../../../../../../server/auth";
import { requireMember } from "../../../../../../server/access";
import { getSql } from "../../../../../../server/db";
import { route } from "../../../../../../server/errors";
import { sendFromMailApp, sendMailSchema } from "../../../../../../server/mail/compose";
import { loadWorkspace } from "../../../../../../server/workspace";
import { safeTimeZone } from "../../../../../../lib/time";

type Ctx = { params: Promise<{ companyId: string }> };

export const maxDuration = 60;

/** Send a new email, a reply, or a draft from the Mail app. Pressing Send is the approval. */
export const POST = route(async (request: Request, ctx: Ctx) => {
  const user = await requireUser();
  const { companyId } = await ctx.params;
  const sql = getSql();
  await requireMember(sql, user.id, companyId);
  const body = sendMailSchema.parse(await request.json());
  const result = await sendFromMailApp(sql, {
    companyId,
    userId: user.id,
    timeZone: safeTimeZone(body.timeZone),
    request: body,
  });
  return Response.json({ company: await loadWorkspace(sql, companyId), ...result });
});
