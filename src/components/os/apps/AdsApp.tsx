"use client";

import React, { useState } from "react";
import { Search, Plus, Pause, Play, Sparkles } from "lucide-react";
import { AdCampaign, CompanyWorkspace } from "../../../lib/types";
import { useCofounderStore } from "../../../lib/store";
import { toast } from "sonner";

export function AdsApp({ company }: { company: CompanyWorkspace }) {
  const { updateCompany } = useCofounderStore();
  const [filter, setFilter] = useState<"All" | "Active" | "Paused">("All");
  const [search, setSearch] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(company.ads[0]?.id ?? null);
  const [creating, setCreating] = useState(false);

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

  return (
    <div className="flex h-full flex-col overflow-hidden">
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--cf-border-subtle)] bg-[var(--cf-surface)] px-4 py-2.5 shrink-0">
        <div className="flex items-center gap-2.5">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/app-rail/rail-ads.svg" alt="" className="size-5" />
          <h2 className="text-[14px] font-semibold text-[var(--cf-text)]">Ads</h2>
          <span className="rounded-full bg-[var(--cf-well)] px-2.5 py-0.5 text-[11px] font-mono-cf text-[var(--cf-text-70)]">
            ${totalWeeklyBudget}/wk active spend
          </span>
        </div>

        <button
          type="button"
          onClick={() => setCreating((v) => !v)}
          className="cf-glass-btn inline-flex items-center gap-1 rounded-full px-3 py-1 text-[12px] font-medium"
        >
          <Plus className="size-3.5" />
          <span>New Campaign</span>
        </button>
      </header>

      <div className="flex flex-1 min-h-0 overflow-hidden">
        {/* Campaign List */}
        <section className="flex w-full md:w-[340px] shrink-0 flex-col border-r border-[var(--cf-border-subtle)] bg-[var(--cf-surface)]">
          <div className="space-y-2 border-b border-[var(--cf-border-subtle)] p-2.5">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 size-3.5 text-[var(--cf-text-40)]" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search campaigns"
                className="h-7 w-full rounded-[7px] bg-[var(--cf-well)] pl-8 pr-2.5 text-[12px] focus:outline-none"
              />
            </div>
            <div className="flex gap-1">
              {(["All", "Active", "Paused"] as const).map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setFilter(st)}
                  className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium ${
                    filter === st
                      ? "bg-[#202020] text-white dark:bg-white dark:text-[#202020]"
                      : "bg-[var(--cf-well)] text-[var(--cf-text-70)]"
                  }`}
                >
                  {st}
                </button>
              ))}
            </div>
          </div>

          {creating && (
            <form
              onSubmit={handleCreate}
              className="border-b border-[var(--cf-border-subtle)] bg-[var(--cf-well)] p-3 space-y-2"
            >
              <input
                type="text"
                required
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="Campaign name"
                className="h-7 w-full rounded-[6px] border border-[var(--cf-border)] bg-[var(--cf-raised)] px-2 text-[12px]"
              />
              <div className="grid grid-cols-2 gap-1.5">
                <select
                  value={newChannel}
                  onChange={(e) => setNewChannel(e.target.value as AdCampaign["channel"])}
                  className="h-7 rounded-[6px] border border-[var(--cf-border)] bg-[var(--cf-raised)] px-2 text-[12px]"
                >
                  <option value="Instagram">Instagram</option>
                  <option value="Google">Google Search</option>
                  <option value="TikTok">TikTok</option>
                </select>
                <input
                  type="number"
                  value={newBudget}
                  onChange={(e) => setNewBudget(e.target.value)}
                  placeholder="Weekly $"
                  className="h-7 rounded-[6px] border border-[var(--cf-border)] bg-[var(--cf-raised)] px-2 text-[12px]"
                />
              </div>
              <input
                type="text"
                value={newHeadline}
                onChange={(e) => setNewHeadline(e.target.value)}
                placeholder="Ad headline"
                className="h-7 w-full rounded-[6px] border border-[var(--cf-border)] bg-[var(--cf-raised)] px-2 text-[12px]"
              />
              <div className="flex justify-end gap-1.5">
                <button
                  type="button"
                  onClick={() => setCreating(false)}
                  className="px-2 text-[11px] text-[var(--cf-text-50)]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="rounded-[6px] bg-[#202020] dark:bg-white px-3 py-1 text-[11px] font-medium text-white dark:text-[#202020]"
                >
                  Launch
                </button>
              </div>
            </form>
          )}

          <ul className="cf-scroll flex-1 divide-y divide-[var(--cf-border-subtle)] overflow-y-auto">
            {filtered.map((camp) => {
              const selected = active?.id === camp.id;
              return (
                <li key={camp.id}>
                  <button
                    type="button"
                    onClick={() => setSelectedId(camp.id)}
                    className={`flex w-full items-center justify-between gap-3 px-3.5 py-3 text-left transition-colors ${
                      selected
                        ? "bg-[#dcecff]/55 dark:bg-[#1e3a5f]/45"
                        : "hover:bg-[var(--cf-hover)]"
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span
                          className={`size-2 rounded-full ${
                            camp.status === "Active" ? "bg-[#2e9a4a]" : "bg-[var(--cf-text-40)]"
                          }`}
                        />
                        <span className="truncate text-[12.5px] font-semibold text-[var(--cf-text)]">
                          {camp.name}
                        </span>
                      </div>
                      <p className="mt-0.5 text-[11px] text-[var(--cf-text-50)]">
                        {camp.channel} · ${camp.weeklyBudgetDollars}/wk
                      </p>
                    </div>
                    <div className="text-right shrink-0">
                      <span className="block font-mono-cf text-[12px] font-semibold text-[var(--cf-text)]">
                        {camp.conversions} conv
                      </span>
                      <span className="text-[10.5px] text-[var(--cf-text-50)]">
                        {camp.cpaDollars > 0 ? `$${camp.cpaDollars} CPA` : "Learning"}
                      </span>
                    </div>
                  </button>
                </li>
              );
            })}
          </ul>
        </section>

        {/* Campaign Detail & Ad Preview */}
        <section className="hidden md:flex flex-1 flex-col bg-[var(--cf-raised)] p-6 overflow-y-auto">
          {active ? (
            <div className="max-w-2xl space-y-6">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="rounded-full bg-[var(--cf-well)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--cf-text-80)]">
                      {active.channel}
                    </span>
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                        active.status === "Active"
                          ? "bg-[#2e9a4a]/15 text-[#2e9a4a]"
                          : "bg-[var(--cf-well)] text-[var(--cf-text-50)]"
                      }`}
                    >
                      {active.status}
                    </span>
                  </div>
                  <h3 className="mt-1.5 text-[19px] font-semibold text-[var(--cf-text)]">
                    {active.name}
                  </h3>
                </div>

                <button
                  type="button"
                  onClick={() => toggleStatus(active)}
                  className="cf-glass-btn inline-flex items-center gap-1.5 rounded-[8px] px-3 py-1.5 text-[12px] font-medium"
                >
                  {active.status === "Active" ? (
                    <>
                      <Pause className="size-3.5" />
                      <span>Pause</span>
                    </>
                  ) : (
                    <>
                      <Play className="size-3.5" />
                      <span>Resume</span>
                    </>
                  )}
                </button>
              </div>

              {/* Metrics Strip */}
              <div className="grid grid-cols-4 gap-3">
                {[
                  ["Weekly Budget", `$${active.weeklyBudgetDollars}`],
                  ["Impressions", active.impressions.toLocaleString()],
                  ["Clicks", active.clicks.toLocaleString()],
                  ["Cost / Conv.", active.cpaDollars ? `$${active.cpaDollars}` : "—"],
                ].map(([lbl, val]) => (
                  <div
                    key={lbl}
                    className="rounded-[11px] bg-[var(--cf-well)] p-3 border border-[var(--cf-border-subtle)]"
                  >
                    <span className="text-[11px] text-[var(--cf-text-50)]">{lbl}</span>
                    <div className="mt-0.5 font-mono-cf text-[17px] font-semibold text-[var(--cf-text)]">
                      {val}
                    </div>
                  </div>
                ))}
              </div>

              {/* Interactive Budget Reallocation */}
              <div className="flex items-center justify-between rounded-[12px] border border-[var(--cf-border)] bg-[var(--cf-surface)] p-4">
                <div className="flex items-center gap-2.5">
                  <Sparkles className="size-4 text-[#559a12]" />
                  <div className="text-[12.5px]">
                    <strong className="font-semibold text-[var(--cf-text)]">
                      Budget Optimizer
                    </strong>
                    <p className="text-[var(--cf-text-70)]">
                      Adjust weekly spend ceiling in $20 increments
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => adjustBudget(active, -20)}
                    className="cf-glass-btn rounded-[7px] px-2.5 py-1 font-mono-cf text-[12px]"
                  >
                    −$20
                  </button>
                  <button
                    type="button"
                    onClick={() => adjustBudget(active, 20)}
                    className="cf-glass-btn rounded-[7px] px-2.5 py-1 font-mono-cf text-[12px]"
                  >
                    +$20
                  </button>
                </div>
              </div>

              {/* Live Ad Preview Card */}
              <div className="space-y-2">
                <h4 className="text-[11.5px] font-semibold uppercase tracking-wider text-[var(--cf-text-50)]">
                  Live Creative Preview
                </h4>
                <div className="rounded-[14px] border border-[var(--cf-border)] bg-[var(--cf-surface)] p-4 space-y-3">
                  {active.channel === "Google" ? (
                    <div className="space-y-1">
                      <div className="flex items-center gap-1.5 text-[11px] text-[var(--cf-text-50)]">
                        <span className="font-bold text-[var(--cf-text)]">Sponsored</span>
                        <span>·</span>
                        <span>https://{company.domain}</span>
                      </div>
                      <div className="text-[16px] font-medium text-[#1a0dab] dark:text-[#7ab4ff]">
                        {active.adHeadline}
                      </div>
                      <p className="text-[13px] text-[var(--cf-text-70)]">{active.adCopy}</p>
                    </div>
                  ) : (
                    <div className="space-y-3">
                      <div className="relative overflow-hidden rounded-[10px] aspect-[16/9] bg-black">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src="/demo-apps/ride.webp"
                          alt="Ad preview"
                          className="h-full w-full object-cover"
                        />
                      </div>
                      <div className="flex items-center justify-between">
                        <div>
                          <div className="text-[13.5px] font-semibold text-[var(--cf-text)]">
                            {active.adHeadline}
                          </div>
                          <p className="text-[12px] text-[var(--cf-text-70)]">{active.adCopy}</p>
                        </div>
                        <span className="shrink-0 rounded-full bg-[#202020] text-white dark:bg-white dark:text-[#202020] px-3 py-1 text-[11.5px] font-medium">
                          Preorder →
                        </span>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </div>
          ) : (
            <div className="flex flex-1 items-center justify-center text-[13px] text-[var(--cf-text-50)]">
              Select a campaign to inspect performance.
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
