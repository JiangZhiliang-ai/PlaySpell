import {
  AlertTriangle,
  Box,
  CheckCircle2,
  ChevronRight,
  CircleDashed,
  Code2,
  ExternalLink,
  File,
  Files,
  Folder,
  FolderOpen,
  Image as ImageIcon,
  Maximize2,
  Minimize2,
  Music2,
  PackageOpen,
  RefreshCw,
  RotateCw,
  Upload,
  X,
} from 'lucide-react';
import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent,
  type ReactNode,
} from 'react';
import type {
  AgentEvent,
  AssetPlanRecord,
  AppSettings,
  FileNode,
  FileReadResult,
  GameAssetRecord,
  GameplayExperienceCheck,
  GameplayExperienceReport,
  PipelineStage,
  ProjectInspectorPayload,
  ProjectRecord,
  ProjectStatus,
} from '../../shared/contracts';
import { BRAND } from '../../shared/brand';
import { assetPreviewUrl, toMessage } from '../ui';
import { translateProgress } from '../progressTranslator';
import { BlueprintStage } from './BlueprintStage';
import './inspector.css';

interface InspectorProps {
  project: ProjectRecord;
  settings: AppSettings;
  activityStage: PipelineStage;
  refreshSignal: number;
  onError: (message: string) => void;
  onRegenerate: (plan: AssetPlanRecord) => Promise<void>;
  onRevealProject: () => Promise<void>;
  onProjectUpdated: (project: ProjectRecord) => void;
  events?: readonly AgentEvent[];
  fastDemo?: boolean;
  designPending?: boolean;
  focusMode?: boolean;
  onFocusModeChange?: (focused: boolean) => void;
  autoFocusPreview?: boolean;
  onReplaceAsset?: (original: GameAssetRecord, replacement: GameAssetRecord) => void;
}

export const emptyPreview = { url: '', revision: 0, repairing: false, pending: '', repairId: '' };

// An inspected URL may point at a source overlay during repair. Keep it separate
// from the URL actually mounted in the frame, even if a port gets reused.
export function nextPreview(
  current: typeof emptyPreview,
  payload: Pick<ProjectInspectorPayload, 'previewUrl' | 'provisionalBuild'>,
  status: ProjectStatus,
  active: boolean,
  repairId = '',
) {
  const url = payload.previewUrl;
  const ready = status === 'completed' || (status === 'running' && payload.provisionalBuild);
  if (!ready || !url) {
    if (current.url && status === 'running') return { ...current, repairing: true, pending: '' };
    if (!current.url && url && ['failed', 'stopped', 'waiting'].includes(status)) return { ...current, url };
    return current;
  }
  if (!current.url) return { ...current, url, repairId };
  // A refreshed server address alone does not establish a new build.
  const changed = current.repairing || (repairId && current.repairId !== repairId);
  if (!changed && !current.pending) return current;
  if (active || current.pending) return { ...current, repairing: false, repairId, pending: url };
  return { url, repairId, revision: current.revision + 1, repairing: false, pending: '' };
}

const noEvents: AgentEvent[] = [];

export function Inspector(props: InspectorProps) {
  return <ProjectInspector key={props.project.id + ':' + props.project.root} {...props} />;
}

function ProjectInspector({
  project,
  activityStage,
  refreshSignal,
  onError,
  onRegenerate,
  onRevealProject,
  events = noEvents,
  fastDemo,
  designPending,
  onReplaceAsset,
  focusMode,
  onFocusModeChange,
  autoFocusPreview = true,
}: InspectorProps) {
  const [tab, setTab] = useState<'assets' | 'files' | null>(null);
  const [localFocus, setLocalFocus] = useState(false);
  const focused = focusMode ?? localFocus;
  const [blueprint, setBlueprint] = useState(false);
  const [preview, setPreview] = useState(emptyPreview);
  const frame = useRef<HTMLIFrameElement>(null);
  const [revealing, setRevealing] = useState(false);
  const [celebrate, setCelebrate] = useState(false);
  const running = project.status === 'running';
  const completed = project.status === 'completed';
  const previousStatus = useRef(project.status);
  const [runStart, setRunStart] = useState(project.updatedAt);
  const [payload, setPayload] = useState<ProjectInspectorPayload>({
    files: [],
    previewUrl: '',
    assets: [],
    assetPlans: [],
    imageGenerationGate: { state: 'missing', relativePaths: [] },
    experienceReport: null,
  });
  const fileRequest = useRef(0);
  const [selectedFile, setSelectedFile] = useState<FileReadResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [importing, setImporting] = useState(false);
  const [retryingPlanId, setRetryingPlanId] = useState<string | null>(null);
  const [evaluatingExperience, setEvaluatingExperience] = useState(false);
  const [experienceReportOpen, setExperienceReportOpen] = useState(false);
  const inspection = useRef(0);
  const [dragActive, setDragActive] = useState(false);
  const [assetNotice, setAssetNotice] = useState('');
  const dragDepth = useRef(0);
  const experienceCancelRequested = useRef(false);
  const imageGate = payload.imageGenerationGate;
  const showExperienceReport = shouldShowExperienceReport(
    evaluatingExperience,
    project.status,
    payload.experienceReport,
  );
  const progress = useMemo(
    () =>
      translateProgress({
        ...project,
        events,
        stage: activityStage,
        fastDemo,
        designPending,
        startedAt: runStart,
        provisionalBuild: running && payload.provisionalBuild,
      }),
    [project, events, activityStage, fastDemo, designPending, runStart, running, payload.provisionalBuild],
  );
  const { repairStarted, previewReady } = progress;
  const hasFrame = !!preview.url;
  const repairing =
    running &&
    (preview.repairing ||
      (!!repairStarted && !previewReady) ||
      (progress.phase === 'repair' && !repairStarted));
  const showBoard = !hasFrame || (running && blueprint);
  const reportError = useRef(onError);
  useEffect(() => {
    reportError.current = onError;
  }, [onError]);

  const refresh = useCallback(async () => {
    const request = ++inspection.current;
    // Re-inspection here would stop the strict host server in favour of the source overlay.
    if (hasFrame && running && repairStarted && !previewReady) {
      setPreview((p) => ({ ...p, repairing: true, pending: '' }));
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const next = await window.playspell.inspectProject(project.id);
      if (request !== inspection.current) return;
      const active = frame.current !== null && document.activeElement === frame.current;
      setPreview((p) => nextPreview(p, next, project.status, active, repairStarted));
      setPayload(next);
    } catch (error) {
      if (request === inspection.current)
        reportError.current(
          toMessage(error).includes('项目文件夹')
            ? '找不到项目文件夹，请重新连接作品目录。'
            : '无法读取作品，请稍后刷新重试。',
        );
    } finally {
      if (request === inspection.current) setLoading(false);
    }
  }, [project.id, project.status, hasFrame, running, repairStarted, previewReady]);

  useEffect(() => {
    if (running && previousStatus.current !== 'running') {
      setPreview(emptyPreview);
      setRunStart(project.updatedAt);
      setBlueprint(false);
      setCelebrate(false);
      setPayload((p) => ({ ...p, provisionalBuild: false }));
    }
    if (completed && previousStatus.current === 'running') {
      setCelebrate(true);
      setBlueprint(false);
    }
    previousStatus.current = project.status;
  }, [running, completed, project.status, project.updatedAt]);

  useEffect(() => {
    void refresh();
    return () => {
      ++inspection.current;
    };
  }, [refresh, refreshSignal]);

  useEffect(() => {
    if (!hasFrame || !running) return;
    setRevealing(true);
    const timer = window.setTimeout(() => setRevealing(false), 360);
    return () => {
      window.clearTimeout(timer);
      setRevealing(false);
    };
  }, [hasFrame, running]);

  useEffect(() => {
    if (!celebrate || preview.pending) return;
    const timer = window.setTimeout(() => setCelebrate(false), 4000);
    return () => window.clearTimeout(timer);
  }, [celebrate, preview.pending]);

  useEffect(
    () =>
      window.playspell.onAssetsChanged(({ projectId, assets }) => {
        if (projectId !== project.id) return;
        setPayload((p) => ({ ...p, assets }));
        void refresh();
      }),
    [project.id, refresh],
  );
  useEffect(
    () =>
      window.playspell.onAssetPlansChanged(({ projectId, assetPlans }) => {
        if (projectId === project.id) setPayload((p) => ({ ...p, assetPlans }));
      }),
    [project.id],
  );

  function replay() {
    setBlueprint(false);
    setPreview((p) => ({
      ...p,
      url: p.pending || payload.previewUrl || p.url,
      pending: '',
      revision: p.revision + 1,
    }));
  }

  async function regenerate(plan: AssetPlanRecord) {
    setRetryingPlanId(plan.id);
    try {
      await onRegenerate(plan);
    } finally {
      setRetryingPlanId(null);
    }
  }

  async function openFile(relativePath: string) {
    const request = ++fileRequest.current;
    try {
      const file = await window.playspell.readProjectFile(project.id, relativePath);
      if (request === fileRequest.current) setSelectedFile(file);
    } catch {
      if (request === fileRequest.current) onError('无法读取这个文件，请刷新后重试。');
    }
  }

  async function importAssets() {
    setAssetNotice('');
    setImporting(true);
    try {
      const assets = await window.playspell.importProjectAssets(project.id);
      setPayload((current) => ({ ...current, assets }));
    } catch {
      onError('素材导入失败，请检查文件格式和大小后重试。');
    } finally {
      setImporting(false);
    }
  }

  async function evaluateExperience() {
    experienceCancelRequested.current = false;
    setEvaluatingExperience(true);
    try {
      const experienceReport = await window.playspell.evaluateProjectExperience(project.id);
      setPayload((current) => ({ ...current, experienceReport }));
    } catch {
      if (!experienceCancelRequested.current) onError('无法完成体检，请确认游戏能打开后重试。');
    } finally {
      experienceCancelRequested.current = false;
      setEvaluatingExperience(false);
    }
  }

  async function cancelExperience() {
    experienceCancelRequested.current = true;
    try {
      await window.playspell.cancelProjectExperience(project.id);
    } catch {
      experienceCancelRequested.current = false;
      onError('未能停止体检，请再试一次。');
    }
  }

  async function importDroppedImages(files: readonly File[], target?: string) {
    setAssetNotice('');
    if (project.status === 'running') {
      onError('制作期间不可拖入图片。');
      return;
    }
    const images = files.filter(
      (file) => /^image\/(?:png|jpeg|webp)$/iu.test(file.type) || /\.(?:jpe?g|png|webp)$/iu.test(file.name),
    );
    if (images.length === 0) {
      onError('拖拽仅支持 PNG、JPEG 和 WebP 图片。');
      return;
    }
    const ignoredCount = files.length - images.length;
    setImporting(true);
    try {
      const assets = await window.playspell.importDroppedProjectAssets(project.id, images);
      setPayload((current) => ({ ...current, assets }));
      setExperienceReportOpen(false);
      setTab('assets');
      const original = payload.assets.find((a) => a.id === target && a.kind === 'image');
      const added = assets.filter(
        (a) => a.kind === 'image' && !payload.assets.some((old) => old.id === a.id),
      );
      if (original && added.length === 1 && images.length === 1 && onReplaceAsset) {
        onReplaceAsset(original, added[0]);
        setAssetNotice('已导入新图，请在改版框确认替换。');
        return;
      }
      setAssetNotice(
        `新增 ${added.length} 张图片${ignoredCount > 0 ? `，忽略 ${ignoredCount} 个非图片文件` : ''}。`,
      );
    } catch {
      onError('素材导入失败，请检查文件格式和大小后重试。');
    } finally {
      setImporting(false);
    }
  }

  function hasDraggedFiles(event: DragEvent<HTMLElement>): boolean {
    return Array.from(event.dataTransfer.types).includes('Files');
  }

  return (
    <aside
      className="sp-inspector sp-theme"
      data-focus={focused}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && (tab || experienceReportOpen)) {
          event.stopPropagation();
          setTab(null);
          setExperienceReportOpen(false);
        }
      }}
      onDragEnter={(event) => {
        if (!hasDraggedFiles(event) || project.status === 'running') return;
        event.preventDefault();
        dragDepth.current += 1;
        setDragActive(true);
      }}
      onDragOver={(event) => {
        if (!hasDraggedFiles(event) || project.status === 'running') return;
        event.preventDefault();
        event.dataTransfer.dropEffect = 'copy';
      }}
      onDragLeave={(event) => {
        if (!hasDraggedFiles(event)) return;
        dragDepth.current = Math.max(0, dragDepth.current - 1);
        if (dragDepth.current === 0) setDragActive(false);
      }}
      onDrop={(event) => {
        if (!hasDraggedFiles(event)) return;
        event.preventDefault();
        dragDepth.current = 0;
        setDragActive(false);
        const target = (event.target as Element).closest<HTMLElement>('[data-image]')?.dataset.image;
        void importDroppedImages(Array.from(event.dataTransfer.files), target);
      }}
    >
      {dragActive && (
        <div className="sp-drop" role="status">
          <Upload />
          松开以导入图片
        </div>
      )}
      <header className="sp-tools">
        {hasFrame && (
          <button type="button" disabled={repairing} onClick={replay}>
            <RotateCw />
            重玩
          </button>
        )}
        {showExperienceReport && (
          <ExperienceReportTrigger
            report={payload.experienceReport}
            projectStatus={project.status}
            evaluating={evaluatingExperience}
            expanded={experienceReportOpen}
            onToggle={() => {
              setTab(null);
              setExperienceReportOpen(!experienceReportOpen);
            }}
          />
        )}
        <button
          type="button"
          aria-expanded={!!tab}
          onClick={() => {
            setExperienceReportOpen(false);
            setTab(tab ? null : 'assets');
          }}
        >
          <PackageOpen />
          素材与源码
        </button>
        {(hasFrame || focused) && (
          <button
            type="button"
            aria-pressed={focused}
            onClick={() => {
              setLocalFocus(!focused);
              onFocusModeChange?.(!focused);
              if (!focused && !blueprint) frame.current?.focus();
            }}
          >
            {focused ? (
              <>
                <Minimize2 />
                退出专注
              </>
            ) : (
              <>
                <Maximize2 />
                专注试玩
              </>
            )}
          </button>
        )}
      </header>
      <div className="sp-play">
        {hasFrame && (running || celebrate || preview.pending) && (
          <div className="sp-banner" role="status" data-warning={repairing} data-final={completed}>
            <span>
              {repairing
                ? '正在制作修复版，你可以继续玩当前版。'
                : preview.pending
                  ? '修复版已就绪，切换后将重新开始。'
                  : completed
                    ? payload.experienceReport?.verdict === 'pass'
                      ? `品质体检全部通过（${payload.experienceReport.score} 分）`
                      : '本版已完成'
                    : '首版已就绪，点击画面即可抢先试玩！后台仍在体检与打磨（约 1 分钟）'}
            </span>
            {preview.pending && !repairing && (
              <button type="button" onClick={replay}>
                立即切换到修复后的新版
              </button>
            )}
            {running && (
              <button type="button" onClick={() => setBlueprint(!blueprint)}>
                {blueprint ? '回到试玩' : '切回蓝图视图'}
              </button>
            )}
          </div>
        )}
        <div className="sp-screen">
          {hasFrame && (
            <iframe
              ref={frame}
              hidden={showBoard}
              src={`${preview.url}?playspell=${preview.revision}`}
              title={project.name + ' 游戏预览'}
              sandbox="allow-scripts allow-same-origin allow-pointer-lock"
              onLoad={() => {
                if (
                  autoFocusPreview &&
                  !blueprint &&
                  !tab &&
                  !experienceReportOpen &&
                  (completed || preview.revision > 0) &&
                  (document.activeElement === document.body ||
                    document.activeElement?.closest('.sp-tools,.sp-banner'))
                )
                  frame.current?.focus();
              }}
            />
          )}
          {(showBoard || revealing) && (
            <div className="sp-board" data-reveal={revealing && !showBoard}>
              <BlueprintStage
                progress={progress}
                assets={payload.assets}
                previewUrl={payload.previewUrl}
                running={running}
              />
            </div>
          )}
        </div>
      </div>
      <footer className="sp-bottom">
        <button type="button" onClick={() => void onRevealProject()}>
          <FolderOpen />
          打开作品文件夹
        </button>
        {hasFrame && !repairing && (
          <a href={preview.pending || payload.previewUrl || preview.url} target="_blank" rel="noreferrer">
            在浏览器打开
            <ExternalLink />
          </a>
        )}
        <button type="button" disabled={loading} onClick={() => void refresh()}>
          <RefreshCw />
          刷新
        </button>
      </footer>
      {showExperienceReport && experienceReportOpen && (
        <ExperienceReport
          report={payload.experienceReport}
          projectStatus={project.status}
          evaluating={evaluatingExperience}
          disabled={running || !payload.previewUrl}
          onClose={() => setExperienceReportOpen(false)}
          onEvaluate={() => void evaluateExperience()}
          onCancel={() => void cancelExperience()}
          onOpenReport={(path) => {
            setExperienceReportOpen(false);
            setTab('files');
            void openFile(path);
          }}
        />
      )}
      {tab && (
        <section className="sp-resource" aria-label="素材与源码">
          <header>
            <button type="button" aria-pressed={tab === 'assets'} onClick={() => setTab('assets')}>
              <ImageIcon />
              素材
            </button>
            <button type="button" aria-pressed={tab === 'files'} onClick={() => setTab('files')}>
              <Files />
              源码
            </button>
            {tab === 'assets' && (
              <button type="button" disabled={importing || running} onClick={() => void importAssets()}>
                <Upload />
                导入
              </button>
            )}
            <button type="button" aria-label="关闭抽屉" onClick={() => setTab(null)}>
              <X />
            </button>
          </header>
          {tab === 'assets' ? (
            <>
              {assetNotice && <div role="status">{assetNotice}</div>}
              {onReplaceAsset && !running && payload.assets.some((a) => a.kind === 'image') && (
                <small>拖一张新图到原图上，在改版框确认替换。</small>
              )}
              <AssetStudio
                assets={payload.assets}
                assetPlans={payload.assetPlans}
                previewUrl={payload.previewUrl}
                importing={importing}
                importDisabled={running}
                projectStatus={project.status}
                imageGenerationGate={imageGate}
                onImport={importAssets}
                onRegenerate={regenerate}
                retryingPlanId={retryingPlanId}
              />
            </>
          ) : (
            <div className="sp-file-browser">
              <nav className="sp-file-tree" aria-label="项目文件">
                {payload.files.length ? (
                  payload.files.map((node) => (
                    <FileTreeNode
                      key={node.relativePath}
                      node={node}
                      selectedPath={selectedFile?.relativePath}
                      depth={0}
                      onSelect={openFile}
                    />
                  ))
                ) : (
                  <div className="sp-file-empty">项目中暂无文件</div>
                )}
              </nav>
              <section className="sp-code-viewer">
                {selectedFile ? (
                  <>
                    <header>
                      <Code2 size={13} />
                      <span>{selectedFile.relativePath}</span>
                    </header>
                    {selectedFile.binary ? (
                      <div className="sp-code-empty">
                        <File size={20} />
                        二进制文件无法在此预览
                      </div>
                    ) : (
                      <pre>
                        <code>{selectedFile.content}</code>
                      </pre>
                    )}
                    {selectedFile.truncated ? <small>文件较大，当前仅显示安全读取范围。</small> : null}
                  </>
                ) : (
                  <div className="sp-code-empty">
                    <Code2 size={20} />
                    选择文件查看内容
                  </div>
                )}
              </section>
            </div>
          )}
        </section>
      )}
    </aside>
  );
}

function reportTitle(report: GameplayExperienceReport | null, status: ProjectStatus, evaluating: boolean) {
  if (evaluating) return '正在体检';
  if (status === 'failed' && report?.verdict === 'pass') return '试玩通过 · 项目仍需处理';
  return report && status !== 'completed' ? '上次可玩性体检' : '可玩性体检';
}

interface ReportProps {
  report: GameplayExperienceReport | null;
  projectStatus: ProjectStatus;
  evaluating: boolean;
}

export function ExperienceReportTrigger({
  report,
  projectStatus,
  evaluating,
  expanded,
  onToggle,
}: ReportProps & {
  expanded: boolean;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      className="sp-score"
      aria-expanded={expanded}
      aria-controls="experience-report-panel"
      title={reportTitle(report, projectStatus, evaluating)}
      onClick={onToggle}
    >
      {evaluating ? (
        '正在体检'
      ) : !report ? (
        '可玩性体检'
      ) : (
        <>
          {report.verdict === 'pass' ? <CheckCircle2 /> : <AlertTriangle />}
          {projectStatus !== 'completed' && '上次'}体检 {Math.round(report.score)} 分
        </>
      )}
    </button>
  );
}

const checkNames: Record<GameplayExperienceCheck['id'], [string, string]> = {
  load: ['画面正常加载', '游戏启动'],
  'runtime-errors': ['运行零报错', '运行稳定性'],
  'visible-surface': ['画面清晰可见', '画面显示'],
  'input-response': ['按键操作有响应', '按键响应'],
  'continuous-render': ['动画连续流畅', '动画流畅度'],
  restart: ['游戏结束后可重开', '重新开始'],
};

export function ExperienceReport({
  report,
  projectStatus,
  evaluating,
  disabled,
  onClose,
  onEvaluate,
  onCancel,
  onOpenReport,
}: ReportProps & {
  disabled: boolean;
  onClose: () => void;
  onEvaluate: () => void;
  onCancel: () => void;
  onOpenReport: (relativePath: string) => void;
}) {
  return (
    <section
      id="experience-report-panel"
      className="sp-health"
      aria-label="可玩性体检"
      aria-busy={evaluating}
    >
      <header>
        <strong>{reportTitle(report, projectStatus, evaluating)}</strong>
        <button type="button" onClick={onClose}>
          <X />
          收起
        </button>
      </header>
      {evaluating ? (
        <p role="status">正在检查画面、操作和重开功能…</p>
      ) : !report ? (
        <p>暂无体检结果，可在游戏就绪后开始检查。</p>
      ) : (
        <div>
          <b>
            {Math.round(report.score)} 分 · {report.verdict === 'pass' ? '通过' : '需要调整'}
          </b>
          {projectStatus !== 'completed' && <p>这是最近一次保存的结果，当前版本尚未完成交付。</p>}
          {report.checks.map(({ id, status }) => (
            <div className="sp-check" key={id}>
              {status === 'pass' ? (
                <CheckCircle2 />
              ) : status === 'repair' ? (
                <AlertTriangle />
              ) : (
                <CircleDashed />
              )}
              {checkNames[id]?.[status === 'pass' ? 0 : 1] ?? '其他检查'}
              <span>{status === 'pass' ? '通过' : status === 'repair' ? '需调整' : '未检查'}</span>
            </div>
          ))}
          <time>{new Date(report.checkedAt).toLocaleString('zh-CN')}</time>
        </div>
      )}
      <footer>
        {report && !evaluating && (
          <button type="button" onClick={() => onOpenReport(report.reportPath)}>
            <File />
            查看原始报告
          </button>
        )}
        {evaluating ? (
          <button type="button" onClick={onCancel}>
            停止体检
          </button>
        ) : (
          <button type="button" disabled={disabled} onClick={onEvaluate}>
            <RefreshCw />
            {report ? '重新体检' : '立即体检'}
          </button>
        )}
      </footer>
    </section>
  );
}

export function shouldShowExperienceReport(
  evaluating: boolean,
  projectStatus: ProjectStatus,
  report: GameplayExperienceReport | null,
): boolean {
  return evaluating || report !== null || projectStatus === 'completed';
}

function AssetStudio({
  assets,
  assetPlans,
  previewUrl,
  importing,
  importDisabled,
  projectStatus,
  imageGenerationGate,
  onImport,
  onRegenerate,
  retryingPlanId,
}: {
  assets: GameAssetRecord[];
  assetPlans: AssetPlanRecord[];
  previewUrl: string;
  importing: boolean;
  importDisabled: boolean;
  projectStatus: ProjectRecord['status'];
  imageGenerationGate: ProjectInspectorPayload['imageGenerationGate'];
  onImport: () => Promise<void>;
  onRegenerate: (plan: AssetPlanRecord) => Promise<void>;
  retryingPlanId: string | null;
}) {
  const displayPlans = assetPlans.filter((plan) => plan.status !== 'ready' || plan.kind === 'image');
  const groups = {
    image: assets.filter((asset) => asset.kind === 'image'),
    audio: assets.filter((asset) => asset.kind === 'audio'),
    model3d: assets.filter((asset) => asset.kind === 'model3d'),
  };
  const planGroups = {
    image: displayPlans.filter((plan) => plan.kind === 'image'),
    audio: displayPlans.filter((plan) => plan.kind === 'audio'),
    model3d: displayPlans.filter((plan) => plan.kind === 'model3d'),
  };
  const hasGeneratedImage = imageGenerationGate.state === 'trusted-referenced';
  const hasTrustedUnreferencedImage = imageGenerationGate.state === 'trusted-unreferenced';
  const terminal = ['completed', 'failed', 'stopped'].includes(projectStatus);

  if (assets.length === 0 && displayPlans.length === 0) {
    const emptyTitle = hasTrustedUnreferencedImage ? '图片还未用到游戏中' : '这里将展示游戏素材';
    const emptyDescription = terminal
      ? '请检查图像服务设置，或在改版时说明想添加什么素材。'
      : `${BRAND.chineseName} 会把制作好的图片、声音和模型放在这里。`;
    return (
      <div className={`sp-asset-empty requirement-imagegen${terminal ? ' is-error' : ''}`}>
        <ImageIcon size={28} />
        <strong>{emptyTitle}</strong>
        <p>{emptyDescription}</p>
        <button
          className="sp-button"
          type="button"
          disabled={importing || importDisabled}
          onClick={() => void onImport()}
        >
          <Upload size={14} /> {importing ? '正在导入…' : '选择素材'}
        </button>
        <span className="sp-asset-drop-hint">也可以把 PNG、JPEG 或 WebP 直接拖到这里</span>
        {importDisabled ? <small>制作结束后即可导入。</small> : null}
      </div>
    );
  }

  return (
    <div className="sp-asset-studio">
      {!hasGeneratedImage ? (
        <div className={`sp-asset-requirement-notice${terminal ? ' is-error' : ' is-pending'}`} role="status">
          <ImageIcon size={17} />
          <div>
            <strong>{hasTrustedUnreferencedImage ? '已生成图片，等待放入游戏' : '等待生成游戏图片'}</strong>
            <p>导入的参考图可以帮助确定画风，游戏还需要使用专门生成的图片。</p>
          </div>
        </div>
      ) : null}
      <AssetSection
        title="图像"
        icon={<ImageIcon size={13} />}
        assets={groups.image}
        plans={planGroups.image}
        previewUrl={previewUrl}
        projectRunning={projectStatus === 'running'}
        retryingPlanId={retryingPlanId}
        onRegenerate={onRegenerate}
      />
      <AssetSection
        title="音频"
        icon={<Music2 size={13} />}
        assets={groups.audio}
        plans={planGroups.audio}
        previewUrl={previewUrl}
        projectRunning={projectStatus === 'running'}
        retryingPlanId={retryingPlanId}
        onRegenerate={onRegenerate}
      />
      <AssetSection
        title="3D 模型"
        icon={<Box size={13} />}
        assets={groups.model3d}
        plans={planGroups.model3d}
        previewUrl={previewUrl}
        projectRunning={projectStatus === 'running'}
        retryingPlanId={retryingPlanId}
        onRegenerate={onRegenerate}
      />
    </div>
  );
}

function AssetSection({
  title,
  icon,
  assets,
  plans,
  previewUrl,
  projectRunning,
  retryingPlanId,
  onRegenerate,
}: {
  title: string;
  icon: ReactNode;
  assets: GameAssetRecord[];
  plans: AssetPlanRecord[];
  previewUrl: string;
  projectRunning: boolean;
  retryingPlanId: string | null;
  onRegenerate: (plan: AssetPlanRecord) => Promise<void>;
}) {
  if (assets.length === 0 && plans.length === 0) return null;
  const displayItems = assets.flatMap<AssetDisplayItem>((asset) => {
    const slices = atlasDisplaySlices(asset);
    return slices.length > 0
      ? slices.map((slice) => ({ key: `${asset.id}:${slice.index}`, asset, slice }))
      : [{ key: asset.id, asset, slice: null }];
  });
  return (
    <section className="sp-asset-section">
      <header>
        <span>
          {icon}
          {title}
        </span>
        <small>{(displayItems.length + plans.length).toString().padStart(2, '0')}</small>
      </header>
      <div className="sp-asset-grid">
        {displayItems.map(({ key, asset, slice }) => (
          <AssetCard key={key} asset={asset} atlasSlice={slice} previewUrl={previewUrl} />
        ))}
        {plans.map((plan) => (
          <AssetPlanCard
            key={plan.id}
            plan={plan}
            disabled={projectRunning || retryingPlanId !== null}
            retrying={retryingPlanId === plan.id}
            onRegenerate={onRegenerate}
          />
        ))}
      </div>
    </section>
  );
}

function AssetCard({
  asset,
  atlasSlice,
  previewUrl,
}: {
  asset: GameAssetRecord;
  atlasSlice: AtlasDisplaySlice | null;
  previewUrl: string;
}) {
  const sourceUrl = assetPreviewUrl(previewUrl, asset.relativePath);
  const sourceLabel =
    asset.source === 'generated' ? '自动生成' : asset.source === 'procedural' ? '程序生成' : '已导入';
  const targetFps = numericMetadata(asset, 'targetFps') ?? numericMetadata(asset, 'targetFrameRate');
  const sourceFps = numericMetadata(asset, 'sourceAnimationFps');
  const frameCount = numericMetadata(asset, 'frameCount');
  const durationMs = numericMetadata(asset, 'durationMs');
  return (
    <article
      data-image={asset.kind === 'image' ? asset.id : undefined}
      className={`sp-asset-card sp-asset-card-${asset.kind}`}
      title={atlasSlice?.subject ?? asset.prompt ?? asset.relativePath}
    >
      {asset.kind === 'image' ? (
        <div className="sp-asset-card-media">
          {sourceUrl && atlasSlice ? (
            <div
              className="sp-asset-atlas-slice"
              role="img"
              aria-label={`${atlasSlice.subject} 卡牌插画`}
              style={{
                backgroundImage: `url("${sourceUrl}")`,
                backgroundSize: `${atlasSlice.columns * 100}% ${atlasSlice.rows * 100}%`,
                backgroundPosition: `${atlasSlice.columnPercent}% ${atlasSlice.rowPercent}%`,
              }}
            />
          ) : sourceUrl ? (
            <img src={sourceUrl} alt={asset.name} loading="lazy" decoding="async" />
          ) : (
            <ImageIcon size={22} aria-hidden="true" />
          )}
        </div>
      ) : asset.kind === 'audio' ? (
        <div className="sp-asset-audio-preview">
          <Music2 size={18} />
          {sourceUrl ? (
            <audio controls preload="metadata" src={sourceUrl}>
              浏览器不支持音频预览。
            </audio>
          ) : null}
        </div>
      ) : (
        <div className="sp-asset-model-preview" aria-label={`${asset.name} GLB 模型`}>
          <Box size={28} />
          <span>GLB</span>
        </div>
      )}
      <div className="sp-asset-card-meta">
        <strong>{atlasSlice?.subject ?? asset.name}</strong>
        <span>
          {sourceLabel} · {formatBytes(asset.size)}
        </span>
        {atlasSlice ? (
          <span>
            卡面图集 · {atlasSlice.index + 1}/{atlasSlice.total}
          </span>
        ) : null}
        {targetFps !== null || sourceFps !== null || frameCount !== null || durationMs !== null ? (
          <div className="sp-asset-timing-tags" aria-label="动画素材帧率元数据">
            {targetFps !== null ? <span>目标每秒 {targetFps} 帧</span> : null}
            {sourceFps !== null ? <span>原图每秒 {sourceFps} 帧</span> : null}
            {frameCount !== null ? <span>{frameCount} 帧</span> : null}
            {durationMs !== null ? <span>{durationMs} 毫秒</span> : null}
          </div>
        ) : null}
      </div>
    </article>
  );
}

const ASSET_PLAN_STATUS: Record<AssetPlanRecord['status'], { label: string; detail: string }> = {
  planned: { label: '已规划', detail: '等待开始制作' },
  queued: { label: '已排队', detail: '将在本轮制作中重新生成' },
  generating: { label: '生成中', detail: '素材服务正在处理' },
  'waiting-agent': { label: '等待制作', detail: '将在后续制作中加入游戏' },
  generated: { label: '待接入', detail: '素材已做好，还未放入游戏' },
  ready: { label: '已就绪', detail: '素材已生成并接入游戏' },
  failed: { label: '生成失败', detail: '工单已保留，可随时重新生成' },
};

function AssetPlanCard({
  plan,
  disabled,
  retrying,
  onRegenerate,
}: {
  plan: AssetPlanRecord;
  disabled: boolean;
  retrying: boolean;
  onRegenerate: (plan: AssetPlanRecord) => Promise<void>;
}) {
  const status = ASSET_PLAN_STATUS[plan.status];
  const canRegenerate = ['failed', 'waiting-agent', 'generated', 'ready'].includes(plan.status);
  const icon =
    plan.kind === 'image' ? (
      <ImageIcon size={24} />
    ) : plan.kind === 'audio' ? (
      <Music2 size={24} />
    ) : (
      <Box size={24} />
    );
  return (
    <article className={`sp-asset-plan-card is-${plan.status}`} aria-label={`${plan.name}，${status.label}`}>
      <div className="sp-asset-plan-visual" aria-hidden="true">
        <span>{icon}</span>
        <i />
        <i />
        <i />
        <i />
      </div>
      <div className="sp-asset-plan-body">
        <header>
          <span className="sp-asset-plan-status">
            <CircleDashed size={11} /> {status.label}
          </span>
          <small>{plan.required ? '必需' : '可选'}</small>
        </header>
        <strong title={plan.name}>{plan.name}</strong>
        <p>{status.detail}</p>
        {plan.error && <p role="status">这份素材没有做好，请检查服务设置后重试。</p>}
        <footer>
          <span>尝试 {plan.attemptCount} 次</span>

          {canRegenerate ? (
            <button type="button" disabled={disabled} onClick={() => void onRegenerate(plan)}>
              <RotateCw size={12} className={retrying ? 'spin' : ''} />
              {retrying ? '排队中' : plan.kind === 'image' ? '重新绘制' : '重新生成'}
            </button>
          ) : null}
        </footer>
      </div>
    </article>
  );
}

interface AtlasDisplaySlice {
  index: number;
  total: number;
  subject: string;
  columns: number;
  rows: number;
  columnPercent: number;
  rowPercent: number;
}

interface AssetDisplayItem {
  key: string;
  asset: GameAssetRecord;
  slice: AtlasDisplaySlice | null;
}

function atlasDisplaySlices(asset: GameAssetRecord): AtlasDisplaySlice[] {
  if (asset.kind !== 'image' || textMetadata(asset, 'role') !== 'card-art-atlas') return [];
  const columns = numericMetadata(asset, 'columns');
  const rows = numericMetadata(asset, 'rows');
  const subjects =
    textMetadata(asset, 'subjects')
      ?.split(',')
      .map((subject) => subject.trim())
      .filter(Boolean) ?? [];
  if (!columns || !rows || subjects.length < 2 || columns * rows < subjects.length) return [];
  return subjects.map((subject, index) => {
    const column = index % columns;
    const row = Math.floor(index / columns);
    return {
      index,
      total: subjects.length,
      subject,
      columns,
      rows,
      columnPercent: columns === 1 ? 50 : (column / (columns - 1)) * 100,
      rowPercent: rows === 1 ? 50 : (row / (rows - 1)) * 100,
    };
  });
}

function FileTreeNode({
  node,
  selectedPath,
  depth,
  onSelect,
}: {
  node: FileNode;
  selectedPath?: string;
  depth: number;
  onSelect: (relativePath: string) => Promise<void>;
}) {
  const [open, setOpen] = useState(depth === 0);
  const directory = node.type === 'directory';
  return (
    <div>
      <button
        type="button"
        className={`sp-file-node ${node.relativePath === selectedPath ? 'is-active' : ''}`}
        style={{ paddingLeft: `${10 + depth * 14}px` }}
        onClick={() => {
          if (directory) setOpen((value) => !value);
          else void onSelect(node.relativePath);
        }}
      >
        {directory ? (
          <ChevronRight size={12} className={open ? 'is-open' : ''} />
        ) : (
          <span className="sp-file-indent" />
        )}
        {directory ? <Folder size={13} /> : <File size={13} />}
        <span>{node.name}</span>
        {!directory && typeof node.size === 'number' ? <small>{formatBytes(node.size)}</small> : null}
      </button>
      {directory && open
        ? node.children?.map((child) => (
            <FileTreeNode
              key={child.relativePath}
              node={child}
              selectedPath={selectedPath}
              depth={depth + 1}
              onSelect={onSelect}
            />
          ))
        : null}
    </div>
  );
}

function numericMetadata(asset: GameAssetRecord, key: string): number | null {
  const value = asset.metadata?.[key];
  if (typeof value === 'number' && Number.isFinite(value) && value >= 0) return value;
  if (typeof value !== 'string' || !/^\d+(?:\.\d+)?$/u.test(value.trim())) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function textMetadata(asset: GameAssetRecord, key: string): string | null {
  const value = asset.metadata?.[key];
  if (typeof value !== 'string') return null;
  const normalized = value.trim();
  return normalized ? normalized.slice(0, 120) : null;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
