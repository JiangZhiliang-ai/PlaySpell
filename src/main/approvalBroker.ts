import { BRAND } from '../shared/brand.js';
import { randomUUID } from 'node:crypto';
import { EventEmitter } from 'node:events';
import type {
  AgentEvent,
  ApprovalAnswers,
  ApprovalDecision,
  ApprovalKind,
  ApprovalMode,
  ApprovalRequest,
  ApprovalRun,
} from '../shared/contracts.js';
import { allowsOnce, APPROVAL_RISKS, checkApproval, type ApprovalCheck } from './approvalSafety.js';
import type { GameHarnessStateEvent } from './gameHarness.js';
import type { CodexAppServer } from './codexAppServer.js';
import type { JsonRpcId, JsonRpcServerRequest } from './jsonRpcPeer.js';

interface PendingApproval {
  request: JsonRpcServerRequest;
  approval: ApprovalRequest;
  timer: NodeJS.Timeout;
  shown: boolean;
  auditing: boolean;
  run?: Run;
}

interface Run extends ApprovalRun {
  root: string;
  writer?: { threadId: string; turnId: string; patches: Map<string, unknown> };
}

const APPROVAL_TIMEOUT_MS = 2 * 60 * 1_000;

export class ApprovalBroker extends EventEmitter {
  readonly #runtime: CodexAppServer;
  readonly #projectForThread: (threadId: string) => string | null;
  readonly #pending = new Map<string, PendingApproval>();
  readonly #tokenForRequest = new Map<JsonRpcId, string>();
  readonly #runs = new Map<string, Run>();

  constructor(
    runtime: CodexAppServer,
    projectForThread: (threadId: string) => string | null,
    private readonly audit?: (event: AgentEvent) => Promise<void>,
  ) {
    super();
    this.#runtime = runtime;
    this.#projectForThread = projectForThread;
  }

  get runs(): ApprovalRun[] {
    return [...this.#runs.values()].map(({ projectId, runId, mode }) => ({ projectId, runId, mode }));
  }

  get prompts(): ApprovalRequest[] {
    return [...this.#pending.values()].filter(p => p.shown).map(p => structuredClone(p.approval));
  }

  beginRun(projectId: string, root: string, mode: ApprovalMode): string {
    this.endRun(projectId);
    const runId = randomUUID();
    this.#runs.set(projectId, { projectId, runId, mode, root });
    this.emit('runs', this.runs);
    return runId;
  }

  endRun(projectId: string, runId?: string): void {
    const run = this.#runs.get(projectId);
    if (!run || (runId && runId !== run.runId)) return;
    this.#runs.delete(projectId);
    this.#closeProject(projectId);
    this.emit('runs', this.runs);
  }

  writerPolicy(projectId: string): 'untrusted' | 'on-request' {
    return this.#runs.get(projectId)?.mode === 'ask' ? 'untrusted' : 'on-request';
  }

  setMode({ projectId, runId, mode }: ApprovalRun): void {
    const run = this.#runs.get(projectId);
    if (!run || run.runId !== runId) throw new Error('该次生成已结束');
    if (mode !== 'auto' && mode !== 'run' && mode !== 'ask') throw new Error('无效的权限模式');
    run.mode = mode;
    this.emit('runs', this.runs);
    for (const pending of this.#pending.values()) {
      if (pending.run === run && pending.approval.canAllowRun) this.#consider(pending);
    }
  }

  trackTurn(event: GameHarnessStateEvent): void {
    const run = this.#runs.get(event.projectId);
    if (!run) return;
    const { activeThreadId, activeTurnId } = event;
    if (event.state !== 'running' || (event.phase !== 'implementer' && event.phase !== 'repair')
      || !activeThreadId || !activeTurnId || event.threadId !== activeThreadId) {
      run.writer = undefined;
    } else if (activeThreadId !== run.writer?.threadId || activeTurnId !== run.writer.turnId) {
      run.writer = { threadId: activeThreadId, turnId: activeTurnId, patches: new Map() };
    }
  }

  // FileChangeRequestApprovalParams does not include the affected paths.
  observe(projectId: string, method: string, raw: unknown): void {
    const run = this.#runs.get(projectId);
    const writer = run?.writer;
    const params = asRecord(raw);
    if (!run || !writer || params?.threadId !== writer.threadId) return;
    if (method === 'turn/completed' && asRecord(params.turn)?.id === writer.turnId) {
      run.writer = undefined;
      return;
    }
    if (params.turnId !== writer.turnId) return;
    const item = asRecord(params.item);
    const id = readString(item?.id ?? params.itemId);
    if (!id) return;
    if (method === 'item/started' && item?.type === 'fileChange') writer.patches.set(id, item.changes);
    if (method === 'item/fileChange/patchUpdated') writer.patches.set(id, params.changes);
    if (method === 'item/completed') writer.patches.delete(id);
  }

  #check(run: Run | undefined, kind: ApprovalKind, params: Record<string, unknown>): ApprovalCheck {
    const writer = run?.writer;
    const itemId = readString(params.itemId);
    if (kind === 'input') return { risk: 'input' };
    if (!run || this.#runs.get(run.projectId) !== run || !writer || !itemId
      || writer.threadId !== params.threadId || writer.turnId !== params.turnId) return { risk: 'scope' };
    return checkApproval(run.root, kind, params, writer.patches.get(itemId));
  }

  handle(request: JsonRpcServerRequest): void {
    const kind = approvalKind(request.method);
    if (!kind) {
      if (request.method === 'currentTime/read') {
        this.#runtime.respondToServerRequest(request.id, {
          currentTimeAt: Math.floor(Date.now() / 1_000),
        });
        return;
      } else {
        this.#runtime.rejectServerRequest(
          request.id,
          -32601,
          `${BRAND.productName} does not support ${request.method}`,
        );
      }
      this.emit('diagnostic', `Unsupported Codex request was denied: ${request.method}`);
      return;
    }

    const params = asRecord(request.params) ?? {};
    const threadId = readString(params.threadId);
    const projectId = threadId ? this.#projectForThread(threadId) : null;
    const run = projectId ? this.#runs.get(projectId) : undefined;
    const check = this.#check(run, kind, params);
    const details = redact(params);
    if (kind === 'file' && run?.writer?.threadId === threadId && run?.writer?.turnId === params.turnId) {
      const changes = run?.writer?.patches.get(String(params.itemId));
      if (Array.isArray(changes)) details.files = changes.map(change => ({
        path: asRecord(change)?.path, kind: asRecord(change)?.kind,
      }));
    }
    const token = randomUUID();
    const approval: ApprovalRequest = {
      token,
      projectId,
      kind,
      method: request.method,
      title: approvalTitle(kind),
      summary: approvalSummary(kind, params),
      details,
      createdAt: new Date().toISOString(),
      expiresAt: Date.now() + APPROVAL_TIMEOUT_MS,
      canAllowRun: 'routine' in check,
      caution: 'risk' in check ? APPROVAL_RISKS[check.risk] : undefined,
    };
    const timer = setTimeout(() => this.#expire(token), APPROVAL_TIMEOUT_MS);
    timer.unref();
    const pending = { request, approval, timer, run, auditing: false, shown: false };
    this.#pending.set(token, pending);
    this.#tokenForRequest.set(request.id, token);
    this.#consider(pending, check);
  }

  #consider(pending: PendingApproval, initial?: ApprovalCheck): void {
    const { approval, run, request } = pending;
    if (pending.auditing) return;
    const params = asRecord(request.params) ?? {};
    const check = initial ?? this.#check(run, approval.kind, params);
    if (run && run.mode !== 'ask' && approval.canAllowRun && 'routine' in check && this.audit) {
      pending.auditing = true;
      void this.#auto(pending, run, check.routine, params);
    } else if (!pending.shown) {
      pending.shown = true;
      this.emit('approval', structuredClone(approval));
    }
  }

  async #auto(pending: PendingApproval, run: Run, action: string, params: Record<string, unknown>): Promise<void> {
    const { approval, request } = pending;
    const { mode, runId, projectId } = run;
    // Record the decision before sending it. Never log command arguments, diffs or answers.
    const event: AgentEvent = {
      id: randomUUID(), projectId, kind: 'approval', stage: 'code', method: 'approval/auto',
      title: '自动审批决定', timestamp: new Date().toISOString(),
      message: (mode === 'run' ? '本次允许全部' : '始终自动允许') + ' · ' + action
        + ' · ' + request.method + ' · run=' + runId + ' · turn=' + String(params.turnId)
        + ' · item=' + String(params.itemId),
    };
    try {
      await this.audit!(event);
      // The runtime, policy, target or turn can change while the log is being written.
      if (this.#pending.get(approval.token) !== pending) return;
      const check = this.#check(run, approval.kind, params);
      if (run.mode === mode && 'routine' in check && check.routine === action) {
        this.resolve(approval.token, 'accept');
        return;
      }
    } catch (error) {
      this.emit('diagnostic', 'Automatic approval failed: ' + asError(error).message);
    }
    if (this.#pending.get(approval.token) !== pending) return;
    pending.auditing = false;
    approval.canAllowRun = false;
    approval.caution = '审批记录未写入或请求范围已变化，请单独确认';
    pending.shown = true;
    this.emit('approval', structuredClone(approval));
  }

  resolve(token: string, decision: ApprovalDecision, answers?: ApprovalAnswers): void {
    const current = this.#pending.get(token);
    if (!current) throw new Error('This approval is no longer active');
    if (Date.now() >= current.approval.expiresAt) {
      this.#expire(token);
      throw new Error('请求已超时并拒绝');
    }
    const params = asRecord(current.request.params) ?? {};
    const { run, approval } = current;
    if (!['accept', 'acceptForRun', 'decline', 'cancel'].includes(decision)
      || ((decision === 'accept' || decision === 'acceptForRun') && !allowsOnce(params))) {
      throw new Error('该请求不支持此审批决定');
    }
    if (decision === 'acceptForRun' && (!approval.canAllowRun
      || !('routine' in this.#check(run, approval.kind, params)))) {
      throw new Error('该请求必须单独确认');
    }
    const response = approvalResponse(current.request, decision === 'acceptForRun' ? 'accept' : decision, answers);
    const pending = this.#take(token)!;
    try {
      this.#runtime.respondToServerRequest(pending.request.id, response);
      if (decision === 'acceptForRun' && run) this.setMode({ ...run, mode: 'run' });
    } finally {
      this.emit('closed', token);
    }
  }

  resolveFromServer(requestId: JsonRpcId): void {
    const token = this.#tokenForRequest.get(requestId);
    if (token && this.#take(token)) this.emit('closed', token);
  }

  closeAll(): void {
    this.#runs.clear();
    this.#closeProject();
  }

  #closeProject(projectId?: string): void {
    for (const token of [...this.#pending.keys()]) {
      if (projectId && this.#pending.get(token)?.approval.projectId !== projectId) continue;
      const pending = this.#take(token);
      if (!pending) continue;
      try {
        this.#runtime.respondToServerRequest(
          pending.request.id,
          approvalResponse(pending.request, 'decline'),
        );
      } catch {
        // The runtime is already closed; pending prompts are still invalidated locally.
      } finally {
        this.emit('closed', token);
      }
    }
  }

  /** Invalidates request ids without writing to a new or already failed runtime generation. */
  invalidateAll(): void {
    this.#runs.clear();
    this.emit('runs', this.runs);
    for (const token of [...this.#pending.keys()]) {
      if (this.#take(token)) this.emit('closed', token);
    }
  }

  #expire(token: string): void {
    const pending = this.#take(token);
    if (!pending) return;
    try {
      this.#runtime.respondToServerRequest(
        pending.request.id,
        approvalResponse(pending.request, 'decline'),
      );
    } catch (error) {
      this.emit('diagnostic', `Could not send expired approval response: ${asError(error).message}`);
    } finally {
      this.emit('expired', pending.approval);
      this.emit('closed', token);
    }
  }

  #take(token: string): PendingApproval | null {
    const pending = this.#pending.get(token);
    if (!pending) return null;
    clearTimeout(pending.timer);
    this.#pending.delete(token);
    if (this.#tokenForRequest.get(pending.request.id) === token) {
      this.#tokenForRequest.delete(pending.request.id);
    }
    return pending;
  }
}

function approvalKind(method: string): ApprovalKind | null {
  if (method === 'item/commandExecution/requestApproval') return 'command';
  if (method === 'item/fileChange/requestApproval') return 'file';
  if (method === 'item/permissions/requestApproval') return 'permissions';
  if (method === 'item/tool/requestUserInput' || method === 'mcpServer/elicitation/request') {
    return 'input';
  }
  return null;
}

function approvalResponse(
  request: JsonRpcServerRequest,
  decision: Exclude<ApprovalDecision, 'acceptForRun'>,
  answers?: ApprovalAnswers,
): unknown {
  if (
    request.method === 'item/commandExecution/requestApproval' ||
    request.method === 'item/fileChange/requestApproval'
  ) {
    return { decision };
  }
  if (request.method === 'item/permissions/requestApproval') {
    const requested = asRecord(request.params)?.permissions;
    const accepted = decision === 'accept';
    return {
      scope: 'turn',
      permissions: accepted && requested && typeof requested === 'object' ? requested : {},
    };
  }
  if (request.method === 'item/tool/requestUserInput') {
    return { answers: decision === 'accept' ? validatedAnswers(request.params, answers) : {} };
  }
  if (request.method === 'mcpServer/elicitation/request') {
    return { action: decision === 'cancel' ? 'cancel' : 'decline', content: null };
  }
  throw new Error(`Unsupported approval response method: ${request.method}`);
}

function validatedAnswers(params: unknown, answers: ApprovalAnswers | undefined): Record<string, { answers: string[] }> {
  const questions = asRecord(params)?.questions;
  if (!Array.isArray(questions) || questions.length === 0) return {};
  const result: Record<string, { answers: string[] }> = {};
  for (const question of questions) {
    const id = readString(asRecord(question)?.id);
    if (!id) throw new Error('Codex user-input question is missing an id');
    const values = answers?.[id];
    if (!Array.isArray(values) || values.length === 0) {
      throw new Error(`Please answer the Codex question: ${id}`);
    }
    if (values.length > 20 || values.some((value) => typeof value !== 'string' || value.length > 10_000)) {
      throw new Error(`Invalid answer for Codex question: ${id}`);
    }
    result[id] = { answers: [...values] };
  }
  return result;
}

function approvalTitle(kind: ApprovalKind): string {
  if (kind === 'command') return '允许执行命令？';
  if (kind === 'file') return '允许修改文件？';
  if (kind === 'permissions') return '允许额外权限？';
  return 'Codex 需要你的输入';
}

function approvalSummary(kind: ApprovalKind, params: Record<string, unknown>): string {
  if (kind === 'command') {
    return readString(params.command) ?? readString(params.reason) ?? 'Codex 请求运行一条命令';
  }
  if (kind === 'file') {
    if (typeof params.grantRoot === 'string') return 'Codex 请求扩大目录写入范围：' + params.grantRoot;
    return readString(params.reason) ?? 'Codex 请求修改文件，请核对下方路径';
  }
  if (kind === 'permissions') {
    return readString(params.reason) ?? 'Codex 请求扩大当前回合的访问范围';
  }
  return readString(params.message) ?? readString(params.reason) ?? '请在 Codex 任务中继续提供信息';
}

function redact(value: Record<string, unknown>): Record<string, unknown> {
  const clone = structuredClone(value);
  for (const key of Object.keys(clone)) {
    if (/token|authorization|api.?key|secret/iu.test(key)) clone[key] = '[redacted]';
  }
  return clone;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function readString(value: unknown): string | null {
  return typeof value === 'string' ? value : null;
}

function asError(value: unknown): Error {
  return value instanceof Error ? value : new Error(String(value));
}
