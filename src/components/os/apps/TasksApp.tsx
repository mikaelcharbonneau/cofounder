"use client";

import React, { useState } from "react";
import {
  CheckCircle2,
  Clock,
  Circle,
  Search,
  Plus,
  Target,
  Tag,
  ListFilter,
  ArrowUpRight,
} from "lucide-react";
import { AppViewId, CompanyTask, CompanyWorkspace } from "../../../lib/types";
import { useCofounderStore } from "../../../lib/store";
import { toast } from "sonner";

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
      detail: `Queued for Cofounder autonomous execution under "${company.goalTitle}".`,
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

  return (
    <div className="flex h-full flex-col overflow-hidden">
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--cf-border-subtle)] bg-[var(--cf-surface)] px-4 py-2.5 shrink-0">
        <div className="flex items-center gap-2.5">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/app-rail/rail-tasks.svg" alt="" className="size-5" />
          <h2 className="text-[14px] font-semibold text-[var(--cf-text)]">Tasks</h2>
          <span className="rounded-full bg-[var(--cf-well)] px-2 py-0.5 text-[11px] font-medium text-[var(--cf-text-70)]">
            {company.tasks.filter((t) => t.status === "Done").length} of {company.tasks.length} done
          </span>
        </div>

        <div className="flex items-center gap-2">
          <div className="inline-flex rounded-[8px] bg-[var(--cf-well)] p-0.5 border border-[var(--cf-border-subtle)]">
            <button
              type="button"
              onClick={() => setGroupBy("goal")}
              title="Group by goal"
              className={`flex items-center gap-1 rounded-[6px] px-2 py-0.5 text-[11px] font-medium ${
                groupBy === "goal" ? "bg-[var(--cf-raised)] text-[var(--cf-text)] shadow-2xs" : "text-[var(--cf-text-50)]"
              }`}
            >
              <Target className="size-3" />
              <span>Goal</span>
            </button>
            <button
              type="button"
              onClick={() => setGroupBy("status")}
              title="Group by status"
              className={`flex items-center gap-1 rounded-[6px] px-2 py-0.5 text-[11px] font-medium ${
                groupBy === "status" ? "bg-[var(--cf-raised)] text-[var(--cf-text)] shadow-2xs" : "text-[var(--cf-text-50)]"
              }`}
            >
              <ListFilter className="size-3" />
              <span>Status</span>
            </button>
            <button
              type="button"
              onClick={() => setGroupBy("category")}
              title="Group by category"
              className={`flex items-center gap-1 rounded-[6px] px-2 py-0.5 text-[11px] font-medium ${
                groupBy === "category" ? "bg-[var(--cf-raised)] text-[var(--cf-text)] shadow-2xs" : "text-[var(--cf-text-50)]"
              }`}
            >
              <Tag className="size-3" />
              <span>Category</span>
            </button>
          </div>

          <button
            type="button"
            onClick={() => setAdding((v) => !v)}
            className="cf-glass-btn inline-flex items-center gap-1 rounded-full px-3 py-1 text-[12px] font-medium"
          >
            <Plus className="size-3.5" />
            <span>New Task</span>
          </button>
        </div>
      </header>

      <div className="flex flex-1 min-h-0 overflow-hidden">
        {/* Left Pane: Task List */}
        <section className="flex w-full md:w-[390px] shrink-0 flex-col border-r border-[var(--cf-border-subtle)] bg-[var(--cf-surface)]">
          <div className="space-y-2 border-b border-[var(--cf-border-subtle)] p-2.5">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 size-3.5 text-[var(--cf-text-40)]" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search tasks"
                className="h-7 w-full rounded-[7px] bg-[var(--cf-well)] pl-8 pr-2.5 text-[12px] text-[var(--cf-text)] placeholder:text-[var(--cf-text-40)] focus:outline-none"
              />
            </div>
            <div className="flex gap-1">
              {(["All", "In progress", "Open", "Done"] as const).map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setStatusFilter(st)}
                  className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium transition-colors ${
                    statusFilter === st
                      ? "bg-[#202020] text-white dark:bg-white dark:text-[#202020]"
                      : "bg-[var(--cf-well)] text-[var(--cf-text-70)] hover:text-[var(--cf-text)]"
                  }`}
                >
                  {st}
                </button>
              ))}
            </div>
          </div>

          {adding && (
            <form
              onSubmit={handleAddTask}
              className="border-b border-[var(--cf-border-subtle)] bg-[var(--cf-well)] p-3 space-y-2"
            >
              <input
                type="text"
                required
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                placeholder="What should Cofounder work on?"
                className="h-8 w-full rounded-[7px] border border-[var(--cf-border)] bg-[var(--cf-raised)] px-2.5 text-[12.5px]"
              />
              <div className="flex items-center justify-between">
                <select
                  value={newCat}
                  onChange={(e) => setNewCat(e.target.value as CompanyTask["category"])}
                  className="rounded-[6px] border border-[var(--cf-border)] bg-[var(--cf-raised)] px-2 py-1 text-[11.5px]"
                >
                  <option value="Sales">Sales</option>
                  <option value="Marketing">Marketing</option>
                  <option value="Product">Product</option>
                  <option value="Operations">Operations</option>
                </select>
                <div className="flex gap-1.5">
                  <button
                    type="button"
                    onClick={() => setAdding(false)}
                    className="px-2 text-[11.5px] text-[var(--cf-text-50)]"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="rounded-[6px] bg-[#202020] dark:bg-white px-3 py-1 text-[11.5px] font-medium text-white dark:text-[#202020]"
                  >
                    Add task
                  </button>
                </div>
              </div>
            </form>
          )}

          <div className="cf-scroll flex-1 overflow-y-auto p-2.5 space-y-4">
            {groups.map((grp) => (
              <div key={grp.key} className="space-y-1.5">
                <div className="flex items-center justify-between px-2 text-[11px] font-semibold uppercase tracking-wider text-[var(--cf-text-50)]">
                  <span>{grp.key}</span>
                  <span>{grp.items.length}</span>
                </div>
                <ul className="space-y-1">
                  {grp.items.map((tk) => {
                    const selected = selectedTask?.id === tk.id;
                    return (
                      <li key={tk.id}>
                        <div
                          onClick={() => setSelectedId(tk.id)}
                          className={`flex cursor-pointer items-start gap-2.5 rounded-[9px] px-2.5 py-2 transition-colors ${
                            selected
                              ? "bg-[#dcecff]/60 dark:bg-[#1e3a5f]/50"
                              : "hover:bg-[var(--cf-hover)]"
                          }`}
                        >
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              cycleStatus(tk);
                            }}
                            title="Toggle status"
                            className="mt-0.5 shrink-0"
                          >
                            {tk.status === "Done" ? (
                              <CheckCircle2 className="size-4 text-[#2e9a4a]" />
                            ) : tk.status === "In progress" ? (
                              <Clock className="size-4 text-[#1c6fd9]" />
                            ) : (
                              <Circle className="size-4 text-[var(--cf-text-40)]" />
                            )}
                          </button>
                          <div className="min-w-0 flex-1">
                            <p
                              className={`text-[12.5px] font-medium leading-snug ${
                                tk.status === "Done"
                                  ? "text-[var(--cf-text-50)] line-through"
                                  : "text-[var(--cf-text)]"
                              }`}
                            >
                              {tk.title}
                            </p>
                            <div className="mt-1 flex items-center gap-1.5 text-[10.5px] text-[var(--cf-text-50)]">
                              <span>{tk.category}</span>
                              <span>·</span>
                              <span>{tk.owner}</span>
                            </div>
                          </div>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))}
          </div>
        </section>

        {/* Right Pane: Task Inspector */}
        <section className="hidden md:flex flex-1 flex-col bg-[var(--cf-raised)] p-6 overflow-y-auto">
          {selectedTask ? (
            <div className="max-w-xl space-y-5">
              <div className="flex items-start justify-between gap-4">
                <div className="space-y-1">
                  <span
                    className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                      selectedTask.status === "Done"
                        ? "bg-[#2e9a4a]/15 text-[#2e9a4a]"
                        : selectedTask.status === "In progress"
                        ? "bg-[#1c6fd9]/15 text-[#1c6fd9]"
                        : "bg-[var(--cf-well)] text-[var(--cf-text-70)]"
                    }`}
                  >
                    {selectedTask.status}
                  </span>
                  <h3 className="text-[18px] font-semibold leading-snug text-[var(--cf-text)]">
                    {selectedTask.title}
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => cycleStatus(selectedTask, selectedTask.status === "Done" ? "Open" : "Done")}
                  className="cf-glass-btn shrink-0 rounded-[8px] px-3 py-1.5 text-[12px] font-medium"
                >
                  Mark {selectedTask.status === "Done" ? "Open" : "Done"}
                </button>
              </div>

              <div className="grid grid-cols-2 gap-3 rounded-[11px] bg-[var(--cf-well)] p-3.5 text-[12px] border border-[var(--cf-border-subtle)]">
                <div>
                  <span className="text-[var(--cf-text-50)] block text-[11px]">Goal</span>
                  <span className="font-medium text-[var(--cf-text)]">{selectedTask.goal}</span>
                </div>
                <div>
                  <span className="text-[var(--cf-text-50)] block text-[11px]">Category & Owner</span>
                  <span className="font-medium text-[var(--cf-text)]">
                    {selectedTask.category} · {selectedTask.owner}
                  </span>
                </div>
              </div>

              <div className="space-y-2">
                <h4 className="text-[12px] font-semibold uppercase tracking-wider text-[var(--cf-text-50)]">
                  Execution Notes
                </h4>
                <p className="text-[13.5px] leading-relaxed text-[var(--cf-text-90)]">
                  {selectedTask.detail}
                </p>
                {selectedTask.proof && (
                  <div className="rounded-[9px] bg-[#2e9a4a]/10 border border-[#2e9a4a]/25 px-3 py-2 text-[12px] font-medium text-[#2e9a4a]">
                    ✓ {selectedTask.proof}
                  </div>
                )}
              </div>

              {selectedTask.linkedApp && (
                <button
                  type="button"
                  onClick={() => onNavigate(selectedTask.linkedApp!)}
                  className="cf-glass-btn inline-flex items-center gap-1.5 rounded-[9px] px-3.5 py-2 text-[12.5px] font-medium"
                >
                  <span>Inspect work in app</span>
                  <ArrowUpRight className="size-3.5" />
                </button>
              )}

              <div className="border-t border-[var(--cf-border-subtle)] pt-4 space-y-2.5">
                <h4 className="text-[12px] font-semibold uppercase tracking-wider text-[var(--cf-text-50)]">
                  Activity
                </h4>
                <div className="flex items-start gap-2.5">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src="/brand/sunflower-color.svg"
                    alt="Cofounder"
                    className="size-6 mt-0.5"
                    style={{ imageRendering: "pixelated" }}
                  />
                  <div className="text-[12.5px]">
                    <strong className="font-semibold text-[var(--cf-text)]">Cofounder</strong>{" "}
                    <span className="text-[var(--cf-text-70)]">
                      {selectedTask.status === "Done"
                        ? "completed this task."
                        : selectedTask.status === "In progress"
                        ? "is actively working on this task."
                        : "queued this task under the active goal."}
                    </span>
                    <div className="mt-0.5 text-[11px] text-[var(--cf-text-40)]">
                      Updated {selectedTask.updatedAt}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          ) : (
            <div className="flex flex-1 items-center justify-center text-[13px] text-[var(--cf-text-50)]">
              Select a task to view execution details.
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
