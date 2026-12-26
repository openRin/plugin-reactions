export const POST_PERMALINK_FORMATS = [
  "/post/:slug",
  "/posts/:slug",
  "/post/:year/:month/:slug",
  "/:year/:month/:slug",
  "/post/:id",
] as const;

export type PostPermalinkFormat = (typeof POST_PERMALINK_FORMATS)[number];

export const DEFAULT_POST_PERMALINK_FORMAT: PostPermalinkFormat = "/post/:slug";

export const ENTRIES_CONFIG_SETTING_KEY = "entries.config";

const VALID_YEAR_RE = /^(?:19[7-9]\d|2\d{3})$/;
const VALID_MONTH_RE = /^(?:0[1-9]|1[0-2])$/;

export interface EntryPermalinkTarget {
  readonly entryId?: number | null;
  readonly slug?: string | null;
  readonly type?: string | null;
  readonly publishedAt?: string | null;
}

export function normalizePostPermalinkFormat(raw: unknown): PostPermalinkFormat {
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if ((POST_PERMALINK_FORMATS as readonly string[]).includes(trimmed)) {
      return trimmed as PostPermalinkFormat;
    }
  }
  return DEFAULT_POST_PERMALINK_FORMAT;
}

export function readPostPermalinkFormatFromEntriesConfig(raw: unknown): PostPermalinkFormat {
  let parsed: unknown = raw;
  if (typeof raw === "string") {
    try {
      parsed = JSON.parse(raw);
    } catch {
      return DEFAULT_POST_PERMALINK_FORMAT;
    }
  }
  if (!parsed || typeof parsed !== "object") {
    return DEFAULT_POST_PERMALINK_FORMAT;
  }
  return normalizePostPermalinkFormat((parsed as Record<string, unknown>).postPermalinkFormat);
}

export function readPostPermalinkFormatFromSite(siteLike: unknown): PostPermalinkFormat {
  if (!siteLike || typeof siteLike !== "object") {
    return DEFAULT_POST_PERMALINK_FORMAT;
  }
  const publicSettings = (siteLike as { publicSettings?: unknown }).publicSettings;
  if (!publicSettings || typeof publicSettings !== "object") {
    return DEFAULT_POST_PERMALINK_FORMAT;
  }
  return readPostPermalinkFormatFromEntriesConfig(
    (publicSettings as Record<string, unknown>)[ENTRIES_CONFIG_SETTING_KEY],
  );
}

function extractYearMonth(publishedAt?: string | null): { year: string; month: string } | null {
  const raw = (publishedAt || "").trim();
  if (!raw) return null;
  const match = raw.match(/^(\d{4})-(\d{2})/);
  if (match && VALID_YEAR_RE.test(match[1]!) && VALID_MONTH_RE.test(match[2]!)) {
    return { year: match[1]!, month: match[2]! };
  }
  const date = new Date(raw);
  if (!Number.isNaN(date.getTime())) {
    const y = String(date.getUTCFullYear());
    const m = String(date.getUTCMonth() + 1).padStart(2, "0");
    if (VALID_YEAR_RE.test(y) && VALID_MONTH_RE.test(m)) {
      return { year: y, month: m };
    }
  }
  return null;
}

export function buildPublicEntryPath(
  entry: EntryPermalinkTarget,
  format: string = DEFAULT_POST_PERMALINK_FORMAT,
): string {
  const slug = entry.slug?.trim();
  if (!slug) {
    return typeof entry.entryId === "number" && Number.isInteger(entry.entryId) && entry.entryId > 0
      ? `/admin/entries/${entry.entryId}`
      : "/";
  }
  if (entry.type === "page") {
    return `/${slug}`;
  }
  const normalized = normalizePostPermalinkFormat(format);
  if (normalized === "/post/:id") {
    const id = Number(entry.entryId);
    return Number.isSafeInteger(id) && id > 0 ? `/post/${id}` : `/post/${slug}`;
  }
  if (normalized === "/posts/:slug") {
    return `/posts/${slug}`;
  }
  if (normalized === "/post/:year/:month/:slug" || normalized === "/:year/:month/:slug") {
    const ym = extractYearMonth(entry.publishedAt);
    if (!ym) {
      return `/post/${slug}`;
    }
    return normalized === "/post/:year/:month/:slug"
      ? `/post/${ym.year}/${ym.month}/${slug}`
      : `/${ym.year}/${ym.month}/${slug}`;
  }
  return `/post/${slug}`;
}
