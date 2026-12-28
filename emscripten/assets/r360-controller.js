// Render360 on-screen controller for touch devices.
//
// A gamepad-style overlay above the game canvas. Buttons are sent to the
// engine as ordinary keyboard and mouse events (Portal's default bindings),
// so nothing in the engine has to change. Touches that miss every button fall
// through to the canvas, where Source's touch layer turns them into camera
// look (pre.js writes a touch.cfg with one full-screen look zone).
// A real controller drives the same buttons and hides the ones on screen.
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

  // Portal's default bindings. Look and geometry are those of Xenia's pad on
  // iPhone ("FPS Compact" in XeniOS, touch_layout_ios_defaults.cc), checked
  // against photos of it: x, y, w, h are fractions of the page, for a page of
  // 852x393 points. LB repeats the blue portal for the right hand, so it can be
  // fired while walking; a sticky key stays down until the next tap.
  const BUTTONS = [
    { id: 'pause', label: 'Pause', sub: 'Menu', key: 'ESC', tint: 'amber', menuToggle: true, x: .040, y: .045, w: .120, h: .112 },
    { id: 'back', label: 'Back', sub: 'Quick save', key: 'F6', tint: 'white', x: .390, y: .045, w: .080, h: .112 },
    { id: 'start', label: 'Start', sub: 'Quick load', key: 'F9', tint: 'white', x: .495, y: .045, w: .085, h: .112 },
    { id: 'lb', label: 'LB', sub: 'Blue portal', mouse: 0, tint: 'sky', x: .660, y: .050, w: .085, h: .112 },
    { id: 'rb', label: 'RB', sub: 'Use', key: 'E', tint: 'sky', x: .765, y: .050, w: .085, h: .112 },
    { id: 'lt', label: 'LT', sub: 'Blue portal', mouse: 0, tint: 'mint', x: .095, y: .405, w: .120, h: .110 },
    { id: 'rt', label: 'RT', sub: 'Orange portal', mouse: 2, tint: 'coral', x: .860, y: .405, w: .120, h: .110 },
    { id: 'y', label: 'Y', sub: 'Stay crouched', key: 'CTRL', sticky: true, tint: 'amber', face: true, x: .760, y: .470, w: .065, h: .115 },
    { id: 'x', label: 'X', sub: 'Use', key: 'E', tint: 'sky', face: true, x: .700, y: .585, w: .065, h: .115 },
    { id: 'b', label: 'B', sub: 'Crouch', key: 'CTRL', tint: 'rose', face: true, x: .820, y: .585, w: .065, h: .115 },
    { id: 'a', label: 'A', sub: 'Jump', key: 'SPACE', tint: 'mint', face: true, x: .760, y: .700, w: .065, h: .115 },
  ];
  const STICK = { x: .058, y: .568, w: .192, h: .315 };
  const REF_W = 852, REF_H = 393;

  const css = `
    #r360c { position: fixed; inset: 0; z-index: 25; pointer-events: none; display: none;
      font: 600 9px -apple-system, BlinkMacSystemFont, "SF Pro Text", system-ui, sans-serif; color: #e9eaee;
      -webkit-user-select: none; user-select: none; -webkit-touch-callout: none; }
    body.r360-playing #r360c.r360c-on { display: block; }
    #r360c { transition: opacity .45s ease; }
    /* Fades back a little when the screen is not being touched; any touch brings
       it straight back (and still presses the button under it). */
    #r360c.r360c-idle { opacity: .85; }
    /* A real controller is being used. */
    body.r360-playing #r360c.r360c-pad { display: none; }
    /* The colours of Xenia's pad, from photos of it: dark glass in the control's
       colour, an outline in the same colour, a small white label. Xenia's games
       are dark there; Portal's walls are nearly white, so the glass and the outline
       are strong enough to stand out on those too (a white label on it keeps a
       contrast of 3:1 on a white wall). No backdrop-filter: blurring the running
       game under every button costs GPU time on every frame. */
    #r360c button, #r360c-stick { pointer-events: auto; position: absolute; appearance: none; margin: 0; padding: 0;
      box-sizing: border-box; border: 2px solid rgba(var(--c), var(--line, .9)); border-radius: var(--r, 16px);
      background: rgba(var(--bg), var(--fill, .52)); box-shadow: 0 0 4px rgba(0,0,0,.38);
      color: #fff; font: inherit; font-weight: 700; text-shadow: 0 0 3px rgba(0,0,0,.75);
      touch-action: none; opacity: .96;
      display: flex; align-items: center; justify-content: center; line-height: 1;
      transition: transform .08s ease-out, opacity .08s ease-out, border-color .08s ease-out; }
    #r360c button.r360c-face, #r360c-stick { border-radius: 999px; }
    #r360c button.r360c-down, #r360c button.r360c-on-hold, #r360c-stick.r360c-active {
      border-color: #fff; opacity: 1; --fill: .62;
      box-shadow: 0 0 0 1px rgba(255,255,255,.55), 0 0 6px rgba(0,0,0,.45); }
    #r360c button.r360c-down { transform: scale(1.03); }
    /* Menus: only what drives them, clear of the menu text on the left. */
    #r360c[data-mode="menu"] button:not([data-id="pause"]):not([data-id="a"]):not([data-id="b"]) { display: none; }
    .r360c-white { --c: 205,210,220; --bg: 27,28,32; }
    .r360c-amber { --c: 245,186,79;  --bg: 52,40,16; }
    .r360c-sky   { --c: 95,155,250;  --bg: 14,26,54; }
    .r360c-mint  { --c: 80,225,170;  --bg: 8,40,30; }
    .r360c-coral { --c: 250,104,96;  --bg: 52,16,16; }
    .r360c-rose  { --c: 250,104,124; --bg: 52,14,22; }
    #r360c button[data-id="pause"] { --c: 250,176,84; --bg: 66,42,14; --line: 1; --fill: .56; }
    #r360c-stick { --c: 235,238,244; --bg: 27,28,32; --fill: .5; --line: .85; display: block; }
    #r360c-stick .r360c-arrow { position: absolute; box-sizing: border-box; border: solid #fff;
      filter: drop-shadow(0 0 1.5px rgba(0,0,0,.5)); }
    #r360c-stick .r360c-label { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center;
      transition: opacity .1s; }
    #r360c-knob { position: absolute; box-sizing: border-box; border-radius: 50%; background: rgba(255,255,255,.16);
      border: 1.5px solid rgba(255,255,255,.45); opacity: 0; transition: opacity .1s; pointer-events: none; }
    #r360c-stick.r360c-active #r360c-knob { opacity: 1; }
    #r360c-stick.r360c-active .r360c-label { opacity: 0; }
    /* The ••• button (shell.html), in the free space of the top row. */
    body.r360-touch #r360-menu-button { transform: none; box-sizing: border-box; border-radius: 999px;
      border: 2px solid rgba(205,210,220,.75); background: rgba(27,28,32,.46); opacity: .9;
      box-shadow: 0 0 4px rgba(0,0,0,.38); }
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
      background: rgba(255,255,255,.18); border: 0; box-shadow: none; border-radius: 999px; color: #f5f5f7; opacity: 1; }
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

  function pressControl(spec, button) {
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
  }

  function releaseControl(spec, button) {
    button.classList.remove('r360c-down');
    if (button.dataset.held !== '1') return;
    delete button.dataset.held;
    if (spec.key) release(spec.key);
    else if (spec.mouse !== undefined) mouseEvent('mouseup', spec.mouse);
  }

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
      pressControl(spec, button);
    };
    const up = (event) => {
      if (pointer === null || event.pointerId !== pointer) return;
      event.preventDefault();
      pointer = null;
      releaseControl(spec, button);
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
    setStickKeys(directions(nx, ny));
  }

  function directions(nx, ny) {
    const next = new Set();
    const ax = Math.abs(nx), ay = Math.abs(ny);
    if (Math.hypot(nx, ny) > 0.3) {
      const diagonal = 0.47;   // tan(25 degrees)
      if (ay > ax * diagonal) next.add(ny < 0 ? 'W' : 'S');
      if (ax > ay * diagonal) next.add(nx < 0 ? 'A' : 'D');
    }
    return next;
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

  // Xenia's layout. Every size and every distance inside a thumb's group keeps
  // its proportions; the groups sit at Xenia's places on the page.
  function pageSize() {
    const vv = window.visualViewport;
    return { W: vv ? vv.width : window.innerWidth, H: vv ? vv.height : window.innerHeight };
  }

  function layout() {
    const { W, H } = pageSize();
    const k = Math.max(0.7, Math.min(1.5, Math.min(W / REF_W, H / REF_H)));
    const ux = REF_W * k, uy = REF_H * k;              // one page of points, scaled
    const inset = safeInsets();
    // The notch is about three quarters as deep as the inset around it.
    const right = W - Math.max(6, inset.r * .75);
    root.style.fontSize = `${Math.max(9.5, 10.4 * k)}px`;
    root.style.setProperty('--r', `${16 * k}px`);

    const menu = mode === 'menu' && !editing;
    const put = (el, w, h, cx, cy) => {
      const place = !menu && places[el.dataset.id || 'stick'];
      if (place) { cx = place[0] * W; cy = place[1] * H; }
      const edge = place ? W : right;
      el.style.width = `${w}px`;
      el.style.height = `${h}px`;
      el.style.left = `${Math.round(Math.max(0, Math.min(edge - w, cx - w / 2)))}px`;
      el.style.top = `${Math.round(Math.max(0, Math.min(H - h, cy - h / 2)))}px`;
    };
    const mid = (s) => [s.x + s.w / 2, s.y + s.h / 2];
    const [sx, sy] = mid(STICK);
    const spec = Object.fromEntries(BUTTONS.map((b) => [b.id, b]));
    const [fx, fy] = [mid(spec.y)[0], mid(spec.x)[1]];   // centre of Y X B A
    const sw = STICK.w * ux, sh = STICK.h * uy;
    const padX = menu ? W - .040 * W - sw / 2 : sx * W;
    put(stick, sw, sh, padX, sy * H);
    for (const b of BUTTONS) {
      let [cx, cy] = mid(b);
      if (b.id === 'lt') { cx = sx * W + (cx - sx) * ux; cy = sy * H + (cy - sy) * uy; }
      else if (b.face || b.id === 'rt') { cx = fx * W + (cx - fx) * ux; cy = fy * H + (cy - fy) * uy; }
      else { cx *= W; cy = Math.max(cy * H, b.h * uy / 2 + 6); }
      if (menu && (b.id === 'a' || b.id === 'b')) {
        // B and A above the select pad, so the menu text (bottom left) and
        // dialogs (centre) stay readable and tappable.
        cx = padX + (b.id === 'a' ? 1 : -1) * (b.w * ux / 2 + 8 * k);
        cy = sy * H - sh / 2 - 14 * k - b.h * uy / 2;
      }
      put(elements[b.id], b.w * ux, b.h * uy, cx, cy);
    }
    const dots = document.getElementById('r360-menu-button');
    if (dots) {
      const dw = 52 * k, dh = 30 * k;
      Object.assign(dots.style, { width: `${dw}px`, height: `${dh}px`, left: `${Math.round(.275 * W - dw / 2)}px`,
        top: `${Math.round(Math.max(.101 * H, spec.pause.h * uy / 2 + 6) - dh / 2)}px` });
    }

    // Move pad internals: bold chevrons, half as deep as they are wide.
    const a = 11.5 * k, reach = [sw / 2 - 33 * k, sh / 2 - 15.5 * k];
    const arrows = { up: [0, -1, -135], down: [0, 1, 45], left: [-1, 0, 135], right: [1, 0, -45] };
    for (const [dir, [ax, ay, rot]] of Object.entries(arrows)) {
      const el = stick.querySelector(`.r360c-${dir}`);
      el.style.width = el.style.height = `${a}px`;
      el.style.borderWidth = `0 ${3.1 * k}px ${3.1 * k}px 0`;
      el.style.left = `${sw / 2 - 2 + ax * reach[0] - a / 2}px`;
      el.style.top = `${sh / 2 - 2 + ay * reach[1] - a / 2}px`;
      el.style.transform = `rotate(${rot}deg)`;
    }
    const kn = 42 * k;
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

  // ------------------------------------------------------------------ real controller
  // Bluetooth or USB pads. Same buttons as on screen, except that Start pauses
  // (an accidental quick load would throw progress away). The right stick looks
  // around by moving a made-up finger over the picture, so "Look speed" counts
  // for it too. Read here and not in the engine: SDL would make the engine wait
  // for this thread on every frame (pre.js passes -nojoy).
  const PAD_BUTTONS = ['a', 'b', 'x', 'y', 'lb', 'rb', 'lt', 'rt', 'back', 'pause'];
  const PAD_DIRECTIONS = [[12, 'W'], [13, 'S'], [14, 'A'], [15, 'D']];
  const LOOK_PX = 500;    // finger pixels per second with the stick right over
  const padDown = new Set();
  let padFrame = 0, padTime = 0, padMoving = false, finger = null;

  function findPad() {
    try {
      return Array.from(navigator.getGamepads()).find((p) => p && p.connected && p.axes.length >= 2) || null;
    } catch (_) { return null; }
  }

  function moveFinger(type) {
    const canvas = document.getElementById('canvas');
    if (!canvas || !finger) return;
    const { x, y } = finger;
    const touch = { identifier: 1077, target: canvas, clientX: x, clientY: y, pageX: x, pageY: y, screenX: x, screenY: y };
    const event = new Event(type, { bubbles: true, cancelable: true });
    const down = type === 'touchend' ? [] : [touch];
    for (const [name, value] of [['touches', down], ['targetTouches', down], ['changedTouches', [touch]]]) {
      Object.defineProperty(event, name, { value, configurable: true });
    }
    canvas.dispatchEvent(event);
  }

  function padLook(x, y, seconds) {
    const length = Math.hypot(x, y);
    const { W, H } = pageSize();
    if (length < .15 || mode !== 'game' || editing) {
      if (finger) { moveFinger('touchend'); finger = null; }
      return;
    }
    if (finger && (Math.abs(finger.x - W / 2) > W * .45 || Math.abs(finger.y - H / 2) > H * .45)) {
      moveFinger('touchend');
      finger = null;
    }
    if (!finger) { finger = { x: W / 2, y: H / 2 }; moveFinger('touchstart'); }
    // Gentle near the middle for aiming, full speed at the edge.
    const amount = Math.min(1, (length - .15) / .8);
    const speed = LOOK_PX * amount * (.35 + .65 * amount) * seconds / length;
    finger.x += x * speed;
    finger.y += y * speed;
    moveFinger('touchmove');
  }

  function padUsed() {
    if (stickPointer === null && !editing) root.classList.add('r360c-pad');
  }

  function dropPad() {
    for (const id of padDown) releaseControl(BUTTONS.find((b) => b.id === id), elements[id]);
    padDown.clear();
    if (padMoving) { padMoving = false; setStickKeys(new Set()); }
    if (finger) { moveFinger('touchend'); finger = null; }
    root.classList.remove('r360c-pad');
  }

  function readPad(now) {
    padFrame = 0;
    const pad = findPad();
    if (!pad || document.hidden) { dropPad(); return; }
    const seconds = Math.min(.1, Math.max(0, (now - padTime) / 1000));
    padTime = now;
    PAD_BUTTONS.forEach((id, index) => {
      const button = pad.buttons[index];
      const down = !!button && (button.pressed || button.value > .4);
      if (down === padDown.has(id) || editing) return;
      const spec = BUTTONS.find((b) => b.id === id);
      if (down) { padDown.add(id); padUsed(); pressControl(spec, elements[id]); }
      else { padDown.delete(id); releaseControl(spec, elements[id]); }
    });
    const next = directions(pad.axes[0] || 0, pad.axes[1] || 0);
    for (const [index, name] of PAD_DIRECTIONS) if (pad.buttons[index] && pad.buttons[index].pressed) next.add(name);
    if ((next.size || padMoving) && !editing && stickPointer === null) {
      if (next.size) padUsed();
      padMoving = next.size > 0;
      setStickKeys(next);
    }
    const lx = pad.axes[2] || 0, ly = pad.axes[3] || 0;
    if (Math.hypot(lx, ly) >= .15) padUsed();
    padLook(lx, ly * .9, seconds);
    padFrame = requestAnimationFrame(readPad);
  }

  function watchPad() {
    if (padFrame || document.hidden || !findPad()) return;
    padTime = performance.now();
    padFrame = requestAnimationFrame(readPad);
  }
  window.addEventListener('gamepadconnected', watchPad);
  setInterval(watchPad, 2000);
  // A touch brings the on-screen controls back.
  document.addEventListener('touchstart', (event) => {
    if (event.isTrusted) root.classList.remove('r360c-pad');
  }, { capture: true, passive: true });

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
