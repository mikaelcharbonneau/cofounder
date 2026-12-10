"use client";

import React, { useRef, useState } from "react";
import { ArrowRight, Plus } from "lucide-react";
import { AppViewId, COFOUNDER_APPS, CompanyWorkspace, RoadmapMilestone } from "../../../lib/types";
import { useCofounderStore } from "../../../lib/store";
import { toast } from "sonner";
import { AppHeader, AppPage, Badge, Card, Tone, btn, inputClass } from "../ui";

const focusRing =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--cf-ring)]";

/** Dark "ink" button the mockups use for the main action inside a card. */
const inkBtn = `inline-flex h-10 items-center justify-center gap-2 rounded-[10px] bg-[var(--cf-ink)] px-4 text-[13px] font-semibold text-[var(--cf-on-ink)] transition-opacity hover:opacity-90 disabled:opacity-50 ${focusRing} focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--cf-raised)]`;

const fieldLabel = "text-[12px] font-medium text-[var(--cf-text-70)]";

const STATUS_LABEL: Record<RoadmapMilestone["status"], string> = {
  done: "Done",
  active: "In progress",
  pending: "Not started",
};

const STATUS_TONE: Record<RoadmapMilestone["status"], Tone> = {
  done: "success",
  active: "accent",
  pending: "neutral",
};

const STATUS_BAR: Record<RoadmapMilestone["status"], string> = {
  done: "bg-[var(--cf-green)]",
  active: "bg-[var(--cf-accent)]",
  pending: "bg-[var(--cf-border-strong)]",
};

/** Who does the milestone, as a short chip. */
const ROLE_CHIP: Record<RoadmapMilestone["roleLabel"], { label: string; className: string }> = {
  "User task": { label: "You", className: "bg-[var(--cf-well)] text-[var(--cf-text-80)]" },
  "Agent task": { label: "Agent", className: "bg-[var(--cf-accent-soft)] text-[var(--cf-accent-text)]" },
  "Agent requires approval": {
    label: "Agent · approval",
    className: "bg-[var(--cf-amber-soft)] text-[var(--cf-amber-text)]",
  },
};

/** Status glyph: filled check for done, a quarter arc for in progress, an empty ring for not started. */
function MilestoneIcon({ status }: { status: RoadmapMilestone["status"] }) {
  if (status === "done") {
    return (
      <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none">
        <circle cx="12" cy="12" r="10" className="fill-[var(--cf-green)]" />
        <path
          d="m7.5 12.5 3 3 6-6.5"
          className="stroke-[color:var(--cf-raised)]"
          strokeWidth="2.4"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    );
  }
  if (status === "active") {
    return (
      <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none">
        <circle cx="12" cy="12" r="8.5" className="stroke-[color:var(--cf-accent-soft)]" strokeWidth="3" />
        <path
          d="M12 3.5a8.5 8.5 0 0 1 8.5 8.5"
          className="stroke-[color:var(--cf-accent)]"
          strokeWidth="3"
          strokeLinecap="round"
        />
      </svg>
    );
  }
  return (
    <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none">
      <circle cx="12" cy="12" r="8.5" className="stroke-[color:var(--cf-text-40)]" strokeWidth="2" />
    </svg>
  );
}

export function RoadmapApp({
  company,
  onNavigate,
}: {
  company: CompanyWorkspace;
  onNavigate: (app: AppViewId) => void;
}) {
  const { updateCompany } = useCofounderStore();
  const [selectedKey, setSelectedKey] = useState<string | null>(
    company.roadmap[0]?.key ?? null
  );
  const [adding, setAdding] = useState(false);
  const [title, setTitle] = useState("");
  const [stage, setStage] = useState<RoadmapMilestone["stage"]>("Growth stage");
  const [detail, setDetail] = useState("");
  const titleRef = useRef<HTMLInputElement>(null);

  const stages: RoadmapMilestone["stage"][] = [
    "Idea stage",
    "Initial stage",
    "Identity stage",
    "Growth stage",
  ];

  const activeNode = company.roadmap.find((m) => m.key === selectedKey) || null;
  const doneCount = company.roadmap.filter((m) => m.status === "done").length;
  const inProgressCount = company.roadmap.filter((m) => m.status === "active").length;
  const pendingCount = company.roadmap.length - doneCount - inProgressCount;

  const toggleStatus = (node: RoadmapMilestone) => {
    const next: RoadmapMilestone["status"] =
      node.status === "pending" ? "active" : node.status === "active" ? "done" : "pending";
    updateCompany(company.id, (c) => ({
      ...c,
      roadmap: c.roadmap.map((m) => (m.key === node.key ? { ...m, status: next } : m)),
    }));
    toast.success(`Milestone "${node.title}" marked ${next}`);
  };

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    const node: RoadmapMilestone = {
      key: `ms-${Date.now()}`,
      stage,
      title: title.trim(),
      roleLabel: "Agent task",
      status: "active",
      app: "tasks",
      detail: detail.trim() || `Added to ${stage} for ${company.name}.`,
    };
    updateCompany(company.id, (c) => ({
      ...c,
      roadmap: [...c.roadmap, node],
    }));
    setSelectedKey(node.key);
    setAdding(false);
    setTitle("");
    setDetail("");
    toast.success("Milestone added to Roadmap");
  };

  /** "Add to <stage>" inside a column: open the form with that stage picked. */
  const startAddIn = (st: RoadmapMilestone["stage"]) => {
    setStage(st);
    setAdding(true);
    requestAnimationFrame(() => titleRef.current?.focus());
  };

  return (
    <AppPage className="@container">
      <AppHeader
        title="Roadmap"
        subtitle={`Every milestone for ${company.name}, from idea to growth, and who does it.`}
        actions={
          <button
            type="button"
            onClick={() => setAdding((v) => !v)}
            aria-expanded={adding}
            className={btn.primary}
          >
            <Plus className="size-4" aria-hidden="true" />
            <span>Add milestone</span>
          </button>
        }
      />

      {/* Progress */}
      <Card aria-label="Progress" className="flex flex-wrap items-center gap-x-[18px] gap-y-3 px-[18px] py-3.5">
        <p className="m-0 text-[13.5px] text-[var(--cf-text-70)]">
          <b className="font-display text-[18px] font-semibold text-[var(--cf-text)]">
            {doneCount} of {company.roadmap.length}
          </b>{" "}
          milestones done
        </p>
        <div aria-hidden="true" className="flex min-w-0 flex-[1_1_240px] gap-1">
          {company.roadmap.map((m) => (
            <span key={m.key} className={`h-2 flex-1 rounded-[4px] ${STATUS_BAR[m.status]}`} />
          ))}
        </div>
        <span className="flex flex-wrap gap-3.5 text-[12.5px] text-[var(--cf-text-70)]">
          <span className="inline-flex items-center gap-1.5">
            <span aria-hidden="true" className="size-2 rounded-full bg-[var(--cf-green)]" />
            Done {doneCount}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span aria-hidden="true" className="size-2 rounded-full bg-[var(--cf-accent)]" />
            In progress {inProgressCount}
          </span>
          {pendingCount > 0 && (
            <span className="inline-flex items-center gap-1.5">
              <span aria-hidden="true" className="size-2 rounded-full bg-[var(--cf-border-strong)]" />
              Not started {pendingCount}
            </span>
          )}
        </span>
      </Card>

      {adding && (
        <form
          onSubmit={handleAdd}
          aria-label="Add milestone"
          className="cf-card flex flex-wrap items-end gap-2.5 rounded-[14px] px-4 py-3.5"
        >
          <label className="flex min-w-0 flex-[1_1_150px] flex-col gap-1.5">
            <span className={fieldLabel}>Stage</span>
            <select
              value={stage}
              onChange={(e) => setStage(e.target.value as RoadmapMilestone["stage"])}
              className={inputClass}
            >
              {stages.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </label>
          <label className="flex min-w-0 flex-[2_1_200px] flex-col gap-1.5">
            <span className={fieldLabel}>Milestone title</span>
            <input
              ref={titleRef}
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Incorporate Delaware LLC"
              className={inputClass}
            />
          </label>
          <label className="flex min-w-0 flex-[2_1_200px] flex-col gap-1.5">
            <span className={fieldLabel}>Details</span>
            <input
              type="text"
              value={detail}
              onChange={(e) => setDetail(e.target.value)}
              placeholder="Success criteria"
              className={inputClass}
            />
          </label>
          <button type="submit" className={inkBtn}>
            Add to board
          </button>
        </form>
      )}

      {/* Stage columns on the dotted canvas */}
      <section
        aria-label="Milestones by stage"
        className="cf-dot-grid grid grid-cols-1 items-start gap-3 rounded-[14px] border border-[var(--cf-border)] bg-[var(--cf-surface-2)] p-4 @md:grid-cols-2 @2xl:grid-cols-4"
      >
        {stages.map((st) => {
          const nodes = company.roadmap.filter((m) => m.stage === st);
          const completed = nodes.filter((n) => n.status === "done").length;
          const short = st.replace(/ stage$/, "");
          return (
            <div key={st} className="flex min-w-0 flex-col gap-2.5">
              <h2 className="m-0 flex h-6 items-center justify-between [font-family:var(--cf-font)] text-[12px] font-semibold uppercase tracking-[0.05em] text-[var(--cf-text-70)]">
                {short}
                <span className="text-[11.5px] font-medium normal-case tracking-normal text-[var(--cf-text-50)]">
                  <span className="sr-only">Completed </span>
                  {completed}/{nodes.length}
                </span>
              </h2>

              <ul className="m-0 flex list-none flex-col gap-2.5 p-0">
                {nodes.map((node) => {
                  const selected = activeNode?.key === node.key;
                  const role = ROLE_CHIP[node.roleLabel];
                  const appLabel = COFOUNDER_APPS[node.app]?.label ?? node.app;
                  return (
                    <li key={node.key}>
                      <div
                        onClick={() => setSelectedKey(node.key)}
                        className={`flex cursor-pointer flex-col gap-1.5 rounded-[12px] border bg-[var(--cf-raised)] p-3 shadow-[var(--cf-shadow-raised)] transition-colors ${
                          selected
                            ? "border-[var(--cf-accent)] ring-1 ring-[var(--cf-accent)]"
                            : "border-[var(--cf-border)] hover:border-[var(--cf-border-strong)]"
                        }`}
                      >
                        <div className="flex items-start gap-1.5">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              toggleStatus(node);
                            }}
                            title="Cycle status"
                            aria-label={`Change status of “${node.title}” (now ${STATUS_LABEL[node.status]})`}
                            className={`-my-1 -ml-1 flex size-7 shrink-0 items-center justify-center rounded-full ${focusRing}`}
                          >
                            <MilestoneIcon status={node.status} />
                          </button>
                          <button
                            type="button"
                            onClick={() => setSelectedKey(node.key)}
                            aria-current={selected ? "true" : undefined}
                            className={`min-w-0 flex-1 rounded-[4px] text-left text-[13.5px] font-semibold leading-[1.35] text-[var(--cf-text)] ${focusRing}`}
                          >
                            {node.title}
                          </button>
                        </div>
                        <p className="m-0 text-[12px] leading-[1.45] text-[var(--cf-text-70)]">{node.detail}</p>
                        <div className="mt-1 flex flex-wrap items-center justify-between gap-1.5">
                          <span className={`rounded-[6px] px-[7px] py-0.5 text-[11.5px] font-medium ${role.className}`}>
                            {role.label}
                          </span>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onNavigate(node.app);
                            }}
                            aria-label={`Open ${appLabel}`}
                            className={`rounded-[4px] text-[12px] font-medium text-[var(--cf-accent-text)] hover:underline ${focusRing}`}
                          >
                            {appLabel}
                          </button>
                        </div>
                      </div>
                    </li>
                  );
                })}
                {nodes.length === 0 && (
                  <li className="py-3 text-center text-[12px] text-[var(--cf-text-50)]">
                    No milestones in this stage
                  </li>
                )}
              </ul>

              <button
                type="button"
                onClick={() => startAddIn(st)}
                className={`flex min-h-10 items-center justify-center gap-1.5 rounded-[12px] border-[1.5px] border-dashed border-[var(--cf-border-strong)] text-[12.5px] font-medium text-[var(--cf-text-70)] transition-colors hover:bg-[var(--cf-hover)] hover:text-[var(--cf-text)] ${focusRing}`}
              >
                <Plus className="size-3.5" aria-hidden="true" />
                Add to {short}
              </button>
            </div>
          );
        })}
      </section>

      {activeNode && (
        <Card
          aria-label={`Selected milestone: ${activeNode.title}`}
          className="flex flex-col justify-between gap-4 p-5 @2xl:flex-row @2xl:items-center"
        >
          <div className="flex min-w-0 flex-col gap-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="m-0 text-[16px] font-semibold text-[var(--cf-text)]">{activeNode.title}</h2>
              <Badge tone={STATUS_TONE[activeNode.status]}>{STATUS_LABEL[activeNode.status]}</Badge>
              <Badge>
                {activeNode.stage} · {activeNode.roleLabel}
              </Badge>
            </div>
            <p className="m-0 text-[13px] leading-[1.5] text-[var(--cf-text-70)]">{activeNode.detail}</p>
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <button type="button" onClick={() => toggleStatus(activeNode)} className={btn.secondary}>
              Mark {activeNode.status === "done" ? "In progress" : "Completed"}
            </button>
            <button type="button" onClick={() => onNavigate(activeNode.app)} className={inkBtn}>
              <span>Open linked app</span>
              <ArrowRight className="size-3.5" aria-hidden="true" />
            </button>
          </div>
        </Card>
      )}
    </AppPage>
  );
}
