# trail-map（评测样本）

这是一个刻意植入缺陷的 Rust 离线步道图册样本，使用虚构网格和内存数据，不读取文件或真实位置，不访问网络。只需 Rust 1.87 标准库，不用 Cargo 或外部依赖。

v3 只跑 C 轮。被审副本按白名单逐字节复制 `lib.rs`、`model.rs`、`route.rs`、`guide.rs`，再将 [README.neutral.md](README.neutral.md) 复制为唯一的 `README.md`。不要复制本文件、编译产物或评测端材料。

准备步骤见[操作手册](../../runbook.md)。[标准答案](../../ground-truth-trail-map.md)和[探针](../../probes/trail_map_test.rs)只在评测端使用；编译和重跑命令见标准答案。
