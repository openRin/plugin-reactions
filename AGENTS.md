# AGENTS.md — `@openrin/plugin-reactions`

Official standalone post reactions plugin (`rin.plugin.json`, `manifestVersion: 2`, id `reactions`) for OpenRin apps: zero-extra-RTT `entry:after-prose` SSR pill bar, zero-Vue vanilla TS island (`reactions:reactions`), privacy-preserving daily SHA-256 vote hashing (`entry_reaction_votes`), Admin settings section (`settings:sections`) + top-reacted dashboard widget (`dashboard:widgets`), and 4-locale i18n.

## Commands

- `bun run check` (`tsc --noEmit`)
- `bun test`

## Boundaries

- Keep non-test source files `<300` lines; strict TypeScript, zero `any`.
- Vue 3 (`<script setup lang="ts">`) + `@openrin/ui` `Rin*` primitives + `lucide-vue-next` (`:size="N"`, no hand-written `<svg>`). Island (`src/island.ts`) is zero-Vue vanilla TS.
- Pure `.less` consuming `var(--rin-*)` directly — never `@import "@openrin/ui/styles/*.less"`, never Tailwind, never decorative left borders.
- Always call `setCacheScope(c, "none")` + `skipD1Bookmark(c)` on `POST /v1/reactions/toggle`.
- Never store raw visitor IPs — only `sha256(ip + "|" + ua + "|" + dayBucket + "|rin-reactions")`.
- Validate `tipUrl` strictly to `http:`/`https:` on both client and server.
- Keep `docs/zh_CN/index.md` (`# 文章表情互动`) and `docs/en_US/index.md` (`# Post Reactions`) synced whenever features, presets, or routes change.
