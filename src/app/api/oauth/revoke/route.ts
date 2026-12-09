import { getSql } from "../../../../server/db";
import { revokeToken } from "../../../../server/oauth/flow";
import { CORS_HEADERS, basicCredentials, oauthRoute, preflight, readParams } from "../../../../server/oauth/http";

/** Token revocation (RFC 7009): a refresh token ends the whole connection, an access token just itself. */
export const POST = oauthRoute(async (request: Request) => {
  const basic = basicCredentials(request.headers);
  const params = await readParams(request);
  await revokeToken(getSql(), params, { basic });
  return new Response(null, { status: 200, headers: { ...CORS_HEADERS, "Cache-Control": "no-store" } });
});

export async function OPTIONS() {
  return preflight();
}
