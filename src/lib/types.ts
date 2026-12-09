export type AppViewId =
  | "home"
  | "inbox"
  | "messages"
  | "tasks"
  | "contacts"
  | "calendar"
  | "roadmap"
  | "domains"
  | "wallet"
  | "files"
  | "analytics"
  | "social"
  | "ads";

export interface AppDefinition {
  id: AppViewId;
  segment: string;
  tier: "core" | "optional";
  label: string;
  noun: string;
  blurb?: string;
  icon: string;
}

export const COFOUNDER_APPS: Record<AppViewId, AppDefinition> = {
  home: {
    id: "home",
    segment: "",
    tier: "core",
    label: "Home",
    noun: "home",
    icon: "/app-rail/rail-home.svg",
  },
  inbox: {
    id: "inbox",
    segment: "inbox",
    tier: "core",
    label: "Mail",
    noun: "inbox",
    icon: "/app-rail/rail-mail.svg",
  },
  messages: {
    id: "messages",
    segment: "phone",
    tier: "core",
    label: "Messages",
    noun: "messages",
    icon: "/app-rail/rail-messages.svg",
  },
  tasks: {
    id: "tasks",
    segment: "tasks",
    tier: "core",
    label: "Tasks",
    noun: "tasks",
    icon: "/app-rail/rail-tasks.svg",
  },
  contacts: {
    id: "contacts",
    segment: "crm",
    tier: "core",
    label: "Contacts",
    noun: "contact list",
    icon: "/app-rail/rail-contacts.svg",
  },
  calendar: {
    id: "calendar",
    segment: "calendar",
    tier: "core",
    label: "Calendar",
    noun: "calendar",
    icon: "/app-rail/rail-tasks.svg",
  },
  wallet: {
    id: "wallet",
    segment: "wallet",
    tier: "core",
    label: "Wallet",
    noun: "wallet",
    icon: "/app-rail/rail-wallet.svg",
  },
  files: {
    id: "files",
    segment: "library",
    tier: "core",
    label: "Files",
    noun: "files",
    icon: "/app-rail/rail-files.svg",
  },
  analytics: {
    id: "analytics",
    segment: "analytics",
    tier: "optional",
    label: "Analytics",
    noun: "analytics",
    blurb: "Traffic, ads and search results in one place.",
    icon: "/app-rail/rail-analytics.svg",
  },
  social: {
    id: "social",
    segment: "social",
    tier: "optional",
    label: "Social Media",
    noun: "social accounts",
    blurb: "Your accounts, their followers and posts, and room to connect more.",
    icon: "/app-rail/rail-social.svg",
  },
  ads: {
    id: "ads",
    segment: "ads",
    tier: "optional",
    label: "Ads",
    noun: "ad campaigns",
    blurb: "The campaigns your agent runs, what they cost and what they bring in.",
    icon: "/app-rail/rail-ads.svg",
  },
  roadmap: {
    id: "roadmap",
    segment: "roadmap",
    tier: "optional",
    label: "Roadmap",
    noun: "roadmap",
    blurb: "The milestones between you and launch, and what to do next.",
    icon: "/app-rail/rail-home.svg",
  },
  domains: {
    id: "domains",
    segment: "settings/domains",
    tier: "optional",
    label: "Domains",
    noun: "domains",
    blurb: "Find, buy and set up your company's domains.",
    icon: "/app-rail/rail-domains.svg",
  },
};

export const RAIL_APP_ORDER: AppViewId[] = [
  "home",
  "inbox",
  "messages",
  "tasks",
  "contacts",
  "calendar",
  "wallet",
  "files",
  "analytics",
  "social",
  "ads",
  "roadmap",
  "domains",
];

/**
 * Where an outgoing message stands. The server sets it; the apps only show it.
 * - awaiting_approval: drafted by the agent, sent only if a member approves
 * - sending: handed to the mail provider, no answer yet
 * - sent / delivered / delayed: accepted by the provider / by the recipient's server / retrying
 * - bounced / complained / failed: not delivered, or marked as spam (see statusNote)
 * - simulated: recorded only, because no mail provider is configured
 */
export type MailDeliveryStatus =
  | "awaiting_approval"
  | "sending"
  | "sent"
  | "delivered"
  | "delayed"
  | "bounced"
  | "complained"
  | "failed"
  | "simulated";

export interface MailMessage {
  id: string;
  author: string;
  authorEmail: string;
  time: string;
  body: string;
  outgoing?: boolean;
  status?: MailDeliveryStatus;
  /** Why a message failed or bounced, in the provider's words. */
  statusNote?: string;
}

/** The company's own address for sending and receiving mail. */
export interface CompanyMailbox {
  /** Null until a mail provider is configured on the server. */
  address: string | null;
  /** True when mail really leaves and arrives; false means sends are simulated. */
  connected: boolean;
}

export interface MailThread {
  id: string;
  folder: "Inbox" | "Sent" | "Drafts";
  sender: string;
  senderEmail: string;
  senderBadge?: string;
  subject: string;
  excerpt: string;
  time: string;
  unread: boolean;
  starred?: boolean;
  messages: MailMessage[];
  attachment?: { name: string; kind: string };
}

export interface SmsDmConversation {
  id: string;
  name: string;
  handleOrPhone: string;
  platform: "SMS" | "Instagram" | "TikTok";
  channel: "Texts" | "DMs";
  time: string;
  unread: boolean;
  preview: string;
  messages: { id: string; out: boolean; text: string; time: string }[];
}

export interface CompanyTask {
  id: string;
  title: string;
  status: "Done" | "In progress" | "Open";
  category: "Product" | "Sales" | "Marketing" | "Operations";
  goal: string;
  owner: "Agent task" | "User task" | "Agent requires approval";
  detail: string;
  proof?: string;
  badges?: string[];
  updatedAt: string;
  linkedApp?: AppViewId;
}

export interface CrmRecord {
  id: string;
  name: string;
  category: "People" | "Companies" | "Pipeline";
  roleOrLocation: string;
  email: string;
  phone?: string;
  stage: "New" | "Contacted" | "Replied" | "Qualified" | "Customer";
  valueCents?: number;
  note: string;
  activity: { label: string; time: string }[];
}

export interface CalendarMeeting {
  id: string;
  title: string;
  contactName: string | null;
  startsAt: string; // YYYY-MM-DDTHH:mm
  endsAt: string;
  status: "booked" | "held" | "canceled";
  meetUrl: string | null;
}

export interface RoadmapMilestone {
  key: string;
  stage: "Idea stage" | "Initial stage" | "Identity stage" | "Growth stage";
  title: string;
  roleLabel: "User task" | "Agent task" | "Agent requires approval";
  status: "done" | "active" | "pending";
  app: AppViewId;
  detail: string;
}

export interface ManagedDomain {
  id: string;
  domain: string;
  status: "Live" | "DNS Verifying" | "Available";
  primary: boolean;
  ssl: "Active" | "Pending";
  registrar: string;
  renewsAt: string;
  pricePerYearCents: number;
  records: { type: string; host: string; value: string; status: "Verified" | "Pending" }[];
}

export interface LibraryFile {
  id: string;
  name: string;
  folder: "Company" | "Sales" | "Marketing" | "Engineering";
  kind: "document" | "csv" | "slides" | "video";
  updatedAt: string;
  body?: string;
  csvRows?: string[][];
  slides?: { eyebrow: string; title: string; body: string }[];
}

export interface SocialPost {
  id: string;
  platform: "Instagram" | "TikTok" | "X";
  handle: string;
  status: "Published" | "Scheduled" | "Draft" | "Pending approval";
  date: string;
  time?: string;
  text: string;
  image?: string;
  video?: boolean;
  views?: number;
  engaged?: number;
}

export interface AdCampaign {
  id: string;
  name: string;
  channel: "Instagram" | "Google" | "TikTok";
  status: "Active" | "Paused";
  weeklyBudgetDollars: number;
  spendDollars: number;
  impressions: number;
  clicks: number;
  conversions: number;
  cpaDollars: number;
  dailyConversions: number[];
  adHeadline: string;
  adCopy: string;
}

export interface SaleTransaction {
  id: string;
  customer: string;
  item: string;
  amountCents: number;
  time: string;
  status: "Paid" | "Refunded";
}

export interface AgentToolCall {
  id: string;
  app: AppViewId;
  appLabel: string;
  icon: string;
  title: string;
  subtitle: string;
  badges?: string[];
  detailLines?: string[];
  status: "completed" | "running" | "approval_needed";
}

export type ApprovalKind =
  | "send_email"
  | "publish_social_post"
  | "launch_ad_campaign"
  | "register_domain";

/** A step the agent prepared but will not take until a person approves it. */
export interface ApprovalCard {
  id: string;
  kind: ApprovalKind;
  title: string;
  description: string;
  status: "pending" | "approved" | "dismissed";
  app: AppViewId;
}

export interface ChatTurn {
  id: string;
  role: "user" | "assistant";
  timestamp: string;
  text: string;
  explanation?: string;
  toolCalls?: AgentToolCall[];
  proofSummary?: string;
  approvals?: ApprovalCard[];
}

export interface CompanyWorkspace {
  id: string;
  slug: string;
  name: string;
  domain: string;
  tagline: string;
  founderName: string;
  founderEmail: string;
  goalTitle: string;
  goalCurrent: number;
  goalTarget: number;
  goalUnit: string;
  goalDeadline: string;
  statusSummary: string;
  plan: "Starter" | "Scale";
  creditsCents: number;
  monthlyBudgetCents: number;
  monthlySpend: {
    agentsCents: number;
    toolsCents: number;
    hostingCents: number;
  };
  autoTopUp: {
    enabled: boolean;
    thresholdCents: number;
    amountCents: number;
  };
  metrics: {
    revenue7d: number[]; // 7 days in dollars
    revenuePrev7dTotal: number;
    visitors7d: number[][]; // 7 days x 3 8-hour buckets
    visitorsPrev7dTotal: number;
    units30d: number[]; // 30 days
    unitsPrev30dTotal: number;
    sources: { name: string; visitors: number; color: string }[];
  };
  /** Filled by the server on load; absent in older clients' state. */
  mailbox?: CompanyMailbox;
  mail: MailThread[];
  messages: SmsDmConversation[];
  tasks: CompanyTask[];
  contacts: CrmRecord[];
  meetings: CalendarMeeting[];
  roadmap: RoadmapMilestone[];
  domains: ManagedDomain[];
  files: LibraryFile[];
  socialPosts: SocialPost[];
  ads: AdCampaign[];
  sales: SaleTransaction[];
  chat: ChatTurn[];
}
