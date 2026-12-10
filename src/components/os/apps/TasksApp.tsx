"use client";

import React, { useState } from "react";
import { ArrowRight, Check, Clock, ListChecks, Plus, Search } from "lucide-react";
import { AppViewId, COFOUNDER_APPS, CompanyTask, CompanyWorkspace } from "../../../lib/types";
import { useCofounderStore } from "../../../lib/store";
import { toast } from "sonner";
import { AppHeader, Badge, EmptyState, Tone, btn, inputClass } from "../ui";
import { BrandMark } from "../../brand/BrandMark";

const focusRing =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--cf-ring)]";

/** Dark "ink" button the mockup uses for the main action inside a card. */
const inkBtn = `inline-flex h-10 items-center justify-center gap-2 rounded-[10px] bg-[var(--cf-ink)] px-4 text-[13px] font-semibold text-[var(--cf-on-ink)] transition-opacity hover:opacity-90 disabled:opacity-50 ${focusRing} focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--cf-raised)]`;

/** One option in a segmented control. */
const segBtn = (active: boolean) =>
  `h-[34px] whitespace-nowrap rounded-[8px] px-3 text-[12.5px] transition-colors ${focusRing} ${
    active
      ? "bg-[var(--cf-raised)] font-semibold text-[var(--cf-text)] shadow-[var(--cf-shadow-raised)]"
      : "font-medium text-[var(--cf-text-70)] hover:text-[var(--cf-text)]"
  }`;

const segGroup =
  "flex items-center gap-0.5 rounded-[10px] border border-[var(--cf-border)] bg-[var(--cf-well)] p-[3px]";

/** Small inline chip for task meta (owner, badges). */
const CHIP_TONES: Record<"neutral" | "accent" | "warning", string> = {
  neutral: "bg-[var(--cf-well)] text-[var(--cf-text-70)]",
  accent: "bg-[var(--cf-accent-soft)] text-[var(--cf-accent-text)] font-medium",
  warning: "bg-[var(--cf-amber-soft)] text-[var(--cf-amber-text)] font-medium",
};

function Chip({ tone = "neutral", children }: { tone?: keyof typeof CHIP_TONES; children: React.ReactNode }) {
  return (
    <span className={`inline-flex items-center rounded-[6px] px-[7px] py-0.5 text-[12px] ${CHIP_TONES[tone]}`}>
      {children}
    </span>
  );
}

const STATUS_TONE: Record<CompanyTask["status"], Tone> = {
  Done: "success",
  "In progress": "accent",
  Open: "neutral",
};

/** Round status glyph: empty for open, half-filled for in progress, filled check for done. */
function StatusIcon({ status, size = 20 }: { status: CompanyTask["status"]; size?: number }) {
  if (status === "Done") {
    return (
      <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none">
        <circle cx="12" cy="12" r="10" className="fill-[var(--cf-green)]" />
        <path
          d="m7.5 12.5 3 3 6-6.5"
          className="stroke-[color:var(--cf-raised)]"
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    );
  }
  if (status === "In progress") {
    return (
      <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none">
        <circle cx="12" cy="12" r="9" className="stroke-[color:var(--cf-accent)]" strokeWidth="2" />
        <path d="M12 3a9 9 0 0 1 0 18Z" className="fill-[var(--cf-accent)]" />
      </svg>
    );
  }
  return (
    <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none">
      <circle cx="12" cy="12" r="9" className="stroke-[color:var(--cf-text-40)]" strokeWidth="2" />
    </svg>
  );
}

/** Dot shown before a status group's heading. */
function StatusDot({ status }: { status: string }) {
  if (status === "Done") {
    return <span aria-hidden="true" className="size-2 shrink-0 rounded-full bg-[var(--cf-green)]" />;
  }
  if (status === "In progress") {
    return <span aria-hidden="true" className="size-2 shrink-0 rounded-full bg-[var(--cf-accent)]" />;
  }
  if (status === "Open") {
    return (
      <span aria-hidden="true" className="box-border size-2 shrink-0 rounded-full border-2 border-[var(--cf-text-40)]" />
    );
  }
  return null;
}

export function TasksApp({
  company,
  onNavigate,
}: {
  company: CompanyWorkspace;
  onNavigate: (app: AppViewId) => void;
}) {
  const { updateCompany } = useCofounderStore();
  const [groupBy, setGroupBy] = useState<"goal" | "status" | "category">("goal");
  const [statusFilter, setStatusFilter] = useState<"All" | "Done" | "In progress" | "Open">("All");
  const [search, setSearch] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(company.tasks[0]?.id ?? null);
  const [adding, setAdding] = useState(false);
  const [newTitle, setNewTitle] = useState("");
  const [newCat, setNewCat] = useState<CompanyTask["category"]>("Sales");

  const filtered = company.tasks.filter((tk) => {
    const stMatch = statusFilter === "All" || tk.status === statusFilter;
    const q = search.toLowerCase();
    const qMatch =
      !q || tk.title.toLowerCase().includes(q) || tk.detail.toLowerCase().includes(q);
    return stMatch && qMatch;
  });

  const groups =
    groupBy === "goal"
      ? [{ key: company.goalTitle, items: filtered }]
      : groupBy === "status"
      ? (["In progress", "Open", "Done"] as const)
          .map((s) => ({ key: s, items: filtered.filter((t) => t.status === s) }))
          .filter((g) => g.items.length > 0)
      : (["Sales", "Marketing", "Product", "Operations"] as const)
          .map((cat) => ({ key: cat, items: filtered.filter((t) => t.category === cat) }))
          .filter((g) => g.items.length > 0);

  const selectedTask = company.tasks.find((t) => t.id === selectedId) || filtered[0] || null;

  const cycleStatus = (task: CompanyTask, explicit?: CompanyTask["status"]) => {
    const next: CompanyTask["status"] =
      explicit ??
      (task.status === "Open"
        ? "In progress"
        : task.status === "In progress"
        ? "Done"
        : "Open");
    updateCompany(company.id, (c) => ({
      ...c,
      tasks: c.tasks.map((t) =>
        t.id === task.id ? { ...t, status: next, updatedAt: "Just now" } : t
      ),
    }));
    toast.success(`Task marked ${next}`);
  };

  const handleAddTask = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim()) return;
    const created: CompanyTask = {
      id: `tk-${Date.now()}`,
      title: newTitle.trim(),
      status: "Open",
      category: newCat,
      goal: company.goalTitle,
      owner: "Agent task",
      detail: `Queued for the agent to work on under "${company.goalTitle}".`,
      updatedAt: "Just now",
    };
    updateCompany(company.id, (c) => ({
      ...c,
      tasks: [created, ...c.tasks],
    }));
    setSelectedId(created.id);
    setNewTitle("");
    setAdding(false);
    toast.success("Task added to company goal");
  };

  const doneCount = company.tasks.filter((t) => t.status === "Done").length;
  const taskCount = company.tasks.length;

  return (
    <div className="@container h-full">
      <div className="cf-scroll h-full overflow-y-auto @3xl:overflow-hidden">
        <div className="mx-auto flex min-h-full w-full max-w-[1180px] flex-col gap-4 px-4 py-5 sm:px-6 md:px-8 md:py-7 @3xl:h-full @3xl:min-h-0">
          <AppHeader
            title="Tasks"
            subtitle={
              <>
                {taskCount} {taskCount === 1 ? "task" : "tasks"} toward{" "}
                <b className="font-semibold text-[var(--cf-text)]">{company.goalTitle}</b> · {doneCount} done
              </>
            }
            actions={
              <button
                type="button"
                onClick={() => setAdding((v) => !v)}
                aria-expanded={adding}
                className={btn.primary}
              >
                <Plus className="size-4" aria-hidden="true" />
                <span>New task</span>
              </button>
            }
          />

          {/* Toolbar: search, status filter, grouping */}
          <div className="flex flex-wrap items-center gap-2.5">
            <label className="relative min-w-0 flex-[1_1_220px]">
              <span className="sr-only">Search tasks</span>
              <Search
                aria-hidden="true"
                className="pointer-events-none absolute left-3 top-1/2 size-[15px] -translate-y-1/2 text-[var(--cf-text-50)]"
              />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search tasks"
                className={`${inputClass} pl-9`}
              />
            </label>

            <div role="group" aria-label="Filter tasks by status" className={segGroup}>
              {(["All", "In progress", "Open", "Done"] as const).map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setStatusFilter(st)}
                  aria-pressed={statusFilter === st}
                  className={segBtn(statusFilter === st)}
                >
                  {st}
                </button>
              ))}
            </div>

            <div role="group" aria-label="Group tasks by" className={segGroup}>
              <span className="pl-1.5 pr-2 text-[12px] text-[var(--cf-text-70)]" aria-hidden="true">
                Group by
              </span>
              <button
                type="button"
                onClick={() => setGroupBy("goal")}
                title="Group by goal"
                aria-pressed={groupBy === "goal"}
                className={segBtn(groupBy === "goal")}
              >
                Goal
              </button>
              <button
                type="button"
                onClick={() => setGroupBy("status")}
                title="Group by status"
                aria-pressed={groupBy === "status"}
                className={segBtn(groupBy === "status")}
              >
                Status
              </button>
              <button
                type="button"
                onClick={() => setGroupBy("category")}
                title="Group by category"
                aria-pressed={groupBy === "category"}
                className={segBtn(groupBy === "category")}
              >
                Category
              </button>
            </div>
          </div>

          {adding && (
            <form
              onSubmit={handleAddTask}
              aria-label="New task"
              className="cf-card flex shrink-0 flex-wrap items-end gap-2.5 rounded-[14px] px-4 py-3.5"
            >
              <label className="flex min-w-0 flex-[2_1_240px] flex-col gap-1.5">
                <span className="text-[12px] font-medium text-[var(--cf-text-70)]">Task</span>
                <input
                  type="text"
                  required
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  placeholder="What should the agent work on?"
                  className={inputClass}
                />
              </label>
              <label className="flex min-w-0 flex-[1_1_150px] flex-col gap-1.5">
                <span className="text-[12px] font-medium text-[var(--cf-text-70)]">Category</span>
                <select
                  value={newCat}
                  onChange={(e) => setNewCat(e.target.value as CompanyTask["category"])}
                  className={inputClass}
                >
                  <option value="Sales">Sales</option>
                  <option value="Marketing">Marketing</option>
                  <option value="Product">Product</option>
                  <option value="Operations">Operations</option>
                </select>
              </label>
              <div className="flex gap-2">
                <button type="button" onClick={() => setAdding(false)} className={btn.ghost}>
                  Cancel
                </button>
                <button type="submit" className={inkBtn}>
                  Add task
                </button>
              </div>
            </form>
          )}

          {/* List and details in one card */}
          <div className="cf-card flex flex-col overflow-hidden rounded-[14px] @3xl:min-h-0 @3xl:flex-1 @3xl:flex-row">
            <section
              aria-label="Task list"
              className="cf-scroll min-w-0 pb-2 @3xl:min-h-0 @3xl:flex-1 @3xl:overflow-y-auto"
            >
              {filtered.length === 0 ? (
                <EmptyState icon={<ListChecks className="size-5" />} title="No tasks match">
                  Try another search or status filter.
                </EmptyState>
              ) : (
                groups.map((grp) => (
                  <div key={grp.key}>
                    <div className="flex items-center gap-2 px-4 pb-2 pt-4">
                      {groupBy === "status" && <StatusDot status={grp.key} />}
                      <h2 className="m-0 min-w-0 truncate [font-family:var(--cf-font)] text-[12px] font-semibold uppercase tracking-[0.05em] text-[var(--cf-text-80)]">
                        {grp.key}
                      </h2>
                      <span className="text-[12px] text-[var(--cf-text-50)]">{grp.items.length}</span>
                    </div>
                    <ul className="m-0 list-none p-0">
                      {grp.items.map((tk) => {
                        const selected = selectedTask?.id === tk.id;
                        const done = tk.status === "Done";
                        const ownerShort = tk.owner === "User task" ? "You" : "Agent";
                        const meta = done
                          ? [tk.category, ownerShort, tk.updatedAt, ...(tk.badges ?? [])]
                          : [tk.category, tk.owner === "User task" ? null : ownerShort, tk.updatedAt];
                        return (
                          <li key={tk.id}>
                            <div
                              onClick={() => setSelectedId(tk.id)}
                              className={`flex cursor-pointer gap-3 border-b border-[var(--cf-border-subtle)] py-[11px] pr-4 transition-colors ${
                                selected
                                  ? "border-l-[3px] border-l-[color:var(--cf-accent)] bg-[var(--cf-accent-soft)] pl-4"
                                  : "pl-[19px] hover:bg-[var(--cf-hover)]"
                              }`}
                            >
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  cycleStatus(tk);
                                }}
                                title="Toggle status"
                                aria-label={`Change status of “${tk.title}” (now ${tk.status})`}
                                className={`-mt-1 flex size-7 shrink-0 items-center justify-center rounded-full ${focusRing}`}
                              >
                                <StatusIcon status={tk.status} />
                              </button>
                              <button
                                type="button"
                                onClick={() => setSelectedId(tk.id)}
                                aria-current={selected ? "true" : undefined}
                                className={`flex min-w-0 flex-1 flex-col gap-[5px] rounded-[4px] text-left ${focusRing}`}
                              >
                                <span
                                  className={`text-[13.5px] leading-[1.4] ${
                                    done
                                      ? "text-[var(--cf-text-70)]"
                                      : selected
                                      ? "font-semibold text-[var(--cf-text)]"
                                      : "font-medium text-[var(--cf-text)]"
                                  }`}
                                >
                                  {tk.title}
                                </span>
                                <span className="flex flex-wrap items-center gap-1.5 text-[12px] text-[var(--cf-text-50)]">
                                  {!done && tk.owner === "Agent requires approval" && (
                                    <Chip tone="warning">Needs your approval</Chip>
                                  )}
                                  {!done && tk.owner === "User task" && <Chip tone="accent">Your task</Chip>}
                                  {!done && tk.badges?.map((b) => <Chip key={b}>{b}</Chip>)}
                                  <span>{meta.filter(Boolean).join(" · ")}</span>
                                </span>
                              </button>
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                ))
              )}
            </section>

            {/* Task details */}
            <aside
              aria-label="Task details"
              className="cf-scroll flex shrink-0 flex-col border-t border-[var(--cf-border-subtle)] bg-[var(--cf-surface-2)] @3xl:w-[320px] @3xl:overflow-y-auto @3xl:border-l @3xl:border-t-0 @5xl:w-[360px]"
            >
              {selectedTask ? (
                <div className="flex flex-col gap-3.5 px-5 py-[18px]">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge tone={STATUS_TONE[selectedTask.status]}>{selectedTask.status}</Badge>
                    <span className="flex-1" />
                    <button
                      type="button"
                      onClick={() => cycleStatus(selectedTask, selectedTask.status === "Done" ? "Open" : "Done")}
                      className={btn.secondarySm}
                    >
                      <Check className="size-3.5" aria-hidden="true" />
                      Mark {selectedTask.status === "Done" ? "Open" : "Done"}
                    </button>
                  </div>

                  <h2 className="m-0 text-[18px] font-semibold leading-[1.35] text-[var(--cf-text)]">
                    {selectedTask.title}
                  </h2>

                  {selectedTask.owner === "Agent requires approval" && selectedTask.status !== "Done" && (
                    <div className="flex items-start gap-2.5 rounded-[10px] border border-[var(--cf-amber-border)] bg-[var(--cf-amber-soft)] px-3 py-2.5 text-[12.5px] leading-[1.45] text-[var(--cf-amber-text)]">
                      <Clock className="mt-px size-[15px] shrink-0" aria-hidden="true" />
                      <span>The agent needs your approval before this goes out.</span>
                    </div>
                  )}

                  <dl className="m-0 grid grid-cols-2 gap-3">
                    <div className="flex min-w-0 flex-col gap-[3px]">
                      <dt className="text-[11.5px] font-semibold uppercase tracking-[0.04em] text-[var(--cf-text-50)]">
                        Goal
                      </dt>
                      <dd className="m-0 text-[13px] text-[var(--cf-text)]">{selectedTask.goal}</dd>
                    </div>
                    <div className="flex min-w-0 flex-col gap-[3px]">
                      <dt className="text-[11.5px] font-semibold uppercase tracking-[0.04em] text-[var(--cf-text-50)]">
                        Category
                      </dt>
                      <dd className="m-0 text-[13px] text-[var(--cf-text)]">{selectedTask.category}</dd>
                    </div>
                    <div className="col-span-2 flex min-w-0 flex-col gap-[3px]">
                      <dt className="text-[11.5px] font-semibold uppercase tracking-[0.04em] text-[var(--cf-text-50)]">
                        Owner
                      </dt>
                      <dd className="m-0 text-[13px] text-[var(--cf-text)]">{selectedTask.owner}</dd>
                    </div>
                  </dl>

                  <div className="flex flex-col gap-[5px]">
                    <h3 className="m-0 [font-family:var(--cf-font)] text-[11.5px] font-semibold uppercase tracking-[0.04em] text-[var(--cf-text-50)]">
                      {selectedTask.owner !== "User task" && selectedTask.status !== "Open"
                        ? "What the agent did"
                        : "Notes"}
                    </h3>
                    <p className="m-0 text-[13px] leading-[1.55] text-[var(--cf-text-90)]">{selectedTask.detail}</p>
                  </div>

                  {selectedTask.proof && (
                    <div className="flex flex-col gap-[5px]">
                      <h3 className="m-0 [font-family:var(--cf-font)] text-[11.5px] font-semibold uppercase tracking-[0.04em] text-[var(--cf-text-50)]">
                        Proof
                      </h3>
                      <p className="m-0 flex items-start gap-2 text-[13px] leading-normal text-[var(--cf-text-90)]">
                        <Check className="mt-0.5 size-[15px] shrink-0 text-[var(--cf-green)]" strokeWidth={2.4} aria-hidden="true" />
                        <span>{selectedTask.proof}</span>
                      </p>
                    </div>
                  )}

                  {selectedTask.linkedApp && (
                    <div className="mt-0.5 flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => onNavigate(selectedTask.linkedApp!)}
                        className={inkBtn}
                      >
                        <span>Inspect work in {COFOUNDER_APPS[selectedTask.linkedApp].label}</span>
                        <ArrowRight className="size-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  )}

                  <div className="mt-1 flex flex-col gap-2.5 border-t border-[var(--cf-border-subtle)] pt-4">
                    <h3 className="m-0 [font-family:var(--cf-font)] text-[11.5px] font-semibold uppercase tracking-[0.04em] text-[var(--cf-text-50)]">
                      Activity
                    </h3>
                    <div className="flex items-start gap-2.5">
                      <BrandMark size={24} className="mt-0.5" />
                      <div className="text-[12.5px] leading-normal">
                        <strong className="font-semibold text-[var(--cf-text)]">The agent</strong>{" "}
                        <span className="text-[var(--cf-text-70)]">
                          {selectedTask.status === "Done"
                            ? "completed this task."
                            : selectedTask.status === "In progress"
                            ? "is actively working on this task."
                            : "queued this task under the active goal."}
                        </span>
                        <div className="mt-0.5 text-[12px] text-[var(--cf-text-50)]">
                          Updated {selectedTask.updatedAt}
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="flex flex-1 items-center justify-center px-6 py-10 text-center text-[13px] text-[var(--cf-text-50)]">
                  Select a task to view execution details.
                </div>
              )}
            </aside>
          </div>
        </div>
      </div>
    </div>
  );
}
