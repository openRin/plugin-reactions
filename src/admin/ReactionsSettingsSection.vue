<script setup lang="ts">
import { AdminSectionCard } from "@openrin/admin-ui";
import {
  RinBadge,
  RinButton,
  RinCheckbox,
  RinColumn,
  RinInput,
  RinRow,
  RinSelect,
} from "@openrin/ui";
import { Heart, SmilePlus } from "lucide-vue-next";
import { REACTIONS_MAX_PROMPT_LENGTH, REACTIONS_MAX_TIP_LABEL_LENGTH } from "../lib/types.ts";
import { useReactionsSettings } from "./use-reactions-settings.ts";

const {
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
} = useReactionsSettings();
</script>

<template>
  <AdminSectionCard
    :title="t('reactions.sectionTitle')"
    :description="t('reactions.sectionDesc')"
    :gap="4"
  >
    <template #icon>
      <SmilePlus :size="16" />
    </template>

    <template #badges>
      <RinBadge :tone="isActive ? 'success' : 'muted'">
        {{ isActive ? t("reactions.statusActive") : t("reactions.statusInactive") }}
      </RinBadge>
    </template>

    <template #actions>
      <RinButton
        type="button"
        variant="primary"
        size="sm"
        :disabled="!isDirty || saving || loading || Boolean(tipUrlError)"
        @click="handleSave"
      >
        {{ saving ? t("reactions.saving") : t("reactions.save") }}
      </RinButton>
    </template>

    <RinColumn :gap="4">
      <RinRow :gap="5" align="center" wrap>
        <RinCheckbox
          id="reactions-posts"
          v-model="enabledOnPosts"
          :disabled="loading || saving"
          :label="t('reactions.enabledOnPosts')"
        />
        <RinCheckbox
          id="reactions-pages"
          v-model="enabledOnPages"
          :disabled="loading || saving"
          :label="t('reactions.enabledOnPages')"
        />
      </RinRow>

      <RinSelect
        id="reactions-preset"
        :model-value="preset"
        :options="presetOptions"
        :label="t('reactions.presetLabel')"
        :disabled="loading || saving"
        @update:model-value="setPreset"
      />

      <RinInput
        id="reactions-prompt"
        v-model="promptText"
        :label="t('reactions.promptLabel')"
        :placeholder="t('reactions.promptPlaceholder')"
        :maxlength="REACTIONS_MAX_PROMPT_LENGTH"
        :disabled="loading || saving"
      />

      <div class="reactions-tip-grid">
        <RinInput
          id="reactions-tip-url"
          v-model="tipUrl"
          type="url"
          :label="t('reactions.tipUrlLabel')"
          :placeholder="t('reactions.tipUrlPlaceholder')"
          :error="tipUrlError"
          :disabled="loading || saving"
        />
        <RinInput
          id="reactions-tip-label"
          v-model="tipLabel"
          :label="t('reactions.tipLabelLabel')"
          :placeholder="t('reactions.tipLabelPlaceholder')"
          :maxlength="REACTIONS_MAX_TIP_LABEL_LENGTH"
          :disabled="loading || saving"
        />
      </div>

      <RinColumn :gap="2">
        <span class="rin-text" data-size="xs" data-weight="semibold">
          {{ t("reactions.previewLabel") }}
        </span>
        <div class="reactions-preview-box">
          <p class="reactions-preview-prompt">{{ previewPrompt }}</p>
          <div class="reactions-preview-pills">
            <span
              v-for="(item, idx) in previewItems"
              :key="item.key"
              class="reactions-preview-pill"
              :data-active="idx === 0 ? 'true' : 'false'"
              :title="item.label"
            >
              <span aria-hidden="true">{{ item.emoji }}</span>
              <span class="reactions-preview-count">{{ idx === 0 ? 12 : idx === 1 ? 5 : 2 }}</span>
            </span>
            <span v-if="previewTipVisible" class="reactions-preview-pill reactions-preview-tip">
              <Heart :size="13" class="reactions-preview-tip-icon" />
              <span>{{ previewTipLabel }}</span>
            </span>
          </div>
        </div>
      </RinColumn>
    </RinColumn>
  </AdminSectionCard>
</template>

<style scoped lang="less">
.reactions-tip-grid {
  display: grid;
  grid-template-columns: minmax(0, 1.6fr) minmax(0, 1fr);
  gap: 0.75rem;
}

@media (max-width: 640px) {
  .reactions-tip-grid {
    grid-template-columns: minmax(0, 1fr);
  }
}

.reactions-preview-box {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 0.625rem;
  padding: 1.125rem 1rem;
  border: 1px solid var(--rin-border);
  border-radius: var(--rin-radius-md);
  background: var(--rin-surface);
  text-align: center;
}

.reactions-preview-prompt {
  margin: 0;
  font-size: 0.8125rem;
  color: var(--rin-text-muted);
}

.reactions-preview-pills {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 0.5rem;
}

.reactions-preview-pill {
  display: inline-flex;
  align-items: center;
  gap: 0.375rem;
  padding: 0.3125rem 0.75rem;
  border: 1px solid var(--rin-border);
  border-radius: 9999px;
  background: var(--rin-surface);
  color: var(--rin-text);
  font-size: 0.8125rem;
  line-height: 1.2;

  &[data-active="true"] {
    border-color: var(--rin-accent);
    background: color-mix(in srgb, var(--rin-accent) 10%, var(--rin-surface));
    color: var(--rin-accent);
  }
}

.reactions-preview-count {
  font-variant-numeric: tabular-nums;
  font-size: 0.75rem;
  color: inherit;
  opacity: 0.8;
}

.reactions-preview-tip {
  color: var(--rin-text-muted);
}

.reactions-preview-tip-icon {
  flex-shrink: 0;
  color: var(--rin-accent);
}
</style>
