import { z } from "zod";
import { requireUser } from "../../../../../server/auth";
import { requireMember } from "../../../../../server/access";
import { getSql } from "../../../../../server/db";
import { route } from "../../../../../server/errors";
import { createApiKey } from "../../../../../server/api/credentials";

type Ctx = { params: Promise<{ companyId: string }> };

const bodySchema = z
  .object({
    name: z.string().trim().min(1).max(80),
    access: z.enum(["read", "write"]),
    timeZone: z.string().max(64).optional(),
    /** Days until the key stops working; null or missing means it never expires. */
    expiresInDays: z.number().int().min(1).max(3650).nullable().optional(),
  })
  .strict();

/**
 * Create an API key for this company. The secret is in this response only:
 * the server keeps a hash.
 */
export const POST = route(async (request: Request, ctx: Ctx) => {
  const user = await requireUser();
  const { companyId } = await ctx.params;
  const sql = getSql();
  await requireMember(sql, user.id, companyId);
  const body = bodySchema.parse(await request.json());
  const { key, secret } = await createApiKey(sql, {
    companyId,
    userId: user.id,
    name: body.name,
    scopes: body.access === "write" ? ["read", "write"] : ["read"],
    timeZone: body.timeZone,
    expiresAt: body.expiresInDays ? new Date(Date.now() + body.expiresInDays * 86_400_000) : null,
  });
  return Response.json({ key, secret }, { status: 201, headers: { "cache-control": "no-store" } });
});
