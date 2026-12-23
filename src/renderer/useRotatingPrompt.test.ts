import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import * as promptModule from './useRotatingPrompt';
import {
  PROMPT_ROTATE_INTERVAL_MS,
  ROTATING_GAME_PROMPTS,
  advancePromptCycle,
  chooseRotatingPrompt,
  createPromptCycleState,
  splitGraphemes,
} from './useRotatingPrompt';
import { RotatingIdeaInput } from './components/RotatingIdeaInput';

describe('useRotatingPrompt (spoken idea guidance without Easter eggs)', () => {
  it('removes all acorn, mascot-dance, pixel, and retired Easter-egg prompts', () => {
    expect('EASTER_EGG_PROMPTS' in promptModule).toBe(false);
    expect('EASTER_EGG_CHANCE' in promptModule).toBe(false);
    expect(ROTATING_GAME_PROMPTS.length).toBeGreaterThanOrEqual(5);

    for (const prompt of ROTATING_GAME_PROMPTS) {
      expect(prompt).not.toMatch(/橡果|跳舞|吉祥物|像素|编译器|报错/iu);
    }
    expect(ROTATING_GAME_PROMPTS[0]).toContain('一只穿雨衣的青蛙在荷叶间跳跃');
  });

  it('cycles deterministically through all spoken examples and wraps around', () => {
    let state = createPromptCycleState(0);
    const seen: string[] = [];

    for (let step = 0; step < ROTATING_GAME_PROMPTS.length; step += 1) {
      expect(state.selection.index).toBe(step);
      expect(state.selection.text).toBe(ROTATING_GAME_PROMPTS[step]);
      seen.push(state.selection.text);
      state = advancePromptCycle(state);
    }

    expect(new Set(seen).size).toBe(ROTATING_GAME_PROMPTS.length);
    expect(state.selection.index).toBe(0);
    expect(state.selection.text).toBe(ROTATING_GAME_PROMPTS[0]);
  });

  it('normalizes negative or out-of-range indices safely and uses a calm rotation interval', () => {
    const wrapped = chooseRotatingPrompt(-1);
    expect(wrapped.index).toBe(ROTATING_GAME_PROMPTS.length - 1);
    expect(wrapped.nextIndex).toBe(0);
    expect(PROMPT_ROTATE_INTERVAL_MS).toBeGreaterThanOrEqual(4_000);
  });

  it('renders RotatingIdeaInput with a full spoken example placeholder and no easter-egg class', () => {
    const markup = renderToStaticMarkup(
      createElement(RotatingIdeaInput, {
        value: '',
        busy: false,
        onChange: () => undefined,
        onKeyDown: () => undefined,
      }),
    );

    expect(markup).toContain('aria-label="描述你想制作的游戏"');
    expect(markup).toContain('一只穿雨衣的青蛙在荷叶间跳跃');
    expect(markup).not.toContain('is-easter-egg');
  });

  it('keeps combined emoji together as one visible grapheme', () => {
    expect(splitGraphemes('游诀 🎮 🧑‍🎨')).toEqual(['游', '诀', ' ', '🎮', ' ', '🧑‍🎨']);
  });
});
