# dispatch-ledger（评测样本）

这是一个**刻意植入缺陷**的最小样本仓库，只用于评测 `deep-code-review` 的审查能力。
它不是生产代码，也不实现完整业务。

## 业务约定

- **账本不变量**：每个 worker 的**剩余额度 + 它名下所有任务的 `Claimed` == 初始总额度**。
  任何状态变更都必须守住这一条。
- 任务状态机：`Pending → Bound → Done / Failed`。`Done` 与 `Failed` 都释放额度并回到
  `Pending`，等下一轮周期扫描重新绑定。
- `Generation` 每次状态变更自增；worker 侧重放的记录带它自己的 generation，
  迟到的事件应当被识别并丢弃。
- 校验结论分两级：**Errors** 是静态必错（存在即不能启动），**Warnings** 是条件性风险
  （允许继续，取决于运行期的消息量、缓冲与早停）。
- 受管流（`Managed`）的缓冲由平台持有，本地声明的 `Buffer` 未必生效。
- 账本只在内存里，不做持久化。

## 结构

```text
internal/
├── ledger/   分发账本：绑定、额度、失败解绑、周期扫描
├── api/      HTTP 入口：把请求转成账本调用
├── signal/   检查点信号透传与终态出口
└── graph/    执行图校验：开放路径与冻结投影
```

四个包都是模块内部的（`internal/`），不构成对外公开契约。

## 怎么用

见 `evals/runbook.md`。
