"use client";

import React, { useState } from "react";
import { Plus, Play, Send } from "lucide-react";
import { CompanyWorkspace, SocialPost } from "../../../lib/types";
import { useCofounderStore } from "../../../lib/store";
import { toast } from "sonner";

const PLATFORMS: ("Instagram" | "TikTok" | "X")[] = ["Instagram", "TikTok", "X"];

function PlatformIcon({ name, size = 20 }: { name: "Instagram" | "TikTok" | "X"; size?: number }) {
  const src =
    name === "Instagram"
      ? "/demo-apps/business-instagram.svg"
      : name === "TikTok"
      ? "/demo-apps/business-tiktok.svg"
      : "/demo-apps/business-x.svg";
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={src} alt={name} width={size} height={size} className="shrink-0" />;
}

export function SocialApp({ company }: { company: CompanyWorkspace }) {
  const { updateCompany } = useCofounderStore();
  const [account, setAccount] = useState<"All" | "Instagram" | "TikTok" | "X">("All");
  const [statusFilter, setStatusFilter] = useState<"All" | "Posted" | "Planned">("All");
  const [composing, setComposing] = useState(false);
  const [newPlatform, setNewPlatform] = useState<"Instagram" | "TikTok" | "X">("Instagram");
  const [newCopy, setNewCopy] = useState("");
  const [newSchedule, setNewSchedule] = useState("Today, 6:00 PM");

  const handle = `@${company.slug}`;

  const filtered = company.socialPosts.filter((p) => {
    const platMatch = account === "All" || p.platform === account;
    const statusMatch =
      statusFilter === "All" ||
      (statusFilter === "Posted" ? p.status === "Published" : p.status !== "Published");
    return platMatch && statusMatch;
  });

  const handleCreatePost = (e: React.FormEvent, publishNow = false) => {
    e.preventDefault();
    if (!newCopy.trim()) return;
    const post: SocialPost = {
      id: `sp-${Date.now()}`,
      platform: newPlatform,
      handle,
      status: publishNow ? "Published" : "Scheduled",
      date: publishNow ? "Today" : newSchedule,
      time: publishNow ? "Just now" : undefined,
      text: newCopy.trim(),
      image: newPlatform !== "X" ? "/demo-apps/ride.webp" : undefined,
      video: newPlatform === "TikTok",
      views: publishNow ? 124 : undefined,
      engaged: publishNow ? 19 : undefined,
    };
    updateCompany(company.id, (c) => ({
      ...c,
      socialPosts: [post, ...c.socialPosts],
    }));
    setComposing(false);
    setNewCopy("");
    toast.success(
      publishNow
        ? `Published live to ${newPlatform} (${handle})`
        : `Scheduled ${newPlatform} post for ${newSchedule}`
    );
  };

  const publishExisting = (postId: string) => {
    updateCompany(company.id, (c) => ({
      ...c,
      socialPosts: c.socialPosts.map((p) =>
        p.id === postId
          ? {
              ...p,
              status: "Published" as const,
              date: "Today",
              time: "Just now",
              views: 310,
              engaged: 42,
            }
          : p
      ),
    }));
    toast.success("Post published live!");
  };

  return (
    <div className="flex h-full flex-col overflow-hidden">
      <header className="flex items-center justify-between border-b border-[var(--cf-border-subtle)] bg-[var(--cf-surface)] px-4 py-2.5 shrink-0">
        <div className="flex items-center gap-2.5">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/app-rail/rail-social.svg" alt="" className="size-5" />
          <h2 className="text-[14px] font-semibold text-[var(--cf-text)]">Social Media</h2>
        </div>

        <button
          type="button"
          onClick={() => setComposing((v) => !v)}
          className="cf-glass-btn inline-flex items-center gap-1 rounded-full px-3 py-1 text-[12px] font-medium"
        >
          <Plus className="size-3.5" />
          <span>Schedule Post</span>
        </button>
      </header>

      <div className="flex flex-1 min-h-0 overflow-hidden">
        {/* Accounts Sidebar */}
        <nav className="hidden sm:flex w-[196px] shrink-0 flex-col border-r border-[var(--cf-border-subtle)] bg-[var(--cf-surface-2)] p-2.5 space-y-1">
          <button
            type="button"
            onClick={() => setAccount("All")}
            className={`flex items-center justify-between rounded-[8px] px-2.5 py-2 text-[12.5px] font-medium ${
              account === "All"
                ? "bg-[var(--cf-well)] text-[var(--cf-text)]"
                : "text-[var(--cf-text-70)] hover:bg-[var(--cf-hover)]"
            }`}
          >
            <span>All accounts</span>
            <span className="text-[11px] text-[var(--cf-text-50)]">{PLATFORMS.length}</span>
          </button>

          <div className="pt-3 pb-1 px-2.5 text-[10.5px] font-semibold uppercase tracking-wider text-[var(--cf-text-40)]">
            Connected Accounts
          </div>

          {PLATFORMS.map((p) => (
            <button
              key={p}
              type="button"
              onClick={() => setAccount(p)}
              className={`flex items-center gap-2.5 rounded-[8px] px-2.5 py-2 text-left transition-colors ${
                account === p
                  ? "bg-[var(--cf-well)] text-[var(--cf-text)]"
                  : "text-[var(--cf-text-70)] hover:bg-[var(--cf-hover)]"
              }`}
            >
              <PlatformIcon name={p} size={20} />
              <div className="min-w-0">
                <div className="text-[12.5px] font-medium leading-tight">{p}</div>
                <div className="truncate text-[10.5px] text-[var(--cf-text-50)]">{handle}</div>
              </div>
            </button>
          ))}
        </nav>

        {/* Posts Content */}
        <section className="cf-scroll flex-1 overflow-y-auto p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-[15px] font-semibold text-[var(--cf-text)]">
              {account === "All" ? "All Posts" : `${account} Posts`} ({filtered.length})
            </h3>
            <div className="inline-flex rounded-[8px] bg-[var(--cf-well)] p-0.5 border border-[var(--cf-border-subtle)]">
              {(["All", "Posted", "Planned"] as const).map((f) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => setStatusFilter(f)}
                  className={`rounded-[6px] px-2.5 py-0.5 text-[11.5px] font-medium ${
                    statusFilter === f
                      ? "bg-[var(--cf-raised)] text-[var(--cf-text)] shadow-2xs"
                      : "text-[var(--cf-text-50)]"
                  }`}
                >
                  {f}
                </button>
              ))}
            </div>
          </div>

          {composing && (
            <form
              onSubmit={(e) => handleCreatePost(e, false)}
              className="cf-card rounded-[14px] p-4 space-y-3"
            >
              <div className="flex items-center justify-between">
                <div className="flex gap-1.5">
                  {PLATFORMS.map((p) => (
                    <button
                      key={p}
                      type="button"
                      onClick={() => setNewPlatform(p)}
                      className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[11.5px] font-medium border ${
                        newPlatform === p
                          ? "border-[var(--cf-text)] bg-[var(--cf-well)] text-[var(--cf-text)]"
                          : "border-[var(--cf-border-subtle)] text-[var(--cf-text-50)]"
                      }`}
                    >
                      <PlatformIcon name={p} size={14} />
                      <span>{p}</span>
                    </button>
                  ))}
                </div>
                <input
                  type="text"
                  value={newSchedule}
                  onChange={(e) => setNewSchedule(e.target.value)}
                  className="rounded-[7px] border border-[var(--cf-border)] bg-[var(--cf-well)] px-2.5 py-1 text-[11.5px]"
                />
              </div>
              <textarea
                rows={3}
                required
                value={newCopy}
                onChange={(e) => setNewCopy(e.target.value)}
                placeholder={`Write a ${newPlatform} caption for ${handle}…`}
                className="w-full rounded-[9px] border border-[var(--cf-border)] bg-[var(--cf-well)] p-3 text-[13px] focus:outline-none"
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setComposing(false)}
                  className="px-3 py-1.5 text-[12px] text-[var(--cf-text-50)]"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={(e) => handleCreatePost(e, true)}
                  className="cf-glass-btn rounded-[8px] px-3 py-1.5 text-[12px] font-medium"
                >
                  Publish now
                </button>
                <button
                  type="submit"
                  className="rounded-[8px] bg-[#202020] dark:bg-white px-3.5 py-1.5 text-[12px] font-medium text-white dark:text-[#202020]"
                >
                  Schedule post
                </button>
              </div>
            </form>
          )}

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {filtered.map((post) => (
              <article
                key={post.id}
                className="cf-card flex flex-col justify-between rounded-[14px] p-4 space-y-3"
              >
                <div className="space-y-3">
                  <header className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <PlatformIcon name={post.platform} size={22} />
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10.5px] font-semibold ${
                          post.status === "Published"
                            ? "bg-[#2e9a4a]/15 text-[#2e9a4a]"
                            : post.status === "Scheduled"
                            ? "bg-[#1c6fd9]/15 text-[#1c6fd9]"
                            : "bg-[var(--cf-well)] text-[var(--cf-text-70)]"
                        }`}
                      >
                        {post.status}
                      </span>
                    </div>
                    <span className="text-[11px] text-[var(--cf-text-50)]">
                      {post.date} {post.time ? `· ${post.time}` : ""}
                    </span>
                  </header>

                  <p className="text-[13px] leading-relaxed text-[var(--cf-text-90)]">
                    {post.text}
                  </p>

                  {post.image && (
                    <div className="relative overflow-hidden rounded-[10px] border border-[var(--cf-border-subtle)] aspect-[16/10] bg-[var(--cf-well)]">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={post.image}
                        alt="Social media attachment"
                        className="h-full w-full object-cover"
                      />
                      {post.video && (
                        <span className="absolute bottom-2 left-2 inline-flex items-center gap-1 rounded-full bg-black/70 px-2 py-0.5 text-[10px] font-medium text-white">
                          <Play className="size-2.5 fill-current" />
                          Video
                        </span>
                      )}
                    </div>
                  )}
                </div>

                <footer className="flex items-center justify-between border-t border-[var(--cf-border-subtle)] pt-2.5 text-[11.5px] text-[var(--cf-text-70)]">
                  {post.status === "Published" ? (
                    <>
                      <span className="font-medium">
                        {(post.views ?? 0).toLocaleString()} views
                      </span>
                      <span>{(post.engaged ?? 0).toLocaleString()} engaged</span>
                    </>
                  ) : (
                    <>
                      <span>{post.status === "Draft" ? "Unscheduled draft" : `Queued for ${post.date}`}</span>
                      <button
                        type="button"
                        onClick={() => publishExisting(post.id)}
                        className="inline-flex items-center gap-1 font-medium text-[var(--cf-blue)] hover:underline"
                      >
                        <Send className="size-3" />
                        <span>Publish now</span>
                      </button>
                    </>
                  )}
                </footer>
              </article>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}
