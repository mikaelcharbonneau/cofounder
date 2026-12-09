/** Small helpers for addresses and message text. */

const EMAIL_RE = /^[^\s@<>()",;:]+@[^\s@<>()",;:]+\.[^\s@<>()",;:]+$/;

export function isEmail(value: string) {
  return value.length <= 254 && EMAIL_RE.test(value);
}

/** "Jane Doe <jane@x.com>", "<jane@x.com>" or "jane@x.com" → name and address. */
export function parseAddress(raw: string): { name: string; email: string } {
  const value = raw.trim();
  const angled = value.match(/^(.*?)<\s*([^<>\s]+@[^<>\s]+)\s*>\s*$/);
  if (angled) {
    const name = angled[1].trim().replace(/^"(.*)"$/, "$1").replace(/\\(.)/g, "$1").trim();
    return { name, email: angled[2].toLowerCase() };
  }
  return { name: "", email: value.replace(/^mailto:/i, "").toLowerCase() };
}

/** A From header value with the display name safely quoted. */
export function formatAddress(name: string, email: string) {
  const clean = name.replace(/[\r\n<>"\\]/g, " ").replace(/\s+/g, " ").trim().slice(0, 100);
  return clean ? `"${clean}" <${email}>` : email;
}

/** "acme+r123@mail.x.com" → { base: "acme@mail.x.com", tag: "r123" }. */
export function splitPlusAddress(email: string): { base: string; tag: string | null; local: string; domain: string } {
  const at = email.lastIndexOf("@");
  const local = email.slice(0, at).toLowerCase();
  const domain = email.slice(at + 1).toLowerCase();
  const plus = local.indexOf("+");
  const baseLocal = plus >= 0 ? local.slice(0, plus) : local;
  return { base: `${baseLocal}@${domain}`, tag: plus >= 0 ? local.slice(plus + 1) || null : null, local: baseLocal, domain };
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };

/** Readable plain text from an HTML email body. */
export function htmlToText(html: string) {
  return html
    .replace(/<(head|style|script|title)[^>]*>[\s\S]*?<\/\1>/gi, "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|li|tr|h[1-6]|blockquote|table)>/gi, "\n")
    .replace(/<li[^>]*>/gi, "• ")
    .replace(/<[^>]+>/g, "")
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, code: string) => {
      if (code[0] === "#") {
        const n = code[1].toLowerCase() === "x" ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
        return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : match;
      }
      return ENTITIES[code.toLowerCase()] ?? match;
    })
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/**
 * Drops the quoted history most mail apps add under a reply ("On … wrote:"
 * followed by quoted lines, or an "Original Message" block), so a thread shows
 * each message once. Returns the text unchanged if nothing would be left.
 */
export function stripQuotedReply(text: string) {
  const normalized = text.replace(/\r\n/g, "\n");
  const markers = [
    /\n[ \t]*On [^\n]{1,300}(\n[^\n]{0,200})?wrote:[ \t]*\n/,
    /\n[ \t]*-{2,}[ \t]*Original Message[ \t]*-{2,}/i,
    /\n[ \t]*_{10,}[ \t]*\n[ \t]*From:/,
    /\n[ \t]*From:[^\n]+\n[ \t]*Sent:[^\n]+\n/,
  ];
  let cut = normalized.length;
  for (const re of markers) {
    const match = re.exec(`\n${normalized}`);
    if (match) cut = Math.min(cut, Math.max(0, match.index - 1));
  }
  let kept = normalized.slice(0, cut);
  // A trailing block of "> " lines is quoted history too.
  kept = kept.replace(/(\n>[^\n]*)+\s*$/, "");
  kept = kept.trim();
  return kept || normalized.trim();
}

export function clampText(text: string, max: number) {
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

export function excerptOf(text: string, n = 140) {
  return clampText(text.replace(/\s+/g, " ").trim(), n);
}

/** "Re: Re: Fwd: Hello" → "hello", to match replies to their thread. */
export function normalizeSubject(subject: string) {
  return subject
    .replace(/^(\s*(re|fwd?|aw|sv|tr)\s*(\[\d+\])?\s*:\s*)+/i, "")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

/** Message-ID values from an In-Reply-To or References header. */
export function messageIdsIn(header: string | undefined | null): string[] {
  if (!header) return [];
  return [...header.matchAll(/<[^<>\s]+>/g)].map((m) => m[0]);
}

export function attachmentKind(filename: string, contentType: string) {
  const ext = filename.includes(".") ? filename.split(".").pop()!.toUpperCase() : "";
  if (ext && ext.length <= 5) return ext;
  const [type, sub] = contentType.split("/");
  return (sub || type || "File").toUpperCase().slice(0, 12);
}
