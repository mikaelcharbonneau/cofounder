import { connection } from "next/server";
import { publicOrigin } from "../../../server/api/origin";
import { CORS_HEADERS, oauthRoute, preflight } from "../../../server/oauth/http";
import { authorizationServerMetadata } from "../../../server/oauth/metadata";

/** RFC 8414 authorization server metadata; issuer = this origin. */
export const GET = oauthRoute(async (request: Request) => {
  await connection();
  return Response.json(authorizationServerMetadata(publicOrigin(request)), {
    headers: { ...CORS_HEADERS, "Cache-Control": "public, max-age=300" },
  });
});

export async function OPTIONS() {
  return preflight();
}
