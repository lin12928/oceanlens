# 海洋生物识别（uni-app）

移动应用开发课程作业：在已有的「拍照识别 / 物种百科 / AI 问答」基础上，补齐**登录、注册、个人中心、收藏**，接入 **Pinia 全局状态**，并附带一套零依赖的 **Node + SQLite 本地后端**。

## 功能

- **登录**：账号 / 密码、密码明文切换、"记住密码"、登录态持久化、登录后跳转；
- **注册**：账号唯一性、昵称、密码强度、确认密码、用户协议；
- **个人中心**：未登录 / 已登录双态、识别记录数、收藏数、使用天数、功能入口、退出登录；
- **编辑资料**：昵称、个性签名、6 个预设头像；
- **账号安全**：修改密码，成功后强制重新登录；
- **收藏**：详情页收藏 / 取消收藏，个人中心查看收藏列表；
- **识别历史**：local 模式存本机；http 模式同步结果 + 240px 缩略图，换浏览器可恢复；
- **后端**：注册 / 登录 / me / logout / 改资料 / 改密码 / 收藏 / 识别历史 / 统计，SQLite 持久化；
- **既有功能**：拍照识别、物种百科、物种详情、AI 问答保持可用。

## 技术栈

| 项 | 说明 |
| --- | --- |
| 框架 | uni-app + Vue 3（Options API） |
| 编译器 | HBuilderX 5.07 内置 Vite 5 |
| 状态 | **Pinia**（`defineStore('user')`，HBuilderX 内置 2.1.7，无需 npm install） |
| 认证 | 默认本地 mock；可切换 `AUTH_MODE = 'http'` 接 `server/` |
| 后端 | Node 内置 `http` + `node:sqlite` + `scrypt` + HMAC token，零 npm 依赖 |
| 依赖 | 前端无 npm 依赖；后端要求 Node ≥ 22.5 |

## 运行

### 方式一：HBuilderX（推荐，默认本地模式）

1. HBuilderX 打开本目录；
2. 运行 → 运行到浏览器 → Chrome；
3. 打开 `#/pkg-user/login/login`，或直接点底部 tabBar 的「我的」进入个人中心。

默认 `AUTH_MODE = 'local'`，**不需要启动后端**，登录数据存在浏览器 Storage。

### 方式二：命令行 H5 开发服务器

```powershell
$env:HX_APP_ROOT           = 'A:\work\APP1\HBuilderX'
$env:UNI_HBUILDERX_PLUGINS = 'A:\work\APP1\HBuilderX\plugins'
$env:UNI_PLATFORM          = 'h5'
$env:UNI_INPUT_DIR         = 'A:\work\sss\！！！\CXK+'
$env:NODE_ENV              = 'development'

node 'A:\work\APP1\HBuilderX\plugins\uniapp-cli-vite\node_modules\vite\bin\vite.js' `
  --config 'A:\work\APP1\HBuilderX\plugins\uniapp-cli-vite\vite.config.js' `
  --host 127.0.0.1 --port 5180 --strictPort
```

浏览器打开 `http://127.0.0.1:5180/#/pages/index/index`。

> Windows 下 dev server 运行时不要用编辑器直接改 `.vue`，Vite watcher 可能在临时文件上抛 `EBUSY` 并退出。改完代码重启服务即可。

### 演示账号

| 账号 | 密码 | 昵称 |
| --- | --- | --- |
| `2502580009` | `cxk123456` | 陈宏毅 |

- `local` 模式：首次登录自动写入本地用户表 `cxk_users`；
- `http` 模式：后端首次启动自动写入 SQLite，账号密码相同。

## 使用真实后端（可选，三步）

```powershell
# 1) 启动后端（Node ≥ 22.5）
cd A:\work\sss\！！！\CXK+
node server/index.js
```

```js
// 2) config/app.js
export const AUTH_MODE = 'http'
```

3. **重启 H5**（`manifest.json` 的 `/api` 代理只在 dev 生效）。

之后登录 / 注册 / 退出 / 收藏 / 识别历史 / 改密码 / 统计都走 `server/`，后端日志会打印每次请求。

> 默认保持 `local`，老师不启动后端也能直接看页面；要演示真实接口时再切 `http`。

## 目录

```
api/            接口层：auth（契约）、local-auth（本地实现）、user（收藏/统计/历史）、species、baiduai、llm
components/     CxkNavbar（自定义导航）、AuthField（表单字段）
config/         app.js（应用常量/AUTH_MODE）、routes.js（全部页面路径常量）、baidu.js、secret.local.js（密钥，gitignore）
mock/           物种数据（25 种 + 详情资料）
pages/          主包三个 tabBar 页：index（首页）/ list（百科）/ profile（我的）
pkg-species/    分包：detail（物种详情）
pkg-identify/   分包：identify（拍照识别）
pkg-chat/       分包：chat（AI 问答）
pkg-user/       分包：login / register / edit / security / history / favorites
stores/         Pinia：user（token / userInfo / isLogin）、search（首页搜索到百科 tab 的关键词中转）
static/tabbar/  tabBar 图标（81×81，未选中 / 选中两套）
utils/          request（HTTP 封装）/ api-error / router / storage / hash / validate / toast / auth-guard / favorites / recognitions / avatar
server/         Node + SQLite 后端（零依赖，见 server/README.md）
docs/           方案、执行计划、变更说明、接口文档、验收、课程检查点、截图
tools/          screenshot.mjs（CDP 截图脚本，不参与打包）
```

## 状态管理（Pinia）

`store/user.js`：

```js
export const useUserStore = defineStore('user', {
  state: () => ({ token: '', userInfo: null, ready: false }),
  getters: { isLogin: (state) => !!state.token },
  actions: { restore, login, register, logout, clearSession, updateUser }
})
```

- 页面通过 `useUserStore()` 读同一份状态，登录 / 退出后自动刷新；
- `auth_token` / `auth_user` 只是持久化副本，不再由页面各自读写；
- `request.js` 收到 401 会清 Storage 并广播 `auth:expired`，`App.vue` 统一清 Pinia 状态。

## 数据与存储

| 键 | 内容 | 说明 |
| --- | --- | --- |
| `auth_token` | token | 7 天有效，退出清除 |
| `auth_user` | 用户资料 | 与 token 一起恢复 |
| `rememberLogin` | `{username,password}` | 课件约定：勾选才存，不勾即清（明文，仅教学演示） |
| `cxk_users` | 本地用户表 | 仅 local 模式；口令存盐 + 散列 |
| `favorites:<uid>` | 收藏物种 id | local 模式为主；http 模式作为本地缓存 |
| `recognize_history` | 识别历史 | local 本地缓存；http 成功后同步服务端（结果 + 缩略图） |

## 后端

- 启动：`node server/index.js` 或双击 `server/start.bat`；
- 数据：`server/data/app.db`（gitignore）；密钥：`server/data/secret.key`；
- 接口：`/api/auth/*`、`/api/user/*`、`/api/health`；
- 文档：[server/README.md](server/README.md)、[后端接口文档](docs/后端接口文档.md)、[后端验收](docs/后端验收.md)。

安全设计：scrypt + 随机盐、HMAC token + `token_version`（退出即失效）、登录限流、CORS 白名单、64KB body 上限、prepared statement、日志脱敏。

## 截图

| 文件 | 状态 |
| --- | --- |
| `docs/screenshots/个人中心-未登录.png` | 未登录个人中心 |
| `docs/screenshots/登录页.png` | 登录页 |
| `docs/screenshots/个人中心-已登录.png` | 登录后的个人中心 |

三张图由 `tools/screenshot.mjs` 通过 Chrome DevTools Protocol 生成（390×844，DPR 2，实际 780×1688）。

```powershell
node tools/screenshot.mjs   # 需先启动 H5 开发服务器
```

## 安全说明（重要）

- "记住密码"按课件要求保存**账号 + 密码明文**到 `rememberLogin`，仅用于教学演示，默认不勾选；真实项目应只保存账号，或使用系统安全存储。
- 百度 AI 密钥放在 `config/secret.local.js`（gitignore）。工程用 Vite 的可选加载读取它：**没有这个文件也能正常构建**，只是拍照识别会提示"未配置密钥"。
- 本地 mock 的密码散列是演示级实现；真实后端已改用 `scrypt`，但仍不建议用于生产。
- 本地后端只监听 `127.0.0.1`，没有 HTTPS；生产环境必须加 TLS、反向代理与数据库备份。

## 已知限制

- App / 小程序端还没有做局域网 API_BASE 适配与真机验证；
- 头像只支持预设，用户自己上传头像（128px base64）还没做；
- 识别历史只同步结果 + 缩略图，原图仍留在本机；
- AI 问答配置抽屉里仍保留原工程的 `localhost:5178` 本地转发入口（未参与本次范围）。

## 文档

- [方案规划书](docs/方案规划书.md)
- [执行计划书](docs/执行计划书.md)
- [变更说明](docs/变更说明.md)
- [后端方案规划书](docs/后端方案规划书.md)
- [后端执行计划书](docs/后端执行计划书.md)
- [后端接口文档](docs/后端接口文档.md)
- [后端验收](docs/后端验收.md)
- [课程检查点](docs/课程检查点.md)
- [后续方案规划书](docs/后续方案规划书.md)
- [后续执行计划书](docs/后续执行计划书.md)
