import { BRAND } from '../shared/brand.js';
import { BRAND_MARK_SVG } from '../shared/brandMark.js';

export const TRIAL_PAGE_PATH = 'trial.html';

export function trialPageMarker(key: string): string {
  return `<meta name="playspell-trial" content="${escapeHtml(key)}">`;
}

export function renderTrialPage(name: string, key: string): string {
  const title = escapeHtml(name);
  return `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8">
  ${trialPageMarker(key)}
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="referrer" content="no-referrer">
  <meta name="robots" content="noindex">
  <title>${title} · 试玩</title>
  <style>
    :root {
      color-scheme: light dark;
      --paper: #f5f4f1;
      --surface: #fff;
      --ink: #171c24;
      --muted: #536079;
      --line: #dcdfe6;
      --accent: #8f3627;
      --accent-soft: #fbeddf;
      --stage: #080d1a;
      font: 16px/1.5 -apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", sans-serif;
    }
    @media (prefers-color-scheme: dark) {
      :root {
        --paper: #11151e;
        --surface: #1a2030;
        --ink: #f0f2f8;
        --muted: #b2bed2;
        --line: #363e50;
        --accent: #ffbca5;
        --accent-soft: #402b2b;
      }
    }
    *, *::before, *::after { box-sizing: border-box; }
    [hidden] { display: none !important; }
    body { margin: 0; background: var(--paper); color: var(--ink); }
    .layout { width: min(100% - 64px, 1264px); margin-inline: auto; }
    .masthead { border-bottom: 1px solid var(--line); background: var(--surface); }
    .masthead .layout { min-height: 66px; display: flex; align-items: center; justify-content: space-between; gap: 12px; }
    .brand { display: inline-flex; align-items: center; gap: 11px; font-weight: 680; }
    .brand svg { display: block; width: 29px; height: 29px; flex: none; }
    .state { color: var(--accent); background: var(--accent-soft); border-radius: 6px; padding: 5px 9px; font-size: .81rem; font-weight: 650; }
    main { padding-block: clamp(22px, 4vh, 45px) 28px; }
    .heading { display: flex; align-items: flex-end; justify-content: space-between; flex-wrap: wrap; gap: 14px 24px; margin-bottom: 20px; }
    .heading > div { min-width: 0; }
    h1 { margin: 0; font-size: clamp(1.85rem, 4.5vw, 3.25rem); line-height: 1.12; letter-spacing: -.045em; overflow-wrap: anywhere; }
    .stage { background: var(--stage); border: 1px solid var(--line); border-radius: 15px; overflow: hidden; box-shadow: 0 18px 36px #060d1d16; }
    iframe { display: block; width: 100%; min-height: 232px; height: min(calc((100vw - 64px) * .5625), 69dvh, 711px); border: 0; }
    .player-controls { display: flex; justify-content: space-between; align-items: center; gap: 10px 20px; flex-wrap: wrap; padding: 10px 14px; background: var(--surface); }
    .player-controls p { margin: 0; color: var(--muted); font-size: .83rem; }
    .actions { display: flex; align-items: center; flex-wrap: wrap; gap: 7px; }
    button, .control { display: inline-flex; align-items: center; min-height: 36px; padding: 6px 11px; border-radius: 7px; border: 1px solid var(--line); background: var(--surface); color: var(--ink); font: inherit; font-size: .83rem; text-decoration: none; cursor: pointer; }
    button:hover, .control:hover { background: var(--paper); }
    :focus-visible { outline: 2px solid var(--accent); outline-offset: 3px; }
    iframe:focus-visible { outline-offset: -3px; }
    .copy-box { width: min(100%, 26rem); min-height: 36px; padding: 5px 8px; border: 1px solid var(--line); border-radius: 6px; font: inherit; }
    .notice { color: var(--muted); margin: 0 0 14px; font-size: .87rem; }
    @media (max-width: 600px) {
      .layout { width: calc(100% - 28px); }
      .masthead .layout { min-height: 54px; }
      iframe { height: clamp(232px, calc((100vw - 28px) * .67), 57dvh); }
      .heading { margin-bottom: 15px; }
      .stage { border-radius: 10px; }
      .player-controls { padding: 10px; }
      button, .control { min-height: 44px; }
    }
  </style>
</head>
<body>
  <header class="masthead">
    <div class="layout">
      <span class="brand"><span aria-hidden="true">${BRAND_MARK_SVG}</span>${BRAND.chineseName}试玩</span>
      <span class="state" id="preview-state" hidden>本机预览</span>
    </div>
  </header>
  <main class="layout">
    <div class="heading">
      <div><h1>${title}</h1></div>
      <button type="button" id="copy" hidden>复制试玩链接</button>
    </div>
    <input class="copy-box" id="share-url" aria-label="试玩链接" readonly hidden>
    <p class="notice" id="notice" hidden></p>
    <section class="stage" aria-label="试玩区">
      <iframe id="game" title="试玩 ${title}" src="./" referrerpolicy="no-referrer" allow="fullscreen; gamepad" allowfullscreen></iframe>
      <div class="player-controls">
        <p>先点一下游戏画面，再按游戏提示操作。</p>
        <div class="actions">
          <button type="button" id="reset" hidden>重新加载</button>
          <button type="button" id="fullscreen" hidden>全屏</button>
          <a class="control" href="./" target="_blank" rel="noopener noreferrer">在新窗口玩</a>
        </div>
      </div>
    </section>
  </main>
  <script>
    const game = document.getElementById('game');
    const state = document.getElementById('preview-state');
    const notice = document.getElementById('notice');
    const copy = document.getElementById('copy');
    const shareUrl = document.getElementById('share-url');
    const reset = document.getElementById('reset');
    const fullscreen = document.getElementById('fullscreen');
    const local = ['127.0.0.1', 'localhost', '[::1]'].includes(location.hostname);

    if (local) {
      state.hidden = false;
    } else if (location.protocol === 'https:') {
      copy.hidden = false;
      copy.addEventListener('click', async () => {
        const url = new URL(location.pathname, location.origin).href;
        try {
          await navigator.clipboard.writeText(url);
          copy.textContent = '链接已复制';
        } catch {
          shareUrl.hidden = false;
          shareUrl.value = url;
          shareUrl.focus();
          shareUrl.select();
        }
      });
    }
    reset.hidden = false;
    reset.addEventListener('click', () => { game.src = './'; });
    if (document.fullscreenEnabled && game.requestFullscreen) {
      fullscreen.hidden = false;
      fullscreen.addEventListener('click', async () => {
        try {
          await game.requestFullscreen();
          game.focus();
        } catch {
          notice.textContent = '无法进入全屏，可以试试在新窗口玩。';
          notice.hidden = false;
        }
      });
    }
  </script>
</body>
</html>
`;
}

function escapeHtml(value: string): string {
  return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;').replaceAll("'", '&#39;');
}
