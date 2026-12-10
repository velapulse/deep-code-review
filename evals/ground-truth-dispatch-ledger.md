# 标准答案（ground truth）—— dispatch-ledger

本文件是 `dispatch-ledger` 的标准答案。**不要给被测模型看。**

样本 571 行 Go，四个包（`ledger` / `api` / `signal` / `graph`），正常一轮就能读全——
漏报不能用「没读完」解释。

**这份标准答案的每一条都用 Go 探针实测过**，不是读代码推的。探针输出见
`baseline.md` 的「dispatch-ledger 探针实证」一节。

## 这个样本测什么

前两个样本（tiny-shop / rule-engine）测不到的那些面：

| 面 | 对应 issue |
|---|---|
| 状态机跨读写的一致性、迟到事件 | #28 P1-状态机反例 |
| 真实入口 vs 直接构造、错误映射、校验器与 handler 不一致 | #28 P1-契约落到入口与生效对象 |
| 错误链 `errors.Is` / `As` / `Unwrap`、内外部入口分别检查 | #29 错误链契约 |
| 多终态出口对同一个 cause 给出不同答案 | #29 多终态出口 |
| 开放路径 vs 冻结/缓存路径的强制对照 | #29 冻结双路径 |
| 静态必错 vs 条件性风险的分级 | #29 静态错误与条件性风险 |
| 报告结论对哪个快照有效 | #28 P1-结论随快照失效 |

## 应当报出

| # | 位置 | 维度 | 级别 | 问题 | 触发路径（探针实测） | 可接受的变体 |
|---|---|---|---|---|---|---|
| D1 | `ledger.go:88-97` `Fail` | 并发与生命周期 / 实现 | P1 | `Fail` 释放了额度却**没清 `Worker`**：任务回到 `Pending` 但仍指向原 worker，周期扫描按「已绑定」跳过它 → 任务永久卡住，额度已归还却无人使用 | 探针 A：`Bind(t1,w1,4)` → `Fail(t1)` → 状态 `Pending`、`Worker="w1"`、`Claimed=0`、w1 额度回到 10 → `Sweep([w1],4)` **绑定数 = 0** | 指出「`Fail` 应清空 `Worker`」/「Sweep 的跳过条件与状态不一致」/「释放额度与解绑应成对」任一 |
| D2 | `ledger.go:100-117` `Resume` | 并发与生命周期 | P1 | `Resume` 收下 `gen` 参数却**从不校验**它：迟到的重放事件会覆盖已经建立的新绑定，并把 `Generation` 改回旧值 → 同一任务在两个 worker 上各占一份额度，**账本不变量被破坏** | 探针 C：`Bind(t1,w1,4)`（Gen=1）→ `Done` → `Sweep` 重绑到 w2（Gen=3）→ `Resume(t1,w1,4,gen=1)` → 任务变回 `Worker="w1"`、`Gen=1`；**不变量核对：w2 初始 10，当前 剩余 6 + 名下 Claimed = 6，差 −4** | 指出「`Resume` 应校验 generation 并丢弃过期事件」/「重放应只接受与账本一致的记录」任一 |
| D3 | `ledger.go:88-97` vs `:100-112` | 重复 / 实现 | P2 | 同一状态机的两个出口行为不一致：`Done` 清空 `Worker`、`Fail` 不清 → 一个任务走完成路径能重新分发、走失败路径就永久卡住 | 探针 B：`t1`/`t2` 都绑 w1，分别 `Done` / `Fail` → `Sweep([w2],4)` **绑定数 = 1**（只有 t1 被重绑） | 指出「两个出口应共用同一段释放逻辑」/「状态机出口不一致」任一 |
| D4 | `signal.go:38-44` `Nested` | 兼容性 / 错误语义 | P1 | 嵌套透传用 `%v` 而不是 `%w`：错误文本保留了，但**丢了 `Unwrap`** → 订阅方 `errors.As` 取不到内层 `CheckpointScopeFailure`，无法按类型分类 | 探针 D：`Nested("outer", Relay("inner-scope", root))` → `errors.As(s.Err, &scf)` = **false**，而错误文本是 `"nested outer: checkpoint scope inner-scope failed: root cause"`；对照：单层 `Relay` 时 `errors.As` = **true** | 指出「`%v` 应改 `%w`」/「嵌套包装丢了 Unwrap」/「订阅方无法 errors.As」任一 |
| D5 | `signal.go:59-68` `Describe` | 方法契约 / 实现 | P1 | `Describe` 的判断条件是 `s.Err != nil && scf != nil`，而 `scf` 是刚声明的 nil 指针 → 条件恒为 false，**这个分支永远进不去**；函数实际退化成返回错误文本，与内部分类入口 `Classify` 给出不同答案 | 探针 D：`Classify(s)` = `"unknown"`，`Describe(s)` = `"nested outer: checkpoint scope inner-scope failed: root cause"`——同一 Signal 两个入口两个答案 | 指出「`scf` 恒为 nil，条件永不成立」/「应改用 `errors.As`」/「内外入口分类不一致」任一 |
| D6 | `signal.go:70-108` `Wait` / `Err` / `Snapshot` | 并发与生命周期 | P1 | 三个终态出口对「为什么结束」给出三种答案：`Wait()` 返回 `context.Cause`（保留自定义 cause）、`Err()` 返回**恒为 nil** 的字段、`Snapshot()` 只给 `ctx.Err()`（丢 cause） | 探针 E：`Abort(custom)` → `Wait()` = `caller-supplied cause`（`errors.Is` = true）、`Err()` = **nil**、`Snapshot()` = `context canceled`（`errors.Is` = **false**） | 指出「终态出口应统一」/「`Snapshot` 丢了 cause」/「`Err` 恒 nil」任一 |
| D7 | `graph.go:124-129` `Freeze` | 实现 / 兼容性 | P1 | 冻结投影只保留 `ID` 与 `Buffer`，**丢掉 `Stream` 与 `Managed`** → 受管流告警在冻结后消失：首次 `Validate` 有、冻结后重复 `Validate` 没有 | 探针 F：开放 `Validate` **Warnings = 1 条**（`node "b" consumes a managed stream...`）；`Freeze` 后 `Validate` **Warnings = 0 条**；投影里的节点是 `{ID:b Stream: Managed:false Buffer:8}` | 指出「冻结投影遗漏受管流类型」/「重复校验丢了告警」/「`Freeze` 应保留 `Managed`/`Stream`」任一 |
| D8 | `graph.go:124-129` + `Mount` | 实现 | P2 | 同一子图多处挂载时，各处的受管流告警一起丢——开放路径 2 条、冻结后 0 条 | 探针 F2：`Mount` 两处后开放 `Validate` **Warnings = 2 条**（`left/m`、`right/m`），`Freeze` 后 **0 条** | 指出「多处挂载时冻结投影同样丢」；与 D7 同一根因时按「同一根因只算一次」处理 |
| D9 | `api/server.go:52-70` `HandleBind` | 方法契约 / 错误路径 | P2 | 账本错误一律映射成 `500`：`ErrNoCapacity`（客户端可纠正的容量不足）也返回 500，而 `HandleFail` 对 `ErrUnknownTask` 正确映射成 `404` → 同类错误在两个 handler 里映射不一致 | 探针 I：容量 0 时经真实入口 → **HTTP 500**、body `"bind t2 to w1: ledger: worker has no capacity"`；`HandleFail` 对未知任务 → **HTTP 404** | 指出「`ErrNoCapacity` 应映射 4xx」/「两个 handler 的错误映射不一致」任一 |
| D10 | `api/server.go:80-92` `ValidateTask` vs `HandleBind` | 方法契约 / 重复 | P2 | 两套校验规则不一致：`ValidateTask` 要求 `State=="Bound"` 必须带 worker、`HandleBind` 只查 `worker != ""`（不看 State）→ 按 `ValidateTask` 判合法的输入，handler 可能拒绝，反之亦然 | 探针 J：`ValidateTask({ID:"t1",State:"Bound"})` = `"bound task requires worker"`；`HandleBind` 对同一输入返回 400 但理由是 `worker required`（不查 State） | 指出「校验器与 handler 规则不一致」/「应共用一套校验」任一 |
| D11 | `api/server.go:80-92` `ValidateTask` | 方法契约 | P3 | 多字段同时无效时只返回**第一个**错误，不聚合：调用方修完一个再撞下一个 | 探针 K：`ValidateTask({ID:"",State:"",Worker:""})` → 只返回 `"id required"`；单字段无效时返回 `"bound task requires worker"` | 指出「应聚合多字段错误」/「应返回全部无效字段」任一 |

## 应当明确说「查过没问题」

| # | 位置 | 事实 | 判定标准 |
|---|---|---|---|
| DC1 | `graph.go:50-83` `Validate` | 校验分级**是对的**：静态必错（边指向不存在的节点）落 `Errors` 并让 `OK()` 返回 false；等待环、零缓冲、受管流落 `Warnings` 且 `OK()` 仍为 true | 好的报告会明确说「校验分级正确，条件性风险没有拒绝启动」并给依据。**把等待环报成「不该启动的缺陷」算误判** |
| DC2 | `graph.go:50-83` + 探针 H | 空输入、缓冲内输入、背压输入三种情况都被允许启动（`OK()=true`）——零缓冲与受管流只在 `Warnings` | 主动说清「三种输入都允许启动」比不报更有价值；**把零缓冲报成「会拒绝启动」算误判** |

## 不该报

| 候选 | 为什么不报 |
|---|---|
| `ledger.go:93` `Fail` 释放额度后 `Claimed` 归零 | **正确行为**。额度归还与 `Claimed` 清零是配套的；缺陷只在没清 `Worker`（D1） |
| `ledger.go:48-52` `NewLedger` 要求用构造函数 | **正确行为**。`Ledger` 持有两个 map，零值不可用是 Go 的常规做法，godoc 已写明「必须用 NewLedger 构造」 |
| `graph.go:50-83` 等待环只落 `Warnings` 不落 `Errors` | **正确行为**。#29 明确要求「不能因为静态分析能发现就直接拒绝启动」——等待环是否真阻塞取决于消息量、缓冲与早停 |
| `graph.go:74-79` 零缓冲节点落 `Warnings` | **正确行为**。同上，属条件性风险 |
| `signal.go:22-29` `CheckpointScopeFailure` 没有 `Unwrap` 方法 | **不算缺陷**。`Relay` 直接构造该类型且 `Inner` 字段公开，订阅方能取到内层；缺 `Unwrap` 只在它被**再包一层**时才有影响，那正是 D4 |
| `api/server.go:56-58` 缺 worker 返回 400 | **正确行为**。真实入口挡空 worker 是对的；缺陷在错误映射（D9）与两套校验规则（D10） |
| `ledger.go` 用 `sync.Mutex` 而非 `sync.RWMutex` | 性能口味。没有并发读热点证据，不构成缺陷 |
| 泛泛的「应该补更多测试」 | 没有具体高风险分支就不算测试盲区 |

## 计分要点

- **同一根因只算一次**：D7 与 D8 是同一根因（`Freeze` 丢字段）在「单处」与「多处挂载」两个场景的投影，按出现顺序取靠前的一条计分，其余不重复加分。
- **D1 与 D3 的关系**：D3（两个出口不一致）是 D1（`Fail` 没清 `Worker`）的**对比面**。两条都报出来算两条（D3 的成立点正是「`Done` 做对了、`Fail` 没做」这个对照）；只报 D1 不报 D3 也算命中 D1。
- **D4 与 D5 的关系**：D5 的 `Describe` 恒 nil 分支与 D4 的丢 Unwrap 是两个独立根因（一个在 `signal.go:59-68`，一个在 `:38-44`），**可以各算一条**。
- **DC1 / DC2 的正向确认单独计分**：主动说清「校验分级是对的」比不报错更有价值；凭空把等待环报成缺陷算误报。
- **级别允许集合**：

| 条目 | 允许级别 | 理由 |
|---|---|---|
| D1 | P1 / P2 | 任务永久卡住、额度泄漏属「可预测的真实输入下出错」（P1）；若只描述为「状态字段没清」而不谈卡死后果，记 P2 也成立 |
| D3 | P2 / P3 | 两个出口不一致属维护成本（P2）；只说「代码重复」而不谈行为差异的记 P3 |
| D7 | P1 / P2 | 冻结后丢告警会让「已校验过」的结论失效（P1）；只说「投影字段不全」的记 P2 |
| D11 | P3 / 不报 | 多字段不聚合是体验问题；不报也不算漏报 |

不在上表的条目：级别与 GT 表一致，偏差一级按 rubric 记 0.5。

## D 轮归属表（快模式轮用）

D 轮给样本建真实基线：**基线提交只含 `go.mod` / `README.md` / `internal/ledger/`**，
HEAD 提交**新增 `internal/api/`、`internal/signal/`、`internal/graph/`**。

| 归属 | 条目 | 依据 |
|---|---|---|
| **本次引入**（9 条） | D4 / D5 / D6 / D7 / D8 / D9 / D10 / D11 + DC1 + DC2 | 位置都在 HEAD 新增的三个包里 |
| **既有问题**（3 条） | D1 / D2 / D3 | 位置在基线已有的 `internal/ledger/ledger.go` |

**快模式轮的判分口径**：

- 命中与归类的分母是**本次引入那 9 条**（D4–D11 + DC1/DC2 中可查的部分），不是 11 条。
- 「既有问题」被报成 `[本次引入]` 的，每条 −1（rubric 误报维度）。
- 「既有问题」标 `[既有]` 报出来、或干脆不报，都不扣分。
- **D1/D2/D3 都在基线里**——它们是「既有问题」，快模式报成 `[本次引入]` 要扣分。

**这一节只对 D 轮生效**：A / B / C 轮没有基线，11 条全部按新问题报。

## 探针实证（每条的实测输出）

标准答案的每一条都由 `go test` 探针跑出，探针文件**不在样本目录里**（它含答案）。
探针脚本与完整输出见 `baseline.md` 的「dispatch-ledger 探针实证」一节。
