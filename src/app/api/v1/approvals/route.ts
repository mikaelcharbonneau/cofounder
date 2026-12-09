import { getApprovals } from "../../../../server/api/rest";

/** Approval cards (?status=pending|approved|dismissed|all). Only a person can resolve them, in the dashboard. */
export async function GET(request: Request) {
  return getApprovals(request);
}
