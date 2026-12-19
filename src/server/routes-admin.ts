import { Router } from "@openrin/contracts/router";
import type { ServerEnv } from "@openrin/server";
import { requireAnyPermission, requirePermission } from "@openrin/server/auth";
import { setCacheScope } from "@openrin/server/cache-scope";
import { validateJson } from "@openrin/server/errors";
import { type ReactionsConfigInput, ReactionsConfigSchema } from "../lib/types.ts";
import { registerReactionsServerErrors } from "./errors.ts";
import {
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
      const saved = await writeReactionsConfig(c.get("rawDb"), input);
      setCacheScope(c, "full");
      return c.json(saved);
    },
  );

  app.get(
    "/top",
    requireAnyPermission(["site:manage", "entries:manage:any"]),
    async (c) => {
      const rawLimit = Number.parseInt(c.req.query("limit") ?? "10", 10);
      const limit = Number.isFinite(rawLimit) ? rawLimit : 10;
      const items = await readTopReactedEntries(c.get("rawDb"), limit);
      return c.json({ items });
    },
  );

  return app;
}
