import { getSql } from "../../../../server/db";
import { registerClient } from "../../../../server/oauth/clients";
import { oauthJson, oauthRoute, preflight, readJsonObject } from "../../../../server/oauth/http";

/** Dynamic Client Registration (RFC 7591), kept for MCP clients without Client ID Metadata Documents. */
export const POST = oauthRoute(async (request: Request) => {
  const body = await readJsonObject(request);
  return oauthJson(await registerClient(getSql(), body), 201);
});

export async function OPTIONS() {
  return preflight();
}
