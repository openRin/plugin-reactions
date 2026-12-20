# 文章表情互动

在文章或独立页面正文末尾渲染轻量的表情互动胶囊栏与可选投喂按钮，支持零额外 D1 RTT 的 SSR 首屏直出与无 Vue 依赖的即时互动。

- **零额外延迟与 R2 静态镜像兼容**：配置与计数合并进文章详情页原有的单次 D1 `batch` 查询中随 HTML 一并输出；启用 R2 静态镜像时，前端 Island 会在挂载后自动异步请求实时计数回填，且点赞/取消请求通过 `setCacheScope("none")` 避免触发静态缓存重建。
- **隐私友好**：仅保存按日轮换的 SHA-256 投票哈希，绝不落库原始访客 IP，并自动清理 7 天前的过期记录。
- **轻量流畅**：前端采用纯原生 TS Island，支持乐观更新、轻弹动效（自动尊重 `prefers-reduced-motion`）与失败自动回滚。
- **开箱即用**：内置 3 套表情包预设与 4 种语言翻译，后台提供设置预览卡片与「最受欢迎互动文章」看板组件。

## 界面预览

![文章正文末尾的表情互动胶囊栏与请喝咖啡支持按钮](/screenshots/plugin-reactions-public.webp)

![文章表情互动后台配置面板，支持预设切换与实时胶囊栏预览](/screenshots/plugin-reactions-admin.webp)

## 安装与配置

1. 在站点部署环境变量 `RIN_PLUGINS` 中引入本仓库（或在管理后台社区插件页安装）：

```bash
RIN_PLUGINS="openRin/plugin-reactions#main"
```

2. 重新部署并执行插件数据库迁移后，前往管理后台 **站点设置** → **文章表情互动**：
   - 按需开启 **在文章详情页显示** 或 **在独立页面显示**；
   - 选择表情包预设并实时预览胶囊栏样式；
   - 可选填写 **引导文案**、**投喂 / 支持链接**（仅允许 `http://` 与 `https://`）和 **投喂按钮文字**；
   - 点击 **保存设置** 后立即刷新缓存的详情页。

## 表情包预设

| 预设 | 包含表情 | 适用风格 |
| --- | --- | --- |
| `geek`（默认） | 👍 `like` · 🔥 `fire` · 💡 `insight` · 🎉 `celebrate` · ❤️ `love` | 技术博客、开源记录 |
| `feed` | 🐟 `fish` · ☕ `coffee` · ⭐ `star` · 💖 `heart` · 👏 `clap` | 生活随笔、读者打赏投喂 |
| `minimal` | ❤️ `love` · 👍 `like` · ✨ `spark` | 简洁留白排版 |

切换预设后，前台互动栏与后台排行统计仍会安全保留既有记录，并在写入接口校验当前预设允许的表情键。

## 管理后台排行榜

在管理后台仪表盘中，插件会自动添加 **最受欢迎互动文章** 卡片（最多展示前 10 篇），方便作者与管理员快速浏览高互动内容并直达文章页面或编辑页。

<details>
<summary>开发者参考（Manifest、API 与数据表）</summary>

### 清单声明

| 字段 | 值 |
| --- | --- |
| `id` | `reactions` |
| `version` | `1.0.0` |
| `defaultEnabled` | `true` |
| `islands` | `{ "reactions": "./src/island.ts" }` |
| `ownedTables` | `entry_reactions`, `entry_reaction_votes` |

### HTTP API

| 方法与路径 | 权限 | 说明 |
| --- | --- | --- |
| `GET /api/v1/reactions/:entryId` | 公开 | 返回 `{ counts, total, config }`（`no-store`），同时供前端 Island 挂载后在 R2 静态镜像下异步回填最新计数。 |
| `POST /api/v1/reactions/toggle` | 公开（限流） | 接收 `{ entryId, reactionKey, action?: "add" \| "remove" }`，设置 `X-Rin-Cache-Scope: none` 与 `X-Rin-Skip-D1-Bookmark: 1`，返回 `{ counts, count, active }`。 |
| `GET /api/v1/admin/reactions/config` | `site:manage` | 读取 `site_settings` 中的 `reactions.config`。 |
| `PUT /api/v1/admin/reactions/config` | `site:manage` | 校验并保存配置（仅允许 `http:`/`https:` 的 `tipUrl`），递增 `cache.epoch` 并设置 `full` 缓存失效。 |
| `GET /api/v1/admin/reactions/top` | `site:manage` 或 `entries:manage:any` | 返回互动总数前 10 的文章列表（自动兼容 `entries` / `entry_translations` 缺失场景）。 |

### 数据表结构

- `entry_reactions`：`(entry_id, reaction_key)` 主键，保存 `count` 与 `updated_at`，并建立 `(count DESC)` 索引用于榜单聚合。
- `entry_reaction_votes`：`(entry_id, reaction_key, voter_hash, day_bucket)` 主键，实现单日幂等加减票并建立 `(day_bucket)` 索引用于清理 7 天前的旧记录。

</details>
