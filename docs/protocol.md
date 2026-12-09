# 会话托管协议 v1

```text
控制端 WebView → 本机已认证网关 → HTTPS 密文中转 ← 主机网关
                                                       ↓
                                            已分享会话的宿主适配器
```

浏览器不直连中转；桥接端口不直接共享。`gateway/gw/hosting/core.mjs` 定义线格式和加密；`engine.mjs` 处理主机和控制端状态；`adapter.mjs` 保留宿主接口的作用域；`relay/server.py` 仅按房间转运不透明信封。

## 中转 HTTP API

前缀 `/cc-host/v1`。除健康检查外均用 `Authorization: Bearer …`，分别使用注册、主机或控制端凭据。正文是 UTF-8 JSON，响应 `Cache-Control: no-store`。

| 方法与路径 | 凭据 | 请求与成功响应 |
| --- | --- | --- |
| `GET /health` | 无 | `{ "ok": true, "protocol": 1 }` |
| `POST /rooms` | 注册令牌 | `{}` → `{room, hostToken, clientToken}` |
| `DELETE /rooms/:room` | 主机 | HTTP 200、`{"ok":true}` 才确认吊销；取消在途请求。保留有界、持久的吊销回执，允许同一主机的重试得到确认。 |
| `GET /rooms/:room/poll` | 主机 | 等待最多 20 秒 → `{requests:[{id,packet}]}`；一批最多四条，一房只能有一个主机 poll。 |
| `POST /rooms/:room/rpc` | 控制端 | `{id,packet}` → `{id,packet}`；等待最多 25 秒，超时 504。同一个仍在途的请求编号不会重复入队。 |
| `POST /rooms/:room/reply` | 主机 | `{id,packet}` → `{"ok":true}`；已过期、未取走或不存在的请求不能被回复。 |

`room`、`id` 是 32 个小写十六进制字符，凭据是随机 32 字节的 43 字符 base64url 表示。错误为 `{"error":"…"}`。中转拒绝查询串、`Origin`、请求体压缩以及格式不合的 JSON；不提供浏览器 CORS。JSON 正文最多 4 MiB，`packet` 字符串最多 3 MiB；请求体读入最多 10 秒。单实例最多 32 房间、每房 16 个和全局 64 个未结束的 RPC，同时受 48 MiB 在途密文总量约束。超限返回 429。内存请求不会在重启后续投递；本地状态只保存房间标识、凭据摘要和有界吊销记录。

## 房间和加密

- 配对码为 `CCH1.` 加 base64url 编码的 JSON `{v:1,url,room,clientToken,secret}`。`url` 是无路径、登录信息、查询串或片段的 HTTPS 源站；仅在明确的测试模式允许回环 HTTP。配对码不是加密容器，应按密码管理。
- 主机独立生成随机 32 字节房间 `secret`。加密为 AES-256-GCM，`packet = base64url(12字节 IV || 16字节 tag || ciphertext)`，每个信封使用新 IV。AAD 为 `cc-host-v1:<room>:<id>:<direction>`，方向为 `request` 或 `response`。同一密文不能直接跨房间、请求编号或方向使用。
- 中转没有 `secret`，但能看到传输凭据、时间、连接、大小和房间标识。HTTPS 验证、凭据保密和两端设备完整性都是前提；静态房间密钥不提供前向保密。

## 加密信封和主机状态

请求明文 `{v:1,id,expires,op,sessionId?,boot?,grant?,args?}`；响应 `{v:1,id,ok:true,result}` 或 `{v:1,id,ok:false,error}`。控制端校验回复 ID，主机拒绝已过期或离当前太远的请求。写请求必须绑定主机当前的 `boot`、目标 `sessionId` 和 `grant`；`boot` 随主机进程重建，重新分享会生成新的 `grant`。这不是全局远程命令接口。

| `op` | 用途 |
| --- | --- |
| `list` | 只列主机主动分享的会话，提供同步、历史和消息操作能力版本。 |
| `session` | 读取当前快照，或按字节边界向前/向后分页。页读取不带当前轮的授权卡，不自动加载主机文件。 |
| `watch` | 基于修订号同步：`reset`、`delta` 或无变化；版本或修订无法接续时采用快照。每次最多等待约 8 秒，有每会话与全局等待上限。 |
| `send` / `stop` | 纯文本发送或插话；只停止目标会话的当前轮并挂起其队列。 |
| `answer` | 只对指定会话和运行的待答卡生效；不支持远端永久放行。摘要截短或宿主敏感卡不能远程批准。 |
| `message` | 兼容宿主支持对历史消息书签、删除、撤销、分叉或回退；按历史修订和消息归属核验，禁止在该会话运行中改历史。 |

主机使用持久化操作账本先预占写入编号，再执行。它校验同一 ID 的操作、会话、授权和参数匹配；未确认回执不等于未执行，不自动换编号重发。异步读取、等待和真正提交之间存在撤销窗口，宿主必须在副作用前用适配器传入的 `hostingCheck` 再核对。配对、授权和运行账本位于各自运行目录，不随源码发布。

## 本机 WebView 接口

`GET /api/hosting/status` 与 `GET /api/hosting/local-sessions` 提供本机配置状态与已有会话。`POST /api/hosting/<action>` 支持 `host`、`host-toggle`、`host-remove`、`host-remove-local`、`pair-code`、`share`、`pair`、`forget` 和 `rpc`。`pair-code` 仅在用户主动打开的流程中展示；平时状态响应不返回这份凭据。`rpc` 接收 `remoteId`、请求编号、上述操作及其参数；在切换视图或者客户端取消后，旧回复不得覆盖新的会话。除自建中转的独立 API 外，不要把这些本机路由公开。
