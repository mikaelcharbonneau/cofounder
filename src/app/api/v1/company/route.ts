import { getCompany } from "../../../../server/api/rest";

/** Company overview: goal, status, wallet, record counts and pending approvals. */
export async function GET(request: Request) {
  return getCompany(request);
}
