"use client";

import React, { useState } from "react";
import { ArrowLeft, ArrowUp, MessageCircle, Plus, Search, Zap } from "lucide-react";
import { CompanyWorkspace, SmsDmConversation } from "../../../lib/types";
import { useCofounderStore } from "../../../lib/store";
import { toast } from "sonner";
import { AppHeader, Badge, EmptyState, btn, inputClass } from "../ui";

const focusRing =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--cf-ring)]";

const AVATAR_TONES = [
  "bg-[var(--cf-accent-soft)] text-[var(--cf-accent-text)]",
  "bg-[var(--cf-green-soft)] text-[var(--cf-green)]",
  "bg-[var(--cf-amber-soft)] text-[var(--cf-amber-text)]",
  "bg-[var(--cf-well)] text-[var(--cf-text-70)]",
];

function avatarTone(seed: string) {
  let h = 0;
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) >>> 0;
  return AVATAR_TONES[h % AVATAR_TONES.length];
}

function initialsOf(name: string) {
  return name
    .split(" ")
    .map((p) => p[0])
    .join("")
    .slice(0, 2);
}

/** "Instagram DM", "TikTok DM", "Text · SMS". */
function channelLabel(c: SmsDmConversation) {
  return c.channel === "DMs" ? `${c.platform} DM` : `Text · ${c.platform}`;
}

export function MessagesApp({ company }: { company: CompanyWorkspace }) {
  const { updateCompany } = useCofounderStore();
  const [filter, setFilter] = useState<"All" | "Texts" | "DMs">("All");
  const [search, setSearch] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(company.messages[0]?.id ?? null);
  const [draft, setDraft] = useState("");
  const [addingConvo, setAddingConvo] = useState(false);
  const [newName, setNewName] = useState("");
  const [newHandle, setNewHandle] = useState("");
  // On narrow screens only one pane shows at a time.
  const [mobilePane, setMobilePane] = useState<"list" | "detail">("list");

  const filtered = company.messages.filter((c) => {
    const channelMatch = filter === "All" || c.channel === filter;
    const q = search.toLowerCase();
    const searchMatch =
      !q ||
      c.name.toLowerCase().includes(q) ||
      c.preview.toLowerCase().includes(q) ||
      c.platform.toLowerCase().includes(q);
    return channelMatch && searchMatch;
  });

  const active = company.messages.find((m) => m.id === selectedId) || filtered[0] || null;

  const handleSelect = (convo: SmsDmConversation) => {
    setSelectedId(convo.id);
    if (convo.unread) {
      updateCompany(company.id, (comp) => ({
        ...comp,
        messages: comp.messages.map((m) => (m.id === convo.id ? { ...m, unread: false } : m)),
      }));
    }
  };

  const handleSend = (e: React.FormEvent) => {
    e.preventDefault();
    if (!active || !draft.trim()) return;
    const nowTime = new Date().toLocaleTimeString("en-US", {
      hour: "numeric",
      minute: "2-digit",
    });
    updateCompany(company.id, (comp) => ({
      ...comp,
      messages: comp.messages.map((m) =>
        m.id === active.id
          ? {
              ...m,
              time: nowTime,
              preview: draft.trim(),
              messages: [
                ...m.messages,
                { id: `msg-${Date.now()}`, out: true, text: draft.trim(), time: nowTime },
              ],
            }
          : m
      ),
    }));
    setDraft("");
  };

  const handleCreateConvo = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;
    const isDm = newHandle.trim().startsWith("@");
    const created: SmsDmConversation = {
      id: `convo-${Date.now()}`,
      name: newName.trim(),
      handleOrPhone: newHandle.trim() || "+1 (917) 555-0199",
      platform: isDm ? "Instagram" : "SMS",
      channel: isDm ? "DMs" : "Texts",
      time: "Just now",
      unread: false,
      preview: "Conversation started",
      messages: [],
    };
    updateCompany(company.id, (comp) => ({
      ...comp,
      messages: [created, ...comp.messages],
    }));
    setSelectedId(created.id);
    setAddingConvo(false);
    setNewName("");
    setNewHandle("");
    toast.success(`Started ${created.platform} thread with ${created.name}`);
  };

  const backButton = (
    <button
      type="button"
      onClick={() => setMobilePane("list")}
      className={`${btn.icon} @min-[640px]:hidden`}
      aria-label="Back to conversations"
    >
      <ArrowLeft className="size-4" />
    </button>
  );

  return (
    <div className="@container flex h-full min-h-0 flex-col gap-4 px-4 py-5 sm:px-6 md:px-8 md:py-7">
      <AppHeader
        title="Messages"
        subtitle="Texts and DMs with your customers, in one place."
        actions={
          <button
            type="button"
            onClick={() => {
              setAddingConvo(true);
              setMobilePane("list");
            }}
            className={btn.primary}
          >
            <Plus className="size-4" />
            <span>New conversation</span>
          </button>
        }
      />

      <div className="cf-card flex min-h-0 flex-1 overflow-hidden rounded-[14px]">
        {/* Conversation List */}
        <section
          aria-label="Conversations"
          className={`${mobilePane === "list" ? "flex" : "hidden"} min-h-0 w-full shrink-0 flex-col border-[var(--cf-border-subtle)] @min-[640px]:flex @min-[640px]:w-[280px] @min-[640px]:border-r @min-[900px]:w-[320px]`}
        >
          <div className="flex flex-col gap-2.5 border-b border-[var(--cf-border-subtle)] p-3">
            <div
              role="group"
              aria-label="Channel"
              className="grid grid-cols-3 gap-0.5 rounded-[10px] bg-[var(--cf-well)] p-[3px]"
            >
              {(["All", "Texts", "DMs"] as const).map((tab) => (
                <button
                  key={tab}
                  type="button"
                  aria-pressed={filter === tab}
                  onClick={() => setFilter(tab)}
                  className={`h-8 rounded-[8px] text-[12.5px] transition-colors ${focusRing} ${
                    filter === tab
                      ? "bg-[var(--cf-raised)] font-semibold text-[var(--cf-text)] shadow-[var(--cf-shadow-raised)]"
                      : "font-medium text-[var(--cf-text-70)] hover:text-[var(--cf-text)]"
                  }`}
                >
                  {tab}
                </button>
              ))}
            </div>
            <label className="flex h-10 items-center gap-2 rounded-[9px] border border-[var(--cf-border-subtle)] bg-[var(--cf-surface)] px-3 text-[var(--cf-text-50)] transition-shadow focus-within:border-[var(--cf-accent)] focus-within:ring-[3px] focus-within:ring-[var(--cf-accent-soft)]">
              <Search className="size-[15px] shrink-0" />
              <span className="sr-only">Filter conversations</span>
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Filter loaded conversations"
                className="min-w-0 flex-1 bg-transparent text-[13px] text-[var(--cf-text)] outline-none placeholder:text-[var(--cf-text-40)]"
              />
            </label>
          </div>

          {addingConvo && (
            <form
              onSubmit={handleCreateConvo}
              aria-label="New conversation"
              className="flex flex-col gap-2.5 border-b border-[var(--cf-border-subtle)] bg-[var(--cf-surface-2)] p-3"
            >
              <p className="m-0 text-[13px] font-semibold text-[var(--cf-text)]">New conversation</p>
              <label className="flex flex-col gap-1">
                <span className="text-[12px] font-medium text-[var(--cf-text-70)]">Name</span>
                <input
                  type="text"
                  required
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="Contact name (e.g. Dana Liu)"
                  className={inputClass}
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="text-[12px] font-medium text-[var(--cf-text-70)]">Instagram handle or phone</span>
                <input
                  type="text"
                  value={newHandle}
                  onChange={(e) => setNewHandle(e.target.value)}
                  placeholder="@instagram_handle or +1 phone"
                  className={`${inputClass} font-mono-cf`}
                />
              </label>
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setAddingConvo(false)} className={btn.ghost}>
                  Cancel
                </button>
                <button type="submit" className={btn.primary}>
                  Start
                </button>
              </div>
            </form>
          )}

          <ul className="cf-scroll m-0 min-h-0 flex-1 list-none overflow-y-auto p-0">
            {filtered.map((c) => {
              const selected = active?.id === c.id;
              return (
                <li key={c.id}>
                  <button
                    type="button"
                    aria-current={selected ? "true" : undefined}
                    onClick={() => {
                      handleSelect(c);
                      setMobilePane("detail");
                    }}
                    className={`flex w-full gap-[11px] border-b border-[var(--cf-border-subtle)] py-3 pl-4 pr-3.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--cf-ring)] ${
                      selected
                        ? "bg-[var(--cf-accent-soft)]/60 shadow-[inset_3px_0_0_var(--cf-accent)]"
                        : "hover:bg-[var(--cf-hover)]"
                    }`}
                  >
                    <span
                      aria-hidden="true"
                      className={`flex size-9 shrink-0 items-center justify-center rounded-full text-[13px] font-semibold ${avatarTone(c.name)}`}
                    >
                      {initialsOf(c.name)}
                    </span>
                    <span className="flex min-w-0 flex-1 flex-col gap-[3px]">
                      <span className="flex items-center gap-1.5">
                        <span className="min-w-0 flex-1 truncate text-[13.5px] font-semibold text-[var(--cf-text)]">
                          {c.name}
                        </span>
                        <time className="shrink-0 text-[12px] text-[var(--cf-text-50)]">{c.time}</time>
                      </span>
                      <span
                        className={`line-clamp-2 text-[12.5px] leading-[1.4] ${
                          c.unread ? "font-medium text-[var(--cf-text-90)]" : "text-[var(--cf-text-50)]"
                        }`}
                      >
                        {c.preview}
                      </span>
                      <span className="flex items-center gap-1.5">
                        <Badge>{channelLabel(c)}</Badge>
                        <span className="flex-1" />
                        {c.unread && (
                          <>
                            <span aria-hidden="true" className="size-2 rounded-full bg-[var(--cf-unread)]" />
                            <span className="sr-only">Unread</span>
                          </>
                        )}
                      </span>
                    </span>
                  </button>
                </li>
              );
            })}
            {filtered.length === 0 && (
              <li className="px-4 py-8 text-center text-[12.5px] text-[var(--cf-text-50)]">
                No conversations in {filter}.
              </li>
            )}
          </ul>
        </section>

        {/* Active Chat Thread */}
        <section
          aria-label={active ? `Conversation with ${active.name}` : "Conversation"}
          className={`${mobilePane === "detail" ? "flex" : "hidden"} min-w-0 flex-1 flex-col overflow-hidden @min-[640px]:flex`}
        >
          {active ? (
            <>
              <header className="flex items-center gap-3 border-b border-[var(--cf-border-subtle)] px-4 py-3.5 @min-[640px]:pl-[22px] @min-[640px]:pr-[18px]">
                {backButton}
                <span
                  aria-hidden="true"
                  className={`flex size-10 shrink-0 items-center justify-center rounded-full text-[14px] font-semibold ${avatarTone(active.name)}`}
                >
                  {initialsOf(active.name)}
                </span>
                <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <h2 className="m-0 truncate text-[17px] font-semibold text-[var(--cf-text)]">{active.name}</h2>
                  <span className="truncate text-[12.5px] text-[var(--cf-text-50)]">
                    <span className="font-mono-cf text-[12px]">{active.handleOrPhone}</span> · {channelLabel(active)}
                  </span>
                </div>
              </header>

              <div className="cf-scroll flex min-h-0 flex-1 flex-col gap-3.5 overflow-y-auto p-4 @min-[640px]:p-[22px]">
                {active.messages.length === 0 && (
                  <p className="m-auto text-center text-[13px] text-[var(--cf-text-50)]">
                    No messages yet. Write the first one below.
                  </p>
                )}
                {active.messages.map((msg) => (
                  <div
                    key={msg.id}
                    className={`flex max-w-[85%] flex-col gap-1 @min-[640px]:max-w-[74%] ${
                      msg.out ? "items-end self-end" : "items-start self-start"
                    }`}
                  >
                    <div
                      className={`whitespace-pre-wrap break-words px-3.5 py-2.5 text-[13.5px] leading-normal ${
                        msg.out
                          ? "rounded-[16px_16px_5px_16px] bg-[var(--cf-accent)] text-[var(--cf-on-accent)]"
                          : "rounded-[16px_16px_16px_5px] bg-[var(--cf-well)] text-[var(--cf-text)]"
                      }`}
                    >
                      {msg.text}
                    </div>
                    <time className="px-1 text-[11.5px] text-[var(--cf-text-50)]">{msg.time}</time>
                  </div>
                ))}
              </div>

              <form
                onSubmit={handleSend}
                className="border-t border-[var(--cf-border-subtle)] px-4 pb-4 pt-3 @min-[640px]:px-[22px] @min-[640px]:pb-[18px]"
              >
                <div className="flex items-center gap-2 rounded-[12px] border border-[var(--cf-border-strong)] bg-[var(--cf-raised)] py-1.5 pl-3.5 pr-1.5 transition-shadow focus-within:border-[var(--cf-accent)] focus-within:ring-[3px] focus-within:ring-[var(--cf-accent-soft)]">
                  <label htmlFor="dm-reply" className="sr-only">
                    Message {active.name}
                  </label>
                  <input
                    id="dm-reply"
                    type="text"
                    value={draft}
                    onChange={(e) => setDraft(e.target.value)}
                    placeholder={`Message ${active.name} via ${active.platform}…`}
                    className="h-10 min-w-0 flex-1 bg-transparent text-[13.5px] text-[var(--cf-text)] outline-none placeholder:text-[var(--cf-text-40)]"
                  />
                  <button
                    type="submit"
                    aria-label="Send message"
                    disabled={!draft.trim()}
                    className={`cf-primary-pill inline-flex size-10 shrink-0 items-center justify-center rounded-[10px] disabled:cursor-not-allowed disabled:opacity-40 ${focusRing}`}
                  >
                    <ArrowUp className="size-4" />
                  </button>
                </div>
                <p className="m-0 mt-2 flex items-center gap-2 text-[12px] text-[var(--cf-text-70)]">
                  <Zap className="size-[13px] shrink-0 text-[var(--cf-accent)]" />
                  Agent auto-reply is on for this conversation
                </p>
              </form>
            </>
          ) : (
            <div className="flex flex-1 flex-col">
              <div className="p-3 @min-[640px]:hidden">{backButton}</div>
              <div className="flex flex-1 items-center justify-center">
                <EmptyState
                  icon={<MessageCircle className="size-5" />}
                  title="Select a conversation to inspect messages."
                />
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
