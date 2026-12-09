"use client";

import React, { useState } from "react";
import { Globe, Search, CheckCircle2, ShieldCheck, ExternalLink, Plus } from "lucide-react";
import { CompanyWorkspace, ManagedDomain } from "../../../lib/types";
import { useCofounderStore } from "../../../lib/store";
import { toast } from "sonner";

export function DomainsApp({ company }: { company: CompanyWorkspace }) {
  const { updateCompany } = useCofounderStore();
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
    ? [
        { domain: `${cleanBase}.co`, priceCents: 1800 },
        { domain: `${cleanBase}.com`, priceCents: 1200 },
        { domain: `try${cleanBase}.com`, priceCents: 1200 },
      ].filter((s) => !company.domains.some((d) => d.domain === s.domain))
    : [];

  const handleRegister = (domainName: string, priceCents: number) => {
    const newDom: ManagedDomain = {
      id: `dom-${Date.now()}`,
      domain: domainName,
      status: "Live",
      primary: false,
      ssl: "Active",
      registrar: "Cofounder Managed Domains",
      renewsAt: "Dec 8, 2027",
      pricePerYearCents: priceCents,
      records: [
        { type: "A", host: "@", value: "76.76.21.21 (Cofounder Storefront)", status: "Verified" },
        { type: "CNAME", host: "www", value: "cname.cofounder-dns.com", status: "Verified" },
        { type: "MX", host: "@", value: `mx1.cofounder-mail.com (hello@${domainName})`, status: "Verified" },
      ],
    };
    updateCompany(company.id, (c) => ({
      ...c,
      creditsCents: Math.max(0, c.creditsCents - priceCents),
      domains: [...c.domains, newDom],
    }));
    setSelectedId(newDom.id);
    setQuery("");
    toast.success(`Registered & configured ${domainName} with SSL + Mail!`);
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
    <div className="flex h-full flex-col overflow-hidden">
      <header className="flex items-center justify-between border-b border-[var(--cf-border-subtle)] bg-[var(--cf-surface)] px-4 py-2.5 shrink-0">
        <div className="flex items-center gap-2.5">
          <Globe className="size-4.5 text-[#1c6fd9]" />
          <h2 className="text-[14px] font-semibold text-[var(--cf-text)]">Domains</h2>
          <span className="rounded-full bg-[var(--cf-well)] px-2 py-0.5 text-[11px] font-mono-cf text-[var(--cf-text-70)]">
            {company.domains.length} active
          </span>
        </div>
      </header>

      <div className="cf-scroll flex-1 overflow-y-auto p-6">
        <div className="mx-auto max-w-4xl space-y-6">
          {/* Domain Search & Instant Registration */}
          <div className="cf-card rounded-[14px] p-5 space-y-3">
            <h3 className="text-[14px] font-semibold text-[var(--cf-text)]">
              Find and buy a domain for {company.name}
            </h3>
            <p className="text-[12.5px] text-[var(--cf-text-50)]">
              Cofounder automatically sets up DNS, SSL certificates, storefront routing, and SPF/DKIM email authentication.
            </p>
            <div className="relative">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 size-4 text-[var(--cf-text-40)]" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search a new domain (e.g. ridehoverboard)"
                className="h-10 w-full rounded-[10px] border border-[var(--cf-border)] bg-[var(--cf-well)] pl-10 pr-4 text-[13px] text-[var(--cf-text)] focus:outline-none focus:ring-2 focus:ring-[var(--cf-ring)]"
              />
            </div>

            {suggestions.length > 0 && (
              <ul className="divide-y divide-[var(--cf-border-subtle)] rounded-[10px] border border-[var(--cf-border)] bg-[var(--cf-surface)]">
                {suggestions.map((sug) => (
                  <li key={sug.domain} className="flex items-center justify-between px-4 py-2.5">
                    <div className="flex items-center gap-2">
                      <CheckCircle2 className="size-4 text-[#2e9a4a]" />
                      <span className="font-mono-cf text-[13px] font-medium text-[var(--cf-text)]">
                        {sug.domain}
                      </span>
                      <span className="rounded-full bg-[#2e9a4a]/15 px-2 py-0.5 text-[10px] font-semibold text-[#2e9a4a]">
                        Available
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleRegister(sug.domain, sug.priceCents)}
                      className="inline-flex items-center gap-1 rounded-[7px] bg-[#202020] dark:bg-white px-3 py-1 text-[12px] font-medium text-white dark:text-[#202020]"
                    >
                      <Plus className="size-3.5" />
                      <span>Buy ${(sug.priceCents / 100).toFixed(0)}/yr</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {/* Connected Domains Split */}
          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            <div className="space-y-2">
              {company.domains.map((dom) => (
                <button
                  key={dom.id}
                  type="button"
                  onClick={() => setSelectedId(dom.id)}
                  className={`w-full rounded-[12px] border p-3.5 text-left transition-all ${
                    active?.id === dom.id
                      ? "border-[var(--cf-blue)] bg-[var(--cf-raised)] shadow-xs"
                      : "border-[var(--cf-border-subtle)] bg-[var(--cf-raised)] hover:border-[var(--cf-border)]"
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="font-mono-cf text-[13px] font-semibold text-[var(--cf-text)]">
                      {dom.domain}
                    </span>
                    <span className="rounded-full bg-[#2e9a4a]/15 px-2 py-0.5 text-[10px] font-semibold text-[#2e9a4a]">
                      {dom.status}
                    </span>
                  </div>
                  <div className="mt-1 flex items-center gap-2 text-[11px] text-[var(--cf-text-50)]">
                    <span>{dom.primary ? "Primary domain" : "Redirect / Alias"}</span>
                    <span>·</span>
                    <span>SSL {dom.ssl}</span>
                  </div>
                </button>
              ))}
            </div>

            {active && (
              <div className="cf-card md:col-span-2 rounded-[14px] p-5 space-y-4">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <h4 className="font-mono-cf text-[17px] font-semibold text-[var(--cf-text)]">
                        {active.domain}
                      </h4>
                      {active.primary && (
                        <span className="rounded-full bg-[#1c6fd9]/15 px-2 py-0.5 text-[10.5px] font-semibold text-[#1c6fd9]">
                          Primary
                        </span>
                      )}
                    </div>
                    <p className="text-[12px] text-[var(--cf-text-50)]">
                      {active.registrar} · Renews {active.renewsAt}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    {!active.primary && (
                      <button
                        type="button"
                        onClick={() => makePrimary(active)}
                        className="cf-glass-btn rounded-[8px] px-3 py-1 text-[12px] font-medium"
                      >
                        Set Primary
                      </button>
                    )}
                    <a
                      href={`https://${active.domain}`}
                      target="_blank"
                      rel="noreferrer"
                      className="cf-glass-btn inline-flex items-center gap-1 rounded-[8px] px-2.5 py-1 text-[12px] font-medium"
                    >
                      <span>Visit</span>
                      <ExternalLink className="size-3" />
                    </a>
                  </div>
                </div>

                <div className="flex items-center gap-2 rounded-[10px] bg-[#2e9a4a]/10 border border-[#2e9a4a]/25 px-3 py-2 text-[12px] text-[#2e9a4a]">
                  <ShieldCheck className="size-4 shrink-0" />
                  <span>TLS 1.3 Certificate & SPF/DKIM/DMARC records verified automatically.</span>
                </div>

                <div className="overflow-x-auto rounded-[10px] border border-[var(--cf-border-subtle)]">
                  <table className="w-full text-left text-[12px]">
                    <thead className="bg-[var(--cf-well)] text-[10.5px] uppercase tracking-wider text-[var(--cf-text-50)]">
                      <tr>
                        <th className="px-3 py-2">Type</th>
                        <th className="px-3 py-2">Host</th>
                        <th className="px-3 py-2">Value</th>
                        <th className="px-3 py-2">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--cf-border-subtle)] font-mono-cf">
                      {active.records.map((rec, idx) => (
                        <tr key={idx}>
                          <td className="px-3 py-2 font-semibold text-[var(--cf-text)]">{rec.type}</td>
                          <td className="px-3 py-2 text-[var(--cf-text-70)]">{rec.host}</td>
                          <td className="px-3 py-2 text-[var(--cf-text-70)] truncate max-w-[220px]">
                            {rec.value}
                          </td>
                          <td className="px-3 py-2 text-[#2e9a4a]">{rec.status}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
