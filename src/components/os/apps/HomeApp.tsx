"use client";

import React, { useId, useState } from "react";
import {
  ArrowRight,
  CheckCircle2,
  Circle,
  Clock,
  FileText,
  Mail,
  MessageCircle,
  Sparkles,
  SquareCheck,
  Wallet,
} from "lucide-react";
import {
  AppViewId,
  CompanyTask,
  CompanyWorkspace,
  MailMessage,
  MailThread,
  RoadmapMilestone,
} from "../../../lib/types";
import { AppHeader, AppPage, Badge, Card, CardTitle, Eyebrow, IconTile, btn, type Tone } from "../ui";

/** Focus ring shared by the clickable rows on this page. */
const focusRing =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--cf-ring)]";

/** Hover label shown above a chart. */
function ChartTooltip({ children }: { children: React.ReactNode }) {
  return (
    <div className="pointer-events-none absolute -top-7 right-0 z-10 whitespace-nowrap rounded-[7px] border border-[var(--cf-border)] bg-[var(--cf-raised)] px-2 py-0.5 text-[11.5px] font-medium tabular-nums text-[var(--cf-text-80)] shadow-[var(--cf-shadow-raised)]">
      {children}
    </div>
  );
}

function SmoothSparkline({
  values,
  color = "var(--cf-chart-1)",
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
  const gradientId = `spark${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const max = Math.max(...values, 1);
  const min = Math.min(...values, 0);
  const range = Math.max(max - min, 1);

  const width = 260;
  const height = 60;
  const padX = 4;
  const padY = 8;

  const pts = values.map((v, i) => {
    const x = padX + (i / Math.max(1, values.length - 1)) * (width - padX * 2);
    const y = height - padY - ((v - min) / range) * (height - padY * 2);
    return { x, y, v };
  });

  const d = pts
    .map((p, i) => `${i === 0 ? "M" : "L"} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
    .join(" ");

  const first = pts[0];
  const last = pts[pts.length - 1];
  const area =
    first && last ? `${d} L ${last.x.toFixed(1)} ${height - 2} L ${first.x.toFixed(1)} ${height - 2} Z` : "";
  const active = hoverIdx !== null ? pts[hoverIdx] : null;

  return (
    <div className="relative select-none">
      {active && hoverIdx !== null && (
        <ChartTooltip>
          {labels[hoverIdx]}: {prefix}
          {active.v.toLocaleString()}
          {suffix}
        </ChartTooltip>
      )}
      <svg
        aria-hidden="true"
        viewBox={`0 0 ${width} ${height}`}
        className="h-[60px] w-full overflow-visible"
        onMouseLeave={() => setHoverIdx(null)}
      >
        <defs>
          <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" style={{ stopColor: color, stopOpacity: 0.16 }} />
            <stop offset="100%" style={{ stopColor: color, stopOpacity: 0 }} />
          </linearGradient>
        </defs>
        <line
          x1={0}
          y1={height - 2}
          x2={width}
          y2={height - 2}
          stroke="var(--cf-border-subtle)"
          strokeWidth="1"
        />
        {area && <path d={area} fill={`url(#${gradientId})`} stroke="none" />}
        <path
          d={d}
          fill="none"
          stroke={color}
          strokeWidth="2"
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
    <div className="relative select-none">
      {hoverText && <ChartTooltip>{hoverText}</ChartTooltip>}
      <div
        className="flex h-[60px] items-end justify-between gap-[3px] border-b border-[var(--cf-border-subtle)] px-0.5 pb-1"
        onMouseLeave={() => setHoverText(null)}
      >
        {buckets.map((dayBuckets, dayIdx) =>
          dayBuckets.map((val, slotIdx) => {
            const filled = Math.max(1, Math.round((val / maxVal) * maxDots));
            const dayLabel = dayIdx === 6 ? "Today" : `${6 - dayIdx}d ago`;
            const slotLabel = slotIdx === 0 ? "12–8 AM" : slotIdx === 1 ? "8 AM–4 PM" : "4 PM–12 AM";
            const text = `${dayLabel} (${slotLabel}): ${val} visitors`;
            return (
              <button
                key={`${dayIdx}-${slotIdx}`}
                type="button"
                aria-label={`${dayLabel}, ${slotLabel}: ${val} page visitors`}
                onMouseEnter={() => setHoverText(text)}
                onFocus={() => setHoverText(text)}
                onBlur={() => setHoverText(null)}
                className={`flex flex-1 flex-col-reverse items-center gap-[3px] rounded-[3px] py-0.5 ${focusRing}`}
              >
                {Array.from({ length: maxDots }, (_, dotIdx) => (
                  <span
                    key={dotIdx}
                    className={`size-[4.5px] rounded-full transition-colors ${
                      dotIdx < filled
                        ? dotIdx >= filled - 1
                          ? "bg-[var(--cf-chart-1)]"
                          : "bg-[var(--cf-chart-1)]/45"
                        : "bg-[var(--cf-border)]"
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

/** "+1,234" / "−1,234", with an optional prefix after the sign ("+$1,234"). */
function signed(n: number, prefix = "") {
  return `${n < 0 ? "−" : "+"}${prefix}${Math.abs(n).toLocaleString()}`;
}

/**
 * One metric card. The whole card opens its app on click (as before); the label is
 * also a real button so keyboard users can reach it, and its click bubbles to the card.
 */
function MetricCard({
  label,
  appLabel,
  value,
  pct,
  compare,
  axisStart,
  onOpen,
  children,
}: {
  label: string;
  appLabel: string;
  value: string;
  pct: string;
  compare: string;
  axisStart: string;
  onOpen: () => void;
  children: React.ReactNode;
}) {
  const up = Number(pct) >= 0;
  return (
    <Card
      as="div"
      onClick={onOpen}
      className="flex min-w-0 cursor-pointer flex-col gap-2 px-[18px] py-4 transition-colors hover:border-[var(--cf-border-strong)]"
    >
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          className={`min-w-0 truncate rounded-[4px] text-left text-[13px] text-[var(--cf-text-70)] hover:text-[var(--cf-text)] ${focusRing}`}
        >
          {label}
          <span className="sr-only">, open {appLabel}</span>
        </button>
        <Badge tone={up ? "success" : "danger"}>
          {up ? "+" : ""}
          {pct}%
        </Badge>
      </div>
      <span className="font-display text-[26px] font-semibold leading-tight tracking-[-0.02em] tabular-nums text-[var(--cf-text)]">
        {value}
      </span>
      <div className="mt-1">{children}</div>
      <div className="flex justify-between text-[11.5px] text-[var(--cf-text-50)]">
        <span>{axisStart}</span>
        <span>Today</span>
      </div>
      <span className="text-[12px] text-[var(--cf-text-50)]">{compare}</span>
    </Card>
  );
}

function lastOutgoing(thread: MailThread): MailMessage | undefined {
  for (let i = thread.messages.length - 1; i >= 0; i--) {
    if (thread.messages[i].outgoing) return thread.messages[i];
  }
  return undefined;
}

function money(cents: number) {
  return (cents / 100).toLocaleString("en-US", { style: "currency", currency: "USD" });
}

type NeedsItem = {
  key: string;
  title: string;
  detail: string;
  app: AppViewId;
  tone: Tone;
  icon: React.ReactNode;
};

const NEEDS_LIMIT = 5;

/** Things waiting on the founder, built from what the workspace already holds. */
function buildNeeds(company: CompanyWorkspace): NeedsItem[] {
  const items: NeedsItem[] = [];
  const icon = "size-4";

  const listed = new Set<string>();

  for (const t of company.mail) {
    const awaiting = lastOutgoing(t)?.status === "awaiting_approval";
    if (awaiting || t.folder === "Drafts") {
      listed.add(t.id);
      items.push({
        key: `draft-${t.id}`,
        title: t.subject,
        detail: `${awaiting ? "Draft awaiting your approval" : "Draft ready to send"} · to ${t.sender} · ${t.time}`,
        app: "inbox",
        tone: "warning",
        icon: <Mail className={icon} />,
      });
    }
  }
  company.tasks
    .filter((tk) => tk.owner === "Agent requires approval" && tk.status !== "Done")
    .forEach((tk) =>
      items.push({
        key: `task-${tk.id}`,
        title: tk.title,
        detail: `Task awaiting your approval · ${tk.updatedAt}`,
        app: tk.linkedApp || "tasks",
        tone: "warning",
        icon: <SquareCheck className={icon} />,
      })
    );
  company.mail
    .filter((t) => t.folder === "Inbox" && t.unread && !listed.has(t.id))
    .forEach((t) =>
      items.push({
        key: `mail-${t.id}`,
        title: t.subject,
        detail: `New email from ${t.sender} · ${t.time}`,
        app: "inbox",
        tone: "accent",
        icon: <Mail className={icon} />,
      })
    );
  company.messages
    .filter((c) => c.unread)
    .forEach((c) =>
      items.push({
        key: `msg-${c.id}`,
        title: c.preview,
        detail: `${c.name} · ${c.platform} · ${c.time}`,
        app: "messages",
        tone: "accent",
        icon: <MessageCircle className={icon} />,
      })
    );
  return items;
}

const STAGE_ICON: Record<RoadmapMilestone["status"], { label: string; icon: React.ReactNode }> = {
  done: {
    label: "Completed",
    icon: <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-[var(--cf-green)]" />,
  },
  active: {
    label: "In progress",
    icon: <Clock className="mt-0.5 size-4 shrink-0 text-[var(--cf-accent-text)]" />,
  },
  pending: {
    label: "Not started",
    icon: <Circle className="mt-0.5 size-4 shrink-0 text-[var(--cf-text-30)]" />,
  },
};

const TASK_TONE: Record<CompanyTask["status"], Tone> = {
  Done: "success",
  "In progress": "accent",
  Open: "neutral",
};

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

  // Goal card
  const goalPct =
    company.goalTarget > 0
      ? Math.max(0, Math.min(100, Math.round((company.goalCurrent / company.goalTarget) * 100)))
      : 0;
  const goalLeft = Math.max(0, company.goalTarget - company.goalCurrent);

  // "Needs you" and "Where visitors come from"
  const needs = buildNeeds(company);
  const spendCents =
    company.monthlySpend.agentsCents + company.monthlySpend.toolsCents + company.monthlySpend.hostingCents;
  const sources = company.metrics.sources ?? [];
  const maxSource = Math.max(1, ...sources.map((s) => s.visitors));

  const rowButton = `-mx-2 flex w-[calc(100%+16px)] items-center gap-3 rounded-[9px] px-2 text-left transition-colors hover:bg-[var(--cf-hover)] ${focusRing}`;

  return (
    <AppPage className="@container">
      <AppHeader
        title={`Good morning, ${company.founderName}`}
        subtitle={
          company.statusSummary ? (
            <>Your agent is {company.statusSummary}</>
          ) : (
            <>Your agent is working on {company.goalTitle}.</>
          )
        }
        actions={
          <button type="button" onClick={() => onNavigate("tasks")} className={btn.secondary}>
            View this week&apos;s plan
          </button>
        }
      />

      {/* Goal */}
      <Card aria-label="Company goal" className="flex flex-wrap items-center gap-x-6 gap-y-4 px-5 py-5 sm:px-[22px]">
        <div className="flex min-w-0 flex-[1_1_280px] flex-col gap-2.5">
          <Eyebrow>Goal</Eyebrow>
          <span className="font-display text-[20px] font-semibold leading-snug tracking-[-0.01em] text-[var(--cf-text)] sm:text-[22px]">
            {company.goalTitle}
          </span>
          <div
            role="progressbar"
            aria-label="Goal progress"
            aria-valuemin={0}
            aria-valuemax={company.goalTarget}
            aria-valuenow={company.goalCurrent}
            aria-valuetext={`${company.goalCurrent} of ${company.goalTarget} ${company.goalUnit}`}
            className="h-2.5 overflow-hidden rounded-[5px] bg-[var(--cf-border-subtle)]"
          >
            <div className="h-full rounded-[5px] bg-[var(--cf-accent)]" style={{ width: `${goalPct}%` }} />
          </div>
          <span className="text-[13px] text-[var(--cf-text-70)]">
            <b className="font-semibold text-[var(--cf-text)]">
              {company.goalCurrent} of {company.goalTarget}
            </b>{" "}
            {company.goalUnit} · {goalLeft > 0 ? `${goalLeft} to go` : "goal reached"}
          </span>
        </div>
        <div className="flex flex-none flex-col items-end gap-0.5">
          <span className="font-display text-[40px] font-semibold leading-none tracking-[-0.03em] tabular-nums text-[var(--cf-text)] sm:text-[44px]">
            {goalPct}%
          </span>
          {company.goalDeadline && (
            <span className="text-[12.5px] text-[var(--cf-text-50)]">Due {company.goalDeadline}</span>
          )}
        </div>
      </Card>

      {/* 3 Metric Cards: Revenue, Page visitors, Units sold */}
      <section className="grid grid-cols-1 gap-3.5 @min-[720px]:grid-cols-3" aria-label="Key metrics">
        <MetricCard
          label="Revenue · 7 days"
          appLabel="Wallet"
          value={`$${rev7dTotal.toLocaleString()}`}
          pct={revPct}
          compare={`${signed(revDelta, "$")} vs. $${company.metrics.revenuePrev7dTotal.toLocaleString()} the previous 7 days`}
          axisStart="6 days ago"
          onOpen={() => onNavigate("wallet")}
        >
          <SmoothSparkline
            values={company.metrics.revenue7d}
            prefix="$"
            labels={["6d ago", "5d ago", "4d ago", "3d ago", "2d ago", "Yesterday", "Today"]}
          />
        </MetricCard>

        <MetricCard
          label="Page visitors · 7 days"
          appLabel="Analytics"
          value={vis7dTotal.toLocaleString()}
          pct={visPct}
          compare={`${signed(visDelta)} vs. ${company.metrics.visitorsPrev7dTotal.toLocaleString()} the previous 7 days`}
          axisStart="6 days ago"
          onOpen={() => onNavigate("analytics")}
        >
          <DotMatrixVisitorsChart buckets={company.metrics.visitors7d} />
        </MetricCard>

        <MetricCard
          label="Units sold · 30 days"
          appLabel="Wallet"
          value={units30dTotal.toLocaleString()}
          pct={unitsPct}
          compare={`${signed(unitsDelta)} vs. ${company.metrics.unitsPrev30dTotal.toLocaleString()} the previous 30 days`}
          axisStart="29 days ago"
          onOpen={() => onNavigate("wallet")}
        >
          <SmoothSparkline
            values={company.metrics.units30d}
            suffix=" units"
            labels={company.metrics.units30d.map((_, i) => (i === 29 ? "Today" : `${29 - i}d ago`))}
          />
        </MetricCard>
      </section>

      {/* Needs you + Where visitors come from */}
      <div className="grid grid-cols-1 gap-3.5 @min-[640px]:grid-cols-2">
        <Card className="flex min-w-0 flex-col gap-1 px-[18px] py-4">
          <CardTitle
            className="mb-1.5"
            action={<Badge tone={needs.length > 0 ? "warning" : "neutral"}>{needs.length + 1}</Badge>}
          >
            Needs you
          </CardTitle>
          <ul className="m-0 flex list-none flex-col p-0">
            {needs.slice(0, NEEDS_LIMIT).map((item) => (
              <li key={item.key}>
                <button type="button" onClick={() => onNavigate(item.app)} className={`${rowButton} min-h-12 py-1.5`}>
                  <IconTile tone={item.tone}>{item.icon}</IconTile>
                  <span className="flex min-w-0 flex-col gap-px">
                    <span className="truncate text-[13.5px] font-medium text-[var(--cf-text)]">{item.title}</span>
                    <span className="truncate text-[12px] text-[var(--cf-text-50)]">{item.detail}</span>
                  </span>
                </button>
              </li>
            ))}
            <li>
              <button type="button" onClick={() => onNavigate("wallet")} className={`${rowButton} min-h-12 py-1.5`}>
                <IconTile>
                  <Wallet className="size-4" />
                </IconTile>
                <span className="flex min-w-0 flex-col gap-px">
                  <span className="truncate text-[13.5px] font-medium text-[var(--cf-text)]">
                    Review this month&apos;s spend
                  </span>
                  <span className="truncate text-[12px] text-[var(--cf-text-50)]">
                    {money(spendCents)} of {money(company.monthlyBudgetCents)} budget used
                  </span>
                </span>
              </button>
            </li>
          </ul>
          {needs.length > NEEDS_LIMIT && (
            <p className="m-0 mt-1 text-[12px] text-[var(--cf-text-50)]">
              {needs.length - NEEDS_LIMIT} more in Mail, Messages and Tasks
            </p>
          )}
        </Card>

        <Card className="flex min-w-0 flex-col gap-3 px-[18px] py-4">
          <CardTitle
            action={
              <button type="button" onClick={() => onNavigate("analytics")} className={btn.link}>
                Analytics
              </button>
            }
          >
            Where visitors come from
          </CardTitle>
          {sources.length === 0 ? (
            <p className="m-0 text-[13px] text-[var(--cf-text-50)]">No visitor sources yet.</p>
          ) : (
            <ul className="m-0 flex list-none flex-col gap-3 p-0">
              {sources.map((s) => (
                <li key={s.name} className="flex flex-col gap-[5px]">
                  <div className="flex justify-between gap-3 text-[13px] text-[var(--cf-text-90)]">
                    <span className="min-w-0 truncate">{s.name}</span>
                    <span className="font-semibold tabular-nums text-[var(--cf-text)]">
                      {s.visitors.toLocaleString()}
                    </span>
                  </div>
                  <div aria-hidden="true" className="h-1.5 rounded-[3px] bg-[var(--cf-border-subtle)]">
                    <div
                      className="h-full rounded-[3px] bg-[var(--cf-accent)]"
                      style={{ width: `${Math.max(2, Math.round((s.visitors / maxSource) * 100))}%` }}
                    />
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      {/* Company Launch Roadmap Dotted Canvas */}
      <Card className="overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 border-b border-[var(--cf-border-subtle)] px-[18px] py-3.5">
          <div className="flex min-w-0 flex-wrap items-center gap-2.5">
            <h2 className="m-0 text-[15px] font-semibold text-[var(--cf-text)]">{company.name} launch roadmap</h2>
            <Badge>
              {company.roadmap.filter((r) => r.status === "done").length}/{company.roadmap.length} milestones
            </Badge>
          </div>
          <button type="button" onClick={() => onNavigate("roadmap")} className={btn.link}>
            Open full roadmap
            <ArrowRight className="size-3.5" />
          </button>
        </div>

        <div className="cf-dot-grid p-3.5 sm:p-4">
          <div className="grid grid-cols-1 gap-3 @min-[560px]:grid-cols-2 @min-[960px]:grid-cols-4">
            {groupedStages.map((stage) => {
              const doneCount = stage.items.filter((i) => i.status === "done").length;
              return (
                <div
                  key={stage.name}
                  className="flex flex-col gap-2.5 rounded-[12px] border border-[var(--cf-border-subtle)] bg-[var(--cf-surface-2)] p-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <Eyebrow>{stage.name}</Eyebrow>
                    <span className="font-mono-cf text-[11.5px] text-[var(--cf-text-50)]">
                      {doneCount}/{stage.items.length}
                    </span>
                  </div>

                  <div className="flex flex-col gap-2">
                    {stage.items.map((node) => {
                      const active = selectedMilestone?.key === node.key;
                      const status = STAGE_ICON[node.status];
                      return (
                        <button
                          key={node.key}
                          type="button"
                          aria-pressed={active}
                          onClick={() => setSelectedMilestone(active ? null : node)}
                          className={`w-full rounded-[10px] border bg-[var(--cf-raised)] p-2.5 text-left transition-colors ${focusRing} ${
                            active
                              ? "border-[var(--cf-accent)] shadow-[0_0_0_1px_var(--cf-accent)]"
                              : "border-[var(--cf-border-subtle)] hover:border-[var(--cf-border-strong)]"
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <p className="m-0 truncate text-[13px] font-medium text-[var(--cf-text)]">
                                {node.title}
                              </p>
                              <span className="text-[12px] text-[var(--cf-text-50)]">{node.roleLabel}</span>
                            </div>
                            {status.icon}
                            <span className="sr-only">{status.label}</span>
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
            <div className="mt-3.5 flex flex-col justify-between gap-3 rounded-[12px] border border-[var(--cf-border)] bg-[var(--cf-raised)] p-3.5 sm:flex-row sm:items-center">
              <div className="flex min-w-0 flex-col gap-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[13.5px] font-semibold text-[var(--cf-text)]">
                    {selectedMilestone.title}
                  </span>
                  <Badge
                    tone={
                      selectedMilestone.status === "done"
                        ? "success"
                        : selectedMilestone.status === "active"
                          ? "accent"
                          : "neutral"
                    }
                  >
                    {STAGE_ICON[selectedMilestone.status].label}
                  </Badge>
                </div>
                <p className="m-0 text-[13px] leading-relaxed text-[var(--cf-text-70)]">{selectedMilestone.detail}</p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate(selectedMilestone.app)}
                className={`${btn.secondarySm} shrink-0`}
              >
                <span>Open app</span>
                <ArrowRight className="size-3.5" />
              </button>
            </div>
          )}
        </div>
      </Card>

      {/* Bottom Two-Column Split: Active Tasks & Recent in Library */}
      <div className="grid grid-cols-1 gap-3.5 @min-[760px]:grid-cols-2">
        <Card className="flex min-w-0 flex-col gap-2 px-[18px] py-4">
          <CardTitle
            action={
              <button type="button" onClick={() => onNavigate("tasks")} className={btn.link}>
                View all ({company.tasks.length})
              </button>
            }
          >
            Recent agent activity & tasks
          </CardTitle>
          {company.tasks.length === 0 ? (
            <p className="m-0 py-2 text-[13px] text-[var(--cf-text-50)]">No tasks yet.</p>
          ) : (
            <ul className="m-0 flex list-none flex-col p-0">
              {company.tasks.slice(0, 4).map((tk) => (
                <li key={tk.id}>
                  <button
                    type="button"
                    onClick={() => onNavigate(tk.linkedApp || "tasks")}
                    className={`group ${rowButton} min-h-11 justify-between py-2`}
                  >
                    <span className="flex min-w-0 items-center gap-2.5">
                      <Sparkles
                        className={`size-4 shrink-0 ${
                          tk.status === "Done" ? "text-[var(--cf-green)]" : "text-[var(--cf-accent-text)]"
                        }`}
                      />
                      <span className="truncate text-[13.5px] font-medium text-[var(--cf-text)] group-hover:text-[var(--cf-accent-text)]">
                        {tk.title}
                      </span>
                    </span>
                    <Badge tone={TASK_TONE[tk.status]}>{tk.status}</Badge>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card className="flex min-w-0 flex-col gap-2 px-[18px] py-4">
          <CardTitle
            action={
              <button type="button" onClick={() => onNavigate("files")} className={btn.link}>
                View all
              </button>
            }
          >
            Recent in Library
          </CardTitle>
          {company.files.length === 0 ? (
            <p className="m-0 py-2 text-[13px] text-[var(--cf-text-50)]">No files yet.</p>
          ) : (
            <ul className="m-0 flex list-none flex-col p-0">
              {company.files.slice(0, 4).map((fl) => (
                <li key={fl.id}>
                  <button
                    type="button"
                    onClick={() => onNavigate("files")}
                    className={`group ${rowButton} min-h-11 justify-between py-2`}
                  >
                    <span className="flex min-w-0 items-center gap-2.5">
                      <FileText className="size-4 shrink-0 text-[var(--cf-text-50)]" />
                      <span className="truncate text-[13.5px] font-medium text-[var(--cf-text)] group-hover:text-[var(--cf-accent-text)]">
                        {fl.name}
                      </span>
                      <Badge className="hidden @min-[400px]:inline-flex">{fl.folder}</Badge>
                    </span>
                    <time className="shrink-0 text-[12px] text-[var(--cf-text-50)]">{fl.updatedAt}</time>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </AppPage>
  );
}
