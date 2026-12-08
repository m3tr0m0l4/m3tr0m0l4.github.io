import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import vm from 'node:vm';

const html = await fs.readFile(new URL('../index.html', import.meta.url), 'utf8');
for (const m of html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/g)) new vm.Script(m[1]);
const source = html.slice(html.indexOf('async function tuneGDRuntime'), html.indexOf('/* Exact runtime routes'));
const tune = vm.runInNewContext(source + ';tuneGDRuntime', { crypto, TextEncoder, Uint8Array });
const cache = new URL('.cache/gd.js', import.meta.url);
await fs.mkdir(new URL('.cache/', import.meta.url), { recursive: true });
let original;
try { original = await fs.readFile(cache, 'utf8'); }
catch {
  const response = await fetch('https://raw.githubusercontent.com/web-ports/geometry-dash/eeb12c1d265446e5683cd60a86e4cb1e274ec591/runtimes/bdd38bf1f740c727/gd.js');
  assert(response.ok); original = await response.text(); await fs.writeFile(cache, original);
}
assert.equal((await tune(original, 'off')).code, original);
assert.equal((await tune(original + '\n')).code, original + '\n', 'Unknown builds must pass through unchanged');
const safe = await tune(original);
assert(safe.status.applied);
assert.equal((safe.code.match(/lastMacro > 16/g) || []).length, 2, 'Default guest scheduling must stay intact');
assert.equal((await tune(original, 'short-slices')).status.budgetMs, 4);
new vm.Script(safe.code);

// Execute the REAL patched race with either callback winning, including a stale
// callback already queued before cancellation. Both must resolve exactly once.
const start = safe.code.indexOf('    let done = false, frameRequest, timeout;');
const end = safe.code.indexOf('\n  });', start);
const race = safe.code.slice(start, end);
for (const winner of ['raf', 'timeout']) {
  let callbacks = {}, resolutions = 0, cancelled = [];
  const ctx = { RXC: { disposed: false }, RXCT: {}, st: {}, performance: { now: () => 123 },
    r: () => resolutions++, requestAnimationFrame: fn => (callbacks.raf = fn, 11),
    setTimeout: (fn, ms) => { assert.equal(ms, 100); callbacks.timeout = fn; return 22; },
    cancelAnimationFrame: id => cancelled.push(id), clearTimeout: id => cancelled.push(id) };
  vm.runInNewContext(race, ctx);
  callbacks[winner](); callbacks.raf(); callbacks.timeout();
  assert.equal(resolutions, 1); assert.deepEqual(cancelled, [22, 11]);
  assert.equal(ctx.st.fstart, 123); assert.equal(ctx.RXCT.lastMacro, 123);
}
console.log('Inline syntax, pinned-build guard, rollback, opt-in and both watchdog race paths passed.');
