'''Maintainer-only observations, like a Go external test package.

Run this file with python -B. Import only the public API from the adjacent
fixture; keep the inputs and the expected readings out of the reviewed copy.
'''

import csv
import json
import sys
import unittest
from datetime import date, datetime, timedelta, timezone
from io import StringIO
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'fixtures' / 'weekly-hours'))
from weekly_hours import Entry, Week, build_week, export_csv


MONDAY = date(2026, 1, 5)
START = datetime(2026, 1, 5, 9, tzinfo=timezone.utc)
HEADER = ['project', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun', 'total']


def entry(project, key, start=START, *, seconds=600, revision=1, void=False):
    '''Use distinct keys for distinct intervals; revisions share a project and key.'''
    return Entry(project, key, revision, start, start + timedelta(seconds=seconds), void)


def totals(sheet: Week):
    '''Keep order and duplicates visible: a dict could silently merge repeated rows.'''
    return [(row.project, row.total) for row in sheet.rows]


class WeeklyHoursReadings(unittest.TestCase):
    '''Compare the public result with the frozen observation, not a repaired implementation.'''

    def observe(self, actual, *, contract, frozen=None):
        # Controls use the contract itself as the snapshot. For a scored defect,
        # a fix must change the reading and force an explicit review of the key.
        print(json.dumps({'case': self._testMethodName, 'actual': actual, 'contract': contract}))
        if frozen is None:
            self.assertEqual(actual, contract)
        else:
            self.assertNotEqual(frozen, contract)
            self.assertEqual(actual, frozen)

    def test_PY1_moved_revision(self):
        later = MONDAY + timedelta(weeks=1)
        old = entry('A', 'slot')
        new = entry('A', 'slot', START + timedelta(weeks=1), revision=2, seconds=1200)
        history = [new, old]
        readings = [totals(build_week(history, week)) for week in (MONDAY, later)]
        self.observe(readings, contract=[[], [('A', 20)]], frozen=[[('A', 10)], [('A', 20)]])

    def test_PY2_project_iterator(self):
        history = [entry('A', 'one'), entry('A', 'two', START + timedelta(hours=1))]
        readings = [totals(build_week(history, MONDAY, scope)) for scope in (['A'], iter(['A']))]
        self.observe(readings, contract=[[('A', 20)], [('A', 20)]],
                     frozen=[[('A', 20)], [('A', 10)]])

    def test_PY3_interleaved_projects(self):
        # Input is grouped by project, but actual start times alternate A, B, A.
        history = [entry('A', 'one'), entry('A', 'two', START + timedelta(hours=2), seconds=1200),
                   entry('B', 'three', START + timedelta(hours=1), seconds=300)]
        self.observe(totals(build_week(history, MONDAY)),
                     contract=[('A', 30), ('B', 5)], frozen=[('A', 20), ('B', 5)])

    def test_PY4_equivalent_instants(self):
        utc = datetime(2026, 1, 11, 23, 30, tzinfo=timezone.utc)
        local = utc.astimezone(timezone(timedelta(hours=2)))
        readings = [build_week([entry('A', 'one', start)], MONDAY).rows[0].minutes
                    for start in (utc, local)]
        sunday = (0, 0, 0, 0, 0, 0, 10)
        self.observe(readings, contract=[sunday, sunday], frozen=[sunday, (10, 0, 0, 0, 0, 0, 0)])

    def test_PY5_rounding_boundary(self):
        # The same durations on separate days must not share leftover seconds.
        first = entry('A', 'one', seconds=40)
        readings = []
        for gap in (timedelta(minutes=1), timedelta(days=1)):
            second = entry('A', 'two', START + gap, seconds=40)
            row, = build_week([first, second], MONDAY).rows
            readings.append((row.minutes[0], row.minutes[1], row.total))
        self.observe(readings, contract=[(1, 0, 1), (0, 0, 0)], frozen=[(0, 0, 0), (0, 0, 0)])

    def test_PY6_export_columns(self):
        sheet = build_week([entry('A', 'one', seconds=720),
                            entry('A', 'two', START + timedelta(days=6), seconds=180)], MONDAY)
        # Check the UI first. A damaged source row is not an exporter failure.
        row, = sheet.rows
        self.assertEqual(row.minutes, (12, 0, 0, 0, 0, 0, 3))
        header, cells = csv.reader(StringIO(export_csv(sheet), newline=''))
        self.assertEqual(header, HEADER)
        self.observe(cells, contract=['A', '12', '0', '0', '0', '0', '0', '3', '15'],
                     frozen=['A', '3', '3', '3', '3', '3', '3', '3', '15'])

    def test_PYC1_same_week_void(self):
        # The cancellation and the older revision share a week. Keep an unrelated
        # entry so an implementation dropping all history cannot pass this check.
        history = [entry('A', 'slot', revision=2, void=True), entry('B', 'other'), entry('A', 'slot')]
        self.observe(totals(build_week(iter(history), MONDAY)), contract=[('B', 10)])

    def test_PYC2_empty_scope(self):
        history = [entry('A', 'one')]
        empty = build_week(history, MONDAY, [])
        readings = [totals(build_week(history, MONDAY)), totals(build_week(history, MONDAY, None)),
                    totals(empty), list(csv.reader(StringIO(export_csv(empty), newline='')))]
        self.observe(readings, contract=[[('A', 10)], [('A', 10)], [], [HEADER]])


if __name__ == '__main__':
    unittest.main()
