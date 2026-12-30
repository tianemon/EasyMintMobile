# EasyMint Mobile

<p align="center">
  <a href="https://github.com/tianemon/EasyMintMobile/releases/latest"><img src="https://img.shields.io/github/v/release/tianemon/EasyMintMobile?label=Android&amp;style=for-the-badge&amp;logo=android&amp;logoColor=white&amp;color=237A53" alt="EasyMint Android release" /></a>
  <a href="https://github.com/tianemon/EasyMint/releases/latest"><img src="https://img.shields.io/github/v/release/tianemon/EasyMint?label=EasyMint%20Desktop&amp;style=for-the-badge&amp;logo=github&amp;logoColor=white&amp;color=1F6FEB" alt="EasyMint desktop release" /></a>
  <a href="https://github.com/tianemon/EasyMint/blob/main/resources/mibo/README.md"><img src="https://img.shields.io/badge/MiBo%20Host-0.2.7-8250DF?style=for-the-badge" alt="MiBo Host 0.2.7" /></a>
</p>

<p align="center">
  <a href="https://reactnative.dev/"><img src="https://img.shields.io/badge/React%20Native-0.88.2-147E9A?style=flat&amp;logo=react&amp;logoColor=61DAFB" alt="React Native 0.88.2" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-64748B?style=flat&amp;logo=opensourceinitiative&amp;logoColor=white" alt="MIT license" /></a>
</p>

EasyMint 的手机客户端。可以在局域网接续电脑上的项目会话，也可以连接自己的 MiBo 主机，聊天、收发文件和处理待办。

[下载 Android 版](https://github.com/tianemon/EasyMintMobile/releases/latest) · [桌面 EasyMint](https://github.com/tianemon/EasyMint/releases/latest) · [MiBo 主机说明](https://github.com/tianemon/EasyMint/blob/main/resources/mibo/README.md) · [更新日志](CHANGELOG.md)

| 会话列表 | 会话内实时操作 |
|---|---|
| ![会话列表](assets/截屏/会话列表.png) | ![会话页面](assets/截屏/会话页面.png) |

## 能做什么

- **接续电脑项目**：用手机访问二维码和六位码连接桌面，继续电脑上的项目会话
- **连接我的 MiBo**：在已连接的电脑上确认手机接入，之后从手机的 MiBo 标签进入同一个主会话
- **会话操作**：打开项目、切换会话、发消息；任务运行中还能继续插话引导，随时中止
- **过程可见**：模型的思考、工具调用与执行输出实时呈现；后台命令与子 Agent 委派进度可查看、可停止
- **互动**：桌面端向你提问时可直接在手机上作答
- **项目卡片**：在原会话填写、筛选和提交，或固定到电脑的项目页面。连接旧版桌面时仍能阅读文字说明。
- **项目附件**：随消息发送图片（走系统相册）与文档（走系统文件选择器）；单文件与单次总量上限 15 MB、单次最多 10 个
- **输入卡控制项**：会话内切换权限模式（只读 / 标准 / 完全访问）、模型与思考等级，并查看上下文占用
- **会话管理**：长按会话可重命名或置顶，已归档会话保留在电脑端

## 安装

- **Android**：到 [Releases](https://github.com/tianemon/EasyMintMobile/releases) 下载 `EasyMint-v*.apk` 安装即可（仅 arm64-v8a）。可在「设置 → 通用 → 关于 EasyMint」检查更新。v0.4.4 起支持应用内续传下载、校验及调用系统安装，首次需按系统提示允许安装应用。仅 Wi-Fi 自动下载默认关闭
- **iOS**：需要有 Apple 签名才能装到真机，暂未提供现成安装包；仓库里有本地打包脚本（见下），免费 Apple ID 签出的包 7 天有效

### 先选你要连接的东西

- **接续电脑项目**：电脑和手机连在同一局域网。桌面 EasyMint →「工具箱 → 连接手机」出码，手机扫码、核对六位数字，在电脑上确认。成功后可在手机的项目列表打开该电脑的会话；这一步不会接入个人 MiBo。
- **连接我的 MiBo**：先让手机通过上面的方式连接那台已经接入 MiBo 的电脑。在电脑打开「设置 → MiBo → 主机与设备」，使用手机接入的二维码；在手机的 MiBo 标签扫码，再在电脑上允许手机接入。成功后手机进入 MiBo，不是在项目列表里找。发一句「你好」，收到回复就能开始用。若扫码后提示要先连电脑，先确认项目连接已连通，再扫 MiBo 的二维码。

### 远程访问 MiBo

Mac 本地部署与 Android arm64 支持 EasyTier 应用内组网。在电脑的「设置 → MiBo → 主机与设备」开启「远程访问」会自动开启局域网接入。首次在同一网络完成 MiBo 配对，已配对的手机打开一次 App 即可同步配置。同步中断会自动重试，返回前台时会检查原连接，失效时自动换路。「联网方式」右侧的问号提供操作说明。电脑要保持唤醒并运行 EasyMint 和 MiBo。无需系统 VPN 或自租服务器；免费中继可能拥塞或不可达，运营者可能获知网络地址、流量和连接时间，MiBo 业务仍通过 TLS 加密。

原生组件使用 [EasyTier 2.7.2](https://github.com/EasyTier/EasyTier/tree/v2.7.2) 的 Android JNI，关闭了系统日志输出。许可证见 [LGPL-3.0](modules/mibo-link/android/src/main/assets/easytier-license.txt)。可在 macOS 使用 [构建脚本](scripts/build-easytier-android.sh) 从固定源码重建或替换动态库，构建完成后正常构建 APK。仅 Android arm64 随附该库。

### 使用 MiBo

- **聊天和文件**：继续同一主机上的对话，引用消息、添加表情，按需下载 MiBo 发来的文件
- **待办**：和连接到同一主机的其他设备共享一份待办
- **功能页**：在底部「功能」写笔记、整理资料库、查看定时任务。右上角「插件管理 → 内置功能」还可打开手账和记账。想要专用工具，可以让 MiBo 制作插件，选择在功能页或消息旁使用。
- **升级已有设备**：沿用原配对。电脑上的项目卡片和定时任务需要新版桌面。使用独立部署的 MiBo 时，先在有管理权限的电脑上更新原主机，保留原数据目录。[主机升级说明](https://github.com/tianemon/EasyMint/blob/main/resources/mibo/README.md)
- **通话和通知**：在「MiBo 设置 → 本机语音」配置设备上的 OpenAI 或千问语音服务，按需开启消息提醒或后台通话，两者可独立设置

[MiBo 部署与手机连接](https://github.com/tianemon/EasyMint/blob/main/resources/mibo/README.md#android-连接-mibo) · [隐私与数据处理](https://github.com/tianemon/EasyMint/blob/main/PRIVACY.md)

例如出门后要找办公室电脑上的交接单：请 MiBo 在已授权目录里查找，原文件会回到聊天。文件卡先显示大小，点开才下载或预览。使用云端 MiBo 查服务器上的资料是另一种用法，原电脑不必在线。

通话使用 WebRTC 传输音频。即时应答、打断、语气附和或边聊边调用工具取决于所选语音模型；语音 API Key 由用户自行配置。

## 开发

使用 Node.js 22.13 以上的 22.x、24.3 以上的 24.x 或 Node.js 26。Android 需要 SDK Platform 37.0 和 Build Tools 37.0.0。从 SDK 57 切换到 58 时，安装依赖后请按 [Expo 升级指南](https://docs.expo.dev/workflow/upgrading-expo-sdk-walkthrough/) 重新生成旧版原生工程。确认没有需要保留的手工修改后运行 `npx expo prebuild --clean --platform android --no-install`，iOS 将平台参数换成 `ios`。之后重新构建开发客户端。

```bash
npm install
npm run typecheck      # TypeScript
npm run check          # 依赖或 Expo 升级时附带 expo-doctor

npm run apk            # 打正式签名 Android APK → apk/EasyMint-<时间戳>.apk（只编 arm64-v8a，自动清理旧包）
APK_SIGNING=debug npm run apk # 无发布凭据的开发者可生成调试签名包
npm run ios            # 编 Release 并安装到已连接的 iPhone（需先在 Xcode 里登录 Apple ID）
npm run ipa            # 出已签名 IPA；`npm run ipa -- --unsigned` 出未签名 IPA（给 Sideloadly 重签用）
```

首次原生构建后，可用 `npm start` 启动 Metro。开发期要 debug + Metro 时用 `npx expo run:ios` / `npx expo run:android`。

Android 更新器、文件保存和远程连接的 JVM 测试由 [Android native tests](.github/workflows/android-native.yml) 按相关变更运行。在已有的 Android 工程中可单独运行 `cd android && ./gradlew :android-updater:test :mibo-link:test --no-daemon`，按当前工程提供的构建变体运行，无需生成 APK 或安装到设备。

分支推送和 PR 继续跑类型检查与单元测试。签名凭据默认从本机 `~/.android/easymint-release-signing/` 读取，也可通过 `EASYMINT_ANDROID_KEYSTORE` 和 `EASYMINT_ANDROID_KEYSTORE_PASSWORD_FILE` 指定。调试签名包仅供开发测试，与正式签名包之间无法直接覆盖安装。

### Android 正式发版

维护者在已通过 CI 的干净 main 上使用。以下命令以 0.5.0 为格式示例，已发布版本不可再次发布。

```bash
npm run release:android -- --tag v0.5.0 --check-only
npm run release:android -- --tag v0.5.0 --device 测试机序列号 --publish
```

第一条检查本地版本和日志，可加 `--apk 文件路径` 复核已有 APK 的包名、版本、架构与签名。第二条会核对远端提交、CI 与原生测试，使用本机正式凭据打包，唤起专用验收机上已安装的上一个 GitHub 正式版，执行保留数据的覆盖安装，再检查启动、应用身份、安装记录和实际 APK 摘要。使用可操作、已解锁的测试机，先手动确认原有数据和配对。若手机缺少上一个正式版，命令会提示此前下载并核验的 APK 路径；请在验收机上先准备好该版本。

命令只上传验过的同一份 `EasyMint-vX.Y.Z.apk`，草稿的文件名、大小和 SHA-256 核对后才推送标签并公开。签名密钥留在本机。工作目录为 `apk/release/vX.Y.Z/<提交>/`。若验收完成后上传中断，使用相同命令加 `--resume` 核对原记录并继续，可复用已验过的同一文件。已公开版本、其他提交的标签和调试签名均会被拒绝。手机端无需另推版本标签。

项目使用 [Expo SDK 58](https://expo.dev/changelog/sdk-58) Development Build 和 React Native 0.88.2。相机、相册、SecureStore 与局域网权限由 `app.json` 配置。

## 数据边界

- **项目会话**：配对凭证保存在系统安全存储。手机与桌面使用 P-256 ECDH、HKDF-SHA256 和 AES-256-GCM 建立加密连接
- **MiBo**：对话和附件发送到配对的 MiBo 主机。打开文件预览时，手机可能缓存已下载的文件
- **个人笔记和手账**：手机保留本机副本和待同步修改，重连后与原配对主机同步。笔记扩展开启时，MiBo 能管理回收站外的全部笔记。
- **语音**：语音输入密钥保存在本机安全存储，录音提交给语音识别服务；通话时音频由手机与语音服务直接收发，文字任务和转写可同步到 MiBo 主机
- **检查更新**：安卓版向 GitHub 查询本仓库的最新正式版本，不上传对话或附件，点击「下载更新」后才会跳转下载

### 安卓本机验收包

使用 `npm run apk -- --internal 0.4.1-dev` 构建本机验收包；发布候选用 `0.4.1-rc`。同一版本的 dev / rc 各自递增，也可指定完整的未用编号；加 `--dry-run` 只检查配置，不占编号。版本号会显示在安卓的「关于 EasyMint」，验收包不检查正式更新。不改包名、签名或正式版本源，Android 安装编号沿用 `app.json`。内测产物在 `apk/internal/`，不上传正式发行渠道。
