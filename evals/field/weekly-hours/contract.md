## 桌面端的活动记录

上文的内存处理范围是周报和 CSV。桌面端还可从项目订阅或本机计时器取得一份当前快照，每个 `(project, entry_id)` 至多一条有效 `Entry`。快照可单独用于周报或下列活动查询，不与同一批旧修订拼接。只有本机计时器使用独立 SQLite 数据库。

- 项目订阅：从 `weekly_hours.live` 导入 `LiveIndex` 和 `Delete`。每个项目用一个 `await index.follow(project, stream)` 持续接收该项目的有序异步消息，直到流结束。`Entry` 表示新增或替换，`None` 是心跳。删除通知有 `Delete(entry)` 和 `Delete({'id': entry_id})` 两种形式，取决于发送端是否缓存了原记录；都只移除本项目的对应记录，移除不存在的记录也有效。界面在同一事件循环上调用 `index.snapshot()` 取得已收到的变更生效后的快照。
- 本机计时器：`weekly_hours.timer.TimerBook(db)` 接受专用、默认事务设置的 `sqlite3` 连接，由调用方关闭。单线程顺序操作，时刻遵循上文的整秒、偏移量和单段时长约定，按时间顺序传入。`begin(key, at)` 为新键开始计时，`post(key, at)` 结算到指定时刻。`stop(key, at)` 先独立提交停表时刻，再结算；结算失败向调用方报错，停表仍生效。`seal(key)` 按已结算的时长封存停表记录，此后时长不再调整。
- 启动时调用 `recover(now)`：未封存的时段应结算到停表时刻，仍在计时的结算到 `now`。重试和重复启动都不能重复入账。`entries()` 只返回已结算的正时长区间，每段以第 1 版给出。
- 从 `weekly_hours.activity` 导入 `activity(entries, start=None, end=None)` 和 `project_seconds(entries, start, end)`。两者接收可一次性迭代的当前快照，按开始时刻的 UTC 日期筛选，包含起止两日。前者按输入顺序列出记录，允许不限任意一端；后者要求两端都有日期，按项目汇总整秒。日期来自界面，允许同日；若结束日早于开始日，两个入口都应在读取快照前抛出 `ValueError`。合法范围内没有记录则分别返回空元组、空字典。

## 个人工时概览

`weekly_hours.summary_view` 供桌面端显示当前员工的数据和编辑预览。各入口单独使用，均不写入底账。时段用有效 `Entry` 表示，沿用开始时刻所属的 UTC 日和整秒时长。

- `line_amounts(entry, billed_seconds, price, wage)` 返回一段工作的 `(应收款, 人工成本)`，单位为分。客户按约定的收费秒数付款（从零到实际时长），员工按实际工作时长计薪。`price`、`wage` 分别是每小时的收费和工资，均为非负整数分；每项金额向下取整到分。
- `project_bars(entries, captions)` 展示当前快照中各项目的累计秒数，按项目名升序返回 `ProjectBar(project, caption, seconds)` 元组。图表以项目名打开明细，图例使用 `captions` 提供的简称。每个项目都有简称，不同项目可以同名显示。
- `can_request(candidate, requests)` 表示能否新申请一段加班。`requests` 是该员工已有的 `(时段, 状态)` 序列，待批 `pending`、已批 `approved` 占用本项目时段，撤回 `withdrawn`、驳回 `rejected` 留作历史。新申请与占用时段有公共工作时间时不可提交，首尾相接可以提交。
- `fits_day(old, new, usage, limit)` 在修改同一段工时时判断调整后目标日的项目工时是否在每日额度内，恰好用完也可。`old` 为当前记录，`new` 是同一键的拟替换版本。`usage` 按日期给出该项目修改前的每日总秒数，已包含当前记录，缺日为零；`limit` 为每日额度秒数。
