export interface User {
  id: string;
  username: string;
  email: string;
  fullName: string;
  status: "ACTIVE" | "SUSPENDED" | "PENDING";
}

export interface RoleAssignment {
  id: number;
  roleShortname: string;
  roleName: string;
  contextType: "SYSTEM" | "CATEGORY" | "COURSE" | "QUIZ";
  contextId: number;
  instanceId: number | null;
}

export interface AuthResponse {
  accessToken: string;
  refreshToken: string;
  tokenType: string;
  expiresIn: number;
  user: User;
}

export interface MeResponse {
  user: User;
  roleAssignments: RoleAssignment[];
  systemCapabilities: string[];
  isMaster: boolean;
}

// ---- Web con (chỉ web tổng dùng) ----

export interface ChildSite {
  id: number;
  name: string;
  baseUrl: string;
  apiKey: string;
  active: boolean;
  createdAt: string;
}

export interface DistributeResult {
  childSiteId: number;
  childSiteName: string | null;
  success: boolean;
  message: string | null;
  warnings: string[];
}

/** 1 tài khoản ĐANG TỒN TẠI ở web con (tài khoản do web con tự tạo — xem
 * V49), kèm role hệ thống hiện có. Chỉ mang định danh ổn định giữa 2 hệ
 * thống (role shortname), không mang id số cục bộ nào của web con. */
export interface SyncAccount {
  userId: string;
  username: string;
  email: string;
  fullName: string;
  status: string;
  roleShortnames: string[];
}

/** Quyền lẻ theo 1 khóa học cụ thể của 1 tài khoản web con — khớp theo
 * courseShortname (không phải id cục bộ, khác hẳn giữa 2 hệ thống). */
export interface SyncCourseGrant {
  courseShortname: string;
  courseTitle: string;
  capabilities: string[];
}

// ---- Catalog (Giai đoạn 2) ----

export interface ExamTemplateSummary {
  id: number;
  code: string;
  name: string;
}

export type CourseAudienceGroup = "TRE_EM" | "TIEU_HOC" | "IELTS";

export type Audience = "IELTS" | "KIDS";

export interface Category {
  id: number;
  name: string;
  slug: string;
  description: string | null;
  examTemplate: ExamTemplateSummary | null;
  contextId: number | null;
  audienceGroup: CourseAudienceGroup;
}

export interface CourseSummary {
  id: number;
  title: string;
  shortname: string;
  summary: string | null;
  status: string;
  coverImageUrl: string | null;
  price: number;
  categoryId: number;
  categoryName: string;
  audienceGroup: CourseAudienceGroup;
  enrolledCount: number;
}

export interface Section {
  id: number;
  title: string;
  sortOrder: number;
  videoUrl: string | null;
  subtitleUrl: string | null;
  shortDescription: string | null;
  hidden: boolean;
  /** Điều kiện mở/khóa — chỉ có khi người xem sửa được khóa. */
  accessRules?: AccessRules | null;
  /** Kết quả xét điều kiện cho học viên đang xem. */
  locked?: boolean;
  lockReasons?: string[];
  closesAt?: string | null;
}

/** Điều kiện mở/khóa buổi học / bài quiz (giống "Restrict access" của Moodle). */
export type AccessMatch = "ALL" | "ANY";
export type AccessUserField = "EMAIL" | "USERNAME" | "FULL_NAME" | "CLASS";
export type AccessUserOp =
  | "CONTAINS"
  | "NOT_CONTAINS"
  | "EQUALS"
  | "NOT_EQUALS"
  | "STARTS_WITH"
  | "ENDS_WITH";
export type AccessCondition =
  | { type: "DATE_FROM"; at: string }
  | { type: "DATE_UNTIL"; at: string }
  | {
      type: "SCORE";
      quizId: number;
      min?: string | null;
      max?: string | null;
      unit: "POINTS" | "PERCENT";
    }
  | { type: "QUIZ_DONE"; quizId: number }
  | { type: "USER"; field: AccessUserField; op: AccessUserOp; value: string }
  | { type: "GROUP"; match: AccessMatch; conditions: AccessCondition[] };
export interface AccessRules {
  match: AccessMatch;
  hideWhenLocked?: boolean;
  conditions: AccessCondition[];
}

export interface VideoCheckpoint {
  id: number | null;
  sectionId: number | null;
  timestampSec: number;
  questionId: number;
  sortOrder: number;
  answered: boolean;
}

export interface SkillBreakdown {
  skill: string;
  correctCount: number;
  wrongCount: number;
}

export interface RecommendedCourses {
  courses: CourseSummary[];
  averageBandScore: number | null;
  note: string;
  skillBreakdown: SkillBreakdown[];
  weakestSkill: string | null;
}

export interface CheckpointQuestion {
  questionId: number;
  type: string;
  name: string;
  stem: string | null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  settings: any;
  options: PlayerOption[];
  matchingPairs: PlayerMatchingPair[];
  matchingRightPool: PlayerMatchingOption[];
  dragItems: PlayerDragItem[];
  dragZones: PlayerDragZone[];
  clozeSubAnswers: PlayerClozeSubAnswer[];
  gridColumns: PlayerGridColumn[];
  gridRows: PlayerGridRow[];
  audience: Audience | null;
}

export interface CourseDetail extends CourseSummary {
  examTemplateCode: string | null;
  contextId: number | null;
  sections: Section[];
  descriptionHtml: string | null;
  objectives: string[];
  prerequisites: string | null;
  /** Người xem đã được ghi danh (hoặc phụ trách khóa) — false thì chỉ có giới thiệu + tên các buổi, không có video. */
  canAccessContent: boolean;
}

export interface Enrollment {
  id: number;
  courseId: number;
  courseTitle: string;
  status: "ACTIVE" | "COMPLETED" | "CANCELLED";
  progressPct: number;
  enrolledAt: string;
}

// ---- Question bank (Giai đoạn 3) ----

export interface QuestionCategoryNode {
  id: number;
  name: string;
  parentId: number | null;
  description: string | null;
  audience: Audience;
}

export interface QuestionSummary {
  id: number;
  type: string;
  name: string;
  categoryId: number;
  categoryName: string;
  passageId: number | null;
  defaultMark: number;
  tags: string[];
}

export interface QuestionOption {
  id: number | null;
  content: string;
  correct: boolean;
  feedback: string | null;
  sortOrder: number;
}

export interface QuestionMatchingPair {
  id: number | null;
  leftItem: string;
  rightItem: string;
  sortOrder: number;
  leftImageUrl?: string | null;
  rightImageUrl?: string | null;
}

export interface QuestionDragItem {
  id: number | null;
  content: string;
  correctTarget: string;
  sortOrder: number;
}

export interface QuestionDragZone {
  id: number | null;
  label: string;
  x: number;
  y: number;
  width: number;
  height: number;
  sortOrder: number;
}

export interface QuestionClozeSubAnswer {
  id: number | null;
  subIndex: number;
  subType: string;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  acceptedAnswers: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  options: any;
  sortOrder: number;
  caseSensitive: boolean;
}

export interface QuestionGridColumn {
  id: number | null;
  label: string;
  /** Chú giải riêng cho cột (vd "The alone condition") — hiện trong bảng
   * chú giải SAU lưới chấm điểm, tách khỏi stem. Rỗng = không có chú giải. */
  description: string | null;
  sortOrder: number;
}

export interface QuestionGridRow {
  id: number | null;
  rowText: string;
  correctColumnLabel: string;
  sortOrder: number;
}

export interface QuestionDetail {
  id: number;
  type: string;
  name: string;
  stem: string | null;
  categoryId: number;
  categoryName: string;
  passageId: number | null;
  passageTitle: string | null;
  passageContent: string | null;
  answerParagraphIndex: number | null;
  explanation: string | null;
  defaultMark: number;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  settings: any;
  tags: string[];
  options: QuestionOption[];
  matchingPairs: QuestionMatchingPair[];
  dragItems: QuestionDragItem[];
  dragZones: QuestionDragZone[];
  clozeSubAnswers: QuestionClozeSubAnswer[];
  gridColumns: QuestionGridColumn[];
  gridRows: QuestionGridRow[];
  audience: Audience | null;
}

export interface QuestionUpsertRequest {
  categoryId: number;
  type: string;
  name: string;
  stem?: string | null;
  passageId?: number | null;
  answerParagraphIndex?: number | null;
  explanation?: string | null;
  defaultMark?: number;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  settings?: any;
  tags?: string[];
  options?: QuestionOption[];
  matchingPairs?: QuestionMatchingPair[];
  dragItems?: QuestionDragItem[];
  dragZones?: QuestionDragZone[];
  clozeSubAnswers?: QuestionClozeSubAnswer[];
  gridColumns?: QuestionGridColumn[];
  gridRows?: QuestionGridRow[];
}

export interface QuestionTag {
  id: number;
  name: string;
}

// ---- Quiz engine (Giai đoạn 4) ----

export interface QuizSummary {
  id: number;
  sectionId: number;
  courseId: number;
  title: string;
  intro: string | null;
  timeLimitSeconds: number | null;
  maxAttempts: number;
  shuffleQuestions: boolean;
  antiCheatEnabled: boolean;
  maxViolations: number;
  passMark: number | null;
  status: string;
  contextId: number | null;
  questionCount: number;
  examTemplateCode: string | null;
  audienceGroup: CourseAudienceGroup;
  allowReviewAfterSubmit: boolean;
  audioControlsEnabled: boolean;
  /** Chặn Ctrl/Cmd+F, F3, Ctrl+G khi làm bài. */
  blockBrowserFind?: boolean;
  /** Điều kiện mở/khóa — chỉ có khi người xem sửa được khóa. */
  accessRules?: AccessRules | null;
  /** Kết quả xét điều kiện (gồm cả điều kiện của buổi) cho học viên đang xem. */
  locked?: boolean;
  lockReasons?: string[];
  closesAt?: string | null;
}

// ---- Quiz management (admin/teacher) ----

export interface QuizPageAdmin {
  id: number;
  pageNumber: number;
  partLabel: string | null;
  passageId: number | null;
}

export interface QuizQuestionAdmin {
  quizQuestionId: number;
  questionId: number;
  type: string | null;
  name: string | null;
  mark: number;
  pageId: number | null;
  sortOrder: number;
  groupIntro: string | null;
}

export interface QuizDetailAdmin {
  quiz: QuizSummary;
  pages: QuizPageAdmin[];
  questions: QuizQuestionAdmin[];
}

export interface PassageSummary {
  id: number;
  title: string;
  kind: string;
  content: string | null;
  audioUrl: string | null;
}

export interface PlayerOption {
  id: number;
  content: string;
}

export interface PlayerMatchingPair {
  id: number;
  leftItem: string;
  leftImageUrl: string | null;
}

export interface PlayerMatchingOption {
  value: string;
  imageUrl: string | null;
}

export interface PlayerDragItem {
  id: number;
  content: string;
}

export interface PlayerDragZone {
  id: number;
  label: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface PlayerClozeSubAnswer {
  id: number;
  subIndex: number;
  subType: string;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  options: any;
}

export interface PlayerGridColumn {
  label: string;
  description: string | null;
}

export interface PlayerGridRow {
  id: number;
  rowText: string;
}

export interface PlayerQuestion {
  quizQuestionId: number;
  questionId: number;
  type: string;
  name: string;
  stem: string | null;
  mark: number;
  pageId: number | null;
  passageId: number | null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  settings: any;
  options: PlayerOption[];
  matchingPairs: PlayerMatchingPair[];
  matchingRightPool: PlayerMatchingOption[];
  dragItems: PlayerDragItem[];
  dragZones: PlayerDragZone[];
  clozeSubAnswers: PlayerClozeSubAnswer[];
  gridColumns: PlayerGridColumn[];
  gridRows: PlayerGridRow[];
  audience: Audience | null;
  correctAnswerCount: number | null;
  /** Chỉ khác null ở câu hỏi ĐẦU TIÊN của 1 nhóm câu hỏi dùng chung 1 đoạn
   * hướng dẫn (vd "Questions 14-19 / Do the following statements agree..."
   * + chú thích YES/NO/NOT GIVEN) — quiz/[attemptId]/page.tsx gộp các câu
   * MULTIPLE_CHOICE/TRUE_FALSE_NOT_GIVEN liên tiếp cùng nhóm này thành 1
   * khối dùng chung tiêu đề thay vì hiện từng thẻ riêng. */
  groupIntro: string | null;
}

export interface ExamPage {
  id: number;
  pageNumber: number;
  partLabel: string | null;
  passageId: number | null;
  passageTitle: string | null;
  passageKind: string | null;
  passageContent: string | null;
  passageAudioUrl: string | null;
}

export interface AttemptPlayer {
  attemptId: number;
  quizId: number;
  quizTitle: string;
  status: string;
  startedAt: string;
  deadlineAt: string | null;
  timeLimitSeconds: number | null;
  antiCheatEnabled: boolean;
  maxViolations: number;
  violations: number;
  examTemplateCode: string | null;
  audioControlsEnabled: boolean;
  /** Chặn Ctrl/Cmd+F, F3, Ctrl+G khi làm bài. */
  blockBrowserFind?: boolean;
  pages: ExamPage[];
  questions: PlayerQuestion[];
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  savedAnswers: Record<number, any>;
}

export interface GradedItem {
  quizQuestionId: number;
  type: string;
  name: string;
  mark: number;
  awardedMark: number | null;
  correct: boolean | null;
  explanation: string | null;
  answerParagraphIndex: number | null;
  answerParagraphHtml: string | null;
  correctAnswerLines: string[];
  groupIntro: string | null;
  /** ID cac lua chon DUNG (MULTIPLE_CHOICE/TRUE_FALSE_NOT_GIVEN) - de to mau
   * ngay tai vi tri lua chon do luc xem lai. Rong voi cac dang cau hoi khac. */
  correctOptionIds: number[];
  /** subIndex (dang chuoi) -> o trong Cloze do dien dung hay sai - de to mau
   * ngay tai tung o trong luc xem lai. Rong voi cac dang cau hoi khac. */
  clozeSubCorrect: Record<string, boolean>;
  /** Kéo-thả vào câu: nhãn ô -> đặt đúng/sai, để tô màu từng ô lúc xem lại. Rỗng với dạng khác. */
  dragSlotCorrect?: Record<string, boolean>;
  /** Nhận xét của giáo viên cho câu này (chấm tay / sửa điểm). */
  feedback?: string | null;
}

export interface AttemptResult {
  attemptId: number;
  status: string;
  rawScore: number | null;
  maxScore: number | null;
  bandScore: number | null;
  violations: number;
  submittedAt: string | null;
  breakdown: GradedItem[];
}

export interface ViolationResult {
  violations: number;
  autoSubmitted: boolean;
}

// ---- Gradebook & reports (Giai đoạn 5) ----

export interface GradebookRow {
  quizId: number;
  quizTitle: string;
  courseId: number;
  courseName: string;
  bestScore: number | null;
  maxScore: number | null;
  bandScore: number | null;
  status: string;
  attempts: number;
  lastSubmittedAt: string | null;
  attemptList: AttemptSummary[];
}

/** Tóm tắt 1 lượt làm bài cụ thể — dùng để admin/giáo viên xem chi tiết. */
export interface AttemptSummary {
  attemptId: number;
  attemptNumber: number;
  status: string;
  submittedAt: string | null;
  rawScore: number | null;
  maxScore: number | null;
  bandScore: number | null;
  violations: number;
}

/** 1 lượt làm bài của CHÍNH học viên — trả về bởi GET /api/attempts/me, dùng cho trang "Lịch sử làm bài". */
export interface MyAttemptSummary {
  id: number;
  attemptNumber: number;
  status: string;
  startedAt: string;
  submittedAt: string | null;
  rawScore: number | null;
  maxScore: number | null;
  bandScore: number | null;
  violations: number;
  quizId: number | null;
  quizTitle: string | null;
  courseId: number | null;
  courseTitle: string | null;
  allowReviewAfterSubmit: boolean;
}

/** Số câu đúng/sai theo 1 dạng câu hỏi, gộp toàn bộ lịch sử làm bài của học viên. */
export interface TypeBreakdown {
  type: string;
  correctCount: number;
  wrongCount: number;
}

/** Một câu trả lời trong 1 lượt làm — dùng cho màn "Xem chi tiết lượt làm bài". */
export interface AnswerGradingDto {
  answerId: number;
  quizQuestionId: number;
  type: string | null;
  name: string | null;
  response: string | null;
  mark: number | null;
  awardedMark: number | null;
  correct: boolean | null;
  needsManualGrading: boolean;
  answered: boolean;
  /** Đề bài (HTML) — dùng cho màn "xem đề & đáp án" và xuất PDF. */
  stem: string | null;
  /** Đáp án đúng, dạng văn bản đọc được — null với Essay (chấm tay) hoặc khi
   * câu hỏi không khai báo đáp án đúng. */
  correctAnswerText: string | null;
  /** Câu trả lời của học sinh, dạng văn bản đọc được — null khi bỏ trống. */
  studentAnswerText: string | null;
  /** Nhận xét của giáo viên cho câu này (null nếu chưa có). */
  feedback: string | null;
}

/** 1 dòng nhật ký chấm/sửa điểm. */
export interface GradeHistoryEntry {
  id: number;
  answerId: number | null;
  changedBy: string | null;
  changedByName: string | null;
  changedByUsername: string | null;
  /** "Câu 3 — Task 2" */
  questionName: string | null;
  oldMark: number | null;
  newMark: number | null;
  reason: string | null;
  createdAt: string;
}

export interface AttemptAnswers {
  attemptId: number;
  answers: AnswerGradingDto[];
}

/** 1 lượt làm bài trong khóa — tab "Tất cả lượt làm" của sổ điểm. */
export interface CourseAttemptRow {
  attemptId: number;
  userId: string;
  userName: string | null;
  username: string | null;
  quizId: number;
  quizTitle: string;
  sectionId: number | null;
  sectionTitle: string | null;
  attemptNumber: number;
  status: string;
  startedAt: string | null;
  submittedAt: string | null;
  rawScore: number | null;
  maxScore: number | null;
  bandScore: number | null;
  violations: number;
  /** Còn câu Tự luận đã viết mà chưa chấm. */
  needsGrading: boolean;
  /** Đã có giáo viên chấm/sửa điểm (xem nhật ký trong chi tiết bài làm). */
  teacherEdited: boolean;
}

export interface MonthlyPoint {
  month: string;
  enrollments: number;
  /** null khi người xem không phải quản trị viên hệ thống (không được xem doanh thu). */
  revenue: number | null;
}

export interface SystemAnalytics {
  totalUsers: number;
  totalCourses: number;
  totalEnrollments: number;
  totalQuizzes: number;
  totalAttempts: number;
  /** null với giáo viên / vai trò không phải quản trị viên hệ thống. */
  totalRevenue: number | null;
  monthly: MonthlyPoint[];
}

/** 1 dòng học viên trong sổ điểm CẢ khóa học — khác GradebookRow (1 dòng = 1
 * quiz của 1 học viên), ở đây gộp theo học viên trên toàn bộ đề trong khóa. */
/** Vai trò của 1 tài khoản TRONG 1 khóa (không phải vai trò hệ thống). */
export interface CourseMember {
  userId: string;
  enrollmentId: number;
  courseRole: "student" | "teacher";
  /** Tên các lớp (Quản lý lớp) mà tài khoản này đang thuộc, xếp theo tên. */
  classNames: string[];
}

/** Một câu Essay có khung trả lời trong tệp .mbz + kết quả khớp với câu trên web. */
export interface EssayTemplateImportItem {
  moodleSection: string;
  moodleQuiz: string;
  moodleQuestionName: string;
  questionId: number | null;
  quizTitle: string | null;
  status: "UPDATE" | "SAME" | "UNSURE" | "NO_MATCH";
  note: string | null;
  templatePreview: string;
}

export interface EssayTemplateImportResult {
  planId: string;
  applied: boolean;
  moodleEssays: number;
  withTemplate: number;
  toUpdate: number;
  same: number;
  unsure: number;
  noMatch: number;
  items: EssayTemplateImportItem[];
}

export interface CourseMemberBulkResult {
  done: number;
  skipped: number;
}

export interface CourseGradebookStudentRow {
  userId: string;
  userName: string;
  username: string;
  email: string | null;
  enrolledAt: string | null;
  quizzesAttempted: number;
  totalQuizzes: number;
  avgPercent: number | null;
  bestBand: number | null;
  lastActivity: string | null;
}

/** 1 dòng đề thi trong sổ điểm cả khóa học — cùng số liệu với QuizReport
 * nhưng tính 1 lần cho mọi đề trong khóa thay vì gọi riêng từng đề. */
export interface CourseGradebookQuizRow {
  quizId: number;
  quizTitle: string;
  sectionTitle: string | null;
  maxScore: number | null;
  distinctStudents: number;
  graded: number;
  avgScore: number | null;
  passRate: number | null;
}

/** 1 section có đề thi trong tổng quan điểm theo section của khóa học. */
export interface CourseGradebookSectionRow {
  sectionId: number;
  sectionTitle: string;
  quizCount: number;
  studentsAttempted: number;
  avgPercent: number | null;
}

export interface CourseGradebook {
  courseId: number;
  courseTitle: string;
  enrolledCount: number;
  totalQuizzes: number;
  avgCompletionPercent: number | null;
  avgScorePercent: number | null;
  students: CourseGradebookStudentRow[];
  quizzes: CourseGradebookQuizRow[];
  sections: CourseGradebookSectionRow[];
}

/** Cột của bảng điểm 1 section = 1 đề thi trong section đó. */
export interface SectionGradebookQuiz {
  quizId: number;
  quizTitle: string;
  maxScore: number | null;
}

/** 1 ô điểm (1 học viên × 1 đề). attempts = 0: chưa làm; attempts > 0 mà graded = false:
 * đã làm nhưng chưa có điểm (chưa nộp hoặc đang chờ chấm). */
export interface SectionGradebookCell {
  quizId: number;
  rawScore: number | null;
  maxScore: number | null;
  percent: number | null;
  bandScore: number | null;
  attempts: number;
  graded: boolean;
  /** Lượt đang hiện trong ô (điểm cao nhất, hoặc mới nhất nếu chưa có điểm). */
  attemptId: number | null;
  startedAt: string | null;
  submittedAt: string | null;
  status: string | null;
}

export interface SectionGradebookStudentRow {
  userId: string;
  userName: string;
  username: string;
  cells: SectionGradebookCell[];
  quizzesAttempted: number;
  avgPercent: number | null;
}

export interface SectionGradebook {
  courseId: number;
  courseTitle: string;
  sectionId: number;
  sectionTitle: string;
  quizzes: SectionGradebookQuiz[];
  students: SectionGradebookStudentRow[];
}

// ---- Admin tools (Giai đoạn 6) ----

export interface AppNotification {
  id: number;
  title: string;
  body: string | null;
  link: string | null;
  read: boolean;
  createdAt: string;
}

export interface Announcement {
  id: number;
  title: string;
  body: string | null;
  level: "INFO" | "WARNING" | "CRITICAL";
  active: boolean;
  createdAt: string;
}

export interface BulkImportResult {
  created: number;
  skipped: number;
  errors: string[];
}

// ---- Xuất/nhập ngân hàng câu hỏi theo danh mục ----

export interface ImportSummary {
  categoriesCreated: number;
  categoriesReused: number;
  passagesCreated: number;
  passagesReused: number;
  tagsCreated: number;
  tagsReused: number;
  questionsCreated: number;
  questionsSkippedDuplicate: number;
  warnings: string[];
}

export interface TextImportSummary {
  questionsCreated: number;
  errors: { blockIndex: number; excerpt: string; reason: string }[];
}

// ---- Public portal (Giai đoạn 7) ----

export interface TeacherPublic {
  id: number;
  fullName: string;
  headline: string | null;
  bio: string | null;
  avatarUrl: string | null;
  yearsExperience: number;
}

export interface PublicStats {
  publishedCourses: number;
  teachers: number;
  students: number;
}

// ---- Admin: quản lý tài khoản & vai trò ----

export interface AdminUser {
  id: string;
  username: string;
  email: string;
  fullName: string;
  status: "ACTIVE" | "SUSPENDED" | "PENDING";
  roleAssignments: RoleAssignment[];
}

export interface RoleOption {
  id: number;
  shortname: string;
  name: string;
  description: string | null;
}

/** 1 quyền lẻ trong hệ RBAC (vd "course:manage") kèm mô tả tiếng Việt sẵn có
 * ở DB — dùng cho màn tick chọn quyền theo khóa học, xem CapabilityDto. */
export interface Capability {
  name: string;
  description: string | null;
}

/** Toàn bộ quyền lẻ (không qua role) mà 1 tài khoản đang có tại 1 khóa học —
 * xem UserCourseGrantDto. */
export interface UserCourseGrant {
  courseId: number;
  courseTitle: string;
  capabilities: string[];
}

export interface StudentSummary {
  id: string;
  username: string;
  email: string;
  fullName: string;
}

// ---- Phụ huynh & hồ sơ con (Giai đoạn v2, Phase 11) ----

export interface ChildProfile {
  id: string;
  username: string;
  fullName: string;
}

// ---- Tiến độ học của con (Phase 18) ----

export interface ChildProgress {
  totalLessonsCompleted: number;
  averageScorePct: number | null;
  weeklyLessons: { weekStart: string; count: number }[];
  recentLessons: { sectionTitle: string; courseTitle: string; completedAt: string }[];
}

// ---- Tiến độ học (Phase 12) ----

export interface CourseProgress {
  completedSectionIds: number[];
}

// ---- Game hóa (Phase 19) ----

export interface MemoryPair {
  pairId: number;
  word: string;
  imageUrl: string | null;
}

/** roundId dùng để gọi finishRound() lúc hoàn thành — điểm giờ do server tự
 * tính từ đúng lượt này, không còn gửi số điểm tự tính lên nữa (Phase 19 V51). */
export interface StartMemoryRound {
  roundId: number;
  pairs: MemoryPair[];
}

export interface LeaderboardEntry {
  fullName: string;
  totalPoints: number;
}

export interface RaceQuestion {
  questionId: number;
  stem: string;
  options: { id: number; content: string }[];
}

export interface StartRaceRound {
  roundId: number;
  questions: RaceQuestion[];
}

export interface Badge {
  code: string;
  name: string;
  description: string;
  emoji: string;
  earned: boolean;
}

/** Điểm THẬT server vừa tính khi kết thúc 1 lượt chơi (V51) — thay vì client
 * tự khai số điểm, giờ server trả về đúng con số nó tính để giao diện hiện. */
export interface FinishRoundResult {
  pointsEarned: number;
  badges: Badge[];
}

// ---- Tài liệu bài tập về nhà (Phase 21) ----

export interface HomeworkMaterial {
  id: number;
  mediaType: "AUDIO" | "VIDEO";
  url: string;
  label: string | null;
  sortOrder: number;
}

// ---- Lồng tiếng nhân vật (Phase 16) ----

export interface DubbingSegment {
  id: number;
  startSeconds: number;
  endSeconds: number;
}

export interface DubbingCharacter {
  id: number;
  name: string;
  segments: DubbingSegment[];
}

export interface DubbingRecording {
  id: number;
  segmentId: number;
  audioUrl: string;
}

// ---- Ghi âm luyện nói (Phase 15) ----

export interface LessonRecording {
  id: number;
  audioUrl: string;
  starRating: number | null;
  createdAt: string;
}

export interface AdminLessonRecording {
  id: number;
  userId: string;
  userFullName: string;
  audioUrl: string;
  starRating: number | null;
  createdAt: string;
}

// ---- Luyện từ vựng & phát âm (di trú H5P) ----

export interface VocabSetSummary {
  id: number;
  title: string;
  sortOrder: number;
  cardCount: number;
}

export interface VocabCard {
  id: number;
  cardType: "WORD" | "SENTENCE";
  text: string;
  audioUrl: string;
  sortOrder: number;
  /** Chuỗi so khớp cho nút "Kiểm tra nhanh" (nhận diện giọng nói) — không
   * phải đáp án cần giấu, xem VocabDtos.VocabCardDto phía backend. */
  acceptedAnswer: string | null;
}

export interface VocabSetDetail {
  id: number;
  title: string;
  cards: VocabCard[];
}

export interface VocabRecording {
  id: number;
  cardId: number;
  audioUrl: string;
  starRating: number | null;
  createdAt: string;
}

export interface AdminVocabRecording {
  id: number;
  userId: string;
  userFullName: string;
  cardId: number;
  cardText: string;
  audioUrl: string;
  starRating: number | null;
  createdAt: string;
}

export interface VocabCardInput {
  cardType: "WORD" | "SENTENCE";
  text: string;
  acceptedAnswer: string | null;
  audioUrl: string;
}

// ---- Lớp học (nhóm học viên) + thao tác hàng loạt (đợt 2) ----

export interface ClassSummary {
  id: number;
  name: string;
  description: string | null;
  memberCount: number;
  courseCount: number;
}

export interface ClassMember {
  userId: string;
  username: string;
  fullName: string;
  email: string;
  status: "ACTIVE" | "SUSPENDED" | "PENDING";
}

export interface ClassCourse {
  courseId: number;
  title: string;
  status: string;
}

export interface ClassDetail {
  id: number;
  name: string;
  description: string | null;
  members: ClassMember[];
  courses: ClassCourse[];
}

export interface AddMembersResult {
  added: number;
  alreadyInClass: number;
  notFound: number;
  newlyEnrolled: number;
}

export interface LinkCourseResult {
  memberCount: number;
  newlyEnrolled: number;
  alreadyEnrolled: number;
}

export interface BulkEnrollResult {
  enrolled: number;
  alreadyEnrolled: number;
  notFound: number;
}

export interface BulkStatusResult {
  updated: number;
  skippedSelf: number;
  notFound: number;
}

// ---- Nhập tài khoản từ file Excel/CSV (đợt 3) ----

export interface ImportRow {
  fullName: string;
  email: string;
  username?: string;
  /** Để trống thì hệ thống tự sinh mật khẩu ngẫu nhiên. */
  password?: string;
}

export interface ImportRowResult {
  line: number;
  fullName: string | null;
  email: string | null;
  username: string | null;
  /** Mật khẩu của tài khoản MỚI tạo (lấy từ file hoặc tự sinh) — chỉ có ở đây, đúng 1 lần. */
  password: string | null;
  status: "CREATED" | "EXISTING" | "ERROR";
  message: string | null;
}

export interface ImportUsersResult {
  created: number;
  existing: number;
  errors: number;
  addedToClass: number;
  newlyEnrolled: number;
  rows: ImportRowResult[];
}
