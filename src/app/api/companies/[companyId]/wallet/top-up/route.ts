import { z } from "zod";
import { requireUser } from "../../../../../../server/auth";
import { requireMember } from "../../../../../../server/access";
import { getSql } from "../../../../../../server/db";
import { route } from "../../../../../../server/errors";
import { loadWorkspace } from "../../../../../../server/workspace";

type Ctx = { params: Promise<{ companyId: string }> };

const bodySchema = z.object({ amountCents: z.number().int().min(100).max(50_000) }).strict();

/**
 * Add usage credit. Simulated until Stripe Checkout lands in phase 3: no card
 * is charged, so keep COFOUNDER_ALLOWED_EMAILS set on public deployments.
 */
export const POST = route(async (request: Request, ctx: Ctx) => {
  const user = await requireUser();
  const { companyId } = await ctx.params;
  const sql = getSql();
  await requireMember(sql, user.id, companyId);
  const { amountCents } = bodySchema.parse(await request.json());
  await sql.begin(async (tx) => {
    await tx`update companies set credits_cents = credits_cents + ${amountCents} where id = ${companyId}`;
    await tx`
      insert into wallet_transactions (company_id, kind, amount_cents, note, created_by)
      values (${companyId}, 'top_up_simulated', ${amountCents}, 'Top-up (simulated, no card charged)', ${user.id})
    `;
  });
  return Response.json({ company: await loadWorkspace(sql, companyId) });
});
