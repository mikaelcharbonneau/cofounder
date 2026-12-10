"use client";

import React, { useState } from "react";
import { ChevronDown, Hand, Wrench } from "lucide-react";
import { Badge, EmptyState, Eyebrow, btn } from "../ui";
import { EmptyBox, Section, type DeveloperTool } from "./shared";

/** The compact view: one chip per tool, read tools grey and write tools in the accent. */
function ToolChips({ tools, scope }: { tools: DeveloperTool[]; scope: "read" | "write" }) {
  if (tools.length === 0) {
    return <p className="m-0 text-[12.5px] text-[var(--cf-text-50)]">None.</p>;
  }
  const chip =
    scope === "write"
      ? "bg-[var(--cf-accent-soft)] text-[var(--cf-accent-text)]"
      : "bg-[var(--cf-well)] text-[var(--cf-text-80)]";
  return (
    <ul className="m-0 flex list-none flex-wrap gap-[5px] p-0">
      {tools.map((tool) => (
        <li
          key={tool.name}
          title={[tool.title || tool.name, tool.description].filter(Boolean).join(": ")}
          className={`font-mono-cf inline-flex items-center gap-1 rounded-[6px] px-[7px] py-[3px] text-[11.5px] ${chip}`}
        >
          {tool.name}
          {tool.needsApproval && (
            <>
              <Hand className="size-3 text-[var(--cf-amber)]" aria-hidden="true" />
              <span className="sr-only">(needs your approval)</span>
            </>
          )}
        </li>
      ))}
    </ul>
  );
}

/** The full view: each tool's title, name and what it does. */
function ToolList({ tools }: { tools: DeveloperTool[] }) {
  if (tools.length === 0) {
    return <p className="m-0 py-2 text-[12.5px] text-[var(--cf-text-50)]">None.</p>;
  }
  return (
    <ul className="m-0 list-none divide-y divide-[var(--cf-border-subtle)] p-0">
      {tools.map((tool) => (
        <li key={tool.name} className="py-2.5">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="text-[13px] font-medium text-[var(--cf-text)]">{tool.title || tool.name}</span>
            <code className="font-mono-cf text-[11.5px] text-[var(--cf-text-50)]">{tool.name}</code>
            {tool.needsApproval && (
              <Badge tone="warning">
                <Hand className="size-3" aria-hidden="true" />
                Needs your approval
              </Badge>
            )}
          </div>
          {tool.description && (
            <p
              className="m-0 mt-0.5 line-clamp-2 text-[12.5px] leading-normal text-[var(--cf-text-70)]"
              title={tool.description}
            >
              {tool.description}
            </p>
          )}
        </li>
      ))}
    </ul>
  );
}

export function ToolsSection({ tools }: { tools: DeveloperTool[] | undefined }) {
  const [detailed, setDetailed] = useState(false);
  const list = Array.isArray(tools) ? tools : [];
  const read = list.filter((t) => t.scope !== "write");
  const write = list.filter((t) => t.scope === "write");

  return (
    <Section
      id="tools"
      title="What your agent can do"
      description="The same tools over MCP and the REST API. Read-only keys and connections get the read tools; read-and-write ones get both."
    >
      {list.length === 0 ? (
        <EmptyBox>
          <EmptyState icon={<Wrench className="size-5" />} title="The tool list isn’t available yet">
            Your agent can still ask the MCP server which tools it offers once it’s connected.
          </EmptyState>
        </EmptyBox>
      ) : (
        <div className="flex flex-col gap-3">
          <div id="tools-list" className="flex flex-col gap-3">
            {(
              [
                ["read", "Read", read],
                ["write", "Write", write],
              ] as const
            ).map(([scope, label, group]) => (
              <section key={scope} aria-labelledby={`tools-${scope}`} className="flex flex-col gap-1.5">
                <h3 id={`tools-${scope}`} className="m-0 [font-family:var(--cf-font)]">
                  <Eyebrow>
                    {label} · {group.length}
                  </Eyebrow>
                </h3>
                {detailed ? <ToolList tools={group} /> : <ToolChips tools={group} scope={scope} />}
              </section>
            ))}
          </div>
          <button
            type="button"
            aria-expanded={detailed}
            aria-controls="tools-list"
            onClick={() => setDetailed((v) => !v)}
            className={`${btn.link} self-start`}
          >
            <ChevronDown
              className={`size-3.5 transition-transform ${detailed ? "rotate-180" : ""}`}
              aria-hidden="true"
            />
            {detailed ? "Show names only" : "Show what each tool does"}
          </button>
        </div>
      )}
      <p className="m-0 mt-3.5 flex items-start gap-1.5 border-t border-[var(--cf-border-subtle)] pt-3 text-[12px] leading-normal text-[var(--cf-text-70)]">
        <Hand className="mt-0.5 size-3.5 shrink-0 text-[var(--cf-amber)]" aria-hidden="true" />
        <span>
          The hand marks tools that need your approval. Tools that spend money, publish or send only prepare a draft
          and an approval card. Approvals happen only in the dashboard chat: no key or connected app can approve
          anything.
        </span>
      </p>
    </Section>
  );
}
