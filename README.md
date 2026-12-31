# Tela H3 · Kano 插件 2.5.1

在 Windows x64 的 Kano 1.2.x 里安装和使用原版 [Tela 0.6.3](https://github.com/sfumato-ai/tela/releases/tag/v0.6.3)。需要兼容的 NVIDIA 显卡与驱动。独立创作台无需 ComfyUI、Mise-Tela、Python 或 Node.js。此版本为本地测试包，未发布到社区市场。插件包不包含引擎或模型。

## 2.5.1 协议修正与动作复刻升级

- **严格对齐 Tela 0.6.3 官方 HTTP 协议**：任务级 `lora`、`refmod`、`prompt-neg` 统一走官方 `"options"` 数组（不再放顶层字段）；`CFG > 1.0` 时前置校验必须填写负向提示词。
- **多 LoRA 自由叠加列表**：单次任务支持叠加最多 **6 个 LoRA**（各自调强度与 `branch`/`fold`），并支持勾选「先清除启动默认 LoRA（`lora=none`）」。
- **视频动作复刻（`<Video 1..3>`）**：支持上传最多 3 段动作参考视频（MP4/WebM/MOV，单段 ≤ 30 MB），排序/删除自动两阶段重映射 `<Video N>` 标签；音频模式升级为三选一（`generate` / **`forced` 保留参考视频原声** / `none`）；勾选「动作复刻模式」自动组装 H3 六段式并明确“只复刻动作与运镜、不继承原视频人物外貌”。
- **边界体验修复**：
  1. 新建尚未出片的项目名点击「成片目录 ↗」自动回退打开 `output\` 根目录；
  2. 多选 `tela-h3/2` 工作流连跑时，若「拍镜头」未选角色则自动沿用工作流自带的 `cast`；
  3. 角色库按 `updatedAt` 增量缓存，避免重复读取未变更的大图 JSON。

## 2.5.0 核心能力（方案 B 3-Tab + 角色库 + 活工作流）

- **方案 B 清晰 3-Tab 布局**：`创作台`（`order: 5`，内置 **拍镜头 / 角色库 / 工作流** 三子视图）、`环境与模型`（`order: 25`）、`原生与调试`（`order: 45`）。
- **角色库与多人物防串脸**：持久化在 `<应用目录>/characters/`（`index.json` + `<id>.json`）；支持定妆图 / `RefMod` 混搭、独立勾选五官/发型/服装保留项、自动组装 H3 六段式提示词。
- **参考排序自动重编号 + 9 图上限 + 项目制归档**：支持上移/下移/删除自动重映射 `<Picture N>` / `<Video N>`，成片按 `output/<项目名>/<镜头标签>-<vid_id>.mp4` 归档。

## 源码复现

开发机使用 Node.js 22.12+ 和 npm，依次运行 `npm ci`、`npm test`、`npm run check`、`npm run pack`。使用 [Kano Plugin SDK](https://github.com/syncshio/kano-plugin-sdk) 1.5.4。6 组自动测试覆盖安装引导、引擎管理、自定义 H3 模型/LoRA/预设、批量队列、3-Tab 布局、角色库增量缓存、多人物六段式、`options[]` 官方协议、多 LoRA 叠加、`CFG > 1` 校验、`<Video N>` 动作复刻与重编号、项目目录归档以及 20 路由原生客户端。
