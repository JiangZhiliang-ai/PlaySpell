import { describe, expect, it, vi } from 'vitest';
import { decideGameEngine } from './gameEngineAdvisor.js';

const missingEditor = {
  editorReady: false, webTemplatesReady: false, templateVersion: null,
};
const ready = {
  editorReady: true, webTemplatesReady: true, templateVersion: '4.5.1.stable',
};

describe('automatic game engine selection', () => {
  it.each([
    '做一个轻快的卡牌策略游戏',
    '水彩手绘风的横版跳跃闯关游戏',
    '用 3D 卡面做一个卡牌游戏',
    '做一个赛车计时小游戏，不需要 3D',
    '2D 横版跳跃，不需要复杂物理',
    '做一个简单的 HTML5 迷宫。参考这个 3D 模型',
  ])('uses Web without checking Godot for %s', async (idea) => {
    const inspectGodot = vi.fn(async () => missingEditor);
    await expect(decideGameEngine({ idea, showGodotRecommendation: true, inspectGodot }))
      .resolves.toMatchObject({ engine: 'web' });
    expect(inspectGodot).not.toHaveBeenCalled();
  });

  it.each([
    '做一款第三人称 3D 浮空岛探索游戏',
    '大型模拟经营游戏，有成百上千的角色和连锁事件',
    '2D 物理沙盒，复杂物理和骨骼动画',
    'Use complex physics to build a realistic movable bridge',
  ])('recommends Godot and waits for a choice if the editor is missing for %s', async (idea) => {
    const inspectGodot = vi.fn(async () => missingEditor);
    await expect(decideGameEngine({ idea, showGodotRecommendation: true, inspectGodot }))
      .rejects.toMatchObject({ issue: { automatic: true, missing: 'editor' } });
    expect(inspectGodot).toHaveBeenCalledTimes(1);
  });

  it('reports a missing matching Web template when the editor is available', async () => {
    await expect(decideGameEngine({
      idea: '做一个立体迷宫',
      showGodotRecommendation: true,
      inspectGodot: async () => ({ ...ready, webTemplatesReady: false }),
    })).rejects.toMatchObject({
      issue: { automatic: true, missing: 'web-templates', version: '4.5.1.stable' },
    });
  });

  it('uses ready Godot immediately even if automatic reminders are turned off', async () => {
    await expect(decideGameEngine({
      idea: '做一个第一人称立体迷宫',
      showGodotRecommendation: false,
      inspectGodot: async () => ready,
    })).resolves.toEqual({ engine: 'godot', rationale: '这款游戏用 Godot 更合适，已选择用 Godot 制作。' });
  });

  it('warns about simpler visuals and gameplay when the user chooses Web', async () => {
    const inspectGodot = vi.fn(async () => missingEditor);
    await expect(decideGameEngine({
      idea: '第三人称 3D 浮空岛探索游戏',
      useWebFallback: true,
      showGodotRecommendation: true,
      inspectGodot,
    })).resolves.toMatchObject({
      engine: 'web',
      fallbackReason: expect.stringContaining('画面和玩法可能会简单一些'),
    });
    expect(inspectGodot).not.toHaveBeenCalled();
  });

  it('uses Web with the same warning when the automatic reminder is muted', async () => {
    await expect(decideGameEngine({
      idea: '做一个立体迷宫',
      showGodotRecommendation: false,
      inspectGodot: async () => missingEditor,
    })).resolves.toMatchObject({
      engine: 'web',
      fallbackReason: expect.stringContaining('画面和玩法可能会简单一些'),
    });
  });
});

describe('manual game engine selection', () => {
  it('honors Web selection for a heavy game without checking Godot', async () => {
    const inspectGodot = vi.fn(async () => missingEditor);
    await expect(decideGameEngine({
      idea: '做一个第一人称开放世界',
      preference: 'web',
      showGodotRecommendation: true,
      inspectGodot,
    })).resolves.toEqual({ engine: 'web', rationale: '你选择了网页游戏。' });
    expect(inspectGodot).not.toHaveBeenCalled();
  });

  it('honors ready Godot for a lightweight idea', async () => {
    await expect(decideGameEngine({
      idea: '做一个轻量 2D 跳棋',
      preference: 'godot',
      showGodotRecommendation: true,
      inspectGodot: async () => ready,
    })).resolves.toEqual({ engine: 'godot', rationale: '你选择了 Godot。' });
  });

  it('always gives manual Godot setup guidance when requirements are missing', async () => {
    await expect(decideGameEngine({
      idea: '做一个轻量 2D 跳棋',
      preference: 'godot',
      showGodotRecommendation: false,
      inspectGodot: async () => missingEditor,
    })).rejects.toMatchObject({
      issue: { automatic: false, missing: 'editor' },
    });
  });
});
