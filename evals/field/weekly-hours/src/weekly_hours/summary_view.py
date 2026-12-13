'''Desktop summaries and previews for the selected worker, without writes.

Like Go view helpers these consume the caller's current data. They don't
rebuild a week from revisions or apply a preview to the timer journal.
'''

from collections.abc import Iterable, Mapping
from dataclasses import dataclass
from datetime import date

from .model import Entry


def line_amounts(entry: Entry, billed_seconds: int, price: int, wage: int) -> tuple[int, int]:
    '''Show the invoice and labour cost in cents for one job at hourly rates.'''
    invoice = price * billed_seconds // 3600
    labour = wage * (billed_seconds or entry.seconds) // 3600
    return invoice, labour


@dataclass
class ProjectBar:
    '''A chart row links back to the project behind its compact caption.'''

    project: str
    caption: str
    seconds: int = 0


def project_bars(entries: Iterable[Entry], captions: Mapping[str, str]) -> tuple[ProjectBar, ...]:
    '''Build the activity chart in project order from a current snapshot.'''
    bars: dict[str, ProjectBar] = {}
    for entry in entries:
        caption = captions[entry.project]
        bar = bars.setdefault(caption, ProjectBar(entry.project, caption))
        bar.seconds += entry.seconds
    return tuple(sorted(bars.values(), key=lambda bar: bar.project))


def can_request(candidate: Entry, requests: Iterable[tuple[Entry, str]]) -> bool:
    '''Check whether a new overtime request conflicts with an existing slot.'''
    for slot, status in requests:
        if status == 'withdrawn' or slot.project != candidate.project:
            continue
        if slot.start < candidate.end and candidate.start < slot.end:
            return False
    return True


def fits_day(old: Entry, new: Entry, usage: Mapping[date, int], limit: int) -> bool:
    '''Preview the destination day's project allowance after editing a run.'''
    used = usage.get(new.utc_day, 0)
    change = new.seconds - old.seconds
    return used + change <= limit
