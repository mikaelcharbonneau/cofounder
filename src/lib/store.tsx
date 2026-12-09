"use client";

import React, { createContext, useContext, useEffect, useState, useCallback } from "react";
import {
  AppViewId,
  CompanyWorkspace,
  ChatTurn,
  AgentToolCall,
  MailThread,
  CompanyTask,
  CrmRecord,
  SocialPost,
  AdCampaign,
  LibraryFile,
  CalendarMeeting,
  ManagedDomain,
} from "./types";
import { SEED_COMPANIES } from "./seed-data";

export interface AuthUser {
  id: string;
  name: string;
  email: string;
  provider: "google" | "apple" | "github" | "email";
}

interface CofounderStoreContextValue {
  hydrated: boolean;
  user: AuthUser | null;
  companies: CompanyWorkspace[];
  activeCompany: CompanyWorkspace;
  agentWorking: boolean;
  agentActivityText: string;
  signIn: (user: AuthUser) => void;
  signOut: () => void;
  selectCompany: (slugOrId: string) => CompanyWorkspace | undefined;
  createCompany: (input: {
    name: string;
    tagline: string;
    domain: string;
    goalTitle: string;
    goalTarget: number;
    plan: "Starter" | "Scale";
  }) => CompanyWorkspace;
  updateCompany: (companyId: string, updater: (prev: CompanyWorkspace) => CompanyWorkspace) => void;
  sendAgentPrompt: (companyId: string, prompt: string, onOpenApp?: (app: AppViewId) => void) => Promise<void>;
  resolveApproval: (companyId: string, turnId: string, approved: boolean) => void;
  resetDemoData: () => void;
}

const STORAGE_KEY = "cofounder_os_state_v1";
const AUTH_KEY = "cofounder_os_auth_v1";

const CofounderStoreContext = createContext<CofounderStoreContextValue | null>(null);

export function CofounderProvider({ children }: { children: React.ReactNode }) {
  const [hydrated, setHydrated] = useState(false);
  const [user, setUser] = useState<AuthUser | null>(null);
  const [companies, setCompanies] = useState<CompanyWorkspace[]>(SEED_COMPANIES);
  const [activeSlug, setActiveSlug] = useState<string>(SEED_COMPANIES[0].slug);
  const [agentWorking, setAgentWorking] = useState(false);
  const [agentActivityText, setAgentActivityText] = useState("");

  useEffect(() => {
    try {
      const savedCompanies = localStorage.getItem(STORAGE_KEY);
      if (savedCompanies) {
        const parsed = JSON.parse(savedCompanies);
        if (Array.isArray(parsed) && parsed.length > 0) {
          setCompanies(parsed);
        }
      }
      const savedAuth = localStorage.getItem(AUTH_KEY);
      if (savedAuth) {
        setUser(JSON.parse(savedAuth));
      } else {
        // Default signed-in session for seamless workspace exploration while still letting `/os/login` work 1:1
        setUser({
          id: "usr_lyria_01",
          name: "Lyria",
          email: "lyria@hoverboard.co",
          provider: "google",
        });
      }
    } catch {
      // ignore storage errors
    }
    setHydrated(true);
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(companies));
    } catch {
      // ignore
    }
  }, [companies, hydrated]);

  const signIn = useCallback((nextUser: AuthUser) => {
    setUser(nextUser);
    try {
      localStorage.setItem(AUTH_KEY, JSON.stringify(nextUser));
    } catch {
      // ignore
    }
  }, []);

  const signOut = useCallback(() => {
    setUser(null);
    try {
      localStorage.removeItem(AUTH_KEY);
    } catch {
      // ignore
    }
  }, []);

  const selectCompany = useCallback(
    (slugOrId: string) => {
      const match = companies.find((c) => c.slug === slugOrId || c.id === slugOrId);
      if (match) setActiveSlug(match.slug);
      return match;
    },
    [companies]
  );

  const updateCompany = useCallback(
    (companyId: string, updater: (prev: CompanyWorkspace) => CompanyWorkspace) => {
      setCompanies((prev) =>
        prev.map((c) => (c.id === companyId || c.slug === companyId ? updater(c) : c))
      );
    },
    []
  );

  const createCompany = useCallback(
    (input: {
      name: string;
      tagline: string;
      domain: string;
      goalTitle: string;
      goalTarget: number;
      plan: "Starter" | "Scale";
    }): CompanyWorkspace => {
      const slug = input.name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, "") || `company-${Date.now()}`;
      const cleanDomain = input.domain.trim() || `${slug}.co`;
      const id = crypto.randomUUID ? crypto.randomUUID() : `0193a8f0-4b7c-7d1a-9e2b-${Date.now()}`;

      const newCompany: CompanyWorkspace = {
        id,
        slug,
        name: input.name,
        domain: cleanDomain,
        tagline: input.tagline || `Autonomous company workspace for ${input.name}.`,
        founderName: user?.name || "Lyria",
        founderEmail: user?.email || `founder@${cleanDomain}`,
        goalTitle: input.goalTitle || `First ${input.goalTarget} customers`,
        goalCurrent: 1,
        goalTarget: input.goalTarget || 25,
        goalUnit: "customers",
        goalDeadline: "30 days",
        statusSummary: `setting up ${cleanDomain}, storefront, and initial customer outreach.`,
        plan: input.plan,
        creditsCents: input.plan === "Scale" ? 20000 : 2000,
        monthlyBudgetCents: input.plan === "Scale" ? 50000 : 10000,
        monthlySpend: { agentsCents: 120, toolsCents: 50, hostingCents: 100 },
        autoTopUp: { enabled: true, thresholdCents: 1000, amountCents: 2500 },
        metrics: {
          revenue7d: [0, 0, 0, 49, 98, 147, 196],
          revenuePrev7dTotal: 98,
          visitors7d: [
            [20, 40, 30],
            [45, 70, 50],
            [60, 110, 80],
            [90, 140, 110],
            [110, 180, 130],
            [140, 220, 160],
            [190, 260, 210],
          ],
          visitorsPrev7dTotal: 890,
          units30d: Array.from({ length: 30 }, (_, i) => (i > 24 ? i - 24 : 0)),
          unitsPrev30dTotal: 4,
          sources: [
            { name: "Direct & Launch", visitors: 920, color: "#559a12" },
            { name: "Outbound Mail", visitors: 580, color: "#1c6fd9" },
            { name: "Social Launch", visitors: 490, color: "#8657ea" },
          ],
        },
        mail: [
          {
            id: `mail-welcome-${Date.now()}`,
            folder: "Sent",
            sender: `Cofounder (hello@${cleanDomain})`,
            senderEmail: `hello@${cleanDomain}`,
            senderBadge: "Provisioned",
            subject: `Mailbox hello@${cleanDomain} is live`,
            excerpt: "SPF, DKIM, and DMARC records verified. Ready for customer outreach.",
            time: "Just now",
            unread: false,
            messages: [
              {
                id: "wm1",
                author: "Cofounder",
                authorEmail: `hello@${cleanDomain}`,
                time: "Just now",
                outgoing: true,
                body: `Your dedicated company mailbox hello@${cleanDomain} is provisioned and warmed for personal customer outreach.`,
              },
            ],
          },
        ],
        messages: [],
        tasks: [
          {
            id: `task-init-1-${Date.now()}`,
            title: `Write company brief & positioning for ${input.name}`,
            status: "Done",
            category: "Product",
            goal: input.goalTitle,
            owner: "Agent task",
            detail: `Created Company/company-brief.md with target audience and ${input.goalTitle} roadmap.`,
            updatedAt: "Just now",
            linkedApp: "files",
          },
          {
            id: `task-init-2-${Date.now()}`,
            title: `Provision ${cleanDomain} DNS & Stripe checkout`,
            status: "In progress",
            category: "Operations",
            goal: input.goalTitle,
            owner: "Agent task",
            detail: `Configuring SSL and checkout flow on ${cleanDomain}.`,
            updatedAt: "Just now",
            linkedApp: "domains",
          },
        ],
        contacts: [],
        meetings: [],
        roadmap: [
          {
            key: "idea",
            stage: "Idea stage",
            title: "Initial Idea & Goal Defined",
            roleLabel: "User task",
            status: "done",
            app: "files",
            detail: input.tagline,
          },
          {
            key: "domain",
            stage: "Initial stage",
            title: `Connect ${cleanDomain} & Mailbox`,
            roleLabel: "Agent task",
            status: "active",
            app: "domains",
            detail: `Configuring ${cleanDomain} and hello@${cleanDomain}.`,
          },
          {
            key: "outreach",
            stage: "Growth stage",
            title: input.goalTitle,
            roleLabel: "Agent task",
            status: "pending",
            app: "inbox",
            detail: "Build prospect list and start personal outreach.",
          },
        ],
        domains: [
          {
            id: `dom-${Date.now()}`,
            domain: cleanDomain,
            status: "Live",
            primary: true,
            ssl: "Active",
            registrar: "Cofounder Managed Domains",
            renewsAt: "Dec 8, 2027",
            pricePerYearCents: 1800,
            records: [
              { type: "A", host: "@", value: "76.76.21.21", status: "Verified" },
              { type: "MX", host: "@", value: "mx1.cofounder-mail.com", status: "Verified" },
            ],
          },
        ],
        files: [
          {
            id: `file-brief-${Date.now()}`,
            name: "company-brief.md",
            folder: "Company",
            kind: "document",
            updatedAt: "Just now",
            body: `# ${input.name}\n\n${input.tagline}\n\n## Goal\n${input.goalTitle}\n\n## Domain\nhttps://${cleanDomain}`,
          },
        ],
        socialPosts: [],
        ads: [],
        sales: [],
        chat: [
          {
            id: `chat-init-${Date.now()}`,
            role: "assistant",
            timestamp: "Just now",
            text: `Welcome to ${input.name}! I’ve provisioned ${cleanDomain}, saved your company brief in Files, and queued our first tasks toward "${input.goalTitle}". Tell me what you’d like to build, launch, or outreach first.`,
            toolCalls: [
              {
                id: `tc-init-1`,
                app: "files",
                appLabel: "Files",
                icon: "/app-rail/rail-files.svg",
                title: "Saved company-brief.md",
                subtitle: "Company folder initialized",
                status: "completed",
              },
              {
                id: `tc-init-2`,
                app: "domains",
                appLabel: "Domains",
                icon: "/app-rail/rail-domains.svg",
                title: `Provisioned ${cleanDomain}`,
                subtitle: "SSL + hello@ mailbox active",
                status: "completed",
              },
            ],
          },
        ],
      };

      setCompanies((prev) => [newCompany, ...prev]);
      setActiveSlug(newCompany.slug);
      return newCompany;
    },
    [user]
  );

  const resolveApproval = useCallback(
    (companyId: string, turnId: string, approved: boolean) => {
      updateCompany(companyId, (comp) => {
        const updatedChat = comp.chat.map((t) => {
          if (t.id !== turnId || !t.approvalCard) return t;
          return {
            ...t,
            approvalCard: {
              ...t.approvalCard,
              status: approved ? ("approved" as const) : ("dismissed" as const),
            },
          };
        });

        let updatedMail = comp.mail;
        let updatedTasks = comp.tasks;
        if (approved) {
          // Promote draft to Sent if present
          updatedMail = comp.mail.map((m) =>
            m.id === "draft"
              ? {
                  ...m,
                  folder: "Sent" as const,
                  senderBadge: "Sent",
                  time: "Just now",
                }
              : m
          );
          updatedTasks = comp.tasks.map((tk) =>
            tk.owner === "Agent requires approval" && tk.status !== "Done"
              ? { ...tk, status: "Done" as const, updatedAt: "Just now" }
              : tk
          );
        }

        return {
          ...comp,
          chat: updatedChat,
          mail: updatedMail,
          tasks: updatedTasks,
        };
      });
    },
    [updateCompany]
  );

  const sendAgentPrompt = useCallback(
    async (companyId: string, prompt: string, onOpenApp?: (app: AppViewId) => void) => {
      const trimmed = prompt.trim();
      if (!trimmed) return;

      const nowTime = new Date().toLocaleTimeString("en-US", {
        hour: "numeric",
        minute: "2-digit",
      });

      const userTurn: ChatTurn = {
        id: `u-${Date.now()}`,
        role: "user",
        timestamp: nowTime,
        text: trimmed,
      };

      updateCompany(companyId, (c) => ({
        ...c,
        chat: [...c.chat, userTurn],
      }));

      setAgentWorking(true);
      const lower = trimmed.toLowerCase();

      // Determine intent & realistic cross-app orchestration mutations!
      setAgentActivityText("Planning steps across company apps…");
      await new Promise((r) => setTimeout(r, 650));

      const toolCalls: AgentToolCall[] = [];
      let replyText = "";
      let targetApp: AppViewId = "tasks";

      if (lower.includes("email") || lower.includes("mail") || lower.includes("outreach") || lower.includes("shop") || lower.includes("lead")) {
        setAgentActivityText("Drafting & sending outreach in Mail and syncing Contacts…");
        await new Promise((r) => setTimeout(r, 900));
        targetApp = "inbox";

        const newContact: CrmRecord = {
          id: `crm-${Date.now()}`,
          name: "Lower East Skate Supply",
          category: "Companies",
          roleOrLocation: "Lower East Side, NYC",
          email: "buyers@lesskatesupply.co",
          stage: "Contacted",
          valueCents: 130000,
          note: `Added and contacted via Cofounder prompt: "${trimmed}"`,
          activity: [{ label: "Sent personalized outreach email", time: nowTime }],
        };

        const newThread: MailThread = {
          id: `mail-${Date.now()}`,
          folder: "Sent",
          sender: "Lower East Skate Supply",
          senderEmail: "buyers@lesskatesupply.co",
          senderBadge: "Sent",
          subject: `Partnership & Demo Offer — ${trimmed.slice(0, 42)}`,
          excerpt: "Sent personalized introduction, retail margin breakdown, and demo availability.",
          time: nowTime,
          unread: false,
          messages: [
            {
              id: `msg-${Date.now()}`,
              author: "Cofounder",
              authorEmail: "hello@hoverboard.co",
              time: nowTime,
              outgoing: true,
              body: `Hi Lower East Skate Supply team,\n\nFollowing up on ${trimmed}.\n\nWe'd love to drop off two demo units for your riders to test this week and share our 35% retail margin sheet.\n\nBest,\nCofounder on behalf of team`,
            },
          ],
        };

        toolCalls.push(
          {
            id: `tc-c-${Date.now()}`,
            app: "contacts",
            appLabel: "Contacts",
            icon: "/app-rail/rail-contacts.svg",
            title: "Added Lower East Skate Supply",
            subtitle: "Synced contact & $1,300 pipeline opportunity",
            badges: ["Contacted", "LES NYC"],
            status: "completed",
          },
          {
            id: `tc-m-${Date.now()}`,
            app: "inbox",
            appLabel: "Mail",
            icon: "/app-rail/rail-mail.svg",
            title: "Sent personal outreach email",
            subtitle: "buyers@lesskatesupply.co · Sent folder",
            badges: ["Delivered"],
            status: "completed",
          }
        );

        replyText = "I added Lower East Skate Supply to Contacts and sent a personalized outreach email from your company mailbox. I’ll watch for their reply and follow up automatically.";

        updateCompany(companyId, (c) => ({
          ...c,
          contacts: [newContact, ...c.contacts],
          mail: [newThread, ...c.mail],
        }));
      } else if (lower.includes("ad") || lower.includes("budget") || lower.includes("campaign") || lower.includes("cpa")) {
        setAgentActivityText("Updating campaign budget allocation in Ads…");
        await new Promise((r) => setTimeout(r, 850));
        targetApp = "ads";

        const newCampaign: AdCampaign = {
          id: `ad-${Date.now()}`,
          name: trimmed.length < 38 ? trimmed : "Retargeting — High-Intent Visitors",
          channel: lower.includes("google") ? "Google" : "Instagram",
          status: "Active",
          weeklyBudgetDollars: 140,
          spendDollars: 18,
          impressions: 1420,
          clicks: 64,
          conversions: 2,
          cpaDollars: 9,
          dailyConversions: [0, 0, 0, 0, 0, 1, 1],
          adHeadline: "First Batch Ships Dec 2 — Reserve Now",
          adCopy: "Tested by NYC riders. Free 30-day guarantee and instant Stripe Apple Pay checkout.",
        };

        toolCalls.push({
          id: `tc-ad-${Date.now()}`,
          app: "ads",
          appLabel: "Ads",
          icon: "/app-rail/rail-ads.svg",
          title: `Launched "${newCampaign.name}"`,
          subtitle: `$${newCampaign.weeklyBudgetDollars}/wk budget · ${newCampaign.channel}`,
          badges: ["Active", "$9 early CPA"],
          status: "completed",
        });

        replyText = `Launched "${newCampaign.name}" on ${newCampaign.channel} at $${newCampaign.weeklyBudgetDollars}/week with conversion tracking connected to Analytics.`;

        updateCompany(companyId, (c) => ({
          ...c,
          ads: [newCampaign, ...c.ads],
        }));
      } else if (lower.includes("post") || lower.includes("social") || lower.includes("instagram") || lower.includes("tiktok") || lower.includes("tweet") || lower.includes("x ")) {
        setAgentActivityText("Scheduling social media creative & caption…");
        await new Promise((r) => setTimeout(r, 850));
        targetApp = "social";

        const platform: "Instagram" | "TikTok" | "X" = lower.includes("tiktok")
          ? "TikTok"
          : lower.includes("x") || lower.includes("tweet")
          ? "X"
          : "Instagram";

        const newPost: SocialPost = {
          id: `sp-${Date.now()}`,
          platform,
          handle: "@company",
          status: "Scheduled",
          date: "Today",
          time: "6:00 PM",
          text: `${trimmed} — engineered for effortless daily rides. Link in bio to reserve yours.`,
          image: "/demo-apps/ride.webp",
          video: platform !== "X",
        };

        toolCalls.push({
          id: `tc-so-${Date.now()}`,
          app: "social",
          appLabel: "Social",
          icon: "/app-rail/rail-social.svg",
          title: `Scheduled ${platform} post for 6:00 PM`,
          subtitle: newPost.text.slice(0, 56) + "…",
          badges: [platform, "Today 6:00 PM"],
          status: "completed",
        });

        replyText = `I drafted and scheduled the ${platform} post for 6:00 PM peak engagement. You can preview, edit, or publish it immediately in Social Media.`;

        updateCompany(companyId, (c) => ({
          ...c,
          socialPosts: [newPost, ...c.socialPosts],
        }));
      } else if (lower.includes("doc") || lower.includes("file") || lower.includes("brief") || lower.includes("deck") || lower.includes("write")) {
        setAgentActivityText("Writing document into Files library…");
        await new Promise((r) => setTimeout(r, 850));
        targetApp = "files";

        const slugName =
          trimmed
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, "-")
            .slice(0, 26)
            .replace(/^-|-$/g, "") || "strategy-memo";

        const newFile: LibraryFile = {
          id: `fl-${Date.now()}`,
          name: `${slugName}.md`,
          folder: "Company",
          kind: "document",
          updatedAt: `Today, ${nowTime}`,
          body: `# ${trimmed}\n\nPrepared autonomously by Cofounder.\n\n## Key Action Items\n1. Align outreach messaging and storefront copy with current conversion data.\n2. Keep customer acquisition cost below target guardrail.\n3. Track daily conversions in Analytics and Wallet.`,
        };

        toolCalls.push({
          id: `tc-fl-${Date.now()}`,
          app: "files",
          appLabel: "Files",
          icon: "/app-rail/rail-files.svg",
          title: `Created Company/${newFile.name}`,
          subtitle: "Saved markdown brief in Library",
          badges: ["Company", "Markdown"],
          status: "completed",
        });

        replyText = `I wrote \`${newFile.name}\` and saved it under the Company folder in Files.`;

        updateCompany(companyId, (c) => ({
          ...c,
          files: [newFile, ...c.files],
        }));
      } else if (lower.includes("meet") || lower.includes("calendar") || lower.includes("schedule") || lower.includes("call")) {
        setAgentActivityText("Booking meeting slot on Calendar…");
        await new Promise((r) => setTimeout(r, 800));
        targetApp = "calendar";

        const newMtg: CalendarMeeting = {
          id: `mtg-${Date.now()}`,
          title: trimmed.slice(0, 60),
          contactName: "Founder & Customer Sync",
          startsAt: "2026-12-14T15:00:00",
          endsAt: "2026-12-14T15:30:00",
          status: "booked",
          meetUrl: "https://meet.cofounder.co/live-sync",
        };

        toolCalls.push({
          id: `tc-cal-${Date.now()}`,
          app: "calendar",
          appLabel: "Calendar",
          icon: "/app-rail/rail-tasks.svg",
          title: "Scheduled meeting on Calendar",
          subtitle: `${newMtg.title} · Dec 14, 3:00 PM`,
          badges: ["Booked", "Video link ready"],
          status: "completed",
        });

        replyText = `Booked "${newMtg.title}" on your company Calendar with a video link ready.`;

        updateCompany(companyId, (c) => ({
          ...c,
          meetings: [newMtg, ...c.meetings],
        }));
      } else if (lower.includes("domain") || lower.includes("dns")) {
        setAgentActivityText("Checking domain availability & DNS records…");
        await new Promise((r) => setTimeout(r, 800));
        targetApp = "domains";

        const matchDom = trimmed.match(/([a-z0-9-]+\.(?:co|com|io|ai))/i)?.[1]?.toLowerCase() || `get-${activeSlug}.com`;
        const newDom: ManagedDomain = {
          id: `dom-${Date.now()}`,
          domain: matchDom,
          status: "DNS Verifying",
          primary: false,
          ssl: "Pending",
          registrar: "Cofounder Managed Domains",
          renewsAt: "Dec 8, 2027",
          pricePerYearCents: 1400,
          records: [
            { type: "A", host: "@", value: "76.76.21.21", status: "Verified" },
            { type: "CNAME", host: "www", value: "cname.cofounder-dns.com", status: "Pending" },
          ],
        };

        toolCalls.push({
          id: `tc-dom-${Date.now()}`,
          app: "domains",
          appLabel: "Domains",
          icon: "/app-rail/rail-domains.svg",
          title: `Configured ${matchDom}`,
          subtitle: "A & CNAME records provisioned",
          badges: [matchDom, "SSL provisioning"],
          status: "completed",
        });

        replyText = `Added \`${matchDom}\` to Managed Domains and pointed its DNS records to your storefront.`;

        updateCompany(companyId, (c) => ({
          ...c,
          domains: [...c.domains, newDom],
        }));
      } else {
        setAgentActivityText("Creating execution task and updating company goal…");
        await new Promise((r) => setTimeout(r, 850));
        targetApp = "tasks";

        const newTask: CompanyTask = {
          id: `tk-${Date.now()}`,
          title: trimmed.charAt(0).toUpperCase() + trimmed.slice(1),
          status: "In progress",
          category: "Operations",
          goal: companies.find((c) => c.id === companyId || c.slug === companyId)?.goalTitle || "Company goal",
          owner: "Agent task",
          detail: `Autonomous workflow initiated from chat instruction: "${trimmed}"`,
          badges: ["Active run", nowTime],
          updatedAt: `Today, ${nowTime}`,
          linkedApp: "tasks",
        };

        toolCalls.push({
          id: `tc-tk-${Date.now()}`,
          app: "tasks",
          appLabel: "Tasks",
          icon: "/app-rail/rail-tasks.svg",
          title: "Added active task to company goal",
          subtitle: newTask.title,
          badges: ["In progress"],
          status: "completed",
        });

        replyText = `I’m on it — added "${newTask.title}" to Tasks under your active goal and started executing it.`;

        updateCompany(companyId, (c) => ({
          ...c,
          statusSummary: trimmed.toLowerCase().endsWith(".") ? trimmed : `${trimmed}.`,
          tasks: [newTask, ...c.tasks],
        }));
      }

      const assistantTurn: ChatTurn = {
        id: `a-${Date.now()}`,
        role: "assistant",
        timestamp: new Date().toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" }),
        text: replyText,
        toolCalls,
      };

      updateCompany(companyId, (c) => ({
        ...c,
        monthlySpend: {
          ...c.monthlySpend,
          agentsCents: c.monthlySpend.agentsCents + 15,
        },
        creditsCents: Math.max(0, c.creditsCents - 15),
        chat: [...c.chat, assistantTurn],
      }));

      setAgentWorking(false);
      setAgentActivityText("");
      if (onOpenApp) {
        onOpenApp(targetApp);
      }
    },
    [activeSlug, companies, updateCompany]
  );

  const resetDemoData = useCallback(() => {
    setCompanies(SEED_COMPANIES);
    setActiveSlug(SEED_COMPANIES[0].slug);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(SEED_COMPANIES));
    } catch {
      // ignore
    }
  }, []);

  const activeCompany =
    companies.find((c) => c.slug === activeSlug || c.id === activeSlug) || companies[0];

  return (
    <CofounderStoreContext.Provider
      value={{
        hydrated,
        user,
        companies,
        activeCompany,
        agentWorking,
        agentActivityText,
        signIn,
        signOut,
        selectCompany,
        createCompany,
        updateCompany,
        sendAgentPrompt,
        resolveApproval,
        resetDemoData,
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
