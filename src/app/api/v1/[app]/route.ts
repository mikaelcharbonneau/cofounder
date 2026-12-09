import { listRecords } from "../../../../server/api/rest";

type Ctx = { params: Promise<{ app: string }> };

/** One app's records (?query=&limit=&offset=), in the order the app shows them. */
export async function GET(request: Request, ctx: Ctx) {
  const { app } = await ctx.params;
  return listRecords(request, app);
}
