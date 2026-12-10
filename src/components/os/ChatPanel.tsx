"use client";

import React, { useState, useRef, useEffect } from "react";
import { ArrowUp, ChevronRight, Check, Clock, LoaderCircle, X, Sparkles } from "lucide-react";
import { AgentToolCall, AppViewId, ApprovalCard, COFOUNDER_APPS, CompanyWorkspace } from "../../lib/types";
import { useCofounderStore } from "../../lib/store";
import { BrandMark } from "../brand/BrandMark";
import { btn } from "./ui";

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

const focusRing = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--cf-ring)]";

/** The agent's small avatar beside its messages. */
function AgentAvatar() {
  return <BrandMark size={26} className="mt-px" />;
}

function StepStatusIcon({ status }: { status: AgentToolCall["status"] }) {
  if (status === "running") {
    return <LoaderCircle className="mt-[3px] size-3.5 shrink-0 animate-spin text-[var(--cf-accent)]" role="img" aria-label="Running" />;
  }
  if (status === "approval_needed") {
    return <Clock className="mt-[3px] size-3.5 shrink-0 text-[var(--cf-amber-text)]" role="img" aria-label="Needs approval" />;
  }
  return (
    <Check className="mt-[3px] size-3.5 shrink-0 text-[var(--cf-green)]" strokeWidth={2.6} role="img" aria-label="Done" />
  );
}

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

  const status = agentWorking
    ? { label: "Working", className: "bg-[var(--cf-accent-soft)] text-[var(--cf-accent-text)]", dot: "bg-[var(--cf-accent)] animate-cf-pulse" }
    : agentOffline
      ? { label: "Offline", className: "bg-[var(--cf-well)] text-[var(--cf-text-50)]", dot: "bg-[var(--cf-text-30)]" }
      : { label: "Ready", className: "bg-[var(--cf-green-soft)] text-[var(--cf-green)]", dot: "bg-[var(--cf-green)]" };

  return (
    <aside aria-label="Agent" className="flex h-full w-full min-w-0 flex-col bg-[var(--cf-raised)] text-[var(--cf-text)]">
      {/* Header */}
      <div className="flex h-[60px] shrink-0 items-center gap-2.5 border-b border-[var(--cf-border-subtle)] pr-3 pl-[18px]">
        <h2 className="m-0 text-[16px] font-semibold">Agent</h2>
        <span
          role="status"
          title={
            agentWorking
              ? agentActivityText || "The agent is working…"
              : agentOffline
                ? "The agent is offline: the server isn’t connected to Claude"
                : `Working on ${company.name}`
          }
          className={`inline-flex h-6 items-center gap-1.5 rounded-full px-[9px] text-[12px] font-medium ${status.className}`}
        >
          <span aria-hidden="true" className={`size-[7px] rounded-full ${status.dot}`} />
          {status.label}
          {agentOffline && !agentWorking && (
            <span className="sr-only">: the server isn’t connected to Claude</span>
          )}
        </span>
      </div>

      {/* Company goal */}
      <div className="shrink-0 px-4 pt-3">
        <div className="rounded-[12px] border border-[var(--cf-border-subtle)] bg-[var(--cf-surface-2)] px-3 py-2.5">
          <div className="flex items-baseline justify-between gap-3 text-[12px]">
            <span className="min-w-0 truncate text-[var(--cf-text-80)]">
              <span className="font-semibold text-[var(--cf-text-50)]">Goal: </span>
              <span className="font-medium">{company.goalTitle || "not set yet"}</span>
            </span>
            <span className="font-mono-cf shrink-0 text-[11.5px] font-medium text-[var(--cf-text-70)]">
              {company.goalCurrent}/{company.goalTarget} ({progressPct}%)
            </span>
          </div>
          <div
            role="progressbar"
            aria-label="Goal progress"
            aria-valuemin={0}
            aria-valuemax={company.goalTarget}
            aria-valuenow={company.goalCurrent}
            className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-[var(--cf-border)]"
          >
            <div
              className="h-full rounded-full bg-[var(--cf-accent)] transition-all duration-500"
              style={{ width: `${progressPct}%` }}
            />
          </div>
        </div>
      </div>

      {/* Conversation */}
      <div ref={scrollRef} className="cf-scroll flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-[18px] py-4">
        <div className="flex justify-center">
          <span className="rounded-full bg-[var(--cf-well)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--cf-text-50)]">
            Today
          </span>
        </div>

        {company.chat.map((turn) =>
          turn.role === "user" ? (
            <div key={turn.id} className="flex flex-col items-end">
              <div className="max-w-[82%] whitespace-pre-wrap break-words rounded-[14px_14px_4px_14px] bg-[var(--cf-pad)] px-[13px] py-2.5 text-[13.5px] leading-normal text-[var(--cf-text)]">
                {turn.text}
              </div>
              <span className="mt-1 pr-1 text-[11px] text-[var(--cf-text-50)]">{turn.timestamp}</span>
            </div>
          ) : (
            <div key={turn.id} className="flex items-start gap-2.5">
              <AgentAvatar />
              <div className="flex min-w-0 flex-1 flex-col gap-2.5">
                {turn.explanation && (
                  <p className="m-0 mt-[3px] text-[13px] leading-[1.55] text-[var(--cf-text-70)]">{turn.explanation}</p>
                )}

                {/* The steps the agent took; each opens the app it worked in */}
                {turn.toolCalls && turn.toolCalls.length > 0 && (
                  <div className="flex flex-col gap-2 rounded-[10px] border border-[var(--cf-border-subtle)] bg-[var(--cf-surface-2)] px-3 py-2.5">
                    <span className="text-[11.5px] font-semibold uppercase tracking-[0.04em] text-[var(--cf-text-50)]">
                      {(() => {
                        const total = turn.toolCalls.length;
                        const done = turn.toolCalls.filter((tc) => tc.status === "completed").length;
                        const noun = total === 1 ? "step" : "steps";
                        return done === total ? `${total} ${noun} done` : `${done} of ${total} ${noun} done`;
                      })()}
                    </span>
                    <ul className="m-0 flex list-none flex-col gap-1 p-0">
                      {turn.toolCalls.map((tc) => {
                        const expanded = !!expandedTools[tc.id];
                        return (
                          <li key={tc.id} className="group flex items-start gap-2">
                            <StepStatusIcon status={tc.status} />
                            <button
                              type="button"
                              onClick={() => onOpenApp(tc.app)}
                              className={`min-w-0 flex-1 rounded-[4px] text-left ${focusRing}`}
                            >
                              <span className="block break-words text-[12.5px] leading-snug text-[var(--cf-text-80)] group-hover:text-[var(--cf-accent-text)]">
                                {tc.title}
                              </span>
                              {tc.subtitle && (
                                <span className="block truncate text-[11.5px] leading-snug text-[var(--cf-text-50)]">
                                  {tc.subtitle}
                                </span>
                              )}
                              {tc.badges && tc.badges.length > 0 && (
                                <span className="mt-1 flex flex-wrap gap-1">
                                  {tc.badges.map((b) => (
                                    <span
                                      key={b}
                                      className="inline-flex h-5 items-center rounded-[6px] border border-[var(--cf-border-subtle)] bg-[var(--cf-raised)] px-1.5 text-[11px] font-medium text-[var(--cf-text-70)]"
                                    >
                                      {b}
                                    </span>
                                  ))}
                                </span>
                              )}
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setExpandedTools((p) => ({ ...p, [tc.id]: !expanded }));
                                onOpenApp(tc.app);
                              }}
                              title={`Open ${tc.appLabel}`}
                              aria-label={`Open ${tc.appLabel}`}
                              className={`-my-0.5 flex size-7 shrink-0 items-center justify-center rounded-[7px] text-[var(--cf-text-50)] hover:bg-[var(--cf-hover)] hover:text-[var(--cf-text)] ${focusRing}`}
                            >
                              <ChevronRight className="size-3.5" aria-hidden="true" />
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                )}

                {turn.text && (
                  <p className="m-0 mt-[3px] whitespace-pre-wrap break-words text-[13.5px] leading-[1.55] text-[var(--cf-text)]">
                    {turn.text}
                  </p>
                )}

                {turn.proofSummary && (
                  <div className="rounded-[9px] border border-[var(--cf-border-subtle)] bg-[var(--cf-well)] px-2.5 py-1.5 text-[12px] font-medium text-[var(--cf-text-70)]">
                    {turn.proofSummary}
                  </div>
                )}

                {/* Steps that wait for a person's approval */}
                {turn.approvals?.map((approval) => {
                  const copy =
                    approval.kind === "send_email" && company.mailbox?.connected
                      ? SENT_EMAIL_COPY
                      : APPROVAL_COPY[approval.kind];
                  const busy = !!busyApprovals[approval.id];
                  const appLabel = COFOUNDER_APPS[approval.app]?.label ?? "app";
                  const inspect = (
                    <button
                      type="button"
                      onClick={() => onOpenApp(approval.app)}
                      className={`inline-flex h-9 items-center rounded-[6px] px-1.5 text-[13px] font-medium text-[var(--cf-accent-text)] hover:underline ${focusRing}`}
                    >
                      Open in {appLabel}
                    </button>
                  );
                  return (
                    <div
                      key={approval.id}
                      className="flex flex-col gap-2.5 rounded-[12px] border border-[var(--cf-amber-border)] bg-[var(--cf-amber-soft)]/45 p-3.5"
                    >
                      <span className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-[var(--cf-amber-text)]">
                        <Clock className="size-3.5" strokeWidth={2.2} aria-hidden="true" />
                        {approval.status === "pending" ? "Needs your approval" : "Decided"}
                      </span>
                      <div className="flex flex-col gap-[3px]">
                        <p className="m-0 text-[14px] font-semibold text-[var(--cf-text)]">{approval.title}</p>
                        <p className="m-0 text-[12.5px] leading-[1.45] text-[var(--cf-text-70)]">
                          {approval.description}
                        </p>
                      </div>
                      {approval.status === "pending" ? (
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void decide(approval, true)}
                            className={btn.primarySm}
                          >
                            <Check className="size-3.5" aria-hidden="true" />
                            {busy ? "Saving…" : copy.approve}
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void decide(approval, false)}
                            className={btn.secondarySm}
                          >
                            <X className="size-3.5" aria-hidden="true" />
                            Decline
                          </button>
                          {inspect}
                        </div>
                      ) : (
                        <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
                          <div
                            className={`flex items-center gap-1.5 text-[12px] font-medium ${
                              approval.status === "approved" ? "text-[var(--cf-green)]" : "text-[var(--cf-text-50)]"
                            }`}
                          >
                            {approval.status === "approved" ? (
                              <Check className="size-3.5 shrink-0" aria-hidden="true" />
                            ) : (
                              <X className="size-3.5 shrink-0" aria-hidden="true" />
                            )}
                            {approval.status === "approved" ? copy.approved : copy.declined}
                          </div>
                          {inspect}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )
        )}

        {agentWorking && (
          <div className="flex items-center gap-2.5">
            <AgentAvatar />
            <span className="inline-flex min-w-0 items-center gap-2 text-[13px] text-[var(--cf-text-70)]">
              <LoaderCircle className="size-3.5 shrink-0 animate-spin text-[var(--cf-accent)]" aria-hidden="true" />
              <span className="min-w-0">{agentActivityText || "The agent is working…"}</span>
            </span>
          </div>
        )}
      </div>

      {/* Suggestions and composer */}
      <div className="flex shrink-0 flex-col gap-2.5 px-4 pt-3 pb-4">
        <div className="-mx-4 flex gap-1.5 overflow-x-auto px-4 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {QUICK_SUGGESTIONS.slice(0, 3).map((sug) => (
            <button
              key={sug}
              type="button"
              disabled={agentWorking}
              onClick={() => void sendAgentPrompt(company.id, sug, onOpenApp)}
              className={`h-[30px] shrink-0 rounded-full border border-[var(--cf-border)] bg-[var(--cf-raised)] px-[11px] text-[12px] text-[var(--cf-text-70)] transition-colors hover:border-[var(--cf-border-strong)] hover:text-[var(--cf-text)] disabled:opacity-50 ${focusRing}`}
            >
              {sug}
            </button>
          ))}
        </div>

        <form
          onSubmit={handleSubmit}
          className="flex flex-col gap-2 rounded-[14px] border border-[var(--cf-border-strong)] bg-[var(--cf-raised)] py-2.5 pr-3 pl-3.5 shadow-[var(--cf-shadow-raised)] transition-[border-color,box-shadow] focus-within:border-[var(--cf-accent)] focus-within:shadow-[0_0_0_3px_var(--cf-accent-soft)]"
        >
          <label htmlFor="agent-input" className="sr-only">
            Message the agent
          </label>
          <input
            id="agent-input"
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder={`Ask the agent to do anything for ${company.name}…`}
            disabled={agentWorking}
            className="h-9 w-full min-w-0 bg-transparent text-[13.5px] text-[var(--cf-text)] placeholder:text-[var(--cf-text-40)] focus:outline-none disabled:opacity-60"
          />
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                const random = QUICK_SUGGESTIONS[Math.floor(Math.random() * QUICK_SUGGESTIONS.length)];
                setInput(random);
              }}
              title="Insert prompt idea"
              aria-label="Insert prompt idea"
              className={`flex size-9 shrink-0 items-center justify-center rounded-[9px] border border-[var(--cf-border)] bg-[var(--cf-raised)] text-[var(--cf-text-70)] transition-colors hover:bg-[var(--cf-hover)] hover:text-[var(--cf-text)] ${focusRing}`}
            >
              <Sparkles className="size-4" aria-hidden="true" />
            </button>
            <span className="flex-1" />
            <button
              type="submit"
              disabled={!input.trim() || agentWorking}
              aria-label="Send message"
              className={`cf-primary-pill flex size-10 shrink-0 items-center justify-center rounded-[10px] disabled:opacity-40 ${focusRing}`}
            >
              <ArrowUp className="size-4" strokeWidth={2.2} aria-hidden="true" />
            </button>
          </div>
        </form>
      </div>
    </aside>
  );
}
