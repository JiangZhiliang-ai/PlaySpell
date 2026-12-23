// No app server, npm scripts from generated games, or writes to past runs.
import { BrowserWindow, nativeImage } from 'electron';
import { cp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { GameplayExperienceEvaluator } from '../dist/main/gameplayExperienceEvaluator.js';
import { PreviewServer } from '../dist/main/previewServer.js';
import { verifyWebProductionBuild } from '../dist/main/webProductionBuild.js';

const source = process.argv[2] ?? 'fixtures';
const fixtures = source === 'fixtures';
if (!fixtures && !/^\d{8}T\d{9}Z$/.test(source)) throw new Error('Expected fixtures or a run timestamp');
const stamp = new Date().toISOString().replace(/[-:.]/gu, '');
const output = resolve('.playspell-eval/offline', stamp);
const input = resolve('.playspell-eval/runs', source);
const ids = fixtures ? ['inert', 'local', 'dead-restart', 'static-poses', 'dead-move', 'pause-fade', 'live-behind-pause'] :
  JSON.parse(await readFile(join(input, 'prompts.json'), 'utf8')).map(row => row.id);
console.log(output);
await mkdir(output, { recursive: true });
const server = new PreviewServer();
const evaluator = new GameplayExperienceEvaluator({
  createWindow: opts => new BrowserWindow(opts),
  decodePng: png => nativeImage.createFromBuffer(png),
});
const rows = [];
try {
  for (const id of ids) {
    if (!/^[a-z0-9][a-z0-9_-]{0,63}$/.test(id)) throw new Error('Invalid project id');
    const root = join(output, id);
    if (fixtures) await fixture(root, id);
    else await cp(join(input, id), root, {
      recursive: true, preserveTimestamps: true, verbatimSymlinks: true,
      filter: file => !['artifacts','node_modules','.git'].some(name => file.endsWith('/' + name)),
    });
    const build = await verifyWebProductionBuild(root);
    if (!build.ok && !build.stale) throw new Error(build.detail);
    const previewUrl = await server.start(id, root, {
      directory: 'dist', sourceFallback: false, sourceAssetOverlay: false,
    });
    const report = await evaluator.evaluate({
      projectRoot: root, previewUrl, expectedEngine: 'web', expectedEntrypoint: 'dist/index.html',
    });
    await server.stop(id);
    const row = {
      id, build: build.reason, verdict: report.verdict, score: report.score, duration: report.durationMs,
      report: id + '/' + report.reportPath, failed: report.checks.filter(c => c.status === 'repair').map(c => c.id),
      errors: report.errors?.slice(0, 2), pairs: report.pairs?.length,
    };
    console.log(JSON.stringify(row));
    rows.push(row);
    await writeFile(join(output, 'summary.json'), JSON.stringify(rows, null, 2) + '\n');
    if (fixtures) {
      const failure = {inert:'input-response','dead-restart':'restart','static-poses':'continuous-render','dead-move':'input-response','live-behind-pause':'input-response'}[id];
      if (row.errors.length || !row.pairs || (failure ? !row.failed.includes(failure) : row.verdict !== 'pass')) {
        process.exitCode = 1;
      }
    }
  }
} finally {
  await server.stopAll();
}

async function fixture(root, variant) {
  await mkdir(join(root, '.playspell'), { recursive: true });
  await mkdir(join(root, 'dist'));
  const actions = Object.fromEntries(Object.entries({
    start:'Enter', move:'ArrowRight', primary:'Space', pause:'Escape', restart:'KeyR',
  }).map(([action, code]) => [action,{ inputs:[{type:'key',code,holdMs:action === 'move' ? 450 : 60}] }]));
  const ids = ['ready','start','move','primary','pause','resume','restart'];
  const visible = {kind:'canvas-not-blank',description:'Visible game'};
  const manifest = {
    schemaVersion: 1, engine:'web', updatedAt:new Date().toISOString(),
    entrypoint:{path:'dist/index.html',readyTimeoutMs:5000}, actions,
    journey: ids.map((id,i) => ({
      id, action:i === 0 ? 'launch' : id === 'resume' ? 'pause' : id, inputs:[],
      observe: i ? [{kind:'screen-change',description:id,baselineStepId:ids[i-1]}] : [visible],
      capture:id+'.png',
    })),
    success:[visible], limits:{maxRunMs:30000,stepTimeoutMs:5000},
  };
  await writeFile(join(root,'.playspell/playtest.json'), JSON.stringify(manifest));
  await writeFile(join(root,'dist/index.html'), `<!doctype html><style>*{margin:0}canvas{width:100vw;height:100vh}</style>
    <style>
    @keyframes reveal {from {opacity:0} to {opacity:1}}
    #veil {position:fixed;inset:0;background:#0007;color:white;font:48px sans-serif;animation:reveal .32s}
    </style><div id="veil" hidden>Paused</div>
    <canvas width="960" height="600"></canvas><script>
    const game=${JSON.stringify(variant)},ctx=document.querySelector("canvas").getContext("2d");
    let t=0,x=100,held=false,play=false,paused=false,pulse=0;
    onkeydown=e=>{
      if(game==="inert")return;
      if(e.code==="Enter")play=true;
      if(e.code==="Escape"){
        paused=!paused;
        if(game==="pause-fade"||game==="live-behind-pause")document.getElementById("veil").hidden=!paused;
      }
      if(e.code==="ArrowRight" && game!=="dead-move") {held=true;if(game==="static-poses")x=300}
      if(e.code==="Space")pulse=40;
      if(e.code==="KeyR"&&game!=="dead-restart"){play=false;x=100;pulse=0}
    };
    onkeyup=e=>{if(e.code==="ArrowRight")held=false};
    function draw(){
      if(!paused||game==="live-behind-pause"){t++;if(game!=="static-poses"){if(held)x+=4;if(pulse)pulse--}}
      for(let y=0;y<600;y+=20){ctx.fillStyle="hsl("+((y+t*9)%360)+" 70% 40%)";ctx.fillRect(0,y,960,20)}
      ctx.fillStyle=paused?"#444":!play?"#000":pulse?"#ff0":"#fff";
      ctx.fillRect(x,260-pulse,32,32);requestAnimationFrame(draw)
    }
    requestAnimationFrame(draw)
    </script>`);
}
