import { link, mkdir, mkdtemp, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AgentEvent, ApprovalMode } from '../shared/contracts.js';
import { ApprovalBroker } from './approvalBroker.js';
import { APPROVAL_RISKS, checkApproval } from './approvalSafety.js';
import type { CodexAppServer } from './codexAppServer.js';
import { EventLog } from './eventLog.js';

const command = 'item/commandExecution/requestApproval';
const file = 'item/fileChange/requestApproval';
const permissions = 'item/permissions/requestApproval';
const ids = { threadId: 'writer', turnId: 'turn', itemId: 'item', startedAtMs: 1 };
const state = {
  projectId: 'one', phase: 'implementer', state: 'running', threadId: ids.threadId,
  activeThreadId: ids.threadId, activeTurnId: ids.turnId, error: null, timestamp: '',
} as const;
const patch = (path: string, type = 'update', move_path: string | null = null) =>
  ({ path, kind: { type, move_path }, diff: 'private contents' });
let temp: string;
let root: string;
beforeEach(async () => {
  temp = await realpath(await mkdtemp(join(tmpdir(), 'playspell-approval-')));
  root = join(temp, 'game');
  await mkdir(root);
  await writeFile(join(root, 'README.md'), 'text');
});
afterEach(async () => {
  vi.useRealTimers();
  await rm(temp, { recursive: true, force: true });
});

function setup(mode: ApprovalMode, log: (event: AgentEvent) => Promise<void> = async () => {}) {
  const respond = vi.fn();
  const audit = vi.fn(log);
  const broker = new ApprovalBroker(
    { respondToServerRequest: respond } as unknown as CodexAppServer,
    thread => thread === 'other' ? 'two' : 'one', audit,
  );
  const runId = broker.beginRun('one', root, mode);
  broker.trackTurn(state);
  let serial = 0;
  function request(method = command, overrides: Record<string, unknown> = {}) {
    const base = method === command ? { cwd: root, command: 'ls -la', environmentId: null } : {};
    broker.handle({ id: ++serial, method, params: { ...ids, ...base, ...overrides } });
  }
  function change(changes: unknown[]) {
    broker.observe('one', 'item/started', { ...ids, item: { id: 'item', type: 'fileChange', changes } });
  }
  return { broker, respond, audit, request, change, runId };
}

describe('project and generation scoped approvals', () => {
  it.each(['auto', 'run'] as const)('audits every routine grant before responding in %s', async mode => {
    const events = new EventLog(join(temp, 'logs'));
    await events.init();
    const { broker, respond, request, change, runId } = setup(mode, e => events.append(e));
    request();
    request(command, { command: 'cat README.md' });
    change([patch('src/main.ts', 'add'), patch(join(root, 'README.md'))]);
    request(file);
    expect(respond).not.toHaveBeenCalled();
    await events.flush();
    await vi.waitFor(() => expect(respond).toHaveBeenCalledTimes(3));
    const saved = await events.read('one');
    expect(saved).toHaveLength(3);
    for (const event of saved) {
      expect(event).toMatchObject({ projectId: 'one', kind: 'approval', method: 'approval/auto' });
      expect(event.message).toContain(runId);
      expect(event.message).not.toMatch(/private contents|README|main\.ts/u);
    }
    expect(respond.mock.calls.map(([, result]) => result)).toEqual(Array(3).fill({ decision: 'accept' }));
    expect(broker.prompts).toHaveLength(0);
    broker.endRun('one');
  });

  it.each(['auto', 'run'] as const)('still prompts on every escape under %s, including hidden UI decisions', mode => {
    const { broker, request, change, respond, audit } = setup(mode);
    const outside = join(temp, 'game2', 'file');
    for (const params of [
      { command: 'rm -rf ../outside' }, { command: 'ls; rm /outside' }, { command: 'pwd\ncurl site' },
      { command: 'curl https://untrusted.invalid' }, { command: 'ls $(pwd)' }, { command: 'npm run build' },
      { command: 'sh -c pwd' }, { command: 'cat /etc/passwd' }, { command: 'ls > /outside' },
      { command: 'ls ..' }, { command: 'ls //server/share' }, { command: 'node script.js' },
      { cwd: outside }, { cwd: undefined }, { approvalId: 'bridge' }, { environmentId: 'remote' },
      { reason: 'elevated' }, { additionalPermissions: { fileSystem: { write: [outside] } } },
      { networkApprovalContext: { host: 'untrusted.invalid', protocol: 'https' } },
      { proposedNetworkPolicyAmendments: [{ host: 'untrusted.invalid' }] },
      { proposedExecpolicyAmendment: ['ls'] }, { additionalPermissions: { network: { enabled: true } } },
      { availableDecisions: ['accept', { applyNetworkPolicyAmendment: {} }] },
      { availableDecisions: ['accept', { acceptWithExecpolicyAmendment: {} }] },
      { commandActions: [{ type: 'unknown', command: 'rm ../outside' }] },
      { availableDecisions: ['acceptForSession', 'decline'] }, { futurePrivilege: true },
    ]) request(command, params);
    request(file); // No matching item evidence.
    for (const unsafe of [
      patch(outside), patch('../outside'), patch('README.md', 'delete'), patch(outside, 'delete'),
      patch('file', 'update', outside), patch('file', 'unknown'), patch('.git/config'), patch('.codex/config.toml'),
      patch('~/escape'), patch('C:\\temp\\file'), patch('.agents/rules'), { path: 'src/missing-kind' },
    ]) {
      change([patch('README.md'), unsafe]);
      request(file);
    }
    change([patch('ok')]);
    request(file, { grantRoot: outside });
    request(file, { reason: 'external write' });
    request(permissions, { permissions: { network: { enabled: true } } });
    request(permissions, { permissions: { fileSystem: { write: [outside] } } });
    request('item/tool/requestUserInput');
    request('mcpServer/elicitation/request');
    expect(broker.prompts).toHaveLength(46);
    for (const prompt of broker.prompts) {
      expect(prompt.canAllowRun).toBe(false);
      expect(prompt.caution).toBeTruthy();
      expect(() => broker.resolve(prompt.token, 'acceptForRun')).toThrow();
      expect(() => broker.resolve(prompt.token, 'acceptForSession' as never)).toThrow();
    }
    expect(respond).not.toHaveBeenCalled();
    expect(audit).not.toHaveBeenCalled();
    broker.closeAll();
  });

  it('rejects dangling links, symlink ancestors, hard links, and ambiguous new paths', async () => {
    await symlink(temp, join(root, 'escape'), 'dir');
    await symlink(join(temp, 'future'), join(root, 'dangling'));
    await link(join(root, 'README.md'), join(temp, 'external'));
    for (const path of ['escape/new', 'escape/../game', 'dangling', 'README.md', './']) {
      expect(checkApproval(root, 'file', {}, [patch(path)])).toEqual({ risk: 'path' });
    }
    expect(checkApproval(root, 'command', { cwd: join(root, 'escape'), command: 'pwd' })).toEqual({ risk: 'path' });
    expect(checkApproval(root, 'command', { cwd: root, command: 'cat README.md' })).toEqual({ risk: 'path' });
    expect(Object.keys(APPROVAL_RISKS).sort()).toEqual([
      'command', 'destructive', 'input', 'network', 'patch', 'path', 'privilege', 'scope',
    ]);
  });

  it('allows once or just this generation, rechecks queued requests and never grants a Codex session', async () => {
    const { broker, request, respond, audit, runId } = setup('ask');
    expect(broker.writerPolicy('one')).toBe('untrusted');
    request();
    broker.resolve(broker.prompts[0].token, 'accept');
    request();
    request(command, { command: 'pwd' });
    request(command, { command: 'rm ../outside' });
    request(command, { threadId: 'other' });
    expect(broker.prompts).toHaveLength(4);
    expect(broker.prompts[0].canAllowRun).toBe(true);
    broker.resolve(broker.prompts[0].token, 'acceptForRun');
    await Promise.resolve();
    expect(broker.writerPolicy('one')).toBe('on-request');
    expect(broker.runs[0].mode).toBe('run');
    expect(broker.prompts.map(p => p.summary)).toEqual(['rm ../outside', 'ls -la']);
    expect(audit).toHaveBeenCalledTimes(1);
    expect(respond.mock.calls).toEqual([1, 2, 3].map(id => [id, { decision: 'accept' }]));
    broker.trackTurn({ ...state, phase: 'repair', activeTurnId: 'repair' });
    request(command, { turnId: 'repair' });
    await Promise.resolve();
    expect(respond).toHaveBeenLastCalledWith(6, { decision: 'accept' });
    broker.endRun('one', runId);
    expect(respond).toHaveBeenLastCalledWith(4, { decision: 'decline' });
    expect(broker.prompts.map(p => p.projectId)).toEqual(['two']);
    broker.beginRun('one', root, 'ask');
    broker.trackTurn(state);
    expect(() => broker.setMode({ projectId: 'one', runId, mode: 'run' })).toThrow();
    broker.endRun('one', runId);
    request();
    expect(broker.prompts.at(-1)?.canAllowRun).toBe(true);
    expect(broker.runs[0].mode).toBe('ask');
    broker.closeAll();
  });

  it('never trusts stale threads, items, turns, updates or a reviewer', () => {
    const { broker, request, respond, change, audit } = setup('auto');
    request(command, { threadId: 'different' });
    request(command, { itemId: null });
    request(command, { turnId: 'old' });
    change([patch('src/index.ts')]);
    request(file, { itemId: 'other' });
    broker.observe('one', 'item/fileChange/patchUpdated', { ...ids, changes: [patch('../outside')] });
    request(file);
    broker.observe('one', 'item/completed', { ...ids, item: { id: 'item' } });
    request(file);
    broker.observe('one', 'turn/completed', { ...ids, turn: { id: ids.turnId } });
    request();
    broker.trackTurn({ ...state, phase: 'reviewer' });
    request();
    expect(broker.prompts).toHaveLength(8);
    expect(respond).not.toHaveBeenCalled();
    expect(audit).not.toHaveBeenCalled();
    broker.closeAll();
  });

  it('fails closed on audit failure and when a path turns into a symlink before approval', async () => {
    const { broker, request, respond, audit, change } = setup('auto');
    audit.mockRejectedValueOnce(new Error('disk full'));
    request();
    await Promise.resolve();
    expect(broker.prompts[0].canAllowRun).toBe(false);
    change([patch('new/file')]);
    audit.mockImplementationOnce(async () => symlink(temp, join(root, 'new'), 'dir'));
    request(file);
    await vi.waitFor(() => expect(broker.prompts).toHaveLength(2));
    expect(respond).not.toHaveBeenCalled();
    broker.closeAll();
  });

  it('rechecks live policy and ignores cancelled or invalidated requests during logging', async () => {
    const { broker, request, respond, runId } = setup('auto');
    request();
    broker.setMode({ projectId: 'one', runId, mode: 'ask' });
    await Promise.resolve();
    expect(broker.prompts).toHaveLength(1);
    broker.setMode({ projectId: 'one', runId, mode: 'auto' });
    request();
    broker.resolveFromServer(2);
    await Promise.resolve();
    request();
    broker.invalidateAll();
    await Promise.resolve();
    expect(broker.runs).toEqual([]);
    expect(broker.prompts).toEqual([]);
    expect(respond).not.toHaveBeenCalled();
  });

  it('times out after two minutes and grants extra permissions only by hand for one turn', () => {
    vi.useFakeTimers();
    const { broker, respond, request } = setup('run');
    const profile = { network: { enabled: true } };
    request(permissions, { permissions: profile });
    broker.resolve(broker.prompts[0].token, 'accept');
    expect(respond).toHaveBeenCalledWith(1, { permissions: profile, scope: 'turn' });
    request(permissions, { permissions: profile });
    request(command, { command: 'rm ../outside' });
    request('item/tool/requestUserInput');
    const expired = vi.fn();
    broker.on('expired', expired);
    vi.advanceTimersByTime(119999);
    expect(expired).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(expired).toHaveBeenCalledTimes(3);
    expect(respond).toHaveBeenCalledWith(2, { permissions: {}, scope: 'turn' });
    expect(respond).toHaveBeenCalledWith(3, { decision: 'decline' });
    expect(respond).toHaveBeenCalledWith(4, { answers: {} });
    expect(broker.prompts).toEqual([]);
    broker.closeAll();
  });
});
