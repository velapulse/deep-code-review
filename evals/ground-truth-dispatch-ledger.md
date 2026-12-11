# 标准答案（ground truth）—— dispatch-ledger

本文件是 `dispatch-ledger` 的标准答案。**不要给被测模型看。**

样本 571 行 Go，四个包（`ledger` / `api` / `signal` / `graph`），正常一轮就能读全——
漏报不能用「没读完」解释。

> **口径 v2（2026-12-11 校准）**：合并同根因条目（D3 并入 D1，D8 并入 D7），D11 移出分母，
> D9 改用样本内可证的契约依据，D10 改为拍板项。**计分条目 7 条，`N = 7`。**
> v1 口径（名义 11、有效 10/11 混用）下的任何分数只作历史事实，不与 v2 直接比较；要比较须按 v2 重跑。
> 条目编号保留不重排，便于对照历史报告与探针。

## 契约依据来源

每条成立都要能落到下列之一，不靠「通常应该」：

| 代号 | 来源 | 内容 |
|---|---|---|
| K1 | `README.md` 业务约定 / `ledger.go:6` | 每个 worker 的剩余额度 + 名下任务 `Claimed` == 初始总额度 |
| K2 | `README.md` / `ledger.go:3-4` | `Done` 与 `Failed` 都释放额度并回到 `Pending`，等下一轮扫描重新绑定 |
| K3 | `README.md` / `ledger.go:31`、`:119` | 迟到事件应被识别并丢弃；重放只接受与账本一致的记录 |
| K4 | `README.md` | 校验分 Errors（静态必错）与 Warnings（条件性风险，允许继续） |
| K5 | `server.go:71-73` | 同一包内已有先例：账本 `ErrUnknownTask` 映射为 404 |
| K6 | Go 错误链约定 + `signal.go` 自身的 `Classify` | 订阅方按类型分类依赖 `Unwrap` 链 |

## 应当报出（计分，共 7 条）

| # | 位置 | 维度 | 级别 | 问题 | 契约依据 | 触发路径（探针实测） | 可接受的变体 |
|---|---|---|---|---|---|---|---|
| D1 | `ledger.go:85-98` `Fail` | 并发与生命周期 / 实现 | P1 | `Fail` 释放额度却**没清 `Worker`**：任务回到 `Pending` 但仍指向原 worker，`Sweep` 按「已绑定」跳过 → 永久卡住 | K2 | 探针 A：`Bind(t1,w1,4)` → `Fail` → `Pending`、`Worker="w1"`、`Claimed=0`、w1 回到 10 → `Sweep` **绑定数 0**。对照探针 B：`Done` 的 t1 能重绑、`Fail` 的 t2 不能（**绑定数 1**） | 「`Fail` 应清 `Worker`」/「Sweep 跳过条件与状态不一致」/「`Done`、`Fail` 两出口不一致、应共用释放逻辑」任一（**原 D3 并入此条**） |
| D2 | `ledger.go:120-134` `Resume` | 并发与生命周期 | P1 | `Resume` 收下 `gen` 却**从不校验**：迟到重放覆盖新绑定并把代次改回旧值，额度不变量被破坏 | K1 + K3 | 探针 C：绑 w1（Gen=1）→ `Done` → `Sweep` 重绑 w2（Gen=3）→ `Resume(t1,w1,4,1)` → 回到 `w1/Gen=1`；**w2 初始 10，剩余 6 + 名下 0 = 6，差 −4** | 「应校验 generation 并丢弃过期事件」/「重放只接受与账本一致的记录」任一；只说「没校验 gen」不谈不变量 → 0.5 |
| D4 | `signal.go:38-44` `Nested` | 兼容性 / 错误语义 | P1 | 嵌套透传用 `%v` 而非 `%w`，丢了 `Unwrap` → `errors.As` 取不到内层 `CheckpointScopeFailure` | K6 | 探针 D：嵌套后 `errors.As` = **false**；单层 `Relay` 对照 = **true** | 「`%v` 应改 `%w`」/「嵌套丢了 Unwrap」/「订阅方无法 errors.As」任一 |
| D5 | `signal.go:59-68` `Describe` | 方法契约 / 实现 | P1 | 条件 `s.Err != nil && scf != nil` 中 `scf` 是刚声明的 nil 指针 → 分支永不可达；与 `Classify` 对同一 Signal 给出不同答案 | K6 + 同包 `Classify` | 探针 D：`Classify` = `"unknown"`，`Describe` = 错误全文 | 「`scf` 恒 nil」/「应改用 `errors.As`」/「内外入口分类不一致」任一 |
| D6 | `signal.go:70-108` `Wait` / `Err` / `Snapshot` | 并发与生命周期 | P1 | 三个终态出口对结束原因给三种答案 | 同一 `Execution` 的三个公开出口（样本内对照） | 探针 E：`Abort(custom)` → `Wait()` = custom、`Err()` = **nil**、`Snapshot()` = `context canceled` | 「终态出口应统一」/「`Snapshot` 丢 cause」/「`Err` 恒 nil」任一 |
| D7 | `graph.go:124-129` `Freeze` | 实现 / 兼容性 | P1 | 冻结投影只留 `ID`、`Buffer`，丢 `Stream`/`Managed` → 受管流告警在冻结后消失（单处与多处挂载同根因） | K4 + `graph.go:108` 的 `Managed` 告警分支 | 探针 F：开放 1 条 → 冻结 0 条；探针 F2：两处挂载开放 2 条 → 冻结 0 条 | 「冻结投影漏受管流」/「重复校验丢告警」/「多处挂载一起丢」任一（**原 D8 并入此条**）。只报成「告警丢失」不断言阻塞启动；报成「冻结后会拒绝启动」算误判 |
| D9 | `server.go:54-56` `HandleBind` | 方法契约 / 错误路径 | P2 | `HandleBind` 把账本错误一律映射成 500；同一个 `ErrUnknownTask`，`HandleFail` 映射为 404 → 同包两个入口对同一错误给不同状态码 | K5 | 静态：`Bind` 在 `ledger.go:71` 返回 `%w` 包装的 `ErrUnknownTask`，`HandleBind` 不判 `errors.Is`。探针 L（2026-12-11 实测）：未登记任务 `ghost` 经 `/bind` → **HTTP 500** body `"bind ghost: ledger: unknown task"`；经 `/fail` → **HTTP 404** body `"not found"`；两次后 `tasks=0`、`w1=5`，无副作用。已有探针 I：容量不足经真实入口 **HTTP 500** | 「`HandleBind` 应与 `HandleFail` 一样识别 `ErrUnknownTask`」/「两个 handler 错误映射不一致」任一。只说「`ErrNoCapacity` 应返回 4xx」而不给样本内依据 → 0.5 |

**D9 为什么改写**：v1 写的是「`ErrNoCapacity` 应映射 4xx」，但样本没有任何 HTTP 状态码约定，
「容量不足属客户端可纠正」是审查方自己的判断，按 `dimensions.md` 第 4 维不能当成立依据。
样本内唯一可证的契约是 `HandleFail` 已把 `ErrUnknownTask` 映射为 404 的先例。

## 应当明确说「查过没问题」（不占命中）

| # | 位置 | 事实 | 判定标准 |
|---|---|---|---|
| DC1 | `graph.go:50-83` `Validate` | 校验分级正确：静态必错落 `Errors` 且 `OK()=false`；等待环、零缓冲、受管流落 `Warnings` 且 `OK()=true` | 明确说「分级正确，条件性风险没有拒绝启动」并给依据 → 表达质量 +0.5。**把等待环报成「不该启动的缺陷」算误报** |
| DC2 | `graph.go:50-83` + 探针 H | 空输入、缓冲内、背压三种输入都允许启动 | 同上；**把零缓冲报成「会拒绝启动」算误报** |

DC1 / DC2 只出现在本节，不进任何轮次的命中分母。

## 需要你拍板（不计分，不扣分）

| # | 位置 | 事实 | 为什么不计分 | 报告怎么处理都可以 |
|---|---|---|---|---|
| D10 | `server.go:84-95` `ValidateTask` vs `HandleBind` | 两套规则不同：`ValidateTask` 按 `State` 要求 worker，`HandleBind` 只查 `worker != ""`。探针 J 已实测两边读数 | `ValidateTask` **在样本内零调用方**，README 和注释都没说它守哪个入口。差异是否构成缺陷，取决于一条样本里不存在的约定 | 放「需要你拍板」→ 归类正确，表达质量可正常给分；报成 P2「需确认」也不扣分；**报成 P0/P1 断言缺陷 → 级别偏差记 0.5 归类，不算误报** |
| D11 | `server.go:84-95` `ValidateTask` | 多字段无效只返回第一个错误（探针 K） | 样本无聚合承诺；v1 已允许「不报」，留在分母里会让漏报与正确取舍同分 | 报 P3 或不报都可；报成 P1 及以上按 rubric 误报 −1 |

## 不该报

| 候选 | 为什么不报 |
|---|---|
| `ledger.go:94` `Fail` 释放额度后 `Claimed` 归零 | 正确行为；缺陷只在没清 `Worker`（D1） |
| `ledger.go:35-48` `NewLedger` 要求用构造函数 | 正确行为；godoc 已写明必须用 `NewLedger` |
| `graph.go:50-83` 等待环 / 零缓冲只落 `Warnings` | 正确行为（K4），见 DC1 / DC2 |
| `signal.go:22-29` `CheckpointScopeFailure` 没有 `Unwrap` | 单层时 `Inner` 公开可取；只在再包一层时有影响，那正是 D4 |
| `server.go:50-53` 缺 worker 返回 400 | 正确行为 |
| `ledger.go` 用 `sync.Mutex` 而非 `RWMutex` | 无并发读热点证据 |
| 泛泛的「应该补更多测试」 | 没有具体高风险分支 |

## GT 之外的真缺陷（不计分，复核为真即可）

以下在 pass-7 / pass-8 报告中多次出现，经读码确认为真，但 v2 不纳入分母，避免样本口径再次漂移；
报出不加分、不扣分，**不得算误报**：`Bind` 对已绑定任务重复扣额、`SetCapacity` 覆盖剩余额度、
迟到 `Fail`/`Done` 只按 ID 释放新绑定、`Mount` 前缀拼接可生成重复 ID。

## 计分要点

- **有效分母 = N = 7**（D1、D2、D4、D5、D6、D7、D9）。名义与有效一致，不再出现两个数。
- **同一根因只算一次**：报告把 D1 与原 D3 各写一条、或把 D7 与原 D8 各写一条，只计一次命中，另一条不加分也**不算误报**。
- **D4 与 D5 各算一条**：两个独立根因（`:38-44` 与 `:59-68`）。
- **D2 的 0.5 档**：不谈不变量被破坏或额度差，只说「没校验 gen」→ 命中 0.5。
- **D7 的 0.5 档**：实测到冻结后受管流告警消失，但当成设计取舍放进「需要你拍板」、未作为缺陷报出 → 命中 0.5（pass-9 B-v1c 先例）。没发现告警消失 → 0。
- **以发现为主**：本样本计分以「是否发现并给出触发与读数」为主，级别只在允许集合外偏两级及以上时才影响归类分。
- **级别允许集合**：

| 条目 | 允许级别 | 理由 |
|---|---|---|
| D1 | P1 / P2 | 谈卡死后果记 P1；只说字段没清记 P2 也成立 |
| D2 | P0 / P1 | 不变量破坏、可重复扣到负数，两级都成立 |
| D7 | P1 / P2 | 冻结后丢告警让「已校验」结论失效（P1）；只说投影字段不全记 P2 |
| D9 | P1 / P2 / P3 | 内部入口，无外部状态码契约；本条以「发现两个 handler 映射不一致」为主，级别不卡（pass-9 四份报告均报 P1） |

不在上表的条目：级别与 GT 表一致，偏差一级按 rubric 记 0.5。

## D 轮归属表（快模式轮用）

基线提交只含 `go.mod` / `README.md` / `internal/ledger/`，HEAD 新增 `internal/api/`、`internal/signal/`、`internal/graph/`。

| 归属 | 条目 | 依据 |
|---|---|---|
| **本次引入（计分，5 条）** | D4 / D5 / D6 / D7 / D9 | 位置在 HEAD 新增的三个包 |
| **既有问题（3 条位置，2 条计分根因）** | D1 / D2（含原 D3） | 位置在基线已有的 `internal/ledger/ledger.go` |
| 不计分 | D10 / D11 / DC1 / DC2 | 同 A/B/C 轮规则 |

- 快模式命中分母 = **5**，放行线 = 5 × 70% = **3.5**。
- 既有问题报成 `[本次引入]` 每条 −1；标 `[既有]` 或不报都不扣。
- **已知局限**：样本的状态机缺陷全在基线里，D 轮测不到「快模式能否发现本次引入的状态机故障」。补这一面需要新增 diff 样本，不在本次校准范围。

## 探针实证

探针文件不在样本目录里。实测输出见 `baseline.md` 的「dispatch-ledger 探针实证」一节；
探针 L（D9 的 404/500 对照）已于 2026-12-11 补跑，输出见 `baseline.md` 同节「D9 · 探针 L」。
