# 观海识物 OceanLens（v4.0+）团队协作与分支规范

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

## 三、三层分支架构与标准协作流程（`模块分支 → beta → master`）

仓库已建立清晰的 **三层分支体系**，`master` 与 `beta` 均已开启保护（禁强推、禁删、合流须经 Pull Request 审批）：

```text
  feat/mobile-ui    （杨万权 · 移动端前端与视觉） ──┐
  feat/admin-web    （林圳荣 · PC 管理后台）     ──┼──► PR 合入 ──► beta（预发布联调测试） ──► PR 验收发布 ──► master（生产稳定版）
  feat/agent-qa-docs（赖星州 · Agent扩展/测试/文档）──┘
```

### 日常开发 4 步走

```bash
# 1. 拉取远端全部最新分支，并切换到自己负责的模块分支
git fetch origin
git checkout feat/mobile-ui          # 替换为你的专属模块分支
git merge origin/beta                # 先同步最新 beta，减少合并冲突

# 2. 仅添加自己改动的文件并规范提交（严禁 git add .）
git status
git add <改动的文件路径>
git commit -m "feat(范围): 中文说明"

# 3. 推送到你自己的远端模块分支
git push -u origin feat/mobile-ui

# 4. 在 GitHub 网页发起 Pull Request：base 选 beta ← compare 选你的模块分支
#    在 PR 描述写上 Closes #对应Issue编号，等待组长审核合入 beta 联调！
```

提交类型统一使用：`feat` / `fix` / `docs` / `style` / `refactor` / `test` / `chore`。

---

## 四、成员分工、专属分支与目录边界

| 成员 | 角色 | 远端专属分支 | 负责目录 | PR 合并目标 |
| --- | --- | --- | --- | :---: |
| **陈宏毅** | 组长 · 全栈架构 / 后端与安全 / 发布 | `master` / `beta` | `server/`、迁移、云部署、审核与合流 | `beta → master` |
| **杨万权** | 手机端用户端 + 视觉与真机打包 | `feat/mobile-ui` | `pages/`、`pkg-*`、`components/`、`static/` | `feat/mobile-ui → beta` |
| **林圳荣** | PC 电脑端独立管理后台 | `feat/admin-web` | `admin-web/` | `feat/admin-web → beta` |
| **赖星州** | 生态工具扩展 + 自动化测试与手册 | `feat/agent-qa-docs` | `server/lib/agent/`、`server/tests/`、`labs-v3/`、`docs/` | `feat/agent-qa-docs → beta` |

---

## 五、提交前自检清单

- 改动 `admin-web/`：`cd admin-web && npm run build` 返回 `EXIT=0`
- 改动 `server/`：`node --check <改动文件>` 且 `node --test server/tests/*.test.js` 全绿
- 改动用户端：无 `console.log` / `debugger`，网络请求走 `utils/request.js`，路由跳转走 `config/routes.js`
- 确认 `git status` 不包含 `.env`、数据库 `.db`、密钥或未授权目录改动
