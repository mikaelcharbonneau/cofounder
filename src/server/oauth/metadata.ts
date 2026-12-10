/**
 * Discovery documents: OAuth 2.0 Protected Resource Metadata (RFC 9728) for
 * the MCP server and REST API, and Authorization Server Metadata (RFC 8414).
 * This deployment is its own authorization server, so issuer = origin.
 */
import { SCOPES } from "../api/credentials";
import { BRAND } from "../../lib/brand";

/** The authorization endpoint: validates the request, then sends the browser to the consent page. */
export const AUTHORIZE_PATH = "/api/oauth/authorize";
/** The consent screen (signs the founder in first when needed). */
export const CONSENT_PATH = "/os/oauth/authorize";
export const TOKEN_PATH = "/api/oauth/token";
export const REGISTER_PATH = "/api/oauth/register";
export const REVOKE_PATH = "/api/oauth/revoke";

export function protectedResourceMetadata(origin: string, resource: string) {
  return {
    resource,
    authorization_servers: [origin],
    scopes_supported: [...SCOPES],
    bearer_methods_supported: ["header"],
    resource_name: BRAND.name,
  };
}

export function authorizationServerMetadata(origin: string) {
  return {
    issuer: origin,
    authorization_endpoint: `${origin}${AUTHORIZE_PATH}`,
    token_endpoint: `${origin}${TOKEN_PATH}`,
    registration_endpoint: `${origin}${REGISTER_PATH}`,
    revocation_endpoint: `${origin}${REVOKE_PATH}`,
    response_types_supported: ["code"],
    response_modes_supported: ["query"],
    grant_types_supported: ["authorization_code", "refresh_token"],
    code_challenge_methods_supported: ["S256"],
    token_endpoint_auth_methods_supported: ["none", "client_secret_post", "client_secret_basic"],
    revocation_endpoint_auth_methods_supported: ["none", "client_secret_post", "client_secret_basic"],
    scopes_supported: [...SCOPES],
    client_id_metadata_document_supported: true,
    authorization_response_iss_parameter_supported: true,
  };
}
