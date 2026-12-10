"use client";

import { useMemo, useRef } from "react";
import { HtmlWithBlanks } from "@/components/HtmlWithBlanks";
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
  const embeddedQuestion = useMemo(
    () =>
      questions.find(
        (q) =>
          q.type === "DRAG_DROP_TEXT" &&
          page.passageId != null &&
          q.passageId === page.passageId &&
          /\[\[\d+\]\]/.test(page.passageContent ?? ""),
      ) ?? null,
    [questions, page.passageId, page.passageContent],
  );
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
                html={page.passageContent ?? ""}
                markerPattern={/\[\[(\d+)\]\]/g}
                className="prose prose-sm dark:prose-invert max-w-none"
                renderBlank={(targetLabel) => {
                  const selectedItemId =
                    Object.keys(embeddedPlacements).find(
                      (id) => embeddedPlacements[id] === targetLabel,
                    ) ?? "";
                  return (
                    <select
                      value={selectedItemId}
                      disabled={!!review}
                      onChange={(e) => handleSelectHeading(targetLabel, e.target.value)}
                      className="input mx-1 inline-block w-auto align-middle text-sm"
                    >
                      <option value="">— Chọn tiêu đề —</option>
                      {embeddedQuestion.dragItems.map((item) => (
                        <option key={item.id} value={String(item.id)}>
                          {item.content}
                        </option>
                      ))}
                    </select>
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
