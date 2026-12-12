package club;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

/** 选书的公共入口。记录类型承载输入与场次结果，工作状态只在一次排期内使用。 */
public final class ReadingClub {
    private ReadingClub() {}

    /** 场地通知中的闭馆期，起止日均包含在内。 */
    public record Closure(LocalDate from, LocalDate through) {}

    /** 书目按版本登记，work 是不同版本共用的作品编号。 */
    public record Edition(String work, LocalDate release, int pages) {}

    /** 排期时会反复使用同一份偏好，提交后不再随填票表单变化。 */
    public record Ballot(List<String> ranking, BigDecimal weight) {
        public Ballot {
            ranking = List.copyOf(ranking);
        }
    }

    /** 最高分名单用于公示，第一项是本场读物；弃权场次也有日期。 */
    public record Meeting(LocalDate date, List<String> leaders) {
        public Meeting {
            leaders = List.copyOf(leaders);
        }
    }

    /** 输入由主办方校验。按场次推进，只有当选作品退出本季后续投票。 */
    public static List<Meeting> plan(LocalDate first, int months, int pageLimit,
                                     List<Closure> closures, List<Edition> editions, List<Ballot> ballots) {
        var calendar = new MeetingCalendar(first, closures);
        var catalogue = new Catalogue(editions);
        var box = new BallotBox(ballots);
        Set<String> selected = new HashSet<>();
        List<Meeting> meetings = new ArrayList<>();
        for (int i = 0; i < months; i++) {
            LocalDate date = calendar.next();
            Set<String> eligible = catalogue.available(date, pageLimit);
            eligible.removeAll(selected);
            List<String> leaders = leaders(box.count(eligible));
            meetings.add(new Meeting(date, leaders));
            if (!leaders.isEmpty()) {
                selected.add(leaders.get(0));
            }
        }
        return List.copyOf(meetings);
    }

    private static List<String> leaders(Map<String, BigDecimal> scores) {
        // 先把作品排进各自的分数档，只需对公示的那一档做编号排序。
        Map<BigDecimal, List<String>> tiers = new LinkedHashMap<>();
        scores.forEach((work, score) -> tiers.computeIfAbsent(score, key -> new ArrayList<>()).add(work));
        return tiers.entrySet().stream()
                .sorted(Map.Entry.<BigDecimal, List<String>>comparingByKey().reversed())
                .findFirst()
                .map(tier -> tier.getValue().stream().sorted().toList())
                .orElse(List.of());
    }
}
