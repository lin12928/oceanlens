# 观海识物 OceanLens（v3.0.0）团队 Git 协作与 AI 助手规范指南

> 本项目为 **2025 级软件技术专业实训第 05 组**（陈宏毅、杨万权、林圳荣、赖星州）全栈工程。  
> 为确保**代码零冲突、密钥零泄露、Git 提交记录与 4 人分工 100% 对应**，请所有组员及组员使用的 AI 编程助手共同遵守本规范。

---

## 第一部分：组员 Git 协作 5 分钟上手（真人必看）

### 0. 环境准备（Git 与一键起服）

- **Git 版本要求**：推荐使用 **Git 2.55.0.5+**（已修复 Windows 高危漏洞 CVE-2026-62960）。若电脑尚未安装 Git，可直接解压组长分享的便携版 `PortableGit-2.55.0.5-64-bit.7z`，绿色免安装。
- **克隆后首次启动**：双击项目根目录的 `一键安装与启动.bat`（详细图文见 `docs/v3.0-环境搭建与三端启动手册.md`），本地 `server/.env` 仅存本机，**绝不上传 GitHub**。

### 1. 克隆仓库并绑定自己的真实身份（只需做一次）

```bash
# 1) 克隆仓库
git clone https://github.com/milechazi/oceanlens.git
cd oceanlens

# 2) 配置自己的姓名与 GitHub 绑定邮箱（务必填自己 GitHub 账号邮箱，否则贡献榜不显示头像！）
git config user.name "你的名字拼音或真名"
git config user.email "你注册GitHub时用的邮箱@example.com"
```

> **提示**：如果你不想公开真实邮箱，可在 GitHub `Settings -> Emails` 里查看你的专属隐私邮箱（形如 `数字+用户名@users.noreply.github.com`）填到上面。

### 2. 三步标准协作流程（严禁直接向 `master` 推送）

每次改代码或文档，**严格按以下 4 步走**：

```bash
# 第一步：切回主分支并拉取组长最新代码
git checkout master
git pull origin master

# 第二步：开一条自己的功能分支（命名：类型/姓名拼音-简短任务）
git checkout -b feat/lin-admin-polish

# 第三步：改完文件后，只添加自己改过的文件并规范提交（严禁 git add .）
git status
git add admin-web/src/views/login/LoginView.vue
git commit -m "feat(admin): 优化管理端登录页提示与学号署名"

# 第四步：把自己的分支推上 GitHub，然后在网页端点击「Compare & pull request」提 PR
git push -u origin feat/lin-admin-polish
```

> **提交信息格式**：`类型(范围): 中文说明`  
> 常用类型：`feat`（新功能）/ `fix`（修缺陷）/ `docs`（文档）/ `style`（样式排版）/ `test`（测试）/ `chore`（工程杂项）。

### 3. 本周 3 位组员首次协作任务（让 4 人提交记录与分工表完全对齐）

| 组员 | 负责目录边界 | 推荐首个分支名 | 首次上手小任务（约 10 分钟） |
| --- | --- | --- | --- |
| **杨万权** | `pages/`、`pkg-*`、`components/`、`static/` | `feat/yang-mobile-polish` | 核对移动端页面文案/主题细节或补充 HBuilderX 打包说明，确认 H5 构建无报错后提交并提 PR |
| **林圳荣** | `admin-web/`、`docs/实训交付手册-05组-观海识物.md`（学号处） | `feat/lin-admin-studentid` | ① 补齐交付手册里的个人学号；② 在 `admin-web/` 做一处界面/提示微调并跑 `npm run build` 验证通过后提 PR |
| **赖星州** | `server/data-seeds/`、`server/tests/`、`labs-v3/`、`docs/` | `test/lai-local-verify` | 在本机运行 `import-csv.js --validate-only`、`node --test server/tests/*.test.js`、`node labs-v3/run.mjs --all`，把复测日志摘要补充到验收文档并提 PR |

### 4. 遇到 Git 常见报错怎么办？

- **不小心改乱了未提交的文件**：`git checkout -- <单个文件名>`（只还原这一个文件）
- **不小心直接在 `master` 上写了改动但还没 commit**：立刻执行 `git checkout -b feat/我的分支`，改动会自动带去新分支
- **提 PR 时提示和 `master` 有冲突**：不要强推，在群里发截图联系组长（陈宏毅）一起解决

---

## 第二部分：给组员 AI 编程助手的专属开发规范（直接喂给 AI）

组员如果使用 **Cursor / Antigravity / Claude Code / Codex / GitHub Copilot / Trae** 等 AI 工具辅助写代码，请在每次新开对话时把下面这段提示词**原封不动复制发给 AI**，防止 AI 误改别人代码、破坏零依赖架构或把密钥传上公开仓库：

```markdown
你正在协助我参与团队全栈项目「观海识物 OceanLens v3.0.0」（GitHub 公开仓库）的协作开发。
动手前你必须先阅读根目录的 `CONTRIBUTING.md` 和 `README.md`，并无条件遵守以下 6 条硬红线：

1. 【Git 分支红线】
   - 严禁直接在 `master` 分支提交或推送代码；动文件前先检查 `git branch --show-current`，必须在我的个人特性分支（如 `feat/<我的拼音>-<任务>`）上开发。
   - 严禁执行 `git push --force`、`git reset --hard`、`git add -A`、`git add .`；提交时只显式 `git add` 本次任务修改的单个文件路径。
   - 严禁修改历史提交或随意合并进 `master`，一切通过 GitHub Pull Request 交由组长审核合入。

2. 【分工目录边界（只改我负责的目录，绝不顺手重构别人模块）】
   - 我的身份与授权目录是：（← 请组员在这里填自己：杨万权=`pages/`+`pkg-*` / 林圳荣=`admin-web/` / 赖星州=`server/data-seeds/`+`server/tests/`+`labs-v3/`+`docs/`）。
   - 未经组长同意，严禁修改 `server/migrations/` 历史 SQL 文件（存在 SHA-256 防篡改校验，改完直接启动报错！）、严禁修改鉴权与安全中间件。

3. 【架构与零依赖铁律】
   - 后端 `server/` 是纯 Node.js 24 零第三方依赖架构（原生 `node:sqlite` / `fetch` / `crypto`），严禁在根目录或 `server/` 执行 `npm install express axios dotenv` 等引入外部包！
   - 电脑端 `admin-web/` 统一使用 Vue 3 `<script setup>` + Element Plus + Pinia + Vue Router，所有请求走 `admin-web/src/utils/request.js`。
   - 手机端用户端（uni-app Vue 3）保持 Options API + `setup()` 取 Pinia store 的现有风格，所有请求只走 `utils/request.js`，页面跳转只走 `config/routes.js`，禁止手写 `/pages/...` 路径或遗留 `console.log` / `debugger`。

4. 【公开仓库安全铁律（严防泄露）】
   - 严禁在任何源码、文档、注释或提交记录中写入真实 API Key（大模型 / 百度 / 高德 / 和风）、真实云端管理员密码、SSH 私钥或 `.env` 文件内容。
   - 如需新增环境变量，只能在 `.env.example` 中写空占位符与中文注释。
   - 严禁绕过安全 8 项红线：SQL 必须参数化 `?`、上传必过四道关魔数校验、删除有关联子表必返 `409`、GPS 距离必须后端重算、CSV 导出必带 UTF-8 BOM 与 `=+-@` 防注入转义。

5. 【最小改动原则】
   - 只完成我本次明确提出的需求，不做顺手格式化全文件、不改无关代码的缩进或行尾（仓库已配置 `.gitattributes` 统一 LF）。

6. 【交付前自检】
   - 修改 `admin-web/` 必须执行 `cd admin-web && npm run build` 确认 `EXIT=0`；
   - 修改 `server/` 必须执行 `node --check <改动文件>` 和 `node --test server/tests/*.test.js` 确认 32/32 全部通过；
   - 回复时列出：当前分支名、改动文件清单、验证命令真实输出，以及我接下来要跑的 `git add / commit / push` 命令。
```
