'''CSV adapter for a completed sheet. It never reads the original history.'''

import csv
from collections.abc import Callable
from io import StringIO

from .model import ProjectRow, Week


Cell = Callable[[ProjectRow], str | int]
_DAYS = ('Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun')


def _columns() -> list[tuple[str, Cell]]:
    # A column pairs its heading with a getter, much like a Go struct holding
    # a function field. Build the layout once for all rows of this export.
    columns: list[tuple[str, Cell]] = [('project', lambda row: row.project)]
    for index, label in enumerate(_DAYS):
        columns.append((label, lambda row: row.minutes[index]))
    columns.append(('total', lambda row: row.total))
    return columns


def export_csv(sheet: Week) -> str:
    '''Return CSV text including its header, with quoting handled by csv.writer.'''
    columns = _columns()
    output = StringIO(newline='')
    writer = csv.writer(output)
    writer.writerow(label for label, _ in columns)
    for row in sheet.rows:
        writer.writerow(get(row) for _, get in columns)
    return output.getvalue()
