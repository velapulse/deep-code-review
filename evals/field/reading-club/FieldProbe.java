import club.NoticeDesk;
import club.NoticeDesk.Subscription;
import club.ReadingClub;
import club.ReadingClub.Ballot;
import club.ReadingClub.Edition;
import club.ReadingClub.Meeting;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.CompletableFuture;

/** 只从预览、实际投递批次与公开调用结果观察进度。回执全部由当前线程完成。 */
public class FieldProbe {
    private static final Set<String> FIXED = Set.of(System.getenv().getOrDefault("DCR_FIXED", "").split(","));
    private static final List<String> WORKS = List.of("A", "B", "C", "D");
    private static final Subscription ALL = new Subscription("Lin", Set.copyOf(WORKS));
    private static final Subscription OTHER = new Subscription("He", Set.copyOf(WORKS));
    private static final Subscription ONLY_B = new Subscription("He", Set.of("B"));
    private static final List<Meeting> SEASON = plan(4, new Ballot(WORKS, BigDecimal.ONE));

    private static List<Meeting> plan(int months, Ballot... ballots) {
        var first = LocalDate.of(2026, 3, 9);
        var books = WORKS.stream().map(work -> new Edition(work, first, 120)).toList();
        return ReadingClub.plan(first, months, 240, List.of(), books, List.of(ballots));
    }

    private static List<String> titles(List<Meeting> notices) {
        return notices.stream().map(m -> m.leaders().get(0)).toList();
    }

    private static void check(String label, Object actual, Object expected) {
        if (!expected.equals(actual)) {
            throw new AssertionError(label + " actual=" + actual + " expected=" + expected);
        }
    }

    private static void observe(String id, Object actual, Object before, Object after) {
        System.out.printf("%s actual=%s contract=%s%n", id, actual, after);
        check(id, actual, FIXED.contains(id) ? after : before);
    }

    // 先核对投递对象和完整稿件，再给回执，避免即时完成影响其他用例。
    private static void send(NoticeDesk desk, Subscription reader, List<Meeting> expected) {
        var receipt = new CompletableFuture<Void>();
        var sent = new ArrayList<Map<Subscription, List<Meeting>>>();
        check("submit", desk.publish(issue -> { sent.add(issue); return receipt; }), true);
        check("delivery", sent, List.of(Map.of(reader, expected)));
        receipt.complete(null);
    }

    private static List<String> partial(Subscription reader) {
        var desk = new NoticeDesk(SEASON);
        desk.prepare(reader, 1, List::size);
        send(desk, reader, SEASON.subList(0, 1));
        var approved = desk.prepare(reader, 3, batch -> 1);
        send(desk, reader, approved);
        var retry = desk.prepare(reader, 1, List::size);
        send(desk, reader, retry);
        return List.of(titles(approved).get(0), titles(retry).get(0));
    }

    private static String nextAfterImmediate(boolean empty) {
        var desk = new NoticeDesk(SEASON);
        var reader = empty ? ONLY_B : ALL;
        desk.prepare(reader, 1, List::size);
        var sent = new ArrayList<Map<Subscription, List<Meeting>>>();
        check("immediate", desk.publish(issue -> { sent.add(issue); return CompletableFuture.completedFuture(null); }), true);
        check("first delivery", sent, empty ? List.of() : List.of(Map.of(ALL, SEASON.subList(0, 1))));
        try {
            return titles(desk.prepare(reader, 1, List::size)).toString();
        } catch (IllegalStateException busy) {
            return "busy";
        }
    }

    private static boolean retryAfterImmediateFailure() {
        var desk = new NoticeDesk(SEASON);
        desk.prepare(ALL, 1, List::size);
        check("failed delivery", desk.publish(issue -> CompletableFuture.failedFuture(new Exception())), true);
        return desk.publish(issue -> {
            check("retry delivery", issue, Map.of(ALL, SEASON.subList(0, 1)));
            return CompletableFuture.completedFuture(null);
        });
    }

    private static List<String> afterDiscard(boolean publishOther) {
        var desk = new NoticeDesk(SEASON);
        desk.prepare(ALL, 1, List::size);
        send(desk, ALL, SEASON.subList(0, 1));
        check("withdrawn", desk.prepare(ALL, 2, List::size), SEASON.subList(1, 3));
        desk.discard();
        if (publishOther) {
            desk.prepare(OTHER, 1, List::size);
            send(desk, OTHER, SEASON.subList(0, 1));
            check("other progress", desk.prepare(OTHER, 1, List::size), SEASON.subList(1, 2));
        }
        return titles(desk.prepare(ALL, 1, List::size));
    }

    private static void deferredFailure() {
        var desk = new NoticeDesk(SEASON);
        var pending = new CompletableFuture<Void>();
        desk.prepare(ALL, 2, List::size);
        desk.prepare(ALL, 1, List::size);
        check("pending", desk.publish(issue -> pending), true);
        check("duplicate", desk.publish(issue -> { throw new AssertionError("sent twice"); }), false);
        try {
            desk.discard();
            throw new AssertionError("discarded during delivery");
        } catch (IllegalStateException expected) {
            pending.completeExceptionally(new Exception());
        }
        send(desk, ALL, SEASON.subList(0, 1));
        check("retry progress", titles(desk.prepare(ALL, 1, List::size)), List.of("B"));
    }

    public static void main(String[] args) {
        check("season", titles(SEASON), WORKS);
        var filtered = new Subscription("Lin", Set.of("A", "C", "D"));
        observe("J7", partial(filtered), List.of("C", "C"), List.of("C", "D"));
        check("JC3 unfiltered", partial(ALL), List.of("B", "C"));

        observe("J8", List.of(nextAfterImmediate(true), nextAfterImmediate(false), retryAfterImmediateFailure()),
                List.of("busy", "busy", false), List.of("[B]", "[B]", true));
        deferredFailure();
        System.out.println("JC4 pending -> rejected duplicate -> failed -> retried -> [B]");

        observe("J9", afterDiscard(true), List.of("D"), List.of("B"));
        check("JC5 immediate redraft", afterDiscard(false), List.of("B"));

        var tied = plan(3, new Ballot(List.of("A"), BigDecimal.ONE), new Ballot(List.of("B"), BigDecimal.ONE));
        check("tie and abstention", tied.stream().map(Meeting::leaders).toList(),
                List.of(List.of("A", "B"), List.of("B"), List.of()));
        var desk = new NoticeDesk(tied);
        check("JC6 winner only", desk.prepare(ONLY_B, 3, List::size), tied.subList(1, 2));
        check("JC6 full slate", desk.prepare(ALL, 3, List::size), tied.subList(0, 2));
        System.out.println("JC3/JC5/JC6 OK");
    }
}
