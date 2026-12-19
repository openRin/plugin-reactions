import type { TranslationSections } from "@openrin/i18n/async";
import type {} from "./index.ts";

export async function loadReactionsAdminLocale(locale: string): Promise<TranslationSections> {
  switch (locale) {
    case "zh-TW":
      return (await import("./dictionaries/zh-TW.ts")).reactionsAdmin;
    case "en":
      return (await import("./dictionaries/en.ts")).reactionsAdmin;
    case "ja":
      return (await import("./dictionaries/ja.ts")).reactionsAdmin;
    default:
      return (await import("./dictionaries/zh-CN.ts")).reactionsAdmin;
  }
}
