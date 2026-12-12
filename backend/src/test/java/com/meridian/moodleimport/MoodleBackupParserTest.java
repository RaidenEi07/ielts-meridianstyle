package com.meridian.moodleimport;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.meridian.common.ApiException;
import com.meridian.moodleimport.MoodleBackupParser.MoodleEssay;
import com.meridian.moodleimport.MoodleBackupParser.MoodleQuiz;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.zip.GZIPOutputStream;
import java.util.zip.ZipEntry;
import java.util.zip.ZipOutputStream;
import org.junit.jupiter.api.Test;

class MoodleBackupParserTest {

    static final String QUESTIONS = """
            <?xml version="1.0" encoding="UTF-8"?>
            <question_categories>
              <question_category id="1"><name>Unit 1</name>
                <question_bank_entries>
                  <question_bank_entry id="100">
                    <question_version>
                      <question_versions id="1"><version>1</version><questions>
                        <question id="11"><name>hw</name><questiontext>&lt;p&gt;Write a complete essay.&lt;/p&gt;</questiontext>
                          <qtype>essay</qtype>
                          <plugin_qtype_essay_question><essay id="1"><responsetemplate></responsetemplate>
                            <responsetemplateformat>1</responsetemplateformat></essay></plugin_qtype_essay_question>
                        </question></questions></question_versions>
                      <question_versions id="2"><version>2</version><questions>
                        <question id="12"><name>hw</name><questiontext>&lt;p&gt;Write a complete essay.&lt;/p&gt;</questiontext>
                          <qtype>essayautograde</qtype>
                          <plugin_qtype_essayautograde_question><essayautograde id="2">
                            <responsetemplate>&lt;table&gt;&lt;tr&gt;&lt;td&gt;food: ...&lt;/td&gt;&lt;/tr&gt;&lt;/table&gt;</responsetemplate>
                            <responsetemplateformat>1</responsetemplateformat></essayautograde></plugin_qtype_essayautograde_question>
                        </question></questions></question_versions>
                    </question_version>
                  </question_bank_entry>
                  <question_bank_entry id="200">
                    <question_version><question_versions id="3"><version>1</version><questions>
                      <question id="21"><name>mc</name><questiontext>Pick</questiontext><qtype>multichoice</qtype></question>
                    </questions></question_versions></question_version>
                  </question_bank_entry>
                  <question_bank_entry id="300">
                    <question_version><question_versions id="4"><version>1</version><questions>
                      <question id="31"><name>plain</name><questiontext>Describe</questiontext><qtype>essay</qtype>
                        <plugin_qtype_essay_question><essay id="3"><responsetemplate>Line 1
            Line &lt;2&gt;</responsetemplate><responsetemplateformat>2</responsetemplateformat></essay></plugin_qtype_essay_question>
                      </question></questions></question_versions></question_version>
                  </question_bank_entry>
                </question_bank_entries>
              </question_category>
            </question_categories>
            """;

    static final String QUIZ = """
            <?xml version="1.0" encoding="UTF-8"?>
            <activity id="5" moduleid="50" modulename="quiz" contextid="9">
              <quiz id="5"><name>Homework</name>
                <question_instances>
                  <question_instance id="1"><slot>3</slot><page>2</page>
                    <question_reference id="1"><questionbankentryid>300</questionbankentryid><version>$@NULL@$</version></question_reference>
                  </question_instance>
                  <question_instance id="2"><slot>1</slot><page>1</page>
                    <question_reference id="2"><questionbankentryid>100</questionbankentryid><version>$@NULL@$</version></question_reference>
                  </question_instance>
                  <question_instance id="3"><slot>2</slot><page>1</page>
                    <question_reference id="3"><questionbankentryid>200</questionbankentryid><version>$@NULL@$</version></question_reference>
                  </question_instance>
                </question_instances>
              </quiz>
            </activity>
            """;

    static Map<String, byte[]> files() {
        Map<String, byte[]> f = new LinkedHashMap<>();
        f.put("questions.xml", QUESTIONS.strip().getBytes(StandardCharsets.UTF_8));
        f.put("activities/quiz_5/quiz.xml", QUIZ.strip().getBytes(StandardCharsets.UTF_8));
        f.put("activities/quiz_5/module.xml",
                "<module id=\"50\"><sectionid>7</sectionid></module>".getBytes(StandardCharsets.UTF_8));
        f.put("sections/section_7/section.xml",
                "<section id=\"7\"><number>1</number><name>UNIT 1_WRITING</name></section>".getBytes(StandardCharsets.UTF_8));
        return f;
    }

    @Test
    void readsEssaysInSlotOrderWithLatestVersionAndTemplates() {
        List<MoodleQuiz> quizzes = MoodleBackupParser.parse(files());

        assertThat(quizzes).singleElement().satisfies(q -> {
            assertThat(q.sectionName()).isEqualTo("UNIT 1_WRITING");
            assertThat(q.quizName()).isEqualTo("Homework");
            assertThat(q.essays()).extracting(MoodleEssay::questionId).containsExactly("12", "31");
            assertThat(q.essays().get(0).template()).isEqualTo("<table><tr><td>food: ...</td></tr></table>");
            assertThat(q.essays().get(1).templateFormat()).isEqualTo(2);
        });
    }

    @Test
    void plainTextTemplateBecomesEscapedParagraphs() {
        MoodleEssay e = MoodleBackupParser.parse(files()).get(0).essays().get(1);
        assertThat(EssayTemplateImportService.toHtml(e)).isEqualTo("<p>Line 1</p><p>Line &lt;2&gt;</p>");
    }

    @Test
    void rejectsDoctypeEntities() {
        Map<String, byte[]> f = files();
        f.put("questions.xml", "<?xml version=\"1.0\"?><!DOCTYPE x [<!ENTITY e SYSTEM \"file:///etc/passwd\">]><x>&e;</x>"
                .getBytes(StandardCharsets.UTF_8));
        assertThatThrownBy(() -> MoodleBackupParser.parse(f)).isInstanceOf(ApiException.class);
    }

    @Test
    void readerKeepsOnlyWantedFilesFromTgzIncludingLongNames() throws IOException {
        ByteArrayOutputStream tar = new ByteArrayOutputStream();
        tarEntry(tar, "./files/ab/abcdef", new byte[300_000]);
        tarLongName(tar, "activities/quiz_5/quiz.xml");
        tarEntry(tar, "ignored-short-name", QUIZ.getBytes(StandardCharsets.UTF_8));
        tarEntry(tar, "questions.xml", QUESTIONS.getBytes(StandardCharsets.UTF_8));
        tar.write(new byte[1024]);
        ByteArrayOutputStream gz = new ByteArrayOutputStream();
        try (GZIPOutputStream g = new GZIPOutputStream(gz)) {
            g.write(tar.toByteArray());
        }

        Map<String, byte[]> got = MbzReader.read(new ByteArrayInputStream(gz.toByteArray()), MoodleBackupParser::wanted);

        assertThat(got).containsOnlyKeys("activities/quiz_5/quiz.xml", "questions.xml");
        assertThat(new String(got.get("questions.xml"), StandardCharsets.UTF_8)).contains("question_categories");
    }

    @Test
    void readerHandlesZipBackups() throws IOException {
        ByteArrayOutputStream zip = new ByteArrayOutputStream();
        try (ZipOutputStream z = new ZipOutputStream(zip)) {
            z.putNextEntry(new ZipEntry("questions.xml"));
            z.write(QUESTIONS.getBytes(StandardCharsets.UTF_8));
            z.putNextEntry(new ZipEntry("files/aa/big"));
            z.write(new byte[5000]);
        }
        Map<String, byte[]> got = MbzReader.read(new ByteArrayInputStream(zip.toByteArray()), MoodleBackupParser::wanted);
        assertThat(got).containsOnlyKeys("questions.xml");
    }

    @Test
    void readerRejectsOtherFiles() {
        assertThatThrownBy(() -> MbzReader.read(new ByteArrayInputStream("hello".getBytes()), n -> true))
                .isInstanceOf(ApiException.class);
    }

    private static void tarLongName(ByteArrayOutputStream out, String name) throws IOException {
        byte[] data = (name + "\0").getBytes(StandardCharsets.UTF_8);
        writeHeader(out, "././@LongLink", data.length, 'L');
        out.write(data);
        out.write(new byte[(512 - data.length % 512) % 512]);
    }

    private static void tarEntry(ByteArrayOutputStream out, String name, byte[] data) throws IOException {
        writeHeader(out, name, data.length, '0');
        out.write(data);
        out.write(new byte[(512 - data.length % 512) % 512]);
    }

    private static void writeHeader(ByteArrayOutputStream out, String name, long size, char type) throws IOException {
        byte[] h = new byte[512];
        byte[] n = name.getBytes(StandardCharsets.UTF_8);
        System.arraycopy(n, 0, h, 0, Math.min(100, n.length));
        byte[] s = String.format("%011o", size).getBytes(StandardCharsets.US_ASCII);
        System.arraycopy(s, 0, h, 124, s.length);
        h[156] = (byte) type;
        System.arraycopy("ustar\0".getBytes(StandardCharsets.US_ASCII), 0, h, 257, 6);
        out.write(h);
    }
}
