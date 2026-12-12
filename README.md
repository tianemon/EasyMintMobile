# EasyMint Mobile

EasyMint 的手机客户端。可以在局域网接续电脑上的项目会话，也可以连接自己的 MiBo 主机，聊天、收发文件和处理待办。

[下载 Android 版](https://github.com/tianemon/EasyMintMobile/releases/latest) · [桌面 EasyMint](https://github.com/tianemon/EasyMint) · [更新日志](CHANGELOG.md)

| 会话列表 | 会话内实时操作 |
|---|---|
| ![会话列表](assets/截屏/会话列表.png) | ![会话页面](assets/截屏/会话页面.png) |

## 能做什么

- **扫码配对**：桌面端「工具箱 → 连接手机」生成二维码，手机扫码并核对六位数字，再在电脑上确认
- **会话操作**：打开项目、切换会话、发消息；任务运行中还能继续插话引导，随时中止
- **过程可见**：模型的思考、工具调用与执行输出实时呈现；后台命令与子 Agent 委派进度可查看、可停止
- **互动**：桌面端向你提问时可直接在手机上作答
- **项目附件**：随消息发送图片（走系统相册）与文档（走系统文件选择器）；单文件与单次总量上限 15 MB、单次最多 10 个
- **输入卡控制项**：会话内切换权限模式（只读 / 标准 / 完全访问）、模型与思考等级，并查看上下文占用
- **会话管理**：长按会话可重命名或置顶，已归档会话保留在电脑端

## 安装

- **Android**：到 [Releases](https://github.com/tianemon/EasyMintMobile/releases) 下载 `EasyMint-v*.apk` 安装即可（仅 arm64-v8a）。从 v0.4.0 起，可在「设置 → 通用 → 关于 EasyMint」检查更新
- **iOS**：需要有 Apple 签名才能装到真机，暂未提供现成安装包；仓库里有本地打包脚本（见下），免费 Apple ID 签出的包 7 天有效

连接项目：桌面端启动 EasyMint →「工具箱 → 连接手机」生成二维码 → 手机扫码并核对六位数字 → 在电脑上确认配对。

## 开发

```bash
npm install
npm run check          # tsc --noEmit + expo-doctor

npm run apk            # 打 Android APK → apk/EasyMint-<时间戳>.apk（只编 arm64-v8a，自动清理旧包）
npm run ios            # 编 Release 并安装到已连接的 iPhone（需先在 Xcode 里登录 Apple ID）
npm run ipa            # 出已签名 IPA；`npm run ipa -- --unsigned` 出未签名 IPA（给 Sideloadly 重签用）
```

首次原生构建后，可用 `npm start` 启动 Metro。开发期要 debug + Metro 时用 `npx expo run:ios` / `npx expo run:android`。

推 `v*` tag 时，CI 校验版本号和更新日志（`.github/workflows/release.yml`）；分支 push 与 PR 跑类型检查和单元测试（`.github/workflows/ci.yml`）。正式 APK 由维护者使用独立发布密钥签名后上传至 Releases，不能直接发布 `npm run apk` 生成的测试签名包。

项目使用 Expo SDK 57 Development Build；相机、相册、SecureStore 与局域网权限由 `app.json` 配置。

## 数据边界

- **项目会话**：配对凭证保存在系统安全存储。手机与桌面使用 P-256 ECDH、HKDF-SHA256 和 AES-256-GCM 建立加密连接
- **MiBo**：对话和附件发送到配对的 MiBo 主机。打开文件预览时，手机可能缓存已下载的文件
- **语音**：语音输入密钥保存在本机安全存储，录音提交给语音识别服务；通话时音频由手机与语音服务直接收发，文字任务和转写可同步到 MiBo 主机
- **检查更新**：安卓版向 GitHub 查询本仓库的最新正式版本，不上传对话或附件，点击「下载更新」后才会跳转下载
