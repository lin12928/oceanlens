# 海洋生物识别 · 本地后端

零 npm 依赖的 Node HTTP 服务：`node:http` + `node:sqlite` + `scrypt` + HMAC token。

## 运行要求

- Node.js **≥ 22.5**（`node:sqlite` 内置模块；本机实测 v24.22.2）
- 不需要 `npm install`
- 默认监听 `127.0.0.1:3000`

## 启动

```powershell
cd A:\work\sss\！！！\CXK+
node server/index.js
```

或双击 `server/start.bat`。

首次启动会：

1. 创建 `server/data/`；
2. 生成 `server/data/secret.key`（token 签名密钥）；
3. 创建 `server/data/app.db` 与 users / favorites / recognitions 表；
4. 写入演示账号 `2502580009 / cxk123456`。

看到这些日志即成功：

```
[db] seeded demo user: 2502580009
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
| GET | `/api/user/favorites` | Bearer | 收藏 id 列表 |
| PUT | `/api/user/favorites/:speciesId` | Bearer | 添加收藏（幂等） |
| DELETE | `/api/user/favorites/:speciesId` | Bearer | 取消收藏（幂等） |
| POST | `/api/user/recognitions` | Bearer | 新增识别历史（结果 + 缩略图） |
| GET | `/api/user/recognitions` | Bearer | 历史列表（limit / before） |
| DELETE | `/api/user/recognitions/:id` | Bearer | 删除一条历史 |
| DELETE | `/api/user/recognitions` | Bearer | 清空历史 |

完整请求 / 响应见 `../docs/后端接口文档.md`。

## 环境变量

| 变量 | 默认 | 说明 |
| --- | --- | --- |
| `PORT` | `3000` | 端口 |
| `HOST` | `127.0.0.1` | 改成 `0.0.0.0` 可供局域网访问 |
| `AUTH_SECRET` | 自动生成 | 生产环境请显式设置 |
| `AUTH_TTL` | `604800000` | token 有效期（7 天） |
| `DB_PATH` | `server/data/app.db` | 数据库文件 |
| `CORS_ORIGINS` | 本机 5180 / 8080 | 逗号分隔的允许来源 |

示例：

```powershell
$env:PORT=3001
node server/index.js
```

## 数据管理

- 数据库：`server/data/app.db`
- 密钥：`server/data/secret.key`
- 这两个都被 `.gitignore` 忽略，不随源码提交；
- 重置数据：停服务，删除 `server/data/app.db*`，重启自动重建并写演示账号；
- 备份：停服务后复制 `app.db`。

## 安全设计

- 密码只存 `scrypt` 哈希 + 16 字节随机盐；
- token 为 `uid.version.exp.signature`，HMAC-SHA256 签名，7 天过期；
- 退出登录 / 改密码会 `token_version++`，旧 token 立即失效；
- 登录失败 5 次 / 分钟（IP + 账号）触发 429 / 1009；
- 改密码 5 次 / 分钟（用户）触发 429 / 1009；
- 注册 10 次 / 分钟（IP）；
- 识别历史只存 240px 缩略图（≤48KB），原图不上传；每人最多 50 条；
- 请求体上限 64 KB；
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

## 目录

```
server/
├─ index.js          启动 + 路由注册
├─ config.js         端口 / DB / token / CORS
├─ router.js         极简路由
├─ lib/
│  ├─ http.js        CORS / JSON / 错误响应
│  ├─ db.js          SQLite 建表 / 查询
│  ├─ password.js    scrypt
│  ├─ token.js       HMAC token
│  ├─ validate.js    参数校验
│  ├─ rate-limit.js  限流
│  ├─ auth.js        Bearer 鉴权
│  └─ errors.js      错误码
├─ routes/
│  ├─ auth.js
│  ├─ user.js
│  └─ favorites.js
├─ data/             运行时生成（gitignore）
└─ start.bat
```
