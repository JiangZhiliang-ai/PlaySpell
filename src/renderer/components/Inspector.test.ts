import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

import type { GameplayExperienceReport } from '../../shared/contracts';
import {
  emptyPreview,
  nextPreview,
  ExperienceReport,
  ExperienceReportTrigger,
  shouldShowExperienceReport,
} from './Inspector';

const report: GameplayExperienceReport = {
  version: 1,
  verdict: 'pass',
  score: 100,
  checkedAt: '2026-09-02T01:00:00.000Z',
  durationMs: 145,
  reportPath: 'artifacts/playtest/latest/report.json',
  summary: '自动试玩通过。',
  checks: [
    {
      id: 'load',
      label: '加载与启动',
      status: 'pass',
      message: '本地预览已完成加载。',
      durationMs: 145,
    },
  ],
};

describe('ExperienceReport', () => {
  it('keeps the collapsed score summary in the preview toolbar', () => {
    const markup = renderToStaticMarkup(
      createElement(ExperienceReportTrigger, {
        report,
        projectStatus: 'completed',
        evaluating: false,
        expanded: false,
        onToggle: vi.fn(),
      }),
    );

    expect(markup).toContain('sp-score');
    expect(markup).toContain('aria-expanded="false"');
    expect(markup).toContain('100');
    expect(markup).not.toMatch(/PASS|REPAIR|PLAYTEST/);
    expect(markup).not.toContain('画面正常加载');
    expect(markup).not.toContain('artifacts/playtest/latest/report.json');
  });

  it('renders the complete report in an independently scrollable drawer', () => {
    const markup = renderToStaticMarkup(
      createElement(ExperienceReport, {
        report,
        projectStatus: 'completed',
        evaluating: false,
        disabled: false,
        onClose: vi.fn(),
        onEvaluate: vi.fn(),
        onCancel: vi.fn(),
        onOpenReport: vi.fn(),
      }),
    );

    expect(markup).toContain('sp-health');
    expect(markup).toContain('重新体检');
    expect(markup).toContain('画面正常加载');
    expect(markup).toContain('查看原始报告');
    expect(markup).toContain('收起');
  });

  it('keeps existing reports available for stopped and running projects', () => {
    expect(shouldShowExperienceReport(false, 'stopped', report)).toBe(true);
    expect(shouldShowExperienceReport(false, 'running', report)).toBe(true);
    expect(shouldShowExperienceReport(false, 'stopped', null)).toBe(false);
    expect(shouldShowExperienceReport(false, 'completed', null)).toBe(true);
  });

  it('distinguishes a passed playtest from a failed overall delivery', () => {
    const markup = renderToStaticMarkup(
      createElement(ExperienceReport, {
        report,
        projectStatus: 'failed',
        evaluating: false,
        disabled: false,
        onClose: vi.fn(),
        onEvaluate: vi.fn(),
        onCancel: vi.fn(),
        onOpenReport: vi.fn(),
      }),
    );

    expect(markup).toContain('试玩通过 · 项目仍需处理');
    expect(markup).not.toMatch(/PASS|REPAIR|PLAYTEST/);
  });
});

describe('抢先试玩', () => {
  const payload = { previewUrl: 'http://127.0.0.1:8080/', provisionalBuild: true };
  const first = nextPreview(emptyPreview, payload, 'running', false);
  const repair = nextPreview(
    first,
    { previewUrl: 'http://127.0.0.1:9000/', provisionalBuild: false },
    'running',
    true,
  );
  it('不提前展示源码预览，审查与正式交付保留原 iframe 地址及版本', () => {
    expect(nextPreview(emptyPreview, { ...payload, provisionalBuild: false }, 'running', false).url).toBe('');
    expect(first.url).toBe(payload.previewUrl);
    expect(nextPreview(first, payload, 'running', true)).toBe(first);
    expect(nextPreview(first, { ...payload, provisionalBuild: false }, 'completed', false)).toBe(first);
  });
  it('返修时保留原画面，焦点仍在游戏就等玩家主动切换', () => {
    expect(repair).toEqual({ ...first, repairing: true });
    const pending = nextPreview(repair, payload, 'running', true, 'repair1');
    expect(pending.url).toBe(first.url);
    expect(pending.revision).toBe(first.revision);
    expect(pending.pending).toBe(payload.previewUrl);
    expect(nextPreview(pending, payload, 'completed', false, 'repair1').pending).toBe(payload.previewUrl);
  });
  it('未聚焦时即使地址不变也只切换一次', () => {
    const next = nextPreview(repair, payload, 'running', false, 'repair1');
    expect(next.revision).toBe(first.revision + 1);
    expect(nextPreview(next, payload, 'completed', false, 'repair1')).toBe(next);
  });
  it('不在体检面板中展示原始状态、报告或检查消息', () => {
    const html = renderToStaticMarkup(
      createElement(ExperienceReport, {
        report: {
          ...report,
          verdict: 'repair',
          summary: 'REPAIR',
          checks: [{ ...report.checks[0], status: 'repair', message: 'LAST PLAYTEST / PASS' }],
        },
        projectStatus: 'running',
        evaluating: false,
        disabled: true,
        onClose: vi.fn(),
        onEvaluate: vi.fn(),
        onCancel: vi.fn(),
        onOpenReport: vi.fn(),
      }),
    );
    expect(html).toContain('上次可玩性体检');
    expect(html).toContain('需要调整');
    expect(html).not.toMatch(/PASS|REPAIR|PLAYTEST/);
  });
});

it('仅更换服务地址不代表新版本，不能打断玩家', () => {
  const first = nextPreview(
    emptyPreview,
    { previewUrl: 'http://127.0.0.1:4000/', provisionalBuild: true },
    'running',
    false,
  );
  expect(nextPreview(first, { previewUrl: 'http://127.0.0.1:4001/' }, 'completed', false)).toBe(first);
});

it('六项体检根据检查编号显示中文结果，未检查项不报通过', () => {
  const ids = [
    'load',
    'runtime-errors',
    'visible-surface',
    'input-response',
    'continuous-render',
    'restart',
  ] as const;
  const html = renderToStaticMarkup(
    createElement(ExperienceReport, {
      report: {
        ...report,
        checks: ids.map<GameplayExperienceReport['checks'][number]>((id) => ({
          id,
          status: id === 'restart' ? 'skipped' : 'pass',
          label: 'RAW',
          message: 'RAW',
        })),
      },
      projectStatus: 'completed',
      evaluating: false,
      disabled: false,
      onClose: vi.fn(),
      onEvaluate: vi.fn(),
      onCancel: vi.fn(),
      onOpenReport: vi.fn(),
    }),
  );
  for (const label of [
    '画面正常加载',
    '运行零报错',
    '画面清晰可见',
    '按键操作有响应',
    '动画连续流畅',
    '重新开始',
    '未检查',
  ]) {
    expect(html).toContain(label);
  }
  expect(html).not.toMatch(/RAW|游戏结束后可重开|SKIPPED/);
});
