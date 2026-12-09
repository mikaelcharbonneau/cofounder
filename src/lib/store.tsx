"use client";

import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { toast } from "sonner";
import type { AppViewId, ChatTurn, CompanyWorkspace } from "./types";
import type { CreateCompanyInput, WorkspacePatch } from "./schemas";
import type { BillingSummary, CheckoutRequest, CheckoutResponse } from "./billing";
import type { PlanName } from "./plans";
import { diffWorkspace } from "./sync";
import { clockLabel, safeTimeZone } from "./time";
import { getBrowserSupabase } from "./supabase/browser";

export interface AuthUser {
  id: string;
  name: string;
  email: string;
  provider: "google" | "apple" | "github" | "email" | "dev";
}

export interface AgentStatus {
  /** False when the server has no way to sign in to Claude (no federation settings or API key). */
  configured: boolean;
  model: string;
}

interface CofounderStoreContextValue {
  /** True once the first load finished, signed in or not. */
  hydrated: boolean;
  loadError: string | null;
  user: AuthUser | null;
  companies: CompanyWorkspace[];
  /** The company being viewed, or null when the user has none yet. */
  activeCompany: CompanyWorkspace | null;
  agent: AgentStatus | null;
  agentWorking: boolean;
  agentActivityText: string;
  reload: () => Promise<void>;
  signOut: () => Promise<void>;
  selectCompany: (slugOrId: string) => CompanyWorkspace | undefined;
  /**
   * Create a company. With Stripe billing the response carries `checkoutUrl`:
   * the plan is paid there before the agent can start.
   */
  createCompany: (input: CreateCompanyInput) => Promise<CreatedCompany>;
  loadDemoCompany: () => Promise<CompanyWorkspace>;
  /** Edit a company locally and save the changed records in the background. */
  updateCompany: (companyId: string, updater: (prev: CompanyWorkspace) => CompanyWorkspace) => void;
  sendAgentPrompt: (companyId: string, prompt: string, onOpenApp?: (app: AppViewId) => void) => Promise<void>;
  resolveApproval: (companyId: string, approvalId: string, approved: boolean) => Promise<void>;
  /** The company's plan, payment status and saved card. */
  loadBilling: (companyId: string) => Promise<BillingSummary>;
  /**
   * Buy a plan or credit. With Stripe the browser is sent to Stripe Checkout
   * (the promise then never settles in practice); simulated billing applies
   * the change at once and returns the new summary.
   */
  startCheckout: (companyId: string, request: CheckoutRequest) => Promise<BillingSummary>;
  /** Switch between Starter and Scale on an active plan. */
  changePlan: (companyId: string, plan: PlanName) => Promise<BillingSummary>;
  /** Open Stripe's billing portal (card, invoices, cancel). */
  openBillingPortal: (companyId: string) => Promise<void>;
  /** Confirm a finished Stripe Checkout so credit shows up without waiting for the webhook. */
  syncCheckout: (
    companyId: string,
    sessionId: string
  ) => Promise<{ company: CompanyWorkspace; billing: BillingSummary }>;
  /** Send an email through the company mailbox. Returns null (after a toast) if it wasn't sent. */
  sendMail: (companyId: string, input: SendMailInput) => Promise<SendMailResult | null>;
  /** Fetch a company again (new mail, delivery updates). Skipped while local edits are still saving. */
  refreshCompany: (companyId: string) => Promise<void>;
}

export type SendMailInput =
  | { mode: "new"; to: string; subject: string; body: string }
  | { mode: "reply"; threadId: string; body: string }
  | { mode: "draft"; threadId: string };

export interface SendMailResult {
  threadId: string;
  /** True when no mail provider is configured: the email was recorded but not delivered. */
  simulated: boolean;
}

export interface CreatedCompany {
  company: CompanyWorkspace;
  /** Stripe Checkout page for the chosen plan, when billing is real. */
  checkoutUrl?: string;
  /** Why the Checkout page couldn't be opened (the company exists; Wallet offers the plan again). */
  checkoutError?: string;
}

const CofounderStoreContext = createContext<CofounderStoreContextValue | null>(null);

const ACTIVE_KEY = "cofounder_active_company";
const NO_LOAD_PATHS = ["/os/login", "/os/auth"];

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code?: string
  ) {
    super(message);
  }
}

async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, {
    ...init,
    headers: { "content-type": "application/json", ...init?.headers },
    cache: "no-store",
  });
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { error?: string; code?: string } | null;
    throw new ApiError(body?.error ?? `Request failed (${response.status}).`, response.status, body?.code);
  }
  return (await response.json()) as T;
}

function timeZone() {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone;
  } catch {
    return undefined;
  }
}

function errorText(error: unknown) {
  return error instanceof Error ? error.message : "Something went wrong.";
}

export function CofounderProvider({ children }: { children: React.ReactNode }) {
  const pathname = usePathname() ?? "";
  const skipLoad = NO_LOAD_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`));

  const [hydrated, setHydrated] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [user, setUser] = useState<AuthUser | null>(null);
  const [companies, setCompaniesState] = useState<CompanyWorkspace[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [agent, setAgent] = useState<AgentStatus | null>(null);
  const [agentWorking, setAgentWorking] = useState(false);
  const [agentActivityText, setAgentActivityText] = useState("");

  // The latest companies, readable synchronously so edits can be diffed.
  const companiesRef = useRef<CompanyWorkspace[]>([]);
  // One save queue per company, so patches reach the server in order.
  const saveQueues = useRef(new Map<string, { chain: Promise<void>; pending: number }>());

  const setCompanies = useCallback((next: CompanyWorkspace[]) => {
    companiesRef.current = next;
    setCompaniesState(next);
  }, []);

  const rememberActive = useCallback((id: string | null) => {
    setActiveId(id);
    try {
      if (id) localStorage.setItem(ACTIVE_KEY, id);
      else localStorage.removeItem(ACTIVE_KEY);
    } catch {
      // Private mode: the choice just isn't remembered.
    }
  }, []);

  const reload = useCallback(async () => {
    try {
      const data = await api<{ user: AuthUser; companies: CompanyWorkspace[]; agent: AgentStatus }>(
        "/api/workspace"
      );
      setUser(data.user);
      setAgent(data.agent);
      setCompanies(data.companies);
      setLoadError(null);
      setActiveId((current) => {
        let saved: string | null = null;
        try {
          saved = localStorage.getItem(ACTIVE_KEY);
        } catch {
          // ignore
        }
        const pick = [current, saved].find((id) => id && data.companies.some((c) => c.id === id));
        return pick ?? data.companies[0]?.id ?? null;
      });
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        setUser(null);
        setCompanies([]);
      } else {
        setLoadError(errorText(error));
      }
    } finally {
      setHydrated(true);
    }
  }, [setCompanies]);

  useEffect(() => {
    if (skipLoad || hydrated) return;
    // reload() only sets state after its fetch resolves, so this doesn't render synchronously.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void reload();
  }, [skipLoad, hydrated, reload]);

  /** Put a server copy of a company into state, keeping local edits that are still saving. */
  const replaceCompany = useCallback(
    (fresh: CompanyWorkspace) => {
      const list = companiesRef.current;
      const exists = list.some((c) => c.id === fresh.id);
      setCompanies(exists ? list.map((c) => (c.id === fresh.id ? fresh : c)) : [fresh, ...list]);
      const queue = saveQueues.current.get(fresh.id);
      if (queue && queue.pending > 0) {
        // A save was still in flight: fetch again once it lands so nothing is lost on screen.
        void queue.chain.then(async () => {
          const { company } = await api<{ company: CompanyWorkspace }>(`/api/companies/${fresh.id}`);
          const current = companiesRef.current;
          setCompanies(current.map((c) => (c.id === company.id ? company : c)));
        });
      }
    },
    [setCompanies]
  );

  const enqueueSave = useCallback(
    (companyId: string, patch: WorkspacePatch) => {
      const queue = saveQueues.current.get(companyId) ?? { chain: Promise.resolve(), pending: 0 };
      queue.pending += 1;
      queue.chain = queue.chain
        .then(() => api(`/api/companies/${companyId}`, { method: "PATCH", body: JSON.stringify(patch) }))
        .then(
          () => undefined,
          async (error) => {
            toast.error(`Couldn't save that change: ${errorText(error)}`);
            try {
              const { company } = await api<{ company: CompanyWorkspace }>(`/api/companies/${companyId}`);
              setCompanies(companiesRef.current.map((c) => (c.id === company.id ? company : c)));
            } catch {
              // Leave the screen as it is; the next reload shows the saved state.
            }
          }
        )
        .finally(() => {
          queue.pending -= 1;
        });
      saveQueues.current.set(companyId, queue);
    },
    [setCompanies]
  );

  const findCompany = useCallback(
    (slugOrId: string) => companiesRef.current.find((c) => c.id === slugOrId || c.slug === slugOrId),
    []
  );

  const selectCompany = useCallback(
    (slugOrId: string) => {
      const match = findCompany(slugOrId);
      if (match) rememberActive(match.id);
      return match;
    },
    [findCompany, rememberActive]
  );

  const updateCompany = useCallback(
    (companyId: string, updater: (prev: CompanyWorkspace) => CompanyWorkspace) => {
      const prev = findCompany(companyId);
      if (!prev) return;
      const next = updater(prev);
      if (next === prev) return;
      setCompanies(companiesRef.current.map((c) => (c.id === prev.id ? next : c)));
      const patch = diffWorkspace(prev, next);
      if (patch) enqueueSave(prev.id, patch);
    },
    [enqueueSave, findCompany, setCompanies]
  );

  const createCompany = useCallback(
    async (input: CreateCompanyInput): Promise<CreatedCompany> => {
      const { company, checkoutUrl, checkoutError } = await api<{
        company: CompanyWorkspace;
        checkoutUrl?: string;
        checkoutError?: string;
      }>(
        "/api/companies",
        {
          method: "POST",
          body: JSON.stringify({ company: input }),
        }
      );
      setCompanies([company, ...companiesRef.current]);
      rememberActive(company.id);
      return { company, ...(checkoutUrl ? { checkoutUrl } : {}), ...(checkoutError ? { checkoutError } : {}) };
    },
    [rememberActive, setCompanies]
  );

  const loadDemoCompany = useCallback(async () => {
    const { company } = await api<{ company: CompanyWorkspace }>("/api/companies", {
      method: "POST",
      body: JSON.stringify({ demo: true }),
    });
    setCompanies([...companiesRef.current, company]);
    rememberActive(company.id);
    return company;
  }, [rememberActive, setCompanies]);

  const sendAgentPrompt = useCallback(
    async (companyId: string, prompt: string, onOpenApp?: (app: AppViewId) => void) => {
      const trimmed = prompt.trim();
      const company = findCompany(companyId);
      if (!trimmed || !company) return;

      // Show the message right away; the server saves it and returns it with the reply.
      const pendingTurn: ChatTurn = {
        id: `pending-${Date.now()}`,
        role: "user",
        timestamp: clockLabel(new Date(), safeTimeZone(timeZone())),
        text: trimmed,
      };
      setCompanies(
        companiesRef.current.map((c) => (c.id === company.id ? { ...c, chat: [...c.chat, pendingTurn] } : c))
      );
      setAgentWorking(true);
      setAgentActivityText("Thinking…");

      const dropPendingTurn = () =>
        setCompanies(
          companiesRef.current.map((c) =>
            c.id === company.id ? { ...c, chat: c.chat.filter((t) => t.id !== pendingTurn.id) } : c
          )
        );

      try {
        const response = await fetch(`/api/companies/${company.id}/agent`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ prompt: trimmed, timeZone: timeZone() }),
        });
        if (!response.ok || !response.body) {
          const body = (await response.json().catch(() => null)) as { error?: string } | null;
          throw new Error(body?.error ?? `The agent couldn't start (${response.status}).`);
        }

        const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
        let buffer = "";
        let finished = false;
        while (!finished) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += value;
          let newline: number;
          while ((newline = buffer.indexOf("\n")) >= 0) {
            const line = buffer.slice(0, newline).trim();
            buffer = buffer.slice(newline + 1);
            if (!line) continue;
            const event = JSON.parse(line) as
              | { type: "activity"; text: string }
              | { type: "done"; company: CompanyWorkspace; openApp: AppViewId | null; error?: string }
              | { type: "error"; message: string };
            if (event.type === "activity") {
              setAgentActivityText(event.text);
            } else if (event.type === "done") {
              finished = true;
              replaceCompany(event.company);
              if (event.error) toast.error(event.error);
              if (event.openApp && onOpenApp) onOpenApp(event.openApp);
            } else if (event.type === "error") {
              throw new Error(event.message);
            }
          }
        }
        if (!finished) {
          // The connection dropped; the run still finishes on the server, so fetch the result.
          const { company: fresh } = await api<{ company: CompanyWorkspace }>(`/api/companies/${company.id}`);
          replaceCompany(fresh);
        }
      } catch (error) {
        dropPendingTurn();
        toast.error(errorText(error));
      } finally {
        setAgentWorking(false);
        setAgentActivityText("");
      }
    },
    [findCompany, replaceCompany, setCompanies]
  );

  const resolveApproval = useCallback(
    async (companyId: string, approvalId: string, approved: boolean) => {
      try {
        const { company } = await api<{ company: CompanyWorkspace }>(
          `/api/companies/${companyId}/approvals/${approvalId}`,
          { method: "POST", body: JSON.stringify({ approve: approved, timeZone: timeZone() }) }
        );
        replaceCompany(company);
      } catch (error) {
        toast.error(errorText(error));
        // An approved email the provider refused is marked failed on the server: show that.
        if (error instanceof ApiError && error.status === 502) {
          await api<{ company: CompanyWorkspace }>(`/api/companies/${companyId}`)
            .then(({ company }) => replaceCompany(company))
            .catch(() => {});
        }
      }
    },
    [replaceCompany]
  );

  const refreshCompany = useCallback(
    async (companyId: string) => {
      const queue = saveQueues.current.get(companyId);
      if (queue && queue.pending > 0) return; // A save is in flight; replaceCompany would refetch anyway.
      try {
        const { company } = await api<{ company: CompanyWorkspace }>(`/api/companies/${companyId}`);
        const again = saveQueues.current.get(companyId);
        // An edit started while we were fetching: keep it on screen and let the next refresh catch up.
        if (again && again.pending > 0) return;
        setCompanies(companiesRef.current.map((c) => (c.id === company.id ? company : c)));
      } catch {
        // Offline or signed out: keep what's on screen.
      }
    },
    [setCompanies]
  );

  const sendMail = useCallback(
    async (companyId: string, input: SendMailInput): Promise<SendMailResult | null> => {
      try {
        // Edits saved locally (such as a just-saved draft) must reach the server before it sends.
        await saveQueues.current.get(companyId)?.chain;
        const { company, threadId, simulated } = await api<{
          company: CompanyWorkspace;
          threadId: string;
          simulated: boolean;
        }>(`/api/companies/${companyId}/mail/send`, {
          method: "POST",
          body: JSON.stringify({ ...input, timeZone: timeZone() }),
        });
        replaceCompany(company);
        return { threadId, simulated };
      } catch (error) {
        toast.error(errorText(error));
        // The provider refused: the server marked the message as failed, so show that.
        if (error instanceof ApiError && error.status === 502) await refreshCompany(companyId);
        return null;
      }
    },
    [refreshCompany, replaceCompany]
  );

  const loadBilling = useCallback(async (companyId: string) => {
    const { billing } = await api<{ billing: BillingSummary }>(`/api/companies/${companyId}/billing`);
    return billing;
  }, []);

  const startCheckout = useCallback(
    async (companyId: string, request: CheckoutRequest) => {
      const response = await api<CheckoutResponse>(`/api/companies/${companyId}/billing/checkout`, {
        method: "POST",
        body: JSON.stringify(request),
      });
      if (response.url) {
        window.location.assign(response.url);
      } else if (response.company) {
        replaceCompany(response.company);
      }
      return response.billing;
    },
    [replaceCompany]
  );

  const changePlan = useCallback(
    async (companyId: string, plan: PlanName) => {
      const { company, billing } = await api<{ company: CompanyWorkspace; billing: BillingSummary }>(
        `/api/companies/${companyId}/billing/plan`,
        { method: "POST", body: JSON.stringify({ plan }) }
      );
      replaceCompany(company);
      return billing;
    },
    [replaceCompany]
  );

  const openBillingPortal = useCallback(async (companyId: string) => {
    const { url } = await api<{ url: string }>(`/api/companies/${companyId}/billing/portal`, { method: "POST" });
    window.location.assign(url);
  }, []);

  const syncCheckout = useCallback(
    async (companyId: string, sessionId: string) => {
      const { company, billing } = await api<{ company: CompanyWorkspace; billing: BillingSummary }>(
        `/api/companies/${companyId}/billing/sync`,
        { method: "POST", body: JSON.stringify({ sessionId }) }
      );
      replaceCompany(company);
      return { company, billing };
    },
    [replaceCompany]
  );

  const signOut = useCallback(async () => {
    await fetch("/api/auth/dev-login", { method: "DELETE" }).catch(() => undefined);
    await getBrowserSupabase()?.auth.signOut();
    setUser(null);
    setCompanies([]);
    rememberActive(null);
  }, [rememberActive, setCompanies]);

  const activeCompany = useMemo(
    () => companies.find((c) => c.id === activeId) ?? companies[0] ?? null,
    [companies, activeId]
  );

  return (
    <CofounderStoreContext.Provider
      value={{
        hydrated: hydrated || skipLoad,
        loadError,
        user,
        companies,
        activeCompany,
        agent,
        agentWorking,
        agentActivityText,
        reload,
        signOut,
        selectCompany,
        createCompany,
        loadDemoCompany,
        updateCompany,
        sendAgentPrompt,
        resolveApproval,
        loadBilling,
        startCheckout,
        changePlan,
        openBillingPortal,
        syncCheckout,
        sendMail,
        refreshCompany,
      }}
    >
      {children}
    </CofounderStoreContext.Provider>
  );
}

export function useCofounderStore() {
  const ctx = useContext(CofounderStoreContext);
  if (!ctx) throw new Error("useCofounderStore must be used inside CofounderProvider");
  return ctx;
}
