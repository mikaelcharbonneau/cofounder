"use client";

import React, { useState } from "react";
import { ArrowUpRight, Check, Clock, Globe, Lock, Search, ShieldCheck, Sparkles } from "lucide-react";
import { CompanyWorkspace, ManagedDomain } from "../../../lib/types";
import { useCofounderStore } from "../../../lib/store";
import { toast } from "sonner";
import { AppHeader, AppPage, Badge, Card, CardTitle, btn, table } from "../ui";

const focusRing = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--cf-ring)]";

function formatPrice(cents: number) {
  return cents > 0 ? `$${(cents / 100).toFixed(2)}` : "—";
}

function DomainStatus({ status }: { status: ManagedDomain["status"] }) {
  return (
    <Badge tone={status === "Live" ? "success" : "warning"} dot>
      {status === "Available" ? "Not purchased" : status}
    </Badge>
  );
}

export function DomainsApp({ company }: { company: CompanyWorkspace }) {
  const { updateCompany, sendAgentPrompt, agentWorking } = useCofounderStore();
  const [query, setQuery] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(company.domains[0]?.id ?? null);

  const active = company.domains.find((d) => d.id === selectedId) || company.domains[0] || null;

  const cleanBase = query
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .replace(/\.[a-z]+$/, "")
    .replace(/[^a-z0-9-]/g, "");

  const suggestions = cleanBase
    ? [`${cleanBase}.com`, `${cleanBase}.co`, `try${cleanBase}.com`].filter(
        (domain) => !company.domains.some((d) => d.domain === domain)
      )
    : [];

  // Buying a domain spends money, so it goes through the agent and an approval card.
  // Credits are server-owned and are never changed from here.
  const handleRegister = (domainName: string) => {
    setQuery("");
    toast.info(`Asked the agent to propose ${domainName}. Approve it in chat to register it.`);
    void sendAgentPrompt(company.id, `Propose registering the domain ${domainName} for ${company.name}.`);
  };

  const makePrimary = (dom: ManagedDomain) => {
    updateCompany(company.id, (c) => ({
      ...c,
      domain: dom.domain,
      domains: c.domains.map((d) => ({ ...d, primary: d.id === dom.id })),
    }));
    toast.success(`${dom.domain} is now your primary company domain`);
  };

  return (
    <AppPage>
      <AppHeader title="Domains" subtitle="Your web addresses, their DNS records and when they renew." />

      {/* Domain search: the agent proposes, you approve */}
      <Card aria-label="Register a domain" className="flex flex-col gap-3 px-[18px] py-4">
        <CardTitle>Find and buy a domain for {company.name}</CardTitle>
        <label className="relative flex">
          <span className="sr-only">Search a new domain</span>
          <Search
            aria-hidden="true"
            className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-[var(--cf-text-50)]"
          />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search a new domain (e.g. ridehoverboard)"
            className="cf-input h-10 w-full rounded-[10px] pl-9 pr-3 text-[13.5px]"
          />
        </label>

        {suggestions.length > 0 && (
          <ul
            aria-label="Suggested domains"
            className="m-0 list-none divide-y divide-[var(--cf-border-subtle)] rounded-[10px] border border-[var(--cf-border)] p-0"
          >
            {suggestions.map((domain) => (
              <li key={domain} className="flex items-center justify-between gap-3 px-3.5 py-2.5">
                <span className="flex min-w-0 items-center gap-2">
                  <Globe className="size-4 shrink-0 text-[var(--cf-text-50)]" aria-hidden="true" />
                  <span className="truncate font-mono-cf text-[13px] font-medium text-[var(--cf-text)]">{domain}</span>
                </span>
                <button
                  type="button"
                  disabled={agentWorking}
                  onClick={() => handleRegister(domain)}
                  aria-label={`Ask the agent to register ${domain}`}
                  className={`${btn.primary} shrink-0 whitespace-nowrap`}
                >
                  <Sparkles className="size-4" aria-hidden="true" />
                  <span className="hidden sm:inline">Ask the agent to register</span>
                  <span className="sm:hidden">Request</span>
                </button>
              </li>
            ))}
          </ul>
        )}

        <p className="m-0 flex items-start gap-2 text-[12.5px] leading-[1.5] text-[var(--cf-text-70)]">
          <Lock className="mt-[3px] size-3.5 shrink-0" aria-hidden="true" />
          <span>
            The agent proposes the domain and asks for your approval in the agent panel before buying it. Purchases
            are simulated until a registrar is connected, so nothing is bought or charged yet.
          </span>
        </p>
      </Card>

      {/* Your domains */}
      <Card aria-label="Your domains" className="overflow-hidden">
        <div className="border-b border-[var(--cf-border-subtle)] px-4 py-3">
          <h2 className="m-0 text-[15px] font-semibold text-[var(--cf-text)]">
            Your domains <span className="font-medium text-[var(--cf-text-50)]">{company.domains.length}</span>
          </h2>
        </div>
        <div className="cf-scroll overflow-x-auto">
          <table className={`${table.table} min-w-[600px]`}>
            <thead>
              <tr>
                <th scope="col" className={table.th}>Domain</th>
                <th scope="col" className={table.th}>Status</th>
                <th scope="col" className={table.th}>SSL</th>
                <th scope="col" className={table.th}>Renews</th>
                <th scope="col" className={`${table.th} text-right`}>Price / year</th>
              </tr>
            </thead>
            <tbody>
              {company.domains.length === 0 && (
                <tr className={table.row}>
                  <td colSpan={5} className={`${table.td} text-center text-[var(--cf-text-50)]`}>
                    No domains yet. Search above to propose one.
                  </td>
                </tr>
              )}
              {company.domains.map((dom) => {
                const selected = active?.id === dom.id;
                const cell = `${table.td} ${selected ? "bg-[var(--cf-accent-soft)]" : ""}`;
                return (
                  <tr
                    key={dom.id}
                    onClick={() => setSelectedId(dom.id)}
                    className={`${table.row} cursor-pointer [&:last-child>th]:border-b-0`}
                  >
                    <th
                      scope="row"
                      className={`${cell} font-normal ${selected ? "shadow-[inset_3px_0_0_var(--cf-accent)]" : ""}`}
                    >
                      <button
                        type="button"
                        aria-pressed={selected}
                        onClick={() => setSelectedId(dom.id)}
                        className={`flex flex-col items-start gap-0.5 rounded-[4px] text-left ${focusRing}`}
                      >
                        <span className="break-all font-mono-cf text-[13px] font-medium text-[var(--cf-text)]">
                          {dom.domain}
                        </span>
                        <span className="text-[12px] text-[var(--cf-text-50)]">
                          {dom.primary ? "Primary domain" : "Redirect / Alias"}
                        </span>
                      </button>
                    </th>
                    <td className={cell}>
                      <DomainStatus status={dom.status} />
                    </td>
                    <td className={cell}>{dom.ssl}</td>
                    <td className={`${cell} whitespace-nowrap`}>{dom.renewsAt || "—"}</td>
                    <td className={`${cell} text-right tabular-nums`}>{formatPrice(dom.pricePerYearCents)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>

      {/* Selected domain */}
      {active && (
        <Card aria-label={active.domain} className="flex flex-col gap-3.5 px-[18px] py-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex min-w-0 flex-wrap items-center gap-2.5">
              <h2 className="m-0 break-all font-mono-cf text-[16px] font-medium tracking-normal text-[var(--cf-text)]">
                {active.domain}
              </h2>
              {active.primary && <Badge tone="accent">Primary</Badge>}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {!active.primary && (
                <button type="button" onClick={() => makePrimary(active)} className={btn.secondarySm}>
                  Set primary
                </button>
              )}
              <a
                href={`https://${active.domain}`}
                target="_blank"
                rel="noreferrer"
                className={btn.secondarySm}
              >
                <span>Visit</span>
                <span className="sr-only"> {active.domain} (opens in a new tab)</span>
                <ArrowUpRight className="size-3.5" aria-hidden="true" />
              </a>
            </div>
          </div>

          <dl className="m-0 grid grid-cols-[repeat(auto-fit,minmax(140px,1fr))] gap-3">
            {[
              ["SSL certificate", active.ssl],
              ["Registrar", active.registrar],
              ["Renews", active.renewsAt || "—"],
              ["Price / year", formatPrice(active.pricePerYearCents)],
            ].map(([label, value]) => (
              <div key={label} className="flex min-w-0 flex-col gap-[3px]">
                <dt className="text-[12px] text-[var(--cf-text-50)]">{label}</dt>
                <dd className="m-0 text-[13.5px] font-medium text-[var(--cf-text)]">{value}</dd>
              </div>
            ))}
          </dl>

          {active.status === "Live" ? (
            <p className="m-0 flex items-center gap-2 rounded-[10px] border border-[var(--cf-green)]/25 bg-[var(--cf-green-soft)] px-3 py-2 text-[12.5px] text-[var(--cf-green)]">
              <ShieldCheck className="size-4 shrink-0" aria-hidden="true" />
              <span>SSL {active.ssl.toLowerCase()} · DNS records below.</span>
            </p>
          ) : (
            <p className="m-0 flex items-start gap-2 rounded-[10px] border border-[var(--cf-amber-border)] bg-[var(--cf-amber-soft)] px-3 py-2 text-[12.5px] leading-[1.5] text-[var(--cf-amber-text)]">
              <Lock className="mt-[3px] size-3.5 shrink-0" aria-hidden="true" />
              <span>
                {active.status === "Available"
                  ? "Not purchased. Approve the agent’s request in chat to register it (simulated for now)."
                  : "Purchase recorded (simulated). DNS isn’t set up until a registrar is connected."}
              </span>
            </p>
          )}

          <div className="flex flex-col gap-2">
            <h3 className="m-0 text-[13px] font-semibold text-[var(--cf-text-80)]">DNS records</h3>
            <div className="cf-scroll overflow-x-auto rounded-[10px] border border-[var(--cf-border-subtle)]">
              <table className={`${table.table} min-w-[560px]`}>
                <thead>
                  <tr>
                    <th scope="col" className={table.th}>Type</th>
                    <th scope="col" className={table.th}>Host</th>
                    <th scope="col" className={table.th}>Value</th>
                    <th scope="col" className={table.th}>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {active.records.length === 0 && (
                    <tr className={table.row}>
                      <td colSpan={4} className={`${table.td} text-center text-[var(--cf-text-50)]`}>
                        No DNS records yet.
                      </td>
                    </tr>
                  )}
                  {active.records.map((rec, idx) => (
                    <tr key={idx} className={table.row}>
                      <td className={`${table.td} font-mono-cf text-[12.5px] font-medium text-[var(--cf-text)]`}>
                        {rec.type}
                      </td>
                      <td className={`${table.td} font-mono-cf text-[12.5px]`}>{rec.host}</td>
                      <td className={`${table.td} max-w-[420px] break-all font-mono-cf text-[12.5px]`}>{rec.value}</td>
                      <td className={`${table.td} whitespace-nowrap`}>
                        {rec.status === "Verified" ? (
                          <span className="inline-flex items-center gap-1.5 font-semibold text-[var(--cf-green)]">
                            <Check className="size-3.5" aria-hidden="true" />
                            {rec.status}
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 font-semibold text-[var(--cf-amber-text)]">
                            <Clock className="size-3.5" aria-hidden="true" />
                            {rec.status}
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </Card>
      )}
    </AppPage>
  );
}
