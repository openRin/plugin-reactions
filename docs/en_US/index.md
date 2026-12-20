# Post Reactions

Render a lightweight emoji reaction pill bar and optional support link below article prose, powered by zero-extra-RTT SSR and a zero-Vue vanilla TS island.

- **Zero Extra D1 RTT & R2 Static Mirror Compatible**: Piggybacks config and reaction counts onto the entry page's existing single D1 `batch` query. Under R2 Static Mirror, the island automatically hydrates live counts on mount while toggle requests use `setCacheScope("none")` to avoid unnecessary static cache invalidation.
- **Privacy-First**: Stores only daily-rotated SHA-256 voter hashes (never raw IPs) and opportunistically prunes vote records older than 7 days.
- **Instant Feedback**: Optimistic updates with a gentle pop animation (`prefers-reduced-motion` aware) and silent rollback on error.
- **Ready Out of the Box**: Includes 3 preset emoji packs, 4-locale i18n, a live-preview Settings card, and a Top Reacted Posts dashboard widget.

## Preview

![Emoji post reactions pill bar and tipping button rendered below article prose](/screenshots/plugin-reactions-public.webp)

![Post Reactions admin settings with preset selector and live pill bar preview](/screenshots/plugin-reactions-admin.webp)

## Installation & Configuration

1. Add the repository to `RIN_PLUGINS` in your deployment environment (or install via Community Plugins):

```bash
RIN_PLUGINS="openRin/plugin-reactions#main"
```

2. Redeploy and run plugin migrations, then open **Admin -> Settings -> Post Reactions**:
   - Toggle **Show on post detail pages** and/or **Show on standalone pages**;
   - Pick an emoji preset and verify the live pill preview;
   - Optionally customize **Prompt text**, **Support / Tip URL** (`http://` or `https://` only), and **Support button label**;
   - Click **Save** to apply changes and refresh cached entry pages.

## Emoji Presets

| Preset | Reactions | Best For |
| --- | --- | --- |
| `geek` (default) | 👍 `like` · 🔥 `fire` · 💡 `insight` · 🎉 `celebrate` · ❤️ `love` | Technical blogs and release notes |
| `feed` | 🐟 `fish` · ☕ `coffee` · ⭐ `star` · 💖 `heart` · 👏 `clap` | Personal essays and reader tipping |
| `minimal` | ❤️ `love` · 👍 `like` · ✨ `spark` | Clean, minimal typography |

Toggle requests validate `reactionKey` against the currently active preset while keeping historical counts intact.

## Admin Leaderboard Widget

The plugin adds a **Top Reacted Posts** card to the Admin dashboard showing the top 10 most-reacted entries with quick links to view published posts or jump directly into the editor.

<details>
<summary>Developer Reference (Manifest, API & Tables)</summary>

### Manifest Summary

| Field | Value |
| --- | --- |
| `id` | `reactions` |
| `version` | `1.0.0` |
| `defaultEnabled` | `true` |
| `islands` | `{ "reactions": "./src/island.ts" }` |
| `ownedTables` | `entry_reactions`, `entry_reaction_votes` |

### HTTP API

| Method & Path | Auth | Description |
| --- | --- | --- |
| `GET /api/v1/reactions/:entryId` | Public | Returns `{ counts, total, config }` (`Cache-Control: no-store`); also fetched by the island on mount to hydrate live counts under R2 Static Mirror. |
| `POST /api/v1/reactions/toggle` | Public (rate-limited) | Accepts `{ entryId, reactionKey, action?: "add" \| "remove" }`, sets `X-Rin-Cache-Scope: none` and `X-Rin-Skip-D1-Bookmark: 1`, and returns `{ counts, count, active }`. |
| `GET /api/v1/admin/reactions/config` | `site:manage` | Reads `reactions.config` from `site_settings`. |
| `PUT /api/v1/admin/reactions/config` | `site:manage` | Validates and persists config (`http:`/`https:` `tipUrl` only), bumps `cache.epoch`, and sets `X-Rin-Cache-Scope: full`. |
| `GET /api/v1/admin/reactions/top` | `site:manage` or `entries:manage:any` | Returns the top 10 reacted entries (gracefully handles missing `entries`/`entry_translations` tables). |

### Database Tables

- `entry_reactions`: Primary key `(entry_id, reaction_key)` with `count` and `updated_at`, indexed on `(count DESC)` for leaderboard queries.
- `entry_reaction_votes`: Primary key `(entry_id, reaction_key, voter_hash, day_bucket)` for idempotent daily add/remove voting, indexed on `(day_bucket)` for 7-day pruning.

</details>
