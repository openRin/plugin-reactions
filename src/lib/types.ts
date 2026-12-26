import * as v from "@openrin/contracts/validate";
import { REACTION_PRESET_IDS, type ReactionPresetId } from "./presets.ts";

export const REACTIONS_SETTING_KEY = "reactions.config";
export const REACTIONS_EXTRAS_KEY = "reactions";
export const REACTIONS_MAX_PROMPT_LENGTH = 120;
export const REACTIONS_MAX_TIP_URL_LENGTH = 512;
export const REACTIONS_MAX_TIP_LABEL_LENGTH = 40;
export const REACTIONS_MAX_KEY_LENGTH = 32;

export interface ReactionsConfig {
  readonly enabledOnPosts: boolean;
  readonly enabledOnPages: boolean;
  readonly preset: ReactionPresetId;
  readonly promptText: string;
  readonly tipUrl: string;
  readonly tipLabel: string;
}

export const DEFAULT_REACTIONS_CONFIG: ReactionsConfig = {
  enabledOnPosts: true,
  enabledOnPages: false,
  preset: "geek",
  promptText: "",
  tipUrl: "",
  tipLabel: "",
};

export interface ReactionsCountsMap {
  readonly [reactionKey: string]: number;
}

export interface ReactionsSsrExtras {
  readonly config: ReactionsConfig;
  readonly counts: Record<string, number>;
}

export interface TopReactedEntryDTO {
  readonly entryId: number;
  readonly slug: string | null;
  readonly type: "post" | "page";
  readonly status: string | null;
  readonly publishedAt?: string | null;
  readonly title: string;
  readonly totalCount: number;
  readonly counts: Record<string, number>;
  readonly updatedAt: string;
}

export function isSafeHttpUrl(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    return (
      (parsed.protocol === "http:" || parsed.protocol === "https:") &&
      !parsed.username &&
      !parsed.password
    );
  } catch {
    return false;
  }
}

export function isOptionalSafeHttpUrl(raw: string): boolean {
  return raw.trim() === "" || isSafeHttpUrl(raw);
}

export function isReactionPresetId(value: unknown): value is ReactionPresetId {
  return typeof value === "string" && (REACTION_PRESET_IDS as readonly string[]).includes(value);
}

export const ReactionsConfigSchema = v.object({
  enabledOnPosts: v.boolean(),
  enabledOnPages: v.boolean(),
  preset: v.picklist(["geek", "feed", "minimal"]),
  promptText: v.pipe(v.string(), v.trim(), v.maxLength(REACTIONS_MAX_PROMPT_LENGTH)),
  tipUrl: v.pipe(
    v.string(),
    v.trim(),
    v.maxLength(REACTIONS_MAX_TIP_URL_LENGTH),
    v.check(isOptionalSafeHttpUrl, "Only http:// or https:// URLs are allowed"),
  ),
  tipLabel: v.pipe(v.string(), v.trim(), v.maxLength(REACTIONS_MAX_TIP_LABEL_LENGTH)),
});

export type ReactionsConfigInput = v.InferOutput<typeof ReactionsConfigSchema>;

export const ToggleReactionSchema = v.object({
  entryId: v.pipe(v.number(), v.integer(), v.minValue(1)),
  reactionKey: v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(REACTIONS_MAX_KEY_LENGTH)),
  action: v.optional(v.picklist(["add", "remove"])),
});

export type ToggleReactionInput = v.InferOutput<typeof ToggleReactionSchema>;

export function normalizeReactionsConfig(raw: unknown): ReactionsConfig {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return DEFAULT_REACTIONS_CONFIG;
  }
  const r = raw as Record<string, unknown>;
  const preset: ReactionPresetId = isReactionPresetId(r.preset) ? r.preset : "geek";
  const promptText =
    typeof r.promptText === "string"
      ? r.promptText.trim().slice(0, REACTIONS_MAX_PROMPT_LENGTH)
      : "";
  const rawTipUrl =
    typeof r.tipUrl === "string" ? r.tipUrl.trim().slice(0, REACTIONS_MAX_TIP_URL_LENGTH) : "";
  const tipUrl = isSafeHttpUrl(rawTipUrl) ? rawTipUrl : "";
  const tipLabel =
    typeof r.tipLabel === "string"
      ? r.tipLabel.trim().slice(0, REACTIONS_MAX_TIP_LABEL_LENGTH)
      : "";
  return {
    enabledOnPosts:
      typeof r.enabledOnPosts === "boolean"
        ? r.enabledOnPosts
        : DEFAULT_REACTIONS_CONFIG.enabledOnPosts,
    enabledOnPages:
      typeof r.enabledOnPages === "boolean"
        ? r.enabledOnPages
        : DEFAULT_REACTIONS_CONFIG.enabledOnPages,
    preset,
    promptText,
    tipUrl,
    tipLabel,
  };
}

export function parseReactionsConfigJson(rawJson: string | null | undefined): ReactionsConfig {
  if (!rawJson) return DEFAULT_REACTIONS_CONFIG;
  try {
    return normalizeReactionsConfig(JSON.parse(rawJson));
  } catch {
    return DEFAULT_REACTIONS_CONFIG;
  }
}

export function hasReactionsConfigShape(value: unknown): value is Partial<ReactionsConfig> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const r = value as Record<string, unknown>;
  return (
    typeof r.enabledOnPosts === "boolean" ||
    typeof r.enabledOnPages === "boolean" ||
    isReactionPresetId(r.preset) ||
    typeof r.promptText === "string" ||
    typeof r.tipUrl === "string" ||
    typeof r.tipLabel === "string"
  );
}

export function sumCounts(counts: Readonly<Record<string, number>>): number {
  let total = 0;
  for (const val of Object.values(counts)) {
    if (typeof val === "number" && Number.isFinite(val) && val > 0) {
      total += val;
    }
  }
  return total;
}

export function rowsToCountsMap(
  rows: readonly { readonly reaction_key: string; readonly count: number }[],
): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const row of rows) {
    if (typeof row.reaction_key === "string" && row.reaction_key.length > 0) {
      const value = Math.max(0, Math.floor(Number(row.count ?? 0)));
      if (value > 0) counts[row.reaction_key] = value;
    }
  }
  return counts;
}
