import { EventEmitter } from 'node:events';
import { link, mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createContext, runInContext, runInNewContext } from 'node:vm';
import { PlaytestClock } from './playtestClock.js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  GameplayExperienceEvaluator,
  groupControlWarnings,
  inspectControlLayouts,
  sampleGameAudio,
  probeGameAudio,
  archiveLatestGameplayExperienceReport,
  parseLoopbackPreviewUrl,
  parseGameplayPlaytestManifest,
  readLatestGameplayExperienceReport,
  sampledBitmapDifference,
  compareControlFrames,
  type GameplayBrowserWindow,
  type GameplayBrowserWindowFactory,
  type GameplayCapturedImage,
  type GameplaySurfaceSnapshot,
  type GameplayWebContents,
} from './gameplayExperienceEvaluator.js';

const temporaryRoots: string[] = [];

afterEach(async () => {
  await Promise.all(temporaryRoots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

describe('gameplay experience pure checks', () => {
  it('allows only credential-free HTTP loopback preview URLs', () => {
    expect(parseLoopbackPreviewUrl('http://127.0.0.1:43123/').origin).toBe('http://127.0.0.1:43123');
    expect(parseLoopbackPreviewUrl('http://localhost:9000/game').pathname).toBe('/game');
    expect(() => parseLoopbackPreviewUrl('https://127.0.0.1/game')).toThrow('HTTP loopback');
    expect(() => parseLoopbackPreviewUrl('http://example.com/game')).toThrow('127.0.0.1');
    expect(() => parseLoopbackPreviewUrl('http://user:secret@localhost/game')).toThrow('凭据');
    expect(() => parseLoopbackPreviewUrl('file:///tmp/game.html')).toThrow('HTTP loopback');
  });

  it('samples visible color changes while ignoring alpha-only noise', () => {
    const width = 12;
    const height = 12;
    const before = Buffer.alloc(width * height * 4, 0);
    const after = Buffer.from(before);
    after[0] = 80;
    after[(6 * width + 6) * 4 + 2] = 200;
    after[3] = 255;

    const changed = sampledBitmapDifference(before, after, width, height, 6);

    expect(changed.sampledPixels).toBe(4);
    expect(changed.changedPixelRatio).toBe(0.5);
    expect(changed.meanChannelDelta).toBeGreaterThan(0);
    const alphaOnly = Buffer.from(before);
    alphaOnly[3] = 255;
    expect(sampledBitmapDifference(before, alphaOnly, width, height, 6).changedPixelRatio).toBe(0);
  });

  it('rejects executable and path-escaping fields before the browser can run them', () => {
    const manifest = validManifest();
    expect(() => parseGameplayPlaytestManifest({ ...manifest, command: 'open /tmp' })).toThrow('不允许');
    expect(() => parseGameplayPlaytestManifest({
      ...manifest,
      entrypoint: { ...manifest.entrypoint, path: '../outside.html' },
    })).toThrow('逃逸');
    expect(() => parseGameplayPlaytestManifest({
      ...manifest,
      journey: manifest.journey.map((step, index) => index === 0
        ? { ...step, inputs: [{ type: 'key', code: 'Unidentified', holdMs: 1 }] }
        : step),
    })).toThrow('KeyboardEvent.code');
  });

  it('accepts only bounded look and drag inputs with exact fields', () => {
    const manifest = validManifest() as any;
    manifest.limits.stepTimeoutMs = 5_000;
    manifest.actions.move.inputs = [
      { type: 'look', deltaX: 240, deltaY: -90, durationMs: 480 },
    ];
    manifest.actions.primary.inputs = [
      {
        type: 'drag',
        fromXRatio: 0.1,
        fromYRatio: 0.2,
        toXRatio: 0.9,
        toYRatio: 0.8,
        button: 0,
        durationMs: 640,
      },
    ];

    const parsed = parseGameplayPlaytestManifest(manifest);

    expect(parsed.actions.move.inputs[0]).toEqual({
      type: 'look',
      deltaX: 240,
      deltaY: -90,
      durationMs: 480,
    });
    expect(parsed.actions.primary.inputs[0]).toEqual(expect.objectContaining({
      type: 'drag',
      fromXRatio: 0.1,
      toXRatio: 0.9,
      durationMs: 640,
    }));

    const withUnknownField = structuredClone(manifest);
    withUnknownField.actions.move.inputs[0].script = 'window.close()';
    expect(() => parseGameplayPlaytestManifest(withUnknownField)).toThrow('不允许');

    const excessiveLook = structuredClone(manifest);
    excessiveLook.actions.move.inputs[0].deltaX = 1_001;
    expect(() => parseGameplayPlaytestManifest(excessiveLook)).toThrow('-1000 到 1000');

    const excessiveDrag = structuredClone(manifest);
    excessiveDrag.actions.primary.inputs[0].durationMs = 3_001;
    expect(() => parseGameplayPlaytestManifest(excessiveDrag)).toThrow('16 到 3000');

    const exceedsStepDeadline = structuredClone(manifest);
    exceedsStepDeadline.limits.stepTimeoutMs = 250;
    exceedsStepDeadline.actions.move.inputs[0].durationMs = 251;
    expect(() => parseGameplayPlaytestManifest(exceedsStepDeadline)).toThrow('16 到 250');
  });

  it('requires ordered adjacent baselines and collision-free lowercase evidence names', () => {
    const futureBaseline = structuredClone(validManifest());
    (futureBaseline.journey[2].observe as Array<Record<string, unknown>>)[0].baselineStepId = 'primary-action';
    expect(() => parseGameplayPlaytestManifest(futureBaseline)).toThrow('此前步骤');

    const nonAdjacentBaseline = structuredClone(validManifest());
    (nonAdjacentBaseline.journey[2].observe as Array<Record<string, unknown>>)[0].baselineStepId = 'launch-ready';
    expect(() => parseGameplayPlaytestManifest(nonAdjacentBaseline)).toThrow('紧邻步骤 start-game');

    const reservedCapture = structuredClone(validManifest());
    reservedCapture.journey[0].capture = 'before.png';
    expect(() => parseGameplayPlaytestManifest(reservedCapture)).toThrow('宿主保留');

    const caseAlias = structuredClone(validManifest());
    caseAlias.journey[0].capture = 'Launch.png';
    expect(() => parseGameplayPlaytestManifest(caseAlias)).toThrow('小写安全');

    const idAlias = structuredClone(validManifest());
    idAlias.journey[0].id = 'Launch-Ready';
    expect(() => parseGameplayPlaytestManifest(idAlias)).toThrow('小写稳定');

    for (const reservedId of ['launch', 'success', 'post-action-settle']) {
      const reservedStep = structuredClone(validManifest());
      reservedStep.journey[0].id = reservedId;
      expect(() => parseGameplayPlaytestManifest(reservedStep)).toThrow('宿主保留步骤');
    }
  });
});

describe('responsive control checks', () => {
  // Run the renderer probe, including scroll restoration and descendant hit
  // testing, against deterministic rectangles without requiring a display.
  function layoutFixture(scenario = 'default') {
    const window = new MockWindow(animatedFrame);
    const clock = new PlaytestClock(window, new AbortController().signal);
    let width = 1024, height = 640;
    const container = {
      id: 'panel', contains: () => false, matches: () => true,
      scrollTop: 0, scrollLeft: 0, parentElement: null,
      scrollTo({ top }: { top: number }) { this.scrollTop = top; },
    };
    const child = {};
    const button = {
      id: scenario === 'index' ? '' : 'action', tagName: 'BUTTON', offsetWidth: 80, offsetHeight: 20, textContent: 'Action',
      parentElement: container, getAttribute: () => null, checkVisibility: () => true,
      closest: () => null, matches: () => false, contains: (node: unknown) => node === child,
      getBoundingClientRect: () => {
        const top = (scenario === 'index' ? 20 : width === 720 ? -60 : width === 760 ? height + 4 : 20) - container.scrollTop;
        return { left: 5, right: 85, top, bottom: top + 20 };
      },
      scrollIntoView: () => { if (width === 760) container.scrollTop = 50; },
    };
    const extra = {
      ...button, id: scenario === 'index' ? '' : 'toggle',
      getBoundingClientRect: () => ({ left: 5, right: 85, top: scenario === 'index' ? -60 : 10, bottom: scenario === 'index' ? -40 : 30 }),
      getAttribute: (key: string) => key === 'aria-controls' ? 'panel' : null,
    };
    const body = {};
    const realm = createContext({
      document: {
        scrollingElement: container, body,
        querySelectorAll: () => (scenario === 'index' && width === 720) || scenario === 'drawer' ? [extra, button] : [button],
        elementFromPoint: () => width !== 390 ? child : scenario === 'label'
          ? { closest: (selector: string) => selector === 'label' ? { control: button } : null } : {},
      },
      getComputedStyle: (node: unknown) => ({
        fontSize: '14px', transform: scenario === 'drawer' ? 'matrix(1,0,0,1,500,0)' : 'none',
        overflowY: scenario !== 'overflow' ? 'auto' : node === body ? 'hidden' : 'visible',
      }),
    });
    const web = window.webContents;
    web.debugger = {
      attach() {},
      async sendCommand(command, params) {
        if (command === 'Emulation.clearDeviceMetricsOverride') { width = 1024; height = 640; }
        else ({ width, height } = params as { width: number; height: number });
      },
    };
    web.executeJavaScript = async <T>(code: string) => {
      if (code.includes('__playspellClock.advance')) return Number(code.split('(')[1].split(')')[0]) as T;
      if (code.includes('__playspellClock.flush') || code.includes('document.getAnimations')) return 0 as T;
      Object.assign(realm, { innerWidth: width, innerHeight: height });
      return runInContext(code, realm) as T;
    };
    return { clock, button, container, width: () => width };
  }

  it('fails unreachable desktop targets, warns for scrolling and narrow screens, and restores size', async () => {
    const { clock, container } = layoutFixture();
    const results = await inspectControlLayouts(clock, 'ready');
    expect(results.map(r => [r.width, r.height, r.status, r.controls[0].reach])).toEqual([
      [1024, 640, 'pass', 'hit'], [720, 720, 'repair', 'outside'], [760, 620, 'warning', 'scroll'],
      [390, 844, 'warning', 'blocked'], [1024, 640, 'pass', 'hit'],
    ]);
    expect(results[1].inaccessible).toEqual(['action']);
    expect(container.scrollTop).toBe(0);
  });

  it('recognizes native labels, collapsed panels and the original anonymous node after insertion', async () => {
    const check = (mode: string) => inspectControlLayouts(layoutFixture(mode).clock, 'playing');
    expect((await check('label'))[3].controls[0].reach).toBe('hit');
    expect((await check('drawer'))[1].status).toBe('warning');
    expect((await check('index'))[1].status).toBe('pass');
    expect((await check('overflow'))[2]).toMatchObject({ status: 'repair', inaccessible: ['action'] });
  });

  it('uses the reachable replacement for grouped warning evidence', async () => {
    const [sample] = await inspectControlLayouts(layoutFixture().clock, 'ready');
    sample.controls = [
      { name: 'action', reach: 'hidden', small: false },
      { name: 'action', reach: 'hit', small: true, fontPx: 8 },
    ];
    sample.warnings = ['action'];
    expect(groupControlWarnings([sample])[0].occurrences[0]).toMatchObject({ reach: 'hit', fontPx: 8 });
  });

  it('groups one control across phases and keeps sizes, hit results and failures distinct', async () => {
    const { clock } = layoutFixture();
    const samples = [
      ...await inspectControlLayouts(clock, 'ready'),
      ...await inspectControlLayouts(clock, 'terminal'),
    ];
    expect(groupControlWarnings(samples)).toEqual([{
      name: 'action',
      occurrences: [
        { width: 760, height: 620, reach: 'scroll', phases: ['ready', 'terminal'] },
        { width: 390, height: 844, reach: 'blocked', phases: ['ready', 'terminal'] },
      ],
    }]);
    expect(samples.filter(s => s.status === 'repair')).toHaveLength(2);
    expect(samples.filter(s => s.status === 'warning')).toHaveLength(4);
  });

  it('does not blame an inactive scene or a responsive replacement and restores even on error', async () => {
    const { clock, button, width } = layoutFixture();
    button.checkVisibility = () => width() !== 720;
    expect((await inspectControlLayouts(clock, 'paused'))[1].status).toBe('warning');
    button.checkVisibility = () => false;
    expect((await inspectControlLayouts(clock, 'playing')).every(s => s.status === 'unverified')).toBe(true);
    button.checkVisibility = () => {
      if (width() === 720) throw new Error('probe failed');
      return true;
    };
    await expect(inspectControlLayouts(clock, 'terminal')).rejects.toThrow('probe failed');
    expect(width()).toBe(1024);
  });
});

describe('isolated audio comparison', () => {
  async function sample(
    mode: 'working' | 'cosmetic' | 'residual' | 'missing' | 'silent' | 'disconnect'
      | 'legacy' | 'ambiguous' | 'hidden' | 'weak' | 'late' | 'brief' | 'alternating'
      | 'skill' | 'settings' | 'stale' | 'multi' | 'pool' | 'ports' | 'fade',
    budget = 4000,
  ) {
    const window = new MockWindow(animatedFrame);
    const clock = new PlaytestClock(window, new AbortController().signal);
    const manifest = parseGameplayPlaytestManifest(validManifest());
    manifest.actions.primary.inputs = [{ type: 'key', code: 'Space', holdMs: 40 }];
    if (mode === 'multi') manifest.actions.primary.inputs = [
      { type: 'key', code: 'Space', holdMs: 40 }, { type: 'wait', ms: 40 },
      { type: 'key', code: 'ArrowRight', holdMs: 40 },
    ];
    const late = ['late', 'brief', 'alternating'].includes(mode);
    if (late) {
      manifest.journey = manifest.journey.map(step => step.action === 'move'
        ? { ...step, action: 'wait', inputs: [{ type: 'wait', ms: 10000 }] } : step);
    }
    let muted = false, clicks = 0;
    const legacy = ['legacy', 'ambiguous', 'hidden', 'weak', 'skill', 'settings'].includes(mode);
    const fake = ['cosmetic', 'skill', 'settings'].includes(mode);
    let resumeAt = Infinity, paused = false;
    const button = {
      id: '', matches: (selector: string) => !legacy && selector.includes('data-playspell-control'),
      closest: () => null, checkVisibility: () => mode !== 'hidden',
      getBoundingClientRect: () => ({ left: 50, top: 40, width: 30, height: 30 }),
      contains: () => true,
      getAttribute: (key: string) => key === 'aria-label'
        ? mode === 'skill' ? '声音脉冲' : (muted ? '取消静音' : '音效')
        : key === 'aria-pressed' && !legacy ? String(mode !== 'stale' && muted) : null,
    };
    const buttons = mode === 'missing' ? [] : mode === 'ambiguous' ? [button, { ...button }]
      : [button, { ...button, checkVisibility: () => false }];
    const audio = { state: 'running', destination: {} };
    class Meter {
      context = audio;
      input?: Voice;
      getFloatTimeDomainData(data: Float32Array) { data.fill(this.input?.level ?? 0); }
    }
    class Voice {
      context = audio;
      level = 0;
      connect(output: unknown, _port = 0) { if (output instanceof Meter) output.input = this; }
      disconnect(output: unknown) { if (output instanceof Meter) output.input = undefined; }
    }
    const realm = createContext({
      window: { AudioNode: Voice, AnalyserNode: Meter }, AudioNode: Voice, AnalyserNode: Meter,
      document: { querySelectorAll: () => buttons, elementFromPoint: () => button },
    });
    window.web.executeJavaScript = async <T>(code: string) => {
      if (code.includes('__playspellClock.advance')) {
        const time = Number(code.split('(')[1].split(')')[0]);
        if (time >= resumeAt) {
          voices.at(-1)!.level = 0.25;
          resumeAt = Infinity;
        }
        if (late && time >= 7000 && !voices.length) {
          const voice = new Voice();
          voice.connect(audio.destination);
          voice.level = 0.35;
          voices.push(voice);
          if (mode !== 'late') setTimeout(() => { voice.level = 0; }, 300);
          if (mode === 'alternating') {
            for (const delay of [280, 560]) setTimeout(() => {
              const next = new Voice();
              next.connect(audio.destination);
              next.level = 0.4;
              setTimeout(() => { next.level = 0; }, 300);
            }, delay);
          }
        }
        return time as T;
      }
      return runInContext(code, realm) as T;
    };
    const voices: Voice[] = [];
    window.web.sendInputEvent = event => {
      if (event.type === 'mouseUp') {
        clicks++;
        muted = !muted;
        if (!fake) for (const voice of voices) voice.level = 0;
      }
      if (event.type !== 'keyDown') return;
      if (event.keyCode === 'Space' && !late && mode !== 'silent' && (!muted || fake)) {
        if (mode === 'pool') for (let i = 0; i < 64; i++) new Voice().connect(audio.destination);
        const voice = new Voice();
        voice.connect(audio.destination, 1);
        if (mode === 'ports') voice.disconnect(0);
        voice.level = mode === 'weak' && clicks === 2 ? 0.0002 : 0.25;
        voices.push(voice);
      }
      if (mode === 'fade' && ['Escape', 'R'].includes(String(event.keyCode))) {
        if (event.keyCode === 'Escape') paused = !paused;
        for (const voice of voices) voice.level = 0;
        if (!paused && event.keyCode === 'Escape') resumeAt = clock.time + 300;
        return;
      }
      if (['Escape', 'R'].includes(String(event.keyCode)) && mode !== 'residual' && mode !== 'silent' && !late) {
        for (const voice of voices) {
          if (mode === 'disconnect') voice.disconnect(audio.destination);
          else voice.level = 0;
        }
        // A new confirmation cue must not count as a previous source.
        const cue = new Voice();
        cue.connect(audio.destination);
        cue.level = 0.5;
        voices.push(cue);
      }
    };
    vi.useFakeTimers();
    try {
      const promise = sampleGameAudio(clock, manifest, SURFACE, Date.now() + budget);
      await vi.runAllTimersAsync();
      return { ...await promise, clicks, muted };
    } finally {
      vi.useRealTimers();
    }
  }

  it('compares enabled, muted and re-enabled input, including old paths disconnected on reset', async () => {
    for (const mode of ['working', 'disconnect'] as const) {
      expect(await sample(mode)).toMatchObject({ mute: 'pass', peaks: [.25, 0, .25], pause: 'pass', restart: 'pass' });
    }
  });

  it('flags a cosmetic mute button and distinguishes old output from new cues', async () => {
    expect(await sample('cosmetic')).toMatchObject({ mute: 'repair', peaks: [.25, .25, .25] });
    expect(await sample('residual')).toMatchObject({
      mute: 'pass', pause: 'warning', restart: 'warning',
      oldOutput: { pause: { before: .25, after: .25 }, restart: { before: .25, after: .25 } },
    });
  });

  it('clicks only a unique visible fallback, even without aria-pressed, and verifies both on samples', async () => {
    expect(await sample('legacy')).toMatchObject({
      muteTarget: 'candidate', mute: 'pass', clicks: 2, peaks: [.25, 0, .25],
    });
    expect(await sample('weak')).toMatchObject({ mute: 'unverified', clicks: 2 });
    for (const mode of ['ambiguous', 'hidden'] as const) {
      expect(await sample(mode)).toMatchObject({ mute: 'unverified', clicks: 0 });
    }
  });

  it('finds sustained output inside a late wait before marking pause and restart connections', async () => {
    const result = await sample('late');
    expect(result).toMatchObject({ pause: 'warning', restart: 'warning' });
    expect(result.oldOutput.pause?.atMs).toBeGreaterThanOrEqual(7000);
    expect(result.oldOutput.pause?.atMs).toBeLessThan(14000);
    expect(result.oldOutput.restart!.atMs).toBeGreaterThan(result.oldOutput.pause!.atMs);
    expect(result.coverage).toBeUndefined();
  });

  it('does not combine consecutive short sources or report an uncovered pause as passing', async () => {
    for (const mode of ['brief', 'alternating', 'silent'] as const) {
      expect(await sample(mode)).toMatchObject({
        pause: 'unverified', restart: 'unverified', oldOutput: {}, coverage: '持续声音未覆盖',
      });
    }
    expect(await sample('late', 1200)).toMatchObject({
      pause: 'unverified', restart: 'unverified', coverage: '持续声音未覆盖',
    });
  });

  it('does not click a skill containing sound or fail a non-binary candidate', async () => {
    expect(await sample('skill')).toMatchObject({ mute: 'warning', clicks: 0 });
    expect(await sample('settings')).toMatchObject({ mute: 'unverified', peaks: [.25, .25, .25] });
    expect(await sample('stale')).toMatchObject({ mute: 'unverified', clicks: 2, muted: false });
  });

  // Give each simulated audio graph its own wall-clock budget. The game uses a separate fake clock.
  it.each([
    ['multi', 'measures compound inputs'],
    ['pool', 'reclaims quiet paths'],
    ['ports', 'preserves a different output port'],
  ] as const)('%s audio graph %s', async (mode) => {
    expect(await sample(mode)).toMatchObject({ mute: 'pass', peaks: [.25, 0, .25] });
  }, 15_000);

  it('advances the game after resume even if the manifest has no waits left', async () => {
    expect(await sample('fade')).toMatchObject({ mute: 'pass', pause: 'pass', restart: 'pass' });
  });

  it('does not claim mute works on missing controls or absent signals', async () => {
    expect(await sample('missing')).toMatchObject({ mute: 'warning', peaks: [.25] });
    expect(await sample('silent')).toMatchObject({ mute: 'unverified', pause: 'unverified', restart: 'unverified' });
  });
});

describe('host audio windows', () => {
  it('detaches session callbacks when the isolated windows close', async () => {
    const windows: MockWindow[] = [];
    const createWindow = () => {
      const w = new MockWindow(animatedFrame);
      w.web.debugger = { attach() {}, async sendCommand() {} };
      w.loadURL = () => new Promise<void>(() => {});
      w.destroy = () => { w.destroyed = true; w.emit('closed'); };
      windows.push(w);
      return w;
    };
    const controller = new AbortController();
    const run = probeGameAudio(createWindow, new URL('http://localhost:8123/'),
      parseGameplayPlaytestManifest(validManifest()), SURFACE, controller.signal, Date.now() + 9000, '/tmp');
    expect(windows).toHaveLength(2);
    expect(windows[0].web.session.permissionCheckHandler).toBeTypeOf('function');
    controller.abort();
    await expect(run).rejects.toMatchObject({ name: 'AbortError' });
    for (const w of windows) {
      expect(w.destroyed).toBe(true);
      expect(w.web.session.permissionCheckHandler).toBeNull();
      expect(w.web.session.permissionRequestHandler).toBeNull();
    }
  });

  it('meters a startup bus and preserves the mute verdict when the playback renderer stalls', async () => {
    const windows: MockWindow[] = [];
    const createWindow = () => {
      const context = { state: 'running', destination: {} };
      class Meter {
        context = context;
        getFloatTimeDomainData(data: Float32Array) { data.fill(.25); }
      }
      class Node {
        context = context;
        connect(_output: unknown) {}
        disconnect() {}
      }
      let pressed = false, boot = '';
      const button = {
        matches: (s: string) => s.includes('data-playspell-control'), checkVisibility: () => true,
        closest: () => null, contains: () => true, getAttribute: () => String(pressed),
        getBoundingClientRect: () => ({ left: 1, top: 1, width: 20, height: 20 }),
      };
      const realm = createContext({
        window: { AudioNode: Node, AnalyserNode: Meter }, AudioNode: Node, AnalyserNode: Meter,
        document: { querySelectorAll: () => [button], elementFromPoint: () => button },
      });
      const w = new MockWindow(animatedFrame, () => {
        if (!boot) return;
        runInContext(boot, realm);
        new Node().connect(context.destination);
      });
      windows.push(w);
      w.web.debugger = {
        attach() {},
        async sendCommand(cmd, args) {
          if (cmd === 'Page.addScriptToEvaluateOnNewDocument') {
            const { source } = args as { source: string };
            if (source.includes('AudioNode')) boot = source;
          }
        },
      };
      w.web.sendInputEvent = event => { if (event.type === 'mouseUp' && event.x === 11) pressed = !pressed; };
      w.web.executeJavaScript = async <T>(code: string) => {
        if (code.includes('__playspellClock.advance')) return Number(code.split('(')[1].split(')')[0]) as T;
        if (code.includes('__playspellClock.')) return true as T;
        if (code.includes('__playspellOutputPeak("watch"')) return new Promise<T>(() => {});
        return runInContext(code, realm) as T;
      };
      return w;
    };
    vi.useFakeTimers();
    try {
      const promise = probeGameAudio(createWindow, new URL('http://localhost:8123/'),
        parseGameplayPlaytestManifest(validManifest()), SURFACE, new AbortController().signal,
        Date.now() + 10000, '/tmp');
      await vi.runAllTimersAsync();
      expect(await promise).toMatchObject({
        mute: 'repair', peaks: [.25, .25, .25], pause: 'unverified', restart: 'unverified',
      });
      expect(windows).toHaveLength(2);
      expect(windows.every(w => w.web.muted && w.destroyed)).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('paired evaluator integration', () => {
  // A deterministic raster that animates only after an input. Run the real
  // PlaytestClock, branches, host evidence writer and scoring code.
  async function evaluate(mode: 'static' | 'locked' | 'narrow' | 'slow' | 'outside' | 'cosmetic' | 'invisible') {
    const root = await temporaryRoot();
    await writeManifest(root);
    const manifest = validManifest();
    Object.assign(manifest.limits as object, { stepTimeoutMs: mode === 'slow' ? 700 : 2500, maxRunMs: 12000 });
    await writeFile(join(root, '.playspell/playtest.json'), JSON.stringify(manifest));
    let delayed = false;
    const windows: MockWindow[] = [];
    const createWindow = () => {
      const w = new MockWindow(animatedFrame);
      windows.push(w);
      const web = w.web;
      let time = 0, width = 1024, height = 640, stage = 0, pressed = false;
      let paused = false, resumed = false, last = -1000, earlyMeter = false;
      const mock = web.executeJavaScript.bind(web);
      web.debugger = {
        attach() {},
        async sendCommand(cmd, args) {
          if (cmd === 'Page.addScriptToEvaluateOnNewDocument' && JSON.stringify(args).includes('AudioNode')) {
            earlyMeter = true;
          }
          if (cmd === 'Emulation.clearDeviceMetricsOverride') { width = 1024; height = 640; }
          if (cmd !== 'Emulation.setDeviceMetricsOverride') return;
          ({ width, height } = args as { width: number; height: number });
          if (width === 720 && mode === 'slow' && !delayed) {
            delayed = true;
            await new Promise(resolve => setTimeout(resolve, 800));
          }
          if (width === 390 && mode === 'narrow') {
            web.emit('console-message', { level: 'error', message: 'narrow only' });
            throw new Error('narrow sample unavailable');
          }
        },
      };
      web.sendInputEvent = e => {
        if (e.type === 'mouseUp' && e.x === 15) pressed = !pressed;
        if (e.type !== 'keyDown') return;
        if (e.keyCode === 'Escape') { paused = !paused; resumed = !paused; }
        else if (e.keyCode === 'Enter') stage = 1;
        else if (e.keyCode === 'R') stage = 10;
        else if (!paused && !(mode === 'locked' && resumed)) { stage++; last = time; }
      };
      web.capturePage = async () => animatedFrame(paused ? 100 : 20 + stage * 6 + Math.min(4, Math.floor((time - last) / 50)));
      web.executeJavaScript = async <T>(code: string) => {
        if (code.includes('__playspellClock.advance')) {
          time = Number(code.split('(')[1].split(')')[0]);
          return time as T;
        }
        if (code.includes('document.getAnimations')) return 0 as T;
        if (code.includes('const controls = []')) {
          const reach = mode === 'outside' && width === 720 ? 'outside' : 'hit';
          return { width, height, controls: [{ name: 'sample', reach, small: mode === 'static' || width === 390 }] } as T;
        }
        if (code.includes('node.checkVisibility') && code.includes('const node = document.querySelector(')) {
          const node = {
            checkVisibility: () => true,
            getBoundingClientRect: () => ({ left: mode === 'invisible' ? width : 0, top: 0, width: 40, height: 40, bottom: 40, right: 40 }),
          };
          return runInNewContext(code, {
            document: { querySelector: () => node }, getComputedStyle: () => ({}), innerWidth: width, innerHeight: height,
          }) as T;
        }
        if (code.includes('AudioNode.prototype.connect')) return (mode === 'cosmetic' && earlyMeter) as T;
        if (code.includes('const marked =')) return { x: 15, y: 15, pressed: String(pressed), source: 'marked' } as T;
        if (code.includes('__playspellOutputPeak(')) return (code.includes('"watch"') ? -1 : .2) as T;
        return mock<T>(code);
      };
      return w;
    };
    const report = await new GameplayExperienceEvaluator({ createWindow }).evaluate({
      projectRoot: root, previewUrl: 'http://127.0.0.1:41001/',
    });
    expect(windows.every(w => w.isDestroyed())).toBe(true);
    return report;
  }

  it('accepts responsive idle-on-resume only after a new action succeeds in a replay', async () => {
    const report = await evaluate('static');
    expect(report.errors).toEqual([]);
    expect(report.verdict).toBe('pass');
    expect(report.temporalSamples.at(-1)?.resumeInput).toBe('move');
    expect(report.controlWarnings).toHaveLength(1);
    expect(report.checks.find(c => c.id === 'visible-surface')?.message).not.toContain('缩放后有');
    expect(report.controlWarnings[0].occurrences[0].phases).toEqual(['ready', 'playing', 'paused', 'terminal']);
    expect(checkStatus(await evaluate('locked'), 'continuous-render')).toBe('repair');
  });

  it('isolates the advisory viewport and charges slow layouts to their own deadline', async () => {
    const report = await evaluate('narrow');
    expect(report.errors.some(e => e.message.includes('narrow only') && !e.fatal)).toBe(true);
    expect(report.verdict).toBe('pass');
    expect((await evaluate('slow')).verdict).toBe('pass');
  });

  it('still blocks clipped controls, invisible required elements and proven fake mute', async () => {
    expect(checkStatus(await evaluate('outside'), 'visible-surface')).toBe('repair');
    expect(checkStatus(await evaluate('invisible'), 'visible-surface')).toBe('repair');
    const report = await evaluate('cosmetic');
    expect(report.audioProbe.mute).toBe('repair');
    expect(checkStatus(report, 'input-response')).toBe('repair');
  });
});

describe('GameplayExperienceEvaluator', () => {
  it('drives a hidden game with bounded inputs, captures evidence, and passes a responsive render', async () => {
    const root = await temporaryRoot();
    await writeManifest(root);
    await seedLatestEvidence(root, 'previous-pass');
    const window = new MockWindow((index) => animatedFrame(index));
    const evaluator = evaluatorFor(window);

    const report = await evaluator.evaluate({
      projectRoot: root,
      previewUrl: 'http://127.0.0.1:41001/',
      initialDelayMs: 0,
      keyHoldMs: 0,
      actionDelayMs: 0,
      settleDelayMs: 0,
    });

    expect(report.verdict).toBe('pass');
    expect(report.score).toBe(100);
    expect(report.checks.map((check) => [check.id, check.status])).toEqual([
      ['load', 'pass'],
      ['runtime-errors', 'pass'],
      ['visible-surface', 'pass'],
      ['input-response', 'pass'],
      ['continuous-render', 'pass'],
      ['restart', 'pass'],
    ]);
    expect(report.actions).toHaveLength(validManifest().journey.length + 1);
    expect(report.observations).toContainEqual(expect.objectContaining({
      description: '暂停后玩法画面基本冻结',
      status: 'pass',
    }));
    expect(report.observations).toContainEqual(expect.objectContaining({
      description: '再次触发暂停键后恢复运行',
      status: 'pass',
    }));
    expect(report.temporalSamples.map((sample) => sample.action)).toEqual(['move', 'primary', 'resume']);
    expect(window.destroyed).toBe(true);
    expect(window.web.inputs.some((input) => input.type === 'mouseDown')).toBe(true);
    expect(window.web.inputs.some((input) => input.type === 'keyDown' && input.keyCode === 'W')).toBe(true);
    expect(window.web.inputs.some((input) => input.type === 'keyDown' && input.keyCode === 'Up')).toBe(true);
    const moveDown = window.web.timeline.indexOf('keyDown:W');
    const moveUp = window.web.timeline.indexOf('keyUp:W');
    expect(window.web.timeline.slice(moveDown + 1, moveUp).filter((event) => event === 'capture')).toHaveLength(2);
    const files = await readdir(join(root, 'artifacts/playtest/latest'));
    expect(files).toContain('report.json');
    const screenshots = await readdir(join(root, 'artifacts/playtest/latest/screenshots'));
    expect(screenshots).toContain('before.png');
    expect(screenshots).toContain('after.png');
    expect(screenshots).toContain('restart.png');
    const persisted = JSON.parse(await readFile(join(root, report.reportPath), 'utf8')) as { verdict: string };
    expect(persisted.verdict).toBe('pass');
    expect((await readLatestGameplayExperienceReport(root))?.verdict).toBe('pass');
    const history = await readdir(join(root, 'artifacts/playtest/history'));
    expect(history).toHaveLength(1);
    expect(JSON.parse(await readFile(
      join(root, 'artifacts/playtest/history', history[0], 'report.json'),
      'utf8',
    ))).toMatchObject({ summary: 'previous-pass' });
    expect(await readFile(
      join(root, 'artifacts/playtest/history', history[0], 'screenshots', 'previous.png'),
      'utf8',
    )).toBe('previous-pass-image');
    expect(await readdir(join(root, 'artifacts/playtest/staging'))).toEqual([]);
  });

  it('dispatches look and drag as bounded multi-step mouse input', async () => {
    const root = await temporaryRoot();
    const manifest = validManifest() as any;
    manifest.actions.move.inputs = [
      { type: 'look', deltaX: 180, deltaY: -60, durationMs: 48 },
    ];
    manifest.actions.primary.inputs = [
      {
        type: 'drag',
        fromXRatio: 0.1,
        fromYRatio: 0.2,
        toXRatio: 0.9,
        toYRatio: 0.8,
        button: 0,
        durationMs: 48,
      },
    ];
    await mkdir(join(root, '.playspell'), { recursive: true });
    await mkdir(join(root, 'dist'), { recursive: true });
    await writeFile(join(root, '.playspell/playtest.json'), `${JSON.stringify(manifest)}\n`);
    await writeFile(join(root, 'dist/index.html'), '<!doctype html><canvas></canvas>');
    const window = new MockWindow((index) => animatedFrame(index));

    const report = await evaluatorFor(window).evaluate({
      projectRoot: root,
      previewUrl: 'http://127.0.0.1:41014/',
      initialDelayMs: 0,
      keyHoldMs: 0,
      actionDelayMs: 0,
      settleDelayMs: 0,
    });

    const lookMoves = window.web.inputs.filter((input) =>
      input.type === 'mouseMove'
      && typeof input.movementX === 'number'
      && input.button === undefined);
    expect(lookMoves).toHaveLength(3);
    expect(lookMoves.reduce((sum, input) => sum + Number(input.movementX), 0)).toBe(180);
    expect(lookMoves.reduce((sum, input) => sum + Number(input.movementY), 0)).toBe(-60);

    const dragDown = window.web.inputs.find((input) => input.type === 'mouseDown');
    const dragMoves = window.web.inputs.filter((input) =>
      input.type === 'mouseMove' && input.button === 'left');
    const dragUp = window.web.inputs.find((input) => input.type === 'mouseUp');
    expect(dragDown).toMatchObject({ x: 90, y: 110, button: 'left' });
    expect(dragMoves).toHaveLength(3);
    expect(dragUp).toMatchObject({ x: 730, y: 410, button: 'left' });
    expect(report.temporalSamples.map((sample) => sample.action)).toEqual(['move', 'primary', 'resume']);
    expect(report.verdict).toBe('pass');
  });

  it('returns repair for console errors, static input, missing animation, and a dead restart', async () => {
    const root = await temporaryRoot();
    await writeManifest(root);
    await seedLatestEvidence(root, 'previous-before-repair');
    const window = new MockWindow(() => solidFrame(0), () => {
      window.web.emit('console-message', {
        level: 'error',
        message: 'Uncaught TypeError: broken update loop',
        sourceId: 'http://127.0.0.1:41002/game.js',
        lineNumber: 42,
      });
    });
    const evaluator = evaluatorFor(window);

    const report = await evaluator.evaluate({
      projectRoot: root,
      previewUrl: 'http://localhost:41002/',
      initialDelayMs: 0,
      keyHoldMs: 0,
      actionDelayMs: 0,
      settleDelayMs: 0,
    });

    expect(report.verdict).toBe('repair');
    expect(report.score).toBeLessThan(100);
    expect(report.checks.some((check) => check.status === 'repair')).toBe(true);
    expect(report.errors).toContainEqual(expect.objectContaining({
      kind: 'console',
      message: 'Uncaught TypeError: broken update loop',
      line: 42,
    }));
    expect(checkStatus(report, 'runtime-errors')).toBe('repair');
    expect(checkStatus(report, 'input-response')).toBe('repair');
    expect(checkStatus(report, 'continuous-render')).toBe('repair');
    expect(checkStatus(report, 'restart')).toBe('repair');
    expect(window.destroyed).toBe(true);
    expect((await readLatestGameplayExperienceReport(root))?.verdict).toBe('repair');
    const history = await readdir(join(root, 'artifacts/playtest/history'));
    expect(history).toHaveLength(1);
    expect(JSON.parse(await readFile(
      join(root, 'artifacts/playtest/history', history[0], 'report.json'),
      'utf8',
    ))).toMatchObject({ summary: 'previous-before-repair' });
    expect(await readdir(join(root, 'artifacts/playtest/staging'))).toEqual([]);
  });

  it('rejects static pose jumps when core actions have no temporal in-between frames', async () => {
    const root = await temporaryRoot();
    await writeManifest(root);
    const evaluator = evaluatorFor(new MockWindow((index) => staticJumpFrame(index)));

    const report = await evaluator.evaluate({
      projectRoot: root,
      previewUrl: 'http://127.0.0.1:41011/',
      initialDelayMs: 0,
      keyHoldMs: 0,
      actionDelayMs: 0,
      settleDelayMs: 0,
    });

    expect(report.verdict).toBe('repair');
    expect(report.temporalSamples.every((sample) => sample.changedPixelRatio === 0)).toBe(true);
    expect(checkStatus(report, 'continuous-render')).toBe('repair');
  });

  it('enforces the total timeout and destroys a preview that never finishes loading', async () => {
    const root = await temporaryRoot();
    await writeManifest(root);
    const window = new MockWindow(() => solidFrame(0));
    window.loadURL = async () => new Promise<void>(() => undefined);
    const evaluator = evaluatorFor(window);

    const report = await evaluator.evaluate({
      projectRoot: root,
      previewUrl: 'http://127.0.0.1:41003/',
      timeoutMs: 8,
    });

    expect(report.verdict).toBe('repair');
    expect(report.timedOut).toBe(true);
    expect(checkStatus(report, 'load')).toBe('repair');
    expect(report.errors).toContainEqual(expect.objectContaining({ kind: 'timeout', fatal: true }));
    expect(window.destroyed).toBe(true);
  });

  it('honors an external abort signal and immediately destroys the hidden window', async () => {
    const root = await temporaryRoot();
    await writeManifest(root);
    await seedLatestEvidence(root, 'previous-before-cancel');
    const controller = new AbortController();
    const window = new MockWindow(() => solidFrame(0));
    window.loadURL = async () => {
      controller.abort();
      return new Promise<void>(() => undefined);
    };

    await expect(evaluatorFor(window).evaluate({
      projectRoot: root,
      previewUrl: 'http://127.0.0.1:41012/',
      signal: controller.signal,
    })).rejects.toMatchObject({ name: 'AbortError' });

    expect(window.destroyed).toBe(true);
    expect(await readLatestGameplayExperienceReport(root)).toMatchObject({
      verdict: 'pass',
      summary: 'previous-before-cancel',
    });
    expect(await readFile(
      join(root, 'artifacts/playtest/latest/screenshots/previous.png'),
      'utf8',
    )).toBe('previous-before-cancel-image');
    expect(await readdir(join(root, 'artifacts/playtest/staging'))).toEqual([]);
  });

  it('cleans a crashed run without replacing the previous latest evidence', async () => {
    const root = await temporaryRoot();
    await writeManifest(root);
    await seedLatestEvidence(root, 'previous-before-crash');
    const evaluator = new GameplayExperienceEvaluator({
      createWindow: () => {
        throw new Error('BrowserWindow failed unexpectedly');
      },
    });

    await expect(evaluator.evaluate({
      projectRoot: root,
      previewUrl: 'http://127.0.0.1:41022/',
    })).rejects.toThrow('BrowserWindow failed unexpectedly');

    expect(await readLatestGameplayExperienceReport(root)).toMatchObject({
      verdict: 'pass',
      summary: 'previous-before-crash',
    });
    expect(await readFile(
      join(root, 'artifacts/playtest/latest/screenshots/previous.png'),
      'utf8',
    )).toBe('previous-before-crash-image');
    expect(await readdir(join(root, 'artifacts/playtest/staging'))).toEqual([]);
  });

  it('enforces stepTimeoutMs as a real per-step deadline', async () => {
    const root = await temporaryRoot();
    const manifest = validManifest() as any;
    manifest.limits.stepTimeoutMs = 250;
    for (const action of Object.values(manifest.actions) as Array<{ inputs: Array<Record<string, unknown>> }>) {
      for (const input of action.inputs) {
        if (input.type === 'key') input.holdMs = 0;
      }
    }
    await mkdir(join(root, '.playspell'), { recursive: true });
    await mkdir(join(root, 'dist'), { recursive: true });
    await writeFile(join(root, '.playspell/playtest.json'), `${JSON.stringify(manifest)}\n`);
    await writeFile(join(root, 'dist/index.html'), '<!doctype html><canvas></canvas>');
    const window = new MockWindow((index) => animatedFrame(index));
    const evaluator = new GameplayExperienceEvaluator({
      createWindow: () => window,
      sleep: async (milliseconds, signal) => {
        if (milliseconds <= 0) return;
        await new Promise<void>((_resolvePromise, rejectPromise) => {
          signal.addEventListener('abort', () => rejectPromise(signal.reason), { once: true });
        });
      },
    });

    const report = await evaluator.evaluate({
      projectRoot: root,
      previewUrl: 'http://127.0.0.1:41013/',
      initialDelayMs: 0,
      keyHoldMs: 0,
      actionDelayMs: 1,
      settleDelayMs: 0,
    });

    expect(report.verdict).toBe('repair');
    expect(report.errors).toContainEqual(expect.objectContaining({
      kind: 'timeout',
      message: expect.stringContaining('launch-ready'),
    }));
    expect(window.destroyed).toBe(true);
  });

  it('prevents navigation away from the exact preview origin', async () => {
    const root = await temporaryRoot();
    await writeManifest(root);
    const window = new MockWindow((index) => animatedFrame(index));
    const evaluator = evaluatorFor(window);
    await evaluator.evaluate({
      projectRoot: root,
      previewUrl: 'http://127.0.0.1:41004/',
      initialDelayMs: 0,
      keyHoldMs: 0,
      actionDelayMs: 0,
      settleDelayMs: 0,
    });
    let prevented = false;
    window.web.emit('will-navigate', { preventDefault: () => { prevented = true; } }, 'https://example.com/steal');

    expect(prevented).toBe(true);
  });

  it('allows pointer lock only for the isolated preview origin and denies other permissions', async () => {
    const root = await temporaryRoot();
    await writeManifest(root);
    const window = new MockWindow((index) => animatedFrame(index));
    await evaluatorFor(window).evaluate({
      projectRoot: root,
      previewUrl: 'http://127.0.0.1:41015/',
      initialDelayMs: 0,
      keyHoldMs: 0,
      actionDelayMs: 0,
      settleDelayMs: 0,
    });

    const permissionCheck = window.web.session.permissionCheckHandler!;
    expect(permissionCheck(
      window.web,
      'pointerLock',
      'http://127.0.0.1:41015',
      { requestingUrl: 'http://127.0.0.1:41015/game' },
    )).toBe(true);
    expect(permissionCheck(
      window.web,
      'pointerLock',
      'https://example.com',
      { requestingUrl: 'https://example.com/game' },
    )).toBe(false);
    expect(permissionCheck(
      window.web,
      'geolocation',
      'http://127.0.0.1:41015',
      { requestingUrl: 'http://127.0.0.1:41015/game' },
    )).toBe(false);

    let granted: boolean | undefined;
    window.web.session.permissionRequestHandler!(
      window.web,
      'pointerLock',
      (value) => { granted = value; },
      { requestingUrl: 'http://127.0.0.1:41015/game' },
    );
    expect(granted).toBe(true);
    window.web.session.permissionRequestHandler!(
      window.web,
      'media',
      (value) => { granted = value; },
      { requestingUrl: 'http://127.0.0.1:41015/game' },
    );
    expect(granted).toBe(false);
  });

  it('polls readiness until a visible, capturable game surface appears', async () => {
    const root = await temporaryRoot();
    await writeManifest(root);
    const window = new MockWindow((index) => animatedFrame(index));
    window.web.surfaceFailuresRemaining = 2;

    const report = await evaluatorFor(window).evaluate({
      projectRoot: root,
      previewUrl: 'http://127.0.0.1:41009/',
      initialDelayMs: 0,
      keyHoldMs: 0,
      actionDelayMs: 0,
      settleDelayMs: 0,
    });

    expect(report.verdict).toBe('pass');
    expect(window.web.surfaceFailuresRemaining).toBe(0);
  });

  it('returns a repair report without creating a window when the manifest is missing', async () => {
    const root = await temporaryRoot();
    let created = false;
    const evaluator = new GameplayExperienceEvaluator({
      createWindow: () => {
        created = true;
        return new MockWindow(() => solidFrame(0));
      },
    });

    const report = await evaluator.evaluate({
      projectRoot: root,
      previewUrl: 'http://127.0.0.1:41005/',
    });

    expect(report.verdict).toBe('repair');
    expect(report.errors[0]).toMatchObject({ kind: 'configuration' });
    expect(report.checks.find((check) => check.id === 'load')?.message).toContain(report.errors[0]!.message);
    expect(created).toBe(false);
    expect(report.reportPath).toBe('artifacts/playtest/latest/report.json');
  });

  it('rejects manifest engine and entrypoint values that disagree with host expectations', async () => {
    const root = await temporaryRoot();
    await writeManifest(root);
    let created = false;
    const evaluator = new GameplayExperienceEvaluator({
      createWindow: () => {
        created = true;
        return new MockWindow(() => solidFrame(0));
      },
    });

    const engineMismatch = await evaluator.evaluate({
      projectRoot: root,
      previewUrl: 'http://127.0.0.1:41016/',
      expectedEngine: 'godot',
    });
    expect(engineMismatch.verdict).toBe('repair');
    expect(engineMismatch.errors[0]).toMatchObject({
      kind: 'configuration',
      message: expect.stringContaining('宿主项目引擎'),
    });
    expect(engineMismatch.checks.find((check) => check.id === 'load')?.message).toContain('playtest.engine');

    const entrypointMismatch = await evaluator.evaluate({
      projectRoot: root,
      previewUrl: 'http://127.0.0.1:41016/',
      expectedEngine: 'web',
      expectedEntrypoint: 'dist/alternate.html',
    });
    expect(entrypointMismatch.verdict).toBe('repair');
    expect(entrypointMismatch.errors[0]).toMatchObject({
      kind: 'configuration',
      message: expect.stringContaining('宿主正式入口'),
    });
    expect(created).toBe(false);
  });

  it('interrupts a hung capture at the per-step deadline and destroys the window', async () => {
    const root = await temporaryRoot();
    const manifest = validManifest() as any;
    manifest.limits.stepTimeoutMs = 250;
    for (const action of Object.values(manifest.actions) as Array<{ inputs: Array<Record<string, unknown>> }>) {
      for (const input of action.inputs) {
        if (input.type === 'key') input.holdMs = 0;
      }
    }
    await mkdir(join(root, '.playspell'), { recursive: true });
    await mkdir(join(root, 'dist'), { recursive: true });
    await writeFile(join(root, '.playspell/playtest.json'), `${JSON.stringify(manifest)}\n`);
    await writeFile(join(root, 'dist/index.html'), '<!doctype html><canvas></canvas>');
    const window = new MockWindow((index) => animatedFrame(index));
    const capturePage = window.web.capturePage.bind(window.web);
    window.web.capturePage = async () => {
      if (window.web.captureCount >= 3) return new Promise<GameplayCapturedImage>(() => undefined);
      return capturePage();
    };
    const startedAt = Date.now();

    const report = await evaluatorFor(window).evaluate({
      projectRoot: root,
      previewUrl: 'http://127.0.0.1:41017/',
      initialDelayMs: 0,
      keyHoldMs: 0,
      actionDelayMs: 0,
      settleDelayMs: 0,
    });

    expect(Date.now() - startedAt).toBeLessThan(1_000);
    expect(report.errors).toContainEqual(expect.objectContaining({
      kind: 'timeout',
      message: expect.stringContaining('launch-ready'),
    }));
    expect(window.destroyed).toBe(true);
  });

  it('does not treat baseline background animation as working player controls', async () => {
    const root = await temporaryRoot();
    await writeManifest(root);

    const report = await evaluatorFor(new MockWindow((index) => backgroundOnlyFrame(index))).evaluate({
      projectRoot: root,
      previewUrl: 'http://127.0.0.1:41018/',
      initialDelayMs: 0,
      keyHoldMs: 0,
      actionDelayMs: 0,
      settleDelayMs: 0,
    });

    expect(report.verdict).toBe('repair');
    expect(report.score).toBeLessThan(100);
    expect(checkStatus(report, 'input-response')).toBe('repair');
    expect(checkStatus(report, 'continuous-render')).toBe('repair');
  });

  it('caps hostile console error floods and terminates the hidden renderer', async () => {
    const root = await temporaryRoot();
    await writeManifest(root);
    const window = new MockWindow((index) => animatedFrame(index), () => {
      for (let index = 0; index < 150; index += 1) {
        window.web.emit('console-message', {
          level: 'error',
          message: `hostile error ${index}`,
          sourceId: 'http://127.0.0.1:41019/game.js',
          lineNumber: index,
        });
      }
    });

    const report = await evaluatorFor(window).evaluate({
      projectRoot: root,
      previewUrl: 'http://127.0.0.1:41019/',
      initialDelayMs: 0,
    });

    expect(report.verdict).toBe('repair');
    expect(report.errors).toHaveLength(100);
    expect(report.droppedErrors).toBe(50);
    expect(window.destroyed).toBe(true);
  });

  it('deduplicates repeated diagnostics while counting every dropped error', async () => {
    const root = await temporaryRoot();
    await writeManifest(root);
    const window = new MockWindow((index) => animatedFrame(index), () => {
      for (let index = 0; index < 150; index += 1) {
        window.web.emit('console-message', {
          level: 'error',
          message: 'same hostile error',
          sourceId: 'http://127.0.0.1:41020/game.js',
          lineNumber: 9,
        });
      }
    });

    const report = await evaluatorFor(window).evaluate({
      projectRoot: root,
      previewUrl: 'http://127.0.0.1:41020/',
      initialDelayMs: 0,
    });

    expect(report.errors).toHaveLength(1);
    expect(report.droppedErrors).toBe(149);
    expect(window.destroyed).toBe(true);
  });

  it('refuses to follow a pre-existing report symlink outside the project', async () => {
    const root = await temporaryRoot();
    const outside = await temporaryRoot();
    await writeManifest(root);
    await mkdir(join(root, 'artifacts/playtest/latest/screenshots'), { recursive: true });
    const outsideFile = join(outside, 'outside-report.json');
    await writeFile(outsideFile, 'do-not-overwrite');
    await symlink(outsideFile, join(root, 'artifacts/playtest/latest/report.json'));
    const evaluator = evaluatorFor(new MockWindow((index) => animatedFrame(index)));

    await expect(evaluator.evaluate({
      projectRoot: root,
      previewUrl: 'http://127.0.0.1:41006/',
      initialDelayMs: 0,
      keyHoldMs: 0,
      actionDelayMs: 0,
      settleDelayMs: 0,
    })).rejects.toThrow();

    expect(await readFile(outsideFile, 'utf8')).toBe('do-not-overwrite');
  });

  it('refuses a screenshot symlink and leaves its outside target untouched', async () => {
    const root = await temporaryRoot();
    const outside = await temporaryRoot();
    await writeManifest(root);
    await mkdir(join(root, 'artifacts/playtest/latest/screenshots'), { recursive: true });
    const outsideFile = join(outside, 'outside-image.png');
    await writeFile(outsideFile, 'do-not-overwrite');
    await symlink(outsideFile, join(root, 'artifacts/playtest/latest/screenshots/before.png'));
    const evaluator = evaluatorFor(new MockWindow((index) => animatedFrame(index)));

    await expect(evaluator.evaluate({
      projectRoot: root,
      previewUrl: 'http://127.0.0.1:41007/',
      initialDelayMs: 0,
      keyHoldMs: 0,
      actionDelayMs: 0,
      settleDelayMs: 0,
    })).rejects.toThrow('符号链接');

    expect(await readFile(outsideFile, 'utf8')).toBe('do-not-overwrite');
    expect(await readdir(join(root, 'artifacts/playtest/staging'))).toEqual([]);
  });

  it('refuses a pre-existing hard-linked report instead of truncating its inode', async () => {
    const root = await temporaryRoot();
    const outside = await temporaryRoot();
    await writeManifest(root);
    await mkdir(join(root, 'artifacts/playtest/latest/screenshots'), { recursive: true });
    const outsideFile = join(outside, 'outside-hardlink.json');
    await writeFile(outsideFile, 'do-not-overwrite');
    await link(outsideFile, join(root, 'artifacts/playtest/latest/report.json'));
    const evaluator = evaluatorFor(new MockWindow((index) => animatedFrame(index)));

    await expect(evaluator.evaluate({
      projectRoot: root,
      previewUrl: 'http://127.0.0.1:41008/',
      initialDelayMs: 0,
      keyHoldMs: 0,
      actionDelayMs: 0,
      settleDelayMs: 0,
    })).rejects.toThrow('硬链接');

    expect(await readFile(outsideFile, 'utf8')).toBe('do-not-overwrite');
  });

  it('atomically archives latest host evidence before a new harness run', async () => {
    const root = await temporaryRoot();
    await writeManifest(root);
    await evaluatorFor(new MockWindow((index) => animatedFrame(index))).evaluate({
      projectRoot: root,
      previewUrl: 'http://127.0.0.1:41010/',
      initialDelayMs: 0,
      keyHoldMs: 0,
      actionDelayMs: 0,
      settleDelayMs: 0,
    });

    await archiveLatestGameplayExperienceReport(root);

    expect(await readLatestGameplayExperienceReport(root)).toBeNull();
    const history = await readdir(join(root, 'artifacts/playtest/history'));
    expect(history).toHaveLength(1);
    expect(JSON.parse(await readFile(
      join(root, 'artifacts/playtest/history', history[0], 'report.json'),
      'utf8',
    ))).toMatchObject({ version: 1, verdict: 'pass' });
    expect(await readdir(join(root, 'artifacts/playtest/latest/screenshots'))).toEqual([]);
  });
});

class MockWebContents extends EventEmitter implements GameplayWebContents {
  debugger?: GameplayWebContents['debugger'];
  readonly inputs: Array<Record<string, unknown>> = [];
  readonly timeline: string[] = [];
  readonly #frame: (index: number) => GameplayCapturedImage;
  captureCount = 0;
  muted = false;
  surfaceFailuresRemaining = 0;
  readonly session = new MockSession();

  constructor(frame: (index: number) => GameplayCapturedImage) {
    super();
    this.#frame = frame;
  }

  setWindowOpenHandler(_handler: (details: { url: string }) => { action: 'deny' }): void {}

  async executeJavaScript<T>(code: string, _userGesture?: boolean): Promise<T> {
    if (code.includes("const selectors = 'canvas")) {
      if (this.surfaceFailuresRemaining > 0) {
        this.surfaceFailuresRemaining -= 1;
        return { ...SURFACE, found: false, bounds: null, selector: null, tagName: null } as T;
      }
      return SURFACE as T;
    }
    if (code.includes('document.createTreeWalker') || code.includes('document.querySelector')) return true as T;
    return SURFACE as T;
  }

  async capturePage(): Promise<GameplayCapturedImage> {
    this.timeline.push('capture');
    const image = this.#frame(this.captureCount);
    this.captureCount += 1;
    return image;
  }

  sendInputEvent(event: Parameters<GameplayWebContents['sendInputEvent']>[0]): void {
    const input: Record<string, unknown> = { ...event };
    this.inputs.push(input);
    this.timeline.push(`${String(input.type)}:${String(input.keyCode ?? input.button ?? '')}`);
  }

  setAudioMuted(muted: boolean): void {
    this.muted = muted;
  }
}

class MockSession {
  permissionRequestHandler?: (
    webContents: unknown,
    permission: string,
    callback: (granted: boolean) => void,
    details?: { requestingUrl?: string },
  ) => void;
  permissionCheckHandler?: (
    webContents: unknown | null,
    permission: string,
    requestingOrigin: string,
    details: { requestingUrl?: string },
  ) => boolean;

  setPermissionRequestHandler(handler: NonNullable<MockSession['permissionRequestHandler']>): void {
    this.permissionRequestHandler = handler;
  }

  setPermissionCheckHandler(handler: NonNullable<MockSession['permissionCheckHandler']>): void {
    this.permissionCheckHandler = handler;
  }
}

class MockWindow extends EventEmitter implements GameplayBrowserWindow {
  readonly web: MockWebContents;
  readonly webContents: MockWebContents;
  destroyed = false;
  readonly #onLoad?: () => void;

  constructor(frame: (index: number) => GameplayCapturedImage, onLoad?: () => void) {
    super();
    this.web = new MockWebContents(frame);
    this.webContents = this.web;
    this.#onLoad = onLoad;
  }

  async loadURL(_url: string): Promise<void> {
    this.#onLoad?.();
  }

  isDestroyed(): boolean {
    return this.destroyed;
  }

  destroy(): void {
    this.destroyed = true;
  }
}

const SURFACE: GameplaySurfaceSnapshot = {
  found: true,
  selector: 'canvas',
  tagName: 'canvas',
  bounds: { x: 10, y: 10, width: 800, height: 500 },
  viewport: { width: 1024, height: 640 },
  visibleCanvasCount: 1,
  visibleCandidateCount: 1,
};

function evaluatorFor(window: GameplayBrowserWindow): GameplayExperienceEvaluator {
  const createWindow: GameplayBrowserWindowFactory = () => window;
  return new GameplayExperienceEvaluator({
    createWindow,
    sleep: async (_milliseconds, signal) => {
      if (signal.aborted) {
        const error = new Error('aborted');
        error.name = 'AbortError';
        throw error;
      }
    },
  });
}

function animatedFrame(index: number): GameplayCapturedImage {
  const visualIndex = index === 2 ? 1 : index === 12 ? 11 : index;
  const width = 24;
  const height = 18;
  const bitmap = Buffer.alloc(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const offset = ((y * width) + x) * 4;
      bitmap[offset] = (x * 17 + visualIndex * 31) % 256;
      bitmap[offset + 1] = (y * 23 + visualIndex * 47) % 256;
      bitmap[offset + 2] = ((x + y) * 11 + visualIndex * 59) % 256;
      bitmap[offset + 3] = 255;
    }
  }
  return fakeImage(bitmap, width, height);
}

function solidFrame(value: number): GameplayCapturedImage {
  const width = 24;
  const height = 18;
  const bitmap = Buffer.alloc(width * height * 4, value);
  for (let offset = 3; offset < bitmap.length; offset += 4) bitmap[offset] = 255;
  return fakeImage(bitmap, width, height);
}

function staticJumpFrame(index: number): GameplayCapturedImage {
  const visualIndexByCapture = [0, 0, 0, 1, 2, 3, 3, 3, 4, 4, 4, 5, 5, 6, 6, 7, 7];
  const visualIndex = visualIndexByCapture[index] ?? visualIndexByCapture.at(-1)!;
  const width = 24;
  const height = 18;
  const bitmap = Buffer.alloc(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const offset = ((y * width) + x) * 4;
      bitmap[offset] = (x * 13 + visualIndex * 41) % 256;
      bitmap[offset + 1] = (y * 19 + visualIndex * 37) % 256;
      bitmap[offset + 2] = ((x + y) * 7 + visualIndex * 53) % 256;
      bitmap[offset + 3] = 255;
    }
  }
  return fakeImage(bitmap, width, height);
}

function backgroundOnlyFrame(index: number): GameplayCapturedImage {
  const width = 24;
  const height = 18;
  const bitmap = Buffer.alloc(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const offset = ((y * width) + x) * 4;
      bitmap[offset] = (x * 17) % 256;
      bitmap[offset + 1] = (y * 23) % 256;
      bitmap[offset + 2] = ((x + y) * 11) % 256;
      bitmap[offset + 3] = 255;
    }
  }
  bitmap[0] = (index * 37) % 256;
  bitmap[1] = (index * 53) % 256;
  bitmap[2] = (index * 71) % 256;
  return fakeImage(bitmap, width, height);
}

function fakeImage(bitmap: Buffer, width = 24, height = 18): GameplayCapturedImage {
  return {
    getSize: () => ({ width, height }),
    toBitmap: () => Buffer.from(bitmap),
    toPNG: () => Buffer.from(`mock-png-${bitmap[0]}`),
  };
}

async function temporaryRoot(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'playspell-playtest-'));
  temporaryRoots.push(root);
  return root;
}

async function writeManifest(root: string): Promise<void> {
  await mkdir(join(root, '.playspell'), { recursive: true });
  await mkdir(join(root, 'dist'), { recursive: true });
  await writeFile(join(root, '.playspell/playtest.json'), `${JSON.stringify(validManifest(), null, 2)}\n`);
  await writeFile(join(root, 'dist/index.html'), '<!doctype html><canvas></canvas>');
}

async function seedLatestEvidence(root: string, marker: string): Promise<void> {
  const latest = join(root, 'artifacts/playtest/latest');
  await mkdir(join(latest, 'screenshots'), { recursive: true });
  const report = {
    version: 1,
    verdict: 'pass',
    score: 100,
    checkedAt: '2026-08-29T06:00:00.000Z',
    reportPath: 'artifacts/playtest/latest/report.json',
    summary: marker,
    checks: [
      { id: 'load', label: '加载与启动', status: 'pass', message: 'ok' },
      { id: 'runtime-errors', label: '运行稳定性', status: 'pass', message: 'ok' },
      { id: 'visible-surface', label: '可见游戏画面', status: 'pass', message: 'ok' },
      { id: 'input-response', label: '操作反馈', status: 'pass', message: 'ok' },
      { id: 'continuous-render', label: '持续渲染与动画', status: 'pass', message: 'ok' },
      { id: 'restart', label: '重新开始', status: 'pass', message: 'ok' },
    ],
  };
  await writeFile(join(latest, 'report.json'), `${JSON.stringify(report, null, 2)}\n`);
  await writeFile(join(latest, 'screenshots/previous.png'), `${marker}-image`);
}

function validManifest(): Record<string, unknown> & {
  entrypoint: { path: string; readyTimeoutMs: number };
  journey: Array<Record<string, unknown>>;
} {
  const key = (code: string, holdMs = 0) => ({ type: 'key', code, holdMs });
  return {
    schemaVersion: 1,
    updatedAt: '2026-08-30T07:00:00.000Z',
    engine: 'web',
    entrypoint: { path: 'dist/index.html', readyTimeoutMs: 1_000 },
    actions: {
      start: { inputs: [key('Enter')] },
      move: { inputs: [key('KeyW', 650), key('KeyA'), key('KeyS'), key('KeyD'), key('ArrowUp')] },
      primary: { inputs: [key('Space', 300), { type: 'pointer', xRatio: 0.5, yRatio: 0.5, button: 0 }] },
      pause: { inputs: [key('Escape')] },
      restart: { inputs: [key('KeyR')] },
    },
    journey: [
      {
        id: 'launch-ready',
        action: 'launch',
        inputs: [],
        observe: [{ kind: 'canvas-not-blank', description: '游戏画面不是空白' }],
        capture: 'launch.png',
      },
      {
        id: 'start-game',
        action: 'start',
        inputs: [],
        observe: [{ kind: 'screen-change', description: '开始后进入游戏', baselineStepId: 'launch-ready' }],
        capture: 'start.png',
      },
      {
        id: 'move-player',
        action: 'move',
        inputs: [],
        observe: [{ kind: 'screen-change', description: '角色发生移动', baselineStepId: 'start-game' }],
        capture: 'move.png',
      },
      {
        id: 'primary-action',
        action: 'primary',
        inputs: [],
        observe: [{ kind: 'screen-change', description: '主要动作有反馈', baselineStepId: 'move-player' }],
        capture: 'primary.png',
      },
      {
        id: 'pause-game',
        action: 'pause',
        inputs: [],
        observe: [{ kind: 'text-visible', description: '暂停菜单可见', value: '暂停' }],
        capture: 'pause.png',
      },
      {
        id: 'resume-game',
        action: 'pause',
        inputs: [],
        observe: [{ kind: 'screen-change', description: '恢复后游戏继续', baselineStepId: 'pause-game' }],
        capture: 'resume.png',
      },
      {
        id: 'restart-game',
        action: 'restart',
        inputs: [],
        observe: [{ kind: 'screen-change', description: '重新开始回到可玩状态', baselineStepId: 'resume-game' }],
        capture: 'restart.png',
      },
    ],
    success: [
      { kind: 'canvas-not-blank', description: '最终游戏画面有效' },
      { kind: 'element-visible', description: '游戏根节点仍然可见', value: 'canvas' },
    ],
    limits: { maxRunMs: 5_000, stepTimeoutMs: 1_000 },
  };
}

function checkStatus(
  report: Awaited<ReturnType<GameplayExperienceEvaluator['evaluate']>>,
  id: string,
): string | undefined {
  return report.checks.find((check) => check.id === id)?.status;
}


function frame(background: number, x?: number) {
  const width = 1024, height = 640;
  const bitmap = new Uint8Array(width * height * 4).fill(background);
  if (x !== undefined) {
    for (let y = 80; y < 100; y++) bitmap.fill(240, (y * width + x) * 4, (y * width + x + 20) * 4);
  }
  return {bitmap,width,height};
}

it('cancels animated scenery but resolves a small moving actor', () => {
  const control = frame(60, 10), action = frame(60, 100);
  expect(compareControlFrames(control,control).maxTile).toBe(0);
  const local = compareControlFrames(action,control);
  expect(local.changedPixelRatio).toBeLessThan(0.002);
  expect(local.maxTile).toBeGreaterThan(24);
  expect(compareControlFrames(action,control,[frame(10,70),frame(10,10)]).maxTile).toBeGreaterThan(16);
});

it('does not count the animated background exposed by a stationary pose swap', () => {
  expect(compareControlFrames(frame(60,100),frame(60,10),[frame(10,100),frame(10,10)]).maxTile).toBe(0);
  expect(() => compareControlFrames(frame(60),{...frame(60), width:1010})).toThrow('尺寸');
});

it('distinguishes in-place animation on a quiet surface from a static pose', () => {
  const before = frame(20, 30);
  const after = frame(20, 30);
  for (let i = 0; i < after.bitmap.length; i++) if (after.bitmap[i] === 240) after.bitmap[i] = 160;
  const idle = frame(20);
  expect(compareControlFrames(after, idle, [before, idle]).maxTile).toBeGreaterThan(16);
  expect(compareControlFrames(after, idle, [after, idle]).maxTile).toBe(0);
});
