import { requireUser } from "../../../server/auth";
import { getSql } from "../../../server/db";
import { route } from "../../../server/errors";
import { loadWorkspacesForUser } from "../../../server/workspace";
import { agentConfigured, agentModel } from "../../../server/agent/run";

/** Everything the signed-in user's dashboard needs: who they are and their companies. */
export const GET = route(async () => {
  const user = await requireUser();
  const companies = await loadWorkspacesForUser(getSql(), user.id);
  return Response.json(
    { user, companies, agent: { configured: agentConfigured(), model: agentModel() } },
    { headers: { "cache-control": "no-store" } }
  );
});
