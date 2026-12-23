import { useEffect, useState } from 'react';

export const ROTATING_GAME_PROMPTS = [
  '像聊天一样描述你的点子，例如：“一只穿雨衣的青蛙在荷叶间跳跃，吃萤火虫加分，踩到枯叶会慢慢下沉……”',
  '用大白话说出核心玩法，例如：“左右驾驶飞船穿过小行星带，接住能量护盾，坚持一分钟冲出重围……”',
  '直接口述你的脑洞，例如：“做一款双人桌面冰球，球越打越快，场地上还会随机刷出加速风道……”',
  '说说喜欢的画面和手感，例如：“水彩绘本风的小狐狸在屋顶跑酷，按空格二段跳，收集散落的音符……”',
  '描述一局怎么算赢，例如：“用不同重量的积木搭桥让小车开过去，桥面太重会塌，越省材料分数越高……”',
  '也可以配合草图一起说，例如：“按我贴的关卡草图做个迷宫守卫小游戏，摆三种炮塔挡住怪物进攻……”',
] as const;

export const PROMPT_ROTATE_INTERVAL_MS = 5_200;

export interface RotatingPromptSelection {
  text: string;
  index: number;
  nextIndex: number;
}

export interface PromptCycleState {
  selection: RotatingPromptSelection;
}

interface UseRotatingPromptOptions {
  paused?: boolean;
  intervalMs?: number;
}

export function useRotatingPrompt({
  paused = false,
  intervalMs = PROMPT_ROTATE_INTERVAL_MS,
}: UseRotatingPromptOptions = {}): { text: string; index: number } {
  const reducedMotion = useReducedMotion();
  const documentVisible = useDocumentVisible();
  const [state, setState] = useState<PromptCycleState>(() => createPromptCycleState(0));

  useEffect(() => {
    if (paused || reducedMotion || !documentVisible) return undefined;
    const timer = window.setTimeout(() => {
      setState((current) => advancePromptCycle(current));
    }, intervalMs);
    return () => window.clearTimeout(timer);
  }, [documentVisible, intervalMs, paused, reducedMotion, state]);

  return {
    text: state.selection.text,
    index: state.selection.index,
  };
}

export function createPromptCycleState(initialIndex = 0): PromptCycleState {
  return {
    selection: chooseRotatingPrompt(initialIndex),
  };
}

export function advancePromptCycle(state: PromptCycleState): PromptCycleState {
  return {
    selection: chooseRotatingPrompt(state.selection.nextIndex),
  };
}

export function chooseRotatingPrompt(index: number): RotatingPromptSelection {
  const safeIndex = positiveModulo(Math.trunc(Number.isFinite(index) ? index : 0), ROTATING_GAME_PROMPTS.length);
  return {
    text: ROTATING_GAME_PROMPTS[safeIndex]!,
    index: safeIndex,
    nextIndex: (safeIndex + 1) % ROTATING_GAME_PROMPTS.length,
  };
}

export function splitGraphemes(value: string): string[] {
  if (typeof Intl.Segmenter === 'function') {
    const segmenter = new Intl.Segmenter('zh-CN', { granularity: 'grapheme' });
    return Array.from(segmenter.segment(value), (part) => part.segment);
  }
  return Array.from(value);
}

function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(() => (
    typeof window !== 'undefined'
      && typeof window.matchMedia === 'function'
      && window.matchMedia('(prefers-reduced-motion: reduce)').matches
  ));

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return undefined;
    const query = window.matchMedia('(prefers-reduced-motion: reduce)');
    const update = () => setReduced(query.matches);
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, []);
  return reduced;
}

function useDocumentVisible(): boolean {
  const [visible, setVisible] = useState(() => (
    typeof document === 'undefined' || document.visibilityState !== 'hidden'
  ));

  useEffect(() => {
    if (typeof document === 'undefined') return undefined;
    const update = () => setVisible(document.visibilityState !== 'hidden');
    document.addEventListener('visibilitychange', update);
    return () => document.removeEventListener('visibilitychange', update);
  }, []);
  return visible;
}

function positiveModulo(value: number, modulus: number): number {
  return ((value % modulus) + modulus) % modulus;
}
