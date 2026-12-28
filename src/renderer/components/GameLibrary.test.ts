import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import type {
  AppSettings,
  ModelOption,
  ProjectRecord,
  RuntimeStatus,
} from '../../shared/contracts';
import {
  GameLibrary,
  classifyProjectLibraryCategory,
  countLibraryProjects,
  describeBuildingStage,
  filterAndSortLibraryProjects,
} from './GameLibrary';
import {
  HomeDashboard,
  IDEA_STARTERS,
  extractClipboardAttachments,
} from './HomeDashboard';
import {
  VOICE_WAVEFORM_BAR_COUNT,
  VoiceDictationButton,
  VoiceWaveformBar,
  appendDictatedText,
  describeSpeechError,
  normalizeWaveformBars,
  type VoiceDictationController,
} from './VoiceDictationButton';

function makeProject(overrides: Partial<ProjectRecord>): ProjectRecord {
  return {
    id: 'game-default',
    name: '星际躲陨石',
    pinned: false,
    idea: '左右驾驶飞船躲避陨石并收集能量护盾',
    root: '/tmp/games/star',
    createdAt: '2026-12-20T10:00:00.000Z',
    updatedAt: '2026-12-23T00:50:00.000Z',
    status: 'completed',
    stage: 'complete',
    engine: 'web',
    targetFrameRate: 60,
    model: 'gpt-5.2-codex',
    threadId: null,
    toolsetVersion: 8,
    activeTurnId: null,
    lastError: null,
    icon: null,
    ...overrides,
  };
}

const SAMPLE_PROJECTS: readonly ProjectRecord[] = [
  makeProject({
    id: 'g-playable-1',
    name: '星际躲陨石',
    idea: '左右驾驶飞船躲避陨石并收集护盾',
    pinned: true,
    status: 'completed',
    stage: 'complete',
    engine: 'web',
    createdAt: '2026-12-20T09:00:00.000Z',
    updatedAt: '2026-12-23T00:50:00.000Z',
  }),
  makeProject({
    id: 'g-building-1',
    name: '森林跳木板',
    idea: '一只穿雨衣的青蛙在荷叶间跳跃吃萤火虫',
    status: 'running',
    stage: 'code',
    engine: 'web',
    createdAt: '2026-12-23T00:40:00.000Z',
    updatedAt: '2026-12-23T00:58:00.000Z',
  }),
  makeProject({
    id: 'g-playable-2',
    name: '迷宫守卫战 3D',
    idea: '第三人称探索迷宫遗迹并布置元素机关',
    status: 'completed',
    stage: 'complete',
    engine: 'godot',
    createdAt: '2026-12-22T08:00:00.000Z',
    updatedAt: '2026-12-22T18:00:00.000Z',
  }),
  makeProject({
    id: 'g-failed-1',
    name: '深海潜艇战',
    idea: '驾驶迷你潜艇用声呐探路收集宝藏',
    status: 'failed',
    stage: 'verify',
    lastError: '自动试玩超时',
    createdAt: '2026-12-21T08:00:00.000Z',
    updatedAt: '2026-12-21T10:00:00.000Z',
  }),
];

const SAMPLE_SETTINGS: AppSettings = {
  defaultWorkspace: '/tmp/PlaySpell Games',
  projectLocationMode: 'default',
  showGodotRecommendation: true,
  defaultModel: 'gpt-5.2-codex',
  defaultEffort: 'medium',
  defaultApprovalMode: 'auto',
  theme: 'light',
};

const SAMPLE_MODELS: readonly ModelOption[] = [
  {
    id: 'm1',
    model: 'gpt-5.2-codex',
    displayName: '默认推荐模型',
    description: '均衡速度与创作质量',
    isDefault: true,
    defaultEffort: 'medium',
    efforts: ['low', 'medium', 'high'],
  },
];

const SAMPLE_RUNTIME: RuntimeStatus = {
  state: 'ready',
  binaryPath: '/usr/local/bin/codex',
  version: '0.148.0',
  codexHome: '/tmp/.codex',
  account: {
    type: 'chatgpt',
    email: 'player@example.com',
    planType: 'plus',
  },
  models: [...SAMPLE_MODELS],
  capabilities: {
    namespaceTools: true,
    imageGeneration: true,
    externalImageGeneration: false,
    webSearch: true,
  },
  error: null,
};

describe('GameLibrary filtering, search, sorting, and rendering', () => {
  it('partitions all project statuses cleanly into 可直接玩 / 制作中 / 需处理', () => {
    expect(classifyProjectLibraryCategory('completed')).toBe('playable');
    expect(classifyProjectLibraryCategory('running')).toBe('building');
    expect(classifyProjectLibraryCategory('failed')).toBe('attention');
    expect(classifyProjectLibraryCategory('waiting')).toBe('attention');
    expect(classifyProjectLibraryCategory('stopped')).toBe('attention');
    expect(classifyProjectLibraryCategory('draft')).toBe('attention');

    const counts = countLibraryProjects(SAMPLE_PROJECTS);
    expect(counts).toEqual({
      all: 4,
      playable: 2,
      building: 1,
      attention: 1,
    });
    expect(counts.playable + counts.building + counts.attention).toBe(counts.all);
  });

  it('filters by status and searches across both game name and spoken idea while keeping pinned first', () => {
    const playableOnly = filterAndSortLibraryProjects(SAMPLE_PROJECTS, {
      filter: 'playable',
    });
    expect(playableOnly.map((item) => item.id)).toEqual(['g-playable-1', 'g-playable-2']);

    const byIdeaKeyword = filterAndSortLibraryProjects(SAMPLE_PROJECTS, {
      query: '穿雨衣的青蛙',
    });
    expect(byIdeaKeyword.map((item) => item.name)).toEqual(['森林跳木板']);

    const byEngineTitle = filterAndSortLibraryProjects(SAMPLE_PROJECTS, {
      query: '3d',
    });
    expect(byEngineTitle.map((item) => item.id)).toEqual(['g-playable-2']);

    const sortedByCreated = filterAndSortLibraryProjects(SAMPLE_PROJECTS, {
      sort: 'created',
    });
    // Pinned item remains first, then newest createdAt among unpinned projects.
    expect(sortedByCreated[0]?.id).toBe('g-playable-1');
    expect(sortedByCreated[1]?.id).toBe('g-building-1');
  });

  it('renders multi-card cartridge grid with scores, screenshots, running geometric pulse, and Chinese actions', () => {
    const markup = renderToStaticMarkup(
      createElement(GameLibrary, {
        projects: SAMPLE_PROJECTS,
        theme: 'dark',
        covers: { 'g-playable-1': 'data:image/png;base64,AAAA' },
        scores: { 'g-playable-1': 96, 'g-playable-2': 91 },
        onPlayProject: () => undefined,
        onShareProject: () => undefined,
        onEditProject: () => undefined,
        onCreateNew: () => undefined,
        onTogglePinned: () => undefined,
        onRename: () => undefined,
        onReveal: () => undefined,
        onDelete: () => undefined,
      }),
    );

    expect(markup).toContain('我的作品库');
    expect(markup).toContain('(4)');
    expect(markup).toContain('★ 已置顶');
    expect(markup).toContain('96分 · Web');
    expect(markup).toContain('91分 · Godot');
    expect(markup).toContain('阶段 2/5：制作画面与玩法');
    expect(markup).toContain('立即开玩');
    expect(markup.match(/library-btn-share/gu)).toHaveLength(2);
    expect(markup).toContain('分享试玩');
    expect(markup).toContain('改版');
    expect(markup).toContain('进入查看进度');
    expect(markup).toContain('继续处理');
    expect(markup).toContain('data:image/png;base64,AAAA');
    expect(markup).not.toMatch(/item\/completed|PLAYTEST|REPAIR/u);
  });

  it('renders both brand-new empty state and zero-match filter/search empty state cleanly', () => {
    const emptyMarkup = renderToStaticMarkup(
      createElement(GameLibrary, {
        projects: [],
        theme: 'light',
        onPlayProject: () => undefined,
        onCreateNew: () => undefined,
      }),
    );
    expect(emptyMarkup).toContain('还没有任何游戏作品');
    expect(emptyMarkup).toContain('做个新游戏');

    const noMatchMarkup = renderToStaticMarkup(
      createElement(GameLibrary, {
        projects: SAMPLE_PROJECTS,
        initialFilter: 'playable',
        initialQuery: '不存在的关键词',
        onPlayProject: () => undefined,
        onCreateNew: () => undefined,
      }),
    );
    expect(noMatchMarkup).toContain('没有找到匹配的作品');
    expect(noMatchMarkup).toContain('重置筛选与搜索');
  });

  it('maps underlying pipeline stages into 5-stage plain Chinese labels', () => {
    expect(describeBuildingStage('brief').headline).toContain('阶段 1/5');
    expect(describeBuildingStage('assets').headline).toContain('阶段 2/5');
    expect(describeBuildingStage('verify').headline).toContain('阶段 3/5');
    expect(describeBuildingStage('complete').headline).toContain('阶段 5/5');
  });
});

describe('HomeDashboard & VoiceDictationButton', () => {
  function renderHome(runtime: RuntimeStatus, imageGenerationAvailable: boolean) {
    return renderToStaticMarkup(
      createElement(HomeDashboard, {
        runtime,
        settings: SAMPLE_SETTINGS,
        projects: SAMPLE_PROJECTS,
        models: runtime.models,
        imageGenerationAvailable,
        busy: false,
        focusSignal: 0,
        scores: { 'g-playable-1': 96 },
        onLaunch: async () => undefined,
        onSettingsSaved: () => undefined,
        onOpenProject: () => undefined,
        onOpenLibrary: () => undefined,
        onOpenRail: () => undefined,
        onOpenSettings: () => undefined,
        onToggleTheme: () => undefined,
      }),
    );
  }

  it('offers both ways to connect before login, even if a local model list is cached', () => {
    for (const models of [[], SAMPLE_RUNTIME.models]) {
      const markup = renderHome({ ...SAMPLE_RUNTIME, account: null, models }, false);
      expect(markup).toContain('选择模型服务');
      expect(markup).toContain('>登录 ChatGPT</button>');
      expect(markup).toContain('>使用 API Key</button>');
      expect(markup).not.toMatch(/登录后读取模型|请配置图像生成服务|切换模型与推理强度/u);
    }
  });

  it('opens external model settings directly and flags missing image service separately', () => {
    const runtime = {
      ...SAMPLE_RUNTIME,
      account: { type: 'model-service', email: null, planType: null },
      modelService: { provider: 'custom', baseUrl: 'https://example.com/v1', model: 'example-model' },
      models: [],
    } satisfies RuntimeStatus;
    const markup = renderHome(runtime, false);
    expect(markup).toContain('example-model · 更换模型服务');
    expect(markup).toContain('请配置图像生成服务');
    expect(markup).not.toMatch(/登录 ChatGPT|切换模型与推理强度/u);
  });

  it('renders HomeDashboard with voice dictation entry, reference media button, 3 quick-play cards, and zero legacy jargon', () => {
    const markup = renderHome(SAMPLE_RUNTIME, true);
    expect(markup).toContain('切换模型与推理强度');
    expect(markup).toContain('今天想做什么游戏来玩？');
    expect(markup).toContain('创作引擎已就绪');
    expect(markup).toContain('口述');
    expect(markup).toContain('参考图/素材');
    expect(markup).toContain('开始做游戏');
    expect(markup).toContain('最近在玩');
    expect(markup).toContain('查看全部作品 (4)');
    expect(markup).toContain('96分');
    // Shows top 3 recent cards on home rather than flooding the screen
    expect(markup).toContain('星际躲陨石');
    expect(markup).toContain('森林跳木板');
    expect(markup).toContain('迷宫守卫战 3D');
    expect(markup).not.toContain('深海潜艇战');

    expect(IDEA_STARTERS).toHaveLength(6);
    expect(markup).not.toMatch(/LOOP MODE|YOUR GAMES|橡果|工坊|像素雪山/iu);
  });

  it('extracts pasted clipboard screenshot blobs and reference files for ⌘V paste', () => {
    const screenshotBlob = new File([new Uint8Array([137, 80, 78, 71])], 'image.png', {
      type: 'image/png',
    });
    const namelessWebp = new File([new Uint8Array([82, 73, 70, 70])], '', {
      type: 'image/webp',
    });
    const unsupportedExe = new File([new Uint8Array([0, 1])], 'installer.exe', {
      type: 'application/octet-stream',
    });

    const files = extractClipboardAttachments(
      {
        items: [
          { kind: 'string', type: 'text/plain', getAsFile: () => null },
          { kind: 'file', type: 'image/png', getAsFile: () => screenshotBlob },
          { kind: 'file', type: 'image/webp', getAsFile: () => namelessWebp },
          { kind: 'file', type: 'application/octet-stream', getAsFile: () => unsupportedExe },
        ],
      },
      1_700_000_000_000,
    );

    expect(files).toHaveLength(2);
    expect(files[0]?.name).toBe('image.png');
    expect(files[1]?.name).toBe('粘贴参考图-1700000000000-3.webp');
  });

  it('joins dictated speech naturally, normalizes 12-bar waveforms, and renders live waveform feedback', () => {
    expect(appendDictatedText('', '一只穿雨衣的青蛙')).toBe('一只穿雨衣的青蛙');
    expect(appendDictatedText('一只穿雨衣的青蛙', '在荷叶间跳跃')).toBe(
      '一只穿雨衣的青蛙，在荷叶间跳跃',
    );
    expect(appendDictatedText('吃萤火虫加分，', '踩到枯叶会下沉')).toBe(
      '吃萤火虫加分，踩到枯叶会下沉',
    );
    expect(appendDictatedText('3D', 'platformer')).toBe('3D platformer');

    const bars = normalizeWaveformBars(
      new Uint8Array([20, 80, 140, 210, 255, 190, 120, 60, 30, 10, 0, 0, 0, 0, 0, 0]),
    );
    expect(bars).toHaveLength(VOICE_WAVEFORM_BAR_COUNT);
    expect(Math.max(...bars)).toBeGreaterThan(0.5);
    expect(Math.min(...bars)).toBeGreaterThanOrEqual(0.16);

    expect(describeSpeechError('network').fallbackToSystemDictation).toBe(true);
    expect(describeSpeechError('not-allowed').fallbackToSystemDictation).toBe(false);

    const activeController: VoiceDictationController = {
      listening: true,
      systemDictationFallback: false,
      interimText: '正在说：青蛙在荷叶上跳…',
      notice: '',
      bars,
      toggle: () => undefined,
      stop: () => undefined,
      clearNotice: () => undefined,
    };

    const buttonMarkup = renderToStaticMarkup(
      createElement(VoiceDictationButton, { controller: activeController }),
    );
    const barMarkup = renderToStaticMarkup(
      createElement(VoiceWaveformBar, { controller: activeController }),
    );

    expect(buttonMarkup).toContain('aria-pressed="true"');
    expect(buttonMarkup).toContain('听写中');
    expect(barMarkup).toContain('正在说：青蛙在荷叶上跳…');
    expect(barMarkup.match(/class="sp-voice-bar"/gu)).toHaveLength(12);
  });
});
