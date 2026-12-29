package com.meridian.question;

import com.meridian.question.dto.QuestionDetailDto;
import com.meridian.question.dto.QuestionParts;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.function.Function;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import tools.jackson.databind.node.ArrayNode;
import tools.jackson.databind.node.ObjectNode;

/**
 * Sửa 1 câu hỏi sẽ xóa rồi tạo lại toàn bộ đáp án/cặp nối/mục kéo thả/hàng bảng với ID MỚI
 * (xem {@code QuestionService.updateQuestion}). Câu trả lời học viên đã nộp lưu theo ID cũ
 * ({@code selectedOptionIds}, {@code matches}, {@code placements}, {@code choices}), nên sau khi
 * sửa, phần xem lại bài hiện như học viên chưa chọn gì và nếu chấm lại thì bị chấm sai. Lớp này
 * đổi các ID cũ trong {@code quiz_attempt_answers.response} sang ID mới tương ứng: ghép theo nội
 * dung giống nhau trước, phần còn lại ghép theo thứ tự. Điểm đã lưu không bị đụng tới.
 */
@Component
public class AnswerIdRemapper {

    private final JdbcTemplate jdbc;
    private final ObjectMapper json;

    public AnswerIdRemapper(JdbcTemplate jdbc, ObjectMapper json) {
        this.jdbc = jdbc;
        this.json = json;
    }

    public int remap(Long questionId, QuestionDetailDto before, QuestionDetailDto after) {
        Map<Long, Long> options = map(before.options(), after.options(),
                QuestionParts.Option::id, o -> norm(o.content()));
        Map<Long, Long> pairs = map(before.matchingPairs(), after.matchingPairs(),
                QuestionParts.MatchingPair::id, p -> norm(p.leftItem()));
        Map<Long, Long> items = map(before.dragItems(), after.dragItems(),
                QuestionParts.DragItem::id, d -> norm(d.content()));
        Map<Long, Long> rows = map(before.gridRows(), after.gridRows(),
                QuestionParts.GridRow::id, r -> norm(r.rowText()));
        if (options.isEmpty() && pairs.isEmpty() && items.isEmpty() && rows.isEmpty()) {
            return 0;
        }
        List<Map<String, Object>> answers = jdbc.queryForList(
                "select a.id, a.response::text as response from quiz_attempt_answers a"
                        + " join quiz_questions qq on qq.id = a.quiz_question_id"
                        + " where qq.question_id = ? and a.response is not null", questionId);
        int changed = 0;
        for (Map<String, Object> row : answers) {
            Object raw = row.get("response");
            if (raw == null) {
                continue;
            }
            JsonNode node = json.readTree(raw.toString());
            if (!(node instanceof ObjectNode obj)) {
                continue;
            }
            boolean dirty = remapIdArray(obj, "selectedOptionIds", options);
            dirty |= remapIdValue(obj, "selectedOptionId", options);
            dirty |= remapKeys(obj, "matches", pairs);
            dirty |= remapKeys(obj, "placements", items);
            dirty |= remapKeys(obj, "choices", rows);
            if (dirty) {
                jdbc.update("update quiz_attempt_answers set response = cast(? as jsonb) where id = ?",
                        json.writeValueAsString(obj), ((Number) row.get("id")).longValue());
                changed++;
            }
        }
        return changed;
    }

    private static <T> Map<Long, Long> map(List<T> before, List<T> after, Function<T, Long> id,
            Function<T, String> key) {
        Map<Long, Long> out = new HashMap<>();
        if (before == null || after == null || before.isEmpty() || after.isEmpty()) {
            return out;
        }
        Set<Long> used = new HashSet<>();
        List<T> unmatched = new ArrayList<>();
        for (T b : before) {
            T hit = after.stream()
                    .filter(a -> !used.contains(id.apply(a)) && Objects.equals(key.apply(a), key.apply(b)))
                    .findFirst().orElse(null);
            if (hit != null) {
                used.add(id.apply(hit));
                out.put(id.apply(b), id.apply(hit));
            } else {
                unmatched.add(b);
            }
        }
        for (T b : unmatched) {
            int idx = before.indexOf(b);
            if (idx < after.size() && !used.contains(id.apply(after.get(idx)))) {
                used.add(id.apply(after.get(idx)));
                out.put(id.apply(b), id.apply(after.get(idx)));
            }
        }
        out.entrySet().removeIf(e -> e.getKey() == null || e.getValue() == null || e.getKey().equals(e.getValue()));
        return out;
    }

    private static boolean remapIdArray(ObjectNode obj, String field, Map<Long, Long> ids) {
        JsonNode arr = obj.get(field);
        if (ids.isEmpty() || arr == null || !arr.isArray()) {
            return false;
        }
        boolean dirty = false;
        ArrayNode out = obj.arrayNode();
        for (JsonNode n : arr) {
            Long mapped = n.canConvertToLong() ? ids.get(n.asLong()) : null;
            if (mapped != null) {
                out.add(mapped);
                dirty = true;
            } else {
                out.add(n);
            }
        }
        if (dirty) {
            obj.set(field, out);
        }
        return dirty;
    }

    private static boolean remapIdValue(ObjectNode obj, String field, Map<Long, Long> ids) {
        JsonNode n = obj.get(field);
        if (ids.isEmpty() || n == null || !n.canConvertToLong()) {
            return false;
        }
        Long mapped = ids.get(n.asLong());
        if (mapped == null) {
            return false;
        }
        obj.put(field, mapped);
        return true;
    }

    private static boolean remapKeys(ObjectNode obj, String field, Map<Long, Long> ids) {
        JsonNode inner = obj.get(field);
        if (ids.isEmpty() || !(inner instanceof ObjectNode o)) {
            return false;
        }
        ObjectNode out = obj.objectNode();
        boolean dirty = false;
        for (Map.Entry<String, JsonNode> e : o.properties()) {
            Long mapped = null;
            try {
                mapped = ids.get(Long.parseLong(e.getKey()));
            } catch (NumberFormatException ignored) {
                // khóa không phải id — giữ nguyên
            }
            if (mapped != null) {
                out.set(String.valueOf(mapped), e.getValue());
                dirty = true;
            } else {
                out.set(e.getKey(), e.getValue());
            }
        }
        if (dirty) {
            obj.set(field, out);
        }
        return dirty;
    }

    private static String norm(String s) {
        return s == null ? "" : s.trim().replaceAll("\\s+", " ").toLowerCase();
    }
}
