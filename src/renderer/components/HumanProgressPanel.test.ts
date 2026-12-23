import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
import type { AgentEvent, ProjectRecord } from '../../shared/contracts';
import { HumanProgressPanel } from './HumanProgressPanel';

function panel(status: ProjectRecord['status'], methods: string[], lastError = '') {
  const events = methods.map(
    (method, i): AgentEvent => ({
      id: String(i),
      projectId: 'p',
      method,
      kind: method === 'harness/user-request' ? 'user' : 'lifecycle',
      title: 'Implementer',
      timestamp: '2026-12-22T00:00:00Z',
      stage: 'brief',
      message: method === 'harness/user-request' ? '跳得更高' : 'hidden-debug',
    }),
  );
  return renderToStaticMarkup(
    createElement(HumanProgressPanel, {
      project: { id: 'p', status, lastError, idea: '跳跃' } as ProjectRecord,
      events,
      onSuggest: vi.fn(),
      onOpenSettings: vi.fn(),
      onRetry: vi.fn(),
      approval: '权限卡槽',
    }),
  );
}
it('默认收起原始信息，显示超时提醒与审批位置', () => {
  const html = panel('running', ['harness/implementer/started', 'approval/expired', 'item/completed']);
  expect(html).toContain('自动安全拒绝');
  expect(html).toContain('权限卡槽');
  expect(html).toContain('技术详情 (3)');
  expect(html).not.toMatch(/hidden-debug|item\/completed|修复与复检/);
});
it('多轮完成后按版本展示创意与改版建议', () => {
  const html = panel('completed', [
    'harness/run/started',
    'harness/run/delivery-verified',
    'harness/user-request',
    'harness/run/started',
    'harness/run/delivery-verified',
  ]);
  expect(html).toContain('第 1 版已完成');
  expect(html).toContain('第 2 版已更新');
  expect(html).toContain('跳得更高');
  expect(html).toContain('换更欢快的音效');
});
it('失败引导设置或重试，不泄露技术报错', () => {
  const html = panel('failed', ['harness/run/failed'], 'HTTP 402');
  expect(html).toContain('打开设置检查额度');
  expect(html).toContain('查看具体报错详情');
  expect(html).not.toContain('HTTP');
});
