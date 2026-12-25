import React, { useEffect, useState } from 'react';
import {
  DESIGN_CARD_FIELDS,
  DESIGN_CARD_KEYS,
  DESIGN_CARD_MAX_LENGTH,
  validateDesignCard,
  type DesignCardDecision,
  type PendingDesignCard,
} from '../../shared/designCard';
import './designCardPanel.css';

export function DesignCardPanel({
  projectId,
  onPendingChange,
}: {
  projectId: string;
  onPendingChange?: (pending: boolean) => void;
}) {
  const [pending, setPending] = useState<PendingDesignCard | null>(null);

  useEffect(() => {
    let current = true;
    let receivedUpdate = false;
    const unsubscribe = window.playspell.onDesignCardChanged((changedProjectId, card) => {
      if (changedProjectId !== projectId) return;
      receivedUpdate = true;
      setPending(card);
    });
    void window.playspell
      .getDesignCard(projectId)
      .then((card) => {
        if (current && !receivedUpdate) setPending(card);
      })
      .catch(() => undefined);
    return () => {
      current = false;
      unsubscribe();
    };
  }, [projectId]);

  useEffect(() => onPendingChange?.(!!pending), [pending, onPendingChange]);

  return pending ? <DesignCardEditor key={pending.id} pending={pending} /> : null;
}

function DesignCardEditor({ pending }: { pending: PendingDesignCard }) {
  const [draft, setDraft] = useState(pending.card);
  const [now, setNow] = useState(Date.now);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const seconds = Math.max(0, Math.ceil((pending.deadline - now) / 1_000));
  const validDraft = validateDesignCard(draft);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 250);
    return () => window.clearInterval(timer);
  }, []);

  async function decide(decision: DesignCardDecision) {
    setBusy(true);
    setError('');
    try {
      await window.playspell.decideDesignCard(pending.projectId, pending.id, decision);
    } catch {
      setError('方案未能提交，请确认剩余时间和填写内容。');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="design-card-panel" aria-labelledby="design-card-heading">
      <div className="sp-deadline" aria-hidden="true">
        <i
          style={{
            transform: `scaleX(${Math.max(0, Math.min(1, (pending.deadline - now) / (pending.editing ? 60000 : 10000)))})`,
          }}
        />
      </div>
      <header>
        <strong id="design-card-heading">制作前确认方案</strong>
        <small>{seconds} 秒后按原方案开始制作</small>
      </header>
      <dl>
        {DESIGN_CARD_KEYS.map((key) => (
          <div key={key}>
            <dt>
              <label htmlFor={pending.editing ? `design-card-${key}` : undefined}>
                {DESIGN_CARD_FIELDS[key]}
              </label>
            </dt>
            <dd>
              {pending.editing ? (
                <textarea
                  id={`design-card-${key}`}
                  rows={2}
                  maxLength={DESIGN_CARD_MAX_LENGTH}
                  value={draft[key]}
                  onChange={(event) => setDraft({ ...draft, [key]: event.target.value })}
                />
              ) : (
                pending.card[key]
              )}
            </dd>
          </div>
        ))}
      </dl>
      {pending.editing && !validDraft ? <small>每项填写 1–2 行，最多 120 字符。</small> : null}
      {error ? <small role="alert">{error}</small> : null}
      <footer>
        <button
          type="button"
          className="sp-button"
          disabled={busy}
          onClick={() => void decide({ action: 'skip' })}
        >
          {pending.editing ? '采用原方案' : '跳过'}
        </button>
        {pending.editing ? null : (
          <button
            type="button"
            className="sp-button"
            disabled={busy}
            onClick={() => void decide({ action: 'edit' })}
          >
            微调方案
          </button>
        )}
        <button
          type="button"
          className="sp-button sp-button--primary"
          disabled={busy || !validDraft}
          onClick={() => validDraft && void decide({ action: 'accept', card: validDraft })}
        >
          {pending.editing ? '保存并制作' : '确认开做'}
        </button>
      </footer>
    </section>
  );
}
