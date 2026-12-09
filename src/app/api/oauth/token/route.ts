import { publicOrigin } from "../../../../server/api/origin";
import { getSql } from "../../../../server/db";
import { exchangeToken } from "../../../../server/oauth/flow";
import { basicCredentials, oauthJson, oauthRoute, preflight, readParams } from "../../../../server/oauth/http";

/** OAuth 2.1 token endpoint: authorization_code (PKCE S256) and refresh_token (rotated). */
export const POST = oauthRoute(async (request: Request) => {
  const basic = basicCredentials(request.headers);
  const params = await readParams(request);
  const tokens = await exchangeToken(getSql(), params, { origin: publicOrigin(request), basic });
  return oauthJson(tokens);
});

export async function OPTIONS() {
  return preflight();
}
