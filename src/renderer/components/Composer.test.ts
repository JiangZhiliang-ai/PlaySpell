import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

import type { AppSettings, ModelOption, ProjectRecord, RuntimeStatus } from '../../shared/contracts';
import { BRAND } from '../../shared/brand';
import { Composer, composerActionMode } from './Composer';
import { DemoModeToggle } from './DemoModeToggle';
import { SettingsModal } from './SettingsModal';

const project = {
  id: 'project-1',
  name: '测试游戏',
  idea: '制作一个游戏',
  root: '/tmp/project-1',
  createdAt: new Date(0).toISOString(),
  updatedAt: new Date(0).toISOString(),
  status: 'running',
  stage: 'code',
  engine: 'web',
  targetFrameRate: 60,
  model: 'gpt-5.6-sol',
  threadId: '01a05d3b-5555-79f0-8551-6f6a0fc27ddf',
  toolsetVersion: 8,
  activeTurnId: 'turn-1',
  lastError: null,
} as ProjectRecord;

const models = [{
  id: 'gpt-5.6-sol',
  model: 'gpt-5.6-sol',
  displayName: 'GPT-5.6-Sol',
  description: '游戏制作模型',
  isDefault: true,
  defaultEffort: 'medium',
  efforts: ['medium', 'high'],
}] satisfies ModelOption[];

const settings = {
  defaultModel: 'gpt-5.6-sol',
  defaultEffort: 'medium',
} as AppSettings;

const signedOut: RuntimeStatus = {
  state: 'ready', binaryPath: null, version: null, codexHome: null,
  account: null, models: [], error: null,
  capabilities: { imageGeneration: false, externalImageGeneration: false, namespaceTools: false, webSearch: false },
};

describe('Composer', () => {
  it('offers demo mode off by default and explains the optional tradeoffs', () => {
    const markup = renderToStaticMarkup(createElement(Composer, {
      project: { ...project, status: 'completed' }, models, settings, imageGenerationAvailable: true,
      onRun: vi.fn(), onStop: vi.fn(),
    }));
    expect(markup).toContain('快速出样');
    expect(markup).toContain('试玩后合并审查');
    expect(markup).toMatch(/<input[^>]+role="switch"/u);
    expect(markup).not.toMatch(/<input[^>]+checked/u);
    const active = renderToStaticMarkup(createElement(DemoModeToggle, {
      checked: true, disabled: true, onChange: vi.fn(),
    }));
    expect(active).toContain('checked=""');
    expect(active).toContain('disabled=""');
  });

  it('uses stop, send, and resume states without an intermediate loading state', () => {
    expect(composerActionMode(true, '', true)).toBe('stop');
    expect(composerActionMode(true, '降低敌人速度', true)).toBe('send');
    expect(composerActionMode(false, '', true)).toBe('resume');
    expect(composerActionMode(false, '', false)).toBe('send');
  });

  it('stays compact and editable while the current game generation is running', () => {
    const markup = renderToStaticMarkup(createElement(Composer, {
      project,
      models,
      settings,
      imageGenerationAvailable: true,
      onRun: vi.fn(),
      onStop: vi.fn(),
    }));

    expect(markup).toContain('参考图与素材');
    expect(markup).not.toContain('THREAD');
    expect(markup).not.toContain(project.threadId);
    expect(markup).toContain('aria-label="暂停当前制作"');
    expect(markup).toContain('正在制作，可先输入下一条要求');
    expect(markup.match(/<textarea[^>]*disabled/gu)).toBeNull();
  });

  it('renders optional approval, dictation and edit suggestion controls without showing the legacy selector twice', () => {
    const markup = renderToStaticMarkup(createElement(Composer, {
      project: { ...project, status: 'completed' }, models, settings, imageGenerationAvailable: true,
      approvalPicker: '旧切换器',
      approvalModePill: { mode: 'run', active: true, onChange: vi.fn() },
      approvalCard: createElement('span', null, '待确认内容'),
      renderVoiceInput: ({ disabled }) => createElement('button', { disabled }, '口述'),
      onRun: vi.fn(), onStop: vi.fn(),
    }));
    expect(markup).toContain('本轮免打扰');
    expect(markup).not.toContain('旧切换器');
    expect(markup.indexOf('待确认内容')).toBeLessThan(markup.indexOf('<textarea'));
    expect(markup).toContain('降低一点前两关的难度');
    expect(markup).toContain('口述');
  });

  it('layers the settings and offers only persistent modes as defaults', () => {
    const markup = renderToStaticMarkup(createElement(SettingsModal, {
      initialSection: 'defaults',
      value: { ...settings, defaultApprovalMode: 'auto', defaultWorkspace: '/tmp', projectLocationMode: 'default',
        showGodotRecommendation: true, theme: 'light' },
      runtime: { models } as Parameters<typeof SettingsModal>[0]['runtime'],
      onClose: vi.fn(), onSaved: vi.fn(), onRuntime: vi.fn(),
    }));
    expect(markup).toContain('账户与运行环境');
    expect(markup).toContain('图像与声音服务');
    expect(markup).toContain('创作与权限偏好');
    expect(markup).toMatch(/aria-expanded="false"[^>]*aria-controls="sp-settings-advanced"/u);
    expect(markup).toContain('始终自动允许');
    expect(markup).toContain('每次询问');
    expect(markup).not.toContain('本轮都允许');
    expect(markup).not.toMatch(/工坊|角色包|荷塘/u);
  });

  it('shows both ways to start from account settings and identifies the running version', () => {
    const markup = renderToStaticMarkup(createElement(SettingsModal, {
      value: settings,
      runtime: signedOut,
      onClose: vi.fn(), onSaved: vi.fn(), onRuntime: vi.fn(),
    }));
    expect(markup).toContain('登录 ChatGPT');
    expect(markup).toContain('使用 API Key');
    expect(markup).toContain('需另配图像服务');
    expect(markup).toContain(`在 ${BRAND.about.title} 中创作`);
    expect(markup).toContain(`${BRAND.productName} v${BRAND.version}`);
  });

  it('opens API setup from the direct shortcut without changing the standard default service', () => {
    const render = (initialSection: 'external' | 'models') => renderToStaticMarkup(createElement(SettingsModal, {
      initialSection, value: settings, runtime: signedOut,
      onClose: vi.fn(), onSaved: vi.fn(), onRuntime: vi.fn(),
    }));
    const external = render('external');
    expect(external).toContain('data-section="models" aria-current="page"');
    expect(external).toContain('type="password"');
    expect(external).toContain('获取模型');
    const standard = render('models');
    expect(standard).not.toContain('type="password"');
    expect(standard).toContain('去登录 ChatGPT');
  });

  it('lets users change an external model and fix missing images while generation is disabled', () => {
    const markup = renderToStaticMarkup(createElement(Composer, {
      project: { ...project, status: 'completed' }, models, settings,
      imageGenerationAvailable: false, disabled: true, onOpenImageSettings: vi.fn(),
      modelAction: { label: 'example-model', open: vi.fn() }, onRun: vi.fn(), onStop: vi.fn(),
    }));
    expect(markup).toContain('example-model · 模型服务');
    expect(markup).toContain('请先配置图像服务');
    expect(markup).not.toContain('aria-label="推理强度"');
    expect(markup).not.toContain('aria-label="模型"');
  });

  it('shows resume after a newly created game is stopped before a thread id exists', () => {
    const markup = renderToStaticMarkup(createElement(Composer, {
      project: { ...project, status: 'stopped', threadId: null, activeTurnId: null },
      models,
      settings,
      imageGenerationAvailable: true,
      onRun: vi.fn(),
      onStop: vi.fn(),
    }));

    expect(markup).toContain('aria-label="继续制作"');
    expect(markup).not.toContain('aria-label="发送制作要求"');
  });
});
