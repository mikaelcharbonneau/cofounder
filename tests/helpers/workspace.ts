import assert from "node:assert/strict";
import { COLLECTION_KEYS, COLLECTION_SCHEMAS, companyFieldsSchema, EDITABLE_COMPANY_FIELDS } from "../../src/lib/schemas";
import type { CompanyWorkspace } from "../../src/lib/types";

/** Drops keys whose value is undefined, as JSON would on the way to the browser. */
export const plain = <T>(value: T): T => JSON.parse(JSON.stringify(value));

/** Checks the shape of a loaded workspace against the app's own schemas. */
export function assertValidWorkspace(w: CompanyWorkspace) {
  assert.match(w.id, /^[0-9a-f-]{36}$/);
  assert.match(w.slug, /^[a-z0-9][a-z0-9-]*$/);
  const editable = Object.fromEntries(EDITABLE_COMPANY_FIELDS.map((f) => [f, w[f]]));
  const company = companyFieldsSchema.safeParse(editable);
  assert.ok(company.success, `company fields: ${JSON.stringify(company.error?.issues)}`);
  for (const field of ["creditsCents", "monthlyBudgetCents", "goalCurrent", "goalTarget"] as const) {
    assert.equal(typeof w[field], "number", `${field} should be a number`);
    assert.ok(Number.isFinite(w[field]), `${field} should be finite`);
  }
  for (const k of ["agentsCents", "toolsCents", "hostingCents"] as const) {
    assert.equal(typeof w.monthlySpend[k], "number");
  }
  assert.equal(w.metrics.revenue7d.length, 7);
  assert.ok(Array.isArray(w.metrics.sources));
  for (const key of COLLECTION_KEYS) {
    assert.ok(Array.isArray(w[key]), `${key} should be a list`);
    for (const item of w[key] as unknown[]) {
      const result = COLLECTION_SCHEMAS[key].safeParse(plain(item));
      assert.ok(result.success, `${key} item ${JSON.stringify(item)}: ${JSON.stringify(result.error?.issues)}`);
    }
  }
  assert.ok(Array.isArray(w.chat));
  for (const turn of w.chat) {
    assert.ok(turn.role === "user" || turn.role === "assistant");
    assert.equal(typeof turn.id, "string");
    assert.equal(typeof turn.text, "string");
    assert.equal(typeof turn.timestamp, "string");
  }
}
