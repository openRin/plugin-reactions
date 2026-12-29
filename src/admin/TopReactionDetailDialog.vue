<script setup lang="ts">
import { useAdminI18n } from "@openrin/admin-runtime";
import { RinButton, RinColumn, RinDialog, RinRow } from "@openrin/ui";
import { ExternalLink, MessageSquare, Pencil } from "lucide-vue-next";
import { computed } from "vue";
import {
  buildPublicEntryPath,
  DEFAULT_POST_PERMALINK_FORMAT,
  type PostPermalinkFormat,
} from "../lib/permalink.ts";
import {
  getPresetItems,
  getReactionLabel,
  REACTION_PRESET_IDS,
  type ReactionPresetId,
} from "../lib/presets.ts";
import type { TopReactedEntryDTO } from "../lib/types.ts";

const props = defineProps<{
  entry: TopReactedEntryDTO | null;
  preset: ReactionPresetId;
  postPermalinkFormat?: PostPermalinkFormat;
}>();

const emit = defineEmits<{
  close: [];
}>();

const { t, locale } = useAdminI18n();

function resolveReactionMeta(key: string): { emoji: string; label: string } {
  const activeMatch = getPresetItems(props.preset).find((item) => item.key === key);
  if (activeMatch) {
    return { emoji: activeMatch.emoji, label: getReactionLabel(activeMatch, locale.value) };
  }
  for (const presetId of REACTION_PRESET_IDS) {
    if (presetId === props.preset) continue;
    const match = getPresetItems(presetId).find((item) => item.key === key);
    if (match) {
      return { emoji: match.emoji, label: getReactionLabel(match, locale.value) };
    }
  }
  return { emoji: "•", label: key };
}

const breakdown = computed(() => {
  const entry = props.entry;
  if (!entry) return [];
  const rows = Object.entries(entry.counts)
    .filter(([, count]) => typeof count === "number" && Number.isFinite(count) && count > 0)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  const total = entry.totalCount > 0 ? entry.totalCount : rows.reduce((sum, [, c]) => sum + c, 0);
  return rows.map(([key, count]) => {
    const meta = resolveReactionMeta(key);
    const percent = total > 0 ? Math.round((count / total) * 100) : 0;
    return { key, emoji: meta.emoji, label: meta.label, count, percent };
  });
});

const isPublished = computed(() => {
  const entry = props.entry;
  return Boolean(entry?.slug) && entry?.status !== "draft" && entry?.status !== "archived";
});

const publicHref = computed(() => {
  const entry = props.entry;
  if (!entry?.slug) return "";
  return buildPublicEntryPath(entry, props.postPermalinkFormat ?? DEFAULT_POST_PERMALINK_FORMAT);
});
</script>

<template>
  <RinDialog
    :open="Boolean(entry)"
    :title="t('reactions.detailTitle')"
    size="sm"
    @update:open="(val) => { if (!val) emit('close'); }"
  >
    <RinColumn v-if="entry" :gap="4">
      <RinColumn :gap="1" class="reaction-detail-header">
        <div class="rin-text reaction-detail-title" data-size="sm" data-weight="semibold">
          {{ entry.title }}
        </div>
        <div class="rin-text reaction-detail-total" data-size="xs" data-tone="muted">
          {{ t("reactions.detailTotal", { count: entry.totalCount }) }}
        </div>
      </RinColumn>

      <div v-if="breakdown.length === 0" class="reaction-detail-empty">
        <span class="rin-text" data-size="xs" data-tone="muted">
          {{ t("reactions.detailEmpty") }}
        </span>
      </div>

      <ul v-else class="reaction-detail-list">
        <li v-for="item in breakdown" :key="item.key" class="reaction-detail-item">
          <RinRow align="center" justify="between" :gap="3">
            <RinRow align="center" :gap="2" class="reaction-detail-label-wrap">
              <span class="reaction-detail-emoji" aria-hidden="true">{{ item.emoji }}</span>
              <span class="rin-text reaction-detail-label" data-size="sm">{{ item.label }}</span>
            </RinRow>
            <span class="rin-text reaction-detail-stats" data-size="xs" data-tone="muted">
              <strong class="reaction-detail-count">{{ item.count }}</strong>
              <span> · {{ item.percent }}%</span>
            </span>
          </RinRow>
          <div class="reaction-detail-track" aria-hidden="true">
            <div class="reaction-detail-fill" :style="{ width: `${item.percent}%` }" />
          </div>
        </li>
      </ul>

      <RinRow :gap="2" justify="between" align="center" wrap class="reaction-detail-footer">
        <RinRow :gap="2" align="center" wrap>
          <a
            v-if="isPublished"
            :href="publicHref"
            target="_blank"
            rel="noopener noreferrer"
            class="rin-button"
            data-variant="secondary"
            data-size="sm"
          >
            <ExternalLink :size="13" />
            <span>{{ t("reactions.detailOpenPost") }}</span>
          </a>
          <a
            :href="`/admin/comments?entryId=${entry.entryId}`"
            class="rin-button"
            data-variant="secondary"
            data-size="sm"
          >
            <MessageSquare :size="13" />
            <span>{{ t("reactions.detailViewComments") }}</span>
          </a>
          <a
            :href="`/admin/entries/${entry.entryId}`"
            class="rin-button"
            data-variant="secondary"
            data-size="sm"
          >
            <Pencil :size="13" />
            <span>{{ t("reactions.detailEditEntry") }}</span>
          </a>
        </RinRow>

        <RinButton variant="ghost" size="sm" @click="emit('close')">
          {{ t("reactions.detailClose") }}
        </RinButton>
      </RinRow>
    </RinColumn>
  </RinDialog>
</template>

<style scoped lang="less">
.reaction-detail-header {
  padding-bottom: 0.75rem;
  border-bottom: 1px solid var(--rin-border);
}

.reaction-detail-title {
  overflow-wrap: anywhere;
}

.reaction-detail-total {
  font-variant-numeric: tabular-nums;
}

.reaction-detail-empty {
  padding: 1.25rem 0;
  text-align: center;
}

.reaction-detail-list {
  display: flex;
  flex-direction: column;
  gap: 0.75rem;
  margin: 0;
  padding: 0;
  list-style: none;
}

.reaction-detail-item {
  display: flex;
  flex-direction: column;
  gap: 0.375rem;
}

.reaction-detail-label-wrap {
  min-width: 0;
}

.reaction-detail-emoji {
  flex-shrink: 0;
  font-size: 1rem;
  line-height: 1;
}

.reaction-detail-label {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.reaction-detail-stats {
  flex-shrink: 0;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.reaction-detail-count {
  color: var(--rin-text);
  font-weight: 600;
}

.reaction-detail-track {
  width: 100%;
  height: 0.375rem;
  border-radius: 999px;
  background: var(--rin-surface-muted);
  overflow: hidden;
}

.reaction-detail-fill {
  height: 100%;
  border-radius: 999px;
  background: var(--rin-accent);
  transition: width var(--rin-motion-fast);
}

.reaction-detail-footer {
  padding-top: 0.75rem;
  border-top: 1px solid var(--rin-border);
}

@media (prefers-reduced-motion: reduce) {
  .reaction-detail-fill {
    transition: none;
  }
}
</style>
