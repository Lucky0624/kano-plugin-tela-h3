# Tela H3 · Kano 插件

[![CI](https://github.com/Lucky0624/kano-plugin-tela-h3/actions/workflows/ci.yml/badge.svg)](https://github.com/Lucky0624/kano-plugin-tela-h3/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-teal.svg)](./LICENSE)

在 Windows x64 的 Kano（`^1.2.0`）中安装、管理并驱动原版 [Tela 0.6.3](https://github.com/sfumato-ai/tela/releases/tag/v0.6.3) 推理引擎，提供面向 AI 短剧与分镜生产的独立视频工作台。无需安装 ComfyUI、Python 或 Node.js。插件包仅包含界面与适配逻辑，**不包含 Tela 引擎或任何模型权重**。

> 当前 `main` 分支处于 **v2.6.0 发布就绪候选状态（RC）**：已完成单元测试、类型检查、Kano 清单校验与打包验证；在补完真机 GPU 回归测试（动作复刻 / 多 LoRA / RefMod / INT4 轻量档）前，稳定可下载安装包请使用 [Releases](https://github.com/Lucky0624/kano-plugin-tela-h3/releases) 中的已发布版本。

## 核心特性

### 清晰三 Tab 布局
1. **创作台（`order: 5`）**：内置「拍镜头 / 角色库 / 工作流」三个子视图，覆盖日常出片全流程。
2. **环境与模型（`order: 25`）**：文件完整性校验、显存档位快切、自由选主模型/LoRA/预设、视频 VAE 与文本编码器配置、HF 官方源 / 国内镜像下载队列。
3. **原生与调试（`order: 45`）**：图片创作、服务端任务与 Remix、官方 20 路由 HTTP 调试以及一次性 CLI（如 `tela refmod`）。

### 角色一致性与批量生产
- **持久化角色库与 `RefMod` 绑定**：档案保存在 `<应用目录>/characters/`，支持定妆图与 `RefMod` 混搭，按 `updatedAt` 增量缓存。
- **多人物防串脸 H3 六段式组装**：独立开关五官 / 发型 / 服装保留项，自动绑定 `<Subject K>` 与 `<Picture N>` 或 `RefMod`。
- **视频动作复刻（`<Video 1..3>`）**：支持上传最多 3 段 MP4/WebM/MOV 动作参考视频（单段 ≤ 30 MB），支持排序/删除自动两阶段重编号，音频模式支持 `generate` / `forced`（保留原声）/ `none`。
- **官方 `options[]` 协议与多 LoRA 叠加**：严格对齐 Tela 0.6.3 HTTP 协议，任务级 `lora`、`refmod`、`prompt-neg` 统一走 `options[]`；单次任务最多叠加 6 个 LoRA，支持 `lora=none` 清除启动默认 LoRA 与 `CFG > 1` 负向词校验。
- **批量队列与项目制归档**：支持同词连抽、多行/JSON 分镜导入、多选工作流绑定角色连跑、暂停/继续自动派发，以及 `output/<项目名>/<镜头标签>-<vid_id>.mp4` 自动归档。

## 显存档位与推荐组合

在「环境与模型」页可直接一键切换以下档位：

| 档位 | 适用显存 | 主模型（DiT） | 文本编码器 | 视频 VAE | 预计下载量 |
| --- | --- | --- | --- | --- | --- |
| **官方 INT4 轻量档** | 8~12 GB | `minimax-h3-ref2va-int4.safetensors`（`w4a8`） | `qwen3vl_32b_minimax_h3_int4.safetensors`（`w4a8`） | `minimax_h3_video_vae_int8_convrot.safetensors`（编码 `fp16` / 解码 `int8`） | 约 29.7 GiB（含音频 VAE 0.6 GiB） |
| **标准档 TurboFusion 8s** | 16 GB+ | `TurboFusion8s`（已融合 8 步加速，`int8`） | 自动：RTX 50 系优先 `NVFP4 AWQ`，其他优先 `INT8` | `minimax_h3_video_vae_fp16.safetensors`（`fp16`） | 约 39.7~50.4 GiB |
| **自定义 / 共享目录** | 视权重而定 | 支持任意本地/ComfyUI 共享目录 `.safetensors`（自动推断量化） | 按参数选择 | `auto` / `fp16` / `int8` | 零重复下载 |

## 模型下载源（官方源 / 国内镜像）

在「环境与模型」页或应用启动参数中可将「模型下载源」切换为：
- **Hugging Face 官方源**（`huggingface.co`）
- **国内镜像**（`hf-mirror.com`）

点击补齐下载时，确认弹窗会明确显示即将访问的域名，并将替换后的 URL 加入 Kano 下载队列。不会覆盖本地已有文件。

## 已知限制

- **运行中任务无法单独取消**：Tela 0.6.3 引擎不支持对已进入推理阶段的任务执行 `DELETE` 取消。排队中任务可正常取消；推理中任务如需强行中止，请在 Kano 中停止 Tela 服务。
- **单次运行限制**：当前通过本机 `127.0.0.1:18766` 与 Tela 通信，仅支持 Windows x64 + NVIDIA 显卡。

## 安装方式

1. 从 [Releases](https://github.com/Lucky0624/kano-plugin-tela-h3/releases) 下载 `kano-plugin-tela-h3-<version>.tgz`（或通过源码 `npm run pack` 构建）。
2. 在 Kano 中安装本地插件包。
3. 打开插件的「引擎管理」页，扫描导入本地已有 Tela，或通过安装向导下载官方 Tela 0.6.3（CUDA 12.8 / 13.4）与 FFmpeg 9.1。
4. 进入「环境与模型」选择显存档位与下载源，确认必需文件就绪后即可打开「创作台」生成视频。

## 源码开发与 CI 复现

开发环境要求 **Node.js 22+** 与 npm（依赖 [Kano Plugin SDK](https://github.com/syncshio/kano-plugin-sdk) `1.5.4`）：

```powershell
npm ci
npm test
npm run check
npm run pack
```

GitHub Actions 工作流 [`.github/workflows/ci.yml`](./.github/workflows/ci.yml) 在每次推送到 `main` 或发起 PR 时于 `windows-latest` + Node 22 上自动执行上述完整流程。

测试套件（共 7 组，均为离线/模拟环境验证，不启动 GPU 推理）：
- `tests/check.mjs`：安装引导、CUDA 配方、模型校验、编码器回退、显存/内存预算与 LoRA 编译参数
- `tests/library.mjs`：本地引擎扫描、手动导入、运行中保护、切换与恢复
- `tests/v24.mjs`：自定义 H3 模型/量化、外挂 LoRA/预设、ModelProvider、批量队列与多图派发
- `tests/v25.mjs`：3-Tab 布局、角色库 CRUD、`<Picture N>` 重编号、多人物六段式/RefMod、项目制归档与多选工作流连跑
- `tests/v251.mjs`：`options[]` 官方协议、多 LoRA 叠加、`CFG > 1` 校验、`<Video N>` 动作复刻与重编号、目录回退、工作流角色回退与角色缓存
- `tests/v26.mjs`：官方 INT4 轻量档编译参数、`hf-mirror` URL 改写与下载入队、运行中任务中止提示、开源元数据与必备文件校验
- `tests/native.mjs`：20 路由原生 HTTP 客户端验证

## 上游项目与许可声明

- 本插件代码基于 [MIT License](./LICENSE) 开源（Copyright © 2026 Lucky0624）。
- 推理引擎依赖原版 [sfumato-ai/tela](https://github.com/sfumato-ai/tela)（v0.6.3），其下载、分发与使用须遵守 Tela 上游许可。
- MiniMax-H3 及配套文本编码器、VAE、LoRA 权重均由各自上游仓库提供（如 `sfumato-ai/MiniMax-H3-INT4`、`Comfy-Org/MiniMax-H3`、`OliviaRossi/Minimax-H3-SingularityV3-x-10ErosMax-Ref2VA`），下载与使用前请遵守对应的社区或模型许可证。
- 媒体处理工具 [FFmpeg](https://ffmpeg.org/) 通过 GyanD 构建包按需下载，遵守其对应许可。
