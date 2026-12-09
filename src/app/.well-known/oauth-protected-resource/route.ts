import { connection } from "next/server";
import { publicOrigin } from "../../../server/api/origin";
import { CORS_HEADERS, oauthRoute, preflight } from "../../../server/oauth/http";
import { protectedResourceMetadata } from "../../../server/oauth/metadata";

/** RFC 9728 metadata for the whole origin (resource = origin). The MCP server's own document is at ./mcp. */
export const GET = oauthRoute(async (request: Request) => {
  await connection();
  const origin = publicOrigin(request);
  return Response.json(protectedResourceMetadata(origin, origin), {
    headers: { ...CORS_HEADERS, "Cache-Control": "public, max-age=300" },
  });
});

export async function OPTIONS() {
  return preflight();
}
