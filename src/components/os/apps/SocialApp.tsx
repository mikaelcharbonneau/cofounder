"use client";

import React, { useId, useState } from "react";
import { Plus, Play, Send, Share2 } from "lucide-react";
import { CompanyWorkspace, SocialPost } from "../../../lib/types";
import { useCofounderStore } from "../../../lib/store";
import { toast } from "sonner";
import { AppHeader, AppPage, Badge, Card, CardTitle, EmptyState, btn, inputClass, type Tone } from "../ui";

const PLATFORMS: ("Instagram" | "TikTok" | "X")[] = ["Instagram", "TikTok", "X"];

function PlatformIcon({
  name,
  size = 20,
  decorative = false,
}: {
  name: "Instagram" | "TikTok" | "X";
  size?: number;
  /** Set when the platform name is already written next to the icon. */
  decorative?: boolean;
}) {
  const src =
    name === "Instagram"
      ? "/demo-apps/business-instagram.svg"
      : name === "TikTok"
      ? "/demo-apps/business-tiktok.svg"
      : "/demo-apps/business-x.svg";
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={src} alt={decorative ? "" : name} width={size} height={size} className="shrink-0" />;
}

const STATUS_TONE: Record<SocialPost["status"], Tone> = {
  Published: "success",
  Scheduled: "accent",
  "Pending approval": "warning",
  Draft: "neutral",
};

const focusRing = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--cf-ring)]";

export function SocialApp({ company }: { company: CompanyWorkspace }) {
  const { updateCompany } = useCofounderStore();
  const [account, setAccount] = useState<"All" | "Instagram" | "TikTok" | "X">("All");
  const [statusFilter, setStatusFilter] = useState<"All" | "Posted" | "Planned">("All");
  const [composing, setComposing] = useState(false);
  const [newPlatform, setNewPlatform] = useState<"Instagram" | "TikTok" | "X">("Instagram");
  const [newCopy, setNewCopy] = useState("");
  const [newSchedule, setNewSchedule] = useState("Today, 6:00 PM");
  const fieldId = useId();

  const handle = `@${company.slug}`;

  const filtered = company.socialPosts.filter((p) => {
    const platMatch = account === "All" || p.platform === account;
    const statusMatch =
      statusFilter === "All" ||
      (statusFilter === "Posted" ? p.status === "Published" : p.status !== "Published");
    return platMatch && statusMatch;
  });

  /** One line under each account: its views if it has published posts, otherwise its post count. */
  const platformSummary = (platform: "Instagram" | "TikTok" | "X") => {
    const posts = company.socialPosts.filter((p) => p.platform === platform);
    const views = posts.reduce((sum, p) => sum + (p.status === "Published" ? p.views ?? 0 : 0), 0);
    if (views > 0) return `${views.toLocaleString()} views`;
    return `${posts.length} ${posts.length === 1 ? "post" : "posts"}`;
  };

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

  const accountRow = (selected: boolean) =>
    `flex min-h-11 w-full items-center gap-2.5 rounded-[9px] px-2 text-left text-[var(--cf-text)] transition-colors ${focusRing} ${
      selected ? "bg-[var(--cf-well)]" : "hover:bg-[var(--cf-hover)]"
    }`;

  return (
    <AppPage>
      <AppHeader
        title="Social media"
        subtitle={`${handle} on ${PLATFORMS.slice(0, -1).join(", ")} and ${PLATFORMS[PLATFORMS.length - 1]}`}
        actions={
          <button
            type="button"
            aria-expanded={composing}
            onClick={() => setComposing((v) => !v)}
            className={btn.primary}
          >
            <Plus className="size-4" aria-hidden="true" />
            <span>Schedule post</span>
          </button>
        }
      />

      {/* Reversed so the accounts and the composer come first on narrow screens and sit on the right when there is room. */}
      <div className="flex flex-row-reverse flex-wrap items-start gap-3.5">
        <div className="flex min-w-0 flex-[1_1_260px] flex-col gap-3.5">
          <Card aria-label="Accounts" className="flex flex-col gap-1 p-3.5">
            <h2 className="m-0 mb-1.5 ml-1 text-[15px] font-semibold text-[var(--cf-text)]">Accounts</h2>
            <button
              type="button"
              aria-pressed={account === "All"}
              onClick={() => setAccount("All")}
              className={accountRow(account === "All")}
            >
              <span className="flex-1 text-[13px] font-semibold">All accounts</span>
              <span className="shrink-0 text-[12px] text-[var(--cf-text-50)]">
                {company.socialPosts.length} {company.socialPosts.length === 1 ? "post" : "posts"}
              </span>
            </button>
            {PLATFORMS.map((p) => (
              <button
                key={p}
                type="button"
                aria-pressed={account === p}
                onClick={() => setAccount(p)}
                className={accountRow(account === p)}
              >
                <PlatformIcon name={p} size={22} decorative />
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="text-[13px] font-medium leading-tight">{p}</span>
                  <span className="truncate text-[11.5px] text-[var(--cf-text-50)]">{handle}</span>
                </span>
                <span className="shrink-0 text-[12px] text-[var(--cf-text-50)]">{platformSummary(p)}</span>
              </button>
            ))}
          </Card>

          {composing && (
            <form
              aria-label="New post"
              onSubmit={(e) => handleCreatePost(e, false)}
              className="cf-card flex flex-col gap-2.5 rounded-[14px] p-3.5"
            >
              <CardTitle
                action={
                  <button
                    type="button"
                    onClick={() => setComposing(false)}
                    className={`${btn.ghost} h-8 px-2.5`}
                  >
                    Cancel
                  </button>
                }
              >
                New post
              </CardTitle>
              <div role="group" aria-label="Platform" className="flex flex-wrap gap-1.5">
                {PLATFORMS.map((p) => (
                  <button
                    key={p}
                    type="button"
                    aria-pressed={newPlatform === p}
                    onClick={() => setNewPlatform(p)}
                    className={`inline-flex h-8 items-center rounded-[8px] border px-2.5 text-[12px] font-medium transition-colors ${focusRing} ${
                      newPlatform === p
                        ? "border-[var(--cf-ink)] bg-[var(--cf-ink)] text-[var(--cf-on-ink)]"
                        : "border-[var(--cf-border)] bg-[var(--cf-raised)] text-[var(--cf-text-80)] hover:bg-[var(--cf-hover)]"
                    }`}
                  >
                    {p}
                  </button>
                ))}
              </div>
              <label htmlFor={`${fieldId}-caption`} className="sr-only">
                Caption
              </label>
              <textarea
                id={`${fieldId}-caption`}
                rows={4}
                required
                value={newCopy}
                onChange={(e) => setNewCopy(e.target.value)}
                placeholder={`Write a ${newPlatform} caption for ${handle}…`}
                className="cf-input w-full resize-none rounded-[9px] px-3 py-2.5 text-[13px] leading-[1.45]"
              />
              <div className="flex flex-col gap-1.5">
                <label htmlFor={`${fieldId}-when`} className="text-[12px] font-medium text-[var(--cf-text-70)]">
                  When
                </label>
                <input
                  id={`${fieldId}-when`}
                  type="text"
                  value={newSchedule}
                  onChange={(e) => setNewSchedule(e.target.value)}
                  className={inputClass}
                />
              </div>
              <div className="flex flex-wrap gap-2">
                <button type="submit" className={`${btn.primary} flex-1`}>
                  Schedule
                </button>
                <button
                  type="button"
                  onClick={(e) => handleCreatePost(e, true)}
                  className={`${btn.secondary} flex-1`}
                >
                  Publish now
                </button>
              </div>
            </form>
          )}
        </div>

        <Card aria-label="Posts" className="min-w-0 flex-[999_1_420px] overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-[var(--cf-border-subtle)] px-4 py-3">
            <h2 className="m-0 text-[15px] font-semibold text-[var(--cf-text)]">
              {account === "All" ? "All posts" : `${account} posts`}{" "}
              <span className="font-medium text-[var(--cf-text-50)]">{filtered.length}</span>
            </h2>
            <div role="group" aria-label="Filter posts" className="flex gap-0.5 rounded-[9px] bg-[var(--cf-well)] p-[3px]">
              {(["All", "Posted", "Planned"] as const).map((f) => (
                <button
                  key={f}
                  type="button"
                  aria-pressed={statusFilter === f}
                  onClick={() => setStatusFilter(f)}
                  className={`h-8 rounded-[7px] px-2.5 text-[12.5px] transition-colors ${focusRing} ${
                    statusFilter === f
                      ? "bg-[var(--cf-raised)] font-semibold text-[var(--cf-text)] shadow-[var(--cf-shadow-raised)]"
                      : "font-medium text-[var(--cf-text-70)] hover:text-[var(--cf-text)]"
                  }`}
                >
                  {f}
                </button>
              ))}
            </div>
          </div>

          {filtered.length === 0 ? (
            <EmptyState icon={<Share2 className="size-5" />} title="No posts here">
              Try another account or filter, or schedule a new post.
            </EmptyState>
          ) : (
            filtered.map((post) => (
              <article
                key={post.id}
                className="flex gap-3 border-b border-[var(--cf-border-subtle)] px-4 py-3.5 last:border-b-0"
              >
                <PlatformIcon name={post.platform} size={32} decorative />

                <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span className="text-[13px] font-semibold text-[var(--cf-text)]">{post.platform}</span>
                    <Badge tone={STATUS_TONE[post.status] ?? "neutral"}>{post.status}</Badge>
                    <span className="text-[12px] text-[var(--cf-text-50)]">
                      {post.date}
                      {post.time ? ` · ${post.time}` : ""}
                    </span>
                  </div>

                  <p className="m-0 text-[13px] leading-[1.45] text-[var(--cf-text-90)]">{post.text}</p>

                  {post.status === "Published" ? (
                    <span className="text-[12px] text-[var(--cf-text-50)]">
                      <b className="font-semibold text-[var(--cf-text)]">{(post.views ?? 0).toLocaleString()}</b> views
                      {" · "}
                      <b className="font-semibold text-[var(--cf-text)]">{(post.engaged ?? 0).toLocaleString()}</b> engaged
                    </span>
                  ) : (
                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5">
                      <span className="text-[12px] text-[var(--cf-text-50)]">
                        {post.status === "Draft" ? "Unscheduled draft" : `Queued for ${post.date}`}
                      </span>
                      <button
                        type="button"
                        onClick={() => publishExisting(post.id)}
                        className={btn.secondarySm}
                      >
                        <Send className="size-3.5" aria-hidden="true" />
                        <span>Publish now</span>
                      </button>
                    </div>
                  )}
                </div>

                {post.image && (
                  <div className="relative size-14 shrink-0 overflow-hidden rounded-[9px] border border-[var(--cf-border-subtle)] bg-[var(--cf-well)] sm:size-16">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={post.image} alt="Social media attachment" className="h-full w-full object-cover" />
                    {post.video && (
                      <span className="absolute bottom-1 left-1 inline-flex items-center gap-0.5 rounded-[5px] bg-[var(--cf-ink)]/75 px-1 py-px text-[10px] font-medium text-[var(--cf-on-ink)]">
                        <Play className="size-2.5 fill-current" aria-hidden="true" />
                        Video
                      </span>
                    )}
                  </div>
                )}
              </article>
            ))
          )}
        </Card>
      </div>
    </AppPage>
  );
}
