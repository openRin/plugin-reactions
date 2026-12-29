import { Router } from "@openrin/contracts/router";
import type { ServerEnv } from "@openrin/server";
import { skipD1Bookmark } from "@openrin/server/d1-session";
import {
  AppError,
  isD1ReadOnlyOrQuotaError,
  localizedErrorPayload,
  validateJson,
} from "@openrin/server/errors";
import { rateLimit } from "@openrin/server/rate-limit";
import { parseIdParam } from "@openrin/server/utils";
import { isReactionKeyInPreset } from "../lib/presets.ts";
import { sumCounts, type ToggleReactionInput, ToggleReactionSchema } from "../lib/types.ts";
import { registerReactionsServerErrors } from "./errors.ts";
import {
  computeVoterHash,
  extractClientIp,
  getUtcCutoffDayBucket,
  getUtcDayBucket,
  resolveVoterHashSalt,
} from "./hash.ts";
import { readEntryReactionCounts, readReactionsConfig, toggleReactionVote } from "./storage.ts";

export function createPublicReactionsRoutes() {
  registerReactionsServerErrors();
  const app = new Router<ServerEnv>();

  app.get("/:entryId", async (c) => {
    const entryId = parseIdParam(c, "entryId", "reactions.invalidEntryId", { min: 1 });
    const db = c.get("rawDb");
    const [config, counts] = await Promise.all([
      readReactionsConfig(db),
      readEntryReactionCounts(db, entryId),
    ]);
    c.header("Cache-Control", "no-store");
    return c.json({
      counts,
      total: sumCounts(counts),
      config,
    });
  });

  app.post(
    "/toggle",
    rateLimit({ scope: "reactions:toggle", limit: 60, windowSec: 60 }),
    validateJson(ToggleReactionSchema, "reactions.invalidPayload"),
    async (c) => {
      skipD1Bookmark(c);

      const db = c.get("rawDb");
      const input = c.req.valid<ToggleReactionInput>("json");
      const config = await readReactionsConfig(db);

      if (!isReactionKeyInPreset(config.preset, input.reactionKey)) {
        throw new AppError("VALIDATION_ERROR", 400, "reactions.invalidReactionKey");
      }

      const ip = extractClientIp(c.req.raw.headers);
      const ua = c.req.header("user-agent") ?? "";
      const now = new Date();
      const dayBucket = getUtcDayBucket(now);
      const cutoffDayBucket = getUtcCutoffDayBucket(7, now);
      const salt = await resolveVoterHashSalt(db, c.env);
      const voterHash = await computeVoterHash(ip, ua, dayBucket, salt);

      let result: Awaited<ReturnType<typeof toggleReactionVote>>;
      try {
        result = await toggleReactionVote(db, {
          entryId: input.entryId,
          reactionKey: input.reactionKey,
          voterHash,
          dayBucket,
          cutoffDayBucket,
          action: input.action,
          nowIso: now.toISOString(),
          prune: Math.random() < 0.05,
          enabledOnPosts: config.enabledOnPosts,
          enabledOnPages: config.enabledOnPages,
        });
      } catch (err) {
        if (err instanceof AppError || !isD1ReadOnlyOrQuotaError(err)) {
          throw err;
        }
        console.warn("[reactions] D1 write unavailable; returning 503 for POST /toggle:", err);
        c.header("Cache-Control", "no-store");
        c.header("X-Rin-Degraded", "d1-write-quota");
        return c.json(
          await localizedErrorPayload(c, "SERVICE_UNAVAILABLE", "common.d1QuotaExceeded"),
          503,
        );
      }

      if ("rejected" in result) {
        if (result.rejected === "not_found") {
          throw new AppError("NOT_FOUND", 404, "reactions.invalidReactionKey");
        }
        throw new AppError("FORBIDDEN", 403, "reactions.invalidReactionKey");
      }

      c.header("Cache-Control", "no-store");
      return c.json(result);
    },
  );

  return app;
}
