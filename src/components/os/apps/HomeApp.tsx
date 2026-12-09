"use client";

import React, { useState } from "react";
import { ArrowRight, CheckCircle2, Circle, Clock, FileText, Sparkles } from "lucide-react";
import { AppViewId, CompanyWorkspace, RoadmapMilestone } from "../../../lib/types";

function SmoothSparkline({
  values,
  color = "#559a12",
  labels,
  prefix = "",
  suffix = "",
}: {
  values: number[];
  color?: string;
  labels: string[];
  prefix?: string;
  suffix?: string;
}) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const max = Math.max(...values, 1);
  const min = Math.min(...values, 0);
  const range = Math.max(max - min, 1);

  const width = 260;
  const height = 74;
  const padX = 8;
  const padY = 12;

  const pts = values.map((v, i) => {
    const x = padX + (i / Math.max(1, values.length - 1)) * (width - padX * 2);
    const y = height - padY - ((v - min) / range) * (height - padY * 2);
    return { x, y, v };
  });

  const d = pts
    .map((p, i) => `${i === 0 ? "M" : "L"} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
    .join(" ");

  const last = pts[pts.length - 1];
  const active = hoverIdx !== null ? pts[hoverIdx] : null;

  return (
    <div className="relative mt-3 select-none">
      {active && hoverIdx !== null && (
        <div className="absolute -top-6 right-0 rounded-full bg-[var(--cf-well)] px-2 py-0.5 text-[10.5px] font-medium text-[var(--cf-text-80)] border border-[var(--cf-border-subtle)]">
          {labels[hoverIdx]}: {prefix}
          {active.v.toLocaleString()}
          {suffix}
        </div>
      )}
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full h-[74px] overflow-visible"
        onMouseLeave={() => setHoverIdx(null)}
      >
        <line
          x1={0}
          y1={height - 4}
          x2={width}
          y2={height - 4}
          stroke="var(--cf-border-subtle)"
          strokeWidth="1"
        />
        <path
          d={d}
          fill="none"
          stroke={color}
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        {last && <circle cx={last.x} cy={last.y} r="3" fill={color} />}
        {active && (
          <circle
            cx={active.x}
            cy={active.y}
            r="4"
            fill="var(--cf-raised)"
            stroke={color}
            strokeWidth="2"
          />
        )}
        {pts.map((p, idx) => (
          <rect
            key={idx}
            x={p.x - width / values.length / 2}
            y={0}
            width={width / values.length}
            height={height}
            fill="transparent"
            className="cursor-pointer"
            onMouseEnter={() => setHoverIdx(idx)}
          />
        ))}
      </svg>
    </div>
  );
}

function DotMatrixVisitorsChart({ buckets }: { buckets: number[][] }) {
  const [hoverText, setHoverText] = useState<string | null>(null);
  const flat = buckets.flat();
  const maxVal = Math.max(...flat, 100);
  const maxDots = 7;

  return (
    <div className="relative mt-3 select-none">
      {hoverText && (
        <div className="absolute -top-6 right-0 rounded-full bg-[var(--cf-well)] px-2 py-0.5 text-[10.5px] font-medium text-[var(--cf-text-80)] border border-[var(--cf-border-subtle)]">
          {hoverText}
        </div>
      )}
      <div
        className="flex h-[74px] items-end justify-between gap-[3px] border-b border-[var(--cf-border-subtle)] pb-1.5 px-1"
        onMouseLeave={() => setHoverText(null)}
      >
        {buckets.map((dayBuckets, dayIdx) =>
          dayBuckets.map((val, slotIdx) => {
            const filled = Math.max(1, Math.round((val / maxVal) * maxDots));
            const dayLabel = dayIdx === 6 ? "Today" : `${6 - dayIdx}d ago`;
            const slotLabel = slotIdx === 0 ? "12–8 AM" : slotIdx === 1 ? "8 AM–4 PM" : "4 PM–12 AM";
            return (
              <button
                key={`${dayIdx}-${slotIdx}`}
                type="button"
                aria-label={`${dayLabel}, ${slotLabel}: ${val} page visitors`}
                onMouseEnter={() => setHoverText(`${dayLabel} (${slotLabel}): ${val} visitors`)}
                className="flex flex-col-reverse gap-[3px] items-center flex-1 py-0.5 focus:outline-none"
              >
                {Array.from({ length: maxDots }, (_, dotIdx) => (
                  <span
                    key={dotIdx}
                    className={`size-[4.5px] rounded-full transition-colors ${
                      dotIdx < filled
                        ? dotIdx >= filled - 1
                          ? "bg-[#559a12]"
                          : "bg-[#88b948]"
                        : "bg-[var(--cf-border-subtle)]"
                    }`}
                  />
                ))}
              </button>
            );
          })
        )}
      </div>
    </div>
  );
}

export function HomeApp({
  company,
  onNavigate,
}: {
  company: CompanyWorkspace;
  onNavigate: (app: AppViewId) => void;
}) {
  const [selectedMilestone, setSelectedMilestone] = useState<RoadmapMilestone | null>(null);

  const rev7dTotal = company.metrics.revenue7d.reduce((a, b) => a + b, 0);
  const revDelta = rev7dTotal - company.metrics.revenuePrev7dTotal;
  const revPct =
    company.metrics.revenuePrev7dTotal > 0
      ? ((revDelta / company.metrics.revenuePrev7dTotal) * 100).toFixed(1)
      : rev7dTotal > 0
        ? "100.0"
        : "0.0";

  const vis7dTotal = company.metrics.visitors7d.flat().reduce((a, b) => a + b, 0);
  const visDelta = vis7dTotal - company.metrics.visitorsPrev7dTotal;
  const visPct =
    company.metrics.visitorsPrev7dTotal > 0
      ? ((visDelta / company.metrics.visitorsPrev7dTotal) * 100).toFixed(1)
      : vis7dTotal > 0
        ? "100.0"
        : "0.0";

  const units30dTotal = company.metrics.units30d.reduce((a, b) => a + b, 0);
  const unitsDelta = units30dTotal - company.metrics.unitsPrev30dTotal;
  const unitsPct =
    company.metrics.unitsPrev30dTotal > 0
      ? ((unitsDelta / company.metrics.unitsPrev30dTotal) * 100).toFixed(1)
      : units30dTotal > 0
        ? "100.0"
        : "0.0";

  const stages: ("Idea stage" | "Initial stage" | "Identity stage" | "Growth stage")[] = [
    "Idea stage",
    "Initial stage",
    "Identity stage",
    "Growth stage",
  ];

  const groupedStages = stages
    .map((stageName) => ({
      name: stageName,
      items: company.roadmap.filter((m) => m.stage === stageName),
    }))
    .filter((g) => g.items.length > 0);

  return (
    <div className="cf-scroll h-full overflow-y-auto px-5 py-6 md:px-8 md:py-7 space-y-6">
      {/* Greeting Header (Exact from Home App) */}
      <header className="space-y-1">
        <h1 className="text-[24px] md:text-[26px] font-medium tracking-[-0.02em] text-[var(--cf-text)]">
          Good morning, {company.founderName}
        </h1>
        <p className="text-[13.5px] text-[var(--cf-text-70)]">
          I’m on <strong className="font-semibold text-[var(--cf-text)]">{company.goalTitle}</strong> —{" "}
          {company.statusSummary}
        </p>
      </header>

      {/* 3 Metric Cards: Revenue, Page visitors, Units sold */}
      <section className="grid grid-cols-1 gap-3.5 lg:grid-cols-3" aria-label="Key metrics">
        {/* Card 1: Revenue */}
        <div
          onClick={() => onNavigate("wallet")}
          className="cf-card cursor-pointer rounded-[14px] p-4 transition-shadow hover:shadow-md"
        >
          <div className="text-[12px] font-medium text-[var(--cf-text-70)]">Revenue</div>
          <div className="mt-1 text-[26px] font-medium tracking-[-0.02em] text-[var(--cf-text)] tabular-nums">
            ${rev7dTotal.toLocaleString()}
          </div>
          <div className="mt-0.5 flex items-center gap-1 text-[11px]">
            <span className="font-semibold text-[#559a12]">
              ▲ +${Math.max(0, revDelta).toLocaleString()} ({revPct}%)
            </span>
            <span className="text-[var(--cf-text-50)]">vs. previous 7 days</span>
          </div>
          <SmoothSparkline
            values={company.metrics.revenue7d}
            color="#559a12"
            prefix="$"
            labels={["6d ago", "5d ago", "4d ago", "3d ago", "2d ago", "Yesterday", "Today"]}
          />
          <div className="mt-1 flex justify-between text-[10px] text-[var(--cf-text-40)]">
            <span>6 days ago</span>
            <span>Today</span>
          </div>
        </div>

        {/* Card 2: Page visitors */}
        <div
          onClick={() => onNavigate("analytics")}
          className="cf-card cursor-pointer rounded-[14px] p-4 transition-shadow hover:shadow-md"
        >
          <div className="text-[12px] font-medium text-[var(--cf-text-70)]">Page visitors</div>
          <div className="mt-1 text-[26px] font-medium tracking-[-0.02em] text-[var(--cf-text)] tabular-nums">
            {vis7dTotal.toLocaleString()}
          </div>
          <div className="mt-0.5 flex items-center gap-1 text-[11px]">
            <span className="font-semibold text-[#559a12]">
              ▲ +{Math.max(0, visDelta).toLocaleString()} ({visPct}%)
            </span>
            <span className="text-[var(--cf-text-50)]">vs. previous 7 days</span>
          </div>
          <DotMatrixVisitorsChart buckets={company.metrics.visitors7d} />
          <div className="mt-1 flex justify-between text-[10px] text-[var(--cf-text-40)]">
            <span>6 days ago</span>
            <span>Today</span>
          </div>
        </div>

        {/* Card 3: Units sold */}
        <div
          onClick={() => onNavigate("wallet")}
          className="cf-card cursor-pointer rounded-[14px] p-4 transition-shadow hover:shadow-md"
        >
          <div className="text-[12px] font-medium text-[var(--cf-text-70)]">Units sold</div>
          <div className="mt-1 text-[26px] font-medium tracking-[-0.02em] text-[var(--cf-text)] tabular-nums">
            {units30dTotal.toLocaleString()}
          </div>
          <div className="mt-0.5 flex items-center gap-1 text-[11px]">
            <span className="font-semibold text-[#559a12]">
              ▲ +{Math.max(0, unitsDelta).toLocaleString()} ({unitsPct}%)
            </span>
            <span className="text-[var(--cf-text-50)]">vs. previous 30 days</span>
          </div>
          <SmoothSparkline
            values={company.metrics.units30d}
            color="#559a12"
            suffix=" units"
            labels={company.metrics.units30d.map((_, i) =>
              i === 29 ? "Today" : `${29 - i}d ago`
            )}
          />
          <div className="mt-1 flex justify-between text-[10px] text-[var(--cf-text-40)]">
            <span>29 days ago</span>
            <span>Today</span>
          </div>
        </div>
      </section>

      {/* Company Launch Roadmap Dotted Canvas */}
      <section className="cf-card rounded-[14px] overflow-hidden">
        <div className="flex items-center justify-between border-b border-[var(--cf-border-subtle)] px-4 py-3">
          <div className="flex items-center gap-2.5">
            <h2 className="text-[13.5px] font-semibold text-[var(--cf-text)]">
              {company.name} Launch Roadmap
            </h2>
            <span className="rounded-full bg-[var(--cf-well)] px-2 py-0.5 text-[11px] font-medium text-[var(--cf-text-70)]">
              {company.roadmap.filter((r) => r.status === "done").length}/{company.roadmap.length} milestones
            </span>
          </div>
          <button
            type="button"
            onClick={() => onNavigate("roadmap")}
            className="text-[12px] font-medium text-[var(--cf-blue)] hover:underline"
          >
            Open full roadmap →
          </button>
        </div>

        <div className="cf-dot-grid p-4">
          <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2 xl:grid-cols-4">
            {groupedStages.map((stage) => {
              const doneCount = stage.items.filter((i) => i.status === "done").length;
              return (
                <div
                  key={stage.name}
                  className="rounded-[12px] border border-[var(--cf-border-subtle)] bg-[var(--cf-surface)]/85 backdrop-blur-xs p-3 space-y-2.5"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-mono-cf rounded-full bg-[var(--cf-well)] px-2.5 py-0.5 text-[10.5px] text-[var(--cf-text-70)] border border-[var(--cf-border-subtle)]">
                      {stage.name}
                    </span>
                    <span className="font-mono-cf text-[10.5px] text-[var(--cf-text-50)]">
                      {doneCount}/{stage.items.length}
                    </span>
                  </div>

                  <div className="space-y-2">
                    {stage.items.map((node) => {
                      const active = selectedMilestone?.key === node.key;
                      return (
                        <button
                          key={node.key}
                          type="button"
                          onClick={() =>
                            setSelectedMilestone(active ? null : node)
                          }
                          className={`w-full rounded-[10px] border p-2.5 text-left transition-all ${
                            active
                              ? "border-[var(--cf-blue)] bg-[var(--cf-raised)] shadow-sm"
                              : "border-[var(--cf-border-subtle)] bg-[var(--cf-raised)] hover:border-[var(--cf-border)]"
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <p className="truncate text-[12.5px] font-medium text-[var(--cf-text)]">
                                {node.title}
                              </p>
                              <span className="text-[11px] text-[var(--cf-text-50)]">
                                {node.roleLabel}
                              </span>
                            </div>
                            {node.status === "done" ? (
                              <CheckCircle2 className="size-4 shrink-0 text-[#2e9a4a] mt-0.5" />
                            ) : node.status === "active" ? (
                              <Clock className="size-4 shrink-0 text-[#1c6fd9] mt-0.5" />
                            ) : (
                              <Circle className="size-4 shrink-0 text-[var(--cf-text-30)] mt-0.5" />
                            )}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>

          {selectedMilestone && (
            <div className="mt-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-[11px] border border-[var(--cf-border)] bg-[var(--cf-raised)] p-3.5 shadow-xs">
              <div className="space-y-0.5">
                <div className="flex items-center gap-2">
                  <span className="text-[13px] font-semibold text-[var(--cf-text)]">
                    {selectedMilestone.title}
                  </span>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                      selectedMilestone.status === "done"
                        ? "bg-[#2e9a4a]/15 text-[#2e9a4a]"
                        : "bg-[#1c6fd9]/15 text-[#1c6fd9]"
                    }`}
                  >
                    {selectedMilestone.status === "done" ? "Completed" : "In progress"}
                  </span>
                </div>
                <p className="text-[12px] text-[var(--cf-text-70)]">
                  {selectedMilestone.detail}
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate(selectedMilestone.app)}
                className="cf-glass-btn inline-flex shrink-0 items-center gap-1.5 rounded-[8px] px-3 py-1.5 text-[12px] font-medium"
              >
                <span>Open app</span>
                <ArrowRight className="size-3.5" />
              </button>
            </div>
          )}
        </div>
      </section>

      {/* Bottom Two-Column Split: Active Tasks & Recent in Library */}
      <section className="grid grid-cols-1 gap-3.5 lg:grid-cols-2">
        <div className="cf-card rounded-[14px] p-4">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-[13.5px] font-semibold text-[var(--cf-text)]">
              Recent Agent Activity & Tasks
            </h2>
            <button
              type="button"
              onClick={() => onNavigate("tasks")}
              className="text-[12px] font-medium text-[var(--cf-blue)] hover:underline"
            >
              View all ({company.tasks.length})
            </button>
          </div>
          <ul className="divide-y divide-[var(--cf-border-subtle)]">
            {company.tasks.slice(0, 4).map((tk) => (
              <li key={tk.id} className="py-2.5 first:pt-0 last:pb-0">
                <button
                  type="button"
                  onClick={() => onNavigate(tk.linkedApp || "tasks")}
                  className="flex w-full items-center justify-between gap-3 text-left group"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Sparkles
                      className={`size-3.5 shrink-0 ${
                        tk.status === "Done" ? "text-[#2e9a4a]" : "text-[#1c6fd9]"
                      }`}
                    />
                    <span className="truncate text-[12.5px] font-medium text-[var(--cf-text)] group-hover:text-[var(--cf-blue)]">
                      {tk.title}
                    </span>
                  </div>
                  <span className="shrink-0 rounded-full bg-[var(--cf-well)] px-2 py-0.5 text-[10.5px] text-[var(--cf-text-70)]">
                    {tk.status}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </div>

        <div className="cf-card rounded-[14px] p-4">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-[13.5px] font-semibold text-[var(--cf-text)]">
              Recent in Library
            </h2>
            <button
              type="button"
              onClick={() => onNavigate("files")}
              className="text-[12px] font-medium text-[var(--cf-blue)] hover:underline"
            >
              View all
            </button>
          </div>
          <ul className="divide-y divide-[var(--cf-border-subtle)]">
            {company.files.slice(0, 4).map((fl) => (
              <li key={fl.id} className="py-2.5 first:pt-0 last:pb-0">
                <button
                  type="button"
                  onClick={() => onNavigate("files")}
                  className="flex w-full items-center justify-between gap-3 text-left group"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <FileText className="size-4 shrink-0 text-[var(--cf-text-50)]" />
                    <span className="truncate text-[12.5px] font-medium text-[var(--cf-text)] group-hover:text-[var(--cf-blue)]">
                      {fl.name}
                    </span>
                    <span className="rounded bg-[var(--cf-well)] px-1.5 py-0.5 text-[10px] text-[var(--cf-text-50)]">
                      {fl.folder}
                    </span>
                  </div>
                  <time className="shrink-0 text-[11px] text-[var(--cf-text-40)]">
                    {fl.updatedAt}
                  </time>
                </button>
              </li>
            ))}
          </ul>
        </div>
      </section>
    </div>
  );
}
