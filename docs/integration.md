# cccodroid 宿主接入、构建与验证

中转可独立运行。本仓库提供会话托管的四个网关模块、两个面板资源和宿主补丁；不是整套 cccodroid 或可注入已安装应用的二进制补丁。

## 在固定的宿主源代码中安装

补丁以 [cccodroid v0.8.2](https://github.com/greyoak111/cccodroid/tree/563ec639d7b6fed8b2591ce2c56abb7bf2bbab37)（`563ec639d7b6fed8b2591ce2c56abb7bf2bbab37`）为基线。准备 Git、POSIX shell、Node.js 22+ 和两个相邻的源码目录。下面在一个空的父目录运行；`$PWD` 应是绝对路径。

```sh
git clone --branch docs/session-hosting-complete https://github.com/chenshi723/cccodroid-session-hosting.git hosting
git clone --branch v0.8.2 --depth 1 https://github.com/greyoak111/cccodroid.git cccodroid-host
sh hosting/scripts/apply-to-cccodroid.sh --check "$PWD/cccodroid-host"
sh hosting/scripts/apply-to-cccodroid.sh "$PWD/cccodroid-host"
git -C cccodroid-host status --short
```

脚本会检查基线提交、干净工作区、模块是否已存在及补丁是否可应用。用新的临时源码副本，不在应用私有运行目录或既有 APK 解包目录使用。已安装应用的资源由清单校验、自愈；直接改安装树不是可持续的接入方式。

## 代码怎么连起来

| 文件 | 接入点 |
| --- | --- |
| `gateway/server.mjs`、`gw/hosting/index.mjs` | `routeHosting` 放在已有的 Host/Origin/本机鉴权之后，在普通 `/api/status` 路由前尝试匹配；只有主端口取得、回收站和队列恢复后启动托管。原生壳的 `busy` 托管租约只投影到已验证 `req.ccBodySha` 的请求，不伪造任务或改变普通界面状态。 |
| `gw/queue.mjs`、`gw/run.mjs`、`gw/bookmarks.mjs` | 内部请求可带 `hostingCheck` 回调，在读取正文、定位书签等异步操作完成后，入队、批准或写书签前重新确认授权。普通 HTTP 请求不能设置该回调。 |
| `gw/sessionops.mjs`、`gw/transcript.mjs` | 沿用回收站的同步 `TRASH_HOOKS`，失败则保留可重试凭据；同号活副本不能绕过待完成的撤销。历史读取支持固定尾边界、严格字节位置、只读投影和扫描预算，避免旧页误跳回最新或夹带实时轮。 |
| `web/hosting/`、`web/index.html`、`web/layout.js`、`web/app/` | 托管面板从顶栏/侧栏进入，配置使用同源 API。通过 `window.__cc.chatSource` 复用原聊天界面，远端快照、草稿、命令、缓存和本机操作各自隔离；布局注册负责侧边面板、窄屏覆盖和返回键。 |
| `scripts/build.sh` | 将嵌套 `gw/hosting/*.mjs` 和面板纳入资源复制、内容 `TAG` 及 `FILES`。只修改打包时的拷贝和取哈希输入，不改原生壳、不更改 APK 签名身份。 |

不要为了移植替换宿主的全局鉴权、工作区信任、模型凭据、工具授权策略或上游运行还原逻辑。对新的 cccodroid 版本，先对照路由和生命周期、队列/授权提交点、历史读侧和前端入口，再用下面的检查逐项验证；不要强行应用旧补丁。

## 构建 APK

在打好补丁的 `cccodroid-host` 源码目录按 [v0.8.2 原版构建说明](https://github.com/greyoak111/cccodroid/blob/563ec639d7b6fed8b2591ce2c56abb7bf2bbab37/README.zh-CN.md#构建) 准备 Android SDK/NDK、Java、Node 和对应的工具包锁；本地构建入口仍是 `sh scripts/build.sh`。`SRC` 必须指向已打补丁的 `gateway/`（默认即为该目录）。启用上游签名流程，使用自己有权使用的签名材料；不要把私钥、keystore 或口令放进源码、命令历史或示例配置。只做实验时用独立测试设备和测试签名。

脚本重建 `android/assets/app/`，生成 APK 在 `dist/`；核对 `apksigner verify --verbose` 和 `assets/app/FILES`，确认六个模块实在包内并已列入单空格分隔的 SHA-256 清单。不要把临时测试文件混进 `assets/app/`，也不要在算完清单后继续改包内资源。不能使用不同签名直接覆盖现有应用，不要为清掉签名冲突而先卸载有数据的应用。安装、真实网络和 Android 后台保活由双机验收另行检查。

## 验证

1. 先跑 [仓库根目录的独立测试](../README.md#本地验证)，验证信封、收发、幂等、撤销和回环中转。
2. 在打好补丁的宿主源码根目录运行 `node scripts/test.mjs access.test.mjs transcript.test.mjs bookmarks.test.mjs trash-notify-retry.test.mjs`。一定要经宿主测试启动器建隔离 HOME；不要把运行中设备的配置注入测试。若 Android 的临时目录存在路径别名，先把 `TMPDIR` 设为 `realpath` 得到的真实路径。
3. 在两个源码目录的父目录运行 `node hosting/tests/host-adapter-smoke.mjs "$PWD/cccodroid-host"`。合成会话验证实际宿主适配、历史边界、队列/批准在授权失效时不得提交、主机敏感卡不能从控制端批准，不会联网或运行模型。
4. 可选浏览器检查：在独立 npm 目录安装 `playwright-core`，将 `HOSTING_BROWSER_MODULES` 设为该目录的绝对路径，`HOSTING_CHROMIUM` 设为现有 Chromium 程序路径，再运行 `node hosting/tests/host-browser-smoke.mjs "$PWD/cccodroid-host"`。Android 上若 Playwright 不识别缓存位置，设置 `PLAYWRIGHT_BROWSERS_PATH` 为已有可写的私有临时目录。本测试加载实际面板与聊天源代码，使用合成 API，验证切入远程会话、渲染、发送和返回本机。
5. 通过[操作手册](usage.md#5-双机验收和排障)检查两台设备。优先观察未分享会话不可见、停止仅限本会话、权限卡截短不能批准、回收不保留授权以及旧配对码吊销。回环和浏览器检查都不等同于双安卓设备、锁屏或真实 WebView 已验收。

线格式、读写范围和部署边界参见[协议](protocol.md)、[中转部署](relay.md)与[安全说明](../SECURITY.md)。
