"use client";

import React, { useState } from "react";
import { ArrowUp, KeyRound, Plus, TriangleAlert } from "lucide-react";
import { toast } from "sonner";
import { BRAND } from "../../../lib/brand";
import type { ApiKeySummary } from "../../../server/api/credentials";
import { Badge, EmptyState, btn, inputClass, table } from "../ui";
import {
  ConfirmButton,
  CopyButton,
  EmptyBox,
  Section,
  accessLabel,
  browserTimeZone,
  canManage,
  errorText,
  formatDate,
  formatDateTime,
  relativeTime,
  requestJson,
  type CreatedKey,
  type MemberRole,
} from "./shared";

type Access = "read" | "write";
type Expiry = "never" | "30" | "90" | "365";

const EXPIRY_OPTIONS: { value: Expiry; label: string }[] = [
  { value: "never", label: "Never" },
  { value: "30", label: "In 30 days" },
  { value: "90", label: "In 90 days" },
  { value: "365", label: "In 1 year" },
];

const labelClass = "mb-[5px] block text-[12px] font-medium text-[var(--cf-text-80)]";

function keyStatus(key: ApiKeySummary, now: number): "active" | "revoked" | "expired" {
  if (key.revokedAt) return "revoked";
  if (key.expiresAt && new Date(key.expiresAt).getTime() <= now) return "expired";
  return "active";
}

function CreateKeyForm({ companyId, onCreated }: { companyId: string; onCreated: (created: CreatedKey) => void }) {
  const [name, setName] = useState("");
  const [access, setAccess] = useState<Access>("read");
  const [expiry, setExpiry] = useState<Expiry>("90");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const timeZone = browserTimeZone();

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (saving) return;
    const trimmed = name.trim();
    if (!trimmed) {
      setError("Give the key a name, such as where you’ll use it.");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const created = await requestJson<CreatedKey>(`/api/companies/${companyId}/api-keys`, {
        method: "POST",
        body: JSON.stringify({
          name: trimmed,
          access,
          timeZone,
          expiresInDays: expiry === "never" ? null : Number(expiry),
        }),
      });
      setName("");
      onCreated(created);
      toast.success(`Created the key “${created.key.name}”`);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <form
      onSubmit={submit}
      aria-label="Create an API key"
      className="rounded-[10px] border border-[var(--cf-border-subtle)] bg-[var(--cf-surface-2)] p-3"
    >
      <div className="flex flex-wrap items-end gap-2.5">
        <div className="min-w-0 flex-[1_1_200px]">
          <label htmlFor="api-key-name" className={labelClass}>
            Name
          </label>
          <input
            id="api-key-name"
            value={name}
            maxLength={80}
            onChange={(e) => setName(e.target.value)}
            placeholder="Claude Code on my laptop"
            autoComplete="off"
            className={inputClass}
          />
        </div>

        <fieldset className="m-0 min-w-0 flex-[0_1_auto] border-0 p-0">
          <legend className={`${labelClass} p-0`}>Access</legend>
          <div className="grid h-10 grid-cols-2 gap-0.5 rounded-[10px] bg-[var(--cf-well)] p-[3px]">
            {(
              [
                ["read", "Read only"],
                ["write", "Read and write"],
              ] as const
            ).map(([value, label]) => (
              <label
                key={value}
                className={`flex cursor-pointer items-center justify-center whitespace-nowrap rounded-[7px] px-3 text-[12.5px] transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-[var(--cf-ring)] ${
                  access === value
                    ? "bg-[var(--cf-raised)] font-semibold text-[var(--cf-text)] shadow-[var(--cf-shadow-raised)]"
                    : "font-medium text-[var(--cf-text-70)] hover:text-[var(--cf-text)]"
                }`}
              >
                <input
                  type="radio"
                  name="api-key-access"
                  value={value}
                  checked={access === value}
                  onChange={() => setAccess(value)}
                  className="sr-only"
                />
                {label}
              </label>
            ))}
          </div>
        </fieldset>

        <div className="min-w-[8rem] flex-[0_1_9rem]">
          <label htmlFor="api-key-expiry" className={labelClass}>
            Expires
          </label>
          <select
            id="api-key-expiry"
            value={expiry}
            onChange={(e) => setExpiry(e.target.value as Expiry)}
            className={inputClass}
          >
            {EXPIRY_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </div>

        <button type="submit" disabled={saving} className={`${btn.primary} shrink-0`}>
          <Plus className="size-4" aria-hidden="true" />
          {saving ? "Creating…" : "Create key"}
        </button>
      </div>

      <p className="m-0 mt-2.5 text-[12px] leading-normal text-[var(--cf-text-50)]">
        {access === "read"
          ? "Read only: your agent can look things up but not change anything."
          : "Read and write: your agent can also create and edit. Anything that needs approval still waits for you."}
        {timeZone ? ` Times it schedules use your time zone, ${timeZone}.` : ""}
      </p>

      {error && (
        <p
          role="alert"
          className="m-0 mt-2.5 flex items-start gap-1.5 rounded-[8px] bg-[var(--cf-red-soft)] px-3 py-2 text-[12.5px] text-[var(--cf-red)]"
        >
          <TriangleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
          {error}
        </p>
      )}
    </form>
  );
}

function NewKeyCallout({
  created,
  filled,
  onUseInSnippets,
  onDismiss,
}: {
  created: CreatedKey;
  filled: boolean;
  onUseInSnippets: () => void;
  onDismiss: () => void;
}) {
  return (
    <div className="rounded-[10px] border border-[var(--cf-green)]/30 bg-[var(--cf-green-soft)] p-3.5">
      <div className="flex items-start gap-2.5">
        <span
          aria-hidden="true"
          className="flex size-8 shrink-0 items-center justify-center rounded-[8px] bg-[var(--cf-raised)] text-[var(--cf-green)]"
        >
          <KeyRound className="size-4" />
        </span>
        <div className="min-w-0">
          <p className="m-0 text-[13.5px] font-semibold text-[var(--cf-text)]">Your new key “{created.key.name}”</p>
          <p className="m-0 mt-0.5 flex items-start gap-1.5 text-[12.5px] leading-normal text-[var(--cf-amber-text)]">
            <TriangleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
            <span>
              Copy it now: you won’t see it again. {BRAND.name} keeps only a hash, so if you lose it, revoke it and make
              another.
            </span>
          </p>
        </div>
      </div>

      <div className="mt-3 flex items-center gap-2 rounded-[10px] border border-[var(--cf-border-strong)] bg-[var(--cf-raised)] py-1 pl-3 pr-1">
        <code
          aria-label="API key secret"
          className="font-mono-cf min-w-0 flex-1 select-all break-all py-1 text-[12.5px] text-[var(--cf-text)]"
        >
          {created.secret}
        </code>
        <CopyButton text={created.secret} what="the API key" />
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <button type="button" onClick={onUseInSnippets} className={btn.secondarySm}>
          <ArrowUp className="size-3.5" aria-hidden="true" />
          {filled ? "See it in the setup snippets" : "Fill it into the setup snippets"}
        </button>
        <button type="button" onClick={onDismiss} className={btn.ghost}>
          Done, I saved it
        </button>
      </div>
    </div>
  );
}

export function ApiKeysSection({
  companyId,
  keys,
  role,
  userId,
  now,
  newKey,
  filled,
  onCreated,
  onRevoked,
  onUseInSnippets,
  onDismissNewKey,
}: {
  companyId: string;
  keys: ApiKeySummary[];
  role: MemberRole;
  userId: string;
  now: number;
  newKey: CreatedKey | null;
  filled: boolean;
  onCreated: (created: CreatedKey) => void;
  onRevoked: (keyId: string) => void;
  onUseInSnippets: () => void;
  onDismissNewKey: () => void;
}) {
  const [revokingId, setRevokingId] = useState<string | null>(null);
  const [showRevoked, setShowRevoked] = useState(false);

  const revokedCount = keys.filter((k) => k.revokedAt).length;
  const visible = showRevoked ? keys : keys.filter((k) => !k.revokedAt);

  const revoke = async (key: ApiKeySummary) => {
    setRevokingId(key.id);
    try {
      await requestJson<{ ok: true }>(`/api/companies/${companyId}/api-keys/${key.id}`, { method: "DELETE" });
      onRevoked(key.id);
      toast.success(`Revoked “${key.name}”. It stops working right away.`);
    } catch (err) {
      toast.error(`Couldn’t revoke “${key.name}”: ${errorText(err)}`);
    } finally {
      setRevokingId(null);
    }
  };

  return (
    <Section
      id="api-keys"
      title="API keys"
      description={
        <>
          For Claude Code, Codex, Cursor and scripts. A key works for this company only and acts as the person who made
          it.{" "}
          {role === "member"
            ? "You can revoke the keys you made; owners and admins can revoke any key."
            : "As an owner or admin, you can revoke anyone’s key."}
        </>
      }
      action={
        revokedCount > 0 ? (
          <label className="inline-flex min-h-8 cursor-pointer items-center gap-[7px] text-[12.5px] text-[var(--cf-text-70)]">
            <input
              type="checkbox"
              checked={!showRevoked}
              onChange={(e) => setShowRevoked(!e.target.checked)}
              className="m-0 size-[15px] accent-[var(--cf-accent)]"
            />
            Hide {revokedCount} revoked {revokedCount === 1 ? "key" : "keys"}
          </label>
        ) : undefined
      }
    >
      <div className="flex flex-col gap-3.5">
        <CreateKeyForm companyId={companyId} onCreated={onCreated} />

        {newKey && (
          <NewKeyCallout
            created={newKey}
            filled={filled}
            onUseInSnippets={onUseInSnippets}
            onDismiss={onDismissNewKey}
          />
        )}

        {keys.length === 0 ? (
          <EmptyBox>
            <EmptyState icon={<KeyRound className="size-5" />} title="No keys yet">
              Create one above for Claude Code, Codex, Cursor or a script. Claude.ai and ChatGPT sign in instead, so
              they don’t need one.
            </EmptyState>
          </EmptyBox>
        ) : (
          <div className={table.wrap}>
            <table className={`${table.table} min-w-[720px]`}>
              <caption className="sr-only">API keys for this company</caption>
              <thead>
                <tr>
                  <th scope="col" className={table.th}>
                    Name
                  </th>
                  <th scope="col" className={table.th}>
                    Access
                  </th>
                  <th scope="col" className={table.th}>
                    Created
                  </th>
                  <th scope="col" className={table.th}>
                    Last used
                  </th>
                  <th scope="col" className={table.th}>
                    Expires
                  </th>
                  <th scope="col" className={table.th}>
                    Status
                  </th>
                  <th scope="col" className={`${table.th} text-right`}>
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {visible.map((key) => {
                  const status = keyStatus(key, now);
                  const mayRevoke = status !== "revoked" && canManage(role, userId, key.createdBy.id);
                  const creator = key.createdBy.id === userId ? "you" : key.createdBy.name || key.createdBy.email;
                  /** Revoked and expired keys read quieter. */
                  const tone = status === "active" ? "text-[var(--cf-text-80)]" : "text-[var(--cf-text-50)]";
                  return (
                    <tr key={key.id} className={table.row}>
                      <th scope="row" className={`${table.td} max-w-[240px] text-left font-normal`}>
                        <div
                          className={`truncate text-[13px] font-semibold ${
                            status === "active" ? "text-[var(--cf-text)]" : "text-[var(--cf-text-50)]"
                          }`}
                          title={key.name}
                        >
                          {key.name}
                        </div>
                        <div className="font-mono-cf text-[11.5px] text-[var(--cf-text-50)]">{key.prefix}…</div>
                      </th>
                      <td className={`${table.td} whitespace-nowrap`}>
                        <span className={tone}>{accessLabel(key.scopes)}</span>
                      </td>
                      <td className={`${table.td} whitespace-nowrap`}>
                        <div className={tone} title={formatDateTime(key.createdAt)}>
                          {formatDate(key.createdAt)}
                        </div>
                        <div
                          className="max-w-[160px] truncate text-[11.5px] text-[var(--cf-text-50)]"
                          title={key.createdBy.email}
                        >
                          by {creator}
                        </div>
                      </td>
                      <td className={`${table.td} whitespace-nowrap`}>
                        {key.lastUsedAt ? (
                          <span className={tone} title={formatDateTime(key.lastUsedAt)}>
                            {relativeTime(key.lastUsedAt, now)}
                          </span>
                        ) : (
                          <span className="text-[var(--cf-text-50)]">Never</span>
                        )}
                      </td>
                      <td className={`${table.td} whitespace-nowrap`}>
                        {key.expiresAt ? (
                          <span className={tone} title={formatDateTime(key.expiresAt)}>
                            {formatDate(key.expiresAt)}
                          </span>
                        ) : (
                          <span className="text-[var(--cf-text-50)]">Never</span>
                        )}
                      </td>
                      <td className={table.td}>
                        {status === "active" && <Badge tone="success">Active</Badge>}
                        {status === "expired" && <Badge tone="warning">Expired</Badge>}
                        {status === "revoked" && (
                          <span title={key.revokedAt ? `Revoked ${formatDateTime(key.revokedAt)}` : undefined}>
                            <Badge tone="neutral">Revoked</Badge>
                          </span>
                        )}
                      </td>
                      <td className={`${table.td} text-right`}>
                        {mayRevoke && (
                          <ConfirmButton
                            label="Revoke"
                            confirmLabel="Revoke"
                            question="Revoke?"
                            busy={revokingId === key.id}
                            onConfirm={() => void revoke(key)}
                          />
                        )}
                      </td>
                    </tr>
                  );
                })}
                {visible.length === 0 && (
                  <tr className={table.row}>
                    <td colSpan={7} className={`${table.td} text-center`}>
                      <span className="text-[var(--cf-text-50)]">No active keys.</span>
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </Section>
  );
}
