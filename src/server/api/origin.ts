/**
 * The public address of this deployment, used for the MCP resource URI, OAuth
 * metadata and the snippets on the Developer page. Set COFOUNDER_PUBLIC_URL in
 * production so every link uses the canonical domain; otherwise the request's
 * own origin is used.
 */
export function publicOrigin(request: Request): string {
  const configured = process.env.COFOUNDER_PUBLIC_URL?.trim().replace(/\/+$/, "");
  if (configured) return configured;
  const url = new URL(request.url);
  // Behind a proxy (Vercel), trust the forwarded host the same way server
  // components do (originFromHeaders), so both sides agree on the origin.
  const forwardedHost = request.headers.get("x-forwarded-host")?.split(",")[0].trim();
  if (!forwardedHost) return url.origin;
  const proto = request.headers.get("x-forwarded-proto")?.split(",")[0].trim().toLowerCase();
  const https = proto ? proto === "https" : url.protocol === "https:";
  return `${https ? "https" : "http"}://${forwardedHost}`;
}

/** The MCP server's canonical URI (RFC 8707 resource indicator). */
export function mcpResource(origin: string) {
  return `${origin}/mcp`;
}

export function restBase(origin: string) {
  return `${origin}/api/v1`;
}

/** Resource indicators an OAuth token may be issued for: the MCP server, the REST API or the whole origin. */
export function acceptedResources(origin: string): string[] {
  return [mcpResource(origin), restBase(origin), origin];
}

export function protectedResourceMetadataUrl(origin: string) {
  return `${origin}/.well-known/oauth-protected-resource/mcp`;
}
