import { z } from "zod";
import { requireUser } from "../../../../../server/auth";
import { requireMember } from "../../../../../server/access";
import { getSql } from "../../../../../server/db";
import { route } from "../../../../../server/errors";
import { runAgent } from "../../../../../server/agent/run";
import { safeTimeZone } from "../../../../../lib/time";

export const maxDuration = 300;

type Ctx = { params: Promise<{ companyId: string }> };

const bodySchema = z
  .object({
    prompt: z.string().trim().min(1).max(8_000),
    timeZone: z.string().max(64).optional(),
  })
  .strict();

/**
 * Send the agent a message. The response streams newline-delimited JSON
 * events: progress ("activity") and a final "done" with the updated company.
 * The run finishes and is saved even if the browser disconnects.
 */
export const POST = route(async (request: Request, ctx: Ctx) => {
  const user = await requireUser();
  const { companyId } = await ctx.params;
  const sql = getSql();
  await requireMember(sql, user.id, companyId);
  const body = bodySchema.parse(await request.json());

  const encoder = new TextEncoder();
  const events = runAgent({
    sql,
    companyId,
    user,
    prompt: body.prompt,
    timeZone: safeTimeZone(body.timeZone),
  });
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      let open = true;
      const send = (event: unknown) => {
        if (!open) return;
        try {
          controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`));
        } catch {
          open = false;
        }
      };
      try {
        for await (const event of events) send(event);
      } catch (error) {
        console.error("[agent] stream failed", error);
        send({ type: "error", message: "The agent stopped unexpectedly. Try again." });
      } finally {
        if (open) controller.close();
      }
    },
  });
  return new Response(stream, {
    headers: { "content-type": "application/x-ndjson; charset=utf-8", "cache-control": "no-store" },
  });
});
