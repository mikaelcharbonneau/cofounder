import { connection } from "next/server";
import { mcpResource, publicOrigin } from "../../../../server/api/origin";
import { CORS_HEADERS, oauthRoute, preflight } from "../../../../server/oauth/http";
import { protectedResourceMetadata } from "../../../../server/oauth/metadata";

/** RFC 9728 metadata for the MCP server (resource = origin/mcp), named in its WWW-Authenticate challenge. */
export const GET = oauthRoute(async (request: Request) => {
  await connection();
  const origin = publicOrigin(request);
  return Response.json(protectedResourceMetadata(origin, mcpResource(origin)), {
    headers: { ...CORS_HEADERS, "Cache-Control": "public, max-age=300" },
  });
});

export async function OPTIONS() {
  return preflight();
}
