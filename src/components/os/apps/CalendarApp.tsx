"use client";

import React, { useId, useState } from "react";
import { Video, Plus } from "lucide-react";
import { CalendarMeeting, CompanyWorkspace } from "../../../lib/types";
import { useCofounderStore } from "../../../lib/store";
import { toast } from "sonner";
import { AppHeader, AppPage, Badge, Card, CardTitle, Tone, btn, inputClass } from "../ui";

const focusRing =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--cf-ring)]";

/** Dark "ink" button the mockup uses for the booking form's submit. */
const inkBtn = `inline-flex h-10 items-center justify-center gap-2 rounded-[10px] bg-[var(--cf-ink)] px-4 text-[13px] font-semibold text-[var(--cf-on-ink)] transition-opacity hover:opacity-90 disabled:opacity-50 ${focusRing} focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--cf-raised)]`;

const fieldLabel = "text-[12px] font-medium text-[var(--cf-text-70)]";

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** Reads "YYYY-MM-DDTHH:mm[:ss]" without time-zone shifts: weekday, day of month and a 12-hour time. */
function parseStart(startsAt: string) {
  const [datePart = "", timePart = ""] = startsAt.split("T");
  const [y, m, d] = datePart.split("-").map(Number);
  const [hh, mm] = timePart.split(":").map(Number);
  const dateOk = [y, m, d].every((n) => Number.isFinite(n));
  const timeOk = [hh, mm].every((n) => Number.isFinite(n));
  return {
    day: dateOk ? d : null,
    weekday: dateOk ? WEEKDAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()] : "",
    time: timeOk
      ? `${hh % 12 || 12}:${String(mm).padStart(2, "0")} ${hh < 12 ? "AM" : "PM"}`
      : timePart.slice(0, 5),
  };
}

const MEETING_TONE: Record<CalendarMeeting["status"], Tone> = {
  booked: "accent",
  held: "neutral",
  canceled: "danger",
};

const CHIP_TONE: Record<CalendarMeeting["status"], string> = {
  booked: "bg-[var(--cf-accent-soft)] text-[var(--cf-accent-text)] font-medium",
  held: "bg-[var(--cf-well)] text-[var(--cf-text-70)]",
  canceled: "bg-[var(--cf-well)] text-[var(--cf-text-50)] line-through",
};

const DOT_TONE: Record<CalendarMeeting["status"], string> = {
  booked: "bg-[var(--cf-accent)]",
  held: "bg-[var(--cf-text-50)]",
  canceled: "bg-[var(--cf-text-30)]",
};

export function CalendarApp({ company }: { company: CompanyWorkspace }) {
  const { updateCompany } = useCofounderStore();
  const [adding, setAdding] = useState(false);
  const [title, setTitle] = useState("");
  const [contact, setContact] = useState("");
  const [day, setDay] = useState("15");
  const [time, setTime] = useState("14:00");
  const uid = useId();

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
      meetUrl: `https://meet.example.com/${company.slug}-${Date.now().toString().slice(-4)}`,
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

  const scheduledPosts = company.socialPosts.filter((p) => p.status === "Scheduled").length;
  const meetingCount = company.meetings.length;
  const agenda = [...company.meetings].sort((a, b) => a.startsAt.localeCompare(b.startsAt));

  return (
    <AppPage className="@container">
      <AppHeader
        title="December 2026"
        subtitle={`${meetingCount} ${meetingCount === 1 ? "meeting" : "meetings"} · ${scheduledPosts} scheduled ${
          scheduledPosts === 1 ? "post" : "posts"
        }`}
        actions={
          <button
            type="button"
            onClick={() => setAdding((v) => !v)}
            aria-expanded={adding}
            className={btn.primary}
          >
            <Plus className="size-4" aria-hidden="true" />
            <span>Book meeting</span>
          </button>
        }
      />

      {adding && (
        <form
          onSubmit={handleBook}
          aria-label="Book a meeting"
          className="cf-card flex flex-wrap items-end gap-2.5 rounded-[14px] px-4 py-3.5"
        >
          <div className="flex min-w-0 flex-[2_1_200px] flex-col gap-1.5">
            <label htmlFor={`${uid}-title`} className={fieldLabel}>
              Meeting title
            </label>
            <input
              id={`${uid}-title`}
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Wholesale demo call"
              className={inputClass}
            />
          </div>
          <div className="flex min-w-0 flex-[1_1_150px] flex-col gap-1.5">
            <label htmlFor={`${uid}-contact`} className={fieldLabel}>
              With contact
            </label>
            <input
              id={`${uid}-contact`}
              type="text"
              value={contact}
              onChange={(e) => setContact(e.target.value)}
              placeholder="Contact name"
              className={inputClass}
            />
          </div>
          <div className="flex min-w-0 flex-[0_1_96px] flex-col gap-1.5">
            <label htmlFor={`${uid}-day`} className={fieldLabel}>
              Dec day
            </label>
            <input
              id={`${uid}-day`}
              type="number"
              min={1}
              max={31}
              value={day}
              onChange={(e) => setDay(e.target.value)}
              className={inputClass}
            />
          </div>
          <div className="flex min-w-0 flex-[0_1_128px] flex-col gap-1.5">
            <label htmlFor={`${uid}-time`} className={fieldLabel}>
              Time
            </label>
            <input
              id={`${uid}-time`}
              type="time"
              value={time}
              onChange={(e) => setTime(e.target.value)}
              className={inputClass}
            />
          </div>
          <button type="submit" className={inkBtn}>
            Save
          </button>
        </form>
      )}

      {/* Month grid */}
      <section aria-label="December 2026" className="cf-card overflow-hidden rounded-[14px]">
        <div
          aria-hidden="true"
          className="grid grid-cols-7 border-b border-[var(--cf-border-subtle)] bg-[var(--cf-surface-2)]"
        >
          {WEEKDAYS.map((d) => (
            <span
              key={d}
              className="px-1.5 py-2 text-[11px] font-semibold uppercase tracking-[0.05em] text-[var(--cf-text-50)] @md:px-2.5"
            >
              {d}
            </span>
          ))}
        </div>
        <div className="grid grid-cols-7 gap-px bg-[var(--cf-border-subtle)]">
          {cells.map((d, idx) => {
            const dayStr = d ? `2026-12-${String(d).padStart(2, "0")}` : "";
            const dayMeetings = d
              ? company.meetings.filter((m) => m.startsAt.startsWith(dayStr))
              : [];
            const isToday = d === 8;
            if (!d) {
              return <div key={idx} className="min-h-16 bg-[var(--cf-surface-2)]" />;
            }
            return (
              <div
                key={idx}
                className="flex min-h-16 min-w-0 flex-col gap-1 bg-[var(--cf-raised)] px-1 py-1.5 @md:px-[7px]"
              >
                <div className="flex items-center justify-between gap-1">
                  {isToday ? (
                    <span className="-ml-px inline-flex size-[22px] items-center justify-center rounded-full bg-[var(--cf-accent)] text-[12px] font-semibold text-[var(--cf-on-accent)]">
                      <span className="sr-only">Today, December </span>
                      {d}
                    </span>
                  ) : (
                    <span className="text-[12px] text-[var(--cf-text-70)]">{d}</span>
                  )}
                  {d === 12 && company.socialPosts.some((p) => p.status === "Scheduled") && (
                    <span className="rounded-[4px] bg-[var(--cf-amber-soft)] px-[5px] py-px text-[10.5px] font-semibold text-[var(--cf-amber-text)]">
                      Post
                    </span>
                  )}
                </div>
                {dayMeetings.length > 0 && (
                  <>
                    {/* Narrow: dots. Wide: time and title. */}
                    <div className="flex flex-wrap gap-1 @xl:hidden">
                      {dayMeetings.map((m) => (
                        <span key={m.id} title={m.title} className={`size-1.5 rounded-full ${DOT_TONE[m.status]}`}>
                          <span className="sr-only">
                            {parseStart(m.startsAt).time} {m.title}
                          </span>
                        </span>
                      ))}
                    </div>
                    <div className="hidden flex-col gap-1 @xl:flex">
                      {dayMeetings.map((m) => (
                        <div
                          key={m.id}
                          className={`min-w-0 rounded-[5px] px-1.5 py-[3px] text-[11px] leading-[1.3] ${CHIP_TONE[m.status]}`}
                          title={m.title}
                        >
                          <b className="block font-semibold">{parseStart(m.startsAt).time}</b>
                          <span className="block truncate">{m.title}</span>
                        </div>
                      ))}
                    </div>
                  </>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {/* Agenda */}
      <div className="grid grid-cols-1 gap-3.5 @3xl:grid-cols-2">
        <Card className="flex flex-col gap-1 px-4 py-3.5">
          <CardTitle className="mb-1.5">Meetings</CardTitle>
          <ul className="m-0 list-none p-0">
            {agenda.map((m) => {
              const s = parseStart(m.startsAt);
              return (
                <li
                  key={m.id}
                  className="flex min-h-[52px] items-center gap-3 border-t border-[var(--cf-border-subtle)] py-2 first:border-t-0"
                >
                  <span className="flex w-10 shrink-0 flex-col items-center leading-[1.1]">
                    <span className="text-[10.5px] font-semibold uppercase text-[var(--cf-text-50)]">{s.weekday}</span>
                    <span className="font-display text-[17px] font-semibold text-[var(--cf-text)]">{s.day}</span>
                  </span>
                  <span className="flex min-w-0 flex-1 flex-col gap-px">
                    <span className="text-[13px] font-medium leading-[1.35] text-[var(--cf-text)]">{m.title}</span>
                    <span className="text-[12px] leading-[1.35] text-[var(--cf-text-50)]">
                      {s.time}
                      {m.contactName ? ` · with ${m.contactName}` : ""}
                    </span>
                  </span>
                  <Badge tone={MEETING_TONE[m.status]} className="capitalize">
                    {m.status}
                  </Badge>
                  {m.meetUrl ? (
                    <a
                      href={m.meetUrl}
                      target="_blank"
                      rel="noreferrer"
                      onClick={(e) => {
                        e.preventDefault();
                        toast.info(`Video room ready: ${m.meetUrl}`);
                      }}
                      aria-label={`Open video room for ${m.title}`}
                      className={`cf-secondary-pill flex size-9 shrink-0 items-center justify-center rounded-[9px] text-[var(--cf-accent-text)] ${focusRing}`}
                    >
                      <Video className="size-4" aria-hidden="true" />
                    </a>
                  ) : (
                    <span aria-hidden="true" className="w-9 shrink-0" />
                  )}
                </li>
              );
            })}
            {company.meetings.length === 0 && (
              <li className="py-4 text-[13px] text-[var(--cf-text-50)]">No meetings booked this month.</li>
            )}
          </ul>
        </Card>

        <Card className="flex flex-col gap-1 px-4 py-3.5">
          <CardTitle className="mb-1.5">Social posts</CardTitle>
          <ul className="m-0 list-none p-0">
            {company.socialPosts.map((sp) => {
              const when = `${sp.date}${sp.time ? ` ${sp.time}` : ""}`;
              return (
                <li
                  key={sp.id}
                  className="flex min-h-[38px] items-center gap-2.5 border-t border-[var(--cf-border-subtle)] py-2 first:border-t-0"
                >
                  <span className="flex w-[84px] shrink-0 flex-col">
                    <span className="text-[12.5px] font-semibold text-[var(--cf-text)]">{sp.platform}</span>
                    <span className="truncate text-[11.5px] text-[var(--cf-text-50)]">{sp.handle}</span>
                  </span>
                  <span className="min-w-0 flex-1 truncate text-[12.5px] text-[var(--cf-text-70)]">{sp.text}</span>
                  {sp.status === "Scheduled" ? (
                    <Badge tone="warning">{when}</Badge>
                  ) : (
                    <span className="shrink-0 whitespace-nowrap text-[12px] text-[var(--cf-text-50)]">{when}</span>
                  )}
                </li>
              );
            })}
            {company.socialPosts.length === 0 && (
              <li className="py-4 text-[13px] text-[var(--cf-text-50)]">No social posts yet.</li>
            )}
          </ul>
        </Card>
      </div>
    </AppPage>
  );
}
