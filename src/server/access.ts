import type { Db } from "./db";
import { HttpError } from "./errors";
import { isUuid } from "./workspace";

export type MemberRole = "owner" | "admin" | "member";

/** Throws 404 unless the user belongs to the company (404 so ids can't be probed). */
export async function requireMember(db: Db, userId: string, companyId: string): Promise<MemberRole> {
  if (!isUuid(companyId)) throw new HttpError(404, "Company not found.");
  const [row] = await db`
    select role from company_members where company_id = ${companyId} and user_id = ${userId}
  `;
  if (!row) throw new HttpError(404, "Company not found.");
  return row.role as MemberRole;
}

/** Plans and payments are managed by a company's owners and admins. */
export function requireBillingManager(role: MemberRole) {
  if (role === "member") {
    throw new HttpError(403, "Only the company's owner or an admin can change its plan or payments.", "forbidden");
  }
}
