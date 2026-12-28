import { useEffect, useState } from 'react';
import { duration } from './progressTranslator';

import type { AgentEventKind, PipelineStage, ProjectStatus, RuntimeStatus } from '../shared/contracts';

export const PROJECT_STATUS_LABELS: Record<ProjectStatus, string> = {
  draft: '待启动',
  running: '制作中',
  waiting: '待继续',
  completed: '已完成',
  failed: '需处理',
  stopped: '已停止',
};

export const EVENT_KIND_LABELS: Record<AgentEventKind, string> = {
  user: '用户',
  lifecycle: '状态',
  assistant: 'Agent',
  thought: '思考',
  tool: '工具',
  file: '文件',
  plan: '计划',
  approval: '审批',
  error: '异常',
};

export function runtimeLabel(runtime: RuntimeStatus): string {
  if (runtime.state === 'ready') {
    return runtime.account ? `${runtime.modelService?.model ?? runtime.account.email ?? 'ChatGPT'} · 已就绪` : '登录 ChatGPT 或使用 API Key';
  }
  if (runtime.state === 'starting') return '创作引擎正在启动';
  if (runtime.state === 'error') return runtime.error ?? '创作引擎启动失败';
  return '创作引擎尚未启动';
}

export function stageProgress(stage: PipelineStage): number {
  const order: PipelineStage[] = [
    'brief',
    'scaffold',
    'gdd',
    'assets',
    'world',
    'code',
    'verify',
    'complete',
  ];
  return Math.max(0, order.indexOf(stage));
}

export function formatRelative(value: string): string {
  const time = Date.parse(value);
  if (!Number.isFinite(time)) return '—';
  const delta = Math.max(0, Date.now() - time);
  if (delta < 60_000) return '刚刚';
  if (delta < 3_600_000) return `${Math.floor(delta / 60_000)} 分钟前`;
  if (delta < 86_400_000) return `${Math.floor(delta / 3_600_000)} 小时前`;
  return `${Math.floor(delta / 86_400_000)} 天前`;
}

export function toMessage(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  return message.replace(/^Error invoking remote method '[^']+':\s*(?:Error:\s*)?/, '');
}

export function assetPreviewUrl(previewUrl: string, relativePath: string): string {
  if (!previewUrl || !relativePath || relativePath.split('/').includes('..')) return '';
  const path = relativePath
    .replace(/^public\//, '')
    .split('/')
    .map(encodeURIComponent)
    .join('/');
  return `${previewUrl.replace(/\/$/, '')}/${path}`;
}

export function Elapsed({ start, end, running }: { start?: string; end?: string; running: boolean }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!running || end || !start) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [start, end, running]);
  const elapsed = (end ? Date.parse(end) : now) - Date.parse(start ?? '');
  return (running || end) && Number.isFinite(elapsed) ? '用时 ' + duration(elapsed) : null;
}
