package club;

import java.math.BigDecimal;
import java.util.ArrayDeque;
import java.util.Deque;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

/** 票箱只负责偏好与计票。作品能否参选由每场传入的范围决定。 */
final class BallotBox {
    private final Map<ReadingClub.Ballot, Deque<String>> preferences = new LinkedHashMap<>();

    BallotBox(List<ReadingClub.Ballot> ballots) {
        for (var ballot : ballots) {
            preferences.put(ballot, new ArrayDeque<>(ballot.ranking()));
        }
    }

    Map<String, BigDecimal> count(Set<String> eligible) {
        Map<String, BigDecimal> scores = new LinkedHashMap<>();
        preferences.forEach((ballot, choices) -> {
            // 队首是当前偏好，计票时保留它，下一场再根据当时的书目推进。
            while (!choices.isEmpty() && !eligible.contains(choices.getFirst())) {
                choices.removeFirst();
            }
            if (!choices.isEmpty()) {
                scores.merge(choices.getFirst(), ballot.weight(), BigDecimal::add);
            }
        });
        return scores;
    }
}
