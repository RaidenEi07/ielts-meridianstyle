"use client";

import Link from "next/link";
import { CheckCircle2, Clock, Lock } from "lucide-react";
import { useEffect, useState } from "react";
import { quizApi } from "@/lib/api";
import type { MyAttemptSummary, QuizSummary } from "@/lib/types";

/** Tình trạng làm bài của học viên với 1 đề: lượt gần nhất + đã dùng bao nhiêu lượt. */
export interface QuizAttemptInfo {
  /** Lượt bắt đầu gần nhất (có thể đang làm dở). */
  latest: MyAttemptSummary;
  /** Lượt đã NỘP gần nhất — dùng để hiện điểm, kể cả khi đang làm dở 1 lượt mới. */
  lastFinished: MyAttemptSummary | null;
  /** Số lượt đã dùng, tính cả lượt đang làm dở — khớp cách backend đếm khi chặn "hết lượt". */
  used: number;
}

/** Gom lịch sử làm bài (/api/attempts/me) theo từng đề. */
export function groupAttemptsByQuiz(
  list: MyAttemptSummary[],
): Map<number, QuizAttemptInfo> {
  const byQuiz = new Map<number, MyAttemptSummary[]>();
  for (const a of list) {
    if (a.quizId == null) continue;
    const arr = byQuiz.get(a.quizId) ?? [];
    arr.push(a);
    byQuiz.set(a.quizId, arr);
  }
  const out = new Map<number, QuizAttemptInfo>();
  for (const [quizId, arr] of byQuiz) {
    arr.sort(
      (x, y) =>
        new Date(y.startedAt).getTime() - new Date(x.startedAt).getTime(),
    );
    out.set(quizId, {
      latest: arr[0],
      lastFinished: arr.find((a) => a.status !== "IN_PROGRESS") ?? null,
      used: arr.length,
    });
  }
  return out;
}

/** Tải lịch sử làm bài của chính người đang đăng nhập; null khi chưa tải xong / không có token. */
export function useMyQuizAttempts(
  token: string | null,
  enabled: boolean,
): Map<number, QuizAttemptInfo> | null {
  const [map, setMap] = useState<Map<number, QuizAttemptInfo> | null>(null);
  useEffect(() => {
    if (!token || !enabled) return;
    let alive = true;
    quizApi
      .myAttempts(token)
      .then((list) => {
        if (alive) setMap(groupAttemptsByQuiz(list));
      })
      .catch(() => {
        if (alive) setMap(new Map());
      });
    return () => {
      alive = false;
    };
  }, [token, enabled]);
  return map;
}

function fmtClock(secs: number): string {
  const h = Math.floor(secs / 3600);
  const m = Math.floor((secs % 3600) / 60);
  const s = secs % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
}

/**
 * Thời gian làm bài = nộp − bắt đầu. Lượt bỏ dở được hệ thống tự nộp khi học viên quay lại (có khi vài
 * ngày sau) nên khoảng cách thật vô nghĩa: đề có giới hạn giờ thì hiện đúng giới hạn + "(hết giờ)";
 * đề không giới hạn mà quá 6 tiếng thì không hiện.
 */
function fmtDuration(startIso: string, endIso: string | null, limitSecs: number | null): string | null {
  if (!endIso) return null;
  const secs = Math.max(0, Math.round((new Date(endIso).getTime() - new Date(startIso).getTime()) / 1000));
  if (limitSecs && secs > limitSecs + 60) return `${fmtClock(limitSecs)} (hết giờ)`;
  if (!limitSecs && secs > 6 * 3600) return null;
  return fmtClock(secs);
}

/** "14/12/2026 09:05" — ngày trước giờ sau, dễ đọc hơn mặc định "09:05 14/12/26" của vi-VN. */
function fmtWhen(iso: string): string {
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function fmtScore(n: number | null): string {
  if (n == null) return "—";
  return Number.isInteger(n) ? String(n) : String(Math.round(n * 100) / 100);
}

export type QuizActionKind = "start" | "resume" | "retake" | "exhausted" | "locked";

/** Nút nên hiện cho đề này: làm lần đầu, làm tiếp lượt dở, làm lại, hay đã hết lượt (xám). */
export function quizAction(
  quiz: Pick<QuizSummary, "maxAttempts" | "locked">,
  info: QuizAttemptInfo | undefined,
): {
  kind: QuizActionKind;
  label: string;
  /** Còn bao nhiêu lượt sau lượt sắp làm — chỉ có khi đề giới hạn số lượt. */
  remaining: number | null;
} {
  const limited = quiz.maxAttempts > 0;
  // Lượt đang làm dở vẫn được làm tiếp kể cả khi bài vừa bị khóa (server cũng cho) — xét trước điều kiện khóa.
  if (info?.latest.status === "IN_PROGRESS") {
    return {
      kind: "resume",
      label: "Làm tiếp →",
      remaining: limited ? quiz.maxAttempts - info.used : null,
    };
  }
  if (quiz.locked) return { kind: "locked", label: "Đang khóa", remaining: null };
  if (!info)
    return {
      kind: "start",
      label: "Làm bài →",
      remaining: limited ? quiz.maxAttempts : null,
    };
  if (info.latest.status === "IN_PROGRESS") {
    return {
      kind: "resume",
      label: "Làm tiếp →",
      remaining: limited ? quiz.maxAttempts - info.used : null,
    };
  }
  if (limited && info.used >= quiz.maxAttempts) {
    return { kind: "exhausted", label: "Hết lượt", remaining: 0 };
  }
  return {
    kind: "retake",
    label: "Làm lại ↻",
    remaining: limited ? quiz.maxAttempts - info.used : null,
  };
}

/** Badge "Đã làm" đặt cạnh tên đề. */
export function QuizDoneBadge({ info }: { info: QuizAttemptInfo | undefined }) {
  if (!info?.lastFinished) return null;
  return (
    <span
      data-testid="QuizDoneBadge"
      className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-green-soft px-2 py-0.5 text-[10px] font-bold text-green"
    >
      <CheckCircle2 className="h-3 w-3" aria-hidden />
      Đã làm
    </span>
  );
}

/** Dòng tóm tắt lượt nộp gần nhất: điểm, band, thời gian làm, ngày nộp, link xem lại. */
export function QuizLastAttemptLine({
  info,
  quiz,
}: {
  info: QuizAttemptInfo | undefined;
  quiz: QuizSummary;
}) {
  const a = info?.lastFinished;
  if (!info || !a) {
    if (info?.latest.status === "IN_PROGRESS") {
      return (
        <p
          data-testid="QuizLastAttemptLine"
          className="mt-0.5 text-xs font-medium text-accent"
        >
          Đang làm dở — bấm “Làm tiếp” để làm nốt.
        </p>
      );
    }
    return null;
  }
  const duration = fmtDuration(a.startedAt, a.submittedAt, quiz.timeLimitSeconds);
  const action = quizAction(quiz, info);
  return (
    <p data-testid="QuizLastAttemptLine" className="mt-1 text-xs text-muted">
      <span className="font-semibold text-green">
        Lần gần nhất: {fmtScore(a.rawScore)}/{fmtScore(a.maxScore)}
        {a.bandScore != null && ` · Band ${fmtScore(a.bandScore)}`}
      </span>
      {duration && ` · làm trong ${duration}`}
      {a.submittedAt && ` · nộp ${fmtWhen(a.submittedAt)}`}
      {info.used > 1 && ` · đã làm ${info.used} lượt`}
      {action.kind === "retake" &&
        action.remaining != null &&
        ` · còn ${action.remaining} lượt`}
      {a.allowReviewAfterSubmit && (
        <>
          {" · "}
          <Link
            href={`/quiz/${a.id}`}
            className="font-semibold text-accent hover:underline"
          >
            Xem lại
          </Link>
        </>
      )}
    </p>
  );
}

function fmtDateTime(iso: string): string {
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/**
 * Lý do bài / buổi đang khóa theo điều kiện mở (thời gian, điểm bài trước, email/lớp…) và hạn đóng nếu có.
 * Không hiện gì khi không khóa và không có hạn đóng.
 */
export function AccessLockNotice({
  locked,
  reasons,
  closesAt,
  testid,
}: {
  locked?: boolean;
  reasons?: string[];
  closesAt?: string | null;
  testid?: string;
}) {
  // Mốc "bây giờ" cố định lúc hiện (render phải thuần — không gọi Date.now() trực tiếp).
  const [now] = useState(() => Date.now());
  if (locked) {
    return (
      <div data-testid={testid ?? "AccessLockNotice"} className="mt-1 space-y-0.5 text-xs text-muted">
        {(reasons?.length ? reasons : ["Chưa đủ điều kiện mở"]).map((r, i) => (
          <p key={i} className="flex items-start gap-1.5">
            <Lock className="mt-0.5 h-3 w-3 shrink-0" aria-hidden />
            <span>{r}</span>
          </p>
        ))}
      </div>
    );
  }
  if (!closesAt) return null;
  const soon = new Date(closesAt).getTime() - now < 24 * 3600 * 1000;
  return (
    <p
      data-testid={testid ?? "AccessLockNotice"}
      className={`mt-1 flex items-center gap-1.5 text-xs ${soon ? "font-semibold text-red" : "text-muted"}`}
    >
      <Clock className="h-3 w-3 shrink-0" aria-hidden />
      Hạn chót: {fmtDateTime(closesAt)}
    </p>
  );
}
