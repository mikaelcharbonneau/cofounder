import { getTools } from "../../../../server/api/rest";

/** Every operation with its JSON Schema, and whether this credential may call it. */
export async function GET(request: Request) {
  return getTools(request);
}
