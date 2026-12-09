"use client";

import React, { useState, useRef, useEffect } from "react";
import { Plus, ArrowUp, ChevronRight, Check, X, Sparkles } from "lucide-react";
import { AppViewId, ApprovalCard, COFOUNDER_APPS, CompanyWorkspace } from "../../lib/types";
import { useCofounderStore } from "../../lib/store";

const QUICK_SUGGESTIONS = [
  "Plan this week's tasks toward our goal",
  "Build a list of 10 prospects in Contacts",
  "Write a one-page FAQ for customers in Files",
  "Draft an intro email to our best prospect",
  "Book a planning call on Calendar for tomorrow",
];

/**
 * Approving records the step in the app. Email is really sent once the server
 * has a mail provider (see SENT_EMAIL_COPY); social, ad and domain providers
 * are not connected yet, so those steps are recorded but not carried out.
 */
const APPROVAL_COPY: Record<ApprovalCard["kind"], { approve: string; approved: string; declined: string }> = {
  send_email: {
    approve: "Approve (simulated send)",
    approved: "Approved: marked as sent (simulated, no email left the app)",
    declined: "Declined: nothing was sent",
  },
  publish_social_post: {
    approve: "Approve (simulated post)",
    approved: "Approved: scheduled (simulated, nothing was posted)",
    declined: "Declined: kept as a draft",
  },
  launch_ad_campaign: {
    approve: "Approve (simulated launch)",
    approved: "Approved: marked active (simulated, no money spent)",
    declined: "Declined: the campaign stays paused",
  },
  register_domain: {
    approve: "Approve (simulated purchase)",
    approved: "Approved: recorded (simulated, nothing was bought)",
    declined: "Declined: not registered",
  },
};

/** send_email copy when the company mailbox is connected and approving really sends. */
const SENT_EMAIL_COPY = {
  approve: "Approve & send",
  approved: "Approved: sent from your mailbox",
  declined: "Declined: nothing was sent",
};

export function ChatPanel({
  company,
  onOpenApp,
}: {
  company: CompanyWorkspace;
  onOpenApp: (app: AppViewId) => void;
}) {
  const { agent, sendAgentPrompt, agentWorking, agentActivityText, resolveApproval } = useCofounderStore();
  const [input, setInput] = useState("");
  const [expandedTools, setExpandedTools] = useState<Record<string, boolean>>({});
  const [busyApprovals, setBusyApprovals] = useState<Record<string, boolean>>({});
  const agentOffline = agent !== null && !agent.configured;

  const decide = async (approval: ApprovalCard, approved: boolean) => {
    if (busyApprovals[approval.id]) return;
    setBusyApprovals((prev) => ({ ...prev, [approval.id]: true }));
    try {
      await resolveApproval(company.id, approval.id, approved);
    } finally {
      setBusyApprovals((prev) => {
        const next = { ...prev };
        delete next[approval.id];
        return next;
      });
    }
  };
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [company.chat.length, agentWorking]);

  const progressPct = Math.min(100, Math.round((company.goalCurrent / Math.max(1, company.goalTarget)) * 100));

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!input.trim() || agentWorking) return;
    const prompt = input;
    setInput("");
    await sendAgentPrompt(company.id, prompt, onOpenApp);
  };

  return (
    <aside className="flex h-full w-full flex-col bg-[var(--cf-canvas)] text-[var(--cf-text)] md:w-[328px] lg:w-[356px] shrink-0">
      {/* Cofounder Sunflower Header Capsule */}
      <div className="flex flex-col items-center gap-2.5 px-5 pt-4 pb-2">
        <div className="relative flex flex-col items-center">
          <div
            className={`relative flex size-[62px] items-center justify-center rounded-full bg-[var(--cf-raised)] shadow-[0_2px_10px_rgba(0,0,0,0.07),0_0_0_1px_var(--cf-border-subtle)] transition-transform duration-300 ${
              agentWorking ? "scale-105" : "hover:scale-105"
            }`}
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/brand/sunflower-color.svg"
              alt="Cofounder sunflower"
              className="size-10"
              style={{ imageRendering: "pixelated" }}
            />
            <span
              className={`absolute right-0.5 bottom-0.5 size-3 rounded-full border-2 border-[var(--cf-raised)] ${
                agentWorking ? "bg-[#3d86ee] animate-cf-pulse" : "bg-[#2e9a4a]"
              }`}
            />
          </div>
          <div className="-mt-2 z-10 flex h-[28px] items-center gap-1.5 rounded-full bg-[var(--cf-raised)] px-3.5 shadow-[0_0_0_1px_var(--cf-border),0_3px_8px_-4px_rgba(0,0,0,0.16)]">
            <span className="font-mark text-[17px] leading-none text-[var(--cf-text)]">
              Cofounder
            </span>
          </div>
        </div>

        {/* Live Agent Status Line */}
        <div className="flex min-h-[18px] items-center justify-center gap-1.5 text-[11.5px] text-[var(--cf-text-50)]">
          <span
            className={`size-[5.5px] rounded-full ${
              agentWorking ? "bg-[#3d86ee] animate-cf-pulse" : agentOffline ? "bg-[#b0b0a8]" : "bg-[#559a12]"
            }`}
          />
          <span className="truncate max-w-[260px]">
            {agentWorking
              ? agentActivityText || "Cofounder is working…"
              : agentOffline
                ? "Agent offline: no API key on the server"
                : `Working on ${company.name}`}
          </span>
        </div>

        {/* Company Goal Progress Bar */}
        <div className="w-full rounded-[10px] bg-[var(--cf-well)] px-3 py-2 border border-[var(--cf-border-subtle)]">
          <div className="flex items-center justify-between text-[11px]">
            <span className="font-medium text-[var(--cf-text-80)] truncate">
              Goal: {company.goalTitle || "not set yet"}
            </span>
            <span className="font-mono-cf text-[10.5px] font-medium text-[#559a12]">
              {company.goalCurrent}/{company.goalTarget} ({progressPct}%)
            </span>
          </div>
          <div className="mt-1.5 h-[4px] w-full overflow-hidden rounded-full bg-[var(--cf-border)]">
            <div
              className="h-full rounded-full bg-[#7ba644] transition-all duration-500"
              style={{ width: `${progressPct}%` }}
            />
          </div>
        </div>
      </div>

      {/* Chat Stream */}
      <div
        ref={scrollRef}
        className="cf-scroll flex-1 overflow-y-auto px-4 py-3 space-y-4"
      >
        <div className="flex justify-center">
          <span className="rounded-full bg-[var(--cf-well)] px-2.5 py-0.5 text-[10.5px] font-medium text-[var(--cf-text-50)]">
            Today
          </span>
        </div>

        {company.chat.map((turn) => (
          <div key={turn.id} className="flex flex-col gap-2">
            {turn.role === "user" ? (
              <div className="flex flex-col items-end">
                <div className="max-w-[86%] whitespace-pre-wrap break-words rounded-[15px] bg-[#dcecff] dark:bg-[#1e3a5f] px-3 py-2 text-[12.5px] leading-[1.48] text-[#173e66] dark:text-[#e0f0ff]">
                  {turn.text}
                </div>
                <span className="mt-0.5 pr-1 text-[10px] text-[var(--cf-text-40)]">
                  {turn.timestamp}
                </span>
              </div>
            ) : (
              <div className="flex flex-col gap-2">
                {turn.explanation && (
                  <p className="text-[12.5px] leading-[1.5] text-[var(--cf-text-70)]">
                    {turn.explanation}
                  </p>
                )}

                {/* Agent Tool Call Cards (Clickable to open the exact Cofounder OS app!) */}
                {turn.toolCalls && turn.toolCalls.length > 0 && (
                  <div className="flex flex-col gap-1.5">
                    {turn.toolCalls.map((tc) => {
                      const expanded = !!expandedTools[tc.id];
                      return (
                        <div
                          key={tc.id}
                          className="cf-card group rounded-[11px] p-2 transition-colors hover:border-[var(--cf-border)]"
                        >
                          <div className="flex items-center gap-2.5">
                            <button
                              type="button"
                              onClick={() => onOpenApp(tc.app)}
                              className="flex flex-1 items-center gap-2.5 text-left min-w-0"
                            >
                              <span className="flex size-7 shrink-0 items-center justify-center rounded-[7px] bg-[var(--cf-well)] border border-[var(--cf-border-subtle)]">
                                {/* eslint-disable-next-line @next/next/no-img-element */}
                                <img src={tc.icon} alt="" className="size-4.5" />
                              </span>
                              <span className="flex-1 min-w-0">
                                <span className="block truncate text-[12px] font-medium text-[var(--cf-text)] group-hover:text-[var(--cf-blue)]">
                                  {tc.title}
                                </span>
                                <span className="block truncate text-[11px] text-[var(--cf-text-50)]">
                                  {tc.subtitle}
                                </span>
                              </span>
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setExpandedTools((p) => ({ ...p, [tc.id]: !expanded }));
                                onOpenApp(tc.app);
                              }}
                              title={`Open ${tc.appLabel}`}
                              className="flex size-6 shrink-0 items-center justify-center rounded-md text-[var(--cf-text-40)] hover:bg-[var(--cf-hover)] hover:text-[var(--cf-text)]"
                            >
                              <ChevronRight className="size-3.5" />
                            </button>
                          </div>
                          {tc.badges && tc.badges.length > 0 && (
                            <div className="mt-1.5 flex flex-wrap gap-1 pl-9">
                              {tc.badges.map((b) => (
                                <span
                                  key={b}
                                  className="rounded-full bg-[var(--cf-well)] px-2 py-0.5 text-[10px] font-medium text-[var(--cf-text-70)]"
                                >
                                  {b}
                                </span>
                              ))}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}

                {turn.text && (
                  <p className="whitespace-pre-wrap break-words text-[12.5px] leading-[1.52] text-[var(--cf-text-90)]">
                    {turn.text}
                  </p>
                )}

                {turn.proofSummary && (
                  <div className="rounded-[9px] bg-[var(--cf-well)] px-2.5 py-1.5 text-[11px] font-medium text-[var(--cf-text-70)] border border-[var(--cf-border-subtle)]">
                    {turn.proofSummary}
                  </div>
                )}

                {/* Human-in-the-loop approval cards */}
                {turn.approvals?.map((approval) => {
                  const copy =
                    approval.kind === "send_email" && company.mailbox?.connected
                      ? SENT_EMAIL_COPY
                      : APPROVAL_COPY[approval.kind];
                  const busy = !!busyApprovals[approval.id];
                  return (
                    <div
                      key={approval.id}
                      className="rounded-[12px] border border-[#e9a82e]/40 bg-[#fffaf0] dark:bg-[#2a2418] p-3 shadow-xs"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1 rounded-full bg-[#e9a82e]/20 px-2 py-0.5 text-[10px] font-semibold text-[#9a6500] dark:text-[#f2b52b]">
                          {approval.status === "pending" ? "Needs your approval" : "Decided"}
                        </span>
                        <button
                          type="button"
                          onClick={() => onOpenApp(approval.app)}
                          className="text-[11px] font-medium text-[var(--cf-blue)] hover:underline"
                        >
                          Inspect in {COFOUNDER_APPS[approval.app]?.label ?? "app"} →
                        </button>
                      </div>
                      <p className="mt-1.5 text-[12.5px] font-semibold text-[var(--cf-text)]">{approval.title}</p>
                      <p className="mt-0.5 text-[11.5px] leading-relaxed text-[var(--cf-text-70)]">
                        {approval.description}
                      </p>
                      {approval.status === "pending" ? (
                        <div className="mt-2.5 flex items-center gap-2">
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void decide(approval, true)}
                            className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-[8px] bg-[#202020] dark:bg-white px-3 py-1.5 text-[11.5px] font-medium text-white dark:text-[#202020] hover:opacity-90 disabled:opacity-50"
                          >
                            <Check className="size-3.5" />
                            {busy ? "Saving…" : copy.approve}
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void decide(approval, false)}
                            className="cf-glass-btn inline-flex items-center justify-center gap-1 rounded-[8px] px-2.5 py-1.5 text-[11.5px] font-medium disabled:opacity-50"
                          >
                            <X className="size-3.5" />
                            Decline
                          </button>
                        </div>
                      ) : (
                        <div
                          className={`mt-2 flex items-center gap-1.5 text-[11px] font-medium ${
                            approval.status === "approved" ? "text-[#2e9a4a]" : "text-[var(--cf-text-50)]"
                          }`}
                        >
                          {approval.status === "approved" ? <Check className="size-3.5" /> : <X className="size-3.5" />}
                          {approval.status === "approved" ? copy.approved : copy.declined}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        ))}

        {agentWorking && (
          <div className="flex items-center gap-2 rounded-[11px] bg-[var(--cf-well)] px-3 py-2 text-[11.5px] text-[var(--cf-text-70)]">
            <Sparkles className="size-3.5 text-[#3d86ee] animate-spin" />
            <span>{agentActivityText || "Cofounder is executing tools…"}</span>
          </div>
        )}
      </div>

      {/* Quick Suggestion Pills */}
      <div className="flex gap-1.5 overflow-x-auto px-3.5 pb-2 no-scrollbar">
        {QUICK_SUGGESTIONS.slice(0, 3).map((sug) => (
          <button
            key={sug}
            type="button"
            disabled={agentWorking}
            onClick={() => void sendAgentPrompt(company.id, sug, onOpenApp)}
            className="shrink-0 rounded-full border border-[var(--cf-border)] bg-[var(--cf-raised)] px-2.5 py-1 text-[10.5px] text-[var(--cf-text-70)] hover:border-[var(--cf-text-40)] hover:text-[var(--cf-text)] transition-colors disabled:opacity-50"
          >
            {sug}
          </button>
        ))}
      </div>

      {/* Exact Pill Composer */}
      <div className="px-3.5 pb-3.5">
        <form
          onSubmit={handleSubmit}
          className="relative flex items-center gap-2 rounded-[22px] bg-[var(--cf-raised)] px-2 py-1.5 shadow-[0_0_0_0.5px_rgba(0,0,0,0.10),0_2px_4px_rgba(0,0,0,0.04),0_4px_10px_-2px_rgba(0,0,0,0.06)] dark:shadow-[0_0_0_1px_rgba(255,255,255,0.12)]"
        >
          <button
            type="button"
            onClick={() => {
              const random = QUICK_SUGGESTIONS[Math.floor(Math.random() * QUICK_SUGGESTIONS.length)];
              setInput(random);
            }}
            title="Insert prompt idea"
            className="flex size-7 shrink-0 items-center justify-center rounded-full border border-[var(--cf-border)] bg-[var(--cf-well)] text-[var(--cf-text-70)] hover:text-[var(--cf-text)]"
          >
            <Plus className="size-3.5" />
          </button>
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder={`Message Cofounder…`}
            disabled={agentWorking}
            className="h-7 flex-1 bg-transparent text-[12.5px] text-[var(--cf-text)] placeholder:text-[var(--cf-text-40)] focus:outline-none"
          />
          <button
            type="submit"
            disabled={!input.trim() || agentWorking}
            aria-label="Send message"
            className="flex size-7 shrink-0 items-center justify-center rounded-full bg-[#202020] dark:bg-white text-white dark:text-[#202020] transition-opacity disabled:opacity-30"
          >
            <ArrowUp className="size-3.5" strokeWidth={2.4} />
          </button>
        </form>
      </div>
    </aside>
  );
}
