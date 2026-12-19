import { defineServerPlugin } from "@openrin/plugin-kernel/server";
import { REACTIONS_MIGRATIONS, REACTIONS_OWNED_TABLES } from "./migrations.ts";
import { registerReactionsServerErrors } from "./server/errors.ts";

registerReactionsServerErrors();

export { REACTIONS_MIGRATIONS };

export const reactionsServerPlugin = defineServerPlugin({
  id: "reactions",
  name: "Post Reactions",
  description: "Lightweight emoji post reactions & tipping pill bar with zero-extra-RTT SSR",
  defaultEnabled: true,
  ownedTables: REACTIONS_OWNED_TABLES,
  migrations: REACTIONS_MIGRATIONS,
  inject: { required: ["router"] },
  apply(ctx) {
    registerReactionsServerErrors();
    const router = ctx.require("router");
    ctx.onDispose(
      router.lazy("/v1/reactions", () =>
        import("./server/routes-public.ts").then((m) => m.createPublicReactionsRoutes()),
      ),
    );
    ctx.onDispose(
      router.lazy("/v1/admin/reactions", () =>
        import("./server/routes-admin.ts").then((m) => m.createAdminReactionsRoutes()),
      ),
    );
  },
});

export default reactionsServerPlugin;
