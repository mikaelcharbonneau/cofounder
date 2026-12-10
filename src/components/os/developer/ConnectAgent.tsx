"use client";

import React, { useRef, useState } from "react";
import { TriangleAlert } from "lucide-react";
import { BRAND } from "../../../lib/brand";
import { Badge } from "../ui";
import { CodeBlock, CopyField, ENV_PREFIX, InlineCode, SERVER_NAME, Section } from "./shared";

type TabId = "claude-code" | "claude-ai" | "chatgpt" | "codex" | "cursor" | "rest";

const TABS: { id: TabId; label: string }[] = [
  { id: "claude-code", label: "Claude Code" },
  { id: "claude-ai", label: "Claude.ai & Desktop" },
  { id: "chatgpt", label: "ChatGPT" },
  { id: "codex", label: "Codex" },
  { id: "cursor", label: "Cursor" },
  { id: "rest", label: "REST API" },
];

const ENV_VAR = `${ENV_PREFIX}_API_KEY`;
/** Cursor leaves variables whose names end in _KEY, _TOKEN or _SECRET unresolved, so its snippet reads another name. */
const CURSOR_ENV_VAR = `${ENV_PREFIX}_AUTH`;

function KeyPill() {
  return <Badge tone="warning">API key</Badge>;
}

function SignInPill() {
  return <Badge tone="accent">Sign in, no key</Badge>;
}

function Option({ title, badge, children }: { title: string; badge: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="m-0 text-[13.5px] font-semibold text-[var(--cf-text)]">{title}</h3>
        {badge}
      </div>
      {children}
    </div>
  );
}

function Note({ children }: { children: React.ReactNode }) {
  return <p className="m-0 text-[12.5px] leading-normal text-[var(--cf-text-70)]">{children}</p>;
}

function Steps({ children }: { children: React.ReactNode }) {
  return (
    <ol className="m-0 list-decimal space-y-2.5 pl-5 text-[12.5px] leading-normal text-[var(--cf-text-80)] marker:font-semibold marker:text-[var(--cf-text-50)] [&_strong]:font-semibold [&_strong]:text-[var(--cf-text)]">
      {children}
    </ol>
  );
}

export function ConnectAgent({
  companyName,
  endpoints,
  rateLimitPerMinute,
  newKey,
  fillKey,
  onFillKeyChange,
}: {
  companyName: string;
  endpoints: { mcp: string; rest: string };
  rateLimitPerMinute: number;
  /** The key made in this visit, if any: its secret can go into the snippets. */
  newKey: { name: string; secret: string; canWrite: boolean } | null;
  fillKey: boolean;
  onFillKeyChange: (fill: boolean) => void;
}) {
  const [tab, setTab] = useState<TabId>("claude-code");
  const tabRefs = useRef<Partial<Record<TabId, HTMLButtonElement | null>>>({});

  const { mcp, rest } = endpoints;
  const secret = fillKey && newKey ? newKey.secret : null;
  const shellKey = secret ?? `$${ENV_VAR}`;
  const exportLine = `export ${ENV_VAR}="${secret ?? "cfk_…"}"`;

  const claudeCodeKey = `claude mcp add --transport http ${SERVER_NAME} ${mcp} \\\n  --header "Authorization: Bearer ${shellKey}"`;
  const claudeCodeOauth = `claude mcp add --transport http ${SERVER_NAME} ${mcp}`;
  const codexToml = `[mcp_servers.${SERVER_NAME}]\nurl = "${mcp}"\nbearer_token_env_var = "${ENV_VAR}"`;
  const codexOauth = `codex mcp add ${SERVER_NAME} --url ${mcp}\ncodex mcp login ${SERVER_NAME}`;
  const cursorJson = JSON.stringify(
    {
      mcpServers: {
        [SERVER_NAME]: {
          url: mcp,
          headers: { Authorization: `Bearer ${secret ?? `\${env:${CURSOR_ENV_VAR}}`}` },
        },
      },
    },
    null,
    2
  );
  const cursorOauthJson = JSON.stringify({ mcpServers: { [SERVER_NAME]: { url: mcp } } }, null, 2);
  const cursorExportLine = `export ${CURSOR_ENV_VAR}="cfk_…"`;
  const curlCompany = `curl ${rest}/company \\\n  -H "Authorization: Bearer ${shellKey}"`;
  const taskBody = JSON.stringify(
    {
      title: "Write the launch email",
      category: "Marketing",
      status: "Open",
      owner: "Agent task",
      detail: "Draft it in Files",
    },
    null,
    2
  )
    .split("\n")
    .join("\n  ");
  const curlCreateTask = `curl -X POST ${rest}/tools/create_task \\\n  -H "Authorization: Bearer ${shellKey}" \\\n  -H "Content-Type: application/json" \\\n  -d '${taskBody}'`;

  const keyHint = secret ? (
    <>These commands include your new key “{newKey?.name}”.</>
  ) : (
    <>
      Create a key below and put it in the <InlineCode>{ENV_VAR}</InlineCode> environment variable first.
    </>
  );

  const onTabKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const index = TABS.findIndex((t) => t.id === tab);
    let next: number | null = null;
    if (event.key === "ArrowRight") next = (index + 1) % TABS.length;
    else if (event.key === "ArrowLeft") next = (index - 1 + TABS.length) % TABS.length;
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = TABS.length - 1;
    if (next === null) return;
    event.preventDefault();
    const id = TABS[next].id;
    setTab(id);
    tabRefs.current[id]?.focus();
  };

  return (
    <Section
      id="connect"
      title="Connect your agent"
      description={
        <>
          Pick the app your agent runs in. Claude.ai and ChatGPT sign in to {BRAND.name}, so they need no key. Claude
          Code, Codex, Cursor and scripts can use an API key, and Claude Code, Codex and Cursor can also sign in.
        </>
      }
    >
      <div className="flex flex-col gap-3.5">
        {newKey && (
          <div className="flex flex-col gap-1.5 rounded-[10px] border border-[var(--cf-border-subtle)] bg-[var(--cf-surface-2)] px-3 py-2.5">
            <label className="inline-flex cursor-pointer items-start gap-2 text-[12.5px] font-medium text-[var(--cf-text)]">
              <input
                type="checkbox"
                checked={fillKey}
                onChange={(e) => onFillKeyChange(e.target.checked)}
                className="mt-px size-[15px] shrink-0 accent-[var(--cf-accent)]"
              />
              Fill my new key “{newKey.name}” into these snippets
            </label>
            {fillKey && (
              <p className="m-0 flex items-start gap-1.5 text-[12px] leading-normal text-[var(--cf-amber-text)]">
                <TriangleAlert className="mt-px size-3.5 shrink-0" aria-hidden="true" />
                The snippets now contain your secret. Don’t paste them anywhere public.
              </p>
            )}
          </div>
        )}

        <div
          role="tablist"
          aria-label="Agent apps"
          onKeyDown={onTabKeyDown}
          className="cf-scroll flex gap-0.5 overflow-x-auto rounded-[10px] bg-[var(--cf-well)] p-[3px]"
        >
          {TABS.map((t) => {
            const selected = t.id === tab;
            return (
              <button
                key={t.id}
                ref={(el) => {
                  tabRefs.current[t.id] = el;
                }}
                id={`connect-tab-${t.id}`}
                type="button"
                role="tab"
                aria-selected={selected}
                aria-controls={`connect-panel-${t.id}`}
                tabIndex={selected ? 0 : -1}
                onClick={() => setTab(t.id)}
                className={`h-8 shrink-0 whitespace-nowrap rounded-[7px] px-3 text-[12.5px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--cf-ring)] ${
                  selected
                    ? "bg-[var(--cf-raised)] font-semibold text-[var(--cf-text)] shadow-[var(--cf-shadow-raised)]"
                    : "font-medium text-[var(--cf-text-70)] hover:text-[var(--cf-text)]"
                }`}
              >
                {t.label}
              </button>
            );
          })}
        </div>

        <div
          id={`connect-panel-${tab}`}
          role="tabpanel"
          aria-labelledby={`connect-tab-${tab}`}
          tabIndex={0}
          className="flex flex-col gap-3.5 rounded-[6px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--cf-ring)] focus-visible:ring-offset-4 focus-visible:ring-offset-[var(--cf-raised)]"
        >
          {tab === "claude-code" && (
            <>
              <Option title="With an API key" badge={<KeyPill />}>
                <Note>{keyHint} Then run this in your terminal:</Note>
                <CodeBlock caption="Terminal" code={claudeCodeKey} what="the Claude Code command" />
              </Option>
              <Option title="Or sign in instead" badge={<SignInPill />}>
                <CodeBlock caption="Terminal" code={claudeCodeOauth} what="the Claude Code command" />
                <Note>
                  Then run <InlineCode>/mcp</InlineCode> in Claude Code, choose{" "}
                  <strong className="font-semibold text-[var(--cf-text)]">{SERVER_NAME}</strong> and sign in. In the
                  browser, pick {companyName} and the access to give.
                </Note>
              </Option>
            </>
          )}

          {tab === "claude-ai" && (
            <Option title="Add a custom connector" badge={<SignInPill />}>
              <Steps>
                <li>
                  On claude.ai or in Claude Desktop, open <strong>Settings › Connectors</strong> and choose{" "}
                  <strong>Add custom connector</strong>.
                </li>
                <li>
                  <span>
                    Name it <strong>{BRAND.name}</strong> and paste this URL:
                  </span>
                  <div className="mt-1.5 max-w-xl">
                    <CopyField value={mcp} what="the MCP server URL" className="bg-[var(--cf-surface-2)]" />
                  </div>
                </li>
                <li>
                  Choose <strong>Connect</strong>, sign in to {BRAND.name}, then pick {companyName} and the access to
                  give: read only, or read and write.
                </li>
              </Steps>
              <Note>No key needed. Once you’re signed in, Claude shows up under Connected apps.</Note>
            </Option>
          )}

          {tab === "chatgpt" && (
            <Option title="Add a custom MCP server" badge={<SignInPill />}>
              <Steps>
                <li>
                  In ChatGPT on the web, open <strong>Plugins</strong> (chatgpt.com/plugins), choose the plus button,
                  then <strong>Add custom MCP server</strong>.
                </li>
                <li>
                  <span>
                    Name it <strong>{BRAND.name}</strong>, paste this as the <strong>Server URL</strong> and pick{" "}
                    <strong>OAuth</strong> for authentication:
                  </span>
                  <div className="mt-1.5 max-w-xl">
                    <CopyField value={mcp} what="the MCP server URL" className="bg-[var(--cf-surface-2)]" />
                  </div>
                </li>
                <li>
                  Accept the warning, choose <strong>Create as a plugin</strong>, then install the plugin. Sign in to{" "}
                  {BRAND.name} when asked, and pick {companyName} and the access to give.
                </li>
                <li>
                  In a chat, type <InlineCode>@</InlineCode> and choose {BRAND.name}.
                </li>
              </Steps>
              <Note>No key needed. ChatGPT shows up under Connected apps once you’re signed in.</Note>
            </Option>
          )}

          {tab === "codex" && (
            <>
              <Option title="With an API key" badge={<KeyPill />}>
                <Note>Add this to your Codex config:</Note>
                <CodeBlock caption="~/.codex/config.toml" code={codexToml} what="the Codex config" />
                <Note>and set the key in the shell Codex starts from:</Note>
                <CodeBlock caption="Terminal" code={exportLine} what="the export command" />
              </Option>
              <Option title="Or sign in instead" badge={<SignInPill />}>
                <CodeBlock caption="Terminal" code={codexOauth} what="the Codex commands" />
                <Note>The second command opens your browser to sign in and pick {companyName}.</Note>
              </Option>
            </>
          )}

          {tab === "cursor" && (
            <>
              <Option title="Sign in" badge={<SignInPill />}>
                <Note>
                  Add this to <InlineCode>~/.cursor/mcp.json</InlineCode> (or <InlineCode>.cursor/mcp.json</InlineCode>{" "}
                  in a project). Cursor then offers to sign in to {BRAND.name}, where you pick {companyName} and the
                  access to give.
                </Note>
                <CodeBlock caption="~/.cursor/mcp.json" code={cursorOauthJson} what="the Cursor config" />
              </Option>
              <Option title="Or with an API key" badge={<KeyPill />}>
                <Note>
                  {secret ? (
                    <>This version includes your new key “{newKey?.name}”.</>
                  ) : (
                    <>
                      Create a key below and put it in the <InlineCode>{CURSOR_ENV_VAR}</InlineCode> environment
                      variable. Cursor skips variables whose names end in <InlineCode>_KEY</InlineCode>,{" "}
                      <InlineCode>_TOKEN</InlineCode> or <InlineCode>_SECRET</InlineCode>, which is why this one has a
                      different name.
                    </>
                  )}
                </Note>
                <CodeBlock caption="~/.cursor/mcp.json" code={cursorJson} what="the Cursor config" />
                {!secret && <CodeBlock caption="Terminal" code={cursorExportLine} what="the export command" />}
              </Option>
            </>
          )}

          {tab === "rest" && (
            <>
              <Option title="Call it from any script" badge={<KeyPill />}>
                <Note>
                  Every request needs <InlineCode>Authorization: Bearer &lt;API key&gt;</InlineCode>. {keyHint}
                </Note>
                <div className="max-w-xl">
                  <CopyField value={rest} what="the REST base URL" label="Base" className="bg-[var(--cf-surface-2)]" />
                </div>
                <CodeBlock caption="Read the company" code={curlCompany} what="the curl command" />
                <CodeBlock caption="Create a task" code={curlCreateTask} what="the curl command" />
                {newKey && !newKey.canWrite && secret && (
                  <p className="m-0 flex items-start gap-1.5 text-[12px] leading-normal text-[var(--cf-amber-text)]">
                    <TriangleAlert className="mt-px size-3.5 shrink-0" aria-hidden="true" />
                    Your new key is read only, so creating a task with it will be refused.
                  </p>
                )}
              </Option>
              <div className="rounded-[10px] border border-[var(--cf-border-subtle)] bg-[var(--cf-surface-2)] p-3.5">
                <h3 className="m-0 text-[12px] font-semibold uppercase tracking-[0.04em] text-[var(--cf-text-50)]">
                  Endpoints
                </h3>
                <ul className="m-0 mt-2 list-none space-y-1.5 p-0 text-[12.5px]">
                  {[
                    ["GET", "/company", "The company overview"],
                    ["GET", "/tasks", "Tasks; also /contacts, /files, /mail, /meetings and the other apps"],
                    ["GET", "/tasks/{id}", "One record in full"],
                    ["GET", "/approvals", "Steps waiting for your approval"],
                    ["GET", "/tools", "Every tool, with its JSON Schema"],
                    ["POST", "/tools/{name}", "Run one of the tools your agent can use, with its input as the JSON body"],
                  ].map(([method, path, what]) => (
                    <li key={path} className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                      <span
                        className={`font-mono-cf w-10 shrink-0 text-[11.5px] font-semibold ${
                          method === "GET" ? "text-[var(--cf-green)]" : "text-[var(--cf-accent-text)]"
                        }`}
                      >
                        {method}
                      </span>
                      <code className="font-mono-cf text-[12px] text-[var(--cf-text)]">{path}</code>
                      <span className="text-[var(--cf-text-50)]">{what}</span>
                    </li>
                  ))}
                </ul>
                <p className="m-0 mt-3 text-[12px] leading-normal text-[var(--cf-text-50)]">
                  Errors come back as <InlineCode>{`{ "error", "code" }`}</InlineCode> with an HTTP status.
                </p>
              </div>
            </>
          )}
        </div>

        <p className="m-0 border-t border-[var(--cf-border-subtle)] pt-3 text-[12px] text-[var(--cf-text-50)]">
          Up to {rateLimitPerMinute} requests a minute per key.
        </p>
      </div>
    </Section>
  );
}
