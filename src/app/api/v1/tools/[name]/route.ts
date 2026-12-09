import { postTool } from "../../../../../server/api/rest";

export const maxDuration = 60;

type Ctx = { params: Promise<{ name: string }> };

/** Run one operation; the JSON body is its arguments. */
export async function POST(request: Request, ctx: Ctx) {
  const { name } = await ctx.params;
  return postTool(request, name);
}
