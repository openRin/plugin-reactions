/** @jsxImportSource @openrin/jsx */
import { defineSsrPlugin, type SsrRegistryService } from "@openrin/plugin-kernel/ssr";
import { Icon } from "@openrin/ui/ssr";
import { Heart } from "lucide";
import {
  getDefaultPromptText,
  getDefaultTipLabel,
  getPresetItems,
  getReactionLabel,
} from "./lib/presets.ts";
import {
  DEFAULT_REACTIONS_CONFIG,
  hasReactionsConfigShape,
  isSafeHttpUrl,
  normalizeReactionsConfig,
  parseReactionsConfigJson,
  REACTIONS_EXTRAS_KEY,
  REACTIONS_SETTING_KEY,
  type ReactionsSsrExtras,
  rowsToCountsMap,
} from "./lib/types.ts";

interface SsrEntryShape {
  readonly id?: number;
  readonly slug?: string;
  readonly type?: string;
}

interface SsrSiteShape {
  readonly locale?: string;
  readonly defaultLocale?: string;
  readonly reactions?: unknown;
}

function resolveExtras(
  model: Record<string, unknown>,
  site: SsrSiteShape,
  pluginConfig: Record<string, unknown>,
): ReactionsSsrExtras {
  const extras =
    model.extras && typeof model.extras === "object"
      ? (model.extras as Record<string, unknown>)
      : undefined;

  const entryExtras = extras?.[REACTIONS_EXTRAS_KEY];
  if (entryExtras && typeof entryExtras === "object" && !Array.isArray(entryExtras)) {
    const rec = entryExtras as { config?: unknown; counts?: unknown };
    const config = hasReactionsConfigShape(rec.config)
      ? normalizeReactionsConfig(rec.config)
      : hasReactionsConfigShape(pluginConfig)
        ? normalizeReactionsConfig(pluginConfig)
        : DEFAULT_REACTIONS_CONFIG;
    const counts =
      rec.counts && typeof rec.counts === "object" && !Array.isArray(rec.counts)
        ? (rec.counts as Record<string, number>)
        : {};
    return { config, counts };
  }

  const fallbackCfg = [model[REACTIONS_EXTRAS_KEY], site.reactions, pluginConfig].find(
    hasReactionsConfigShape,
  );
  return {
    config: fallbackCfg ? normalizeReactionsConfig(fallbackCfg) : DEFAULT_REACTIONS_CONFIG,
    counts: {},
  };
}

export const reactionsSsrPlugin = defineSsrPlugin({
  id: "reactions",
  inject: ["ssr"],
  apply(ctx) {
    const ssr = ctx.require("ssr") as SsrRegistryService;

    ctx.onDispose(
      ssr.extendPageBatch("entry", ({ db, params }) => {
        const subQuery = typeof params.subQuery === "string" ? params.subQuery : undefined;
        const bindArgs = Array.isArray(params.bindArgs) ? params.bindArgs : undefined;

        const statements = [
          db
            .prepare("SELECT value_json FROM site_settings WHERE key = ? LIMIT 1")
            .bind(REACTIONS_SETTING_KEY),
        ];

        if (subQuery && bindArgs) {
          statements.push(
            db
              .prepare(
                `SELECT reaction_key, count FROM entry_reactions WHERE entry_id = ${subQuery}`,
              )
              .bind(...bindArgs),
          );
        }

        return {
          statements,
          parse(results, state) {
            const cfgRow = results[0]?.results?.[0] as { value_json?: string } | undefined;
            const config = parseReactionsConfigJson(cfgRow?.value_json);
            const countRows = (results[1]?.results ?? []) as Array<{
              reaction_key: string;
              count: number;
            }>;
            const counts = rowsToCountsMap(countRows);
            const extras =
              state.extras && typeof state.extras === "object"
                ? (state.extras as Record<string, unknown>)
                : {};
            extras[REACTIONS_EXTRAS_KEY] = { config, counts } satisfies ReactionsSsrExtras;
            state.extras = extras;
          },
        };
      }),
    );

    ctx.onDispose(
      ssr.addSlot("entry:after-prose", ({ mode, site, model, renderIsland, config }) => {
        if (mode !== "entry") return null;

        const entry = model.entry as SsrEntryShape | undefined;
        const entryId =
          typeof entry?.id === "number" && Number.isInteger(entry.id) && entry.id > 0
            ? entry.id
            : null;
        if (!entryId) return null;

        const siteView = site as SsrSiteShape;
        const { config: reactionsConfig, counts } = resolveExtras(model, siteView, config);
        const entryType: "post" | "page" = entry?.type === "page" ? "page" : "post";
        const enabled =
          entryType === "page" ? reactionsConfig.enabledOnPages : reactionsConfig.enabledOnPosts;
        if (!enabled) return null;

        const locale = siteView.locale ?? siteView.defaultLocale ?? "en";
        const prompt = reactionsConfig.promptText || getDefaultPromptText(locale);
        const items = getPresetItems(reactionsConfig.preset);
        const showTip = Boolean(reactionsConfig.tipUrl && isSafeHttpUrl(reactionsConfig.tipUrl));
        const tipLabel = reactionsConfig.tipLabel || getDefaultTipLabel(locale);

        return (
          <section
            class="rin-reactions"
            data-rin-reactions=""
            data-entry-id={String(entryId)}
            aria-label={prompt}
          >
            {prompt ? <p class="rin-reactions-prompt">{prompt}</p> : null}
            <fieldset class="rin-reactions-list">
              {items.map((item) => {
                const count = Math.max(0, Math.floor(Number(counts[item.key] ?? 0)));
                const label = getReactionLabel(item, locale);
                return (
                  <button
                    key={item.key}
                    type="button"
                    class="rin-reactions-pill"
                    data-rin-reaction-btn=""
                    data-reaction-key={item.key}
                    data-rin-island-trigger="reactions:reactions"
                    aria-pressed="false"
                    aria-label={label}
                    title={label}
                  >
                    <span class="rin-reactions-emoji" aria-hidden="true">
                      {item.emoji}
                    </span>
                    <span
                      class="rin-reactions-count"
                      data-rin-reaction-count=""
                      hidden={count <= 0}
                    >
                      {count > 0 ? String(count) : "0"}
                    </span>
                  </button>
                );
              })}
              {showTip ? (
                <a
                  class="rin-reactions-pill rin-reactions-tip"
                  href={reactionsConfig.tipUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <Icon icon={Heart} size={14} class="rin-reactions-tip-icon" />
                  <span>{tipLabel}</span>
                </a>
              ) : null}
            </fieldset>
            {renderIsland({
              name: "reactions:reactions",
              hydrate: "idle",
              props: {
                entryId,
                preset: reactionsConfig.preset,
                locale,
                counts,
              },
            })}
          </section>
        );
      }),
    );
  },
});

export default reactionsSsrPlugin;
