"use client";

import React, { useState } from "react";
import { ArrowUp, KeyRound, Plus, TriangleAlert } from "lucide-react";
import { toast } from "sonner";
import type { ApiKeySummary } from "../../../server/api/credentials";
import {
  ConfirmButton,
  CopyButton,
  EmptyState,
  Pill,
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

const fieldClass =
  "h-9 w-full rounded-[8px] border border-[var(--cf-border)] bg-[var(--cf-well)] px-3 text-[13px] focus:outline-none focus:ring-2 focus:ring-[var(--cf-ring)]";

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
      className="rounded-[12px] border border-[var(--cf-border-subtle)] bg-[var(--cf-surface)] p-4"
    >
      <div className="grid grid-cols-1 gap-3 md:grid-cols-[minmax(0,1fr)_auto_10rem]">
        <div>
          <label htmlFor="api-key-name" className="mb-1 block text-[12px] font-semibold text-[var(--cf-text-80)]">
            Name
          </label>
          <input
            id="api-key-name"
            value={name}
            maxLength={80}
            onChange={(e) => setName(e.target.value)}
            placeholder="Claude Code on my laptop"
            autoComplete="off"
            className={fieldClass}
          />
        </div>

        <fieldset>
          <legend className="mb-1 block text-[12px] font-semibold text-[var(--cf-text-80)]">Access</legend>
          <div className="grid h-9 grid-cols-2 gap-1 rounded-[9px] border border-[var(--cf-border-subtle)] bg-[var(--cf-well)] p-0.5">
            {(
              [
                ["read", "Read only"],
                ["write", "Read and write"],
              ] as const
            ).map(([value, label]) => (
              <label
                key={value}
                className={`flex cursor-pointer items-center justify-center whitespace-nowrap rounded-[7px] px-3 text-[12.5px] font-medium transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-[var(--cf-ring)] ${
                  access === value
                    ? "bg-[var(--cf-raised)] text-[var(--cf-text)] shadow-xs"
                    : "text-[var(--cf-text-70)] hover:text-[var(--cf-text)]"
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

        <div>
          <label htmlFor="api-key-expiry" className="mb-1 block text-[12px] font-semibold text-[var(--cf-text-80)]">
            Expires
          </label>
          <select
            id="api-key-expiry"
            value={expiry}
            onChange={(e) => setExpiry(e.target.value as Expiry)}
            className={fieldClass}
          >
            {EXPIRY_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="mt-3 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <p className="min-w-0 flex-1 text-[11.5px] leading-relaxed text-[var(--cf-text-50)]">
          {access === "read"
            ? "Read only: your agent can look things up but not change anything."
            : "Read and write: your agent can also create and edit. Anything that needs approval still waits for you."}
          {timeZone ? ` Times it schedules use your time zone, ${timeZone}.` : ""}
        </p>
        <button
          type="submit"
          disabled={saving}
          className="cf-primary-pill inline-flex h-9 shrink-0 items-center justify-center gap-1.5 self-end rounded-full px-4 text-[12.5px] font-medium text-white disabled:opacity-50 sm:self-auto"
        >
          <Plus className="size-3.5" aria-hidden="true" />
          {saving ? "Creating…" : "Create key"}
        </button>
      </div>

      {error && (
        <p role="alert" className="mt-3 rounded-[8px] bg-[var(--cf-red)]/10 px-3 py-2 text-[12.5px] text-[var(--cf-red)]">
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
    <div className="rounded-[12px] border border-[var(--cf-green)]/30 bg-[var(--cf-green)]/[0.06] p-4">
      <div className="flex items-start gap-2">
        <KeyRound className="mt-0.5 size-4 shrink-0 text-[var(--cf-green)]" aria-hidden="true" />
        <div className="min-w-0">
          <p className="text-[13px] font-semibold">Your new key “{created.key.name}”</p>
          <p className="mt-0.5 flex items-start gap-1 text-[12px] leading-relaxed text-[var(--cf-amber)]">
            <TriangleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
            <span>
              Copy it now: you won’t see it again. Cofounder keeps only a hash, so if you lose it, revoke it and make
              another.
            </span>
          </p>
        </div>
      </div>

      <div className="mt-3 flex items-center gap-2 rounded-[9px] border border-[var(--cf-border)] bg-[var(--cf-raised)] py-1 pl-3 pr-1">
        <code
          aria-label="API key secret"
          className="font-mono-cf min-w-0 flex-1 select-all break-all py-1 text-[12.5px]"
        >
          {created.secret}
        </code>
        <CopyButton text={created.secret} what="the API key" />
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={onUseInSnippets}
          className="cf-glass-btn inline-flex h-8 items-center gap-1.5 rounded-full px-3.5 text-[12px] font-medium"
        >
          <ArrowUp className="size-3.5" aria-hidden="true" />
          {filled ? "See it in the setup snippets" : "Fill it into the setup snippets"}
        </button>
        <button
          type="button"
          onClick={onDismiss}
          className="inline-flex h-8 items-center rounded-full px-3.5 text-[12px] font-medium text-[var(--cf-text-70)] hover:text-[var(--cf-text)]"
        >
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
      icon={<KeyRound className="size-3.5" />}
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
    >
      <div className="space-y-4">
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
          <EmptyState icon={<KeyRound className="size-5" />} title="No keys yet">
            Create one above for Claude Code, Codex, Cursor or a script. Claude.ai and ChatGPT sign in instead, so they
            don’t need one.
          </EmptyState>
        ) : (
          <div className="overflow-hidden rounded-[12px] border border-[var(--cf-border-subtle)]">
            <div className="cf-scroll relative overflow-x-auto">
              <table className="w-full min-w-[720px] text-left text-[12.5px]">
                <caption className="sr-only">API keys for this company</caption>
                <thead className="whitespace-nowrap bg-[var(--cf-well)] text-[11px] font-semibold uppercase tracking-wide text-[var(--cf-text-50)]">
                  <tr>
                    <th scope="col" className="px-3.5 py-2 font-semibold">
                      Name
                    </th>
                    <th scope="col" className="px-3 py-2 font-semibold">
                      Access
                    </th>
                    <th scope="col" className="px-3 py-2 font-semibold">
                      Created
                    </th>
                    <th scope="col" className="px-3 py-2 font-semibold">
                      Last used
                    </th>
                    <th scope="col" className="px-3 py-2 font-semibold">
                      Expires
                    </th>
                    <th scope="col" className="px-3 py-2 font-semibold">
                      Status
                    </th>
                    <th scope="col" className="px-3.5 py-2 text-right font-semibold">
                      <span className="sr-only">Actions</span>
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--cf-border-subtle)]">
                  {visible.map((key) => {
                    const status = keyStatus(key, now);
                    const mayRevoke = status !== "revoked" && canManage(role, userId, key.createdBy.id);
                    const creator = key.createdBy.id === userId ? "you" : key.createdBy.name || key.createdBy.email;
                    return (
                      <tr key={key.id} className={status === "active" ? "" : "text-[var(--cf-text-50)]"}>
                        <td className="max-w-[220px] px-3.5 py-2.5 align-top">
                          <div className="truncate font-medium text-[var(--cf-text)]" title={key.name}>
                            {key.name}
                          </div>
                          <div className="font-mono-cf text-[11px] text-[var(--cf-text-50)]">{key.prefix}…</div>
                        </td>
                        <td className="px-3 py-2.5 align-top">
                          <Pill tone={key.scopes.includes("write") ? "blue" : "neutral"}>{accessLabel(key.scopes)}</Pill>
                        </td>
                        <td className="whitespace-nowrap px-3 py-2.5 align-top">
                          <div title={formatDateTime(key.createdAt)}>{formatDate(key.createdAt)}</div>
                          <div className="max-w-[160px] truncate text-[11px] text-[var(--cf-text-50)]" title={key.createdBy.email}>
                            by {creator}
                          </div>
                        </td>
                        <td className="whitespace-nowrap px-3 py-2.5 align-top">
                          {key.lastUsedAt ? (
                            <span title={formatDateTime(key.lastUsedAt)}>{relativeTime(key.lastUsedAt, now)}</span>
                          ) : (
                            <span className="text-[var(--cf-text-50)]">Never</span>
                          )}
                        </td>
                        <td className="whitespace-nowrap px-3 py-2.5 align-top">
                          {key.expiresAt ? (
                            <span title={formatDateTime(key.expiresAt)}>{formatDate(key.expiresAt)}</span>
                          ) : (
                            <span className="text-[var(--cf-text-50)]">Never</span>
                          )}
                        </td>
                        <td className="px-3 py-2.5 align-top">
                          {status === "active" && <Pill tone="green">Active</Pill>}
                          {status === "expired" && <Pill tone="amber">Expired</Pill>}
                          {status === "revoked" && (
                            <span title={key.revokedAt ? `Revoked ${formatDateTime(key.revokedAt)}` : undefined}>
                              <Pill tone="red">Revoked</Pill>
                            </span>
                          )}
                        </td>
                        <td className="px-3.5 py-2 text-right align-top">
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
                    <tr>
                      <td colSpan={7} className="px-3.5 py-5 text-center text-[12.5px] text-[var(--cf-text-50)]">
                        No active keys.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            {revokedCount > 0 && (
              <div className="border-t border-[var(--cf-border-subtle)] bg-[var(--cf-well)]/60 px-3.5 py-2">
                <button
                  type="button"
                  aria-expanded={showRevoked}
                  onClick={() => setShowRevoked((v) => !v)}
                  className="text-[12px] font-medium text-[var(--cf-blue)] hover:underline"
                >
                  {showRevoked ? "Hide revoked keys" : `Show ${revokedCount} revoked ${revokedCount === 1 ? "key" : "keys"}`}
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </Section>
  );
}
