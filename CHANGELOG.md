# 更新日志 (Changelog)

本项目遵循语义化版本约定。

## [2.6.0] - 候选发布（Release Candidate，待真机回归后打 Tag）

### 新增
- **官方 INT4 轻量档（8~12 GB 显存友好）**：在 `src/catalog.ts` 收录官方 `minimax-h3-ref2va-int4.safetensors`、`qwen3vl_32b_minimax_h3_int4.safetensors` 与 `minimax_h3_video_vae_int8_convrot.safetensors`，支持 `text=w4a8` 与 `vae-video-enc=fp16 / vae-video-dec=int8` 编译参数（遵循 Tela 0.6.3 约定）。
- **显存档位快切**：在「环境与模型」页新增 `8~12 GB 官方 INT4 轻量档` 与 `16 GB+ 标准档 TurboFusion 8s` 一键切换，并新增独立「视频 VAE」与 `W4A8 INT4` 文本编码器选项。
- **Hugging Face 镜像切换**：支持在 `official`（`huggingface.co`）与 `hf-mirror`（`hf-mirror.com`）间切换，下载确认弹窗与入队 URL 同步生效。
- **单次启动项**：新增 `int4-once` 启动选项。
- **开源工程化基础设施**：补齐 MIT `LICENSE`、`CHANGELOG.md`、GitHub Actions CI（`windows-latest` + Node 22 自动执行 `npm ci` / `npm test` / `npm run check` / `npm run pack`）以及正式开源版 `README.md`。

### 改进
- **运行中任务中止提示**：在「创作台」生成中（非排队）进度条下方补充明确提示：推理进行中 Tela 0.6.3 引擎不支持单独取消，如需强行中止请在 Kano 停止服务。
- **核心模块可读性重构**：将 `engine.ts`、`entry.ts`、`jobs.ts`、`flow.ts`、`characters.ts` 与 `Setup.vue` 统一整理为清晰的多行排版，不改变外部接口与行为。
- **测试脱敏与补充**：清理自动测试中的本地盘符示例路径，新增 `tests/v26.mjs` 覆盖 INT4 编译、镜像 URL 改写与入队、运行中止提示及开源元数据校验。

### 待真机 GPU 验收
- `<Video 1>` 动作复刻 + `audio: forced`
- `options[]` 多 LoRA 叠加 + `prompt-neg`
- `tela refmod` 构建与 `options: ["refmod=..."]` 全链路闭环
- 非默认 H3 权重切换（含官方 INT4 轻量档）

## [2.5.1] - 2026-12-31

### 修正与新增
- 严格对齐 Tela 0.6.3 官方 HTTP 协议：任务级 `lora`、`refmod`、`prompt-neg` 统一写入 `options[]` 数组，并支持 `lora=none` 清除启动默认 LoRA。
- 增加 `CFG > 1` 时必须填写负向提示词的前置校验。
- 新增多 LoRA 自由叠加列表（单次最多 6 个，独立强度与 `branch`/`fold`）。
- 新增 `<Video 1..3>` 动作参考视频上传、两阶段标签重编号、`forced` 保留参考视频原声模式及动作复刻六段式约束。
- 修复新项目未出片时「成片目录 ↗」回退 `output\`、多选工作流回退自带 `cast[]` 以及角色库 `updatedAt` 增量缓存。

## [2.5.0] - 2026-12-31

### 新增
- 重构为方案 B 清晰 3-Tab 布局：`创作台`（`order: 5`，内置拍镜头/角色库/工作流）、`环境与模型`（`order: 25`）、`原生与调试`（`order: 45`）。
- 新增持久化角色库（`characters/`），支持定妆图 / `RefMod` 混搭、五官/发型/服装保留开关与多人物 H3 六段式提示词自动组装。
- 支持参考图排序/删除两阶段 `<Picture N>` 标签自动重编号、9 图上限、项目制子目录归档（`output/<project>/`）及多选工作流绑定角色批量连跑。

## [2.4.0] - 2026-12-31

### 新增
- 自由选择本地/共享目录任意 H3 主模型、外挂 LoRA 与 Tela 原生预设，按权重名自动推断 DiT 量化。
- 批量队列与自动连续派发（支持暂停/继续派发、移出待发队列、多行与 JSON 分镜导入）。
- 支持多参考图 `<Picture 1..4>` 与镜头标签归档命名；已在 RTX 5060 Ti 上通过 2 镜头连续出片真机验收。

## [2.3.0] - 2026-12-30

### 新增
- 完整独立视频工作台、引擎自动发现与导入、共享模型目录复用、官方 20 路由原生 HTTP 调试客户端及一次性 CLI 入口。
