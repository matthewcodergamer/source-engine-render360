// Render360 on-screen controller for touch devices.
//
// A gamepad-style overlay above the game canvas. Buttons are sent to the
// engine as ordinary keyboard and mouse events (Portal's default bindings),
// so nothing in the engine has to change. Touches that miss every button fall
// through to the canvas, where Source's touch layer turns them into camera
// look (pre.js writes a touch.cfg with one full-screen look zone).
;(() => {
  'use strict';

  let touch = false;
  try { touch = navigator.maxTouchPoints > 0 && matchMedia('(pointer: coarse)').matches; } catch (_) {}
  if (!touch) return;

  // While the mouse is captured, browsers report every touch at the spot where
  // the mouse was, so the stick would only ever push one way. The engine asks
  // for capture where it is offered (appframework/sdlmgr.cpp); a touch screen
  // never needs it.
  try {
    Element.prototype.requestPointerLock = undefined;
    Element.prototype.webkitRequestPointerLock = undefined;
  } catch (_) {}

  // The engine treats every changed touch it is told about as camera look. Give
  // it only the fingers that are on the picture, never one that is on a control.
  for (const type of ['touchstart', 'touchmove', 'touchend', 'touchcancel']) {
    document.addEventListener(type, (event) => {
      if (!event.target || event.target.id !== 'canvas') return;
      const own = Array.from(event.changedTouches).filter((t) => t.target === event.target);
      if (own.length !== event.changedTouches.length) {
        Object.defineProperty(event, 'changedTouches', { value: own });
      }
    }, { capture: true, passive: true });
  }

  const KEYS = {
    W: { key: 'w', code: 'KeyW', keyCode: 87 },
    A: { key: 'a', code: 'KeyA', keyCode: 65 },
    S: { key: 's', code: 'KeyS', keyCode: 83 },
    D: { key: 'd', code: 'KeyD', keyCode: 68 },
    E: { key: 'e', code: 'KeyE', keyCode: 69 },
    SPACE: { key: ' ', code: 'Space', keyCode: 32 },
    CTRL: { key: 'Control', code: 'ControlLeft', keyCode: 17, location: 1 },
    ESC: { key: 'Escape', code: 'Escape', keyCode: 27 },
    ENTER: { key: 'Enter', code: 'Enter', keyCode: 13 },
    TAB: { key: 'Tab', code: 'Tab', keyCode: 9 },
    F6: { key: 'F6', code: 'F6', keyCode: 117 },
    F9: { key: 'F9', code: 'F9', keyCode: 120 },
    UP: { key: 'ArrowUp', code: 'ArrowUp', keyCode: 38 },
    DOWN: { key: 'ArrowDown', code: 'ArrowDown', keyCode: 40 },
    LEFT: { key: 'ArrowLeft', code: 'ArrowLeft', keyCode: 37 },
    RIGHT: { key: 'ArrowRight', code: 'ArrowRight', keyCode: 39 },
  };

  // Two mappings. "game" drives Portal; "menu" drives Source's menus and
  // dialogs: the stick moves the selection, A/Start accept, B/Pause go back.
  // The mode follows the engine, which reports whether a menu is up
  // (appframework/sdlmgr.cpp); until its first report it is guessed from the
  // map being loaded.
  const MENU_KEYS = { a: 'ENTER', start: 'ENTER', x: 'ENTER', b: 'ESC', y: null, back: 'ESC',
    lb: 'LEFT', rb: 'RIGHT', lt: null, rt: null };
  let mode = 'menu';

  // Portal's default bindings. Positions are measured from the reference pad
  // (iPhone 11 landscape, 896x350 CSS px below Safari's bar), colours and round
  // face buttons and stick are Xenia's (touch_layout_library_ios.mm):
  // x/y are the top-left corner as fractions of the page, w/h in CSS px.
  // LB repeats the blue portal for the right hand, so it can be fired while
  // walking; a sticky key stays down until the next tap.
  const BUTTONS = [
    { id: 'pause', label: 'Pause', sub: 'Menu', key: 'ESC', tint: 'amber', menuToggle: true, x: .1094, y: .111, w: 92, h: 40 },
    { id: 'back', label: 'Back', sub: 'Quick save', key: 'F6', tint: 'slate', x: .4068, y: .111, w: 61, h: 40 },
    { id: 'start', label: 'Start', sub: 'Quick load', key: 'F9', tint: 'slate', x: .4955, y: .111, w: 65, h: 40 },
    { id: 'lb', label: 'LB', sub: 'Blue portal', mouse: 0, tint: 'sky', x: .6362, y: .120, w: 64, h: 40 },
    { id: 'rb', label: 'RB', sub: 'Use', key: 'E', tint: 'sky', x: .7243, y: .120, w: 65, h: 40 },
    { id: 'lt', label: 'LT', sub: 'Blue portal', mouse: 0, tint: 'mint', x: .1546, y: .419, w: 92, h: 39 },
    { id: 'rt', label: 'RT', sub: 'Orange portal', mouse: 2, tint: 'coral', x: .8058, y: .419, w: 92, h: 39 },
    { id: 'y', label: 'Y', sub: 'Stay crouched', key: 'CTRL', sticky: true, tint: 'amber', face: true, x: .7210, y: .473, w: 48, h: 48 },
    { id: 'x', label: 'X', sub: 'Use', key: 'E', tint: 'sky', face: true, x: .6680, y: .570, w: 48, h: 48 },
    { id: 'b', label: 'B', sub: 'Crouch', key: 'CTRL', tint: 'rose', face: true, x: .7734, y: .570, w: 48, h: 48 },
    { id: 'a', label: 'A', sub: 'Jump', key: 'SPACE', tint: 'mint', face: true, x: .7199, y: .670, w: 48, h: 48 },
  ];
  const STICK = { x: .1211, y: .551, w: 140, h: 140 };
  const REF_W = 896, REF_H = 350;

  const css = `
    #r360c { position: fixed; inset: 0; z-index: 25; pointer-events: none; display: none;
      font: 600 9px -apple-system, BlinkMacSystemFont, "SF Pro Text", system-ui, sans-serif; color: #e9eaee;
      -webkit-user-select: none; user-select: none; -webkit-touch-callout: none; }
    body.r360-playing #r360c.r360c-on { display: block; }
    #r360c { transition: opacity .45s ease; }
    /* Fades back when the screen is not being touched; any touch brings it
       straight back (and still presses the button under it). */
    #r360c.r360c-idle { opacity: .45; }
    /* The look of Xenia's own pad on iPhone (XeniOS, touch_control_shell_view_ios.mm):
       nearly clear glass, an outline in the control's colour, a white label, and the
       colour filling the glass only under a finger. No backdrop-filter: blurring the
       running game under every button costs GPU time on every frame. */
    #r360c button, #r360c-stick { pointer-events: auto; position: absolute; appearance: none; margin: 0; padding: 0;
      box-sizing: border-box; isolation: isolate; border: 0; border-radius: 999px;
      color: rgba(255,255,255,.96); font: inherit; font-weight: 700; text-shadow: 0 1px 1px rgba(0,0,0,.45);
      touch-action: none; opacity: .92;
      background: linear-gradient(rgba(255,255,255,.14), rgba(255,255,255,.05)) rgba(0,0,0,.18);
      display: flex; align-items: center; justify-content: center; line-height: 1;
      transition: transform .09s ease-out, opacity .09s ease-out, box-shadow .09s ease-out; }
    #r360c button::before, #r360c-stick::before, #r360c button::after, #r360c-stick::after {
      content: ""; position: absolute; inset: 0; border-radius: inherit; pointer-events: none; z-index: -1; }
    /* The outline, stronger at the top. */
    #r360c button::before, #r360c-stick::before { padding: var(--line, 2px);
      background: linear-gradient(rgba(var(--c), var(--top, .95)), rgba(var(--c), var(--low, .6)));
      -webkit-mask: linear-gradient(#000 0 0) content-box, linear-gradient(#000 0 0);
      -webkit-mask-composite: xor;
      mask: linear-gradient(#000 0 0) content-box exclude, linear-gradient(#000 0 0); }
    /* The colour under a finger. */
    #r360c button::after, #r360c-stick::after { opacity: 0; transition: opacity .09s ease-out; z-index: -2;
      background: linear-gradient(135deg, rgb(var(--lit)), rgb(var(--c))); }
    #r360c button.r360c-down, #r360c button.r360c-on-hold { opacity: 1; box-shadow: 0 0 .3em rgba(var(--c), .8), 0 0 1em rgba(var(--c), .5); }
    #r360c button.r360c-down { transform: scale(.93); }
    #r360c button.r360c-down::after, #r360c button.r360c-on-hold::after { opacity: .78; }
    /* Menus: only what drives them, clear of the menu text on the left. */
    #r360c[data-mode="menu"] button:not([data-id="pause"]):not([data-id="a"]):not([data-id="b"]) { display: none; }
    .r360c-amber { --c: 245,186,79;  --lit: 248,207,132; }
    .r360c-slate { --c: 153,171,196; --lit: 184,196,214; }
    .r360c-sky   { --c: 87,184,250;  --lit: 137,205,252; }
    .r360c-mint  { --c: 97,232,184;  --lit: 144,239,205; }
    .r360c-coral { --c: 250,143,102; --lit: 252,177,148; }
    .r360c-rose  { --c: 250,122,153; --lit: 252,162,184; }
    #r360c-stick { --c: 255,255,255; --lit: 110,231,183; --top: .7; --low: .32; --line: 2.5px; display: block; opacity: .78;
      background: linear-gradient(rgba(255,255,255,.07), rgba(255,255,255,.02)) rgba(0,0,0,.08); }
    #r360c-stick::after { background: rgb(52,211,153); }
    #r360c-stick.r360c-active { opacity: .88; }
    #r360c-stick.r360c-active::after { opacity: .07; }
    #r360c-stick .r360c-arrow { position: absolute; width: 9px; height: 9px; border: solid rgba(255,255,255,.85);
      border-width: 0 2.4px 2.4px 0; }
    #r360c-stick .r360c-label { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center;
      transition: opacity .1s; }
    #r360c-knob { position: absolute; box-sizing: border-box; border-radius: 50%; background: rgba(52,211,153,.3);
      border: 1.5px solid rgba(255,255,255,.55); box-shadow: 0 0 6px rgba(0,0,0,.28);
      opacity: 0; transition: opacity .1s; pointer-events: none; }
    #r360c-stick.r360c-active #r360c-knob { opacity: 1; }
    #r360c-stick.r360c-active .r360c-label { opacity: 0; }
    /* "Move buttons": the controls are dragged instead of pressed. */
    #r360c-edit { display: none; position: absolute; inset: 0; pointer-events: auto; touch-action: none;
      background: rgba(0,0,0,.45); }
    #r360c.r360c-editing { opacity: 1; }
    #r360c.r360c-editing #r360c-edit { display: block; }
    #r360c.r360c-editing button[data-id], #r360c.r360c-editing #r360c-stick { outline: 1.5px dashed rgba(255,255,255,.75); outline-offset: 3px; }
    #r360c-bar { position: absolute; left: 50%; top: 50%; transform: translate(-50%, -50%); text-align: center;
      font-size: 14px; }
    #r360c-bar p { margin: 0 0 12px; }
    #r360c #r360c-bar button { position: static; display: inline-block; margin: 0 5px; padding: 11px 18px; font-size: 15px;
      background: rgba(255,255,255,.18); color: #f5f5f7; opacity: 1; }
    #r360c #r360c-bar button::before, #r360c #r360c-bar button::after { content: none; }
    #r360c #r360c-bar button:last-child { background: #f5f5f7; color: #000; text-shadow: none; }
  `;

  // ------------------------------------------------------------------ input
  const held = new Map();   // key name -> press count (two buttons may share a key)

  function keyEvent(type, name) {
    const k = KEYS[name];
    if (!k) return;
    const event = new KeyboardEvent(type, {
      key: k.key, code: k.code, location: k.location || 0,
      keyCode: k.keyCode, which: k.keyCode, bubbles: true, cancelable: true,
    });
    // WebKit ignores keyCode/which in the init dictionary on some versions;
    // Emscripten's key handler reads them, so pin them on the instance.
    try { Object.defineProperty(event, 'keyCode', { get: () => k.keyCode }); } catch (_) {}
    try { Object.defineProperty(event, 'which', { get: () => k.keyCode }); } catch (_) {}
    window.dispatchEvent(event);
  }

  function press(name) {
    const count = held.get(name) || 0;
    held.set(name, count + 1);
    if (count === 0) keyEvent('keydown', name);
  }

  function release(name) {
    const count = held.get(name) || 0;
    if (count <= 1) {
      held.delete(name);
      if (count === 1) keyEvent('keyup', name);
    } else {
      held.set(name, count - 1);
    }
  }

  function mouseEvent(type, button) {
    const canvas = document.getElementById('canvas');
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const init = {
      bubbles: true, cancelable: true, view: window, button,
      buttons: type === 'mousedown' ? (button === 2 ? 2 : 1) : 0,
      clientX: rect.left + rect.width / 2, clientY: rect.top + rect.height / 2,
      screenX: rect.left + rect.width / 2, screenY: rect.top + rect.height / 2,
    };
    canvas.dispatchEvent(new MouseEvent(type, init));
  }

  let sticky = null;      // { name, button } while a sticky key is down

  function toggleSticky(name, button) {
    const down = sticky;
    dropSticky();
    if (down) { release(down.name); return; }
    sticky = { name, button };
    button.classList.add('r360c-on-hold');
    press(name);
  }

  function dropSticky() {
    if (sticky) sticky.button.classList.remove('r360c-on-hold');
    sticky = null;
  }

  function releaseAll() {
    dropSticky();
    for (const name of Array.from(held.keys())) {
      held.set(name, 1);
      release(name);
    }
  }

  // ------------------------------------------------------------------ build
  const root = document.createElement('div');
  root.id = 'r360c';
  const style = document.createElement('style');
  style.textContent = css;
  document.head.appendChild(style);

  // ------------------------------------------------------------------ arrange
  // Where the player dragged each control: its centre as fractions of the page.
  const PLACES_KEY = 'render360PadPlaces';
  let places = {};
  try { places = JSON.parse(localStorage.getItem(PLACES_KEY)) || {}; } catch (_) {}
  let editing = false;

  function savePlaces() {
    try { localStorage.setItem(PLACES_KEY, JSON.stringify(places)); } catch (_) {}
  }

  function makeMovable(el, id) {
    let pointer = null, dx = 0, dy = 0;
    el.addEventListener('pointerdown', (event) => {
      if (!editing || pointer !== null) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      pointer = event.pointerId;
      try { el.setPointerCapture(pointer); } catch (_) {}
      const rect = el.getBoundingClientRect();
      dx = rect.left + rect.width / 2 - event.clientX;
      dy = rect.top + rect.height / 2 - event.clientY;
    });
    el.addEventListener('pointermove', (event) => {
      if (event.pointerId !== pointer) return;
      event.stopImmediatePropagation();
      const page = pageSize();
      places[id] = [(event.clientX + dx) / page.W, (event.clientY + dy) / page.H];
      layout();
    });
    const drop = (event) => {
      if (event.pointerId !== pointer) return;
      event.stopImmediatePropagation();
      pointer = null;
      savePlaces();
    };
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) el.addEventListener(type, drop);
  }

  const editor = document.createElement('div');
  editor.id = 'r360c-edit';
  editor.innerHTML = '<div id="r360c-bar"><p>Drag the controls where you want them</p>' +
    '<button type="button">Reset</button><button type="button">Done</button></div>';
  root.appendChild(editor);

  function setEditing(on) {
    editing = on;
    root.classList.toggle('r360c-editing', on);
    releaseAll();
    menuStep(null);
    if (on) { wanted = true; apply(); }
    showMode();
  }
  const [resetButton, doneButton] = editor.querySelectorAll('button');
  resetButton.addEventListener('click', () => { places = {}; savePlaces(); layout(); });
  doneButton.addEventListener('click', () => setEditing(false));
  window.render360ArrangeController = () => setEditing(true);

  const elements = {};
  for (const spec of BUTTONS) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = `r360c-${spec.tint}${spec.face ? ' r360c-face' : ''}`;
    button.dataset.id = spec.id;
    button.textContent = spec.label;
    button.setAttribute('aria-label', `${spec.label}: ${spec.sub}`);
    root.appendChild(button);
    elements[spec.id] = button;
    makeMovable(button, spec.id);

    let pointer = null;
    const down = (event) => {
      event.preventDefault();
      event.stopPropagation();
      if (pointer !== null) return;
      pointer = event.pointerId;
      try { button.setPointerCapture(pointer); } catch (_) {}
      button.classList.add('r360c-down');
      if (spec.menuToggle) {
        // Escape opens the pause menu in a level and backs out of menus.
        keyEvent('keydown', spec.key);
        keyEvent('keyup', spec.key);
        releaseAll();
        if (inMap) guessMode(mode === 'game' ? 'menu' : 'game');
        return;
      }
      if (mode === 'menu') {
        const name = MENU_KEYS[spec.id];
        if (name) {
          keyEvent('keydown', name);
          keyEvent('keyup', name);
          // Backing out of the pause menu returns to the game.
          if (name === 'ESC' && inMap) guessMode('game');
        }
        return;
      }
      if (spec.sticky) {
        toggleSticky(spec.key, button);
        return;
      }
      if (spec.key) {
        press(spec.key);
      } else if (spec.mouse !== undefined) {
        mouseEvent('mousedown', spec.mouse);
      }
      button.dataset.held = '1';
    };
    const up = (event) => {
      if (pointer === null || event.pointerId !== pointer) return;
      event.preventDefault();
      pointer = null;
      button.classList.remove('r360c-down');
      if (button.dataset.held !== '1') return;
      delete button.dataset.held;
      if (spec.key) release(spec.key);
      else if (spec.mouse !== undefined) mouseEvent('mouseup', spec.mouse);
    };
    button.addEventListener('pointerdown', down);
    button.addEventListener('pointerup', up);
    button.addEventListener('pointercancel', up);
    button.addEventListener('lostpointercapture', up);
    button.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  // Move stick: 8-way WASD with a dead zone. Straight directions get slightly
  // more room than diagonals, so pushing forward does not drift sideways.
  const stick = document.createElement('div');
  stick.id = 'r360c-stick';
  stick.innerHTML = '<i class="r360c-arrow r360c-up"></i><i class="r360c-arrow r360c-down"></i>' +
    '<i class="r360c-arrow r360c-left"></i><i class="r360c-arrow r360c-right"></i>' +
    '<span class="r360c-label">Move</span><div id="r360c-knob"></div>';
  root.appendChild(stick);
  makeMovable(stick, 'stick');
  const knob = stick.querySelector('#r360c-knob');
  let stickPointer = null;
  let stickMode = null;   // the mode the stick was grabbed in
  let stickAt = null;     // where the finger is now
  const stickKeys = new Set();

  // Menu mode: one arrow press per direction change, then auto-repeat while
  // the stick is held, like a console pad in a list.
  let menuDir = null;
  let menuTimer = 0;
  function menuStep(dir) {
    if (dir === menuDir) return;
    menuDir = dir;
    clearTimeout(menuTimer);
    if (!dir) return;
    const tap = () => { keyEvent('keydown', dir); keyEvent('keyup', dir); };
    tap();
    const repeat = () => { if (menuDir !== dir) return; tap(); menuTimer = setTimeout(repeat, 140); };
    menuTimer = setTimeout(repeat, 380);
  }

  function setStickKeys(next) {
    if (mode === 'menu') {
      let dir = null;
      if (next.has('W')) dir = 'UP';
      else if (next.has('S')) dir = 'DOWN';
      else if (next.has('A')) dir = 'LEFT';
      else if (next.has('D')) dir = 'RIGHT';
      menuStep(dir);
      return;
    }
    menuStep(null);
    for (const name of stickKeys) if (!next.has(name)) { stickKeys.delete(name); release(name); }
    for (const name of next) if (!stickKeys.has(name)) { stickKeys.add(name); press(name); }
  }

  function moveStick(event) {
    stickAt = { clientX: event.clientX, clientY: event.clientY };
    // A menu opened under a held stick (pause, level load). It moves the pad to
    // the other corner, so wait until the game is back and carry on from there.
    if (mode !== stickMode) return;
    const rect = stick.getBoundingClientRect();
    const knobSize = knob.offsetWidth || 40;
    const maxX = Math.max(10, rect.width / 2 - knobSize / 2 - 4);
    const maxY = Math.max(10, rect.height / 2 - knobSize / 2 - 4);
    let dx = event.clientX - (rect.left + rect.width / 2);
    let dy = event.clientY - (rect.top + rect.height / 2);
    let nx = dx / maxX, ny = dy / maxY;
    const length = Math.hypot(nx, ny);
    if (length > 1) { nx /= length; ny /= length; }
    knob.style.transform = `translate(${nx * maxX}px, ${ny * maxY}px)`;
    const next = new Set();
    const ax = Math.abs(nx), ay = Math.abs(ny);
    if (Math.hypot(nx, ny) > 0.3) {
      const diagonal = 0.47;   // tan(25 degrees)
      if (ay > ax * diagonal) next.add(ny < 0 ? 'W' : 'S');
      if (ax > ay * diagonal) next.add(nx < 0 ? 'A' : 'D');
    }
    setStickKeys(next);
  }

  stick.addEventListener('pointerdown', (event) => {
    event.preventDefault();
    if (stickPointer !== null) return;
    stickPointer = event.pointerId;
    stickMode = mode;
    try { stick.setPointerCapture(stickPointer); } catch (_) {}
    stick.classList.add('r360c-active');
    moveStick(event);
  });
  stick.addEventListener('pointermove', (event) => {
    if (event.pointerId !== stickPointer) return;
    event.preventDefault();
    moveStick(event);
  });
  const endStick = (event) => {
    if (event.pointerId !== stickPointer) return;
    stickPointer = null;
    stick.classList.remove('r360c-active');
    knob.style.transform = '';
    setStickKeys(new Set());
  };
  stick.addEventListener('pointerup', endStick);
  stick.addEventListener('pointercancel', endStick);
  stick.addEventListener('lostpointercapture', endStick);

  // ------------------------------------------------------------------ layout
  // Safe-area insets. The game runs in a full-screen iframe, where env()
  // reports 0, so measure them in the (same-origin) parent page.
  function safeInsets() {
    const read = (doc) => {
      const probe = doc.createElement('div');
      probe.style.cssText = 'position:fixed;left:0;top:0;visibility:hidden;pointer-events:none;' +
        'padding:env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left)';
      doc.body.appendChild(probe);
      const cs = getComputedStyle(probe);
      const out = { t: parseFloat(cs.paddingTop) || 0, r: parseFloat(cs.paddingRight) || 0,
        b: parseFloat(cs.paddingBottom) || 0, l: parseFloat(cs.paddingLeft) || 0 };
      probe.remove();
      return out;
    };
    let own = { t: 0, r: 0, b: 0, l: 0 };
    try { own = read(document); } catch (_) {}
    try {
      if (window.parent && window.parent !== window && window.parent.document && window.parent.document.body) {
        const p = read(window.parent.document);
        return { t: Math.max(own.t, p.t), r: Math.max(own.r, p.r), b: Math.max(own.b, p.b), l: Math.max(own.l, p.l) };
      }
    } catch (_) {}
    return own;
  }

  // Thumb-zone layout, mirrored left/right:
  //   top row     Pause (left) · Back Start (centre) · LB RB (right)
  //   left thumb  Move pad in the bottom corner, LT just above it
  //   right thumb Y/X/B/A diamond level with the pad, RT just above it
  // Sizes and shapes come from the reference pad; positions are anchored to
  // the edges and safe area so spacing stays natural on any screen.
  function pageSize() {
    const vv = window.visualViewport;
    return { W: vv ? vv.width : window.innerWidth, H: vv ? vv.height : window.innerHeight };
  }

  function layout() {
    const { W, H } = pageSize();
    const k = Math.max(0.75, Math.min(1.35, Math.min(W / REF_W, H / REF_H)));
    const inset = safeInsets();
    const side = Math.max(inset.l, inset.r);          // the notch can be on either side
    const M = side + 40 * k;                           // side margin
    const top = inset.t + Math.max(38, 38 * k);        // below the ••• menu pill (8–30 px)
    const bottom = H - inset.b - 24 * k;
    root.style.fontSize = `${9 * k}px`;

    const spec = Object.fromEntries(BUTTONS.map((b) => [b.id, b]));
    const menu = mode === 'menu' && !editing;
    const put = (el, w, h, left, topY) => {
      const place = !menu && places[el.dataset.id || 'stick'];
      if (place) {
        left = Math.max(0, Math.min(W - w, place[0] * W - w / 2));
        topY = Math.max(0, Math.min(H - h, place[1] * H - h / 2));
      }
      el.style.width = `${w}px`;
      el.style.height = `${h}px`;
      const label = el === stick ? .105 : el.textContent.length > 2 ? .4 : .42;
      el.style.fontSize = `${Math.max(12, h * label)}px`;
      el.style.left = `${Math.round(left)}px`;
      el.style.top = `${Math.round(topY)}px`;
    };
    const dims = (id) => [spec[id].w * k, spec[id].h * k];

    // Top row.
    let [w, h] = dims('pause'); put(elements.pause, w, h, M, top);
    // Back and Start flank the 44 px ••• pill with a fixed gap.
    const flank = 22 + 12 * k;
    [w, h] = dims('back'); put(elements.back, w, h, W / 2 - flank - w, top);
    [w, h] = dims('start'); put(elements.start, w, h, W / 2 + flank, top);
    const [rbw, rbh] = dims('rb'); put(elements.rb, rbw, rbh, W - M - rbw, top);
    [w, h] = dims('lb'); put(elements.lb, w, h, W - M - rbw - 14 * k - w, top);

    // Left thumb: Move pad, LT above it.
    const sw = STICK.w * k, sh = STICK.h * k;
    const padLeft = M, padTop = bottom - sh;
    put(stick, sw, sh, padLeft, padTop);
    [w, h] = dims('lt'); put(elements.lt, w, h, padLeft + sw / 2 - w / 2, padTop - 14 * k - h);

    // Right thumb: face diamond level with the pad, RT above it.
    const [fw, fh] = dims('a');
    const dx = 46.5 * k, dy = 46.5 * k;
    const cx = W - M - fw / 2 - dx;
    const cy = padTop + sh / 2;
    put(elements.y, fw, fh, cx - fw / 2, cy - dy - fh / 2);
    put(elements.a, fw, fh, cx - fw / 2, cy + dy - fh / 2);
    put(elements.x, fw, fh, cx - dx - fw / 2, cy - fh / 2);
    put(elements.b, fw, fh, cx + dx - fw / 2, cy - fh / 2);
    [w, h] = dims('rt'); put(elements.rt, w, h, cx - w / 2, cy - dy - fh / 2 - 12 * k - h);

    if (menu) {
      // Select pad in the right corner with B and A above it, so the menu
      // text (bottom left) and dialogs (centre) stay readable and tappable.
      const left = W - M - sw;
      put(stick, sw, sh, left, padTop);
      put(elements.b, fw, fh, left + sw / 2 - 8 * k - fw, padTop - 14 * k - fh);
      put(elements.a, fw, fh, left + sw / 2 + 8 * k, padTop - 14 * k - fh);
    }

    // Move pad internals.
    const a = 11 * k;
    const arrows = {
      up: [sw / 2 - a / 2, 17 * k, -135], down: [sw / 2 - a / 2, sh - 17 * k - a, 45],
      left: [17 * k, sh / 2 - a / 2, 135], right: [sw - 17 * k - a, sh / 2 - a / 2, -45],
    };
    for (const [dir, [x, y, rot]] of Object.entries(arrows)) {
      const el = stick.querySelector(`.r360c-${dir}`);
      el.style.width = el.style.height = `${a}px`;
      el.style.left = `${x}px`;
      el.style.top = `${y}px`;
      el.style.transform = `rotate(${rot}deg)`;
    }
    const kn = .34 * sw;
    knob.style.width = knob.style.height = `${kn}px`;
    knob.style.left = `${(sw - kn) / 2}px`;
    knob.style.top = `${(sh - kn) / 2}px`;
  }

  // ------------------------------------------------------------------ state
  // Visible by default on touch screens, on the menus too, so the menus can
  // be driven with the stick and A. The ••• menu can hide or show it.
  let wanted = null;    // null = automatic, true/false = player's choice
  let inMap = false;

  function setMode(next) {
    if (mode === next) return;
    releaseAll();
    menuStep(null);
    for (const name of Array.from(stickKeys)) { stickKeys.delete(name); }
    mode = next;
    showMode();
    if (stickPointer !== null && stickAt) moveStick(stickAt);
  }

  function showMode() {
    const shown = editing ? 'game' : mode;
    root.dataset.mode = shown;
    stick.querySelector('.r360c-label').textContent = shown === 'menu' ? 'Select' : 'Move';
    layout();
  }

  // The engine calls this whenever a menu opens or closes. From then on the
  // guesses below are ignored, so tapping "Resume Game" works like Pause.
  let engineReports = false;
  window.render360ControllerMenu = (visible) => {
    engineReports = true;
    setMode(visible ? 'menu' : 'game');
  };
  function guessMode(next) {
    if (!engineReports) setMode(next);
  }

  function apply() {
    const on = wanted === null ? true : wanted;
    root.classList.toggle('r360c-on', on);
    if (!on) { releaseAll(); menuStep(null); }
    const toggle = document.getElementById('r360-controller-row');
    if (toggle) toggle.textContent = on ? 'Hide controller' : 'Show controller';
  }

  window.render360ToggleController = () => {
    const on = root.classList.contains('r360c-on');
    wanted = !on;
    apply();
  };

  // pre.js / phase3 loaders announce every map they load.
  window.render360ControllerSeeLine = (line) => {
    const match = /\[Render360 Phase 3\]\s+([A-Za-z0-9_]+):\s+current-map-only/.exec(line) ||
      /\bloaded\s+([A-Za-z0-9_]+)\.data\b/.exec(line);
    if (!match) return;
    inMap = !/^background/i.test(match[1]);
    guessMode(inMap ? 'game' : 'menu');
    apply();
  };

  // Idle fade.
  const IDLE_MS = 4000;
  let idleTimer = 0;
  function wake() {
    root.classList.remove('r360c-idle');
    clearTimeout(idleTimer);
    idleTimer = setTimeout(() => {
      // Never fade while a control is held.
      if (stickPointer !== null || held.size > (sticky ? 1 : 0) || editing) { wake(); return; }
      root.classList.add('r360c-idle');
    }, IDLE_MS);
  }
  for (const type of ['pointerdown', 'touchstart']) {
    document.addEventListener(type, wake, { capture: true, passive: true });
  }

  // Browsers follow every tap with a made-up mouse click. The game already got
  // the touch, so that click would press menu items twice and fire the portal
  // gun. The engine's own handlers run on a worker, too late to cancel it.
  document.addEventListener('touchend', (event) => {
    const target = event.target;
    if (!event.cancelable || !target) return;
    if (target.id === 'canvas' || (root.contains(target) && !editor.contains(target))) event.preventDefault();
  }, { capture: true, passive: false });

  function mount() {
    document.body.appendChild(root);
    showMode();
    apply();
    wake();
  }

  window.addEventListener('resize', layout);
  window.addEventListener('orientationchange', () => setTimeout(layout, 300));
  if (window.visualViewport) window.visualViewport.addEventListener('resize', layout);
  window.addEventListener('blur', releaseAll);
  document.addEventListener('visibilitychange', () => { if (document.hidden) releaseAll(); });
  if (document.body) mount(); else document.addEventListener('DOMContentLoaded', mount, { once: true });
})();
