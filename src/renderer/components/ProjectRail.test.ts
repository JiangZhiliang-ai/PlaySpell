import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import { BRAND_MARK_URL } from '../../shared/brandMark.js';
import { BRAND } from '../../shared/brand.js';
import type { ProjectRecord, RuntimeStatus } from '../../shared/contracts';
import { initialColor, ProjectIconImage, projectInitial } from './ProjectIcon';
import {
  ProjectRail,
  formatRailRelativeTime,
  projectContextMenuPosition,
} from './ProjectRail';

function sampleProject(overrides: Partial<ProjectRecord> = {}): ProjectRecord {
  return {
    id: 'proj-1',
    name: '星际躲陨石',
    pinned: false,
    idea: '左右驾驶飞船躲避陨石',
    root: '/tmp/star-dodge',
    createdAt: '2026-12-22T12:00:00.000Z',
    updatedAt: '2026-12-23T00:55:00.000Z',
    status: 'completed',
    stage: 'complete',
    engine: 'web',
    targetFrameRate: 60,
    model: null,
    threadId: null,
    toolsetVersion: 8,
    activeTurnId: null,
    lastError: null,
    icon: null,
    ...overrides,
  };
}

const readyRuntime: RuntimeStatus = {
  state: 'ready',
  binaryPath: '/usr/local/bin/codex',
  version: '0.148.0',
  codexHome: '/tmp/.codex',
  account: {
    type: 'chatgpt',
    email: 'creator@example.com',
    planType: 'pro',
  },
  models: [],
  capabilities: {
    namespaceTools: true,
    imageGeneration: true,
    externalImageGeneration: false,
    webSearch: true,
  },
  error: null,
};

describe('ProjectRail & ProjectIcon', () => {
  it('keeps the context menu coordinates inside the visible window', () => {
    expect(projectContextMenuPosition(1_000, 700, 1_024, 720)).toEqual({ x: 802, y: 566 });
    expect(projectContextMenuPosition(-20, -10, 1_024, 720)).toEqual({ x: 8, y: 8 });
  });

  it('replaces legacy N monogram with BrandMark SVG and exposes 开始创作 + 我的作品库 navigation', () => {
    const projects = [
      sampleProject({ id: 'p1', name: '星际躲陨石', pinned: true }),
      sampleProject({ id: 'p2', name: '森林跳木板', status: 'running', stage: 'code' }),
    ];

    const markup = renderToStaticMarkup(createElement(ProjectRail, {
      projects,
      activeSection: 'library',
      runtime: readyRuntime,
      open: false,
      collapsed: false,
      variant: 'dashboard',
      onOpen: () => undefined,
      onClose: () => undefined,
      onToggleCollapse: () => undefined,
      onHome: () => undefined,
      onLibrary: () => undefined,
      onSelect: () => undefined,
      onCreate: () => undefined,
      onRename: () => undefined,
      onTogglePinned: () => undefined,
      onDelete: () => undefined,
      onSettings: () => undefined,
    }));

    expect(markup).toContain(`src="${BRAND_MARK_URL}"`);
    expect(markup).toContain(BRAND.chineseName);
    expect(markup).toContain(BRAND.productName);
    expect(markup).not.toContain('brand-monogram');
    expect(markup).not.toContain('MY GAMES');
    expect(markup).not.toContain('RUNTIME STATUS');

    expect(markup).toContain('开始创作');
    expect(markup).toContain('我的作品库');
    expect(markup).toContain('最近作品');
    expect(markup).toContain('创作引擎已就绪');
    expect(markup).toContain('星际躲陨石');
    expect(markup).toContain('可直接玩');
    expect(markup).toContain('制作中');
  });

  it('renders the collapsed dashboard rail with BrandMark and compact library shortcut', () => {
    const markup = renderToStaticMarkup(createElement(ProjectRail, {
      projects: [sampleProject({ id: 'p-empty-name', name: '   ' })],
      runtime: { ...readyRuntime, account: null },
      open: false,
      collapsed: true,
      variant: 'dashboard',
      onOpen: () => undefined,
      onClose: () => undefined,
      onToggleCollapse: () => undefined,
      onHome: () => undefined,
      onLibrary: () => undefined,
      onSelect: () => undefined,
      onCreate: () => undefined,
      onRename: () => undefined,
      onTogglePinned: () => undefined,
      onDelete: () => undefined,
      onSettings: () => undefined,
    }));

    expect(markup).toContain('mode-dashboard is-collapsed');
    expect(markup).toContain('选择模型服务');
    expect(markup).toContain('ChatGPT 或 API Key');
    expect(markup).not.toContain('runtime-dot state-ready');
    expect(markup).toContain('aria-label="展开首页侧栏"');
    expect(markup).not.toContain('class="rail-collapse"');
    expect(markup).toContain(`src="${BRAND_MARK_URL}"`);
    expect(markup).toContain('aria-label="我的作品库"');
    expect(markup).not.toContain('>N<');
  });

  it('keeps an expand control when the workbench rail is collapsed', () => {
    const markup = renderToStaticMarkup(createElement(ProjectRail, {
      projects: [],
      runtime: readyRuntime,
      open: false,
      collapsed: false,
      variant: 'workbench',
      onOpen: () => undefined,
      onClose: () => undefined,
      onToggleCollapse: () => undefined,
      onHome: () => undefined,
      onSelect: () => undefined,
      onCreate: () => undefined,
      onRename: () => undefined,
      onTogglePinned: () => undefined,
      onDelete: () => undefined,
      onSettings: () => undefined,
    }));

    expect(markup).toContain('class="brand compact-brand-toggle"');
    expect(markup).toContain(`src="${BRAND_MARK_URL}"`);
    expect(markup).toContain('aria-label="打开项目列表"');
  });

  it('computes non-N fallback initials in ProjectIcon and formats Chinese relative timestamps', () => {
    expect(initialColor('森林跳木板')).toBe(initialColor(' 森林跳木板 '));
    expect(initialColor('森林跳木板')).not.toBe(initialColor('森林冒险'));
    expect(projectInitial('森林跳木板')).toBe('森');
    expect(projectInitial('  arcade drift')).toBe('A');
    expect(projectInitial('   ')).toBe(Array.from(BRAND.chineseName)[0]);
    expect(projectInitial('   ')).not.toBe('N');

    const iconMarkup = renderToStaticMarkup(
      createElement(ProjectIconImage, {
        project: sampleProject({ name: '   ', icon: null }),
      }),
    );
    expect(iconMarkup).toContain('project-icon-fallback');
    expect(iconMarkup).not.toContain('>N<');

    const baseNow = Date.parse('2026-12-23T12:00:00.000Z');
    expect(formatRailRelativeTime('2026-12-23T11:59:40.000Z', baseNow)).toBe('刚刚');
    expect(formatRailRelativeTime('2026-12-23T11:45:00.000Z', baseNow)).toBe('15分钟前');
    expect(formatRailRelativeTime('2026-12-22T11:00:00.000Z', baseNow)).toBe('昨天');
  });
});
