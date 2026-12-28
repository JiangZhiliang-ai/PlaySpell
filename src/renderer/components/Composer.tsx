import { ArrowUp, ChevronRight, ImagePlus, Play, Square } from 'lucide-react';
import React, { useEffect, useMemo, useRef, useState } from 'react';

import type {
  AppSettings,
  ModelOption,
  ProjectRecord,
} from '../../shared/contracts';
import { AssetRequirement } from './AssetRequirement';
import { DemoModeToggle } from './DemoModeToggle';
import { ApprovalModePill, type ApprovalModePillProps } from './ApprovalModePill';
import { effortDisplayLabel } from './ModelPicker';
import './composer.css';

interface ComposerProps {
  focusOnMount?: boolean;
  replacement?: { text: string } | null;
  approvalPicker?: React.ReactNode;
  approvalModePill?: ApprovalModePillProps;
  approvalCard?: React.ReactNode;
  renderVoiceInput?: (props: {
    currentValue: string;
    disabled: boolean;
    targetInputRef: React.RefObject<HTMLTextAreaElement | null>;
    onTranscript: (text: string) => void;
  }) => React.ReactNode;
  project: ProjectRecord;
  models: readonly ModelOption[];
  settings: AppSettings;
  imageGenerationAvailable: boolean;
  modelAction?: { label: string; open: () => void };
  onOpenImageSettings?: () => void;
  disabled?: boolean;
  onRun: (
    prompt: string,
    model: string | null,
    effort: string | null,
    fastDemo: boolean,
  ) => Promise<void>;
  onStop: () => Promise<void>;
}

export type ComposerActionMode = 'send' | 'stop' | 'resume';

interface QueuedRun {
  projectId: string;
  prompt: string;
  model: string | null;
  effort: string | null;
  fastDemo: boolean;
}

export function composerActionMode(
  running: boolean,
  prompt: string,
  resumable: boolean,
): ComposerActionMode {
  if (prompt.trim()) return 'send';
  if (running) return 'stop';
  return resumable ? 'resume' : 'send';
}

export function Composer({
  focusOnMount,
  replacement,
  approvalPicker,
  approvalModePill,
  approvalCard,
  renderVoiceInput,
  project,
  models,
  settings,
  imageGenerationAvailable,
  modelAction,
  onOpenImageSettings,
  disabled = false,
  onRun,
  onStop,
}: ComposerProps) {
  const [prompt, setPrompt] = useState('');
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const [importing, setImporting] = useState(false);
  const [assetMessage, setAssetMessage] = useState('');
  const importLock = useRef(false);
  const [model, setModel] = useState(
    project.model ?? settings.defaultModel ?? models.find((item) => item.isDefault)?.model ?? '',
  );
  const activeModel = useMemo(
    () => models.find((item) => item.model === model) ?? models[0] ?? null,
    [model, models],
  );
  const [effort, setEffort] = useState(settings.defaultEffort);
  const [fastDemo, setFastDemo] = useState(false);
  const [queuedRun, setQueuedRun] = useState<QueuedRun | null>(null);
  const queuedRunRef = useRef(false);
  const running = project.status === 'running';
  const resumable = Boolean(project.threadId) || project.status === 'stopped';
  const actionMode = composerActionMode(running, prompt, resumable);

  useEffect(() => {
    setPrompt('');
    setAssetMessage('');
    setQueuedRun(null);
    queuedRunRef.current = false;
  }, [project.id]);

  useEffect(() => {
    if (focusOnMount) inputRef.current?.focus();
  }, [focusOnMount]);

  useEffect(() => {
    if (!replacement) return;
    setPrompt(current => [current.trimEnd(), replacement.text].filter(Boolean).join('\n'));
    inputRef.current?.focus();
  }, [replacement]);

  useEffect(() => {
    setModel(
      project.model ??
        settings.defaultModel ??
        models.find((item) => item.isDefault)?.model ??
        models[0]?.model ??
        '',
    );
    setEffort(settings.defaultEffort);
  }, [
    project.model,
    settings.defaultEffort,
    settings.defaultModel,
    models,
  ]);

  useEffect(() => {
    if (!activeModel) return;
    if (!activeModel.efforts.includes(effort)) {
      setEffort(activeModel.defaultEffort);
    }
  }, [activeModel, effort]);

  useEffect(() => {
    if (running || disabled || !queuedRun || queuedRunRef.current) return;
    if (queuedRun.projectId !== project.id) {
      setQueuedRun(null);
      return;
    }
    const nextRun = queuedRun;
    queuedRunRef.current = true;
    void onRun(nextRun.prompt, nextRun.model, nextRun.effort, nextRun.fastDemo)
      .then(() => {
        setQueuedRun((current) => (current === nextRun ? null : current));
        setFastDemo(false);
      })
      .catch(() => {
        setPrompt((current) => current || nextRun.prompt);
        setQueuedRun((current) => (current === nextRun ? null : current));
      })
      .finally(() => {
        queuedRunRef.current = false;
      });
  }, [disabled, onRun, project.id, queuedRun, running]);

  async function submit() {
    if (disabled || models.length === 0) return;
    if (running) {
      const nextPrompt = prompt.trim();
      if (!nextPrompt) return;
      setQueuedRun((current) => ({
        projectId: project.id,
        prompt: current?.projectId === project.id
          ? `${current.prompt}\n\n${nextPrompt}`
          : nextPrompt,
        model: activeModel?.model ?? null,
        effort: effort || null,
        fastDemo,
      }));
      setPrompt('');
      return;
    }
    const nextPrompt = prompt.trim()
      || (project.status === 'draft' ? project.idea : '继续完成并验证当前游戏。');
    await onRun(nextPrompt, activeModel?.model ?? null, effort || null, fastDemo);
    setFastDemo(false);
    setPrompt('');
  }

  function insertText(text: string) {
    const trimmed = text.trim();
    if (!trimmed || disabled) return;
    setPrompt(current => current.trim() ? `${current.trimEnd()}\n${trimmed}` : trimmed);
    inputRef.current?.focus();
  }

  async function importAssets(files?: File[]) {
    if (disabled || running || importLock.current) return;
    if (files?.some(file => !/\.(?:png|jpe?g|webp)$/iu.test(file.name))) {
      setAssetMessage('拖入图片支持 PNG、JPEG 和 WebP。其他素材请用文件选择。');
      return;
    }
    importLock.current = true;
    setImporting(true);
    setAssetMessage('');
    try {
      if (files) {
        await window.playspell.importDroppedProjectAssets(project.id, files);
        setAssetMessage('项目素材已更新，可在改版要求中说明怎么使用。');
      } else {
        await window.playspell.importProjectAssets(project.id);
      }
    } catch {
      setAssetMessage('无法导入素材，请检查文件后重试。');
    } finally {
      importLock.current = false;
      setImporting(false);
    }
  }

  return (
    <section
      className={`composer sp-theme sp-composer${running ? ' is-running' : ''}`}
      aria-label={resumable ? '继续制作' : '开始制作'}
    >
      {approvalCard}
      {!running && (resumable || project.status === 'completed') && (
        <div className="sp-composer__suggestions" aria-label="改版建议">
          {['降低一点前两关的难度', '换成更欢快的音效'].map(suggestion => (
            <button className="sp-button" type="button" disabled={disabled} key={suggestion}
              onClick={() => insertText(suggestion)}>{suggestion}</button>
          ))}
        </div>
      )}
      <div
        className="sp-composer__box"
        onDragOver={event => {
          if (event.dataTransfer.types.includes('Files')) {
            event.preventDefault();
            event.dataTransfer.dropEffect = disabled || running || importing ? 'none' : 'copy';
          }
        }}
        onDrop={event => {
          if (!event.dataTransfer.files.length) return;
          event.preventDefault();
          void importAssets(Array.from(event.dataTransfer.files));
        }}
      >
        {running && <p className="sp-composer__state" role="status">
          {queuedRun ? '下一条要求已排队' : '正在制作，可先输入下一条要求'}
        </p>}
        <div className="sp-composer__input">
          <textarea
            ref={inputRef}
            value={prompt}
            rows={2}
            disabled={disabled}
            aria-label="制作与改版要求"
            placeholder={running ? '想到新点子？先写下来，本轮做完就接着改…'
              : resumable ? '说说哪里想改，边玩边调…' : '说说你想做什么游戏…'}
            onChange={event => setPrompt(event.target.value)}
            onKeyDown={event => {
              if ((event.metaKey || event.ctrlKey) && event.key === 'Enter'
                && !disabled && !event.repeat && !event.nativeEvent.isComposing) {
                event.preventDefault();
                void submit();
              }
            }}
          />
          {renderVoiceInput?.({
            currentValue: prompt,
            disabled,
            targetInputRef: inputRef,
            onTranscript: insertText,
          })}
        </div>
        {fastDemo && <p className="sp-composer__state">下次制作采用精简方案，试玩后合并审查。</p>}
        {assetMessage && <p className="sp-composer__state" role="status">{assetMessage}</p>}
        {!imageGenerationAvailable && (onOpenImageSettings ? (
          <button type="button" className="sp-button sp-composer__media" onClick={onOpenImageSettings}>
            请先配置图像服务 <ChevronRight size={13} />
          </button>
        ) : !modelAction && <AssetRequirement variant="chip" imageGenerationAvailable={false} />)}
        <div className="sp-composer__toolbar">
          <button className="sp-button sp-composer__assets" type="button" aria-label="参考图与素材" disabled={disabled || running || importing}
            title={running ? '本轮制作结束后可导入素材' : '也可拖入 PNG、JPEG 或 WebP 图片'} onClick={() => void importAssets()}>
            <ImagePlus size={14} aria-hidden="true" /> {importing ? '导入中' : '素材'}
          </button>
          <DemoModeToggle checked={fastDemo} disabled={disabled} onChange={setFastDemo} />
          {approvalModePill ? <ApprovalModePill {...approvalModePill} /> : approvalPicker}
          <div className="sp-composer__controls">
            {modelAction ? (
              <button className="sp-button sp-composer__service" type="button" disabled={running}
                aria-haspopup="dialog" title={`${modelAction.label} · 模型服务`} onClick={modelAction.open}>
                <span>{modelAction.label}</span><ChevronRight size={14} />
              </button>
            ) : <label title={activeModel?.description ?? '模型'}>
              <select
                aria-label="模型"
                value={activeModel?.model ?? ''}
                disabled={running || disabled || models.length === 0}
                onChange={(event) => setModel(event.target.value)}
              >
                {models.length === 0 ? <option value="">暂无可用模型</option> : null}
                {models.map((item) => (
                  <option value={item.model} key={item.id}>
                    {item.displayName}
                  </option>
                ))}
              </select>
            </label>}
            {!modelAction && activeModel?.efforts.length !== 0 && <label>
              <select
                aria-label="推理强度"
                value={effort}
                disabled={running || disabled || !activeModel}
                onChange={(event) => setEffort(event.target.value)}
              >
                {(activeModel?.efforts ?? [settings.defaultEffort]).map((item) => (
                  <option value={item} key={item}>
                    {effortDisplayLabel(item)}
                  </option>
                ))}
              </select>
            </label>}
            {actionMode === 'stop' ? (
              <button
                className="sp-button composer-action is-stop"
                type="button"
                aria-label="暂停当前制作"
                title="暂停当前制作"
                onClick={() => {
                  if (queuedRun?.projectId === project.id) {
                    setPrompt((current) => current || queuedRun.prompt);
                  }
                  setQueuedRun(null);
                  void onStop();
                }}
              >
                <Square size={11} fill="currentColor" />
              </button>
            ) : actionMode === 'resume' ? (
              <button
                className="sp-button composer-action is-resume"
                type="button"
                aria-label="继续制作"
                title="继续制作"
                disabled={disabled || models.length === 0}
                onClick={() => void submit()}
              >
                <Play size={13} fill="currentColor" />
              </button>
            ) : (
              <button
                className="sp-button composer-action is-send"
                type="button"
                aria-label="发送制作要求"
                title="发送制作要求（⌘/Ctrl + Enter）"
                disabled={disabled || models.length === 0}
                onClick={() => void submit()}
              >
                <ArrowUp size={17} strokeWidth={2.4} />
              </button>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
