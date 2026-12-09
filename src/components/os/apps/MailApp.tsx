"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  Inbox,
  Send,
  FileEdit,
  Mail as MailIcon,
  Search,
  Plus,
  RefreshCw,
  Check,
  Paperclip,
  PanelLeft,
} from "lucide-react";
import { CompanyWorkspace, MailDeliveryStatus, MailMessage, MailThread } from "../../../lib/types";
import { useCofounderStore } from "../../../lib/store";
import { toast } from "sonner";

type FolderFilter = "Inbox" | "Sent" | "Drafts" | "All mail";

const POLL_MS = 30_000;

const STATUS_CHIPS: Record<MailDeliveryStatus, { label: string; className: string }> = {
  awaiting_approval: { label: "Awaiting approval", className: "bg-[#fff4d6] text-[#8a5a00] border-[#f0d58a] dark:bg-[#3a2e10] dark:text-[#f3cf75] dark:border-[#5c4a1c]" },
  sending: { label: "Sending…", className: "bg-[var(--cf-well)] text-[var(--cf-text-70)] border-[var(--cf-border-subtle)]" },
  sent: { label: "Sent", className: "bg-[var(--cf-well)] text-[var(--cf-text-70)] border-[var(--cf-border-subtle)]" },
  delivered: { label: "Delivered", className: "bg-[#e3f6e8] text-[#1f7a3a] border-[#b9e4c5] dark:bg-[#123620] dark:text-[#7fd69a] dark:border-[#1f5a33]" },
  delayed: { label: "Delayed", className: "bg-[#fff4d6] text-[#8a5a00] border-[#f0d58a] dark:bg-[#3a2e10] dark:text-[#f3cf75] dark:border-[#5c4a1c]" },
  bounced: { label: "Bounced", className: "bg-[#fde8e8] text-[#b42318] border-[#f5c2c0] dark:bg-[#3d1515] dark:text-[#f19c97] dark:border-[#5e2222]" },
  complained: { label: "Marked as spam", className: "bg-[#fde8e8] text-[#b42318] border-[#f5c2c0] dark:bg-[#3d1515] dark:text-[#f19c97] dark:border-[#5e2222]" },
  failed: { label: "Failed", className: "bg-[#fde8e8] text-[#b42318] border-[#f5c2c0] dark:bg-[#3d1515] dark:text-[#f19c97] dark:border-[#5e2222]" },
  simulated: { label: "Not sent (simulated)", className: "bg-[var(--cf-well)] text-[var(--cf-text-50)] border-[var(--cf-border-subtle)]" },
};

function StatusChip({ message }: { message: MailMessage }) {
  if (!message.outgoing || !message.status) return null;
  const chip = STATUS_CHIPS[message.status];
  if (!chip) return null;
  return (
    <span
      title={message.statusNote || undefined}
      className={`shrink-0 rounded-full border px-1.5 py-0.5 text-[9.5px] font-medium ${chip.className}`}
    >
      {chip.label}
    </span>
  );
}

function lastOutgoing(thread: MailThread): MailMessage | undefined {
  for (let i = thread.messages.length - 1; i >= 0; i--) {
    if (thread.messages[i].outgoing) return thread.messages[i];
  }
  return undefined;
}

export function MailApp({ company }: { company: CompanyWorkspace }) {
  const { updateCompany, sendMail, refreshCompany } = useCofounderStore();
  const [folder, setFolder] = useState<FolderFilter>("Inbox");
  const [search, setSearch] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(company.mail[0]?.id ?? null);
  const [composing, setComposing] = useState(false);
  const [showFolders, setShowFolders] = useState(true);
  const [refreshed, setRefreshed] = useState(false);

  // Compose & Reply State
  const [toEmail, setToEmail] = useState("");
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [replyText, setReplyText] = useState("");
  const [sending, setSending] = useState(false);

  const mailConnected = company.mailbox?.connected === true;
  const mailboxAddress = company.mailbox?.address ?? "Mail isn't connected yet";

  const refresh = useCallback(() => refreshCompany(company.id), [refreshCompany, company.id]);

  // New mail and delivery updates arrive on the server; check for them while the app is open.
  useEffect(() => {
    const tick = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    const timer = window.setInterval(tick, POLL_MS);
    document.addEventListener("visibilitychange", tick);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [refresh]);

  const sentToast = (to: string, simulated: boolean) => {
    if (simulated) toast.success(`Saved, but not emailed to ${to}: mail isn't connected yet`);
    else toast.success(`Sent to ${to}`);
  };

  const filtered = company.mail.filter((m) => {
    const folderMatch = folder === "All mail" || m.folder === folder;
    const q = search.toLowerCase();
    const searchMatch =
      !q ||
      m.sender.toLowerCase().includes(q) ||
      m.subject.toLowerCase().includes(q) ||
      m.excerpt.toLowerCase().includes(q);
    return folderMatch && searchMatch;
  });

  const activeThread = company.mail.find((m) => m.id === selectedId) || null;

  const handleSelectThread = (thread: MailThread) => {
    setSelectedId(thread.id);
    setComposing(false);
    if (thread.unread) {
      updateCompany(company.id, (c) => ({
        ...c,
        mail: c.mail.map((m) => (m.id === thread.id ? { ...m, unread: false } : m)),
      }));
    }
  };

  const handleSaveDraft = (e: React.FormEvent) => {
    e.preventDefault();
    const nowTime = new Date().toLocaleTimeString("en-US", {
      hour: "numeric",
      minute: "2-digit",
    });
    const newThread: MailThread = {
      id: `mail-${Date.now()}`,
      folder: "Drafts",
      sender: toEmail.trim() || "Untitled recipient",
      senderEmail: toEmail.trim(),
      senderBadge: "Draft",
      subject: subject.trim() || "(No subject)",
      excerpt: body.trim().slice(0, 110) || "Empty message",
      time: nowTime,
      unread: false,
      messages: [
        {
          id: `msg-${Date.now()}`,
          author: company.name,
          authorEmail: company.mailbox?.address ?? "",
          time: nowTime,
          outgoing: true,
          body: body.trim(),
        },
      ],
    };

    updateCompany(company.id, (c) => ({
      ...c,
      mail: [newThread, ...c.mail],
    }));

    setComposing(false);
    setFolder("Drafts");
    setSelectedId(newThread.id);
    setToEmail("");
    setSubject("");
    setBody("");
    toast.success("Saved to Drafts");
  };

  const handleSendCompose = async (e: React.FormEvent) => {
    e.preventDefault();
    const to = toEmail.trim();
    if (!to || sending) return;
    setSending(true);
    const result = await sendMail(company.id, {
      mode: "new",
      to,
      subject: subject.trim() || "(No subject)",
      body: body.trim(),
    });
    setSending(false);
    if (!result) return;
    setComposing(false);
    setFolder("Sent");
    setSelectedId(result.threadId);
    setToEmail("");
    setSubject("");
    setBody("");
    sentToast(to, result.simulated);
  };

  const handleSendReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeThread || !replyText.trim() || sending) return;
    const thread = activeThread;
    setSending(true);
    const result = await sendMail(company.id, { mode: "reply", threadId: thread.id, body: replyText.trim() });
    setSending(false);
    if (!result) return;
    setReplyText("");
    sentToast(thread.senderEmail || thread.sender, result.simulated);
  };

  const handleSendDraft = async () => {
    if (!activeThread || sending) return;
    const thread = activeThread;
    setSending(true);
    const result = await sendMail(company.id, { mode: "draft", threadId: thread.id });
    setSending(false);
    if (!result) return;
    if (thread.folder === "Drafts") setFolder("Sent");
    setSelectedId(result.threadId);
    sentToast(thread.senderEmail || thread.sender, result.simulated);
  };

  const draftNeedsApproval =
    activeThread?.folder === "Drafts" && lastOutgoing(activeThread)?.status === "awaiting_approval";
  // A reply in an existing thread that the agent drafted, or that failed to send.
  const pendingReply =
    activeThread && activeThread.folder !== "Drafts" ? lastOutgoing(activeThread) : undefined;
  const pendingReplyAction =
    pendingReply?.status === "awaiting_approval" ? "Approve & send" : pendingReply?.status === "failed" ? "Try again" : null;

  const folders: { label: FolderFilter; icon: React.ReactNode; count?: number }[] = [
    {
      label: "Inbox",
      icon: <Inbox className="size-4" />,
      count: company.mail.filter((m) => m.folder === "Inbox").length,
    },
    { label: "Sent", icon: <Send className="size-4" /> },
    {
      label: "Drafts",
      icon: <FileEdit className="size-4" />,
      count: company.mail.filter((m) => m.folder === "Drafts").length,
    },
    { label: "All mail", icon: <MailIcon className="size-4" /> },
  ];

  return (
    <div className="flex h-full flex-col overflow-hidden">
      {/* Top App Bar */}
      <header className="flex items-center justify-between border-b border-[var(--cf-border-subtle)] bg-[var(--cf-surface)] px-4 py-2.5 shrink-0">
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => setShowFolders((v) => !v)}
            className="cf-glass-btn flex size-7 items-center justify-center rounded-[7px]"
            title="Toggle folders"
          >
            <PanelLeft className="size-3.5" />
          </button>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/app-rail/rail-mail.svg" alt="" className="size-5" />
          <h2 className="text-[14px] font-semibold text-[var(--cf-text)]">Mail</h2>
          <span
            className={`hidden sm:inline-flex rounded-full bg-[var(--cf-well)] px-2 py-0.5 text-[11px] text-[var(--cf-text-70)] ${
              mailConnected ? "font-mono-cf" : ""
            }`}
          >
            {mailboxAddress}
          </span>
        </div>

        <button
          type="button"
          onClick={() => setComposing(true)}
          className="cf-glass-btn inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[12px] font-medium"
        >
          <Plus className="size-3.5" />
          <span>New Email</span>
        </button>
      </header>

      <div className="flex flex-1 min-h-0 overflow-hidden">
        {/* Folders Sidebar */}
        {showFolders && (
          <nav className="hidden sm:flex w-[178px] shrink-0 flex-col justify-between border-r border-[var(--cf-border-subtle)] bg-[var(--cf-surface-2)] p-2.5">
            <div className="space-y-4">
              <ul className="space-y-0.5">
                {folders.map((f) => (
                  <li key={f.label}>
                    <button
                      type="button"
                      onClick={() => {
                        setFolder(f.label);
                        setComposing(false);
                      }}
                      className={`flex w-full items-center justify-between rounded-[8px] px-2.5 py-1.5 text-[12.5px] font-medium transition-colors ${
                        folder === f.label && !composing
                          ? "bg-[var(--cf-well)] text-[var(--cf-text)] shadow-2xs"
                          : "text-[var(--cf-text-70)] hover:bg-[var(--cf-hover)] hover:text-[var(--cf-text)]"
                      }`}
                    >
                      <span className="flex items-center gap-2">
                        {f.icon}
                        <span>{f.label}</span>
                      </span>
                      {typeof f.count === "number" && f.count > 0 && (
                        <span className="text-[11px] text-[var(--cf-text-50)] tabular-nums">
                          {f.count}
                        </span>
                      )}
                    </button>
                  </li>
                ))}
              </ul>

              <div>
                <div className="px-2.5 text-[10.5px] font-semibold uppercase tracking-wider text-[var(--cf-text-40)]">
                  Accounts
                </div>
                <div className="mt-1.5 flex items-center gap-2 rounded-[8px] bg-[var(--cf-well)] px-2.5 py-1.5 text-[12px] font-medium text-[var(--cf-text)]">
                  <span className="flex size-5 items-center justify-center rounded-full bg-[#202020] text-[10px] font-bold text-white">
                    {company.name[0]}
                  </span>
                  <span className="truncate">{company.name}</span>
                </div>
              </div>
            </div>

            <div className="flex items-center gap-1.5 px-2 py-1 text-[11px] text-[var(--cf-text-50)] truncate">
              <MailIcon className="size-3.5 shrink-0" />
              <span className="truncate">{mailboxAddress}</span>
            </div>
          </nav>
        )}

        {/* Thread List */}
        <section className="flex w-full md:w-[310px] shrink-0 flex-col border-r border-[var(--cf-border-subtle)] bg-[var(--cf-surface)]">
          <div className="flex items-center justify-between gap-2 border-b border-[var(--cf-border-subtle)] px-3 py-2">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 size-3.5 text-[var(--cf-text-40)]" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search this mailbox"
                className="h-7 w-full rounded-[7px] bg-[var(--cf-well)] pl-8 pr-2.5 text-[12px] text-[var(--cf-text)] placeholder:text-[var(--cf-text-40)] focus:outline-none focus:ring-1 focus:ring-[var(--cf-ring)]"
              />
            </div>
            <button
              type="button"
              onClick={async () => {
                await refresh();
                setRefreshed(true);
                setTimeout(() => setRefreshed(false), 2000);
              }}
              className="cf-glass-btn flex size-7 items-center justify-center rounded-[7px]"
              title="Refresh mail"
            >
              {refreshed ? <Check className="size-3.5 text-[#2e9a4a]" /> : <RefreshCw className="size-3.5" />}
            </button>
          </div>

          {!mailConnected && (
            <p className="border-b border-[var(--cf-border-subtle)] bg-[var(--cf-surface-2)] px-3.5 py-2 text-[11px] leading-snug text-[var(--cf-text-50)]">
              Mail isn&apos;t connected yet, so emails are saved here but not delivered, and no new mail arrives.
            </p>
          )}

          <ul className="cf-scroll flex-1 divide-y divide-[var(--cf-border-subtle)] overflow-y-auto">
            {filtered.map((thread) => {
              const selected = thread.id === selectedId && !composing;
              return (
                <li key={thread.id}>
                  <button
                    type="button"
                    onClick={() => handleSelectThread(thread)}
                    className={`flex w-full items-start gap-2.5 px-3.5 py-3 text-left transition-colors ${
                      selected
                        ? "bg-[#dcecff]/55 dark:bg-[#1e3a5f]/45"
                        : "hover:bg-[var(--cf-hover)]"
                    }`}
                  >
                    <span
                      className={`mt-1.5 size-2 shrink-0 rounded-full ${
                        thread.unread ? "bg-[#008bff]" : "bg-transparent"
                      }`}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className="truncate text-[12.5px] font-semibold text-[var(--cf-text)]">
                            {thread.sender}
                          </span>
                          {thread.senderBadge && (
                            <span className="shrink-0 rounded-full bg-[var(--cf-well)] px-1.5 py-0.5 text-[9.5px] font-medium text-[var(--cf-text-70)] border border-[var(--cf-border-subtle)]">
                              {thread.senderBadge}
                            </span>
                          )}
                        </div>
                        <time className="shrink-0 text-[10.5px] text-[var(--cf-text-40)]">
                          {thread.time}
                        </time>
                      </div>
                      <p className="mt-0.5 truncate text-[12px] font-medium text-[var(--cf-text-90)]">
                        {thread.subject}
                      </p>
                      <p className="mt-0.5 line-clamp-2 text-[11.5px] leading-snug text-[var(--cf-text-50)]">
                        {thread.excerpt}
                      </p>
                    </div>
                  </button>
                </li>
              );
            })}
            {filtered.length === 0 && (
              <li className="p-6 text-center text-[12px] text-[var(--cf-text-50)]">
                No matching mail in {folder}.
              </li>
            )}
          </ul>
        </section>

        {/* Reading / Compose Pane */}
        <article className="hidden md:flex flex-1 flex-col bg-[var(--cf-raised)] overflow-hidden">
          {composing ? (
            <form
              onSubmit={handleSendCompose}
              className="flex flex-1 flex-col p-6 space-y-4 overflow-y-auto"
            >
              <div className="flex items-center justify-between">
                <h3 className="text-[16px] font-semibold text-[var(--cf-text)]">
                  {mailConnected ? `New Email from ${mailboxAddress}` : "New Email"}
                </h3>
                <button
                  type="button"
                  onClick={() => setComposing(false)}
                  className="text-[12px] text-[var(--cf-text-50)] hover:text-[var(--cf-text)]"
                >
                  Cancel
                </button>
              </div>
              <div className="space-y-2.5">
                <div className="flex items-center gap-2 border-b border-[var(--cf-border-subtle)] pb-2">
                  <span className="w-16 text-[12px] font-medium text-[var(--cf-text-50)]">To</span>
                  <input
                    type="email"
                    required
                    value={toEmail}
                    onChange={(e) => setToEmail(e.target.value)}
                    placeholder="buyer@skateshop.com"
                    className="flex-1 bg-transparent text-[13px] text-[var(--cf-text)] focus:outline-none"
                  />
                </div>
                <div className="flex items-center gap-2 border-b border-[var(--cf-border-subtle)] pb-2">
                  <span className="w-16 text-[12px] font-medium text-[var(--cf-text-50)]">
                    Subject
                  </span>
                  <input
                    type="text"
                    required
                    value={subject}
                    onChange={(e) => setSubject(e.target.value)}
                    placeholder="Two demo boards for your shop"
                    className="flex-1 bg-transparent text-[13px] text-[var(--cf-text)] focus:outline-none"
                  />
                </div>
              </div>
              <textarea
                rows={10}
                required
                value={body}
                onChange={(e) => setBody(e.target.value)}
                placeholder="Write a personal note…"
                className="flex-1 resize-none rounded-[10px] bg-[var(--cf-well)] p-3.5 text-[13px] leading-relaxed text-[var(--cf-text)] focus:outline-none focus:ring-1 focus:ring-[var(--cf-ring)]"
              />
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={handleSaveDraft}
                  disabled={sending}
                  className="cf-glass-btn rounded-[8px] px-3.5 py-1.5 text-[12.5px] font-medium disabled:opacity-40"
                >
                  Save draft
                </button>
                <button
                  type="submit"
                  disabled={sending}
                  className="rounded-[8px] bg-[#202020] dark:bg-white px-4 py-1.5 text-[12.5px] font-medium text-white dark:text-[#202020] hover:opacity-90 disabled:opacity-40"
                >
                  {sending ? "Sending…" : mailConnected ? "Send email" : "Send email (simulated)"}
                </button>
              </div>
            </form>
          ) : activeThread ? (
            <div className="flex flex-1 flex-col overflow-hidden">
              <div className="border-b border-[var(--cf-border-subtle)] px-6 py-4">
                <div className="flex items-center justify-between gap-3">
                  <h3 className="text-[16px] font-semibold text-[var(--cf-text)]">
                    {activeThread.subject}
                  </h3>
                  <span className="rounded-full bg-[var(--cf-well)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--cf-text-70)]">
                    {activeThread.folder}
                  </span>
                </div>
                {activeThread.attachment && (
                  <div className="mt-2 inline-flex items-center gap-1.5 rounded-[7px] bg-[var(--cf-well)] px-2.5 py-1 text-[11.5px] font-medium text-[var(--cf-text-80)] border border-[var(--cf-border-subtle)]">
                    <Paperclip className="size-3.5 text-[var(--cf-text-50)]" />
                    <span>{activeThread.attachment.name}</span>
                  </div>
                )}
              </div>

              <div className="cf-scroll flex-1 overflow-y-auto p-6 space-y-4">
                {activeThread.messages.map((msg) => (
                  <div
                    key={msg.id}
                    className={`rounded-[12px] border p-4 ${
                      msg.outgoing
                        ? "border-[var(--cf-border-subtle)] bg-[var(--cf-surface)]"
                        : "border-[#1c6fd9]/20 bg-[#dcecff]/20"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 text-[12px]">
                      <span className="flex min-w-0 items-center gap-1.5">
                        <span className="truncate font-semibold text-[var(--cf-text)]">
                          {msg.author}
                        </span>
                        <StatusChip message={msg} />
                      </span>
                      <time className="shrink-0 text-[11px] text-[var(--cf-text-50)]">
                        {msg.time}
                      </time>
                    </div>
                    {msg.statusNote && (msg.status === "bounced" || msg.status === "failed" || msg.status === "complained") && (
                      <p className="mt-1 text-[11px] text-[#b42318] dark:text-[#f19c97]">{msg.statusNote}</p>
                    )}
                    <p className="mt-2 whitespace-pre-wrap text-[13px] leading-relaxed text-[var(--cf-text-90)]">
                      {msg.body}
                    </p>
                  </div>
                ))}
              </div>

              {activeThread.folder === "Drafts" ? (
                <div className="border-t border-[var(--cf-border-subtle)] bg-[var(--cf-surface)] p-4 flex items-center justify-between gap-2.5">
                  <p className="text-[12px] text-[var(--cf-text-50)]">
                    {draftNeedsApproval
                      ? `Your agent drafted this. It goes to ${activeThread.senderEmail || activeThread.sender} only when you approve it.`
                      : `To ${activeThread.senderEmail || activeThread.sender}`}
                    {!mailConnected && " Mail isn't connected yet, so it will be saved, not delivered."}
                  </p>
                  <button
                    type="button"
                    onClick={handleSendDraft}
                    disabled={sending}
                    className="inline-flex shrink-0 items-center gap-1.5 rounded-[9px] bg-[#202020] dark:bg-white px-4 py-2 text-[12.5px] font-medium text-white dark:text-[#202020] disabled:opacity-40"
                  >
                    <Send className="size-3.5" />
                    <span>{sending ? "Sending…" : draftNeedsApproval ? "Approve & send" : "Send draft"}</span>
                  </button>
                </div>
              ) : (
                <>
                {pendingReplyAction && (
                  <div className="border-t border-[var(--cf-border-subtle)] bg-[var(--cf-surface-2)] px-4 py-2.5 flex items-center justify-between gap-2.5">
                    <p className="text-[12px] text-[var(--cf-text-50)]">
                      {pendingReply?.status === "awaiting_approval"
                        ? `Your agent drafted a reply. It goes to ${activeThread.senderEmail || activeThread.sender} only when you approve it.`
                        : "Your last reply wasn't sent."}
                    </p>
                    <button
                      type="button"
                      onClick={handleSendDraft}
                      disabled={sending}
                      className="inline-flex shrink-0 items-center gap-1.5 rounded-[9px] bg-[#202020] dark:bg-white px-3.5 py-1.5 text-[12px] font-medium text-white dark:text-[#202020] disabled:opacity-40"
                    >
                      <Send className="size-3.5" />
                      <span>{sending ? "Sending…" : pendingReplyAction}</span>
                    </button>
                  </div>
                )}
                <form
                  onSubmit={handleSendReply}
                  className="border-t border-[var(--cf-border-subtle)] bg-[var(--cf-surface)] p-4 flex items-end gap-2.5"
                >
                  <textarea
                    rows={2}
                    value={replyText}
                    onChange={(e) => setReplyText(e.target.value)}
                    placeholder={`Reply to ${activeThread.sender}…`}
                    className="flex-1 resize-none rounded-[9px] border border-[var(--cf-border)] bg-[var(--cf-raised)] px-3 py-2 text-[12.5px] text-[var(--cf-text)] focus:outline-none focus:ring-1 focus:ring-[var(--cf-ring)]"
                  />
                  <button
                    type="submit"
                    disabled={!replyText.trim() || sending}
                    className="inline-flex items-center gap-1.5 rounded-[9px] bg-[#202020] dark:bg-white px-4 py-2 text-[12.5px] font-medium text-white dark:text-[#202020] disabled:opacity-40"
                  >
                    <Send className="size-3.5" />
                    <span>{sending ? "Sending…" : "Reply"}</span>
                  </button>
                </form>
                </>
              )}
            </div>
          ) : (
            <div className="flex flex-1 items-center justify-center text-[13px] text-[var(--cf-text-50)]">
              Select an email thread to read or reply.
            </div>
          )}
        </article>
      </div>
    </div>
  );
}
