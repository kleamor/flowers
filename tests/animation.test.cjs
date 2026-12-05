const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const source = html.match(/<script>([\s\S]*?)<\/script>/)[1];

function start({ reduced = false, width = 1105, height = 893 } = {}) {
  const listeners = {}, elements = new Map();
  let pending = null, clock = 0;
  const media = { matches: reduced, addEventListener() {} };
  const noop = (...args) => {
    for (const arg of args) if (typeof arg === 'number') assert.ok(Number.isFinite(arg), 'Invalid drawing coordinate');
  };
  const context = () => new Proxy({
    createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) })
  }, { get: (object, key) => key in object ? object[key] : noop, set: () => true });
  function element(id = '') {
    const events = {}, classes = new Set();
    return {
      id, tagName: /hit|butterfly-|petal-/.test(id) ? 'BUTTON' : 'CANVAS',
      dataset: {}, style: {}, disabled: false, hidden: false,
      classList: { toggle: (name, on) => on ? classes.add(name) : classes.delete(name), remove: name => classes.delete(name), contains: name => classes.has(name) },
      addEventListener: (name, fn) => { events[name] = fn; },
      click() { if (!this.disabled && !this.hidden) events.click?.({ target: this }); },
      getContext: () => context(),
      getBoundingClientRect: () => ({ left: 200, top: 30, width: 510, height: 600 })
    };
  }
  const get = id => { if (!elements.has(id)) elements.set(id, element(id)); return elements.get(id); };
  const sandbox = {
    innerWidth: width, innerHeight: height,
    document: { hidden: false, getElementById: get, createElement: () => element(), addEventListener: () => {} },
    window: { addEventListener: (name, fn) => { listeners[name] = fn; } },
    matchMedia: () => media,
    requestAnimationFrame: fn => { pending = fn; return 1; },
    cancelAnimationFrame: () => { pending = null; }
  };
  vm.runInNewContext(source, sandbox);
  function advance(seconds) {
    for (let i = 0; i < Math.ceil(seconds * 20); i++) {
      clock += 50;
      if (pending) { const callback = pending; pending = null; callback(clock); }
    }
  }
  function key(code, target = get('flowers')) {
    listeners.keydown({ code, target, preventDefault() {} });
  }
  return { get, advance, key, hasFrame: () => pending !== null, resize: (w, h) => {
    sandbox.innerWidth = w; sandbox.innerHeight = h; listeners.resize();
  } };
}

test('all three surprises coexist and do not restart the bouquet', () => {
  const app = start(); app.advance(12);
  const flower = app.get('flowers'), butterfly = app.get('butterfly-0');
  const moon = app.get('moon-hit'), petal = app.get('petal-0');
  assert.equal(flower.dataset.state, 'bloomed');
  assert.equal(butterfly.dataset.state, 'idle');
  assert.equal(petal.hidden, false);
  butterfly.click(); moon.click(); petal.click();
  assert.equal(butterfly.dataset.state, 'flying');
  assert.equal(butterfly.disabled, true);
  assert.equal(moon.disabled, true);
  assert.equal(petal.hidden, true);
  assert.equal(flower.dataset.state, 'bloomed');
  assert.equal(app.get('phrase').classList.contains('visible'), true);
  // Key presses on native buttons must not trigger the global replay handler.
  app.key('Enter', moon); assert.equal(flower.dataset.state, 'bloomed');
  app.advance(3.1);
  assert.equal(butterfly.dataset.state, 'landed');
  assert.equal(butterfly.disabled, false);
  assert.equal(moon.disabled, true);
  app.advance(2.5); assert.equal(moon.disabled, false);
  butterfly.click(); assert.equal(butterfly.dataset.state, 'flying');
});

test('caught petals stay caught for their cycle; replay clears all surprises', () => {
  const app = start(); app.advance(12);
  const petal = app.get('petal-0'); petal.click();
  app.advance(2); assert.equal(petal.hidden, true);
  app.advance(15); assert.equal(petal.hidden, false);
  app.get('moon-hit').click(); app.get('butterfly-1').click();
  app.key('Space'); assert.equal(app.get('flowers').dataset.state, 'paused');
  assert.equal(app.hasFrame(), false);
  app.key('Enter'); assert.equal(app.get('flowers').dataset.state, 'blooming');
  assert.equal(app.get('moon-hit').disabled, false);
  assert.equal(app.get('butterfly-1').hidden, true);
  assert.equal(app.get('phrase').classList.contains('visible'), false);
  app.advance(12); assert.equal(app.get('butterfly-1').dataset.state, 'idle');
});

test('reduced motion retains static, usable surprises without a frame loop', () => {
  const app = start({ reduced: true, width: 390, height: 844 });
  assert.equal(app.hasFrame(), false);
  app.get('butterfly-0').click();
  assert.equal(app.get('butterfly-0').dataset.state, 'landed');
  assert.equal(app.get('petal-0').hidden, false);
  app.get('petal-0').click(); assert.equal(app.get('petal-0').hidden, true);
  app.get('moon-hit').click(); assert.equal(app.get('moon-hit').disabled, false);
  assert.equal(app.get('flowers').dataset.state, 'still');
  assert.equal(app.hasFrame(), false);
});

test('moon hit area follows viewport resizing and retains a touch target', () => {
  const app = start({ reduced: true });
  const moon = app.get('moon-hit');
  const before = parseFloat(moon.style.left);
  app.resize(390, 844);
  const size = parseFloat(moon.style.width), left = parseFloat(moon.style.left);
  assert.ok(size >= 48);
  assert.ok(left < before && left >= 0 && left + size <= 390);
});
