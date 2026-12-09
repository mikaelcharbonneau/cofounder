/**
 * Turns an in-memory edit of a company workspace into a minimal patch.
 *
 * The apps edit a whole CompanyWorkspace object (`updateCompany(id, updater)`).
 * The store compares the workspace before and after each edit and sends only
 * the records that changed, so an edit never overwrites records the agent
 * added on the server in the meantime.
 */
import type { CompanyWorkspace } from "./types";
import {
  COLLECTION_KEYS,
  EDITABLE_COMPANY_FIELDS,
  type CollectionKey,
  type WorkspacePatch,
} from "./schemas";

type AnyItem = { id?: string; key?: string };

export function itemId(collection: CollectionKey, item: AnyItem): string {
  return String(collection === "roadmap" ? item.key : item.id);
}

function same(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  return JSON.stringify(a) === JSON.stringify(b);
}

export function diffWorkspace(
  prev: CompanyWorkspace,
  next: CompanyWorkspace
): WorkspacePatch | null {
  const patch: WorkspacePatch = {};

  const company: Record<string, unknown> = {};
  for (const field of EDITABLE_COMPANY_FIELDS) {
    if (!same(prev[field], next[field])) company[field] = next[field];
  }
  if (Object.keys(company).length > 0) patch.company = company as WorkspacePatch["company"];

  const collections: Record<string, { upsert: unknown[]; remove: string[] }> = {};
  for (const key of COLLECTION_KEYS) {
    const before = prev[key] as AnyItem[];
    const after = next[key] as AnyItem[];
    if (before === after) continue;

    const beforeById = new Map(before.map((item) => [itemId(key, item), item]));
    const afterIds = new Set<string>();
    const upsert: unknown[] = [];
    for (const item of after) {
      const itemKey = itemId(key, item);
      afterIds.add(itemKey);
      const old = beforeById.get(itemKey);
      if (!old || !same(old, item)) upsert.push(item);
    }
    const remove = [...beforeById.keys()].filter((k) => !afterIds.has(k));
    if (upsert.length || remove.length) collections[key] = { upsert, remove };
  }
  if (Object.keys(collections).length > 0) {
    patch.collections = collections as WorkspacePatch["collections"];
  }

  return patch.company || patch.collections ? patch : null;
}
