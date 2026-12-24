import { describe, expect, it } from 'vitest';
import type { AgentEvent } from '../shared/contracts';
import { translateAction, translateProgress } from './progressTranslator';

function event(method: string, kind: AgentEvent['kind'] = 'lifecycle', message = '', title = ''): AgentEvent {
  return {
    id: method,
    projectId: 'p',
    method,
    kind,
    message,
    title,
    stage: 'brief',
    timestamp: '2026-12-22T00:00:00Z',
  };
}
const run = [
  event('harness/user-request', 'user'),
  event('harness/run/started'),
  event('harness/planner/started'),
];
const make = [...run, event('harness/planner/design-card-confirmed'), event('harness/implementer/started')];
const review = [...make, event('harness/preview/ready'), event('harness/reviewer/started')];
const inspect = (events: AgentEvent[]) => translateProgress({ status: 'running', events });

describe('制作进度', () => {
  it('只在 Godot 回退网页时改写引擎选择文案，后续规划照常显示', () => {
    const fallback = {
      status: 'running',
      engine: 'web',
      engineFallbackReason: 'Godot 还没准备好，这款游戏会用网页版制作',
    } as const;
    const chosen = event('engine-advisor/selected', 'assistant');
    expect(translateProgress({ ...fallback, events: [chosen] }).action).toBe('已改用网页版制作');
    expect(translateProgress({ ...fallback, events: [chosen, ...run] }).action).toBe(
      '正在构思核心玩法规则、操作手感和过关目标…',
    );
    expect(translateAction(chosen, 1, { engine: 'web' })).toBe('已为你选定最适合这款玩法的轻快网页游戏引擎');
    expect(translateAction(chosen, 1, { engine: 'godot' })).toBe('已为你选定适合立体场景的游戏引擎');
  });

  it('不把打包或单次试玩异常当成返修', () => {
    expect(inspect(run).phase).toBe('plan');
    expect(inspect([...make, { ...event('harness/preflight/build'), stage: 'verify' }]).phase).toBe('make');
    const result = inspect([...review, event('playtest/experience/repair', 'error')]);
    expect(result.phase).toBe('test');
    expect(result.steps.map((s) => s.key)).toEqual(['plan', 'make', 'test', 'done']);
  });
  it('正常交付后汇总得分，图标事件不回退进度', () => {
    const result = translateProgress({
      status: 'completed',
      events: [
        ...review,
        event('playtest/experience/pass', 'assistant', '体验评分 96/100。'),
        event('harness/run/delivery-verified'),
        event('project/icon-generated'),
      ],
    });
    expect(result.phase).toBe('done');
    expect(result.steps.every((s) => s.done)).toBe(true);
    expect(result.steps).toHaveLength(4);
    expect(result.score).toBe(96);
    expect(result.steps[1].estimate).toBe('约 4.5～6.5 分钟');
  });
  it('快速出样，待确认和抢先就绪均有独立文案', () => {
    const fast = inspect([event('harness/run/started', 'lifecycle', '', '演示快速模式 · 开始规划')]);
    expect(fast.steps.map((s) => s.estimate)).toEqual(['约 45 秒', '约 3～4.5 分钟', '约 40～60 秒', '']);
    expect(translateProgress({ status: 'running', events: run, designPending: true }).action).toContain(
      '请确认',
    );
    const preview = translateProgress({ status: 'running', events: make, provisionalBuild: true });
    expect(preview.phase).toBe('test');
    expect(preview.action).toContain('开玩');
  });
  it.each([1, 2, 3])('按真实轮次聚合 %i 次返修，下一版从规划开始', (n) => {
    const events = [...review, event('harness/reviewer/repair'), event('harness/host-delivery/repair')];
    for (let i = 1; i <= n; i++)
      events.push(event('harness/repair/attempt-started', 'lifecycle', '', `Implementer · repair ${i}/3`));
    const result = inspect(events);
    expect(result.phase).toBe('repair');
    expect(result.steps).toHaveLength(5);
    expect(result.attempts).toBe(n);
    expect(result.previewReady).toBe(false);
    expect(inspect([...events, event('harness/preview/ready')]).previewReady).toBe(true);
    const revision = inspect([...events, event('harness/run/delivery-verified'), ...run]);
    expect(revision.attempts).toBe(0);
    expect(revision.phase).toBe('plan');
    expect(revision.steps[1].estimate).toBe('约 2～2.5 分钟');
  });
  it('失败或等待提示可操作原因，隐藏内部内容', () => {
    const blocked = translateProgress({ events: review, status: 'waiting', lastError: 'HTTP 429 private' });
    expect(blocked.serviceIssue).toBe(true);
    expect(blocked.action).not.toContain('private');
    const failed = translateProgress({
      events: [...review, event('harness/run/failed', 'error', 'stack')],
      status: 'failed',
    });
    expect(failed.failed).toBe(true);
    expect(failed.action).toContain('重试');
    expect(failed.steps.some((s) => s.active)).toBe(false);
  });
  it('仅根据完成证据聚合里程碑，忽略无关输出', () => {
    const result = inspect([
      ...make,
      event('item/completed', 'file', 'package.json'),
      event('assets/image-generated'),
      event('item/completed', 'file', 'src/main.ts'),
      event('item/completed', 'file', 'src/main.ts'),
      event('item/completed', 'assistant', 'repair item/completed'),
    ]);
    expect(result.moduleCount).toBe(1);
    expect(result.milestones.map((s) => s.done)).toEqual([true, true, true, false]);
    expect(result.action).toContain('计分');
  });
  it.each([
    ['engine-advisor/selected', 'lifecycle', '', '网页游戏'],
    ['item/started', 'tool', 'imageGeneration', '绘制'],
    ['item/started', 'tool', 'playspell_image_generate', '绘制'],
    ['assets/image-api-generated', 'file', '', '入库'],
    ['item/started', 'tool', 'playspell_audio_generate', '音效'],
    ['item/started', 'tool', 'playspell_audio_synthesize', '音效'],
    ['item/started', 'tool', 'playspell_model3d_generate', '立体'],
    ['item/started', 'file', 'project.godot', '框架'],
    ['item/started', 'file', 'vite.config.ts', '框架'],
    ['item/started', 'file', 'scene.tscn', '计分'],
    ['item/started', 'file', '.playspell/playtest.json', '路线'],
    ['item/started', 'tool', 'godot --export', '打包'],
    ['harness/host-delivery/repair', 'error', 'restart', '重开'],
    ['playtest/experience/started', 'lifecycle', '', '试玩'],
  ] as const)('翻译 %s / %s / %s', (method, kind, message, expected) => {
    expect(translateAction(event(method, kind, message))).toContain(expected);
  });
});

it('项目创建和首次指令同属首版，参考文件导入不能推进制作阶段', () => {
  const result = inspect([
    event('project/created', 'user'),
    event('engine-advisor/selected', 'assistant'),
    event('assets/imported', 'file'),
    event('references/imported', 'file'),
    ...run,
  ]);
  expect(result.mode).toBe('standard');
  expect(result.phase).toBe('plan');
  expect(result.runs).toHaveLength(1);
  expect(result.action).toContain('构思');
});
