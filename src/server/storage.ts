import { isStoredJsonUnchanged, upsertSiteSettingsWithEpochBump } from "@openrin/core";
import {
  DEFAULT_POST_PERMALINK_FORMAT,
  ENTRIES_CONFIG_SETTING_KEY,
  type PostPermalinkFormat,
  readPostPermalinkFormatFromEntriesConfig,
} from "../lib/permalink.ts";
import {
  DEFAULT_REACTIONS_CONFIG,
  normalizeReactionsConfig,
  parseReactionsConfigJson,
  REACTIONS_SETTING_KEY,
  type ReactionsConfig,
  rowsToCountsMap,
  type TopReactedEntryDTO,
} from "../lib/types.ts";

interface ReactionCountRow {
  readonly reaction_key: string;
  readonly count: number;
}

interface TopEntryAggRow {
  readonly entry_id: number;
  readonly total_count: number;
  readonly updated_at: string;
  readonly slug?: string | null;
  readonly type?: string | null;
  readonly status?: string | null;
  readonly published_at?: string | null;
  readonly title?: string | null;
}

interface EntryReactionRow {
  readonly entry_id: number;
  readonly reaction_key: string;
  readonly count: number;
}

export async function readReactionsConfig(db: D1Database): Promise<ReactionsConfig> {
  try {
    const row = await db
      .prepare("SELECT value_json FROM site_settings WHERE key = ? LIMIT 1")
      .bind(REACTIONS_SETTING_KEY)
      .first<{ value_json?: string }>();
    return parseReactionsConfigJson(row?.value_json);
  } catch (err) {
    if (isMissingTableError(err)) return DEFAULT_REACTIONS_CONFIG;
    throw err;
  }
}

export async function readPostPermalinkFormat(db: D1Database): Promise<PostPermalinkFormat> {
  try {
    const row = await db
      .prepare("SELECT value_json FROM site_settings WHERE key = ? LIMIT 1")
      .bind(ENTRIES_CONFIG_SETTING_KEY)
      .first<{ value_json?: string }>();
    return readPostPermalinkFormatFromEntriesConfig(row?.value_json);
  } catch (err) {
    if (isMissingTableError(err)) return DEFAULT_POST_PERMALINK_FORMAT;
    throw err;
  }
}

export async function writeReactionsConfig(
  db: D1Database,
  input: ReactionsConfig,
): Promise<ReactionsConfig> {
  const normalized = normalizeReactionsConfig(input);
  const existingRow = await db
    .prepare("SELECT value_json, is_public FROM site_settings WHERE key = ? LIMIT 1")
    .bind(REACTIONS_SETTING_KEY)
    .first<{ value_json?: string; is_public?: number }>();
  if (existingRow?.is_public !== 1 && isStoredJsonUnchanged(existingRow?.value_json, normalized)) {
    return parseReactionsConfigJson(existingRow?.value_json);
  }
  await upsertSiteSettingsWithEpochBump(db, [
    {
      key: REACTIONS_SETTING_KEY,
      value: normalized,
      isPublic: false,
    },
  ]);
  return normalized;
}

export async function readEntryReactionCounts(
  db: D1Database,
  entryId: number,
): Promise<Record<string, number>> {
  try {
    const res = await db
      .prepare("SELECT reaction_key, count FROM entry_reactions WHERE entry_id = ?")
      .bind(entryId)
      .all<ReactionCountRow>();
    return rowsToCountsMap(res.results ?? []);
  } catch (err) {
    if (isMissingTableError(err)) return {};
    throw err;
  }
}

export async function toggleReactionVote(
  db: D1Database,
  params: {
    entryId: number;
    reactionKey: string;
    voterHash: string;
    dayBucket: string;
    cutoffDayBucket: string;
    action?: "add" | "remove";
    nowIso?: string;
    prune?: boolean;
    enabledOnPosts?: boolean;
    enabledOnPages?: boolean;
  },
): Promise<
  | { counts: Record<string, number>; count: number; active: boolean }
  | { rejected: "not_found" | "disabled" }
> {
  const nowIso = params.nowIso ?? new Date().toISOString();
  const allowPost = params.enabledOnPosts !== false ? 1 : 0;
  const allowPage = params.enabledOnPages !== false ? 1 : 0;
  let effectiveAction: "add" | "remove" = params.action ?? "add";

  if (!params.action) {
    const existing = await db
      .prepare(
        "SELECT 1 AS hit FROM entry_reaction_votes WHERE entry_id = ? AND reaction_key = ? AND voter_hash = ? AND day_bucket = ? LIMIT 1",
      )
      .bind(params.entryId, params.reactionKey, params.voterHash, params.dayBucket)
      .first<{ hit?: number }>();
    effectiveAction = existing?.hit ? "remove" : "add";
  }

  const targetGuardSql =
    "EXISTS (SELECT 1 FROM entries WHERE id = ? AND status = 'published' AND ((type = 'post' AND ? = 1) OR (type = 'page' AND ? = 1)))";
  const stmts: D1PreparedStatement[] = [
    db.prepare("SELECT type, status FROM entries WHERE id = ? LIMIT 1").bind(params.entryId),
    ...(effectiveAction === "add"
      ? [
          db
            .prepare(
              `INSERT OR IGNORE INTO entry_reaction_votes (entry_id, reaction_key, voter_hash, day_bucket, created_at)
               SELECT ?, ?, ?, ?, ? WHERE ${targetGuardSql}`,
            )
            .bind(
              params.entryId,
              params.reactionKey,
              params.voterHash,
              params.dayBucket,
              nowIso,
              params.entryId,
              allowPost,
              allowPage,
            ),
          db
            .prepare(
              "INSERT INTO entry_reactions (entry_id, reaction_key, count, updated_at) SELECT ?, ?, 1, ? WHERE changes() > 0 ON CONFLICT(entry_id, reaction_key) DO UPDATE SET count = entry_reactions.count + 1, updated_at = excluded.updated_at",
            )
            .bind(params.entryId, params.reactionKey, nowIso),
        ]
      : [
          db
            .prepare(
              `DELETE FROM entry_reaction_votes WHERE entry_id = ? AND reaction_key = ? AND voter_hash = ? AND day_bucket = ? AND ${targetGuardSql}`,
            )
            .bind(
              params.entryId,
              params.reactionKey,
              params.voterHash,
              params.dayBucket,
              params.entryId,
              allowPost,
              allowPage,
            ),
          db
            .prepare(
              "UPDATE entry_reactions SET count = MAX(0, count - 1), updated_at = ? WHERE entry_id = ? AND reaction_key = ? AND changes() > 0",
            )
            .bind(nowIso, params.entryId, params.reactionKey),
        ]),
  ];

  if (params.prune) {
    stmts.push(
      db
        .prepare("DELETE FROM entry_reaction_votes WHERE day_bucket < ?")
        .bind(params.cutoffDayBucket),
    );
  }

  stmts.push(
    db
      .prepare("SELECT reaction_key, count FROM entry_reactions WHERE entry_id = ?")
      .bind(params.entryId),
  );

  const results = await db.batch(stmts);
  const entryRes = results[0] as
    | { results?: Array<{ type?: string; status?: string }> }
    | undefined;
  const entryRow = entryRes?.results?.[0];
  if (entryRow?.status !== "published") {
    return { rejected: "not_found" };
  }
  const typeAllowed =
    (entryRow.type === "post" && allowPost === 1) || (entryRow.type === "page" && allowPage === 1);
  if (!typeAllowed) {
    return { rejected: "disabled" };
  }

  const countRes = results[results.length - 1] as { results?: ReactionCountRow[] } | undefined;
  const counts = rowsToCountsMap(countRes?.results ?? []);
  return {
    counts,
    count: counts[params.reactionKey] ?? 0,
    active: effectiveAction === "add",
  };
}

export function isMissingTableError(error: unknown): boolean {
  const msg = error instanceof Error ? error.message : String(error);
  return msg.includes("no such table");
}

export async function readTopReactedEntries(
  db: D1Database,
  limit = 10,
): Promise<TopReactedEntryDTO[]> {
  const safeLimit = Math.max(1, Math.min(50, Math.floor(limit)));
  let topRows: TopEntryAggRow[] = [];

  try {
    const joined = await db
      .prepare(
        `SELECT
          agg.entry_id,
          agg.total_count,
          agg.updated_at,
          e.slug AS slug,
          e.type AS type,
          e.status AS status,
          e.published_at AS published_at,
          COALESCE(
            (SELECT t.title FROM entry_translations t WHERE t.entry_id = agg.entry_id ORDER BY t.sort_order ASC, t.id ASC LIMIT 1),
            e.slug
          ) AS title
        FROM (
          SELECT entry_id, CAST(SUM(count) AS INTEGER) AS total_count, MAX(updated_at) AS updated_at
          FROM entry_reactions
          WHERE count > 0
          GROUP BY entry_id
          ORDER BY total_count DESC, updated_at DESC
          LIMIT ?
        ) agg
        LEFT JOIN entries e ON e.id = agg.entry_id
        ORDER BY agg.total_count DESC, agg.updated_at DESC`,
      )
      .bind(safeLimit)
      .all<TopEntryAggRow>();
    topRows = joined.results ?? [];
  } catch (err) {
    if (!isMissingTableError(err)) throw err;
    try {
      const fallback = await db
        .prepare(
          `SELECT entry_id, CAST(SUM(count) AS INTEGER) AS total_count, MAX(updated_at) AS updated_at
          FROM entry_reactions
          WHERE count > 0
          GROUP BY entry_id
          ORDER BY total_count DESC, updated_at DESC
          LIMIT ?`,
        )
        .bind(safeLimit)
        .all<TopEntryAggRow>();
      topRows = fallback.results ?? [];
    } catch (innerErr) {
      if (isMissingTableError(innerErr)) return [];
      throw innerErr;
    }
  }

  if (topRows.length === 0) return [];

  const ids = topRows.map((r) => r.entry_id);
  const placeholders = ids.map(() => "?").join(", ");
  const breakdownRes = await db
    .prepare(
      `SELECT entry_id, reaction_key, count FROM entry_reactions WHERE entry_id IN (${placeholders}) AND count > 0`,
    )
    .bind(...ids)
    .all<EntryReactionRow>();

  const countsByEntry = new Map<number, Record<string, number>>();
  for (const row of breakdownRes.results ?? []) {
    const map = countsByEntry.get(row.entry_id) ?? {};
    map[row.reaction_key] = Math.max(0, Math.floor(Number(row.count ?? 0)));
    countsByEntry.set(row.entry_id, map);
  }

  return topRows.map((row) => ({
    entryId: row.entry_id,
    slug: typeof row.slug === "string" && row.slug ? row.slug : null,
    type: row.type === "page" ? "page" : "post",
    status: typeof row.status === "string" && row.status ? row.status : null,
    publishedAt: typeof row.published_at === "string" && row.published_at ? row.published_at : null,
    title:
      (typeof row.title === "string" && row.title.trim()) ||
      (typeof row.slug === "string" && row.slug.trim()) ||
      `#${row.entry_id}`,
    totalCount: Math.max(0, Math.floor(Number(row.total_count ?? 0))),
    counts: countsByEntry.get(row.entry_id) ?? {},
    updatedAt: row.updated_at ?? "",
  }));
}
