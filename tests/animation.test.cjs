const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const source = html.match(/<script>([\s\S]*?)<\/script>/)[1];

function start({ reduced = false, width = 1105, height = 893, audioFails = false, deferAudio = false } = {}) {
  const listeners = {}, documentListeners = {}, elements = new Map(),timers=new Map();
  const sound={plays:0,pauses:0,pending:[]};
  let timerId=0;
  let pending = null, clock = 0;
  const media = { matches: reduced, addEventListener() {} };
  const noop = (...args) => {
    for (const arg of args) if (typeof arg === 'number') assert.ok(Number.isFinite(arg), 'Invalid drawing coordinate');
  };
  const context = () => new Proxy({
    createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) })
  }, { get: (object, key) => key in object ? object[key] : noop, set: () => true });
  function element(id = '') {
    const events = {}, classes = new Set(),attributes=new Map();
    return {
      id, tagName: /hit|butterfly-|petal-|dew-|toggle/.test(id) ? 'BUTTON' : 'CANVAS',
      dataset: {}, style: {}, disabled: false, hidden: false,
      value:id==='music-volume'?'60':'',paused:true,volume:1,muted:false,
      classList: { toggle: (name, on) => on ? classes.add(name) : classes.delete(name), remove: name => classes.delete(name), contains: name => classes.has(name) },
      addEventListener: (name, fn) => { events[name] = fn; },
      setAttribute: (name,value)=>attributes.set(name,value),getAttribute:name=>attributes.get(name),
      setPointerCapture:()=>{},
      emit(name,props={}) { return events[name]?.({target:this,preventDefault(){},...props}); },
      click() { if (!this.disabled && !this.hidden) return events.click?.({ target: this }); },
      async play(){
        sound.plays++;
        if(deferAudio)await new Promise(resolve=>sound.pending.push(resolve));
        if(audioFails)throw new Error('Media playback blocked');
        this.paused=false;events.playing?.();
      },
      pause(){const changed=!this.paused;this.paused=true;sound.pauses++;if(changed)events.pause?.();},
      getContext: () => context(),
      getBoundingClientRect: () => ({ left: 200, top: 30, width: 510, height: 600 })
    };
  }
  const get = id => { if (!elements.has(id)) elements.set(id, element(id)); return elements.get(id); };
  const sandbox = {
    innerWidth: width, innerHeight: height,
    document: { hidden: false, getElementById: get, createElement: () => element(), addEventListener: (name,fn)=>documentListeners[name]=fn },
    window: { addEventListener: (name, fn) => { listeners[name] = fn; } },
    performance:{now:()=>clock},
    setTimeout:(fn,delay)=>{const id=++timerId;timers.set(id,{fn,at:clock+delay});return id;},
    clearTimeout:id=>timers.delete(id),
    matchMedia: () => media,
    requestAnimationFrame: fn => { pending = fn; return 1; },
    cancelAnimationFrame: () => { pending = null; }
  };
  vm.runInNewContext(source, sandbox);
  function advance(seconds) {
    for (let i = 0; i < Math.ceil(seconds * 20); i++) {
      clock += 50;
      if (pending) { const callback = pending; pending = null; callback(clock); }
      for(const [id,timer] of [...timers])if(timer.at<=clock){timers.delete(id);timer.fn();}
    }
  }
  function key(code, target = get('flowers')) {
    listeners.keydown({ code, target, preventDefault() {} });
  }
  return { get, advance, key, sound, timers, hide: hidden=>{sandbox.document.hidden=hidden;documentListeners.visibilitychange();}, hasFrame: () => pending !== null, resize: (w, h) => {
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

test('holding the moon launches one wish; short press and cancellation remain distinct',()=>{
  const app=start(),moon=app.get('moon-hit');
  moon.emit('pointerdown',{pointerId:1,button:0});app.advance(1.1);
  assert.equal(moon.dataset.wish,'charging');
  moon.emit('pointerup',{pointerId:1});moon.click();
  assert.equal(moon.dataset.wish,'flying');assert.equal(moon.disabled,true);
  app.advance(3.5);assert.equal(moon.dataset.wish,'idle');assert.equal(moon.disabled,false);
  moon.emit('pointerdown',{pointerId:2,button:0});app.advance(.1);moon.emit('pointerup',{pointerId:2});moon.click();
  assert.equal(moon.dataset.wish,'idle');assert.equal(moon.disabled,true);
  app.advance(5.5);
  moon.emit('pointerdown',{pointerId:3,button:0});app.advance(1);moon.emit('pointercancel');
  assert.equal(moon.dataset.wish,'idle');assert.equal(moon.disabled,false);
  moon.emit('keydown',{code:'Space',repeat:false});app.advance(.8);moon.emit('keyup',{code:'Space'});
  assert.equal(moon.dataset.wish,'flying');
});

test('dew slides once, reappears, and resets on replay',()=>{
  const app=start();app.advance(6);const leaf=app.get('dew-0');
  assert.equal(leaf.dataset.state,'ready');leaf.click();assert.equal(leaf.dataset.state,'rolling');assert.equal(leaf.disabled,true);
  app.advance(3);assert.equal(leaf.dataset.state,'ready');assert.equal(leaf.disabled,false);
  leaf.click();app.key('Enter');assert.equal(leaf.hidden,true);
  app.advance(6);assert.equal(leaf.dataset.state,'ready');
});

test('dawn can be started, reversed, and does not override a manual choice',()=>{
  const app=start();app.advance(9);
  const toggle=app.get('dawn-toggle'),sky=app.get('night');
  assert.equal(sky.dataset.phase,'night');toggle.click();app.advance(12);
  assert.equal(sky.dataset.phase,'transition');app.advance(13);
  assert.equal(sky.dataset.phase,'dawn');assert.equal(app.get('moon-hit').hidden,true);
  toggle.click();app.advance(25);
  assert.equal(sky.dataset.phase,'night');assert.equal(app.get('moon-hit').hidden,false);
});

test('reduced motion offers immediate dawn, dew, and wish without animation',()=>{
  const app=start({reduced:true}),moon=app.get('moon-hit');
  moon.emit('pointerdown',{pointerId:1});app.advance(1);moon.emit('pointerup',{pointerId:1});
  assert.equal(moon.dataset.wish,'flying');assert.equal(app.hasFrame(),false);
  app.get('dew-0').click();assert.equal(app.get('dew-0').dataset.state,'rolling');assert.equal(app.get('dew-0').disabled,false);
  app.get('dawn-toggle').click();assert.equal(app.get('night').dataset.phase,'dawn');assert.equal(app.hasFrame(),false);
});

test('music is opt-in, pauses with visibility and animation, and stops on request',async()=>{
  const app=start(),button=app.get('music-toggle'),audio=app.get('music-track');app.advance(.2);
  assert.equal(app.sound.plays,0);assert.equal(audio.paused,true);assert.equal(button.getAttribute('aria-pressed'),'false');
  await button.click();assert.equal(button.dataset.state,'playing');assert.equal(app.sound.plays,1);assert.equal(audio.paused,false);assert.equal(audio.volume,.6);
  app.hide(true);await Promise.resolve();assert.equal(button.dataset.state,'paused');assert.equal(app.timers.size,0);
  app.hide(false);await new Promise(setImmediate);assert.equal(button.dataset.state,'playing');
  app.key('Space');await Promise.resolve();assert.equal(button.dataset.state,'paused');
  await button.click();assert.equal(button.dataset.state,'off');assert.equal(audio.paused,true);assert.equal(app.timers.size,0);
});

test('a pending play does not report success and can be cancelled',async()=>{
  const app=start({deferAudio:true}),button=app.get('music-toggle'),audio=app.get('music-track');
  const loading=button.click();
  assert.equal(button.dataset.state,'loading');assert.equal(button.getAttribute('aria-pressed'),'false');
  await button.click();assert.equal(button.dataset.state,'off');
  app.sound.pending.shift()();await loading;
  assert.equal(audio.paused,true);assert.equal(button.dataset.state,'off');
});

test('volume input controls the media element, and a network error is visible',async()=>{
  const app=start(),button=app.get('music-toggle'),audio=app.get('music-track'),volume=app.get('music-volume');
  await button.click();assert.equal(app.get('music-volume-control').hidden,false);
  volume.value='35';volume.emit('input');assert.equal(audio.volume,.35);
  audio.emit('error');assert.equal(button.dataset.state,'unavailable');assert.equal(button.getAttribute('aria-pressed'),'false');assert.equal(audio.paused,true);
});

test('the supplied MP3 clip is bundled, loops, and has no autoplay',()=>{
  const media=html.match(/<audio\b[^>]*id="music-track"[^>]*>/)[0];
  assert.match(media,/src="assets\/reflections-041-115\.mp3"/);
  assert.match(media,/\bloop\b/);assert.match(media,/preload="none"/);assert.doesNotMatch(media,/\bautoplay\b/);
  assert.ok(fs.statSync(path.join(__dirname,'..','assets','reflections-041-115.mp3')).size>10000);
});

test('an audio error leaves the visual scene usable',async()=>{
  const app=start({audioFails:true});await app.get('music-toggle').click();
  assert.equal(app.get('music-toggle').dataset.state,'unavailable');
  assert.equal(app.get('music-toggle').getAttribute('aria-pressed'),'false');
  assert.equal(app.hasFrame(),true);assert.equal(app.timers.size,0);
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
