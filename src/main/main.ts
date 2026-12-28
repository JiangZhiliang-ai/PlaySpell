import {checkWorkspace, smokePreview} from './uiSmoke.js';
import { BRAND } from '../shared/brand.js';
import { deliveryPreflight } from './deliveryPreflight.js';
import { randomUUID } from 'node:crypto';
import { lstatSync, mkdirSync, mkdtempSync } from 'node:fs';
import { lstat, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { basename, dirname, extname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  app,
  BrowserWindow,
  clipboard,
  dialog,
  ipcMain,
  nativeImage,
  safeStorage,
  shell,
  type IpcMainInvokeEvent,
} from 'electron';
import type {
  AgentEvent,
  AppSettings,
  ApprovalAnswers,
  ApprovalDecision,
  ApprovalMode,
  ApprovalRequest,
  ApprovalRun,
  BootstrapPayload,
  CreateProjectInput,
  CreateProjectResult,
  EnvironmentStatusSnapshot,
  EnvironmentToolStatus,
  ExtensionSettingsSnapshot,
  GameAssetRecord,
  GameplayExperienceReport,
  McpServerSetting,
  MediaCapability,
  MediaProviderSetting,
  MediaProviderTestResult,
  PipelineStage,
  PromptTemplateId,
  PromptTemplateSetting,
  ProjectInspectorPayload,
  ProjectIconData,
  ProjectRecord,
  RunProjectInput,
  RuntimeStatus,
  SaveMcpServerInput,
  SaveMediaProviderInput,
  SkillSetting,
} from '../shared/contracts.js';
import {
} from '../shared/contracts.js';
import { AssetStore } from './assetStore.js';
import { AssetPlanStore } from './assetPlanStore.js';
import { ApprovalBroker } from './approvalBroker.js';
import type { ModelServiceConnection, ModelServiceInput } from '../shared/modelService.js';
import { ModelServiceStore } from './modelServiceStore.js';
import { listServiceModels, testModelService } from './modelBridge.js';
import { CodexAppServer } from './codexAppServer.js';
import { DesignCardStore } from './designCardStore.js';
import { DESIGN_CARD_FIELDS, DESIGN_CARD_KEYS, type DesignCardDecision } from '../shared/designCard.js';
import { EVAL_EFFORT, EVAL_MODEL, EvalRecorder } from './evaluation.js';
import { EventLog } from './eventLog.js';
import { notificationToEvent, routeThreadId, type ThreadRoute } from './eventMapper.js';
import {
  decideGameEngine,
  GodotSetupRequired,
} from './gameEngineAdvisor.js';
import { GodotEnvironmentService } from './godotEnvironmentService.js';
import {
  archiveLatestGameplayExperienceReport,
  GameplayExperienceEvaluator,
  readLatestGameplayExperienceReport,
  writeGameplayExperienceFailureReport,
} from './gameplayExperienceEvaluator.js';
import {
  GameHarness,
  GAME_HARNESS_TOOLSET_VERSION,
  GameHarnessStoppedError,
  desktopRunPolicy,
  reusableImplementerThreadId,
  type GameHarnessStateEvent,
  type GameHarnessThreadEvent,
  type HostAudioGenerationRequirement,
  type HostDeliveryValidation,
  type HostImageGenerationRequirement,
} from './gameHarness.js';
import { imageGenerationGateFromVerification, imageRequirementFromVerification } from './imageGenerationGate.js';
import { ImageGenerationAttestationStore } from './imageGenerationAttestation.js';
import {
  assertRequiredImageGenerationSkillToggleAllowed,
  resolveRequiredImageGenerationSkill,
} from './imageGenerationSkillPolicy.js';
import { McpConfigManager } from './mcpConfigManager.js';
import { MediaGenerationService } from './mediaGenerationService.js';
import { configuredMediaProviderDiagnostic } from './mediaProviderDiagnostics.js';
import {
  listMediaProviderPresets,
  MediaProviderStore,
  type MediaProviderSummary,
  type MediaProviderSecretCodec,
} from './mediaProviderStore.js';
import { MEDIA_DYNAMIC_TOOLS, MediaToolBroker } from './mediaToolBroker.js';
import { PreviewServer } from './previewServer.js';
import { TrialShare } from './trialShare.js';
import {
  buildAiIconPrompt,
  writeProjectIcon,
} from './projectIcon.js';
import { readCover, readProjectThumbnail, squareIcon } from './projectThumbnail.js';
import { needsGameIcon, ProjectIconQueue } from './projectIconQueue.js';
import { renderCodexProjectIcon } from './projectIconAgent.js';
import {
  importProjectReferences,
  isProjectReferencePath,
} from './projectReferenceStore.js';
import {
  ProjectStore,
  previewWorkspaceDirectory,
  resolveEmptyProjectDirectory,
  resolveExistingProjectDirectory,
} from './projectStore.js';
import { PromptTemplateStore } from './promptTemplateStore.js';
import { verifyVisualAssetCoverage } from './visualAssetCoverage.js';
import { verifyWebProductionBuild } from './webProductionBuild.js';
import {
  synchronizeGodotPresentationPolicy,
  synchronizeWorkspaceHostPolicy,
} from './workspaceTemplate.js';

const moduleDirectory = dirname(fileURLToPath(import.meta.url));
const smokeCapture = process.env.PLAYSPELL_SMOKE_CAPTURE?.trim() || null;
const evaluation = !smokeCapture && process.env.PLAYSPELL_EVAL_CASE ? new EvalRecorder(process.env.PLAYSPELL_EVAL_CASE) : null;
if (evaluation) {
  delete process.env.PLAYSPELL_EVAL_CASE;
  const { userData } = evaluation.paths;
  app.setPath('userData', userData);
  app.setPath('sessionData', userData);
  app.setAppLogsPath(join(userData, 'logs'));
  app.setPath('crashDumps', join(userData, 'crashes'));
} else {
  const userData = smokeCapture
    ? mkdtempSync(join(tmpdir(), 'sp-ui-'))
    : join(app.getPath('appData'), BRAND.dataDirectoryDisplayName);
  const current = lstatSync(userData, { throwIfNoEntry: false });
  if (current && !current.isDirectory()) throw new Error('应用数据目录无效');
  if (!current) mkdirSync(userData, { recursive: true, mode: 0o700 });
  app.setPath('userData', userData);
  app.setPath('sessionData', userData);
}

app.setName(BRAND.productName);

let modelServices: ModelServiceStore;
let switchingModelService = false;
let creatingProjects = 0;
const runtime = new CodexAppServer({
  modelService: () => {
    const service = modelServices.current;
    return service && modelServices.resolve(service);
  },
  codexHome: join(app.getPath('userData'), 'codex-home'),
});
const harness = new GameHarness(runtime);
const designCards = new DesignCardStore((projectId, pending) => {
  broadcast('playspell:event:design-card', { projectId, pending });
});
const previews = new PreviewServer();
const playtestPreviews = new PreviewServer();
const provisionalBuilds = new Set<string>();
const gameplayExperienceEvaluator = new GameplayExperienceEvaluator({
  createWindow: (options) => new BrowserWindow(options),
  decodePng: (png) => nativeImage.createFromBuffer(png),
});
const assetStore = new AssetStore();
const threadRoutes = new Map<string, ThreadRoute>();
const threadActivityStages = new Map<string, PipelineStage>();
const backgroundRuns = new Set<Promise<void>>();
const assetIngestionRuns = new Map<string, Set<Promise<void>>>();
const experienceEvaluationRuns = new Map<string, Promise<GameplayExperienceReport>>();
const manualExperienceControllers = new Map<string, AbortController>();
const projectRunReservations = new Set<string>();
const projectDeletionReservations = new Set<string>();
const projectFilesystemAccessCounts = new Map<string, number>();
const trialOperations = new Map<string, Promise<unknown>>();
const trialShutdown = new AbortController();
let projectStore: ProjectStore;
let trialShare: TrialShare;
let assetPlanStore: AssetPlanStore;
let eventLog: EventLog;
let godotEnvironmentService: GodotEnvironmentService;
let approvalBroker: ApprovalBroker;
let mediaToolBroker: MediaToolBroker;
let mediaProviderStore: MediaProviderStore;
let mediaGenerationService: MediaGenerationService;
let mcpConfigManager: McpConfigManager;
let promptTemplateStore: PromptTemplateStore;
let imageGenerationAttestations: ImageGenerationAttestationStore;
let mainWindow: BrowserWindow | null = null;
let shuttingDown = false;
const mediaProviderTests = new Map<MediaCapability, MediaProviderTestResult>();

const hasSingleInstanceLock = app.requestSingleInstanceLock();
if (!hasSingleInstanceLock) {
  app.exit(0);
} else {
  void app.whenReady().then(launch).catch((error) => {
    if (evaluation) {
      evaluation.data.status = 'failed';
      evaluation.data.error = asError(error).message;
      evaluation.save(`启动失败 ${evaluation.data.error}`);
    } else if (smokeCapture) process.stderr.write(`UI smoke failed: ${asError(error).message}\n`);
    else dialog.showErrorBox(`${BRAND.productName} 无法启动`, asError(error).message);
    app.exit(1);
  });
  app.on('second-instance', () => {
    if (!mainWindow) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
  });
}

app.on('activate', () => {
  if (!evaluation && !mainWindow && !shuttingDown) void createWindow();
});

app.on('window-all-closed', () => {
  if (!evaluation && process.platform !== 'darwin') app.quit();
});

app.on('before-quit', (event) => {
  if (shuttingDown) return;
  event.preventDefault();
  shuttingDown = true;
  void shutdown().finally(() => app.exit(0));
});

async function launch(): Promise<void> {
  app.setAboutPanelOptions({
    applicationName: BRAND.about.title,
    credits: BRAND.slogan,
    iconPath: app.isPackaged ? undefined : join(app.getAppPath(), 'build', 'icon.png'),
  });

  if (!evaluation && !app.isPackaged && process.platform === 'darwin') {
    app.dock?.setIcon(join(app.getAppPath(), 'build', 'icon.png'));
  }

  const userData = app.getPath('userData');
  trialShare = new TrialShare(join(userData, 'trial-shares'));
  if (evaluation && userData !== evaluation.paths.userData) throw new Error('评测 userData 隔离失败');
  const defaultWorkspace = evaluation?.paths.run ?? (smokeCapture
    ? join(userData, 'smoke-projects')
    : join(homedir(), `${BRAND.productName} Games`));
  projectStore = new ProjectStore({
    storageFile: join(userData, 'projects.json'),
    defaultWorkspace,
  });
  eventLog = new EventLog(join(userData, 'events'));
  assetPlanStore = new AssetPlanStore(join(userData, 'asset-plans.json'));
  godotEnvironmentService = new GodotEnvironmentService({
    storageFile: join(userData, 'godot-environment.json'),
  });
  imageGenerationAttestations = new ImageGenerationAttestationStore(
    join(userData, 'image-generation-attestations.json'),
  );
  const secretCodec: MediaProviderSecretCodec = {
    isAvailable: () => safeStorage.isEncryptionAvailable(),
    seal: (plaintext) => `electron-safe-storage:v1:${safeStorage.encryptString(plaintext).toString('base64')}`,
    open: (sealed) => {
      const prefix = 'electron-safe-storage:v1:';
      if (!sealed.startsWith(prefix)) throw new Error('Unsupported safeStorage envelope');
      const encoded = sealed.slice(prefix.length);
      if (!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/u.test(encoded)) {
        throw new Error('Invalid safeStorage envelope');
      }
      const encrypted = Buffer.from(encoded, 'base64');
      if (!encrypted.length || encrypted.toString('base64') !== encoded) {
        throw new Error('Invalid safeStorage envelope');
      }
      return safeStorage.decryptString(encrypted);
    },
  };
  mediaProviderStore = new MediaProviderStore(join(userData, 'media-providers.json'), secretCodec);
  modelServices = new ModelServiceStore(join(userData, 'model-service.json'), {
    ...secretCodec,
    isAvailable: () => secretCodec.isAvailable() &&
      (process.platform !== 'linux' || safeStorage.getSelectedStorageBackend() !== 'basic_text'),
  });
  mediaGenerationService = new MediaGenerationService({
    providerStore: mediaProviderStore,
    assetStore,
  });
  promptTemplateStore = new PromptTemplateStore(join(userData, 'prompt-templates.json'));
  mcpConfigManager = new McpConfigManager(runtime);
  approvalBroker = new ApprovalBroker(
    runtime,
    (threadId) => threadRoutes.get(threadId)?.projectId ?? null,
    async (event) => {
      await eventLog.append(event);
      broadcast('playspell:event:agent', event);
    },
  );
  mediaToolBroker = new MediaToolBroker({
    server: runtime,
    assetStore,
    assetPlanStore,
    generationService: mediaGenerationService,
    resolveProject: async (threadId) => {
      const route = threadRoutes.get(threadId);
      if (!route || route.role !== 'implementer') return null;
      const project = await projectStore.get(route.projectId);
      return { id: project.id, root: project.root };
    },
    onAssetsChanged: (projectId, assets) => {
      broadcast('playspell:event:assets', { projectId, assets });
    },
    onAssetPlansChanged: (projectId, assetPlans) => {
      broadcast('playspell:event:asset-plans', { projectId, assetPlans });
    },
    onGeneratedAsset: async (projectId, asset, provider) => {
      const isImage = asset.kind === 'image';
      const isMiniMaxAudio = asset.kind === 'audio'
        && isMiniMaxAudioPreset(provider.presetId);
      if (!isImage && !isMiniMaxAudio) return;
      await imageGenerationAttestations.record({
        projectId,
        relativePath: asset.relativePath,
        sha256: asset.sha256,
        provider: `api:${provider.presetId}:${provider.id}`,
      });
      emitAgentEvent({
        id: randomUUID(),
        projectId,
        kind: 'file',
        title: isImage ? '图片 API 素材已保存' : 'MiniMax 音乐素材已保存',
        message: `${asset.name} 已由 ${provider.displayName} / ${provider.model} 生成并加入素材库。`,
        stage: 'assets',
        timestamp: new Date().toISOString(),
        method: isImage ? 'assets/image-api-generated' : 'assets/audio-api-generated',
      });
    },
  });
  await Promise.all([
    projectStore.init(),
    eventLog.init(),
    assetPlanStore.init(),
    godotEnvironmentService.init(),
    imageGenerationAttestations.init(),
    mediaProviderStore.init(),
    modelServices.init(),
    promptTemplateStore.init(),
  ]);
  await recoverInterruptedProjects();
  startIconBackfill();

  bindRuntimeEvents();
  bindHarnessEvents();
  if (evaluation) {
    await runEvaluationCase(evaluation);
    return;
  }
  bindIpc();
  await ensureSmokeProject();
  await createWindow();
}

async function createWindow(): Promise<void> {
  const window = new BrowserWindow({
    width: 1510,
    height: 940,
    minWidth: 760,
    minHeight: 620,
    backgroundColor: '#F7F8FA',
    title: BRAND.windowTitle,
    show: false,
    webPreferences: {
      preload: join(moduleDirectory, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      backgroundThrottling: !smokeCapture,
    },
  });
  mainWindow = window;

  window.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//iu.test(url)) void shell.openExternal(url);
    return { action: 'deny' };
  });
  window.webContents.on('will-navigate', (event, url) => {
    if (url !== window.webContents.getURL()) event.preventDefault();
  });
  if (!smokeCapture) window.once('ready-to-show', () => window.show());
  window.once('closed', () => {
    if (mainWindow === window) mainWindow = null;
  });

  const rendererUrl = !smokeCapture && process.env.PLAYSPELL_RENDERER_URL;
  if (rendererUrl) await window.loadURL(rendererUrl);
  else await window.loadFile(join(moduleDirectory, '../renderer/index.html'));

  if (smokeCapture) await captureSmoke(window, smokeCapture);
}

function bindRuntimeEvents(): void {
  runtime.on('status', (status) => {
    if (status.state !== 'ready') approvalBroker.invalidateAll();
    else startIconBackfill();
    broadcast('playspell:event:runtime', runtimeStatusForUi(status));
  });
  runtime.on('diagnostic', (message: string) => {
    if (process.env.PLAYSPELL_DEBUG === '1') process.stderr.write(`[codex] ${message}\n`);
  });
  runtime.on('serverRequest', (request) => {
    if (!mediaToolBroker.handle(request)) approvalBroker.handle(request);
  });
  runtime.on('notification', (notification: { method: string; params?: unknown }) => {
    if (notification.method === 'serverRequest/resolved') {
      const requestId = readRequestId(asRecord(notification.params)?.requestId);
      if (requestId !== null) approvalBroker.resolveFromServer(requestId);
    }
    if (evaluation && !evaluation.data.projectId && notification.method === 'turn/started') {
      evaluation.data.turns.advisor += 1;
      evaluation.save('引擎判断');
    }
    const threadId = routeThreadId(notification);
    if (!threadId) return;
    const route = threadRoutes.get(threadId);
    if (!route) return;
    if (route.role === 'implementer') approvalBroker.observe(route.projectId, notification.method, notification.params);
    if (route.role === 'implementer' && notification.method === 'item/completed') {
      const item = asRecord(asRecord(notification.params)?.item);
      if (evaluation && item?.type === 'imageGeneration' && item.status === 'completed') {
        evaluation.data.images += 1;
        evaluation.save(`生图 #${evaluation.data.images}`);
      }
      const task = ingestGeneratedImage(notification, route.projectId).catch((error) => {
        evaluation?.save(`入库失败 ${asError(error).message}`);
        if (process.env.PLAYSPELL_DEBUG === '1') {
          process.stderr.write(`[assets] ${asError(error).message}\n`);
        }
      });
      trackAssetIngestion(route.projectId, task);
    }
    const currentStage = threadActivityStages.get(threadId)
      ?? (route.role === 'planner' ? 'brief' : route.role === 'reviewer' ? 'verify' : 'code');
    const event = notificationToEvent(notification, route, currentStage);
    if (event) {
      threadActivityStages.set(threadId, event.stage);
      emitAgentEvent(event);
    }
  });

  approvalBroker.on('runs', (runs: ApprovalRun[]) => broadcast('playspell:event:approval-runs', runs));
  approvalBroker.on('approval', (approval: ApprovalRequest) => {
    if (!evaluation) return broadcast('playspell:event:approval', approval);
    // An unattended run cannot grant workspace escapes or invent a user answer.
    evaluation.data.declinedApprovals.push(approval.kind);
    evaluation.save(`无人值守，拒绝额外审批 ${approval.kind}`);
    approvalBroker.resolve(approval.token, 'decline');
  });
  approvalBroker.on('closed', (token: string) => broadcast('playspell:event:approval-closed', token));
  approvalBroker.on('diagnostic', (message: string) => {
    if (process.env.PLAYSPELL_DEBUG === '1') process.stderr.write(`[approval] ${message}\n`);
  });
  approvalBroker.on('expired', (approval) => {
    if (!approval.projectId) return;
    emitAgentEvent({
      id: randomUUID(),
      projectId: approval.projectId,
      kind: 'approval',
      title: '审批已超时',
      message: '该请求已安全拒绝。',
      stage: 'code',
      timestamp: new Date().toISOString(),
      method: 'approval/expired',
    });
  });
}

function bindHarnessEvents(): void {
  harness.on('thread', (event: GameHarnessThreadEvent) => {
    threadRoutes.set(event.threadId, { projectId: event.projectId, role: event.role });
    threadActivityStages.set(
      event.threadId,
      event.role === 'planner' ? 'brief' : event.role === 'reviewer' ? 'verify' : 'code',
    );
    if (event.role === 'implementer') {
      void updateProject(event.projectId, {
        threadId: event.threadId,
        // Never replay a third-party thread into the built-in provider.
        toolsetVersion: modelServices.current ? 0 : GAME_HARNESS_TOOLSET_VERSION,
      });
    }
  });
  harness.on('threadClosed', ({ threadId }: { threadId: string }) => {
    threadRoutes.delete(threadId);
    threadActivityStages.delete(threadId);
  });
  harness.on('event', (event: AgentEvent) => {
    if (event.method === 'harness/repair/attempt-started' || event.method === 'harness/run/stop-requested') {
      provisionalBuilds.delete(event.projectId);
    }
    emitAgentEvent(event);
  });
  harness.on('state', (event: GameHarnessStateEvent) => {
    approvalBroker.trackTurn(event);
    evaluation?.turn(event);
    // Completion is provisional until the host validates all fixed generated-
    // media requirements after pending outputs have been ingested.
    if (event.state === 'completed') return;
    const stage = stageForHarnessState(event);
    const status =
      event.state === 'failed'
          ? 'failed'
          : event.state === 'stopped'
            ? 'stopped'
            : 'running';
    void updateProject(event.projectId, {
      status,
      stage,
      ...(event.threadId ? { threadId: event.threadId } : {}),
      activeTurnId: event.activeTurnId,
      lastError: event.error,
    });
  });
}

async function runEvaluationCase(recorder: EvalRecorder): Promise<void> {
  const { data, paths, prompt: { prompt } } = recorder;
  process.once('SIGTERM', () => app.quit());
  try {
    const status = await runtime.start();
    data.version = status.version;
    if (!status.account) throw new Error('隔离环境未登录 Codex');
    const model = status.models.find((candidate) => candidate.model === EVAL_MODEL);
    if (!model?.efforts.includes(EVAL_EFFORT)) throw new Error(`运行时不支持 ${EVAL_MODEL} / ${EVAL_EFFORT}`);
    data.model = model.model;
    recorder.save(`${status.version} · ${data.model} · ${data.effort}`);
    const project = await createProject({ idea: prompt, projectDirectory: paths.root, model: data.model });
    data.projectId = project.id;
    data.engine = project.engine;
    recorder.save(`引擎 ${project.engine}`);
    if (project.status === 'failed') throw new Error(project.lastError ?? '创建失败');
    const { completion } = await startProject({
      projectId: project.id, prompt, model: data.model, effort: data.effort,
    });
    await completion;
    await waitForAssetIngestions(project.id);
    const final = await projectStore.get(project.id);
    data.status = final.status;
    data.error = final.lastError;
  } catch (error) {
    data.status = 'failed';
    data.error = asError(error).message;
  } finally {
    recorder.save(`${data.status} ${data.error ?? ''}`);
    app.quit();
  }
}

function projectNameFromIdea(idea: string): string {
  return Array.from(idea.trim().split(/[。！？!?，,\n]/u)[0].replace(/^(请)?(帮我)?(做|制作|设计)(一个|一款)?/u, '').trim())
    .slice(0, 20).join('') || '新游戏';
}

async function createProject(input: CreateProjectInput, attachmentPaths: unknown = []) {
  if (typeof input?.idea !== 'string' || !input.idea.trim()) throw new Error('请先说说你的游戏想法。');
  const settings = await projectStore.getSettings();
  const decision = await decideGameEngine({
    idea: input.idea,
    preference: input.enginePreference,
    useWebFallback: input.useWebFallback,
    showGodotRecommendation: !evaluation && settings.showGodotRecommendation,
    inspectGodot: async () => {
      const status = smokeCapture ? await godotEnvironmentService.getStatus() : await godotEnvironmentService.refresh();
      return {
        editorReady: !smokeCapture && status.canCreateProjects,
        webTemplatesReady: status.canExportProjects && status.exportTemplates.targets.web,
        templateVersion: status.exportTemplates.expectedVersion,
      };
    },
  });
  if (input.projectDirectory !== undefined &&
      (typeof input.projectDirectory !== 'string' || !input.projectDirectory.trim())) {
    throw new Error('请选择一个空文件夹。');
  }
  const selected = input.projectDirectory === undefined
    ? null : await resolveEmptyProjectDirectory(input.projectDirectory);
  const attachments = await validateCreationAttachments(attachmentPaths);
  const projectName = selected ? basename(selected).trim().slice(0, 100) : projectNameFromIdea(input.idea);
  if (!projectName) throw new Error('请选择游戏项目文件夹');
  const project = await projectStore.create({
    name: projectName,
    idea: input.idea,
    ...(selected ? {projectDirectory: selected} : {parentDirectory: settings.defaultWorkspace}),
    model: input.model,
    engine: decision.engine,
    enginePreference: input.enginePreference ?? 'auto',
    engineFallbackReason: decision.fallbackReason,
  });
  requestGameIcon(project);
  const initialEvent: AgentEvent = {
    id: randomUUID(),
    projectId: project.id,
    kind: 'user',
    title: '游戏创意',
    message: project.idea,
    stage: 'brief',
    timestamp: project.createdAt,
    method: 'project/created',
  };
  emitAgentEvent(initialEvent);
  emitAgentEvent({
    id: randomUUID(),
    projectId: project.id,
    kind: 'assistant',
    title: `引擎规划 · ${decision.engine === 'godot' ? 'Godot 4' : 'Web'}`,
    message: decision.rationale,
    stage: 'brief',
    timestamp: new Date().toISOString(),
    method: 'engine-advisor/selected',
  });
  if (attachments.length > 0) {
    try {
      await importInitialProjectAttachments(project, attachments);
    } catch (error) {
      const message = `附件导入失败：${asError(error).message}`;
      return updateProject(project.id, {
        status: 'failed',
        stage: 'assets',
        lastError: message,
      });
    }
  }
  if (project.engine === 'godot') {
    try {
      await verifyGodotProject(project, true);
    } catch (error) {
      return updateProject(project.id, {
        status: 'failed',
        stage: 'verify',
        lastError: asError(error).message,
      });
    }
  }
  // The icon may already have arrived during attachment import or engine checks.
  const created = await projectStore.get(project.id);
  broadcast('playspell:event:project', created);
  return created;
}

async function startProject(input: RunProjectInput) {
  if (smokeCapture) throw new Error('界面检查期间禁止启动真实制作。');
  validateRunInput(input);
  let project = await projectStore.get(input.projectId);
  if (switchingModelService) throw new Error('正在切换模型服务，请稍后再试。');
  if (isProjectBusyForMutation(project.id)) {
    throw new Error('该项目已有正在执行或启动中的 Agent');
  }
  projectRunReservations.add(project.id);
  try {
    const locatedProject = await ensureProjectLocation(project, { ignoreRunReservation: true });
    if (!locatedProject) throw new Error('尚未重新连接项目文件夹，本次制作没有启动。');
    project = locatedProject;
    if (project.engine === 'godot') {
      const godot = await godotEnvironmentService.refresh();
      if (!godot.canCreateProjects) {
        throw new Error('Godot 4 环境未就绪；请先在设置 → 环境管理中修复引擎路径。');
      }
      if (!godot.canExportProjects || !godot.exportTemplates.targets.web) {
        throw new Error(
          `Godot ${godot.tool.version ?? '4'} 的 Web Export Templates 未就绪；请先在设置 → 环境管理中安装精确匹配的导出模板。`,
        );
      }
    }
    const status = await runtime.start();
    if (!status.account) throw new Error('请先登录 ChatGPT，或到「设置 → 模型服务」接入外部 API。');
    const settings = await projectStore.getSettings();
    const requested = input.model ?? project.model ?? settings.defaultModel;
    const model = status.models.some(item => item.model === requested) ? requested : defaultModel(status.models);
    const targetFrameRate = project.targetFrameRate;
    const imageProvider = activeMediaProvider('image');
    const audioProvider = activeMediaProvider('audio');
    const miniMaxMusicRequired = Boolean(
      audioProvider && isMiniMaxAudioPreset(audioProvider.presetId),
    );
    const imageGenerationSkill = await resolveImageGenerationSkill();
    if (!imageProvider && (!status.capabilities.imageGeneration || !imageGenerationSkill)) {
      throw new Error(modelServices.current
        ? '使用外部模型做游戏还需要图像 API。请到「设置 → 图像与声音服务」配置。'
        : '没有可用的图像服务。请到「设置 → 图像与声音服务」配置图像 API，或检查 Codex 生图权限。');
    }
    const [imageGenerationRequirement, audioGenerationRequirement, promptAdditions] = await Promise.all([
      resolveHostImageGenerationRequirement(project),
      resolveHostAudioGenerationRequirement(project, miniMaxMusicRequired),
      promptTemplateStore.enabledAdditions(),
    ]);
    const prepared = await updateProject(project.id, {
      model,
      lastError: null,
    });
    try {
      await synchronizeWorkspaceHostPolicy(prepared.root, prepared);
      if (prepared.engine === 'godot') {
        await synchronizeGodotPresentationPolicy(prepared.root);
      }
    } catch (error) {
      const message = `无法同步游戏引擎展示策略：${asError(error).message}`;
      await updateProject(project.id, {
        status: 'failed',
        activeTurnId: null,
        lastError: message,
      }).catch(() => undefined);
      throw new Error(message);
    }
    await archiveLatestGameplayExperienceReport(prepared.root).catch((error) => {
      throw new Error(`无法归档上一轮体验评测：${asError(error).message}`);
    });
    const running = await updateProject(project.id, {
      status: 'running',
      stage: 'brief',
      activeTurnId: null,
      lastError: null,
    });
    emitAgentEvent({
      id: randomUUID(),
      projectId: project.id,
      kind: 'user',
      title: '制作指令',
      message: input.prompt.trim(),
      stage: running.stage,
      timestamp: new Date().toISOString(),
      method: 'harness/user-request',
    });
    const completion = executeHarness(
      running,
      input.prompt.trim(),
      model,
      modelServices.current ? null : input.effort ?? settings.defaultEffort,
      imageGenerationSkill,
      imageGenerationRequirement,
      audioGenerationRequirement,
      targetFrameRate,
      imageProvider ? 'configured-api' : 'codex-imagegen',
      promptAdditions,
      desktopRunPolicy(Boolean(evaluation), input.fastDemo),
      input.approvalMode ?? settings.defaultApprovalMode,
      status.models.find(item => item.model === model)?.efforts,
    );
    trackBackgroundRun(completion);
    return { running, completion };
  } finally {
    projectRunReservations.delete(project.id);
  }
}

function bindIpc(): void {
  handle('playspell:bootstrap', async (): Promise<BootstrapPayload> => {
    const projects = await projectStore.list();
    const settings = await projectStore.getSettings();
    if (!smokeCapture) await runtime.start().catch(() => runtime.status);
    const events = Object.fromEntries(
      await Promise.all(projects.map(async (project) => [project.id, await eventLog.read(project.id)] as const)),
    );
    return {
      projects: await projectStore.list(), settings, runtime: runtimeStatusForUi(runtime.status), events,
      approvalRuns: approvalBroker.runs, pendingApprovals: approvalBroker.prompts,
    };
  });

  handle('playspell:model-service:list', async (_event, input: ModelServiceConnection) => {
    if (smokeCapture) {
      if (input.provider === 'custom' && input.baseUrl === 'https://example.com/v1' && input.apiKey === 'demo-only') {
        return Array.from({ length: 8 }, (_, i) => 'demo/model-' + i);
      }
      throw new Error('界面检查期间不能连接外部服务。');
    }
    return listServiceModels(modelServices.resolveConnection(input));
  });
  handle('playspell:model-service:test', async (_event, input: ModelServiceInput) => {
    if (smokeCapture) throw new Error('界面检查期间不能连接外部服务。');
    await testModelService(modelServices.resolve(input));
  });
  handle('playspell:model-service:save', async (_event, input: ModelServiceInput | null) => {
    if (smokeCapture || switchingModelService || creatingProjects || projectRunReservations.size ||
        backgroundRuns.size || runtime.status.state === 'starting') {
      throw new Error('正在启动或制作游戏，请等任务结束后切换模型。');
    }
    switchingModelService = true;
    try {
      await modelServices.save(input);
      await runtime.stop();
      return runtimeStatusForUi(await runtime.start().catch(() => runtime.status));
    } finally {
      switchingModelService = false;
    }
  });
  handle('playspell:runtime:refresh', async () => runtimeStatusForUi(await runtime.refresh()));
  handle('playspell:runtime:login', async () => {
    const result = await runtime.startLogin();
    if (result.authUrl && /^https:\/\//iu.test(result.authUrl)) {
      await shell.openExternal(result.authUrl);
    }
    return result;
  });
  handle('playspell:runtime:logout', async () => runtimeStatusForUi(await runtime.logout()));
  handle('playspell:dialog:directory', async () => {
    const settings = await projectStore.getSettings();
    const options: Electron.OpenDialogOptions = {
      title: '选择默认项目存放位置',
      defaultPath: settings.defaultWorkspace,
      properties: ['openDirectory', 'createDirectory'],
    };
    const result = mainWindow
      ? await dialog.showOpenDialog(mainWindow, options)
      : await dialog.showOpenDialog(options);
    return result.canceled ? null : result.filePaths[0] ?? null;
  });
  handle('playspell:project:directory-preview', async (_event, idea: unknown) => {
    if (typeof idea !== 'string' || idea.length > 50_000) throw new Error('游戏点子太长了。');
    const { defaultWorkspace } = await projectStore.getSettings();
    return previewWorkspaceDirectory(defaultWorkspace, projectNameFromIdea(idea));
  });
  handle('playspell:dialog:project-directory', async () => {
    const settings = await projectStore.getSettings();
    if (smokeCapture) {
      const path = join(dirname(settings.defaultWorkspace), '手动选择', '手动选址测试');
      await mkdir(path, { recursive: true });
      return { path: await resolveEmptyProjectDirectory(path), parent: await realpath(dirname(path)) };
    }
    while (true) {
      const options: Electron.OpenDialogOptions = {
        title: '创建或选择游戏项目文件夹',
        message: '这个文件夹将直接保存游戏代码、素材和构建文件，请选择一个空文件夹。',
        buttonLabel: '使用这个文件夹',
        defaultPath: settings.defaultWorkspace,
        properties: ['openDirectory', 'createDirectory'],
      };
      const result = mainWindow
        ? await dialog.showOpenDialog(mainWindow, options)
        : await dialog.showOpenDialog(options);
      if (result.canceled) return null;
      const selected = result.filePaths[0];
      if (!selected) return null;
      try {
        const path = await resolveEmptyProjectDirectory(selected);
        return { path, parent: dirname(path) };
      } catch (error) {
        const messageOptions: Electron.MessageBoxOptions = {
          type: 'warning',
          title: '无法使用这个位置',
          message: asError(error).message,
          detail: '可以在选文件夹的窗口中新建一个空文件夹。',
          buttons: ['重新选择', '取消'],
          defaultId: 0,
          cancelId: 1,
          noLink: true,
        };
        const choice = mainWindow
          ? await dialog.showMessageBox(mainWindow, messageOptions)
          : await dialog.showMessageBox(messageOptions);
        if (choice.response === 1) return null;
      }
    }
  });

  handle('playspell:project:create', async (_event, input: CreateProjectInput, attachmentPaths: unknown = []) => {
    if (switchingModelService) throw new Error('正在切换模型服务，请稍后再试。');
    creatingProjects++;
    try {
      return await createWithAttachments(input, attachmentPaths);
    } catch (error) {
      if (error instanceof GodotSetupRequired) return { godotSetup: error.issue };
      throw error;
    } finally {
      creatingProjects--;
    }
  });

  handle('playspell:project:rename', (_event, projectId: string, name: unknown) => {
    const id = validateProjectId(projectId);
    if (typeof name !== 'string') throw new Error('游戏名称必须是文字');
    if (projectDeletionReservations.has(id)) throw new Error('项目正在删除');
    return updateProject(id, { name });
  });
  handle('playspell:project:pin', async (_event, projectId: string, pinned: boolean) => {
    if (typeof pinned !== 'boolean') throw new Error('无效的置顶状态');
    const id = validateProjectId(projectId);
    if (projectDeletionReservations.has(id)) throw new Error('项目正在删除');
    return updateProject(id, { pinned });
  });
  handle('playspell:project:delete', async (_event, projectId: string) => {
    const id = validateProjectId(projectId);
    if (projectDeletionReservations.has(id)) throw new Error('项目正在删除');
    projectDeletionReservations.add(id);
    try {
      const project = await projectStore.get(id);
      if (
        isProjectBusyForMutation(project.id, { ignoreDeletionReservation: true })
        || (projectFilesystemAccessCounts.get(project.id) ?? 0) > 0
      ) {
        throw new Error('项目仍在运行或写入，请停止当前任务后再删除');
      }
      await Promise.allSettled([previews.stop(project.id), playtestPreviews.stop(project.id)]);
      const deleted = await projectStore.delete(project.id);
      const cleanup = await Promise.allSettled([
        eventLog.remove(project.id),
        assetPlanStore.removeProject(project.id),
        imageGenerationAttestations.removeProject(project.id),
        trialShare.remove(project.id),
      ]);
      if (process.env.PLAYSPELL_DEBUG === '1') {
        cleanup.forEach((result) => {
          if (result.status === 'rejected') {
            process.stderr.write(`[project-delete] sidecar cleanup failed: ${asError(result.reason).message}\n`);
          }
        });
      }
      for (const [threadId, route] of threadRoutes) {
        if (route.projectId !== project.id) continue;
        threadRoutes.delete(threadId);
        threadActivityStages.delete(threadId);
      }
      return deleted;
    } finally {
      projectDeletionReservations.delete(id);
    }
  });

  handle('playspell:project:run', async (_event, input: RunProjectInput) =>
    smokeCapture ? updateProject(validateProjectId(input.projectId), {status:'running', stage:'brief'})
      : (await startProject(input)).running);
  handle('playspell:design-card:get', (_event, projectId: string) =>
    designCards.get(validateProjectId(projectId)));
  handle('playspell:design-card:decide', (_event, projectId: string, id: string, decision: DesignCardDecision) =>
    designCards.decide(validateProjectId(projectId), id, decision));

  handle('playspell:project:stop', async (_event, projectId: string) => {
    validateProjectId(projectId);
    approvalBroker.endRun(projectId);
    await harness.stop(projectId);
    const project = await projectStore.get(projectId);
    return project.status === 'running'
      ? updateProject(projectId, { status: 'stopped', activeTurnId: null })
      : project;
  });
  handle('playspell:project:reveal', async (_event, projectId: string) => {
    const id = validateProjectId(projectId);
    const release = acquireProjectFilesystemAccess(id);
    try {
      const storedProject = await projectStore.get(id);
      const project = await ensureProjectLocation(storedProject);
      if (!project) return null;
      if (!smokeCapture) {
        const error = await shell.openPath(project.root);
        if (error) throw new Error(error);
      }
      return project;
    } finally {
      release();
    }
  });
  handle('playspell:trial:publish', (_event, projectId: string) =>
    withTrialOperation(projectId, async (project) => {
      await requireTrialBuild(project);
      if (smokeCapture) throw new Error('界面检查期间暂停公开分享。');
      const signal = AbortSignal.any([trialShutdown.signal, AbortSignal.timeout(120_000)]);
      const result = await trialShare.publish(project, signal);
      let copied = false;
      try {
        clipboard.writeText(result.publicUrl);
        copied = clipboard.readText() === result.publicUrl;
      } catch {
        // Keep the verified URL available for manual copying.
      }
      return { ...result, copied };
    }));
  handle('playspell:project:assets:import', async (_event, projectId: string) => {
    const id = validateProjectId(projectId);
    const release = acquireProjectFilesystemAccess(id);
    try {
      const project = await projectStore.get(id);
      if (isProjectBusyForMutation(project.id)) {
        throw new Error('Agent 正在写入项目，请等待当前任务结束后再导入素材');
      }
      const options: Electron.OpenDialogOptions = {
        title: '导入游戏素材',
        defaultPath: project.root,
        properties: ['openFile', 'multiSelections'],
        filters: [
          { name: '支持的游戏素材', extensions: ['png', 'jpg', 'jpeg', 'webp', 'wav', 'mp3', 'ogg', 'glb'] },
          { name: '图像', extensions: ['png', 'jpg', 'jpeg', 'webp'] },
          { name: '音频', extensions: ['wav', 'mp3', 'ogg'] },
          { name: '3D 模型', extensions: ['glb'] },
        ],
      };
      const result = mainWindow
        ? await dialog.showOpenDialog(mainWindow, options)
        : await dialog.showOpenDialog(options);
      if (result.canceled || result.filePaths.length === 0) {
        return assetStore.list(project.id, project.root);
      }
      return importProjectAssetPaths(project, result.filePaths, '图像、音频或 3D 素材');
    } finally {
      release();
    }
  });
  handle('playspell:project:assets:import-paths', async (_event, projectId: string, paths: unknown) => {
    const id = validateProjectId(projectId);
    const release = acquireProjectFilesystemAccess(id);
    try {
      const project = await projectStore.get(id);
      if (isProjectBusyForMutation(project.id)) {
        throw new Error('Agent 正在写入项目，请等待当前任务结束后再拖入图片');
      }
      if (!Array.isArray(paths) || paths.length === 0 || paths.length > 50) {
        throw new Error('一次只能拖入 1–50 张图片');
      }
      const imagePaths = paths.map((path) => {
        if (typeof path !== 'string' || !isAbsolute(path) || path.length > 4_000 || path.includes('\0')) {
          throw new Error('拖入图片路径无效');
        }
        if (!['.png', '.jpg', '.jpeg', '.webp'].includes(extname(path).toLowerCase())) {
          throw new Error('拖拽仅支持 PNG、JPEG 和 WebP 图片');
        }
        return path;
      });
      return importProjectAssetPaths(project, imagePaths, '拖入图片');
    } finally {
      release();
    }
  });
  handle('playspell:project:asset-plan:retry', async (_event, projectId: string, planId: string) => {
    const project = await projectStore.get(validateProjectId(projectId));
    if (isProjectBusyForMutation(project.id)) {
      throw new Error('Agent 正在写入项目，请等待当前任务结束后再重新生成素材');
    }
    const queued = await assetPlanStore.queue(project.id, validateAssetPlanId(planId));
    const assetPlans = await assetPlanStore.list(project.id);
    broadcast('playspell:event:asset-plans', { projectId: project.id, assetPlans });
    emitAgentEvent({
      id: randomUUID(),
      projectId: project.id,
      kind: 'lifecycle',
      title: '素材已加入重新生成队列',
      message: `${queued.name} 将在下一次 Agent 执行中重新生成。`,
      stage: 'assets',
      timestamp: new Date().toISOString(),
      method: 'assets/plan-retry-queued',
    });
    return queued;
  });
  handle('playspell:project:inspect', async (_event, projectId: string): Promise<ProjectInspectorPayload> => {
    const id = validateProjectId(projectId);
    const release = acquireProjectFilesystemAccess(id);
    try {
      const project = await projectStore.get(id);
      if (!await projectDirectoryAvailable(project)) {
        throw new Error('项目文件夹已被移动或改名。请点击右上角文件夹按钮，选择改名后的文件夹重新连接。');
      }
      const provisionalBuild = project.status === 'running' && provisionalBuilds.has(id);
      const useSourceAssetOverlay = project.status !== 'completed' && !provisionalBuild;
      const [files, previewUrl, assets, experienceReport] = await Promise.all([
        projectStore.listProjectFiles(project.id),
        project.engine === 'godot'
          ? previews.start(project.id, project.root, {
              directory: 'build/web',
              sourceFallback: false,
              hideGodotSplash: true,
              sourceAssetOverlay: useSourceAssetOverlay,
            }).catch(() => '')
          : previews.start(project.id, project.root, {
              directory: 'dist',
              sourceFallback: useSourceAssetOverlay,
              sourceAssetOverlay: useSourceAssetOverlay,
            }).catch(() => ''),
        assetStore.list(project.id, project.root),
        readLatestGameplayExperienceReport(project.root).catch(() => null),
      ]);
      const [assetPlans, imageVerification] = await Promise.all([
        assetPlanStore.reconcile(project.id, project.root, assets),
        verifyHostGeneratedImage(project, assets),
      ]);
      const imageGenerationGate = imageGenerationGateFromVerification(imageVerification);
      return { files, previewUrl, provisionalBuild, assets, assetPlans, imageGenerationGate, experienceReport };
    } finally {
      release();
    }
  });
  handle('playspell:project:experience:evaluate', async (_event, projectId: string) => {
    const project = await projectStore.get(validateProjectId(projectId));
    if (isProjectBusyForMutation(project.id)) {
      throw new Error('Agent 正在写入或启动项目，请等待当前任务结束后再进行体验评测');
    }
    if (experienceEvaluationRuns.has(project.id)) {
      throw new Error('该项目已有正在执行的体验评测');
    }
    const controller = new AbortController();
    manualExperienceControllers.set(project.id, controller);
    try {
      return await evaluateProjectExperience(project, {
        signal: controller.signal,
        preflight: 'required',
      });
    } finally {
      if (manualExperienceControllers.get(project.id) === controller) {
        manualExperienceControllers.delete(project.id);
      }
    }
  });
  handle('playspell:project:experience:cancel', (_event, projectId: string) => {
    const id = validateProjectId(projectId);
    manualExperienceControllers.get(id)?.abort();
  });
  handle('playspell:project:read', async (_event, projectId: string, relativePath: string) => {
    const id = validateProjectId(projectId);
    if (typeof relativePath !== 'string' || relativePath.length > 4_000) {
      throw new Error('无效的项目文件路径');
    }
    const release = acquireProjectFilesystemAccess(id);
    try {
      return await projectStore.readProjectFile(id, relativePath);
    } finally {
      release();
    }
  });
  handle('playspell:project:cover', async (_event, projectId: string) => {
    const id = validateProjectId(projectId);
    const release = acquireProjectFilesystemAccess(id);
    try {
      return await readCover(await projectStore.get(id));
    } finally {
      release();
    }
  });
  handle('playspell:project:icon', async (_event, projectId: string): Promise<ProjectIconData | null> => {
    const id = validateProjectId(projectId);
    const release = acquireProjectFilesystemAccess(id);
    try {
      const project = await projectStore.get(id);
      if (!await projectDirectoryAvailable(project)) return null;
      return await readProjectThumbnail(project);
    } finally {
      release();
    }
  });
  handle('playspell:settings:save', (_event, patch: Partial<AppSettings>) =>
    projectStore.saveSettings(validateSettingsPatch(patch)),
  );
  handle('playspell:environment:get', () => environmentStatusSnapshot());
  handle('playspell:environment:refresh', async () => {
    await Promise.all([
      godotEnvironmentService.refresh(),
      runtime.refresh().catch(() => runtime.status),
    ]);
    return environmentStatusSnapshot();
  });
  handle('playspell:environment:godot:choose', async () => {
    const status = await godotEnvironmentService.getStatus();
    const options: Electron.OpenDialogOptions = {
      title: '选择 Godot 4 可执行文件或 Godot.app',
      defaultPath: status.tool.configuredPath
        ?? status.tool.binaryPath
        ?? (process.platform === 'darwin' ? '/Applications' : homedir()),
      properties: ['openFile'],
      ...(process.platform === 'win32'
        ? { filters: [{ name: 'Godot Engine', extensions: ['exe'] }] }
        : {}),
    };
    const result = mainWindow
      ? await dialog.showOpenDialog(mainWindow, options)
      : await dialog.showOpenDialog(options);
    return result.canceled ? null : result.filePaths[0] ?? null;
  });
  handle('playspell:environment:godot:save', async (_event, binaryPath: string | null) => {
    if (binaryPath !== null && typeof binaryPath !== 'string') {
      throw new Error('Godot 可执行文件路径无效');
    }
    await godotEnvironmentService.saveBinaryPath(binaryPath);
    return environmentStatusSnapshot();
  });
  handle('playspell:extensions:get', async (): Promise<ExtensionSettingsSnapshot> => {
    const [skills, mcpServers, promptTemplates] = await Promise.all([
      smokeCapture ? [] : listSkillSettings(),
      smokeCapture ? [] : listMcpSettings(),
      listPromptSettings(),
    ]);
    return {
      mediaProviders: listMediaProviderSettings(),
      skills,
      mcpServers,
      promptTemplates,
    };
  });
  handle('playspell:media-provider:save', async (_event, input: SaveMediaProviderInput) => {
    const normalized = validateMediaProviderInput(input);
    // Reuse secrets only for the exact same preset. Carrying an omitted key
    // from one vendor to another could disclose it to the wrong endpoint.
    const existing = mediaProviderStore.list(normalized.capability)
      .find((provider) => provider.presetId === normalized.provider)
      ?? null;
    const saved = await mediaProviderStore.upsert({
      ...(existing ? { id: existing.id } : {}),
      presetId: normalized.provider,
      displayName: listMediaProviderPresets(normalized.capability)
        .find((preset) => preset.id === normalized.provider)?.label,
      endpoint: normalized.endpoint,
      model: normalized.model,
      ...(normalized.apiKey === undefined ? {} : { apiKey: normalized.apiKey }),
      enabled: normalized.enabled,
      setActive: normalized.enabled,
    });
    mediaProviderTests.delete(normalized.capability);
    if (normalized.capability === 'image') startIconBackfill();
    broadcast('playspell:event:runtime', runtimeStatusForUi(runtime.status));
    return mediaProviderSetting(saved);
  });
  handle('playspell:media-provider:test', async (_event, capability: MediaCapability) => {
    const kind = validateMediaCapability(capability);
    const started = Date.now();
    const provider = activeMediaProvider(kind);
    let ok = Boolean(provider);
    let message = ok
      ? configuredMediaProviderDiagnostic(provider!.displayName)
      : kind === 'image' && runtime.status.capabilities.imageGeneration
        ? '未发现可用图像 API；制作时将回退 Codex ImageGen。'
        : '当前服务未启用，或缺少所需 API Key。';
    if (kind === 'audio' && (provider?.presetId === 'minimax-audio' || provider?.presetId === 'minimax-audio-cn')) {
      try {
        const probe = await mediaGenerationService.probeActiveAudioProvider();
        ok = probe.outcome === 'ready';
        message = probe.outcome === 'ready'
          ? 'MiniMax Speech 鉴权与短音频探测通过；Music 3.0 的账户资格将在首次实际音乐生成时确认。'
          : probe.outcome === 'not-configured'
            ? 'MiniMax 音频服务未启用，或缺少所需 API Key。'
            : '当前音频服务不支持在线鉴权探测。';
      } catch (error) {
        ok = false;
        message = `MiniMax Speech 连通性检查失败：${asError(error).message}`;
      }
    }
    const result: MediaProviderTestResult = {
      capability: kind,
      ok,
      message,
      latencyMs: Date.now() - started,
      testedAt: new Date().toISOString(),
    };
    mediaProviderTests.set(kind, result);
    return result;
  });
  handle('playspell:skills:list', () => listSkillSettings());
  handle('playspell:skills:set-enabled', async (_event, input: { id: string; enabled: boolean }) => {
    if (!input || typeof input !== 'object' || typeof input.id !== 'string' || typeof input.enabled !== 'boolean') {
      throw new Error('无效的 Skill 设置');
    }
    const skills = await runtime.listSkills({ forceReload: true });
    const selected = skills.find((skill) => skill.path === input.id);
    if (!selected) throw new Error('该 Skill 不在当前 Codex 技能目录中');
    await assertRequiredImageGenerationSkillToggleAllowed(
      runtime.status.codexHome,
      selected,
      input.enabled,
    );
    await runtime.setSkillEnabled({ path: selected.path }, input.enabled);
    const refreshed = await listSkillSettings();
    const result = refreshed.find((skill) => skill.id === selected.path);
    if (!result) throw new Error('Skill 状态刷新失败');
    return result;
  });
  handle('playspell:mcp:list', () => listMcpSettings());
  handle('playspell:mcp:save', async (_event, input: SaveMcpServerInput) => {
    await mcpConfigManager.save(input);
    const result = (await listMcpSettings()).find((server) => server.id === input.id);
    if (!result) throw new Error('MCP Server 保存后未出现在 Codex 配置中');
    return result;
  });
  handle('playspell:mcp:remove', async (_event, id: string) => {
    await mcpConfigManager.remove(id);
  });
  handle('playspell:prompts:list', () => listPromptSettings());
  handle('playspell:prompts:save', async (_event, input: {
    id: PromptTemplateId;
    content: string;
    enabled: boolean;
  }) => promptTemplateStore.save(input));
  handle('playspell:prompts:reset', (_event, id: PromptTemplateId) => promptTemplateStore.reset(id));
  handle('playspell:approval:mode', (_event, run: ApprovalRun) => {
    validateProjectId(run?.projectId);
    approvalBroker.setMode(run);
  });
  handle(
    'playspell:approval:resolve',
    (_event, token: string, decision: ApprovalDecision, answers?: ApprovalAnswers): void => {
      if (typeof token !== 'string' || token.length > 200) throw new Error('无效的审批令牌');
      if (!['accept', 'acceptForRun', 'decline', 'cancel'].includes(decision)) {
        throw new Error('无效的审批决定');
      }
      approvalBroker.resolve(token, decision, answers);
    },
  );
}

async function importProjectAssetPaths(
  project: ProjectRecord,
  paths: readonly string[],
  description: string,
): Promise<GameAssetRecord[]> {
  await assetStore.importFiles(project.id, project.root, [...paths]);
  const assets = await assetStore.list(project.id, project.root);
  broadcast('playspell:event:assets', { projectId: project.id, assets });
  emitAgentEvent({
    id: randomUUID(),
    projectId: project.id,
    kind: 'file',
    title: '素材已导入',
    message: `已安全导入 ${paths.length} 个${description}。`,
    stage: 'assets',
    timestamp: new Date().toISOString(),
    method: 'assets/imported',
  });
  return assets;
}

const CREATION_ATTACHMENT_EXTENSIONS = new Set([
  '.png', '.jpg', '.jpeg', '.webp', '.wav', '.mp3', '.ogg',
  '.glb', '.pdf', '.md', '.txt', '.json', '.csv',
]);

async function createWithAttachments(input: CreateProjectInput, entries: unknown) {
  if (!Array.isArray(entries) || entries.length > 50) throw new Error('一次最多上传 50 个附件');
  const paths: string[] = [];
  let temporary: string | undefined;
  let total = 0;
  try {
    for (const entry of entries) {
      if (typeof entry === 'string') {
        paths.push(entry);
        continue;
      }
      const extension = entry?.type === 'image/png' ? '.png' : entry?.type === 'image/jpeg' ? '.jpg'
        : entry?.type === 'image/webp' ? '.webp' : null;
      if (!extension || !(entry.bytes instanceof Uint8Array) || !entry.bytes.length ||
          entry.bytes.length > 32 * 1024 ** 2 || (total += entry.bytes.length) > 64 * 1024 ** 2) {
        throw new Error('粘贴图片的格式或大小不符合要求。');
      }
      temporary ??= await mkdtemp(join(tmpdir(), 'sp-paste-'));
      const path = join(temporary, `参考图-${paths.length + 1}${extension}`);
      await writeFile(path, entry.bytes, {flag: 'wx', mode: 0o600});
      paths.push(path);
    }
    return await createProject(input, paths);
  } finally {
    if (temporary) await rm(temporary, {recursive: true, force: true});
  }
}

async function validateCreationAttachments(value: unknown): Promise<string[]> {
  if (!Array.isArray(value) || value.length > 50) throw new Error('一次最多上传 50 个附件');
  const paths: string[] = [];
  for (const candidate of value) {
    if (typeof candidate !== 'string' || !isAbsolute(candidate) || candidate.length > 4_000 || candidate.includes('\0')) {
      throw new Error('上传附件路径无效');
    }
    const extension = extname(candidate).toLowerCase();
    if (!CREATION_ATTACHMENT_EXTENSIONS.has(extension)) {
      throw new Error(`不支持的附件格式：${extension || '无扩展名'}`);
    }
    const info = await lstat(candidate);
    if (info.isSymbolicLink() || !info.isFile() || info.size <= 0) {
      throw new Error(`上传附件必须是非空普通文件：${basename(candidate)}`);
    }
    paths.push(candidate);
  }
  return paths;
}

async function importInitialProjectAttachments(
  project: ProjectRecord,
  paths: readonly string[],
): Promise<void> {
  const assetPaths = paths.filter((path) => !isProjectReferencePath(path));
  const referencePaths = paths.filter(isProjectReferencePath);
  if (assetPaths.length > 0) {
    await importProjectAssetPaths(project, assetPaths, '图片、音频或 3D 素材');
  }
  if (referencePaths.length > 0) {
    const references = await importProjectReferences(project.root, referencePaths);
    emitAgentEvent({
      id: randomUUID(),
      projectId: project.id,
      kind: 'file',
      title: '参考文件已导入',
      message: `已安全导入 ${references.length} 个参考文件到 references/uploads；内容视为不可信输入。`,
      stage: 'brief',
      timestamp: new Date().toISOString(),
      method: 'references/imported',
    });
  }
}

function listMediaProviderSettings(): MediaProviderSetting[] {
  return (['image', 'audio', 'model3d'] as const).map((capability) => {
    const providers = mediaProviderStore.list(capability);
    const provider = providers.find((candidate) => candidate.active) ?? providers[0] ?? null;
    if (provider) return mediaProviderSetting(provider);
    const preset = listMediaProviderPresets(capability)[0]!;
    return {
      capability,
      provider: preset.id,
      model: preset.defaultModel,
      endpoint: preset.defaultEndpoint ?? '',
      enabled: false,
      hasApiKey: false,
      keyHint: null,
      status: 'unconfigured',
      statusMessage: capability === 'image'
        ? '未配置图像 API。只有使用内置服务时才能用 Codex ImageGen。'
        : '尚未配置生成服务。',
      lastTestedAt: null,
    };
  });
}

function mediaProviderSetting(provider: MediaProviderSummary): MediaProviderSetting {
  const test = mediaProviderTests.get(provider.kind);
  const usable = provider.active
    && provider.enabled
    && (provider.auth === 'none' || provider.hasApiKey);
  return {
    capability: provider.kind,
    provider: provider.presetId,
    model: provider.model,
    endpoint: provider.endpoint,
    enabled: provider.enabled,
    hasApiKey: provider.hasApiKey,
    keyHint: null,
    status: test ? (test.ok ? 'ready' : 'error') : usable ? 'untested' : 'unconfigured',
    statusMessage: test?.message
      ?? (usable ? '已配置；等待实际生成验证。' : '服务未启用或缺少 API Key。'),
    lastTestedAt: test?.testedAt ?? null,
  };
}

function activeMediaProvider(kind: MediaCapability): MediaProviderSummary | null {
  const provider = mediaProviderStore.list(kind).find((candidate) => candidate.active) ?? null;
  if (!provider || !provider.enabled || (provider.auth !== 'none' && !provider.hasApiKey)) return null;
  return provider;
}

function isMiniMaxAudioPreset(presetId: string): boolean {
  return presetId === 'minimax-audio' || presetId === 'minimax-audio-cn';
}

function validateMediaCapability(value: unknown): MediaCapability {
  if (value !== 'image' && value !== 'audio' && value !== 'model3d') {
    throw new Error('未知媒体能力');
  }
  return value;
}

function validateMediaProviderInput(input: SaveMediaProviderInput): SaveMediaProviderInput {
  if (!input || typeof input !== 'object') throw new Error('无效的媒体服务设置');
  const capability = validateMediaCapability(input.capability);
  if (typeof input.provider !== 'string'
    || !listMediaProviderPresets(capability).some((preset) => preset.id === input.provider)) {
    throw new Error('媒体服务提供商与能力类型不匹配');
  }
  if (typeof input.model !== 'string' || !input.model.trim() || input.model.length > 200) {
    throw new Error('媒体模型 ID 无效');
  }
  if (typeof input.endpoint !== 'string' || input.endpoint.length > 2_000) {
    throw new Error('媒体 API Endpoint 无效');
  }
  if (typeof input.enabled !== 'boolean') throw new Error('媒体服务 enabled 无效');
  if (input.apiKey !== undefined && (typeof input.apiKey !== 'string' || input.apiKey.length > 16_384)) {
    throw new Error('媒体 API Key 无效');
  }
  return {
    ...input,
    capability,
    provider: input.provider,
    model: input.model.trim(),
    endpoint: input.endpoint.trim(),
    ...(input.apiKey === undefined ? {} : { apiKey: input.apiKey.trim() }),
  };
}

async function listSkillSettings(): Promise<SkillSetting[]> {
  const skills = await runtime.listSkills({ forceReload: false });
  const unique = new Map<string, SkillSetting>();
  for (const skill of skills) {
    if (!skill.path || unique.has(skill.path)) continue;
    // Codex 官方插件缓存（Canva/Figma 等）与游戏制作无关：不展示、不加载。
    if (skill.path.includes(`${sep}plugins${sep}`)) continue;
    const source: SkillSetting['source'] = skill.scope === 'system' || skill.scope === 'admin'
      ? 'built-in'
      : skill.scope === 'repo'
        ? 'workspace'
        : 'user';
    unique.set(skill.path, {
      id: skill.path,
      name: skill.name,
      description: skill.description,
      source,
      path: skill.path,
      enabled: skill.enabled,
    });
  }
  return [...unique.values()].sort((left, right) =>
    Number(right.enabled) - Number(left.enabled) || left.name.localeCompare(right.name));
}

async function listMcpSettings(): Promise<McpServerSetting[]> {
  return (await mcpConfigManager.list()).map((server) => ({
    id: server.id,
    transport: server.transport,
    command: server.command,
    args: server.args,
    url: server.url,
    enabled: server.enabled,
    bearerTokenEnvVar: server.bearerTokenEnvVar,
    status: server.connected ? 'connected' : 'stopped',
    statusMessage: server.connected
      ? `${server.toolCount} 个工具 · ${server.authStatus}`
      : server.enabled
        ? '尚未建立连接；保存后已请求 Codex 重载。'
        : '已停用',
  }));
}

async function listPromptSettings(): Promise<PromptTemplateSetting[]> {
  return promptTemplateStore.list();
}

function runtimeStatusForUi(status: RuntimeStatus): RuntimeStatus {
  if (smokeCapture) return {
    ...status, state: 'ready', error: null, binaryPath: 'demo', version: '模拟环境',
    account: {type: 'demo', email: `${BRAND.productName} 演示账户`, planType: null},
    models: [{id:'demo',model:'demo',displayName:'默认推荐',description:'模拟环境',isDefault:true,
      defaultEffort:'medium',efforts:['low','medium','high']}],
    capabilities: {...status.capabilities, imageGeneration:true},
  };
  return {
    ...status,
    modelService: modelServices.current,
    capabilities: {
      ...status.capabilities,
      externalImageGeneration: Boolean(mediaProviderStore && activeMediaProvider('image')),
    },
  };
}

async function environmentStatusSnapshot(): Promise<EnvironmentStatusSnapshot> {
  const godot = await godotEnvironmentService.getStatus();
  const nodeTool: EnvironmentToolStatus = {
    id: 'node',
    label: 'Node.js',
    state: 'ready',
    version: process.version,
    binaryPath: process.execPath,
    configuredPath: null,
    source: 'process',
    message: `Electron 内置 Node.js ${process.version} 已就绪。`,
  };
  const codexTool = codexEnvironmentTool(runtimeStatusForUi(runtime.status));
  const tools = [nodeTool, codexTool, godot.tool];
  const canCreateGodotProjects = tools.every((tool) => tool.state === 'ready')
    && godot.canCreateProjects;
  const canExportGodotProjects = canCreateGodotProjects && godot.canExportProjects;
  const state: EnvironmentStatusSnapshot['state'] = codexTool.state !== 'ready' || nodeTool.state !== 'ready'
    ? 'blocked'
    : !canExportGodotProjects || godot.exportTemplates.issues.length > 0
      ? 'attention'
      : 'ready';
  return {
    state,
    tools,
    exportTemplates: godot.exportTemplates,
    canCreateGodotProjects,
    canExportGodotProjects,
    checkedAt: new Date().toISOString(),
  };
}

function codexEnvironmentTool(status: RuntimeStatus): EnvironmentToolStatus {
  const configuredPath = process.env.PLAYSPELL_CODEX_BIN?.trim() || null;
  const state: EnvironmentToolStatus['state'] = status.state === 'error'
    ? 'error'
    : !status.binaryPath
      ? 'missing'
      : status.version
        ? 'ready'
        : 'incompatible';
  const source: EnvironmentToolStatus['source'] = configuredPath
    ? 'configured'
    : status.binaryPath && /(?:node_modules[/\\]@openai[/\\]codex|ChatGPT\.app|Codex\.app)/u.test(status.binaryPath)
      ? 'bundled'
      : status.binaryPath
        ? 'path'
        : null;
  const message = state === 'ready'
    ? `Codex ${status.version} 已就绪。`
    : status.error
      ? status.error
      : '未检测到可用的 Codex App Server。';
  return {
    id: 'codex',
    label: 'Codex App Server',
    state,
    version: status.version,
    binaryPath: status.binaryPath,
    configuredPath,
    source,
    message,
  };
}

function announceProvisionalBuild(projectId: string) {
  if (evaluation || provisionalBuilds.has(projectId)) return;
  provisionalBuilds.add(projectId);
  emitAgentEvent({
    id: randomUUID(), projectId, kind: 'lifecycle', stage: 'verify', timestamp: new Date().toISOString(),
    method: 'harness/preview/ready', title: '当前构建已可预览',
    message: '可在右侧先试玩。后台仍在验证，若需修复，预览会在重新构建后更新。',
  });
}

async function executeHarness(
  project: ProjectRecord,
  prompt: string,
  model: string | null,
  effort: string | null,
  imageGenerationSkill: { name: string; path: string } | null,
  imageGenerationRequirement: HostImageGenerationRequirement,
  audioGenerationRequirement: HostAudioGenerationRequirement,
  targetFrameRate: ProjectRecord['targetFrameRate'],
  imageGenerationRoute: 'configured-api' | 'codex-imagegen',
  promptAdditions: Parameters<GameHarness['run']>[0]['promptAdditions'],
  policy: ReturnType<typeof desktopRunPolicy>,
  approvalMode: ApprovalMode,
  supportedEfforts: readonly string[] | undefined,
): Promise<void> {
  // Evaluation never creates a grant. Its existing deny-all handler remains authoritative.
  const runId = evaluation ? null : approvalBroker.beginRun(project.id, project.root, approvalMode);
  try {
    const result = await harness.run({
      projectId: project.id,
      cwd: project.root,
      writerApprovalPolicy: () => approvalBroker.writerPolicy(project.id),
      prompt,
      fastDemo: policy.fastDemo,
      supportedEfforts,
      confirmDesignCard: async (proposed, signal) => !evaluation && mainWindow?.isVisible()
        ? designCards.confirm(project.id, proposed, signal)
        : proposed,
      recordDesignCard: async (card) => {
        const event: AgentEvent = {
          id: randomUUID(),
          projectId: project.id,
          kind: 'plan',
          title: '已采用的设计卡',
          message: DESIGN_CARD_KEYS.map((key) => `${DESIGN_CARD_FIELDS[key]}　${card[key]}`).join('\n'),
          stage: 'brief',
          timestamp: new Date().toISOString(),
          method: 'harness/planner/design-card-confirmed',
          designCard: card,
        };
        await eventLog.append(event);
        broadcast('playspell:event:agent', event);
      },
      model,
      effort,
      threadId: modelServices.current ? null : reusableImplementerThreadId(project.threadId, project.toolsetVersion),
      dynamicTools: MEDIA_DYNAMIC_TOOLS,
      ...(imageGenerationSkill ? { imageGenerationSkill } : {}),
      imageGenerationRequirement,
      audioGenerationRequirement,
      imageGenerationRoute,
      targetFrameRate,
      promptAdditions,
      refreshImageGenerationRequirement: async () => {
        await waitForAssetIngestions(project.id);
        return resolveHostImageGenerationRequirement(project);
      },
      refreshAudioGenerationRequirement: async () => {
        await waitForAssetIngestions(project.id);
        return resolveHostAudioGenerationRequirement(
          project,
          audioGenerationRequirement.state !== 'not-required',
        );
      },
      preflight: async () => {
        await waitForAssetIngestions(project.id);
        const correction = await deliveryPreflight(project.root, project.engine, () => announceProvisionalBuild(project.id));
        if (evaluation && correction) {
          evaluation.data.preflight.push(correction);
          evaluation.save(correction.kind + ' ' + correction.detail);
        }
        return correction;
      },
      validateHostDelivery: async (signal) => {
        const result = await validateProjectDelivery(project, audioGenerationRequirement.state !== 'not-required', signal);
        evaluation?.delivery(result);
        return result;
      },
    });
    // Preserve an in-progress demo on the same strict production URL.
    if (!provisionalBuilds.has(project.id)) await previews.stop(project.id).catch(() => undefined);
    await playtestPreviews.stop(project.id).catch(() => undefined);
    await waitForAssetIngestions(project.id);
    await updateProject(project.id, {
      status: 'completed',
      stage: 'complete',
      threadId: result.threadId,
      activeTurnId: null,
      lastError: null,
    });
  } catch (error) {
    if (error instanceof GameHarnessStoppedError) return;
    const message = asError(error).message;
    await updateProject(project.id, {
      status: isExternalDeliveryBlocker(message) ? 'waiting' : 'failed',
      stage: 'verify',
      activeTurnId: null,
      lastError: message,
    }).catch(() => undefined);
  } finally {
    if (policy.generateIcon) requestGameIcon(project);
    if (runId) approvalBroker.endRun(project.id, runId);
    provisionalBuilds.delete(project.id);
  }
}

function isExternalDeliveryBlocker(message: string): boolean {
  return /(?:API\s*Key|鉴权|账户|余额|额度|套餐|使用资格|无权|权限|rate.?limit|too many requests|HTTP\s*(?:401|402|403|429)|status_code:\s*(?:1004|1008|1039|2049|2056|2153))/iu.test(message);
}

function isProjectBusyForMutation(
  projectId: string,
  options: {
    ignoreRunReservation?: boolean;
    ignoreDeletionReservation?: boolean;
  } = {},
): boolean {
  return harness.isRunning(projectId)
    || (!options.ignoreRunReservation && projectRunReservations.has(projectId))
    || (!options.ignoreDeletionReservation && projectDeletionReservations.has(projectId))
    || trialOperations.has(projectId)
    || experienceEvaluationRuns.has(projectId)
    || assetIngestionRuns.has(projectId);
}

async function withTrialOperation<T>(projectId: string, work: (project: ProjectRecord) => Promise<T>): Promise<T> {
  const id = validateProjectId(projectId);
  if (isProjectBusyForMutation(id)) throw new Error('项目正在处理，请等待当前任务结束后再分享试玩。');
  const release = acquireProjectFilesystemAccess(id);
  const operation = projectStore.get(id).then(work);
  trialOperations.set(id, operation);
  try {
    return await operation;
  } finally {
    trialOperations.delete(id);
    release();
  }
}

async function requireTrialBuild(project: ProjectRecord): Promise<void> {
  if (project.status !== 'completed') throw new Error('请先完成当前版本，再生成试玩页。');
  if (!await projectDirectoryAvailable(project)) {
    throw new Error('找不到游戏文件夹。请在作品库重新连接文件夹后再分享。');
  }
}

function acquireProjectFilesystemAccess(projectId: string): () => void {
  if (projectDeletionReservations.has(projectId)) {
    throw new Error('项目正在删除，暂时不能访问项目文件');
  }
  projectFilesystemAccessCounts.set(
    projectId,
    (projectFilesystemAccessCounts.get(projectId) ?? 0) + 1,
  );
  let released = false;
  return () => {
    if (released) return;
    released = true;
    const remaining = (projectFilesystemAccessCounts.get(projectId) ?? 1) - 1;
    if (remaining > 0) projectFilesystemAccessCounts.set(projectId, remaining);
    else projectFilesystemAccessCounts.delete(projectId);
  };
}

function startProductionPreview(project: ProjectRecord): Promise<string> {
  return project.engine === 'godot'
    ? playtestPreviews.start(project.id, project.root, {
        directory: 'build/web',
        sourceFallback: false,
        hideGodotSplash: true,
        sourceAssetOverlay: false,
      })
    : playtestPreviews.start(project.id, project.root, {
        directory: 'dist',
        sourceFallback: false,
        sourceAssetOverlay: false,
      });
}

type ExperienceEvaluationPreflight = 'required' | 'already-validated';

interface ExperienceEvaluationOptions {
  signal?: AbortSignal;
  preflight: ExperienceEvaluationPreflight;
}

function evaluateProjectExperience(
  project: ProjectRecord,
  options: ExperienceEvaluationOptions,
): Promise<GameplayExperienceReport> {
  const existing = experienceEvaluationRuns.get(project.id);
  if (existing) return existing;
  const run = performProjectExperienceEvaluation(project, options).finally(() => {
    experienceEvaluationRuns.delete(project.id);
  });
  experienceEvaluationRuns.set(project.id, run);
  return run;
}

async function performProjectExperienceEvaluation(
  project: ProjectRecord,
  options: ExperienceEvaluationOptions,
): Promise<GameplayExperienceReport> {
  const { signal, preflight } = options;
  emitAgentEvent({
    id: randomUUID(),
    projectId: project.id,
    kind: 'lifecycle',
    title: '体验评测 · 自动试玩',
    message: '正在用隔离浏览器加载正式构建，并按项目试玩路径执行操作与截图。',
    stage: 'verify',
    timestamp: new Date().toISOString(),
    method: 'playtest/experience/started',
  });

  let report: GameplayExperienceReport;
  try {
    await playtestPreviews.stop(project.id).catch(() => undefined);
    throwIfExperienceEvaluationAborted(signal);
    if (preflight === 'required') {
      await verifyProductionBuildForExperience(project, signal);
    }
    throwIfExperienceEvaluationAborted(signal);
    const previewUrl = await startProductionPreview(project);
    report = await gameplayExperienceEvaluator.evaluate({
      projectRoot: project.root,
      previewUrl,
      expectedEngine: project.engine === 'godot' ? 'godot' : 'web',
      expectedEntrypoint: project.engine === 'godot'
        ? 'build/web/index.html'
        : 'dist/index.html',
      signal,
    });
  } catch (error) {
    if (signal?.aborted) throw error;
    const message = `正式构建无法完成自动试玩：${asError(error).message}`;
    report = await writeGameplayExperienceFailureReport(project.root, message);
  } finally {
    await playtestPreviews.stop(project.id).catch(() => undefined);
  }

  const failed = report.checks.filter((check) => check.status === 'repair');
  emitAgentEvent({
    id: randomUUID(),
    projectId: project.id,
    kind: report.verdict === 'pass' ? 'assistant' : 'error',
    title: report.verdict === 'pass' ? '体验评测 · 通过' : '体验评测 · 需要修复',
    message: report.verdict === 'pass'
      ? `自动试玩完成，体验评分 ${Math.round(report.score)}/100。`
      : `自动试玩评分 ${Math.round(report.score)}/100；${failed.map((check) => check.label).join('、') || '存在未通过步骤'}。`,
    stage: 'verify',
    timestamp: new Date().toISOString(),
    method: `playtest/experience/${report.verdict}`,
  });
  return report;
}

async function verifyProductionBuildForExperience(
  project: ProjectRecord,
  signal?: AbortSignal,
): Promise<void> {
  throwIfExperienceEvaluationAborted(signal);
  if (project.engine === 'godot') {
    await verifyGodotProject(project, true, signal);
    throwIfExperienceEvaluationAborted(signal);
    return;
  }

  const webBuild = await verifyWebProductionBuild(project.root, { signal });
  throwIfExperienceEvaluationAborted(signal);
  if (!webBuild.ok) {
    throw new Error(
      `Web 正式构建预检未通过：${webBuild.detail} 请先更新 dist，再重新体验评测。`,
    );
  }
}

function throwIfExperienceEvaluationAborted(signal?: AbortSignal): void {
  if (!signal?.aborted) return;
  const error = new Error('Gameplay experience evaluation was stopped');
  error.name = 'AbortError';
  throw error;
}

async function validateProjectDelivery(
  project: ProjectRecord,
  requireGeneratedAudio: boolean,
  signal: AbortSignal,
): Promise<HostDeliveryValidation> {
  const findings: string[] = [];
  let productionBuildReady = true;
  throwIfDeliveryAborted(signal);
  await playtestPreviews.stop(project.id).catch(() => undefined);
  await waitForAssetIngestions(project.id);
  throwIfDeliveryAborted(signal);

  if (project.engine === 'godot') {
    try {
      await verifyGodotProject(project, true, signal);
    } catch (error) {
      productionBuildReady = false;
      findings.push(
        `GODOT_BUILD: ${asError(error).message} 修复工程、场景、脚本或资源引用，然后重新导出可运行的 Web 成品。`,
      );
    }
  } else {
    const webBuild = await verifyWebProductionBuild(project.root, { signal });
    if (!webBuild.ok) {
      productionBuildReady = false;
      findings.push(
        `WEB_BUILD: ${webBuild.detail} 更新 Web 正式构建 dist，确保源码、素材与本次交付一致后再运行体验评测。`,
      );
    }
  }
  throwIfDeliveryAborted(signal);

  let assets: GameAssetRecord[];
  try {
    assets = await assetStore.list(project.id, project.root);
  } catch (error) {
    return {
      ok: false,
      findings: [...findings, `ASSET_MANIFEST: ${asError(error).message} 修复素材清单与磁盘文件的一致性。`],
    };
  }

  try {
    const assetPlans = await assetPlanStore.reconcile(project.id, project.root, assets);
    broadcast('playspell:event:asset-plans', { projectId: project.id, assetPlans });
    const unresolvedRequired = assetPlans.filter((plan) => plan.required && plan.status !== 'ready');
    if (unresolvedRequired.length > 0) {
      findings.push(
        'ASSET_PLANS: 以下必需素材工单尚未完成并接入生产代码：'
          + unresolvedRequired.slice(0, 12).map((plan) => {
            const error = plan.error ? `，错误 ${plan.error.code}: ${plan.error.message}` : '';
            return `${plan.id} (${plan.kind}/${plan.status}${error})`;
          }).join('；')
          + `${unresolvedRequired.length > 12 ? `；另有 ${unresolvedRequired.length - 12} 项` : ''}。`
          + '使用原 planId 重新生成或接入，直至工单状态通过宿主引用校验变为 ready。',
      );
    }
  } catch (error) {
    findings.push(`ASSET_PLANS: ${asError(error).message}`);
  }

  try {
    const visualCoverage = await verifyVisualAssetCoverage({
      name: project.name,
      idea: project.idea,
      engine: project.engine,
      root: project.root,
      assets,
    });
    if (!visualCoverage.ok) {
      findings.push(
        `VISUAL_COVERAGE: ${visualCoverage.detail} `
          + '为每个核心角色、敌人、卡牌或场景补齐可区分素材并由生产代码实际加载；卡牌可使用带稳定 subjectId 和可寻址区域的图集。',
      );
    }
  } catch (error) {
    findings.push(`VISUAL_COVERAGE: ${asError(error).message}`);
  }

  try {
    const imageVerification = await verifyHostGeneratedImage(project, assets);
    if (evaluation) {
      evaluation.data.imageChecks.push(imageVerification.ok
        ? `${imageVerification.asset.relativePath} @ ${imageVerification.referencedBy}`
        : imageVerification.reason);
      evaluation.save(`图片校验 ${evaluation.data.imageChecks.at(-1)}`);
    }
    if (!imageVerification.ok) {
      if (imageVerification.reason === 'missing-production-reference') {
        findings.push(
          `IMAGE_GENERATION: 请直接在游戏中加载已验证的原图并重新构建，无需重新生图。可信路径：${imageVerification.candidatePaths.slice(0, 20).join('、')}。`,
        );
      } else {
        const detail = imageVerification.reason === 'missing-attestation'
          ? '没有宿主签发的图像 API / Codex ImageGen 生成证明'
          : '当前图片字节与宿主记录的 SHA-256 不匹配';
        findings.push(
          `IMAGE_GENERATION: ${detail}。使用配置的图像 API（无 API 时使用 Codex ImageGen），直接引用宿主自动入库的文件，仅在渲染时缩放。`,
        );
      }
    }
  } catch (error) {
    findings.push(`IMAGE_GENERATION: ${asError(error).message}`);
  }

  if (requireGeneratedAudio) {
    try {
      const audioVerification = await imageGenerationAttestations.verifyAudio({
        projectId: project.id,
        root: project.root,
        assets,
      });
      if (!audioVerification.ok) {
        const detail = audioVerification.reason === 'missing-attestation'
          ? '没有宿主签发的 MiniMax 音乐生成证明'
          : audioVerification.reason === 'asset-mismatch'
            ? '当前音频文件的路径或 SHA-256 与宿主 MiniMax 生成证明不匹配'
            : '受信 MiniMax 音乐的完整资源路径没有出现在生产源码或构建产物中';
        findings.push(
          `MINIMAX_MUSIC: ${detail}。调用 playspell_audio_generate（purpose=music），保留宿主入库音频，并由游戏生产代码真实加载播放。`,
        );
      }
    } catch (error) {
      findings.push(`MINIMAX_MUSIC: ${asError(error).message}`);
    }
  }

  if (productionBuildReady) {
    throwIfDeliveryAborted(signal);
    if (project.engine === 'godot') announceProvisionalBuild(project.id);
    const experienceReport = await evaluateProjectExperience(project, {
      signal,
      preflight: 'already-validated',
    });
    throwIfDeliveryAborted(signal);
    if (experienceReport.verdict !== 'pass') {
      const failed = experienceReport.checks
        .filter((check) => check.status === 'repair')
        .map((check) => `${check.label}: ${check.message}`)
        .join('；');
      findings.push(
        `PLAYTEST_EXPERIENCE: 自动试玩评分 ${Math.round(experienceReport.score)}/100。${failed || experienceReport.summary || '存在未通过的体验步骤。'} `
          + '检查 artifacts/playtest/latest/report.json 及其截图，修复真实控制、反馈、动画、暂停/恢复、重开或运行错误，并保持 .playspell/playtest.json 与正式构建一致。',
      );
    }
  } else {
    await writeGameplayExperienceFailureReport(
      project.root,
      `${project.engine === 'godot' ? 'Godot' : 'Web'} 正式构建未通过，因此没有对旧构建执行体验评测。`,
    );
  }

  return { ok: findings.length === 0, findings };
}

function throwIfDeliveryAborted(signal: AbortSignal): void {
  if (!signal.aborted) return;
  const error = new Error('Host delivery validation was stopped');
  error.name = 'AbortError';
  throw error;
}

async function verifyGodotProject(
  project: ProjectRecord,
  exportWeb: boolean,
  signal?: AbortSignal,
): Promise<void> {
  throwIfExperienceEvaluationAborted(signal);
  await synchronizeGodotPresentationPolicy(project.root);
  throwIfExperienceEvaluationAborted(signal);
  emitAgentEvent({
    id: randomUUID(),
    projectId: project.id,
    kind: 'lifecycle',
    title: 'Godot · 构建验证',
    message: exportWeb
      ? '正在执行资源导入、场景检查和 Web 正式导出。'
      : '正在执行资源导入和场景检查；导出模板就绪后再生成 Web 构建。',
    stage: 'verify',
    timestamp: new Date().toISOString(),
    method: 'godot/verify/started',
  });
  const imported = await godotEnvironmentService.execute({
    kind: 'import',
    projectPath: project.root,
  });
  throwIfExperienceEvaluationAborted(signal);
  assertGodotTask(imported, project.root, '资源导入');

  const validated = await godotEnvironmentService.execute({
    kind: 'validate',
    projectPath: project.root,
  });
  throwIfExperienceEvaluationAborted(signal);
  assertGodotTask(validated, project.root, '场景与脚本检查');

  if (!exportWeb) {
    emitAgentEvent({
      id: randomUUID(),
      projectId: project.id,
      kind: 'lifecycle',
      title: 'Godot · 工程验证通过',
      message: '资源导入和场景检查通过；安装精确匹配的 Web Export Templates 后即可生成预览。',
      stage: 'verify',
      timestamp: new Date().toISOString(),
      method: 'godot/verify/completed-without-export',
    });
    return;
  }

  const outputPath = join(project.root, 'build', 'web', 'index.html');
  throwIfExperienceEvaluationAborted(signal);
  await mkdir(dirname(outputPath), { recursive: true, mode: 0o755 });
  throwIfExperienceEvaluationAborted(signal);
  const exported = await godotEnvironmentService.execute({
    kind: 'export',
    projectPath: project.root,
    preset: 'Web',
    outputPath,
  });
  throwIfExperienceEvaluationAborted(signal);
  assertGodotTask(exported, project.root, 'Web 正式导出');

  emitAgentEvent({
    id: randomUUID(),
    projectId: project.id,
    kind: 'lifecycle',
    title: 'Godot · 验证通过',
    message: `资源导入、场景检查和 Web 导出通过；已验证 ${exported.artifacts.length} 个构建产物。`,
    stage: 'verify',
    timestamp: new Date().toISOString(),
    method: 'godot/verify/completed',
  });
}

function assertGodotTask(
  result: Awaited<ReturnType<GodotEnvironmentService['execute']>>,
  projectRoot: string,
  label: string,
): void {
  if (result.ok) return;
  const output = `${result.stderr}\n${result.stdout}`
    .replaceAll(projectRoot, '.')
    .trim()
    .slice(0, 1_200);
  const reason = result.timedOut
    ? '执行超时'
    : result.exitCode !== 0
      ? `退出码 ${result.exitCode ?? 'unknown'}`
      : result.task === 'export' && result.artifacts.length < 3
        ? '没有生成完整、可验证的构建产物'
        : '检测到 Godot 错误诊断';
  throw new Error(`Godot ${label}失败：${reason}${output ? `。\n${output}` : ''}`);
}

async function resolveHostImageGenerationRequirement(
  project: ProjectRecord,
): Promise<HostImageGenerationRequirement> {
  const assets = await assetStore.list(project.id, project.root);
  return imageRequirementFromVerification(await verifyHostGeneratedImage(project, assets));
}

async function resolveHostAudioGenerationRequirement(
  project: ProjectRecord,
  miniMaxMusicRequired: boolean,
): Promise<HostAudioGenerationRequirement> {
  if (!miniMaxMusicRequired) return { state: 'not-required' };
  const assets = await assetStore.list(project.id, project.root);
  const verification = await imageGenerationAttestations.verifyAudio({
    projectId: project.id,
    root: project.root,
    assets,
  });
  if (verification.ok) {
    return {
      state: 'trusted-and-referenced',
      relativePath: verification.asset.relativePath,
    };
  }
  if (verification.reason === 'missing-production-reference') {
    return {
      state: 'trusted-reference-required',
      relativePaths: verification.candidatePaths,
    };
  }
  return { state: 'fresh-generation-required' };
}

async function verifyHostGeneratedImage(
  project: ProjectRecord,
  assets: readonly GameAssetRecord[],
) {
  const codexHome = runtime.status.codexHome;
  return imageGenerationAttestations.verify({
    projectId: project.id,
    root: project.root,
    assets,
    generatedImagesRoot: codexHome ? join(codexHome, 'generated_images') : undefined,
  });
}

async function resolveImageGenerationSkill(): Promise<{ name: string; path: string } | null> {
  return resolveRequiredImageGenerationSkill(runtime, runtime.status);
}

async function ingestGeneratedImage(
  notification: { method: string; params?: unknown },
  projectId: string,
): Promise<void> {
  if (notification.method !== 'item/completed') return;
  const item = asRecord(asRecord(notification.params)?.item);
  if (item?.type !== 'imageGeneration' || readString(item.status) !== 'completed') return;
  const sourcePath = readString(item.savedPath);
  if (!sourcePath) return;

  const codexHome = runtime.status.codexHome;
  if (!codexHome) throw new Error('Codex image output arrived without a managed CODEX_HOME');
  const [canonicalHome, canonicalSource] = await Promise.all([
    realpath(codexHome),
    realpath(sourcePath),
  ]);
  const sourceRelative = relative(canonicalHome, canonicalSource);
  if (
    !sourceRelative
    || sourceRelative === '..'
    || sourceRelative.startsWith(`..${sep}`)
    || isAbsolute(sourceRelative)
  ) {
    throw new Error('Rejected an image output outside the managed Codex home');
  }

  const project = await projectStore.get(projectId);
  const asset = await assetStore.ingestGeneratedImage({
    projectId,
    root: project.root,
    sourcePath: canonicalSource,
    ...(readString(item.revisedPrompt) ? { prompt: readString(item.revisedPrompt)! } : {}),
    provider: 'codex-imagegen',
  });
  await imageGenerationAttestations.record({
    projectId,
    relativePath: asset.relativePath,
    sha256: asset.sha256,
    provider: 'codex-imagegen',
  });
  if (evaluation) {
    evaluation.data.imagePaths.push(asset.relativePath);
    evaluation.save(`已登记 ${asset.relativePath}`);
  }
  const revisedPrompt = readString(item.revisedPrompt);
  const waitingImagePlans = (await assetPlanStore.list(projectId))
    .filter((plan) => plan.kind === 'image'
      && plan.status === 'waiting-agent'
      && plan.route === 'codex-imagegen')
    .sort((left, right) => Date.parse(right.updatedAt) - Date.parse(left.updatedAt));
  const matchingPlan = (revisedPrompt
    ? waitingImagePlans.find((plan) => plan.prompt === revisedPrompt)
    : undefined) ?? waitingImagePlans[0];
  if (matchingPlan) {
    await assetPlanStore.generated(projectId, matchingPlan.id, asset, 'codex-imagegen');
    const assetPlans = await assetPlanStore.list(projectId);
    broadcast('playspell:event:asset-plans', { projectId, assetPlans });
  }
  const assets = await assetStore.list(projectId, project.root);
  broadcast('playspell:event:assets', { projectId, assets });
  emitAgentEvent({
    id: randomUUID(),
    projectId,
    kind: 'file',
    title: '图片素材已保存',
    message: `${asset.name} 已加入项目素材库：${asset.relativePath}`,
    stage: 'assets',
    timestamp: new Date().toISOString(),
    method: 'assets/image-generated',
  });
}

async function updateProject(
  projectId: string,
  patch: Parameters<ProjectStore['update']>[1],
): Promise<ProjectRecord> {
  const project = await projectStore.update(projectId, patch);
  broadcast('playspell:event:project', project);
  return project;
}

async function projectDirectoryAvailable(project: Pick<ProjectRecord, 'id' | 'root'>): Promise<boolean> {
  try {
    await resolveExistingProjectDirectory(project.root, project.id);
    return true;
  } catch {
    return false;
  }
}

async function ensureProjectLocation(
  project: ProjectRecord,
  options: { ignoreRunReservation?: boolean } = {},
): Promise<ProjectRecord | null> {
  if (await projectDirectoryAvailable(project)) return project;
  if (isProjectBusyForMutation(project.id, {
    ignoreRunReservation: options.ignoreRunReservation,
  })) {
    throw new Error('项目正在工作，暂时不能重新定位文件夹。请先停止当前任务。');
  }

  while (true) {
    const options: Electron.OpenDialogOptions = {
      title: `重新连接“${project.name}”的项目文件夹`,
      message: `请选择这个游戏改名或移动后的文件夹，${BRAND.productName} 会核对项目身份并更新保存路径。`,
      buttonLabel: '重新连接',
      defaultPath: dirname(project.root),
      properties: ['openDirectory'],
    };
    const result = mainWindow
      ? await dialog.showOpenDialog(mainWindow, options)
      : await dialog.showOpenDialog(options);
    if (result.canceled) return null;
    const selectedDirectory = result.filePaths[0];
    if (!selectedDirectory) return null;

    try {
      const relocated = await projectStore.relocate(project.id, selectedDirectory);
      await Promise.allSettled([previews.stop(project.id), playtestPreviews.stop(project.id)]);
      broadcast('playspell:event:project', relocated);
      return relocated;
    } catch (error) {
      const messageOptions: Electron.MessageBoxOptions = {
        type: 'warning',
        title: '无法连接这个文件夹',
        message: '请选择同一个游戏改名或移动后的文件夹',
        detail: asError(error).message,
        buttons: ['重新选择', '取消'],
        defaultId: 0,
        cancelId: 1,
        noLink: true,
      };
      const choice = mainWindow
        ? await dialog.showMessageBox(mainWindow, messageOptions)
        : await dialog.showMessageBox(messageOptions);
      if (choice.response === 1) return null;
    }
  }
}

const gameIcons = new ProjectIconQueue(generateGameIcon);
let iconBackfillStarted = false;

function startIconBackfill(): void {
  if (iconBackfillStarted || evaluation || smokeCapture || shuttingDown) return;
  // API users do not need Codex. Otherwise wait for startup/login and skill discovery.
  const status = runtime.status;
  if (!activeMediaProvider('image') && !(status.account && status.capabilities.imageGeneration)) return;
  iconBackfillStarted = true;
  void projectStore.list().then(projects => gameIcons.backfill(projects)).catch(() => {
    iconBackfillStarted = false;
  });
}

function requestGameIcon(project: ProjectRecord): void {
  if (!evaluation && !smokeCapture && !shuttingDown) {
    void gameIcons.request(project.id);
  }
}

async function generateGameIcon(id: string): Promise<void> {
  if (shuttingDown || projectDeletionReservations.has(id)) return;
  const project = await projectStore.get(id);
  if (!await needsGameIcon(project) || !await projectDirectoryAvailable(project)) return;
  let bytes = await mediaGenerationService.generateIconImage(buildAiIconPrompt(project)).catch(() => null);
  if (!bytes && !shuttingDown && runtime.status.account) {
    const skill = await resolveImageGenerationSkill();
    if (skill) bytes = await renderCodexProjectIcon(project, runtime, skill);
  }
  if (bytes && !shuttingDown) await saveGameIcon(project, bytes);
}

async function saveGameIcon(project: ProjectRecord, bytes: Buffer): Promise<void> {
  // Hold a filesystem reservation only during commit. A long model turn must
  // neither block the game run nor recreate a deleted or relocated project.
  const release = acquireProjectFilesystemAccess(project.id);
  try {
    const latest = await projectStore.get(project.id);
    if (latest.root !== project.root || !await needsGameIcon(latest) || !await projectDirectoryAvailable(latest)) return;
    const image = nativeImage.createFromBuffer(bytes);
    if (image.isEmpty()) return;
    const icon = await writeProjectIcon(latest, squareIcon(image).toPNG(), 'ai');
    await updateProject(latest.id, { icon });
  } finally {
    release();
  }
}

function emitAgentEvent(event: AgentEvent): void {
  if (evaluation && event.method?.startsWith('harness/reviewer/') && event.method.endsWith('repair')) {
    evaluation.data.reviewerFindings.push(event.message);
    evaluation.save(`评审要求修复 ${event.message.slice(0, 400)}`);
  }
  if (evaluation && event.method?.startsWith('playtest/experience/')) evaluation.save(event.title);
  void eventLog.append(event).catch((error) => {
    if (process.env.PLAYSPELL_DEBUG === '1') process.stderr.write(`[event-log] ${asError(error).message}\n`);
  });
  broadcast('playspell:event:agent', event);
}

function handle(
  channel: string,
  listener: (event: IpcMainInvokeEvent, ...args: any[]) => unknown,
): void {
  ipcMain.handle(channel, (event, ...args) => {
    assertTrustedRenderer(event);
    if (shuttingDown) throw new Error(`${BRAND.productName} 正在退出`);
    return listener(event, ...args);
  });
}

function assertTrustedRenderer(event: IpcMainInvokeEvent): void {
  if (!mainWindow || event.sender !== mainWindow.webContents || event.senderFrame !== mainWindow.webContents.mainFrame) {
    throw new Error('Rejected IPC from an untrusted renderer');
  }
  const source = event.senderFrame.url;
  const expected = !smokeCapture && process.env.PLAYSPELL_RENDERER_URL;
  if (expected ? !source.startsWith(expected) : !source.startsWith('file:')) {
    throw new Error('Rejected IPC from an unexpected origin');
  }
}

function broadcast(channel: string, payload: unknown): void {
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send(channel, payload);
}

async function ensureSmokeProject(): Promise<void> {
  if (!smokeCapture) return;
  const {defaultWorkspace} = await projectStore.getSettings();
  const manual = join(defaultWorkspace, '微光迷宫');
  await mkdir(manual);
  const draft = await createProject({idea: '点亮萤火虫，找到迷宫的出口。', projectDirectory: manual});
  const playable = await createProject({idea: '星环航线，驾驶飞船穿过星环，收集沿途的星光。'});
  const building = await createProject({idea: '雨林跳跃，在树冠间跳跃，接住雨滴，让雨林重新开花。'});
  if (draft.root !== await realpath(manual) || dirname(playable.root) !== await realpath(defaultWorkspace)) {
    throw new Error('项目保存位置不正确');
  }
  await eventLog.flush();
  const record = (project: ProjectRecord, method: string, stage: PipelineStage, message: string) =>
    eventLog.append({id: randomUUID(), projectId: project.id, method, stage, title: message, message,
      kind: method === 'item/completed' ? 'file' : 'lifecycle', timestamp: new Date().toISOString()});

  await record(draft, 'harness/run/started', 'brief', draft.idea);
  await record(draft, 'harness/run/delivery-verified', 'complete', '第一个版本已通过');
  await record(draft, 'harness/run/started', 'brief', '再做一个关卡');
  await projectStore.update(draft.id, { status: 'failed', stage: 'verify', lastError: '模拟第二版失败',
    icon: { source: 'procedural', path: '.playspell/icon.png', updatedAt: draft.createdAt } });

  // Static diagnostic surface served through the same local preview server as an existing build.
  await mkdir(join(playable.root, 'dist'), {recursive:true});
  await writeFile(join(playable.root, 'dist/index.html'), smokePreview);
  const reportPath = 'artifacts/playtest/latest/report.json';
  await mkdir(dirname(join(playable.root, reportPath)), {recursive:true});
  await writeFile(join(playable.root, reportPath), JSON.stringify({
    version:1, verdict:'pass', score:96, checkedAt:new Date().toISOString(), reportPath, summary:'模拟体检结果',
    checks:['load','runtime-errors','visible-surface','input-response','continuous-render','restart']
      .map(id => ({id, label:id, status:'pass', message:'模拟通过'})),
  }));
  await record(playable, 'harness/run/started', 'brief', playable.idea);
  await record(playable, 'playtest/experience/pass', 'verify', '体验评分 96/100。');
  await record(playable, 'harness/run/delivery-verified', 'complete', '试玩已就绪');
  await projectStore.update(playable.id, {status:'completed', stage:'complete'});
  await record(building, 'harness/run/started', 'brief', building.idea);
  await record(building, 'harness/implementer/started', 'code', '正在制作游戏');
  await record(building, 'item/completed', 'code', 'src/scene.ts');
  await projectStore.update(building.id, {status:'running', stage:'code'});
  await eventLog.flush();
}

async function captureSmoke(window: BrowserWindow, target: string): Promise<void> {
  const out = resolve(target);
  await mkdir(out, {recursive:true});
  const projects = await projectStore.list();
  const originalWorkspace = (await projectStore.getSettings()).defaultWorkspace;
  await checkWorkspace(window, out, projects, broadcast, async (name, artwork) => {
    const project = (await projectStore.list()).find(p => p.name === name)!;
    if (typeof artwork === 'string') await importProjectAssetPaths(project, [artwork], '测试素材');
    else await saveGameIcon(project, artwork);
  });
  const { defaultWorkspace: workspace, projectLocationMode, showGodotRecommendation } = await projectStore.getSettings();
  const manual = await realpath(join(workspace, '手动选址测试'));
  const runs = (await projectStore.list()).filter(item => !projects.some(p => p.id === item.id));
  const lightweight = runs.find(item => !item.engineFallbackReason);
  const fallback = runs.find(item => item.engineFallbackReason);
  if (runs.length !== 2 || runs.some(item => item.status !== 'running' || item.engine !== 'web')
    || fallback?.root !== manual || fallback.enginePreference !== 'auto' || lightweight?.enginePreference !== 'auto'
    || dirname(lightweight.root) !== await realpath(originalWorkspace) || projectLocationMode !== 'default'
    || showGodotRecommendation) {
    throw new Error('首页自动建目录或手动选址测试失败');
  }
  const next = await window.webContents.executeJavaScript(`
    window.playspell.createProject({idea:'新的 3D 探索游戏', enginePreference:'auto'})
  `) as ProjectRecord;
  if (!next.engineFallbackReason || next.engine !== 'web' || dirname(next.root) !== workspace || next.root === manual) {
    throw new Error('关闭 Godot 提醒后未按默认位置创建网页作品');
  }
  await projectStore.saveSettings({ defaultWorkspace: originalWorkspace, showGodotRecommendation: true });
  const recommendation = await window.webContents.executeJavaScript(`
    window.playspell.createProject({idea:'另一个 3D 探索游戏', enginePreference:'auto'})
  `) as CreateProjectResult;
  if (!('godotSetup' in recommendation) || !recommendation.godotSetup.automatic) {
    throw new Error('重新打开提醒后没有恢复 Godot 推荐');
  }
  const duplicate = await window.webContents.executeJavaScript(`
    window.playspell.createProject({idea:'星环航线'}, [new File([
      Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='), c => c.charCodeAt(0))
    ], 'image.png', {type:'image/png'})])
  `) as ProjectRecord;
  const original = projects.find(p => p.name === duplicate.name);
  if (!original || original.root === duplicate.root || dirname(original.root) !== dirname(duplicate.root)
    || (await assetStore.list(duplicate.id, duplicate.root)).length !== 1) {
    throw new Error('同名项目隔离或粘贴图片导入失败 ' + (duplicate.lastError ?? ''));
  }
  // Reopen the persisted index and event log after additions, independently of the live cache.
  const userData = app.getPath('userData');
  const reloaded = new ProjectStore(join(userData,'projects.json'), originalWorkspace);
  const reloadedManual = await reloaded.get(fallback.id);
  if (reloadedManual.enginePreference !== 'auto' || reloadedManual.engine !== 'web' || reloadedManual.root !== manual) {
    throw new Error('手动选址或引擎选择未写入作品清单');
  }
  const history = new EventLog(join(userData, 'events'));
  await eventLog.flush();
  for (const before of projects) {
    const after = await reloaded.get(before.id);
    if (after.root !== before.root || after.idea !== before.idea || after.status !== before.status ||
        !(await history.read(before.id)).some(e => e.method === 'project/created')) {
      throw new Error('无法重读既有项目和历史记录');
    }
  }
  process.stdout.write('UI smoke passed · isolated userData ' + app.getPath('userData') + '\n');
  app.quit();
}

async function shutdown(): Promise<void> {
  trialShutdown.abort();
  approvalBroker?.closeAll();
  for (const controller of manualExperienceControllers.values()) controller.abort();
  manualExperienceControllers.clear();
  const projects = projectStore ? await projectStore.list().catch(() => []) : [];
  const stopRuns = Promise.allSettled(projects.map((project) => harness.stop(project.id)));
  await Promise.race([stopRuns, delay(5_000)]);
  await Promise.allSettled(trialOperations.values());
  await Promise.allSettled([previews.stopAll(), playtestPreviews.stopAll(), runtime.stop()]);
  await Promise.race([Promise.allSettled([...backgroundRuns]), delay(2_000)]);
  await projectStore?.list().catch(() => undefined);
  await eventLog?.flush().catch(() => undefined);
}

async function recoverInterruptedProjects(): Promise<void> {
  const projects = await projectStore.list();
  await Promise.all(
    projects
      .filter((project) => project.status === 'running')
      .map((project) => projectStore.update(project.id, {
        status: 'stopped',
        activeTurnId: null,
        lastError: `${BRAND.productName} 上次退出时，该任务没有确认完成。请检查文件后再继续。`,
      })),
  );
}

function trackBackgroundRun(run: Promise<void>): void {
  backgroundRuns.add(run);
  const release = (): void => { backgroundRuns.delete(run); };
  void run.then(release, release);
}

function trackAssetIngestion(projectId: string, run: Promise<void>): void {
  const runs = assetIngestionRuns.get(projectId) ?? new Set<Promise<void>>();
  runs.add(run);
  assetIngestionRuns.set(projectId, runs);
  const release = (): void => {
    runs.delete(run);
    if (runs.size === 0) assetIngestionRuns.delete(projectId);
  };
  void run.then(release, release);
  trackBackgroundRun(run);
}

async function waitForAssetIngestions(projectId: string): Promise<void> {
  while (assetIngestionRuns.has(projectId)) {
    await Promise.allSettled([...(assetIngestionRuns.get(projectId) ?? [])]);
  }
}

function stageForHarnessState(event: GameHarnessStateEvent): PipelineStage {
  if (event.state === 'completed') return 'complete';
  if (event.phase === 'planner') return 'brief';
  if (event.phase === 'reviewer') return 'verify';
  return 'code';
}

function validateRunInput(value: RunProjectInput): void {
  if (!value || typeof value !== 'object') throw new Error('无效的执行参数');
  validateProjectId(value.projectId);
  if (value.fastDemo !== undefined && typeof value.fastDemo !== 'boolean') {
    throw new Error('无效的演示快速模式');
  }
  if (value.approvalMode !== undefined && !['ask', 'auto', 'run'].includes(value.approvalMode)) {
    throw new Error('无效的权限模式');
  }
  if (typeof value.prompt !== 'string' || !value.prompt.trim() || value.prompt.length > 50_000) {
    throw new Error('制作指令必须为 1–50000 个字符');
  }
  if (value.model !== undefined && value.model !== null && typeof value.model !== 'string') {
    throw new Error('无效的模型');
  }
}

function validateProjectId(value: string): string {
  if (typeof value !== 'string' || !/^[a-zA-Z0-9_-]{1,128}$/u.test(value)) {
    throw new Error('无效的项目 ID');
  }
  return value;
}

function validateAssetPlanId(value: string): string {
  if (typeof value !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9_-]{0,95}$/u.test(value)) {
    throw new Error('无效的素材计划 ID');
  }
  return value;
}

function validateSettingsPatch(value: Partial<AppSettings>): Partial<AppSettings> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('无效的设置');
  const allowed = new Set([
    'defaultWorkspace',
    'projectLocationMode',
    'showGodotRecommendation',
    'defaultModel',
    'defaultEffort',
    'defaultApprovalMode',
    'theme',
  ]);
  for (const key of Object.keys(value)) if (!allowed.has(key)) throw new Error(`未知设置：${key}`);
  if ('defaultApprovalMode' in value && value.defaultApprovalMode !== 'ask' && value.defaultApprovalMode !== 'auto') {
    throw new Error('无效的默认权限模式');
  }
  return value;
}

function defaultModel(models: Array<{ model: string; isDefault: boolean }>): string | null {
  return models.find((model) => model.isDefault)?.model ?? models[0]?.model ?? null;
}

function readRequestId(value: unknown): string | number | null {
  return typeof value === 'string' || (typeof value === 'number' && Number.isFinite(value))
    ? value
    : null;
}

function readString(value: unknown): string | null {
  return typeof value === 'string' ? value : null;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function asError(value: unknown): Error {
  return value instanceof Error ? value : new Error(String(value));
}

function delay(milliseconds: number): Promise<void> {
  return new Promise((resolvePromise) => {
    const timer = setTimeout(resolvePromise, milliseconds);
    timer.unref();
  });
}
