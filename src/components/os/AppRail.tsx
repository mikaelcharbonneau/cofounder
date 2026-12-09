"use client";

import React from "react";
import { CalendarDays, Map } from "lucide-react";
import { AppViewId, COFOUNDER_APPS, CompanyWorkspace, RAIL_APP_ORDER } from "../../lib/types";

export function AppRail({
  activeApp,
  company,
  onNavigate,
}: {
  activeApp: AppViewId;
  company: CompanyWorkspace;
  onNavigate: (app: AppViewId) => void;
}) {
  const unreadMail = company.mail.filter((m) => m.folder === "Inbox" && m.unread).length;
  const unreadMessages = company.messages.filter((m) => m.unread).length;
  const badges: Partial<Record<AppViewId, number>> = {
    ...(unreadMail > 0 ? { inbox: unreadMail } : {}),
    ...(unreadMessages > 0 ? { messages: unreadMessages } : {}),
  };

  return (
    <nav
      aria-label="Company apps"
      className="flex md:flex-col items-center gap-2 overflow-x-auto md:overflow-y-auto md:overflow-x-visible px-2.5 py-2 md:py-3.5 shrink-0 select-none no-scrollbar"
    >
      {RAIL_APP_ORDER.map((appId) => {
        const app = COFOUNDER_APPS[appId];
        const isActive = activeApp === appId;
        const badge = badges[appId];

        return (
          <React.Fragment key={appId}>
            <div className="relative group flex items-center justify-center">
              {/* Active Left Indicator Dot (Desktop) / Bottom Dot (Mobile) */}
              {isActive && (
                <span
                  aria-hidden="true"
                  className="hidden md:block absolute -left-2 top-1/2 -translate-y-1/2 size-[4.5px] rounded-full bg-[var(--cf-text-70)] transition-all"
                />
              )}

              <button
                type="button"
                aria-label={badge ? `${app.label}, ${badge} unread` : app.label}
                aria-pressed={isActive}
                onClick={() => onNavigate(appId)}
                className="cf-rail-tile relative flex size-[40px] items-center justify-center rounded-[11px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--cf-ring)]"
              >
                <span
                  className={`cf-rail-tile-face flex size-[38px] items-center justify-center rounded-[10px] overflow-hidden ${
                    isActive
                      ? "ring-[1.5px] ring-[var(--cf-text-30)] bg-[var(--cf-raised)]"
                      : ""
                  }`}
                >
                  {appId === "calendar" ? (
                    <span className="flex flex-col items-center justify-center leading-none">
                      <span className="text-[7px] font-bold uppercase tracking-wider text-[#d43a2a]">
                        DEC
                      </span>
                      <span className="text-[14px] font-bold text-[var(--cf-text)]">
                        8
                      </span>
                    </span>
                  ) : appId === "roadmap" ? (
                    <Map className="size-[19px] text-[#559a12]" strokeWidth={1.9} />
                  ) : appId === "domains" ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={app.icon} alt="" className="size-[21px]" />
                  ) : (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={app.icon}
                      alt=""
                      className={
                        appId === "analytics"
                          ? "size-[28px]"
                          : appId === "home" || appId === "wallet"
                          ? "size-[30px]"
                          : "size-[35px]"
                      }
                    />
                  )}
                </span>

                {/* Unread count pill badge */}
                {badge && (
                  <span
                    aria-hidden="true"
                    className="absolute -top-1 -right-1 flex h-[16px] min-w-[16px] items-center justify-center rounded-full bg-[var(--cf-raised)] px-1 text-[10px] font-bold text-[var(--cf-text)] shadow-[0_1px_3px_rgba(0,0,0,0.18),0_0_0_1px_rgba(0,0,0,0.08)]"
                  >
                    {badge}
                  </span>
                )}
              </button>

              {/* Floating Hover Tooltip */}
              <span
                aria-hidden="true"
                className="pointer-events-none hidden md:block absolute left-[calc(100%+10px)] top-1/2 -translate-y-1/2 z-40 whitespace-nowrap rounded-[6px] bg-[var(--cf-surface)]/95 px-2.5 py-1 text-[11.5px] font-medium text-[var(--cf-text-90)] opacity-0 shadow-[0_2px_8px_rgba(0,0,0,0.14),0_0_0_1px_var(--cf-border)] transition-opacity duration-100 group-hover:opacity-100"
              >
                {app.label}
              </span>
            </div>

            {/* Exact Double-Line Divider Below Home Icon */}
            {appId === "home" && (
              <span
                aria-hidden="true"
                className="hidden md:block my-0.5 h-[2px] w-[26px] border-t border-b border-[var(--cf-border)]"
              />
            )}
          </React.Fragment>
        );
      })}
    </nav>
  );
}
