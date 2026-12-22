import { Router } from "@openrin/contracts/router";
import type { ServerEnv } from "@openrin/server";
import { AppError, validateJson } from "@openrin/server/errors";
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
      c.header("X-Rin-Skip-D1-Bookmark", "1");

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
      const voterHash = await computeVoterHash(ip, ua, dayBucket);

      const result = await toggleReactionVote(db, {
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
