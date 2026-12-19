import {
  type AssertExactDictionary,
  type FlattenDictionaryKeys,
  registerTranslations,
} from "@openrin/i18n";
import { reactionsAdmin as enAdmin } from "./dictionaries/en.ts";
import { reactionsAdmin as jaAdmin } from "./dictionaries/ja.ts";
import { reactionsAdmin as zhCNAdmin } from "./dictionaries/zh-CN.ts";
import { reactionsAdmin as zhTWAdmin } from "./dictionaries/zh-TW.ts";

type _ExactZhCNAdmin = AssertExactDictionary<typeof enAdmin, typeof zhCNAdmin>;
type _ExactZhTWAdmin = AssertExactDictionary<typeof enAdmin, typeof zhTWAdmin>;
type _ExactJaAdmin = AssertExactDictionary<typeof enAdmin, typeof jaAdmin>;
void (null as unknown as _ExactZhCNAdmin | _ExactZhTWAdmin | _ExactJaAdmin);

export type ReactionsTranslationKey = FlattenDictionaryKeys<typeof enAdmin>;

type ReactionsKeyMap = {
  readonly [K in ReactionsTranslationKey]: true;
};

declare module "@openrin/i18n" {
  interface I18nKeyRegistry extends ReactionsKeyMap {}
}

let registered = false;

export function registerReactionsI18n(): void {
  if (registered) return;
  registered = true;
  registerTranslations("en", enAdmin);
  registerTranslations("zh-CN", zhCNAdmin);
  registerTranslations("zh-TW", zhTWAdmin);
  registerTranslations("ja", jaAdmin);
}

export const REACTIONS_ADMIN_DICTIONARIES = {
  en: enAdmin,
  "zh-CN": zhCNAdmin,
  "zh-TW": zhTWAdmin,
  ja: jaAdmin,
} as const;
