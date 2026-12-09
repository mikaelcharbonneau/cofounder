import { connection } from "next/server";
import { publicOrigin } from "../../../server/api/origin";
import { CORS_HEADERS, oauthRoute, preflight } from "../../../server/oauth/http";
import { authorizationServerMetadata } from "../../../server/oauth/metadata";

/**
 * The same document as /.well-known/oauth-authorization-server, for MCP
 * clients that try OpenID Connect discovery first. There is no ID token.
 */
export const GET = oauthRoute(async (request: Request) => {
  await connection();
  return Response.json(authorizationServerMetadata(publicOrigin(request)), {
    headers: { ...CORS_HEADERS, "Cache-Control": "public, max-age=300" },
  });
});

export async function OPTIONS() {
  return preflight();
}
