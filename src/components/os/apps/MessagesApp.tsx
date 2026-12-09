"use client";

import React, { useState } from "react";
import { Search, Send, Plus } from "lucide-react";
import { CompanyWorkspace, SmsDmConversation } from "../../../lib/types";
import { useCofounderStore } from "../../../lib/store";
import { toast } from "sonner";

export function MessagesApp({ company }: { company: CompanyWorkspace }) {
  const { updateCompany } = useCofounderStore();
  const [filter, setFilter] = useState<"All" | "Texts" | "DMs">("All");
  const [search, setSearch] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(company.messages[0]?.id ?? null);
  const [draft, setDraft] = useState("");
  const [addingConvo, setAddingConvo] = useState(false);
  const [newName, setNewName] = useState("");
  const [newHandle, setNewHandle] = useState("");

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

  return (
    <div className="flex h-full flex-col overflow-hidden">
      <header className="flex items-center justify-between border-b border-[var(--cf-border-subtle)] bg-[var(--cf-surface)] px-4 py-2.5 shrink-0">
        <div className="flex items-center gap-2.5">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/app-rail/rail-messages.svg" alt="" className="size-5" />
          <h2 className="text-[14px] font-semibold text-[var(--cf-text)]">Messages</h2>
          <div className="ml-2 inline-flex rounded-[8px] bg-[var(--cf-well)] p-0.5 border border-[var(--cf-border-subtle)]">
            {(["All", "Texts", "DMs"] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setFilter(tab)}
                className={`rounded-[6px] px-2.5 py-0.5 text-[11.5px] font-medium transition-colors ${
                  filter === tab
                    ? "bg-[var(--cf-raised)] text-[var(--cf-text)] shadow-2xs"
                    : "text-[var(--cf-text-50)] hover:text-[var(--cf-text)]"
                }`}
              >
                {tab}
              </button>
            ))}
          </div>
        </div>

        <button
          type="button"
          onClick={() => setAddingConvo(true)}
          className="cf-glass-btn inline-flex items-center gap-1 rounded-full px-3 py-1 text-[12px] font-medium"
        >
          <Plus className="size-3.5" />
          <span>New Thread</span>
        </button>
      </header>

      <div className="flex flex-1 min-h-0 overflow-hidden">
        {/* Conversation List */}
        <section className="flex w-full md:w-[320px] shrink-0 flex-col border-r border-[var(--cf-border-subtle)] bg-[var(--cf-surface)]">
          <div className="p-2.5 border-b border-[var(--cf-border-subtle)]">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 size-3.5 text-[var(--cf-text-40)]" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Filter loaded conversations"
                className="h-7 w-full rounded-[7px] bg-[var(--cf-well)] pl-8 pr-2.5 text-[12px] text-[var(--cf-text)] placeholder:text-[var(--cf-text-40)] focus:outline-none"
              />
            </div>
          </div>

          {addingConvo && (
            <form
              onSubmit={handleCreateConvo}
              className="border-b border-[var(--cf-border-subtle)] bg-[var(--cf-well)] p-3 space-y-2"
            >
              <input
                type="text"
                required
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="Contact name (e.g. Dana Liu)"
                className="h-7 w-full rounded-[6px] border border-[var(--cf-border)] bg-[var(--cf-raised)] px-2.5 text-[12px]"
              />
              <input
                type="text"
                value={newHandle}
                onChange={(e) => setNewHandle(e.target.value)}
                placeholder="@instagram_handle or +1 phone"
                className="h-7 w-full rounded-[6px] border border-[var(--cf-border)] bg-[var(--cf-raised)] px-2.5 text-[12px]"
              />
              <div className="flex justify-end gap-1.5">
                <button
                  type="button"
                  onClick={() => setAddingConvo(false)}
                  className="text-[11px] text-[var(--cf-text-50)] px-2"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="rounded-[6px] bg-[#202020] dark:bg-white px-2.5 py-1 text-[11px] font-medium text-white dark:text-[#202020]"
                >
                  Start
                </button>
              </div>
            </form>
          )}

          <ul className="cf-scroll flex-1 divide-y divide-[var(--cf-border-subtle)] overflow-y-auto">
            {filtered.map((c) => {
              const selected = active?.id === c.id;
              const initials = c.name
                .split(" ")
                .map((p) => p[0])
                .join("")
                .slice(0, 2);
              return (
                <li key={c.id}>
                  <button
                    type="button"
                    onClick={() => handleSelect(c)}
                    className={`flex w-full items-center gap-3 px-3.5 py-3 text-left transition-colors ${
                      selected
                        ? "bg-[#dcecff]/55 dark:bg-[#1e3a5f]/45"
                        : "hover:bg-[var(--cf-hover)]"
                    }`}
                  >
                    <div className="relative shrink-0">
                      <span className="flex size-9 items-center justify-center rounded-full bg-[var(--cf-well)] text-[12px] font-semibold text-[var(--cf-text-80)] border border-[var(--cf-border-subtle)]">
                        {initials}
                      </span>
                      {c.unread && (
                        <span className="absolute -top-0.5 -right-0.5 size-2.5 rounded-full bg-[#008bff] ring-2 ring-[var(--cf-surface)]" />
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate text-[12.5px] font-semibold text-[var(--cf-text)]">
                          {c.name}
                        </span>
                        <time className="shrink-0 text-[10.5px] text-[var(--cf-text-40)]">
                          {c.time}
                        </time>
                      </div>
                      <div className="mt-0.5 flex items-center gap-1.5">
                        <span className="rounded bg-[var(--cf-well)] px-1.5 py-0.2 text-[9.5px] font-medium text-[var(--cf-text-70)]">
                          {c.platform}
                        </span>
                        <span className="truncate text-[11.5px] text-[var(--cf-text-50)]">
                          {c.preview}
                        </span>
                      </div>
                    </div>
                  </button>
                </li>
              );
            })}
            {filtered.length === 0 && (
              <li className="p-6 text-center text-[12px] text-[var(--cf-text-50)]">
                No conversations in {filter}.
              </li>
            )}
          </ul>
        </section>

        {/* Active Chat Thread */}
        <section className="hidden md:flex flex-1 flex-col bg-[var(--cf-raised)]">
          {active ? (
            <>
              <div className="flex items-center justify-between border-b border-[var(--cf-border-subtle)] px-5 py-3">
                <div>
                  <h3 className="text-[14px] font-semibold text-[var(--cf-text)]">
                    {active.name}
                  </h3>
                  <p className="text-[11px] text-[var(--cf-text-50)]">
                    {active.platform} · {active.handleOrPhone}
                  </p>
                </div>
                <span className="rounded-full bg-[#2e9a4a]/15 px-2.5 py-0.5 text-[11px] font-medium text-[#2e9a4a]">
                  Agent auto-reply enabled
                </span>
              </div>

              <div className="cf-scroll flex-1 overflow-y-auto p-5 space-y-3">
                {active.messages.map((msg) => (
                  <div
                    key={msg.id}
                    className={`flex flex-col ${msg.out ? "items-end" : "items-start"}`}
                  >
                    <div
                      className={`max-w-[75%] rounded-[16px] px-3.5 py-2 text-[13px] leading-relaxed ${
                        msg.out
                          ? "bg-[#007aff] text-white"
                          : "bg-[var(--cf-well)] text-[var(--cf-text)] border border-[var(--cf-border-subtle)]"
                      }`}
                    >
                      {msg.text}
                    </div>
                    <span className="mt-0.5 px-1 text-[10px] text-[var(--cf-text-40)]">
                      {msg.time}
                    </span>
                  </div>
                ))}
              </div>

              <form
                onSubmit={handleSend}
                className="border-t border-[var(--cf-border-subtle)] bg-[var(--cf-surface)] p-3.5 flex items-center gap-2"
              >
                <input
                  type="text"
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  placeholder={`Message ${active.name} via ${active.platform}…`}
                  className="h-9 flex-1 rounded-full border border-[var(--cf-border)] bg-[var(--cf-raised)] px-4 text-[12.5px] text-[var(--cf-text)] focus:outline-none focus:ring-1 focus:ring-[var(--cf-ring)]"
                />
                <button
                  type="submit"
                  disabled={!draft.trim()}
                  className="flex size-9 items-center justify-center rounded-full bg-[#007aff] text-white disabled:opacity-40"
                >
                  <Send className="size-4" />
                </button>
              </form>
            </>
          ) : (
            <div className="flex flex-1 items-center justify-center text-[13px] text-[var(--cf-text-50)]">
              Select a conversation to inspect messages.
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
