import { z } from "zod";
import { requireUser } from "../../../server/auth";
import { getSql } from "../../../server/db";
import { route } from "../../../server/errors";
import { createCompany, createDemoCompany, loadWorkspace } from "../../../server/workspace";
import { createCompanySchema } from "../../../lib/schemas";

const bodySchema = z.union([
  z.object({ demo: z.literal(true) }).strict(),
  z.object({ company: createCompanySchema }).strict(),
]);

/** Create a company (the creator becomes its owner), or a copy of the demo company. */
export const POST = route(async (request: Request) => {
  const user = await requireUser();
  const body = bodySchema.parse(await request.json());
  const sql = getSql();
  const id = "demo" in body ? await createDemoCompany(sql, user) : await createCompany(sql, user, body.company);
  return Response.json({ company: await loadWorkspace(sql, id) }, { status: 201 });
});
