/**
 * How each workspace app's records map to their table.
 *
 * Rows are keyed by (company_id, id). `sort_at` orders each list the way its
 * app shows it: newest first for most apps, oldest first for the roadmap and
 * domains, which read as sequences.
 */
import type {
  AdCampaign,
  AppViewId,
  CalendarMeeting,
  CompanyTask,
  CrmRecord,
  LibraryFile,
  MailThread,
  ManagedDomain,
  RoadmapMilestone,
  SaleTransaction,
  SmsDmConversation,
  SocialPost,
} from "../lib/types";
import type { CollectionKey } from "../lib/schemas";

type Row = Record<string, unknown>;

export interface CollectionDef<T> {
  key: CollectionKey;
  table: string;
  order: "newest" | "oldest";
  /** Column values for one item, without company_id and sort_at. */
  toRow: (item: T) => Row;
  fromRow: (row: Row) => T;
}

const num = (v: unknown) => (v === null || v === undefined ? 0 : Number(v));
const optNum = (v: unknown) => (v === null || v === undefined ? undefined : Number(v));
const optStr = (v: unknown) => (v === null || v === undefined ? undefined : String(v));
const str = (v: unknown) => (v === null || v === undefined ? "" : String(v));
/** jsonb values are sent through sql.json() by the writer; null stays null. */
const json = (v: unknown) => (v === undefined ? null : v);

const mail: CollectionDef<MailThread> = {
  key: "mail",
  table: "mail_threads",
  order: "newest",
  toRow: (t) => ({
    id: t.id,
    folder: t.folder,
    sender: t.sender,
    sender_email: t.senderEmail,
    sender_badge: t.senderBadge ?? null,
    subject: t.subject,
    excerpt: t.excerpt,
    time_label: t.time,
    unread: t.unread,
    starred: t.starred ?? false,
    messages: json(t.messages),
    attachment: json(t.attachment),
  }),
  fromRow: (r) => ({
    id: str(r.id),
    folder: r.folder as MailThread["folder"],
    sender: str(r.sender),
    senderEmail: str(r.sender_email),
    senderBadge: optStr(r.sender_badge),
    subject: str(r.subject),
    excerpt: str(r.excerpt),
    time: str(r.time_label),
    unread: Boolean(r.unread),
    starred: Boolean(r.starred),
    messages: (r.messages as MailThread["messages"]) ?? [],
    attachment: (r.attachment as MailThread["attachment"]) ?? undefined,
  }),
};

const messages: CollectionDef<SmsDmConversation> = {
  key: "messages",
  table: "conversations",
  order: "newest",
  toRow: (c) => ({
    id: c.id,
    name: c.name,
    handle_or_phone: c.handleOrPhone,
    platform: c.platform,
    channel: c.channel,
    time_label: c.time,
    unread: c.unread,
    preview: c.preview,
    messages: json(c.messages),
  }),
  fromRow: (r) => ({
    id: str(r.id),
    name: str(r.name),
    handleOrPhone: str(r.handle_or_phone),
    platform: r.platform as SmsDmConversation["platform"],
    channel: r.channel as SmsDmConversation["channel"],
    time: str(r.time_label),
    unread: Boolean(r.unread),
    preview: str(r.preview),
    messages: (r.messages as SmsDmConversation["messages"]) ?? [],
  }),
};

const tasks: CollectionDef<CompanyTask> = {
  key: "tasks",
  table: "tasks",
  order: "newest",
  toRow: (t) => ({
    id: t.id,
    title: t.title,
    status: t.status,
    category: t.category,
    goal: t.goal,
    owner: t.owner,
    detail: t.detail,
    proof: t.proof ?? null,
    badges: json(t.badges),
    updated_label: t.updatedAt,
    linked_app: t.linkedApp ?? null,
  }),
  fromRow: (r) => ({
    id: str(r.id),
    title: str(r.title),
    status: r.status as CompanyTask["status"],
    category: r.category as CompanyTask["category"],
    goal: str(r.goal),
    owner: r.owner as CompanyTask["owner"],
    detail: str(r.detail),
    proof: optStr(r.proof),
    badges: (r.badges as string[] | null) ?? undefined,
    updatedAt: str(r.updated_label),
    linkedApp: (r.linked_app as AppViewId | null) ?? undefined,
  }),
};

const contacts: CollectionDef<CrmRecord> = {
  key: "contacts",
  table: "contacts",
  order: "newest",
  toRow: (c) => ({
    id: c.id,
    name: c.name,
    category: c.category,
    role_or_location: c.roleOrLocation,
    email: c.email,
    phone: c.phone ?? null,
    stage: c.stage,
    value_cents: c.valueCents ?? null,
    note: c.note,
    activity: json(c.activity),
  }),
  fromRow: (r) => ({
    id: str(r.id),
    name: str(r.name),
    category: r.category as CrmRecord["category"],
    roleOrLocation: str(r.role_or_location),
    email: str(r.email),
    phone: optStr(r.phone),
    stage: r.stage as CrmRecord["stage"],
    valueCents: optNum(r.value_cents),
    note: str(r.note),
    activity: (r.activity as CrmRecord["activity"]) ?? [],
  }),
};

const meetings: CollectionDef<CalendarMeeting> = {
  key: "meetings",
  table: "meetings",
  order: "newest",
  toRow: (m) => ({
    id: m.id,
    title: m.title,
    contact_name: m.contactName,
    starts_at: m.startsAt,
    ends_at: m.endsAt,
    status: m.status,
    meet_url: m.meetUrl,
  }),
  fromRow: (r) => ({
    id: str(r.id),
    title: str(r.title),
    contactName: (r.contact_name as string | null) ?? null,
    startsAt: str(r.starts_at),
    endsAt: str(r.ends_at),
    status: r.status as CalendarMeeting["status"],
    meetUrl: (r.meet_url as string | null) ?? null,
  }),
};

const roadmap: CollectionDef<RoadmapMilestone> = {
  key: "roadmap",
  table: "roadmap_milestones",
  order: "oldest",
  toRow: (m) => ({
    id: m.key,
    stage: m.stage,
    title: m.title,
    role_label: m.roleLabel,
    status: m.status,
    app: m.app,
    detail: m.detail,
  }),
  fromRow: (r) => ({
    key: str(r.id),
    stage: r.stage as RoadmapMilestone["stage"],
    title: str(r.title),
    roleLabel: r.role_label as RoadmapMilestone["roleLabel"],
    status: r.status as RoadmapMilestone["status"],
    app: r.app as AppViewId,
    detail: str(r.detail),
  }),
};

const domains: CollectionDef<ManagedDomain> = {
  key: "domains",
  table: "domains",
  order: "oldest",
  toRow: (d) => ({
    id: d.id,
    domain: d.domain,
    status: d.status,
    is_primary: d.primary,
    ssl: d.ssl,
    registrar: d.registrar,
    renews_at: d.renewsAt,
    price_per_year_cents: d.pricePerYearCents,
    records: json(d.records),
  }),
  fromRow: (r) => ({
    id: str(r.id),
    domain: str(r.domain),
    status: r.status as ManagedDomain["status"],
    primary: Boolean(r.is_primary),
    ssl: r.ssl as ManagedDomain["ssl"],
    registrar: str(r.registrar),
    renewsAt: str(r.renews_at),
    pricePerYearCents: num(r.price_per_year_cents),
    records: (r.records as ManagedDomain["records"]) ?? [],
  }),
};

const files: CollectionDef<LibraryFile> = {
  key: "files",
  table: "files",
  order: "newest",
  toRow: (f) => ({
    id: f.id,
    name: f.name,
    folder: f.folder,
    kind: f.kind,
    updated_label: f.updatedAt,
    body: f.body ?? null,
    csv_rows: json(f.csvRows),
    slides: json(f.slides),
  }),
  fromRow: (r) => ({
    id: str(r.id),
    name: str(r.name),
    folder: r.folder as LibraryFile["folder"],
    kind: r.kind as LibraryFile["kind"],
    updatedAt: str(r.updated_label),
    body: optStr(r.body),
    csvRows: (r.csv_rows as string[][] | null) ?? undefined,
    slides: (r.slides as LibraryFile["slides"] | null) ?? undefined,
  }),
};

const socialPosts: CollectionDef<SocialPost> = {
  key: "socialPosts",
  table: "social_posts",
  order: "newest",
  toRow: (p) => ({
    id: p.id,
    platform: p.platform,
    handle: p.handle,
    status: p.status,
    date_label: p.date,
    time_label: p.time ?? null,
    text: p.text,
    image: p.image ?? null,
    video: p.video ?? null,
    views: p.views ?? null,
    engaged: p.engaged ?? null,
  }),
  fromRow: (r) => ({
    id: str(r.id),
    platform: r.platform as SocialPost["platform"],
    handle: str(r.handle),
    status: r.status as SocialPost["status"],
    date: str(r.date_label),
    time: optStr(r.time_label),
    text: str(r.text),
    image: optStr(r.image),
    video: r.video === null || r.video === undefined ? undefined : Boolean(r.video),
    views: optNum(r.views),
    engaged: optNum(r.engaged),
  }),
};

const ads: CollectionDef<AdCampaign> = {
  key: "ads",
  table: "ad_campaigns",
  order: "newest",
  toRow: (a) => ({
    id: a.id,
    name: a.name,
    channel: a.channel,
    status: a.status,
    weekly_budget_dollars: a.weeklyBudgetDollars,
    spend_dollars: a.spendDollars,
    impressions: Math.round(a.impressions),
    clicks: Math.round(a.clicks),
    conversions: Math.round(a.conversions),
    cpa_dollars: a.cpaDollars,
    daily_conversions: json(a.dailyConversions),
    ad_headline: a.adHeadline,
    ad_copy: a.adCopy,
  }),
  fromRow: (r) => ({
    id: str(r.id),
    name: str(r.name),
    channel: r.channel as AdCampaign["channel"],
    status: r.status as AdCampaign["status"],
    weeklyBudgetDollars: num(r.weekly_budget_dollars),
    spendDollars: num(r.spend_dollars),
    impressions: num(r.impressions),
    clicks: num(r.clicks),
    conversions: num(r.conversions),
    cpaDollars: num(r.cpa_dollars),
    dailyConversions: (r.daily_conversions as number[]) ?? [],
    adHeadline: str(r.ad_headline),
    adCopy: str(r.ad_copy),
  }),
};

const sales: CollectionDef<SaleTransaction> = {
  key: "sales",
  table: "sales",
  order: "newest",
  toRow: (s) => ({
    id: s.id,
    customer: s.customer,
    item: s.item,
    amount_cents: s.amountCents,
    time_label: s.time,
    status: s.status,
  }),
  fromRow: (r) => ({
    id: str(r.id),
    customer: str(r.customer),
    item: str(r.item),
    amountCents: num(r.amount_cents),
    time: str(r.time_label),
    status: r.status as SaleTransaction["status"],
  }),
};

export const COLLECTIONS = {
  mail,
  messages,
  tasks,
  contacts,
  meetings,
  roadmap,
  domains,
  files,
  socialPosts,
  ads,
  sales,
// eslint-disable-next-line @typescript-eslint/no-explicit-any
} satisfies Record<CollectionKey, CollectionDef<any>>;

/** Columns holding jsonb, which the writer wraps in sql.json(). */
export const JSON_COLUMNS = new Set([
  "messages",
  "attachment",
  "badges",
  "activity",
  "records",
  "csv_rows",
  "slides",
  "daily_conversions",
  "tool_calls",
  "payload",
  "monthly_spend",
  "auto_top_up",
  "metrics",
]);
