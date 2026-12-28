import { BRAND } from '../../shared/brand.js';
import {
  ArrowRight,
  FileText,
  FolderOpen,
  ImagePlus,
  Menu,
  Moon,
  Play,
  Settings,
  Sparkles,
  Sun,
  X,
} from 'lucide-react';
import React, {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ClipboardEvent,
  type DragEvent,
  type KeyboardEvent,
  type ReactNode,
} from 'react';

import type {
  AppSettings,
  GameEnginePreference,
  GodotSetupIssue,
  ModelOption,
  PipelineStage,
  ProjectRecord,
  RuntimeStatus,
  SelectedProjectDirectory,
} from '../../shared/contracts';
import { toMessage } from '../ui';
import { DemoModeToggle } from './DemoModeToggle';
import { ModelPicker } from './ModelPicker';
import { Modal } from './Modal';
import { ProjectIconImage } from './ProjectIcon';
import { RotatingIdeaInput } from './RotatingIdeaInput';
import type { SettingsSection } from './SettingsModal';
import {
  VoiceDictationButton,
  VoiceWaveformBar,
  appendDictatedText,
  useVoiceDictation,
} from './VoiceDictationButton';
import './home.css';

export const IDEA_STARTERS = [
  {
    emoji: '🏃',
    label: '横版闯关',
    prompt: '做一款水彩手绘风的横版跳跃闯关游戏，穿雨衣的小青蛙在荷叶之间冲刺二段跳，吃萤火虫加分，踩到枯叶会慢慢下沉。',
  },
  {
    emoji: '🎯',
    label: '弹幕生存',
    prompt: '做一款俯视角霓虹太空弹幕生存游戏，飞船会自动锁定最近的陨石射击，击败敌人掉落护盾与散射升级，坚持两分钟击败首领过关。',
  },
  {
    emoji: '🧩',
    label: '物理益智',
    prompt: '做一款轻松有趣的物理搭桥益智游戏，用木板和弹簧搭出通道让小车平稳开到终点旗帜，用料越少星级评价越高。',
  },
  {
    emoji: '🏎',
    label: '街机竞速',
    prompt: '做一款俯视角街机漂移竞速游戏，过弯漂移攒满氮气可喷射加速，穿过检查点续时，刷新赛道最快圈速。',
  },
  {
    emoji: '🃏',
    label: '卡牌策略',
    prompt: '做一款轻快的一局制卡牌策略对战游戏，每回合抽三张元素牌组合攻击与护盾，拥有清晰的出牌特效与胜负结算。',
  },
  {
    emoji: '🪐',
    label: '3D 探索',
    prompt: '做一款第三人称 3D 浮空岛探索游戏，控制小机器人在遗迹平台间跳跃收集三枚能量核心，点亮灯塔打开终点大门。',
  },
] as const;

const IMAGE_ACCEPT = '.png,.jpg,.jpeg,.webp,image/png,image/jpeg,image/webp';
const FILE_ACCEPT = '.pdf,.md,.txt,.json,.csv,.wav,.mp3,.ogg,.glb';
const COMBINED_ACCEPT = `${IMAGE_ACCEPT},${FILE_ACCEPT}`;
const SUPPORTED_ATTACHMENT = /\.(?:png|jpe?g|webp|pdf|md|txt|json|csv|wav|mp3|ogg|glb)$/iu;
const IMAGE_MIME_TO_EXT: Readonly<Record<string, string>> = {
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'image/jpg': '.jpg',
  'image/webp': '.webp',
};
const MAX_HOME_ATTACHMENTS = 20;

const recentScoreCache = new Map<string, number | null>();
const attachmentIdentityMap = new WeakMap<File, string>();
let nextClipboardSequence = 1;

export interface ClipboardDataLike {
  items?: ArrayLike<{
    kind: string;
    type: string;
    getAsFile(): File | null;
  }>;
  files?: ArrayLike<File>;
}

export function extractClipboardAttachments(
  clipboardData: ClipboardDataLike | null | undefined,
  nowMs = Date.now(),
): File[] {
  if (!clipboardData) return [];
  const extracted: File[] = [];
  const seen = new Set<File>();

  if (clipboardData.items) {
    for (let index = 0; index < clipboardData.items.length; index += 1) {
      const item = clipboardData.items[index];
      if (!item || item.kind !== 'file') continue;
      const rawFile = item.getAsFile();
      if (!rawFile || seen.has(rawFile)) continue;
      seen.add(rawFile);
      const normalized = normalizePastedFile(rawFile, item.type, nowMs, index);
      if (normalized) extracted.push(normalized);
    }
  }

  if (extracted.length === 0 && clipboardData.files) {
    for (let index = 0; index < clipboardData.files.length; index += 1) {
      const rawFile = clipboardData.files[index];
      if (!rawFile || seen.has(rawFile)) continue;
      seen.add(rawFile);
      const normalized = normalizePastedFile(rawFile, rawFile.type, nowMs, index);
      if (normalized) extracted.push(normalized);
    }
  }

  return extracted;
}

function normalizePastedFile(
  file: File,
  mimeType: string,
  nowMs: number,
  index: number,
): File | null {
  const trimmedName = (file.name || '').trim();
  const isGenericClipboardName = /^image\.(?:png|jpe?g|webp)$/iu.test(trimmedName);

  // Preserve original File reference when it came from disk/Finder with a real filename.
  if (trimmedName && SUPPORTED_ATTACHMENT.test(trimmedName) && !isGenericClipboardName) {
    return file;
  }

  const ext = IMAGE_MIME_TO_EXT[(mimeType || file.type || '').toLowerCase()];
  if (!ext && !(trimmedName && SUPPORTED_ATTACHMENT.test(trimmedName))) {
    return null;
  }

  // If the file already carries a native path property in Electron, keep the original instance.
  if ('path' in file && typeof (file as { path?: unknown }).path === 'string' && (file as { path: string }).path) {
    return file;
  }

  if (SUPPORTED_ATTACHMENT.test(trimmedName)) {
    // Generic clipboard screenshot ("image.png"): assign a distinct WeakMap identity so multiple pastes don't collide.
    attachmentIdentityMap.set(file, `clipboard-${nowMs}-${index}-${nextClipboardSequence++}`);
    return file;
  }

  const generatedName = `粘贴参考图-${nowMs}-${index + 1}${ext ?? '.png'}`;
  const wrapped = new File([file], generatedName, {
    type: mimeType || file.type || 'image/png',
    lastModified: nowMs,
  });
  attachmentIdentityMap.set(wrapped, `clipboard-${nowMs}-${index}-${nextClipboardSequence++}`);
  return wrapped;
}

function homeStageStep(stage: PipelineStage): string {
  switch (stage) {
    case 'brief':
      return '阶段 1/5';
    case 'scaffold':
    case 'gdd':
    case 'assets':
    case 'world':
    case 'code':
      return '阶段 2/5';
    case 'verify':
      return '阶段 3/5';
    case 'complete':
      return '阶段 5/5';
  }
}

export function formatHomeRelativeTime(value: string, nowMs = Date.now()): string {
  const time = Date.parse(value);
  if (!Number.isFinite(time)) return '刚刚';
  const delta = Math.max(0, nowMs - time);
  if (delta < 60_000) return '刚刚';
  if (delta < 3_600_000) return `${Math.floor(delta / 60_000)}分钟前`;
  if (delta < 86_400_000) return `${Math.floor(delta / 3_600_000)}小时前`;
  const days = Math.floor(delta / 86_400_000);
  if (days === 1) return '昨天';
  return `${days}天前`;
}

export interface HomeLaunchInput {
  idea: string;
  model: string | null;
  effort: string | null;
  fastDemo: boolean;
  attachments: readonly File[];
  projectDirectory?: string;
  enginePreference: GameEnginePreference;
  useWebFallback?: boolean;
}

export interface HomeDashboardProps {
  approvalPicker?: ReactNode;
  runtime: RuntimeStatus;
  settings: AppSettings;
  projects: readonly ProjectRecord[];
  models: readonly ModelOption[];
  imageGenerationAvailable: boolean;
  busy: boolean;
  focusSignal: number;
  covers?: Readonly<Record<string, string>>;
  scores?: Readonly<Record<string, number>>;
  onLaunch: (input: HomeLaunchInput) => Promise<GodotSetupIssue | void>;
  onSettingsSaved: (settings: AppSettings) => void;
  onOpenProject: (project: ProjectRecord) => void;
  onOpenLibrary?: () => void;
  onOpenRail: () => void;
  onOpenSettings: (section?: SettingsSection) => void;
  onToggleTheme: () => void;
}

export function HomeDashboard({
  approvalPicker,
  runtime,
  settings,
  projects,
  models,
  imageGenerationAvailable,
  busy,
  focusSignal,
  covers,
  scores,
  onLaunch,
  onSettingsSaved,
  onOpenProject,
  onOpenLibrary,
  onOpenRail,
  onOpenSettings,
  onToggleTheme,
}: HomeDashboardProps) {
  const [directory, setDirectory] = useState<SelectedProjectDirectory | null>(null);
  const [defaultPath, setDefaultPath] = useState('');
  const [locationMessage, setLocationMessage] = useState('');
  const [locationBusy, setLocationBusy] = useState(false);
  const [enginePreference, setEnginePreference] = useState<GameEnginePreference>('auto');
  const [godotSetup, setGodotSetup] = useState<GodotSetupIssue | null>(null);
  const [reminderSaving, setReminderSaving] = useState(false);
  const [reminderError, setReminderError] = useState('');
  const [idea, setIdea] = useState('');
  const [attachments, setAttachments] = useState<File[]>([]);
  const [attachmentNotice, setAttachmentNotice] = useState('');
  const [dragActive, setDragActive] = useState(false);
  const [loadedScores, setLoadedScores] = useState<Record<string, number>>({});
  const ideaInputRef = useRef<HTMLTextAreaElement>(null);
  const attachmentInputRef = useRef<HTMLInputElement>(null);
  const dragDepth = useRef(0);

  const [model, setModel] = useState(
    settings.defaultModel ?? models.find((item) => item.isDefault)?.model ?? models[0]?.model ?? '',
  );
  const [effort, setEffort] = useState(settings.defaultEffort);
  const [fastDemo, setFastDemo] = useState(false);

  const activeModel = useMemo(
    () => models.find((item) => item.model === model) ?? models[0] ?? null,
    [model, models],
  );
  const runtimeReady = runtime.state === 'ready' && Boolean(runtime.account);
  const needsService = runtime.state === 'ready' && !runtime.account && !runtime.modelService;
  const engineAndMediaReady = runtimeReady && imageGenerationAvailable;
  const launchReady = engineAndMediaReady && idea.trim().length > 0 && !busy && !locationBusy;
  const askForDirectory = settings.projectLocationMode === 'ask';
  const path = directory?.path ?? defaultPath;
  const recentProjects = useMemo(() => projects.slice(0, 3), [projects]);

  const dictation = useVoiceDictation({
    currentValue: idea,
    disabled: busy,
    shortcutEnabled: true,
    targetInputRef: ideaInputRef,
    onTranscript: (segment) => {
      setIdea((current) => appendDictatedText(current, segment));
    },
  });

  useEffect(() => {
    if (models.length === 0) {
      setModel('');
      return;
    }
    if (!models.some((item) => item.model === model)) {
      setModel(settings.defaultModel ?? models.find((item) => item.isDefault)?.model ?? models[0]?.model ?? '');
    }
  }, [model, models, settings.defaultModel]);

  useEffect(() => {
    if (focusSignal === 0) return;
    ideaInputRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    ideaInputRef.current?.focus({ preventScroll: true });
  }, [focusSignal]);

  useEffect(() => {
    if (directory) return;
    let active = true;
    setDefaultPath('');
    const timer = window.setTimeout(() => {
      void window.playspell.previewProjectDirectory(idea).then((planned) => {
        if (active) setDefaultPath(planned);
      }).catch((error) => {
        if (active) setLocationMessage(toMessage(error));
      });
    }, 120);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [directory, idea, settings.defaultWorkspace]);

  useEffect(() => {
    if (!activeModel) return;
    if (!activeModel.efforts.includes(effort)) {
      setEffort(
        activeModel.efforts.includes(settings.defaultEffort)
          ? settings.defaultEffort
          : activeModel.defaultEffort,
      );
    }
  }, [activeModel, effort, settings.defaultEffort]);

  // Load latest playtest scores for recent completed projects when available.
  useEffect(() => {
    if (typeof window === 'undefined' || !window.playspell?.readProjectFile) return undefined;
    let alive = true;
    for (const project of recentProjects) {
      if (project.status !== 'completed' || scores?.[project.id] !== undefined) continue;
      const cacheId = `${project.id}:${project.updatedAt}`;
      if (recentScoreCache.has(cacheId)) {
        const cached = recentScoreCache.get(cacheId);
        if (typeof cached === 'number') {
          setLoadedScores((prev) => (prev[project.id] === cached ? prev : { ...prev, [project.id]: cached }));
        }
        continue;
      }
      window.playspell
        .readProjectFile(project.id, 'artifacts/playtest/latest/report.json')
        .then((result) => {
          if (!alive) return;
          const parsed = JSON.parse(result.content) as { score?: unknown };
          const numeric = typeof parsed.score === 'number' && Number.isFinite(parsed.score)
            ? Math.round(Math.min(100, Math.max(0, parsed.score)))
            : null;
          recentScoreCache.set(cacheId, numeric);
          if (numeric !== null) {
            setLoadedScores((prev) => ({ ...prev, [project.id]: numeric }));
          }
        })
        .catch(() => {
          recentScoreCache.set(cacheId, null);
        });
    }
    return () => {
      alive = false;
    };
  }, [recentProjects, scores]);

  async function chooseProjectDirectory() {
    setLocationBusy(true);
    setLocationMessage('');
    try {
      const selected = await window.playspell.chooseProjectDirectory();
      if (selected) setDirectory(selected);
      return selected;
    } catch (error) {
      setLocationMessage(toMessage(error));
      return null;
    } finally {
      setLocationBusy(false);
    }
  }

  async function rememberDirectory() {
    if (!directory) return;
    setLocationBusy(true);
    setLocationMessage('');
    try {
      onSettingsSaved(await window.playspell.saveSettings({
        defaultWorkspace: directory.parent,
        projectLocationMode: 'default',
      }));
      setLocationMessage(`已设为默认位置：${directory.parent}`);
    } catch (error) {
      setLocationMessage(toMessage(error));
    } finally {
      setLocationBusy(false);
    }
  }

  async function saveGodotReminder(showGodotRecommendation: boolean) {
    setReminderSaving(true);
    setReminderError('');
    try {
      onSettingsSaved(await window.playspell.saveSettings({ showGodotRecommendation }));
    } catch (error) {
      setReminderError(toMessage(error));
    } finally {
      setReminderSaving(false);
    }
  }

  async function submit(useWebFallback = false) {
    if (!launchReady || (godotSetup && !useWebFallback)) return;
    if (dictation.listening) dictation.stop();
    const selected = directory ?? (askForDirectory ? await chooseProjectDirectory() : null);
    if (askForDirectory && !selected) return;
    const issue = await onLaunch({
      idea: idea.trim(),
      model: activeModel?.model ?? null,
      effort: effort || null,
      fastDemo,
      attachments,
      projectDirectory: selected?.path,
      enginePreference,
      useWebFallback,
    });
    setReminderError('');
    setGodotSetup(issue ?? null);
  }

  function addAttachments(files: readonly File[], source: 'picker' | 'paste' = 'picker') {
    if (busy || files.length === 0) return;
    const supported = files.filter((file) => SUPPORTED_ATTACHMENT.test(file.name));
    const unsupportedCount = files.length - supported.length;
    const known = new Set(attachments.map(attachmentKey));
    const added: File[] = [];
    for (const file of supported) {
      if (attachments.length + added.length >= MAX_HOME_ATTACHMENTS) break;
      const key = attachmentKey(file);
      if (known.has(key)) continue;
      known.add(key);
      added.push(file);
    }
    if (added.length > 0) setAttachments((current) => [...current, ...added]);
    const addedVerb = source === 'paste' ? '已粘贴' : '已添加';
    const messages = [
      added.length > 0 ? `${addedVerb} ${added.length} 个参考素材` : '',
      unsupportedCount > 0 ? `已忽略 ${unsupportedCount} 个暂不支持的文件` : '',
      attachments.length + supported.length > MAX_HOME_ATTACHMENTS ? `最多可添加 ${MAX_HOME_ATTACHMENTS} 个素材` : '',
    ].filter(Boolean);
    setAttachmentNotice(messages.join('；'));
  }

  function removeAttachment(file: File) {
    const key = attachmentKey(file);
    setAttachments((current) => current.filter((item) => attachmentKey(item) !== key));
    setAttachmentNotice('');
  }

  function handlePaste(event: ClipboardEvent<HTMLTextAreaElement>) {
    const pastedFiles = extractClipboardAttachments(event.clipboardData);
    if (pastedFiles.length === 0) return;
    // Prevent default only when clipboard had no plain text, or always add image tiles while keeping pasted text.
    const plainText = event.clipboardData?.getData?.('text/plain') ?? '';
    if (!plainText.trim()) {
      event.preventDefault();
    }
    addAttachments(pastedFiles, 'paste');
  }

  function handleDragEnter(event: DragEvent<HTMLDivElement>) {
    if (!event.dataTransfer.types.includes('Files')) return;
    event.preventDefault();
    dragDepth.current += 1;
    setDragActive(true);
  }

  function handleDragLeave(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    dragDepth.current = Math.max(0, dragDepth.current - 1);
    if (dragDepth.current === 0) setDragActive(false);
  }

  function handleDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    dragDepth.current = 0;
    setDragActive(false);
    addAttachments(Array.from(event.dataTransfer.files));
  }

  function handlePromptKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if ((event.metaKey || event.ctrlKey) && event.key === 'Enter' && launchReady) {
      event.preventDefault();
      void submit();
    }
  }

  function handleStatusPillClick() {
    if (!runtimeReady) {
      onOpenSettings(runtime.account ? 'environment' : 'account');
      return;
    }
    if (!imageGenerationAvailable) {
      onOpenSettings('media');
      return;
    }
    onOpenSettings('environment');
  }

  const statusPillLabel = engineAndMediaReady
    ? '创作引擎已就绪'
    : !runtimeReady
      ? runtime.state === 'starting'
        ? '创作引擎启动中…'
        : needsService ? '选择模型服务' : '检查创作引擎'
      : '请配置图像生成服务';

  return (
    <section className="home-dashboard sp-home sp-theme">
      <header className="home-toolbar">
        <button
          className="home-mobile-menu"
          type="button"
          aria-label="打开导航"
          onClick={onOpenRail}
        >
          <Menu size={18} />
        </button>
        <div className="home-toolbar-actions">
          <button
            type="button"
            className={`home-engine-pill ${engineAndMediaReady ? 'is-ready' : 'is-attention'}`}
            onClick={handleStatusPillClick}
          >
            <i aria-hidden="true" />
            <span>{statusPillLabel}</span>
          </button>
          <button
            className="home-icon-btn"
            type="button"
            aria-label="切换主题"
            title={settings.theme === 'dark' ? '切换为浅色外观' : '切换为暗色外观'}
            onClick={onToggleTheme}
          >
            {settings.theme === 'dark' ? <Sun size={17} /> : <Moon size={17} />}
          </button>
          <button
            className="home-icon-btn"
            type="button"
            aria-label="设置"
            title="设置"
            onClick={() => onOpenSettings()}
          >
            <Settings size={17} />
          </button>
        </div>
      </header>

      <div className="home-scroll">
        <section className="home-hero" aria-labelledby="home-title">
          <div className="home-hero-content">
            <h1 id="home-title">今天想做什么游戏来玩？</h1>
            <p className="home-hero-subtitle">
              用一句话描述玩法，也可以添加参考草图。
            </p>

            <div
              className={`home-prompt-card${dragActive ? ' is-dragging' : ''}`}
              onDragEnter={handleDragEnter}
              onDragOver={(event) => {
                if (!event.dataTransfer.types.includes('Files')) return;
                event.preventDefault();
                event.dataTransfer.dropEffect = 'copy';
              }}
              onDragLeave={handleDragLeave}
              onDrop={handleDrop}
            >
              <input
                ref={attachmentInputRef}
                className="sr-only"
                type="file"
                accept={COMBINED_ACCEPT}
                multiple
                tabIndex={-1}
                onChange={(event) => {
                  addAttachments(Array.from(event.target.files ?? []));
                  event.target.value = '';
                }}
              />

              <div className="home-prompt-editor">
                <RotatingIdeaInput
                  ref={ideaInputRef}
                  value={idea}
                  busy={busy}
                  onChange={(event) => setIdea(event.target.value)}
                  onKeyDown={handlePromptKeyDown}
                  onPaste={handlePaste}
                />
                <div className="home-voice-slot">
                  <VoiceDictationButton controller={dictation} disabled={busy} />
                </div>
              </div>

              <VoiceWaveformBar controller={dictation} />

              {attachments.length > 0 ? (
                <div className="home-attachment-list" aria-label="已添加的参考素材">
                  {attachments.map((file) => (
                    <div className="home-attachment" key={attachmentKey(file)}>
                      <AttachmentPreview file={file} />
                      <span>
                        <strong title={file.name}>{file.name}</strong>
                        <small>{formatFileSize(file.size)}</small>
                      </span>
                      <button
                        type="button"
                        aria-label={`移除 ${file.name}`}
                        disabled={busy}
                        onClick={() => removeAttachment(file)}
                      >
                        <X size={13} />
                      </button>
                    </div>
                  ))}
                </div>
              ) : null}

              {attachmentNotice ? (
                <div className="home-attachment-notice" role="status">
                  {attachmentNotice}
                </div>
              ) : null}

              {fastDemo ? (
                <p className="home-fast-hint">
                  已开启快速出样：自动确认方案并精简生图步骤，更快给出首版试玩。
                </p>
              ) : null}

              <div className="home-project-options">
                <div className="home-project-location">
                  <button type="button" className="home-ref-button" disabled={busy || locationBusy}
                    aria-label="保存到" onClick={() => void chooseProjectDirectory()}>
                    <FolderOpen size={15} aria-hidden="true" /> 保存到
                  </button>
                  <span className="home-project-path" title={path}>
                    {path || (locationMessage ? settings.defaultWorkspace : '正在查看默认位置…')}
                  </span>
                  {!directory && askForDirectory ? <small>开始时会请你选文件夹。</small> : null}
                  {directory ? (
                    <div className="home-location-actions">
                      <button type="button" className="sp-button" disabled={busy || locationBusy}
                        onClick={() => void rememberDirectory()}>以后都用这个位置</button>
                      <button type="button" className="sp-button" disabled={busy || locationBusy}
                        onClick={() => { setDirectory(null); setLocationMessage(''); }}>清除本次选择</button>
                      <small>以后在上一级文件夹为每个游戏新建目录。</small>
                    </div>
                  ) : null}
                  {locationMessage ? <small role="status">{locationMessage}</small> : null}
                </div>
                <label className="home-project-type">
                  <span>类型</span>
                  <select className="sp-input" value={enginePreference} disabled={busy}
                    onChange={event => setEnginePreference(event.target.value as GameEnginePreference)}>
                    <option value="auto">自动</option>
                    <option value="web">网页游戏</option>
                    <option value="godot">Godot</option>
                  </select>
                  <small>{enginePreference === 'web' ? '适合轻量 2D 游戏，无需另装软件。'
                    : enginePreference === 'godot' ? '适合 3D 和复杂游戏，需要 Godot 4 和网页导出模板。'
                    : '按玩法和本机环境选择。'}</small>
                </label>
              </div>

              <div className="home-prompt-controls">
                <button
                  type="button"
                  className="home-ref-button"
                  disabled={busy}
                  title="支持拖入画风参考图、手绘关卡草图、音效或 3D 模型，也支持 ⌘V 直接粘贴截图"
                  onClick={() => attachmentInputRef.current?.click()}
                >
                  <ImagePlus size={15} />
                  <span>参考图/素材</span>
                </button>

                <DemoModeToggle checked={fastDemo} disabled={busy} onChange={setFastDemo} />

                {approvalPicker}

                {needsService ? (
                  <div className="home-service-choices" role="group" aria-label="选择模型服务">
                    <button type="button" className="home-ref-button" onClick={() => onOpenSettings('account')}>
                      登录 ChatGPT
                    </button>
                    <span>或</span>
                    <button type="button" className="home-ref-button" onClick={() => onOpenSettings('external')}>
                      使用 API Key
                    </button>
                  </div>
                ) : (
                  <ModelPicker
                    models={models}
                    value={activeModel?.model ?? ''}
                    effort={effort}
                    defaultModel={settings.defaultModel}
                    defaultEffort={settings.defaultEffort}
                    disabled={busy}
                    onChange={setModel}
                    onEffortChange={setEffort}
                    externalModel={runtime.modelService?.model}
                    onOpenServices={() => onOpenSettings(runtime.modelService ? 'models' : 'external')}
                  />
                )}

                <span className="home-prompt-spacer" aria-hidden="true" />

                <button
                  className="sp-home-launch-btn"
                  type="button"
                  aria-label={busy ? '正在准备制作' : '开始做游戏'}
                  disabled={!launchReady}
                  title={!runtimeReady
                    ? needsService ? '先登录 ChatGPT 或使用自己的 API Key' : '请先检查创作引擎的运行环境'
                    : !imageGenerationAvailable
                      ? '请先在设置中检查图像生成服务'
                      : idea.trim()
                        ? '开始制作游戏（⌘Enter）'
                        : '先说出或写下你的游戏点子'}
                  onClick={() => void submit()}
                >
                  <span>{busy ? '正在启动…' : '开始做游戏'}</span>
                  <ArrowRight size={16} />
                </button>
              </div>

              {dragActive ? (
                <div className="home-attachment-drop" role="status">
                  <ImagePlus size={22} />
                  <strong>松开即可添加参考图或素材</strong>
                  <span>支持画风截图、手绘草图、音效、文档和 3D 模型</span>
                </div>
              ) : null}
            </div>

            <div className="home-idea-starters-row">
              <span className="home-starters-label">试试这些灵感：</span>
              <div className="home-idea-starters" aria-label="游戏灵感配方">
                {IDEA_STARTERS.map((starter) => (
                  <button
                    key={starter.label}
                    type="button"
                    onClick={() => {
                      setIdea(starter.prompt);
                      ideaInputRef.current?.focus();
                    }}
                  >
                    <span aria-hidden="true">{starter.emoji}</span>
                    <span>{starter.label}</span>
                  </button>
                ))}
              </div>
            </div>
          </div>
        </section>

        <section className="home-projects" aria-labelledby="recent-projects-title">
          <header>
            <h2 id="recent-projects-title">最近在玩</h2>
            {projects.length > 0 ? (
              <button
                type="button"
                className="home-library-link"
                onClick={() => (onOpenLibrary ? onOpenLibrary() : onOpenRail())}
              >
                <span>查看全部作品 ({projects.length})</span>
                <ArrowRight size={14} />
              </button>
            ) : null}
          </header>

          {recentProjects.length > 0 ? (
            <div className="home-recent-grid">
              {recentProjects.map((project) => {
                const coverUrl = covers?.[project.id];
                const score = scores?.[project.id] ?? loadedScores[project.id];
                const isPlayable = project.status === 'completed';
                const isRunning = project.status === 'running';
                const badgeText = isPlayable
                  ? typeof score === 'number'
                    ? `${score}分`
                    : '可直接玩'
                  : isRunning
                    ? '制作中'
                    : project.status === 'waiting'
                      ? '待继续'
                      : project.status === 'stopped'
                        ? '已暂停'
                        : project.status === 'draft'
                          ? '待启动'
                          : '需处理';
                const badgeTone = isPlayable
                  ? 'is-playable'
                  : isRunning
                    ? 'is-running'
                    : 'is-attention';

                return (
                  <button
                    key={project.id}
                    type="button"
                    className="home-recent-card"
                    onClick={() => onOpenProject(project)}
                  >
                    <div className={`home-recent-cover ${isRunning ? 'is-running' : ''}`}>
                      {coverUrl ? (
                        <img
                          className="home-recent-cover-shot"
                          src={coverUrl}
                          alt=""
                          draggable={false}
                        />
                      ) : (
                        <span className="home-recent-icon-wrap">
                          <ProjectIconImage project={project} className="project-icon-img" />
                        </span>
                      )}
                      {coverUrl && project.icon?.source === 'ai' && (
                        <ProjectIconImage project={project} className="project-icon-overlay" />
                      )}
                    </div>

                    <div className="home-recent-title-row">
                      <strong>{project.name}</strong>
                      <span className={`home-recent-badge ${badgeTone}`}>{badgeText}</span>
                    </div>

                    <div className="home-recent-footer">
                      <span>
                        {isRunning
                          ? homeStageStep(project.stage)
                          : formatHomeRelativeTime(project.updatedAt)}
                      </span>
                      <span className="home-recent-cta">
                        {isPlayable ? (
                          <>
                            <Play size={12} fill="currentColor" />
                            <span>接着玩</span>
                          </>
                        ) : isRunning ? (
                          <>
                            <span>查看</span>
                            <ArrowRight size={13} />
                          </>
                        ) : (
                          <>
                            <span>继续处理</span>
                            <ArrowRight size={13} />
                          </>
                        )}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          ) : (
            <div className="home-project-empty">
              <Sparkles size={20} />
              <strong>你的第一款游戏会出现在这里</strong>
              <span>
                输入游戏创意后，{BRAND.chineseName}将生成方案、制作素材并自动试玩。
              </span>
            </div>
          )}
        </section>
      </div>
      {godotSetup ? (
        <Modal eyebrow="" title={godotSetup.automatic ? '这款游戏更适合用 Godot' : 'Godot 还没准备好'}
          className="sp-theme sp-godot-setup"
          onClose={reminderSaving || busy ? undefined : () => setGodotSetup(null)}
          footer={<>
            {godotSetup.automatic ? (
              <button type="button" className="sp-button" disabled={reminderSaving || busy}
                onClick={() => setGodotSetup(null)}>取消</button>
            ) : null}
            <button type="button" className="sp-button" disabled={reminderSaving || busy}
              onClick={() => void submit(true)}>
              {godotSetup.automatic ? '先用网页版做' : '改用网页版先做'}
            </button>
            <button type="button" className="sp-button sp-button--primary" disabled={reminderSaving || busy}
              onClick={() => {
                setGodotSetup(null);
                onOpenSettings('environment');
              }}>{godotSetup.automatic ? '现在安装' : '打开环境设置'}</button>
          </>}>
          {godotSetup.automatic ? <p>这款游戏比较复杂，用 Godot 做效果更好。你的电脑还没准备好，现在安装吗？</p> : null}
          {godotSetup.missing === 'editor' ? (
            <p>还缺能用的 Godot 4。到环境设置里下载，装好后选择 Godot 程序。</p>
          ) : (
            <p>还缺{godotSetup.version ? ` ${godotSetup.version} 版` : '与 Godot 同版本的'}网页导出模板。</p>
          )}
          {!godotSetup.automatic || godotSetup.missing === 'web-templates' ? (
            <p>打开 Godot，在「编辑器 → 管理导出模板」里安装网页导出模板。回到游诀点「重新检查」。</p>
          ) : null}
          {godotSetup.automatic ? <>
            <p>也可以先做网页版。画面和玩法可能会简单一些，配好 Godot 后可以再做一次。</p>
            <label className="sp-godot-reminder">
              <input type="checkbox" checked={!settings.showGodotRecommendation} disabled={reminderSaving}
                onChange={event => void saveGodotReminder(!event.target.checked)} />
              以后不再提醒
            </label>
            {reminderError ? <p role="alert">{reminderError}</p> : null}
          </> : null}
        </Modal>
      ) : null}
    </section>
  );
}

function AttachmentPreview({ file }: { file: File }) {
  const [url, setUrl] = useState('');
  const image = /^image\//iu.test(file.type) || /\.(?:png|jpe?g|webp)$/iu.test(file.name);

  useEffect(() => {
    if (!image || typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') {
      setUrl('');
      return undefined;
    }
    const objectUrl = URL.createObjectURL(file);
    setUrl(objectUrl);
    return () => URL.revokeObjectURL(objectUrl);
  }, [file, image]);

  return url ? <img src={url} alt="" /> : <span><FileText size={15} /></span>;
}

function attachmentKey(file: File): string {
  const customId = attachmentIdentityMap.get(file);
  if (customId) return customId;
  return `${file.name}\u0000${file.size}\u0000${file.lastModified}`;
}

function formatFileSize(size: number): string {
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${Math.ceil(size / 1024)} KB`;
  return `${(size / (1024 * 1024)).toFixed(1)} MB`;
}
