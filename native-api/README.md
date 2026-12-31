# Tela H3 原生接口 · Kano 插件 2.3.0

适配 Tela 0.6.3、ABI 5。提供 19 个常规 HTTP 操作，另保留旧版 `POST /render`、HTTP OPTIONS 和命令行参数入口。本模块不要求使用创作台，也不会在导入时启动服务、下载或创建任务。各项功能仍受引擎构建、模型、服务启动选项和运行环境限制。

## 在另一个 Kano 插件中使用

将本目录中的 kano.ts、native.js 和 native.d.ts 一起放入项目的 native-api 目录。调用方需要声明 http 权限，安装并启用 Tela H3 2.3.0。Kano 服务令牌是 `tela-h3:native-v1`。提供方使用 `api.services.provide` 注册服务，消费方使用自己的网络权限。服务暂未加载时可以用 `api.services.watch(TelaNative, ...)` 等待。

```ts
import { getTela, TelaNative } from './native-api/kano'
const tela = getTela(api)
const health = await tela.health()
const models = await tela.models()
const service = api.services.consume(TelaNative)
const operations = service?.routes
const argumentsOnly = service?.cliArgs('doctor', ['--json'])
```

插件已内置本机传输适配器，默认连接 127.0.0.1 的 18766 端口，覆盖 DELETE、OPTIONS、字节流、multipart 和 SSE。只有在开发独立工具时才需要使用下面的 Node 示例。

## 独立调用

解压接口包，使用 Node.js 22.12 以上版本，在解压目录执行以下只读示例。无需安装 npm 依赖。请先在 Kano 启动 Tela 服务。

```powershell
node --input-type=module -e "import {openTela} from './node.mjs'; console.log(await openTela().health())"
```

默认连接 127.0.0.1 的 18766 端口。可以显式传入本机的其他端口及服务密钥。密钥不写入磁盘，网络请求不跟随重定向。

```js
import { openTela, routes } from './node.mjs'
const tela = openTela({port:18766, apiKey:process.env.TELA_API_KEY})
console.log(routes, await tela.model(), await tela.videos({limit:5}))
```

## HTTP 方法

| 调用 | 原生路由 | 用途 |
| --- | --- | --- |
| live() | GET /livez | 进程存活 |
| ready() | GET /readyz | 是否可接收任务 |
| health() | GET /health | 健康状态、版本、显存、队列 |
| metrics() | GET /metrics | Prometheus 文本 |
| models() | GET /v1/models | 原生模型列表 |
| model(id) | GET /v1/models/{id} | 默认参数为 default |
| refmods() | GET /v1/refmods | 预编码参考包 |
| free() | POST /free | 释放显存，调用前核对队列 |
| generateImage(body, onData?) | POST /v1/images/generations | 生成图片，可流式返回 |
| editImage(body, onData?) | POST /v1/images/edits | 参考图编辑、遮罩重绘 |
| imageContent(id) | GET /v1/images/{id}/content | 图片字节 |
| createVideo(body) | POST /v1/videos | 提交原生视频请求 |
| videos(query?) | GET /v1/videos | limit、after、order 分页 |
| video(id) | GET /v1/videos/{id} | 任务状态 |
| remix(id, body) | POST /v1/videos/{id}/remix | 对已有视频再创作 |
| preview(id) | GET /v1/videos/{id}/preview | 正在生成的预览帧 |
| events(id, onData, signal?) | GET /v1/videos/{id}/events | SSE 进度事件 |
| videoContent(id) | GET /v1/videos/{id}/content | MP4 字节 |
| deleteVideo(id) | DELETE /v1/videos/{id} | 取消任务或删除记录及服务端产物 |
| legacyRender(body) | POST /render | 兼容旧版本，默认禁用，插件不会自动开启 |

- `options('videos')` 用于 HTTP OPTIONS。原始请求可用 `raw(operation, options)` 取得 status_code、headers、body，适合处理 404、409 或 503。流式请求通过内置传输适配器返回数据块和响应状态。其他高级用法可用 `call(operation, options)`，非 2xx 时抛出包含 status 和 reply 的 TelaError。
- `body` 原样传递 JSON，不会套用界面的固定步数、采样器或单图限制。可按原生协议传入 refs、shots、mask、preview、options 等。需要额外的 multipart 文件时使用 `call('editImage',{form:{fields:{prompt:'…'},files:[{field:'image',filename:'ref.png',content_type:'image/png',data_base64:pngBase64}]}})`。body 和 form 二选一。
- 流式图片请求设置 stream 为 true 并传 onData。回调接收原始文本块，可能包含半个或多个 SSE 事件。超时单位为秒。Node 客户端支持 AbortSignal，断开订阅不会主动删除视频任务。
- 直接创建的任务由 Tela 管理，需在任务过期前自行保存内容。创作台的历史记录只跟踪它自己提交的任务，完成后会把文件从 jobs 移到 output。已移动的文件应从 output 读取，原生下载或 Remix 可能已不可用。
- 不同模型的支持范围不同。原生 HTTP 服务拒绝的参数不会被转换成命令行自动重试。旧接口需要启动端明确允许，保持默认禁用即可。

## 命令行

`cliArgs(command,args)` 只返回参数数组，支持 render、decode、refmod、serve、doctor、quantize、pull、version、--help。在「原生功能 → 命令行」可选择 Tela 子命令，显式确认后执行一次。独立 Node 模块导出的 `runTela` 会在显式调用时启动指定的 Tela 程序，返回 ChildProcess，不使用 shell。参数和路径分开传递。pull、quantize、render 等命令可能下载或写入文件，调用前核对参数。

```js
import {runTela} from './node.mjs'
const child = runTela(process.env.TELA_EXE, 'version')
child.stdout.pipe(process.stdout)
child.stderr.pipe(process.stderr)
```

## 验证范围

对应 Tela 0.6.3 的 native/src/serve/routes.h 与 native/apps/tela/main.cpp。已在 Kano 中实测图像和视频字节读取、预览、进度订阅、取消排队和 OPTIONS。其他接口的验证包含模拟请求和错误路径，未逐项完成所有模型的真实推理。

