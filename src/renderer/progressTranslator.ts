import type { AgentEvent, GameEngine, PipelineStage, ProjectStatus } from '../shared/contracts';

export const phases = ['plan', 'make', 'test', 'repair', 'done'] as const;
export type Phase = (typeof phases)[number];
export const phaseNames = {
  plan: '规划玩法方案',
  make: '制作画面与玩法',
  test: '自动试玩体检',
  repair: '修复与复检',
  done: '完成交付',
};
const budgets = {
  standard: ['约 1～1.5 分钟', '约 4.5～6.5 分钟', '约 1～1.5 分钟'],
  fast: ['约 45 秒', '约 3～4.5 分钟', '约 40～60 秒'],
  revision: ['约 1 分钟', '约 2～2.5 分钟', '约 1～1.5 分钟'],
};
const defaults = {
  plan: '正在理解你的想法…',
  make: '正在搭建游戏基础框架与画面窗口…',
  test: '正在试玩按键、动画和重新开始功能…',
  repair: '正在微调体验并重新检查…',
  done: '本版已完成',
};
const milestones = ['搭建游戏框架', '制作美术或音效', '编写玩法和关卡', '打包可玩版本'];
const ready = '首版已做好！右侧现在就能直接开玩，后台继续做品质体检';
const planning = '正在构思核心玩法规则、操作手感和过关目标…';
const packing = '正在打包可运行版本，马上就能让你抢先试玩…';
const repairSignals = new Set([
  'harness/reviewer/repair',
  'harness/host-delivery/repair',
  'harness/repair/attempt-started',
]);

export function translateAction(
  event: AgentEvent,
  attempt = 1,
  { engine, engineFallbackReason }: Pick<ProgressInput, 'engine' | 'engineFallbackReason'> = {},
): string | undefined {
  const { method = '', kind, title, message } = event;
  switch (method) {
    case 'engine-advisor/selected':
      if (engine === 'web' && engineFallbackReason) return '已改用网页版制作';
      return engine === 'godot' || (!engine && /godot/i.test(title))
        ? '已为你选定适合立体场景的游戏引擎'
        : '已为你选定最适合这款玩法的轻快网页游戏引擎';
    case 'harness/planner/started':
      return planning;
    case 'harness/planner/completed':
      return '玩法方案已经拟好，正在整理制作细节…';
    case 'harness/planner/design-card-confirmed':
      return '已采用设计方案，准备开做…';
    case 'harness/implementer/started':
      return defaults.make;
    case 'assets/image-generated':
    case 'assets/image-api-generated':
      return '新画好的游戏美术已入库，正在摆进画面里…';
    case 'assets/audio-api-generated':
      return '声音素材已就绪，正在配合游戏节奏…';
    case 'harness/implementer/completed':
      return '正在准备试玩检查…';
    case 'harness/preview/ready':
      return ready;
    case 'harness/reviewer/started':
    case 'playtest/experience/started':
      return defaults.test;
    case 'playtest/experience/pass':
      return '自动试玩通过，正在核对交付内容…';
    case 'playtest/experience/repair':
      return '发现需要再看看的地方，正在核对试玩结果…';
    case 'harness/host-delivery/repair':
    case 'harness/reviewer/repair': {
      const issue = /restart|重开|重新开始/i.test(message)
        ? '重开游戏时遇到了问题'
        : /input-response|按键/i.test(message)
          ? '按键响应还不够灵敏'
          : '试玩发现一处小问题';
      return issue + '，正在自动调整…';
    }
    case 'harness/repair/attempt-started':
      return `正在进行第 ${attempt} 次针对性修复并重新打包验证…`;
    case 'harness/repair/attempt-completed':
      return '已完成微调，正在重新试玩…';
    case 'harness/run/delivery-verified':
      return '检查已通过，正在收尾…';
  }
  if (method.startsWith('harness/preflight/')) return packing;
  if (kind === 'thought' && /规划|planner/i.test(title)) return planning;
  if (kind === 'file') {
    if (/\.playspell\/playtest\.json/i.test(message)) return '正在登记按键操作说明与自动试玩检查路线…';
    if (/package\.json|vite\.config|project\.godot/i.test(message)) return defaults.make;
    if (/src\/|\.(gd|tscn)\b/i.test(message)) return '正在编写角色控制、碰撞判定与胜负计分规则…';
  }
  if (kind === 'tool') {
    const text = title + ' ' + message;
    if (/生成图片|imageGeneration|playspell_image_generate/i.test(text))
      return '正在为你的游戏绘制专属角色与场景美术…';
    if (/playspell_audio_(generate|synthesize)/i.test(text)) return '正在为互动调配音效与背景音乐…';
    if (/playspell_model3d_generate/i.test(text)) return '正在塑造立体角色与场景模型…';
    if (/vite build|npm run build|\btsc\b|godot.*--export/i.test(message)) return packing;
  }
}

// project/created also carries kind=user. Keep initial attachments and the
// engine decision in the first run, without counting them as a revision.
function isRequest(e: AgentEvent) {
  return e.method === 'harness/user-request' || (e.kind === 'user' && !e.method);
}

export function splitRuns(events: readonly AgentEvent[]) {
  const runs: AgentEvent[][] = [];
  let run: AgentEvent[] = [];
  let hasRun = false;
  let hasRequest = false;
  for (const event of events) {
    const request = isRequest(event);
    const start = event.method === 'harness/run/started';
    if ((request && (hasRequest || hasRun)) || (start && hasRun)) {
      runs.push(run);
      run = [];
      hasRequest = false;
      hasRun = false;
    }
    hasRequest ||= request;
    hasRun ||= start || /^harness\/(implementer|run|reviewer|repair)\//.test(event.method ?? '');
    run.push(event);
  }
  runs.push(run);
  return runs;
}

export function scoreOf(events: readonly AgentEvent[]) {
  const result = [...events]
    .reverse()
    .find((e) => /^playtest\/experience\/(pass|repair)$/.test(e.method ?? ''));
  const match = result?.message.match(/(\d+)\s*\/\s*100/);
  return match ? Number(match[1]) : undefined;
}

export function duration(ms: number) {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  return (seconds >= 60 ? Math.floor(seconds / 60) + ' 分 ' : '') + (seconds % 60) + ' 秒';
}

type ProgressInput = {
  status: ProjectStatus;
  events: readonly AgentEvent[];
  stage?: PipelineStage;
  engine?: GameEngine;
  engineFallbackReason?: string;
  fastDemo?: boolean;
  revision?: boolean;
  provisionalBuild?: boolean;
  designPending?: boolean;
  lastError?: string | null;
  startedAt?: string;
};

export function translateProgress(input: ProgressInput) {
  const { status, stage } = input;
  const runs = splitRuns(input.events);
  const events = runs[runs.length - 1];
  const start = events.find((e) => e.method === 'harness/run/started');
  const mode =
    (input.revision ?? runs.length > 1)
      ? 'revision'
      : (input.fastDemo ?? /快速/.test(start?.title ?? ''))
        ? 'fast'
        : 'standard';
  const times = budgets[mode];
  const estimates = {
    plan: times[0],
    make: times[1],
    test: times[2],
    repair: '每轮约 1～1.5 分钟',
    done: '',
  };
  const startedAt =
    start?.timestamp ?? events.find(isRequest)?.timestamp ?? input.startedAt ?? events[0]?.timestamp;
  const since: Partial<Record<Phase, string>> = { plan: startedAt };
  const modules = new Set<string>();
  const checked = new Set<number>();
  let phase: Phase = 'plan';
  let action = defaults.plan;
  let attempts = 0;
  let repairStarted = '';
  let previewReady = false;
  let finishedAt: string | undefined;
  function advance(next: Phase, time?: string) {
    if (phases.indexOf(next) <= phases.indexOf(phase)) return;
    phase = next;
    since[next] = time;
    action = defaults[next];
  }
  for (const event of events) {
    const { method = '', timestamp, kind, message } = event;
    if (
      method === 'harness/implementer/started' ||
      method.startsWith('harness/preflight/') ||
      (kind === 'file' && !method.endsWith('/imported')) ||
      (method.startsWith('assets/') && method.endsWith('generated')) ||
      (kind === 'tool' && event.stage !== 'brief' && !/规划|审查/.test(event.title))
    )
      advance('make', timestamp);
    if (
      method === 'harness/implementer/completed' ||
      method === 'harness/preview/ready' ||
      /^harness\/(reviewer|host-delivery)\//.test(method) ||
      method.startsWith('playtest/experience/')
    ) {
      advance('test', timestamp);
    }
    if (repairSignals.has(method)) advance('repair', timestamp);
    if (method === 'harness/repair/attempt-started') {
      attempts = Math.min(3, Number(event.title.match(/(\d+)\s*\/\s*3/)?.[1]) || attempts + 1);
      repairStarted = event.id;
      previewReady = false;
    }
    if (method === 'harness/preview/ready') {
      previewReady = true;
      checked.add(3);
    }
    if (/^harness\/run\/(delivery-verified|failed|stopped)$/.test(method)) finishedAt = timestamp;
    if (kind === 'file' && method === 'item/completed') {
      if (/package\.json|vite\.config|project\.godot/.test(message)) checked.add(0);
      for (const match of message.matchAll(/(?:src\/[^"\s]+?\.(?:[jt]sx?|css)|[\w./-]+\.(?:gd|tscn))\b/g))
        modules.add(match[0]);
      if (modules.size) checked.add(2);
    }
    if (/^assets\/(image|audio)(-api)?-generated$/.test(method)) checked.add(1);
    const line = translateAction(event, attempts || 1, input);
    if (line && !(since.test && (kind === 'tool' || kind === 'file'))) {
      action = attempts && line === ready ? '修复版已就绪，正在复检…' : line;
    }
  }
  // A verify notification can be a build command, not a playtest.
  if (!start && !since.make && !since.test && !since.repair && stage && stage !== 'brief') {
    advance(stage === 'verify' || stage === 'complete' ? 'test' : 'make', startedAt);
  }
  if (input.provisionalBuild) {
    checked.add(3);
    if (!since.repair && (!since.test || !events.length)) {
      advance('test');
      action = ready;
    }
  }
  if (input.designPending && !input.provisionalBuild && !since.make && !since.test)
    action = '方案构思好了，请确认玩法方向（不操作将自动按此开做）';
  if (status === 'completed') advance('done', finishedAt);
  const failed = status === 'failed' || status === 'waiting';
  const error = input.lastError || [...events].reverse().find((e) => e.kind === 'error')?.message || '';
  const serviceIssue =
    /API\s*Key|鉴权|账户|余额|额度|套餐|使用资格|权限|rate.?limit|too many requests|401|402|403|429|quota/i.test(
      error,
    );
  if (failed)
    action = serviceIssue
      ? '服务暂不可用，请检查账户权限或剩余额度。'
      : attempts >= 3
        ? '已尝试调整三次，仍有问题需要处理。'
        : '本次制作未能完成，可以简化玩法后重试。';
  if (status === 'stopped') action = '本轮制作已停止';
  if (status === 'draft') action = '写下想法，准备开始制作';
  const visible = phases.filter((key) => key !== 'repair' || since.repair);
  const current = visible.indexOf(phase);
  const steps = visible.map((key, index) => ({
    key,
    title: phaseNames[key],
    estimate: estimates[key],
    startedAt: since[key],
    endedAt: since[visible[index + 1]] ?? finishedAt,
    done: index < current || status === 'completed',
    active: index === current && status === 'running',
  }));
  return {
    phase: phase as Phase,
    action,
    steps,
    events,
    runs,
    mode,
    attempts,
    repairStarted,
    previewReady,
    startedAt,
    finishedAt,
    failed,
    serviceIssue,
    score: scoreOf(events),
    moduleCount: modules.size,
    milestones: milestones.map((label, index) => ({ label, done: checked.has(index) })),
  };
}

export type HumanProgress = ReturnType<typeof translateProgress>;
