import type { SupportedLocale } from "@openrin/contracts/lite";
import type { AssertExactFlatKeys } from "@openrin/i18n";
import { registerServerErrors } from "@openrin/i18n/errors";

const REACTIONS_ERRORS_EN = {
  "reactions.invalidEntryId": "Invalid entry ID",
  "reactions.invalidPayload": "Invalid reaction request payload",
  "reactions.invalidReactionKey": "Reaction key is not part of the active preset",
  "reactions.invalidConfig": "Invalid reactions configuration",
} as const;

export type ReactionsServerErrorKey = keyof typeof REACTIONS_ERRORS_EN;

const REACTIONS_ERRORS_ZH_CN = {
  "reactions.invalidEntryId": "无效的文章 ID",
  "reactions.invalidPayload": "表情互动请求参数无效",
  "reactions.invalidReactionKey": "该表情不在当前启用的表情包中",
  "reactions.invalidConfig": "表情互动配置参数无效",
} as const;

const REACTIONS_ERRORS_ZH_TW = {
  "reactions.invalidEntryId": "無效的文章 ID",
  "reactions.invalidPayload": "表情互動請求參數無效",
  "reactions.invalidReactionKey": "該表情不在目前啟用的表情包中",
  "reactions.invalidConfig": "表情互動設定參數無效",
} as const;

const REACTIONS_ERRORS_JA = {
  "reactions.invalidEntryId": "無効な記事 ID です",
  "reactions.invalidPayload": "リアクションリクエストのパラメータが無効です",
  "reactions.invalidReactionKey": "このリアクションは現在のプリセットに含まれていません",
  "reactions.invalidConfig": "リアクション設定パラメータが無効です",
} as const;

type _AssertZhCnErrors = AssertExactFlatKeys<
  typeof REACTIONS_ERRORS_EN,
  typeof REACTIONS_ERRORS_ZH_CN
>;
type _AssertZhTwErrors = AssertExactFlatKeys<
  typeof REACTIONS_ERRORS_EN,
  typeof REACTIONS_ERRORS_ZH_TW
>;
type _AssertJaErrors = AssertExactFlatKeys<
  typeof REACTIONS_ERRORS_EN,
  typeof REACTIONS_ERRORS_JA
>;

export type _ReactionsServerErrorParityChecked = [
  _AssertZhCnErrors,
  _AssertZhTwErrors,
  _AssertJaErrors,
];

declare module "@openrin/i18n" {
  interface ServerErrorKeyRegistry extends Record<ReactionsServerErrorKey, true> {}
}

export const REACTIONS_SERVER_ERRORS: Record<
  SupportedLocale,
  Record<ReactionsServerErrorKey, string>
> = {
  en: REACTIONS_ERRORS_EN,
  "zh-CN": REACTIONS_ERRORS_ZH_CN,
  "zh-TW": REACTIONS_ERRORS_ZH_TW,
  ja: REACTIONS_ERRORS_JA,
};

let registered = false;

export function registerReactionsServerErrors(): void {
  if (registered) return;
  registered = true;
  registerServerErrors("en", REACTIONS_ERRORS_EN);
  registerServerErrors("zh-CN", REACTIONS_ERRORS_ZH_CN);
  registerServerErrors("zh-TW", REACTIONS_ERRORS_ZH_TW);
  registerServerErrors("ja", REACTIONS_ERRORS_JA);
}
