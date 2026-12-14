# labs-v3 · 五个零依赖原理微实验

用**一条命令**把 v3.0 最容易被老师追问的四个技术点（地理围栏、上传魔数、CSV 防注入、请求防竞态）和 AI 上下文裁剪，全部在终端里跑给你看。

- **零依赖**：不装任何 npm 包，只用 Node 内置模块。
- **不连库、不联网**：不启动后端、不碰 `server/data/app.db`、不发任何外部请求。
- **不写磁盘**：实验 02 的"落盘"是用内存 `Map` 模拟的，跑完什么都不留下。
- **可以整目录删掉**：删了主系统照常运行，它只是教学道具。

## 怎么跑

```powershell
# 一次跑完 5 个实验（验收认的就是这条，全通过时 EXIT=0）
node labs-v3/run.mjs --all

# 只看清单：每个实验演示什么坑
node labs-v3/run.mjs --list

# 只跑指定的几个
node labs-v3/run.mjs 03 04

# 单独跑某一个（每个实验文件都能独立运行）
node labs-v3/03-csv-bom-injection.mjs
```

要求 Node ≥ 20.11（用到 `import.meta.filename`）；本机 v24.22.2 实测通过。
若终端中文乱码，先在 cmd 里执行 `chcp 65001`，或改用 Windows Terminal。

## 五个实验速查表

| 编号 | 文件 | 一句话讲什么 | 对应源码（v3.0） | 对应安全项 |
| :---: | --- | --- | --- | --- |
| 01 | `01-haversine.mjs` | 经纬度参数传反，50 米变成上万公里，游客永远打不上卡 | `server/lib/geo.js`、`server/routes/checkins.js` | S6 GPS 零信任 |
| 02 | `02-magic-bytes.mjs` | 把文本改名成 `.jpg` 就传进服务器？文件头魔数第一个不答应 | `server/lib/upload.js` | S5 上传四道关 |
| 03 | `03-csv-bom-injection.mjs` | 不加 BOM 中文全是乱码；不转义 `=1+1`，Excel 帮你执行公式 | `server/lib/csv.js` | S7 CSV 防注入 |
| 04 | `04-reqseq-race.mjs` | 慢的旧请求回包把快的新结果踩掉，加一把 `reqSeq` 序号锁根治 | `utils/request.js` 及各列表页 | 前端防竞态 |
| 05 | `05-prompt-budget.mjs` | 上下文超预算先成对砍历史、再截资料，唯独不许砍本轮提问 | `server/lib/prompt-budget.js` | AI 可审计闭环 |

> 五个实验文件分别为 **64 / 79 / 65 / 77 / 80 行**，全部落在「40~80 行」的区间内；
> `run.mjs` 是统一运行器（99 行），不演示原理，不计入该约束。

## 每个实验的"改坏一行"清单

这些脚本刻意留了**一处可以改坏的代码**。上台前改坏它、跑一遍、看断言从 PASS 翻成 FAIL，你就彻底懂了这个防御在防什么。

| 实验 | 改哪里 | 会发生什么 |
| :---: | --- | --- |
| 01 | 把 `haversine(spot.lat, spot.lng, visitor.lat, visitor.lng)` 的两个入参对调 | 距离从 54 米跳到 700 多万米，围栏判定从 200 变 400 |
| 02 | 删掉 `sniff()` 里的魔数比较，只信后缀 | `假图.jpg` 被当成合法图片放行（HTTP 200） |
| 03 | 删掉拼接 `BOM` 的那句 | 文件前 3 字节不再是 `EF BB BF`，Excel 打开中文乱码 |
| 03 | 删掉 `csvSafe()` 里 `/^[=+\-@]/` 的判断 | `=1+1`、`@SUM(A1:A9)` 原样写进 CSV，打开就执行 |
| 04 | 删掉 `if (seq !== page.reqSeq) return` | 页面停在用户几秒前输入的「海」，而不是当前的「海豚」 |
| 05 | 把 `keep` 里的 `- used` 删掉 | 总字符数超出预算，超长请求会被上游直接拒掉 |

改完记得改回去，再跑一次 `node labs-v3/run.mjs --all` 确认 5/5 通过。

## 输出长什么样

```
========================================================================
  观海识物 v3.0 · 原理微实验套件  labs-v3/
  Node v24.22.2 · 零依赖 · 不连库 · 不联网
  本次运行：全部 5 个实验
========================================================================

【微实验 01】Haversine 地理围栏：一个参数顺序，差出上万公里
----------------------------------------------------------------------
  [PASS] 同一点自算距离 -> 0 米
  [PASS] 正确顺序 (lat,lng) -> 54 米，约 50 米
  [PASS] 反传顺序 (lng,lat) -> 7,396,950 米
...

  实验 5/5 通过 · 断言 28/28 通过
  EXIT=0
```

## 约定

每个实验文件都是同一个形状，方便 `run.mjs` 统一调度，也方便你自己照抄着加第 6 个：

```js
export default async function run() {
  const checks = []
  const record = (name, ok, detail) => {
    checks.push({ name, ok, detail })   // 断言结果交给 run.mjs 汇总
    console.log(`  [${ok ? 'PASS' : 'FAIL'}] ${name} -> ${detail}`)
  }
  // …演示…
  return checks
}

// 直接 node 跑本文件时自己跑一遍；被 run.mjs 导入时只导出 run
if (import.meta.filename === process.argv[1]) await run()
```

`run.mjs` 会 import 每个实验、调用 `default()`、统计 `checks`，只要有一条 `ok === false`，整条命令就退出码 1 —— 和后面 `node --test` 的判定思路完全一致，只是不依赖任何测试框架。

> 想看这五个实验背后的完整原理、生活类比和答辩问答，读同批产出的讲义
> `docs/汇报信息/开发者学习资料/32-五个零依赖微实验看懂地理围栏魔数上传防注入与防竞态-dsh-Misc.md`。
