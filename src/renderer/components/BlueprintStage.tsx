import React, { useId } from 'react';
import { Image, Music, Shapes, Timer } from 'lucide-react';
import type { GameAssetRecord } from '../../shared/contracts';
import type { HumanProgress } from '../progressTranslator';
import { assetPreviewUrl, Elapsed } from '../ui';
import './blueprintStage.css';

interface Props {
  progress: HumanProgress;
  assets?: readonly GameAssetRecord[];
  previewUrl?: string;
  running?: boolean;
}

export function BlueprintStage({ progress, assets = [], previewUrl = '', running = true }: Props) {
  const clip = useId();
  const { phase, action, steps, startedAt, moduleCount } = progress;
  const step = steps.find((s) => s.key === phase)!;
  const current = assets.filter(
    (a) => startedAt && Date.parse(a.createdAt) >= Date.parse(startedAt) && a.source !== 'imported',
  );
  const images = current
    .filter((a) => a.kind === 'image' && a.source === 'generated')
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  const audio = current.filter((a) => a.kind === 'audio').length;
  const cards = previewUrl ? images.slice(0, 3).reverse() : [];
  return (
    <section className="sp-blueprint" data-phase={phase} data-still={!running} aria-label="游戏蓝图">
      <svg
        viewBox="0 0 560 340"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <defs>
          <clipPath id={clip}>
            <rect width="140" height="126" rx="12" />
          </clipPath>
        </defs>
        <rect x="88" y="38" width="384" height="240" rx="24" fill="var(--sp-surface)" fillOpacity=".78" />
        <path className="bp-lock" d="M75 52V25h27m356 0h27v27M75 264v27h27m356 0h27v-27" />
        <path d="M260 50h40M260 266h40" opacity=".5" strokeWidth="4" />
        {phase === 'plan' ? (
          <>
            {[0, 1, 2].map((i) => (
              <path
                key={i}
                className="bp-wave"
                opacity={1 - i * 0.25}
                d={`M15 158 q30 ${55 - i * 60} 60 0 t60 0 t60 0 t60 0 L280 158`}
              />
            ))}
            <g className="bp-nodes" strokeWidth="3">
              <path d="M280 78l22 22-22 22-22-22z" />
              <circle cx="280" cy="158" r="15" fill="currentColor" />
              <path d="M270 194h20v14h14v20h-14v14h-20v-14h-14v-20h14z" />
              <path d="M380 130l8 19 20 2-15 14 4 20-17-10-18 10 4-20-15-14 21-2z" />
            </g>
          </>
        ) : phase === 'done' ? (
          <>
            <circle cx="280" cy="158" r="68" fill="var(--sp-playable-soft)" />
            <path d="M248 158l22 22 43-46" strokeWidth="10" />
          </>
        ) : (
          <>
            <g className="bp-floor" opacity=".38">
              <path d="M105 200h350M105 214h350M105 233h350M114 252h332" />
              {Array.from({ length: 9 }, (_, i) => (
                <path key={i} d={`M${136 + i * 36} 200l${(i - 4) * 6} 52`} />
              ))}
            </g>
            <circle cx="151" cy="158" r="35" fill="var(--sp-surface)" />
            <circle className="bp-stick" cx="143" cy="150" r="17" fill="currentColor" />
            <rect x="363" y="60" width="86" height="28" rx="14" fill="var(--sp-surface)" />
            <path d="M379 74h6m10 0h6m10 0h6m10 0h6" strokeWidth="6" />
            {[18, 36, 52, 30, 20].map((h, i) => (
              <path
                className="bp-bar"
                key={i}
                strokeWidth="6"
                style={{ animationDelay: -i * 0.18 + 's' }}
                d={`M${394 + i * 11} ${158 - h / 2}v${h}`}
              />
            ))}
            {phase === 'repair' ? (
              <>
                <rect x="244" y="115" width="72" height="72" rx="10" strokeDasharray="5 5" />
                <rect className="bp-fit" x="244" y="115" width="72" height="72" rx="10" />
                <circle
                  className="bp-valid"
                  cx="280"
                  cy="151"
                  r="10"
                  fill="var(--sp-playable)"
                  stroke="none"
                />
                <path className="bp-scan" d="M100 70h360" strokeWidth="6" />
              </>
            ) : cards.length ? (
              cards.map((a, i) => (
                <g
                  key={a.id + previewUrl}
                  transform={`translate(${210 + (i - cards.length + 1) * 22} 88) rotate(${(i - cards.length + 1) * 6} 70 63)`}
                >
                  <g className="bp-card">
                    <rect x="-4" y="-4" width="148" height="134" rx="16" fill="white" stroke="none" />
                    <image
                      href={assetPreviewUrl(previewUrl, a.relativePath)}
                      width="140"
                      height="126"
                      preserveAspectRatio="xMidYMid slice"
                      clipPath={`url(#${clip})`}
                      onError={(e) => e.currentTarget.parentElement?.setAttribute('visibility', 'hidden')}
                    />
                  </g>
                </g>
              ))
            ) : (
              <g strokeWidth="3">
                <path d="M280 92l57 32v64l-57 32-57-32v-64z" fill="var(--sp-surface)" />
                <path d="M223 124l57 32 57-32m-57 32v64" fill="currentColor" fillOpacity=".18" />
                <path d="M223 124l57 32v64l-57-32z" fill="currentColor" fillOpacity=".38" />
              </g>
            )}
            {phase === 'test' && (
              <g>
                {['W', 'A', 'S', 'D', ''].map((key, i) => (
                  <g key={key} transform={`translate(${188 + 44 * i} 307)`}>
                    <rect
                      className="bp-key"
                      style={{ animationDelay: i * 0.36 + 's' }}
                      x="-17"
                      y="-17"
                      width="34"
                      height="34"
                      rx={key ? 8 : 17}
                      fill="var(--sp-surface)"
                    />
                    {key ? (
                      <text y="5" textAnchor="middle" fill="var(--sp-text-primary)" stroke="none">
                        {key}
                      </text>
                    ) : (
                      <circle className="bp-ring" r="12" />
                    )}
                  </g>
                ))}
              </g>
            )}
          </>
        )}
      </svg>
      <strong role="status">{action}</strong>
      <div>
        {running && (
          <span>
            <Timer size={14} />
            <Elapsed start={step.startedAt} running />
            {step.startedAt && step.estimate && ' · '}
            {step.estimate}
          </span>
        )}
        {images.length > 0 && (
          <span>
            <Image size={14} />
            美术 ×{images.length}
          </span>
        )}
        {audio > 0 && (
          <span>
            <Music size={14} />
            声音 ×{audio}
          </span>
        )}
        {moduleCount > 0 && (
          <span>
            <Shapes size={14} />
            玩法模块 ×{moduleCount}
          </span>
        )}
      </div>
    </section>
  );
}
