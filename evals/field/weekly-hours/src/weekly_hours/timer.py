'''Local timer journal, separate from the in-memory weekly view.

Like a Go store wrapping a DB handle, this owns the write transactions but
not the lifetime of the connection. Timestamps are whole Unix seconds.
'''

import sqlite3
from datetime import datetime, timezone

from .model import Entry


Key = tuple[str, str]


class TimerBook:
    '''One row per run. The posted cursor is the exclusive end of paid time.'''

    def __init__(self, db: sqlite3.Connection) -> None:
        self._db = db
        db.execute('''CREATE TABLE IF NOT EXISTS runs (
            project TEXT NOT NULL, entry_id TEXT NOT NULL,
            started INTEGER NOT NULL, stopped INTEGER,
            posted INTEGER NOT NULL, sealed INTEGER NOT NULL DEFAULT 0,
            PRIMARY KEY (project, entry_id)
        )''')

    def begin(self, key: Key, at: datetime) -> None:
        '''Reserve a fresh project-local ID with no time posted yet.'''
        start = int(at.timestamp())
        with self._db:
            self._db.execute('''INSERT INTO runs (project, entry_id, started, posted)
                                VALUES (?, ?, ?, ?)''', (*key, start, start))

    def post(self, key: Key, at: datetime) -> None:
        '''Advance the cursor on a tick or retry, respecting the end of the run.'''
        with self._db:
            self._db.execute('''UPDATE runs SET posted = min(:at, coalesce(stopped, :at))
                                WHERE project = :project AND entry_id = :id
                                  AND sealed = 0 AND posted < :at
                                  AND (stopped IS NULL OR posted < stopped)''',
                             {'project': key[0], 'id': key[1], 'at': int(at.timestamp())})

    def stop(self, key: Key, at: datetime) -> None:
        '''A posting failure propagates without undoing the user's stop action.'''
        with self._db:
            self._db.execute('''UPDATE runs SET stopped = ?
                                WHERE project = ? AND entry_id = ? AND stopped IS NULL''',
                             (int(at.timestamp()), *key))
        self.post(key, at)

    def recover(self, now: datetime) -> None:
        '''Resume posting from the on-disk journal at desktop startup.'''
        keys = self._db.execute('''SELECT project, entry_id FROM runs
                                   WHERE sealed = 0 AND stopped IS NULL''').fetchall()
        for key in keys:
            self.post(key, now)

    def seal(self, key: Key) -> None:
        '''Lock the approved balance of a stopped run, even for a partial payout.'''
        with self._db:
            self._db.execute('''UPDATE runs SET sealed = 1
                                WHERE project = ? AND entry_id = ? AND stopped IS NOT NULL''', key)

    def entries(self) -> tuple[Entry, ...]:
        '''Expose posted intervals as a standalone snapshot, omitting zero-length runs.'''
        rows = self._db.execute('''SELECT project, entry_id, started, posted FROM runs
                                   WHERE posted > started''')
        return tuple(Entry(project, entry_id, 1, datetime.fromtimestamp(start, timezone.utc),
                           datetime.fromtimestamp(end, timezone.utc))
                     for project, entry_id, start, end in rows)
