"use client";

import React from "react";
import { Eye, Hand, PenLine, Wrench } from "lucide-react";
import { EmptyState, Pill, Section, type DeveloperTool } from "./shared";

function ToolList({ tools }: { tools: DeveloperTool[] }) {
  if (tools.length === 0) {
    return <p className="px-1 py-2 text-[12px] text-[var(--cf-text-50)]">None.</p>;
  }
  return (
    <ul className="divide-y divide-[var(--cf-border-subtle)]">
      {tools.map((tool) => (
        <li key={tool.name} className="py-2.5">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="text-[13px] font-medium">{tool.title || tool.name}</span>
            <code className="font-mono-cf text-[11px] text-[var(--cf-text-50)]">{tool.name}</code>
            {tool.needsApproval && (
              <Pill tone="amber">
                <Hand className="size-3" aria-hidden="true" />
                Needs your approval
              </Pill>
            )}
          </div>
          {tool.description && (
            <p className="mt-0.5 line-clamp-2 text-[12px] leading-relaxed text-[var(--cf-text-70)]" title={tool.description}>
              {tool.description}
            </p>
          )}
        </li>
      ))}
    </ul>
  );
}

export function ToolsSection({ tools }: { tools: DeveloperTool[] | undefined }) {
  const list = Array.isArray(tools) ? tools : [];
  const read = list.filter((t) => t.scope !== "write");
  const write = list.filter((t) => t.scope === "write");

  return (
    <Section
      id="tools"
      icon={<Wrench className="size-3.5" />}
      title="What your agent can do"
      description="The same tools over MCP and the REST API. Read-only keys and connections get the read tools; read-and-write ones get both."
    >
      {list.length === 0 ? (
        <EmptyState icon={<Wrench className="size-5" />} title="The tool list isn’t available yet">
          Your agent can still ask the MCP server which tools it offers once it’s connected.
        </EmptyState>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div className="rounded-[12px] border border-[var(--cf-border-subtle)] px-4 pt-3 pb-1">
              <h3 className="flex items-center gap-1.5 text-[12px] font-semibold uppercase tracking-wide text-[var(--cf-text-50)]">
                <Eye className="size-3.5" aria-hidden="true" />
                Read · {read.length}
              </h3>
              <ToolList tools={read} />
            </div>
            <div className="rounded-[12px] border border-[var(--cf-border-subtle)] px-4 pt-3 pb-1">
              <h3 className="flex items-center gap-1.5 text-[12px] font-semibold uppercase tracking-wide text-[var(--cf-text-50)]">
                <PenLine className="size-3.5" aria-hidden="true" />
                Write · {write.length}
              </h3>
              <ToolList tools={write} />
            </div>
        </div>
      )}
      <p className="mt-4 flex items-start gap-1.5 text-[12px] leading-relaxed text-[var(--cf-text-70)]">
        <Hand className="mt-0.5 size-3.5 shrink-0 text-[var(--cf-amber)]" aria-hidden="true" />
        <span>
          Tools that spend money, publish or send only prepare a draft and an approval card. Approvals happen only in
          the dashboard chat: no key or connected app can approve anything.
        </span>
      </p>
    </Section>
  );
}
