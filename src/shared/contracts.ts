import type { ModelService, ModelServiceConnection, ModelServiceInput } from './modelService.js';
import type { DesignCard, DesignCardDecision, PendingDesignCard } from './designCard.js';

export type PipelineStage =
  | 'brief'
  | 'scaffold'
  | 'gdd'
  | 'assets'
  | 'world'
  | 'code'
  | 'verify'
  | 'complete';

export type ProjectStatus =
  | 'draft'
  | 'running'
  | 'waiting'
  | 'completed'
  | 'failed'
  | 'stopped';

export const TARGET_FRAME_RATES = [30, 60, 120] as const;
export type TargetFrameRate = (typeof TARGET_FRAME_RATES)[number];
export const DEFAULT_TARGET_FRAME_RATE: TargetFrameRate = 60;

export const GAME_ENGINES = ['web', 'godot'] as const;
export type GameEngine = (typeof GAME_ENGINES)[number];
export type GameEnginePreference = 'auto' | GameEngine;
export const DEFAULT_GAME_ENGINE: GameEngine = 'web';

export function isGameEngine(value: unknown): value is GameEngine {
  return typeof value === 'string' && GAME_ENGINES.some((engine) => engine === value);
}

export function isTargetFrameRate(value: unknown): value is TargetFrameRate {
  return typeof value === 'number'
    && TARGET_FRAME_RATES.some((frameRate) => frameRate === value);
}

export type ProjectIconSource = 'procedural' | 'ai';

export interface ProjectIcon {
  /** Icon PNG path relative to the project root (host-owned, e.g. `.playspell/icon.png`). */
  path: string;
  source: ProjectIconSource;
  updatedAt: string;
}

export interface ProjectIconData {
  source: 'ai' | 'cover' | 'asset';
  dataUrl: string;
  updatedAt: string;
}

export interface ProjectRecord {
  id: string;
  name: string;
  /** Pinned projects stay above recently updated projects in navigation. */
  pinned: boolean;
  idea: string;
  root: string;
  createdAt: string;
  updatedAt: string;
  status: ProjectStatus;
  stage: PipelineStage;
  /** Creation-time Engine Advisor decision. Existing projects migrate to web. */
  engine: GameEngine;
  enginePreference?: GameEnginePreference;
  engineFallbackReason?: string;
  /** Host-selected simulation/presentation target for generated game code and animation variants. */
  targetFrameRate: TargetFrameRate;
  model: string | null;
  threadId: string | null;
  /** Version of the host dynamic-tool contract persisted on threadId. */
  toolsetVersion: number;
  activeTurnId: string | null;
  lastError: string | null;
  /** Host-owned game icon. Legacy procedural records use the same fallback as a missing icon. */
  icon: ProjectIcon | null;
}

export interface TrialShareStatus {
  publicUrl: string;
  expiresAt: string;
  copied: boolean;
}

export type AgentEventKind =
  | 'user'
  | 'lifecycle'
  | 'assistant'
  | 'thought'
  | 'tool'
  | 'file'
  | 'plan'
  | 'approval'
  | 'error';

export interface AgentEvent {
  id: string;
  projectId: string;
  kind: AgentEventKind;
  title: string;
  message: string;
  stage: PipelineStage;
  timestamp: string;
  method?: string;
  itemId?: string;
  isDelta?: boolean;
  designCard?: DesignCard;
}

export interface ModelOption {
  id: string;
  model: string;
  displayName: string;
  description: string;
  isDefault: boolean;
  defaultEffort: string;
  efforts: string[];
}

export interface RuntimeAccount {
  type: string;
  email: string | null;
  planType: string | null;
}

export interface RuntimeCapabilities {
  namespaceTools: boolean;
  imageGeneration: boolean;
  /** App-private external image provider is configured and usable. */
  externalImageGeneration: boolean;
  webSearch: boolean;
}

export interface RuntimeStatus {
  modelService?: ModelService | null;
  state: 'stopped' | 'starting' | 'ready' | 'error';
  binaryPath: string | null;
  version: string | null;
  codexHome: string | null;
  account: RuntimeAccount | null;
  models: ModelOption[];
  capabilities: RuntimeCapabilities;
  error: string | null;
}

export interface AppSettings {
  defaultWorkspace: string;
  projectLocationMode: 'default' | 'ask';
  showGodotRecommendation: boolean;
  defaultModel: string | null;
  defaultEffort: string;
  defaultApprovalMode: DefaultApprovalMode;
  theme: 'dark' | 'light';
}

export type EnvironmentToolId = 'node' | 'codex' | 'godot';
export type EnvironmentToolState = 'ready' | 'missing' | 'incompatible' | 'error';
export type EnvironmentToolSource =
  | 'process'
  | 'bundled'
  | 'configured'
  | 'environment'
  | 'path'
  | 'application';

export interface EnvironmentToolStatus {
  id: EnvironmentToolId;
  label: string;
  state: EnvironmentToolState;
  version: string | null;
  binaryPath: string | null;
  configuredPath: string | null;
  source: EnvironmentToolSource | null;
  message: string;
}

export interface GodotExportTemplatesStatus {
  state: 'ready' | 'missing' | 'unknown';
  /** Exact directory tag required by the detected editor, for example `4.7.1.stable`. */
  expectedVersion: string | null;
  basePath: string | null;
  versionPath: string | null;
  installedVersions: string[];
  targets: {
    web: boolean;
    macos: boolean;
    windows: boolean;
    linux: boolean;
  };
  issues: string[];
}

export interface EnvironmentStatusSnapshot {
  state: 'ready' | 'attention' | 'blocked';
  tools: EnvironmentToolStatus[];
  exportTemplates: GodotExportTemplatesStatus;
  canCreateGodotProjects: boolean;
  canExportGodotProjects: boolean;
  checkedAt: string;
}

export interface BootstrapPayload {
  projects: ProjectRecord[];
  settings: AppSettings;
  runtime: RuntimeStatus;
  events?: Record<string, AgentEvent[]>;
  approvalRuns: ApprovalRun[];
  pendingApprovals: ApprovalRequest[];
}

export interface CreateProjectInput {
  idea: string;
  projectDirectory?: string;
  model?: string | null;
  enginePreference?: GameEnginePreference;
  useWebFallback?: boolean;
}

export interface GodotSetupIssue {
  automatic: boolean;
  missing: 'editor' | 'web-templates';
  version: string | null;
}

export type CreateProjectResult = ProjectRecord | { godotSetup: GodotSetupIssue };

export interface SelectedProjectDirectory {
  path: string;
  parent: string;
}

/** Main-only store input. Main decides the engine and validates the directory. */
export interface ProjectStoreCreateInput {
  name: string;
  idea: string;
  /** Legacy/internal path: the store creates a unique child directory below this parent. */
  parentDirectory?: string;
  /** User-selected path: the store initializes this exact empty directory. */
  projectDirectory?: string;
  model?: string | null;
  /** Omitted only by legacy/store tests, where it migrates to the browser engine. */
  engine?: GameEngine;
  enginePreference?: GameEnginePreference;
  engineFallbackReason?: string;
}

export interface RunProjectInput {
  projectId: string;
  prompt: string;
  model?: string | null;
  effort?: string | null;
  fastDemo?: boolean;
  approvalMode?: ApprovalMode;
}

export interface FileNode {
  name: string;
  relativePath: string;
  type: 'file' | 'directory';
  size?: number;
  children?: FileNode[];
}

export interface FileReadResult {
  relativePath: string;
  content: string;
  truncated: boolean;
  binary: boolean;
}

export type GameAssetKind = 'image' | 'audio' | 'model3d';
export type GameAssetSource = 'generated' | 'imported' | 'procedural';

export interface GameAssetRecord {
  id: string;
  name: string;
  kind: GameAssetKind;
  source: GameAssetSource;
  relativePath: string;
  mimeType: string;
  size: number;
  sha256: string;
  createdAt: string;
  prompt?: string;
  provider?: string;
  metadata?: Record<string, string | number | boolean | null>;
}

export interface GameAssetManifest {
  version: 1;
  projectId: string;
  updatedAt: string;
  assets: GameAssetRecord[];
}

/** Host-owned lifecycle for an expected asset. Unlike GameAssetRecord, these
 * entries may exist before any file has been created. */
export type AssetPlanStatus =
  | 'planned'
  | 'queued'
  | 'generating'
  | 'waiting-agent'
  | 'generated'
  | 'ready'
  | 'failed';

export type AssetPlanRoute =
  | 'configured-api'
  | 'codex-imagegen'
  | 'procedural-audio'
  | 'threejs-fallback'
  | 'workspace-agent';

export interface AssetPlanError {
  code: string;
  message: string;
  retryable: boolean;
}

export interface AssetPlanRecord {
  id: string;
  projectId: string;
  name: string;
  kind: GameAssetKind;
  prompt: string;
  required: boolean;
  status: AssetPlanStatus;
  attemptCount: number;
  /** Validated generation options only; secrets and provider endpoints never appear here. */
  options?: Record<string, string | number | boolean>;
  model?: string;
  assetId?: string;
  relativePath?: string;
  sha256?: string;
  referencedBy?: string;
  route?: AssetPlanRoute;
  error?: AssetPlanError;
  createdAt: string;
  updatedAt: string;
}

export interface ImageGenerationGate {
  state: 'missing' | 'trusted-unreferenced' | 'trusted-referenced';
  /** Project-relative paths proven by the app-private host attestation ledger. */
  relativePaths: string[];
}

export type GameplayExperienceVerdict = 'pass' | 'repair';

export type GameplayExperienceCheckId =
  | 'load'
  | 'runtime-errors'
  | 'visible-surface'
  | 'input-response'
  | 'continuous-render'
  | 'restart';

export type GameplayExperienceCheckStatus = 'pass' | 'repair' | 'skipped';

/** One observable playtest assertion. These are host-authored results rather
 * than claims made by the generated game or its workspace agent. */
export interface GameplayExperienceCheck {
  id: GameplayExperienceCheckId;
  label: string;
  status: GameplayExperienceCheckStatus;
  message: string;
  durationMs?: number;
}

/** A compact, persisted summary of the latest automated play session. */
export interface GameplayExperienceReport {
  version: 1;
  verdict: GameplayExperienceVerdict;
  /** Normalized host score, clamped by the producer to the inclusive 0–100 range. */
  score: number;
  checkedAt: string;
  durationMs?: number;
  reportPath: string;
  summary?: string;
  checks: GameplayExperienceCheck[];
}

export interface ProjectInspectorPayload {
  files: FileNode[];
  previewUrl: string;
  /** Current production output is available, but delivery is not final. */
  provisionalBuild?: boolean;
  assets: GameAssetRecord[];
  assetPlans: AssetPlanRecord[];
  imageGenerationGate: ImageGenerationGate;
  experienceReport: GameplayExperienceReport | null;
}

export type MediaCapability = GameAssetKind;
export type ConnectionStatus = 'unconfigured' | 'untested' | 'testing' | 'ready' | 'error';

export interface MediaProviderSetting {
  capability: MediaCapability;
  provider: string;
  model: string;
  endpoint: string;
  enabled: boolean;
  hasApiKey: boolean;
  keyHint: string | null;
  status: ConnectionStatus;
  statusMessage: string | null;
  lastTestedAt: string | null;
}

export interface SaveMediaProviderInput {
  capability: MediaCapability;
  provider: string;
  model: string;
  endpoint: string;
  enabled: boolean;
  /** Write-only. Omit to retain the persisted secret. */
  apiKey?: string;
}

export interface MediaProviderTestResult {
  capability: MediaCapability;
  ok: boolean;
  message: string;
  latencyMs?: number;
  testedAt: string;
}

export interface SkillSetting {
  id: string;
  name: string;
  description: string;
  source: 'built-in' | 'user' | 'plugin' | 'workspace';
  path: string | null;
  enabled: boolean;
}

export interface McpServerSetting {
  id: string;
  transport: 'stdio' | 'http';
  command: string | null;
  args: string[];
  url: string | null;
  enabled: boolean;
  bearerTokenEnvVar: string | null;
  status: 'connected' | 'starting' | 'stopped' | 'error';
  statusMessage: string | null;
}

export interface SaveMcpServerInput {
  id: string;
  transport: 'stdio' | 'http';
  command?: string;
  args?: string[];
  url?: string;
  enabled: boolean;
  /** Environment-variable name only; secret values never cross IPC. */
  bearerTokenEnvVar?: string;
}

export type PromptTemplateId = 'planner' | 'implementer' | 'reviewer' | 'repair';

export interface PromptTemplateSetting {
  id: PromptTemplateId;
  name: string;
  description: string;
  content: string;
  enabled: boolean;
  customized: boolean;
}

export interface ExtensionSettingsSnapshot {
  mediaProviders: MediaProviderSetting[];
  skills: SkillSetting[];
  mcpServers: McpServerSetting[];
  promptTemplates: PromptTemplateSetting[];
}

export type DefaultApprovalMode = 'ask' | 'auto';
export type ApprovalMode = DefaultApprovalMode | 'run';
export interface ApprovalRun {
  projectId: string;
  runId: string;
  mode: ApprovalMode;
}
export type ApprovalKind = 'command' | 'file' | 'permissions' | 'input';

export interface ApprovalRequest {
  token: string;
  projectId: string | null;
  kind: ApprovalKind;
  method: string;
  title: string;
  summary: string;
  details: Record<string, unknown>;
  createdAt: string;
  expiresAt: number;
  canAllowRun: boolean;
  caution?: string;
}

export type ApprovalDecision = 'accept' | 'acceptForRun' | 'decline' | 'cancel';
export type ApprovalAnswers = Record<string, string[]>;

export interface LoginStartResult {
  type: string;
  loginId?: string;
  authUrl?: string;
  verificationUrl?: string;
  userCode?: string;
}

export interface PlaySpellApi {
  bootstrap(): Promise<BootstrapPayload>;
  saveModelService(input: ModelServiceInput | null): Promise<RuntimeStatus>;
  testModelService(input: ModelServiceInput): Promise<void>;
  listServiceModels(input: ModelServiceConnection): Promise<string[]>;
  refreshRuntime(): Promise<RuntimeStatus>;
  startLogin(): Promise<LoginStartResult>;
  logout(): Promise<RuntimeStatus>;
  chooseDirectory(): Promise<string | null>;
  chooseProjectDirectory(): Promise<SelectedProjectDirectory | null>;
  previewProjectDirectory(idea: string): Promise<string>;
  /** Files stay opaque in Renderer; Preload resolves their native paths for Main. */
  createProject(input: CreateProjectInput, files?: readonly unknown[]): Promise<CreateProjectResult>;
  renameProject(projectId: string, name: string): Promise<ProjectRecord>;
  setProjectPinned(projectId: string, pinned: boolean): Promise<ProjectRecord>;
  /** Permanently removes the catalog record and its verified workspace directory. */
  deleteProject(projectId: string): Promise<ProjectRecord>;
  runProject(input: RunProjectInput): Promise<ProjectRecord>;
  getDesignCard(projectId: string): Promise<PendingDesignCard | null>;
  decideDesignCard(projectId: string, id: string, decision: DesignCardDecision): Promise<void>;
  onDesignCardChanged(listener: (projectId: string, pending: PendingDesignCard | null) => void): () => void;
  stopProject(projectId: string): Promise<ProjectRecord>;
  /** Opens the project folder, prompting to reconnect it first if it was moved or renamed. */
  revealProject(projectId: string): Promise<ProjectRecord | null>;
  publishTrial(projectId: string): Promise<TrialShareStatus>;
  importProjectAssets(projectId: string): Promise<GameAssetRecord[]>;
  /** Files are resolved to native paths in preload and validated again by AssetStore in Main. */
  importDroppedProjectAssets(projectId: string, files: readonly unknown[]): Promise<GameAssetRecord[]>;
  /** Queues a host-owned expected asset for a later Agent retry. */
  retryAssetPlan(projectId: string, planId: string): Promise<AssetPlanRecord>;
  inspectProject(projectId: string): Promise<ProjectInspectorPayload>;
  /** Runs the host-owned hidden-browser playtest against the production build. */
  evaluateProjectExperience(projectId: string): Promise<GameplayExperienceReport>;
  /** Cancels a manually requested experience playtest, if one is active. */
  cancelProjectExperience(projectId: string): Promise<void>;
  readProjectFile(projectId: string, relativePath: string): Promise<FileReadResult>;
  getProjectCover(projectId: string): Promise<string | null>;
  /** Square AI icon, screenshot or asset thumbnail. Null when only a name is available. */
  getProjectIcon(projectId: string): Promise<ProjectIconData | null>;
  saveSettings(patch: Partial<AppSettings>): Promise<AppSettings>;
  getEnvironmentStatus(): Promise<EnvironmentStatusSnapshot>;
  refreshEnvironmentStatus(): Promise<EnvironmentStatusSnapshot>;
  chooseGodotExecutable(): Promise<string | null>;
  /** Pass null to clear the override and resume automatic Godot discovery. */
  saveGodotExecutable(binaryPath: string | null): Promise<EnvironmentStatusSnapshot>;
  getExtensionSettings(): Promise<ExtensionSettingsSnapshot>;
  saveMediaProvider(input: SaveMediaProviderInput): Promise<MediaProviderSetting>;
  testMediaProvider(capability: MediaCapability): Promise<MediaProviderTestResult>;
  listSkills(): Promise<SkillSetting[]>;
  setSkillEnabled(input: { id: string; enabled: boolean }): Promise<SkillSetting>;
  listMcpServers(): Promise<McpServerSetting[]>;
  saveMcpServer(input: SaveMcpServerInput): Promise<McpServerSetting>;
  removeMcpServer(id: string): Promise<void>;
  listPromptTemplates(): Promise<PromptTemplateSetting[]>;
  savePromptTemplate(input: {
    id: PromptTemplateId;
    content: string;
    enabled: boolean;
  }): Promise<PromptTemplateSetting>;
  resetPromptTemplate(id: PromptTemplateId): Promise<PromptTemplateSetting>;
  setApprovalMode(run: ApprovalRun): Promise<void>;
  onApprovalRuns(listener: (runs: ApprovalRun[]) => void): () => void;
  resolveApproval(
    token: string,
    decision: ApprovalDecision,
    answers?: ApprovalAnswers,
  ): Promise<void>;
  onAgentEvent(listener: (event: AgentEvent) => void): () => void;
  onProjectChanged(listener: (project: ProjectRecord) => void): () => void;
  onRuntimeChanged(listener: (status: RuntimeStatus) => void): () => void;
  onApproval(listener: (approval: ApprovalRequest) => void): () => void;
  onApprovalClosed(listener: (token: string) => void): () => void;
  onAssetsChanged(listener: (payload: { projectId: string; assets: GameAssetRecord[] }) => void): () => void;
  onAssetPlansChanged(listener: (payload: { projectId: string; assetPlans: AssetPlanRecord[] }) => void): () => void;
}

export const PIPELINE_STAGES: ReadonlyArray<{
  id: PipelineStage;
  label: string;
  short: string;
}> = [
  { id: 'brief', label: '需求拆解', short: 'BRIEF' },
  { id: 'scaffold', label: '工程骨架', short: 'SCAFFOLD' },
  { id: 'gdd', label: '玩法设计', short: 'GDD' },
  { id: 'assets', label: '素材准备', short: 'ASSETS' },
  { id: 'world', label: '场景关卡', short: 'WORLD' },
  { id: 'code', label: '代码实现', short: 'CODE' },
  { id: 'verify', label: '构建验证', short: 'VERIFY' },
  { id: 'complete', label: '完成交付', short: 'DONE' },
];
