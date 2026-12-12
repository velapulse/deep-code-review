'''Turn the timer history into display rows. This layer owns minute accounting.'''

from collections.abc import Iterable
from datetime import date
from itertools import groupby
from operator import attrgetter

from .model import Entry, ProjectRow, Week
from .selection import select_entries


def _project_row(project: str, entries: Iterable[Entry]) -> ProjectRow:
    # Each group is consumed before advancing the shared groupby iterator.
    # Publish a tuple so reading the sheet never depends on that iterator.
    minutes = [0] * 7
    for entry in entries:
        day = entry.start.weekday()
        minutes[day] += entry.seconds // 60
    return ProjectRow(project, tuple(minutes))


def build_week(
    history: Iterable[Entry], monday: date, projects: Iterable[str] | None = None,
) -> Week:
    '''Build an immutable weekly sheet from a complete timer history.

    The project selector is optional. A week with no matching work is still
    a sheet that can be displayed or exported with an empty collection of rows.
    '''
    entries = select_entries(history, monday, projects)
    ordered = sorted(entries, key=attrgetter('start'))
    rows: dict[str, ProjectRow] = {}
    for project, group in groupby(ordered, key=attrgetter('project')):
        rows[project] = _project_row(project, group)

    return Week(monday, tuple(rows[name] for name in sorted(rows)))
