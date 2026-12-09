"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft, Copy, Check, Key, Server } from "lucide-react";
import { useCofounderStore } from "../../../lib/store";
import { toast } from "sonner";

export default function DeveloperPage() {
  const router = useRouter();
  const { hydrated, activeCompany } = useCofounderStore();
  const [apiKey, setApiKey] = useState("cfk_live_98f2a4c71d0e4b918a23f601d9e8b412");
  const [copied, setCopied] = useState<string | null>(null);
  const [tab, setTab] = useState<"claude" | "cursor" | "cli">("claude");

  if (!hydrated) {
    return <main className="min-h-dvh bg-[var(--cf-surface)]" />;
  }

  if (!activeCompany) {
    return (
      <main className="flex min-h-dvh items-center justify-center bg-[var(--cf-surface)] px-4 text-[var(--cf-text)]">
        <div className="cf-card w-full max-w-md rounded-[16px] p-6 text-center">
          <h1 className="text-[17px] font-semibold">No company yet</h1>
          <p className="mt-1 text-[13.5px] text-[var(--cf-text-70)]">
            MCP and API access is set up per company. Start one first.
          </p>
          <button
            type="button"
            onClick={() => router.push("/os/onboarding")}
            className="cf-primary-pill mt-4 inline-flex h-10 items-center rounded-full px-5 text-[13.5px] font-medium text-white"
          >
            Start a company
          </button>
        </div>
      </main>
    );
  }

  const copyText = (id: string, text: string) => {
    navigator.clipboard?.writeText(text);
    setCopied(id);
    toast.success("Copied to clipboard");
    setTimeout(() => setCopied(null), 1800);
  };

  const mcpSnippet = JSON.stringify(
    {
      mcpServers: {
        cofounder: {
          url: "https://api.cofounder.co/mcp",
          headers: {
            Authorization: `Bearer ${apiKey}`,
            "X-Cofounder-Company-Id": activeCompany.id,
          },
        },
      },
    },
    null,
    2
  );

  const cliSnippet = `# Install & authenticate Cofounder CLI
npx @cofounder/cli login --key ${apiKey}
cofounder company use ${activeCompany.id}

# Inspect live company apps via contract operations
cofounder invoke company.workspace.show
cofounder invoke email.threads.show --folder inbox
cofounder invoke crm.contacts.show --tab company
cofounder invoke company.billing.show`;

  return (
    <main className="min-h-dvh bg-[var(--cf-surface)] text-[var(--cf-text)] px-4 py-10">
      <div className="mx-auto max-w-4xl space-y-6">
        <div className="flex items-center justify-between">
          <button
            type="button"
            onClick={() => router.push(`/os/c/${activeCompany.slug}`)}
            className="inline-flex items-center gap-1.5 text-[13px] font-medium text-[var(--cf-text-70)] hover:text-[var(--cf-text)]"
          >
            <ArrowLeft className="size-4" />
            <span>Back to {activeCompany.name} OS</span>
          </button>
          <span className="font-mono-cf rounded-full bg-[var(--cf-well)] px-3 py-1 text-[11.5px] text-[var(--cf-text-70)]">
            Endpoint: https://api.cofounder.co/mcp
          </span>
        </div>

        <p className="rounded-[10px] border border-[#e9a82e]/40 bg-[#fffaf0] px-4 py-2.5 text-[12.5px] text-[#7a5200] dark:bg-[#2a2418] dark:text-[#f2b52b]">
          Preview: the MCP server, API keys and CLI aren’t available yet. Nothing on this page is connected.
        </p>

        <div>
          <h1 className="text-[26px] font-semibold tracking-tight">
            Use Cofounder from any AI agent (MCP & CLI)
          </h1>
          <p className="mt-1 text-[14px] text-[var(--cf-text-70)]">
            Connect Claude Code, Cursor, ChatGPT, or the Cofounder CLI directly to{" "}
            <strong>{activeCompany.name}</strong>
            {activeCompany.domain ? ` (${activeCompany.domain})` : ""}.
          </p>
        </div>

        {/* API Key Management (`cfk_*` prefix discovered in Mod 441567) */}
        <section className="cf-card rounded-[16px] p-5 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Key className="size-4 text-[#b97c00]" />
              <h2 className="text-[14.5px] font-semibold">Company API Key (`cfk_`)</h2>
            </div>
            <button
              type="button"
              onClick={() => {
                const rand = Array.from({ length: 28 }, () =>
                  Math.floor(Math.random() * 16).toString(16)
                ).join("");
                setApiKey(`cfk_live_${rand}`);
                toast.success("Rotated company API key");
              }}
              className="cf-glass-btn rounded-[7px] px-3 py-1 text-[12px] font-medium"
            >
              Rotate Key
            </button>
          </div>
          <div className="flex items-center justify-between gap-2 rounded-[10px] border border-[var(--cf-border)] bg-[var(--cf-well)] px-3.5 py-2.5 font-mono-cf text-[12.5px]">
            <span className="truncate">{apiKey}</span>
            <button
              type="button"
              onClick={() => copyText("key", apiKey)}
              className="cf-glass-btn inline-flex items-center gap-1 rounded-[6px] px-2.5 py-1 text-[11.5px] shrink-0"
            >
              {copied === "key" ? <Check className="size-3.5 text-[#2e9a4a]" /> : <Copy className="size-3.5" />}
              <span>Copy</span>
            </button>
          </div>
        </section>

        {/* Quickstart Tabs */}
        <section className="cf-card rounded-[16px] overflow-hidden">
          <div className="flex items-center justify-between border-b border-[var(--cf-border-subtle)] bg-[var(--cf-well)] px-4 py-2.5">
            <div className="flex gap-1.5">
              {[
                { id: "claude" as const, label: "Claude / Cursor MCP" },
                { id: "cursor" as const, label: "Contract Operations" },
                { id: "cli" as const, label: "Cofounder CLI" },
              ].map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setTab(t.id)}
                  className={`rounded-[7px] px-3 py-1 text-[12px] font-medium ${
                    tab === t.id
                      ? "bg-[var(--cf-raised)] text-[var(--cf-text)] shadow-2xs"
                      : "text-[var(--cf-text-50)] hover:text-[var(--cf-text)]"
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => copyText("code", tab === "cli" ? cliSnippet : mcpSnippet)}
              className="cf-glass-btn inline-flex items-center gap-1 rounded-[6px] px-2.5 py-1 text-[11.5px]"
            >
              {copied === "code" ? <Check className="size-3.5 text-[#2e9a4a]" /> : <Copy className="size-3.5" />}
              <span>Copy snippet</span>
            </button>
          </div>

          {tab === "claude" && (
            <pre className="font-mono-cf overflow-x-auto bg-[#16161a] p-5 text-[12.5px] leading-relaxed text-[#e6edf3]">
              {mcpSnippet}
            </pre>
          )}

          {tab === "cli" && (
            <pre className="font-mono-cf overflow-x-auto bg-[#16161a] p-5 text-[12.5px] leading-relaxed text-[#e6edf3]">
              {cliSnippet}
            </pre>
          )}

          {tab === "cursor" && (
            <div className="p-5">
              <p className="mb-3 text-[12.5px] text-[var(--cf-text-70)]">
                Shipped Cofounder OS RPC & MCP contract operations available on{" "}
                <code className="font-mono-cf">https://api.cofounder.co/mcp</code>:
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 font-mono-cf text-[12px]">
                {[
                  ["company.workspace.show", "Home overview & live stream"],
                  ["email.threads.show", "Read company mailbox folders"],
                  ["email.drafts.get", "Inspect & send agent email drafts"],
                  ["messages.show", "SMS & social DM conversations"],
                  ["crm.contacts.show", "People, Companies & Sales Pipeline"],
                  ["meetings.show", "Monthly meetings & scheduled posts"],
                  ["roadmap.show", "Company launch stages & milestones"],
                  ["domains.show", "Managed DNS, SSL & domain purchase"],
                  ["company.billing.show", "Wallet credits, top-ups & spend cap"],
                  ["analytics.show", "Traffic, attribution & country breakdown"],
                  ["social.show", "Connected accounts & post metrics"],
                  ["ads.campaigns.show", "Google & social ad spend & CPA"],
                ].map(([op, desc]) => (
                  <div
                    key={op}
                    className="flex items-center justify-between rounded-[8px] border border-[var(--cf-border-subtle)] bg-[var(--cf-well)] px-3 py-2"
                  >
                    <span className="font-semibold text-[var(--cf-blue)]">{op}</span>
                    <span className="font-sans text-[11px] text-[var(--cf-text-50)]">{desc}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>

        {/* Recent MCP Request Log */}
        <section className="cf-card rounded-[16px] p-5 space-y-3">
          <div className="flex items-center gap-2">
            <Server className="size-4 text-[#2e9a4a]" />
            <h2 className="text-[14px] font-semibold">Recent API & MCP Requests</h2>
          </div>
          <div className="divide-y divide-[var(--cf-border-subtle)] font-mono-cf text-[12px]">
            {[
              ["200 OK", "POST /mcp (company.workspace.show)", "38ms", "Just now"],
              ["200 OK", "POST /mcp (email.threads.show?folder=inbox)", "52ms", "2m ago"],
              ["200 OK", "POST /mcp (ads.campaigns.show?period=30d)", "64ms", "14m ago"],
              ["200 OK", "POST /mcp (company.billing.show)", "29ms", "22m ago"],
            ].map(([code, path, lat, when], i) => (
              <div key={i} className="flex items-center justify-between py-2">
                <div className="flex items-center gap-3">
                  <span className="rounded bg-[#2e9a4a]/15 px-1.5 py-0.5 text-[11px] text-[#2e9a4a]">
                    {code}
                  </span>
                  <span>{path}</span>
                </div>
                <div className="flex items-center gap-3 text-[var(--cf-text-50)]">
                  <span>{lat}</span>
                  <span>{when}</span>
                </div>
              </div>
            ))}
          </div>
        </section>
      </div>
    </main>
  );
}
