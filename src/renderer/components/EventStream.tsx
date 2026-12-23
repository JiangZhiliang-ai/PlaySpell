import React, { useEffect, useRef, useState } from 'react';
import { Copy, Terminal } from 'lucide-react';
import type { AgentEvent, ProjectRecord } from '../../shared/contracts';
import { translateProgress } from '../progressTranslator';
import './humanProgress.css';

interface EventStreamProps {
  project: ProjectRecord;
  events: readonly AgentEvent[];
}

// Transitional entry point for the original workbench, which mounts its own design card.
export function EventStream({ project, events }: EventStreamProps) {
  const progress = translateProgress({ ...project, events });
  return (
    <div className="sp-progress sp-theme">
      <div className="sp-narrative">
        <details>
          <summary>初始创意</summary>
          {project.idea}
        </details>
        <p className="sp-action" role="status">
          {progress.action}
        </p>
      </div>
      <TechnicalLogDrawer key={project.id} events={events} run={progress.events} />
    </div>
  );
}

const filters = ['全部', '命令与工具', '文件变更', '异常'] as const;
type Filter = (typeof filters)[number];
function exceptional(e: AgentEvent) {
  return e.kind === 'error' || /\/(failed|expired|exhausted)$/.test(e.method ?? '');
}

export function TechnicalLogDrawer({
  events,
  run = events,
  locateError = 0,
}: {
  events: readonly AgentEvent[];
  run?: readonly AgentEvent[];
  locateError?: number;
}) {
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState<Filter>('全部');
  const [copy, setCopy] = useState('');
  const log = useRef<HTMLDivElement>(null);
  const error = [...run].reverse().find(exceptional);
  const auto = run.filter((e) => e.method === 'approval/auto');
  useEffect(() => {
    if (!locateError) return;
    setFilter(error ? '异常' : '全部');
    setOpen(true);
    const frame = requestAnimationFrame(() => {
      const target =
        log.current?.querySelector<HTMLElement>('[data-error=true]') ?? log.current?.lastElementChild;
      target?.scrollIntoView({ block: 'start' });
    });
    return () => cancelAnimationFrame(frame);
  }, [locateError, error?.id]);

  async function copyAll() {
    try {
      await navigator.clipboard.writeText(events.map((e) => JSON.stringify(e)).join('\n'));
      setCopy('已复制全部日志');
    } catch {
      setCopy('无法复制，请选中文字后手动复制');
    }
  }

  return (
    <section className="sp-log">
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}>
        <Terminal size={14} />
        技术详情 ({events.length}) {open ? '收起' : '展开'}
      </button>
      {open && (
        <div className="sp-log-body">
          <div>
            {filters.map((f) => (
              <button type="button" key={f} aria-pressed={filter === f} onClick={() => setFilter(f)}>
                {f}
              </button>
            ))}
          </div>
          <button type="button" onClick={copyAll}>
            <Copy size={13} />
            复制诊断日志
          </button>
          <span role="status">{copy}</span>
          <div ref={log} className="sp-records">
            {auto.length > 0 && (
              <details>
                <summary>本轮已自动放行 {auto.length} 项沙箱内安全操作</summary>
                {auto.map((e) => (
                  <pre key={e.id}>
                    {e.timestamp} {e.message}
                  </pre>
                ))}
              </details>
            )}
            {events
              .filter(
                (e) =>
                  filter === '全部' ||
                  (filter === '异常'
                    ? exceptional(e)
                    : filter === '文件变更'
                      ? e.kind === 'file'
                      : e.kind === 'tool'),
              )
              .map((e) => (
                <article key={e.id} data-error={error?.id === e.id}>
                  <time>{e.timestamp}</time> {e.method}
                  <br />
                  {e.title}
                  <pre>{e.message}</pre>
                </article>
              ))}
          </div>
        </div>
      )}
    </section>
  );
}
