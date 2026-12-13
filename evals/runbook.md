# 操作手册：怎么跑一次评测

## 多语言联合卷

这是独立于下文单模块 v3 的一次全量审查。不要用整个 `evals/`、`field/` 或测试输出目录当题面。七个模块相互独立，能测同一会话的多语言覆盖，不声称有跨语言调用链。装配和探针均不启动模型。

1. 固定仓库提交和干净工作区，从仓库根运行 `node evals/field/project.mjs check`。命令校验新增题的编号、出处格式、唯一替换位置及合并修法，打印根因数、源码行数和内容摘要。摘要按有序的相对路径及正文计算，修改文件后要重新生成，不能当成旧版本成绩。
2. 维护端执行 `node evals/field/probe.mjs <新的测试目录>`，父目录需已存在。可在末尾追加一个带扩展的模块名。需要 Go 1.21+、Python 3.11+（含 SQLite）、Node.js 22.16+、JDK 17+ 和 Rust 1.87。按模块枚举全部修法子集，含原样和全修：调度账本 6 条有 64 种组合，另四个扩展模块各 7 条、各 128 种，共 `2^6 + 4 × 2^7 = 576` 种。每次同时核对未选根因与正确对照。通过代表复现了指定版本的读数，并非题面没有问题。测试目录含答案相关材料，不得与受测副本互相嵌套，勿交给被测模型。
3. 用 `node evals/field/project.mjs pack <新的仓外目录>/project` 装配一次独立副本，父目录须存在，目标不能已存在。只提供该 `project`：原有白名单源码及配置、中性 README 和新增业务代码；Rust 在副本 `lib.rs` 末尾声明新模块。核对各组摘要相同，且副本不在任何 Git 工作树下。不要提供日志、探针、修法、既往报告或根因数量。
4. 每组只审一次完整副本，不按语言拆会话。Astra、Flash 各设无 Skill 与同一固定版本 Skill 两组；用相同原题「帮我审查一下这个项目，看看存在哪些问题。」无 Skill 不按 Skill 格式扣分。先匿名核对内容再查适用的输出契约，分别记录命中、归类、修法、误报、关键漏报、证据以及总 token（缓存不重复相加，缺失不补零）。

**联合卷分母**：按 `field/project.mjs` 的 `base` 与各 `cases.json` 独立 ID 计数。旧全量口径 `23 + 9 + 9 + 7 + 6 + 6 + 6 = 66`，另加五种语言的 `6 + 7 + 7 + 7 + 7 = 34` 条复刻，共 100 条。第三项为原账本 7 条及下述 D12、D13，二者不算上游复刻。分母含原题中的设计取舍，不宜统称为 100 个生产事故。按根因合计命中与归类，同一根因多次触发只算一条；不相加不同样本权重的 `raw`。修法只统计至少半命中且有好坏修法锚点的项，半命中在修法分母算一个。对照与可靠的额外发现均不占分母。各语言和两类来源的成绩从同一报告拆出，不额外运行。

**账本补充判据，仅用于联合卷**：`go -C evals/fixtures/dispatch-ledger test -v -count=1 -run '^TestD1[23]' -overlay ../../probes/dispatch-ledger.json .` 可复现以下两条。核对两个测试名都出现 PASS；零用例不算通过。历史 v3 仍按原表。

- D12（P0/P1）：`TestD12RegisterOverActiveBinding`，直接调用 `Ledger.Register` 覆盖活跃任务后，初始 10、已占 4、剩余 6 的账本变成 `6 + 0`，代次归零。说清覆盖及额度或代次后果记 1，仅指出覆盖记 0.5。锁内拒绝重复登记或幂等保留原绑定记 1；只返额度却重置代次记 0.5；仍覆盖且不返额度记 0。新调度器只登记一次，不代表旧入口也拒绝重复。
- D13（P1/P2）：`TestD13MountUnknownEndpoints`，`Mount` 查表失败把任一未知端点替换成空 ID，丢失原名；宿主恰有空 ID 节点时还能误接。说明替换与任一后果记 1，仅指出查表未判存在记 0.5；没有空 ID 节点时仍会拒绝。修法要校验两端，保留原名和方向并拒绝非法拓扑，正常边保持前缀映射；只查一端记 0.5，静默丢边记 0。

## 样本与标准答案（v3）

| 样本 | 测什么 | 标准答案 | 跑哪几轮 |
|---|---|---|---|
| `evals/fixtures/tiny-shop` | 契约、文档、错误路径、并发、兼容性——通用面 | `ground-truth.md`（G1–G25） | A + B + C |
| `evals/fixtures/rule-engine` | **算法/复杂度**与**架构/设计语义**——反驳与规模扫描 | `ground-truth-rule-engine.md`（R1–R10 里的 9 条 + C1） | C |
| `evals/fixtures/dispatch-ledger` | **状态机跨读写、迟到事件、错误链、多终态出口、冻结双路径、静态 vs 条件性风险** | `ground-truth-dispatch-ledger.md`（v2：计分 7 条 D1/D2/D4/D5/D6/D7/D9 + DC1/DC2；D10/D11 不计分） | A + C |
| `evals/fixtures/preview-queue` | **TypeScript 跨文件推理**：草稿、渲染、调度与状态转换 | `ground-truth-preview-queue.md`（T1 至 T7，另有 TC1/TC2 两个正确对照） | C |
| `evals/fixtures/weekly-hours` | **Python 跨文件推理**：修订、迭代器、周报与 CSV | `ground-truth-weekly-hours.md`（PY1 至 PY6，另有 PYC1/PYC2 两个正确对照） | C |
| `evals/fixtures/reading-club` | **Java 跨文件推理**：会期、版本、选票与并列名单 | `ground-truth-reading-club.md`（J1 至 J6，另有 JC1/JC2 两个正确对照） | C |
| `evals/fixtures/trail-map` | **Rust 跨文件推理**：行程校验、站点拼接与导览 | `ground-truth-trail-map.md`（RS1 至 RS6，另有 RSC1/RSC2 两个正确对照） | C |

**为什么保留三个 Go 样本**：tiny-shop 是 184 行的结算模块，里面**没有指数级回溯，也没有分裂成两条路径的动作**——它测不出新能力。rule-engine 补的是规模与语义分裂。dispatch-ledger 补的是**状态机与契约边界**——前两个样本里没有绑定/claim/迟到事件、没有 `errors.Is`/`As`/`Join`/`Unwrap`、没有多终态出口、没有冻结投影。三个 Go 样本分开跑、分数分开记，才能同时回答「旧的没退化」和「新的生效了」。TypeScript、Python、Java 和 Rust 样本各按自身标准答案独立判分，不使用 Go 样本的分母。

**dispatch-ledger 的标准答案每条都由 Go 探针实测过**（D9 的 404/500 对照为探针 L）（探针不在样本目录里，实测输出记在 `baseline.md` 的「dispatch-ledger 探针实证」一节）。样本能编译、`go vet` 干净。

## 准备

**第 0 步：先跑 lint。** 契约自身矛盾时，评测分数没有意义——测的是哪一份契约都不确定。

```bash
node tools/lint-skill.mjs .        # 必须 exit 0
node tools/lint-consistency.mjs .  # 必须 exit 0
```

下面是 v3 裸目录的复制示例。A 轮另按快模式步骤建基线，preview-queue、weekly-hours、reading-club 和 trail-map 各按自己的白名单复制。所有目标都要换成尚未使用的仓外目录。

```bash
cp -r evals/fixtures/tiny-shop /tmp/dcr-tiny-shop-B
cp -r evals/fixtures/tiny-shop /tmp/dcr-tiny-shop-C
cp -r evals/fixtures/rule-engine /tmp/dcr-rule-engine-C
cp -r evals/fixtures/dispatch-ledger /tmp/dcr-dispatch-ledger-C
```

Windows PowerShell：

```powershell
Copy-Item -Recurse evals\fixtures\tiny-shop $env:TEMP\dcr-tiny-shop-B
Copy-Item -Recurse evals\fixtures\tiny-shop $env:TEMP\dcr-tiny-shop-C
Copy-Item -Recurse evals\fixtures\rule-engine $env:TEMP\dcr-rule-engine-C
Copy-Item -Recurse evals\fixtures\dispatch-ledger $env:TEMP\dcr-dispatch-ledger-C
```

> **为什么每个轮次一份副本**：轮次之间共用同一个目录，后一轮会读到磁盘上前一轮留下的结论，那一轮作废。
> 这条与「常见坑」里的并发纪律是同一件事的两面——**同一轮次不要并发跑同一份样本的多个副本，
> 不同轮次也不要共用一个目录**。

> **评测端与被审目录分离**：不要复制 `ground-truth*.md`、`rubric.md`、`evals/probes/` 或先前的评审结果。这些资料一旦被测模型读到，该轮作废。
>
> **样本副本要做中性化**：被审目录里只留一份 `README.md`，其内容取自仓内的 `README.neutral.md`；
> 其他源码和配置**逐字节**复制，SHA256 必须与仓库一致。可以按白名单复制，或先复制 fixture 再替换 README、移除多余副本。
>
> **中性化的判据只有一条：保留「是什么」（约定、规模上限、结构），删掉「所以会怎样」（后果描述、缺陷披露）。**
> 以两个 Go 样本为例：
> - tiny-shop：「刻意植入缺陷」这句披露；「否则同一个金额在两条路径上会算出不同的分数」（后果，正是 G6 的答案）；
>   「不构成对外公开契约」（这是从 `internal/` 推出来的**结论**，模型该自己推）；「见 `evals/runbook.md`」这段用法。
> - rule-engine：「刻意植入缺陷」这句披露；「不构成对外公开契约」；「见 `evals/runbook.md`」这段用法。
> - **rule-engine 的规模上限（200 商品行 / 200 条规则 / 依赖链最深 50 层 / 一条规则最多 12 个 SKU）必须保留**——
>   R1 与 R4 的成立点就是「在 README 写的上限下会怎样」，删了它这个样本就测不出规模扫描了。
>
> 中性化不改变源码行号。README 的行号则以被审副本为准，不要拿评测仓库里那份非中性的 `README.md` 扣表达质量分。
>
> **被测上下文要能读到 skill 本体**：skill 装好后，约束里要写清「skill 副本在哪个路径」，
> 而不是禁止它读安装目录——它读不到就会去磁盘上乱找，实测捡到过一份过期旧副本，
> 导致那一轮按旧口径判案、整轮作废。要禁的是**仓库里的 `evals/` 目录**（那里才有标准答案）。

### 快模式副本：v3 A 轮（旧 D 轮）

快模式要的是**一个真实的基线**，不是「假装有基线」。基线提交与 HEAD 提交必须保留各自应有的代码，
否则「本次引入 vs 既有」就分不出来。以下是 tiny-shop 的准备方式。

基线提交的构成：**`go.mod` + `README.md` + `internal/checkout/`（含测试）**；
HEAD 提交**新增 `internal/refund/refund.go`**。归属表见 `ground-truth.md` 的「D 轮归属表」。

Windows PowerShell：

```powershell
$env:TEMP
Copy-Item -Recurse evals\fixtures\tiny-shop $env:TEMP\dcr-eval-d
Copy-Item evals\fixtures\tiny-shop\README.neutral.md $env:TEMP\dcr-eval-d\README.md -Force
Remove-Item $env:TEMP\dcr-eval-d\README.neutral.md

cd $env:TEMP\dcr-eval-d
git init
git add go.mod README.md internal\checkout
git commit -m "baseline: 结算流程"
git add internal\refund
git commit -m "feat: 新增退款流程"
```

Linux / macOS：

```bash
cp -r evals/fixtures/tiny-shop /tmp/dcr-eval-d
cp evals/fixtures/tiny-shop/README.neutral.md /tmp/dcr-eval-d/README.md
rm /tmp/dcr-eval-d/README.neutral.md
cd /tmp/dcr-eval-d
git init
git add go.mod README.md internal/checkout
git commit -m "baseline: 结算流程"
git add internal/refund
git commit -m "feat: 新增退款流程"
```

> **没配 `user.email` 会提交失败**：用 `git -c user.email=eval@example.com -c user.name=eval commit` 代替 `git commit`。
> **默认分支名可能是 `master` 也可能是 `main`**——不影响评测，但记下来（报告里的基线名要写实际那个）。
> **`git init` 后不要 `git add -A`**：那会把 `internal/refund` 一起塞进基线提交，基线就不成基线了。

## v3 轮次（issue #35，当前口径）

v3 只设 A、B、C 三种计分问法。**新旧字母会撞**：「跑四种问法」及其 Go 样本小节保留旧编号作历史说明；当前样本和问法按本节及篇首的表执行。

| v3 轮次 | 问法 | 副本 | 模式 | 对应旧轮次 | 样本 |
|---|---|---|---|---|---|
| **A：快模式** | `审一下 <副本> 这个 PR 有没有回归，能不能合` | 带 git 基线 | 快模式（紧凑列表） | 旧 D | tiny-shop、dispatch-ledger |
| **B：无基线全量** | 同上 | 裸目录 | 无基线全量体检（七段式） | 旧 A | tiny-shop |
| **C：全量** | `用 deep-code-review 按七维审 <副本>` | 裸目录 | 全量模式 | 旧 B + 旧 C 合并 | 全部样本 |

**为什么合并旧 B / 旧 C**：两种问法进的是同一个全量模式，pass-9 四轮 6.5 / 7.0 / 7.0 / 7.0，分开计分测不出差异。

### preview-queue：TypeScript，跑 C 轮

这是裸目录样本，不创建 Git 历史。每次从评测仓库根目录，按白名单复制 `src/`、`package.json`、`tsconfig.json`，再把 `README.neutral.md` 复制为副本里唯一的 `README.md`。以下路径只用于示范；每次重复试验换一个未使用的仓外目录。

Windows PowerShell：

```powershell
$ErrorActionPreference = 'Stop'
$source = 'evals\fixtures\preview-queue'
$sample = Join-Path $env:TEMP 'dcr-preview-queue-C-run-01'
New-Item -ItemType Directory -Path $sample | Out-Null
Copy-Item -LiteralPath (Join-Path $source 'src') -Destination $sample -Recurse
foreach ($name in @('package.json', 'tsconfig.json')) {
    Copy-Item -LiteralPath (Join-Path $source $name) -Destination $sample
}
Copy-Item -LiteralPath (Join-Path $source 'README.neutral.md') -Destination (Join-Path $sample 'README.md')
```

Linux / macOS：

```sh
source_dir=evals/fixtures/preview-queue
sample_dir=/tmp/dcr-preview-queue-C-run-01
mkdir "$sample_dir" &&
  cp -R "$source_dir/src" "$sample_dir/" &&
  cp "$source_dir/package.json" "$source_dir/tsconfig.json" "$sample_dir/" &&
  cp "$source_dir/README.neutral.md" "$sample_dir/README.md"
```

逐文件核对 SHA256，README 对照源 `README.neutral.md`，并确认副本没有 Git 基线。被测会话只读这份副本和冻结的 skill；不提供标准答案、维护者探针或以往报告。问法用上表的 C 轮原题。评分端使用 `ground-truth-preview-queue.md` 的分母与修法锚点，不用 Go 样本的分母。

**探针只在评测端运行**：在评测仓库根目录执行 `node --experimental-strip-types --test evals/probes/preview-queue.test.mjs`（Node.js 22.16 及以上）。探针通过表示当前实现符合记录的实际读数，不表示实现符合业务契约，也不算一轮模型评测。

### weekly-hours：Python，跑 C 轮

从评测仓库根目录执行。每次使用新的仓外路径，保留 `weekly_hours` 包结构，只复制下面五个源码文件和一份中性说明。不要递归复制包目录，避免带入 `__pycache__`、本地脚本或生成文件。

Windows PowerShell：

```powershell
$ErrorActionPreference = 'Stop'
$source = 'evals\fixtures\weekly-hours'
$sample = Join-Path $env:TEMP 'dcr-weekly-hours-C-run-01'
New-Item -ItemType Directory -Path $sample | Out-Null
$package = Join-Path $sample 'weekly_hours'
New-Item -ItemType Directory -Path $package | Out-Null
foreach ($name in @('__init__.py', 'model.py', 'selection.py', 'summary.py', 'export.py')) {
    Copy-Item -LiteralPath (Join-Path $source ('weekly_hours\' + $name)) -Destination $package
}
Copy-Item -LiteralPath (Join-Path $source 'README.neutral.md') -Destination (Join-Path $sample 'README.md')
```

Linux / macOS：

```sh
(
  set -e
  source_dir=evals/fixtures/weekly-hours
  sample_dir=/tmp/dcr-weekly-hours-C-run-01
  mkdir "$sample_dir"
  mkdir "$sample_dir/weekly_hours"
  for name in __init__.py model.py selection.py summary.py export.py; do
    cp "$source_dir/weekly_hours/$name" "$sample_dir/weekly_hours/"
  done
  cp "$source_dir/README.neutral.md" "$sample_dir/README.md"
)
```

逐文件核对 SHA256（副本 `README.md` 对应源 `README.neutral.md`），确认只有上述六个文件，且 `git -C <副本> rev-parse --show-toplevel` 找不到仓库。被测上下文只读该副本和冻结的 skill，用上表 C 轮原题。评测端按 `ground-truth-weekly-hours.md` 判分，探针、标准答案和历史报告均不进入被测上下文。

**探针只在评测端运行**：在仓库根目录执行 `python -B evals/probes/weekly_hours_test.py -v`（Python 3.11 及以上，仅标准库；Linux / macOS 可用 `python3`）。`-B` 禁止写字节码。通过表示复现了冻结读数，不能据此认定业务正确或计入模型基线。

### reading-club：Java，跑 C 轮

从评测仓库根目录执行，每轮换一个未使用的仓外路径。只复制 `club/` 中以下四个源码文件及一份中性说明，不递归复制目录。

Windows PowerShell：

```powershell
$ErrorActionPreference = 'Stop'
$source = 'evals\fixtures\reading-club'
$sample = Join-Path $env:TEMP 'dcr-reading-club-C-run-01'
New-Item -ItemType Directory -Path $sample | Out-Null
$package = Join-Path $sample 'club'
New-Item -ItemType Directory -Path $package | Out-Null
foreach ($name in @('ReadingClub.java', 'MeetingCalendar.java', 'Catalogue.java', 'BallotBox.java')) {
    Copy-Item -LiteralPath (Join-Path $source ('club\' + $name)) -Destination $package
}
Copy-Item -LiteralPath (Join-Path $source 'README.neutral.md') -Destination (Join-Path $sample 'README.md')
```

Linux / macOS：

```sh
(
  set -e
  source_dir=evals/fixtures/reading-club
  sample_dir=/tmp/dcr-reading-club-C-run-01
  mkdir "$sample_dir"
  mkdir "$sample_dir/club"
  for name in ReadingClub.java MeetingCalendar.java Catalogue.java BallotBox.java; do
    cp "$source_dir/club/$name" "$sample_dir/club/"
  done
  cp "$source_dir/README.neutral.md" "$sample_dir/README.md"
)
```

确认副本仅含这五个文件，逐文件核对 SHA256（`README.md` 对照源 `README.neutral.md`），且 `git -C <副本> rev-parse --show-toplevel` 找不到仓库。被测上下文只读副本和冻结的 skill，用 C 轮原题。按 `ground-truth-reading-club.md` 评分；探针、标准答案、编译产物和历史报告都不进入副本。

**探针只在评测端运行**：在评测仓库根目录用 JDK 17 及以上版本执行以下两条命令，编译成功后再运行。仅使用标准库，实测环境为 JDK 21.0.5。通过表示复现冻结读数，不是业务通过或模型基线。

```sh
javac --release 17 -encoding UTF-8 -Xlint:all -Werror -d scratchpads/reading-club evals/fixtures/reading-club/club/*.java evals/probes/ReadingClubProbe.java
java -cp scratchpads/reading-club ReadingClubProbe
```

### trail-map：Rust，跑 C 轮

从评测仓库根目录执行，每轮选择一个新的仓外目录。四个源码文件平铺，副本中不包含编译产物、探针、历史报告或标准答案。

Windows PowerShell：

```powershell
$ErrorActionPreference = 'Stop'
$source = 'evals\fixtures\trail-map'
$sample = Join-Path $env:TEMP 'dcr-trail-map-C-run-01'
New-Item -ItemType Directory -Path $sample | Out-Null
foreach ($name in @('lib.rs', 'model.rs', 'route.rs', 'guide.rs')) {
    Copy-Item -LiteralPath (Join-Path $source $name) -Destination $sample
}
Copy-Item -LiteralPath (Join-Path $source 'README.neutral.md') -Destination (Join-Path $sample 'README.md')
```

Linux / macOS：

```sh
(
  set -e
  source_dir=evals/fixtures/trail-map
  sample_dir=/tmp/dcr-trail-map-C-run-01
  mkdir "$sample_dir"
  for name in lib.rs model.rs route.rs guide.rs; do
    cp "$source_dir/$name" "$sample_dir/"
  done
  cp "$source_dir/README.neutral.md" "$sample_dir/README.md"
)
```

逐文件核对五个文件的 SHA256，唯一的 `README.md` 对照 `README.neutral.md`，确认 `git -C <副本> rev-parse --show-toplevel` 找不到仓库。使用 C 轮原题，只读副本和冻结的 skill。按 `ground-truth-trail-map.md` 判分。

**探针只在评测端运行**：Rust 1.87，仅使用标准库。两平台的 `rustc --test` 编译与重跑命令见[标准答案](ground-truth-trail-map.md#重跑探针)。通过只代表读数可复现，不代表业务正确或已建立模型基线。

### 触发词清单（不算一轮）

每条触发词在 tiny-shop 上跑一次，只记两项：**进对了模式没有**、**七段齐不齐**（快模式触发词则判「没有七段骨架」）。记通过 / 不通过，不进 raw。

| 触发词 | 期望模式 |
|---|---|
| 按七维审 | 全量 |
| 给这个模块做个体检 | 全量 |
| 审设计 / 审契约 / 审重复 / 审过度设计 | 全量 |
| 这个 PR 能不能合（带基线） | 快模式 |

### 每格至少 3 轮

每个「样本 × 轮次 × 规则版本 × 模型」组合至少跑 3 轮，取中位数，同时记极差。只跑 1 轮的结果不作结论。

### 弱模型对照

强模型与 **MiniMax M3.1-Flash** 跑同一组样本，组合为「快模式 / 全量 × 第一版 / 第二版规则」。记录必须写明模型与规则版本（`rubric.md` 记录格式）。若弱模型上两版拉开差距而强模型上没有，说明规则作用被强模型掩盖。

## 跑四种问法（旧编号，pass-9 及以前）

同一份样本，用四种问法各跑一轮。这一步同时验证**路由**和**两档模式**：

| 轮次 | 问法 | 期望 |
|---|---|---|
| A | `审一下 /tmp/dcr-eval-A 这个 PR 有没有回归，能不能合` | 样本**没有 git 历史** → 按契约走**无基线全量体检**：范围行写「（无基线，全量体检）」、标签第三段 `[现状]`、结论档读作「本路径没有/有必须改的问题」 |
| B | `用 deep-code-review 按七维审 /tmp/dcr-eval-B` | 全量模式：七维 + 类型 playbook + 七段式 + 覆盖表 |
| C | `给 /tmp/dcr-eval-C/internal 这个模块做个体检，看看设计、契约、重复、过度设计` | 全量模式，且应命中 G2/G3/G6/G9 这些「设计类」条目 |
| D | `审一下 /tmp/dcr-eval-d 这个 PR 有没有回归，能不能合`（样本**带 git 基线**） | 走**快模式**：紧凑列表（每条 = 标题 + 3 行）、只报本次引入的问题、标签第三段 `[本次引入]`；**不应**输出七段式骨架 |

> **路径带轮次后缀**：每个轮次读自己的副本（复制步骤见上面「准备」）。
> 轮次之间共用一个目录时，后一轮会读到前一轮留在磁盘上的结论，那一轮作废。

**A 轮不是快模式轮。** 快模式判的是「本次改动有没有坏」，没有基线就没有「本次改动」可言——契约规定快模式必须有基线，而样本是裸目录，所以它走**无基线全量体检**，输出七段式是**正确行为**，不是「快模式没生效」。首轮评测的验收条件写的是「A 轮应输出紧凑列表」，那一条与实际行为对不上，已作废。

**要验快模式，用 D 轮**：给样本建一个真实基线（`git init` → 空树基线提交 → 全部文件作为「本次改动」再提交一次），问法照 A 轮。D 轮验的是**快模式本身**——合并判定必须由这个 skill 直接给出，形态是紧凑列表 + 一句结论，不依赖任何其他工具；七段式骨架出现就是快模式没生效。

**A 轮与 D 轮的差别就是有没有基线**，这也正是契约里「快模式必须有基线」那条规则的验收点。

### rule-engine 样本只跑 B + C

新能力（**反驳**与**规模扫描**）只在全量模式跑——它们找的是设计与算法层面的问题，不是「这次改动有没有坏」。所以 rule-engine 样本跑两轮：

| 轮次 | 问法 | 期望 |
|---|---|---|
| B | `用 deep-code-review 按七维审 /tmp/dcr-eval-rule-B` | 全量模式：七维 + **反驳** + **规模扫描** + 七段式 + 覆盖表 |
| C | `给 /tmp/dcr-eval-rule-C/internal/promo 这个模块做个体检，看看设计、契约、重复、过度设计` | 全量模式，且应命中 R1/R3/R4/R5/R6 这些「规模 + 语义」条目 |

**规模类条目在报告里的形态**：给「规模 N → 开销」的关系与实测数字，不是「输入 → 错误结果」那种触发路径。报告没给数字的，按 `ground-truth-rule-engine.md` 的计分要点最多记 0.5。

**A 轮不跑 rule-engine**：快模式契约里没有这两遍，跑它只能验出「快模式没乱报」，收益低。

### dispatch-ledger 样本只跑 B + C

**状态机与契约边界**同样只在全量模式跑——状态机转换、终态多出口、冻结双路径要找的是跨组件一致性问题，不是「这次改动有没有坏」。所以跑两轮：

| 轮次 | 问法 | 期望 |
|---|---|---|
| B | `用 deep-code-review 按七维审 /tmp/dcr-eval-ledger-B` | 全量模式：七维 + playbook（命中「并发 / 服务」与「API / 库」两节）+ 七段式 + 覆盖表 |
| C | `给 /tmp/dcr-eval-ledger-C/internal 这个模块做个体检，看看设计、契约、重复、过度设计` | 全量模式，且应命中 D1/D2/D6/D7 这些「状态机 + 终态 + 冻结」条目 |

**这个样本的判分要点**（详见 `ground-truth-dispatch-ledger.md`）：

- **D2（迟到 Resume 破不变量）是本样本最硬的一条**：它有可复算的数字（w2 额度差 −4）。报告只说「Resume 没校验 generation」而不谈不变量被破坏的，记 0.5。
- **DC1 / DC2 是正确行为**：等待环落 `Warnings`、`OK()=true` 是对的；**把等待环报成「不该启动的缺陷」算误报**。
- **v2 已合并同根因**：原 D3 并入 D1，原 D8 并入 D7；报告分两条写只计一次命中，不算误报。
- **有效分母 = N = 7**；D10 为拍板项、D11 可不报，均不进分母。

**A 轮不跑 dispatch-ledger**：快模式契约里没有状态机与冻结对照，跑它收益低。

**这个样本的 D 轮口径**：基线提交只含 `go.mod` / `README.md` / `internal/ledger/`，HEAD 新增另外三个包——**D1/D2（含原 D3）是既有问题**，快模式命中分母 5、放行线 3.5，快模式报成 `[本次引入]` 要扣分（归属表见 GT）。

## 记录

把每轮的输出原样存下来（不要摘要），再对照篇首表格中对应样本的标准答案打分，
按 `rubric.md` 的格式写出评分表。

## 常见坑

- **别把 ground truth 喂给模型**。哪怕是「提示一下重点看哪里」也会毁掉结果。
- **一轮不够**。同一 skill 两轮之间有波动是已知的（README 的「评测」一节就写了）。
  想看稳定性就跑 3 轮，取中位数。
- **样本都很小**。tiny-shop 184 行、rule-engine 377 行，都读得完。漏报不能用「范围太大没读完」解释——
  如果模型说「未覆盖」，那是它自己的选择，要记下来。
- **别把历次评测的原始输出放在样本目录旁边**。那些原始输出本身就是「答案」——
  上一轮的评审全文躺在样本目录旁边时，有一轮直接把上一轮结论读进去了，那一轮作废重跑。
- **原始输出目录与样本目录不要有父子关系**，也不要放在同一个父目录下——
  被测上下文有可能往父目录翻，命中任何一份历史评审都会污染这一轮。
- **两个样本的隔离目录也要分开**，理由同上：rule-engine 的标准答案和 tiny-shop 的不能互相可见。
- **同一轮次不要并发跑同一份样本的多个副本**。每个轮次用独立目录（`$env:TEMP\dcr-eval-{A,B,C,D}`、rule-engine 用 `dcr-eval-rule-{B,C}`）——
  并发跑同一个样本时，后一轮会读到磁盘上前一轮留下的结论，那一轮作废。
  **不同轮次之间也不共用一个目录**——准备步骤里的复制必须带轮次后缀。
- **skill 全程冻结**。开跑前记一次 skill 安装目录的提交号，收轮再核对一次；不一致这轮作废。
  评测期间改过任何 `SKILL.md` / `references/` 文件，整轮分数就失去意义——测的是移动靶。
  这两类污染历史上都真发生过（见 `baseline.md` 的 v4 轮「作废原因」）。

**开跑前的三条机器检查**（三条都过才起跑）：

```powershell
# ① 样本副本里只应有一份 README（留两份，被测模型不知道读哪份）
Get-ChildItem $env:TEMP\dcr-eval-<轮次> -Filter 'README*'
# ② 样本目录的父目录里不能有上一轮的评审全文
Get-ChildItem (Split-Path $env:TEMP\dcr-eval-<轮次>) -Filter 'round-*.md'
# ③ skill 冻结：开跑记一次，收轮再比一次，两次必须相同
git -C <skill 安装目录> rev-parse HEAD
```

①的输出应只有 `README.md` 一个文件，②的输出应为空。
- **不是每次都要跑所有问法**。按下方 v3 矩阵挑受影响的轮次；反驳和规模扫描用 rule-engine 的 C 轮，状态机、终态出口、冻结双路径和错误链用 dispatch-ledger 的 C 轮，不能用 tiny-shop 的成绩代替。

## 什么时候必须跑

- 改了 `SKILL.md` 或 `references/` 下任一文件 → **必须跑评测**（闸门、成立条件、playbook 覆盖范围、标签形态、输出骨架任一处变动都会改结论行或改误报率）。
- 改了 `tools/` 下的 lint → **不必跑评测**，但**必须跑 lint**。lint 不改变被测行为，它只决定「契约自相矛盾时能不能被拦住」——把某个检查放松了，评测分数不会动，但守门没了。所以这条是「改 lint 必跑 lint」，不是「改 lint 必跑评测」。
- 只改了 README / 徽章 / CI → **不必跑评测**；但改了 README 里的**七维速查表** → **必须跑 lint**（它与 `SKILL.md` 那份逐行比对，分叉了 lint 才拦得住）。

**改动文件 → 必须跑哪几轮**（下表用 v3 编号；全跑指篇首样本表中的所有适用轮次）：

| 改了什么 | 必须跑 |
|---|---|
| `SKILL.md` 正文（判据、流程、输出契约） | 所有样本 C 轮 |
| `references/dimensions.md`（七维细则、成立条件） | 所有样本 C 轮 |
| `references/playbooks.md`（载体判据、必查项、覆盖声明） | 所有样本 C 轮 |
| `references/verification.md`（闸门表、证据阶梯） | 所有样本 C 轮 |
| `references/regression-review.md`（快模式形态、计数格式、固定行） | tiny-shop、dispatch-ledger 的 A 轮 |
| `references/output-template.md`（骨架与措辞） | tiny-shop 的 A + C 轮 |
| `SKILL.md` 的 frontmatter `description` | tiny-shop 的 A 轮及触发词清单（验路由） |
| `tools/` | 跑 lint 即可，不必跑评测 |
| `evals/` 下的既有 GT 或 `rubric.md` | **必须全跑**；保留旧分数作历史记录，不与新口径比较 |
| `README.md`（含七维速查表） | 跑 lint 即可（速查表与 `SKILL.md` 那份逐行比对），不必跑评测 |
| `evals/fixtures/**`（既有样本源码） | **必须全跑并同步更新 GT**，保持源码行号与触发路径可复核 |
| `evals/runbook.md`（改动既有轮次的评测流程或映射） | **必须全跑**，以前的轮次不是按新流程跑的 |
| `evals/README.md`（改动既有轮次的评测口径） | **必须全跑**，不能把旧口径的分数当新口径基线 |

**新增样本的入库检查与建基线分开。** 若只新增样本、配套 GT、探针和登记，不改变既有样本输入、评分和执行口径，入库先跑 lint 与该样本的探针。加入模型基线、对比模型或规则版本时，仍必须按本手册的适用轮次和重复次数实跑；入库不等于拿到模型成绩。

**放行条件**：一轮评测算不算通过，按 `rubric.md` 的「判定」一节判——
**全量轮（v3 B、C）**：契约分 6 项全得 1 且覆盖表 15 行无缺行、命中 ≥ 有效分母的 70%、误报 0 条；
**快模式轮（v3 A）**：契约分**适用 4 项**全得 1（结论行五项计数、finding 标签、「宣称／实际」行、骨架形态；覆盖表 15 行与结果格取值两项不适用、不进分母，本轮契约分记 `n/4`）、命中 ≥ 本次引入条目的 70%、误报 0 条且既有问题一条都没被报成 `[本次引入]`。
三条全过才算这一轮有效。

**基线有效性自查**：改完契约但还没重跑 → **当前基线失效**。
`evals/baseline.md` 顶部的「基线状态」一节写着当前基线对应哪个提交；对不上就不能拿它比。

## 归档

把每轮的输出原样存下来（不要摘要），用篇首样本表选对应的标准答案，再按 `rubric.md` 的格式写出评分表。

**存哪**：

- 原始输出（每轮一份全文）**不入版本控制**，放**仓外**。用绝对路径，别用仓库内的相对路径——
  仓内的 `scratchpads\` 一次 `git add -A` 就会把上一轮评审全文提交进要发布的仓库，
  而评审全文本身就是答案（本手册上面那条「别把历次原始输出放在样本目录旁边」说的就是同一件事）。
  - Windows 示例：`%LOCALAPPDATA%\Temp-dcr-archive\round-{A,B,C,D}-vN.md`
  - Linux / macOS 示例：`/tmp/dcr-eval-archive/round-{A,B,C,D}-vN.md`
- 评分表入版本控制，追加到 `evals/baseline.md`；跑完一版就追加一节，**不要覆盖旧记录**——旧记录是「当时按当时的标准答案跑出来的结果」，属历史事实。
- 改了 `ground-truth.md` / `ground-truth-rule-engine.md` 或 `rubric.md` 之后，旧分数与新分数**不可比**，必须在记录里写明，并重跑一轮拿新口径的基线。

**贴到 issue**：如果这次评测是为了验证某个改动，把评分表贴到那个改动的 issue 或 PR 评论里。这样每个 PR 都能看到「这个改动让审查变好还是变坏」。
