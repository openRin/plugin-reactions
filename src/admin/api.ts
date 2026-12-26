import { apiRequest, mutateJson } from "@openrin/admin-runtime";
import type { PostPermalinkFormat } from "../lib/permalink.ts";
import type { ReactionsConfig, TopReactedEntryDTO } from "../lib/types.ts";

export interface TopReactionsResponse {
  readonly items: TopReactedEntryDTO[];
  readonly postPermalinkFormat?: PostPermalinkFormat;
}

export const reactionsApi = {
  getConfig(): Promise<ReactionsConfig> {
    return apiRequest<ReactionsConfig>("/api/v1/admin/reactions/config", {
      method: "GET",
    });
  },

  updateConfig(input: ReactionsConfig): Promise<ReactionsConfig> {
    return mutateJson<ReactionsConfig>("PUT", "/api/v1/admin/reactions/config", input);
  },

  getTop(limit = 10): Promise<TopReactionsResponse> {
    return apiRequest<TopReactionsResponse>(
      `/api/v1/admin/reactions/top?limit=${encodeURIComponent(String(limit))}`,
      { method: "GET" },
    );
  },
};
