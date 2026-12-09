import { handleMcpMethodNotAllowed, handleMcpOptions, handleMcpPost } from "../../server/mcp/handler";

/**
 * The MCP server: https://<your-domain>/mcp (Streamable HTTP, stateless).
 * Connect Claude, ChatGPT, Codex or Cursor with an API key or OAuth; see the
 * Developer page and the README.
 */
export const maxDuration = 60;

export async function POST(request: Request) {
  return handleMcpPost(request);
}

export async function OPTIONS(request: Request) {
  return handleMcpOptions(request);
}

export async function GET() {
  return handleMcpMethodNotAllowed();
}

export async function DELETE() {
  return handleMcpMethodNotAllowed();
}
