"use client";

import React, { useState } from "react";
import { Search, Plus, Mail, MessageSquare, Sparkles } from "lucide-react";
import { AppViewId, CompanyWorkspace, CrmRecord } from "../../../lib/types";
import { useCofounderStore } from "../../../lib/store";
import { toast } from "sonner";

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
      note: `Added manually to ${tab}. Ready for Cofounder personal introduction.`,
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

  return (
    <div className="flex h-full flex-col overflow-hidden">
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--cf-border-subtle)] bg-[var(--cf-surface)] px-4 py-2.5 shrink-0">
        <div className="flex items-center gap-2.5">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/app-rail/rail-contacts.svg" alt="" className="size-5" />
          <h2 className="text-[14px] font-semibold text-[var(--cf-text)]">Contacts</h2>

          <div className="ml-2 inline-flex rounded-[8px] bg-[var(--cf-well)] p-0.5 border border-[var(--cf-border-subtle)]">
            {(["Companies", "People", "Pipeline"] as const).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setTab(t)}
                className={`rounded-[6px] px-2.5 py-0.5 text-[11.5px] font-medium transition-colors ${
                  tab === t
                    ? "bg-[var(--cf-raised)] text-[var(--cf-text)] shadow-2xs"
                    : "text-[var(--cf-text-50)] hover:text-[var(--cf-text)]"
                }`}
              >
                {t} ({company.contacts.filter((c) => c.category === t).length})
              </button>
            ))}
          </div>
        </div>

        <button
          type="button"
          onClick={() => setAdding((v) => !v)}
          className="cf-glass-btn inline-flex items-center gap-1 rounded-full px-3 py-1 text-[12px] font-medium"
        >
          <Plus className="size-3.5" />
          <span>Add {tab === "Pipeline" ? "Deal" : "Contact"}</span>
        </button>
      </header>

      <div className="flex flex-1 min-h-0 overflow-hidden">
        {/* Left List */}
        <section className="flex w-full md:w-[350px] shrink-0 flex-col border-r border-[var(--cf-border-subtle)] bg-[var(--cf-surface)]">
          <div className="p-2.5 border-b border-[var(--cf-border-subtle)]">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 size-3.5 text-[var(--cf-text-40)]" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={`Search ${tab.toLowerCase()}…`}
                className="h-7 w-full rounded-[7px] bg-[var(--cf-well)] pl-8 pr-2.5 text-[12px] text-[var(--cf-text)] focus:outline-none"
              />
            </div>
          </div>

          {adding && (
            <form
              onSubmit={handleCreate}
              className="border-b border-[var(--cf-border-subtle)] bg-[var(--cf-well)] p-3 space-y-2"
            >
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={tab === "Companies" ? "Shop or company name" : "Full name / Deal title"}
                className="h-7 w-full rounded-[6px] border border-[var(--cf-border)] bg-[var(--cf-raised)] px-2.5 text-[12px]"
              />
              <div className="grid grid-cols-2 gap-1.5">
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="email@domain.com"
                  className="h-7 rounded-[6px] border border-[var(--cf-border)] bg-[var(--cf-raised)] px-2 text-[12px]"
                />
                <input
                  type="text"
                  value={location}
                  onChange={(e) => setLocation(e.target.value)}
                  placeholder="Neighborhood / Role"
                  className="h-7 rounded-[6px] border border-[var(--cf-border)] bg-[var(--cf-raised)] px-2 text-[12px]"
                />
              </div>
              {tab === "Pipeline" && (
                <input
                  type="number"
                  value={valueDollars}
                  onChange={(e) => setValueDollars(e.target.value)}
                  placeholder="Deal value ($)"
                  className="h-7 w-full rounded-[6px] border border-[var(--cf-border)] bg-[var(--cf-raised)] px-2.5 text-[12px]"
                />
              )}
              <div className="flex justify-end gap-1.5">
                <button
                  type="button"
                  onClick={() => setAdding(false)}
                  className="px-2 text-[11px] text-[var(--cf-text-50)]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="rounded-[6px] bg-[#202020] dark:bg-white px-3 py-1 text-[11px] font-medium text-white dark:text-[#202020]"
                >
                  Save
                </button>
              </div>
            </form>
          )}

          <ul className="cf-scroll flex-1 divide-y divide-[var(--cf-border-subtle)] overflow-y-auto">
            {filtered.map((rec) => {
              const selected = active?.id === rec.id;
              return (
                <li key={rec.id}>
                  <button
                    type="button"
                    onClick={() => setSelectedId(rec.id)}
                    className={`flex w-full items-center justify-between gap-3 px-3.5 py-3 text-left transition-colors ${
                      selected
                        ? "bg-[#dcecff]/55 dark:bg-[#1e3a5f]/45"
                        : "hover:bg-[var(--cf-hover)]"
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span
                        className={`flex size-8 shrink-0 items-center justify-center text-[11.5px] font-bold ${
                          rec.category === "Companies"
                            ? "rounded-[7px] bg-[#202020] text-white dark:bg-white dark:text-[#202020]"
                            : "rounded-full bg-[var(--cf-well)] text-[var(--cf-text-80)] border border-[var(--cf-border-subtle)]"
                        }`}
                      >
                        {rec.name.slice(0, 2).toUpperCase()}
                      </span>
                      <div className="min-w-0">
                        <p className="truncate text-[12.5px] font-semibold text-[var(--cf-text)]">
                          {rec.name}
                        </p>
                        <p className="truncate text-[11px] text-[var(--cf-text-50)]">
                          {rec.roleOrLocation}
                        </p>
                      </div>
                    </div>

                    <div className="flex flex-col items-end shrink-0 gap-0.5">
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                          rec.stage === "Customer" || rec.stage === "Replied" || rec.stage === "Qualified"
                            ? "bg-[#2e9a4a]/15 text-[#2e9a4a]"
                            : rec.stage === "Contacted"
                            ? "bg-[#1c6fd9]/15 text-[#1c6fd9]"
                            : "bg-[var(--cf-well)] text-[var(--cf-text-70)]"
                        }`}
                      >
                        {rec.stage}
                      </span>
                      {typeof rec.valueCents === "number" && rec.valueCents > 0 && (
                        <span className="font-mono-cf text-[10.5px] text-[var(--cf-text-70)]">
                          ${(rec.valueCents / 100).toLocaleString()}
                        </span>
                      )}
                    </div>
                  </button>
                </li>
              );
            })}
            {filtered.length === 0 && (
              <li className="p-6 text-center text-[12px] text-[var(--cf-text-50)]">
                No {tab.toLowerCase()} records yet.
              </li>
            )}
          </ul>
        </section>

        {/* Right Detail Inspector */}
        <section className="hidden md:flex flex-1 flex-col bg-[var(--cf-raised)] p-6 overflow-y-auto">
          {active ? (
            <div className="max-w-xl space-y-6">
              <div className="flex items-start justify-between gap-4">
                <div className="flex items-center gap-3.5">
                  <span className="flex size-13 items-center justify-center rounded-[12px] bg-[#202020] text-[17px] font-bold text-white dark:bg-white dark:text-[#202020]">
                    {active.name.slice(0, 2).toUpperCase()}
                  </span>
                  <div>
                    <h3 className="text-[19px] font-semibold text-[var(--cf-text)]">
                      {active.name}
                    </h3>
                    <p className="text-[12.5px] text-[var(--cf-text-50)]">
                      {active.roleOrLocation} · {active.email}
                    </p>
                  </div>
                </div>

                <select
                  value={active.stage}
                  onChange={(e) => updateStage(active, e.target.value as CrmRecord["stage"])}
                  className="rounded-[8px] border border-[var(--cf-border)] bg-[var(--cf-well)] px-2.5 py-1.5 text-[12px] font-medium text-[var(--cf-text)]"
                >
                  {(["New", "Contacted", "Replied", "Qualified", "Customer"] as const).map((s) => (
                    <option key={s} value={s}>
                      Stage: {s}
                    </option>
                  ))}
                </select>
              </div>

              {/* Action Bar (Exact from Contacts: Email, Message, Ask Cofounder) */}
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => onNavigate("inbox")}
                  className="cf-glass-btn inline-flex items-center gap-1.5 rounded-[8px] px-3 py-1.5 text-[12px] font-medium"
                >
                  <Mail className="size-3.5" />
                  <span>Email</span>
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate("messages")}
                  className="cf-glass-btn inline-flex items-center gap-1.5 rounded-[8px] px-3 py-1.5 text-[12px] font-medium"
                >
                  <MessageSquare className="size-3.5" />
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
                  className="inline-flex items-center gap-1.5 rounded-[8px] bg-[#202020] dark:bg-white px-3 py-1.5 text-[12px] font-medium text-white dark:text-[#202020] hover:opacity-90"
                >
                  <Sparkles className="size-3.5" />
                  <span>Ask Cofounder to follow up</span>
                </button>
              </div>

              <div className="rounded-[12px] bg-[var(--cf-well)] p-4 border border-[var(--cf-border-subtle)] space-y-1.5">
                <div className="flex items-center justify-between text-[11.5px] font-semibold uppercase tracking-wider text-[var(--cf-text-50)]">
                  <span>Cofounder Memory & Context</span>
                  {typeof active.valueCents === "number" && active.valueCents > 0 && (
                    <span className="font-mono-cf text-[#2e9a4a]">
                      Est. Value: ${(active.valueCents / 100).toLocaleString()}
                    </span>
                  )}
                </div>
                <p className="text-[13px] leading-relaxed text-[var(--cf-text-90)]">
                  {active.note}
                </p>
              </div>

              <div className="space-y-2.5">
                <h4 className="text-[12px] font-semibold uppercase tracking-wider text-[var(--cf-text-50)]">
                  Timeline & Activity
                </h4>
                <ul className="space-y-2.5 border-l-2 border-[var(--cf-border)] pl-3.5">
                  {active.activity.map((act, idx) => (
                    <li key={idx} className="flex items-center justify-between text-[12.5px]">
                      <span className="text-[var(--cf-text-90)]">{act.label}</span>
                      <time className="text-[11px] text-[var(--cf-text-40)]">{act.time}</time>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          ) : (
            <div className="flex flex-1 items-center justify-center text-[13px] text-[var(--cf-text-50)]">
              Select a contact or company to inspect CRM memory.
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
