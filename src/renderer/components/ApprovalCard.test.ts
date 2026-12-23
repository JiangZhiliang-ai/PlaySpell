import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

import type { ApprovalRequest } from '../../shared/contracts';
import { ApprovalCard } from './ApprovalCard';
import { ApprovalModal } from './ApprovalModal';

const request: ApprovalRequest = {
  token: 'test-request',
  projectId: 'test-project',
  kind: 'command',
  method: 'item/commandExecution/requestApproval',
  title: '允许执行命令？',
  summary: 'pwd',
  details: { command: 'pwd', cwd: '/inside/game', itemId: 'internal-only' },
  canAllowRun: true,
  createdAt: new Date().toISOString(),
  expiresAt: Date.now() + 120_000,
};

function render(approval: ApprovalRequest, bridge = false) {
  return renderToStaticMarkup(createElement(bridge ? ApprovalModal : ApprovalCard, {
    approval, pendingCount: 2, onResolve: vi.fn(),
  }));
}

describe('ApprovalCard', () => {
  it('docks routine requests and provides command details and both grants', () => {
    const markup = render(request);
    expect(markup).toContain('sp-approval-card--inline');
    expect(markup).toContain('2 项待处理');
    expect(markup).toContain('<details');
    expect(markup).toContain('pwd');
    expect(markup).toContain('允许一次');
    expect(markup).toContain('本轮都允许');
    expect(markup).not.toMatch(/modal-backdrop|internal-only|requestApproval/u);
    expect(render(request, true)).toContain('sp-approval-card--floating');
  });

  it.each([
    { canAllowRun: false },
    { caution: '需要项目外写入' },
  ])('uses a safety dialog without batch grants for risk flags %j', patch => {
    const markup = render({ ...request, ...patch });
    expect(markup).toContain('aria-modal="true"');
    expect(markup).toContain('安全拒绝（推荐）');
    expect(markup).toContain('仅本次允许');
    expect(markup).not.toContain('本轮都允许');
  });

  it('respects a server request that only supports refusal', () => {
    const markup = render({ ...request, details: { availableDecisions: ['cancel'] } });
    expect(markup).not.toMatch(/允许一次|本轮都允许/u);
    expect(markup).toContain('拒绝');
  });

  it('keeps the question inline even with its human-input caution', () => {
    const markup = render({
      ...request, kind: 'input', method: 'item/tool/requestUserInput', canAllowRun: false, caution: '需要本人回答',
      details: { questions: [{ id: 'answer', header: '请选择', question: '想要哪种难度？', isSecret: true, options: null }] },
    });
    expect(markup).toContain('sp-approval-card--inline');
    expect(markup).toContain('想要哪种难度？');
    expect(markup).toContain('type="password"');
    expect(markup).toMatch(/<button[^>]+disabled[^>]*>提交回答/u);
    expect(markup).not.toContain('本轮都允许');
  });

  it('shows file and permission scopes as separate labelled values', () => {
    const files = render({ ...request, kind: 'file', details: { files: [{ path: 'src/level.ts' }] } });
    const permissions = render({
      ...request, kind: 'permissions', canAllowRun: false,
      details: { permissions: { fileSystem: { write: ['/outside/game'] }, network: { enabled: true } } },
    });
    expect(files).toContain('src/level.ts');
    expect(permissions).toContain('/outside/game');
    expect(permissions).toContain('请求联网');
  });

  it('shows an expired refusal without rendering actionable controls', () => {
    const markup = render({ ...request, canAllowRun: false, expiresAt: 1 });
    expect(markup).toContain('请求已超时，已安全拒绝');
    expect(markup).not.toContain('<button');
  });
});
