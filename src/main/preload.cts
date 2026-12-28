import { contextBridge, ipcRenderer, webUtils } from 'electron';
import type { PendingDesignCard } from '../shared/designCard.js';
import type {
  AgentEvent,
  AppSettings,
  ApprovalAnswers,
  ApprovalDecision,
  ApprovalRequest,
  ApprovalRun,
  AssetPlanRecord,
  BootstrapPayload,
  CreateProjectInput,
  CreateProjectResult,
  EnvironmentStatusSnapshot,
  FileReadResult,
  GameAssetRecord,
  GameplayExperienceReport,
  ExtensionSettingsSnapshot,
  LoginStartResult,
  McpServerSetting,
  MediaCapability,
  MediaProviderSetting,
  MediaProviderTestResult,
  PlaySpellApi,
  PromptTemplateId,
  PromptTemplateSetting,
  ProjectInspectorPayload,
  ProjectIconData,
  ProjectRecord,
  RunProjectInput,
  RuntimeStatus,
  SaveMcpServerInput,
  SaveMediaProviderInput,
  SelectedProjectDirectory,
  SkillSetting,
} from '../shared/contracts.js';

function subscribe<T>(channel: string, listener: (payload: T) => void): () => void {
  const wrapped = (_event: Electron.IpcRendererEvent, payload: T) => listener(payload);
  ipcRenderer.on(channel, wrapped);
  return () => ipcRenderer.removeListener(channel, wrapped);
}

const api: PlaySpellApi = {
  bootstrap: () => ipcRenderer.invoke('playspell:bootstrap') as Promise<BootstrapPayload>,
  saveModelService: input => ipcRenderer.invoke('playspell:model-service:save', input) as Promise<RuntimeStatus>,
  testModelService: input => ipcRenderer.invoke('playspell:model-service:test', input) as Promise<void>,
  listServiceModels: input => ipcRenderer.invoke('playspell:model-service:list', input) as Promise<string[]>,
  refreshRuntime: () => ipcRenderer.invoke('playspell:runtime:refresh') as Promise<RuntimeStatus>,
  startLogin: () => ipcRenderer.invoke('playspell:runtime:login') as Promise<LoginStartResult>,
  logout: () => ipcRenderer.invoke('playspell:runtime:logout') as Promise<RuntimeStatus>,
  chooseDirectory: () => ipcRenderer.invoke('playspell:dialog:directory') as Promise<string | null>,
  chooseProjectDirectory: () =>
    ipcRenderer.invoke('playspell:dialog:project-directory') as Promise<SelectedProjectDirectory | null>,
  previewProjectDirectory: (idea) =>
    ipcRenderer.invoke('playspell:project:directory-preview', idea) as Promise<string>,
  createProject: async (input: CreateProjectInput, files: readonly unknown[] = []) => {
    if (!Array.isArray(files) || files.length > 50) throw new Error('一次最多上传 50 个附件');
    const attachments = [];
    let total = 0;
    for (const file of files as File[]) {
      const path = webUtils.getPathForFile(file);
      if (path) {
        attachments.push(path);
        continue;
      }
      // A pasted screenshot can be a memory-only File without a Finder path.
      total += file.size;
      if (!/^image\/(png|jpeg|webp)$/i.test(file.type) || file.size > 32 * 1024 ** 2 || total > 64 * 1024 ** 2) {
        throw new Error('请粘贴单张不超过 32 MB、合计不超过 64 MB 的图片。');
      }
      attachments.push({ type: file.type, bytes: new Uint8Array(await file.arrayBuffer()) });
    }
    return ipcRenderer.invoke('playspell:project:create', input, attachments) as Promise<CreateProjectResult>;
  },
  renameProject: (projectId: string, name: string) =>
    ipcRenderer.invoke('playspell:project:rename', projectId, name) as Promise<ProjectRecord>,
  setProjectPinned: (projectId: string, pinned: boolean) =>
    ipcRenderer.invoke('playspell:project:pin', projectId, pinned) as Promise<ProjectRecord>,
  deleteProject: (projectId: string) =>
    ipcRenderer.invoke('playspell:project:delete', projectId) as Promise<ProjectRecord>,
  runProject: (input: RunProjectInput) =>
    ipcRenderer.invoke('playspell:project:run', input) as Promise<ProjectRecord>,
  getDesignCard: (projectId) =>
    ipcRenderer.invoke('playspell:design-card:get', projectId) as Promise<PendingDesignCard | null>,
  decideDesignCard: (projectId, id, decision) =>
    ipcRenderer.invoke('playspell:design-card:decide', projectId, id, decision) as Promise<void>,
  onDesignCardChanged: (listener) =>
    subscribe<{ projectId: string; pending: PendingDesignCard | null }>(
      'playspell:event:design-card',
      ({ projectId, pending }) => listener(projectId, pending),
    ),
  stopProject: (projectId: string) =>
    ipcRenderer.invoke('playspell:project:stop', projectId) as Promise<ProjectRecord>,
  revealProject: (projectId: string) =>
    ipcRenderer.invoke('playspell:project:reveal', projectId) as Promise<ProjectRecord | null>,
  publishTrial: projectId => ipcRenderer.invoke('playspell:trial:publish', projectId),
  importProjectAssets: (projectId: string) =>
    ipcRenderer.invoke('playspell:project:assets:import', projectId) as Promise<GameAssetRecord[]>,
  importDroppedProjectAssets: (projectId: string, files: readonly unknown[]) => {
    if (!Array.isArray(files) || files.length === 0 || files.length > 50) {
      return Promise.reject(new Error('一次只能拖入 1–50 张图片'));
    }
    let paths: string[];
    try {
      paths = files.map((file) => webUtils.getPathForFile(file as File)).filter(Boolean);
    } catch {
      return Promise.reject(new Error('无法读取拖入文件的本地路径'));
    }
    if (paths.length !== files.length) return Promise.reject(new Error('拖入文件缺少本地路径'));
    return ipcRenderer.invoke('playspell:project:assets:import-paths', projectId, paths) as Promise<GameAssetRecord[]>;
  },
  retryAssetPlan: (projectId: string, planId: string) =>
    ipcRenderer.invoke('playspell:project:asset-plan:retry', projectId, planId) as Promise<AssetPlanRecord>,
  inspectProject: (projectId: string) =>
    ipcRenderer.invoke('playspell:project:inspect', projectId) as Promise<ProjectInspectorPayload>,
  evaluateProjectExperience: (projectId: string) =>
    ipcRenderer.invoke('playspell:project:experience:evaluate', projectId) as Promise<GameplayExperienceReport>,
  cancelProjectExperience: (projectId: string) =>
    ipcRenderer.invoke('playspell:project:experience:cancel', projectId) as Promise<void>,
  readProjectFile: (projectId: string, relativePath: string) =>
    ipcRenderer.invoke('playspell:project:read', projectId, relativePath) as Promise<FileReadResult>,
  getProjectCover: (projectId) => ipcRenderer.invoke('playspell:project:cover', projectId),
  getProjectIcon: (projectId: string) =>
    ipcRenderer.invoke('playspell:project:icon', projectId) as Promise<ProjectIconData | null>,
  saveSettings: (patch: Partial<AppSettings>) =>
    ipcRenderer.invoke('playspell:settings:save', patch) as Promise<AppSettings>,
  getEnvironmentStatus: () =>
    ipcRenderer.invoke('playspell:environment:get') as Promise<EnvironmentStatusSnapshot>,
  refreshEnvironmentStatus: () =>
    ipcRenderer.invoke('playspell:environment:refresh') as Promise<EnvironmentStatusSnapshot>,
  chooseGodotExecutable: () =>
    ipcRenderer.invoke('playspell:environment:godot:choose') as Promise<string | null>,
  saveGodotExecutable: (binaryPath: string | null) =>
    ipcRenderer.invoke('playspell:environment:godot:save', binaryPath) as Promise<EnvironmentStatusSnapshot>,
  getExtensionSettings: () =>
    ipcRenderer.invoke('playspell:extensions:get') as Promise<ExtensionSettingsSnapshot>,
  saveMediaProvider: (input: SaveMediaProviderInput) =>
    ipcRenderer.invoke('playspell:media-provider:save', input) as Promise<MediaProviderSetting>,
  testMediaProvider: (capability: MediaCapability) =>
    ipcRenderer.invoke('playspell:media-provider:test', capability) as Promise<MediaProviderTestResult>,
  listSkills: () => ipcRenderer.invoke('playspell:skills:list') as Promise<SkillSetting[]>,
  setSkillEnabled: (input: { id: string; enabled: boolean }) =>
    ipcRenderer.invoke('playspell:skills:set-enabled', input) as Promise<SkillSetting>,
  listMcpServers: () => ipcRenderer.invoke('playspell:mcp:list') as Promise<McpServerSetting[]>,
  saveMcpServer: (input: SaveMcpServerInput) =>
    ipcRenderer.invoke('playspell:mcp:save', input) as Promise<McpServerSetting>,
  removeMcpServer: (id: string) => ipcRenderer.invoke('playspell:mcp:remove', id) as Promise<void>,
  listPromptTemplates: () =>
    ipcRenderer.invoke('playspell:prompts:list') as Promise<PromptTemplateSetting[]>,
  savePromptTemplate: (input: { id: PromptTemplateId; content: string; enabled: boolean }) =>
    ipcRenderer.invoke('playspell:prompts:save', input) as Promise<PromptTemplateSetting>,
  resetPromptTemplate: (id: PromptTemplateId) =>
    ipcRenderer.invoke('playspell:prompts:reset', id) as Promise<PromptTemplateSetting>,
  setApprovalMode: (run: ApprovalRun) =>
    ipcRenderer.invoke('playspell:approval:mode', run) as Promise<void>,
  onApprovalRuns: (listener: (runs: ApprovalRun[]) => void) =>
    subscribe('playspell:event:approval-runs', listener),
  resolveApproval: (token: string, decision: ApprovalDecision, answers?: ApprovalAnswers) =>
    ipcRenderer.invoke('playspell:approval:resolve', token, decision, answers) as Promise<void>,
  onAgentEvent: (listener: (event: AgentEvent) => void) =>
    subscribe('playspell:event:agent', listener),
  onProjectChanged: (listener: (project: ProjectRecord) => void) =>
    subscribe('playspell:event:project', listener),
  onRuntimeChanged: (listener: (status: RuntimeStatus) => void) =>
    subscribe('playspell:event:runtime', listener),
  onApproval: (listener: (approval: ApprovalRequest) => void) =>
    subscribe('playspell:event:approval', listener),
  onApprovalClosed: (listener: (token: string) => void) =>
    subscribe('playspell:event:approval-closed', listener),
  onAssetsChanged: (listener: (payload: { projectId: string; assets: GameAssetRecord[] }) => void) =>
    subscribe('playspell:event:assets', listener),
  onAssetPlansChanged: (listener: (payload: { projectId: string; assetPlans: AssetPlanRecord[] }) => void) =>
    subscribe('playspell:event:asset-plans', listener),
};

contextBridge.exposeInMainWorld('playspell', Object.freeze(api));
