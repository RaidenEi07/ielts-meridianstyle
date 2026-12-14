"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { Check } from "lucide-react";
import { DubbingEntryLink } from "@/components/DubbingEntryLink";
import { HomeworkMaterialsList } from "@/components/HomeworkMaterialsList";
import { LessonVideoPlayer } from "@/components/LessonVideoPlayer";
import {
  AccessLockNotice,
  QuizDoneBadge,
  QuizLastAttemptLine,
  quizAction,
  useMyQuizAttempts,
} from "@/components/QuizAttemptStatus";
import { NotEnrolledNotice } from "@/components/NotEnrolledNotice";
import { KidsVoiceRecorder } from "@/components/kids/KidsVoiceRecorder";
import { SiteHeader } from "@/components/SiteHeader";
import { VocabPracticeList } from "@/components/VocabPracticeList";
import { ApiError, catalogApi, checkpointApi, progressApi, quizApi } from "@/lib/api";
import type { CourseDetail, QuizSummary, Section, VideoCheckpoint } from "@/lib/types";
import { useAuthStore } from "@/store/auth";
import { useToast } from "@/store/toast";

export default function VaoHocLessonPage() {
  const params = useParams<{ group: string; courseId: string; sectionId: string }>();
  const courseId = Number(params.courseId);
  const sectionId = Number(params.sectionId);
  const router = useRouter();
  const { accessToken, hydrated } = useAuthStore();

  const [course, setCourse] = useState<CourseDetail | null>(null);
  const [quizzes, setQuizzes] = useState<QuizSummary[]>([]);
  const [completedSectionIds, setCompletedSectionIds] = useState<Set<number>>(new Set());
  const [progressLoaded, setProgressLoaded] = useState(false);
  const [starting, setStarting] = useState<number | null>(null);
  const [completing, setCompleting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [checkpoints, setCheckpoints] = useState<VideoCheckpoint[]>([]);
  const toast = useToast();

  useEffect(() => {
    if (!hydrated || !Number.isFinite(courseId)) return;
    catalogApi.course(courseId, accessToken).then(setCourse).catch((e) => setError(e.message));
  }, [hydrated, accessToken, courseId]);

  // Chỉ người đã được ghi danh (hoặc phụ trách khóa) mới tải nội dung buổi học.
  const canAccess = course?.canAccessContent === true;
  const myAttempts = useMyQuizAttempts(hydrated ? accessToken : null, canAccess);

  useEffect(() => {
    if (!hydrated || !accessToken || !canAccess || !Number.isFinite(courseId)) return;
    quizApi
      .courseQuizzes(courseId, accessToken)
      .then((all) => setQuizzes(all.filter((q) => q.sectionId === sectionId)))
      .catch(() => {});
  }, [hydrated, accessToken, canAccess, courseId, sectionId]);

  useEffect(() => {
    if (!hydrated || !accessToken || !canAccess || !Number.isFinite(sectionId)) return;
    checkpointApi.listForSection(accessToken, sectionId).then(setCheckpoints).catch(() => {});
  }, [hydrated, accessToken, canAccess, sectionId]);

  function handleCheckpointAnswered(checkpointId: number) {
    setCheckpoints((prev) => prev.map((c) => (c.id === checkpointId ? { ...c, answered: true } : c)));
  }

  // 0 checkpoint = hành vi cũ (luôn mở); có checkpoint thì phải trả lời hết mới mở.
  const allCheckpointsAnswered = checkpoints.every((c) => c.answered);

  function loadProgress() {
    if (!accessToken || !Number.isFinite(courseId)) return;
    progressApi
      .courseProgress(courseId, accessToken)
      .then((p) => setCompletedSectionIds(new Set(p.completedSectionIds)))
      .finally(() => setProgressLoaded(true));
  }

  useEffect(() => {
    if (!hydrated) return;
    loadProgress();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hydrated, accessToken, courseId]);

  const sortedSections = useMemo(
    () => (course?.sections ?? []).slice().sort((a, b) => a.sortOrder - b.sortOrder),
    [course],
  );

  // Chặn ở giao diện: nếu vào thẳng URL của buổi chưa mở khóa, quay lại trang khóa học.
  // Đợi progress tải xong (progressLoaded) mới kiểm tra — nếu không, completedSectionIds
  // rỗng lúc mới vào trang sẽ khiến buổi đã mở khóa bị coi nhầm là khóa.
  useEffect(() => {
    if (!course || !progressLoaded || sortedSections.length === 0) return;
    const index = sortedSections.findIndex((s) => s.id === sectionId);
    if (index <= 0) return;
    const completed = completedSectionIds.has(sectionId);
    if (completed) return;
    const prev = sortedSections[index - 1];
    if (prev && !completedSectionIds.has(prev.id)) {
      router.replace(`/vao-hoc/${params.group}/${courseId}`);
    }
  }, [
    course,
    progressLoaded,
    sortedSections,
    completedSectionIds,
    sectionId,
    courseId,
    params.group,
    router,
  ]);

  async function startQuiz(quizId: number) {
    if (!accessToken) {
      router.push("/login");
      return;
    }
    setStarting(quizId);
    setError(null);
    try {
      const attempt = await quizApi.start(quizId, accessToken);
      const returnTo = `/vao-hoc/${params.group}/${courseId}/${sectionId}`;
      router.push(`/quiz/${attempt.attemptId}?returnTo=${encodeURIComponent(returnTo)}`);
    } catch (e) {
      const msg = e instanceof ApiError ? e.message : "Không bắt đầu được bài luyện tập";
      setError(msg);
      toast.error(msg);
      setStarting(null);
    }
  }

  async function markComplete() {
    if (!accessToken) return;
    setCompleting(true);
    setError(null);
    try {
      await progressApi.markComplete(sectionId, accessToken);
      loadProgress();
      toast.success("Đã đánh dấu hoàn thành buổi học");
    } catch (e) {
      const msg = e instanceof ApiError ? e.message : "Không đánh dấu hoàn thành được";
      setError(msg);
      toast.error(msg);
    } finally {
      setCompleting(false);
    }
  }

  const section: Section | undefined = course?.sections.find((s) => s.id === sectionId);
  const isCompleted = completedSectionIds.has(sectionId);

  if (!course) {
    return (
      <div className="min-h-screen">
        <SiteHeader />
        <div className="mx-auto max-w-3xl px-6 py-20 text-center text-muted">Đang tải…</div>
      </div>
    );
  }

  if (!canAccess) {
    return (
      <div className="min-h-screen">
        <SiteHeader />
        <div className="mx-auto max-w-3xl px-6 py-10">
          <Link href={`/vao-hoc/${params.group}/${courseId}`} className="text-sm text-accent">
            ← {course.title}
          </Link>
          <h1 className="mt-2 text-2xl font-bold">{section?.title ?? "Bài học"}</h1>
          <NotEnrolledNotice loggedIn={!!accessToken} className="mt-6" />
        </div>
      </div>
    );
  }

  // Buổi đang khóa theo điều kiện mở (hoặc bị ẩn khi khóa nên không có trong danh sách) — vào thẳng bằng link.
  if (!section || section.locked) {
    return (
      <div className="min-h-screen">
        <SiteHeader />
        <div className="mx-auto max-w-3xl px-6 py-10" data-testid="section-locked-page">
          <Link href={`/vao-hoc/${params.group}/${courseId}`} className="text-sm text-accent">
            ← {course.title}
          </Link>
          <h1 className="mt-2 text-2xl font-bold">{section?.title ?? "Bài học"}</h1>
          <div className="mt-6 rounded-lg border border-border bg-surface p-6">
            <p className="font-medium">Buổi học này chưa mở cho bạn.</p>
            <AccessLockNotice locked reasons={section?.lockReasons} />
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen">
      <SiteHeader />

      <div className="mx-auto max-w-3xl px-6 py-10">
        <Link href={`/vao-hoc/${params.group}/${courseId}`} className="text-sm text-accent">
          ← {course.title}
        </Link>
        <div className="mt-2 flex items-center gap-3">
          <h1 className="text-2xl font-bold">{section?.title ?? "Bài học"}</h1>
          {isCompleted && (
            <span className="flex items-center gap-1 rounded-full bg-green-soft px-3 py-1 text-xs font-semibold text-green">
              <Check className="h-3.5 w-3.5" /> Đã hoàn thành
            </span>
          )}
        </div>

        {section?.videoUrl ? (
          <div className="mt-6">
            <LessonVideoPlayer
              videoUrl={section.videoUrl}
              subtitleUrl={section.subtitleUrl}
              checkpoints={checkpoints}
              token={accessToken}
              onCheckpointAnswered={handleCheckpointAnswered}
            />
          </div>
        ) : (
          <p className="mt-6 rounded-lg border border-border bg-surface p-6 text-center text-muted">
            Bài này chưa có video.
          </p>
        )}

        {accessToken && <HomeworkMaterialsList sectionId={sectionId} token={accessToken} />}

        {accessToken && (
          <DubbingEntryLink
            sectionId={sectionId}
            token={accessToken}
            href={`/vao-hoc/${params.group}/${courseId}/${sectionId}/long-tieng`}
            videoUrl={section?.videoUrl}
          />
        )}

        {accessToken && (
          <div className="mt-6">
            <KidsVoiceRecorder sectionId={sectionId} token={accessToken} />
          </div>
        )}

        {accessToken && <VocabPracticeList sectionId={sectionId} token={accessToken} />}

        {error && <p className="mt-4 text-sm text-red">{error}</p>}

        {quizzes.length > 0 && (
          <div className="mt-6 space-y-3">
            <h2 className="text-lg font-semibold">Luyện tập</h2>
            {!allCheckpointsAnswered && (
              <p className="rounded-lg bg-accent-soft px-4 py-2.5 text-sm text-accent">
                Trả lời hết câu hỏi trong video để mở bài luyện tập.
              </p>
            )}
            {quizzes.map((q) => {
              const info = myAttempts?.get(q.id);
              const action = quizAction(q, info);
              const exhausted = action.kind === "exhausted" || action.kind === "locked";
              return (
              <div
                key={q.id}
                data-testid={`section-quiz-${q.id}`}
                className={`flex items-center justify-between gap-3 rounded-lg border bg-surface p-4 ${
                  info?.lastFinished ? "border-green/40" : "border-border"
                }`}
              >
                <div className="min-w-0">
                <span className="font-medium">
                  {q.title}
                  {q.status === "DRAFT" && (
                    <span
                      data-testid={`quiz-draft-badge-${q.id}`}
                      className="ml-2 rounded-full bg-soft px-2 py-0.5 text-[10px] font-bold text-muted"
                      title="Chỉ người soạn khóa thấy — học viên chưa thấy đề này"
                    >
                      Bản nháp
                    </span>
                  )}
                  <span className="ml-2 align-middle">
                    <QuizDoneBadge info={info} />
                  </span>
                </span>
                <QuizLastAttemptLine info={info} quiz={q} />
                <AccessLockNotice
                  locked={q.locked}
                  reasons={q.lockReasons}
                  closesAt={q.closesAt}
                  testid={`section-quiz-lock-${q.id}`}
                />
                </div>
                <button
                  type="button"
                  data-testid={`section-quiz-action-${q.id}`}
                  onClick={() => startQuiz(q.id)}
                  disabled={starting === q.id || !allCheckpointsAnswered || exhausted}
                  title={
                    action.kind === "locked"
                      ? (q.lockReasons ?? []).join("\n") || "Bài này đang khóa"
                      : exhausted
                        ? "Bạn đã dùng hết số lượt làm bài của đề này"
                        : undefined
                  }
                  className={`shrink-0 rounded-lg px-5 py-2 text-sm font-semibold ${
                    exhausted ? "cursor-not-allowed bg-soft text-faint" : "bg-accent-fill text-white disabled:opacity-60"
                  }`}
                >
                  {starting === q.id ? "Đang mở…" : action.kind === "start" ? "Luyện tập" : action.label}
                </button>
              </div>
              );
            })}
          </div>
        )}

        {quizzes.length === 0 && !isCompleted && (
          <button
            type="button"
            onClick={markComplete}
            disabled={completing}
            className="mt-6 w-full rounded-lg bg-primary-fill py-3 font-semibold text-white transition-opacity hover:opacity-90 disabled:opacity-60"
          >
            {completing ? "Đang lưu…" : "Đánh dấu đã hoàn thành"}
          </button>
        )}
      </div>
    </div>
  );
}
