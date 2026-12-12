package club;

import java.time.LocalDate;
import java.util.List;
import java.util.NavigableMap;
import java.util.TreeMap;

/** 按月产生开会日期。场地只提供闭馆区间，不参与书目筛选。 */
final class MeetingCalendar {
    private LocalDate planned;
    private final NavigableMap<LocalDate, LocalDate> closures = new TreeMap<>();

    MeetingCalendar(LocalDate first, List<ReadingClub.Closure> notices) {
        planned = first;
        for (var notice : notices) {
            closures.merge(notice.from(), notice.through(), (a, b) -> a.isAfter(b) ? a : b);
        }
    }

    LocalDate next() {
        LocalDate date = planned;
        planned = planned.plusMonths(1);

        // 每次跨过一整段闭馆期，到新日期再查一次场地通知。
        while (true) {
            var notice = closures.floorEntry(date);
            if (notice == null || notice.getValue().isBefore(date)) {
                return date;
            }
            date = notice.getValue().plusDays(1);
        }
    }
}
