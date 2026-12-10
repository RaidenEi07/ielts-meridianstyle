"use client";

import Link from "next/link";
import {
  Bell,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Flag,
  NotebookPen,
  Wifi,
} from "lucide-react";
import { Logo } from "@/components/Logo";

/** Một Part/bước trong dải điều hướng dưới cùng. */
export interface ChromeStep {
  key: string;
  /** Nhãn ngắn trên tab ("Part 1", "Task 1"). */
  label: string;
  /** Tên đầy đủ (tooltip khi rê chuột). */
  title?: string;
}

/** Một ô số câu trong dải số của Part đang mở. */
export interface ChromeSlot {
  key: string;
  /** Số thứ tự đề thi thật hiển thị trên ô. */
  number: number;
  answered: boolean;
  flagged: boolean;
  current: boolean;
}

/**
 * Khung "chrome" của phòng thi — thanh trên (logo, tên đề, đồng hồ, ghi chú),
 * dải Part + hướng dẫn, và thanh điều hướng dưới cùng (tab Part, dải số câu,
 * nút Nộp bài) + cặp nút Trước/Sau nổi góc phải.
 *
 * Nền sáng trắng–đen vuông góc theo đúng phòng thi IELTS trên máy thật và theo
 * mẫu khách yêu cầu (YouPass) — khác hẳn thanh tối cũ. Thuần trình bày: mọi
 * dữ liệu và hành vi truyền từ ngoài vào, không tự giữ state nào.
 */
export function ExamChrome({
  title,
  timerText,
  timerWarning,
  reviewScore,
  notesCount,
  notesOpen,
  onToggleNotes,
  wifiOk = true,
  violations = 0,
  partLabel,
  partInstruction,
  steps,
  activeStepIndex,
  onSelectStep,
  slots,
  onSelectSlot,
  answeredCount,
  totalCount,
  onPrev,
  onNext,
  onSubmit,
  exitHref,
  exitLabel,
  rightInset = 0,
  audioBar,
  children,
}: {
  title: string;
  /** Chuỗi đồng hồ (vd "20:00"); null = không hiện (đang xem lại). */
  timerText: string | null;
  timerWarning?: boolean;
  /** Khi đang xem lại: chuỗi điểm hiện thay cho đồng hồ, vd "32/40 điểm · Band 7.0". */
  reviewScore?: string | null;
  notesCount: number;
  notesOpen: boolean;
  onToggleNotes: () => void;
  wifiOk?: boolean;
  violations?: number;
  partLabel: string;
  partInstruction?: string | null;
  steps: ChromeStep[];
  activeStepIndex: number;
  onSelectStep: (index: number) => void;
  slots: ChromeSlot[];
  onSelectSlot: (key: string) => void;
  answeredCount: number;
  totalCount: number;
  onPrev: () => void;
  onNext: () => void;
  /** Nộp bài — bỏ trống khi đang xem lại (hiện nút thoát thay thế). */
  onSubmit?: () => void;
  /** Khi đang xem lại: đường dẫn + nhãn nút thoát (vd "Về khóa học"). */
  exitHref?: string;
  exitLabel?: string;
  /** Khoảng chừa bên phải cho panel ghi chú đang mở (px) — để thanh dưới và
   * cặp nút nổi không bị panel che. */
  rightInset?: number;
  /** Thẻ <audio> dùng chung (Listening) — mount xuyên suốt, hiện giữa header và
   * dải Part; để trống nếu bài không có audio. */
  audioBar?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div className="flex h-screen flex-col overflow-hidden bg-bg">
      {/* Thanh trên — sáng, viền dưới mảnh, theo mẫu phòng thi thật/YouPass. */}
      <header
        data-testid="exam-chrome-header"
        className="sticky top-0 z-20 flex items-center justify-between gap-4 border-b border-border bg-surface px-5 py-2.5"
      >
        <div className="flex min-w-0 items-center gap-4">
          <Logo className="shrink-0" />
          <span className="truncate text-sm font-semibold text-text" title={title}>
            {title}
          </span>
        </div>
        <div className="flex shrink-0 items-center gap-3">
          {reviewScore ? (
            <span className="flex items-center gap-1.5 border border-border px-3 py-1 text-sm font-semibold text-text">
              <CheckCircle2 className="h-4 w-4" /> {reviewScore}
            </span>
          ) : (
            timerText !== null && (
              <span
                data-testid="exam-timer"
                className={`flex items-center gap-1.5 px-1 font-mono text-lg font-semibold tabular-nums ${
                  timerWarning ? "text-red" : "text-text"
                }`}
                style={{ fontFamily: "var(--font-mono)" }}
              >
                {timerText}
              </span>
            )
          )}
          <button
            type="button"
            onClick={onToggleNotes}
            title="Ghi chú"
            aria-label="Ghi chú"
            aria-pressed={notesOpen}
            className={`relative flex items-center gap-1 px-2 py-1 text-xs font-semibold transition-colors ${
              notesOpen ? "bg-soft text-text" : "text-muted hover:text-text"
            }`}
          >
            <NotebookPen className="h-4 w-4" />
            {notesCount > 0 && (
              <span className="grid h-4 min-w-4 place-items-center bg-text px-1 text-[9px] font-bold text-bg">
                {notesCount}
              </span>
            )}
          </button>
          <Wifi className={`h-4 w-4 ${wifiOk ? "text-muted" : "text-red"}`} aria-hidden />
          <span className="relative flex items-center">
            <Bell className="h-4 w-4 text-muted" aria-hidden />
            {violations > 0 && (
              <span className="absolute -right-1.5 -top-1.5 grid h-3.5 min-w-3.5 place-items-center bg-red-fill px-0.5 text-[9px] font-bold text-white">
                {violations}
              </span>
            )}
          </span>
        </div>
      </header>

      {audioBar}

      {/* Dải Part + hướng dẫn — nền xám nhạt, chữ đen, canh trái như đề thật. */}
      <div
        data-testid="exam-part-band"
        className="border-b border-border px-5 py-2"
        style={{ background: "var(--soft)" }}
      >
        <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
          <span className="text-sm font-bold text-text">{partLabel}</span>
          {partInstruction && <span className="text-sm text-muted">{partInstruction}</span>}
        </div>
      </div>

      {/* Nội dung chính (3 bố cục: Đọc/Nghe/Viết) chèn vào đây — vùng cao cố
          định còn lại, cuộn nằm bên trong từng cột. pb chừa chỗ cho thanh nav
          cố định bên dưới khỏi che nội dung cuối. */}
      <div className="min-h-0 flex-1 pb-16">{children}</div>

      {/* Thanh điều hướng dưới cùng. */}
      <nav
        data-testid="exam-bottom-nav"
        className="fixed bottom-0 left-0 z-20 border-t border-border bg-surface px-4 py-2"
        style={{ right: rightInset }}
      >
        <div className="flex w-full items-center gap-3">
          <span className="shrink-0 text-xs text-muted tabular-nums">
            {answeredCount}/{totalCount} câu
          </span>
          {/* Nhóm tab Part co được + cuộn ngang nếu quá nhiều Part, để không bao giờ đẩy nút Nộp bài
              ra ngoài màn hình (lỗi thật gặp trên web chính ở cửa sổ ~990px). */}
          <div
            data-testid="exam-part-tabs"
            className="flex min-w-0 max-w-[45%] shrink items-center gap-1 overflow-x-auto"
          >
            {steps.map((step, idx) => (
              <button
                key={step.key}
                type="button"
                data-testid={`exam-part-tab-${idx}`}
                title={step.title ?? step.label}
                onClick={() => onSelectStep(idx)}
                className={`shrink-0 border px-3 py-1 text-xs font-semibold transition-colors ${
                  idx === activeStepIndex
                    ? "border-text bg-text text-bg"
                    : "border-border bg-surface text-muted hover:text-text"
                }`}
              >
                {step.label}
              </button>
            ))}
          </div>
          {/* Dải số câu của Part đang mở — cuộn ngang; chừa chỗ trên cho lá cờ
              đánh dấu nổi lên (h-11 cố định + -mt-4 triệt tiêu phần cao thêm,
              không để khối tự co theo việc có cờ hay không). */}
          <div className="-mt-4 flex h-11 min-w-0 flex-1 items-end gap-1.5 overflow-x-auto px-1 pb-1">
            {slots.map((slot) => (
              <div key={slot.key} className="relative flex shrink-0 flex-col items-center">
                {slot.flagged && (
                  <Flag
                    className="absolute -top-3 h-3 w-3 text-text"
                    fill="currentColor"
                    aria-hidden="true"
                  />
                )}
                <button
                  type="button"
                  onClick={() => onSelectSlot(slot.key)}
                  title={`Câu ${slot.number}${slot.flagged ? " (đã đánh dấu)" : ""}`}
                  className={`grid h-7 w-7 shrink-0 place-items-center border text-xs font-semibold tabular-nums transition-colors ${
                    slot.current ? "outline outline-2 outline-offset-1 outline-text" : ""
                  } ${
                    slot.flagged
                      ? "border-text bg-soft text-text"
                      : slot.answered
                        ? "border-text bg-text text-bg"
                        : "border-border text-muted hover:text-text"
                  }`}
                >
                  {slot.number}
                </button>
              </div>
            ))}
          </div>
          {onSubmit ? (
            <button
              type="button"
              onClick={onSubmit}
              className="flex h-8 shrink-0 items-center gap-1.5 border border-text bg-text px-4 text-xs font-semibold text-bg hover:opacity-90"
            >
              <CheckCircle2 className="h-3.5 w-3.5" /> Nộp bài
            </button>
          ) : (
            exitHref && (
              <Link
                href={exitHref}
                className="flex h-8 shrink-0 items-center gap-1.5 border border-text bg-text px-4 text-xs font-semibold text-bg hover:opacity-90"
              >
                {exitLabel ?? "Thoát"}
              </Link>
            )
          )}
        </div>
      </nav>

      {/* Cặp nút Trước/Sau nổi góc dưới phải. */}
      <div
        data-testid="exam-prevnext"
        className="fixed bottom-24 z-30 flex items-center gap-2"
        style={{ right: rightInset + 20 }}
      >
        <button
          type="button"
          onClick={onPrev}
          title="Câu trước"
          aria-label="Câu trước"
          className="grid h-11 w-11 place-items-center border border-border bg-surface shadow-sm hover:bg-soft"
        >
          <ChevronLeft className="h-5 w-5" />
        </button>
        <button
          type="button"
          onClick={onNext}
          title="Câu tiếp theo"
          aria-label="Câu tiếp theo"
          className="grid h-11 w-11 place-items-center border border-border bg-surface shadow-sm hover:bg-soft"
        >
          <ChevronRight className="h-5 w-5" />
        </button>
      </div>
    </div>
  );
}
