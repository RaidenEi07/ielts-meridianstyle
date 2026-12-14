"use client";

import { useMemo, useRef } from "react";
import { HtmlWithBlanks } from "@/components/HtmlWithBlanks";
import { headingParagraphMap, injectHeadingMarkers } from "@/lib/matchingHeading";
import type { ExamPage, GradedItem, PlayerQuestion } from "@/lib/types";
import { useImperativeHtml } from "./examDom";
import { cardLabel, isFocusedQuestion } from "./grouping";
import { EmbeddedMatchingInfoCard } from "./QuestionCards";
import { QuestionList } from "./QuestionList";
import { ResizableSplit } from "./ResizableSplit";
import { NoteComposer, SelectionMenu, useSelectionCapture } from "./Selection";

/* eslint-disable @typescript-eslint/no-explicit-any */

/**
 * Phần Đọc — chia đôi co giãn: bài đọc bên trái, câu hỏi bên phải (đúng bố cục
 * phòng thi IELTS trên máy thật / YouPass). Hỗ trợ bôi đen highlight/ghi chú ở
 * cả hai cột, và dạng Matching Headings nhúng ô chọn ngay trong đoạn văn.
 */
function findEmbeddedHeadingQuestion(
  questions: PlayerQuestion[],
  passageId: number | null,
  passageContent: string | null,
): { question: PlayerQuestion; html: string } | null {
  const html = passageContent ?? "";
  const direct = questions.find(
    (q) =>
      q.type === "DRAG_DROP_TEXT" && passageId != null && q.passageId === passageId && /\[\[\d+\]\]/.test(html),
  );
  if (direct) return { question: direct, html };
  for (const q of questions) {
    if (q.type !== "DRAG_DROP_TEXT") continue;
    const map = headingParagraphMap((q.settings as { template?: string } | null)?.template);
    if (!map) continue;
    const injected = injectHeadingMarkers(html, map);
    if (injected) return { question: q, html: injected };
  }
  return null;
}

export function ReadingLayout({
  page,
  questions,
  order,
  answers,
  flagged,
  focusedId,
  onAnswer,
  onFlag,
  onCaptureNote,
  review,
}: {
  page: ExamPage;
  questions: PlayerQuestion[];
  order: Map<string, number>;
  answers: Record<number, any>;
  flagged: Set<number>;
  focusedId: string | null;
  onAnswer: (q: PlayerQuestion, r: any) => void;
  onFlag: (id: number) => void;
  onCaptureNote: (text: string, markId: string, stepKey: string, quote: string) => void;
  review?: Map<number, GradedItem>;
}) {
  const passageRef = useRef<HTMLDivElement>(null);
  const questionsRef = useRef<HTMLDivElement>(null);
  const stepKey = `page-${page.id}`;

  const passageSel = useSelectionCapture(passageRef, (text, quote, markId) =>
    onCaptureNote(text, markId, stepKey, quote),
  );
  const questionsSel = useSelectionCapture(questionsRef, (text, quote, markId) =>
    onCaptureNote(text, markId, stepKey, quote),
  );
  const passageContentRef = useImperativeHtml(page.passageContent ?? "");

  const passageChoice = passageSel.stage.kind === "choice" ? passageSel.stage : null;
  const passageCompose = passageSel.stage.kind === "compose" ? passageSel.stage : null;
  const questionsChoice = questionsSel.stage.kind === "choice" ? questionsSel.stage : null;
  const questionsCompose = questionsSel.stage.kind === "compose" ? questionsSel.stage : null;

  // Matching Headings nhúng: 1 câu DRAG_DROP_TEXT có marker [[n]] NẰM TRONG
  // passageContent (không phải settings.template) → mỗi marker là 1 dropdown
  // chọn tiêu đề ngay trong đoạn văn.
  // Hoặc (thường gặp hơn — toàn bộ dữ liệu hiện có) câu Matching Headings có template "Paragraph A [[5]] …":
  // tự chèn ô chọn ngay sau chữ cái đoạn A/B/C… trong bài đọc, giống màn thi thật.
  const embedded = useMemo(
    () => findEmbeddedHeadingQuestion(questions, page.passageId, page.passageContent),
    [questions, page.passageId, page.passageContent],
  );
  const embeddedQuestion = embedded?.question ?? null;
  const embeddedPlacements: Record<string, string> = embeddedQuestion
    ? (answers[embeddedQuestion.quizQuestionId]?.placements ?? {})
    : {};

  function handleSelectHeading(targetLabel: string, itemId: string) {
    if (!embeddedQuestion) return;
    const next = { ...embeddedPlacements };
    Object.keys(next).forEach((id) => {
      if (next[id] === targetLabel || id === itemId) delete next[id];
    });
    if (itemId) next[itemId] = targetLabel;
    onAnswer(embeddedQuestion, { placements: next });
  }

  return (
    <ResizableSplit
      testId="reading-split"
      initialLeftPct={52}
      left={
        <div className="relative">
          <div className="sticky top-0 z-10 flex items-center justify-end border-b border-border bg-surface/95 px-6 py-1.5 backdrop-blur">
            <span className="hidden text-xs text-muted sm:block">
              Bôi đen văn bản để highlight hoặc ghi chú
            </span>
          </div>
          <div
            ref={passageRef}
            onMouseUp={passageSel.handleMouseUp}
            className="select-text px-6 py-4 pb-20"
            style={{ fontFamily: "var(--font-serif)", fontSize: "15.5px", lineHeight: 1.85 }}
          >
            {embeddedQuestion ? (
              <HtmlWithBlanks
                html={embedded?.html ?? ""}
                markerPattern={/\[\[(\d+)\]\]/g}
                className="prose prose-sm dark:prose-invert max-w-none"
                renderBlank={(targetLabel) => {
                  const selectedItemId =
                    Object.keys(embeddedPlacements).find(
                      (id) => embeddedPlacements[id] === targetLabel,
                    ) ?? "";
                  const qid = embeddedQuestion.quizQuestionId;
                  const num = order.get(`${qid}:dd${targetLabel}`);
                  const subReview = review?.get(qid);
                  return (
                    <span
                      id={`blank-${qid}-dd${targetLabel}`}
                      data-testid={`heading-slot-${qid}-${targetLabel}`}
                      className="mx-1 inline-flex max-w-full items-center gap-1 align-middle"
                      style={{ fontFamily: "var(--font-sans)" }}
                    >
                      {num != null && (
                        <span className="inline-grid h-6 min-w-6 place-items-center border border-text px-1 text-xs font-semibold tabular-nums">
                          {num}
                        </span>
                      )}
                    <select
                      value={selectedItemId}
                      disabled={!!subReview}
                      onChange={(e) => handleSelectHeading(targetLabel, e.target.value)}
                      className="input inline-block w-auto max-w-[22rem] align-middle text-sm"
                    >
                      <option value="">— Chọn tiêu đề —</option>
                      {embeddedQuestion.dragItems.map((item) => (
                        <option key={item.id} value={String(item.id)}>
                          {item.content}
                        </option>
                      ))}
                    </select>
                    </span>
                  );
                }}
              />
            ) : (
              <div
                ref={passageContentRef}
                data-highlightable="true"
                className="prose prose-sm dark:prose-invert max-w-none"
              />
            )}
          </div>
          <SelectionMenu
            state={passageChoice}
            onHighlight={passageSel.applyHighlight}
            onNote={passageSel.openNoteCompose}
            onClose={passageSel.closeMenu}
          />
          <NoteComposer
            key={passageCompose?.sessionKey ?? "closed"}
            state={passageCompose}
            onSubmit={passageSel.submitNote}
            onCancel={passageSel.closeMenu}
          />
        </div>
      }
      right={
        <div
          ref={questionsRef}
          onMouseUp={questionsSel.handleMouseUp}
          className="relative select-text px-6 py-4 pb-20"
        >
          {embeddedQuestion && (
            <div className="mb-4">
              <EmbeddedMatchingInfoCard
                index={cardLabel(embeddedQuestion, order)}
                question={embeddedQuestion}
                flagged={flagged.has(embeddedQuestion.quizQuestionId)}
                focused={isFocusedQuestion(focusedId, embeddedQuestion.quizQuestionId)}
                onFlag={() => onFlag(embeddedQuestion.quizQuestionId)}
                review={review?.get(embeddedQuestion.quizQuestionId)}
              />
            </div>
          )}
          <QuestionList
            questions={questions.filter((q) => q !== embeddedQuestion)}
            order={order}
            answers={answers}
            flagged={flagged}
            focusedId={focusedId}
            onAnswer={onAnswer}
            onFlag={onFlag}
            review={review}
          />
          <SelectionMenu
            state={questionsChoice}
            onHighlight={questionsSel.applyHighlight}
            onNote={questionsSel.openNoteCompose}
            onClose={questionsSel.closeMenu}
          />
          <NoteComposer
            key={questionsCompose?.sessionKey ?? "closed"}
            state={questionsCompose}
            onSubmit={questionsSel.submitNote}
            onCancel={questionsSel.closeMenu}
          />
        </div>
      }
    />
  );
}
