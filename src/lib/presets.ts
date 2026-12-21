export type ReactionPresetId = "geek" | "feed" | "minimal";

export interface ReactionItemDef {
  readonly key: string;
  readonly emoji: string;
  readonly labels: Readonly<{
    readonly en: string;
    readonly "zh-CN": string;
    readonly "zh-TW": string;
    readonly ja: string;
  }>;
}

export const REACTION_PRESET_IDS: readonly ReactionPresetId[] = ["geek", "feed", "minimal"];

export const REACTION_PRESETS: Readonly<Record<ReactionPresetId, readonly ReactionItemDef[]>> = {
  geek: [
    {
      key: "like",
      emoji: "👍",
      labels: { en: "Like", "zh-CN": "赞一个", "zh-TW": "讚一個", ja: "いいね" },
    },
    {
      key: "fire",
      emoji: "🔥",
      labels: { en: "Fire", "zh-CN": "超燃", "zh-TW": "超燃", ja: "熱い" },
    },
    {
      key: "insight",
      emoji: "💡",
      labels: { en: "Insightful", "zh-CN": "受启发", "zh-TW": "受啟發", ja: "学び" },
    },
    {
      key: "celebrate",
      emoji: "🎉",
      labels: { en: "Celebrate", "zh-CN": "太棒了", "zh-TW": "太棒了", ja: "最高" },
    },
    {
      key: "love",
      emoji: "❤️",
      labels: { en: "Love", "zh-CN": "喜欢", "zh-TW": "喜歡", ja: "好き" },
    },
  ],
  feed: [
    {
      key: "fish",
      emoji: "🐟",
      labels: {
        en: "Treat Fish",
        "zh-CN": "投喂小鱼干",
        "zh-TW": "投餵小魚乾",
        ja: "お魚をあげる",
      },
    },
    {
      key: "coffee",
      emoji: "☕",
      labels: { en: "Buy Coffee", "zh-CN": "请喝咖啡", "zh-TW": "請喝咖啡", ja: "コーヒー" },
    },
    {
      key: "star",
      emoji: "⭐",
      labels: { en: "Recommend", "zh-CN": "收藏安利", "zh-TW": "收藏安利", ja: "おすすめ" },
    },
    {
      key: "heart",
      emoji: "💖",
      labels: { en: "Love", "zh-CN": "喜欢", "zh-TW": "喜歡", ja: "好き" },
    },
    {
      key: "clap",
      emoji: "👏",
      labels: { en: "Clap", "zh-CN": "鼓掌", "zh-TW": "鼓掌", ja: "拍手" },
    },
  ],
  minimal: [
    {
      key: "love",
      emoji: "❤️",
      labels: { en: "Love", "zh-CN": "喜欢", "zh-TW": "喜歡", ja: "好き" },
    },
    {
      key: "like",
      emoji: "👍",
      labels: { en: "Like", "zh-CN": "赞", "zh-TW": "讚", ja: "いいね" },
    },
    {
      key: "spark",
      emoji: "✨",
      labels: { en: "Sparkle", "zh-CN": "精彩", "zh-TW": "精彩", ja: "素敵" },
    },
  ],
};

export const DEFAULT_PROMPT_BY_LOCALE = {
  en: "Did you enjoy this post? Leave a reaction.",
  "zh-CN": "觉得这篇文章不错？点个表情鼓励一下吧",
  "zh-TW": "覺得這篇文章不錯？點個表情鼓勵一下吧",
  ja: "この記事はいかがでしたか？リアクションを残してみましょう",
} as const;

export const DEFAULT_TIP_LABEL_BY_LOCALE = {
  en: "Support",
  "zh-CN": "投喂 / 支持",
  "zh-TW": "投餵 / 支持",
  ja: "応援する",
} as const;

export function normalizeReactionLocale(
  locale: string | undefined,
): keyof ReactionItemDef["labels"] {
  const lower = (locale ?? "").toLowerCase();
  if (lower.startsWith("zh-tw") || lower.startsWith("zh-hk") || lower.startsWith("zh-hant")) {
    return "zh-TW";
  }
  if (lower.startsWith("zh")) return "zh-CN";
  if (lower.startsWith("ja")) return "ja";
  return "en";
}

export function getPresetItems(preset: ReactionPresetId): readonly ReactionItemDef[] {
  return REACTION_PRESETS[preset] ?? REACTION_PRESETS.geek;
}

export function getReactionLabel(item: ReactionItemDef, locale: string | undefined): string {
  return item.labels[normalizeReactionLocale(locale)];
}

export function getDefaultPromptText(locale: string | undefined): string {
  return DEFAULT_PROMPT_BY_LOCALE[normalizeReactionLocale(locale)];
}

export function getDefaultTipLabel(locale: string | undefined): string {
  return DEFAULT_TIP_LABEL_BY_LOCALE[normalizeReactionLocale(locale)];
}

export function isReactionKeyInPreset(preset: ReactionPresetId, key: string): boolean {
  return getPresetItems(preset).some((item) => item.key === key);
}
