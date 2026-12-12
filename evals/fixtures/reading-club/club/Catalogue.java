package club;

import java.time.LocalDate;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

/** 一季共用一份作品索引，每次查询都返回可由调用方裁剪的新集合。 */
final class Catalogue {
    private final Map<String, LocalDate> debut = new HashMap<>();
    private final Map<String, Integer> shortest = new HashMap<>();

    Catalogue(List<ReadingClub.Edition> editions) {
        for (var book : editions) {
            debut.merge(book.work(), book.release(), (a, b) -> a.isBefore(b) ? a : b);
            shortest.merge(book.work(), book.pages(), Integer::min);
        }
    }

    Set<String> available(LocalDate date, int pageLimit) {
        Set<String> works = new HashSet<>();
        debut.forEach((work, release) -> {
            if (!release.isAfter(date) && shortest.get(work) <= pageLimit) {
                works.add(work);
            }
        });
        return works;
    }
}
