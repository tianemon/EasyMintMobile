# 手机端计划（MiBo 方向）

定位：手机版对标 Muse / ChatGPT 的移动端体验，但**不做普通聊天**——MiBo 是替你干活的 Agent 主机，
手机端要闭环的是「对话 → 任务/主题 → 交付物」，以及人在外面时的**审批**与**被通知**。

状态：2026-12-08。已完成的见 `CHANGELOG.md` 与 `.workbuddy/memory/MEMORY.md` 的「MiBo 直连」一节。

## 一、聊天页已补齐（2026-12-08）

| 项 | 现状 | 口径 / 风险 |
|---|---|---|---|
| 附件上传 | 已做：图片（相册）/ 文本文件 → `add-attachments` → 草稿附件条（`attachment-image` 缩略图 + 移除）→ `send` 带 `attachmentIds` | 口径镜像桌面端 `mintbot-attachments.ts`：**最多 6 个、图片 png/jpg/webp ≤ 4MB、文本扩展名 ≤ 16KB**；原生 `request` 加了 `timeoutMs`（上传用 60s）；文件选择器放宽到所有类型、本地按扩展名拦（Android 上 `.md`/`.json` 常被报成 `application/*`） |
| 交付文件打开 | 已做：`open-delivery(id)` → 落 `cacheDirectory` → 图片/文本/Markdown 预览，其余走系统分享 | 装了 `expo-sharing`；主机侧 ≤20MB 上限，超限由主机报错 |
| 复制回复 | 已做：回复气泡下常显「复制」，与「回复此回报」同排 | 装了 `expo-clipboard` |
| 头像与形象 | 六款彩色、黑白 2D 和本机自定义头像，聊天与底栏共用。开启聊天动作后可更换形象和跟随样式 | Android 用 R7 通用模型，按需加载当前 GLB。`catgirl-nap` 共用猫娘。更新模型用 `node scripts/import-mibo-characters.mjs <通用模型目录>` |
| 语音输入 | 密钥入口已做（设置 → 语音输入，存 SecureStore `easymint.voice-key.v1`）；录音与转写未做。桌面走 DeepSeek ASR（`https://api.deepseek.com/v1/tools/asr`，16kHz 单声道 16bit WAV（16kHz 单声道 16bit WAV，≤120s），手机用自己的密钥直接调 | 录音链路三道前置：①项目没装录音模块（`expo-audio`/`expo-av` 都没有）；②`RECORD_AUDIO` 被显式移除（`AndroidManifest.xml` 有 `tools:node="remove"`、`app.json` 里 `microphonePermission: false`）；③ASR 只收 16kHz 单声道 16bit WAV，`expo-audio` 未必能出 PCM，可能要自写 Kotlin `AudioRecord` + 拼 WAV 头。备选：Android 系统 `SpeechRecognizer`（离线、不需要密钥） |

## 二、已补齐

- **从别的 App 分享进来**：本地模块 `modules/share-intent` 读 `ACTION_SEND` / `SEND_MULTIPLE`（文字进草稿、图片走附件上传），`app.json` 加了 intent-filter；未配对 MiBo 时提示并丢弃。
- **「已读」小字**：主机开始向模型发送该输入后，消息才带 `read: true`；列表仅标最近一条已读用户消息，排队、乐观发送及旧版主机无标记时不显示。

## 三、超出「桌面对齐」的（两端都还没有）

这三条决定手机版能不能到 Muse 那个量级，桌面 MiBo 窗口目前也没有对应能力。

- **推送通知（做不了，缺外部依赖）**：Muse 的核心是「Agent 主动找你（结果与审批请求）」。现在手机端完全被动，App 切后台就收不到。
  要 `expo-notifications` + EAS projectId + 一个能发 Expo Push 的后端；主机在局域网外无法直连手机，必须有中转。仓库里没有推送后端，也没有 EAS 配置——这是外部依赖，不是代码量问题。
- **行动前审批（要改主机授权链路）**：Muse 的核心控制点。MiBo 的项目授权走 `request-project-access`，是**主机向 device 角色**发起的 peer 请求（`/device` 通道），手机是 desktop 角色（`/chat`）根本不在链路上；`/chat` 上能用的只有 `task-hold` / `task-input` / `stop-task`。
  要「人在外面就能放行」，得让主机在发起授权时同时把请求广播给 desktop 客户端并等待回应——会动到桌面端现有的授权流程，建议单独立项。

## 四、已定的边界（别再翻）

- 离线只显示**内存里**的聊天缓存，不落盘（项目数据边界）；进程被杀后离线就没有历史。
- 手机端只存配对凭证（`easymint.mibo-links.v1`）、外观偏好与**自己的**语音密钥（`easymint.voice-key.v1`）；不碰电脑的供应商密钥。
- 电脑签发的邀请固定 `manage=false`：人格 / 供应商 / 能力开关只能读，记忆可写。支持 `appearanceStyle` 的主机使用独立的 `save-appearance` 接口切换形象，旧主机仅管理设备可通过 `save-profile` 更新形象。
- 主机 `/chat` 的 `args` 最多两项；`send` 只收一个对象且 `boundary` 实际必填；`view.messages` 是旧 → 新。
