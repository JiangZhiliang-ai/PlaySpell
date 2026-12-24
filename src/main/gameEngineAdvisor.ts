import type { GameEngine, GameEnginePreference, GodotSetupIssue } from '../shared/contracts.js';

interface GodotReadiness {
  editorReady: boolean;
  webTemplatesReady: boolean;
  templateVersion: string | null;
}

interface GameEngineAdvisorInput {
  idea: string;
  preference?: GameEnginePreference;
  useWebFallback?: boolean;
  showGodotRecommendation: boolean;
  inspectGodot: () => Promise<GodotReadiness>;
}

interface GameEngineDecision {
  engine: GameEngine;
  rationale: string;
  fallbackReason?: string;
}

const WEB_FIRST = /(?:用|仅做|只做|纯)\s*(?:网页|浏览器|HTML5|Canvas)|\b(?:HTML5|browser[- ]only|web[- ]only)\b/iu;
const HEAVY_PLAY = /第一人称|第三人称|开放世界|无缝大地图|大型(?:角色扮演|模拟经营|游戏|战场)|复杂物理|物理模拟|骨骼动画|导航网格|多平台原生|\b(?:first[- ]person|third[- ]person|open[- ]world|navmesh|ragdoll|skeletal animation|complex physics)\b/iu;
const THREE_DIMENSIONAL = /立体(?:场景|迷宫|世界|探索|射击)|三维(?:场景|世界|游戏|探索)|\b3d\b/iu;
const LIGHT_PLAY = /卡牌|棋盘|文字冒险|视觉小说|横版跳跃|消消乐|\b(?:2d|card game|board game|visual novel)\b/iu;

// Treat art references and explicit exclusions as context rather than 3D gameplay.
function wantsGodot(idea: string): boolean {
  const gameplay = idea.normalize('NFKC')
    .replace(/(?:不需要|不用|不要|不是|不做|无需|no\s+|without\s+)\s*(?:3D|三维|立体|Godot|复杂物理|开放世界|complex physics|open[- ]world)/giu, '')
    .replace(/(?:3D|三维|立体)\s*(?:模型|卡面|素材|参考图|图标|风格|渲染图|models?|artwork|icons?)/giu, '');
  if (WEB_FIRST.test(gameplay)) return false;
  return HEAVY_PLAY.test(gameplay) || (THREE_DIMENSIONAL.test(gameplay) && !LIGHT_PLAY.test(gameplay));
}

export class GodotSetupRequired extends Error {
  constructor(readonly issue: GodotSetupIssue) {
    super('Godot 还没准备好');
  }
}

function webFallback(): GameEngineDecision {
  const fallbackReason = 'Godot 还没准备好，这款游戏会用网页版制作，画面和玩法可能会简单一些。以后配好 Godot 再做一次，效果会更好。';
  return { engine: 'web', rationale: fallbackReason, fallbackReason };
}

export async function decideGameEngine(input: GameEngineAdvisorInput): Promise<GameEngineDecision> {
  const { idea, preference = 'auto', useWebFallback = false, showGodotRecommendation, inspectGodot } = input;
  if (typeof idea !== 'string' || !idea.trim() || idea.length > 12_000) {
    throw new Error('游戏点子需要在 1 到 12000 个字之间。');
  }
  if (!['auto', 'web', 'godot'].includes(preference) || typeof useWebFallback !== 'boolean') {
    throw new Error('请选择自动、网页游戏或 Godot。');
  }
  if (preference === 'web') return { engine: 'web', rationale: '你选择了网页游戏。' };
  if (useWebFallback) return webFallback();

  const automatic = preference === 'auto';
  if (automatic && !wantsGodot(idea)) {
    return { engine: 'web', rationale: '这款游戏适合用网页版制作。' };
  }

  const readiness = await inspectGodot();
  if (!readiness.editorReady || !readiness.webTemplatesReady) {
    if (automatic && !showGodotRecommendation) return webFallback();
    throw new GodotSetupRequired({
      automatic,
      missing: readiness.editorReady ? 'web-templates' : 'editor',
      version: readiness.templateVersion,
    });
  }
  return {
    engine: 'godot',
    rationale: automatic ? '这款游戏用 Godot 更合适，已选择用 Godot 制作。' : '你选择了 Godot。',
  };
}
