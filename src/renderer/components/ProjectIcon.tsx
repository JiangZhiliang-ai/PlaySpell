import React, { createContext, useContext, useEffect, useState } from 'react';

import { BRAND } from '../../shared/brand.js';
import type { ProjectIconData, ProjectRecord } from '../../shared/contracts';

export const IconRevisions = createContext<Record<string, number>>({});
const pending = new Map<string, Promise<ProjectIconData | null>>();

function fetchIcon(id: string, key: string) {
  const existing = pending.get(key);
  if (existing) return existing;
  const request = window.playspell.getProjectIcon(id).catch(() => null).finally(() => pending.delete(key));
  pending.set(key, request);
  return request;
}

export function projectInitial(name: string): string {
  const trimmed = name.trim();
  if (trimmed.length > 0) {
    const first = Array.from(trimmed)[0];
    if (first) return first.toUpperCase();
  }
  const brandFirst = Array.from(BRAND.chineseName.trim() || BRAND.productName.trim())[0];
  return (brandFirst ?? '游').toUpperCase();
}

export function initialColor(name: string): string {
  let hash = 0;
  for (const char of name.trim()) hash = (Math.imul(31, hash) + char.codePointAt(0)!) >>> 0;
  return `hsl(${hash % 360} 65% 33%)`;
}

export function ProjectIconImage({ project, className }: { project: ProjectRecord; className?: string }) {
  const revision = useContext(IconRevisions)[project.id] ?? 0;
  const { id, icon } = project;
  const key = icon?.source === 'ai'
    ? `${id}:ai:${icon.updatedAt}`
    : `${id}:preview:${project.updatedAt}:${revision}`;
  const [loaded, setLoaded] = useState<{ id: string; data: ProjectIconData } | null>(null);

  useEffect(() => {
    let alive = true;
    void fetchIcon(id, key).then(data => {
      if (alive) setLoaded(data ? { id, data } : null);
    });
    return () => { alive = false; };
  }, [key, id]);

  // Keep the current game's artwork visible during the handoff to its new icon.
  if (loaded?.id === id) {
    return <img className={className} data-source={loaded.data.source} src={loaded.data.dataUrl}
      alt="" draggable={false} onError={() => setLoaded(null)} />;
  }
  return (
    <span className={`${className ?? ''} project-icon-fallback`.trim()} aria-hidden="true"
      style={{ background: initialColor(project.name), color: '#fff' }}>
      {projectInitial(project.name)}
    </span>
  );
}
