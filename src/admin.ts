import { defineAdminPlugin } from "@openrin/plugin-kernel/admin";
import { defineAsyncComponent } from "vue";
import { loadReactionsAdminLocale } from "./i18n/admin-async.ts";

const ReactionsSettingsSection = defineAsyncComponent(
  () => import("./admin/ReactionsSettingsSection.vue"),
);

const TopReactionsWidget = defineAsyncComponent(
  () => import("./admin/TopReactionsWidget.vue"),
);

export const reactionsAdminPlugin = defineAdminPlugin({
  id: "reactions",
  inject: ["admin"],
  apply(ctx) {
    const admin = ctx.require("admin");
    ctx.onDispose(admin.addLocaleLoader(loadReactionsAdminLocale));
    ctx.onDispose(
      admin.addSlot("settings:sections", {
        id: "reactions-settings",
        component: ReactionsSettingsSection,
        order: 30,
      }),
    );
    ctx.onDispose(
      admin.addSlot("dashboard:widgets", {
        id: "reactions:top",
        component: TopReactionsWidget,
        order: 20,
      }),
    );
  },
});

export default reactionsAdminPlugin;
