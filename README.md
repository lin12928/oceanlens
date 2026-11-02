# 海洋生物识别（uni-app）

移动应用开发课程作业：在已有的「拍照识别 / 物种百科 / AI 问答」基础上，补齐**登录、注册、个人中心**，并整理了一套轻量的认证与请求基础设施。

## 功能

- **登录**：账号 / 密码、密码明文切换、"记住密码"、登录态持久化、登录后跳转；
- **注册**：账号唯一性、昵称、密码强度、确认密码、用户协议；
- **个人中心**：未登录 / 已登录双态、识别记录数、收藏数、使用天数、功能入口、退出登录；
- **收藏**：详情页收藏 / 取消收藏，个人中心查看收藏列表；
- **既有功能**：拍照识别、物种百科、物种详情、识别历史、AI 问答保持可用。

## 技术栈

| 项 | 说明 |
| --- | --- |
| 框架 | uni-app + Vue 3（Options API） |
| 编译器 | HBuilderX 5.07 内置 Vite 5 |
| 状态 | `reactive` 单例（`store/user.js`），未引入 Pinia / Vuex |
| 认证 | 默认本地 mock；可切换 `AUTH_MODE = 'http'` 接真实后端 |
| 依赖 | 无 npm 依赖，HBuilderX 打开即可运行 |

## 运行

### 方式一：HBuilderX（推荐）

1. HBuilderX 打开本目录；
2. 运行 → 运行到浏览器 → Chrome；
3. 打开 `#/pages/login/login` 或从首页「个人中心」进入。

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

> 注意：Windows 下 dev server 运行时不要用编辑器直接改 `.vue`，Vite watcher 可能在临时文件上抛 `EBUSY` 并退出。改完代码重启服务即可。

### 演示账号

| 账号 | 密码 | 昵称 |
| --- | --- | --- |
| `2502580009` | `cxk123456` | 陈宏毅 |

首次登录时自动写入本地用户表（`cxk_users`），也可以在注册页自己注册一个新账号。

## 目录

```
api/            接口层：auth（契约）、local-auth（本地实现）、request（HTTP 封装）
components/     cxk-navbar（自定义导航）、auth-field（表单字段）
config/         app.js（应用常量）、baidu.js（百度配置）、secret.local.js（密钥，gitignore）
mock/           物种数据（25 种 + 详情资料）
pages/          index / list / detail / identify / chat / login / register / profile
store/          user.js：登录态单例
utils/          storage / hash / validate / toast / auth-guard / favorites
docs/           方案规划书、执行计划书、变更说明、screenshots/
tools/          screenshot.mjs（CDP 截图脚本，不参与打包）
```

## 登录态与数据

| 键 | 内容 | 说明 |
| --- | --- | --- |
| `auth_token` | mock token | 7 天有效，退出清除 |
| `auth_user` | 用户资料 | 与 token 一起恢复 |
| `rememberLogin` | `{username,password}` | 课件约定：勾选才存，不勾即清 |
| `cxk_users` | 本地用户表 | 口令存盐 + 散列，不存明文 |
| `favorites:<uid>` | 收藏的物种 id | 按用户隔离 |
| `recognize_history` | 识别历史 | 识别成功后写入 |

## 截图

| 文件 | 状态 |
| --- | --- |
| `docs/screenshots/个人中心-未登录.png` | 未登录个人中心 |
| `docs/screenshots/登录页.png` | 登录页 |
| `docs/screenshots/个人中心-已登录.png` | 登录后的个人中心 |

三张图由 `tools/screenshot.mjs` 通过 Chrome DevTools Protocol 生成（390×844，DPR 2）。运行前需先启动 H5 开发服务器：

```powershell
node tools/screenshot.mjs
```

## 安全说明（重要）

- 本项目的"记住密码"按课件要求保存**账号 + 密码明文**到 `rememberLogin`，仅用于教学演示，默认不勾选；真实项目应只保存账号，或使用系统安全存储。
- 百度 AI 密钥放在 `config/secret.local.js`（已被 `.gitignore` 忽略），工程用 Vite 的可选加载读取它：**没有这个文件也能正常构建**，只是拍照识别会提示"未配置密钥"。公开分享时可只保留 `secret.example.js`。
- 本地 mock 的密码散列是演示级实现，不能替代服务端 bcrypt / scrypt / argon2。

## 已知限制

- 默认使用本地 mock 认证，数据只存在当前浏览器；
- 真实后端（`server/`）尚未落地，`AUTH_MODE = 'http'` 只保留了接口契约；
- App 端 base64 分支代码已补，但本机没有 App 运行环境，未实测；
- AI 问答配置抽屉里仍保留一个指向 `localhost:5178` 的本地转发入口（原工程遗留，未参与本次范围）。

## 文档

- [方案规划书](docs/方案规划书.md)
- [执行计划书](docs/执行计划书.md)
- [变更说明](docs/变更说明.md)
