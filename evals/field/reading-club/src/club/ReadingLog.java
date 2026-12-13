package club;

import club.ReadingClub.Meeting;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.regex.Pattern;

/** 一季的会后共读簿。主持人收集摘记，按主题排分享顺序，也可帮两位读者配对讨论。 */
public final class ReadingLog {
    private record Seat(Meeting meeting, String reader) {}

    /** 一份摘记包含英文原文和按摘录顺序登记的页码，一页可以摘录多处。 */
    public record Entry(Meeting meeting, String reader, String text, List<Integer> pages) {
        public Entry {
            pages = List.copyOf(pages);
        }

        private Seat seat() {
            return new Seat(meeting, reader);
        }

        private Map<Integer, Integer> marks() {
            var counts = new HashMap<Integer, Integer>();
            for (int page : pages) {
                counts.merge(page, 1, Integer::sum);
            }
            return counts;
        }
    }

    // 分享顺序按首次收稿登记，取稿时再查当前正文和页码。
    private final List<Seat> order = new ArrayList<>();
    private final Map<Seat, Entry> entries = new HashMap<>();

    /** 每人每场交一份；已有摘记的读者应使用改稿接口。 */
    public void submit(Entry entry) {
        var seat = entry.seat();
        order.add(seat);
        if (entries.putIfAbsent(seat, entry) != null) {
            throw new IllegalArgumentException("本场已有该读者的摘记");
        }
    }

    /** 读者从手中校样发起改稿，保留场次、署名及分享次序。 */
    public boolean amend(Entry proof, String text, List<Integer> pages) {
        var revision = new Entry(proof.meeting(), proof.reader(), text, pages);
        return entries.replace(proof.seat(), revision) != null;
    }

    /** 选出指定场次中覆盖所有主题词的摘记，供主持人依次点读。 */
    public List<Entry> lineup(Meeting meeting, Set<String> topics) {
        var patterns = topics.stream()
                .map(word -> Pattern.compile(".*\\b" + Pattern.quote(word) + "\\b.*"))
                .toList();
        return order.stream()
                .filter(seat -> seat.meeting().equals(meeting))
                .map(entries::get)
                .filter(entry -> patterns.stream().allMatch(p -> p.matcher(entry.text()).matches()))
                .toList();
    }

    /** 同场两人按页对读，每轮各读一处。返回每个可讨论页的轮数。 */
    public Map<Integer, Integer> rounds(Meeting meeting, String reader, String partner) {
        var mine = entries.get(new Seat(meeting, reader)).marks();
        var theirs = entries.get(new Seat(meeting, partner)).marks();
        var pairs = new HashMap<Integer, Integer>();
        mine.forEach((page, count) -> {
            int available = theirs.getOrDefault(page, 0);
            if (available > 0 && available <= count) {
                pairs.put(page, available);
            }
        });
        return Map.copyOf(pairs);
    }
}
