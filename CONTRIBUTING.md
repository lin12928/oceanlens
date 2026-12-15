# 观海识物 OceanLens（v3.0.0）团队协作指南

> 本项目为 **2025 级软件技术专业实训第 05 组**（陈宏毅、杨万权、林圳荣、赖星州）全栈工程。  
> 若使用 AI 编程助手（Cursor / Antigravity / Claude Code / Codex / Copilot 等）参与开发，请直接让其阅读 [docs/AI助手协作与开发规范.md](docs/AI助手协作与开发规范.md)。

---

## 一、环境准备与一键启动

- **Git 版本建议**：推荐使用 **Git 2.55.0.5+**（修复 Windows 漏洞 CVE-2026-62960）；未安装 Git 可直接解压便携版 `PortableGit-2.55.0.5-64-bit.7z`。
- **一键起服**：克隆后双击根目录 `一键安装与启动.bat`，详细说明见 [docs/v3.0-环境搭建与三端启动手册.md](docs/v3.0-环境搭建与三端启动手册.md)。本地 `server/.env` 仅保存在本机，**绝不提交入库**。

---

## 二、克隆与身份配置（首次执行一次）

```bash
git clone https://github.com/milechazi/oceanlens.git
cd oceanlens

# 绑定自己的姓名与 GitHub 账号邮箱（贡献记录才能正确关联头像）
git config user.name "你的名字"
git config user.email "你注册GitHub的邮箱"
```

---

## 三、标准分支协作流程（严禁直接推送 `master`）

```bash
# 1. 拉取最新主分支
git checkout master
git pull origin master

# 2. 创建个人功能分支（命名：类型/姓名拼音-简短任务）
git checkout -b feat/你的拼音-任务名

# 3. 仅添加自己改动的文件并规范提交（严禁 git add .）
git status
git add <改动的文件路径>
git commit -m "feat(范围): 中文说明"

# 4. 推送个人分支，在 GitHub 网页发起 Pull Request（PR）由组长审核合并
git push -u origin feat/你的拼音-任务名
```

提交类型统一使用：`feat` / `fix` / `docs` / `style` / `refactor` / `test` / `chore`。

---

## 四、成员分工与目录边界

| 成员 | 角色 | 负责目录 | 推荐分支示例 |
| --- | --- | --- | --- |
| **陈宏毅** | 组长 · 全栈架构 / 后端与安全 | `server/`、迁移、云部署与合并审核 | `master` / `feat/chen-*` |
| **杨万权** | 手机端用户端 + 视觉与 PPT | `pages/`、`pkg-*`、`components/`、`static/` | `feat/yang-*` |
| **林圳荣** | PC 电脑端管理后台 | `admin-web/` | `feat/lin-*` |
| **赖星州** | 数据工程 + 自动化测试与手册 | `server/data-seeds/`、`server/tests/`、`labs-v3/`、`docs/` | `test/lai-*` / `docs/lai-*` |

---

## 五、提交前自检清单

- 改动 `admin-web/`：`cd admin-web && npm run build` 返回 `EXIT=0`
- 改动 `server/`：`node --check <改动文件>` 且 `node --test server/tests/*.test.js` 全绿
- 改动用户端：无 `console.log` / `debugger`，网络请求走 `utils/request.js`，路由跳转走 `config/routes.js`
- 确认 `git status` 不包含 `.env`、数据库 `.db`、密钥或未授权目录改动
