# 海洋生物识别 · 本地后端

零 npm 依赖的 Node HTTP 服务：`node:http` + `node:sqlite` + `scrypt` + HMAC token。

## 运行要求

- Node.js **≥ 22.5**（`node:sqlite` 内置模块；本机实测 v24.22.2）
- 不需要 `npm install`
- 默认监听 `127.0.0.1:3000`

## 配置（server/.env）

启动时如果存在 `server/.env`，用 Node 内置的 `process.loadEnvFile()` 读取，再读进程环境变量（同名时进程环境变量优先）。仓库里只提交模板：

```powershell
Copy-Item server/.env.example server/.env
# 按需修改 server/.env
```

`server/.env` 已被 `.gitignore` 忽略，密钥不会进仓库。

| 变量 | 默认 | 说明 |
| --- | --- | --- |
| `HOST` | `127.0.0.1` | 部署 / 真机联调改成 `0.0.0.0` |
| `PORT` | `3000` | 端口 |
| `TRUST_PROXY` | `0` | 设 `1` 时从 `X-Forwarded-For` 第一段取客户端 IP（Nginx 反代） |
| `CORS_ORIGINS` | 本机 5180 / 8080 | 逗号分隔的允许来源 |
| `PUBLIC_DIR` | 空 | 设了就托管该目录下的 H5 构建产物 |
| `SEED_DIR` | `server/seed` | 知识库种子目录（`species.json` / `groups.json` / `media/`） |
| `BAIDU_API_KEY` / `BAIDU_SECRET_KEY` | 空 | 百度动物识别；缺任一则识别接口返回 1010 |
| `LLM_BASE_URL` | `https://opencode.ai/inference/go/v1` | OpenAI 兼容网关 |
| `LLM_API_KEY` | 空 | 缺则聊天接口返回 1010 |
| `LLM_MODEL` | `glm-5.3` | 默认模型 |
| `LLM_MODELS` | `glm-5.3,glm-5.3-flash,kimi-k3,deepseek-v4.1-flash` | 允许前端选择的模型白名单，逗号分隔 |
| `LLM_SYSTEM_PROMPT` | 「海洋生物知识助手」提示词 | 服务端固定拼在对话最前面 |
| `LLM_TIMEOUT` | `60000` | 上游超时（毫秒），超时返回 1012 |
| `LLM_MAX_TOKENS` | `800` | 单次回复的 token 上限 |
| `AI_GUEST_DAILY_LIMIT` | `300` | 游客（未登录）AI 调用的全站每日总上限 |

以下变量仍可继续用环境变量覆盖：`AUTH_SECRET`（默认自动生成）、`AUTH_TTL`（默认 7 天）、`DB_PATH`、`DATA_DIR`。

示例：

```powershell
$env:PORT=3001
node server/index.js
```

## 启动

```powershell
cd A:\work\sss\！！！\CXK+
node server/index.js
```

或双击 `server/start.bat`。

首次启动会：

1. 创建 `server/data/`；
2. 生成 `server/data/secret.key`（token 签名密钥）；
3. 创建 `server/data/app.db` 与 users / favorites / recognitions / species / species_groups / feedbacks 表；
4. 写入唯一演示账号 `demo / cxk123456`（昵称「观海探索者」、`studentId` 为空）；启动时会自动清理旧库遗留的兼容种子账号；
5. 若 `server/seed/species.json` 与 `groups.json` 存在，自动导入全部物种与类群（表为空或种子有更新时），日志输出 `[db] loaded 150 species from seed`；种子目录不存在时跳过，不影响启动。

看到这些日志即成功：

```
[db] seeded demo user: demo
[db] loaded 150 species from seed
[server] listening on http://127.0.0.1:3000
```

## 让前端使用后端

1. 打开 `config/app.js`，把：

```js
export const AUTH_MODE = 'local'
```

改成：

```js
export const AUTH_MODE = 'http'
```

2. 确认 `manifest.json` 里已有 `/api/auth/`、`/api/user/`、`/api/health` 三条 devServer 代理（已配置）；
3. **重启 H5**（改 manifest 必须重启）；
4. 登录演示账号，个人中心的收藏 / 识别数 / 天数会走服务端，识别历史会同步。

> 默认保持 `local`，老师不启动后端也能打开页面；要演示真实接口时再切 `http`。

## 接口

| 方法 | 路径 | 鉴权 | 说明 |
| --- | --- | --- | --- |
| GET | `/api/health` | 否 | 健康检查 |
| POST | `/api/auth/register` | 否 | 注册 |
| POST | `/api/auth/login` | 否 | 登录，返回 token |
| GET | `/api/auth/me` | Bearer | 当前用户 |
| POST | `/api/auth/logout` | Bearer | 退出，旧 token 失效 |
| GET | `/api/auth/check-username?username=` | 否 | 账号是否可用 |
| PATCH | `/api/user/profile` | Bearer | 改昵称 / 头像 / 签名 |
| POST | `/api/user/password` | Bearer | 修改密码（旧 token 全部失效） |
| GET | `/api/user/stats` | Bearer | 收藏数 / 识别数 / 使用天数 |
| GET | `/api/user/favorites` | Bearer | 收藏 id + 明细（含收藏时间） |
| PUT | `/api/user/favorites/:speciesId` | Bearer | 添加收藏（幂等） |
| DELETE | `/api/user/favorites/:speciesId` | Bearer | 取消收藏（幂等） |
| DELETE | `/api/user/favorites` | Bearer | 清空收藏 |
| POST | `/api/user/recognitions` | Bearer | 新增识别历史（结果 + 缩略图） |
| GET | `/api/user/recognitions` | Bearer | 历史列表（limit / before） |
| DELETE | `/api/user/recognitions/:id` | Bearer | 删除一条历史 |
| DELETE | `/api/user/recognitions` | Bearer | 清空历史 |
| GET | `/api/ai/models` | 否 | 可用模型与默认模型 |
| POST | `/api/ai/chat` | 可选 | 大模型问答（观海识物人格；注入知识库物种资料，返回 `refs`） |
| POST | `/api/ai/identify` | 可选 | 多通道识别（动物/植物/通用物体；结果带 `matched` 与未收录简卡） |
| GET / POST | `/api/ai/tts` | 可选 | 中文语音播报，返回 MP3（百度语音优先，失败自动回退免 Key TTS） |
| POST | `/api/ai/provider-models` | 可选 | 用自定义 Key 拉取远端模型列表（`data[].id`） |
| POST | `/api/ai/provider-test` | 可选 | 测试默认/自定义网关连通性与延迟（`latencyMs`） |
| GET | `/api/species/groups` | 否 | 类群统计 / 福建沿海数量 / IUCN 统计 / 四生境统计 |
| GET | `/api/species/home` | 否 | 首页聚合（轮播 / 每日一物种 / 热门 / 福建沿海 / 科普专栏） |
| GET | `/api/species/articles` | 否 | 科普专栏列表（6 篇） |
| GET | `/api/species/articles/:id` | 否 | 科普专栏详情（正文 + ttsText + 相关物种） |
| GET | `/api/species` | 否 | 物种列表（page / keyword / group / local / iucn / zone / ids） |
| GET | `/api/species/:id` | 否 | 物种详情（含相似物种、图集、来源） |
| GET / HEAD | `/media/:filename` | 否 | 知识库图片/视频托管（`/media/videos/*.mp4` 支持 HTTP 206 Range） |
| POST | `/api/feedback` | 可选 | 意见反馈（游客可提，按用户 / IP 限流） |
| DELETE | `/api/user/account` | Bearer | 验密注销账号（演示账号自动重建） |

完整请求 / 响应见 `../docs/后端接口文档.md`。

## 局域网 / 真机访问

```powershell
$env:HOST='0.0.0.0'
$env:PORT='3000'
node server/index.js
```

`HOST=0.0.0.0` 时启动日志会列出本机所有局域网 IPv4 地址，手机上填这些地址即可。手机与电脑需在同一 Wi-Fi，Windows 防火墙要放行该端口；先用浏览器打开 `http://<电脑IP>:3000/api/health` 验证连通。

App / 真机把接口地址填成 `http://<电脑IP>:3000/api`；H5 与后端不同源时，还要把前端地址加进 `CORS_ORIGINS`。

## 托管 H5 构建产物

`PUBLIC_DIR` 指向 H5 生产构建的根目录（里面必须同时有 `index.html`、`assets/`、`static/`）：

```powershell
$env:PUBLIC_DIR = '<工程根>\unpackage\dist\build\h5'
node server/index.js
```

构建时 `UNI_OUTPUT_DIR` 和 vite 的 `--outDir` 要设成同一个目录，否则 index 与 static 会分到两处：

```powershell
$env:HX_APP_ROOT='A:\work\APP1\HBuilderX'
$env:UNI_HBUILDERX_PLUGINS='A:\work\APP1\HBuilderX\plugins'
$env:UNI_PLATFORM='h5'; $env:UNI_INPUT_DIR='<工程根>'; $env:NODE_ENV='production'
$out = '<工程根>\unpackage\dist\build\h5'
$env:UNI_OUTPUT_DIR = $out
node "$env:UNI_HBUILDERX_PLUGINS\uniapp-cli-vite\node_modules\vite\bin\vite.js" build `
  --config "$env:UNI_HBUILDERX_PLUGINS\uniapp-cli-vite\vite.config.js" --outDir $out --emptyOutDir
```

行为：只在设置了 `PUBLIC_DIR` 时生效；只接管 `GET` / `HEAD`，`/api` 开头的请求仍走接口；`/` 返回 `index.html`；`assets/` 长缓存、`index.html` 不缓存；路径解析后必须仍在 `PUBLIC_DIR` 内，`../` 穿越返回 404。

## 数据管理

- 数据库：`server/data/app.db`
- 密钥：`server/data/secret.key`
- 演示账号：`demo / cxk123456`（昵称「观海探索者」、不存学号）；注销后自动重建为默认状态；启动时自动清理旧库遗留的兼容种子账号
- 知识库种子：`server/seed/species.json`、`server/seed/groups.json`、`server/seed/media/`（由知识库任务包提交，服务启动时自动导入）
- 这些都被 `.gitignore` 忽略或按任务包约定提交，不随源码包随意发布；
- 重置数据：停服务，删除 `server/data/app.db*`，重启自动重建、写演示账号并重新导入种子；
- 只更新知识库：替换 `server/seed` 下的 JSON 后重启，`updated_at` 有变化会自动重导入；
- 备份：停服务后复制 `app.db`。

## 安全设计

- 密码只存 `scrypt` 哈希 + 16 字节随机盐；
- token 为 `uid.version.exp.signature`，HMAC-SHA256 签名，7 天过期；
- 退出登录 / 改密码会 `token_version++`，旧 token 立即失效；
- 登录失败 5 次 / 分钟（IP + 账号）触发 429 / 1009；
- 改密码 5 次 / 分钟（用户）触发 429 / 1009；
- 注册 10 次 / 分钟（IP），账号 3–20 位数字 / 字母 / 下划线；
- 识别历史只存 240px 缩略图（≤48KB），原图不上传；每人最多 50 条；
- 百度 / 大模型 Key 只从 `server/.env` 读，接口响应和日志里都不出现，前端不再持有任何 Key；
- 前端自定义供应商的 `apiKey` 只在请求体内经服务端转发，日志绝不打印；`baseUrl` 做 SSRF 校验，禁止 localhost、127.*、10.*、172.16–31.*、192.168.*、169.254.*、0.0.0.0、[::1] 等内网/回环/链路本地地址；
- 模型列表拉取与连通性测试同样走 SSRF 校验，按用户 / IP 每分钟 20 次限流；
- AI 限流：登录用户聊天 20 次 / 分钟、识别 10 次 / 分钟；游客按 IP 聊天 10 次 / 分钟、识别 5 次 / 分钟，并受全站每日额度限制；TTS 按用户 / IP 每分钟 30 次；
- 识别图只转发给百度、不落盘；多通道识别时辅通道失败静默忽略；客户端断开时立即中断上游聊天请求；
- 语音播报优先百度语音合成，未开通或失败时回退免 Key 在线 TTS；音频只在内存 LRU 缓存 60 条，不落盘；
- 注销账号需再次校验密码，级联删除收藏与历史；演示账号删除后同一事务重建，旧 token 仍失效；
- 意见反馈按用户 / IP 限流（10 分钟 5 次），只存文本，不存附件；
- 配图/视频只从 `SEED_DIR/media` 读取，文件名白名单 + 路径解析校验，穿越请求一律 404；视频支持 `Range` → 206，越界 416；
- 请求体上限：普通接口 64 KB、识别历史 128 KB、AI 对话 128 KB、AI 识别 6 MB；
- SQL 全部使用 prepared statement；
- 日志不打印密码 / token / Authorization；
- 本地开发 HTTP，生产环境必须 HTTPS。

## 排障

| 现象 | 处理 |
| --- | --- |
| `EADDRINUSE` | 换 `PORT`，并同步改 `manifest.json` 代理 target |
| `Cannot find module 'node:sqlite'` | Node 版本低于 22.5，升级 Node |
| 前端 404 `/api/...` | 先启动后端；确认 H5 已重启 |
| 登录 1007 | 后端没启动 / 端口不对 |
| 登录 1004 | token 过期或 `secret.key` 被删，重新登录 |
| 收藏为空 | 首次登录会从服务端拉取；确认账号一致 |
| 识别 1010 | `server/.env` 缺 `BAIDU_API_KEY` / `BAIDU_SECRET_KEY` |
| 聊天 1010 | `server/.env` 缺 `LLM_API_KEY` |
| 聊天 1011 / 1012 | 网关地址或 Key 不对，或上游超时（看 `LLM_TIMEOUT`） |
| 静态页 404 / 样式丢失 | `PUBLIC_DIR` 指的不是 H5 构建产物根目录 |
| 物种接口返回空列表 | `SEED_DIR` 下没有 `species.json` / `groups.json`，或启动日志没有 `[db] loaded … species from seed` |
| 配图 404 | `SEED_DIR/media` 缺文件；文件名只允许 `[A-Za-z0-9._-]` |
| 反代后限流失效 | 设 `TRUST_PROXY=1`，并让 Nginx 传 `X-Forwarded-For` |

## 目录

```
server/
├─ index.js          启动 + 路由注册 + 静态托管入口
├─ config.js         端口 / DB / token / CORS / AI 配置
├─ router.js         极简路由
├─ .env.example      配置模板（复制成 .env）
├─ lib/
│  ├─ http.js        CORS / JSON / 错误响应 / 客户端 IP
│  ├─ db.js          SQLite 建表 / 查询
│  ├─ password.js    scrypt
│  ├─ token.js       HMAC token
│  ├─ validate.js    参数校验
│  ├─ rate-limit.js  限流
│  ├─ auth.js        Bearer 鉴权
│  ├─ errors.js      错误码
│  ├─ baidu.js       百度动物识别（token 缓存 + 错误映射）
│  ├─ llm.js         大模型网关调用（停止生成 / 超时 / 知识注入）
│  ├─ species-kb.js  知识库索引、名称匹配、物种序列化
│  └─ static.js      H5 产物托管 + /media 配图
├─ routes/
│  ├─ auth.js
│  ├─ user.js
│  ├─ favorites.js
│  ├─ recognitions.js
│  ├─ species.js
│  ├─ feedback.js
│  └─ ai.js
├─ seed/             知识库种子（species.json / groups.json / media）
├─ data/             运行时生成（gitignore）
└─ start.bat
```
