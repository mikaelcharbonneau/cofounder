"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  ArrowLeft,
  Inbox,
  Send,
  FileEdit,
  Mail as MailIcon,
  Search,
  Plus,
  RefreshCw,
  Check,
  Clock3,
  Paperclip,
  PanelLeft,
  Star,
} from "lucide-react";
import { CompanyWorkspace, MailDeliveryStatus, MailMessage, MailThread } from "../../../lib/types";
import { useCofounderStore } from "../../../lib/store";
import { toast } from "sonner";
import { AppHeader, Badge, EmptyState, btn, inputClass, type Tone } from "../ui";
import { BrandMark } from "../../brand/BrandMark";

type FolderFilter = "Inbox" | "Sent" | "Drafts" | "All mail";

const POLL_MS = 30_000;

const STATUS_CHIPS: Record<MailDeliveryStatus, { label: string; tone: Tone }> = {
  awaiting_approval: { label: "Awaiting approval", tone: "warning" },
  sending: { label: "Sending…", tone: "neutral" },
  sent: { label: "Sent", tone: "neutral" },
  delivered: { label: "Delivered", tone: "success" },
  delayed: { label: "Delayed", tone: "warning" },
  bounced: { label: "Bounced", tone: "danger" },
  complained: { label: "Marked as spam", tone: "danger" },
  failed: { label: "Failed", tone: "danger" },
  simulated: { label: "Not sent (simulated)", tone: "neutral" },
};

const focusRing =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--cf-ring)]";

/** The ink "Reply" button from the design. */
const inkButton = `inline-flex h-10 shrink-0 items-center justify-center gap-1.5 rounded-[9px] bg-[var(--cf-ink)] px-4 text-[13px] font-semibold text-[var(--cf-on-ink)] transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40 ${focusRing} focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--cf-raised)]`;

const AVATAR_TONES = [
  "bg-[var(--cf-green-soft)] text-[var(--cf-green)]",
  "bg-[var(--cf-accent-soft)] text-[var(--cf-accent-text)]",
  "bg-[var(--cf-amber-soft)] text-[var(--cf-amber-text)]",
  "bg-[var(--cf-well)] text-[var(--cf-text-70)]",
];

function avatarTone(seed: string) {
  let h = 0;
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) >>> 0;
  return AVATAR_TONES[h % AVATAR_TONES.length];
}

/** Thread-list chip colour for the data's sender badge ("Replied", "Draft ready", …). */
function senderBadgeTone(badge: string): Tone {
  const b = badge.toLowerCase();
  if (b.includes("replied")) return "success";
  if (b.includes("draft")) return "warning";
  return "neutral";
}

function StatusChip({ message }: { message: MailMessage }) {
  if (!message.outgoing || !message.status) return null;
  const chip = STATUS_CHIPS[message.status];
  if (!chip) return null;
  return (
    <span title={message.statusNote || undefined} className="inline-flex">
      <Badge tone={chip.tone}>{chip.label}</Badge>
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
  // On narrow screens only one pane shows at a time.
  const [mobilePane, setMobilePane] = useState<"list" | "detail">("list");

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

  const activeLastOutgoing = activeThread ? lastOutgoing(activeThread) : undefined;
  const draftNeedsApproval =
    activeThread?.folder === "Drafts" && activeLastOutgoing?.status === "awaiting_approval";
  // A reply in an existing thread that the agent drafted, or that failed to send.
  const pendingReply = activeThread && activeThread.folder !== "Drafts" ? activeLastOutgoing : undefined;
  // Shown as the approval card: the agent's draft (a new email or a reply) that waits on a member.
  const approvalMessage =
    activeLastOutgoing?.status === "awaiting_approval" ? activeLastOutgoing : undefined;
  const recipient = activeThread ? activeThread.senderEmail || activeThread.sender : "";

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

  const backButton = (
    <button
      type="button"
      onClick={() => setMobilePane("list")}
      className={`${btn.icon} @min-[640px]:hidden`}
      aria-label={`Back to ${folder}`}
    >
      <ArrowLeft className="size-4" />
    </button>
  );

  const mailboxStatus = (
    <span className="inline-flex flex-wrap items-center gap-x-[7px] gap-y-1 text-[13px] text-[var(--cf-text-50)]">
      <span
        aria-hidden="true"
        className={`size-[7px] shrink-0 rounded-full ${mailConnected ? "bg-[var(--cf-green)]" : "bg-[var(--cf-amber)]"}`}
      />
      <span
        className={
          company.mailbox?.address ? "font-mono-cf text-[12.5px] text-[var(--cf-text-80)]" : undefined
        }
      >
        {mailboxAddress}
      </span>
      {company.mailbox?.address && <span>· {mailConnected ? "connected" : "not connected"}</span>}
    </span>
  );

  return (
    <div className="@container flex h-full min-h-0 flex-col gap-4 px-4 py-5 sm:px-6 md:px-8 md:py-7">
      <AppHeader
        title="Mail"
        subtitle={mailboxStatus}
        actions={
          <>
            <button
              type="button"
              onClick={() => setShowFolders((v) => !v)}
              className={btn.icon}
              aria-label="Show folders"
              aria-pressed={showFolders}
              title="Toggle folders"
            >
              <PanelLeft className="size-[17px]" />
            </button>
            <button
              type="button"
              onClick={async () => {
                await refresh();
                setRefreshed(true);
                setTimeout(() => setRefreshed(false), 2000);
              }}
              className={btn.icon}
              aria-label="Refresh mail"
              title="Refresh mail"
            >
              {refreshed ? (
                <Check className="size-[17px] text-[var(--cf-green)]" />
              ) : (
                <RefreshCw className="size-[17px]" />
              )}
            </button>
            <span role="status" className="sr-only">
              {refreshed ? "Mail refreshed" : ""}
            </span>
            <button
              type="button"
              onClick={() => {
                setComposing(true);
                setMobilePane("detail");
              }}
              className={btn.primary}
            >
              <Plus className="size-4" />
              <span>New email</span>
            </button>
          </>
        }
      />

      <div className="cf-card flex min-h-0 flex-1 overflow-hidden rounded-[14px]">
        {/* Folders, search and thread list */}
        <section
          aria-label="Mailbox"
          className={`${mobilePane === "list" ? "flex" : "hidden"} min-h-0 w-full shrink-0 flex-col border-[var(--cf-border-subtle)] @min-[640px]:flex @min-[640px]:w-[280px] @min-[640px]:border-r @min-[900px]:w-[320px]`}
        >
          {showFolders && (
            <nav
              aria-label="Folders"
              className="grid grid-cols-2 gap-1 px-2.5 pt-2.5 @min-[640px]:flex @min-[640px]:flex-col @min-[640px]:gap-px"
            >
              {folders.map((f) => {
                const current = folder === f.label && !composing;
                return (
                  <button
                    key={f.label}
                    type="button"
                    aria-current={current ? "page" : undefined}
                    onClick={() => {
                      setFolder(f.label);
                      setComposing(false);
                    }}
                    className={`flex h-10 items-center gap-2.5 rounded-[9px] px-2.5 text-left text-[13.5px] transition-colors ${focusRing} ${
                      current
                        ? "bg-[var(--cf-accent-soft)] font-semibold text-[var(--cf-accent-text)]"
                        : "font-medium text-[var(--cf-text-80)] hover:bg-[var(--cf-hover)] hover:text-[var(--cf-text)]"
                    }`}
                  >
                    {f.icon}
                    <span className="min-w-0 flex-1 truncate">{f.label}</span>
                    {typeof f.count === "number" && f.count > 0 && (
                      <span className={`text-[12px] tabular-nums ${current ? "" : "text-[var(--cf-text-50)]"}`}>
                        {f.count}
                      </span>
                    )}
                  </button>
                );
              })}
            </nav>
          )}

          <div className="border-b border-[var(--cf-border-subtle)] px-3 py-2.5">
            <label className="flex h-10 items-center gap-2 rounded-[9px] border border-[var(--cf-border-subtle)] bg-[var(--cf-surface)] px-3 text-[var(--cf-text-50)] transition-shadow focus-within:border-[var(--cf-accent)] focus-within:ring-[3px] focus-within:ring-[var(--cf-accent-soft)]">
              <Search className="size-[15px] shrink-0" />
              <span className="sr-only">Search this mailbox</span>
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search this mailbox"
                className="min-w-0 flex-1 bg-transparent text-[13px] text-[var(--cf-text)] outline-none placeholder:text-[var(--cf-text-40)]"
              />
            </label>
          </div>

          {!mailConnected && (
            <p className="m-0 border-b border-[var(--cf-border-subtle)] bg-[var(--cf-amber-soft)] px-4 py-2.5 text-[12px] leading-snug text-[var(--cf-amber-text)]">
              Mail isn&apos;t connected yet, so emails are saved here but not delivered, and no new mail arrives.
            </p>
          )}

          <div className="cf-scroll min-h-0 flex-1 overflow-y-auto">
            <ul className="m-0 list-none p-0">
              {filtered.map((thread) => {
                const selected = thread.id === selectedId && !composing;
                const awaiting = lastOutgoing(thread)?.status === "awaiting_approval";
                const hasChips = !!thread.senderBadge || !!thread.attachment || awaiting;
                return (
                  <li key={thread.id}>
                    <button
                      type="button"
                      aria-current={selected ? "true" : undefined}
                      onClick={() => {
                        handleSelectThread(thread);
                        setMobilePane("detail");
                      }}
                      className={`flex w-full flex-col gap-1 border-b border-[var(--cf-border-subtle)] py-3 pl-4 pr-3.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--cf-ring)] ${
                        selected
                          ? "bg-[var(--cf-accent-soft)]/60 shadow-[inset_3px_0_0_var(--cf-accent)]"
                          : "hover:bg-[var(--cf-hover)]"
                      }`}
                    >
                      <span className="flex min-w-0 items-center gap-[7px]">
                        <span
                          aria-hidden="true"
                          className={`size-[7px] shrink-0 rounded-full ${thread.unread ? "bg-[var(--cf-unread)]" : "bg-transparent"}`}
                        />
                        {thread.unread && <span className="sr-only">Unread: </span>}
                        <span
                          className={`min-w-0 flex-1 truncate text-[13.5px] text-[var(--cf-text)] ${thread.unread ? "font-semibold" : "font-medium"}`}
                        >
                          {thread.sender}
                        </span>
                        {thread.starred && (
                          <>
                            <Star className="size-3.5 shrink-0 fill-[var(--cf-amber)] text-[var(--cf-amber)]" />
                            <span className="sr-only">Starred</span>
                          </>
                        )}
                        <time className="shrink-0 text-[12px] text-[var(--cf-text-50)]">{thread.time}</time>
                      </span>
                      <span className="truncate pl-3.5 text-[13px] font-medium text-[var(--cf-text-90)]">
                        {thread.subject}
                      </span>
                      <span className="line-clamp-2 pl-3.5 text-[12.5px] leading-[1.45] text-[var(--cf-text-50)]">
                        {thread.excerpt}
                      </span>
                      {hasChips && (
                        <span className="mt-0.5 flex flex-wrap gap-1.5 pl-3.5">
                          {awaiting && <Badge tone="warning">Awaiting approval</Badge>}
                          {thread.senderBadge && (
                            <Badge tone={senderBadgeTone(thread.senderBadge)}>{thread.senderBadge}</Badge>
                          )}
                          {thread.attachment && (
                            <Badge>
                              <Paperclip className="size-3" />1 attachment
                            </Badge>
                          )}
                        </span>
                      )}
                    </button>
                  </li>
                );
              })}
              {filtered.length === 0 && (
                <li className="px-4 py-8 text-center text-[12.5px] text-[var(--cf-text-50)]">
                  No matching mail in {folder}.
                </li>
              )}
            </ul>
            {filtered.length > 0 && (
              <p className="m-0 px-4 py-[18px] text-center text-[12.5px] text-[var(--cf-text-50)]">
                That&apos;s everything in {folder}.
              </p>
            )}
          </div>
        </section>

        {/* Reading / Compose Pane */}
        <article
          aria-label={composing ? "New email" : "Conversation"}
          className={`${mobilePane === "detail" ? "flex" : "hidden"} min-w-0 flex-1 flex-col overflow-hidden @min-[640px]:flex`}
        >
          {composing ? (
            <form
              onSubmit={handleSendCompose}
              className="cf-scroll flex flex-1 flex-col gap-4 overflow-y-auto p-4 @min-[640px]:p-[22px]"
            >
              <div className="flex items-center justify-between gap-3">
                <h2 className="m-0 min-w-0 break-words text-[16.5px] font-semibold tracking-[-0.01em] text-[var(--cf-text)]">
                  {mailConnected ? (
                    <>
                      New email from <span className="font-mono-cf text-[14.5px]">{mailboxAddress}</span>
                    </>
                  ) : (
                    "New email"
                  )}
                </h2>
                <button
                  type="button"
                  onClick={() => {
                    setComposing(false);
                    setMobilePane("list");
                  }}
                  className={btn.ghost}
                >
                  Cancel
                </button>
              </div>
              <div className="flex flex-col gap-3">
                <label className="flex flex-col gap-1.5">
                  <span className="text-[12.5px] font-medium text-[var(--cf-text-70)]">To</span>
                  <input
                    type="email"
                    required
                    value={toEmail}
                    onChange={(e) => setToEmail(e.target.value)}
                    placeholder="buyer@skateshop.com"
                    className={`${inputClass} font-mono-cf`}
                  />
                </label>
                <label className="flex flex-col gap-1.5">
                  <span className="text-[12.5px] font-medium text-[var(--cf-text-70)]">Subject</span>
                  <input
                    type="text"
                    required
                    value={subject}
                    onChange={(e) => setSubject(e.target.value)}
                    placeholder="Two demo boards for your shop"
                    className={inputClass}
                  />
                </label>
              </div>
              <label className="flex min-h-[200px] flex-1 flex-col gap-1.5">
                <span className="text-[12.5px] font-medium text-[var(--cf-text-70)]">Message</span>
                <textarea
                  rows={10}
                  required
                  value={body}
                  onChange={(e) => setBody(e.target.value)}
                  placeholder="Write a personal note…"
                  className="cf-input min-h-[180px] flex-1 resize-none rounded-[10px] p-3.5 text-[13.5px] leading-relaxed"
                />
              </label>
              {!mailConnected && (
                <p className="m-0 text-[12.5px] text-[var(--cf-text-50)]">
                  Mail isn&apos;t connected yet, so this is saved here but not delivered.
                </p>
              )}
              <div className="flex flex-wrap items-center justify-end gap-2">
                <button type="button" onClick={handleSaveDraft} disabled={sending} className={btn.secondary}>
                  Save draft
                </button>
                <button type="submit" disabled={sending} className={btn.primary}>
                  <Send className="size-4" />
                  {sending ? "Sending…" : mailConnected ? "Send email" : "Send email (simulated)"}
                </button>
              </div>
            </form>
          ) : activeThread ? (
            <div className="flex min-h-0 flex-1 flex-col">
              <header className="flex items-start gap-3 border-b border-[var(--cf-border-subtle)] px-4 py-4 @min-[640px]:px-[22px] @min-[640px]:pb-3.5 @min-[640px]:pt-[18px]">
                {backButton}
                <div className="flex min-w-0 flex-1 flex-col gap-1">
                  <h2 className="m-0 break-words text-[16.5px] font-semibold leading-[1.3] tracking-[-0.01em] text-[var(--cf-text)]">
                    {activeThread.subject}
                  </h2>
                  <span className="text-[12.5px] text-[var(--cf-text-50)]">
                    {activeThread.folder} · {activeThread.messages.length}{" "}
                    {activeThread.messages.length === 1 ? "message" : "messages"} with {activeThread.sender}
                  </span>
                  {activeThread.attachment && (
                    <span className="mt-1 inline-flex h-7 items-center gap-1.5 self-start rounded-[7px] border border-[var(--cf-border)] bg-[var(--cf-surface-2)] px-2.5 font-mono-cf text-[11.5px] text-[var(--cf-text-80)]">
                      <Paperclip className="size-3.5 text-[var(--cf-text-50)]" />
                      <span className="sr-only">Attachment: </span>
                      {activeThread.attachment.name}
                    </span>
                  )}
                </div>
                {activeThread.starred && (
                  <span className="mt-1 inline-flex shrink-0 items-center">
                    <Star className="size-4 fill-[var(--cf-amber)] text-[var(--cf-amber)]" />
                    <span className="sr-only">Starred</span>
                  </span>
                )}
              </header>

              <div className="cf-scroll flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-4 py-4 @min-[640px]:px-[22px]">
                {activeThread.messages.map((msg) =>
                  approvalMessage && msg.id === approvalMessage.id ? (
                    <div
                      key={msg.id}
                      className="flex flex-col gap-2.5 rounded-[12px] border border-[var(--cf-amber-border)] bg-[var(--cf-amber-soft)]/50 px-4 py-3.5"
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-[var(--cf-amber-text)]">
                          <Clock3 className="size-3.5" />
                          {activeThread.folder === "Drafts" ? "Draft" : "Draft reply"} · awaiting approval
                        </span>
                        <span className="flex-1" />
                        <time className="text-[12px] text-[var(--cf-text-50)]">Drafted {msg.time}</time>
                      </div>
                      <p className="m-0 whitespace-pre-wrap text-[13.5px] leading-relaxed text-[var(--cf-text-90)]">
                        {msg.body}
                      </p>
                      <p className="m-0 text-[12.5px] leading-snug text-[var(--cf-text-70)]">
                        {activeThread.folder === "Drafts"
                          ? `Your agent drafted this. It goes to ${recipient} only when you approve it.`
                          : `Your agent drafted a reply. It goes to ${recipient} only when you approve it.`}
                        {activeThread.folder === "Drafts" &&
                          !mailConnected &&
                          " Mail isn't connected yet, so it will be saved, not delivered."}
                      </p>
                      <div className="flex flex-wrap gap-2">
                        <button type="button" onClick={handleSendDraft} disabled={sending} className={btn.primary}>
                          <Send className="size-4" />
                          <span>{sending ? "Sending…" : "Approve & send"}</span>
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div
                      key={msg.id}
                      className={`flex flex-col gap-2.5 rounded-[10px] border border-[var(--cf-border-subtle)] px-4 py-3.5 ${
                        msg.outgoing ? "bg-[var(--cf-surface-2)]" : "bg-[var(--cf-raised)]"
                      }`}
                    >
                      <div className="flex items-start gap-2.5">
                        {msg.outgoing ? (
                          <BrandMark size={28} />
                        ) : (
                          <span
                            aria-hidden="true"
                            className={`flex size-7 shrink-0 items-center justify-center rounded-full text-[12px] font-semibold ${avatarTone(msg.author)}`}
                          >
                            {msg.author.trim().charAt(0).toUpperCase()}
                          </span>
                        )}
                        <span className="flex min-w-0 flex-1 flex-col gap-px">
                          <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                            <span className="min-w-0 truncate text-[13px] font-semibold text-[var(--cf-text)]">
                              {msg.author}
                            </span>
                            <StatusChip message={msg} />
                          </span>
                          {msg.authorEmail && (
                            <span className="truncate font-mono-cf text-[11.5px] text-[var(--cf-text-50)]">
                              {msg.authorEmail}
                            </span>
                          )}
                        </span>
                        <time className="shrink-0 text-[12px] text-[var(--cf-text-50)]">{msg.time}</time>
                      </div>
                      {msg.statusNote &&
                        (msg.status === "bounced" || msg.status === "failed" || msg.status === "complained") && (
                          <p className="m-0 text-[12px] text-[var(--cf-red)]">{msg.statusNote}</p>
                        )}
                      <p className="m-0 whitespace-pre-wrap text-[13.5px] leading-relaxed text-[var(--cf-text-90)]">
                        {msg.body}
                      </p>
                    </div>
                  )
                )}
              </div>

              {activeThread.folder === "Drafts" ? (
                !draftNeedsApproval && (
                  <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--cf-border-subtle)] px-4 py-3.5 @min-[640px]:px-[22px]">
                    <p className="m-0 min-w-0 flex-1 text-[12.5px] text-[var(--cf-text-50)]">
                      {`To ${recipient}`}
                      {!mailConnected && " Mail isn't connected yet, so it will be saved, not delivered."}
                    </p>
                    <button type="button" onClick={handleSendDraft} disabled={sending} className={btn.primary}>
                      <Send className="size-4" />
                      <span>{sending ? "Sending…" : "Send draft"}</span>
                    </button>
                  </div>
                )
              ) : (
                <>
                  {pendingReply?.status === "failed" && (
                    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--cf-border-subtle)] bg-[var(--cf-red-soft)] px-4 py-2.5 @min-[640px]:px-[22px]">
                      <p className="m-0 text-[12.5px] font-medium text-[var(--cf-red)]">Your last reply wasn&apos;t sent.</p>
                      <button type="button" onClick={handleSendDraft} disabled={sending} className={btn.secondarySm}>
                        <Send className="size-3.5" />
                        <span>{sending ? "Sending…" : "Try again"}</span>
                      </button>
                    </div>
                  )}
                  <form
                    onSubmit={handleSendReply}
                    className="border-t border-[var(--cf-border-subtle)] px-4 pb-4 pt-3 @min-[640px]:px-[22px] @min-[640px]:pb-[18px]"
                  >
                    <div className="flex items-end gap-2 rounded-[12px] border border-[var(--cf-border-strong)] bg-[var(--cf-raised)] py-2 pl-3.5 pr-2 transition-shadow focus-within:border-[var(--cf-accent)] focus-within:ring-[3px] focus-within:ring-[var(--cf-accent-soft)]">
                      <label htmlFor="mail-reply" className="sr-only">
                        Reply to {activeThread.sender}
                      </label>
                      <textarea
                        id="mail-reply"
                        rows={2}
                        value={replyText}
                        onChange={(e) => setReplyText(e.target.value)}
                        placeholder={`Reply to ${activeThread.sender}…`}
                        className="min-w-0 flex-1 resize-none self-center bg-transparent py-1 text-[13.5px] leading-normal text-[var(--cf-text)] outline-none placeholder:text-[var(--cf-text-40)]"
                      />
                      <button type="submit" disabled={!replyText.trim() || sending} className={inkButton}>
                        <Send className="size-3.5" />
                        <span>{sending ? "Sending…" : "Reply"}</span>
                      </button>
                    </div>
                  </form>
                </>
              )}
            </div>
          ) : (
            <div className="flex flex-1 flex-col">
              <div className="p-3 @min-[640px]:hidden">{backButton}</div>
              <div className="flex flex-1 items-center justify-center">
                <EmptyState icon={<MailIcon className="size-5" />} title="Select an email thread to read or reply." />
              </div>
            </div>
          )}
        </article>
      </div>
    </div>
  );
}
