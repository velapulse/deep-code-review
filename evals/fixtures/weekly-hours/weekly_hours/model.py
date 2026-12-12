'''Value types shared by the timer, the weekly view and its exporter.

The frozen dataclasses play the role of Go structs passed by value. They
carry no storage or display policy. The timer supplies validated timestamps.
'''

from dataclasses import dataclass
from datetime import date, datetime, timezone


@dataclass(frozen=True)
class Entry:
    '''One revision of a timer entry, including cancellations.'''

    project: str
    entry_id: str
    revision: int
    start: datetime
    end: datetime
    void: bool = False

    @property
    def key(self) -> tuple[str, str]:
        '''IDs are assigned by each project, not by a global counter.'''
        return self.project, self.entry_id

    @property
    def utc_day(self) -> date:
        '''Use the start instant, even when the interval crosses midnight.'''
        return self.start.astimezone(timezone.utc).date()

    @property
    def seconds(self) -> int:
        '''Timer timestamps have whole-second precision.'''
        return int((self.end - self.start).total_seconds())


@dataclass(frozen=True)
class ProjectRow:
    '''Seven daily minute cells in display order, starting with Monday.'''

    project: str
    minutes: tuple[int, ...]

    @property
    def total(self) -> int:
        '''The weekly total is the sum of the cells the user can see.'''
        return sum(self.minutes)


@dataclass(frozen=True)
class Week:
    '''A completed snapshot shared by the UI and CSV exporter.'''

    monday: date
    rows: tuple[ProjectRow, ...]
