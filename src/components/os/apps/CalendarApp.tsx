"use client";

import React, { useState } from "react";
import { CalendarDays, Video, Plus, Share2 } from "lucide-react";
import { CalendarMeeting, CompanyWorkspace } from "../../../lib/types";
import { useCofounderStore } from "../../../lib/store";
import { toast } from "sonner";

export function CalendarApp({ company }: { company: CompanyWorkspace }) {
  const { updateCompany } = useCofounderStore();
  const [adding, setAdding] = useState(false);
  const [title, setTitle] = useState("");
  const [contact, setContact] = useState("");
  const [day, setDay] = useState("15");
  const [time, setTime] = useState("14:00");

  // Build December 2026 calendar grid (Dec 1, 2026 is Tuesday -> offset 2 from Sun)
  const startOffset = 2;
  const daysInMonth = 31;
  const cells = Array.from({ length: 35 }, (_, i) => {
    const d = i - startOffset + 1;
    return d >= 1 && d <= daysInMonth ? d : null;
  });

  const handleBook = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    const dd = String(Math.max(1, Math.min(31, Number(day) || 15))).padStart(2, "0");
    const mtg: CalendarMeeting = {
      id: `mtg-${Date.now()}`,
      title: title.trim(),
      contactName: contact.trim() || null,
      startsAt: `2026-12-${dd}T${time}:00`,
      endsAt: `2026-12-${dd}T${time}:45`,
      status: "booked",
      meetUrl: `https://meet.cofounder.co/${company.slug}-${Date.now().toString().slice(-4)}`,
    };
    updateCompany(company.id, (c) => ({
      ...c,
      meetings: [...c.meetings, mtg],
    }));
    setAdding(false);
    setTitle("");
    setContact("");
    toast.success(`Booked "${mtg.title}" on Dec ${Number(dd)}`);
  };

  return (
    <div className="flex h-full flex-col overflow-hidden">
      <header className="flex items-center justify-between border-b border-[var(--cf-border-subtle)] bg-[var(--cf-surface)] px-4 py-2.5 shrink-0">
        <div className="flex items-center gap-2.5">
          <CalendarDays className="size-4.5 text-[#d43a2a]" />
          <h2 className="text-[14px] font-semibold text-[var(--cf-text)]">
            Calendar — December 2026
          </h2>
          <span className="rounded-full bg-[var(--cf-well)] px-2 py-0.5 text-[11px] text-[var(--cf-text-70)]">
            {company.meetings.length} meetings · {company.socialPosts.filter((p) => p.status === "Scheduled").length} scheduled posts
          </span>
        </div>

        <button
          type="button"
          onClick={() => setAdding((v) => !v)}
          className="cf-glass-btn inline-flex items-center gap-1 rounded-full px-3 py-1 text-[12px] font-medium"
        >
          <Plus className="size-3.5" />
          <span>Book Meeting</span>
        </button>
      </header>

      <div className="cf-scroll flex-1 overflow-y-auto p-5 space-y-5">
        {adding && (
          <form onSubmit={handleBook} className="cf-card rounded-[14px] p-4 grid grid-cols-1 sm:grid-cols-5 gap-2.5 items-end">
            <div className="sm:col-span-2">
              <label className="text-[11px] text-[var(--cf-text-50)] block mb-1">Meeting title</label>
              <input
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Wholesale demo call"
                className="h-8 w-full rounded-[7px] border border-[var(--cf-border)] bg-[var(--cf-well)] px-2.5 text-[12.5px]"
              />
            </div>
            <div>
              <label className="text-[11px] text-[var(--cf-text-50)] block mb-1">With contact</label>
              <input
                type="text"
                value={contact}
                onChange={(e) => setContact(e.target.value)}
                placeholder="Contact name"
                className="h-8 w-full rounded-[7px] border border-[var(--cf-border)] bg-[var(--cf-well)] px-2.5 text-[12.5px]"
              />
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              <div>
                <label className="text-[11px] text-[var(--cf-text-50)] block mb-1">Dec Day</label>
                <input
                  type="number"
                  min={1}
                  max={31}
                  value={day}
                  onChange={(e) => setDay(e.target.value)}
                  className="h-8 w-full rounded-[7px] border border-[var(--cf-border)] bg-[var(--cf-well)] px-2 text-[12.5px]"
                />
              </div>
              <div>
                <label className="text-[11px] text-[var(--cf-text-50)] block mb-1">Time</label>
                <input
                  type="time"
                  value={time}
                  onChange={(e) => setTime(e.target.value)}
                  className="h-8 w-full rounded-[7px] border border-[var(--cf-border)] bg-[var(--cf-well)] px-2 text-[12px]"
                />
              </div>
            </div>
            <button
              type="submit"
              className="h-8 rounded-[7px] bg-[#202020] dark:bg-white px-3 text-[12px] font-medium text-white dark:text-[#202020]"
            >
              Save
            </button>
          </form>
        )}

        {/* Month Grid */}
        <div className="cf-card rounded-[14px] overflow-hidden">
          <div className="grid grid-cols-7 border-b border-[var(--cf-border-subtle)] bg-[var(--cf-well)] text-center text-[11px] font-semibold uppercase tracking-wider text-[var(--cf-text-50)]">
            {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((d) => (
              <div key={d} className="py-2">
                {d}
              </div>
            ))}
          </div>
          <div className="grid grid-cols-7 divide-x divide-y divide-[var(--cf-border-subtle)]">
            {cells.map((d, idx) => {
              const dayStr = d ? `2026-12-${String(d).padStart(2, "0")}` : "";
              const dayMeetings = d
                ? company.meetings.filter((m) => m.startsAt.startsWith(dayStr))
                : [];
              const isToday = d === 8;
              return (
                <div
                  key={idx}
                  className={`min-h-[86px] p-1.5 ${
                    d ? "bg-[var(--cf-raised)]" : "bg-[var(--cf-well)]/50"
                  }`}
                >
                  {d && (
                    <>
                      <div className="flex items-center justify-between">
                        <span
                          className={`inline-flex size-5 items-center justify-center rounded-full text-[11px] font-medium ${
                            isToday
                              ? "bg-[#d43a2a] text-white font-bold"
                              : "text-[var(--cf-text-70)]"
                          }`}
                        >
                          {d}
                        </span>
                        {d === 12 && company.socialPosts.some((p) => p.status === "Scheduled") && (
                          <span className="rounded bg-[#8657ea]/15 px-1 text-[9.5px] font-medium text-[#8657ea]">
                            Post
                          </span>
                        )}
                      </div>
                      <div className="mt-1 space-y-1">
                        {dayMeetings.map((m) => (
                          <div
                            key={m.id}
                            className="truncate rounded-[5px] bg-[#1c6fd9]/15 px-1.5 py-0.5 text-[10px] font-medium text-[#1c6fd9]"
                            title={m.title}
                          >
                            {m.startsAt.slice(11, 16)} {m.title}
                          </div>
                        ))}
                      </div>
                    </>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* Upcoming Agenda */}
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <div className="cf-card rounded-[14px] p-4 space-y-3">
            <h3 className="text-[13.5px] font-semibold text-[var(--cf-text)]">
              Upcoming & Held Meetings
            </h3>
            <ul className="divide-y divide-[var(--cf-border-subtle)]">
              {company.meetings.map((m) => (
                <li key={m.id} className="py-2.5 first:pt-0 last:pb-0 flex items-center justify-between gap-3">
                  <div>
                    <p className="text-[12.5px] font-semibold text-[var(--cf-text)]">{m.title}</p>
                    <p className="text-[11px] text-[var(--cf-text-50)]">
                      {m.startsAt.replace("T", " · ").slice(0, 18)}
                      {m.contactName ? ` · ${m.contactName}` : ""}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="rounded-full bg-[var(--cf-well)] px-2 py-0.5 text-[10.5px] font-medium capitalize text-[var(--cf-text-70)]">
                      {m.status}
                    </span>
                    {m.meetUrl && (
                      <a
                        href={m.meetUrl}
                        target="_blank"
                        rel="noreferrer"
                        onClick={(e) => {
                          e.preventDefault();
                          toast.info(`Video room ready: ${m.meetUrl}`);
                        }}
                        className="cf-glass-btn flex size-7 items-center justify-center rounded-[7px]"
                      >
                        <Video className="size-3.5 text-[#1c6fd9]" />
                      </a>
                    )}
                  </div>
                </li>
              ))}
              {company.meetings.length === 0 && (
                <li className="py-4 text-[12px] text-[var(--cf-text-50)]">
                  No meetings booked this month.
                </li>
              )}
            </ul>
          </div>

          <div className="cf-card rounded-[14px] p-4 space-y-3">
            <h3 className="text-[13.5px] font-semibold text-[var(--cf-text)]">
              Scheduled Social Posts
            </h3>
            <ul className="divide-y divide-[var(--cf-border-subtle)]">
              {company.socialPosts.map((sp) => (
                <li key={sp.id} className="py-2.5 first:pt-0 last:pb-0 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <Share2 className="size-3.5 text-[#8657ea]" />
                      <span className="text-[12px] font-semibold text-[var(--cf-text)]">
                        {sp.platform} ({sp.handle})
                      </span>
                    </div>
                    <p className="truncate text-[11.5px] text-[var(--cf-text-70)]">{sp.text}</p>
                  </div>
                  <span className="shrink-0 rounded-full bg-[var(--cf-well)] px-2 py-0.5 text-[10.5px] text-[var(--cf-text-70)]">
                    {sp.date}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </div>
    </div>
  );
}
