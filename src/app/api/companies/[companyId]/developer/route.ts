import { requireUser } from "../../../../../server/auth";
import { requireMember } from "../../../../../server/access";
import { getSql } from "../../../../../server/db";
import { route } from "../../../../../server/errors";
import { listApiKeys, listApiRequests, listConnectedApps, rateLimitPerMinute } from "../../../../../server/api/credentials";
import { mcpResource, publicOrigin, restBase } from "../../../../../server/api/origin";
import { operationCatalog } from "../../../../../server/api/operations";

type Ctx = { params: Promise<{ companyId: string }> };

/** Everything the Developer page shows: keys, connected apps, recent requests and the endpoints. */
export const GET = route(async (request: Request, ctx: Ctx) => {
  const user = await requireUser();
  const { companyId } = await ctx.params;
  const sql = getSql();
  const role = await requireMember(sql, user.id, companyId);
  const [keys, connectedApps, requests] = await Promise.all([
    listApiKeys(sql, companyId),
    listConnectedApps(sql, companyId),
    listApiRequests(sql, companyId, 50),
  ]);
  const origin = publicOrigin(request);
  return Response.json(
    {
      role,
      userId: user.id,
      endpoints: { mcp: mcpResource(origin), rest: restBase(origin) },
      rateLimitPerMinute: rateLimitPerMinute(),
      keys,
      connectedApps,
      requests,
      tools: operationCatalog(),
    },
    { headers: { "cache-control": "no-store" } }
  );
});
