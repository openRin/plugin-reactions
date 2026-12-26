<script setup lang="ts">
import {
  adminBootstrapState,
  sessionState,
  toastApiError,
  useAdminI18n,
} from "@openrin/admin-runtime";
import { RinCard, RinColumn, RinRow } from "@openrin/ui";
import { ChevronRight, ExternalLink, Pencil, SmilePlus } from "lucide-vue-next";
import { onMounted, ref } from "vue";
import {
  buildPublicEntryPath,
  normalizePostPermalinkFormat,
  type PostPermalinkFormat,
  readPostPermalinkFormatFromSite,
} from "../lib/permalink.ts";
import type { ReactionPresetId } from "../lib/presets.ts";
import type { TopReactedEntryDTO } from "../lib/types.ts";
import { reactionsApi } from "./api.ts";
import TopReactionDetailDialog from "./TopReactionDetailDialog.vue";

const { t } = useAdminI18n();
const loading = ref(true);
const items = ref<TopReactedEntryDTO[]>([]);
const selectedEntry = ref<TopReactedEntryDTO | null>(null);
const activePreset = ref<ReactionPresetId>("geek");
const postPermalinkFormat = ref<PostPermalinkFormat>(
  readPostPermalinkFormatFromSite(adminBootstrapState.site),
);

function canReadTop(): boolean {
  const role = sessionState.user?.role;
  return role === "admin" || role === "editor";
}

function isPublished(item: TopReactedEntryDTO): boolean {
  return Boolean(item.slug) && item.status !== "draft" && item.status !== "archived";
}

function publicPath(item: TopReactedEntryDTO): string {
  return buildPublicEntryPath(item, postPermalinkFormat.value);
}

function editPath(item: TopReactedEntryDTO): string {
  return `/admin/entries/${item.entryId}`;
}

onMounted(async () => {
  if (!canReadTop()) {
    loading.value = false;
    return;
  }
  try {
    const [topRes, cfgRes] = await Promise.all([
      reactionsApi.getTop(10),
      reactionsApi.getConfig().catch(() => null),
    ]);
    items.value = Array.isArray(topRes.items) ? topRes.items : [];
    if (topRes.postPermalinkFormat) {
      postPermalinkFormat.value = normalizePostPermalinkFormat(topRes.postPermalinkFormat);
    } else {
      postPermalinkFormat.value = readPostPermalinkFormatFromSite(adminBootstrapState.site);
    }
    if (cfgRes?.preset) {
      activePreset.value = cfgRes.preset;
    }
  } catch (err) {
    toastApiError(err, t("reactions.topLoadFailed"));
  } finally {
    loading.value = false;
  }
});
</script>

<template>
  <RinCard v-if="canReadTop()" variant="elevated" padding="md">
    <RinColumn :gap="3">
      <RinRow align="center" :gap="2">
        <SmilePlus :size="15" class="reactions-top-icon" />
        <h2 class="rin-text reactions-top-heading" data-size="sm" data-weight="semibold">
          {{ t("reactions.topTitle") }}
        </h2>
      </RinRow>

      <div v-if="!loading && items.length === 0" class="reactions-top-empty">
        <span class="rin-text" data-size="xs" data-tone="muted">
          {{ t("reactions.topEmpty") }}
        </span>
      </div>

      <ul v-else-if="items.length > 0" class="reactions-top-list">
        <li v-for="item in items" :key="item.entryId" class="reactions-top-row">
          <a
            v-if="isPublished(item)"
            :href="publicPath(item)"
            target="_blank"
            rel="noopener noreferrer"
            class="reactions-top-link"
            :title="t('reactions.topOpenPost')"
          >
            <span class="reactions-top-title">{{ item.title }}</span>
            <ExternalLink :size="12" class="reactions-top-ext" />
          </a>
          <a v-else :href="editPath(item)" class="reactions-top-link">
            <span class="reactions-top-title">{{ item.title }}</span>
          </a>

          <RinRow :gap="2" align="center" class="reactions-top-meta">
            <button
              type="button"
              class="reactions-top-detail-btn"
              :title="t('reactions.topViewDetails')"
              :aria-label="`${item.title}: ${item.totalCount} ${t('reactions.topTotalSuffix')}`"
              @click="selectedEntry = item"
            >
              <span>{{ item.totalCount }} {{ t("reactions.topTotalSuffix") }}</span>
              <ChevronRight :size="12" class="reactions-top-chevron" />
            </button>
            <a
              :href="editPath(item)"
              class="rin-button reactions-top-edit"
              data-variant="ghost"
              data-size="sm"
              :title="t('reactions.topEditEntry')"
              :aria-label="t('reactions.topEditEntry')"
            >
              <Pencil :size="14" />
            </a>
          </RinRow>
        </li>
      </ul>
    </RinColumn>

    <TopReactionDetailDialog
      :entry="selectedEntry"
      :preset="activePreset"
      :post-permalink-format="postPermalinkFormat"
      @close="selectedEntry = null"
    />
  </RinCard>
</template>

<style scoped lang="less">
.reactions-top-icon {
  flex-shrink: 0;
  color: var(--rin-accent);
}

.reactions-top-heading {
  margin: 0;
}

.reactions-top-empty {
  padding: 0.75rem 0;
}

.reactions-top-list {
  margin: 0;
  padding: 0;
  list-style: none;
}

.reactions-top-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem;
  min-width: 0;
  padding: 0.5rem 0;
  border-bottom: 1px solid var(--rin-border);

  &:last-child {
    border-bottom: 0;
    padding-bottom: 0;
  }
}

.reactions-top-link {
  display: inline-flex;
  align-items: center;
  gap: 0.375rem;
  min-width: 0;
  flex: 1 1 auto;
  color: var(--rin-text);
  font-size: 0.8125rem;
  font-weight: 500;
  text-decoration: none;

  &:hover {
    color: var(--rin-accent);
    text-decoration: underline;
    text-underline-offset: 2px;
  }
}

.reactions-top-title {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.reactions-top-ext {
  flex-shrink: 0;
  color: var(--rin-text-muted);
  opacity: 0.6;
}

.reactions-top-meta {
  flex-shrink: 0;
}

.reactions-top-detail-btn {
  appearance: none;
  display: inline-flex;
  align-items: center;
  gap: 0.125rem;
  padding: 0.2rem 0.45rem;
  border: 1px solid transparent;
  border-radius: var(--rin-radius-sm);
  background: transparent;
  font: inherit;
  font-size: 0.75rem;
  font-variant-numeric: tabular-nums;
  color: var(--rin-text-muted);
  white-space: nowrap;
  cursor: pointer;
  transition:
    color var(--rin-motion-fast),
    background-color var(--rin-motion-fast),
    border-color var(--rin-motion-fast);

  &:hover {
    color: var(--rin-text);
    background: var(--rin-surface-muted);
    border-color: var(--rin-border);

    .reactions-top-chevron {
      opacity: 1;
    }
  }

  &:focus-visible {
    outline: 2px solid var(--rin-accent);
    outline-offset: 1px;
  }
}

.reactions-top-chevron {
  flex-shrink: 0;
  opacity: 0.55;
  transition: opacity var(--rin-motion-fast);
}

.reactions-top-edit {
  flex-shrink: 0;
}

@media (prefers-reduced-motion: reduce) {
  .reactions-top-detail-btn,
  .reactions-top-chevron {
    transition: none;
  }
}
</style>
