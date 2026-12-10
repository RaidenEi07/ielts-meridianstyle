"use client";

import type { GradedItem, PlayerQuestion } from "@/lib/types";
import { cardLabel, groupByInstructionIntro, groupMcGrids, isFocusedQuestion } from "./grouping";
import { InstructionGroupCard, McGridCard, QuestionCard } from "./QuestionCards";

/* eslint-disable @typescript-eslint/no-explicit-any */

/**
 * Danh sách câu hỏi của 1 Part — chạy groupMcGrids() rồi groupByInstructionIntro()
 * để gộp bảng lưới và nhóm theo đoạn hướng dẫn, rồi render từng khối thành thẻ.
 * Dùng chung cho Đọc, Nghe và khối câu không-passage để ba nơi luôn nhất quán.
 */
export function QuestionList({
  questions,
  order,
  answers,
  flagged,
  focusedId,
  onAnswer,
  onFlag,
  review,
}: {
  questions: PlayerQuestion[];
  order: Map<string, number>;
  answers: Record<number, any>;
  flagged: Set<number>;
  focusedId: string | null;
  onAnswer: (q: PlayerQuestion, r: any) => void;
  onFlag: (id: number) => void;
  review?: Map<number, GradedItem>;
}) {
  return (
    <div className="space-y-4">
      {groupByInstructionIntro(groupMcGrids(questions, order)).map((item) => {
        if (!("kind" in item)) {
          return (
            <QuestionCard
              key={item.quizQuestionId}
              index={cardLabel(item, order)}
              question={item}
              answer={answers[item.quizQuestionId]}
              flagged={flagged.has(item.quizQuestionId)}
              order={order}
              focused={isFocusedQuestion(focusedId, item.quizQuestionId)}
              onChange={(r) => onAnswer(item, r)}
              onFlag={() => onFlag(item.quizQuestionId)}
              review={review?.get(item.quizQuestionId)}
            />
          );
        }
        if (item.kind === "mc-grid") {
          return (
            <McGridCard
              key={item.key}
              columns={item.columns}
              rows={item.rows}
              order={order}
              answers={answers}
              flagged={flagged}
              focusedId={focusedId}
              onAnswer={onAnswer}
              onFlag={onFlag}
              review={review}
            />
          );
        }
        return (
          <InstructionGroupCard
            key={item.key}
            intro={item.intro}
            items={item.items}
            order={order}
            answers={answers}
            flagged={flagged}
            focusedId={focusedId}
            onAnswer={onAnswer}
            onFlag={onFlag}
            review={review}
          />
        );
      })}
    </div>
  );
}
