package com.meridian.moodleimport;

import com.meridian.common.ApiException;
import java.io.ByteArrayInputStream;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.regex.Pattern;
import javax.xml.XMLConstants;
import javax.xml.parsers.DocumentBuilder;
import javax.xml.parsers.DocumentBuilderFactory;
import org.w3c.dom.Document;
import org.w3c.dom.Element;
import org.w3c.dom.Node;
import org.w3c.dom.NodeList;

/**
 * Lấy cấu trúc "chương → quiz → các câu Essay theo thứ tự" cùng khung trả lời (responsetemplate) của từng câu
 * từ các tệp XML trong bản sao lưu Moodle. Hỗ trợ Moodle 4.x (quiz trỏ tới question_bank_entry, lấy phiên bản
 * mới nhất) và Moodle 3.x (quiz trỏ thẳng questionid). Mọi qtype bắt đầu bằng "essay" (essay, essayautograde...)
 * đều tính là Essay.
 */
final class MoodleBackupParser {

    static final Pattern SECTION_XML = Pattern.compile("sections/section_\\d+/section\\.xml");
    static final Pattern QUIZ_XML = Pattern.compile("activities/quiz_\\d+/(quiz|module)\\.xml");
    static final String QUESTIONS_XML = "questions.xml";
    private static final String NULL = "$@NULL@$";

    /** Một câu Essay trong quiz Moodle. template = HTML khung trả lời (null nếu không đặt). */
    record MoodleEssay(String questionId, String name, String questionText, String template, int templateFormat) {
    }

    record MoodleQuiz(String sectionName, String quizName, List<MoodleEssay> essays) {
    }

    private MoodleBackupParser() {
    }

    static boolean wanted(String name) {
        return QUESTIONS_XML.equals(name) || SECTION_XML.matcher(name).matches() || QUIZ_XML.matcher(name).matches();
    }

    static List<MoodleQuiz> parse(Map<String, byte[]> files) {
        byte[] questionsXml = files.get(QUESTIONS_XML);
        if (questionsXml == null) {
            throw ApiException.badRequest("Tệp .mbz không có questions.xml — có thể không phải bản sao lưu khóa học");
        }
        Map<String, Element> questionById = new HashMap<>();
        Map<String, Element> latestByEntry = new HashMap<>();
        indexQuestions(dom(questionsXml), questionById, latestByEntry);

        Map<String, String> sectionNames = new HashMap<>();
        files.forEach((path, data) -> {
            if (SECTION_XML.matcher(path).matches()) {
                Element root = dom(data).getDocumentElement();
                sectionNames.put(root.getAttribute("id"), text(child(root, "name")));
            }
        });

        List<MoodleQuiz> quizzes = new ArrayList<>();
        for (Map.Entry<String, byte[]> f : files.entrySet()) {
            String path = f.getKey();
            if (!path.endsWith("/quiz.xml") || !QUIZ_XML.matcher(path).matches()) {
                continue;
            }
            byte[] moduleXml = files.get(path.substring(0, path.length() - "quiz.xml".length()) + "module.xml");
            String sectionId = moduleXml == null ? null : text(child(dom(moduleXml).getDocumentElement(), "sectionid"));
            Element quiz = first(dom(f.getValue()).getDocumentElement(), "quiz");
            if (quiz == null) {
                continue;
            }
            List<Element> slots = new ArrayList<>();
            NodeList instances = quiz.getElementsByTagName("question_instance");
            for (int i = 0; i < instances.getLength(); i++) {
                slots.add((Element) instances.item(i));
            }
            slots.sort(Comparator.comparingInt(e -> intOr(text(child(e, "slot")), 0)));
            List<MoodleEssay> essays = new ArrayList<>();
            for (Element slot : slots) {
                Element q = resolve(slot, questionById, latestByEntry);
                if (q == null || !text(child(q, "qtype")).startsWith("essay")) {
                    continue;
                }
                Element tpl = first(q, "responsetemplate");
                Element tplFormat = first(q, "responsetemplateformat");
                String template = tpl == null ? "" : text(tpl);
                essays.add(new MoodleEssay(q.getAttribute("id"), text(child(q, "name")),
                        text(child(q, "questiontext")), template.isBlank() ? null : template,
                        intOr(tplFormat == null ? null : text(tplFormat), 1)));
            }
            if (!essays.isEmpty()) {
                quizzes.add(new MoodleQuiz(sectionNames.getOrDefault(sectionId, ""), text(child(quiz, "name")),
                        essays));
            }
        }
        return quizzes;
    }

    private static void indexQuestions(Document doc, Map<String, Element> byId, Map<String, Element> latestByEntry) {
        NodeList qs = doc.getElementsByTagName("question");
        for (int i = 0; i < qs.getLength(); i++) {
            Element q = (Element) qs.item(i);
            byId.put(q.getAttribute("id"), q);
        }
        NodeList entries = doc.getElementsByTagName("question_bank_entry");
        for (int i = 0; i < entries.getLength(); i++) {
            Element entry = (Element) entries.item(i);
            NodeList versions = entry.getElementsByTagName("question_versions");
            Element best = null;
            int bestVersion = Integer.MIN_VALUE;
            for (int v = 0; v < versions.getLength(); v++) {
                Element ver = (Element) versions.item(v);
                int n = intOr(text(child(ver, "version")), 0);
                Element q = first(ver, "question");
                if (q != null && n >= bestVersion) {
                    bestVersion = n;
                    best = q;
                }
            }
            if (best != null) {
                latestByEntry.put(entry.getAttribute("id"), best);
            }
        }
    }

    private static Element resolve(Element slot, Map<String, Element> byId, Map<String, Element> latestByEntry) {
        Element entryId = first(slot, "questionbankentryid");
        if (entryId != null && !text(entryId).isEmpty()) {
            return latestByEntry.get(text(entryId));
        }
        String qid = text(child(slot, "questionid"));
        return qid.isEmpty() ? null : byId.get(qid);
    }

    static Document dom(byte[] xml) {
        try {
            DocumentBuilderFactory f = DocumentBuilderFactory.newInstance();
            f.setFeature(XMLConstants.FEATURE_SECURE_PROCESSING, true);
            f.setFeature("http://apache.org/xml/features/disallow-doctype-decl", true);
            f.setFeature("http://xml.org/sax/features/external-general-entities", false);
            f.setFeature("http://xml.org/sax/features/external-parameter-entities", false);
            f.setXIncludeAware(false);
            f.setExpandEntityReferences(false);
            DocumentBuilder b = f.newDocumentBuilder();
            return b.parse(new ByteArrayInputStream(xml));
        } catch (Exception e) {
            throw ApiException.badRequest("Tệp XML trong .mbz bị lỗi: " + e.getMessage());
        }
    }

    /** Phần tử con TRỰC TIẾP đầu tiên có tên đó (không lặn sâu — tránh nhặt nhầm của câu hỏi con). */
    private static Element child(Element parent, String tag) {
        if (parent == null) {
            return null;
        }
        for (Node n = parent.getFirstChild(); n != null; n = n.getNextSibling()) {
            if (n instanceof Element e && tag.equals(e.getTagName())) {
                return e;
            }
        }
        return null;
    }

    private static Element first(Element parent, String tag) {
        NodeList l = parent.getElementsByTagName(tag);
        return l.getLength() == 0 ? null : (Element) l.item(0);
    }

    private static String text(Element e) {
        if (e == null) {
            return "";
        }
        String t = e.getTextContent();
        return t == null || NULL.equals(t.trim()) ? "" : t.trim();
    }

    private static int intOr(String s, int dflt) {
        try {
            return s == null || s.isBlank() ? dflt : Integer.parseInt(s.trim());
        } catch (NumberFormatException e) {
            return dflt;
        }
    }
}
