"use client";

import React, { useState } from "react";
import { Search, Plus, Mail, MessageSquare, Sparkles, Users } from "lucide-react";
import { AppViewId, CompanyWorkspace, CrmRecord } from "../../../lib/types";
import { useCofounderStore } from "../../../lib/store";
import { toast } from "sonner";
import { AppHeader, AppPage, Badge, Card, EmptyState, Tone, btn, inputClass, table } from "../ui";

const focusRing =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--cf-ring)]";

/** Dark "ink" button the mockups use for a form's submit. */
const inkBtn = `inline-flex h-10 items-center justify-center gap-2 rounded-[10px] bg-[var(--cf-ink)] px-4 text-[13px] font-semibold text-[var(--cf-on-ink)] transition-opacity hover:opacity-90 disabled:opacity-50 ${focusRing} focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--cf-raised)]`;

const segBtn = (active: boolean) =>
  `h-[34px] whitespace-nowrap rounded-[8px] px-3.5 text-[13px] transition-colors ${focusRing} ${
    active
      ? "bg-[var(--cf-raised)] font-semibold text-[var(--cf-text)] shadow-[var(--cf-shadow-raised)]"
      : "font-medium text-[var(--cf-text-70)] hover:text-[var(--cf-text)]"
  }`;

const fieldLabel = "text-[12px] font-medium text-[var(--cf-text-70)]";
const sectionLabel =
  "m-0 [font-family:var(--cf-font)] text-[11.5px] font-semibold uppercase tracking-[0.04em] text-[var(--cf-text-50)]";

const TABS = ["People", "Companies", "Pipeline"] as const;
type ContactTab = (typeof TABS)[number];

const NOUN: Record<ContactTab, { one: string; many: string; column: string; add: string }> = {
  People: { one: "person", many: "people", column: "Person", add: "contact" },
  Companies: { one: "company", many: "companies", column: "Company", add: "company" },
  Pipeline: { one: "deal", many: "deals", column: "Deal", add: "deal" },
};

const STAGES = ["New", "Contacted", "Replied", "Qualified", "Customer"] as const;

const stageTone = (stage: CrmRecord["stage"]): Tone =>
  stage === "Customer" || stage === "Replied" || stage === "Qualified"
    ? "success"
    : stage === "Contacted"
    ? "accent"
    : "neutral";

/** Tinted avatar colors, picked from the name so a record always gets the same one. */
const AVATAR_TONES = [
  "bg-[var(--cf-green-soft)] text-[var(--cf-green)]",
  "bg-[var(--cf-accent-soft)] text-[var(--cf-accent-text)]",
  "bg-[var(--cf-amber-soft)] text-[var(--cf-amber-text)]",
  "bg-[var(--cf-well)] text-[var(--cf-text-80)]",
];

function avatarTone(name: string) {
  let h = 0;
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) >>> 0;
  return AVATAR_TONES[h % AVATAR_TONES.length];
}

function initials(rec: CrmRecord) {
  if (rec.category === "People") {
    const parts = rec.name.trim().split(/\s+/);
    return ((parts[0]?.[0] ?? "") + (parts.length > 1 ? parts[parts.length - 1][0] : "")).toUpperCase();
  }
  return rec.name.trim().slice(0, 1).toUpperCase();
}

function Avatar({ rec, size }: { rec: CrmRecord; size: "sm" | "lg" }) {
  const shape = rec.category === "People" ? "rounded-full" : size === "lg" ? "rounded-[11px]" : "rounded-[8px]";
  const dims = size === "lg" ? "size-11 text-[18px]" : "size-8 text-[13px]";
  return (
    <span
      aria-hidden="true"
      className={`flex shrink-0 items-center justify-center font-semibold ${dims} ${shape} ${avatarTone(rec.name)}`}
    >
      {initials(rec)}
    </span>
  );
}

const money = (cents: number) => `$${(cents / 100).toLocaleString()}`;

export function ContactsApp({
  company,
  onNavigate,
}: {
  company: CompanyWorkspace;
  onNavigate: (app: AppViewId) => void;
}) {
  const { updateCompany, sendAgentPrompt } = useCofounderStore();
  const [tab, setTab] = useState<"People" | "Companies" | "Pipeline">("Companies");
  const [search, setSearch] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(company.contacts[0]?.id ?? null);
  const [adding, setAdding] = useState(false);

  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [location, setLocation] = useState("");
  const [valueDollars, setValueDollars] = useState("1040");

  const filtered = company.contacts.filter((c) => {
    const catMatch = c.category === tab;
    const q = search.toLowerCase();
    const qMatch =
      !q ||
      c.name.toLowerCase().includes(q) ||
      c.email.toLowerCase().includes(q) ||
      c.roleOrLocation.toLowerCase().includes(q);
    return catMatch && qMatch;
  });

  const active =
    filtered.find((c) => c.id === selectedId) ||
    company.contacts.find((c) => c.id === selectedId) ||
    filtered[0] ||
    null;

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    const rec: CrmRecord = {
      id: `crm-${Date.now()}`,
      name: name.trim(),
      category: tab,
      roleOrLocation: location.trim() || "NYC",
      email: email.trim() || "contact@company.com",
      stage: "New",
      valueCents: Math.round(Number(valueDollars || 0) * 100),
      note: `Added manually to ${tab}. Ready for the agent's personal introduction.`,
      activity: [{ label: `Added to ${tab}`, time: "Just now" }],
    };
    updateCompany(company.id, (comp) => ({
      ...comp,
      contacts: [rec, ...comp.contacts],
    }));
    setSelectedId(rec.id);
    setAdding(false);
    setName("");
    setEmail("");
    setLocation("");
    toast.success(`Added ${rec.name} to Contacts`);
  };

  const updateStage = (rec: CrmRecord, stage: CrmRecord["stage"]) => {
    updateCompany(company.id, (comp) => ({
      ...comp,
      contacts: comp.contacts.map((c) =>
        c.id === rec.id
          ? {
              ...c,
              stage,
              activity: [{ label: `Stage changed to ${stage}`, time: "Just now" }, ...c.activity],
            }
          : c
      ),
    }));
    toast.success(`${rec.name} moved to ${stage}`);
  };

  const noun = NOUN[tab];
  const totalCents = filtered.reduce((sum, c) => sum + (typeof c.valueCents === "number" ? c.valueCents : 0), 0);
  const activeStageIdx = active ? STAGES.indexOf(active.stage) : -1;

  return (
    <AppPage>
      <AppHeader
        title="Contacts"
        subtitle="People, companies and deals the agent is working with."
        actions={
          <button
            type="button"
            onClick={() => setAdding((v) => !v)}
            aria-expanded={adding}
            className={btn.primary}
          >
            <Plus className="size-4" aria-hidden="true" />
            <span>Add {noun.add}</span>
          </button>
        }
      />

      {/* Toolbar: record type and search */}
      <div className="flex flex-wrap items-center gap-2.5">
        <div
          role="group"
          aria-label="Contact type"
          className="flex items-center gap-0.5 rounded-[10px] border border-[var(--cf-border)] bg-[var(--cf-well)] p-[3px]"
        >
          {TABS.map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setTab(t)}
              aria-pressed={tab === t}
              className={segBtn(tab === t)}
            >
              {t}{" "}
              <span className="font-medium text-[var(--cf-text-50)]">
                {company.contacts.filter((c) => c.category === t).length}
              </span>
            </button>
          ))}
        </div>

        <label className="relative min-w-0 flex-[1_1_220px]">
          <span className="sr-only">Search {tab.toLowerCase()}</span>
          <Search
            aria-hidden="true"
            className="pointer-events-none absolute left-3 top-1/2 size-[15px] -translate-y-1/2 text-[var(--cf-text-50)]"
          />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={`Search ${tab.toLowerCase()}…`}
            className={`${inputClass} pl-9`}
          />
        </label>
      </div>

      {adding && (
        <form
          onSubmit={handleCreate}
          aria-label={`Add ${noun.add}`}
          className="cf-card flex flex-wrap items-end gap-2.5 rounded-[14px] px-4 py-3.5"
        >
          <label className="flex min-w-0 flex-[2_1_200px] flex-col gap-1.5">
            <span className={fieldLabel}>
              {tab === "Companies" ? "Name" : tab === "People" ? "Full name" : "Deal title"}
            </span>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={tab === "Companies" ? "Shop or company name" : "Full name / Deal title"}
              className={inputClass}
            />
          </label>
          <label className="flex min-w-0 flex-[1_1_180px] flex-col gap-1.5">
            <span className={fieldLabel}>Email</span>
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="email@domain.com"
              className={`${inputClass} font-mono-cf`}
            />
          </label>
          <label className="flex min-w-0 flex-[1_1_160px] flex-col gap-1.5">
            <span className={fieldLabel}>Neighborhood / role</span>
            <input
              type="text"
              value={location}
              onChange={(e) => setLocation(e.target.value)}
              placeholder="Neighborhood / Role"
              className={inputClass}
            />
          </label>
          {tab === "Pipeline" && (
            <label className="flex min-w-0 flex-[0_1_130px] flex-col gap-1.5">
              <span className={fieldLabel}>Deal value ($)</span>
              <input
                type="number"
                value={valueDollars}
                onChange={(e) => setValueDollars(e.target.value)}
                placeholder="Deal value ($)"
                className={inputClass}
              />
            </label>
          )}
          <div className="flex gap-2">
            <button type="button" onClick={() => setAdding(false)} className={btn.ghost}>
              Cancel
            </button>
            <button type="submit" className={inkBtn}>
              Save
            </button>
          </div>
        </form>
      )}

      {/* Records table */}
      <div className={table.wrap}>
        <table className={`${table.table} min-w-[520px]`} aria-label={tab}>
          <thead>
            <tr>
              <th scope="col" className={`${table.th} w-1/2`}>
                {noun.column}
              </th>
              <th scope="col" className={`${table.th} w-[22%]`}>
                Stage
              </th>
              <th scope="col" className={`${table.th} w-[28%] text-right`}>
                Deal value
              </th>
            </tr>
          </thead>
          <tbody>
            {filtered.map((rec) => {
              const selected = active?.id === rec.id;
              const cellSel = selected ? "bg-[var(--cf-accent-soft)]" : "";
              return (
                <tr key={rec.id} onClick={() => setSelectedId(rec.id)} className={`${table.row} cursor-pointer`}>
                  <th
                    scope="row"
                    className={`${table.td} font-normal ${cellSel} ${
                      selected ? "shadow-[inset_3px_0_0_var(--cf-accent)]" : ""
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => setSelectedId(rec.id)}
                      aria-current={selected ? "true" : undefined}
                      className={`flex w-full min-w-0 items-center gap-[11px] rounded-[6px] text-left ${focusRing}`}
                    >
                      <Avatar rec={rec} size="sm" />
                      <span className="flex min-w-0 flex-col gap-px">
                        <span className="truncate text-[13.5px] font-semibold text-[var(--cf-text)]">{rec.name}</span>
                        <span className="truncate text-[12px] text-[var(--cf-text-50)]">{rec.roleOrLocation}</span>
                      </span>
                    </button>
                  </th>
                  <td className={`${table.td} ${cellSel}`}>
                    <Badge tone={stageTone(rec.stage)}>{rec.stage}</Badge>
                  </td>
                  <td
                    className={`${table.td} ${cellSel} text-right text-[13.5px] font-semibold tabular-nums text-[var(--cf-text)]`}
                  >
                    {typeof rec.valueCents === "number" && rec.valueCents > 0 ? (
                      money(rec.valueCents)
                    ) : (
                      <span className="font-normal text-[var(--cf-text-50)]">—</span>
                    )}
                  </td>
                </tr>
              );
            })}
            {filtered.length === 0 && (
              <tr>
                <td colSpan={3} className="px-4 py-8 text-center text-[13px] text-[var(--cf-text-50)]">
                  No {tab.toLowerCase()} records yet.
                </td>
              </tr>
            )}
          </tbody>
          {filtered.length > 0 && (
            <tfoot>
              <tr>
                <th
                  scope="row"
                  className="border-t border-[var(--cf-border-subtle)] bg-[var(--cf-surface-2)] px-4 py-2.5 text-left text-[12.5px] font-semibold text-[var(--cf-text-70)]"
                >
                  {filtered.length} {filtered.length === 1 ? noun.one : noun.many}
                </th>
                <td className="border-t border-[var(--cf-border-subtle)] bg-[var(--cf-surface-2)]" />
                <td className="border-t border-[var(--cf-border-subtle)] bg-[var(--cf-surface-2)] px-4 py-2.5 text-right text-[13.5px] font-semibold tabular-nums text-[var(--cf-text)]">
                  {totalCents > 0 ? money(totalCents) : "—"}
                </td>
              </tr>
            </tfoot>
          )}
        </table>
      </div>

      {/* Selected record */}
      {active ? (
        <Card aria-label={active.name} className="@container flex flex-col gap-4 px-5 py-[18px]">
          <div className="flex flex-wrap items-center gap-3.5">
            <Avatar rec={active} size="lg" />
            <div className="flex min-w-0 flex-[1_1_200px] flex-col gap-0.5">
              <h2 className="m-0 truncate text-[19px] font-semibold text-[var(--cf-text)]">{active.name}</h2>
              <span className="text-[13px] text-[var(--cf-text-50)]">
                {active.roleOrLocation}
                {typeof active.valueCents === "number" && active.valueCents > 0 && (
                  <> · {money(active.valueCents)} est. value</>
                )}
              </span>
            </div>

            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={() => onNavigate("inbox")} className={btn.secondary}>
                <Mail className="size-[15px]" aria-hidden="true" />
                <span>Email</span>
              </button>
              <button type="button" onClick={() => onNavigate("messages")} className={btn.secondary}>
                <MessageSquare className="size-[15px]" aria-hidden="true" />
                <span>Message</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  sendAgentPrompt(
                    company.id,
                    `Send a personalized outreach follow-up email to ${active.name} (${active.email})`,
                    onNavigate
                  )
                }
                className={btn.primary}
              >
                <Sparkles className="size-3.5" aria-hidden="true" />
                <span>Ask the agent to follow up</span>
              </button>
            </div>
          </div>

          {/* Stage stepper */}
          <div role="group" aria-label="Stage" className="grid grid-cols-3 gap-1 @lg:grid-cols-5">
            {STAGES.map((s, i) => {
              const current = i === activeStageIdx;
              const reached = i < activeStageIdx;
              return (
                <button
                  key={s}
                  type="button"
                  aria-pressed={current}
                  onClick={() => {
                    if (s !== active.stage) updateStage(active, s);
                  }}
                  className={`h-9 rounded-[8px] px-1 text-[12.5px] transition-colors ${focusRing} ${
                    current
                      ? "bg-[var(--cf-accent)] font-semibold text-[var(--cf-on-accent)]"
                      : reached
                      ? "bg-[var(--cf-accent-soft)] font-medium text-[var(--cf-accent-text)] hover:bg-[var(--cf-hover)]"
                      : "border border-dashed border-[var(--cf-border-strong)] bg-[var(--cf-raised)] font-medium text-[var(--cf-text-70)] hover:bg-[var(--cf-hover)] hover:text-[var(--cf-text)]"
                  }`}
                >
                  {s}
                </button>
              );
            })}
          </div>

          <div className="grid grid-cols-1 gap-5 @2xl:grid-cols-2">
            <div className="flex flex-col gap-3">
              <dl className="m-0 flex flex-col gap-2.5">
                <div className="flex min-w-0 flex-col gap-0.5">
                  <dt className={sectionLabel}>Email</dt>
                  <dd className="m-0 break-all font-mono-cf text-[12.5px] text-[var(--cf-text)]">{active.email}</dd>
                </div>
                {active.phone && (
                  <div className="flex min-w-0 flex-col gap-0.5">
                    <dt className={sectionLabel}>Phone</dt>
                    <dd className="m-0 font-mono-cf text-[12.5px] text-[var(--cf-text)]">{active.phone}</dd>
                  </div>
                )}
              </dl>
              <div className="flex flex-col gap-1.5 rounded-[10px] border border-[var(--cf-border-subtle)] bg-[var(--cf-surface-2)] px-3.5 py-3">
                <h3 className={sectionLabel}>What the agent remembers</h3>
                <p className="m-0 text-[13px] leading-[1.55] text-[var(--cf-text-90)]">{active.note}</p>
              </div>
            </div>

            <div className="flex flex-col gap-2.5">
              <h3 className={sectionLabel}>Activity</h3>
              <ol className="m-0 flex list-none flex-col gap-3 p-0">
                {active.activity.map((act, idx) => (
                  <li key={idx} className="flex items-start gap-2.5">
                    <span
                      aria-hidden="true"
                      className={`mt-[5px] size-2 shrink-0 rounded-full ${
                        idx === 0 ? "bg-[var(--cf-accent)]" : "bg-[var(--cf-text-30)]"
                      }`}
                    />
                    <span className="flex-1 text-[13px] leading-[1.4] text-[var(--cf-text-90)]">{act.label}</span>
                    <time className="shrink-0 text-[12px] text-[var(--cf-text-50)]">{act.time}</time>
                  </li>
                ))}
              </ol>
            </div>
          </div>
        </Card>
      ) : (
        <Card>
          <EmptyState icon={<Users className="size-5" />} title="Nothing selected">
            Select a contact or company to inspect CRM memory.
          </EmptyState>
        </Card>
      )}
    </AppPage>
  );
}
