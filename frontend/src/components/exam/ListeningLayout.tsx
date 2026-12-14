"use client";

import { Headphones, Hourglass, Play } from "lucide-react";
import { useRef } from "react";
import type { ExamPage, GradedItem, PlayerQuestion } from "@/lib/types";
import { QuestionList } from "./QuestionList";
import { NoteComposer, SelectionMenu, useSelectionCapture } from "./Selection";

/* eslint-disable @typescript-eslint/no-explicit-any */

function fmt(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${s.toString().padStart(2, "0")}`;
}

/**
 * Phần Nghe — một cột giữa (không chia đôi), đúng bố cục phòng thi IELTS trên
 * máy thật / YouPass. Audio dùng chung toàn quiz (thẻ <audio> ở trang cha);
 * component này chỉ hiện cổng Phát (một lần, không tạm dừng/tua) và banner
 * chuyển đáp án khi hết giờ nghe.
 */
export function ListeningLayout({
  page,
  questions,
  order,
  answers,
  flagged,
  focusedId,
  onAnswer,
  onFlag,
  onCaptureNote,
  started,
  ended,
  transferLeft,
  onStart,
  freeControl = false,
  missingAudio = false,
  resumeFrom = 0,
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
  started: boolean;
  ended: boolean;
  transferLeft: number | null;
  onStart: () => void;
  /** Quiz bật thanh điều khiển audio — được tự dừng/tua, đổi lời nhắc ở cổng Phát cho đúng. */
  freeControl?: boolean;
  /** Cả đề chưa gắn file audio nào — không hiện cổng Phát (bấm không phát được gì, chặn luôn cả bài), báo rõ thay vào đó. */
  missingAudio?: boolean;
  /** Giây đã nghe tới trước khi tải lại trang (thi thật) — cổng đổi thành "Nghe tiếp" từ chỗ đó. */
  resumeFrom?: number;
  review?: Map<number, GradedItem>;
}) {
  const questionsRef = useRef<HTMLDivElement>(null);
  const stepKey = `page-${page.id}`;
  const sel = useSelectionCapture(questionsRef, (text, quote, markId) =>
    onCaptureNote(text, markId, stepKey, quote),
  );
  const choice = sel.stage.kind === "choice" ? sel.stage : null;
  const compose = sel.stage.kind === "compose" ? sel.stage : null;

  return (
    <div data-testid="ListeningLayout" className="relative flex h-full flex-col">
      {/* Cổng chặn trước khi nghe — không thao tác được câu hỏi tới khi bấm Phát
          (thỏa chính sách autoplay cần cử chỉ người dùng). Sau khi bấm, audio
          chạy liên tục, không còn thanh tua/tạm dừng (đúng phòng thi thật).
          Nằm NGOÀI vùng cuộn: trước đây đặt bên trong, trang tự cuộn tới câu 1
          kéo lớp phủ trôi lên theo, để lộ nửa dưới câu hỏi (lỗi thật trên web chính). */}
      {!started && (
        <div
          data-testid="listening-gate"
          className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-4 bg-bg/95 px-6 text-center"
        >
          <div className="grid h-16 w-16 place-items-center bg-soft">
            <Headphones className="h-8 w-8 text-muted" />
          </div>
          <p className="max-w-sm text-sm text-muted">
            {resumeFrom > 3
              ? `Bạn đã nghe tới ${Math.floor(resumeFrom / 60)}:${String(Math.floor(resumeFrom % 60)).padStart(2, "0")}. Audio sẽ phát tiếp từ chỗ đó — không nghe lại được phần đã qua.`
              : freeControl
              ? "Bạn sẽ nghe 1 đoạn audio trong phần này. Có thể dùng thanh điều khiển phía trên để tạm dừng hoặc tua audio."
              : "Bạn sẽ nghe 1 đoạn audio trong bài thi này. Bạn sẽ không được phép tạm dừng hoặc tua lại audio trong lúc trả lời câu hỏi."}
          </p>
          <p className="text-sm text-muted">Để tiếp tục, bấm {resumeFrom > 3 ? "Nghe tiếp" : "Phát"}.</p>
          <button
            type="button"
            onClick={onStart}
            data-testid="listening-start"
            className="flex items-center gap-2 border border-text bg-text px-5 py-2.5 text-sm font-semibold text-bg"
          >
            <Play className="h-4 w-4" /> {resumeFrom > 3 ? "Nghe tiếp" : "Phát"}
          </button>
        </div>
      )}

      {missingAudio && (
        <div
          data-testid="listening-missing-audio"
          className="shrink-0 border-b border-border bg-accent-soft px-6 py-2 text-center text-sm text-accent"
        >
          Bài nghe này chưa có file audio. Hãy báo giáo viên — bạn vẫn xem và trả lời được câu hỏi.
        </div>
      )}
      <div id={`q-page-${page.id}`} className="min-h-0 flex-1 overflow-y-auto">
        <div
          ref={questionsRef}
          onMouseUp={sel.handleMouseUp}
          className="relative mx-auto max-w-3xl select-text px-6 py-6 pb-20"
        >
          {ended && transferLeft !== null && transferLeft > 0 && (
            <div className="mb-5 flex items-start gap-2 bg-accent-soft px-4 py-3 text-sm text-accent">
              <Hourglass className="mt-0.5 h-4 w-4 shrink-0" />
              <span>
                Đã hết giờ nghe. Bạn có <strong>{fmt(transferLeft)}</strong> để chuyển đáp án sang
                phiếu trả lời trước khi phần thi tiếp theo bắt đầu.
              </span>
            </div>
          )}

          <QuestionList
            questions={questions}
            order={order}
            answers={answers}
            flagged={flagged}
            focusedId={focusedId}
            onAnswer={onAnswer}
            onFlag={onFlag}
            review={review}
          />
          <SelectionMenu
            state={choice}
            onHighlight={sel.applyHighlight}
            onNote={sel.openNoteCompose}
            onClose={sel.closeMenu}
          />
          <NoteComposer
            key={compose?.sessionKey ?? "closed"}
            state={compose}
            onSubmit={sel.submitNote}
            onCancel={sel.closeMenu}
          />
        </div>
      </div>
    </div>
  );
}
