import React, { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Check, Circle, Sparkles } from 'lucide-react';
import type { AgentEvent, ProjectRecord } from '../../shared/contracts';
import { DESIGN_CARD_FIELDS, DESIGN_CARD_KEYS, type DesignCard } from '../../shared/designCard';
import { scoreOf, translateProgress } from '../progressTranslator';
import { Elapsed } from '../ui';
import { DesignCardPanel } from './DesignCardPanel';
import { TechnicalLogDrawer } from './EventStream';
import './humanProgress.css';

interface Props {
  project: ProjectRecord;
  events: readonly AgentEvent[];
  fastDemo?: boolean;
  provisionalBuild?: boolean;
  approval?: ReactNode;
  onRetry?: () => void;
  onOpenSettings?: () => void;
  onDesignPendingChange?: (pending: boolean) => void;
  onSuggest?: (text: string) => void;
}

function PlanSummary({ card }: { card?: DesignCard }) {
  return card ? (
    <details>
      <summary>已采用的设计方案</summary>
      {DESIGN_CARD_KEYS.map((key) => (
        <p key={key}>
          <b>{DESIGN_CARD_FIELDS[key]}</b>　{card[key]}
        </p>
      ))}
    </details>
  ) : null;
}

function Version({ events, number }: { events: AgentEvent[]; number: number }) {
  const request = events.find(
    (e) => e.method === 'harness/user-request' || (e.kind === 'user' && !e.method),
  )?.message;
  const start = events.find((e) => e.method === 'harness/run/started') ?? events[0];
  const end = events.find((e) => e.method === 'harness/run/delivery-verified');
  const score = scoreOf(events);
  return (
    <article className="sp-version">
      {number > 1 && request && (
        <p>{request.startsWith('重新生成并完整接入素材工单') ? '重新制作素材' : '你说　' + request}</p>
      )}
      <strong>
        第 {number} 版已{number === 1 ? '完成' : '更新'}
      </strong>
      <small>
        <Elapsed start={start?.timestamp} end={end?.timestamp} running={false} />
      </small>
      {score !== undefined && <div>自动试玩体检 {score} 分</div>}
      {events.length > 0 && <TechnicalLogDrawer events={events} />}
    </article>
  );
}

export function HumanProgressPanel({
  project,
  events,
  fastDemo,
  provisionalBuild,
  approval,
  onRetry,
  onOpenSettings,
  onSuggest,
  onDesignPendingChange,
}: Props) {
  const [pending, setPending] = useState(false);
  const [locate, setLocate] = useState(0);
  useEffect(() => {
    onDesignPendingChange?.(pending && project.status === 'running');
  }, [pending, project.status, onDesignPendingChange]);
  const progress = useMemo(
    () =>
      translateProgress({
        ...project,
        events,
        fastDemo,
        provisionalBuild,
        designPending: pending,
      }),
    [project, events, fastDemo, provisionalBuild, pending],
  );
  const { runs, steps, action, phase, failed, serviceIssue, attempts, milestones } = progress;
  const complete = project.status === 'completed';
  const running = project.status === 'running';
  const versions = runs.filter(
    (run) =>
      run === progress.events ? complete : run.some((e) => e.method === 'harness/run/delivery-verified'),
  );
  const card = [...events].reverse().find((e) => e.designCard)?.designCard;
  const engineNotice = project.engineFallbackReason ?? (
    project.engine === 'godot' && project.enginePreference === 'auto'
      ? events.find(event => event.method === 'engine-advisor/selected')?.message
      : undefined
  );
  return (
    <section className="sp-progress sp-theme" aria-label={complete ? '版本记录' : '制作进度'}>
      <div className="sp-narrative">
        {engineNotice ? <p className="sp-engine-notice" role="status">{engineNotice}</p> : null}
        {failed && (
          <div className="sp-failure" role="alert">
            <strong>{action}</strong>
            {serviceIssue && onOpenSettings && (
              <button type="button" onClick={onOpenSettings}>
                打开设置检查额度
              </button>
            )}
            {onRetry && (
              <button type="button" onClick={onRetry}>
                换个简单思路重试
              </button>
            )}
            <button type="button" onClick={() => setLocate((n) => n + 1)}>
              查看具体报错详情
            </button>
          </div>
        )}
        <details>
          <summary>初始创意 · {project.engine === 'godot' ? '立体游戏引擎' : '网页游戏引擎'}</summary>
          {project.idea}
        </details>
        {complete && <PlanSummary card={card} />}
        {versions.map((run, i) => (
          <Version key={run[0]?.id ?? i} events={run} number={i + 1} />
        ))}
        {running && versions.length > 0 && <strong>正在制作第 {versions.length + 1} 版</strong>}
        {!complete && (
          <>
            {progress.events.some((e) => e.method === 'approval/expired') && (
              <p role="status">有一项权限请求超时未确认，已自动安全拒绝。</p>
            )}
            {!running && !failed && <p>{action}</p>}
            <ol>
              {steps.map((step, i) => (
                <li key={step.key} data-phase={step.key} aria-current={step.active ? 'step' : undefined}>
                  <span className="sp-dot">{step.done ? <Check size={15} /> : <Circle size={13} />}</span>
                  <strong>
                    {i + 1}. {step.title}
                  </strong>
                  <small>
                    {step.done ? (
                      <Elapsed start={step.startedAt} end={step.endedAt} running={false} />
                    ) : (
                      step.estimate
                    )}
                  </small>
                  {step.key === 'plan' && (
                    <>
                      {running && (
                        <DesignCardPanel
                          key={project.id}
                          projectId={project.id}
                          onPendingChange={setPending}
                        />
                      )}
                      <PlanSummary card={progress.events.find((e) => e.designCard)?.designCard} />
                    </>
                  )}
                  {step.active && (
                    <>
                      {phase === 'make' && (
                        <div className="sp-milestones">
                          {milestones.map((m) => (
                            <div key={m.label}>
                              {m.done ? (
                                <Check size={14} aria-label="已完成" />
                              ) : (
                                <Circle size={11} aria-label="待确认" />
                              )}
                              {m.label}
                            </div>
                          ))}
                          本步完成后即可抢先试玩
                        </div>
                      )}
                      {phase === 'repair' && <div>正在自动微调 {attempts || 1}/3</div>}
                      <p className="sp-action" role="status">
                        {action}
                      </p>
                      <small>
                        <Elapsed start={step.startedAt} running />
                      </small>
                    </>
                  )}
                </li>
              ))}
            </ol>
          </>
        )}
        {complete && onSuggest && (
          <div className="sp-suggest">
            <strong>
              <Sparkles size={15} /> 试试这样改
            </strong>
            {['降低一点前两关难度', '换更欢快的音效'].map((text) => (
              <button type="button" key={text} onClick={() => onSuggest(text)}>
                {text}
              </button>
            ))}
          </div>
        )}
      </div>
      {!complete && (
        <TechnicalLogDrawer key={project.id} events={events} run={progress.events} locateError={locate} />
      )}
      {approval}
    </section>
  );
}
