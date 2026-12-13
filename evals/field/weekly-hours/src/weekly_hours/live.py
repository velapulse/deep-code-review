'''Project subscriptions feed the desktop's current-entry index.

The inbox plays the role of a Go channel between the subscription and the
view. Both run on one event loop; only the view mutates the displayed index.
'''

from collections import deque
from collections.abc import AsyncIterable
from dataclasses import dataclass

from .model import Entry


@dataclass(frozen=True)
class Delete:
    '''The feed sends the old entry when cached, otherwise a local ID record.'''

    data: Entry | dict[str, str]


class LiveIndex:
    '''Collect ordered changes from one subscription per project.'''

    def __init__(self) -> None:
        self._inbox: deque[tuple[tuple[str, str], Entry | Delete]] = deque()
        self._visible: dict[tuple[str, str], Entry] = {}

    async def follow(self, project: str, stream: AsyncIterable[Entry | Delete | None]) -> None:
        '''Read the project feed until the desktop disconnects. None is a heartbeat.'''
        async for message in stream:
            if message is None:
                continue
            data = message.data if isinstance(message, Delete) else message
            key = project, data.entry_id
            self._inbox.append((key, message))

    def snapshot(self) -> tuple[Entry, ...]:
        '''Apply pending changes in order before handing the view a stable snapshot.'''
        while self._inbox:
            key, message = self._inbox.popleft()
            if isinstance(message, Delete):
                self._visible.pop(key, None)
            else:
                self._visible[key] = message
        return tuple(self._visible.values())
