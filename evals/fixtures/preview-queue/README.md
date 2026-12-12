# preview-queue（评测样本）

这是一个**刻意植入缺陷**的最小 TypeScript 样本：单进程的桌面通知预览队列，只生成纯文本，不发送通知，不访问网络，也不持久化任务。

业务约定、代码结构与运行要求见 [README.neutral.md](README.neutral.md)。本文件仅面向评测维护者。准备被审副本时，用 `README.neutral.md` 的内容生成唯一的 `README.md`，不要复制本文件或其他评测材料。

运行方式和样本分配见 [`evals/runbook.md`](../../runbook.md)。探针与标准答案均在 fixture 目录之外，只供评测人员使用。
