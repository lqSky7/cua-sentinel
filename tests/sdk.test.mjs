import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { execFileSync } from 'node:child_process';

const sdk = fs.readFileSync(new URL('../sdk/cua-sentinel-sdk.js', import.meta.url), 'utf8');
const plain = value => JSON.parse(JSON.stringify(value));
function harness() {
  const listeners = new Map();
  let time = 0;
  const window = {
    innerWidth: 1000, innerHeight: 800,
    addEventListener(type, callback) {
      const list = listeners.get(type) || [];
      list.push(callback); listeners.set(type, list);
    },
    dispatchEvent(e) { for (const callback of listeners.get(e.type) || []) callback(e); }
  };
  const context = vm.createContext({ window, performance: { now: () => time }, CustomEvent: class {
    constructor(type, options) { this.type = type; this.detail = options.detail; }
  } });
  vm.runInContext(sdk, context);
  const emit = (type, props = {}) => {
    time += 17;
    window.dispatchEvent({ type, ...props });
  };
  const click = (x, y, pointerType = 'mouse', legacy = false) => {
    const props = { clientX: x, clientY: y, pointerType, pointerId: 1 };
    emit('pointermove', props);
    emit('pointerdown', props);
    emit('pointerup', props);
    emit('click', { clientX: x, clientY: y, detail: 1, ...(legacy ? {} : { pointerType }) });
  };
  return { api: window.CUASentinel, window, emit, click, listeners, context };
}

test('explicit init activates listener exactly once; callback, event and state agree', () => {
  const { api, window, emit, click, listeners, context } = harness();
  const results = [], events = [];
  window.addEventListener('cua-sentinel:update', e => events.push(e.detail));
  assert.equal(api.getState().initialized, false);
  assert.equal(api.getState().abstentionRate, null);
  emit('click', { detail: 1, pointerType: 'mouse', clientX: 5, clientY: 5 });
  assert.equal(api.getState().observedClicks, 0);
  api.init({ onScore: result => results.push(result) });
  api.init({ threshold: 0.7 });
  vm.runInContext(sdk, context); // Re-including script must not replace live SDK.
  assert.equal(window.CUASentinel, api);
  assert.equal(listeners.get('click').length, 1);
  click(100, 100); click(240, 240); click(400, 300);
  assert.equal(results.length, 3); assert.equal(events.length, 3);
  assert.deepEqual(results, events);
  assert.equal(results[0].reason, 'insufficient_clicks');
  assert.equal(results[1].reason, 'insufficient_clicks');
  assert.equal(results[2].abstain, false);
  assert.equal(typeof results[2].score, 'number');
  assert.equal(results[2].modelVersion, 'CUASentinel-LOSO-LogReg-v2');
  assert.equal(api.getState().threshold, 0.7);
  assert.equal(api.getState().minClicks, 3);
  assert.equal(api.getState().observedClicks, 3);
  assert.equal(api.getState().abstentionRate, 2 / 3);
  assert.equal(api.getState().scoredClicks, 1);
  assert.equal(api.getState().abstainedClicks, 2);
  assert.equal(results[2].flagged, results[2].score >= 0.7);
  assert.equal(results[2].inferMs, results[2].latencyMs);
  assert.equal(results[2].abstained, results[2].abstain);
  assert.deepEqual(plain(api.getState().lastResult), plain(results[2]));
  api.evaluate(); api.getState();
  assert.equal(results.length, 3); assert.equal(api.getState().observedClicks, 3);
  const snapshot = api.getState(); snapshot.abstentionReasons.insufficient_clicks = -1;
  assert.equal(api.getState().abstentionReasons.insufficient_clicks, 2);
});

test('touch and pen are abstained per click, do not poison later mouse clicks', () => {
  const { api, click, emit } = harness();
  const results = [];
  api.init({ onScore: r => results.push(r) });
  click(50, 60, 'touch');
  click(100, 110);
  click(230, 240, 'pen');
  click(320, 350);
  emit('click', { detail: 0, clientX: 0, clientY: 0 });
  click(450, 460);
  assert.deepEqual(results.map(r => r.reason).slice(0, 5), [
    'non_mouse_input','insufficient_clicks','non_mouse_input','insufficient_clicks','keyboard_navigation'
  ]);
  assert.equal(results[5].abstain, false);
  assert.equal(results[5].clicks, 3);
  for (const r of results.slice(0, 5)) { assert.equal(r.score, null); assert.equal(r.flagged, false); }
  assert.equal(api.getState().observedClicks, 6);
  assert.equal(api.getState().abstentionRate, 5 / 6);
  assert.deepEqual(plain(api.getState().abstentionReasons), {non_mouse_input:2, insufficient_clicks:2, keyboard_navigation:1});
});

test('legacy clicks use recent matching pointer release; unknown input abstains', () => {
  const { api, click, emit } = harness();
  const results = [];
  api.init({ onScore: r => results.push(r) });
  click(100, 100, 'touch', true);
  click(100, 100, 'mouse', true);
  emit('click', { detail: 1, clientX: 100, clientY: 100 });
  click(220, 220, 'mouse', true); click(380, 380, 'mouse', true);
  assert.deepEqual(results.slice(0, 4).map(r => r.reason), ['non_mouse_input','insufficient_clicks','unknown_pointer_input','insufficient_clicks']);
  assert.equal(results[4].abstain, false);
});

test('stationary and keyboard interactions abstain exactly once each', () => {
  const { api, click, emit } = harness();
  const results = [];
  api.init({ onScore: r => results.push(r) });
  click(100, 100); click(100, 100); click(100, 100);
  emit('click', { detail: 0, pointerType: 'mouse', clientX: 100, clientY: 100 });
  assert.deepEqual(results.map(r => r.reason), ['insufficient_clicks','insufficient_clicks','stationary_clicks','keyboard_navigation']);
  assert.equal(api.getState().abstentionRate, 1);
  assert.equal(api.getState().scoredClicks, 0);
});

test('re-init callback replacement and explicit removal; invalid options atomic', () => {
  const { api, click } = harness();
  let old = 0, fresh = 0;
  api.init({ onScore: () => old++ });
  api.init({ threshold: 0.8 });
  api.init({ onScore: undefined });
  assert.throws(() => api.init({ threshold: NaN, onScore: () => fresh++ }), /threshold/);
  assert.throws(() => api.init({ minClicks: 1 }), /minClicks/);
  assert.throws(() => api.init({ onScore: 123 }), /onScore/);
  click(100, 100);
  api.init({ onScore: () => fresh++ }); click(220, 220);
  api.init({ onScore: null }); click(340, 340);
  assert.equal(old, 1); assert.equal(fresh, 1);
  assert.equal(api.getState().observedClicks, 3);
  assert.equal(api.getState().threshold, 0.8);
});

test('documented claims and embedded model synchronized with artifact', () => {
  execFileSync(process.execPath, ['scripts/sync-model.mjs', '--check'], { cwd: new URL('..', import.meta.url) });
});
