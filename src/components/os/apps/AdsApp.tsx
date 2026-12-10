"use client";

import React, { useId, useState } from "react";
import { Search, Plus, Pause, Play, Minus, Lock, Megaphone } from "lucide-react";
import { AdCampaign, CompanyWorkspace } from "../../../lib/types";
import { useCofounderStore } from "../../../lib/store";
import { toast } from "sonner";
import { AppHeader, AppPage, Badge, Card, CardTitle, EmptyState, btn, inputClass, table } from "../ui";

const focusRing = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--cf-ring)]";

function StatTile({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="cf-card flex min-w-0 flex-col gap-1 rounded-[12px] px-3.5 py-3">
      <span className="text-[12.5px] text-[var(--cf-text-70)]">{label}</span>
      <span className="font-display text-[22px] font-semibold leading-tight tabular-nums text-[var(--cf-text)]">{value}</span>
    </div>
  );
}

export function AdsApp({ company }: { company: CompanyWorkspace }) {
  const { updateCompany } = useCofounderStore();
  const [filter, setFilter] = useState<"All" | "Active" | "Paused">("All");
  const [search, setSearch] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(company.ads[0]?.id ?? null);
  const [creating, setCreating] = useState(false);
  const fieldId = useId();

  const [newName, setNewName] = useState("");
  const [newChannel, setNewChannel] = useState<AdCampaign["channel"]>("Instagram");
  const [newBudget, setNewBudget] = useState("150");
  const [newHeadline, setNewHeadline] = useState("");

  const filtered = company.ads.filter((c) => {
    const stMatch = filter === "All" || c.status === filter;
    const q = search.toLowerCase();
    return stMatch && (!q || c.name.toLowerCase().includes(q));
  });

  const active = company.ads.find((c) => c.id === selectedId) || filtered[0] || null;

  const totalWeeklyBudget = company.ads
    .filter((a) => a.status === "Active")
    .reduce((sum, a) => sum + a.weeklyBudgetDollars, 0);

  // Totals for the summary tiles, read from the campaigns as they are.
  const totalSpend = company.ads.reduce((sum, a) => sum + a.spendDollars, 0);
  const totalConversions = company.ads.reduce((sum, a) => sum + a.conversions, 0);
  const costPerConversion = totalConversions > 0 ? `$${(totalSpend / totalConversions).toFixed(2)}` : "—";

  const toggleStatus = (camp: AdCampaign) => {
    const next: AdCampaign["status"] = camp.status === "Active" ? "Paused" : "Active";
    updateCompany(company.id, (c) => ({
      ...c,
      ads: c.ads.map((a) => (a.id === camp.id ? { ...a, status: next } : a)),
    }));
    toast.success(`Campaign "${camp.name}" ${next.toLowerCase()}`);
  };

  const adjustBudget = (camp: AdCampaign, delta: number) => {
    const nextBudget = Math.max(20, camp.weeklyBudgetDollars + delta);
    updateCompany(company.id, (c) => ({
      ...c,
      ads: c.ads.map((a) =>
        a.id === camp.id ? { ...a, weeklyBudgetDollars: nextBudget } : a
      ),
    }));
    toast.success(`Updated "${camp.name}" weekly budget to $${nextBudget}/wk`);
  };

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;
    const created: AdCampaign = {
      id: `ad-${Date.now()}`,
      name: newName.trim(),
      channel: newChannel,
      status: "Active",
      weeklyBudgetDollars: Number(newBudget) || 120,
      spendDollars: 0,
      impressions: 210,
      clicks: 14,
      conversions: 0,
      cpaDollars: 0,
      dailyConversions: [0, 0, 0, 0, 0, 0, 0],
      adHeadline: newHeadline.trim() || `${company.name} — Official Launch`,
      adCopy: company.tagline,
    };
    updateCompany(company.id, (c) => ({
      ...c,
      ads: [created, ...c.ads],
    }));
    setSelectedId(created.id);
    setCreating(false);
    setNewName("");
    setNewHeadline("");
    toast.success(`Launched ${created.channel} campaign`);
  };

  const days = active?.dailyConversions ?? [];
  const maxDay = Math.max(1, ...days);
  const labelClass = "text-[12px] font-medium text-[var(--cf-text-70)]";

  return (
    <AppPage>
      <AppHeader
        title="Ads"
        subtitle="The campaigns your agent runs, what they cost and what they bring in."
        actions={
          <button
            type="button"
            aria-expanded={creating}
            onClick={() => setCreating((v) => !v)}
            className={btn.primary}
          >
            <Plus className="size-4" aria-hidden="true" />
            <span>New campaign</span>
          </button>
        }
      />

      {creating && (
        <form
          aria-label="New campaign"
          onSubmit={handleCreate}
          className="cf-card flex flex-col gap-3 rounded-[14px] px-[18px] py-4"
        >
          <CardTitle>New campaign</CardTitle>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5 sm:col-span-2">
              <label htmlFor={`${fieldId}-name`} className={labelClass}>
                Campaign name
              </label>
              <input
                id={`${fieldId}-name`}
                type="text"
                required
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="Campaign name"
                className={inputClass}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <label htmlFor={`${fieldId}-channel`} className={labelClass}>
                Channel
              </label>
              <select
                id={`${fieldId}-channel`}
                value={newChannel}
                onChange={(e) => setNewChannel(e.target.value as AdCampaign["channel"])}
                className={inputClass}
              >
                <option value="Instagram">Instagram</option>
                <option value="Google">Google Search</option>
                <option value="TikTok">TikTok</option>
              </select>
            </div>
            <div className="flex flex-col gap-1.5">
              <label htmlFor={`${fieldId}-budget`} className={labelClass}>
                Weekly budget ($)
              </label>
              <input
                id={`${fieldId}-budget`}
                type="number"
                value={newBudget}
                onChange={(e) => setNewBudget(e.target.value)}
                placeholder="Weekly $"
                className={inputClass}
              />
            </div>
            <div className="flex flex-col gap-1.5 sm:col-span-2">
              <label htmlFor={`${fieldId}-headline`} className={labelClass}>
                Ad headline
              </label>
              <input
                id={`${fieldId}-headline`}
                type="text"
                value={newHeadline}
                onChange={(e) => setNewHeadline(e.target.value)}
                placeholder="Ad headline"
                className={inputClass}
              />
            </div>
          </div>
          <div className="flex flex-wrap justify-end gap-2">
            <button type="button" onClick={() => setCreating(false)} className={btn.ghost}>
              Cancel
            </button>
            <button type="submit" className={btn.primary}>
              Launch
            </button>
          </div>
        </form>
      )}

      <div className="grid grid-cols-[repeat(auto-fit,minmax(150px,1fr))] gap-3">
        <StatTile label="Active weekly budget" value={`$${totalWeeklyBudget}`} />
        <StatTile label="Total spend" value={`$${totalSpend.toLocaleString()}`} />
        <StatTile label="Conversions" value={totalConversions.toLocaleString()} />
        <StatTile label="Cost per conversion" value={costPerConversion} />
      </div>

      <Card aria-label="Campaigns" className="overflow-hidden">
        <div className="flex flex-wrap items-center gap-2.5 border-b border-[var(--cf-border-subtle)] px-3.5 py-3">
          <label className="relative flex min-w-0 flex-[1_1_220px]">
            <span className="sr-only">Search campaigns</span>
            <Search
              aria-hidden="true"
              className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-[var(--cf-text-50)]"
            />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search campaigns"
              className="cf-input h-10 w-full rounded-[10px] pl-9 pr-3 text-[13.5px]"
            />
          </label>
          <div role="group" aria-label="Filter by status" className="flex gap-0.5 rounded-[10px] bg-[var(--cf-well)] p-[3px]">
            {(["All", "Active", "Paused"] as const).map((st) => (
              <button
                key={st}
                type="button"
                aria-pressed={filter === st}
                onClick={() => setFilter(st)}
                className={`h-8 rounded-[7px] px-3 text-[12.5px] transition-colors ${focusRing} ${
                  filter === st
                    ? "bg-[var(--cf-raised)] font-semibold text-[var(--cf-text)] shadow-[var(--cf-shadow-raised)]"
                    : "font-medium text-[var(--cf-text-70)] hover:text-[var(--cf-text)]"
                }`}
              >
                {st}
              </button>
            ))}
          </div>
        </div>

        <div className="cf-scroll overflow-x-auto">
          <table className={`${table.table} min-w-[680px]`}>
            <thead>
              <tr>
                <th scope="col" className={table.th}>Campaign</th>
                <th scope="col" className={table.th}>Status</th>
                <th scope="col" className={`${table.th} text-right`}>Weekly budget</th>
                <th scope="col" className={`${table.th} text-right`}>Spend</th>
                <th scope="col" className={`${table.th} text-right`}>Impressions</th>
                <th scope="col" className={`${table.th} text-right`}>Clicks</th>
                <th scope="col" className={`${table.th} text-right`}>Conv.</th>
                <th scope="col" className={`${table.th} text-right`}>Cost / conv.</th>
              </tr>
            </thead>
            <tbody>
              {filtered.length === 0 && (
                <tr className={table.row}>
                  <td colSpan={8} className={`${table.td} text-center text-[var(--cf-text-50)]`}>
                    {company.ads.length === 0 ? "No campaigns yet." : "No campaigns match this search."}
                  </td>
                </tr>
              )}
              {filtered.map((camp) => {
                const selected = active?.id === camp.id;
                const cell = `${table.td} ${selected ? "bg-[var(--cf-accent-soft)]" : ""}`;
                const num = `${cell} text-right tabular-nums`;
                return (
                  <tr
                    key={camp.id}
                    onClick={() => setSelectedId(camp.id)}
                    className={`${table.row} cursor-pointer [&:last-child>th]:border-b-0`}
                  >
                    <th
                      scope="row"
                      className={`${cell} font-normal ${selected ? "shadow-[inset_3px_0_0_var(--cf-accent)]" : ""}`}
                    >
                      <button
                        type="button"
                        aria-pressed={selected}
                        onClick={() => setSelectedId(camp.id)}
                        className={`flex flex-col items-start gap-0.5 rounded-[4px] text-left ${focusRing}`}
                      >
                        <span className="text-[13.5px] font-semibold text-[var(--cf-text)]">{camp.name}</span>
                        <span className="text-[12px] text-[var(--cf-text-50)]">{camp.channel}</span>
                      </button>
                    </th>
                    <td className={cell}>
                      <Badge tone={camp.status === "Active" ? "success" : "neutral"} dot>
                        {camp.status}
                      </Badge>
                    </td>
                    <td className={num}>${camp.weeklyBudgetDollars}</td>
                    <td className={num}>${camp.spendDollars.toLocaleString()}</td>
                    <td className={num}>{camp.impressions.toLocaleString()}</td>
                    <td className={num}>{camp.clicks.toLocaleString()}</td>
                    <td className={num}>{camp.conversions}</td>
                    <td className={`${num} ${camp.cpaDollars > 0 ? "font-semibold text-[var(--cf-text)]" : "text-[var(--cf-text-50)]"}`}>
                      {camp.cpaDollars > 0 ? `$${camp.cpaDollars}` : "Learning"}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <p className="m-0 flex items-center gap-2 border-t border-[var(--cf-border-subtle)] bg-[var(--cf-surface-2)] px-3.5 py-2.5 text-[12.5px] text-[var(--cf-text-70)]">
          <Lock className="size-3.5 shrink-0" aria-hidden="true" />
          New campaigns the agent proposes launch only after you approve them.
        </p>
      </Card>

      {active ? (
        <div className="flex flex-wrap items-start gap-3.5">
          <Card aria-label={active.name} className="flex min-w-0 flex-[1_1_320px] flex-col gap-3.5 px-[18px] py-4">
            <div className="flex flex-wrap items-start justify-between gap-2.5">
              <div className="flex min-w-0 flex-col gap-1.5">
                <h2 className="m-0 text-[15px] font-semibold text-[var(--cf-text)]">{active.name}</h2>
                <div className="flex flex-wrap gap-1.5">
                  <Badge>{active.channel}</Badge>
                  <Badge tone={active.status === "Active" ? "success" : "neutral"} dot>
                    {active.status}
                  </Badge>
                </div>
              </div>
              <button type="button" onClick={() => toggleStatus(active)} className={btn.secondarySm}>
                {active.status === "Active" ? (
                  <>
                    <Pause className="size-3.5" aria-hidden="true" />
                    <span>Pause</span>
                  </>
                ) : (
                  <>
                    <Play className="size-3.5" aria-hidden="true" />
                    <span>Resume</span>
                  </>
                )}
              </button>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 rounded-[10px] border border-[var(--cf-border-subtle)] bg-[var(--cf-surface-2)] px-3 py-2.5">
              <div className="flex flex-col">
                <span className="text-[13px] font-medium text-[var(--cf-text-80)]">Weekly budget</span>
                <span className="text-[12px] text-[var(--cf-text-50)]">Changes in $20 steps</span>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  aria-label="Lower weekly budget by $20"
                  onClick={() => adjustBudget(active, -20)}
                  className={btn.icon}
                >
                  <Minus className="size-4" aria-hidden="true" />
                </button>
                <span className="min-w-[80px] text-center font-display text-[17px] font-semibold tabular-nums text-[var(--cf-text)]">
                  ${active.weeklyBudgetDollars}/wk
                </span>
                <button
                  type="button"
                  aria-label="Raise weekly budget by $20"
                  onClick={() => adjustBudget(active, 20)}
                  className={btn.icon}
                >
                  <Plus className="size-4" aria-hidden="true" />
                </button>
              </div>
            </div>

            {days.length > 0 && (
              <div className="flex flex-col gap-2">
                <span className="text-[12.5px] font-semibold text-[var(--cf-text-70)]">Conversions per day</span>
                <div
                  role="img"
                  aria-label={`Conversions per day over the last ${days.length} days, oldest first: ${days.join(", ")}`}
                  className="flex h-[72px] items-end gap-2 border-b border-[var(--cf-border-subtle)] pb-0.5"
                >
                  {days.map((v, i) => {
                    const isToday = i === days.length - 1;
                    return (
                      <div
                        key={i}
                        className={`flex-1 rounded-b-[2px] rounded-t-[4px] ${
                          isToday
                            ? "bg-[var(--cf-chart-1)]"
                            : v === 0
                            ? "bg-[var(--cf-chart-1)]/20"
                            : "bg-[var(--cf-chart-1)]/45"
                        }`}
                        style={{ height: v === 0 ? 3 : Math.max(8, Math.round((v / maxDay) * 68)) }}
                      />
                    );
                  })}
                </div>
                <div className="flex justify-between text-[11.5px] text-[var(--cf-text-50)]">
                  <span>Last {days.length} days</span>
                  <span>Today · {days[days.length - 1]}</span>
                </div>
              </div>
            )}
          </Card>

          <Card aria-label="Ad preview" className="flex min-w-0 flex-[1_1_320px] flex-col gap-3 px-[18px] py-4">
            <CardTitle
              action={
                <span className="text-[12px] text-[var(--cf-text-50)]">
                  {active.channel === "Google" ? "Search result" : `${active.channel} feed`}
                </span>
              }
            >
              Ad preview
            </CardTitle>
            <div className="overflow-hidden rounded-[12px] border border-[var(--cf-border)]">
              {active.channel === "Google" ? (
                <div className="flex flex-col gap-1 p-3.5">
                  <div className="flex flex-wrap items-center gap-1.5 text-[12px] text-[var(--cf-text-50)]">
                    <span className="font-semibold text-[var(--cf-text)]">Sponsored</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono-cf">https://{company.domain}</span>
                  </div>
                  <div className="text-[16px] font-medium text-[var(--cf-accent-text)]">{active.adHeadline}</div>
                  <p className="m-0 text-[13px] leading-[1.5] text-[var(--cf-text-70)]">{active.adCopy}</p>
                </div>
              ) : (
                <>
                  <div className="flex items-center gap-2 px-2.5 py-2">
                    <span
                      aria-hidden="true"
                      className="flex size-[26px] shrink-0 items-center justify-center rounded-full bg-[var(--cf-accent)] text-[12px] font-semibold text-[var(--cf-on-accent)]"
                    >
                      {company.name.charAt(0).toUpperCase()}
                    </span>
                    <span className="flex min-w-0 flex-col">
                      <span className="truncate text-[12.5px] font-semibold text-[var(--cf-text)]">{company.slug}</span>
                      <span className="text-[11px] text-[var(--cf-text-50)]">Sponsored</span>
                    </span>
                  </div>
                  <div className="aspect-[16/9] bg-[var(--cf-well)]">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src="/demo-apps/ride.webp" alt="Ad preview" className="h-full w-full object-cover" />
                  </div>
                  <div className="flex flex-wrap items-end justify-between gap-3 px-3 pb-3 pt-2.5">
                    <div className="min-w-0 flex-[1_1_180px]">
                      <div className="text-[13.5px] font-semibold text-[var(--cf-text)]">{active.adHeadline}</div>
                      <p className="m-0 mt-0.5 text-[12.5px] leading-[1.5] text-[var(--cf-text-70)]">{active.adCopy}</p>
                    </div>
                    <span className="shrink-0 rounded-full bg-[var(--cf-ink)] px-3 py-1 text-[11.5px] font-medium text-[var(--cf-on-ink)]">
                      Preorder →
                    </span>
                  </div>
                </>
              )}
            </div>
          </Card>
        </div>
      ) : (
        <Card>
          <EmptyState icon={<Megaphone className="size-5" />} title="No campaign selected">
            Select a campaign to inspect performance.
          </EmptyState>
        </Card>
      )}
    </AppPage>
  );
}
