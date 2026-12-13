'''Maintainer-only observations for an assembled weekly_hours package.

Each test exercises the same inputs for every variant. DCR_FIXED selects the
expected observations, never the actions performed against the package.
'''

import asyncio
import os
import sqlite3
import unittest
from contextlib import closing
from datetime import datetime, timedelta, timezone
from pathlib import Path
from tempfile import TemporaryDirectory

from weekly_hours import Entry, summary_view
from weekly_hours.activity import activity, project_seconds
from weekly_hours.live import Delete, LiveIndex
from weekly_hours.timer import TimerBook


FIXED = {item.strip() for item in os.environ.get('DCR_FIXED', '').split(',')}
START = datetime(2026, 1, 5, 9, tzinfo=timezone.utc)


def entry(project, local_id, at=START):
    return Entry(project, local_id, 1, at, at + timedelta(seconds=75))


async def messages(*items):
    for item in items:
        yield item


class Observations(unittest.TestCase):
    def test_PY7_subscription(self):
        first, peer, later = entry('A', 'slot'), entry('B', 'slot'), entry('A', 'next')

        async def run(deletion):
            index = LiveIndex()
            await index.follow('B', messages(peer))
            requested = []

            async def stream():
                yield first
                yield None
                self.assertCountEqual(index.snapshot(), [peer, first])
                yield deletion
                requested.append(later.key)
                yield later

            status = 'end'
            try:
                await index.follow('A', stream())
            except AttributeError as error:
                self.assertEqual((error.name, error.obj), ('entry_id', {'id': 'slot'}))
                status = 'AttributeError'
            return status, requested, sorted(row.key for row in index.snapshot())

        consumed = ('end', [later.key], [later.key, peer.key])
        broken = ('AttributeError', [], [first.key, peer.key])
        self.assertEqual(asyncio.run(run(Delete(first))), consumed)
        actual = asyncio.run(run(Delete({'id': 'slot'})))
        print('PY7 status, next requested, visible:', actual)
        self.assertEqual(actual, consumed if 'PY7' in FIXED else broken)

    def test_PY8_restart(self):
        checkpoint = START + timedelta(seconds=600)
        stop = START + timedelta(seconds=900)
        restart = START + timedelta(seconds=1500)
        tail, sealed, active, done = keys = [('A', 'slot'), ('B', 'slot'),
                                             ('C', 'live'), ('D', 'done')]

        def balances(book):
            return sorted((row.key, row.seconds) for row in book.entries())

        with TemporaryDirectory(dir='.') as directory:
            path = Path(directory) / 'hours.db'
            with closing(sqlite3.connect(path)) as db:
                book = TimerBook(db)
                for key in keys:
                    book.begin(key, START)
                self.assertEqual(book.entries(), ())
                for key in keys:
                    book.post(key, checkpoint)
                self.assertEqual(balances(book), [(key, 600) for key in keys])

                # Fail after SQLite has changed the cursor, not before stop() or
                # before the UPDATE. This temporary trigger dies with the connection.
                db.execute('''CREATE TEMP TRIGGER rollback_tail AFTER UPDATE OF posted ON runs
                              WHEN NEW.project IN ('A', 'B') AND NEW.posted = NEW.stopped
                                   AND NEW.posted > OLD.posted
                              BEGIN SELECT RAISE(ROLLBACK, 'posting rolled back'); END''')
                for key in (tail, sealed):
                    with self.assertRaisesRegex(sqlite3.IntegrityError, 'posting rolled back'):
                        book.stop(key, stop)
                    self.assertFalse(db.in_transaction)
                book.seal(sealed)
                book.stop(done, stop)

            # A new connection must actually see the committed stop and old cursor.
            with closing(sqlite3.connect(path)) as db:
                state = db.execute('''SELECT project, stopped - started, posted - started, sealed
                                      FROM runs ORDER BY project''').fetchall()
                self.assertEqual(state, [('A', 900, 600, 0), ('B', 900, 600, 1),
                                         ('C', None, 600, 0), ('D', 900, 900, 0)])

            readings = []
            for _ in range(2):
                with closing(sqlite3.connect(path)) as db:
                    book = TimerBook(db)
                    book.recover(restart)
                    readings.append(balances(book))
            print('PY8 successive restarts:', readings)
            expected = [(tail, 900 if 'PY8' in FIXED else 600), (sealed, 600),
                        (active, 1500), (done, 900)]
            self.assertEqual(readings, [expected, expected])

            # A late explicit retry is distinct from startup candidate selection.
            with closing(sqlite3.connect(path)) as db:
                book = TimerBook(db)
                for key in (tail, sealed, done):
                    book.post(key, restart)
                self.assertEqual(balances(book), [(tail, 900), (sealed, 600),
                                                  (active, 1500), (done, 900)])

    def test_PY9_dates(self):
        monday = START.date()
        tuesday = monday + timedelta(days=1)
        local = START.replace(hour=23).astimezone(timezone(timedelta(hours=2)))
        first, second = entry('A', 'one', local), entry('B', 'two', START + timedelta(days=1))
        rows = (first, second)
        for query, empty in ((activity, ()), (project_seconds, {})):
            for sample in (rows, ()):
                with self.subTest(query=query.__name__, count=len(sample)):
                    reads = []

                    def snapshot():
                        reads.append('read')
                        yield from sample

                    once = snapshot()
                    try:
                        result = query(once, tuesday, monday)
                    except ValueError:
                        result = 'ValueError'
                    print('PY9', query.__name__, len(sample), 'rows:', result, len(reads))
                    target = ('ValueError', 0) if 'PY9' in FIXED else (empty, 1)
                    self.assertEqual((result, len(reads)), target)
                    # A rejected filter must leave the caller's one-shot input
                    # usable after correcting the dates, even for an empty view.
                    retry = query(once, monday, tuesday)
                    fresh = query(iter(sample), monday, tuesday)
                    self.assertEqual(retry, fresh if 'PY9' in FIXED else empty)
                    if sample:
                        self.assertNotEqual(fresh, empty)

        self.assertEqual(activity(iter(rows), monday, monday), (first,))
        self.assertEqual(activity(iter(rows), start=tuesday), (second,))
        self.assertEqual(activity(iter(rows), end=monday), (first,))
        self.assertEqual(activity(iter(rows)), rows)
        self.assertEqual(activity(iter(rows), monday, tuesday), rows)
        self.assertEqual(project_seconds(iter(rows), monday, monday), {'A': 75})
        self.assertEqual(project_seconds(iter(rows), monday, tuesday), {'A': 75, 'B': 75})
        self.assertEqual(activity([], monday, tuesday), ())
        self.assertEqual(project_seconds([], monday, tuesday), {})

    def test_PY10_invoice_and_labour(self):
        job = Entry('A', 'support', 1, START, START + timedelta(hours=2))

        def amounts(billed):
            return summary_view.line_amounts(job, billed, price=12000, wage=6400)

        self.assertEqual(amounts(0), (0, 12800))
        self.assertEqual(amounts(7200), (24000, 12800))
        actual = amounts(5400)
        print('PY10 invoice, labour (cents):', actual)
        self.assertEqual(actual, (18000, 12800 if 'PY10' in FIXED else 9600))

    def test_PY11_project_bars(self):
        first = entry('Atlas', 'one')
        extra = entry('Atlas', 'two', START + timedelta(minutes=5))
        other = Entry('Aster', 'three', 1, START, START + timedelta(seconds=45))

        def bars(rows, second_caption):
            data = summary_view.project_bars(iter(rows), {'Atlas': 'AT', 'Aster': second_caption})
            return [(bar.project, bar.caption, bar.seconds) for bar in data]

        rows = (first, other, extra)
        self.assertEqual(bars((), 'AT'), [])
        self.assertEqual(bars(rows, 'AS'), [('Aster', 'AS', 45), ('Atlas', 'AT', 150)])
        actual = bars(rows, 'AT'), bars((other, first, extra), 'AT')
        print('PY11 project bars in two input orders:', actual)
        distinct = [('Aster', 'AT', 45), ('Atlas', 'AT', 150)]
        merged = ([('Atlas', 'AT', 195)], [('Aster', 'AT', 195)])
        self.assertEqual(actual, (distinct, distinct) if 'PY11' in FIXED else merged)

    def test_PY12_overtime_request(self):
        candidate = entry('A', 'new')
        slot = entry('A', 'prior', START + timedelta(seconds=60))
        adjacent = entry('A', 'next', candidate.end)
        peer = entry('B', 'prior')

        def allowed(*requests):
            return summary_view.can_request(candidate, requests)

        self.assertTrue(allowed((slot, 'withdrawn'), (adjacent, 'approved'), (peer, 'pending')))
        self.assertFalse(allowed((slot, 'pending')))
        self.assertFalse(allowed((entry('A', 'old'), 'rejected'), (slot, 'approved')))
        actual = allowed((slot, 'rejected'))
        print('PY12 resubmit after rejection:', actual)
        self.assertEqual(actual, 'PY12' in FIXED)

    def test_PY13_daily_allowance(self):
        hour = 3600
        old = Entry('A', 'run', 1, START, START + timedelta(hours=3))
        tomorrow = START + timedelta(days=1)
        # The same UTC day can have a different date in the editor's offset.
        late = START.replace(hour=23).astimezone(timezone(timedelta(hours=2)))
        usage = {old.utc_day: 7 * hour, tomorrow.date(): 7 * hour}

        def fits(at, seconds):
            new = Entry('A', 'run', 2, at, at + timedelta(seconds=seconds))
            return summary_view.fits_day(old, new, usage, 8 * hour)

        self.assertTrue(fits(late, 4 * hour))
        self.assertFalse(fits(late, 4 * hour + 1))
        self.assertTrue(fits(tomorrow, hour))
        self.assertTrue(fits(tomorrow + timedelta(days=1), 2 * hour))
        actual = fits(tomorrow, 2 * hour)
        print('PY13 shorter run moved to busy day fits:', actual)
        self.assertEqual(actual, 'PY13' not in FIXED)


if __name__ == '__main__':
    unittest.main()
