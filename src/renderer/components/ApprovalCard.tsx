import { Clock3, ShieldAlert, ShieldCheck } from 'lucide-react';
import React, { useEffect, useId, useRef, useState } from 'react';

import type { ApprovalAnswers, ApprovalDecision, ApprovalRequest } from '../../shared/contracts';
import { Modal } from './Modal';
import './approvalCard.css';

export interface ApprovalCardProps {
  approval: ApprovalRequest;
  pendingCount: number;
  onResolve: (token: string, decision: ApprovalDecision, answers?: ApprovalAnswers) => Promise<void>;
  placement?: 'inline' | 'floating';
}

const COPY = {
  command: { title: '允许执行命令？', description: '制作助手需要运行一条命令。', details: '查看具体命令' },
  file: { title: '允许修改文件？', description: '制作助手请求更改文件。', details: '查看涉及的文件' },
  permissions: { title: '允许扩大访问范围？', description: '额外权限仅在当前步骤内有效。', details: '查看请求的权限' },
  input: { title: '需要你补充信息', description: '请补充信息，帮助制作继续。', details: '查看请求详情' },
};

export function isCautionApproval(approval: ApprovalRequest): boolean {
  // Questions carry a caution because they need a human response.
  return approval.kind !== 'input' && (Boolean(approval.caution) || approval.canAllowRun !== true);
}

export function ApprovalCard(props: ApprovalCardProps) {
  return <ApprovalCardContent key={props.approval.token} {...props} />;
}

function ApprovalCardContent({ approval, pendingCount, onResolve, placement = 'inline' }: ApprovalCardProps) {
  const [now, setNow] = useState(Date.now);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const resolving = useRef(false);
  const rejectButton = useRef<HTMLButtonElement>(null);
  const titleId = useId();
  const caution = isCautionApproval(approval);
  const copy = COPY[approval.kind];
  const remaining = Math.max(0, Math.ceil((approval.expiresAt - now) / 1000));
  const expired = remaining === 0;
  const questions = readQuestions(approval);
  const input = approval.kind === 'input';
  const choices = approval.details.availableDecisions;
  const canAccept = !input && (choices == null || (Array.isArray(choices) && choices.includes('accept')));
  const hasAnswers = questions.length > 0 && questions.every(question => answers[question.id]?.trim());
  const rejectDecision = input && questions.length > 0 ? 'cancel'
    : Array.isArray(choices) && !choices.includes('decline') && choices.includes('cancel')
    ? 'cancel' : 'decline';
  const batch = !caution && canAccept && approval.canAllowRun;
  const actionsDisabled = busy || expired;

  useEffect(() => {
    // The approval broker owns expiry and sends the rejection even with no renderer.
    function updateClock() {
      setNow(Date.now());
    }
    const interval = window.setInterval(updateClock, 1000);
    const deadline = window.setTimeout(updateClock, Math.max(0, approval.expiresAt - Date.now()));
    return () => {
      window.clearInterval(interval);
      window.clearTimeout(deadline);
    };
  }, [approval.expiresAt]);

  async function resolve(decision: ApprovalDecision, payload?: ApprovalAnswers) {
    if (resolving.current || Date.now() >= approval.expiresAt) return;
    resolving.current = true;
    setBusy(true);
    setError('');
    try {
      await onResolve(approval.token, decision, payload);
    } catch {
      setError('暂时无法提交，请重试。');
    } finally {
      resolving.current = false;
      setBusy(false);
    }
  }

  function handleShortcuts(event: React.KeyboardEvent) {
    if (event.defaultPrevented || event.nativeEvent.isComposing || event.repeat || actionsDisabled) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      void resolve(rejectDecision);
    }
    if (batch && event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
      event.preventDefault();
      event.stopPropagation();
      void resolve('acceptForRun');
    }
  }

  const status = expired ? (
    <p role="status" className="sp-approval-card__expired">请求已超时，已安全拒绝。</p>
  ) : (
    <div className="sp-approval-card__status">
      <span>{pendingCount} 项待处理</span>
      <span className="sp-approval-card__clock" data-urgent={remaining <= 20} role="timer">
        <Clock3 size={14} aria-hidden="true" />
        <time>{String(Math.floor(remaining / 60)).padStart(2, '0')}:{String(remaining % 60).padStart(2, '0')}</time> 后拒绝
      </span>
    </div>
  );

  const actions = !expired && (
    <div className="sp-approval-card__actions">
      {caution && canAccept && <button className="sp-button" type="button" disabled={actionsDisabled} onClick={() => void resolve('accept')}>仅本次允许</button>}
      <button
        className={`sp-button${caution ? ' sp-approval-card__safe' : ''}`}
        type="button"
        ref={rejectButton}
        disabled={actionsDisabled}
        onClick={() => void resolve(rejectDecision)}
      >
        {caution ? '安全拒绝（推荐）' : input ? (questions.length ? '不提供回答' : '拒绝请求') : '拒绝'}
      </button>
      {!caution && canAccept && <button className="sp-button" type="button" disabled={actionsDisabled} onClick={() => void resolve('accept')}>允许一次</button>}
      {batch && (
        <button className="sp-button sp-button--primary" type="button" aria-keyshortcuts="Meta+Enter Control+Enter"
          title="在卡片内按 ⌘ 或 Ctrl 加回车" disabled={actionsDisabled} onClick={() => void resolve('acceptForRun')}>
          本轮都允许
        </button>
      )}
      {questions.length > 0 && (
        <button className="sp-button sp-button--primary" type="button" disabled={actionsDisabled || !hasAnswers}
          onClick={() => void resolve('accept', Object.fromEntries(questions.map(question => [question.id, [answers[question.id]!]])))}>
          提交回答
        </button>
      )}
      {input && !questions.length && (
        <button className="sp-button" type="button" disabled={actionsDisabled} onClick={() => void resolve('cancel')}>取消</button>
      )}
    </div>
  );

  const content = (
    <div className="sp-approval-card__body" onKeyDown={handleShortcuts}>
      {status}
      {!expired && (
        <>
          <p>{copy.description}</p>
          {caution && approval.caution && <p className="sp-approval-card__caution">{approval.caution}</p>}
          {batch && <p>本轮仅自动允许已核实的项目内常规操作。</p>}
          <RequestDetails approval={approval} label={copy.details} expanded={caution} />
          {questions.map(question => (
            <fieldset key={question.id} disabled={busy} className="sp-approval-card__question">
              <legend>{question.header && <small>{question.header}</small>}{question.question}</legend>
              {question.options.map(option => (
                <label key={option.label}>
                  <input type="radio" name={`${titleId}-${question.id}`} value={option.label}
                    checked={answers[question.id] === option.label}
                    onChange={() => setAnswers(current => ({ ...current, [question.id]: option.label }))} />
                  <span>{option.label}{option.description && <small>{option.description}</small>}</span>
                </label>
              ))}
              {(!question.options.length || question.isOther) && (
                <label className="sp-approval-card__answer">
                  <span>{question.options.length ? '其他回答' : '你的回答'}</span>
                  <input className="sp-input" type={question.isSecret ? 'password' : 'text'} autoComplete="off" maxLength={10_000}
                    value={question.options.some(option => option.label === answers[question.id]) ? '' : answers[question.id] ?? ''}
                    onChange={event => setAnswers(current => ({ ...current, [question.id]: event.target.value }))} />
                </label>
              )}
            </fieldset>
          ))}
          {actions}
          {error && <p role="alert">{error}</p>}
        </>
      )}
    </div>
  );

  if (caution) {
    return (
      <Modal
        eyebrow="安全确认"
        title={copy.title}
        description="这项请求需要你亲自确认。"
        className="sp-theme sp-approval-card sp-approval-card--caution"
        backdropClassName="sp-approval-backdrop"
        initialFocusRef={rejectButton}
      >
        {content}
      </Modal>
    );
  }

  return (
    <section className={`sp-theme sp-approval-card sp-approval-card--${placement}`} aria-labelledby={titleId}>
      <h3 id={titleId}>{input ? <ShieldAlert size={16} aria-hidden="true" /> : <ShieldCheck size={16} aria-hidden="true" />}{copy.title}</h3>
      {content}
    </section>
  );
}

function RequestDetails({ approval, label, expanded }: { approval: ApprovalRequest; label: string; expanded: boolean }) {
  const { details } = approval;
  const network = record(details.networkApprovalContext);
  const permissions = record(details.permissions ?? details.additionalPermissions);
  const files = record(permissions.fileSystem);
  const rows: Array<[string, string[]]> = [
    ['命令', strings(details.command)],
    ['执行目录', strings(details.cwd)],
    ['修改文件', Array.isArray(details.files) ? details.files.flatMap(file => strings(record(file).path)) : []],
    ['请求写入的目录', strings(details.grantRoot)],
    ['联网目标', strings(network.host)],
    ['读取范围', strings(files.read)],
    ['写入范围', strings(files.write)],
    ['网络访问', record(permissions.network).enabled === true ? ['请求联网'] : []],
    ['请求说明', strings(details.reason ?? details.message)],
  ];
  const visible = rows.filter(([, values]) => values.length);
  if (!visible.length) return null;
  return (
    <details className="sp-approval-card__details" open={expanded}>
      <summary>{label}</summary>
      <dl>
        {visible.map(([title, values]) => (
          <div key={title}><dt>{title}</dt>{values.map((value, index) => <dd key={index}>{value}</dd>)}</div>
        ))}
      </dl>
    </details>
  );
}

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function strings(value: unknown): string[] {
  return (Array.isArray(value) ? value : [value]).filter((entry): entry is string => typeof entry === 'string' && entry.length > 0);
}

function readQuestions(approval: ApprovalRequest) {
  const questions = approval.details.questions;
  if (approval.method !== 'item/tool/requestUserInput' || !Array.isArray(questions)) return [];
  return questions.flatMap(value => {
    const { id, header, question, isSecret, isOther, options } = record(value);
    if (typeof id !== 'string' || typeof header !== 'string' || typeof question !== 'string') return [];
    return [{
      id, header, question, isSecret: isSecret === true, isOther: isOther === true,
      options: (Array.isArray(options) ? options : []).flatMap(value => {
        const { label, description } = record(value);
        return typeof label === 'string' && typeof description === 'string' ? [{ label, description }] : [];
      }),
    }];
  });
}
