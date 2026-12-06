// 全部 TS 类型定义（Web REST 语义镜像，架构 §4.3；DB snake_case ↔ camelCase 由 DAO 转换）

// ---- 通用 ----

export interface AppError {
  code: number;
  message: string;
  detail?: string;
}

export interface Page<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}

/** 流式分块（StreamMarkdown 组件用） */
export interface StreamChunk {
  delta: string;
  done: boolean;
  usage?: { tokensIn: number; tokensOut: number };
  degraded?: string;
}

// ---- 档案 ----

export interface Profile {
  id: number;
  name: string;
  avatar: string | null;
  createdAt: string;
}

// ---- 错题 ----

export type MistakeStatus = "pending_analysis" | "analyzing" | "analyzed" | "archived";

export interface Mistake {
  id: number;
  profileId: number;
  subjectId: number | null;
  subjectName: string | null;
  sourceImage: string | null;
  processedImage: string | null;
  sourceImageUrl: string | null;
  processedImageUrl: string | null;
  thumbnailUrl: string | null;
  ocrText: string | null;
  ocrLatex: string | null;
  ocrEngine: string | null;
  ocrConfidence: number | null;
  studentAnswer: string | null;
  correctAnswer: string | null;
  chapter: string | null;
  questionType: string | null;
  difficulty: number;
  source: string | null;
  status: MistakeStatus;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface MistakeSummary {
  id: number;
  subjectId: number | null;
  subjectName: string | null;
  ocrText: string | null;
  status: MistakeStatus;
  chapter: string | null;
  questionType: string | null;
  difficulty: number;
  thumbnailUrl: string | null;
  tags: string[];
  createdAt: string;
}

export interface MistakeQuery {
  subjectId?: number | null;
  status?: string | null;
  tagIds?: string | null;
  q?: string | null;
  dateFrom?: string | null;
  dateTo?: string | null;
  page: number;
  pageSize: number;
  sort?: string | null;
}

export interface MistakePatch {
  subjectId?: number | null;
  ocrText?: string | null;
  ocrLatex?: string | null;
  studentAnswer?: string | null;
  correctAnswer?: string | null;
  chapter?: string | null;
  questionType?: string | null;
  difficulty?: number | null;
  source?: string | null;
  status?: string | null;
  version: number;
}

export interface MistakeDetail {
  mistake: Mistake;
  attributions: Attribution[];
  variants: VariantQuestion[];
  tags: Tag[];
  reviewPlans: ReviewPlan[];
}

export interface Tag {
  id: number;
  name: string;
  color: string | null;
}

// ---- OCR ----

export interface OcrResult {
  text: string;
  latex: string | null;
  engine: string;
  confidence: number;
  latencyMs: number;
}

// ---- 归因 ----

export type AttributionOrigin = "rule" | "llm" | "user";
export type AttributionMode = "auto" | "rule" | "llm";

export interface Attribution {
  id: number;
  mistakeId: number;
  origin: AttributionOrigin;
  engine: string;
  causeLabel: string;
  causeDetail: string | null;
  kgNodeId: number | null;
  kgPath: string[];
  confidence: number;
  isActive: boolean;
  supersededBy: number | null;
  createdAt: string;
  degraded?: boolean;
}

// ---- 变式 ----

export type VariantType = "isomorphic" | "advanced" | "numeric" | string;
export type ValidateStatus = "pending" | "passed" | "failed" | "manual_review";

export interface ValidateDetail {
  rule: "pass" | "fail";
  ruleReasons?: string[];
  llm: "pass" | "fail" | "skipped";
  symbolic: "skipped";
  attempts: number;
}

export interface VariantQuestion {
  id: number;
  mistakeId: number;
  kgNodeId: number | null;
  content: string;
  contentLatex: string | null;
  answer: string;
  solution: string | null;
  difficulty: number;
  variantType: VariantType;
  generatorModel: string | null;
  validateStatus: ValidateStatus;
  validateDetail: ValidateDetail | string | null;
  createdAt: string;
}

export interface AttemptFeedback {
  isCorrect: boolean;
  feedback: string;
  masteryDelta: number | null;
  reviewPlanId?: number;
}

// ---- 知识图谱 ----

export interface KgNode {
  id: number;
  subjectId: number;
  parentId: number | null;
  code: string;
  name: string;
  level: number;
  textbook: string;
  extra: string | null;
}

export type KgTreeNode = KgNode & { children: KgTreeNode[] };

export interface KgTree {
  subjectId: number;
  roots: KgTreeNode[];
}

// ---- 掌握度 / 报告 ----

export interface HeatCell {
  kgNodeId: number;
  nodeName: string;
  nodePath: string[];
  score: number;
  attempts: number;
}

export interface CurvePoint {
  date: string;
  avgScore: number;
}

export interface CauseCount {
  causeLabel: string;
  count: number;
}

export interface ReportDto {
  heatmap: HeatCell[];
  curve: CurvePoint[];
  causeDistribution: CauseCount[];
  totalMistakes: number;
  reviewedToday: number;
}

// ---- 复习 ----

export interface ReviewPlan {
  id: number;
  profileId: number;
  targetType: "mistake" | "variant";
  targetId: number;
  stage: number;
  nextDueAt: string;
  status: "pending" | "done" | "skipped" | "expired";
  completedAt: string | null;
  createdAt: string;
}

/** 今日到期复习项（架构 §4.3 ReviewItem） */
export interface ReviewItem {
  planId: number;
  targetType: "mistake" | "variant";
  targetId: number;
  title: string;
  stage: number;
  nextDueAt: string;
  overdueDays: number;
}

export interface ReviewToday {
  items: ReviewItem[];
  dueCount: number;
  completedToday: number;
}

export interface ReviewOutcome {
  hasNext: boolean;
  nextPlan: ReviewPlan | null;
  stage: number;
}

// ---- 设置 / 模型 ----

export interface ProviderMasked {
  id: string;
  name: string;
  kind: "text" | "vision";
  baseUrl: string;
  model: string;
  apiKeyMasked: string;
  hasKey: boolean;
  enabled: boolean;
}

export interface RoutePolicy {
  primary: string;
  fallbacks: string[];
  timeoutMs: number;
}

export interface StorageUsage {
  dbBytes: number;
  uploadsBytes: number;
  backupsBytes: number;
  warnOverBytes: number;
}

export interface SettingsDto {
  dataDir: string;
  providers: ProviderMasked[];
  routePolicies: Record<string, RoutePolicy>;
  reviewDefaults: { intervals: number[] };
  adminPasswordEnabled: boolean;
  storageUsage: StorageUsage;
}

export interface LlmPreset {
  id: string;
  name: string;
  kind: "text" | "vision";
  baseUrl: string;
  model: string;
}

export interface BackupInfo {
  file: string;
  size: number;
  createdAt: string;
}

// ---- Onboarding / Auth ----

export interface HealthDto {
  ok: boolean;
  version: string;
  onboardingDone: boolean;
}

export interface OnboardingStatus {
  needsOnboarding: boolean;
  dataDir: string;
  step: string;
}

export interface InitDataDirResult {
  dataDir: string;
  created: boolean;
  reused: boolean;
  existingProfiles: Profile[];
}

export interface AuthStatus {
  enabled: boolean;
  unlocked: boolean;
}

// ---- 学科常量（迁移 V1 固定写入顺序） ----
export const SUBJECTS = [
  { id: 1, code: "math", name: "数学" },
  { id: 2, code: "physics", name: "物理" },
  { id: 3, code: "chemistry", name: "化学" },
  { id: 4, code: "english", name: "英语" },
] as const;
