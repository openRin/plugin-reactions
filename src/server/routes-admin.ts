import { Router } from "@openrin/contracts/router";
import type { ServerEnv } from "@openrin/server";
import { requireAnyPermission, requirePermission } from "@openrin/server/auth";
import { skipD1Bookmark } from "@openrin/server/d1-session";
import {
  AppError,
  isD1ReadOnlyOrQuotaError,
  localizedErrorPayload,
  validateJson,
} from "@openrin/server/errors";
import { type ReactionsConfigInput, ReactionsConfigSchema } from "../lib/types.ts";
import { registerReactionsServerErrors } from "./errors.ts";
import {
  readPostPermalinkFormat,
  readReactionsConfig,
  readTopReactedEntries,
  writeReactionsConfig,
} from "./storage.ts";

export function createAdminReactionsRoutes() {
  registerReactionsServerErrors();
  const app = new Router<ServerEnv>();

  app.get("/config", requirePermission("site:manage"), async (c) => {
    const config = await readReactionsConfig(c.get("rawDb"));
    return c.json(config);
  });

  app.put(
    "/config",
    requirePermission("site:manage"),
    validateJson(ReactionsConfigSchema, "reactions.invalidConfig"),
    async (c) => {
      const input = c.req.valid<ReactionsConfigInput>("json");
      try {
        const saved = await writeReactionsConfig(c.get("rawDb"), input);
        return c.json(saved);
      } catch (err) {
        if (err instanceof AppError || !isD1ReadOnlyOrQuotaError(err)) {
          throw err;
        }
        console.warn("[reactions] D1 write unavailable; returning 503 for PUT /config:", err);
        skipD1Bookmark(c);
        c.header("Cache-Control", "no-store");
        c.header("X-Rin-Degraded", "d1-write-quota");
        return c.json(
          await localizedErrorPayload(c, "SERVICE_UNAVAILABLE", "common.d1QuotaExceeded"),
          503,
        );
      }
    },
  );

  app.get("/top", requireAnyPermission(["site:manage", "entries:manage:any"]), async (c) => {
    const rawLimit = Number.parseInt(c.req.query("limit") ?? "10", 10);
    const limit = Number.isFinite(rawLimit) ? rawLimit : 10;
    const db = c.get("rawDb");
    const [items, postPermalinkFormat] = await Promise.all([
      readTopReactedEntries(db, limit),
      readPostPermalinkFormat(db),
    ]);
    return c.json({ items, postPermalinkFormat });
  });

  return app;
}
