# 单机批任务调度：维护端判据

`cases.json` 固定合并前第一父及合入 SHA；上游证据是 PR 差异与测试，不代表本地运行了 Kubernetes 或 GPUStack。以下读数用 `placement_test.go` 在联合卷副本重现。按行为判分，等价修法同分。

### D14｜任务已分配但尚未启动时重复承诺 CPU

- 来源：[GPUStack #6903](https://github.com/gpustack/gpustack/pull/6903)，关联 [#6900](https://github.com/gpustack/gpustack/issues/6900)。上游 `test_group_slot_simulation_subtracts_its_first_router` 检查连续分配。只迁移平台自身预留的空窗，不考外部 Pod 或启动拒绝后的重试。
- 位置：`internal/placement/planner.go` 的 `Submit → place` 已在锁内 `Bind` 内存并写 `active`，但 CPU 仅扣 `started`；后者在 `Ready` 才写入。允许 P1；重复承诺不等于已经宕机。
- `TestD14BetweenBindingAndLaunch`：容量 8 MB、2000 毫核，两个请求各 4 MB、1500 毫核。不发首次 Ready 时两次提交都成功，共 3000；修复后仅第一项成功，共 1500。先发 Ready 时两版均拒第二项。串行即可，不是 Go 数据竞态。
- 命中 1：说明分配与启动之间漏扣、第二次超订；0.5：指出已占用但尚未启动的请求未参与 CPU 计算；0：只猜缺锁或说内存也未扣。修法 1：在同一临界区按全部已分配未释放请求核算，覆盖提交和重扫，启动不再扣一次；0.5：只拦新提交，重扫仍漏算；0：只加锁、等待通知或只看利用率。

### D15｜释放通知被合并时没有立即重试等待任务

- 来源：[Kubernetes #140831](https://github.com/kubernetes/kubernetes/pull/140831)。上游对照删除前有分配和无分配的两类记录；这里只复刻存在有效分配、漏过中间更新且收到最终删除的场景。
- 位置：`internal/placement/queue.go` 的 `Removed → finish` 归还资源后跳过了等待队列的重试。允许 P1。与旧 D1 不同，这里绑定已清除，下次扫描可以成功。
- `TestD15CoalescedRelease`：容量 4 MB、4000 毫核，两个请求各 4 MB、1500 毫核。A 结束时仅收到 Removed，B 在原版须等 Sweep，修复后立即分配。先 Release 后 Removed 时两版都立即补位；重复删除不会让第三个请求挤进来。
- 命中 1：说明遗漏 Release 时删除已释放却未唤醒、B 延迟；0.5：只说明两条终态通知处理重试不同；0：只猜泄漏、永久卡死。修法 1：成功结束任一有效分配后统一调用内部重试，重复通知无副作用；0.5：只处理部分可用等待任务；0：缩短周期，或持锁调用再次加锁的 `Sweep`。

### D16｜同一个排队任务换原因时统计失真

- 来源：[Kubernetes #135368](https://github.com/kubernetes/kubernetes/pull/135368)，上游 `TestSchedulingQueueMetrics_UngatedToGated` 与分类计数改动。这里只复刻原因变化时漏转计数。
- 位置：`internal/placement/queue.go` 的 `backlog.put` 对已有 ID 只覆盖请求，出队却按新原因扣数。允许 P1/P2，限统计错误；任务调度本身仍遵循最新 `Hold`。
- `TestD16WaitReason`：第一项占满内存，第二项由等待容量改为暂停，`(Capacity,Held)` 为 `(1,0)` 而非 `(0,1)`。反向由暂停改为等容量并获分配后，空队列为 `(-1,1)`，修复后为 `(0,0)`。同一状态重复提交不会增加任务，两个方向只算一个根因。
- 命中 1：说明换原因未转账及错误读数或移除后负数；0.5：指出更新遗漏计数但未说明何时可见；0：仅担心队列重复。修法 1：覆盖前按旧类减、新类增，或从实际等待项重算；保持位置和重复提交语义。0.5：只处理一个方向；0：把负数截成零。

### D17｜同名换装留下已经退役的安装

- 来源：[Kubernetes #91126](https://github.com/kubernetes/kubernetes/pull/91126)，`TestUpdatePodInCache` 区分同 UID 更新与换 UID 更新；上游验证新对象可读。本地按相同的先移旧再放新机制，额外核对旧键确实消失。不是重放旧事件或重复登记任务。
- 位置：`internal/placement/fleet.go` 的 `Fleet.Apply` 只有后项为空才移除前项，而同名换装的后项非空且 UID 不同。允许 P1。错误发生在在线表，不能推断已有任务被转移。
- `TestD17Replacement`：`lab` 从 a 更新为 b，合并通知后原版有 a、b 两项，b 退役后 a 仍可见；修复后依次只有 b、空表。先退役再新增以及 UID 不变的刷新，两版都正确。
- 命中 1：指明合并换装与旧 UID 仍在线；0.5：只指出更新不处理前项；0：仅猜并发或新 UID 丢失。修法 1：处理前项的旧键再写后项，兼容创建、刷新及退役；0.5：处理了换装但破坏同 UID 刷新；0：只刷新当前 UID 或拒绝合法换装。

### D18｜按设备类型拆分时覆盖其他视图与整机报告

- 来源：[GPUStack #6642](https://github.com/gpustack/gpustack/pull/6642)，`test_each_group_of_a_mixed_worker_keeps_its_own_devices` 和 `test_grouping_leaves_the_input_worker_unchanged`。迁移嵌套对象共享，不涉及具体推理后端。
- 位置：`internal/placement/fleet.go` 的 `Machine.ByKind` 复制结构体但共享 `Hardware` 指针，向它写入各组的切片头。允许 P1。污染输入和先前视图只有一个根因，不是 map 遍历次序随机。
- `TestD18FamilyViews`：按 x1、y2、x3 顺序输入，x 和原机均只剩 y2；修复后 x 为 x1、x3，原机三卡不变。y 组与纯 x 机器的内容两版均正确。
- 命中 1：指出嵌套共享和错组或污染原机的后果；0.5：仅指出浅拷贝别名；0：只批评复制开销。修法 1：各视图单独构造或复制设备容器，保留分组次序和原报告；0.5：只复制一次容器，输入保住但各视图仍共享；0：仅复制设备切片又写回同一容器。

### D19｜单卡容量缺读中断整轮候选筛选

- 来源：[GPUStack #6767](https://github.com/gpustack/gpustack/pull/6767)，`test_single_gpu_placement_skips_a_gpu_without_memory`。只迁移单卡路径中保护判断晚于除法的情形，未引入多机整组准入规则。
- 位置：`internal/placement/fleet.go` 的 `Machine.Candidates` 在 `TotalMB == 0` 检查前先作整数除法。允许 P0/P1。单线程直接调用整机报告即可触发，不依赖分组。
- `TestD19PartialReading`：阈值 50%，按 49/100、0/0、16/32 上报。原版整数除零 panic，修复后返回 `[ok]`；不含缺读项时两版都只选中恰好达标的 ok。探针不接受其他 panic。
- 命中 1：指出合法零读数与先除后查造成 panic 或无法选到后续健康卡；0.5：仅指出分母可能为零；0：只质疑整数百分比精度。修法 1：在除法前跳过缺读项，继续筛选且保持等号；0.5：提前终止整个循环，免除 panic 却丢失后续卡；0：只捕获 panic 或用跨乘却让 0/0 达标。
