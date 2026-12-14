import type {
  AdminLessonRecording,
  AdminUser,
  Announcement,
  AnswerGradingDto,
  AttemptAnswers,
  CourseAttemptRow,
  GradeHistoryEntry,
  AppNotification,
  AttemptPlayer,
  AttemptResult,
  Audience,
  AuthResponse,
  Badge,
  BulkImportResult,
  Capability,
  Category,
  ChildProfile,
  ChildProgress,
  ChildSite,
  CourseAudienceGroup,
  CourseDetail,
  CourseGradebook,
  CourseMember,
  CourseMemberBulkResult,
  EssayTemplateImportResult,
  AddMembersResult,
  BulkEnrollResult,
  BulkStatusResult,
  ClassDetail,
  ClassSummary,
  ImportRow,
  ImportUsersResult,
  LinkCourseResult,
  SectionGradebook,
  CourseProgress,
  CourseSummary,
  DistributeResult,
  DubbingCharacter,
  DubbingRecording,
  Enrollment,
  FinishRoundResult,
  MeResponse,
  GradebookRow,
  HomeworkMaterial,
  ImportSummary,
  TextImportSummary,
  CheckpointQuestion,
  RecommendedCourses,
  VideoCheckpoint,
  LeaderboardEntry,
  LessonRecording,
  MyAttemptSummary,
  PassageSummary,
  PublicStats,
  QuestionCategoryNode,
  QuestionDetail,
  QuestionSummary,
  QuestionTag,
  QuestionUpsertRequest,
  QuizDetailAdmin,
  QuizPageAdmin,
  QuizQuestionAdmin,
  QuizSummary,
  RoleAssignment,
  RoleOption,
  Section,
  AccessRules,
  StartMemoryRound,
  StartRaceRound,
  StudentSummary,
  SyncAccount,
  SyncCourseGrant,
  SystemAnalytics,
  TeacherPublic,
  TypeBreakdown,
  UserCourseGrant,
  ViolationResult,
  VocabSetSummary,
  VocabSetDetail,
  VocabRecording,
  AdminVocabRecording,
  VocabCardInput,
} from "./types";

const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://localhost:8080";

export class ApiError extends Error {
  status: number;
  details?: Record<string, string>;

  constructor(status: number, message: string, details?: Record<string, string>) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

interface RequestOptions {
  method?: string;
  body?: unknown;
  token?: string | null;
  _retried?: boolean;
}

// Bộ làm mới token, đăng ký bởi auth store (tránh vòng lặp phụ thuộc).
let tokenRefresher: (() => Promise<string | null>) | null = null;
export function configureTokenRefresher(fn: () => Promise<string | null>) {
  tokenRefresher = fn;
}

// Token đang hiệu lực, cũng do auth store đăng ký. Access token chỉ sống vài phút và được làm mới ngầm mà KHÔNG
// đổi `accessToken` mà các component đang theo dõi (xem store/auth.ts), vì mọi useEffect có `token` trong deps sẽ
// chạy lại và đặt lại state mỗi lần token đổi (mất bản nháp đang soạn, đáp án đang làm bài...). Hệ quả: token mà
// component truyền vào đây có thể đã cũ, nên luôn gửi token mới nhất thay vì token component đang cầm.
let liveTokenGetter: (() => string | null) | null = null;
export function configureLiveToken(fn: () => string | null) {
  liveTokenGetter = fn;
}
function bearerToken(token: string): string {
  return liveTokenGetter?.() ?? token;
}

export async function apiFetch<T>(
  path: string,
  { method = "GET", body, token, _retried = false }: RequestOptions = {},
): Promise<T> {
  const headers: Record<string, string> = {};
  if (body !== undefined) headers["Content-Type"] = "application/json";
  if (token) headers["Authorization"] = `Bearer ${bearerToken(token)}`;

  let res: Response;
  try {
    res = await fetch(`${API_BASE_URL}${path}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError(0, "Không thể kết nối tới máy chủ. Backend đã chạy chưa?");
  }

  // Access token hết hạn → thử làm mới bằng refresh token, gọi lại 1 lần.
  if (res.status === 401 && token && !_retried && tokenRefresher) {
    const fresh = await tokenRefresher();
    if (fresh) {
      return apiFetch<T>(path, { method, body, token: fresh, _retried: true });
    }
  }

  if (res.status === 204) return undefined as T;

  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const message =
      (data && typeof data.message === "string" && data.message) ||
      `Yêu cầu thất bại (${res.status})`;
    throw new ApiError(res.status, message, data?.details);
  }
  return data as T;
}

// ---- Auth endpoints ----

export const authApi = {
  register: (username: string, email: string, password: string, fullName: string) =>
    apiFetch<AuthResponse>("/api/auth/register", {
      method: "POST",
      body: { username, email, password, fullName },
    }),

  login: (username: string, password: string) =>
    apiFetch<AuthResponse>("/api/auth/login", {
      method: "POST",
      body: { username, password },
    }),

  refresh: (refreshToken: string) =>
    apiFetch<AuthResponse>("/api/auth/refresh", {
      method: "POST",
      body: { refreshToken },
    }),

  me: (token: string) => apiFetch<MeResponse>("/api/auth/me", { token }),

  registerParent: (username: string, email: string, password: string, fullName: string) =>
    apiFetch<AuthResponse>("/api/auth/register-parent", {
      method: "POST",
      body: { username, email, password, fullName },
    }),

  updateMe: (
    token: string,
    req: { fullName?: string; email?: string; newPassword?: string; currentPassword?: string },
  ) =>
    apiFetch<AdminUser>("/api/auth/me", {
      method: "PATCH",
      body: req,
      token,
    }),

  /** Quyền hiệu lực CỦA CHÍNH MÌNH tại 1 khóa học cụ thể — gồm cả quyền lẻ
   * gán riêng theo khóa (V47), thứ mà MeResponse.systemCapabilities không
   * bao giờ thấy (chỉ tính tại SYSTEM context). Trang gắn với 1 khóa cụ thể
   * (sửa khóa, sửa quiz trong khóa...) nên gọi thêm hàm này khi xét quyền,
   * không chỉ dựa vào systemCapabilities — nếu không, tài khoản chỉ được
   * cấp quyền lẻ ở đúng khóa đó (không có role hệ thống) sẽ luôn bị chặn. */
  myCourseCapabilities: (token: string, courseId: number) =>
    apiFetch<string[]>(`/api/auth/me/course-capabilities/${courseId}`, { token }),
};

// ---- Catalog endpoints (public reads) ----

export const catalogApi = {
  categories: () => apiFetch<Category[]>("/api/catalog/categories"),

  courses: (params?: { categoryId?: number; audienceGroup?: CourseAudienceGroup }) => {
    const q = new URLSearchParams();
    if (params?.categoryId) q.set("categoryId", String(params.categoryId));
    if (params?.audienceGroup) q.set("audienceGroup", params.audienceGroup);
    const qs = q.toString();
    return apiFetch<CourseSummary[]>(`/api/catalog/courses${qs ? `?${qs}` : ""}`);
  },

  /**
   * Chi tiết khóa học. Khóa chưa xuất bản (nháp/lưu trữ) chỉ trả cho người quản lý khóa hoặc học viên đã ghi danh —
   * nên truyền `token` khi đã đăng nhập, không thì người đang soạn khóa nháp cũng nhận 404 như khách.
   */
  course: (id: number, token?: string | null) =>
    apiFetch<CourseDetail>(`/api/catalog/courses/${id}`, token ? { token } : {}),

  examTemplates: () =>
    apiFetch<{ id: number; code: string; name: string }[]>("/api/catalog/exam-templates"),

  teachers: () => apiFetch<TeacherPublic[]>("/api/catalog/teachers"),

  stats: () => apiFetch<PublicStats>("/api/catalog/stats"),
};

// ---- Public portal ----

export const portalApi = {
  submitInquiry: (req: {
    name: string;
    email?: string;
    phone?: string;
    message?: string;
  }) => apiFetch<unknown>("/api/inquiries", { method: "POST", body: req }),
};

// ---- Catalog management (staff, cần course:manage) ----

export const catalogAdminApi = {
  createCategory: (
    token: string,
    req: {
      name: string;
      slug?: string;
      description?: string;
      examTemplateCode?: string;
      audienceGroup?: CourseAudienceGroup;
    },
  ) =>
    apiFetch<Category>("/api/admin/catalog/categories", {
      method: "POST",
      body: req,
      token,
    }),

  updateCategory: (
    token: string,
    id: number,
    req: {
      name?: string;
      description?: string;
      examTemplateCode?: string;
      audienceGroup?: CourseAudienceGroup;
    },
  ) =>
    apiFetch<Category>(`/api/admin/catalog/categories/${id}`, {
      method: "PUT",
      body: req,
      token,
    }),

  deleteCategory: (token: string, id: number) =>
    apiFetch<void>(`/api/admin/catalog/categories/${id}`, { method: "DELETE", token }),

  courses: (token: string, categoryId?: number) =>
    apiFetch<CourseSummary[]>(
      categoryId
        ? `/api/admin/catalog/courses?categoryId=${categoryId}`
        : "/api/admin/catalog/courses",
      { token },
    ),

  createCourse: (
    token: string,
    req: {
      categoryId: number;
      title: string;
      shortname: string;
      summary?: string;
      coverImageUrl?: string;
      price?: number;
      status?: string;
      descriptionHtml?: string;
      objectives?: string[];
      prerequisites?: string;
    },
  ) =>
    apiFetch<CourseDetail>("/api/admin/catalog/courses", {
      method: "POST",
      body: req,
      token,
    }),

  updateCourse: (
    token: string,
    id: number,
    req: {
      categoryId?: number;
      title?: string;
      summary?: string;
      coverImageUrl?: string;
      price?: number;
      status?: string;
      descriptionHtml?: string;
      objectives?: string[];
      prerequisites?: string;
    },
  ) =>
    apiFetch<CourseDetail>(`/api/admin/catalog/courses/${id}`, {
      method: "PUT",
      body: req,
      token,
    }),

  deleteCourse: (token: string, id: number) =>
    apiFetch<void>(`/api/admin/catalog/courses/${id}`, { method: "DELETE", token }),

  createSection: (
    token: string,
    courseId: number,
    req: {
      title: string;
      sortOrder?: number;
      videoUrl?: string;
      subtitleUrl?: string;
      shortDescription?: string;
    },
  ) =>
    apiFetch<Section>(`/api/admin/catalog/courses/${courseId}/sections`, {
      method: "POST",
      body: req,
      token,
    }),

  updateSection: (
    token: string,
    id: number,
    req: {
      title?: string;
      sortOrder?: number;
      videoUrl?: string;
      subtitleUrl?: string;
      shortDescription?: string;
      hidden?: boolean;
      /** Gửi {match, conditions: []} để bỏ mọi điều kiện. */
      accessRules?: AccessRules;
    },
  ) =>
    apiFetch<Section>(`/api/admin/catalog/sections/${id}`, {
      method: "PUT",
      body: req,
      token,
    }),

  deleteSection: (token: string, id: number) =>
    apiFetch<void>(`/api/admin/catalog/sections/${id}`, { method: "DELETE", token }),

  reorderSections: (token: string, courseId: number, sectionIds: number[]) =>
    apiFetch<void>(`/api/admin/catalog/courses/${courseId}/sections/reorder`, {
      method: "PUT",
      body: { sectionIds },
      token,
    }),

  // Điều phối bản sao độc lập của khóa học sang web con (cần course:distribute).
  distribute: (token: string, courseId: number, childSiteIds: number[]) =>
    apiFetch<DistributeResult[]>(`/api/admin/catalog/courses/${courseId}/distribute`, {
      method: "POST",
      body: { childSiteIds },
      token,
    }),
};

// ---- Quiz management (staff, cần course:manage) ----

export const quizAdminApi = {
  listBySection: (token: string, sectionId: number) =>
    apiFetch<QuizSummary[]>(`/api/admin/quizzes?sectionId=${sectionId}`, { token }),

  create: (
    token: string,
    req: {
      sectionId: number;
      title: string;
      intro?: string;
      timeLimitSeconds?: number;
      maxAttempts?: number;
      shuffleQuestions?: boolean;
      antiCheatEnabled?: boolean;
      maxViolations?: number;
      passMark?: number;
      status?: string;
      allowReviewAfterSubmit?: boolean;
      audioControlsEnabled?: boolean;
    },
  ) =>
    apiFetch<QuizDetailAdmin>("/api/admin/quizzes", {
      method: "POST",
      body: req,
      token,
    }),

  detail: (token: string, id: number) =>
    apiFetch<QuizDetailAdmin>(`/api/admin/quizzes/${id}`, { token }),

  update: (
    token: string,
    id: number,
    req: Partial<{
      title: string;
      intro: string;
      timeLimitSeconds: number;
      maxAttempts: number;
      shuffleQuestions: boolean;
      antiCheatEnabled: boolean;
      maxViolations: number;
      passMark: number;
      status: string;
      allowReviewAfterSubmit: boolean;
      audioControlsEnabled: boolean;
      accessRules: AccessRules;
      blockBrowserFind: boolean;
    }>,
  ) =>
    apiFetch<QuizDetailAdmin>(`/api/admin/quizzes/${id}`, {
      method: "PUT",
      body: req,
      token,
    }),

  remove: (token: string, id: number) =>
    apiFetch<void>(`/api/admin/quizzes/${id}`, { method: "DELETE", token }),

  importQuestions: (
    token: string,
    id: number,
    req: { questionIds: number[]; pageId?: number; mark?: number },
  ) =>
    apiFetch<QuizQuestionAdmin[]>(`/api/admin/quizzes/${id}/questions`, {
      method: "POST",
      body: req,
      token,
    }),

  removeQuestion: (token: string, quizQuestionId: number) =>
    apiFetch<void>(`/api/admin/quiz-questions/${quizQuestionId}`, {
      method: "DELETE",
      token,
    }),

  updateQuestionMark: (token: string, quizQuestionId: number, mark: number) =>
    apiFetch<QuizQuestionAdmin>(`/api/admin/quiz-questions/${quizQuestionId}`, {
      method: "PUT",
      body: { mark },
      token,
    }),

  /** Đoạn hướng dẫn dùng chung cho 1 nhóm câu hỏi Trắc nghiệm/Đúng-Sai-NG
   * liên tiếp (vd "Questions 14-19 / Do the following statements agree..."
   * + chú thích YES/NO/NOT GIVEN) — chỉ gán cho câu hỏi ĐẦU TIÊN của nhóm,
   * gắn với lượt gán câu hỏi này vào quiz này, không đụng ngân hàng câu hỏi.
   * Truyền chuỗi rỗng để gỡ (câu hỏi không còn mở đầu nhóm nào nữa). */
  updateGroupIntro: (token: string, quizQuestionId: number, groupIntro: string) =>
    apiFetch<QuizQuestionAdmin>(`/api/admin/quiz-questions/${quizQuestionId}/group-intro`, {
      method: "PATCH",
      body: { groupIntro },
      token,
    }),

  /** Chuyển 1 câu đã gắn sang Part khác (kéo-thả giữa các Part) — pageId
   * null = gỡ khỏi Part ("Chưa gán trang"). Gọi kèm reorderQuestions() ngay
   * sau để câu nằm đúng vị trí đã thả trong Part mới. */
  moveQuestionPage: (token: string, quizQuestionId: number, pageId: number | null) =>
    apiFetch<QuizQuestionAdmin>(`/api/admin/quiz-questions/${quizQuestionId}/page`, {
      method: "PATCH",
      body: { pageId },
      token,
    }),

  setPage: (
    token: string,
    id: number,
    req: { pageNumber: number; partLabel?: string; passageId?: number },
  ) =>
    apiFetch<QuizPageAdmin>(`/api/admin/quizzes/${id}/pages`, {
      method: "POST",
      body: req,
      token,
    }),

  deletePage: (token: string, pageId: number) =>
    apiFetch<void>(`/api/admin/quiz-pages/${pageId}`, {
      method: "DELETE",
      token,
    }),

  reorderQuizzes: (token: string, quizIds: number[]) =>
    apiFetch<void>(`/api/admin/quizzes/reorder`, {
      method: "PUT",
      body: { quizIds },
      token,
    }),

  reorderQuestions: (token: string, quizId: number, quizQuestionIds: number[]) =>
    apiFetch<void>(`/api/admin/quizzes/${quizId}/questions/reorder`, {
      method: "PUT",
      body: { quizQuestionIds },
      token,
    }),
};

// ---- Checkpoint câu hỏi trong video (khóa học lõi) ----

export const checkpointApi = {
  // Dùng chung 1 endpoint GET cho cả admin soạn checkpoint (bỏ qua `answered`)
  // lẫn học viên xem tiến độ — không cần endpoint đọc riêng cho admin.
  listForSection: (token: string, sectionId: number) =>
    apiFetch<VideoCheckpoint[]>(`/api/sections/${sectionId}/checkpoints`, { token }),

  getPlayerQuestion: (token: string, checkpointId: number) =>
    apiFetch<CheckpointQuestion>(`/api/checkpoints/${checkpointId}/question`, { token }),

  replaceForSection: (
    token: string,
    sectionId: number,
    checkpoints: { timestampSec: number; questionId: number; sortOrder: number }[],
  ) =>
    apiFetch<VideoCheckpoint[]>(`/api/admin/sections/${sectionId}/checkpoints`, {
      method: "PUT",
      body: { checkpoints },
      token,
    }),

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  submitAnswer: (token: string, checkpointId: number, answer: any) =>
    apiFetch<{ checkpointId: number; correct: boolean | null; autoGraded: boolean }>(
      `/api/checkpoints/${checkpointId}/answer`,
      { method: "POST", body: { answer }, token },
    ),
};

// ---- Enrollment endpoints (authenticated) ----

export const enrollmentApi = {
  enroll: (courseId: number, token: string) =>
    apiFetch<Enrollment>("/api/enrollments", {
      method: "POST",
      body: { courseId },
      token,
    }),

  mine: (token: string) => apiFetch<Enrollment[]>("/api/enrollments/me", { token }),

  forStudentAsAdmin: (token: string, userId: string) =>
    apiFetch<Enrollment[]>(`/api/enrollments/admin/${userId}`, { token }),

  enrollStudentAsAdmin: (token: string, userId: string, courseId: number) =>
    apiFetch<Enrollment>(`/api/enrollments/admin/${userId}`, {
      method: "POST",
      body: { courseId },
      token,
    }),

  /** Ghi danh nhiều tài khoản đã chọn vào 1 khóa (bỏ qua người đã ghi danh). */
  bulkEnroll: (token: string, userIds: string[], courseId: number) =>
    apiFetch<BulkEnrollResult>("/api/enrollments/bulk", {
      method: "POST",
      body: { userIds, courseId },
      token,
    }),

  unenrollAsAdmin: (token: string, enrollmentId: number) =>
    apiFetch<void>(`/api/enrollments/admin/${enrollmentId}`, {
      method: "DELETE",
      token,
    }),
};

// ---- Gợi ý khóa học (bản đơn giản, v1) ----

export const recommendationApi = {
  forMe: (token: string) =>
    apiFetch<RecommendedCourses>("/api/students/me/recommended-courses", { token }),
};

// ---- Question bank (staff, cần question:manage) ----

export const questionBankApi = {
  categories: (token: string, audience?: Audience) =>
    apiFetch<QuestionCategoryNode[]>(
      audience
        ? `/api/admin/question-bank/categories?audience=${audience}`
        : "/api/admin/question-bank/categories",
      { token },
    ),

  questions: (token: string, categoryId?: number, audience?: Audience, type?: string) => {
    const q = new URLSearchParams();
    if (categoryId) q.set("categoryId", String(categoryId));
    if (audience) q.set("audience", audience);
    if (type) q.set("type", type);
    const qs = q.toString();
    return apiFetch<QuestionSummary[]>(
      `/api/admin/question-bank/questions${qs ? `?${qs}` : ""}`,
      { token },
    );
  },

  passages: (token: string) =>
    apiFetch<PassageSummary[]>("/api/admin/question-bank/passages", { token }),

  passage: (token: string, id: number) =>
    apiFetch<PassageSummary>(`/api/admin/question-bank/passages/${id}`, { token }),

  createPassage: (
    token: string,
    req: { title: string; kind?: string; content?: string; audioUrl?: string },
  ) =>
    apiFetch<PassageSummary>("/api/admin/question-bank/passages", {
      method: "POST",
      body: req,
      token,
    }),

  updatePassage: (
    token: string,
    id: number,
    req: { title?: string; kind?: string; content?: string; audioUrl?: string },
  ) =>
    apiFetch<PassageSummary>(`/api/admin/question-bank/passages/${id}`, {
      method: "PUT",
      body: req,
      token,
    }),

  deletePassage: (token: string, id: number) =>
    apiFetch<void>(`/api/admin/question-bank/passages/${id}`, { method: "DELETE", token }),

  createCategory: (
    token: string,
    req: { name: string; parentId?: number; description?: string; audience?: Audience },
  ) =>
    apiFetch<QuestionCategoryNode>("/api/admin/question-bank/categories", {
      method: "POST",
      body: req,
      token,
    }),

  updateCategory: (
    token: string,
    id: number,
    req: { name: string; parentId?: number | null; description?: string; audience?: Audience },
  ) =>
    apiFetch<QuestionCategoryNode>(`/api/admin/question-bank/categories/${id}`, {
      method: "PUT",
      body: req,
      token,
    }),

  tags: (token: string) =>
    apiFetch<QuestionTag[]>("/api/admin/question-bank/tags", { token }),

  createTag: (token: string, name: string) =>
    apiFetch<QuestionTag>("/api/admin/question-bank/tags", {
      method: "POST",
      body: { name },
      token,
    }),

  question: (token: string, id: number) =>
    apiFetch<QuestionDetail>(`/api/admin/question-bank/questions/${id}`, { token }),

  createQuestion: (token: string, req: QuestionUpsertRequest) =>
    apiFetch<QuestionDetail>("/api/admin/question-bank/questions", {
      method: "POST",
      body: req,
      token,
    }),

  updateQuestion: (token: string, id: number, req: QuestionUpsertRequest) =>
    apiFetch<QuestionDetail>(`/api/admin/question-bank/questions/${id}`, {
      method: "PUT",
      body: req,
      token,
    }),

  /** Đổi CHỈ tên câu hỏi — updateQuestion() ở trên xóa sạch rồi tạo lại toàn
   * bộ options/clozeSubAnswers/... mỗi lần gọi (ID hoàn toàn mới cho từng
   * dòng con), dùng nó chỉ để đổi tên sẽ âm thầm làm mồ côi câu trả lời cũ
   * của học viên tham chiếu ID cũ. Endpoint riêng này chỉ đụng 1 cột name. */
  renameQuestion: (token: string, id: number, name: string) =>
    apiFetch<QuestionDetail>(`/api/admin/question-bank/questions/${id}/name`, {
      method: "PATCH",
      body: { name },
      token,
    }),

  deleteQuestion: (token: string, id: number) =>
    apiFetch<void>(`/api/admin/question-bank/questions/${id}`, { method: "DELETE", token }),

  duplicateQuestion: (token: string, id: number) =>
    apiFetch<QuestionDetail>(`/api/admin/question-bank/questions/${id}/duplicate`, {
      method: "POST",
      token,
    }),

  bulkDeleteQuestions: (token: string, ids: number[]) =>
    apiFetch<void>(`/api/admin/question-bank/questions/bulk-delete`, {
      method: "POST",
      body: { ids },
      token,
    }),

  bulkDuplicateQuestions: (token: string, ids: number[]) =>
    apiFetch<QuestionDetail[]>(`/api/admin/question-bank/questions/bulk-duplicate`, {
      method: "POST",
      body: { ids },
      token,
    }),

  exportCategory: (token: string, categoryId: number) =>
    exportCategoryZip(token, categoryId),

  importBundle: (token: string, file: File) => importBundleZip(token, file),

  importMcqText: (
    token: string,
    req: { categoryId: number; audience?: Audience; text: string },
  ) =>
    apiFetch<TextImportSummary>("/api/admin/question-bank/questions/import-text", {
      method: "POST",
      body: req,
      token,
    }),

  fixSingleAnswerMcq: (token: string) =>
    apiFetch<QuestionSummary[]>("/api/admin/question-bank/questions/fix-single-answer-mcq", {
      method: "POST",
      token,
    }),
};

// ---- Xuất/nhập ngân hàng câu hỏi (file .zip: manifest.json + ảnh/audio đính kèm) ----

async function exportCategoryZip(
  token: string,
  categoryId: number,
  _retried = false,
): Promise<Blob> {
  let res: Response;
  try {
    res = await fetch(
      `${API_BASE_URL}/api/admin/question-bank/categories/${categoryId}/export`,
      { headers: { Authorization: `Bearer ${bearerToken(token)}` } },
    );
  } catch {
    throw new ApiError(0, "Không thể kết nối tới máy chủ. Backend đã chạy chưa?");
  }

  if (res.status === 401 && !_retried && tokenRefresher) {
    const fresh = await tokenRefresher();
    if (fresh) return exportCategoryZip(fresh, categoryId, true);
  }

  if (!res.ok) {
    const data = await res.json().catch(() => null);
    const message =
      (data && typeof data.message === "string" && data.message) ||
      `Xuất câu hỏi thất bại (${res.status})`;
    throw new ApiError(res.status, message);
  }
  return res.blob();
}

async function importBundleZip(
  token: string,
  file: File,
  _retried = false,
): Promise<ImportSummary> {
  const form = new FormData();
  form.append("file", file);

  let res: Response;
  try {
    res = await fetch(`${API_BASE_URL}/api/admin/question-bank/import`, {
      method: "POST",
      headers: { Authorization: `Bearer ${bearerToken(token)}` },
      body: form,
    });
  } catch {
    throw new ApiError(0, "Không thể kết nối tới máy chủ. Backend đã chạy chưa?");
  }

  if (res.status === 401 && !_retried && tokenRefresher) {
    const fresh = await tokenRefresher();
    if (fresh) return importBundleZip(fresh, file, true);
  }

  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const message =
      (data && typeof data.message === "string" && data.message) ||
      `Nhập câu hỏi thất bại (${res.status})`;
    throw new ApiError(res.status, message, data?.details);
  }
  return data as ImportSummary;
}

/** Nhập khung trả lời Essay từ .mbz: xem trước (tải tệp lên) → áp dụng theo planId (không tải lại tệp). */
export const essayTemplateImportApi = {
  preview: (token: string, courseId: number, file: File) => essayTemplatePreview(token, courseId, file),

  apply: (token: string, courseId: number, planId: string) =>
    apiFetch<EssayTemplateImportResult>(`/api/admin/courses/${courseId}/essay-templates/apply`, {
      method: "POST",
      body: { planId },
      token,
    }),
};

async function essayTemplatePreview(
  token: string,
  courseId: number,
  file: File,
  _retried = false,
): Promise<EssayTemplateImportResult> {
  const form = new FormData();
  form.append("file", file);
  let res: Response;
  try {
    res = await fetch(`${API_BASE_URL}/api/admin/courses/${courseId}/essay-templates/mbz-preview`, {
      method: "POST",
      headers: { Authorization: `Bearer ${bearerToken(token)}` },
      body: form,
    });
  } catch {
    throw new ApiError(0, "Không thể kết nối tới máy chủ. Backend đã chạy chưa?");
  }
  if (res.status === 401 && !_retried && tokenRefresher) {
    const fresh = await tokenRefresher();
    if (fresh) return essayTemplatePreview(fresh, courseId, file, true);
  }
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const message =
      (data && typeof data.message === "string" && data.message) || `Đọc tệp .mbz thất bại (${res.status})`;
    throw new ApiError(res.status, message, data?.details);
  }
  return data as EssayTemplateImportResult;
}

// ---- Quiz player ----

export const quizApi = {
  courseQuizzes: (courseId: number, token: string) =>
    apiFetch<QuizSummary[]>(`/api/courses/${courseId}/quizzes`, { token }),

  start: (quizId: number, token: string) =>
    apiFetch<AttemptPlayer>(`/api/quizzes/${quizId}/attempts`, {
      method: "POST",
      token,
    }),

  getAttempt: (attemptId: number, token: string) =>
    apiFetch<AttemptPlayer>(`/api/attempts/${attemptId}`, { token }),

  saveAnswer: (
    attemptId: number,
    quizQuestionId: number,
    response: unknown,
    token: string,
  ) =>
    apiFetch<void>(`/api/attempts/${attemptId}/answers`, {
      method: "PATCH",
      body: { quizQuestionId, response },
      token,
    }),

  logEvent: (attemptId: number, eventType: string, detail: string, token: string) =>
    apiFetch<ViolationResult>(`/api/attempts/${attemptId}/logs`, {
      method: "POST",
      body: { eventType, detail },
      token,
    }),

  submit: (attemptId: number, token: string) =>
    apiFetch<AttemptResult>(`/api/attempts/${attemptId}/submit`, {
      method: "POST",
      token,
    }),

  result: (attemptId: number, token: string) =>
    apiFetch<AttemptResult>(`/api/attempts/${attemptId}/result`, { token }),

  myAttempts: (token: string) =>
    apiFetch<MyAttemptSummary[]>(`/api/attempts/me`, { token }),
};

// ---- Gradebook & reports ----

export const gradebookApi = {
  me: (token: string, courseId?: number) =>
    apiFetch<GradebookRow[]>(
      courseId ? `/api/gradebook/me?courseId=${courseId}` : "/api/gradebook/me",
      { token },
    ),

  forStudentAsAdmin: (token: string, userId: string, courseId?: number) =>
    apiFetch<GradebookRow[]>(
      courseId
        ? `/api/admin/students/${userId}/gradebook?courseId=${courseId}`
        : `/api/admin/students/${userId}/gradebook`,
      { token },
    ),

  forMyStudent: (token: string, studentId: string, courseId?: number) =>
    apiFetch<GradebookRow[]>(
      courseId
        ? `/api/teacher/roster/students/${studentId}/gradebook?courseId=${courseId}`
        : `/api/teacher/roster/students/${studentId}/gradebook`,
      { token },
    ),

  wrongTypesAsAdmin: (token: string, userId: string) =>
    apiFetch<TypeBreakdown[]>(`/api/admin/students/${userId}/wrong-answer-types`, { token }),

  wrongTypesForMyStudent: (token: string, studentId: string) =>
    apiFetch<TypeBreakdown[]>(
      `/api/teacher/roster/students/${studentId}/wrong-answer-types`,
      { token },
    ),
};

export const gradingAdminApi = {
  answersForGrading: (token: string, attemptId: number) =>
    apiFetch<AnswerGradingDto[]>(`/api/admin/attempts/${attemptId}/answers`, { token }),

  gradeAnswer: (
    token: string,
    attemptId: number,
    answerId: number,
    req: { awardedMark: number; reason?: string; feedback?: string },
  ) =>
    apiFetch<AttemptResult>(`/api/admin/attempts/${attemptId}/answers/${answerId}/grade`, {
      method: "PATCH",
      body: req,
      token,
    }),

  /** Nhật ký chấm/sửa điểm của 1 lượt làm (ai, lúc nào, câu nào, điểm cũ → mới, nhận xét). */
  history: (token: string, attemptId: number) =>
    apiFetch<GradeHistoryEntry[]>(`/api/admin/attempts/${attemptId}/grade-history`, { token }),

  /** Đề + bài làm của nhiều lượt cùng lúc (tối đa 300) — xuất CSV kèm bài làm. */
  answersBulk: (token: string, attemptIds: number[]) =>
    apiFetch<AttemptAnswers[]>(`/api/admin/attempts/answers-bulk`, {
      method: "POST",
      body: { attemptIds },
      token,
    }),
};

/** Thành viên 1 khóa: vai trò TRONG khóa (Học viên/Giáo viên) + gỡ ghi danh — bảng "Học viên đăng ký". */
export const courseMembersApi = {
  list: (token: string, courseId: number) =>
    apiFetch<CourseMember[]>(`/api/courses/${courseId}/members`, { token }),

  setRole: (token: string, courseId: number, userId: string, role: "student" | "teacher") =>
    apiFetch<CourseMember>(`/api/courses/${courseId}/members/${userId}/role`, {
      method: "PUT",
      body: { role },
      token,
    }),

  remove: (token: string, courseId: number, userId: string) =>
    apiFetch<void>(`/api/courses/${courseId}/members/${userId}`, { method: "DELETE", token }),

  setRoleBulk: (token: string, courseId: number, userIds: string[], role: "student" | "teacher") =>
    apiFetch<CourseMemberBulkResult>(`/api/courses/${courseId}/members/bulk-role`, {
      method: "POST",
      body: { userIds, role },
      token,
    }),

  removeBulk: (token: string, courseId: number, userIds: string[]) =>
    apiFetch<CourseMemberBulkResult>(`/api/courses/${courseId}/members/bulk-remove`, {
      method: "POST",
      body: { userIds },
      token,
    }),
};

export const reportApi = {
  analytics: (token: string) =>
    apiFetch<SystemAnalytics>("/api/admin/analytics", { token }),

  courseGradebook: (token: string, courseId: number) =>
    apiFetch<CourseGradebook>(`/api/admin/courses/${courseId}/gradebook`, { token }),

  /** Mọi lượt làm bài của mọi tài khoản trong khóa (không chỉ lượt điểm cao nhất). */
  courseAttempts: (token: string, courseId: number) =>
    apiFetch<CourseAttemptRow[]>(`/api/admin/courses/${courseId}/attempts`, { token }),

  sectionGradebook: (token: string, courseId: number, sectionId: number) =>
    apiFetch<SectionGradebook>(
      `/api/admin/courses/${courseId}/sections/${sectionId}/gradebook`,
      { token },
    ),
};

// ---- Roster giáo viên–học sinh ----

export const rosterApi = {
  assign: (token: string, teacherId: string, studentIds: string[]) =>
    apiFetch<void>("/api/admin/roster/assign", {
      method: "POST",
      body: { teacherId, studentIds },
      token,
    }),

  unassign: (token: string, teacherId: string, studentId: string) =>
    apiFetch<void>(`/api/admin/roster/${teacherId}/${studentId}`, {
      method: "DELETE",
      token,
    }),

  forTeacher: (token: string, teacherId: string) =>
    apiFetch<StudentSummary[]>(`/api/admin/roster?teacherId=${teacherId}`, { token }),

  myStudents: (token: string) =>
    apiFetch<StudentSummary[]>("/api/teacher/roster/students", { token }),

  enrollStudent: (token: string, studentId: string, courseId: number) =>
    apiFetch<Enrollment>(`/api/teacher/roster/students/${studentId}/enroll`, {
      method: "POST",
      body: { courseId },
      token,
    }),
};

// ---- Admin tools ----

export const configApi = {
  getPublic: () => apiFetch<Record<string, string>>("/api/config/public"),
  getAll: (token: string) =>
    apiFetch<Record<string, string>>("/api/admin/config", { token }),
  update: (token: string, updates: Record<string, string>) =>
    apiFetch<Record<string, string>>("/api/admin/config", {
      method: "PUT",
      body: updates,
      token,
    }),
};

export const announcementApi = {
  active: (token: string) => apiFetch<Announcement[]>("/api/announcements", { token }),
  adminList: (token: string) =>
    apiFetch<Announcement[]>("/api/admin/announcements", { token }),
  create: (
    token: string,
    req: { title: string; body?: string; level?: string; active?: boolean },
  ) =>
    apiFetch<Announcement>("/api/admin/announcements", {
      method: "POST",
      body: req,
      token,
    }),
  remove: (token: string, id: number) =>
    apiFetch<void>(`/api/admin/announcements/${id}`, { method: "DELETE", token }),
};

export const notificationApi = {
  me: (token: string) => apiFetch<AppNotification[]>("/api/notifications/me", { token }),
  unreadCount: (token: string) =>
    apiFetch<{ count: number }>("/api/notifications/unread-count", { token }),
  markRead: (token: string, id: number) =>
    apiFetch<void>(`/api/notifications/${id}/read`, { method: "POST", token }),
  markAllRead: (token: string) =>
    apiFetch<void>("/api/notifications/read-all", { method: "POST", token }),
  broadcast: (token: string, req: { title: string; body?: string; link?: string }) =>
    apiFetch<{ recipients: number }>("/api/admin/notifications/broadcast", {
      method: "POST",
      body: req,
      token,
    }),
};

export const adminUserApi = {
  /** Nhập từ file Excel/CSV (đã đọc ở trình duyệt, tối đa 200 dòng mỗi lần). Mật khẩu do hệ thống tự sinh, trả về 1 lần. */
  importFile: (token: string, req: { rows: ImportRow[]; classId?: number; courseId?: number }) =>
    apiFetch<ImportUsersResult>("/api/admin/users/import", {
      method: "POST",
      body: req,
      token,
    }),

  bulk: (
    token: string,
    users: { email: string; fullName: string; password?: string }[],
  ) =>
    apiFetch<BulkImportResult>("/api/admin/users/bulk", {
      method: "POST",
      body: { users },
      token,
    }),
};

// ---- Sổ quản lý web con (cần course:distribute, chỉ web tổng) ----

export const childSiteAdminApi = {
  list: (token: string) => apiFetch<ChildSite[]>("/api/admin/child-sites", { token }),

  create: (token: string, req: { name: string; baseUrl: string }) =>
    apiFetch<ChildSite>("/api/admin/child-sites", {
      method: "POST",
      body: req,
      token,
    }),

  update: (
    token: string,
    id: number,
    req: { name?: string; baseUrl?: string; active?: boolean },
  ) =>
    apiFetch<ChildSite>(`/api/admin/child-sites/${id}`, {
      method: "PUT",
      body: req,
      token,
    }),

  remove: (token: string, id: number) =>
    apiFetch<void>(`/api/admin/child-sites/${id}`, { method: "DELETE", token }),
};

/** Web tổng xem/sửa role + quyền lẻ theo khóa của tài khoản ĐANG TỒN TẠI ở
 * 1 web con cụ thể (cần childsite:manage-accounts, tách khỏi
 * course:distribute — xem V49). Tài khoản vẫn do web con tự tạo, API này
 * chỉ điều khiển role/quyền, không tạo/xóa tài khoản. */
export const remoteAccountApi = {
  list: (token: string, siteId: number, search?: string) =>
    apiFetch<SyncAccount[]>(
      `/api/admin/child-sites/${siteId}/accounts${search ? `?search=${encodeURIComponent(search)}` : ""}`,
      { token },
    ),

  courseGrants: (token: string, siteId: number, userId: string) =>
    apiFetch<SyncCourseGrant[]>(
      `/api/admin/child-sites/${siteId}/accounts/${userId}/course-grants`,
      { token },
    ),

  assignRole: (token: string, siteId: number, userId: string, roleShortname: string) =>
    apiFetch<void>(`/api/admin/child-sites/${siteId}/accounts/${userId}/roles`, {
      method: "POST",
      body: { roleShortname },
      token,
    }),

  revokeRole: (token: string, siteId: number, userId: string, roleShortname: string) =>
    apiFetch<void>(
      `/api/admin/child-sites/${siteId}/accounts/${userId}/roles/${encodeURIComponent(roleShortname)}`,
      { method: "DELETE", token },
    ),

  setCourseGrants: (
    token: string,
    siteId: number,
    userId: string,
    courseShortname: string,
    capabilities: string[],
  ) =>
    apiFetch<void>(`/api/admin/child-sites/${siteId}/accounts/${userId}/course-grants`, {
      method: "PUT",
      body: { courseShortname, capabilities },
      token,
    }),
};

// ---- Quản lý tài khoản & vai trò (cần user:manage / role:assign) ----

export const usersAdminApi = {
  list: (token: string, search?: string) =>
    apiFetch<AdminUser[]>(
      search ? `/api/admin/users?search=${encodeURIComponent(search)}` : "/api/admin/users",
      { token },
    ),

  roles: (token: string) => apiFetch<RoleOption[]>("/api/admin/roles", { token }),

  createUser: (
    token: string,
    req: {
      username: string;
      email: string;
      password: string;
      fullName: string;
      roleShortname?: string;
    },
  ) =>
    apiFetch<AdminUser>("/api/admin/users", {
      method: "POST",
      body: req,
      token,
    }),

  update: (
    token: string,
    userId: string,
    req: { fullName?: string; email?: string; newPassword?: string; status?: string },
  ) =>
    apiFetch<AdminUser>(`/api/admin/users/${userId}`, {
      method: "PATCH",
      body: req,
      token,
    }),

  /** Khóa (SUSPENDED) / mở khóa (ACTIVE) nhiều tài khoản cùng lúc. */
  bulkStatus: (token: string, userIds: string[], status: "ACTIVE" | "SUSPENDED") =>
    apiFetch<BulkStatusResult>("/api/admin/users/bulk-status", {
      method: "PATCH",
      body: { userIds, status },
      token,
    }),

  assignRole: (
    token: string,
    req: { userId: string; roleShortname: string; contextId?: number },
  ) =>
    apiFetch<RoleAssignment>("/api/admin/role-assignments", {
      method: "POST",
      body: req,
      token,
    }),

  revokeRole: (token: string, assignmentId: number) =>
    apiFetch<void>(`/api/admin/role-assignments/${assignmentId}`, {
      method: "DELETE",
      token,
    }),

  /** Toàn bộ quyền lẻ (14 quyền, kèm mô tả) — cho màn tick chọn theo khóa học. */
  capabilities: (token: string) =>
    apiFetch<Capability[]>("/api/admin/capabilities", { token }),

  /** Quyền lẻ theo khóa học mà 1 tài khoản đang có, không qua role — xem
   * user_capability_grants (V47). */
  courseGrants: (token: string, userId: string) =>
    apiFetch<UserCourseGrant[]>(`/api/admin/users/${userId}/course-grants`, { token }),

  /** Thay TOÀN BỘ quyền lẻ của user tại khóa học này bằng đúng danh sách
   * capabilities (mảng rỗng = gỡ hết) — khớp UX tick checkbox rồi lưu 1 lần. */
  setCourseGrants: (token: string, userId: string, courseId: number, capabilities: string[]) =>
    apiFetch<UserCourseGrant[]>(`/api/admin/users/${userId}/course-grants/${courseId}`, {
      method: "PUT",
      body: { capabilities },
      token,
    }),

  clearCourseGrants: (token: string, userId: string, courseId: number) =>
    apiFetch<void>(`/api/admin/users/${userId}/course-grants/${courseId}`, {
      method: "DELETE",
      token,
    }),
};

// ---- Media upload (ảnh cho rich-text + ảnh đại diện khóa học) ----

async function uploadMedia(
  endpoint: string,
  failMessage: string,
  token: string,
  file: File,
  _retried = false,
): Promise<{ url: string }> {
  const form = new FormData();
  form.append("file", file);

  let res: Response;
  try {
    res = await fetch(`${API_BASE_URL}${endpoint}`, {
      method: "POST",
      headers: { Authorization: `Bearer ${bearerToken(token)}` },
      body: form,
    });
  } catch {
    throw new ApiError(0, "Không thể kết nối tới máy chủ. Backend đã chạy chưa?");
  }

  if (res.status === 401 && !_retried && tokenRefresher) {
    const fresh = await tokenRefresher();
    if (fresh) return uploadMedia(endpoint, failMessage, fresh, file, true);
  }

  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const message =
      (data && typeof data.message === "string" && data.message) || `${failMessage} (${res.status})`;
    throw new ApiError(res.status, message, data?.details);
  }
  return data;
}

export const mediaApi = {
  uploadImage: (token: string, file: File) =>
    uploadMedia("/api/admin/media/images", "Tải ảnh thất bại", token, file),
  uploadAudio: (token: string, file: File) =>
    uploadMedia("/api/admin/media/audio", "Tải audio thất bại", token, file),
  uploadVideo: (token: string, file: File) =>
    uploadMedia("/api/admin/media/videos", "Tải video thất bại", token, file),
  uploadSubtitle: (token: string, file: File) =>
    uploadMedia("/api/admin/media/subtitles", "Tải phụ đề thất bại", token, file),
  uploadAudioAsStudent: (token: string, file: File) =>
    uploadMedia("/api/media/audio", "Tải audio thất bại", token, file),
  uploadVideoAsStudent: (token: string, file: File) =>
    uploadMedia("/api/media/video", "Tải video thất bại", token, file),
};

// ---- Phụ huynh & hồ sơ con ----

export const familyApi = {
  children: (token: string) => apiFetch<ChildProfile[]>("/api/family/children", { token }),

  createChild: (token: string, fullName: string) =>
    apiFetch<ChildProfile>("/api/family/children", {
      method: "POST",
      body: { fullName },
      token,
    }),

  deleteChild: (token: string, childId: string) =>
    apiFetch<void>(`/api/family/children/${childId}`, { method: "DELETE", token }),

  switchToChild: (token: string, childId: string) =>
    apiFetch<AuthResponse>(`/api/family/children/${childId}/switch`, {
      method: "POST",
      token,
    }),

  childProgress: (token: string, childId: string) =>
    apiFetch<ChildProgress>(`/api/family/children/${childId}/progress`, { token }),
};

// ---- Tiến độ học ----

export const progressApi = {
  courseProgress: (courseId: number, token: string) =>
    apiFetch<CourseProgress>(`/api/progress/courses/${courseId}`, { token }),

  markComplete: (sectionId: number, token: string) =>
    apiFetch<void>(`/api/progress/sections/${sectionId}/complete`, {
      method: "POST",
      token,
    }),
};

// ---- Ghi âm luyện nói (Phase 15) ----

export const recordingApi = {
  list: (sectionId: number, token: string) =>
    apiFetch<LessonRecording[]>(`/api/recordings/sections/${sectionId}`, { token }),

  save: (sectionId: number, audioUrl: string, token: string) =>
    apiFetch<LessonRecording>(`/api/recordings/sections/${sectionId}`, {
      method: "POST",
      body: { audioUrl },
      token,
    }),

  remove: (recordingId: number, token: string) =>
    apiFetch<void>(`/api/recordings/${recordingId}`, { method: "DELETE", token }),
};

// ---- Giáo viên chấm sao bản ghi âm luyện nói ----

export const recordingAdminApi = {
  listForSection: (token: string, sectionId: number) =>
    apiFetch<AdminLessonRecording[]>(`/api/admin/recordings/sections/${sectionId}`, { token }),

  rate: (token: string, recordingId: number, starRating: number) =>
    apiFetch<void>(`/api/admin/recordings/${recordingId}/rating`, {
      method: "PUT",
      body: { starRating },
      token,
    }),
};

// ---- Luyện từ vựng & phát âm (di trú H5P) ----

export const vocabApi = {
  listSets: (sectionId: number, token: string) =>
    apiFetch<VocabSetSummary[]>(`/api/vocab/sections/${sectionId}`, { token }),

  getSet: (setId: number, token: string) =>
    apiFetch<VocabSetDetail>(`/api/vocab/sets/${setId}`, { token }),

  saveRecording: (cardId: number, audioUrl: string, token: string) =>
    apiFetch<VocabRecording>(`/api/vocab/cards/${cardId}/recordings`, {
      method: "POST",
      body: { audioUrl },
      token,
    }),

  myRecordings: (cardId: number, token: string) =>
    apiFetch<VocabRecording[]>(`/api/vocab/cards/${cardId}/recordings`, { token }),

  deleteRecording: (recordingId: number, token: string) =>
    apiFetch<void>(`/api/vocab/recordings/${recordingId}`, { method: "DELETE", token }),
};

export const vocabAdminApi = {
  listSets: (token: string, sectionId: number) =>
    apiFetch<VocabSetSummary[]>(`/api/admin/vocab/sections/${sectionId}/sets`, { token }),

  createSet: (token: string, sectionId: number, title: string, cards: VocabCardInput[]) =>
    apiFetch<VocabSetDetail>(`/api/admin/vocab/sections/${sectionId}/sets`, {
      method: "POST",
      body: { title, cards },
      token,
    }),

  getSet: (token: string, setId: number) =>
    apiFetch<VocabSetDetail>(`/api/admin/vocab/sets/${setId}`, { token }),

  deleteSet: (token: string, setId: number) =>
    apiFetch<void>(`/api/admin/vocab/sets/${setId}`, { method: "DELETE", token }),

  recordingsForSet: (token: string, setId: number) =>
    apiFetch<AdminVocabRecording[]>(`/api/admin/vocab/sets/${setId}/recordings`, { token }),

  rate: (token: string, recordingId: number, starRating: number) =>
    apiFetch<void>(`/api/admin/vocab/recordings/${recordingId}/rating`, {
      method: "PUT",
      body: { starRating },
      token,
    }),
};

// ---- Tài liệu bài tập về nhà (Phase 21) ----

export const homeworkApi = {
  list: (sectionId: number, token: string) =>
    apiFetch<HomeworkMaterial[]>(`/api/homework-materials/sections/${sectionId}`, { token }),
};

export const homeworkAdminApi = {
  create: (
    token: string,
    sectionId: number,
    data: { mediaType: "AUDIO" | "VIDEO"; url: string; label?: string | null },
  ) =>
    apiFetch<HomeworkMaterial>(`/api/admin/homework-materials/sections/${sectionId}`, {
      method: "POST",
      body: data,
      token,
    }),

  remove: (token: string, id: number) =>
    apiFetch<void>(`/api/admin/homework-materials/${id}`, { method: "DELETE", token }),
};

// ---- Lồng tiếng nhân vật (Phase 16) ----

export const dubbingApi = {
  characters: (token: string, sectionId: number) =>
    apiFetch<DubbingCharacter[]>(`/api/dubbing/sections/${sectionId}/characters`, { token }),

  saveRecording: (token: string, segmentId: number, audioUrl: string) =>
    apiFetch<DubbingRecording>(`/api/dubbing/segments/${segmentId}/recordings`, {
      method: "POST",
      body: { audioUrl },
      token,
    }),

  myRecordings: (token: string, sectionId: number) =>
    apiFetch<DubbingRecording[]>(`/api/dubbing/sections/${sectionId}/my-recordings`, { token }),

  deleteRecording: (token: string, id: number) =>
    apiFetch<void>(`/api/dubbing/recordings/${id}`, { method: "DELETE", token }),
};

export const dubbingAdminApi = {
  createCharacter: (token: string, sectionId: number, name: string) =>
    apiFetch<DubbingCharacter>(`/api/admin/dubbing/sections/${sectionId}/characters`, {
      method: "POST",
      body: { name },
      token,
    }),

  deleteCharacter: (token: string, id: number) =>
    apiFetch<void>(`/api/admin/dubbing/characters/${id}`, { method: "DELETE", token }),

  addSegment: (token: string, characterId: number, startSeconds: number, endSeconds: number) =>
    apiFetch<{ id: number; startSeconds: number; endSeconds: number }>(
      `/api/admin/dubbing/characters/${characterId}/segments`,
      {
        method: "POST",
        body: { startSeconds, endSeconds },
        token,
      },
    ),

  deleteSegment: (token: string, id: number) =>
    apiFetch<void>(`/api/admin/dubbing/segments/${id}`, { method: "DELETE", token }),
};

// ---- Game hóa (Phase 19) ----

export const gameApi = {
  categories: (token: string) => apiFetch<QuestionCategoryNode[]>("/api/game/categories", { token }),

  memoryRound: (token: string, categoryId?: number, pairCount?: number) => {
    const params = new URLSearchParams();
    if (categoryId !== undefined) params.set("categoryId", String(categoryId));
    if (pairCount !== undefined) params.set("pairCount", String(pairCount));
    const qs = params.toString();
    return apiFetch<StartMemoryRound>(`/api/game/memory/round${qs ? `?${qs}` : ""}`, { token });
  },

  raceRound: (token: string, categoryId?: number, questionCount?: number) => {
    const params = new URLSearchParams();
    if (categoryId !== undefined) params.set("categoryId", String(categoryId));
    if (questionCount !== undefined) params.set("questionCount", String(questionCount));
    const qs = params.toString();
    return apiFetch<StartRaceRound>(`/api/game/race/round${qs ? `?${qs}` : ""}`, { token });
  },

  checkRaceAnswer: (
    token: string,
    roundId: number,
    questionId: number,
    selectedOptionId: number | null,
  ) =>
    apiFetch<{ correct: boolean }>("/api/game/race/check", {
      method: "POST",
      body: { roundId, questionId, selectedOptionId },
      token,
    }),

  /** Thay awardPoints cũ — không còn gửi số điểm tự tính lên nữa, server tự
   * tính từ đúng lượt roundId rồi trả lại điểm thật (Phase 19 V51). */
  finishRound: (token: string, roundId: number, reason: string) =>
    apiFetch<FinishRoundResult>(`/api/game/rounds/${roundId}/finish`, {
      method: "POST",
      body: { reason },
      token,
    }),

  leaderboard: (token: string, limit = 10) =>
    apiFetch<LeaderboardEntry[]>(`/api/game/leaderboard?limit=${limit}`, { token }),

  badges: (token: string) => apiFetch<Badge[]>("/api/game/badges", { token }),
};

export const classApi = {
  list: (token: string, courseId?: number) =>
    apiFetch<ClassSummary[]>(
      courseId ? `/api/admin/classes?courseId=${courseId}` : "/api/admin/classes",
      { token },
    ),

  detail: (token: string, id: number) =>
    apiFetch<ClassDetail>(`/api/admin/classes/${id}`, { token }),

  create: (token: string, req: { name: string; description?: string }) =>
    apiFetch<ClassSummary>("/api/admin/classes", { method: "POST", body: req, token }),

  update: (token: string, id: number, req: { name: string; description?: string }) =>
    apiFetch<ClassSummary>(`/api/admin/classes/${id}`, { method: "PUT", body: req, token }),

  remove: (token: string, id: number) =>
    apiFetch<void>(`/api/admin/classes/${id}`, { method: "DELETE", token }),

  addMembers: (token: string, id: number, userIds: string[]) =>
    apiFetch<AddMembersResult>(`/api/admin/classes/${id}/members`, {
      method: "POST",
      body: { userIds },
      token,
    }),

  removeMember: (token: string, id: number, userId: string) =>
    apiFetch<void>(`/api/admin/classes/${id}/members/${userId}`, { method: "DELETE", token }),

  linkCourse: (token: string, id: number, courseId: number) =>
    apiFetch<LinkCourseResult>(`/api/admin/classes/${id}/courses`, {
      method: "POST",
      body: { courseId },
      token,
    }),

  unlinkCourse: (token: string, id: number, courseId: number) =>
    apiFetch<void>(`/api/admin/classes/${id}/courses/${courseId}`, { method: "DELETE", token }),
};
