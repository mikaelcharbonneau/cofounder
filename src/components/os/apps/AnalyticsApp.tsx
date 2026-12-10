"use client";

import React, { useId, useRef, useState } from "react";
import { CompanyWorkspace } from "../../../lib/types";
import { AppHeader, AppPage, Card, table } from "../ui";

/** Channel colors in order: ink, accent, light accent, grey, then the chart palette. */
const CHANNEL_COLORS = [
  "var(--cf-ink)",
  "var(--cf-accent)",
  "color-mix(in srgb, var(--cf-accent) 45%, var(--cf-raised))",
  "var(--cf-text-30)",
  "var(--cf-chart-2)",
  "var(--cf-chart-3)",
  "var(--cf-chart-4)",
  "var(--cf-chart-5)",
];

const channelColor = (index: number) => CHANNEL_COLORS[index % CHANNEL_COLORS.length];

/** Donut of visitors by acquisition channel. Hovering a slice highlights it. */
function ChannelDonut({
  sources,
  mult,
  activeSource,
  onSelectSource,
}: {
  sources: { name: string; visitors: number }[];
  mult: number;
  activeSource: string | null;
  onSelectSource: (name: string | null) => void;
}) {
  const total = Math.max(
    1,
    sources.reduce((a, b) => a + b.visitors, 0)
  );
  const gap = sources.length > 1 ? 0.6 : 0;
  const shares = sources.map((src) => (src.visitors / total) * 100);
  const slices = sources.map((src, i) => {
    const start = shares.slice(0, i).reduce((a, b) => a + b, 0);
    return { src, color: channelColor(i), share: shares[i], offset: (125 - start) % 100 };
  });
  const active = slices.find((s) => s.src.name === activeSource) ?? null;

  return (
    <div className="relative size-[148px] shrink-0">
      <svg
        viewBox="0 0 42 42"
        className="size-full select-none"
        role="img"
        aria-label={`Visitors by source: ${sources
          .map((s) => `${s.name} ${Math.round(s.visitors * mult).toLocaleString()}`)
          .join(", ")}`}
      >
        <circle cx="21" cy="21" r="15.915" fill="none" stroke="var(--cf-well)" strokeWidth="7" />
        {slices.map(({ src, color, share, offset }) => {
          const dimmed = activeSource !== null && activeSource !== src.name;
          return (
            <circle
              key={src.name}
              cx="21"
              cy="21"
              r="15.915"
              fill="none"
              stroke={color}
              strokeWidth={activeSource === src.name ? 8 : 7}
              strokeDasharray={`${Math.max(0, share - gap)} ${100 - Math.max(0, share - gap)}`}
              strokeDashoffset={offset}
              opacity={dimmed ? 0.25 : 1}
              className="cursor-pointer transition-[opacity,stroke-width] duration-150"
              onMouseEnter={() => onSelectSource(src.name)}
              onMouseLeave={() => onSelectSource(null)}
            />
          );
        })}
      </svg>
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center"
      >
        <span className="font-display text-[19px] font-semibold leading-none tabular-nums text-[var(--cf-text)]">
          {active
            ? `${Math.round(active.share)}%`
            : Math.round(sources.reduce((a, b) => a + b.visitors, 0) * mult).toLocaleString()}
        </span>
        <span className="mt-1 text-[11px] text-[var(--cf-text-50)]">{active ? "of visitors" : "visitors"}</span>
      </div>
    </div>
  );
}

const SECTIONS = ["Overview", "Sources", "Search & SEO"] as const;

export function AnalyticsApp({ company }: { company: CompanyWorkspace }) {
  const [period, setPeriod] = useState<"7 days" | "30 days" | "90 days">("7 days");
  const [section, setSection] = useState<"Overview" | "Sources" | "Search & SEO">("Overview");
  const [activeSource, setActiveSource] = useState<string | null>(null);
  const tabsId = useId();
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);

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

  const sourceTotal = Math.max(
    1,
    company.metrics.sources.reduce((a, b) => a + b.visitors, 0)
  );

  /** Arrow keys, Home and End move between the section tabs. */
  const handleTabKey = (e: React.KeyboardEvent<HTMLButtonElement>, index: number) => {
    let next = -1;
    if (e.key === "ArrowRight") next = (index + 1) % SECTIONS.length;
    else if (e.key === "ArrowLeft") next = (index - 1 + SECTIONS.length) % SECTIONS.length;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = SECTIONS.length - 1;
    if (next < 0) return;
    e.preventDefault();
    setSection(SECTIONS[next]);
    tabRefs.current[next]?.focus();
  };

  const kpiLabel = "text-[13px] text-[var(--cf-text-70)]";
  const kpiValue =
    "font-display text-[28px] font-semibold leading-tight tracking-[-0.02em] tabular-nums text-[var(--cf-text)]";
  const kpiNote = "text-[12px] text-[var(--cf-text-50)]";

  return (
    <AppPage className="@container">
      <AppHeader
        title="Analytics"
        subtitle={
          <>
            Traffic and revenue on <span className="font-mono-cf text-[13px]">{company.domain}</span>
          </>
        }
        actions={
          <div
            role="group"
            aria-label="Period"
            className="flex gap-[3px] rounded-[10px] bg-[var(--cf-border-subtle)] p-[3px]"
          >
            {(["7 days", "30 days", "90 days"] as const).map((p) => (
              <button
                key={p}
                type="button"
                aria-pressed={period === p}
                onClick={() => setPeriod(p)}
                className={`h-8 rounded-[8px] px-3 text-[13px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--cf-ring)] ${
                  period === p
                    ? "bg-[var(--cf-raised)] font-semibold text-[var(--cf-text)] shadow-[var(--cf-shadow-raised)]"
                    : "font-medium text-[var(--cf-text-70)] hover:text-[var(--cf-text)]"
                }`}
              >
                {p}
              </button>
            ))}
          </div>
        }
      />

      <div
        role="tablist"
        aria-label="Analytics sections"
        className="cf-scroll flex gap-[22px] overflow-x-auto border-b border-[var(--cf-border)]"
      >
        {SECTIONS.map((sec, i) => {
          const selected = section === sec;
          return (
            <button
              key={sec}
              ref={(el) => {
                tabRefs.current[i] = el;
              }}
              id={`${tabsId}-tab-${i}`}
              type="button"
              role="tab"
              aria-selected={selected}
              aria-controls={`${tabsId}-panel`}
              tabIndex={selected ? 0 : -1}
              onClick={() => setSection(sec)}
              onKeyDown={(e) => handleTabKey(e, i)}
              className={`-mb-px h-[38px] shrink-0 whitespace-nowrap border-b-2 px-0.5 text-[13.5px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--cf-ring)] ${
                selected
                  ? "border-[var(--cf-text)] font-semibold text-[var(--cf-text)]"
                  : "border-transparent font-medium text-[var(--cf-text-70)] hover:text-[var(--cf-text)]"
              }`}
            >
              {sec}
            </button>
          );
        })}
      </div>

      <div
        id={`${tabsId}-panel`}
        role="tabpanel"
        aria-labelledby={`${tabsId}-tab-${SECTIONS.indexOf(section)}`}
        className="flex flex-col gap-3.5"
      >
        {/* Top summary KPIs */}
        <div className="grid grid-cols-1 gap-3.5 @xl:grid-cols-3">
          <Card className="flex flex-col gap-1.5 px-[18px] py-4">
            <span className={kpiLabel}>Unique visitors</span>
            <span className={kpiValue}>{visitors.toLocaleString()}</span>
            <span className={kpiNote}>
              <b className="font-semibold text-[var(--cf-green)]">+24.3%</b> vs. previous {period}
            </span>
          </Card>

          <Card className="flex flex-col gap-1.5 px-[18px] py-4">
            <span className={kpiLabel}>Attributed revenue</span>
            <span className={kpiValue}>${revenue.toLocaleString()}</span>
            <span className={kpiNote}>
              <b className="font-semibold text-[var(--cf-green)]">+66.7%</b> vs. previous {period}
            </span>
          </Card>

          <Card className="flex flex-col gap-1.5 px-[18px] py-4">
            <span className={kpiLabel}>Checkout conversion rate</span>
            <span className={kpiValue}>{conversionRate}%</span>
            <span className={kpiNote}>
              Live on <span className="font-mono-cf">{company.domain}</span>
            </span>
          </Card>
        </div>

        {section !== "Search & SEO" && (
          <>
            {/* Daily traffic bars */}
            <Card aria-label="Traffic trend" className="flex flex-col gap-3.5 px-[18px] py-4">
              <div className="flex items-baseline justify-between gap-3">
                <h2 className="m-0 text-[15px] font-semibold text-[var(--cf-text)]">Traffic trend</h2>
                <span className="text-[12.5px] text-[var(--cf-text-50)]">Last {period}</span>
              </div>

              <div
                role="img"
                aria-label={`Visitors per day, oldest first: ${dailyBars
                  .map((v) => v.toLocaleString())
                  .join(", ")}`}
                className="grid h-[150px] items-end gap-2 border-b border-[var(--cf-border)] @md:gap-3.5"
                style={{ gridTemplateColumns: `repeat(${Math.max(1, dailyBars.length)}, minmax(0, 1fr))` }}
              >
                {dailyBars.map((v, i) => {
                  const pct = Math.max(10, Math.round((v / maxBar) * 100));
                  const today = i === dailyBars.length - 1;
                  return (
                    <div key={i} className="flex min-w-0 flex-col items-center gap-1.5">
                      <span
                        className={`whitespace-nowrap text-[10.5px] tabular-nums @md:text-[11.5px] ${
                          today ? "font-semibold text-[var(--cf-text)]" : "text-[var(--cf-text-70)]"
                        }`}
                      >
                        {v.toLocaleString()}
                      </span>
                      <div
                        className={`w-full rounded-t-[6px] transition-[height] duration-300 ${
                          today ? "bg-[var(--cf-ink)]" : "bg-[var(--cf-accent)]"
                        }`}
                        style={{ height: Math.round(pct * 1.2) }}
                      />
                    </div>
                  );
                })}
              </div>
              <div
                aria-hidden="true"
                className="-mt-1.5 flex justify-between text-[11.5px] text-[var(--cf-text-50)]"
              >
                <span>Start of window</span>
                <span>Today</span>
              </div>
            </Card>

            {/* Acquisition channels */}
            <Card aria-label="Acquisition channels" className="flex flex-col gap-3 px-[18px] py-4">
              <div className="flex flex-col gap-0.5">
                <h2 className="m-0 text-[15px] font-semibold text-[var(--cf-text)]">Acquisition channels</h2>
                <p className="m-0 text-[12.5px] text-[var(--cf-text-50)]">
                  Hover a channel to see its share of visitors
                </p>
              </div>

              <div className="flex flex-col items-center gap-5 @md:flex-row @md:items-center">
                <ChannelDonut
                  sources={company.metrics.sources}
                  mult={mult}
                  activeSource={activeSource}
                  onSelectSource={setActiveSource}
                />

                <ul className="m-0 flex w-full max-w-[560px] min-w-0 flex-1 list-none flex-col gap-1 p-0">
                  {company.metrics.sources.map((src, i) => {
                    const scaled = Math.round(src.visitors * mult);
                    return (
                      <li
                        key={src.name}
                        onMouseEnter={() => setActiveSource(src.name)}
                        onMouseLeave={() => setActiveSource(null)}
                        className={`flex cursor-pointer items-center gap-2 rounded-[8px] px-2.5 py-1.5 text-[13px] transition-colors ${
                          activeSource === src.name ? "bg-[var(--cf-well)]" : ""
                        }`}
                      >
                        <span
                          aria-hidden="true"
                          className="size-[9px] shrink-0 rounded-[3px]"
                          style={{ background: channelColor(i) }}
                        />
                        <span className="min-w-0 flex-1 text-[var(--cf-text-90)]">{src.name}</span>
                        <span className="tabular-nums text-[var(--cf-text-50)]">
                          {Math.round((src.visitors / sourceTotal) * 100)}%
                        </span>
                        <span className="min-w-[56px] text-right font-semibold tabular-nums text-[var(--cf-text)]">
                          {scaled.toLocaleString()}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              </div>
            </Card>
          </>
        )}

        {section === "Search & SEO" && (
          <Card aria-label="Top search queries" className="overflow-hidden">
            <h2 className="m-0 px-4 pb-2.5 pt-3.5 text-[15px] font-semibold text-[var(--cf-text)]">
              Top search queries
            </h2>
            <div className="cf-scroll overflow-x-auto border-t border-[var(--cf-border-subtle)]">
              <table className={`${table.table} min-w-[520px]`}>
                <thead>
                  <tr>
                    <th scope="col" className={`${table.th} w-[52%]`}>Search query</th>
                    <th scope="col" className={`${table.th} text-right`}>Impressions</th>
                    <th scope="col" className={`${table.th} text-right`}>Clicks</th>
                    <th scope="col" className={`${table.th} text-right`}>Avg. position</th>
                  </tr>
                </thead>
                <tbody>
                  {[
                    [`${company.name.toLowerCase()} preorder`, "4,820", "612", "1.2"],
                    ["hovering skateboard nyc", "9,410", "438", "3.4"],
                    ["electric commuter board brooklyn", "6,120", "289", "4.8"],
                    [`${company.domain} reviews`, "1,940", "204", "1.6"],
                  ].map(([q, imp, clk, pos]) => (
                    <tr key={q} className={`${table.row} [&:last-child>th]:border-b-0`}>
                      <th scope="row" className={`${table.td} font-medium text-[var(--cf-text)]`}>
                        {q}
                      </th>
                      <td className={`${table.td} text-right tabular-nums`}>{imp}</td>
                      <td className={`${table.td} text-right tabular-nums`}>{clk}</td>
                      <td className={`${table.td} text-right tabular-nums`}>{pos}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        )}
      </div>
    </AppPage>
  );
}
