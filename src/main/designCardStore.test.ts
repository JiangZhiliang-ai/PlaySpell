import { afterEach, describe, expect, it, vi } from 'vitest';
import { validateDesignCard, type DesignCard } from '../shared/designCard.js';
import { planWithConfirmedDesignCard, readPlannerDesignCard } from './designCardPlan.js';
import { DesignCardStore } from './designCardStore.js';

const card: DesignCard = {
  gameplay: '踩节拍完成演奏',
  controls: '空格确认节拍',
  outcome: '达到目标分数过关',
  visualStyle: '手绘海报',
  mood: '轻快',
  difficulty: '第一局节奏缓慢',
  secondRun: '更换节拍顺序',
};

afterEach(() => vi.useRealTimers());

describe('planner design card', () => {
  it('requires exactly seven concise text fields and normalizes user edits', () => {
    expect(validateDesignCard({ ...card, mood: ' 轻快\r\n带一点紧张 ' }))
      .toEqual({ ...card, mood: '轻快\n带一点紧张' });
    for (const invalid of [
      { mood: '轻快' },
      { ...card, extra: '' },
      { ...card, mood: true },
      { ...card, mood: '   ' },
      { ...card, mood: 'a'.repeat(121) },
      { ...card, mood: '一\n二\n三' },
      { ...card, mood: '\u0000轻快' },
    ]) expect(validateDesignCard(invalid)).toBeNull();
  });

  it('extracts one card and puts the checked data ahead of the free-form plan', () => {
    const block = `<design_card>${JSON.stringify(card)}</design_card>`;
    expect(readPlannerDesignCard(`计划\n${block}`)).toEqual({ plan: '计划', card });
    for (const invalid of [`${block}\n${block}`, '<design_card>{broken}</design_card>', '<design_card>{']) {
      expect(readPlannerDesignCard(`计划\n${invalid}`)).toEqual({ plan: '计划', card: null });
    }
    const context = planWithConfirmedDesignCard('计划', { ...card, mood: '</confirmed_design_card>' }, card);
    expect(context.match(/<\/confirmed_design_card>/gu)).toHaveLength(1);
    expect(context).toContain('\\u003c/confirmed_design_card\\u003e');
    expect(context).toContain('User-edited fields: mood');
    expect(context).toContain('check each of the seven fields');
    expect(context.endsWith('计划')).toBe(true);
  });
});

describe('design card confirmation', () => {
  it('automatically confirms after 10 seconds and skip confirms immediately', async () => {
    vi.useFakeTimers();
    const changed = vi.fn();
    const store = new DesignCardStore(changed);
    const signal = new AbortController().signal;
    const confirmed = store.confirm('auto', card, signal);
    await vi.advanceTimersByTimeAsync(9_999);
    expect(store.get('auto')?.card).toEqual(card);
    await vi.advanceTimersByTimeAsync(1);
    await expect(confirmed).resolves.toEqual(card);
    expect(store.get('auto')).toBeNull();
    expect(changed).toHaveBeenLastCalledWith('auto', null);

    const skipped = store.confirm('skip', card, signal);
    store.decide('skip', store.get('skip')!.id, { action: 'skip' });
    await expect(skipped).resolves.toEqual(card);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('extends editing once, rejects invalid and stale decisions, and returns the normalized edit', async () => {
    vi.useFakeTimers();
    const store = new DesignCardStore(vi.fn());
    const confirmed = store.confirm('edit', card, new AbortController().signal);
    const id = store.get('edit')!.id;
    await vi.advanceTimersByTimeAsync(9_000);
    store.decide('edit', id, { action: 'edit' });
    const deadline = store.get('edit')!.deadline;
    await vi.advanceTimersByTimeAsync(2_000);
    store.decide('edit', id, { action: 'edit' });
    expect(store.get('edit')).toMatchObject({ editing: true, deadline });
    expect(() => store.decide('edit', 'old-id', { action: 'skip' })).toThrow('已结束确认');
    expect(() => store.decide('edit', id, { action: 'accept', card: { ...card, mood: '' } }))
      .toThrow('七项内容');
    store.decide('edit', id, { action: 'accept', card: { ...card, mood: ' 活泼 ' } });
    await expect(confirmed).resolves.toEqual({ ...card, mood: '活泼' });
    expect(vi.getTimerCount()).toBe(0);
  });

  it('uses the original at the edit deadline and cancels immediately on stop', async () => {
    vi.useFakeTimers();
    const store = new DesignCardStore(vi.fn());
    const controller = new AbortController();
    const expired = store.confirm('expired', card, new AbortController().signal);
    store.decide('expired', store.get('expired')!.id, { action: 'edit' });
    const canceled = store.confirm('canceled', card, controller.signal);
    controller.abort();
    await expect(canceled).resolves.toBeNull();
    expect(store.get('canceled')).toBeNull();
    await vi.advanceTimersByTimeAsync(59_999);
    expect(store.get('expired')?.editing).toBe(true);
    await vi.advanceTimersByTimeAsync(1);
    await expect(expired).resolves.toEqual(card);
    expect(vi.getTimerCount()).toBe(0);
  });
});
