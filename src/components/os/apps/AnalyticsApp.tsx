"use client";

import React, { useState } from "react";
import { CompanyWorkspace } from "../../../lib/types";

function SunflowerSeedPhyllotaxis({
  sources,
  activeSource,
  onSelectSource,
}: {
  sources: { name: string; visitors: number; color: string }[];
  activeSource: string | null;
  onSelectSource: (name: string | null) => void;
}) {
  const total = Math.max(
    1,
    sources.reduce((a, b) => a + b.visitors, 0)
  );
  const seedCount = 220;
  const goldenAngle = Math.PI * (3 - Math.sqrt(5));

  // Build color assignment proportional to source share
  const seedColors: { color: string; sourceName: string }[] = [];
  sources.forEach((src) => {
    const count = Math.round((src.visitors / total) * seedCount);
    for (let i = 0; i < count; i++) {
      seedColors.push({ color: src.color, sourceName: src.name });
    }
  });
  while (seedColors.length < seedCount && sources[0]) {
    seedColors.push({ color: sources[0].color, sourceName: sources[0].name });
  }

  return (
    <svg
      viewBox="-55 -55 110 110"
      className="size-[196px] shrink-0 select-none"
      role="img"
      aria-label="Visitors colored by traffic source"
    >
      {Array.from({ length: seedCount }, (_, i) => {
        const r = 48 * Math.sqrt((i + 0.5) / seedCount);
        const theta = i * goldenAngle;
        const x = r * Math.cos(theta);
        const y = r * Math.sin(theta);
        const info = seedColors[i] || { color: "#559a12", sourceName: "Direct" };
        const dimmed = activeSource !== null && activeSource !== info.sourceName;
        return (
          <circle
            key={i}
            cx={x.toFixed(2)}
            cy={y.toFixed(2)}
            r={dimmed ? 1.5 : 2.1}
            fill={info.color}
            opacity={dimmed ? 0.22 : 0.92}
            className="cursor-pointer transition-opacity"
            onMouseEnter={() => onSelectSource(info.sourceName)}
            onMouseLeave={() => onSelectSource(null)}
          />
        );
      })}
    </svg>
  );
}

export function AnalyticsApp({ company }: { company: CompanyWorkspace }) {
  const [period, setPeriod] = useState<"7 days" | "30 days" | "90 days">("7 days");
  const [section, setSection] = useState<"Overview" | "Sources" | "Search & SEO">("Overview");
  const [activeSource, setActiveSource] = useState<string | null>(null);

  const mult = period === "7 days" ? 1 : period === "30 days" ? 3.6 : 9.4;
  const baseVisitors = company.metrics.visitors7d.flat().reduce((a, b) => a + b, 0);
  const visitors = Math.round(baseVisitors * mult);
  const baseRevenue = company.metrics.revenue7d.reduce((a, b) => a + b, 0);
  const revenue = Math.round(baseRevenue * mult);
  const conversionRate = ((company.goalCurrent / Math.max(100, baseVisitors)) * 100 * 3.8).toFixed(2);

  const dailyBars = company.metrics.visitors7d.map((b) =>
    Math.round(b.reduce((x, y) => x + y, 0) * (period === "7 days" ? 1 : 1.4))
  );
  const maxBar = Math.max(...dailyBars, 1);

  return (
    <div className="flex h-full flex-col overflow-hidden">
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--cf-border-subtle)] bg-[var(--cf-surface)] px-4 py-2.5 shrink-0">
        <div className="flex items-center gap-2.5">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/app-rail/rail-analytics.svg" alt="" className="size-5" />
          <h2 className="text-[14px] font-semibold text-[var(--cf-text)]">Analytics</h2>

          <div className="ml-2 inline-flex rounded-[8px] bg-[var(--cf-well)] p-0.5 border border-[var(--cf-border-subtle)]">
            {(["Overview", "Sources", "Search & SEO"] as const).map((sec) => (
              <button
                key={sec}
                type="button"
                onClick={() => setSection(sec)}
                className={`rounded-[6px] px-2.5 py-0.5 text-[11.5px] font-medium ${
                  section === sec
                    ? "bg-[var(--cf-raised)] text-[var(--cf-text)] shadow-2xs"
                    : "text-[var(--cf-text-50)] hover:text-[var(--cf-text)]"
                }`}
              >
                {sec}
              </button>
            ))}
          </div>
        </div>

        <div className="inline-flex rounded-[8px] bg-[var(--cf-well)] p-0.5 border border-[var(--cf-border-subtle)]">
          {(["7 days", "30 days", "90 days"] as const).map((p) => (
            <button
              key={p}
              type="button"
              onClick={() => setPeriod(p)}
              className={`rounded-[6px] px-2.5 py-0.5 text-[11.5px] font-medium ${
                period === p
                  ? "bg-[var(--cf-raised)] text-[var(--cf-text)] shadow-2xs"
                  : "text-[var(--cf-text-50)] hover:text-[var(--cf-text)]"
              }`}
            >
              {p}
            </button>
          ))}
        </div>
      </header>

      <div className="cf-scroll flex-1 overflow-y-auto p-6 space-y-6">
        {/* Top Summary KPIs */}
        <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-3">
          <div className="cf-card rounded-[14px] p-4">
            <span className="text-[12px] text-[var(--cf-text-50)]">Unique visitors ({period})</span>
            <div className="mt-1 text-[26px] font-semibold text-[var(--cf-text)] tabular-nums">
              {visitors.toLocaleString()}
            </div>
            <span className="text-[11px] font-medium text-[#559a12]">▲ +24.3% vs prior period</span>
          </div>

          <div className="cf-card rounded-[14px] p-4">
            <span className="text-[12px] text-[var(--cf-text-50)]">Attributed revenue ({period})</span>
            <div className="mt-1 text-[26px] font-semibold text-[var(--cf-text)] tabular-nums">
              ${revenue.toLocaleString()}
            </div>
            <span className="text-[11px] font-medium text-[#559a12]">▲ +66.7% vs prior period</span>
          </div>

          <div className="cf-card rounded-[14px] p-4">
            <span className="text-[12px] text-[var(--cf-text-50)]">Checkout conversion rate</span>
            <div className="mt-1 text-[26px] font-semibold text-[var(--cf-text)] tabular-nums">
              {conversionRate}%
            </div>
            <span className="text-[11px] text-[var(--cf-text-50)]">Live on {company.domain}</span>
          </div>
        </div>

        {section !== "Search & SEO" && (
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {/* Daily Traffic Bars */}
            <div className="cf-card rounded-[14px] p-5 flex flex-col justify-between">
              <div className="flex items-center justify-between">
                <h3 className="text-[13.5px] font-semibold text-[var(--cf-text)]">
                  Traffic trend on {company.domain}
                </h3>
                <span className="font-mono-cf text-[11px] text-[var(--cf-text-50)]">{period}</span>
              </div>

              <div className="mt-6 flex h-[170px] items-end gap-3 border-b border-[var(--cf-border-subtle)] pb-2">
                {dailyBars.map((v, i) => {
                  const pct = Math.max(10, Math.round((v / maxBar) * 100));
                  return (
                    <div key={i} className="flex flex-1 flex-col items-center gap-1.5 h-full justify-end">
                      <span className="font-mono-cf text-[10px] text-[var(--cf-text-50)]">
                        {v.toLocaleString()}
                      </span>
                      <div
                        className="w-full rounded-t-[6px] bg-gradient-to-t from-[#1c6fd9] to-[#569cf8] transition-all duration-300"
                        style={{ height: `${pct}%` }}
                      />
                    </div>
                  );
                })}
              </div>
              <div className="mt-2 flex justify-between text-[10.5px] text-[var(--cf-text-40)]">
                <span>Start of window</span>
                <span>Today</span>
              </div>
            </div>

            {/* Sunflower Seed Phyllotaxis Attribution Chart (Signature Cofounder Analytics component!) */}
            <div className="cf-card rounded-[14px] p-5 flex flex-col justify-between">
              <div>
                <h3 className="text-[13.5px] font-semibold text-[var(--cf-text)]">
                  Acquisition channels
                </h3>
                <p className="text-[11.5px] text-[var(--cf-text-50)]">
                  Hover any channel or seed cluster to inspect source share
                </p>
              </div>

              <div className="my-4 flex flex-col sm:flex-row items-center gap-6">
                <SunflowerSeedPhyllotaxis
                  sources={company.metrics.sources}
                  activeSource={activeSource}
                  onSelectSource={setActiveSource}
                />

                <ul className="flex-1 w-full space-y-2.5">
                  {company.metrics.sources.map((src) => {
                    const scaled = Math.round(src.visitors * mult);
                    return (
                      <li
                        key={src.name}
                        onMouseEnter={() => setActiveSource(src.name)}
                        onMouseLeave={() => setActiveSource(null)}
                        className={`flex items-center justify-between rounded-[8px] px-2.5 py-1.5 text-[12.5px] cursor-pointer transition-colors ${
                          activeSource === src.name ? "bg-[var(--cf-well)]" : ""
                        }`}
                      >
                        <span className="flex items-center gap-2">
                          <span
                            className="size-2.5 rounded-full shrink-0"
                            style={{ backgroundColor: src.color }}
                          />
                          <span className="font-medium text-[var(--cf-text)]">{src.name}</span>
                        </span>
                        <span className="font-mono-cf text-[12px] text-[var(--cf-text-70)]">
                          {scaled.toLocaleString()}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              </div>
            </div>
          </div>
        )}

        {section === "Search & SEO" && (
          <div className="cf-card rounded-[14px] overflow-hidden">
            <div className="border-b border-[var(--cf-border-subtle)] px-4 py-3">
              <h3 className="text-[13.5px] font-semibold text-[var(--cf-text)]">
                Top Search Queries & Landing Pages
              </h3>
            </div>
            <table className="w-full text-left text-[12.5px]">
              <thead className="bg-[var(--cf-well)] text-[11px] uppercase tracking-wider text-[var(--cf-text-50)]">
                <tr>
                  <th className="px-4 py-2.5">Search Query</th>
                  <th className="px-4 py-2.5">Impressions</th>
                  <th className="px-4 py-2.5">Clicks</th>
                  <th className="px-4 py-2.5">Avg. Position</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--cf-border-subtle)]">
                {[
                  [`${company.name.toLowerCase()} preorder`, "4,820", "612", "1.2"],
                  ["hovering skateboard nyc", "9,410", "438", "3.4"],
                  ["electric commuter board brooklyn", "6,120", "289", "4.8"],
                  [`${company.domain} reviews`, "1,940", "204", "1.6"],
                ].map(([q, imp, clk, pos]) => (
                  <tr key={q}>
                    <td className="px-4 py-2.5 font-medium text-[var(--cf-text)]">{q}</td>
                    <td className="px-4 py-2.5 font-mono-cf text-[var(--cf-text-70)]">{imp}</td>
                    <td className="px-4 py-2.5 font-mono-cf text-[var(--cf-text-70)]">{clk}</td>
                    <td className="px-4 py-2.5 font-mono-cf text-[#2e9a4a]">{pos}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
