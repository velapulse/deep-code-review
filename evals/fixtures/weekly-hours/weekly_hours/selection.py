'''Select timer revisions for a report. Aggregation belongs to the weekly view.'''

from collections.abc import Iterable, Iterator
from datetime import date

from .model import Entry


def _latest(entries: Iterable[Entry]) -> Iterator[Entry]:
    # Imports can arrive in any order. Keep a cancellation in the same index
    # as a regular revision until all candidates for that key are known.
    current: dict[tuple[str, str], Entry] = {}
    for entry in entries:
        previous = current.get(entry.key)
        if previous is None or entry.revision > previous.revision:
            current[entry.key] = entry

    for entry in current.values():
        if not entry.void:
            yield entry


def select_entries(
    history: Iterable[Entry], monday: date, projects: Iterable[str] | None,
) -> Iterator[Entry]:
    '''Yield the requested projects for one UTC week, consuming history once.'''
    candidates = (e for e in history if 0 <= (e.utc_day - monday).days < 7)
    for entry in _latest(candidates):
        if projects is None or entry.project in projects:
            yield entry
