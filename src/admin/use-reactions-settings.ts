import { toastApiError, useAdminI18n } from "@openrin/admin-runtime";
import { toast } from "@openrin/ui";
import { computed, onMounted, ref } from "vue";
import {
  type ReactionPresetId,
  getDefaultPromptText,
  getDefaultTipLabel,
  getPresetItems,
  getReactionLabel,
} from "../lib/presets.ts";
import {
  DEFAULT_REACTIONS_CONFIG,
  type ReactionsConfig,
  isOptionalSafeHttpUrl,
  isReactionPresetId,
  isSafeHttpUrl,
} from "../lib/types.ts";
import { reactionsApi } from "./api.ts";

export function useReactionsSettings() {
  const { locale, t } = useAdminI18n();

  const loading = ref(true);
  const saving = ref(false);
  const enabledOnPosts = ref(DEFAULT_REACTIONS_CONFIG.enabledOnPosts);
  const enabledOnPages = ref(DEFAULT_REACTIONS_CONFIG.enabledOnPages);
  const preset = ref<ReactionPresetId>(DEFAULT_REACTIONS_CONFIG.preset);
  const promptText = ref(DEFAULT_REACTIONS_CONFIG.promptText);
  const tipUrl = ref(DEFAULT_REACTIONS_CONFIG.tipUrl);
  const tipLabel = ref(DEFAULT_REACTIONS_CONFIG.tipLabel);
  const savedSnapshot = ref("");

  function currentSnapshot(): string {
    return JSON.stringify({
      enabledOnPosts: enabledOnPosts.value,
      enabledOnPages: enabledOnPages.value,
      preset: preset.value,
      promptText: promptText.value.trim(),
      tipUrl: tipUrl.value.trim(),
      tipLabel: tipLabel.value.trim(),
    });
  }

  function applyConfig(cfg: ReactionsConfig) {
    enabledOnPosts.value = Boolean(cfg.enabledOnPosts);
    enabledOnPages.value = Boolean(cfg.enabledOnPages);
    preset.value = isReactionPresetId(cfg.preset) ? cfg.preset : "geek";
    promptText.value = cfg.promptText ?? "";
    tipUrl.value = cfg.tipUrl ?? "";
    tipLabel.value = cfg.tipLabel ?? "";
    savedSnapshot.value = currentSnapshot();
  }

  const tipUrlError = computed(() =>
    tipUrl.value.trim() && !isOptionalSafeHttpUrl(tipUrl.value)
      ? t("reactions.tipUrlInvalid")
      : undefined,
  );

  const isDirty = computed(
    () => Boolean(savedSnapshot.value) && currentSnapshot() !== savedSnapshot.value,
  );

  const isActive = computed(() => enabledOnPosts.value || enabledOnPages.value);

  const presetOptions = computed(() => [
    { value: "geek", label: t("reactions.presetGeek") },
    { value: "feed", label: t("reactions.presetFeed") },
    { value: "minimal", label: t("reactions.presetMinimal") },
  ]);

  const previewItems = computed(() =>
    getPresetItems(preset.value).map((item) => ({
      key: item.key,
      emoji: item.emoji,
      label: getReactionLabel(item, locale.value),
    })),
  );

  const previewPrompt = computed(
    () => promptText.value.trim() || getDefaultPromptText(locale.value),
  );

  const previewTipVisible = computed(() => isSafeHttpUrl(tipUrl.value));
  const previewTipLabel = computed(
    () => tipLabel.value.trim() || getDefaultTipLabel(locale.value),
  );

  function setPreset(value: string) {
    if (isReactionPresetId(value)) {
      preset.value = value;
    }
  }

  async function handleSave() {
    if (saving.value || !isDirty.value || tipUrlError.value) return;
    saving.value = true;
    try {
      const saved = await reactionsApi.updateConfig({
        enabledOnPosts: enabledOnPosts.value,
        enabledOnPages: enabledOnPages.value,
        preset: preset.value,
        promptText: promptText.value.trim(),
        tipUrl: tipUrl.value.trim(),
        tipLabel: tipLabel.value.trim(),
      });
      applyConfig(saved);
      toast.success(t("reactions.saved"));
    } catch (err) {
      toastApiError(err, t("reactions.saveFailed"));
    } finally {
      saving.value = false;
    }
  }

  onMounted(async () => {
    try {
      applyConfig(await reactionsApi.getConfig());
    } catch (err) {
      applyConfig(DEFAULT_REACTIONS_CONFIG);
      toastApiError(err, t("reactions.loadFailed"));
    } finally {
      loading.value = false;
    }
  });

  return {
    t,
    loading,
    saving,
    enabledOnPosts,
    enabledOnPages,
    preset,
    promptText,
    tipUrl,
    tipLabel,
    tipUrlError,
    isDirty,
    isActive,
    presetOptions,
    previewItems,
    previewPrompt,
    previewTipVisible,
    previewTipLabel,
    setPreset,
    handleSave,
  };
}
