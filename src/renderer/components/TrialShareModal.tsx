import { Check, Copy, ExternalLink, Link2, LoaderCircle, RotateCw } from 'lucide-react';
import React, { useRef, useState } from 'react';

import type { ProjectRecord, TrialShareStatus } from '../../shared/contracts';
import { Modal } from './Modal';
import './trialShare.css';

interface TrialShareModalProps {
  project: ProjectRecord;
  result?: TrialShareStatus;
  error?: string;
  onRetry: () => void;
  onClose: () => void;
}

export function TrialShareModal({ project, result, error, onRetry, onClose }: TrialShareModalProps) {
  return (
    <Modal eyebrow="" title="分享试玩" description={project.name} className="trial-share-modal" onClose={onClose}>
      {result ? (
        <TrialLink result={result} />
      ) : error ? (
        <div className="trial-share-error">
          <p role="alert">{error}</p>
          <button type="button" className="primary-button trial-share-retry" onClick={onRetry}>
            <RotateCw size={16} aria-hidden="true" /> 重新分享
          </button>
        </div>
      ) : (
        <div className="trial-share-pending" role="status">
          <LoaderCircle size={20} aria-hidden="true" />
          <span>正在生成试玩链接，完成后会自动复制…</span>
        </div>
      )}
    </Modal>
  );
}

function TrialLink({ result }: { result: TrialShareStatus }) {
  const [copyState, setCopyState] = useState<'initial' | 'copied' | 'failed'>('initial');
  const input = useRef<HTMLInputElement>(null);
  const copied = copyState === 'initial' ? result.copied : copyState === 'copied';
  const expires = new Date(result.expiresAt).toLocaleString('zh-CN', {
    month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false,
  });

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(result.publicUrl);
      setCopyState('copied');
    } catch {
      input.current?.select();
      setCopyState('failed');
    }
  }

  return (
    <div className="trial-share-result">
      <h3 role="status">
        {copied ? <Check size={18} aria-hidden="true" /> : <Link2 size={18} aria-hidden="true" />}
        {copied ? '试玩链接已复制' : '试玩链接已生成'}
      </h3>
      <div className="trial-share-controls">
        <input
          ref={input}
          className="trial-share-url"
          aria-label="试玩链接"
          value={result.publicUrl}
          readOnly
          onFocus={event => event.currentTarget.select()}
        />
        <button type="button" className="primary-button trial-share-copy" onClick={copyLink}>
          <Copy size={15} aria-hidden="true" /> {copyState === 'copied' ? '已复制' : '复制链接'}
        </button>
      </div>
      {!copied && <p role="alert">自动复制失败，请选中链接手动复制。</p>}
      <p>拿到链接的人都能直接玩，链接有效至 <time dateTime={result.expiresAt}>{expires}</time>。</p>
      <a className="trial-share-open" href={result.publicUrl} target="_blank" rel="noopener noreferrer">
        打开试玩页 <ExternalLink size={14} aria-hidden="true" />
      </a>
    </div>
  );
}
