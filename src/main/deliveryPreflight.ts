import { readGameplayPlaytestManifest } from './gameplayExperienceEvaluator.js';
import { verifyWebProductionBuild } from './webProductionBuild.js';
import type { GameEngine } from '../shared/contracts.js';

export interface DeliveryCorrection {
  kind: 'rebuild' | 'configure';
  detail: string;
}

// Read-only. Only the sandboxed writer thread may run a project's build.
export async function deliveryPreflight(
  root: string, engine: GameEngine, onWebBuildReady?: () => void,
): Promise<DeliveryCorrection | null> {
  if (engine === 'web') {
    const build = await verifyWebProductionBuild(root);
    if (build.stale) return { kind: 'rebuild', detail: build.detail };
    if (!build.ok) return null; // Missing or unsafe output belongs to the regular delivery gate.
  }
  try {
    const manifest = await readGameplayPlaytestManifest(root);
    if (manifest.engine !== engine) throw new Error('playtest.engine 应为 ' + engine);
  } catch (error) {
    return { kind: 'configure', detail: String(error).slice(0, 600) };
  }
  if (engine === 'web') onWebBuildReady?.();
  return null;
}

export function exampleManifest(engine: GameEngine = 'web') {
  const codes = { start: 'Enter', move: 'ArrowRight', primary: 'Space', pause: 'Escape', restart: 'KeyR' };
  const ids = ['ready', 'begin', 'right', 'use', 'freeze', 'resume', 'reset'];
  const visible = { kind: 'canvas-not-blank', description: 'Game visible' };
  return {
    schemaVersion: 1, updatedAt: '2026-01-01T00:00:00Z', engine,
    entrypoint: { path: engine === 'web' ? 'dist/index.html' : 'build/web/index.html', readyTimeoutMs: 10000 },
    actions: Object.fromEntries(Object.entries(codes).map(([action,code]) =>
      [action, { inputs: [{ type: 'key', code, holdMs: action === 'move' ? 500 : 60 }] }])),
    journey: ['launch','start','move','primary','pause','pause','restart'].map((action,i) => ({
      id: ids[i], action, inputs: [], capture: ids[i] + '.png',
      observe: i ? [{ kind: 'screen-change', description: ids[i], baselineStepId: ids[i - 1] }] : [visible],
    })),
    success: [visible], limits: { maxRunMs: 90000, stepTimeoutMs: 10000 },
  };
}
