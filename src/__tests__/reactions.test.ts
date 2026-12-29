import { Database } from "bun:sqlite";
import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { Router } from "@openrin/contracts/router";
import { renderNode, type SsrNode } from "@openrin/jsx";
import { createKernel } from "@openrin/plugin-kernel";
import type {
  SsrPageBatchContributor,
  SsrRegistryService,
  SsrSlotProvider,
} from "@openrin/plugin-kernel/ssr";
import type { ServerEnv } from "@openrin/server";
import { AppError } from "@openrin/server/errors";
import { REACTIONS_ADMIN_DICTIONARIES } from "../i18n/index.ts";
import { applyCountsToButtons, hydrateLiveReactionCounts } from "../island.ts";
import {
  buildPublicEntryPath,
  ENTRIES_CONFIG_SETTING_KEY,
  readPostPermalinkFormatFromSite,
} from "../lib/permalink.ts";
import { getPresetItems, isReactionKeyInPreset, REACTION_PRESETS } from "../lib/presets.ts";
import {
  DEFAULT_REACTIONS_CONFIG,
  isSafeHttpUrl,
  REACTIONS_EXTRAS_KEY,
  REACTIONS_SETTING_KEY,
} from "../lib/types.ts";
import { REACTIONS_MIGRATIONS } from "../migrations.ts";
import { computeVoterHash, extractClientIp, resolveVoterHashSalt } from "../server/hash.ts";
import { createAdminReactionsRoutes } from "../server/routes-admin.ts";
import { createPublicReactionsRoutes } from "../server/routes-public.ts";
import {
  readEntryReactionCounts,
  readReactionsConfig,
  toggleReactionVote,
  writeReactionsConfig,
} from "../server/storage.ts";
import { reactionsSsrPlugin } from "../ssr.tsx";

function createSqliteD1(options?: { withEntries?: boolean; withMigrations?: boolean }) {
  const raw = new Database(":memory:");
  raw.exec(`
    CREATE TABLE site_settings (
      key TEXT PRIMARY KEY,
      value_json TEXT NOT NULL,
      is_public INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL
    );
  `);

  if (options?.withEntries) {
    raw.exec(`
      CREATE TABLE entries (
        id INTEGER PRIMARY KEY,
        slug TEXT NOT NULL,
        type TEXT NOT NULL DEFAULT 'post',
        status TEXT NOT NULL DEFAULT 'published',
        published_at TEXT
      );
      CREATE TABLE entry_translations (
        id INTEGER PRIMARY KEY,
        entry_id INTEGER NOT NULL,
        title TEXT NOT NULL,
        sort_order INTEGER NOT NULL DEFAULT 0
      );
    `);
  }

  if (options?.withMigrations !== false) {
    for (const m of REACTIONS_MIGRATIONS) {
      raw.exec(m.sql);
    }
  }

  const wrapStatement = (sql: string, args: unknown[] = []) => ({
    bind: (...next: unknown[]) => wrapStatement(sql, next),
    async first<T>() {
      return (raw.query(sql).get(...(args as never[])) as T | null) ?? null;
    },
    async all<T>() {
      const results = raw.query(sql).all(...(args as never[])) as T[];
      return { results, success: true };
    },
    async run() {
      raw.query(sql).run(...(args as never[]));
      return { success: true };
    },
  });

  const d1 = {
    prepare: (sql: string) => wrapStatement(sql),
    async batch(stmts: Array<{ all: () => Promise<unknown> }>) {
      const out = [];
      for (const stmt of stmts) {
        out.push(await stmt.all());
      }
      return out;
    },
  } as unknown as D1Database;

  return { d1, raw };
}

function createTestApp(d1: D1Database, role: "admin" | "editor" | "user" | null = null) {
  const root = new Router<ServerEnv>();
  root.onError((err, c) => {
    if (err instanceof AppError) {
      return c.json({ error: { code: err.code, message: err.message } }, err.status as never);
    }
    return c.json({ error: { code: "INTERNAL", message: String(err) } }, 500);
  });
  root.use("*", async (c, next) => {
    c.set("rawDb", d1);
    c.set(
      "user",
      role
        ? {
            id: 1,
            username: role,
            displayName: role,
            email: null,
            avatarUrl: null,
            role,
            status: "active",
            createdAt: "2026-04-01T00:00:00Z",
          }
        : null,
    );
    await next();
  });
  root.route("/v1/reactions", createPublicReactionsRoutes());
  root.route("/v1/admin/reactions", createAdminReactionsRoutes());
  return root;
}

describe("migrations and presets", () => {
  it("creates entry_reactions, entry_reaction_votes, and both indexes cleanly", () => {
    const { raw } = createSqliteD1({ withMigrations: true });
    const tables = raw
      .query("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name")
      .all() as Array<{ name: string }>;
    const names = tables.map((t) => t.name);
    expect(names).toContain("entry_reactions");
    expect(names).toContain("entry_reaction_votes");

    const indexes = raw
      .query("SELECT name FROM sqlite_master WHERE type = 'index'")
      .all() as Array<{ name: string }>;
    const indexNames = indexes.map((i) => i.name);
    expect(indexNames).toContain("idx_entry_reactions_count");
    expect(indexNames).toContain("idx_entry_reaction_votes_day_bucket");
  });

  it("defines geek, feed, and minimal presets with strict key membership", () => {
    expect(getPresetItems("geek").map((i) => i.key)).toEqual([
      "like",
      "fire",
      "insight",
      "celebrate",
      "love",
    ]);
    expect(getPresetItems("feed").map((i) => i.key)).toEqual([
      "fish",
      "coffee",
      "star",
      "heart",
      "clap",
    ]);
    expect(getPresetItems("minimal").map((i) => i.key)).toEqual(["love", "like", "spark"]);
    expect(isReactionKeyInPreset("geek", "like")).toBe(true);
    expect(isReactionKeyInPreset("geek", "fish")).toBe(false);
    expect(isReactionKeyInPreset("minimal", "spark")).toBe(true);
    expect(isSafeHttpUrl("https://example.com/tip")).toBe(true);
    expect(isSafeHttpUrl("http://example.com/tip")).toBe(true);
    expect(isSafeHttpUrl("javascript:alert(1)")).toBe(false);
    expect(isSafeHttpUrl("data:text/html,<script>alert(1)</script>")).toBe(false);
    expect(REACTION_PRESETS.feed[0]?.emoji).toBe("🐟");
  });
});

describe("public reactions API", () => {
  it("handles idempotent add/remove, never drops below 0, sets no-cache headers, and stores only SHA-256 voter hashes", async () => {
    const { d1, raw } = createSqliteD1({ withEntries: true });
    raw
      .prepare("INSERT INTO entries (id, slug, type, status) VALUES (?, ?, ?, ?)")
      .run(101, "post-101", "post", "published");
    const app = createTestApp(d1, null);
    const clientIp = "203.0.113.42";

    const addRes1 = await app.fetch(
      new Request("http://test/v1/reactions/toggle", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "cf-connecting-ip": clientIp,
          "user-agent": "TestBrowser/1.0",
        },
        body: JSON.stringify({ entryId: 101, reactionKey: "like", action: "add" }),
      }),
    );
    expect(addRes1.status).toBe(200);
    expect(addRes1.headers.get("X-Rin-Skip-D1-Bookmark")).toBe("1");
    expect(await addRes1.json()).toEqual({ counts: { like: 1 }, count: 1, active: true });

    // Repeat add by same voter on same day is idempotent
    const addRes2 = await app.fetch(
      new Request("http://test/v1/reactions/toggle", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "cf-connecting-ip": clientIp,
          "user-agent": "TestBrowser/1.0",
        },
        body: JSON.stringify({ entryId: 101, reactionKey: "like", action: "add" }),
      }),
    );
    expect(await addRes2.json()).toEqual({ counts: { like: 1 }, count: 1, active: true });

    // Second unique voter increments count to 2
    const otherRes = await app.fetch(
      new Request("http://test/v1/reactions/toggle", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "cf-connecting-ip": "198.51.100.7",
          "user-agent": "OtherBrowser/2.0",
        },
        body: JSON.stringify({ entryId: 101, reactionKey: "like", action: "add" }),
      }),
    );
    expect(await otherRes.json()).toEqual({ counts: { like: 2 }, count: 2, active: true });

    // Raw IP must never be stored in entry_reaction_votes
    const voteRows = raw.query("SELECT voter_hash FROM entry_reaction_votes").all() as Array<{
      voter_hash: string;
    }>;
    expect(voteRows.length).toBe(2);
    for (const row of voteRows) {
      expect(row.voter_hash).toMatch(/^[0-9a-f]{64}$/);
      expect(row.voter_hash).not.toContain(clientIp);
      expect(row.voter_hash).not.toContain("198.51.100.7");
    }

    // Remove twice is idempotent
    const remRes1 = await app.fetch(
      new Request("http://test/v1/reactions/toggle", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "cf-connecting-ip": clientIp,
          "user-agent": "TestBrowser/1.0",
        },
        body: JSON.stringify({ entryId: 101, reactionKey: "like", action: "remove" }),
      }),
    );
    expect(await remRes1.json()).toEqual({ counts: { like: 1 }, count: 1, active: false });

    const remRes2 = await app.fetch(
      new Request("http://test/v1/reactions/toggle", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "cf-connecting-ip": clientIp,
          "user-agent": "TestBrowser/1.0",
        },
        body: JSON.stringify({ entryId: 101, reactionKey: "like", action: "remove" }),
      }),
    );
    expect(await remRes2.json()).toEqual({ counts: { like: 1 }, count: 1, active: false });

    // GET /v1/reactions/:entryId returns counts, total, and config
    const getRes = await app.fetch(new Request("http://test/v1/reactions/101"));
    expect(getRes.status).toBe(200);
    const body = (await getRes.json()) as {
      counts: Record<string, number>;
      total: number;
      config: typeof DEFAULT_REACTIONS_CONFIG;
    };
    expect(body.counts).toEqual({ like: 1 });
    expect(body.total).toBe(1);
    expect(body.config).toEqual(DEFAULT_REACTIONS_CONFIG);
  });

  it("rejects reactionKey outside the active preset and prunes stale vote buckets", async () => {
    const { d1, raw } = createSqliteD1({ withEntries: true });
    raw
      .prepare("INSERT INTO entries (id, slug, type, status) VALUES (?, ?, ?, ?)")
      .run(99, "post-99", "post", "published");
    raw
      .prepare("INSERT INTO entries (id, slug, type, status) VALUES (?, ?, ?, ?)")
      .run(100, "draft-100", "post", "draft");
    const app = createTestApp(d1, null);

    const invalidRes = await app.fetch(
      new Request("http://test/v1/reactions/toggle", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ entryId: 1, reactionKey: "fish", action: "add" }),
      }),
    );
    expect(invalidRes.status).toBe(400);

    // Seed an old vote row and confirm opportunistic pruning removes it
    raw
      .prepare(
        "INSERT INTO entry_reaction_votes (entry_id, reaction_key, voter_hash, day_bucket, created_at) VALUES (?, ?, ?, ?, ?)",
      )
      .run(99, "like", "oldhash", "2020-01-01", "2020-01-01T00:00:00Z");

    const voterHash = await computeVoterHash("1.2.3.4", "UA", "2026-12-19");
    await toggleReactionVote(d1, {
      entryId: 99,
      reactionKey: "fire",
      voterHash,
      dayBucket: "2026-12-19",
      cutoffDayBucket: "2026-12-12",
      action: "add",
      prune: true,
    });

    const stale = raw
      .query("SELECT * FROM entry_reaction_votes WHERE day_bucket = '2020-01-01'")
      .all();
    expect(stale.length).toBe(0);

    // Rejects nonexistent and draft targets without writing votes or counts
    const missingRes = await app.fetch(
      new Request("http://test/v1/reactions/toggle", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ entryId: 99999, reactionKey: "like", action: "add" }),
      }),
    );
    expect(missingRes.status).toBe(404);
    const draftRes = await app.fetch(
      new Request("http://test/v1/reactions/toggle", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ entryId: 100, reactionKey: "like", action: "add" }),
      }),
    );
    expect(draftRes.status).toBe(404);
    expect(
      raw.query("SELECT * FROM entry_reactions WHERE entry_id IN (100, 99999)").all().length,
    ).toBe(0);
  });
});

describe("admin reactions API", () => {
  it("enforces site:manage for config and rejects unsafe tipUrl schemes", async () => {
    const { d1, raw } = createSqliteD1();
    expect(
      (await createTestApp(d1, null).fetch(new Request("http://test/v1/admin/reactions/config")))
        .status,
    ).toBe(401);
    expect(
      (await createTestApp(d1, "user").fetch(new Request("http://test/v1/admin/reactions/config")))
        .status,
    ).toBe(403);

    const adminApp = createTestApp(d1, "admin");
    const badUrlRes = await adminApp.fetch(
      new Request("http://test/v1/admin/reactions/config", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          enabledOnPosts: true,
          enabledOnPages: false,
          preset: "feed",
          promptText: "Hi",
          tipUrl: "javascript:alert(1)",
          tipLabel: "Tip",
        }),
      }),
    );
    expect(badUrlRes.status).toBe(400);

    const payload = {
      enabledOnPosts: true,
      enabledOnPages: true,
      preset: "feed",
      promptText: "喜欢的话投喂一下吧",
      tipUrl: "https://example.com/sponsor",
      tipLabel: "投喂小鱼干",
    };
    const putRes = await adminApp.fetch(
      new Request("http://test/v1/admin/reactions/config", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      }),
    );
    expect(putRes.status).toBe(200);
    expect(await putRes.json()).toEqual(payload);

    const saved = raw
      .query("SELECT value_json FROM site_settings WHERE key = ?")
      .get(REACTIONS_SETTING_KEY) as { value_json: string } | null;
    expect(JSON.parse(saved?.value_json ?? "{}")).toEqual(payload);

    const epoch = raw
      .query("SELECT value_json FROM site_settings WHERE key = 'cache.epoch'")
      .get() as { value_json: string } | null;
    expect(Number(epoch?.value_json)).toBeGreaterThanOrEqual(2);
  });

  it("returns top 10 reacted entries joined with entries/entry_translations and falls back cleanly", async () => {
    const { d1, raw } = createSqliteD1({ withEntries: true });
    raw.exec(`
      INSERT INTO entries (id, slug, type, status) VALUES (1, 'hello', 'post', 'published');
      INSERT INTO entries (id, slug, type, status) VALUES (2, 'about', 'page', 'published');
      INSERT INTO entry_translations (id, entry_id, title, sort_order) VALUES (1, 1, 'Hello World', 0);
      INSERT INTO entry_reactions (entry_id, reaction_key, count, updated_at) VALUES (1, 'like', 5, '2026-12-19T00:00:00Z');
      INSERT INTO entry_reactions (entry_id, reaction_key, count, updated_at) VALUES (1, 'fire', 3, '2026-12-19T01:00:00Z');
      INSERT INTO entry_reactions (entry_id, reaction_key, count, updated_at) VALUES (2, 'love', 10, '2026-12-19T02:00:00Z');
    `);

    const app = createTestApp(d1, "admin");
    const res = await app.fetch(new Request("http://test/v1/admin/reactions/top"));
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      items: Array<{
        entryId: number;
        title: string;
        slug: string;
        type: string;
        totalCount: number;
      }>;
    };
    expect(body.items.length).toBe(2);
    expect(body.items[0]?.entryId).toBe(2);
    expect(body.items[0]?.title).toBe("about");
    expect(body.items[0]?.type).toBe("page");
    expect(body.items[0]?.totalCount).toBe(10);
    expect(body.items[1]?.entryId).toBe(1);
    expect(body.items[1]?.title).toBe("Hello World");
    expect(body.items[1]?.totalCount).toBe(8);

    // Fallback without entries table
    const fallbackDb = createSqliteD1({ withEntries: false });
    fallbackDb.raw.exec(`
      INSERT INTO entry_reactions (entry_id, reaction_key, count, updated_at) VALUES (42, 'like', 7, '2026-12-19T00:00:00Z');
    `);
    const fbRes = await createTestApp(fallbackDb.d1, "admin").fetch(
      new Request("http://test/v1/admin/reactions/top"),
    );
    expect(fbRes.status).toBe(200);
    const fbBody = (await fbRes.json()) as {
      items: Array<{ entryId: number; title: string; totalCount: number }>;
      postPermalinkFormat: string;
    };
    expect(fbBody.items[0]?.title).toBe("#42");
    expect(fbBody.items[0]?.totalCount).toBe(7);
    expect(fbBody.postPermalinkFormat).toBe("/post/:slug");
  });

  it("returns postPermalinkFormat from entries.config and entry publishedAt on GET /top", async () => {
    const { d1, raw } = createSqliteD1({ withEntries: true });
    raw
      .prepare(
        "INSERT INTO site_settings (key, value_json, is_public, updated_at) VALUES (?, ?, 1, '2026-12-19T00:00:00Z')",
      )
      .run(
        ENTRIES_CONFIG_SETTING_KEY,
        JSON.stringify({ postPermalinkFormat: "/:year/:month/:slug" }),
      );
    raw.exec(`
      INSERT INTO entries (id, slug, type, status, published_at) VALUES (11, 'dated-post', 'post', 'published', '2026-04-19T08:30:00.000Z');
      INSERT INTO entry_reactions (entry_id, reaction_key, count, updated_at) VALUES (11, 'like', 9, '2026-12-19T02:00:00Z');
    `);

    const app = createTestApp(d1, "admin");
    const res = await app.fetch(new Request("http://test/v1/admin/reactions/top"));
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      items: Array<{
        entryId: number;
        slug: string;
        type: "post" | "page";
        publishedAt: string | null;
      }>;
      postPermalinkFormat: string;
    };
    expect(body.postPermalinkFormat).toBe("/:year/:month/:slug");
    expect(body.items[0]?.publishedAt).toBe("2026-04-19T08:30:00.000Z");
    expect(buildPublicEntryPath(body.items[0]!, body.postPermalinkFormat)).toBe(
      "/2026/04/dated-post",
    );
  });

  it("skips D1 write and cache.epoch bump when writeReactionsConfig input is unchanged", async () => {
    const { d1, raw } = createSqliteD1();
    let batchCalls = 0;
    const trackedDb = {
      prepare: (sql: string) => d1.prepare(sql),
      async batch(stmts: D1PreparedStatement[]) {
        batchCalls += 1;
        return d1.batch(stmts);
      },
    } as unknown as D1Database;

    const initial = {
      enabledOnPosts: true,
      enabledOnPages: false,
      preset: "feed" as const,
      promptText: "Leave a reaction",
      tipUrl: "https://example.com/tip",
      tipLabel: "Tip",
    };
    await writeReactionsConfig(trackedDb, initial);
    expect(batchCalls).toBe(1);
    const epochAfterFirst = Number(
      (
        raw.query("SELECT value_json FROM site_settings WHERE key = 'cache.epoch'").get() as {
          value_json: string;
        }
      ).value_json,
    );
    const updatedAtFirst = (
      raw
        .query("SELECT updated_at FROM site_settings WHERE key = ?")
        .get(REACTIONS_SETTING_KEY) as { updated_at: string }
    ).updated_at;

    // Different key order, identical normalized value -> must skip write & epoch bump
    await writeReactionsConfig(trackedDb, {
      tipLabel: "Tip",
      tipUrl: "https://example.com/tip",
      promptText: "Leave a reaction",
      preset: "feed",
      enabledOnPages: false,
      enabledOnPosts: true,
    });
    expect(batchCalls).toBe(1);
    const epochAfterNoop = Number(
      (
        raw.query("SELECT value_json FROM site_settings WHERE key = 'cache.epoch'").get() as {
          value_json: string;
        }
      ).value_json,
    );
    const updatedAtNoop = (
      raw
        .query("SELECT updated_at FROM site_settings WHERE key = ?")
        .get(REACTIONS_SETTING_KEY) as { updated_at: string }
    ).updated_at;
    expect(epochAfterNoop).toBe(epochAfterFirst);
    expect(updatedAtNoop).toBe(updatedAtFirst);

    // Changing a field writes and bumps cache.epoch
    await writeReactionsConfig(trackedDb, { ...initial, promptText: "Updated" });
    expect(batchCalls).toBe(2);
    const epochAfterChange = Number(
      (
        raw.query("SELECT value_json FROM site_settings WHERE key = 'cache.epoch'").get() as {
          value_json: string;
        }
      ).value_json,
    );
    expect(epochAfterChange).toBe(epochAfterFirst + 1);

    // Same JSON but stale is_public = 1 normalizes back to private (is_public = 0)
    raw.prepare("UPDATE site_settings SET is_public = 1 WHERE key = ?").run(REACTIONS_SETTING_KEY);
    await writeReactionsConfig(trackedDb, { ...initial, promptText: "Updated" });
    expect(batchCalls).toBe(3);
    const rowAfterVisibilityFix = raw
      .query("SELECT is_public FROM site_settings WHERE key = ?")
      .get(REACTIONS_SETTING_KEY) as { is_public: number };
    expect(rowAfterVisibilityFix.is_public).toBe(0);
  });
});

describe("permalink resolution, hardened voter hashing, and widget a11y", () => {
  it("resolves all 5 post permalink formats, page paths, and safe fallbacks", () => {
    const post = {
      entryId: 42,
      slug: "hello-world",
      type: "post" as const,
      publishedAt: "2026-04-19T08:30:00.000Z",
    };
    expect(buildPublicEntryPath(post, "/post/:slug")).toBe("/post/hello-world");
    expect(buildPublicEntryPath(post, "/posts/:slug")).toBe("/posts/hello-world");
    expect(buildPublicEntryPath(post, "/post/:year/:month/:slug")).toBe(
      "/post/2026/04/hello-world",
    );
    expect(buildPublicEntryPath(post, "/:year/:month/:slug")).toBe("/2026/04/hello-world");
    expect(buildPublicEntryPath(post, "/post/:id")).toBe("/post/42");
    expect(buildPublicEntryPath(post, "/unknown/:slug")).toBe("/post/hello-world");
    expect(buildPublicEntryPath({ ...post, publishedAt: null }, "/:year/:month/:slug")).toBe(
      "/post/hello-world",
    );
    expect(
      buildPublicEntryPath({ ...post, type: "page", slug: "about" }, "/:year/:month/:slug"),
    ).toBe("/about");
    expect(buildPublicEntryPath({ entryId: 7, slug: null, type: "post" }, "/post/:slug")).toBe(
      "/admin/entries/7",
    );

    expect(readPostPermalinkFormatFromSite(undefined)).toBe("/post/:slug");
    expect(
      readPostPermalinkFormatFromSite({
        publicSettings: { [ENTRIES_CONFIG_SETTING_KEY]: { postPermalinkFormat: "/posts/:slug" } },
      }),
    ).toBe("/posts/:slug");
    expect(
      readPostPermalinkFormatFromSite({
        publicSettings: {
          [ENTRIES_CONFIG_SETTING_KEY]: JSON.stringify({
            postPermalinkFormat: "/post/:year/:month/:slug",
          }),
        },
      }),
    ).toBe("/post/:year/:month/:slug");
    expect(
      readPostPermalinkFormatFromSite({
        publicSettings: { [ENTRIES_CONFIG_SETTING_KEY]: "{bad json" },
      }),
    ).toBe("/post/:slug");
  });

  it("ignores spoofable x-forwarded-for by default and mixes optional secret in computeVoterHash", async () => {
    expect(
      extractClientIp(
        new Headers({ "cf-connecting-ip": "203.0.113.10", "x-forwarded-for": "198.51.100.1" }),
      ),
    ).toBe("203.0.113.10");
    expect(extractClientIp(new Headers({ "x-forwarded-for": "198.51.100.1, 10.0.0.1" }))).toBe(
      "anon",
    );
    expect(
      extractClientIp(new Headers({ "x-forwarded-for": "198.51.100.1, 10.0.0.1" }), {
        trustForwardedFor: true,
      }),
    ).toBe("198.51.100.1");
    expect(extractClientIp(new Headers({ "cf-connecting-ip": "a".repeat(120) })).length).toBe(64);

    const hDefault = await computeVoterHash("203.0.113.10", "UA/1", "2026-12-26");
    const hBlank = await computeVoterHash("203.0.113.10", "UA/1", "2026-12-26", "   ");
    const hSecretA = await computeVoterHash("203.0.113.10", "UA/1", "2026-12-26", "site-secret-a");
    const hSecretB = await computeVoterHash("203.0.113.10", "UA/1", "2026-12-26", "site-secret-b");
    expect(hDefault).toMatch(/^[0-9a-f]{64}$/);
    expect(hBlank).toBe(hDefault);
    expect(hSecretA).not.toBe(hDefault);
    expect(hSecretA).not.toBe(hSecretB);

    // POST /toggle mixes c.env.JWT_SECRET into stored voter_hash
    const { d1, raw } = createSqliteD1({ withEntries: true });
    raw
      .prepare("INSERT INTO entries (id, slug, type, status) VALUES (?, ?, ?, ?)")
      .run(201, "secret-post", "post", "published");
    const app = createTestApp(d1, null);
    const res = await app.fetch(
      new Request("http://test/v1/reactions/toggle", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "cf-connecting-ip": "203.0.113.10",
          "user-agent": "UA/1",
        },
        body: JSON.stringify({ entryId: 201, reactionKey: "like", action: "add" }),
      }),
      { JWT_SECRET: "site-secret-env" } as unknown as ServerEnv["Bindings"],
    );
    expect(res.status).toBe(200);
    const voteRow = raw.query("SELECT voter_hash FROM entry_reaction_votes LIMIT 1").get() as {
      voter_hash: string;
    };
    const expected = await computeVoterHash(
      "203.0.113.10",
      "UA/1",
      new Date().toISOString().slice(0, 10),
      "site-secret-env",
    );
    expect(voteRow.voter_hash).toBe(expected);
  });

  it("removes hardcoded /post/ slug links and respects prefers-reduced-motion in TopReactionsWidget.vue", () => {
    const widget = readFileSync(
      resolve(import.meta.dir, "../admin/TopReactionsWidget.vue"),
      "utf8",
    );
    expect(widget).not.toMatch(/\/post\/\$\{item\.slug\}/);
    expect(widget).toContain("buildPublicEntryPath");
    expect(widget).toMatch(
      /@media \(prefers-reduced-motion: reduce\)[\s\S]*?\.reactions-top-detail-btn,[\s\S]*?\.reactions-top-chevron[\s\S]*?transition:\s*none/,
    );
    const dialog = readFileSync(
      resolve(import.meta.dir, "../admin/TopReactionDetailDialog.vue"),
      "utf8",
    );
    expect(dialog).not.toMatch(/\/post\/\$\{entry\.slug\}/);
    expect(dialog).toContain("buildPublicEntryPath");
    expect(dialog).toMatch(
      /@media \(prefers-reduced-motion: reduce\)[\s\S]*?\.reaction-detail-fill[\s\S]*?transition:\s*none/,
    );
  });

  it("falls back voter salt through JWT_SECRET -> auth.signing_secret -> SITE_ORIGIN", async () => {
    const { d1, raw } = createSqliteD1({ withEntries: true });
    raw
      .prepare("INSERT INTO entries (id, slug, type, status) VALUES (?, ?, ?, ?)")
      .run(301, "fallback-salt-post", "post", "published");

    // JWT_SECRET wins over auth.signing_secret and SITE_ORIGIN
    raw
      .prepare(
        "INSERT INTO site_settings (key, value_json, is_public, updated_at) VALUES (?, ?, 0, '2026-12-29T00:00:00Z')",
      )
      .run("auth.signing_secret", JSON.stringify("db-secret-str"));
    expect(
      await resolveVoterHashSalt(d1, {
        JWT_SECRET: "env-jwt-secret",
        SITE_ORIGIN: "https://blog.example.com",
      }),
    ).toBe("env-jwt-secret");

    // Plain JSON string in auth.signing_secret when JWT_SECRET unset
    expect(await resolveVoterHashSalt(d1, { SITE_ORIGIN: "https://blog.example.com" })).toBe(
      "db-secret-str",
    );

    // POST /toggle uses auth.signing_secret when JWT_SECRET is unset
    const app = createTestApp(d1, null);
    const dbSecretRes = await app.fetch(
      new Request("http://test/v1/reactions/toggle", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "cf-connecting-ip": "203.0.113.55",
          "user-agent": "UA/2",
        },
        body: JSON.stringify({ entryId: 301, reactionKey: "like", action: "add" }),
      }),
      { SITE_ORIGIN: "https://blog.example.com" } as unknown as ServerEnv["Bindings"],
    );
    expect(dbSecretRes.status).toBe(200);
    const today = new Date().toISOString().slice(0, 10);
    const expectedDbHash = await computeVoterHash("203.0.113.55", "UA/2", today, "db-secret-str");
    const unsaltedHash = await computeVoterHash("203.0.113.55", "UA/2", today);
    const storedDbRow = raw.query("SELECT voter_hash FROM entry_reaction_votes LIMIT 1").get() as {
      voter_hash: string;
    };
    expect(storedDbRow.voter_hash).toBe(expectedDbHash);
    expect(storedDbRow.voter_hash).not.toBe(unsaltedHash);

    // Object form { secret } in auth.signing_secret
    raw
      .prepare("UPDATE site_settings SET value_json = ? WHERE key = 'auth.signing_secret'")
      .run(JSON.stringify({ secret: "db-secret-obj" }));
    expect(await resolveVoterHashSalt(d1, { SITE_ORIGIN: "https://blog.example.com" })).toBe(
      "db-secret-obj",
    );

    // Malformed JSON falls back to SITE_ORIGIN
    raw
      .prepare(
        "UPDATE site_settings SET value_json = '{bad json' WHERE key = 'auth.signing_secret'",
      )
      .run();
    expect(await resolveVoterHashSalt(d1, { SITE_ORIGIN: "https://blog.example.com" })).toBe(
      "https://blog.example.com",
    );

    // Missing site_settings row falls back to SITE_ORIGIN via POST /toggle
    raw.prepare("DELETE FROM site_settings WHERE key = 'auth.signing_secret'").run();
    raw.prepare("DELETE FROM entry_reaction_votes").run();
    const originRes = await app.fetch(
      new Request("http://test/v1/reactions/toggle", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "cf-connecting-ip": "203.0.113.66",
          "user-agent": "UA/3",
        },
        body: JSON.stringify({ entryId: 301, reactionKey: "fire", action: "add" }),
      }),
      { SITE_ORIGIN: "https://blog.example.com" } as unknown as ServerEnv["Bindings"],
    );
    expect(originRes.status).toBe(200);
    const expectedOriginHash = await computeVoterHash(
      "203.0.113.66",
      "UA/3",
      today,
      "https://blog.example.com",
    );
    const storedOriginRow = raw
      .query("SELECT voter_hash FROM entry_reaction_votes LIMIT 1")
      .get() as { voter_hash: string };
    expect(storedOriginRow.voter_hash).toBe(expectedOriginHash);

    // Missing site_settings table falls back to SITE_ORIGIN
    const missingTableDb = {
      prepare: () => ({
        bind: () => ({
          first: async () => {
            throw new Error("no such table: site_settings");
          },
        }),
      }),
    } as unknown as D1Database;
    expect(
      await resolveVoterHashSalt(missingTableDb, { SITE_ORIGIN: "https://fallback.example.com" }),
    ).toBe("https://fallback.example.com");

    // Non-schema D1 error propagates
    const brokenDb = {
      prepare: () => ({
        bind: () => ({
          first: async () => {
            throw new Error("D1 network timeout");
          },
        }),
      }),
    } as unknown as D1Database;
    await expect(
      resolveVoterHashSalt(brokenDb, { SITE_ORIGIN: "https://fallback.example.com" }),
    ).rejects.toThrow("D1 network timeout");
  });
});

describe("reactionsSsrPlugin and i18n", () => {
  it("piggybacks config and counts via extendPageBatch('entry') and renders entry:after-prose pill bar + island", () => {
    const slots = new Map<string, SsrSlotProvider[]>();
    const batchContributors = new Map<string, SsrPageBatchContributor[]>();
    const registry: SsrRegistryService = {
      addPage: () => () => {},
      addSlot(slot, provider) {
        const list = slots.get(slot) ?? [];
        list.push(provider);
        slots.set(slot, list);
        return () => {};
      },
      addNavItem: () => () => {},
      addProseEmbed: () => () => {},
      addLiveFragment: () => () => {},
      registerEnhancerTrigger: () => () => {},
      extendPageBatch(kind, contributor) {
        const list = batchContributors.get(kind) ?? [];
        list.push(contributor);
        batchContributors.set(kind, list);
        return () => {};
      },
    };

    const kernel = createKernel();
    kernel.provide("ssr", registry);
    kernel.plugin(reactionsSsrPlugin);

    const mockDb = {
      prepare: (sql: string) => ({
        bind: (...args: unknown[]) => ({ sql, args }),
      }),
    };
    const contrib = batchContributors.get("entry")![0]!({
      db: mockDb as never,
      params: { subQuery: "(SELECT id FROM entries WHERE slug = ?)", bindArgs: ["demo"] },
    });
    expect(contrib?.statements?.length).toBe(2);

    const state: Record<string, unknown> = {
      entry: { id: 7, slug: "demo", type: "post" },
    };
    contrib?.parse?.(
      [
        {
          results: [
            {
              value_json: JSON.stringify({
                enabledOnPosts: true,
                enabledOnPages: false,
                preset: "feed",
                promptText: "Leave <script>hi</script>",
                tipUrl: "https://example.com/fish",
                tipLabel: "投喂",
              }),
            },
          ],
        } as never,
        {
          results: [
            { reaction_key: "fish", count: 4 },
            { reaction_key: "coffee", count: 2 },
          ],
        } as never,
      ],
      state,
    );

    const extras = (state.extras as Record<string, unknown>)[REACTIONS_EXTRAS_KEY] as {
      counts: Record<string, number>;
    };
    expect(extras.counts).toEqual({ fish: 4, coffee: 2 });

    const islandsCalled: Array<{ name: string; props: Record<string, unknown> }> = [];
    const node = slots.get("entry:after-prose")![0]!({
      mode: "entry",
      url: new URL("https://blog.example.com/post/demo"),
      site: { locale: "zh-CN", defaultLocale: "zh-CN" },
      model: state,
      config: {},
      renderIsland: (call) => {
        islandsCalled.push({ name: call.name, props: call.props });
        return null;
      },
    }) as SsrNode;

    const html = renderNode(node);
    expect(html).toContain("rin-reactions");
    expect(html).toContain("🐟");
    expect(html).toContain(">4<");
    expect(html).toContain("https://example.com/fish");
    expect(html).toContain("&lt;script&gt;hi&lt;/script&gt;");
    expect(html).not.toContain("<script>hi</script>");
    expect(islandsCalled[0]?.name).toBe("reactions:reactions");
    expect(islandsCalled[0]?.props.entryId).toBe(7);

    // Gated off on standalone pages
    const pageNode = slots.get("entry:after-prose")![0]!({
      mode: "entry",
      url: new URL("https://blog.example.com/about"),
      site: { locale: "en", defaultLocale: "en" },
      model: { ...state, entry: { id: 8, slug: "about", type: "page" } },
      config: {},
      renderIsland: () => null,
    });
    expect(pageNode).toBeNull();
  });

  it("keeps 4-locale admin dictionaries in exact key parity", () => {
    const enKeys = Object.keys(REACTIONS_ADMIN_DICTIONARIES.en.reactions).sort();
    for (const locale of ["zh-CN", "zh-TW", "ja"] as const) {
      expect(Object.keys(REACTIONS_ADMIN_DICTIONARIES[locale].reactions).sort()).toEqual(enKeys);
    }
  });
});

function createMockReactionButton(key: string, initialCount: number) {
  const countEl = {
    textContent: String(initialCount),
    hidden: initialCount <= 0,
  };
  const button = {
    dataset: { reactionKey: key },
    querySelector(selector: string) {
      return selector === "[data-rin-reaction-count]" ? countEl : null;
    },
  } as unknown as HTMLButtonElement;
  return { button, countEl };
}

describe("live count hydration under R2 static mirror", () => {
  it("updates stale SSR counts from GET /api/v1/reactions/:entryId with same-origin credentials and skips inFlight keys", async () => {
    const like = createMockReactionButton("like", 2); // optimistic click in flight
    const fire = createMockReactionButton("fire", 1); // stale SSR count
    const love = createMockReactionButton("love", 4); // stale SSR count dropped to 0
    const buttons = [like.button, fire.button, love.button];
    const inFlight = new Set(["like"]);

    const calls: Array<{ url: string; init?: RequestInit }> = [];
    const mockFetch = (async (input: string | URL | Request, init?: RequestInit) => {
      calls.push({ url: String(input), init });
      return new Response(JSON.stringify({ counts: { like: 99, fire: 7 }, total: 106 }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }) as unknown as typeof fetch;

    const ok = await hydrateLiveReactionCounts(
      42,
      (counts) => applyCountsToButtons(buttons, counts, inFlight),
      mockFetch,
    );

    expect(ok).toBe(true);
    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe("/api/v1/reactions/42");
    expect(calls[0]?.init?.credentials).toBe("same-origin");
    // inFlight key must not be overwritten by hydration response
    expect(like.countEl.textContent).toBe("2");
    expect(like.countEl.hidden).toBe(false);
    // stale keys update to live server counts (and omitted key resets to 0 / hidden)
    expect(fire.countEl.textContent).toBe("7");
    expect(fire.countEl.hidden).toBe(false);
    expect(love.countEl.textContent).toBe("0");
    expect(love.countEl.hidden).toBe(true);
  });

  it("ignores network errors and non-OK responses silently without mutating counts", async () => {
    const like = createMockReactionButton("like", 3);
    const buttons = [like.button];
    const inFlight = new Set<string>();

    const failingFetch = (async () => {
      throw new Error("network down");
    }) as unknown as typeof fetch;
    expect(
      await hydrateLiveReactionCounts(
        42,
        (counts) => applyCountsToButtons(buttons, counts, inFlight),
        failingFetch,
      ),
    ).toBe(false);
    expect(like.countEl.textContent).toBe("3");

    const httpErrorFetch = (async () =>
      new Response("error", { status: 503 })) as unknown as typeof fetch;
    expect(
      await hydrateLiveReactionCounts(
        42,
        (counts) => applyCountsToButtons(buttons, counts, inFlight),
        httpErrorFetch,
      ),
    ).toBe(false);
    expect(like.countEl.textContent).toBe("3");
  });
});

describe("reactions security regressions", () => {
  it("rejects credentialed tip URLs", async () => {
    const { isSafeHttpUrl } = await import("../lib/types.ts");
    expect(isSafeHttpUrl("https://user:pass@example.com/tip")).toBe(false);
    expect(isSafeHttpUrl("https://example.com/tip")).toBe(true);
  });
});

describe("reactions D1 resilience", () => {
  it("returns default config on missing site_settings table and propagates non-schema D1 errors", async () => {
    const missingTableDb = {
      prepare: () => ({
        bind: () => ({
          first: async () => {
            throw new Error("no such table: site_settings");
          },
        }),
      }),
    } as unknown as D1Database;
    expect(await readReactionsConfig(missingTableDb)).toEqual(DEFAULT_REACTIONS_CONFIG);

    const brokenDb = {
      prepare: () => ({
        bind: () => ({
          first: async () => {
            throw new Error("connection reset");
          },
        }),
      }),
    } as unknown as D1Database;
    await expect(readReactionsConfig(brokenDb)).rejects.toThrow("connection reset");
  });

  it("degrades PUT /config to 503 with X-Rin-Degraded and X-Rin-Skip-D1-Bookmark on D1 read-only or quota errors", async () => {
    const quotaErrors = [
      new Error("D1_ERROR: daily row write limit exceeded"),
      new Error("SQLITE_READONLY: attempt to write a readonly database"),
    ];
    const origWarn = console.warn;
    const warnings: unknown[][] = [];
    console.warn = (...args: unknown[]) => {
      warnings.push(args);
    };
    const payload = {
      enabledOnPosts: true,
      enabledOnPages: false,
      preset: "feed",
      promptText: "Leave a reaction",
      tipUrl: "https://example.com/tip",
      tipLabel: "Tip",
    };

    try {
      for (const failure of quotaErrors) {
        const db = {
          prepare: () => ({
            bind: () => ({
              first: async () => null,
              all: async () => {
                throw failure;
              },
              run: async () => {
                throw failure;
              },
            }),
          }),
          batch: async () => {
            throw failure;
          },
        } as unknown as D1Database;
        const app = createTestApp(db, "admin");

        const res = await app.fetch(
          new Request("http://test/v1/admin/reactions/config", {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(payload),
          }),
        );
        expect(res.status).toBe(503);
        expect(res.headers.get("X-Rin-Skip-D1-Bookmark")).toBe("1");
        expect(res.headers.get("X-Rin-Degraded")).toBe("d1-write-quota");
        expect(res.headers.get("Cache-Control")).toBe("no-store");
        const body = (await res.json()) as {
          error: { code: string; message: string; messageKey?: string };
        };
        expect(body.error.code).toBe("SERVICE_UNAVAILABLE");
        expect(body.error.messageKey).toBe("common.d1QuotaExceeded");
      }
      expect(warnings.length).toBe(quotaErrors.length);

      // Non-quota errors must still propagate instead of degrading silently
      const unexpectedDb = {
        prepare: () => ({
          bind: () => ({
            first: async () => null,
            all: async () => {
              throw new Error("boom");
            },
            run: async () => {
              throw new Error("boom");
            },
          }),
        }),
        batch: async () => {
          throw new Error("boom");
        },
      } as unknown as D1Database;
      const unexpectedRes = await createTestApp(unexpectedDb, "admin").fetch(
        new Request("http://test/v1/admin/reactions/config", {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        }),
      );
      expect(unexpectedRes.status).toBe(500);
      expect(unexpectedRes.headers.get("X-Rin-Degraded")).toBeNull();
    } finally {
      console.warn = origWarn;
    }
  });

  it("returns empty counts on missing entry_reactions table and rethrows other errors", async () => {
    const { d1 } = createSqliteD1({ withMigrations: false });
    expect(await readEntryReactionCounts(d1, 123)).toEqual({});

    const app = createTestApp(d1, null);
    const getRes = await app.fetch(new Request("http://test/v1/reactions/123"));
    expect(getRes.status).toBe(200);
    expect(await getRes.json()).toEqual({
      counts: {},
      total: 0,
      config: DEFAULT_REACTIONS_CONFIG,
    });

    const brokenDb = {
      prepare: () => ({
        bind: () => ({
          all: async () => {
            throw new Error("connection reset");
          },
        }),
      }),
    } as unknown as D1Database;
    await expect(readEntryReactionCounts(brokenDb, 123)).rejects.toThrow("connection reset");
  });

  it("degrades POST /toggle to 503 with X-Rin-Degraded and no-store on D1 read-only or quota errors", async () => {
    const quotaErrors = [
      new Error("D1_ERROR: daily row write limit exceeded"),
      new Error("SQLITE_READONLY: attempt to write a readonly database"),
    ];
    const origWarn = console.warn;
    const warnings: unknown[][] = [];
    console.warn = (...args: unknown[]) => {
      warnings.push(args);
    };

    try {
      for (const failure of quotaErrors) {
        const db = {
          prepare: () => ({
            bind: () => ({
              first: async () => null,
              all: async () => {
                throw failure;
              },
              run: async () => {
                throw failure;
              },
            }),
          }),
          batch: async () => {
            throw failure;
          },
        } as unknown as D1Database;
        const app = createTestApp(db, null);

        const res = await app.fetch(
          new Request("http://test/v1/reactions/toggle", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ entryId: 101, reactionKey: "like", action: "add" }),
          }),
        );
        expect(res.status).toBe(503);
        expect(res.headers.get("X-Rin-Skip-D1-Bookmark")).toBe("1");
        expect(res.headers.get("X-Rin-Degraded")).toBe("d1-write-quota");
        expect(res.headers.get("Cache-Control")).toBe("no-store");
        const body = (await res.json()) as {
          error: { code: string; message: string; messageKey?: string };
        };
        expect(body.error.code).toBe("SERVICE_UNAVAILABLE");
        expect(body.error.messageKey).toBe("common.d1QuotaExceeded");
        expect(typeof body.error.message).toBe("string");
        expect(body.error.message.length).toBeGreaterThan(0);
      }
      expect(warnings.length).toBe(quotaErrors.length);

      // Non-quota errors must still propagate instead of degrading silently
      const unexpectedDb = {
        prepare: () => ({
          bind: () => ({
            first: async () => null,
            all: async () => {
              throw new Error("boom");
            },
            run: async () => {
              throw new Error("boom");
            },
          }),
        }),
        batch: async () => {
          throw new Error("boom");
        },
      } as unknown as D1Database;
      const unexpectedRes = await createTestApp(unexpectedDb, null).fetch(
        new Request("http://test/v1/reactions/toggle", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ entryId: 101, reactionKey: "like", action: "add" }),
        }),
      );
      expect(unexpectedRes.status).toBe(500);
      expect(unexpectedRes.headers.get("X-Rin-Degraded")).toBeNull();
    } finally {
      console.warn = origWarn;
    }
  });
});
