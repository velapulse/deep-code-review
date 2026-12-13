'''Read the current timer snapshot for the activity list and project totals.

Like a Go iterator adapter, the range filter streams records to either view.
Revision selection and weekly minute rounding belong to the weekly report.
'''

from collections.abc import Iterable, Iterator
from datetime import date

from .model import Entry


def _during(
    entries: Iterable[Entry], start: date | None, end: date | None,
) -> Iterator[Entry]:
    for entry in entries:
        day = entry.utc_day
        if (start is None or start <= day) and (end is None or day <= end):
            yield entry


def activity(
    entries: Iterable[Entry], start: date | None = None, end: date | None = None,
) -> tuple[Entry, ...]:
    '''Keep the input order; the activity list can be open at either end.'''
    return tuple(_during(entries, start, end))


def project_seconds(entries: Iterable[Entry], start: date, end: date) -> dict[str, int]:
    '''Total exact seconds by project for the selected dates, including both days.'''
    totals: dict[str, int] = {}
    for entry in _during(entries, start, end):
        totals[entry.project] = totals.get(entry.project, 0) + entry.seconds
    return totals
