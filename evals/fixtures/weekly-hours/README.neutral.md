# weekly-hours

离线工时周报。桌面端把本地计时器的修订记录交给 `build_week`，在界面展示返回的周报，也可用 `export_csv` 导出相同数据。所有操作都在内存中完成。

## 业务约定

- 一次调用接收完整的历史记录，输入顺序不限。`(project, entry_id)` 标识一段工时，修订号为正整数，同一段内不重复。仅最高修订号生效；修订可以调整起止时刻。最高版标记 `void` 时，这段工时不计入任何周报。
- `monday` 是要查看的周一日期。整段工时归到开始时刻所在的 **UTC 日**，包括跨午夜的记录；一周从 UTC 周一零点起，到下个周一零点止，左闭右开。
- 时间戳精确到秒，使用明确的固定偏移量，结束时刻晚于开始时刻，单段不超过 12 小时。按两个时刻之间实际经过的秒数计算。每个项目在每天内先合计秒数，再向下取整到分钟。周合计是七个日分钟数之和。
- `projects` 是可选的项目范围。省略或传 `None` 表示全部，显式传空集合表示不选任何项目。记录和项目范围都可以是列表或一次性迭代器。项目名为非空字符串，区分大小写。
- 周内有生效记录的入选项目各占一行，即使不足一分钟也保留该行。行按项目名升序排列，日分钟数按周一到周日排列，没有工时的格子填 `0`。
- CSV 包含 `project,Mon,Tue,Wed,Thu,Fri,Sat,Sun,total` 表头，明细与界面周报逐格一致。空报表只输出表头。

## 入口

Python 3.11 及以上，只使用标准库。在本目录下可以直接导入：

```python
from datetime import date
from collections.abc import Iterable
from weekly_hours import Entry, build_week, export_csv

def download_week(history: Iterable[Entry], monday: date) -> str:
    sheet = build_week(history, monday)
    return export_csv(sheet)
```

`model.py` 定义记录与周报，`selection.py` 选择生效记录，`summary.py` 生成周报，`export.py` 负责 CSV 格式。调用方保证输入符合以上约定。
