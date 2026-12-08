// Isolated browser profile + loopback caching proxy. No personal saves/accounts.
import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
const dir = path.dirname(fileURLToPath(import.meta.url));
const root = 'https://raw.githubusercontent.com/web-ports/geometry-dash/eeb12c1d265446e5683cd60a86e4cb1e274ec591/';
const cache = process.env.GD_CACHE ? path.resolve(process.env.GD_CACHE) : path.join(dir, '.cache', 'assets');
const output = path.join(dir, 'results');
await fs.mkdir(output, { recursive: true });
const pending = new Map();
const server = http.createServer(async (req, res) => {
  try {
    const rel = decodeURIComponent(new URL(req.url, 'http://localhost').pathname).slice(1);
    if (rel === 'vnet' || rel === 'mods/status') { res.writeHead(503); res.end('Offline benchmark'); return; }
    let bytes;
    if (rel === 'index.html') bytes = await fs.readFile(path.join(dir, '..', 'index.html'));
    else {
      const file = path.resolve(cache, rel);
      if (!file.startsWith(cache + path.sep)) throw Error('Invalid path');
      try { bytes = await fs.readFile(file); }
      catch {
        if (!pending.has(rel)) pending.set(rel, (async () => {
          const r = await fetch(root + rel);
          if (!r.ok) throw Error(`HTTP ${r.status}: ${rel}`);
          const data = Buffer.from(await r.arrayBuffer());
          await fs.mkdir(path.dirname(file), { recursive: true }); await fs.writeFile(file, data); return data;
        })().finally(() => pending.delete(rel)));
        bytes = await pending.get(rel);
      }
    }
    res.setHeader('Content-Type', rel.endsWith('.html') ? 'text/html' : rel.endsWith('.js') ? 'text/javascript' : rel.endsWith('.json') ? 'application/json' : 'application/octet-stream');
    res.end(bytes);
  } catch (e) { res.writeHead(404); res.end(String(e)); }
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const origin = `http://127.0.0.1:${server.address().port}/`;
let browser;
try {
  browser = await chromium.launch({ headless: process.env.HEADED !== '1',
    ...(process.env.GD_BROWSER ? { executablePath: process.env.GD_BROWSER } : { channel: 'msedge' }),
    args: ['--autoplay-policy=no-user-gesture-required'] });
  for (const mode of (process.env.GD_MODES || 'off,safe,off,safe').split(',')) {
    const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
    const page = await context.newPage();
    await page.addInitScript(() => {
      window.watchdog = { scheduled: 0, fired: 0 };
      const native = window.setTimeout;
      window.setTimeout = (fn, ms, ...args) => {
        if (ms !== 100 || typeof fn !== 'function') return native(fn, ms, ...args);
        watchdog.scheduled++;
        return native(() => { watchdog.fired++; fn(...args); }, ms);
      };
    });
    const url = new URL('index.html', origin);
    for (const [k,v] of Object.entries({ files:origin, server:origin, res:'1280x720', gdDiagnostics:'1', runtimeTuning:mode })) url.searchParams.set(k,v);
    // Optional upstream yield mode is for controlled experiments only; no cap
    // is enabled by this harness or by the production patch.
    if (process.env.GD_YIELD) url.searchParams.set('yield', process.env.GD_YIELD);
    await page.goto(url.href);
    await page.waitForFunction(() => window.gd_port?.__presented, null, { timeout:240000 });
    await page.waitForTimeout(Number(process.env.GD_WARMUP_MS || 60000));
    if (process.env.GD_SCENE === 'level') {
      await page.mouse.click(640,530,{delay:50}); await page.waitForTimeout(1000);
      await page.mouse.click(640,350,{delay:50}); await page.waitForTimeout(2000);
      await page.mouse.click(640,220,{delay:50}); await page.waitForTimeout(15000);
    }
    const cdp = await context.newCDPSession(page);
    if (process.env.GD_CPU) { await cdp.send('Emulation.setCPUThrottlingRate',{rate:Number(process.env.GD_CPU)}); await page.waitForTimeout(15000); }
    await page.evaluate(() => { gdResetPerformanceReport(); watchdog = {scheduled:0,fired:0}; });
    if (process.env.GD_PROFILE === '1') { await cdp.send('Profiler.enable'); await cdp.send('Profiler.start'); }
    for (let i=0;i<140;i++) {
      await cdp.send('Input.dispatchKeyEvent',{ type:'keyDown', key:'Shift', code:'ShiftLeft', windowsVirtualKeyCode:16, timestamp:Date.now()/1000 });
      await cdp.send('Input.dispatchKeyEvent',{ type:'keyUp', key:'Shift', code:'ShiftLeft', windowsVirtualKeyCode:16, timestamp:Date.now()/1000 });
      await page.waitForTimeout(53+i%7);
    }
    const name = `${Date.now()}-${mode}`;
    if (process.env.GD_PROFILE === '1') await fs.writeFile(path.join(output,name+'.cpuprofile'), JSON.stringify((await cdp.send('Profiler.stop')).profile));
    const result = await page.evaluate(() => ({ report:gdPerformanceReport(), watchdog }));
    if (mode === 'off' ? result.report.tuning?.applied !== false : result.report.tuning?.applied !== true) throw Error('Unexpected runtime patch state');
    result.conditions = { mode, scene:process.env.GD_SCENE || 'menu', cpu:process.env.GD_CPU || '1', yield:process.env.GD_YIELD || 'guest setting' };
    await fs.writeFile(path.join(output,name+'.json'),JSON.stringify(result,null,2));
    await page.screenshot({path:path.join(output,name+'.png')});
    console.log(name, JSON.stringify({input:result.report.inputDispatchMs,frames:result.report.frames,watchdog:result.watchdog}));
    await context.close();
  }
} finally { await browser?.close(); server.close(); }
