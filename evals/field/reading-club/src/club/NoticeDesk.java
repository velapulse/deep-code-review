package club;

import club.ReadingClub.Meeting;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.CompletableFuture;
import java.util.function.Function;
import java.util.function.ToIntFunction;

/** 主持人的季内通知工作台。排期已经确定，这里只负责组稿、送审和发布。 */
public final class NoticeDesk {
    /** 一份订阅对应一位读者和本季关注的作品。 */
    public record Subscription(String reader, Set<String> works) {
        public Subscription {
            works = Set.copyOf(works);
        }

        private boolean follows(Meeting meeting) {
            var leaders = meeting.leaders();
            return !leaders.isEmpty() && works.contains(leaders.get(0));
        }
    }

    private final List<Meeting> season;
    private final Map<Subscription, Integer> published = new HashMap<>();
    private final Map<Subscription, Integer> next = new HashMap<>();
    private final Map<Subscription, List<Meeting>> drafts = new HashMap<>();
    private boolean sending;

    /** 接收 ReadingClub.plan 返回的整季场次，按原顺序翻页。 */
    public NoticeDesk(List<Meeting> season) {
        this.season = List.copyOf(season);
    }

    /** 校对员按顺序读稿，返回连续通过的篇数。再次组稿会替换该订阅的本期预览。 */
    public List<Meeting> prepare(Subscription subscription, int span, ToIntFunction<List<Meeting>> proof) {
        requireIdle();
        int start = published.getOrDefault(subscription, 0);
        int end = Math.min(start + span, season.size());
        var page = season.subList(start, end);
        var matches = page.stream().filter(subscription::follows).toList();
        int accepted = matches.isEmpty() ? 0 : proof.applyAsInt(matches);
        var ready = matches.subList(0, accepted);

        // 没有收件内容的订阅也参与本期翻页，但不交给投递员。
        next.put(subscription, accepted == matches.size() ? end : start + accepted);
        if (ready.isEmpty()) {
            drafts.remove(subscription);
        } else {
            drafts.put(subscription, ready);
        }
        return ready;
    }

    /** 撤下本期所有预览，主持人可以重新选取订阅组稿。 */
    public void discard() {
        requireIdle();
        drafts.clear();
    }

    /** 同一时间只投递一期。返回值表示是否受理，投递结果由本期回执给出。 */
    public boolean publish(Function<Map<Subscription, List<Meeting>>, CompletableFuture<Void>> deliver) {
        if (sending) {
            return false;
        }
        var receipt = drafts.isEmpty() ? CompletableFuture.<Void>completedFuture(null)
                                      : deliver.apply(Map.copyOf(drafts));
        receipt.whenComplete(this::finish);
        sending = true;
        return true;
    }

    private void finish(Void ignored, Throwable failure) {
        if (failure == null) {
            published.putAll(next);
            next.clear();
            drafts.clear();
        }
        sending = false;
    }

    private void requireIdle() {
        if (sending) {
            throw new IllegalStateException("本期通知正在投递");
        }
    }
}
