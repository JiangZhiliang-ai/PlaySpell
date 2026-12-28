import { app, Menu, type BrowserWindow } from 'electron';
import { mkdir, writeFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { BRAND_MARK_URL } from '../shared/brandMark.js';
import { BRAND } from '../shared/brand.js';
import type { ApprovalRequest, ProjectRecord } from '../shared/contracts.js';

export const smokePreview = `<!doctype html><meta charset="UTF-8"><title>模拟试玩</title>
<style>body{margin:0;background:#0c1731;display:grid;height:100vh;place-items:center}
svg{width:100%;height:100vh}text{fill:white;font-family:system-ui}</style>
<svg viewBox="0 0 960 540" xmlns="http://www.w3.org/2000/svg">
<defs><linearGradient id="sky" x2="0" y2="1"><stop stop-color="#0c1731"/><stop offset=".6" stop-color="#244083"/><stop offset="1" stop-color="#0c1731"/></linearGradient>
<linearGradient id="orb" x2=".4" y2="1"><stop stop-color="#ffcf94"/><stop offset=".55" stop-color="#ff8057"/><stop offset="1" stop-color="#a33f69"/></linearGradient>
<pattern id="stars" width="161" height="129" patternUnits="userSpaceOnUse"><path stroke="#c0deff" stroke-width="3" stroke-linecap="round" d="M14 41h0m60 46h0m56-70h0"/><path stroke="#fff" d="M124 91h10m-5-5v10"/></pattern></defs>
<rect width="960" height="540" fill="url(#sky)"/><rect width="960" height="540" fill="url(#stars)" opacity=".65"/>
<g transform="translate(654 267) rotate(-20)"><circle r="126" fill="url(#orb)"/>
<path d="M-123-27C-473 19 473 19 123-27" stroke="#ffd8ad" stroke-width="20" fill="none"/>
<path d="M-140-40C-503 43 503 43 140-40" stroke="#fff3cd" stroke-width="2" fill="none"/></g>
<g transform="translate(241 330) rotate(-22)"><path d="M-210 0L-32-8V8Z" fill="#7cedff"/>
<path d="M-50-40L61 0L-50 40L-28 0Z" fill="white"/><path d="M-40 0H61L-50 40Z" fill="#a8bbf2"/><path d="M-48-14L21 0L-48 14Z" fill="#ff6a3a"/></g>
<text x="48" y="78" font-size="36" font-weight="700">星环航线</text>
<text x="910" y="74" text-anchor="end" font-size="20">模拟试玩</text></svg>`;

export async function checkWorkspace(window: BrowserWindow, out: string, projects: ProjectRecord[],
  broadcast: (channel: string, payload: unknown) => void,
  deliver: (name: string, artwork: Buffer | string) => Promise<void>): Promise<void> {
  const menu = Menu.getApplicationMenu();
  const executable = basename(app.getPath('exe'));
  if (process.platform === 'darwin' && executable !== BRAND.productName) {
    throw new Error('macOS 启动程序名称不匹配 ' + executable);
  }
  process.stdout.write(`Executable ${executable} · PID ${process.pid} · window ${window.getTitle()}\n`);
  const labels = menu?.items.flatMap(item => [item.label, ...(item.submenu?.items.map(sub => sub.label) ?? [])]) ?? [];
  const legacyBrand = /sayplay|说玩|开口玩|灵机/i;
  if (app.getName() !== BRAND.productName || labels.some(label => legacyBrand.test(label)) ||
      (process.platform === 'darwin' && !labels.includes(BRAND.productName))) {
    throw new Error('应用名称或菜单残留旧品牌 ' + labels.join(', '));
  }
  process.stdout.write('App name ' + app.getName() + ' · menu ' + labels.filter(label => label.includes(BRAND.productName)).join(', ') + '\n');
  const js = (code: string) => window.webContents.executeJavaScript(code, true);
  const element = (selector: string) => 'document.querySelector(' + JSON.stringify(selector) + ')';
  const wait = async (condition: string) => {
    for (let i = 0; i < 80; i++) {
      if (await js('Boolean(' + condition + ')')) return;
      await delay(100);
    }
    throw new Error(condition + ' 超时\n' + await js('document.body.innerText.slice(-800)'));
  };
  const has = (selector: string) => wait(element(selector));
  const click = async (selector: string) => {
    const node = element(selector);
    await wait(node + ' && !' + node + '.disabled');
    await js(node + '.click()');
  };
  const approval = async (placement: 'inline' | 'caution' | 'floating') => {
    const request: ApprovalRequest = {
      token: 'demo-' + placement, projectId: projects.find(p => p.status === (placement === 'floating' ? 'completed' : 'running'))!.id,
      kind:'command', method:'command', title:'模拟请求', summary:'模拟请求', details:{command:'npm run build'},
      createdAt:new Date().toISOString(), expiresAt:Date.now()+120000, canAllowRun:placement !== 'caution',
    };
    broadcast('playspell:event:approval', request);
    await has((placement === 'inline' ? '.sp-composer ' : '') + '.sp-approval-card--' + placement);
    if (placement === 'caution') await wait('document.activeElement.matches(".sp-approval-card__safe")');
    broadcast('playspell:event:approval-closed', request.token);
    await wait('!' + element('.sp-approval-card'));
  };

  const checkToolbar = async () => {
    const fits = await js(`(() => {
      const bar = document.querySelector('.sp-composer__toolbar');
      const top = [...bar.children].slice(0, 3);
      const bottom = [...bar.querySelector('.sp-composer__controls').children];
      return [top, bottom].every(row => row.length === 3 && row.every((item, i) => {
        const rect = item.getBoundingClientRect();
        return rect.width >= 32 && rect.height >= 32 && item.scrollWidth <= item.clientWidth + 1 &&
          (!i || rect.left >= row[i - 1].getBoundingClientRect().right + 4);
      })) && bar.scrollWidth <= bar.clientWidth + 1;
    })()`);
    if (!fits) throw new Error('制作工具栏空间不足');
  };

  // Exercise the actual preview -> saved PNG -> thumbnail path without a model or an external fixture.
  await click('.home-library-link');
  const shareButton = '.sp-library .library-card:has([aria-label="打开 星环航线"]) .library-btn-share';
  await has(shareButton);
  await js(element(shareButton) + '.focus()');
  await click(shareButton);
  await has('.trial-share-modal');
  await wait(element('.trial-share-error') + '?.textContent.includes("界面检查期间暂停公开分享")');
  await click('.trial-share-retry');
  await has('.trial-share-error');
  if (await js("!!document.querySelector('.trial-share-modal form, .trial-share-modal input')")) {
    throw new Error('分享操作要求手动输入地址');
  }
  await click('.trial-share-modal [aria-label="关闭"]');
  await wait('document.activeElement.matches(' + JSON.stringify(shareButton) + ')');
  process.stdout.write('Trial sharing · direct publish, offline retry and focus return\n');
  await click('.sp-library [aria-label="打开 星环航线"]');
  await has('.sp-screen iframe:not([hidden])');
  // The first frame of a cold DMG launch can still be the solid loading surface.
  // Wait for the orange planet and blue sky of smokePreview before comparing thumbnails.
  const capturePreview = async () => {
    for (let i = 0; i < 40; i++) {
      await delay(200);
      const rect = await js(`(() => {
        const {x,y,width,height} = document.querySelector('.sp-screen iframe').getBoundingClientRect();
        return {x:Math.ceil(x), y:Math.ceil(y), width:Math.floor(width), height:Math.floor(height)};
      })()`);
      if (rect.width < 1 || rect.height < 1) continue;
      const image = await window.webContents.capturePage(rect, { stayHidden: true });
      if (image.isEmpty()) continue;
      const pixels = image.resize({ width: 32, height: 16 }).toBitmap();
      // NativeImage on the desktop targets uses BGRA pixels.
      const sky = 4 * (8 * 32 + 6);
      const planet = 4 * (8 * 32 + 21);
      if (pixels[sky] > pixels[sky + 2] + 30 && pixels[planet + 2] > pixels[planet] + 30) return image;
    }
    throw new Error('未等到星环航线的试玩画面');
  };
  const scene = await capturePreview();
  const shots = join(projects.find(p => p.status === 'completed')!.root, 'artifacts/playtest/latest/screenshots');
  await mkdir(shots, {recursive:true});
  const primary = join(shots, 'primary.png');
  await writeFile(primary, scene.toPNG());
  const {width, height} = scene.getSize();
  const side = Math.round(Math.min(width, height) * 0.6);
  const artwork = scene.crop({ x: Math.round(width * 0.68 - side / 2), y: Math.round((height - side) / 2),
    width: side, height: side }).toPNG();
  const rail = (name: string) => `.compact-project-list [aria-label="打开 ${name}"]`;
  const imageReady = async (parent: string, source: string) => {
    const img = element(parent + ' img[data-source="' + source + '"]');
    await wait(img + '?.naturalWidth === 128 && ' + img + '.naturalHeight === 128');
    return js(img + '.src');
  };

  // Switch directly without unmounting the studio, as the compact rail does.
  for (const name of ['微光迷宫', '星环航线', '雨林跳跃', '微光迷宫']) {
    await click(rail(name));
    await wait(element('.sp-title strong') + '.textContent === ' + JSON.stringify(name));
  }
  await has('.sp-failure');
  await has('.sp-version');
  for (const selector of ['.sp-failure', '.sp-progress > .sp-log', '.sp-version > .sp-log', '.sp-progress', '.sp-narrative > details', '.sp-version', '.sp-composer']) {
    const count = await js(`document.querySelectorAll('.sp-editor ${selector}').length`);
    if (count !== 1) throw new Error(`切换项目后 ${selector} 出现 ${count} 次`);
  }
  await click('.compact-create');
  await has('.home-recent-cover-shot');
  const preview = await js(`window.playspell.getProjectIcon('${projects.find(p => p.status === 'completed')!.id}')`);
  if (preview?.source !== 'cover') throw new Error('未读取试玩截图');
  await deliver('星环航线', artwork);
  await imageReady('.home-recent-cover', 'ai');
  await imageReady(rail('星环航线'), 'ai');
  process.stdout.write('Project switching · one failure, log, idea, version and composer · home icon updated\n');

  for (const theme of ['light','dark']) {
    const capture = async (page: string) => {
      await delay(750);
      if (window.getTitle() !== BRAND.windowTitle || await js('document.title') !== BRAND.windowTitle ||
          legacyBrand.test(await js('document.body.innerText')) ||
          await js('!!document.querySelector(".production-diorama,.pixel-page-transition,.launch-transition")')) {
        throw new Error('旧界面或标题残留 ' + page + ' ' + window.getTitle() + ' ' + await js('document.body.innerText'));
      }
      const mark = page === 'settings' ? '.sp-settings .account-card img' : '.sp-rail .rail-brand-mark';
      const icon = await js(`(() => {
        const image = ${element(mark)};
        return image?.naturalWidth && image.getBoundingClientRect().width && image.getAttribute('src');
      })()`);
      if (icon !== BRAND_MARK_URL || await js('document.querySelector("link[rel=icon]")?.getAttribute("href")') !== BRAND_MARK_URL) {
        throw new Error('应用标识不匹配 ' + page);
      }
      if (page === 'home' || page === 'settings') {
        const text: string = await js(element(page === 'home' ? '.brand-copy' : '.sp-settings') + '.innerText');
        if (!text.includes(BRAND.chineseName) || !text.includes(BRAND.productName)) throw new Error('品牌名缺失 ' + page);
        if (page === 'settings' && !text.includes(BRAND.productName + ' 演示账户')) throw new Error('演示账户名称不匹配');
      }
      const screenshot = await window.webContents.capturePage(undefined, {stayHidden:true});
      if (screenshot.isEmpty()) throw new Error('空截图 ' + page);
      const file = theme + '-' + page + '.png';
      await writeFile(join(out, file), screenshot.toPNG());
      process.stdout.write(file + '\n');
    };
    await has('.sp-home .sp-approval-mode__trigger');
    if ((await js('document.documentElement.dataset.theme')) !== theme) await click('.sp-home [aria-label="切换主题"]');
    await wait('document.documentElement.dataset.theme === ' + JSON.stringify(theme));
    await wait(element('.sp-rail .brand-copy') + '.textContent.includes(' + JSON.stringify(BRAND.productName) + ')');
    await has('.home-recent-card');
    await has('.sp-home .sp-voice-trigger');
    await has('.home-project-location [aria-label="保存到"]');
    await wait(element('.home-project-path') + '.textContent.endsWith("/新游戏")');
    await wait(element('.home-project-type select') + '.value === "auto"');
    await click('.sp-home .sp-approval-mode__trigger');
    await has('.sp-approval-mode__option');
    await click('.sp-home .sp-approval-mode__trigger');
    // The compact workspace rail expands on the way home. Measure its final layout.
    await wait(element('.sp-rail.mode-dashboard') + '?.getAnimations().length === 0');
    if (await js('[...document.querySelectorAll(".brand-copy > *")].some(node => node.scrollWidth > node.clientWidth + 1)')) {
      throw new Error('侧栏品牌名称或标语显示不全');
    }
    await capture('home');
    await click('.home-library-link');
    await has('.sp-library .library-cover-shot');
    if (theme === 'light') {
      await deliver('微光迷宫', primary);
      const card = '.sp-library [aria-label="打开 微光迷宫"]';
      await imageReady(card, 'asset');
      // Distinct deterministic maze fixture for the simulated second provider response.
      const maze = await js(`(() => {
        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = 128;
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#063843';
        ctx.fillRect(0,0,128,128);
        ctx.lineJoin = ctx.lineCap = 'round';
        ctx.lineWidth = 10;
        ctx.strokeStyle = '#42dfba';
        ctx.stroke(new Path2D('M20 64 V20 H108 V108 H20 V87 H62 M43 64 V43 H85 V86'));
        ctx.fillStyle = '#ffdd66';
        ctx.beginPath();
        ctx.arc(64,65,10,0,2*Math.PI);
        ctx.fill();
        return canvas.toDataURL().split(',')[1];
      })()`);
      await deliver('微光迷宫', Buffer.from(maze, 'base64'));
      await imageReady(card, 'ai');
    }
    await capture('library');
    await click('.sp-library [aria-label="打开 雨林跳跃"]');
    await has('.sp-progress li[aria-current]');
    await has('.sp-blueprint[data-phase="make"]');
    await has('.sp-log > button[aria-expanded="false"]');
    await has('.sp-composer .sp-voice-trigger');
    const projectId = projects.find(p => p.status === 'running')!.id;
    const announce = (mode: 'auto' | 'run') => broadcast('playspell:event:approval-runs', [{projectId, runId:'demo', mode}]);
    announce('auto');
    await has('.sp-composer .sp-approval-mode__trigger[data-mode=auto]:enabled');
    await checkToolbar();
    await capture('building');
    announce('run');
    await has('.sp-composer .sp-approval-mode__trigger[data-mode=run]');
    await checkToolbar();
    const studio = element('.sp-studio');
    await js(studio + '.style.gridTemplateColumns = "310px minmax(0, 1fr)"');
    try {
      await checkToolbar();
    } finally {
      await js(studio + '.style.removeProperty("grid-template-columns")');
    }
    broadcast('playspell:event:approval-runs', []);
    await has('.sp-composer .sp-approval-mode__trigger[data-mode=auto]');
    await click('.sp-log > button');
    await has('.sp-log-body');
    await click('.sp-log > button');
    await approval('inline');
    await approval('caution');
    await click('.sp-studio-bar button:nth-child(2)');
    await click('.sp-library [aria-label="打开 星环航线"]');
    await has('.sp-screen iframe:not([hidden])');
    await has('.sp-version');
    await has('.sp-score');
    await delay(400);
    const frame = window.webContents.mainFrame.frames[0];
    if (!frame || !await frame.executeJavaScript('document.title === "模拟试玩"')) throw new Error('预览未加载');
    await checkToolbar();
    await capture('play');
    await click('.sp-score');
    await wait('document.querySelectorAll(".sp-health .sp-check").length === 6');
    await click('.sp-score');
    await click('.sp-tools button[aria-pressed]');
    await has('.sp-editor[hidden]');
    await approval('floating');
    await click('.sp-studio-bar button:nth-child(2)');
    await click('.sp-library .library-btn-edit');
    await wait('document.activeElement.matches(".sp-composer textarea")');
    await click('.compact-create');
    await click('.sp-home [aria-label="设置"]');
    await has('.sp-settings__advanced[aria-expanded="false"]');
    await has('.sp-settings__tools .sp-badge');
    await capture('settings');
    await click('.sp-settings__nav button[data-section="models"]');
    await click('.sp-model-form input[value="external"]');
    await has('.sp-model-form input[value="deepseek"]:checked');
    const setValue = async (selector: string, value: string) => {
      await js(`(() => {
        const node = ${element(selector)};
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(node, ${JSON.stringify(value)});
        node.dispatchEvent(new Event('input', { bubbles: true }));
      })()`);
    };
    await click('.sp-model-form input[value="qwen"]');
    await click('.sp-model-form input[value="qwen-flash"]');
    await has('.sp-model-form input[value="qwen-flash"]:checked');
    await wait(element('.sp-model-row small') + '.textContent.includes("dashscope.aliyuncs.com")');
    await wait(element('.sp-model-key button') + '.disabled');
    await wait(element('.sp-model-actions .sp-button--primary') + '.disabled');
    const [fullWidth, fullHeight] = window.getContentSize();
    const [minWidth, minHeight] = window.getMinimumSize();
    try {
      for (const width of [fullWidth, minWidth]) {
        if (width !== fullWidth) window.setContentSize(width, minHeight);
        await wait('innerWidth === ' + width);
        await wait(`[...document.querySelectorAll('.sp-model-form, .sp-model-form label, .sp-settings__page')]
          .every(n => n.scrollWidth <= n.clientWidth + 1)`);
        // Give the hidden window time to paint the selected tab at the new size.
        await delay(400);
        const rect = await js(`(() => {
          const {x,y,width,height} = document.querySelector('.sp-settings').getBoundingClientRect();
          return {x:Math.round(x), y:Math.round(y), width:Math.round(width), height:Math.round(height)};
        })()`);
        const shot = await window.webContents.capturePage(rect, { stayHidden: true });
        await writeFile(join(out, theme + (width === fullWidth ? '-models.png' : '-models-narrow.png')), shot.toPNG());
      }
    } finally {
      window.setContentSize(fullWidth, fullHeight);
      await wait('innerWidth === ' + fullWidth);
    }
    await setValue('#sp-model-key', 'demo-only');
    await click('.sp-model-form input[value="custom"]');
    await wait(element('#sp-model-key') + '.value === ""');
    await setValue('.sp-model-address input', 'https://example.com/v1');
    await setValue('#sp-model-key', 'demo-only');
    await click('.sp-model-key button');
    await has('.sp-model-catalog select');
    await wait(element('.sp-model-actions .sp-button--primary') + '.disabled');
    await setValue('.sp-model-catalog input', 'MODEL-4');
    await wait(element('.sp-model-catalog select') + '.options.length === 2');
    await js(`(() => {
      const select = document.querySelector('.sp-model-catalog select');
      select.value = 'demo/model-4';
      select.dispatchEvent(new Event('change', {bubbles:true}));
    })()`);
    await wait('!' + element('.sp-model-actions .sp-button--primary') + '.disabled');
    await click('.sp-model-row .sp-model-link');
    await wait(element('input[aria-label="模型名"]') + '.value === "demo/model-4"');
    await setValue('.sp-model-address input', 'https://example.org/v1');
    await wait(element('#sp-model-key') + '.value === "" && !' + element('.sp-model-catalog'));
    await click('.sp-model-form input[value="builtin"]');
    await wait('!' + element('.sp-model-providers'));
    process.stdout.write('Model service · presets, catalog, search, manual entry and key isolation · ' + theme + '\n');
    await click('.sp-settings .modal-header button');
    await wait('!' + element('.sp-settings'));
  }
  const demoRuntime = await js('window.playspell.bootstrap().then(state => state.runtime)');
  broadcast('playspell:event:runtime', { ...demoRuntime, account: null, models: [] });
  await has('.home-service-choices');
  await click('.home-service-choices button:first-child');
  await wait(element('.sp-settings .account-card button') + '.textContent.includes("登录 ChatGPT")');
  await has('.sp-settings .environment-summary');
  await wait(element('.sp-settings__version') + '.textContent.includes(' + JSON.stringify(BRAND.version) + ')');
  await wait(element('.sp-settings .environment-summary strong') + '.textContent.includes("网页游戏") || '
    + element('.sp-settings .environment-summary strong') + '.textContent.includes("环境已就绪") || '
    + element('.sp-settings .environment-summary strong') + '.textContent.includes("环境可以运行")');
  await click('.sp-settings .modal-header button');
  await click('.home-service-choices button:last-child');
  await has('.sp-model-form input[value="external"]:checked');
  await click('.sp-settings .modal-header button');
  broadcast('playspell:event:runtime', {
    ...demoRuntime, account: { type: 'model-service' },
    modelService: { provider: 'qwen', baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1', model: 'qwen-flash' },
    capabilities: { ...demoRuntime.capabilities, imageGeneration: false, externalImageGeneration: false },
  });
  await wait(element('.home-engine-pill') + '.textContent.includes("图像")');
  await click('.home-model-trigger');
  await has('.sp-model-form input[value="qwen-flash"]:checked');
  await click('.sp-model-notes .sp-model-link');
  await has('.sp-settings__nav button[data-section="media"][aria-current="page"]');
  await click('.sp-settings .modal-header button');
  broadcast('playspell:event:runtime', demoRuntime);
  await has('.home-model-trigger[aria-haspopup="menu"]');
  process.stdout.write('First use · ChatGPT, API Key, model settings and image setup\n');
  await click('.home-idea-starters button');
  await wait(element('.home-project-path') + '.textContent.includes("水彩手绘风")');
  await click('.sp-home-launch-btn');
  await has('.sp-studio-bar [data-status="running"]');
  await wait('!' + element('.sp-engine-notice') + ' && !' + element('.sp-godot-setup'));
  await wait(element('.sp-title strong') + '.textContent !== "手动选址测试"');
  await click('.compact-create');
  await click('.home-project-location [aria-label="保存到"]');
  await wait(element('.home-project-path') + '.textContent.endsWith("/手动选择/手动选址测试")');
  await click('.home-location-actions button:nth-child(2)');
  await wait(element('.home-project-path') + '.textContent.endsWith("/新游戏")');
  await click('.sp-home [aria-label="设置"]');
  await click('.sp-settings__nav button[data-section="defaults"]');
  await click('.sp-settings input[name="sp-location-mode"][value="ask"]');
  await click('.sp-settings .modal-footer .sp-button--primary');
  await wait(element('.sp-settings .modal-footer [role="status"]') + '.textContent.includes("已保存")');
  await click('.sp-settings .modal-header button');
  await wait(element('.home-project-location') + '.textContent.includes("开始时会请你选文件夹")');
  await click('.home-idea-starters button:last-child');
  const setEngineType = (type: 'godot' | 'auto') => js(`(() => {
    const select = ${element('.home-project-type select')};
    select.value = ${JSON.stringify(type)};
    select.dispatchEvent(new Event('change', {bubbles:true}));
  })()`);
  const godotAction = (label: string) => `[...document.querySelectorAll('.sp-godot-setup .modal-footer button')]
    .find(button => button.textContent.trim() === ${JSON.stringify(label)})`;
  const chooseGodotAction = async (label: string) => {
    const button = godotAction(label);
    await wait(button + ' && !(' + button + ').disabled');
    await js('(' + button + ').click()');
  };
  const checkGodotLayout = async () => {
    const [width, height] = window.getContentSize();
    const [minWidth, minHeight] = window.getMinimumSize();
    const initialTheme = await js('document.documentElement.dataset.theme');
    const toggle = '.sp-home [aria-label="切换主题"]';
    const sizes = [[width, height], [minWidth, 620], [360, 570]] as const;
    window.setMinimumSize(360, 570);
    try {
      for (const theme of ['light', 'dark']) {
        if (await js('document.documentElement.dataset.theme') !== theme) await click(toggle);
        await wait('document.documentElement.dataset.theme === ' + JSON.stringify(theme));
        for (const [testWidth, testHeight] of sizes) {
          window.setContentSize(testWidth, testHeight);
          await wait('window.innerWidth === ' + testWidth);
          const fits = await js(`(() => {
            const dialog = document.querySelector('.sp-godot-setup');
            const bounds = dialog.getBoundingClientRect();
            const sections = [...dialog.querySelectorAll('.modal-header, .modal-content, .modal-footer')];
            const insets = sections.map(section => {
              const css = getComputedStyle(section);
              return [Number.parseFloat(css.paddingLeft), Number.parseFloat(css.paddingRight)];
            });
            const inside = (node, section, index) => {
              const r = node.getBoundingClientRect();
              const s = section.getBoundingClientRect();
              return r.left >= s.left + insets[index][0] - 1 && r.right <= s.right - insets[index][1] + 1
                && node.scrollWidth <= node.clientWidth + 1;
            };
            const [header, content, footer] = sections;
            return bounds.left >= 0 && bounds.right <= innerWidth && dialog.scrollWidth <= dialog.clientWidth + 1
              && insets.every(([left, right]) => left >= 14 && left === right && left === insets[0][0])
              && inside(header.querySelector('h2'), header, 0)
              && [...content.querySelectorAll('p, label')].every(node => inside(node, content, 1))
              && [...footer.querySelectorAll('button')].every(node => inside(node, footer, 2));
          })()`);
          if (!fits) throw new Error(`Godot 提示布局超出边距 · ${theme} · ${testWidth}px`);
        }
      }
    } finally {
      window.setContentSize(width, height);
      window.setMinimumSize(minWidth, minHeight);
      if (await js('document.documentElement.dataset.theme') !== initialTheme) await click(toggle);
    }
  };
  await setEngineType('godot');
  await wait(element('.home-project-type') + '.textContent.includes("网页导出模板")');
  await click('.sp-home-launch-btn');
  await has('.sp-godot-setup');
  await wait(godotAction('打开环境设置') + ' && !' + element('.sp-godot-reminder'));
  await wait(element('.home-project-path') + '.textContent.endsWith("/手动选择/手动选址测试")');
  await click('.sp-godot-setup .modal-header button');
  await setEngineType('auto');
  const beforeCancel = await js('window.playspell.bootstrap().then(state => state.projects.length)');
  await click('.sp-home-launch-btn');
  await wait(element('.sp-godot-setup h2') + '?.textContent === "这款游戏更适合用 Godot"');
  await wait(godotAction('现在安装') + ' && ' + godotAction('先用网页版做') + ' && ' + godotAction('取消'));
  await has('.sp-godot-reminder input');
  await checkGodotLayout();
  await chooseGodotAction('取消');
  await wait('!' + element('.sp-godot-setup'));
  if (await js('window.playspell.bootstrap().then(state => state.projects.length)') !== beforeCancel) {
    throw new Error('取消 Godot 推荐时仍创建了项目');
  }
  await click('.sp-home-launch-btn');
  await chooseGodotAction('现在安装');
  await has('.sp-settings .environment-settings');
  await wait('!' + element('.sp-godot-setup'));
  await click('.sp-settings .modal-header button');
  await click('.home-location-actions button:first-child');
  await wait(element('.home-project-location [role="status"]') + '?.textContent.includes("已设为默认位置")');
  await click('.sp-home-launch-btn');
  await has('.sp-godot-setup');
  await click('.sp-godot-reminder input');
  await wait(element('.sp-godot-reminder input') + '.checked && !' + element('.sp-godot-reminder input') + '.disabled');
  await chooseGodotAction('先用网页版做');
  await has('.sp-studio-bar [data-status="running"]');
  await wait(element('.sp-engine-notice') + '?.textContent.includes("画面和玩法可能会简单一些")');
  await wait('document.body.innerText.includes("已改用网页版制作") && !document.body.innerText.includes("已为你选定最适合这款玩法的轻快网页游戏引擎")');
  await wait(element('.sp-title strong') + '.textContent === "手动选址测试"');
  const fresh = '手动选址测试';
  await has(rail(fresh) + ' .project-icon-fallback');
  await deliver(fresh, primary);
  const before = await imageReady(rail(fresh), 'asset');
  await deliver(fresh, artwork);
  const after = await imageReady(rail(fresh), 'ai');
  if (before === after) throw new Error('新项目图标未替换');
  await click('.sp-studio-bar button:nth-child(2)');
  const folder = '.library-folder[aria-label^="在访达中显示 手动选址测试"]';
  await wait(element(folder) + '?.textContent.endsWith("/手动选择/手动选址测试")');
  await wait(element(folder) + '.previousElementSibling.textContent.includes("网页游戏")');
  await click(folder);
  process.stdout.write('Creation options · lightweight Web, Godot setup, cancel, install, choose Web, mute reminder and library location\n');
  process.stdout.write('New project · initial → square asset → AI icon without navigation\n');
}
