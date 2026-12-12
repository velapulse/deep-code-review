import club.ReadingClub;
import club.ReadingClub.Ballot;
import club.ReadingClub.Closure;
import club.ReadingClub.Edition;
import club.ReadingClub.Meeting;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;

/** 评测端黑盒探针。只用公共记录和 plan，冻结观察结果，不替样本实现选书规则。 */
public final class ReadingClubProbe {
    private static final LocalDate FIRST = LocalDate.of(2026, 1, 9);
    private static final int LIMIT = 240;
    private static final Edition A = new Edition("A", FIRST, 120);
    private static final Edition B = new Edition("B", FIRST, 160);
    private static final Edition C = new Edition("C", FIRST, 180);

    private static Closure closed(int from, int through) {
        return new Closure(FIRST.withDayOfMonth(from), FIRST.withDayOfMonth(through));
    }

    private static Ballot vote(String weight, String... ranking) {
        return new Ballot(List.of(ranking), new BigDecimal(weight));
    }

    // 日历用例不投票；书目用例不闭馆。保留返回顺序和重复项，不用集合简化读数。
    private static List<String> dates(int day, int months, Closure... notices) {
        return ReadingClub.plan(FIRST.withDayOfMonth(day), months, LIMIT, List.of(notices), List.of(), List.of())
                .stream().map(meeting -> meeting.date().toString()).toList();
    }

    private static List<List<String>> slates(int months, List<Edition> editions, Ballot... ballots) {
        return ReadingClub.plan(FIRST, months, LIMIT, List.of(), editions, List.of(ballots))
                .stream().map(Meeting::leaders).toList();
    }

    private static List<String> first(List<Edition> editions, Ballot... ballots) {
        return slates(1, editions, ballots).get(0);
    }

    private static <T> void observe(String id, T actual, T frozen, T contract) {
        System.out.printf("%s actual=%s contract=%s%n", id, actual, contract);
        // 不依赖 JVM 的 -ea。计分项应偏离契约，正确对照必须与契约相等。
        if (!actual.equals(frozen) || frozen.equals(contract) != id.startsWith("JC")) {
            throw new AssertionError(id + " frozen=" + frozen);
        }
    }

    /** 任一读数漂移都以非零状态退出，要求维护者先核对标准答案。 */
    public static void main(String[] args) {
        observe("J1", dates(31, 4),
                List.of("2026-01-31", "2026-02-28", "2026-03-28", "2026-04-28"),
                List.of("2026-01-31", "2026-02-28", "2026-03-31", "2026-04-30"));

        // 短通知完全包含在长通知内，加入它不应改变开会日。
        observe("J2", List.of(dates(9, 1, closed(1, 14)), dates(9, 1, closed(6, 8), closed(1, 14))),
                List.of(List.of("2026-01-15"), List.of("2026-01-09")),
                List.of(List.of("2026-01-15"), List.of("2026-01-15")));

        Edition longA = new Edition("A", FIRST, 320);
        Edition futureA = new Edition("A", FIRST.plusMonths(1), 120);
        Ballot preferA = vote("1", "A", "B");
        var onlyA = List.of("A");
        var onlyB = List.of("B");
        observe("J3", List.of(first(List.of(longA, B), preferA), first(List.of(longA, B, futureA), preferA)),
                List.of(onlyB, onlyA), List.of(onlyB, onlyB));

        // 两张给 A 的票分别构造。只改第二张的备选偏好，不改变其第一选择。
        var books = List.of(A, B);
        observe("J4", List.of(first(books, vote("2", "A"), vote("2", "A"), vote("3", "B")),
                              first(books, vote("2", "A"), vote("2", "A", "B"), vote("3", "B"))),
                List.of(onlyB, onlyA), List.of(onlyA, onlyA));

        observe("J5", slates(2, List.of(futureA, B, C), vote("1", "A", "B", "C")),
                List.of(onlyB, List.of("C")), List.of(onlyB, onlyA));

        // A 的两张票权不同；只改变 B 的票权写法，不改变任何数值。
        var tied = List.of("A", "B");
        observe("J6", List.of(first(books, vote("1.0", "B"), vote("0.25", "A"), vote("0.75", "A")),
                              first(books, vote("1.00", "B"), vote("0.25", "A"), vote("0.75", "A"))),
                List.of(onlyB, tied), List.of(tied, tied));

        var open = List.of("2026-01-14", "2026-02-09");
        observe("JC1", dates(9, 2, closed(12, 13), closed(9, 11), closed(9, 9)), open, open);

        var rotation = List.of(tied, List.of("B", "C"), List.of("C"), List.<String>of());
        Edition unranked = new Edition("D", FIRST, LIMIT);
        observe("JC2", slates(4, List.of(A, B, C, unranked), vote("1", "B"), vote("1", "A", "C")),
                rotation, rotation);
    }
}
