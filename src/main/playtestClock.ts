import type { GameplayBrowserWindow, GameplayWebContents } from './gameplayExperienceEvaluator.js';

type Input = Parameters<GameplayWebContents['sendInputEvent']>[0];
type Event = { time: number; input: Input };
const tapes = new WeakMap<GameplayBrowserWindow, PlaytestClock>();

// Install before application scripts in *each* disposable renderer. No IPC,
// nodeIntegration, filesystem access or game-specific state is exposed.
// Native RAF remains available to the host for painting a frozen game frame.
const CLOCK_SCRIPT = `(() => {
  const images = new Set();
  window.Image = new Proxy(Image, {
    construct(ctor, args) {
      const img = Reflect.construct(ctor, args);
      images.add(img);
      return img;
    }
  });
  const paint = requestAnimationFrame.bind(window);
  let receivedKeys = 0;
  const seen = event => { if (event.isTrusted) receivedKeys++; };
  addEventListener('keydown', seen, true);
  addEventListener('keyup', seen, true);
  const frames = new Map(), timers = new Map(), animations = new WeakMap();
  let now = 0, frame = 1, serial = 0, random = 721943;
  Math.random = () => ((random = (Math.imul(random, 1664525) + 1013904223) >>> 0) / 4294967296);
  Object.defineProperty(performance, 'now', { value: () => now });
  Date.now = () => 1700000000000 + Math.floor(now);
  window.requestAnimationFrame = fn => (frames.set(++serial, fn), serial);
  window.cancelAnimationFrame = id => frames.delete(id);
  const timer = repeat => (fn, ms, ...args) => {
    if (typeof fn !== 'function') throw new Error('Only function timers supported in playtest');
    const delay = Math.max(1, Number(ms) || 0);
    timers.set(++serial, {fn, args, due:now+delay, delay, repeat});
    return serial;
  };
  window.setTimeout = timer(false);
  window.setInterval = timer(true);
  window.clearTimeout = window.clearInterval = id => timers.delete(id);
  function syncAnimations() {
    for (const animation of document.getAnimations()) {
      if (!animations.has(animation)) {
        if (animation.playState === 'paused') continue;
        animations.set(animation, now);
        animation.pause();
      }
      animation.currentTime = now - animations.get(animation);
    }
  }
  async function advance(target) {
    let budget = 50000;
    while (true) {
      let next = frame * 1000 / 60, due = null;
      for (const entry of timers) {
        if (entry[1].due <= next) { next = entry[1].due; due = entry; }
      }
      if (next > target) break;
      if (--budget <= 0) throw new Error('Playtest callback budget exceeded');
      now = next;
      if (due) {
        const [id,t] = due;
        if (t.repeat) t.due += t.delay;
        else timers.delete(id);
        t.fn(...t.args);
      } else {
        frame++;
        for (const [id,fn] of [...frames]) if (frames.delete(id)) fn(now);
      }
      await Promise.resolve();
    }
    now = target;
    syncAnimations();
    return now;
  }
  Object.defineProperty(window, '__playspellClock', {value: Object.freeze({
    advance,
    ready: async () => {
      await document.fonts.ready;
      await Promise.allSettled([...document.images, ...images].map(image => image.decode()));
      images.clear();
      await advance(0);
    },
    // Avoid two display refreshes for each previously delivered key in
    // long replays. The host never fast-forwards past an undelivered key.
    keysReady: async n => {
      if (receivedKeys < n) await new Promise(resolve => paint(() => paint(resolve)));
      if (receivedKeys < n) throw new Error('Native playtest key was not delivered');
    },
    flush: () => new Promise(resolve => paint(() => paint(() => resolve(true))))
  })});
})()`;

export function sendGameplayInput(window: GameplayBrowserWindow, input: Input) {
  const tape = tapes.get(window);
  if (tape) tape.record(input);
  window.webContents.sendInputEvent(input);
}

export class PlaytestClock {
  readonly events: Event[] = [];
  readonly timeline: Array<number | Input> = [];
  private pendingMouse = false;
  private pendingKey = false;
  private keyCount = 0;
  time = 0;
  constructor(readonly window: GameplayBrowserWindow, readonly signal: AbortSignal) {}

  record(input: Input) {
    this.events.push({time: this.time, input});
    this.timeline.push(input);
    if (input.type === 'keyDown' || input.type === 'keyUp') {
      this.pendingKey = true;
      this.keyCount++;
    } else {
      this.pendingMouse = true;
    }
  }

  async load(preview: URL, beforePageScript?: string) {
    const { webContents: web } = this.window;
    if (!web.debugger) throw new Error('缺少隐藏窗口配对时钟');
    // Start Chromium on a host-owned blank page before attaching the debugger.
    await this.window.loadURL('about:blank');
    web.debugger.attach();
    await web.debugger.sendCommand('Page.enable', {});
    await web.debugger.sendCommand('Page.addScriptToEvaluateOnNewDocument', {source: CLOCK_SCRIPT});
    // Only the host's isolated audio windows supply an early metering script.
    if (beforePageScript) {
      await web.debugger.sendCommand('Page.addScriptToEvaluateOnNewDocument', { source: beforePageScript });
    }
    tapes.set(this.window, this);
    await this.window.loadURL(preview.toString());
    await web.executeJavaScript('window.__playspellClock.ready().then(() => window.__playspellClock.flush())');
  }

  async remainingTransitionMs() {
    // Only short CSS entrance effects may finish before the freeze probe.
    // No game state, callback, or page-supplied timeout controls the deadline.
    const ms = await this.window.webContents.executeJavaScript<number>(`Math.max(0, ...document.getAnimations()
      .filter(a => a instanceof CSSAnimation || a instanceof CSSTransition)
      .map(a => Math.ceil(a.effect.getComputedTiming().endTime - a.currentTime))
      .filter(ms => ms > 0 && ms <= 600))`);
    return Number.isSafeInteger(ms) && ms > 0 && ms <= 600 ? ms : 0;
  }

  async advanceTo(time: number) {
    this.signal.throwIfAborted();
    if (this.pendingMouse) {
      // Electron may queue a native event behind the next renderer task.
      await this.window.webContents.executeJavaScript('window.__playspellClock.flush()');
      this.pendingMouse = false;
    }
    if (this.pendingKey) {
      await this.window.webContents.executeJavaScript(`window.__playspellClock.keysReady(${this.keyCount})`);
      this.pendingKey = false;
    }
    const actual = await this.window.webContents.executeJavaScript<number>(`window.__playspellClock.advance(${time})`);
    if (actual !== time) throw new Error('配对时钟未同步');
    this.timeline.push(time);
    this.time = time;
  }

  // Recreate the branch point using only prior native inputs. Absolute frame
  // ticks are independent of how many screenshots each branch captured.
  async replay(previous: PlaytestClock) {
    // An offscreen view needs one compositor capture before it can accept input.
    await this.window.webContents.capturePage();
    for (const entry of previous.timeline) {
      if (typeof entry === 'number') await this.advanceTo(entry);
      else {
        sendGameplayInput(this.window, entry);
      }
    }
  }
}
