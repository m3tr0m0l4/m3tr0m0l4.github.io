# Geometry Dash runtime investigation

Investigated December 7, 2026. Upstream asset commit:
[`eeb12c1`](https://github.com/web-ports/geometry-dash/tree/eeb12c1d265446e5683cd60a86e4cb1e274ec591),
runtime `bdd38bf1f740c727`, GD 2.2091 / Geode 6.0.0.

**The investigation does not establish native-like input-to-display latency.**
The default fix removes redundant browser tasks. Shorter cooperative slices
helped some input tails but regressed other workloads, so they are experimental,
not the default. The evidence does not justify promising a general latency or FPS
improvement. Further substantial improvements need runtime source and more devices.

## What changed

The generated JS waits for either rAF or a 100 ms watchdog. Originally, the loser
was never cancelled: every normal vsynced frame left a timer that subsequently
executed a no-op task. The launcher now cancels the loser. It preserves the same
resolution time, guest clock update, watchdog duration, visibility behavior and
guest-selected presentation policy. **No new FPS cap, frame wait or timer delay.**

The patch runs only against the SHA-256 of the audited JS, with exact replacement
count checks. An unknown runtime passes through unchanged. Nothing in Wasm,
save migration, IndexedDB names, game settings, account requests, mod installation,
Geode, Globed or the Railway relay is rewritten. The launcher stays self-contained.

* `?runtimeTuning=off`: original downloaded runtime, for rollback and A/B testing.
* Default / `?runtimeTuning=safe`: watchdog cleanup only.
* `?runtimeTuning=short-slices`: additionally changes the maximum browser microtask
  slice at existing guest thread switches from 16 to 4 ms. **Can regress frame
  times on constrained CPUs.** It does not cap FPS, but is not recommended generally.
* `?gdDiagnostics=1`: bounded rAF interval and dispatch-to-next-submission sampling.
  Regular play does not run this extra rAF loop or instrument guest exports / GL.

The existing menu's performance report includes tuning identity, submission frame
percentiles, browser rAF intervals, dispatch percentiles, visibility, audio queue
statistics and AudioContext base/output latency. `gdPerformanceReport()` returns
the same object; `gdResetPerformanceReport()` resets the frame/input observation
window. Audio totals are explicitly since startup. Samples are bounded, so these
are recent rolling distributions, not whole-session percentiles.

## Measurements and limitations

Windows, Edge 158.0.4370.61, headless, 1280×720, Intel Iris Xe through ANGLE D3D11,
hardware WebGL2. Playwright 1.65.2; real browser-dispatched CDP events in isolated
test profiles. The first baseline preceded runtime edits. Assets were proxied from
the pinned repository into a local disk cache; test relay requests were unavailable.
No personal saves or accounts were used. Most scheduling comparisons forced the
upstream `mc` mode to examine the high-FPS case without adding a cap.

Watchdog experiment (alternating original/cleanup, existing `raf` policy):

| Run | Cleanup | Submitted frames | Redundant watchdog callbacks | Frame p99 ms | Input dispatch p95 ms |
| --- | --- | ---: | ---: | ---: | ---: |
| 1 | no | 292 | 293 | 33.2 | 14.5 |
| 2 | yes | 292 | 0 | 24.4 | 12.8 |
| 3 | no | 261 | 261 | 395.6 | 12.6 |
| 4 | yes | 284 | 0 | 38.9 | 13.7 |

Callbacks are counted in observation windows: a callback from a preceding window
can explain a count one higher than current frames. Resource loading explains
some large hitches. **The reproducible improvement is eliminating the callbacks;
input and frame-time numbers here do not prove a general latency improvement.**
Raw observations: [timers.json](timers.json).

The final unmodified-launcher browser harness smoke test also confirmed build
gating and report generation: original 521 fired watchdogs; safe 0 (555 scheduled).
Reports are retained in [browser-validation.json](browser-validation.json). That
shorter-warmup integration check ran alongside the investigation browser and is
not used as a controlled frame-time or latency comparison.

Short-slice experiments:

* Loading/animated menu, 70 key-downs per sample: original dispatch p95
  17.8 / 9.2 / 16.6 ms; fixed 4 ms: 6.0 / 5.2 / 5.7 ms. Guest submission p99
  remained roughly 19–21 ms. Fetch-driven stalls remained, and varied by sample.
* Stereo Madness repeatedly dying/restarting: original dispatch p95
  5.4 / 5.9 / 5.8 ms; 4 ms: 6.5 / 5.3 / 5.3 ms. No consistent large gain.
* At 4× CDP CPU throttling, fixed 4 ms regressed submission p99 from
  201/236 ms to 296/424 ms. This is why it is not enabled by default.
* An input-pending-aware 4 ms variant was also rejected. Warmed gameplay showed
  little benefit, and CPU-throttled samples regressed. Not shipped.

Raw observations: [sweep.json](sweep.json), [gameplay.json](gameplay.json),
[throttled.json](throttled.json), [input-aware.json](input-aware.json),
[input-aware-throttled.json](input-aware-throttled.json). Order and all samples
are retained, including regressions. These are short exploratory samples, not
statistically controlled hardware comparisons. CPU throttling is not a physical
Chromebook. JIT tiering, scene animation, loading and process overhead affect the
results. Later warmed gameplay was much faster than initial runs, demonstrating
why averages and a single before/after run are insufficient.

## Input and cooperative scheduling

Browser input is dispatched on the same main thread as guest execution and GL.
The launcher's event handlers call synchronous Wasm exports directly. JSPI wraps
`main` and `rxc_thread_start` in promising exports; input exports are not promising.
Runtime imports that actually suspend are wrapped in a cancellation registry.
Removing that registry would break disposal of suspended guest stacks.

Guest thread handoffs normally resolve promises as microtasks. These are not
browser input task opportunities. `_rxc_js_thread_switch` only switches to
`RXCT.macro` (MessageChannel) after `performance.now()-lastMacro > 16`.
Guest frame yields, sleeps and I/O also give browser tasks opportunities. A shorter
slice cannot interrupt a long Wasm function between existing suspension points.

Measured input export costs in the initial run: 100 key calls took about 1.7 ms
total; 50 character calls rounded to zero; 50 mouse calls took 0.8 ms; 49 raw-mouse
queries took 0.2 ms. Removing the raw-input path is unsupported by this evidence
and could break mods. Motion is already deduplicated by position.

The compiled Wasm was downloaded, its sections/name table parsed, and runtime
functions disassembled with WABT while replacing unrelated lifted game bodies
with unreachable stubs in an **analysis-only** copy. Key findings:

* `rxc_ev_key` records a press frame and delays a key-up until press frame + 2;
  `host_flush_key_ups` implements that deferred release. Thus very short keyboard
  taps are intentionally extended, unlike native physical release timing.
* `rxc_ev_mouse` updates button state and calls `user32_host_mouse`. That path
  generates raw input and posts window messages; mouse button edges are not
  coalesced like motion. The keyboard's two-frame hold is absent here.
* `user32_raw_mouse` coalesces only motion without button flags. It uses a bounded
  event ring. `GetAsyncKeyState` reads current keyboard state.
* `rt_preempt` has a `GD_PORT_PREEMPT_BUDGET` instruction/checkpoint setting
  (default 16384, accepted 1024–1048576), not a millisecond frame limiter.
  Changing it without source-level scheduling analysis is not justified.
* `GD_PORT_INPUT` is a frame-indexed input replay facility, not an input-latency
  switch; `GD_PORT_PEEK` is a memory dump facility. Neither should be enabled for play.

No binary rewriting of key holds, state arrays, checkpoints or guest instructions
is shipped. Correct removal of artificial holds needs an ordered edge queue tied
to actual guest consumption, not a delayed JS release timer or direct memory patch.

## Rendering, contention and presentation

Hardware rendering was verified with `WEBGL_debug_renderer_info`. Actual attributes
already included `alpha:false`, `antialias:false`, `preserveDrawingBuffer:false`,
`powerPreference:high-performance`. Desynchronization was false; the existing
experimental hint remains optional. A context hint is not proof of lower latency.

In steady menu and level samples, instrumented `finish`, `flush`, `getParameter`,
`getError`, `getQueryParameter`, `readPixels`, `fenceSync`, `clientWaitSync` recorded
no calls. Buffer uploads and draw calls were active. Adding `gl.finish`, readback,
fences or forced flushes would add synchronization without evidence of a benefit.
No graphics worker is enabled; worker-only frames-in-flight settings do not apply.

CPU sampling through CDP found substantial lifted guest / Geode work, with buffer
uploads, socket polling and JSPI transitions among the runtime costs. File loading
was a major source of initial hitches; runtime slow-frame records correlated them
with fetch waits. Nothing supports disabling Geode/Globed/network polling silently.

`Module.perf()` timestamps guest **submission**, not physical presentation. We
observed hundreds of submissions per second alongside ~16.7 ms browser rAF
opportunities. High reported FPS therefore does not establish either smooth
display cadence or low latency. Dispatch-to-next-submission measurements also
do not establish that the guest consumed that particular event. Browser traces
with GPU/compositor tracks and an external high-speed camera/photodiode are needed
for actual input-to-photon latency. No such measurement is claimed here.

## Audio

Guest WASAPI initialized with 2227 frames at 48 kHz (46.4 ms). PCM is copied from
Wasm into a transferable array, then queued by the AudioWorklet. Its target starts
at 35 ms, decays toward 25 ms, rises after underruns, and can reach 200 ms. The queue
target is not total audible latency: producer cadence, device buffers and browser
output latency also contribute. The runtime already requests interactive latency.

Initial gameplay samples had 2–4 gaps per observation; later warmed samples mostly
had none. CPU-throttled samples raised the adaptive target toward 200 ms. Blindly
lowering the target would risk more gaps. `GD_PORT_AUDIO_LEAD_MS`, found in the
binary, belongs to the separate XAudio2 producer path, not evidence of a WASAPI
fix. Audio producer priority / urgent checkpoints already exist. Queue policy,
sample rate and guest audio clocks are unchanged.

## Reproduce and continue

In this folder, using Node 22+ and installed Microsoft Edge:

```powershell
npm.cmd ci
npm.cmd test
npm.cmd run bench
```

`test` validates all launcher inline scripts, exact build gating, rollback and both
race winners with stale callbacks. `bench` starts a loopback asset proxy, caches
about 487 MiB of engine data plus demanded game resources, uses isolated browser
profiles, alternates original/safe, and saves reports/screenshots to `results/`.
Local cached assets isolate CDN variability after the first load. It intentionally
does not test live online features. The default 60-second warmup is a starting
point; inspect screenshots and fetch/compilation activity before accepting samples.

Environment options: `GD_BROWSER` executable path, `HEADED=1`, `GD_MODES`
(`off,safe,short-slices` in desired order), `GD_WARMUP_MS`, `GD_CPU` CDP slowdown,
`GD_YIELD` existing upstream mode (`mc` for uncapped scheduling comparison),
`GD_SCENE=level` for a coordinate-based Stereo Madness navigation attempt,
`GD_PROFILE=1` for CPU profiles, `GD_CACHE` for an existing asset cache. Always inspect
the scene screenshot: coordinate navigation can fail or encounter new dialogs.
Profiles alter timings; collect them separately from final latency measurements.

To reproduce the Wasm inspection after caching the runtime:

```powershell
node inspect-wasm.mjs .cache/assets/runtimes/bdd38bf1f740c727 .cache/analysis
```

This verifies the original binary hash and disassembles an analysis-only module
with unrelated game functions stubbed to keep WABT memory usage manageable. It
does not modify cached assets or generate a playable replacement binary.

The distributed repository exposes JS and compiled Wasm, assets and relay.py;
its tree has no runtime C/C++ sources, build.py, source maps or library.js. Its
single public branch and README, author repository listings, public code searches,
and the separate `genizy/gd-webport-server` repository did not reveal the original
runtime sources. The latter contains a relay, not the compiler/runtime. Embedded
paths such as `rt/win32/wasapi.c` are references, not provided source files.

The next substantial upstream work needs `library.js`, guest user32/input,
thread/preemption, guest OpenGL swap and WASAPI sources plus the reproducible
compiler/build configuration. Priorities: timestamp ordered input through guest
consumption, eliminate the two-frame keyboard hold safely, shorten uninterruptible
guest spans, investigate render-ahead from compositor traces, and correlate PCM
production deadlines with queue/output latency. Keep clocks and physics unchanged.
Re-test saves, account login/cloud saves, Geode installs and Globed through Railway
with dedicated test accounts before any guest-runtime rebuild is deployed.

The current change leaves those paths intact, but no authenticated account,
multiplayer session, physical touch device, high-refresh monitor or Chromebook
compatibility test was performed. It is a conservative runtime fix and a measured
investigation foundation; native parity remains unresolved.
