import { z } from "zod";
import { requireUser } from "../../../server/auth";
import { getSql } from "../../../server/db";
import { route } from "../../../server/errors";
import { createCompany, createDemoCompany, loadWorkspace } from "../../../server/workspace";
import { createCompanySchema } from "../../../lib/schemas";
import { appUrl, billingMode, getStripe } from "../../../server/billing/config";
import { createPlanCheckout } from "../../../server/billing/checkout";

const bodySchema = z.union([
  z.object({ demo: z.literal(true) }).strict(),
  z.object({ company: createCompanySchema }).strict(),
]);

/**
 * Create a company (the creator becomes its owner), or a copy of the demo
 * company. With Stripe, a new company also gets a Checkout page for its plan
 * (`checkoutUrl`): the plan and its credit start once that's paid.
 */
export const POST = route(async (request: Request) => {
  const user = await requireUser();
  const body = bodySchema.parse(await request.json());
  const sql = getSql();
  const id = "demo" in body ? await createDemoCompany(sql, user) : await createCompany(sql, user, body.company);
  const company = await loadWorkspace(sql, id);

  let checkoutUrl: string | undefined;
  let checkoutError: string | undefined;
  if ("company" in body && billingMode() === "stripe") {
    try {
      checkoutUrl = await createPlanCheckout(sql, getStripe(), {
        companyId: id,
        user,
        baseUrl: appUrl(request),
        plan: body.company.plan,
      });
    } catch (error) {
      // The company exists either way; Wallet offers the plan again.
      console.error("[billing] plan checkout for a new company failed", error);
      checkoutError = "The company was created, but the payment page didn't open. Choose a plan in Wallet.";
    }
  }
  return Response.json({ company, checkoutUrl, checkoutError }, { status: 201 });
});
