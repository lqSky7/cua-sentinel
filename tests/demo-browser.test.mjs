import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

const chrome = [process.env.CHROME_BIN, '/usr/bin/chromium', '/usr/bin/google-chrome', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].find(p => p && existsSync(p));
const root = new URL('../', import.meta.url);
const paths = new Map([
  ['/demo/', ['demo/index.html', 'text/html']],
  ['/sdk/cua-sentinel-sdk.js', ['sdk/cua-sentinel-sdk.js', 'text/javascript']]
]);

async function until(fn) {
  for (let i = 0; i < 100; i++) {
    const result = await fn();
    if (result) return result;
    await delay(100);
  }
  throw Error('Timed out waiting for local browser');
}

test('local browser: demo initialization, real click and keyboard/touch input, callback and event', { skip: !chrome || typeof WebSocket === 'undefined', timeout: 30000 }, async () => {
  const server = createServer(async (request, response) => {
    const file = paths.get(request.url);
    if (!file) { response.writeHead(404).end(); return; }
    response.writeHead(200, { 'Content-Type': file[1] }).end(await readFile(new URL(file[0], root)));
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const url = `http://127.0.0.1:${server.address().port}/demo/`;
  const profile = await mkdtemp(join(tmpdir(), 'cua-demo-'));
  const browser = spawn(chrome, ['--headless', '--disable-background-networking', '--no-first-run',
    '--remote-debugging-port=0', '--user-data-dir=' + profile,
    ...(process.env.CI_CHROME_NO_SANDBOX === '1' ? ['--no-sandbox'] : []), url], { stdio: 'ignore' });
  let ws;
  try {
    const portInfo = await until(() => readFile(join(profile, 'DevToolsActivePort'), 'utf8').catch(() => null));
    const port = portInfo.split('\n')[0];
    const page = await until(async () => {
      const pages = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
      return pages.find(p => p.type === 'page' && p.url === url);
    });
    ws = new WebSocket(page.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => { ws.addEventListener('open', resolve, {once:true}); ws.addEventListener('error', reject, {once:true}); });
    let id = 0;
    const replies = new Map();
    const runtimeExceptions = [];
    ws.addEventListener('message', ({data}) => {
      const message = JSON.parse(data);
      if (message.method === 'Runtime.exceptionThrown') runtimeExceptions.push(message.params);
      if (message.id && replies.has(message.id)) {
        const { resolve, reject } = replies.get(message.id); replies.delete(message.id);
        if (message.error) reject(Error(JSON.stringify(message.error))); else resolve(message.result);
      }
    });
    const command = (method, params = {}) => new Promise((resolve, reject) => {
      replies.set(++id, {resolve, reject}); ws.send(JSON.stringify({id, method, params}));
    });
    const evaluate = async expression => {
      const response = await command('Runtime.evaluate', {expression, returnByValue:true});
      assert.equal(response.exceptionDetails, undefined, JSON.stringify(response.exceptionDetails));
      return response.result.value;
    };
    await command('Runtime.enable');
    await until(() => evaluate('Boolean(window.CUASentinel?.getState().initialized)'));
    assert.match(await evaluate('document.querySelector("#status").textContent'), /SDK initialized/);
    await evaluate(`window.demoUpdates=[]; window.addEventListener('cua-sentinel:update', e => demoUpdates.push(e.detail)); CUASentinel.init({threshold:0.7}); true`);
    const button = name => evaluate(`(() => {const r=document.getElementById(${JSON.stringify(name)}).getBoundingClientRect(); return {x:r.x+r.width/2,y:r.y+r.height/2};})()`);
    const click = async name => {
      const {x,y} = await button(name);
      await command('Input.dispatchMouseEvent',{type:'mouseMoved',x,y});
      await command('Input.dispatchMouseEvent',{type:'mousePressed',x,y,button:'left',clickCount:1});
      await command('Input.dispatchMouseEvent',{type:'mouseReleased',x,y,button:'left',clickCount:1});
    };
    const state = () => evaluate('CUASentinel.getState()');
    const count = n => until(async () => (await state()).observedClicks === n);
    await click('first'); await count(1);
    assert.equal((await state()).lastResult.reason, 'insufficient_clicks');
    assert.equal(await evaluate('document.getElementById("control-status").textContent'), 'Selected A.');
    await evaluate('document.getElementById("second").focus()');
    await command('Input.dispatchKeyEvent', {type:'keyDown',key:' ',code:'Space',windowsVirtualKeyCode:32});
    await command('Input.dispatchKeyEvent', {type:'keyUp',key:' ',code:'Space',windowsVirtualKeyCode:32});
    await count(2);
    assert.equal((await state()).lastResult.reason, 'keyboard_navigation');
    const {x,y} = await button('third');
    await command('Emulation.setTouchEmulationEnabled', {enabled:true,maxTouchPoints:1});
    await command('Input.dispatchTouchEvent', {type:'touchStart',touchPoints:[{x,y}]});
    await command('Input.dispatchTouchEvent', {type:'touchEnd',touchPoints:[]});
    await count(3);
    assert.equal((await state()).lastResult.reason, 'non_mouse_input');
    await command('Emulation.setTouchEmulationEnabled', {enabled:false});
    await click('second'); await count(4);
    await click('third'); await count(5);
    const final = await state();
    assert.equal(final.lastResult.abstain,false);
    assert.equal(final.scoredClicks,1); assert.equal(final.abstainedClicks,4);
    assert.equal(final.abstentionRate,0.8);
    assert.equal(await evaluate('document.getElementById("observed").textContent'),'5');
    assert.equal(await evaluate('document.getElementById("rate").textContent'),'80.0%');
    assert.equal(await evaluate('window.demoUpdates.length'),5);
    assert.equal(await evaluate('document.getElementById("control-status").textContent'),'Selected C.');
    assert.deepEqual(runtimeExceptions,[]);
  } finally {
    ws?.close(); browser.kill();
    await new Promise(resolve => { if (browser.exitCode !== null) resolve(); else browser.once('exit', resolve); });
    await new Promise(resolve => server.close(resolve));
    await rm(profile,{recursive:true,force:true,maxRetries:5,retryDelay:100});
  }
});
