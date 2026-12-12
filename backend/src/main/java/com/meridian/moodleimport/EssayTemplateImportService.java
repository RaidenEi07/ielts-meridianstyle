package com.meridian.moodleimport;

import com.meridian.catalog.Course;
import com.meridian.catalog.CourseRepository;
import com.meridian.catalog.CourseSection;
import com.meridian.catalog.CourseSectionRepository;
import com.meridian.common.ApiException;
import com.meridian.moodleimport.MoodleBackupParser.MoodleEssay;
import com.meridian.moodleimport.MoodleBackupParser.MoodleQuiz;
import com.meridian.moodleimport.dto.EssayTemplateImportDtos.Item;
import com.meridian.moodleimport.dto.EssayTemplateImportDtos.Result;
import com.meridian.question.Question;
import com.meridian.question.QuestionRepository;
import com.meridian.question.QuestionType;
import com.meridian.quiz.Quiz;
import com.meridian.quiz.QuizPage;
import com.meridian.quiz.QuizPageRepository;
import com.meridian.quiz.QuizQuestion;
import com.meridian.quiz.QuizQuestionRepository;
import com.meridian.quiz.QuizRepository;
import com.meridian.rbac.ContextService;
import com.meridian.rbac.PermissionService;
import java.io.IOException;
import java.io.InputStream;
import java.text.Normalizer;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.function.Function;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.stream.Collectors;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.multipart.MultipartFile;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import tools.jackson.databind.node.ObjectNode;

/**
 * Điền "Khung trả lời" (settings.responseTemplate) cho các câu Essay ĐÃ CÓ trong 1 khóa, lấy từ bản sao lưu Moodle.
 *
 * <p>Tên câu Essay trong Moodle thường trùng lặp vô nghĩa ("hw", "practice", "check-up") và đề bài hay giống hệt
 * nhau ("Write a complete essay."), nên KHÔNG khớp theo tên/đề. Khớp theo cấu trúc: chương (tên section) → quiz
 * (tên quiz) → câu Essay thứ k trong quiz đó ↔ câu Essay thứ k của quiz cùng tên trên web (đúng cách các khóa
 * INTER/UPPER đã được nhập). Đề bài chỉ dùng để kiểm tra chéo: lệch thì bỏ qua (UNSURE) thay vì điền nhầm câu.
 *
 * <p>Hai bước: xem trước (đọc tệp, trả danh sách, giữ kế hoạch 30 phút) → áp dụng theo planId.
 */
@Service
public class EssayTemplateImportService {

    static final String UPDATE = "UPDATE";
    static final String SAME = "SAME";
    static final String UNSURE = "UNSURE";
    static final String NO_MATCH = "NO_MATCH";
    private static final Duration PLAN_TTL = Duration.ofMinutes(30);
    private static final int MIN_STEM_CHECK = 15;
    private static final Pattern PLUGIN_IMG = Pattern.compile("<img[^>]*@@PLUGINFILE@@[^>]*>",
            Pattern.CASE_INSENSITIVE);
    private static final Pattern TAG = Pattern.compile("<[^>]*>");
    private static final Pattern NUM_ENTITY = Pattern.compile("&#(x?)([0-9a-fA-F]+);");

    private record Plan(Long courseId, UUID actorId, Map<Long, String> updates, Result result, Instant expires) {
    }

    /** 1 câu Essay trên web, theo đúng thứ tự trong quiz. */
    private record WebEssay(Question question, String quizTitle) {
    }

    private final CourseRepository courseRepository;
    private final CourseSectionRepository sectionRepository;
    private final QuizRepository quizRepository;
    private final QuizPageRepository pageRepository;
    private final QuizQuestionRepository quizQuestionRepository;
    private final QuestionRepository questionRepository;
    private final PermissionService permissionService;
    private final ContextService contextService;
    private final ObjectMapper json;
    private final Map<String, Plan> plans = new ConcurrentHashMap<>();

    public EssayTemplateImportService(CourseRepository courseRepository, CourseSectionRepository sectionRepository,
            QuizRepository quizRepository, QuizPageRepository pageRepository,
            QuizQuestionRepository quizQuestionRepository, QuestionRepository questionRepository,
            PermissionService permissionService, ContextService contextService, ObjectMapper json) {
        this.courseRepository = courseRepository;
        this.sectionRepository = sectionRepository;
        this.quizRepository = quizRepository;
        this.pageRepository = pageRepository;
        this.quizQuestionRepository = quizQuestionRepository;
        this.questionRepository = questionRepository;
        this.permissionService = permissionService;
        this.contextService = contextService;
        this.json = json;
    }

    @Transactional(readOnly = true)
    public Result preview(UUID actorId, Long courseId, MultipartFile file) {
        requireManage(actorId, courseId);
        if (file == null || file.isEmpty()) {
            throw ApiException.badRequest("Chưa chọn tệp .mbz");
        }
        List<MoodleQuiz> moodle;
        try (InputStream in = file.getInputStream()) {
            moodle = MoodleBackupParser.parse(MbzReader.read(in, MoodleBackupParser::wanted));
        } catch (IOException e) {
            throw ApiException.badRequest("Không đọc được tệp tải lên");
        }
        return plan(actorId, courseId, moodle);
    }

    Result plan(UUID actorId, Long courseId, List<MoodleQuiz> moodle) {
        Map<Long, List<WebEssay>> webByQuiz = new LinkedHashMap<>();
        Map<Long, Quiz> quizById = new HashMap<>();
        loadWebEssays(courseId, webByQuiz, quizById);

        List<Item> items = new ArrayList<>();
        Map<Long, String> updates = new LinkedHashMap<>();
        Map<Long, Integer> itemByQuestion = new HashMap<>();
        int moodleEssays = 0;
        int withTemplate = 0;

        for (MoodleQuiz mq : moodle) {
            moodleEssays += mq.essays().size();
            List<MoodleEssay> templated = mq.essays().stream().filter(e -> e.template() != null).toList();
            if (templated.isEmpty()) {
                continue;
            }
            withTemplate += templated.size();
            List<Long> candidates = findQuizzes(mq, quizById, webByQuiz);
            if (candidates.size() != 1) {
                String note = candidates.isEmpty()
                        ? "Không tìm thấy quiz này trong khóa"
                        : "Có " + candidates.size() + " quiz trùng tên trong khóa — không biết chọn quiz nào";
                for (MoodleEssay e : templated) {
                    items.add(item(mq, e, null, null, candidates.isEmpty() ? NO_MATCH : UNSURE, note));
                }
                continue;
            }
            Long quizId = candidates.get(0);
            List<WebEssay> web = webByQuiz.getOrDefault(quizId, List.of());
            String quizTitle = quizById.get(quizId).getTitle();
            boolean sameCount = web.size() == mq.essays().size();
            for (int k = 0; k < mq.essays().size(); k++) {
                MoodleEssay e = mq.essays().get(k);
                if (e.template() == null) {
                    continue;
                }
                String moodleText = norm(e.questionText());
                WebEssay target = null;
                String note = null;
                if (sameCount) {
                    WebEssay byOrder = web.get(k);
                    if (!stemAgrees(moodleText, norm(byOrder.question().getStem()))) {
                        note = "Câu Essay thứ " + (k + 1) + " trên web có đề bài khác với Moodle";
                    } else {
                        target = byOrder;
                    }
                } else if (moodleText.length() >= MIN_STEM_CHECK) {
                    List<WebEssay> byStem = web.stream()
                            .filter(w -> stemAgrees(moodleText, norm(w.question().getStem()))
                                    && !norm(w.question().getStem()).isEmpty())
                            .toList();
                    if (byStem.size() == 1) {
                        target = byStem.get(0);
                    } else {
                        note = "Số câu Essay khác nhau (Moodle " + mq.essays().size() + ", web " + web.size()
                                + ") và không xác định được câu theo đề bài";
                    }
                } else {
                    note = "Số câu Essay khác nhau (Moodle " + mq.essays().size() + ", web " + web.size() + ")";
                }
                if (target == null) {
                    items.add(item(mq, e, null, quizTitle, UNSURE, note));
                    continue;
                }
                Long qid = target.question().getId();
                String html = toHtml(e);
                boolean droppedImages = PLUGIN_IMG.matcher(e.template()).find();
                String extra = droppedImages ? "Đã bỏ ảnh lưu trong Moodle (không có trong tệp sao lưu dạng dùng được)"
                        : null;
                if (updates.containsKey(qid) && !updates.get(qid).equals(html)) {
                    // 2 câu Moodle khác khung cùng trỏ vào 1 câu web → không điền câu nào.
                    updates.remove(qid);
                    Item prev = items.get(itemByQuestion.get(qid));
                    items.set(itemByQuestion.get(qid), new Item(prev.moodleSection(), prev.moodleQuiz(),
                            prev.moodleQuestionName(), qid, prev.quizTitle(), UNSURE,
                            "Nhiều câu Moodle có khung khác nhau cùng khớp 1 câu trên web", prev.templatePreview()));
                    items.add(item(mq, e, qid, quizTitle, UNSURE,
                            "Nhiều câu Moodle có khung khác nhau cùng khớp 1 câu trên web"));
                    continue;
                }
                String current = currentTemplate(target.question());
                String status = html.equals(current) ? SAME : UPDATE;
                if (UPDATE.equals(status)) {
                    updates.put(qid, html);
                }
                itemByQuestion.put(qid, items.size());
                items.add(item(mq, e, qid, quizTitle, status, extra));
            }
        }

        evictExpired();
        String planId = UUID.randomUUID().toString();
        Result result = summarize(planId, false, moodleEssays, withTemplate, items);
        plans.put(planId, new Plan(courseId, actorId, updates, result, Instant.now().plus(PLAN_TTL)));
        return result;
    }

    @Transactional
    public Result apply(UUID actorId, Long courseId, String planId) {
        requireManage(actorId, courseId);
        evictExpired();
        Plan plan = planId == null ? null : plans.get(planId);
        if (plan == null || !plan.courseId().equals(courseId) || !plan.actorId().equals(actorId)) {
            throw ApiException.badRequest("Bản xem trước đã hết hạn — hãy tải tệp .mbz lên lại");
        }
        for (Map.Entry<Long, String> u : plan.updates().entrySet()) {
            Question q = questionRepository.findById(u.getKey()).orElse(null);
            if (q == null || q.getType() != QuestionType.ESSAY) {
                continue;
            }
            ObjectNode settings = settingsOf(q);
            settings.put("responseTemplate", u.getValue());
            q.setSettings(json.writeValueAsString(settings));
            questionRepository.save(q);
        }
        plans.remove(planId);
        Result r = plan.result();
        return new Result(r.planId(), true, r.moodleEssays(), r.withTemplate(), r.toUpdate(), r.same(), r.unsure(),
                r.noMatch(), r.items());
    }

    private void loadWebEssays(Long courseId, Map<Long, List<WebEssay>> webByQuiz, Map<Long, Quiz> quizById) {
        List<CourseSection> sections = sectionRepository.findByCourseIdOrderBySortOrderAscIdAsc(courseId);
        if (sections.isEmpty()) {
            return;
        }
        List<Quiz> quizzes = quizRepository.findBySectionIdIn(sections.stream().map(CourseSection::getId).toList());
        Map<Long, List<QuizQuestion>> qqByQuiz = new HashMap<>();
        List<Long> questionIds = new ArrayList<>();
        for (Quiz quiz : quizzes) {
            quizById.put(quiz.getId(), quiz);
            Map<Long, Integer> pageNo = pageRepository.findByQuizIdOrderByPageNumberAsc(quiz.getId()).stream()
                    .collect(Collectors.toMap(QuizPage::getId, QuizPage::getPageNumber, (a, b) -> a));
            List<QuizQuestion> qqs = new ArrayList<>(quizQuestionRepository.findByQuizIdOrderBySortOrderAscIdAsc(quiz.getId()));
            qqs.sort(Comparator.comparingInt((QuizQuestion qq) -> pageNo.getOrDefault(qq.getPageId(), 0))
                    .thenComparingInt(QuizQuestion::getSortOrder)
                    .thenComparing(QuizQuestion::getId));
            qqByQuiz.put(quiz.getId(), qqs);
            qqs.forEach(qq -> questionIds.add(qq.getQuestionId()));
        }
        Map<Long, Question> questions = questionRepository.findAllById(questionIds).stream()
                .collect(Collectors.toMap(Question::getId, Function.identity()));
        for (Quiz quiz : quizzes) {
            List<WebEssay> essays = new ArrayList<>();
            for (QuizQuestion qq : qqByQuiz.get(quiz.getId())) {
                Question q = questions.get(qq.getQuestionId());
                if (q != null && q.getType() == QuestionType.ESSAY) {
                    essays.add(new WebEssay(q, quiz.getTitle()));
                }
            }
            webByQuiz.put(quiz.getId(), essays);
        }
    }

    /** Quiz trên web cùng tên chương + tên quiz; không có thì chỉ theo tên quiz. Nhiều quiz → lọc theo số câu Essay. */
    private List<Long> findQuizzes(MoodleQuiz mq, Map<Long, Quiz> quizById, Map<Long, List<WebEssay>> webByQuiz) {
        String quizName = norm(mq.quizName());
        String sectionName = norm(mq.sectionName());
        List<Long> byBoth = new ArrayList<>();
        List<Long> byName = new ArrayList<>();
        for (Quiz quiz : quizById.values()) {
            if (!norm(quiz.getTitle()).equals(quizName)) {
                continue;
            }
            byName.add(quiz.getId());
            if (!sectionName.isEmpty() && norm(quiz.getSection().getTitle()).equals(sectionName)) {
                byBoth.add(quiz.getId());
            }
        }
        List<Long> pool = !byBoth.isEmpty() ? byBoth : byName;
        if (pool.size() > 1) {
            List<Long> sameCount = pool.stream()
                    .filter(id -> webByQuiz.getOrDefault(id, List.of()).size() == mq.essays().size()).toList();
            if (sameCount.size() == 1) {
                return sameCount;
            }
        }
        return pool;
    }

    /**
     * Đề bài Moodle và đề trên web có "nói về cùng 1 câu" không. Đề trên web hay đã được sửa sau khi nhập (bỏ dòng
     * hướng dẫn, gộp thêm đoạn văn, hoặc để trống vì nội dung nằm ở đoạn văn chung) nên không đòi giống hệt: chấp
     * nhận khi đề quá ngắn để so, đề web trống, đề này chứa đề kia, hoặc ≥60% từ của đề ngắn hơn có trong đề dài hơn.
     */
    static boolean stemAgrees(String moodle, String web) {
        if (moodle.length() < MIN_STEM_CHECK || web.isEmpty() || web.contains(moodle)
                || (web.length() >= MIN_STEM_CHECK && moodle.contains(web))) {
            return true;
        }
        String shorter = moodle.length() <= web.length() ? moodle : web;
        String longer = shorter == moodle ? web : moodle;
        Set<String> longWords = new HashSet<>(List.of(longer.split("[^\\p{L}\\p{N}]+")));
        int total = 0;
        int hit = 0;
        for (String w : shorter.split("[^\\p{L}\\p{N}]+")) {
            if (w.length() > 2) {
                total++;
                if (longWords.contains(w)) {
                    hit++;
                }
            }
        }
        return total > 0 && hit * 10 >= total * 6;
    }

    private Item item(MoodleQuiz mq, MoodleEssay e, Long questionId, String quizTitle, String status, String note) {
        return new Item(mq.sectionName(), mq.quizName(), e.name(), questionId, quizTitle, status, note,
                preview(toHtml(e)));
    }

    private Result summarize(String planId, boolean applied, int moodleEssays, int withTemplate, List<Item> items) {
        int update = 0;
        int same = 0;
        int unsure = 0;
        int none = 0;
        for (Item i : items) {
            switch (i.status()) {
                case UPDATE -> update++;
                case SAME -> same++;
                case UNSURE -> unsure++;
                default -> none++;
            }
        }
        return new Result(planId, applied, moodleEssays, withTemplate, update, same, unsure, none, List.copyOf(items));
    }

    /** Khung Moodle → HTML: dạng HTML giữ nguyên (bỏ ảnh @@PLUGINFILE@@ không tải được); dạng chữ thường → <p>. */
    static String toHtml(MoodleEssay e) {
        String t = e.template();
        if (t == null) {
            return "";
        }
        if (e.templateFormat() == 1) {
            return PLUGIN_IMG.matcher(t).replaceAll("").trim();
        }
        StringBuilder sb = new StringBuilder();
        for (String line : t.replace("\r\n", "\n").split("\n", -1)) {
            sb.append("<p>").append(escape(line)).append("</p>");
        }
        return sb.toString();
    }

    private String currentTemplate(Question q) {
        JsonNode t = settingsOf(q).get("responseTemplate");
        return t == null || t.isNull() ? null : t.asString();
    }

    private ObjectNode settingsOf(Question q) {
        String raw = q.getSettings();
        if (raw != null && !raw.isBlank()) {
            JsonNode n = json.readTree(raw);
            if (n instanceof ObjectNode o) {
                return o;
            }
        }
        return json.createObjectNode();
    }

    private void requireManage(UUID actorId, Long courseId) {
        Course course = courseRepository.findById(courseId)
                .orElseThrow(() -> ApiException.notFound("Không tìm thấy khóa học"));
        Long ctx = course.getContext() != null ? course.getContext().getId()
                : contextService.requireSystemContext().getId();
        permissionService.requireCapability(actorId, "course:manage", ctx);
    }

    private void evictExpired() {
        Instant now = Instant.now();
        plans.values().removeIf(p -> p.expires().isBefore(now));
    }

    private static String preview(String html) {
        String t = plain(html);
        return t.length() > 160 ? t.substring(0, 160) + "…" : t;
    }

    /** Chữ thuần để so đề bài: bỏ thẻ, giải mã ký tự đặc biệt, gộp khoảng trắng, chữ thường. */
    static String norm(String s) {
        return plain(s).toLowerCase();
    }

    /** Bỏ thẻ HTML, giải mã ký tự đặc biệt, gộp khoảng trắng (giữ hoa/thường — dùng cho phần xem trước). */
    static String plain(String s) {
        if (s == null) {
            return "";
        }
        String t = TAG.matcher(s).replaceAll(" ")
                .replace("&nbsp;", " ").replace("&lt;", "<").replace("&gt;", ">").replace("&quot;", "\"")
                .replace("&#39;", "'").replace("&apos;", "'");
        Matcher m = NUM_ENTITY.matcher(t);
        StringBuilder sb = new StringBuilder();
        while (m.find()) {
            int cp;
            try {
                cp = Integer.parseInt(m.group(2), m.group(1).isEmpty() ? 10 : 16);
            } catch (NumberFormatException ex) {
                cp = ' ';
            }
            if (!Character.isValidCodePoint(cp)) {
                cp = ' ';
            }
            m.appendReplacement(sb, Matcher.quoteReplacement(new String(Character.toChars(cp))));
        }
        m.appendTail(sb);
        t = sb.toString().replace("&amp;", "&").replace(' ', ' ').replace('⠀', ' ');
        t = Normalizer.normalize(t, Normalizer.Form.NFC);
        return t.replaceAll("\\s+", " ").trim();
    }

    private static String escape(String s) {
        return s.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;");
    }
}
