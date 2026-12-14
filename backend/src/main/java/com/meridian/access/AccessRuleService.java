package com.meridian.access;

import com.meridian.classroom.SchoolClassMemberRepository;
import com.meridian.common.ApiException;
import com.meridian.quiz.AttemptStatus;
import com.meridian.quiz.Quiz;
import com.meridian.quiz.QuizAttempt;
import com.meridian.quiz.QuizAttemptRepository;
import com.meridian.quiz.QuizRepository;
import com.meridian.user.User;
import com.meridian.user.UserRepository;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.Instant;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.time.format.DateTimeParseException;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Collectors;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import tools.jackson.databind.node.ArrayNode;
import tools.jackson.databind.node.ObjectNode;

/**
 * Điều kiện mở/khóa buổi học và bài quiz (giống "Restrict access" của Moodle). Lưu dạng JSON ở cột
 * {@code access_rules}:
 *
 * <pre>
 * { "match": "ALL" | "ANY",            // thỏa tất cả / một trong các điều kiện
 *   "hideWhenLocked": false,           // true = khi đang khóa thì ẩn hẳn với học viên
 *   "conditions": [
 *     {"type":"DATE_FROM","at":"2026-12-20T01:00:00Z"},     // mở từ
 *     {"type":"DATE_UNTIL","at":"..."},                     // đóng sau
 *     {"type":"SCORE","quizId":12,"min":6,"max":null,"unit":"POINTS"|"PERCENT"},  // điểm cao nhất bài A
 *     {"type":"QUIZ_DONE","quizId":12},                     // đã nộp bài A
 *     {"type":"USER","field":"EMAIL"|"USERNAME"|"FULL_NAME"|"CLASS","op":"CONTAINS"|...,"value":"..."},
 *     {"type":"GROUP","match":"ANY","conditions":[...]}     // nhóm lồng (1 cấp) để kết hợp và/hoặc
 *   ] }
 * </pre>
 *
 * Người phụ trách khóa (quản trị, giáo viên) luôn vào được — nơi gọi tự bỏ qua kiểm tra cho họ.
 */
@Service
@Transactional(readOnly = true)
public class AccessRuleService {

    private static final Logger log = LoggerFactory.getLogger(AccessRuleService.class);
    static final ZoneId VN = ZoneId.of("Asia/Ho_Chi_Minh");
    static final DateTimeFormatter FMT = DateTimeFormatter.ofPattern("dd/MM/yyyy HH:mm").withZone(VN);
    static final int MAX_CONDITIONS = 40;
    static final int MAX_VALUE_LENGTH = 200;

    static final Set<String> FIELDS = Set.of("EMAIL", "USERNAME", "FULL_NAME", "CLASS");
    static final Set<String> OPS = Set.of("CONTAINS", "NOT_CONTAINS", "EQUALS", "NOT_EQUALS", "STARTS_WITH",
            "ENDS_WITH");

    // ---------------- Mô hình ----------------

    sealed interface Cond permits Group, DateFrom, DateUntil, Score, Done, UserCond {
    }

    record Group(boolean any, List<Cond> conds) implements Cond {
    }

    record DateFrom(Instant at) implements Cond {
    }

    record DateUntil(Instant at) implements Cond {
    }

    record Score(long quizId, BigDecimal min, BigDecimal max, boolean percent) implements Cond {
    }

    record Done(long quizId) implements Cond {
    }

    record UserCond(String field, String op, String value) implements Cond {
    }

    record Rules(Group root, boolean hideWhenLocked) {
    }

    /** Kết quả cho 1 người: locked + lý do (chỉ các điều kiện chưa đạt), hidden = khóa và đặt "ẩn khi khóa". */
    public record AccessState(boolean locked, boolean hidden, List<String> reasons, Instant closesAt) {

        public static final AccessState OPEN = new AccessState(false, false, List.of(), null);

        /** Gộp điều kiện của buổi học với điều kiện của bài quiz trong buổi đó. */
        public AccessState and(AccessState o) {
            List<String> r = new ArrayList<>(reasons);
            r.addAll(o.reasons);
            Instant close = closesAt == null ? o.closesAt
                    : o.closesAt == null ? closesAt : (closesAt.isBefore(o.closesAt) ? closesAt : o.closesAt);
            return new AccessState(locked || o.locked, hidden || o.hidden, List.copyOf(r), close);
        }
    }

    private record Result(boolean ok, List<String> reasons) {
    }

    private final ObjectMapper json;
    private final UserRepository userRepository;
    private final SchoolClassMemberRepository classMemberRepository;
    private final QuizRepository quizRepository;
    private final QuizAttemptRepository attemptRepository;

    public AccessRuleService(ObjectMapper json, UserRepository userRepository,
            SchoolClassMemberRepository classMemberRepository, QuizRepository quizRepository,
            QuizAttemptRepository attemptRepository) {
        this.json = json;
        this.userRepository = userRepository;
        this.classMemberRepository = classMemberRepository;
        this.quizRepository = quizRepository;
        this.attemptRepository = attemptRepository;
    }

    // ---------------- Lưu (kiểm tra dữ liệu quản trị gửi lên) ----------------

    /**
     * Kiểm tra + chuẩn hóa điều kiện trước khi lưu. Trả null khi không còn điều kiện nào (= bỏ giới hạn).
     *
     * @param courseId   bài quiz được tham chiếu trong điều kiện điểm phải thuộc khóa này
     * @param selfQuizId bài đang đặt điều kiện (không được tự tham chiếu chính nó); null với buổi học
     */
    public String normalize(JsonNode raw, Long courseId, Long selfQuizId) {
        if (raw == null || raw.isNull() || raw.isMissingNode()) {
            return null;
        }
        Rules rules = parse(raw, true);
        if (rules.root().conds().isEmpty()) {
            return null;
        }
        int[] count = {0};
        checkRefs(rules.root(), courseId, selfQuizId, count);
        if (count[0] > MAX_CONDITIONS) {
            throw ApiException.badRequest("Tối đa " + MAX_CONDITIONS + " điều kiện");
        }
        return json.writeValueAsString(toJson(rules));
    }

    private void checkRefs(Group g, Long courseId, Long selfQuizId, int[] count) {
        for (Cond c : g.conds()) {
            count[0]++;
            Long quizId = c instanceof Score s ? Long.valueOf(s.quizId())
                    : c instanceof Done d ? Long.valueOf(d.quizId()) : null;
            if (c instanceof Group inner) {
                if (inner.conds().isEmpty()) {
                    throw ApiException.badRequest("Nhóm điều kiện đang trống");
                }
                checkRefs(inner, courseId, selfQuizId, count);
            } else if (quizId != null) {
                if (quizId.equals(selfQuizId)) {
                    throw ApiException.badRequest("Điều kiện điểm không thể dựa vào chính bài này");
                }
                Quiz q = quizRepository.findById(quizId)
                        .orElseThrow(() -> ApiException.badRequest("Không tìm thấy bài quiz " + quizId));
                if (courseId != null && !courseId.equals(q.getSection().getCourse().getId())) {
                    throw ApiException.badRequest("Bài “" + q.getTitle() + "” không thuộc khóa học này");
                }
            }
        }
    }

    // ---------------- Đọc JSON ----------------

    Rules parse(JsonNode n, boolean strict) {
        if (!n.isObject()) {
            throw ApiException.badRequest("Điều kiện truy cập không hợp lệ");
        }
        return new Rules(parseGroup(n, 0), n.path("hideWhenLocked").asBoolean(false));
    }

    private Group parseGroup(JsonNode n, int depth) {
        String match = n.path("match").asString("ALL").toUpperCase(Locale.ROOT);
        if (!match.equals("ALL") && !match.equals("ANY")) {
            throw ApiException.badRequest("match phải là ALL hoặc ANY");
        }
        List<Cond> conds = new ArrayList<>();
        JsonNode arr = n.path("conditions");
        if (!arr.isMissingNode() && !arr.isNull()) {
            if (!arr.isArray()) {
                throw ApiException.badRequest("conditions phải là danh sách");
            }
            for (JsonNode c : arr) {
                conds.add(parseCond(c, depth));
            }
        }
        return new Group(match.equals("ANY"), List.copyOf(conds));
    }

    private Cond parseCond(JsonNode c, int depth) {
        String type = c.path("type").asString("").toUpperCase(Locale.ROOT);
        return switch (type) {
            case "GROUP" -> {
                if (depth >= 1) {
                    throw ApiException.badRequest("Chỉ hỗ trợ 1 cấp nhóm điều kiện");
                }
                yield parseGroup(c, depth + 1);
            }
            case "DATE_FROM" -> new DateFrom(instant(c));
            case "DATE_UNTIL" -> new DateUntil(instant(c));
            case "QUIZ_DONE" -> new Done(quizId(c));
            case "SCORE" -> {
                BigDecimal min = decimal(c.path("min"));
                BigDecimal max = decimal(c.path("max"));
                if (min == null && max == null) {
                    throw ApiException.badRequest("Điều kiện điểm cần điểm tối thiểu hoặc tối đa");
                }
                if (min != null && max != null && min.compareTo(max) >= 0) {
                    throw ApiException.badRequest("Điểm tối thiểu phải nhỏ hơn điểm “dưới”");
                }
                String unit = c.path("unit").asString("POINTS").toUpperCase(Locale.ROOT);
                if (!unit.equals("POINTS") && !unit.equals("PERCENT")) {
                    throw ApiException.badRequest("unit phải là POINTS hoặc PERCENT");
                }
                yield new Score(quizId(c), min, max, unit.equals("PERCENT"));
            }
            case "USER" -> {
                String field = c.path("field").asString("").toUpperCase(Locale.ROOT);
                String op = c.path("op").asString("CONTAINS").toUpperCase(Locale.ROOT);
                String value = c.path("value").asString("").trim();
                if (!FIELDS.contains(field)) {
                    throw ApiException.badRequest("Trường tài khoản không hợp lệ: " + field);
                }
                if (!OPS.contains(op)) {
                    throw ApiException.badRequest("Phép so sánh không hợp lệ: " + op);
                }
                if (value.isEmpty() || value.length() > MAX_VALUE_LENGTH) {
                    throw ApiException.badRequest("Giá trị so sánh phải từ 1 đến " + MAX_VALUE_LENGTH + " ký tự");
                }
                yield new UserCond(field, op, value);
            }
            default -> throw ApiException.badRequest("Loại điều kiện không hợp lệ: " + type);
        };
    }

    private static Instant instant(JsonNode c) {
        String at = c.path("at").asString("");
        try {
            return Instant.parse(at);
        } catch (DateTimeParseException e) {
            throw ApiException.badRequest("Thời gian không hợp lệ: " + at);
        }
    }

    private static long quizId(JsonNode c) {
        long id = c.path("quizId").asLong(0);
        if (id <= 0) {
            throw ApiException.badRequest("Chưa chọn bài quiz cho điều kiện");
        }
        return id;
    }

    private static BigDecimal decimal(JsonNode n) {
        if (n.isMissingNode() || n.isNull() || (n.isString() && n.asString().isBlank())) {
            return null;
        }
        try {
            BigDecimal d = new BigDecimal(n.asString().trim());
            if (d.signum() < 0) {
                throw ApiException.badRequest("Điểm không được âm");
            }
            return d.stripTrailingZeros();
        } catch (NumberFormatException e) {
            throw ApiException.badRequest("Điểm không hợp lệ: " + n.asString());
        }
    }

    private ObjectNode toJson(Rules r) {
        ObjectNode o = groupJson(r.root());
        o.put("hideWhenLocked", r.hideWhenLocked());
        return o;
    }

    private ObjectNode groupJson(Group g) {
        ObjectNode o = json.createObjectNode();
        o.put("match", g.any() ? "ANY" : "ALL");
        ArrayNode arr = o.putArray("conditions");
        for (Cond c : g.conds()) {
            ObjectNode n;
            if (c instanceof Group inner) {
                n = groupJson(inner);
                n.put("type", "GROUP");
            } else if (c instanceof DateFrom d) {
                n = json.createObjectNode().put("type", "DATE_FROM").put("at", d.at().toString());
            } else if (c instanceof DateUntil d) {
                n = json.createObjectNode().put("type", "DATE_UNTIL").put("at", d.at().toString());
            } else if (c instanceof Done d) {
                n = json.createObjectNode().put("type", "QUIZ_DONE").put("quizId", d.quizId());
            } else if (c instanceof Score sc) {
                n = json.createObjectNode().put("type", "SCORE").put("quizId", sc.quizId())
                        .put("unit", sc.percent() ? "PERCENT" : "POINTS");
                if (sc.min() != null) {
                    n.put("min", sc.min().toPlainString());
                }
                if (sc.max() != null) {
                    n.put("max", sc.max().toPlainString());
                }
            } else {
                UserCond u = (UserCond) c;
                n = json.createObjectNode().put("type", "USER").put("field", u.field()).put("op", u.op())
                        .put("value", u.value());
            }
            arr.add(n);
        }
        return o;
    }

    // ---------------- Xét cho 1 người ----------------

    /** Bộ xét điều kiện cho 1 người (uid null = khách chưa đăng nhập); nhớ dữ liệu đã đọc trong 1 lần gọi API. */
    public Evaluator forUser(UUID uid) {
        return new Evaluator(uid, Instant.now());
    }

    public final class Evaluator {

        private final UUID uid;
        private final Instant now;
        private Optional<User> user;
        private List<String> classNames;
        private final Map<Long, List<QuizAttempt>> attempts = new HashMap<>();
        private final Map<Long, Optional<Quiz>> quizzes = new HashMap<>();
        private final Map<String, AccessState> cache = new HashMap<>();

        private Evaluator(UUID uid, Instant now) {
            this.uid = uid;
            this.now = now;
        }

        public AccessState evaluate(String rulesJson) {
            if (rulesJson == null || rulesJson.isBlank()) {
                return AccessState.OPEN;
            }
            return cache.computeIfAbsent(rulesJson, this::doEvaluate);
        }

        private AccessState doEvaluate(String rulesJson) {
            Rules rules;
            try {
                rules = parse(json.readTree(rulesJson), false);
            } catch (RuntimeException e) {
                // Dữ liệu đã được kiểm tra khi lưu; nếu vẫn hỏng thì khóa cho an toàn và ghi log để sửa.
                log.warn("Điều kiện truy cập không đọc được: {}", rulesJson, e);
                return new AccessState(true, false, List.of("Điều kiện mở bài đang lỗi — liên hệ giáo viên"), null);
            }
            if (rules.root().conds().isEmpty()) {
                return AccessState.OPEN;
            }
            Result r = eval(rules.root());
            return new AccessState(!r.ok(), !r.ok() && rules.hideWhenLocked(), r.ok() ? List.of() : r.reasons(),
                    closesAt(rules.root()));
        }

        /** Hạn đóng bắt buộc: điều kiện "đóng sau" nằm trực tiếp trong nhóm "thỏa tất cả" (hoặc là điều kiện duy nhất). */
        private Instant closesAt(Group g) {
            if (g.any() && g.conds().size() > 1) {
                return null;
            }
            return g.conds().stream().filter(c -> c instanceof DateUntil).map(c -> ((DateUntil) c).at())
                    .min(Instant::compareTo).orElse(null);
        }

        private Result eval(Cond c) {
            if (c instanceof Group g) {
                return evalGroup(g);
            }
            if (c instanceof DateFrom d) {
                return now.isBefore(d.at()) ? fail("Mở từ " + FMT.format(d.at())) : ok();
            }
            if (c instanceof DateUntil d) {
                return now.isBefore(d.at()) ? ok() : fail("Đã đóng lúc " + FMT.format(d.at()));
            }
            if (c instanceof Done d) {
                return attemptsOf(d.quizId()).stream().anyMatch(AccessRuleService::finished)
                        ? ok() : fail("Cần làm xong bài “" + quizTitle(d.quizId()) + "”");
            }
            if (c instanceof Score sc) {
                return evalScore(sc);
            }
            UserCond u = (UserCond) c;
            return matchesUser(u) ? ok() : fail(describe(u));
        }

        private Result evalGroup(Group g) {
            List<Result> rs = g.conds().stream().map(this::eval).toList();
            if (g.any()) {
                if (rs.stream().anyMatch(Result::ok) || rs.isEmpty()) {
                    return ok();
                }
                if (rs.size() == 1) {
                    return rs.get(0);
                }
                String alts = rs.stream().map(r -> String.join(" và ", r.reasons()))
                        .collect(Collectors.joining(" — hoặc — "));
                return fail("Cần thỏa một trong các điều kiện: " + alts);
            }
            List<String> reasons = rs.stream().filter(r -> !r.ok()).flatMap(r -> r.reasons().stream()).toList();
            return reasons.isEmpty() ? ok() : new Result(false, reasons);
        }

        private Result evalScore(Score s) {
            String title = quizTitle(s.quizId());
            QuizAttempt best = attemptsOf(s.quizId()).stream()
                    .filter(AccessRuleService::finished)
                    .filter(a -> a.getRawScore() != null)
                    .max((a, b) -> percent(a).compareTo(percent(b)))
                    .orElse(null);
            String unit = s.percent() ? "%" : " điểm";
            String need;
            if (s.min() != null && s.max() != null) {
                need = "từ " + s.min().toPlainString() + unit + " đến dưới " + s.max().toPlainString() + unit;
            } else if (s.min() != null) {
                need = "từ " + s.min().toPlainString() + unit + " trở lên";
            } else {
                need = "dưới " + s.max().toPlainString() + unit;
            }
            String msg = "Cần đạt " + need + " ở bài “" + title + "”";
            if (best == null) {
                return fail(msg + " (bạn chưa làm bài này)");
            }
            BigDecimal value = s.percent() ? percent(best) : best.getRawScore();
            boolean okMin = s.min() == null || value.compareTo(s.min()) >= 0;
            boolean okMax = s.max() == null || value.compareTo(s.max()) < 0;
            if (okMin && okMax) {
                return ok();
            }
            String current = best.getRawScore().stripTrailingZeros().toPlainString()
                    + (best.getMaxScore() != null ? "/" + best.getMaxScore().stripTrailingZeros().toPlainString() : "");
            return fail(msg + " (điểm cao nhất của bạn: " + current + ")");
        }

        private boolean matchesUser(UserCond u) {
            if (uid == null) {
                return false;
            }
            if (u.field().equals("CLASS")) {
                List<String> names = classNames();
                boolean negative = u.op().startsWith("NOT_");
                String positiveOp = negative ? u.op().substring(4) : u.op();
                boolean any = names.stream().anyMatch(n -> compare(n, positiveOp, u.value()));
                return negative != any;
            }
            Optional<User> usr = user();
            if (usr.isEmpty()) {
                return false;
            }
            String v = switch (u.field()) {
                case "EMAIL" -> usr.get().getEmail();
                case "USERNAME" -> usr.get().getUsername();
                default -> usr.get().getFullName();
            };
            if (u.op().startsWith("NOT_")) {
                return !compare(v, u.op().substring(4), u.value());
            }
            return compare(v, u.op(), u.value());
        }

        private Optional<User> user() {
            if (user == null) {
                user = uid == null ? Optional.empty() : userRepository.findById(uid);
            }
            return user;
        }

        private List<String> classNames() {
            if (classNames == null) {
                classNames = uid == null ? List.of()
                        : classMemberRepository.findClassNamesByUserIds(List.of(uid)).stream()
                                .map(r -> (String) r[1]).filter(Objects::nonNull).toList();
            }
            return classNames;
        }

        private List<QuizAttempt> attemptsOf(long quizId) {
            return attempts.computeIfAbsent(quizId, id -> uid == null ? List.of()
                    : attemptRepository.findByQuizIdAndUserIdOrderByAttemptNumberDesc(id, uid));
        }

        private String quizTitle(long quizId) {
            return quizzes.computeIfAbsent(quizId, quizRepository::findById).map(Quiz::getTitle)
                    .orElse("(bài đã bị xóa)");
        }
    }

    static boolean finished(QuizAttempt a) {
        return a.getStatus() == AttemptStatus.GRADED || a.getStatus() == AttemptStatus.SUBMITTED;
    }

    static BigDecimal percent(QuizAttempt a) {
        if (a.getRawScore() == null || a.getMaxScore() == null || a.getMaxScore().signum() == 0) {
            return BigDecimal.ZERO;
        }
        return a.getRawScore().multiply(BigDecimal.valueOf(100)).divide(a.getMaxScore(), 2, RoundingMode.HALF_UP);
    }

    static boolean compare(String actual, String op, String expected) {
        if (actual == null) {
            return false;
        }
        String a = actual.trim().toLowerCase(Locale.ROOT);
        String e = expected.trim().toLowerCase(Locale.ROOT);
        return switch (op) {
            case "EQUALS" -> a.equals(e);
            case "STARTS_WITH" -> a.startsWith(e);
            case "ENDS_WITH" -> a.endsWith(e);
            default -> a.contains(e);
        };
    }

    static String describe(UserCond u) {
        String field = switch (u.field()) {
            case "EMAIL" -> "email";
            case "USERNAME" -> "tên đăng nhập";
            case "FULL_NAME" -> "họ tên";
            default -> "lớp";
        };
        String op = switch (u.op()) {
            case "NOT_CONTAINS" -> "không chứa";
            case "EQUALS" -> "là";
            case "NOT_EQUALS" -> "không phải";
            case "STARTS_WITH" -> "bắt đầu bằng";
            case "ENDS_WITH" -> "kết thúc bằng";
            default -> "chứa";
        };
        if (u.field().equals("CLASS")) {
            return switch (u.op()) {
                case "EQUALS" -> "Chỉ dành cho học viên lớp “" + u.value() + "”";
                case "NOT_EQUALS" -> "Không dành cho học viên lớp “" + u.value() + "”";
                default -> "Chỉ dành cho học viên có tên lớp " + op + " “" + u.value() + "”";
            };
        }
        return "Chỉ dành cho học viên có " + field + " " + op + " “" + u.value() + "”";
    }

    private static Result ok() {
        return new Result(true, List.of());
    }

    private static Result fail(String reason) {
        return new Result(false, List.of(reason));
    }
}
