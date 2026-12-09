import { cookies } from "next/headers";
import { z } from "zod";
import { devAuthEnabled } from "../../../../lib/supabase/config";
import { DEV_AUTH_COOKIE } from "../../../../server/auth";
import { route } from "../../../../server/errors";

/**
 * Local development only: sign in as any email without Supabase Auth.
 * Disabled unless NODE_ENV is not production and NEXT_PUBLIC_COFOUNDER_DEV_AUTH=1.
 */
export const POST = route(async (request: Request) => {
  if (!devAuthEnabled()) return Response.json({ error: "Not found." }, { status: 404 });
  const { email } = z.object({ email: z.string().trim().toLowerCase().email() }).parse(await request.json());
  (await cookies()).set(DEV_AUTH_COOKIE, email, { httpOnly: true, sameSite: "lax", path: "/" });
  return Response.json({ ok: true });
});

export const DELETE = route(async () => {
  if (!devAuthEnabled()) return Response.json({ error: "Not found." }, { status: 404 });
  (await cookies()).delete(DEV_AUTH_COOKIE);
  return Response.json({ ok: true });
});
