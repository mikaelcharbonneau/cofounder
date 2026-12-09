import { getRecord } from "../../../../../server/api/rest";

type Ctx = { params: Promise<{ app: string; id: string }> };

/** One record in full. */
export async function GET(request: Request, ctx: Ctx) {
  const { app, id } = await ctx.params;
  return getRecord(request, app, id);
}
