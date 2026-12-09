"use client";

import React, { useState } from "react";
import { Map, CheckCircle2, Clock, Circle, ArrowRight, Plus } from "lucide-react";
import { AppViewId, CompanyWorkspace, RoadmapMilestone } from "../../../lib/types";
import { useCofounderStore } from "../../../lib/store";
import { toast } from "sonner";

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

  const stages: RoadmapMilestone["stage"][] = [
    "Idea stage",
    "Initial stage",
    "Identity stage",
    "Growth stage",
  ];

  const activeNode = company.roadmap.find((m) => m.key === selectedKey) || null;
  const doneCount = company.roadmap.filter((m) => m.status === "done").length;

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

  return (
    <div className="flex h-full flex-col overflow-hidden">
      <header className="flex items-center justify-between border-b border-[var(--cf-border-subtle)] bg-[var(--cf-surface)] px-4 py-2.5 shrink-0">
        <div className="flex items-center gap-2.5">
          <Map className="size-4.5 text-[#559a12]" />
          <h2 className="text-[14px] font-semibold text-[var(--cf-text)]">
            {company.name} Roadmap
          </h2>
          <span className="rounded-full bg-[var(--cf-well)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--cf-text-70)]">
            {doneCount} of {company.roadmap.length} completed
          </span>
        </div>

        <button
          type="button"
          onClick={() => setAdding((v) => !v)}
          className="cf-glass-btn inline-flex items-center gap-1 rounded-full px-3 py-1 text-[12px] font-medium"
        >
          <Plus className="size-3.5" />
          <span>Add Milestone</span>
        </button>
      </header>

      <div className="cf-dot-grid cf-scroll flex-1 overflow-y-auto p-6 space-y-6">
        {adding && (
          <form onSubmit={handleAdd} className="cf-card rounded-[14px] p-4 grid grid-cols-1 sm:grid-cols-4 gap-2.5 items-end">
            <div>
              <label className="text-[11px] text-[var(--cf-text-50)] block mb-1">Stage</label>
              <select
                value={stage}
                onChange={(e) => setStage(e.target.value as RoadmapMilestone["stage"])}
                className="h-8 w-full rounded-[7px] border border-[var(--cf-border)] bg-[var(--cf-well)] px-2 text-[12px]"
              >
                {stages.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="text-[11px] text-[var(--cf-text-50)] block mb-1">Milestone title</label>
              <input
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Incorporate Delaware LLC"
                className="h-8 w-full rounded-[7px] border border-[var(--cf-border)] bg-[var(--cf-well)] px-2.5 text-[12px]"
              />
            </div>
            <div>
              <label className="text-[11px] text-[var(--cf-text-50)] block mb-1">Details</label>
              <input
                type="text"
                value={detail}
                onChange={(e) => setDetail(e.target.value)}
                placeholder="Success criteria"
                className="h-8 w-full rounded-[7px] border border-[var(--cf-border)] bg-[var(--cf-well)] px-2.5 text-[12px]"
              />
            </div>
            <button
              type="submit"
              className="h-8 rounded-[7px] bg-[#202020] dark:bg-white px-3 text-[12px] font-medium text-white dark:text-[#202020]"
            >
              Add to Board
            </button>
          </form>
        )}

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
          {stages.map((st) => {
            const nodes = company.roadmap.filter((m) => m.stage === st);
            const completed = nodes.filter((n) => n.status === "done").length;
            return (
              <div
                key={st}
                className="rounded-[14px] border border-[var(--cf-border)] bg-[var(--cf-surface)]/90 backdrop-blur-xs p-4 space-y-3 shadow-xs"
              >
                <div className="flex items-center justify-between">
                  <span className="font-mono-cf rounded-full bg-[var(--cf-well)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--cf-text-80)] border border-[var(--cf-border-subtle)]">
                    {st}
                  </span>
                  <span className="font-mono-cf text-[11px] text-[var(--cf-text-50)]">
                    {completed}/{nodes.length}
                  </span>
                </div>

                <ul className="space-y-2.5">
                  {nodes.map((node) => {
                    const selected = activeNode?.key === node.key;
                    return (
                      <li key={node.key}>
                        <div
                          onClick={() => setSelectedKey(node.key)}
                          className={`cursor-pointer rounded-[11px] border p-3 transition-all ${
                            selected
                              ? "border-[var(--cf-blue)] bg-[var(--cf-raised)] shadow-sm"
                              : "border-[var(--cf-border-subtle)] bg-[var(--cf-raised)] hover:border-[var(--cf-border)]"
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="space-y-0.5">
                              <p className="text-[13px] font-semibold text-[var(--cf-text)]">
                                {node.title}
                              </p>
                              <span className="text-[11px] text-[var(--cf-text-50)]">
                                {node.roleLabel}
                              </span>
                            </div>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                toggleStatus(node);
                              }}
                              title="Cycle status"
                            >
                              {node.status === "done" ? (
                                <CheckCircle2 className="size-4.5 text-[#2e9a4a]" />
                              ) : node.status === "active" ? (
                                <Clock className="size-4.5 text-[#1c6fd9]" />
                              ) : (
                                <Circle className="size-4.5 text-[var(--cf-text-30)]" />
                              )}
                            </button>
                          </div>
                        </div>
                      </li>
                    );
                  })}
                  {nodes.length === 0 && (
                    <li className="py-4 text-center text-[11.5px] text-[var(--cf-text-40)]">
                      No milestones in this stage
                    </li>
                  )}
                </ul>
              </div>
            );
          })}
        </div>

        {activeNode && (
          <div className="cf-card rounded-[14px] p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <h3 className="text-[16px] font-semibold text-[var(--cf-text)]">
                  {activeNode.title}
                </h3>
                <span className="rounded-full bg-[var(--cf-well)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--cf-text-70)]">
                  {activeNode.stage} · {activeNode.roleLabel}
                </span>
              </div>
              <p className="text-[13px] text-[var(--cf-text-70)]">{activeNode.detail}</p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => toggleStatus(activeNode)}
                className="cf-glass-btn rounded-[8px] px-3 py-1.5 text-[12px] font-medium"
              >
                Mark {activeNode.status === "done" ? "In progress" : "Completed"}
              </button>
              <button
                type="button"
                onClick={() => onNavigate(activeNode.app)}
                className="inline-flex items-center gap-1.5 rounded-[8px] bg-[#202020] dark:bg-white px-3.5 py-1.5 text-[12px] font-medium text-white dark:text-[#202020]"
              >
                <span>Open linked app</span>
                <ArrowRight className="size-3.5" />
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
