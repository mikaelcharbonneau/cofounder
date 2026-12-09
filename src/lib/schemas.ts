/**
 * Runtime validation for workspace data that crosses the network.
 *
 * The browser sends edits as a patch (see sync.ts); the server parses every
 * item with these schemas before it touches the database, so a crafted request
 * can only write well-formed records into a company its sender belongs to.
 */
import { z } from "zod";
import type {
  AppViewId,
  CompanyWorkspace,
  MailThread,
  SmsDmConversation,
  CompanyTask,
  CrmRecord,
  CalendarMeeting,
  RoadmapMilestone,
  ManagedDomain,
  LibraryFile,
  SocialPost,
  AdCampaign,
  SaleTransaction,
} from "./types";

const id = z.string().min(1).max(200);
const short = z.string().max(500);
const medium = z.string().max(5_000);
const long = z.string().max(200_000);
const label = z.string().max(120);
const count = z.number().finite().min(0).max(1e12);
/** Values stored in Postgres `integer` columns. */
const INT32_MAX = 2_147_483_647;
const intCount = z.number().int().min(0).max(INT32_MAX);

export const APP_VIEW_IDS = [
  "home",
  "inbox",
  "messages",
  "tasks",
  "contacts",
  "calendar",
  "roadmap",
  "domains",
  "wallet",
  "files",
  "analytics",
  "social",
  "ads",
] as const satisfies readonly AppViewId[];

export const appViewId = z.enum(APP_VIEW_IDS);

export const mailThreadSchema = z.object({
  id,
  folder: z.enum(["Inbox", "Sent", "Drafts"]),
  sender: short,
  senderEmail: short,
  senderBadge: short.optional(),
  subject: short,
  excerpt: medium,
  time: label,
  unread: z.boolean(),
  starred: z.boolean().optional(),
  messages: z
    .array(
      z.object({
        id,
        author: short,
        authorEmail: short,
        time: label,
        body: long,
        outgoing: z.boolean().optional(),
        status: z
          .enum(["awaiting_approval", "sending", "sent", "delivered", "delayed", "bounced", "complained", "failed", "simulated"])
          .optional(),
        statusNote: short.optional(),
      })
    )
    .max(500),
  attachment: z.object({ name: short, kind: label }).optional(),
}) satisfies z.ZodType<MailThread>;

export const conversationSchema = z.object({
  id,
  name: short,
  handleOrPhone: short,
  platform: z.enum(["SMS", "Instagram", "TikTok"]),
  channel: z.enum(["Texts", "DMs"]),
  time: label,
  unread: z.boolean(),
  preview: medium,
  messages: z
    .array(z.object({ id, out: z.boolean(), text: medium, time: label }))
    .max(1000),
}) satisfies z.ZodType<SmsDmConversation>;

export const taskSchema = z.object({
  id,
  title: short,
  status: z.enum(["Done", "In progress", "Open"]),
  category: z.enum(["Product", "Sales", "Marketing", "Operations"]),
  goal: short,
  owner: z.enum(["Agent task", "User task", "Agent requires approval"]),
  detail: medium,
  proof: medium.optional(),
  badges: z.array(label).max(20).optional(),
  updatedAt: label,
  linkedApp: appViewId.optional(),
}) satisfies z.ZodType<CompanyTask>;

export const contactSchema = z.object({
  id,
  name: short,
  category: z.enum(["People", "Companies", "Pipeline"]),
  roleOrLocation: short,
  email: short,
  phone: short.optional(),
  stage: z.enum(["New", "Contacted", "Replied", "Qualified", "Customer"]),
  valueCents: intCount.optional(),
  note: medium,
  activity: z.array(z.object({ label: short, time: label })).max(500),
}) satisfies z.ZodType<CrmRecord>;

const localDateTime = z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/);

export const meetingSchema = z.object({
  id,
  title: short,
  contactName: short.nullable(),
  startsAt: localDateTime,
  endsAt: localDateTime,
  status: z.enum(["booked", "held", "canceled"]),
  meetUrl: short.nullable(),
}) satisfies z.ZodType<CalendarMeeting>;

export const milestoneSchema = z.object({
  key: id,
  stage: z.enum(["Idea stage", "Initial stage", "Identity stage", "Growth stage"]),
  title: short,
  roleLabel: z.enum(["User task", "Agent task", "Agent requires approval"]),
  status: z.enum(["done", "active", "pending"]),
  app: appViewId,
  detail: medium,
}) satisfies z.ZodType<RoadmapMilestone>;

export const domainSchema = z.object({
  id,
  domain: z.string().min(1).max(253),
  status: z.enum(["Live", "DNS Verifying", "Available"]),
  primary: z.boolean(),
  ssl: z.enum(["Active", "Pending"]),
  registrar: short,
  renewsAt: label,
  pricePerYearCents: z.number().int().min(0).max(1e9),
  records: z
    .array(
      z.object({
        type: label,
        host: short,
        value: short,
        status: z.enum(["Verified", "Pending"]),
      })
    )
    .max(200),
}) satisfies z.ZodType<ManagedDomain>;

export const fileSchema = z.object({
  id,
  name: short,
  folder: z.enum(["Company", "Sales", "Marketing", "Engineering"]),
  kind: z.enum(["document", "csv", "slides", "video"]),
  updatedAt: label,
  body: long.optional(),
  csvRows: z.array(z.array(medium).max(100)).max(5_000).optional(),
  slides: z.array(z.object({ eyebrow: short, title: short, body: medium })).max(200).optional(),
}) satisfies z.ZodType<LibraryFile>;

export const socialPostSchema = z.object({
  id,
  platform: z.enum(["Instagram", "TikTok", "X"]),
  handle: short,
  status: z.enum(["Published", "Scheduled", "Draft", "Pending approval"]),
  date: label,
  time: label.optional(),
  text: medium,
  image: short.optional(),
  video: z.boolean().optional(),
  views: intCount.optional(),
  engaged: intCount.optional(),
}) satisfies z.ZodType<SocialPost>;

export const adCampaignSchema = z.object({
  id,
  name: short,
  channel: z.enum(["Instagram", "Google", "TikTok"]),
  status: z.enum(["Active", "Paused"]),
  weeklyBudgetDollars: count,
  spendDollars: count,
  // Rounded on save; stored as integers.
  impressions: z.number().finite().min(0).max(INT32_MAX),
  clicks: z.number().finite().min(0).max(INT32_MAX),
  conversions: z.number().finite().min(0).max(INT32_MAX),
  cpaDollars: count,
  dailyConversions: z.array(count).max(366),
  adHeadline: short,
  adCopy: medium,
}) satisfies z.ZodType<AdCampaign>;

export const saleSchema = z.object({
  id,
  customer: short,
  item: short,
  amountCents: z.number().int().min(-INT32_MAX).max(INT32_MAX),
  time: label,
  status: z.enum(["Paid", "Refunded"]),
}) satisfies z.ZodType<SaleTransaction>;

/** Collections a member may edit directly from the apps. Chat is written only by the agent. */
export const COLLECTION_SCHEMAS = {
  mail: mailThreadSchema,
  messages: conversationSchema,
  tasks: taskSchema,
  contacts: contactSchema,
  meetings: meetingSchema,
  roadmap: milestoneSchema,
  domains: domainSchema,
  files: fileSchema,
  socialPosts: socialPostSchema,
  ads: adCampaignSchema,
  sales: saleSchema,
} as const;

export type CollectionKey = keyof typeof COLLECTION_SCHEMAS;
export const COLLECTION_KEYS = Object.keys(COLLECTION_SCHEMAS) as CollectionKey[];

/**
 * Company fields a member may change from the apps. Credits and spend are
 * server-owned, and the plan changes only through billing (Wallet).
 */
export const EDITABLE_COMPANY_FIELDS = [
  "name",
  "domain",
  "tagline",
  "founderName",
  "founderEmail",
  "goalTitle",
  "goalCurrent",
  "goalTarget",
  "goalUnit",
  "goalDeadline",
  "statusSummary",
  "monthlyBudgetCents",
  "autoTopUp",
] as const satisfies readonly (keyof CompanyWorkspace)[];

export type EditableCompanyField = (typeof EDITABLE_COMPANY_FIELDS)[number];

export const companyFieldsSchema = z
  .object({
    name: z.string().trim().min(1).max(120),
    domain: z.string().max(253),
    tagline: medium,
    founderName: short,
    founderEmail: short,
    goalTitle: short,
    goalCurrent: count,
    goalTarget: count,
    goalUnit: label,
    goalDeadline: label,
    statusSummary: medium,
    monthlyBudgetCents: z.number().int().min(0).max(100_000_000),
    autoTopUp: z.object({
      enabled: z.boolean(),
      thresholdCents: z.number().int().min(0).max(100_000_000),
      amountCents: z.number().int().min(0).max(100_000_000),
    }),
  })
  .partial()
  .strict();

const collectionPatch = <T extends z.ZodType>(item: T) =>
  z
    .object({
      upsert: z.array(item).max(1_000).default([]),
      remove: z.array(id).max(1_000).default([]),
    })
    .strict();

export const workspacePatchSchema = z
  .object({
    company: companyFieldsSchema.optional(),
    collections: z
      .object({
        mail: collectionPatch(mailThreadSchema),
        messages: collectionPatch(conversationSchema),
        tasks: collectionPatch(taskSchema),
        contacts: collectionPatch(contactSchema),
        meetings: collectionPatch(meetingSchema),
        roadmap: collectionPatch(milestoneSchema),
        domains: collectionPatch(domainSchema),
        files: collectionPatch(fileSchema),
        socialPosts: collectionPatch(socialPostSchema),
        ads: collectionPatch(adCampaignSchema),
        sales: collectionPatch(saleSchema),
      })
      .partial()
      .strict()
      .optional(),
  })
  .strict();

export type WorkspacePatch = z.infer<typeof workspacePatchSchema>;

export const createCompanySchema = z
  .object({
    name: z.string().trim().min(1).max(120),
    tagline: z.string().trim().max(5_000).default(""),
    domain: z
      .string()
      .trim()
      .toLowerCase()
      .max(253)
      .regex(/^$|^[a-z0-9-]+(\.[a-z0-9-]+)+$/, "Enter a domain like example.com")
      .default(""),
    goalTitle: z.string().trim().max(500).default(""),
    goalTarget: z.number().finite().min(0).max(1e9).default(0),
    plan: z.enum(["Starter", "Scale"]).default("Starter"),
  })
  .strict();

export type CreateCompanyInput = z.infer<typeof createCompanySchema>;
