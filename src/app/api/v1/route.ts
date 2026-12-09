import { getIndex } from "../../../server/api/rest";

/** REST API index: the company this credential reaches, its access and the endpoints. */
export async function GET(request: Request) {
  return getIndex(request);
}
