"use client";

import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { ChevronLeft } from "lucide-react";
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ExamChrome, type ChromeSlot, type ChromeStep } from "@/components/exam/ExamChrome";
import { ListeningLayout } from "@/components/exam/ListeningLayout";
import { NotesPanel } from "@/components/exam/NotesPanel";
import { QuestionList } from "@/components/exam/QuestionList";
import { ReadingLayout } from "@/components/exam/ReadingLayout";
import { WritingLayout } from "@/components/exam/WritingLayout";
import { flashMark } from "@/components/exam/examDom";
import {
  essayGroupIntros,
  isExamTaskEssay,
  isInlineEssay,
  isSlotAnswered,
  partQuestionRange,
  round2,
  type Step,
  stepSlots,
} from "@/components/exam/grouping";
import type { Note } from "@/components/exam/Selection";
import { ApiError, quizApi } from "@/lib/api";
import { playCorrectSound, playIncorrectSound } from "@/lib/kidsFeedback";
import type { AttemptPlayer, AttemptResult, ExamPage, GradedItem, PlayerQuestion } from "@/lib/types";
import { useAuthStore } from "@/store/auth";
import { useToast } from "@/store/toast";

/** Thử lại lưu đáp án khi lỗi mạng/máy chủ tạm thời: chờ lần lượt từng khoảng này (ms) rồi bỏ cuộc cho tới lần sửa kế tiếp. */
const SAVE_RETRY_DELAYS_MS = [1000, 3000, 8000, 15000];
/** Vị trí nghe (giây) + lúc nghe hết của từng file audio trong 1 lượt làm bài — lưu localStorage. */
type SavedAudioProgress = Record<string, { t: number; endedAt?: number }>;

function readSavedAudio(key: string): SavedAudioProgress {
  if (typeof window === "undefined") return {};
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(key) ?? "{}");
    if (!parsed || typeof parsed !== "object") return {};
    const out: SavedAudioProgress = {};
    for (const [src, v] of Object.entries(parsed as Record<string, unknown>)) {
      const rec = v as { t?: unknown; endedAt?: unknown };
      if (typeof rec?.t === "number") {
        out[src] = { t: rec.t, ...(typeof rec.endedAt === "number" ? { endedAt: rec.endedAt } : {}) };
      }
    }
    return out;
  } catch {
    return {};
  }
}

const TRANSFER_TIME_SECONDS = 600; // 10 phút chuyển đáp án theo chuẩn IELTS CDT

function fmt(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${s.toString().padStart(2, "0")}`;
}

export default function QuizPlayerPage() {
  return (
    <Suspense
      fallback={<div className="grid min-h-screen place-items-center text-muted">Đang tải…</div>}
    >
      <QuizPlayerPageInner />
    </Suspense>
  );
}

function QuizPlayerPageInner() {
  const params = useParams<{ attemptId: string }>();
  const attemptId = Number(params.attemptId);
  const router = useRouter();
  const returnTo = useSearchParams().get("returnTo");
  const { accessToken, hydrated } = useAuthStore();
  // Chỉ cần biết còn đăng nhập hay không: giá trị token KHÔNG được làm trigger tải lại bài làm (xem effect tải bên dưới).
  const hasToken = Boolean(accessToken);

  const [attempt, setAttempt] = useState<AttemptPlayer | null>(null);
  const [result, setResult] = useState<AttemptResult | null>(null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [answers, setAnswers] = useState<Record<number, any>>({});
  const [flagged, setFlagged] = useState<Set<number>>(new Set());
  const [remaining, setRemaining] = useState<number | null>(null);
  const [violations, setViolations] = useState(0);
  const toast = useToast();
  const [loading, setLoading] = useState(true);
  const [reviewBlocked, setReviewBlocked] = useState(false);
  const [stepIndex, setStepIndex] = useState(0);
  const [focusId, setFocusId] = useState<string | null>(null);
  const [notesOpen, setNotesOpen] = useState(false);
  // true = đang hiện màn xác nhận nộp bài (chưa nộp thật).
  const [confirmingSubmit, setConfirmingSubmit] = useState(false);
  const [notes, setNotes] = useState<Note[]>([]);
  const submittingRef = useRef(false);
  const token = accessToken ?? "";

  // Ghi chú lưu theo attempt, tồn tại qua reload (không gửi lên server).
  useEffect(() => {
    if (!attemptId) return;
    try {
      const raw = localStorage.getItem(`meridian-quiz-notes-${attemptId}`);
      setNotes(raw ? JSON.parse(raw) : []);
    } catch {
      /* ignore */
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attemptId]);

  useEffect(() => {
    if (!attemptId) return;
    try {
      localStorage.setItem(`meridian-quiz-notes-${attemptId}`, JSON.stringify(notes));
    } catch {
      /* ignore */
    }
  }, [attemptId, notes]);

  function addNote(text: string, markId?: string, stepKey?: string, quote?: string) {
    if (!text.trim()) return;
    setNotes((prev) => [
      { id: `${Date.now()}-${Math.random()}`, text: text.trim(), createdAt: Date.now(), markId, stepKey, quote },
      ...prev,
    ]);
  }
  function removeNote(id: string) {
    setNotes((prev) => prev.filter((n) => n.id !== id));
  }
  const [pendingMarkFocus, setPendingMarkFocus] = useState<string | null>(null);

  // Lưu đáp án lên máy chủ: mỗi câu hỏi chỉ có TỐI ĐA 1 yêu cầu đang bay. Gõ liên tiếp thì chỉ cập nhật "giá trị mới
  // nhất" và gửi ngay khi yêu cầu trước xong, nên máy chủ luôn nhận đúng thứ tự. Lỗi mạng/máy chủ tạm thời thì thử
  // lại vài lần thay vì lặng lẽ bỏ mất đáp án — giao diện đã hiện đáp án đó rồi nên học viên không hề biết nó chưa lưu.
  const saveSlotsRef = useRef(new Map<number, { latest: unknown; dirty: boolean; running: boolean }>());
  const tokenRef = useRef(token);
  useEffect(() => {
    tokenRef.current = token;
  }, [token]);

  const pumpSave = useCallback(
    async (quizQuestionId: number) => {
      const slot = saveSlotsRef.current.get(quizQuestionId);
      if (!slot || slot.running) return;
      slot.running = true;
      try {
        let failures = 0;
        while (slot.dirty) {
          slot.dirty = false;
          try {
            await quizApi.saveAnswer(attemptId, quizQuestionId, slot.latest, tokenRef.current);
            failures = 0;
          } catch (err) {
            // 4xx (trừ 401 chưa làm mới được, 408, 429) = máy chủ từ chối thật (bài đã nộp, hết giờ...): thử lại vô ích.
            const permanent =
              err instanceof ApiError &&
              err.status >= 400 &&
              err.status < 500 &&
              ![401, 408, 429].includes(err.status);
            if (permanent || ++failures > SAVE_RETRY_DELAYS_MS.length) break;
            slot.dirty = true; // gửi lại (giá trị mới nhất, nếu trong lúc chờ người dùng đã sửa tiếp)
            await new Promise((resolve) => setTimeout(resolve, SAVE_RETRY_DELAYS_MS[failures - 1]));
          }
        }
      } finally {
        slot.running = false;
      }
    },
    [attemptId],
  );

  /** Chờ các yêu cầu lưu đáp án đang bay xong (tối đa `timeoutMs`) — đáp án vừa gõ phải tới máy chủ TRƯỚC khi chấm. */
  const waitForPendingSaves = useCallback(async (timeoutMs: number) => {
    const until = Date.now() + timeoutMs;
    while (Date.now() < until && [...saveSlotsRef.current.values()].some((s) => s.running)) {
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  }, []);

  // Nộp bài xong VẪN giữ nguyên `attempt` để màn xem lại tái dùng nguyên giao diện làm bài.
  const doSubmit = useCallback(async () => {
    if (submittingRef.current) return;
    submittingRef.current = true;
    try {
      await waitForPendingSaves(4000);
      const r = await quizApi.submit(attemptId, token);
      setResult(r);
      toast.success("Đã nộp bài");
    } catch (err) {
      // Bài ĐÃ được nộp/chấm ở server (throw 403 sau khi lưu điểm) — giáo viên chỉ tắt xem lại, không phải nộp thất bại.
      if (err instanceof ApiError && err.status === 403) {
        setReviewBlocked(true);
        toast.success("Đã nộp bài");
        return;
      }
      toast.error(err instanceof ApiError ? err.message : "Nộp bài thất bại, vui lòng thử lại");
      submittingRef.current = false;
    }
  }, [attemptId, token, toast, waitForPendingSaves]);

  // Tải bài làm ĐÚNG MỘT LẦN cho mỗi lượt làm (không chạy lại khi access token được làm mới).
  useEffect(() => {
    if (!hydrated) return;
    if (!hasToken) {
      router.replace("/login");
      return;
    }
    quizApi
      .getAttempt(attemptId, token)
      .then((a) => {
        setAttempt(a);
        setAnswers(a.savedAnswers ?? {});
        setViolations(a.violations);
        if (a.status !== "IN_PROGRESS") {
          return quizApi.result(attemptId, token).then(setResult).catch((err) => {
            if (err instanceof ApiError && err.status === 403) {
              setReviewBlocked(true);
              return;
            }
            throw err;
          });
        }
      })
      .catch(() => {})
      .finally(() => setLoading(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hydrated, hasToken, attemptId]);

  // Timer — dừng hẳn khi đã có kết quả (xem lại), không tính giờ/tự nộp lại nữa.
  useEffect(() => {
    if (!attempt?.deadlineAt || result) return;
    const deadline = new Date(attempt.deadlineAt).getTime();
    const tick = () => {
      const left = Math.max(0, Math.round((deadline - Date.now()) / 1000));
      setRemaining(left);
      if (left <= 0) doSubmit();
    };
    tick();
    const iv = setInterval(tick, 1000);
    return () => clearInterval(iv);
  }, [attempt?.deadlineAt, doSubmit, result]);

  // Anti-cheat — không cần theo dõi nữa khi đang xem lại (đã nộp/chấm xong).
  useEffect(() => {
    if (!attempt || !attempt.antiCheatEnabled || result) return;
    let lastLog = 0;
    const report = async () => {
      const now = Date.now();
      if (now - lastLog < 800) return;
      lastLog = now;
      try {
        // Chỉ ghi nhận + cảnh báo số lần chuyển tab — KHÔNG tự nộp bài hộ thí sinh.
        const res = await quizApi.logEvent(attemptId, "TAB_SWITCH", "rời khỏi bài thi", token);
        setViolations(res.violations);
        toast.error(`⚠ Cảnh báo chuyển tab (${res.violations}/${attempt.maxViolations})`, "quiz-tab-switch");
      } catch {
        /* ignore */
      }
    };
    const onVis = () => document.hidden && report();
    document.addEventListener("visibilitychange", onVis);
    window.addEventListener("blur", report);
    return () => {
      document.removeEventListener("visibilitychange", onVis);
      window.removeEventListener("blur", report);
    };
  }, [attempt, attemptId, token, doSubmit, toast, result]);

  // Đã có kết quả (đang xem lại) thì khóa cứng, không lưu/ghi đè đáp án nữa.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const setAnswer = useCallback((q: PlayerQuestion, response: any) => {
    if (result) return;
    setAnswers((prev) => ({ ...prev, [q.quizQuestionId]: response }));
    const slots = saveSlotsRef.current;
    const slot = slots.get(q.quizQuestionId) ?? { latest: response, dirty: false, running: false };
    slot.latest = response;
    slot.dirty = true;
    slots.set(q.quizQuestionId, slot);
    void pumpSave(q.quizQuestionId);
  }, [result, pumpSave]);

  const toggleFlag = useCallback((id: number) => {
    setFlagged((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  // Mỗi Part (reading/listening), nhóm câu-không-passage, và mỗi Essay là 1 "trang" riêng, sắp theo vị trí NHỎ NHẤT
  // của các câu nó đại diện trong attempt.questions (backend đã trả đúng sort_order thật) — khớp thứ tự đã cấu hình
  // dù Essay xen giữa thay vì luôn đứng cuối. Chỉ đổi thứ tự HIỂN THỊ giữa các "trang", không đụng thứ tự câu bên trong.
  const steps: Step[] = useMemo(() => {
    if (!attempt) return [];
    const orderIndex = new Map<number, number>();
    attempt.questions.forEach((q, i) => orderIndex.set(q.quizQuestionId, i));
    // Sắp các "trang" theo Part (pageNumber) trước, rồi theo vị trí câu trong attempt.questions — attempt.questions
    // đến theo sort_order TRỘN giữa các Part (sort_order đếm lại từ 0 trong mỗi Part) nên vị trí thôi không đủ.
    // Câu/Essay không thuộc Part nào xếp cuối. Khớp thứ tự đánh số "Câu N" của backend (AttemptService).
    const pageNumberOf = new Map<number, number>();
    attempt.pages.forEach((p) => pageNumberOf.set(p.id, p.pageNumber));
    const partOf = (pageId: number | null | undefined) =>
      pageId != null && pageNumberOf.has(pageId) ? pageNumberOf.get(pageId)! : Infinity;
    const positionOf = (qs: PlayerQuestion[]) =>
      Math.min(...qs.map((q) => orderIndex.get(q.quizQuestionId) ?? Infinity));

    const isPassagePage = (p: ExamPage) => p.passageKind === "READING" || p.passageKind === "LISTENING";
    const questionsForPage = (pageId: number) =>
      attempt.questions.filter((q) => q.pageId === pageId && !isExamTaskEssay(q));
    // Chỉ Essay "thi thật" mới tách thành Writing Task; khung gõ tự do (examTask=false) ở lại trong Part của nó.
    const essayQuestions = attempt.questions.filter(isExamTaskEssay);
    const noPart = attempt.questions.filter((q) => !isExamTaskEssay(q) && partOf(q.pageId) === Infinity);

    const positioned: { step: Step; part: number; position: number }[] = [];
    [...attempt.pages]
      .sort((a, b) => a.pageNumber - b.pageNumber)
      .forEach((page) => {
        const pageQuestions = questionsForPage(page.id);
        const label = page.partLabel ?? `Part ${page.pageNumber}`;
        if (isPassagePage(page)) {
          positioned.push({
            step: {
              kind: page.passageKind === "LISTENING" ? "listening" : "reading",
              key: `page-${page.id}`,
              label,
              page,
              questions: pageQuestions,
            },
            part: page.pageNumber,
            position: positionOf(pageQuestions),
          });
        } else if (pageQuestions.length > 0) {
          // Part không gắn passage (đề chưa gắn audio/bài đọc, bài tập thường) vẫn là 1 trang riêng đúng như admin
          // chia — trước đây mọi Part kiểu này bị dồn chung vào 1 trang "Câu hỏi khác".
          positioned.push({
            step: { kind: "standalone", key: `page-${page.id}`, label, page, questions: pageQuestions },
            part: page.pageNumber,
            position: positionOf(pageQuestions),
          });
        }
      });
    if (noPart.length > 0) {
      positioned.push({
        step: { kind: "standalone", key: "standalone", label: "Câu hỏi khác", questions: noPart },
        part: Infinity,
        position: positionOf(noPart),
      });
    }
    const essayIntros = essayGroupIntros(attempt.questions);
    essayQuestions.forEach((q, i) => {
      positioned.push({
        step: {
          kind: "essay",
          key: `essay-${q.quizQuestionId}`,
          label: essayQuestions.length > 1 ? `Writing Task ${i + 1}` : "Writing Task",
          question: q,
          taskNumber: i + 1,
          groupIntro: essayIntros.get(q.quizQuestionId) ?? null,
        },
        part: partOf(q.pageId),
        position: orderIndex.get(q.quizQuestionId) ?? Infinity,
      });
    });

    positioned.sort((a, b) => a.part - b.part || a.position - b.position);
    return positioned.map((p) => p.step);
  }, [attempt]);

  // Audio Listening dùng CHUNG cho mọi Part (3 Part cùng 1 file) — 1 <audio> duy nhất, phát liên tục xuyên suốt kể
  // cả khi đổi Part, và KHÔNG cho tạm dừng một khi đã bấm phát (đúng chuẩn thi IELTS CD).
  // Ngoại lệ: đề mà MỖI Part gắn 1 file audio KHÁC nhau (vd bài luyện tập nhập từ Moodle) → phát file của Part đang
  // mở; trước đây luôn lấy file của Part nghe đầu tiên nên sang Part khác vẫn nghe/hiện audio Part cũ.
  const listeningAudioUrls = useMemo(() => {
    const urls: string[] = [];
    steps.forEach((s) => {
      if (s.kind === "listening" && s.page.passageAudioUrl && !urls.includes(s.page.passageAudioUrl)) {
        urls.push(s.page.passageAudioUrl);
      }
    });
    return urls;
  }, [steps]);
  const currentStep = steps[stepIndex];
  const audioSrc =
    listeningAudioUrls.length > 1
      ? currentStep?.kind === "listening"
        ? currentStep.page.passageAudioUrl
        : null
      : (listeningAudioUrls[0] ?? null);
  const audioRef = useRef<HTMLAudioElement>(null);
  // Vị trí đã nghe tới (+ lúc nghe hết) của từng file, lưu trong trình duyệt theo lượt làm bài: trước đây tải lại
  // trang ở chế độ thi thật làm audio phát lại từ đầu (học viên nghe lại được phần đã qua). Giờ tải lại thì nghe tiếp
  // đúng chỗ cũ, file đã nghe hết thì không phát lại.
  const audioStoreKey = `meridian-quiz-audio-${attemptId}`;
  const [savedAudio] = useState<SavedAudioProgress>(() => readSavedAudio(audioStoreKey));
  const audioProgressRef = useRef<SavedAudioProgress>({ ...savedAudio });
  // Trạng thái đã-phát / đã-hết tính RIÊNG cho từng file audio (đề 1 file chung thì chỉ có 1 file).
  const [startedAudioSrcs, setStartedAudioSrcs] = useState<string[]>(() =>
    Object.keys(savedAudio).filter((src) => savedAudio[src].endedAt != null),
  );
  const [endedAudioSrcs, setEndedAudioSrcs] = useState<string[]>(() =>
    Object.keys(savedAudio).filter((src) => savedAudio[src].endedAt != null),
  );
  const audioStarted = audioSrc != null && startedAudioSrcs.includes(audioSrc);
  const audioEnded = audioSrc != null && endedAudioSrcs.includes(audioSrc);
  const [audioTransferLeft, setAudioTransferLeft] = useState<number | null>(null);
  const maxAudioReachedRef = useRef(
    new Map<string, number>(Object.entries(savedAudio).map(([src, v]) => [src, v.t])),
  );
  // Quiz bật "thanh điều khiển audio" (luyện tập): học viên được tự dừng/tua — tắt mọi lớp chặn kiểu thi thật bên dưới.
  // Đã nộp bài (xem lại) cũng vậy: luôn có thanh điều khiển để nghe lại, kể cả đề thi thật.
  const audioFreeControl = Boolean(attempt?.audioControlsEnabled) || result != null;
  const audioResumeFrom = audioSrc && !audioFreeControl ? (savedAudio[audioSrc]?.t ?? 0) : 0;

  // Đề bật "Chặn tìm trong trang": chặn Ctrl/Cmd+F, F3, Ctrl+G khi đang làm bài (xem lại sau khi nộp thì không chặn).
  // Chỉ chặn được phím tắt — mở ô tìm từ menu trình duyệt thì web không can thiệp được.
  const blockFind = Boolean(attempt?.blockBrowserFind) && result == null;
  useEffect(() => {
    if (!blockFind) return;
    const onKey = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase();
      if (((e.ctrlKey || e.metaKey) && (k === "f" || k === "g")) || e.key === "F3") {
        e.preventDefault();
        e.stopPropagation();
        toast.error("Đề này không cho dùng tìm kiếm trong trang (Ctrl+F).", "block-find");
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [blockFind, toast]);

  const persistAudio = useCallback(
    (src: string, patch: Partial<SavedAudioProgress[string]>) => {
      const cur = audioProgressRef.current[src] ?? { t: 0 };
      audioProgressRef.current[src] = { ...cur, ...patch };
      try {
        localStorage.setItem(audioStoreKey, JSON.stringify(audioProgressRef.current));
      } catch {
        // bộ nhớ trình duyệt đầy/bị chặn — chỉ mất tính năng nghe tiếp sau khi tải lại
      }
    },
    [audioStoreKey],
  );

  useEffect(() => {
    if (!audioEnded || !audioSrc) return;
    // Tính theo lúc nghe hết (đã lưu) — tải lại trang không làm 10 phút chuyển đáp án chạy lại từ đầu.
    const endedAt = audioProgressRef.current[audioSrc]?.endedAt ?? Date.now();
    const left = () => Math.max(0, TRANSFER_TIME_SECONDS - Math.floor((Date.now() - endedAt) / 1000));
    setAudioTransferLeft(left());
    const iv = setInterval(() => setAudioTransferLeft(left()), 1000);
    return () => clearInterval(iv);
  }, [audioEnded, audioSrc]);

  const startAudio = useCallback(() => {
    if (audioStarted || !audioSrc) return;
    const audio = audioRef.current;
    if (!audio) return;
    const resumeAt = audioFreeControl ? 0 : (maxAudioReachedRef.current.get(audioSrc) ?? 0);
    if (resumeAt > 0) {
      const seek = () => {
        audio.currentTime = resumeAt;
      };
      if (audio.readyState >= 1) seek();
      else audio.addEventListener("loadedmetadata", seek, { once: true });
    }
    audio.play().catch(() => {});
    setStartedAudioSrcs((prev) => (prev.includes(audioSrc) ? prev : [...prev, audioSrc]));
  }, [audioStarted, audioSrc, audioFreeControl]);

  // Chặn nút "tạm dừng" ở cấp hệ điều hành (Media Session) ngay từ nguồn, để audio không bị ngắt dù chỉ một nhịp.
  useEffect(() => {
    if (audioFreeControl || !audioStarted || audioEnded) return;
    if (typeof navigator === "undefined" || !("mediaSession" in navigator)) return;
    const keepPlaying = () => {
      audioRef.current?.play().catch(() => {});
    };
    try {
      navigator.mediaSession.setActionHandler("pause", keepPlaying);
      navigator.mediaSession.setActionHandler("stop", keepPlaying);
    } catch {
      /* một vài trình duyệt không hỗ trợ các action này — bỏ qua */
    }
    return () => {
      try {
        navigator.mediaSession.setActionHandler("pause", null);
        navigator.mediaSession.setActionHandler("stop", null);
      } catch {
        /* ignore */
      }
    };
  }, [audioFreeControl, audioStarted, audioEnded]);

  // Số thứ tự câu toàn bài (cho navigator) + tra cứu câu -> step chứa nó.
  const orderedSlots = useMemo(() => steps.flatMap(stepSlots), [steps]);

  const order = useMemo(() => {
    const m = new Map<string, number>();
    orderedSlots.forEach((s, i) => m.set(s.key, i + 1));
    return m;
  }, [orderedSlots]);

  const questionStepIndex = useMemo(() => {
    const m = new Map<number, number>();
    steps.forEach((step, idx) => stepSlots(step).forEach((s) => m.set(s.quizQuestionId, idx)));
    return m;
  }, [steps]);

  // Đã nộp bài: tra cứu đúng/sai + đáp án đúng theo quizQuestionId, hiện thẳng trong đúng thẻ câu hỏi.
  const reviewMap = useMemo(() => {
    if (!result) return undefined;
    const m = new Map<number, GradedItem>();
    result.breakdown.forEach((b) => m.set(b.quizQuestionId, b));
    return m;
  }, [result]);

  // Phản hồi âm thanh ngay khi có kết quả chấm, chỉ áp dụng cho câu hỏi trẻ em.
  useEffect(() => {
    if (!result || !attempt) return;
    const kidsIds = new Set(
      attempt.questions.filter((q) => q.audience === "KIDS").map((q) => q.quizQuestionId),
    );
    if (kidsIds.size === 0) return;
    const kidsItems = result.breakdown.filter((b) => kidsIds.has(b.quizQuestionId));
    kidsItems.forEach((b, i) => {
      const play = b.correct ? playCorrectSound : playIncorrectSound;
      setTimeout(play, i * 250);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [result]);

  const focusNoteMark = useCallback(
    (note: Note) => {
      if (!note.markId) return;
      if (note.stepKey) {
        const idx = steps.findIndex((s) => s.key === note.stepKey);
        if (idx >= 0) setStepIndex(idx);
      }
      setPendingMarkFocus(note.markId);
    },
    [steps],
  );

  // Nhảy tới highlight tương ứng của ghi chú sau khi (nếu cần) chuyển đúng step chứa nó.
  useEffect(() => {
    if (!pendingMarkFocus) return;
    const el = document.getElementById(pendingMarkFocus);
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "center" });
      flashMark(el);
    }
    setPendingMarkFocus(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingMarkFocus, stepIndex]);

  const goToQuestion = useCallback(
    (slotKey: string) => {
      const quizQuestionId = Number(slotKey.split(":")[0]);
      const idx = questionStepIndex.get(quizQuestionId);
      if (idx != null) setStepIndex(idx);
      setFocusId(slotKey);
    },
    [questionStepIndex],
  );

  const stepBy = useCallback(
    (delta: number) => {
      if (orderedSlots.length === 0) return;
      const curKey = focusId ?? orderedSlots[0].key;
      const idx = orderedSlots.findIndex((s) => s.key === curKey);
      const nextIdx = Math.min(orderedSlots.length - 1, Math.max(0, idx + delta));
      goToQuestion(orderedSlots[nextIdx].key);
    },
    [orderedSlots, focusId, goToQuestion],
  );

  // Focus câu đầu tiên khi bài load xong.
  useEffect(() => {
    if (focusId == null && orderedSlots.length > 0) {
      setFocusId(orderedSlots[0].key);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orderedSlots]);

  // Cuộn tới câu (hoặc chỗ trống CLOZE cụ thể) đang được focus sau khi chuyển trang/chuyển câu.
  useEffect(() => {
    if (focusId == null) return;
    const [qid, subIndex] = focusId.split(":");
    // Ô trống Cloze có id riêng; các câu gộp khác (MC chọn nhiều 11-12, kéo-thả 15-20, lưới...) không có phần tử
    // riêng cho từng số → cuộn tới cả câu thay vì không cuộn gì.
    const el =
      (subIndex ? document.getElementById(`blank-${qid}-${subIndex}`) : null) ?? document.getElementById(`q-${qid}`);
    el?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [focusId, stepIndex]);

  if (loading || !hydrated) {
    return <div className="grid min-h-screen place-items-center text-muted">Đang tải…</div>;
  }
  if (reviewBlocked) {
    return (
      <div className="grid min-h-screen place-items-center px-6 text-center">
        <div>
          <p className="text-2xl font-semibold">Chúc mừng bạn đã hoàn thành bài kiểm tra!</p>
          <p className="mt-2 text-sm text-muted">
            Kết quả và đáp án của bài này sẽ được giáo viên thông báo sau.
          </p>
          <Link href="/attempts" className="mt-6 inline-block text-accent">Về lịch sử làm bài</Link>
        </div>
      </div>
    );
  }
  if (!attempt) {
    return (
      <div className="grid min-h-screen place-items-center text-muted">
        Không tải được bài làm.{" "}
        <Link href="/dashboard" className="text-accent">Về bảng điều khiển</Link>
      </div>
    );
  }

  // Tự luận không nằm trong orderedSlots nên phải cộng riêng vào tổng/đã-trả-lời (để màn xác nhận nộp bài vẫn cảnh
  // báo khi bỏ trống Tự luận).
  const essaySteps = steps.filter((s): s is Extract<Step, { kind: "essay" }> => s.kind === "essay");
  const essayAnsweredCount = essaySteps.filter((s) =>
    Boolean((answers[s.question.quizQuestionId]?.text as string | undefined)?.trim()),
  ).length;
  // Khung gõ tự do trong Part cũng không có số "Câu N" — cộng riêng như Essay.
  const inlineEssays = attempt.questions.filter(isInlineEssay);
  const inlineEssayAnsweredCount = inlineEssays.filter((q) =>
    Boolean((answers[q.quizQuestionId]?.text as string | undefined)?.trim()),
  ).length;
  const totalCount = orderedSlots.length + essaySteps.length + inlineEssays.length;
  const answeredCount =
    orderedSlots.filter((s) => isSlotAnswered(s, answers)).length + essayAnsweredCount + inlineEssayAnsweredCount;
  // Giao diện thi trắng-đen chuẩn phòng thi thật chỉ áp dụng cho Academic/IELTS (có Part đọc/nghe/viết) — khóa Trẻ em
  // chỉ có step "standalone" nên không đổi màu.
  const isExamMode = steps.some((s) => s.kind === "reading" || s.kind === "listening" || s.kind === "essay");
  const notesDrawerWidth = 320;
  const fixedRightOffset = notesOpen ? notesDrawerWidth : 0;

  const activeStep = steps[stepIndex];
  const partRange = activeStep
    ? partQuestionRange(
        activeStep.kind === "essay" ? [activeStep.question] : (activeStep as Extract<Step, { questions: PlayerQuestion[] }>).questions ?? [],
        order,
      )
    : null;
  // Nhãn ngắn kiểu đề thật cho tab dưới + dải Part ("Part 1", "Task 1"); tên Part admin đặt (thường là cả câu
  // "Read the text and answer questions 1-13") quá dài cho tab — đẩy nút Nộp bài ra ngoài màn hình — nên chỉ
  // dùng làm dòng hướng dẫn trong dải Part và tooltip của tab.
  // (Tính thẳng, không useMemo: đoạn này nằm SAU các return sớm phía trên, hook ở đây sẽ đổi thứ tự hook.)
  let partNo = 0;
  const shortLabels = steps.map((s) => {
    if (s.kind === "reading" || s.kind === "listening" || (s.kind === "standalone" && s.page)) return `Part ${++partNo}`;
    if (s.kind === "essay") return `Task ${s.taskNumber}`;
    return s.label;
  });
  const customPartLabel =
    activeStep && (activeStep.kind === "reading" || activeStep.kind === "listening" || activeStep.kind === "standalone") &&
    activeStep.page?.partLabel && !/^part\s*\d+$/i.test(activeStep.page.partLabel.trim())
      ? activeStep.page.partLabel
      : null;
  const partInstruction =
    customPartLabel ??
    (activeStep?.kind === "reading"
      ? `Read the text and answer questions ${partRange ?? ""}`
      : activeStep?.kind === "listening"
        ? `Answer questions ${partRange ?? ""}`
        : null);

  const chromeSteps: ChromeStep[] = steps.map((s, i) => ({
    key: s.key,
    label: shortLabels[i],
    title: s.label,
  }));
  const chromeSlots: ChromeSlot[] = activeStep
    ? stepSlots(activeStep).map((slot) => ({
        key: slot.key,
        number: order.get(slot.key) ?? 0,
        answered: isSlotAnswered(slot, answers),
        flagged: flagged.has(slot.quizQuestionId),
        current: focusId === slot.key,
      }))
    : [];

  const reviewScore = result
    ? `${round2(result.rawScore)}/${round2(result.maxScore)} điểm${
        result.bandScore != null ? ` · Band ${result.bandScore}` : ""
      }`
    : null;

  // Audio dùng chung — mount xuyên suốt, truyền vào ExamChrome để giữ phát liên tục khi đổi Part.
  const audioBar = audioSrc ? (
    <div
      data-testid="quiz-audio-bar"
      className={
        audioFreeControl ? "flex justify-center border-b border-border bg-surface px-4 py-2" : undefined
      }
    >
      <audio
        ref={audioRef}
        src={audioSrc}
        controls={audioFreeControl}
        className={audioFreeControl ? "w-full max-w-2xl" : undefined}
        onTimeUpdate={(e) => {
          if (audioFreeControl) return;
          const t = e.currentTarget.currentTime;
          const maxReached = maxAudioReachedRef.current.get(audioSrc) ?? 0;
          if (t > maxReached + 1.5) {
            e.currentTarget.currentTime = maxReached;
            return;
          }
          maxAudioReachedRef.current.set(audioSrc, Math.max(maxReached, t));
          if (t - (audioProgressRef.current[audioSrc]?.t ?? 0) >= 2) persistAudio(audioSrc, { t });
        }}
        onPause={(e) => {
          // Lớp dự phòng: nếu audio bị ngắt bởi bất kỳ nguyên nhân nào ngoài ứng dụng trong khi chưa phát hết bài,
          // tự động phát tiếp ngay lập tức thay vì để treo im lặng cho tới hết giờ làm bài.
          if (!audioFreeControl && audioStarted && !e.currentTarget.ended) {
            e.currentTarget.play().catch(() => {});
          }
        }}
        onEnded={() => {
          if (!audioFreeControl) persistAudio(audioSrc, { endedAt: Date.now() });
          setEndedAudioSrcs((prev) => (prev.includes(audioSrc) ? prev : [...prev, audioSrc]));
        }}
      />
    </div>
  ) : undefined;

  return (
    <div
      className={`flex ${isExamMode ? "exam-mode" : ""} ${isExamMode && result ? "exam-mode-graded" : ""}`}
    >
      <div
        className="min-w-0 flex-1"
        onCopy={(e) => attempt.antiCheatEnabled && !result && e.preventDefault()}
        onPaste={(e) => attempt.antiCheatEnabled && !result && e.preventDefault()}
        onContextMenu={(e) => attempt.antiCheatEnabled && !result && e.preventDefault()}
      >
        <ExamChrome
          title={attempt.quizTitle}
          timerText={result ? null : remaining !== null ? fmt(remaining) : null}
          timerWarning={remaining !== null && remaining < 60}
          reviewScore={reviewScore}
          notesCount={notes.length}
          notesOpen={notesOpen}
          onToggleNotes={() => setNotesOpen((v) => !v)}
          violations={result ? result.violations : attempt.antiCheatEnabled ? violations : 0}
          partLabel={shortLabels[stepIndex] ?? ""}
          partInstruction={partInstruction}
          steps={chromeSteps}
          activeStepIndex={stepIndex}
          onSelectStep={(idx) => {
            const slots = stepSlots(steps[idx]);
            if (slots.length > 0) goToQuestion(slots[0].key);
            else setStepIndex(idx);
          }}
          slots={chromeSlots}
          onSelectSlot={goToQuestion}
          answeredCount={answeredCount}
          totalCount={totalCount}
          onPrev={() => stepBy(-1)}
          onNext={() => stepBy(1)}
          onSubmit={result ? undefined : () => setConfirmingSubmit(true)}
          exitHref={result ? returnTo || "/dashboard" : undefined}
          exitLabel={result ? (returnTo ? "Về khóa học" : "Về bảng điều khiển") : undefined}
          rightInset={fixedRightOffset}
          audioBar={audioBar}
        >
          {/* Mỗi Part mount SUỐT vòng đời bài thi, chỉ ẩn/hiện bằng CSS (không unmount) — nếu unmount khi chuyển Part,
              mọi highlight/mark đã chèn thủ công vào DOM sẽ mất khi quay lại. */}
          {steps.map((step, idx) => {
            const active = idx === stepIndex;
            return (
              <div key={step.key} className={active ? "h-full" : "hidden"}>
                {step.kind === "reading" && (
                  <ReadingLayout
                    page={step.page}
                    questions={step.questions}
                    order={order}
                    answers={answers}
                    flagged={flagged}
                    focusedId={focusId}
                    onAnswer={setAnswer}
                    onFlag={toggleFlag}
                    onCaptureNote={addNote}
                    review={reviewMap}
                  />
                )}
                {step.kind === "listening" && (
                  <ListeningLayout
                    page={step.page}
                    questions={step.questions}
                    order={order}
                    answers={answers}
                    flagged={flagged}
                    focusedId={focusId}
                    onAnswer={setAnswer}
                    onFlag={toggleFlag}
                    onCaptureNote={addNote}
                    started={
                      result ||
                      listeningAudioUrls.length === 0 ||
                      (listeningAudioUrls.length > 1 && !step.page.passageAudioUrl)
                        ? true
                        : audioStarted
                    }
                    missingAudio={listeningAudioUrls.length === 0}
                    resumeFrom={audioResumeFrom}
                    freeControl={audioFreeControl}
                    ended={!result && audioEnded}
                    transferLeft={audioTransferLeft}
                    onStart={startAudio}
                    review={reviewMap}
                  />
                )}
                {step.kind === "standalone" && (
                  <div className="h-full overflow-y-auto">
                    <div className="mx-auto max-w-3xl px-6 py-6 pb-20">
                      <QuestionList
                        questions={step.questions}
                        order={order}
                        answers={answers}
                        flagged={flagged}
                        focusedId={focusId}
                        onAnswer={setAnswer}
                        onFlag={toggleFlag}
                        review={reviewMap}
                      />
                    </div>
                  </div>
                )}
                {step.kind === "essay" && (
                  <WritingLayout
                    taskNumber={step.taskNumber}
                    stem={step.question.stem ?? step.question.name}
                    groupIntro={step.groupIntro}
                    wordLimit={
                      (step.question.settings as { wordLimit?: number } | null)?.wordLimit ??
                      // Câu chưa nhập số từ: theo chuẩn IELTS — Task 1 tối thiểu 150 từ, Task 2 trở đi 250 từ.
                      (step.taskNumber === 1 ? 150 : 250)
                    }
                    timeLimit={(step.question.settings as { timeLimit?: number } | null)?.timeLimit}
                    value={answers[step.question.quizQuestionId]?.text ?? ""}
                    onChange={(text) => setAnswer(step.question, { text })}
                    responseTemplate={
                      (step.question.settings as { responseTemplate?: string } | null)?.responseTemplate
                    }
                    html={answers[step.question.quizQuestionId]?.html}
                    onRichChange={(text, html) => setAnswer(step.question, { text, html })}
                    readOnly={Boolean(reviewMap?.get(step.question.quizQuestionId))}
                    review={reviewMap?.get(step.question.quizQuestionId)}
                  />
                )}
              </div>
            );
          })}
        </ExamChrome>
      </div>

      {notesOpen && (
        <aside className="h-screen w-80 shrink-0 overflow-y-auto border-l border-border bg-surface">
          <NotesPanel
            notes={notes}
            onAdd={addNote}
            onRemove={removeNote}
            onJump={focusNoteMark}
            onClose={() => setNotesOpen(false)}
          />
        </aside>
      )}

      {confirmingSubmit && (
        <SubmitConfirmScreen
          answeredCount={answeredCount}
          totalCount={totalCount}
          onBack={() => setConfirmingSubmit(false)}
          onConfirm={() => {
            setConfirmingSubmit(false);
            doSubmit();
          }}
        />
      )}
    </div>
  );
}

/** Màn xác nhận nộp bài — chèn giữa lúc bấm "Nộp bài" và lúc thật sự gọi doSubmit(), để học sinh không lỡ tay nộp
 * nhầm. Che kín toàn màn hình; mũi tên trái đóng lại, quay về đúng chỗ đang làm dở, không mất gì. */
function SubmitConfirmScreen({
  answeredCount,
  totalCount,
  onBack,
  onConfirm,
}: {
  answeredCount: number;
  totalCount: number;
  onBack: () => void;
  onConfirm: () => void;
}) {
  const unanswered = totalCount - answeredCount;
  return (
    <div className="fixed inset-0 z-[200] grid place-items-center bg-bg px-6">
      <div className="w-full max-w-md border border-border bg-surface p-8 text-center shadow-lg">
        <button
          type="button"
          onClick={onBack}
          title="Quay lại làm bài"
          className="mb-4 flex items-center gap-1 text-sm font-semibold text-muted hover:text-text"
        >
          <ChevronLeft className="h-4 w-4" /> Quay lại bài làm
        </button>
        <h1 className="text-xl font-bold">Xác nhận nộp bài?</h1>
        <p className="mt-3 text-sm text-muted">
          Bạn đã trả lời <span className="font-semibold text-text">{answeredCount}/{totalCount}</span> câu.
        </p>
        {unanswered > 0 && (
          <p className="mt-1 text-sm text-red">
            Còn {unanswered} câu chưa trả lời — bài sẽ tính là sai/bỏ trống nếu nộp ngay bây giờ.
          </p>
        )}
        <p className="mt-4 text-xs text-muted">Sau khi nộp, bạn sẽ không thể sửa đáp án nữa.</p>
        <button
          type="button"
          onClick={onConfirm}
          className="mt-6 w-full border border-text bg-text py-3 text-sm font-semibold text-bg hover:opacity-90"
        >
          Nộp bài chính thức
        </button>
      </div>
    </div>
  );
}
