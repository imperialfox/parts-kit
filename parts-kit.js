/* Parts kit 1.6.0 · one set of Liquid Glass parts for any app or prototype. MIT licence.
   Numbers from sdegenaar/liquid_glass_widgets (MIT), measured against iOS where marked.

   Use: load parts-kit.css and this file, then your settings file:  Parts.settings({ app: 'My app', … })
   Parts are plain HTML with pk- classes, so screens drawn as HTML text work: the kit listens on the document and finds
   the part under the finger. Overlays (sheets, menus, alerts, toasts) are made by calls: Parts.sheet({…}), Parts.menu(…).
   Every part sends pk: events (pk:change, pk:hold, pk:reorder, pk:close …) that bubble, so the app can listen once.
   An app can differ from the kit for the whole app (a timing in its stylesheet, a spring in springs: {…}) or for one
   element (a timing or --spring-… in its style); Parts.differences() lists every difference.
   README.md lists every part, setting and call. */
(function () {
  'use strict';
  if (window.Parts && window.Parts.version) return;
  const VERSION = '1.6.0';
  const doc = document;
  const html = doc.documentElement;

  /* ============================================================================================================
     NUMBERS · gestures and geometry. Timings live in parts-kit.css as named values (--dur-…); these are the
     rest. (M) = measured against iOS by the liquid_glass_widgets authors.
     ============================================================================================================ */
  const N = {
    grow: 17, // (M) a glass button's longest side grows by 17 pt when pressed
    bloom: [12, 8], // the tab or segment highlight swells by 12 × 8 pt while pressed
    lean: 4, // (M, pinned 52) a dragged glass button leans at most a few points toward the finger
    holdMove: 10, // a long press is cancelled by moving more than 10 pt
    liftScale: 1.04, // (M) a held row grows to ×1.04
    flick: 700, // sheets: a flick faster than 700 pt/s jumps a stop or closes
    snapAt: 0.4, // sheets: otherwise it snaps once 40% of the way
    medium: 0.45, // sheets: the middle stop
    topInset: 90, // sheets: the full stop sits 90 pt below the top
    switchFlick: 200, // switch: a flick faster than 200 px/s decides it, otherwise halfway
    switchTravel: 22,
    swipeOpen: 60, // swipe actions: open past 60 pt
    stretchLong: 7, // (M, Photos) a dragged search field stretches about 7 pt lengthwise
    stretchShort: 2, // … and 2 pt the other way
    recede: 0.971, // (M) a menu behind its submenu
    shrink: { k: 0.64, linear: 0.48, floor: 0.33 }, // (M) sheet drag shrink: 1 − 0.64 × travel ÷ height
    fold: { down: 20, up: 12, extent: 40 }, // tab bar folding (tabBar.fold)
    edge: 36, // the top bar's soft edge and small title appear after 36 pt of scrolling
    back: { distance: 0.2, flick: 500 }, // swipe back: past a fifth of the width, or a flick
    tap: 6, // movement that turns a tap into a drag
  };

  /* ============================================================================================================
     SETTINGS · one line per decision in the app's settings file. Unknown settings are refused.
     ============================================================================================================ */
  const BOOL = 'boolean', NUM = 'number', STR = 'string', LIST = 'list', ANY = 'any', SPRINGMAP = 'springs';
  const SCHEMA = {
    app: STR,
    motion: ['kit', 'app'],
    springs: SPRINGMAP,
    root: ANY,
    tabBar: { fold: BOOL, searchGap: NUM, bubble: { on: BOOL, anchor: ['follow', 'fixed', 'touch', 'end'], invert: BOOL, icons: ['row', 'each'], mirror: BOOL } },
    segmented: { style: ['gallery', 'squish'] },
    row: { press: ['highlight', 'shrink'] },
    choices: ['actionSheet', 'sheet'],
    confirm: ['alert', 'sheet'],
    sheet: { withStops: LIST, growsToFull: LIST, fullScreen: LIST, dragShrink: BOOL, glass: ['strong', 'regular'] },
    menu: { submenus: LIST },
    glass: { appear: LIST },
    press: { glint: LIST },
    timing: { hold: NUM, lift: NUM, toast: NUM },
    own: ANY,
  };
  const DEFAULTS = {
    app: '',
    motion: 'kit',
    springs: {},
    root: null,
    tabBar: { fold: false, searchGap: 8, bubble: { on: true, anchor: 'follow', invert: true, icons: 'row', mirror: true } },
    segmented: { style: 'gallery' },
    row: { press: 'highlight' },
    choices: 'actionSheet',
    confirm: 'alert',
    sheet: { withStops: [], growsToFull: [], fullScreen: [], dragShrink: false, glass: 'strong' },
    menu: { submenus: [] },
    glass: { appear: [] },
    press: { glint: [] },
    timing: { hold: 700, lift: 200, toast: 3000 },
    own: {},
  };
  const clone = (o) => JSON.parse(JSON.stringify(o));
  let S = clone(DEFAULTS);
  const problems = [];

  function validate(obj, schema, path, out, bad) {
    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) {
      out.push((path || 'settings') + ' should be an object');
      bad.add(path);
      return;
    }
    Object.keys(obj).forEach((k) => {
      const p = path ? path + '.' + k : k;
      const want = schema[k];
      const v = obj[k];
      const no = (m) => {
        out.push(m);
        bad.add(p);
      };
      if (want === undefined) return no('Unknown setting: ' + p);
      if (want === ANY) return;
      if (want === SPRINGMAP) return springLines(v, p, no, out, bad);
      if (Array.isArray(want)) {
        if (!want.includes(v)) no(p + " should be one of '" + want.join("', '") + "'");
      } else if (want === LIST) {
        if (!Array.isArray(v) || v.some((x) => typeof x !== 'string')) no(p + ' should be a list of names');
      } else if (typeof want === 'object') validate(v, want, p, out, bad);
      else if (typeof v !== want) no(p + ' should be a ' + want);
    });
  }
  // springs: { press: { z: 0.8, f: 3.6 } } changes one of the kit's named springs for this app; null puts it back
  const SPRING_Z = [0.05, 1], SPRING_F = [0.1, 20];
  function springLines(v, p, no, out, bad) {
    if (!v || typeof v !== 'object' || Array.isArray(v)) return no(p + ' should be an object of springs, like { press: { z: 0.8, f: 3.6 } }');
    Object.keys(v).forEach((name) => {
      const q = p + '.' + name, x = v[name];
      const bad1 = (m) => {
        out.push(m);
        bad.add(q);
      };
      if (!SPRINGS[name]) return bad1('Unknown spring: ' + q + " (the kit's springs: " + Object.keys(SPRINGS).join(', ') + ')');
      if (x === null) return;
      if (!x || typeof x !== 'object' || Array.isArray(x) || Object.keys(x).some((k) => k !== 'z' && k !== 'f'))
        return bad1(q + ' should be { z, f } (or null for the kit\'s own)');
      const inRange = (n, r) => typeof n === 'number' && isFinite(n) && n >= r[0] && n <= r[1];
      if (!inRange(x.z, SPRING_Z) || !inRange(x.f, SPRING_F))
        bad1(q + ' should have z from ' + SPRING_Z.join(' to ') + ' and f from ' + SPRING_F.join(' to ') + ' Hz');
    });
  }
  // keeps every good line; a bad one leaves the setting as it was
  function merge(into, from, schema, path, bad) {
    Object.keys(from).forEach((k) => {
      const p = path ? path + '.' + k : k;
      const want = schema[k];
      if (want === undefined || bad.has(p)) return;
      if (want === SPRINGMAP) {
        Object.keys(from[k]).forEach((name) => {
          if (bad.has(p + '.' + name)) return;
          if (from[k][name] === null) delete into[k][name];
          else into[k][name] = { z: from[k][name].z, f: from[k][name].f };
        });
        return;
      }
      if (want && typeof want === 'object' && !Array.isArray(want)) merge(into[k], from[k], want, p, bad);
      else into[k] = k === 'root' || want === ANY ? from[k] : clone(from[k]);
    });
  }
  // Parts.settings({…}): checks every line, keeps the good ones, and returns the problems (also in Parts.problems).
  // It can be called again later: only the lines given change.
  function settings(obj) {
    const out = [], bad = new Set();
    // tabBar.bubble: false (or true) is short for tabBar.bubble: { on: false }
    if (obj && typeof obj === 'object' && obj.tabBar && typeof obj.tabBar === 'object' && typeof obj.tabBar.bubble === 'boolean')
      obj = Object.assign({}, obj, { tabBar: Object.assign({}, obj.tabBar, { bubble: { on: obj.tabBar.bubble } }) });
    validate(obj, SCHEMA, '', out, bad);
    if (!bad.has('')) merge(S, obj, SCHEMA, '', bad);
    out.forEach((m) => {
      problems.push(m);
      if (window.console) console.error('Parts kit: ' + m);
    });
    apply();
    return out;
  }
  const allowed = (list, key) => !!list && (list.includes('*') || (key != null && list.includes(String(key))));

  // settings that the stylesheet follows: classes and values on <html>
  function apply() {
    html.classList.toggle('pk-tab-fold', !!S.tabBar.fold);
    html.classList.toggle('pk-row-shrink', S.row.press === 'shrink');
    html.classList.toggle('pk-seg-squish', S.segmented.style === 'squish');
    html.style.setProperty('--pk-search-gap', (+S.tabBar.searchGap || 0) + 'px');
    if (!S.tabBar.fold) doc.querySelectorAll('.pk-dock.pk-folded').forEach((d) => d.classList.remove('pk-folded'));
    if (!S.tabBar.bubble.on) liveBubbles.forEach(bubbleEnd);
    motion.use(S.springs);
    motion.publish();
    localizeAll();
  }

  /* ============================================================================================================
     MOTION · the spring core. Springs are a damping ratio ζ and a frequency in Hz, sampled into CSS linear() and
     published as --ease-<name> / --dur-<name>. Speed: 1 normal, 4 slow, 0 off. Reduce Motion puts .motion-reduced
     on <html>. motion: 'app' uses the app's own MOTION instead (its springs, speed and Reduce Motion), and the
     kit only adds the springs the app doesn't have (it needs the app's motion object on window, as window.MOTION).
     springs: {…} in the settings changes a named spring for the whole app: in the CSS and in the code alike.
     ============================================================================================================ */
  const fromKC = (k, c) => ({ z: Math.min(1, +(c / (2 * Math.sqrt(k))).toFixed(3)), f: +(Math.sqrt(k) / (2 * Math.PI)).toFixed(3) });
  const SPRINGS = {
    gentle: { z: 0.82, f: 1.9 }, // rows, capsules, fades
    nav: { z: 0.86, f: 2.2 }, // pushed pages, swiping back
    ripple: { z: 0.6, f: 2.4 }, // peeks, small pops
    press: { z: 0.75, f: 4 }, // (M) the glass press
    release: { z: 0.55, f: 3.6 }, // (M) … and its release: one small dip, no wobble
    snap: fromKC(322.3, 30.5), // tab and segment highlight settling (350 ms, bounce 0.15)
    bloom: fromKC(438.6, 35.6), // the highlight turning to glass and back (300 ms)
    settle: { z: 1, f: 4 }, // a stretched field springing back (250 ms, no bounce)
    pill: fromKC(350, 30), // the tab bar's search circle opening into a field
    sheet: fromKC(220, 30), // sheets moving between stops
    'menu-open': { z: 0.73, f: 1.74 }, // menus and popovers growing out of their button
    'menu-close': { z: 0.74, f: 2.25 }, // … and back
    // (4) the tab bar's bubble (1.4), tuned by eye against iOS 27 (response 0.20 s and damping 0.85 is f 5, z 0.85)
    'bubble-in': { z: 0.85, f: 5 }, // the bubble rising out of the picked tab
    'bubble-out': { z: 1, f: 6.25 }, // … and settling back into it
    'bubble-swell': { z: 0.9, f: 4.545 }, // the bar swelling while touched
    'bubble-unswell': { z: 0.6, f: 3.333 }, // … and back, with one small dip
    'bubble-follow': { z: 0.95, f: 10 }, // the bubble following the finger
    'bubble-travel': { z: 0.85, f: 3.571 }, // a tap: the bubble travelling to the tapped tab
    'bubble-snap': { z: 0.85, f: 4 }, // a drag let go: the bubble landing on the nearest tab
  };
  const linearOK = !!(window.CSS && CSS.supports && CSS.supports('transition-timing-function', 'linear(0, 1)'));
  // the same sampling as an app MOTION.curve() (40 steps, settled at 1/500), plus critically damped springs
  function curve(z, f) {
    const w = 2 * Math.PI * f;
    const n = 40;
    const p = [];
    let T;
    if (z < 1) {
      const wd = w * Math.sqrt(1 - z * z);
      T = Math.log(500) / (z * w);
      for (let i = 0; i <= n; i++) {
        const t = (T * i) / n;
        p.push(+(1 - Math.exp(-z * w * t) * (Math.cos(wd * t) + ((z * w) / wd) * Math.sin(wd * t))).toFixed(4));
      }
    } else {
      let u = 1;
      while (Math.exp(-u) * (1 + u) > 1 / 500) u += 0.01;
      T = u / w;
      for (let i = 0; i <= n; i++) {
        const t = (T * i) / n;
        p.push(+(1 - Math.exp(-w * t) * (1 + w * t)).toFixed(4));
      }
    }
    p[n] = 1;
    return { ease: linearOK ? 'linear(' + p.join(', ') + ')' : 'cubic-bezier(.25,.9,.3,1)', ms: Math.round(T * 1000) };
  }
  // the springs in use: the kit's, with the app's springs: {…} lines on top
  const E = {};
  const C = {};
  function use(over) {
    Object.keys(SPRINGS).forEach((k) => {
      const s = (over && over[k]) || SPRINGS[k];
      if (C[k] && E[k] && E[k].z === s.z && E[k].f === s.f) return;
      E[k] = { z: s.z, f: s.f };
      C[k] = curve(s.z, s.f);
    });
  }
  use(null);

  const motion = (() => {
    let speed = 1;
    let forced = null; // null follows the device; true or false forces Reduce Motion
    const mq = window.matchMedia ? matchMedia('(prefers-reduced-motion: reduce)') : null;
    const app = () => (S.motion === 'app' && window.MOTION && typeof window.MOTION.speed === 'function' ? window.MOTION : null);
    const sp = () => (app() ? +app().speed() : speed);
    const reduced = () => (app() ? !!app().reduced() : forced != null ? forced : !!(mq && mq.matches));
    const on = () => sp() > 0 && !reduced();
    let wrapped = null;
    function publish() {
      const a = app();
      if (a && wrapped !== a) {
        // follow the app's MOTION whenever it publishes (speed or Reduce Motion changed)
        wrapped = a;
        const orig = a.publish;
        if (typeof orig === 'function' && !orig.__pk) {
          a.publish = function () {
            const r = orig.apply(this, arguments);
            publish();
            return r;
          };
          a.publish.__pk = true;
        }
      }
      const theirs = a && a.SPRINGS ? a.SPRINGS : {};
      const st = html.style;
      Object.keys(C).forEach((k) => {
        if (a && theirs[k]) return;
        st.setProperty('--ease-' + k, C[k].ease);
        st.setProperty('--dur-' + k, (on() ? Math.round(C[k].ms * sp()) : 0) + 'ms');
      });
      st.setProperty('--pk-speed', String(sp()));
      if (!a) {
        html.classList.toggle('motion-off', !on());
        html.classList.toggle('motion-reduced', reduced());
      }
    }
    if (mq) {
      if (mq.addEventListener) mq.addEventListener('change', () => publish());
      else if (mq.addListener) mq.addListener(() => publish());
    }
    // the springs the kit and the app both have must be the same (the kit's check uses this); the kit's side
    // includes the app's springs: {…} lines
    function compare(other) {
      const o = other || (window.MOTION && window.MOTION.SPRINGS) || {};
      const diff = [];
      Object.keys(o).forEach((k) => {
        if (!E[k]) return;
        const a = E[k], b = o[k];
        if (Math.abs(a.z - b.z) > 1e-6 || Math.abs(a.f - b.f) > 1e-6) diff.push(k);
      });
      return diff;
    }
    // which spring an element uses for a named one: its own --spring-<name> (in its style or a parent's), or the
    // spring whose curve its --ease-<name> carries (the stylesheet form), else the same name
    function springOf(k, el) {
      if (!el || !el.isConnected || !C[k]) return k;
      const cs = getComputedStyle(el);
      const n = cs.getPropertyValue('--spring-' + k).trim();
      if (n && C[n]) return n;
      const e = cs.getPropertyValue('--ease-' + k).trim();
      const h = getComputedStyle(html);
      if (!e || e === h.getPropertyValue('--ease-' + k).trim()) return k;
      return Object.keys(C).find((x) => h.getPropertyValue('--ease-' + x).trim() === e) || k;
    }
    return {
      SPRINGS,
      springs: () => clone(E),
      use,
      springOf,
      curve,
      publish,
      compare,
      on,
      reduced,
      speed: sp,
      setSpeed(n) {
        speed = Math.max(0, Math.min(8, +n || 0));
        publish();
      },
      setReduced(v) {
        forced = v == null ? null : !!v;
        publish();
      },
      // how long a spring runs now, in ms (0 when motion is off or reduced); give the element to follow its own spring
      spring: (k, el) => {
        const n = springOf(k, el);
        return on() && C[n] ? Math.round(C[n].ms * sp()) : 0;
      },
      ease: (k, el) => {
        const n = springOf(k, el);
        return C[n] ? C[n].ease : 'ease';
      },
    };
  })();

  /* ============================================================================================================
     HELPERS
     ============================================================================================================ */
  const $$ = (sel, r) => Array.from((r || doc).querySelectorAll(sel));
  const rootEl = () => {
    const r = S.root;
    const el = typeof r === 'string' ? doc.querySelector(r) : r && r.nodeType === 1 ? r : null;
    return el || doc.body;
  };
  const scaleOf = (el) => {
    const w = el.offsetWidth;
    return w ? el.getBoundingClientRect().width / w || 1 : 1;
  };
  const sc = () => scaleOf(rootEl());
  // a box relative to the root, in the root's own points (works inside a scaled device frame)
  function rel(el) {
    const R = rootEl(), a = R === doc.body ? { left: 0, top: 0 } : R.getBoundingClientRect(), r = el.getBoundingClientRect(), s = sc();
    return { x: (r.left - a.left) / s, y: (r.top - a.top) / s, w: r.width / s, h: r.height / s };
  }
  const screenW = () => (rootEl() === doc.body ? window.innerWidth : rootEl().offsetWidth);
  const screenH = () => (rootEl() === doc.body ? window.innerHeight : rootEl().offsetHeight);
  // a named value from the stylesheet, read from the element first, then its parents, then the page (the same
  // order the CSS follows); with no element, or one not on the page yet, it's read where the parts live
  const tok = (name, el) => getComputedStyle(el && el.isConnected ? el : rootEl()).getPropertyValue(name).trim();
  const tokMs = (name, el) => {
    const v = tok(name, el);
    const m = /^(-?[\d.]+)(ms|s)$/.exec(v);
    return m ? +m[1] * (m[2] === 's' ? 1000 : 1) : 0;
  };
  // a fixed timing (--dur-…) at the current speed; under Reduce Motion pass fade=true for the short fade instead
  const dur = (name, el) => Math.round(tokMs(name, el) * motion.speed());
  const ease = (name, el) => tok(name, el) || 'ease';
  // timers for gestures and how long things stay (a hold, a toast) run at real time when motion is off
  const later = (fn, ms) => setTimeout(fn, ms * Math.max(1, motion.speed()));
  const after = (fn, ms) => setTimeout(fn, ms + 30); // cleanup once an animation has had its time
  function emit(el, name, detail) {
    const ev = new CustomEvent('pk:' + name, { bubbles: true, cancelable: true, detail: detail || {} });
    el.dispatchEvent(ev);
    return ev;
  }
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  const nm = (o, plain) => esc((o && o.name) || plain);
  // an overlay the kit makes: its name, and any style the app gives it (o.style, e.g. '--dur-rise: 600ms')
  function named(el, o, plain) {
    el.dataset.name = nm(o, plain);
    if (o && typeof o.style === 'string' && o.style) {
      el.style.cssText += ';' + o.style;
      localize(el);
    }
  }

  /* ============================================================================================================
     ONE ELEMENT · an element can carry its own timing in its style (--dur-rise: 600ms), which the CSS and the code
     both follow, or its own spring for a named one (--spring-sheet: gentle). For a spring the kit fills in that
     element's --ease-sheet and --dur-sheet from the chosen spring, so the CSS follows it at every speed.
     ============================================================================================================ */
  function localize(el) {
    const st = el.style, want = {};
    for (let i = 0; i < st.length; i++) if (st[i].startsWith('--spring-')) want[st[i].slice(9)] = st.getPropertyValue(st[i]).trim();
    const had = el._pkSprings || {};
    Object.keys(had).forEach((k) => {
      if (want[k]) return;
      st.removeProperty('--ease-' + k);
      st.removeProperty('--dur-' + k);
    });
    const now = {};
    Object.keys(want).forEach((k) => {
      const n = want[k];
      if (!C[k] || !C[n]) {
        const m = 'Unknown spring in a style: --spring-' + k + ': ' + n + (el.dataset.name ? ' (' + el.dataset.name + ')' : '');
        if (!problems.includes(m)) {
          problems.push(m);
          if (window.console) console.error('Parts kit: ' + m);
        }
        return;
      }
      now[k] = n;
      const e = 'var(--ease-' + n + ')', d = 'var(--dur-' + n + ')';
      if (st.getPropertyValue('--ease-' + k) !== e) st.setProperty('--ease-' + k, e);
      if (st.getPropertyValue('--dur-' + k) !== d) st.setProperty('--dur-' + k, d);
    });
    if (Object.keys(now).length || el._pkSprings) el._pkSprings = now;
  }
  const localizeAll = () => $$('[style*="--spring-"]').forEach(localize);
  if (window.MutationObserver) {
    new MutationObserver((list) => {
      list.forEach((r) => {
        if (r.type === 'attributes') {
          const t = r.target;
          if (t._pkSprings || (t.getAttribute('style') || '').includes('--spring-')) localize(t);
        } else
          r.addedNodes.forEach((n) => {
            if (n.nodeType !== 1) return;
            if ((n.getAttribute('style') || '').includes('--spring-')) localize(n);
            $$('[style*="--spring-"]', n).forEach(localize);
          });
      });
    }).observe(html, { childList: true, subtree: true, attributes: true, attributeFilter: ['style'] });
  }

  /* ============================================================================================================
     DIFFERENCES · Parts.differences() lists every spring, timing and setting where the app differs from the kit:
     the whole app (settings, springs: {…}, timings in its stylesheet) and single elements on the current screen.
     Each line has a key (e.g. 'spring press', 'timing --dur-close', 'element New song › --dur-rise'), so an app's
     own test can keep a list with a decision ID per line and fail on any difference that isn't on it.
     ============================================================================================================ */
  // the kit's own timings, read from its defaults block (the rule that sets --pk-speed)
  let kitTimes = null;
  function kitTimings() {
    if (kitTimes) return kitTimes;
    const out = {};
    const walk = (rules) => {
      for (const r of rules) {
        if (r.cssRules && !r.selectorText) walk(r.cssRules);
        else if (r.selectorText === ':where(:root)' && r.style.getPropertyValue('--pk-speed'))
          for (let i = 0; i < r.style.length; i++) {
            const n = r.style[i];
            if ((/^--(dur|ease)-/.test(n) && !C[n.replace(/^--(dur|ease)-/, '')]) || /^--pk-bubble-/.test(n)) out[n] = r.style.getPropertyValue(n).trim();
          }
      }
    };
    for (const sh of Array.from(doc.styleSheets)) {
      try {
        walk(sh.cssRules);
      } catch (e) {
        /* another site's stylesheet: not the kit's */
      }
    }
    if (Object.keys(out).length) kitTimes = out;
    return out;
  }
  const sameTime = (a, b) => {
    const ms = (v) => {
      const m = /^(-?[\d.]+)(ms|s)$/.exec(v);
      return m ? +m[1] * (m[2] === 's' ? 1000 : 1) : null;
    };
    const x = ms(a), y = ms(b);
    if (x != null && y != null) return Math.abs(x - y) < 0.01;
    const num = (v) => {
      const m = /^(-?[\d.]+)(px|deg|%)?$/.exec(v);
      return m ? [+m[1], m[2] || ''] : null;
    };
    const p = num(a), q = num(b);
    if (p && q) return p[1] === q[1] && Math.abs(p[0] - q[0]) < 1e-6;
    return a.replace(/\s+/g, '') === b.replace(/\s+/g, '');
  };
  const label = (el) =>
    el.dataset.name || (el.id ? '#' + el.id : el.tagName.toLowerCase() + (el.classList.length ? '.' + Array.from(el.classList).join('.') : ''));
  const show = (v) => (typeof v === 'string' ? v : JSON.stringify(v));
  function differences(o) {
    o = o || {};
    const out = [];
    const add = (kind, name, app, kit, el) => {
      const key = (kind === 'element' ? 'element ' + label(el) + ' › ' : kind + ' ') + name;
      const d = { key, kind, name, app, kit, text: key + ': ' + show(app) + (kind === 'element' ? ' (around it: ' : ' (kit: ') + show(kit) + ')' };
      if (el) d.el = el;
      out.push(d);
    };
    // settings
    const walk = (schema, cur, def, path) =>
      Object.keys(schema).forEach((k) => {
        const p = path ? path + '.' + k : k;
        if (!path && (k === 'app' || k === 'root' || k === 'own' || k === 'springs')) return;
        const want = schema[k];
        if (want && typeof want === 'object' && !Array.isArray(want)) return walk(want, cur[k], def[k], p);
        if (JSON.stringify(cur[k]) !== JSON.stringify(def[k])) add('setting', p, clone(cur[k]), clone(def[k]));
      });
    walk(SCHEMA, S, DEFAULTS, '');
    // springs for the whole app
    Object.keys(S.springs).forEach((k) => add('spring', k, clone(S.springs[k]), clone(SPRINGS[k])));
    // timings for the whole app (the app's stylesheet)
    const kit = kitTimings();
    const hs = getComputedStyle(html);
    Object.keys(kit).forEach((n) => {
      const v = hs.getPropertyValue(n).trim();
      if (v && !sameTime(v, kit[n])) add(/^--pk-bubble-/.test(n) ? 'value' : 'timing', n, v, kit[n]);
    });
    // single elements on the current screen: a timing or spring that differs from its parent's
    localizeAll();
    const R = o.root ? (typeof o.root === 'string' ? doc.querySelector(o.root) : o.root) : rootEl();
    if (R) {
      const names = Object.keys(kit).filter((n) => !/^--pk-bubble-/.test(n));
      const bubbleNames = Object.keys(kit).filter((n) => /^--pk-bubble-/.test(n));
      const springs = Object.keys(C);
      const cs = new Map();
      const style = (el) => {
        if (!cs.has(el)) cs.set(el, getComputedStyle(el));
        return cs.get(el);
      };
      const els = [R].concat($$('*', R)).filter((el) => el !== html && el.parentElement);
      els.forEach((el) => {
        const a = style(el), b = style(el.parentElement);
        if (el.classList.contains('pk-tabbar'))
          bubbleNames.forEach((n) => {
            const x = a.getPropertyValue(n).trim(), y = hs.getPropertyValue(n).trim();
            if (x !== y && !sameTime(x, y)) add('element', n, x, y, el);
          });
        names.forEach((n) => {
          const x = a.getPropertyValue(n).trim(), y = b.getPropertyValue(n).trim();
          if (x !== y && !sameTime(x, y)) add('element', n, x, y, el);
        });
        springs.forEach((k) => {
          const x = a.getPropertyValue('--ease-' + k).trim(), y = b.getPropertyValue('--ease-' + k).trim();
          if (x === y && a.getPropertyValue('--spring-' + k) === b.getPropertyValue('--spring-' + k)) return;
          const mine = motion.springOf(k, el), theirs = motion.springOf(k, el.parentElement);
          if (mine !== theirs) add('element', 'spring ' + k, mine, theirs, el);
        });
      });
    }
    return out;
  }
  // gesture priority: whatever the finger lands on gets first claim
  const OWN = '[data-own-gesture],input,textarea,select,.pk-switch,.pk-slider,.pk-seg,.pk-tabbar,.pk-swipe-front,.pk-grip,.pk-search,.pk-search-field';
  const ownedBy = (target, part) => {
    const o = target && target.closest ? target.closest(OWN) : null;
    return !!o && o !== part && (!part || part.contains(o));
  };
  // finger speed from the last few moves (px or pt per second)
  function tracker() {
    const h = [];
    return {
      add(v) {
        h.push([performance.now(), v]);
        if (h.length > 6) h.shift();
      },
      v() {
        if (h.length < 2) return 0;
        const a = h[0], b = h[h.length - 1];
        return ((b[1] - a[1]) / Math.max(1, b[0] - a[0])) * 1000;
      },
    };
  }
  function layer() {
    const R = rootEl();
    let L = R.querySelector(':scope > .pk-layer');
    if (!L) {
      L = doc.createElement('div');
      L.className = 'pk-layer';
      L.dataset.name = 'Overlays';
      R.append(L);
    }
    return L;
  }
  function dimLayer(kind, onTap) {
    const d = doc.createElement('div');
    d.className = 'pk-dim' + (kind ? ' ' + kind : '');
    d.dataset.name = 'Dim';
    layer().append(d);
    void d.offsetWidth;
    d.classList.add('pk-on');
    if (onTap) d.addEventListener('click', onTap);
    return d;
  }
  function dropDim(d, ms) {
    if (!d) return;
    if (ms != null) d.style.transitionDuration = ms + 'ms';
    d.classList.remove('pk-on');
    after(() => d.remove(), ms != null ? ms : dur('--dur-fade', d));
  }
  // overlays that are open, newest last; Escape closes the newest
  const open = [];
  const track = (o) => {
    open.push(o);
    return o;
  };
  const untrack = (o) => {
    const i = open.indexOf(o);
    if (i >= 0) open.splice(i, 1);
  };
  // (1.5) Escape closes the newest overlay and stops there, so nothing else on the page also takes it
  doc.addEventListener('keydown', (ev) => {
    if (ev.key !== 'Escape' || !open.length) return;
    ev.stopImmediatePropagation();
    open[open.length - 1].close();
  });

  /* FOCUS (1.6) · whatever is open holds the keyboard and VoiceOver. Focus goes to the overlay itself (so no keyboard
     pops up and Enter can't press a red button), Tab goes round inside the newest one, and closing gives focus back to
     what opened it. Menus and popovers don't hold it yet: one open over a sheet lets go of the sheet's hold meanwhile. */
  const held = []; // what holds focus, newest last: { el, from } or, for a menu or popover, { free: true }
  let tapped = null, // the button, link or field last tapped (Safari doesn't focus a tapped button)
    tapIsNewer = false, // focus hasn't moved since that tap
    byKey = false, // the last thing used was the keyboard, so a focus ring is wanted
    inputs = 0;
  const FOCUSABLE = 'a[href], button, input, select, textarea, summary, iframe, audio[controls], video[controls], [contenteditable]:not([contenteditable="false"]), [tabindex]';
  const usable = (e) => !!e && e.nodeType === 1 && e.isConnected && !e.disabled && !e.closest('[inert]') && e.getClientRects().length > 0 && getComputedStyle(e).visibility !== 'hidden';
  const focused = () => (doc.activeElement && doc.activeElement !== doc.body && doc.activeElement !== html ? doc.activeElement : null);
  doc.addEventListener('pointerdown', (ev) => {
    inputs++;
    byKey = false;
    tapped = ev.target.closest ? ev.target.closest(FOCUSABLE) : null;
    tapIsNewer = !!tapped;
  }, true);
  doc.addEventListener('focusin', () => (tapIsNewer = false), true);
  doc.addEventListener('keydown', () => {
    inputs++;
    byKey = true;
    tapIsNewer = false;
  }, true);
  // focus without scrolling; after a tap, without a ring either (the look a tap has always had)
  function putFocus(el) {
    if (!byKey) {
      el.setAttribute('data-pk-quiet', '');
      const loud = () => {
        el.removeAttribute('data-pk-quiet');
        el.removeEventListener('blur', loud);
        doc.removeEventListener('keydown', loud, true);
      };
      el.addEventListener('blur', loud);
      doc.addEventListener('keydown', loud, true);
      el.focus({ preventScroll: true, focusVisible: false });
      if (doc.activeElement !== el) loud();
    } else el.focus({ preventScroll: true });
    return doc.activeElement === el;
  }
  // the newest hold (an app may have taken its overlay off the page without letting go)
  function topHold() {
    for (let i = held.length - 1; i >= 0; i--) if (!held[i].free && !held[i].el.isConnected) held.splice(i, 1);
    return held[held.length - 1];
  }
  // aria-modal hides the rest of the page from VoiceOver, so an overlay under an open menu does without it meanwhile
  function markModal() {
    held.forEach((h, i) => {
      if (h.free) return;
      if (held.slice(i + 1).some((x) => x.free)) h.el.removeAttribute('aria-modal');
      else h.el.setAttribute('aria-modal', 'true');
    });
  }
  function freeFocus() {
    const h = { free: true };
    held.push(h);
    markModal();
    return () => {
      const i = held.indexOf(h);
      if (i >= 0) held.splice(i, 1);
      markModal();
    };
  }
  // where Tab can stop inside el, in order; a radio group is one stop
  const stopsIn = (el) =>
    $$(FOCUSABLE, el).filter((e) => {
      if (e.tabIndex < 0 || !usable(e)) return false;
      if (e.type !== 'radio' || !e.name || e.checked) return true;
      const group = $$('input[type="radio"]', el).filter((r) => r.name === e.name && r.form === e.form && usable(r));
      return !group.some((r) => r.checked) && group[0] === e;
    });
  const INSIDE = /^(date|time|datetime-local|month|week)$/; // fields where Tab also steps between their own parts
  doc.addEventListener('keydown', (ev) => {
    if (ev.key !== 'Tab' || ev.defaultPrevented || ev.ctrlKey || ev.metaKey) return;
    const h = topHold();
    if (!h || h.free) return;
    const f = stopsIn(h.el), a = focused(), i = f.indexOf(a), back = ev.shiftKey;
    if (i >= 0 && (INSIDE.test(a.type) || /^(AUDIO|VIDEO)$/.test(a.tagName)) && (back ? i > 0 : i < f.length - 1)) return;
    ev.preventDefault();
    if (!f.length) return void putFocus(h.el);
    let to;
    if (i >= 0) to = f[(i + (back ? -1 : 1) + f.length) % f.length];
    else if (a && h.el.contains(a)) {
      // on the overlay itself, or on something in it that Tab doesn't stop at: carry on from there
      const side = back ? Node.DOCUMENT_POSITION_PRECEDING : Node.DOCUMENT_POSITION_FOLLOWING;
      const rest = f.filter((e) => a.compareDocumentPosition(e) & side && !(back && e.contains(a)));
      to = back ? rest[rest.length - 1] : rest[0];
    }
    to = to || f[back ? f.length - 1 : 0];
    to.focus();
    if (to.matches('input, textarea') && to.select) to.select();
  });
  /* Parts.focus.hold(el, { opener, name }) → the call that lets go. opener is an element, or a function that finds it
     (for an app that redraws its page); without it, what was last tapped or had focus. */
  function holdFocus(el, o) {
    o = o || {};
    const now = focused(), inside = !!now && el.contains(now);
    let from = o.opener;
    if (!from || (typeof from !== 'function' && from.nodeType !== 1)) {
      from = tapIsNewer && usable(tapped) ? tapped : now;
      if (from && el.contains(from)) from = usable(tapped) && !el.contains(tapped) ? tapped : null;
    }
    const h = { el, from }, again = held.some((x) => x.el === el);
    const had = {};
    if (!again) ['aria-modal', 'tabindex', 'data-pk-held'].forEach((k) => (had[k] = el.getAttribute(k)));
    held.push(h);
    if (!el.hasAttribute('role')) el.setAttribute('role', 'dialog');
    if (o.name && !el.hasAttribute('aria-label') && !el.hasAttribute('aria-labelledby')) el.setAttribute('aria-label', o.name);
    if (!el.hasAttribute('tabindex')) el.tabIndex = -1;
    el.setAttribute('data-pk-held', '');
    markModal();
    if (!inside) putFocus(el); // a field the app has already put focus in keeps it
    let done = false;
    return () => {
      if (done) return;
      done = true;
      topHold();
      const i = held.indexOf(h);
      const above = i < 0 ? [] : held.slice(i + 1).filter((x) => !x.free);
      if (i >= 0) held.splice(i, 1);
      if (!held.some((x) => x.el === el)) Object.keys(had).forEach((k) => (had[k] == null ? el.removeAttribute(k) : el.setAttribute(k, had[k])));
      markModal();
      if (above.length) {
        // closed from under a newer one: that one keeps focus, and later gives it back to what opened this
        above.forEach((x) => x.from && x.from.nodeType === 1 && el.contains(x.from) && (x.from = h.from));
        return;
      }
      const at = focused();
      if (at && !el.contains(at)) return; // the app has already moved focus somewhere of its own
      const next = topHold(), seen = inputs;
      let stand = null; // where focus waits while the opener can't take it
      const give = () => {
        const t = typeof h.from === 'function' ? h.from() : h.from;
        if (usable(t) && !el.contains(t) && putFocus(t)) return;
        const a = focused();
        if (next && !next.free) putFocus((stand = next.el));
        else if (a && el.contains(a)) a.blur();
      };
      give();
      // the app may redraw its page, or make it usable again, as this closes: once more if focus was lost by then
      const more = () => {
        const a = focused();
        if (inputs === seen && topHold() === next && (!a || a === stand || el.contains(a))) give();
      };
      setTimeout(more, 0);
      after(more, dur('--dur-leave', el));
    };
  }
  // what VoiceOver calls an overlay the kit makes, and reads out after it
  const sayName = (el, o, plain) => el.setAttribute('aria-label', String(o.title || o.name || plain));
  let described = 0;
  function describe(el, text) {
    if (!text) return;
    text.id = 'pk-says-' + ++described;
    el.setAttribute('aria-describedby', text.id);
  }
  const ICON = {
    x: 'M6 6l12 12M18 6L6 18',
    chevL: 'M15 5l-7 7 7 7',
    chevR: 'M9 5l7 7-7 7',
    check: 'M5 12l5 5 9-10',
  };
  const icon = (n, s, w) =>
    '<svg width="' + (s || 18) + '" height="' + (s || 18) + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="' + (w || 2.2) +
    '" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="' + ICON[n] + '"/></svg>';

  /* ============================================================================================================
     PRESS · glass grows 17 pt and lights up; buttons on a bar only light up; solid buttons shrink to --press.
     (52, pinned) buttons named in press.glint also get the finger glint and lean toward a dragging finger.
     ============================================================================================================ */
  let pressed = null;
  const PRESSABLE = '.pk-press, .pk-press-bar, .pk-press-solid';
  function glintOf(el) {
    let clip = el.querySelector(':scope > .pk-glint-clip');
    if (!clip) {
      clip = doc.createElement('span');
      clip.className = 'pk-glint-clip';
      clip.innerHTML = '<i class="pk-glint"></i>';
      el.prepend(clip);
    }
    return clip.firstChild;
  }
  function placeGlint(el, ev) {
    const g = glintOf(el), r = el.getBoundingClientRect();
    const sx = r.width / (el.offsetWidth || 1), sy = r.height / (el.offsetHeight || 1);
    const d = 1.6 * Math.min(el.offsetWidth, el.offsetHeight);
    g.style.width = g.style.height = d + 'px';
    g.style.transform = 'translate(' + ((ev.clientX - r.left) / sx - d / 2).toFixed(1) + 'px,' + ((ev.clientY - r.top) / sy - d / 2).toFixed(1) + 'px)';
  }
  doc.addEventListener('pointerdown', (ev) => {
    if (ev.button > 0) return;
    const el = ev.target.closest && ev.target.closest(PRESSABLE);
    if (!el || el.disabled) return;
    if (el.classList.contains('pk-press')) {
      const L = Math.max(el.offsetWidth, el.offsetHeight) || 1;
      el.style.setProperty('--pk-ps', motion.reduced() ? '1' : (1 + N.grow / L).toFixed(4));
    }
    const glint = el.classList.contains('pk-press') && allowed(S.press.glint, el.dataset.glint);
    if (glint) placeGlint(el, ev);
    el.classList.toggle('pk-glinting', glint);
    el.classList.add('pk-pressed');
    pressed = { el, x: ev.clientX, y: ev.clientY, id: ev.pointerId, glint };
  });
  window.addEventListener(
    'pointermove',
    (ev) => {
      if (!pressed || ev.pointerId !== pressed.id || !pressed.glint) return;
      const el = pressed.el;
      placeGlint(el, ev);
      if (motion.reduced()) return;
      const s = scaleOf(el.parentElement || el), dx = (ev.clientX - pressed.x) / s, dy = (ev.clientY - pressed.y) / s;
      const lean = (v) => Math.sign(v) * Math.min(N.lean, (Math.abs(v) * 0.1) / (1 + Math.abs(v) * 0.01));
      el.style.setProperty('--pk-tx', lean(dx).toFixed(2) + 'px');
      el.style.setProperty('--pk-ty', lean(dy).toFixed(2) + 'px');
    },
    { passive: true }
  );
  function unpress() {
    if (!pressed) return;
    const el = pressed.el;
    el.classList.remove('pk-pressed');
    if (el.classList.contains('pk-press')) el.style.setProperty('--pk-ps', '1');
    el.style.removeProperty('--pk-tx');
    el.style.removeProperty('--pk-ty');
    pressed = null;
  }
  window.addEventListener('pointerup', unpress);
  window.addEventListener('pointercancel', unpress);

  /* ============================================================================================================
     GLASS, BARS AND BUTTONS
     ============================================================================================================ */

  /* (2, 5) scrolling: the top bar's soft edge and small title, and (tabBar.fold, D01) the tab bar folding.
     A .pk-scroll finds its .pk-topbar and .pk-dock beside it (the same parent), or by data-topbar / data-dock. */
  const scrollRuns = new WeakMap();
  function partner(sc, attr, cls) {
    const id = sc.getAttribute(attr);
    if (id) return doc.querySelector(id);
    return sc.parentElement ? sc.parentElement.querySelector(':scope > ' + cls) : null;
  }
  function onScroll(sc) {
    const y = sc.scrollTop;
    const bar = partner(sc, 'data-topbar', '.pk-topbar');
    if (bar) bar.classList.toggle('pk-scrolled', y > N.edge);
    const dock = partner(sc, 'data-dock', '.pk-dock');
    if (!dock || !S.tabBar.fold || !dock.querySelector('.pk-tab-pill')) return;
    const st = scrollRuns.get(sc) || { last: y, run: 0 };
    const d = y - st.last;
    st.last = y;
    if (sc.scrollHeight - sc.clientHeight > N.fold.extent) {
      if (Math.sign(d) !== Math.sign(st.run)) st.run = 0;
      st.run += d;
      if (y <= 0) dock.classList.remove('pk-folded');
      else if (st.run > N.fold.down) dock.classList.add('pk-folded');
      else if (st.run < -N.fold.up) dock.classList.remove('pk-folded');
    }
    scrollRuns.set(sc, st);
  }
  doc.addEventListener('scroll', (ev) => {
    const sc = ev.target;
    if (sc && sc.classList && sc.classList.contains('pk-scroll')) onScroll(sc);
  }, true);

  /* (4, 23) indicator bars: the tab bar's highlight and the segmented control's knob, placed by --pk-i of --pk-n.
     Tap or drag; the highlight swells into clear glass while pressed. (23) segmented.style 'squish' (D04's
     alternative) slides and squishes on a tap instead, with no drag or swell. */
  const BARS = '.pk-tabbar, .pk-seg';
  const itemsOf = (bar) => $$(bar.classList.contains('pk-tabbar') ? ':scope > .pk-tab' : ':scope > button', bar);
  const indOf = (bar) => bar.querySelector(':scope > .pk-tab-ind, :scope > .pk-seg-ind');
  const squishy = (bar) => bar.classList.contains('pk-seg') && S.segmented.style === 'squish';
  // (1.5.1) a bar just drawn starts with its highlight on the picked item: placed the first time with its transition
  // off, so it doesn't slide over from the first. A bar drawn with its own --pk-i (to slide on from there) keeps that.
  // A segmented control drawn again just after a pick, in place of the one that was tapped, carries on its slide: from
  // the same segment, as far along as it was (a transition delay of minus the time gone)
  const placed = new WeakSet();
  let picked = null; // the last pick: { bar, from, t, sig }
  const barSig = (bar) => (bar.getAttribute('aria-label') || '') + '|' + itemsOf(bar).map((t) => t.textContent).join('|');
  const slidOn = (bar) => picked && !picked.bar.isConnected && bar.classList.contains('pk-seg') && performance.now() - picked.t < 3000 && picked.sig === barSig(bar);
  function refreshBar(bar) {
    const its = itemsOf(bar);
    if (!its.length) return;
    const k = !placed.has(bar) && bar.style.getPropertyValue('--pk-i') === '' ? indOf(bar) : null;
    placed.add(bar);
    const was = k && k.style.transition;
    if (k) {
      k.style.transition = 'none';
      if (slidOn(bar)) {
        bar.style.setProperty('--pk-n', its.length);
        bar.style.setProperty('--pk-i', picked.from);
        void getComputedStyle(k).translate;
        k.style.transition = was;
        k.style.transitionDelay = (picked.t - performance.now()).toFixed(0) + 'ms';
      }
    }
    let i = its.findIndex((t) => t.classList.contains('on'));
    if (i < 0) {
      i = 0;
      its[0].classList.add('on');
    }
    bar.style.setProperty('--pk-n', its.length);
    bar.style.setProperty('--pk-i', i);
    its.forEach((t, j) => t.setAttribute(bar.classList.contains('pk-tabbar') ? 'aria-selected' : 'aria-pressed', String(j === i)));
    if (k) {
      void getComputedStyle(k).translate; // it's there now, before the transition comes back
      k.style.transitionDelay = '';
      k.style.transition = was;
    }
  }
  function selectBar(bar, i, quiet) {
    const its = itemsOf(bar);
    if (!its[i]) return;
    const was = its.findIndex((t) => t.classList.contains('on'));
    its.forEach((t, j) => t.classList.toggle('on', j === i));
    if (was !== i) picked = { bar, from: was, t: performance.now(), sig: barSig(bar) };
    refreshBar(bar);
    if (squishy(bar) && was !== i && motion.on()) {
      const k = indOf(bar);
      if (k) {
        k.classList.remove('pk-squish');
        void k.offsetWidth;
        k.classList.add('pk-squish');
        after(() => k.classList.remove('pk-squish'), dur('--dur-squish', k));
      }
    }
    if (!quiet && was !== i) emit(bar, 'change', { index: i, value: its[i].dataset.value || its[i].textContent.trim() });
  }
  let barDrag = null;
  const nearestItem = (bar, cx) => {
    let b = 0, bd = 1e9;
    itemsOf(bar).forEach((t, i) => {
      const d = Math.abs(t.offsetLeft + t.offsetWidth / 2 - cx);
      if (d < bd) {
        bd = d;
        b = i;
      }
    });
    return b;
  };
  const barX = (bar, ev) => (ev.clientX - bar.getBoundingClientRect().left) / scaleOf(bar);
  function liveBar(bar, on) {
    const k = indOf(bar);
    if (!k) return;
    const sw = on && !motion.reduced() && !squishy(bar);
    k.classList.toggle('pk-live', sw);
    if (sw) {
      k.style.setProperty('--pk-bx', ((k.offsetWidth + N.bloom[0]) / k.offsetWidth).toFixed(3));
      k.style.setProperty('--pk-by', ((k.offsetHeight + N.bloom[1]) / k.offsetHeight).toFixed(3));
    } else {
      k.style.removeProperty('--pk-bx');
      k.style.removeProperty('--pk-by');
    }
  }
  const under = (bar, i) => itemsOf(bar).forEach((t, j) => t.classList.toggle('pk-under', j === i && bar.classList.contains('pk-tabbar') && indOf(bar) && indOf(bar).classList.contains('pk-live')));
  doc.addEventListener('pointerdown', (ev) => {
    if (ev.button > 0) return;
    const bar = ev.target.closest && ev.target.closest(BARS);
    if (!bar || !indOf(bar)) return;
    refreshBar(bar);
    if (bubbleWanted(bar)) {
      barDrag = { bar, id: ev.pointerId, bubble: bubbleOf(bar) };
      try {
        bar.setPointerCapture(ev.pointerId);
      } catch (e) {}
      return bubbleDown(bar, ev);
    }
    barDrag = { bar, id: ev.pointerId, x0: ev.clientX, moved: false, start: nearestItem(bar, barX(bar, ev)) };
    try {
      bar.setPointerCapture(ev.pointerId);
    } catch (e) {}
    liveBar(bar, true);
    under(bar, barDrag.start);
  });
  doc.addEventListener('pointermove', (ev) => {
    const d = barDrag;
    if (d && ev.pointerId === d.id && d.bubble) return bubbleMove(d.bubble, ev);
    if (!d || ev.pointerId !== d.id || squishy(d.bar)) return;
    const bar = d.bar, s = scaleOf(bar);
    if (!d.moved && Math.abs((ev.clientX - d.x0) / s) < N.tap) return;
    d.moved = true;
    const k = indOf(bar);
    k.classList.add('pk-drag');
    const cx = barX(bar, ev), w = k.offsetWidth, pad = parseFloat(getComputedStyle(bar).paddingLeft) || 0;
    let x = cx - w / 2 - pad;
    const max = bar.clientWidth - 2 * pad - w;
    if (x < 0) x = -Math.min(0.3 * w, -x * 0.4);
    if (x > max) x = max + Math.min(0.3 * w, (x - max) * 0.4);
    k.style.setProperty('--pk-x', x.toFixed(1) + 'px');
    under(bar, nearestItem(bar, cx));
  });
  function endBar(ev) {
    const d = barDrag;
    if (!d || ev.pointerId !== d.id) return;
    barDrag = null;
    if (d.bubble) return bubbleUp(d.bubble, ev);
    const bar = d.bar, k = indOf(bar);
    // (1.5) a cancelled touch, drag or not, goes back to the tab that was picked when it started
    const i = ev.type === 'pointercancel' ? itemsOf(bar).findIndex((t) => t.classList.contains('on')) : d.moved ? nearestItem(bar, barX(bar, ev)) : d.start;
    k.classList.remove('pk-drag');
    selectBar(bar, i);
    if (d.moved) picked = null; // (1.5.1) a dragged knob didn't set off from a segment
    under(bar, i);
    later(() => {
      if (barDrag && barDrag.bar === bar) return;
      liveBar(bar, false);
      under(bar, -1);
    }, 300);
  }
  doc.addEventListener('pointerup', endBar);
  doc.addEventListener('pointercancel', endBar);
  // place every bar's highlight when it appears (screens drawn as HTML text need no call)
  let refreshQueued = false;
  function refreshAll() {
    refreshQueued = false;
    $$(BARS).forEach(refreshBar);
    if (S.tabBar.bubble.on && doc.querySelector('.pk-tabbar')) chooseLens();
    $$('.pk-switch').forEach((sw) => {
      sw.setAttribute('aria-checked', String(sw.classList.contains('on')));
      if (!sw.hasAttribute('role')) {
        sw.setAttribute('role', 'switch');
        if (!sw.hasAttribute('tabindex')) sw.tabIndex = 0;
      }
    });
    initSliders();
    initSteppers();
  }
  const queueRefresh = () => {
    if (!refreshQueued) {
      refreshQueued = true;
      requestAnimationFrame(refreshAll);
    }
  };
  // (1.5.1) a new bar is placed before the page is next painted; everything else waits for the next frame
  const liveBars = [doc.getElementsByClassName('pk-tabbar'), doc.getElementsByClassName('pk-seg')];
  const placeNew = () => {
    for (const list of liveBars) for (const bar of list) if (!placed.has(bar)) refreshBar(bar);
    queueRefresh();
  };
  if (window.MutationObserver) new MutationObserver(placeNew).observe(doc.documentElement, { childList: true, subtree: true });
  if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', refreshAll);
  else queueRefresh();

  /* ============================================================================================================
     LENS · one WebGL context for the whole page, shared by every part that bends light (1.4: the tab bar's bubble;
     later the segmented control and switches). One small canvas moves to whichever part is being touched, so a
     page never has a second context. Started once (the first time a part asks); if WebGL is missing or fails, it
     stays off for the page and the parts use their CSS look instead.
     ============================================================================================================ */
  const lens = (() => {
    let cv = null, gl = null, tried = false, lost = false, last = null, px = 1, H = 0, gen = 0;
    const progs = {};
    const hooks = { lost: [], restored: [] };
    // (1.5) the one buffer every draw uses: made at start, and again when a lost context comes back
    function setup() {
      const vb = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, vb);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
      gl.disable(gl.BLEND);
    }
    const stats = { frames: 0, draws: 0, sum: 0, max: 0, frameDraws: 0, worst: 0 };
    function start() {
      if (tried) return;
      tried = true;
      cv = doc.createElement('canvas');
      cv.className = 'pk-lens';
      cv.dataset.name = 'Lens';
      cv.setAttribute('aria-hidden', 'true');
      try {
        gl = cv.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: false, preserveDrawingBuffer: false, powerPreference: 'low-power' });
      } catch (e) {
        gl = null;
      }
      if (!gl) return;
      setup();
      // (1.5) the system can take the context away (memory, the app in the background): the parts drop what they
      // drew at once and use their CSS look; when it comes back, the buffer and programs are made again, and the
      // parts make their pictures again (gen tells them theirs are from before)
      cv.addEventListener('webglcontextlost', (e) => {
        e.preventDefault();
        lost = true;
        last = null;
        hooks.lost.forEach((f) => f());
      });
      cv.addEventListener('webglcontextrestored', () => {
        lost = false;
        gen++;
        Object.keys(progs).forEach((k) => delete progs[k]);
        setup();
        hooks.restored.forEach((f) => f());
      });
    }
    const ok = () => {
      start();
      return !!gl && !lost;
    };
    // a full-screen fragment program, compiled once by name; false if it won't compile (the part then uses CSS)
    function program(name, fs, uniforms) {
      if (!ok()) return false;
      if (progs[name] !== undefined) return !!progs[name];
      const sh = (t, src) => {
        const x = gl.createShader(t);
        gl.shaderSource(x, src);
        gl.compileShader(x);
        if (!gl.getShaderParameter(x, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(x));
        return x;
      };
      try {
        const p = gl.createProgram();
        gl.attachShader(p, sh(gl.VERTEX_SHADER, '#version 300 es\nin vec2 a;void main(){gl_Position=vec4(a,0.,1.);}'));
        gl.attachShader(p, sh(gl.FRAGMENT_SHADER, fs));
        gl.bindAttribLocation(p, 0, 'a');
        gl.linkProgram(p);
        if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
        const u = {};
        uniforms.forEach((n) => (u[n] = gl.getUniformLocation(p, n)));
        progs[name] = { p, u };
      } catch (e) {
        progs[name] = null;
        if (window.console) console.warn('Parts kit: the lens fell back to CSS (' + String(e.message || e).slice(0, 120) + ')');
      }
      return !!progs[name];
    }
    // a texture from a 2D canvas (premultiplied, linear, clamped); pass the old one to reuse it
    function texture(src, old) {
      const t = old || gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      return t;
    }
    // put the canvas in a part's positioned parent, at x, y (that parent's points), w × h, with p device pixels a point
    function attach(host, x, y, w, h, p) {
      start();
      if (cv.parentElement !== host) host.append(cv);
      const st = cv.style;
      st.left = x + 'px';
      st.top = y + 'px';
      st.width = w + 'px';
      st.height = h + 'px';
      px = p;
      const W = Math.round(w * p), Hh = Math.round(h * p);
      if (cv.width !== W) cv.width = W;
      if (cv.height !== Hh) cv.height = Hh;
      H = h;
    }
    const show = (on) => cv && cv.classList.toggle('pk-on', !!on);
    // one draw: set(gl, uniforms) fills in the uniforms, then one triangle covers the canvas
    function draw(name, set) {
      const P = progs[name];
      if (!P || !ok()) return false;
      gl.useProgram(P.p);
      gl.viewport(0, 0, cv.width, cv.height);
      set(gl, P.u);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      last = { name, set };
      stats.draws++;
      stats.frameDraws++;
      return true;
    }
    // the colours drawn in a box (canvas points, w × h of them), redrawn now so they can be read: rows from the top,
    // each point [r, g, b, a] from 0 to 255 (premultiplied)
    function read(x, y, w, h) {
      w = Math.max(1, Math.round(w || 1));
      h = Math.max(1, Math.round(h || 1));
      if (!last || !ok()) return null;
      const P = progs[last.name];
      gl.useProgram(P.p);
      gl.viewport(0, 0, cv.width, cv.height);
      last.set(gl, P.u);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      const out = [];
      const W = Math.round(w * px), Hh = Math.round(h * px), buf = new Uint8Array(W * Hh * 4);
      gl.readPixels(Math.round(x * px), Math.round((H - y - h) * px), W, Hh, gl.RGBA, gl.UNSIGNED_BYTE, buf);
      // one sample per point, from the middle of its device pixels; WebGL's rows run from the bottom
      for (let j = 0; j < h; j++) {
        const row = [];
        for (let i = 0; i < w; i++) {
          const bx = Math.min(W - 1, Math.floor((i + 0.5) * px)), by = Math.min(Hh - 1, Math.floor((h - j - 0.5) * px)), k = (by * W + bx) * 4;
          row.push([buf[k], buf[k + 1], buf[k + 2], buf[k + 3]]);
        }
        out.push(row);
      }
      return out;
    }
    // the time a part's frame took (ms), counted once a frame
    function frame(ms) {
      stats.frames++;
      stats.sum += ms;
      if (ms > stats.max) stats.max = ms;
      if (stats.frameDraws > stats.worst) stats.worst = stats.frameDraws;
      stats.frameDraws = 0;
    }
    return {
      get ok() {
        return ok();
      },
      get canvas() {
        start();
        return cv;
      },
      gl: () => (ok() ? gl : null),
      // (1.5) how many times the context has come back since the page opened; on(lost | restored, fn) to follow it
      get gen() {
        return gen;
      },
      get lost() {
        return lost;
      },
      on(what, fn) {
        if (hooks[what]) hooks[what].push(fn);
      },
      program,
      texture,
      attach,
      show,
      draw,
      read,
      frame,
      // frames drawn, draws, the average and longest frame (ms) and the most draws in one frame; reset: true starts again
      stats(o) {
        const r = { frames: stats.frames, draws: stats.draws, avg: stats.frames ? +(stats.sum / stats.frames).toFixed(3) : 0, max: +stats.max.toFixed(3), worst: stats.worst };
        if (o && o.reset) Object.assign(stats, { frames: 0, draws: 0, sum: 0, max: 0, frameDraws: 0, worst: 0 });
        return r;
      },
    };
  })();

  /* ============================================================================================================
     (4) THE LIQUID GLASS BUBBLE (tabBar.bubble, 1.4). While a finger is on the tab bar, a separate glass bubble
     rides on top of it and follows the finger. Icons under it turn the accent colour where it covers them (half an
     icon under it is half accent) and never bend or grow: only a thin band at the bubble's rim bends what's under it.
     The bar swells while touched and stretches from an anchor that sits across the bar from the finger; dragging up
     raises its top edge. A fast drag squashes the bubble flat and wide, and it bounces back taller and narrower.
     How it's drawn: one WebGL canvas over the bar (36 pt around it), shown only while the bubble is up; the tabs'
     icons and labels are drawn once into a picture (normal and accent copies), and each frame is one draw. Nothing
     that moves uses backdrop-filter. Every number is a named value (--pk-bubble-…, parts-kit.css) and the springs are
     the kit's named bubble springs, so an app or one bar can differ, and Parts.differences() lists it.
     Reduce Motion: no jiggle, swell, stretch, rise or moving anchor; it appears and travels on the short fade.
     Reduce transparency or no WebGL: the CSS bubble (on top, partial recolour, no bending), solid with Reduce
     transparency. No bubble while the bar is folded or searching. tabBar.bubble: false gives 1.3's highlight back.
     ============================================================================================================ */
  const PAD = 36;
  // [key, named value, default, kind (px, ms, n, deg), shader uniform]
  const BV = [
    ['bubw', 'width', 27, 'px'], ['bubh', 'height', 3.5, 'px'],
    ['jfast', 'squash-at', 130, 'n'], ['jsq', 'squash-time', 340, 'ms'], ['jdel', 'jiggle-delay', 20, 'ms'], ['jresp', 'jiggle-time', 400, 'ms'],
    ['jdamp', 'jiggle-damping', 0.33, 'n'], ['jhmin', 'height-min', 6, 'px'], ['jhmax', 'height-max', 8.8, 'px'], ['jwmax', 'width-max', 10, 'px'], ['jwmin', 'width-min', 7.8, 'px'],
    ['band', 'band', 13, 'px', 'uBand'], ['str', 'strength', 4.5, 'px', 'uStr'], ['fall', 'fade', 1.65, 'n', 'uFall'], ['fringe', 'fringe', 0, 'n', 'uFringe'],
    ['rings', 'rings', 3, 'n', 'uRings'], ['space', 'ring-spacing', 1, 'n', 'uSpace'], ['steps', 'ring-steps', 0.09, 'n', 'uSteps'], ['rep', 'ring-repeat', 0, 'n', 'uRep'],
    ['mag', 'magnify', 0.06, 'n', 'uMag'], ['flip', 'flip', 0.1, 'n', 'uFlip'], ['lines', 'ring-lines', 0, 'n', 'uLines'], ['ringfr', 'ring-fringe', 0.14, 'n', 'uRingFr'],
    ['ltop', 'light', 0.5, 'n', 'uLTop'], ['lbot', 'light-far', 0.28, 'n', 'uLBot'], ['lside', 'light-all', 0.12, 'n', 'uLSide'], ['lthick', 'light-width', 0, 'px', 'uLThick'],
    ['loff', 'light-inset', 0.15, 'px', 'uLOff'], ['lsoft', 'light-soft', 2.6, 'px', 'uLSoft'], ['lang', 'light-angle', 188, 'deg', 'uLAng'], ['lspread', 'light-spread', 4.6, 'n', 'uLSpread'],
    ['glow', 'glow', 0.08, 'n', 'uGlow'], ['glowsp', 'glow-spread', 2.5, 'px', 'uGlowSp'], ['dark', 'dark-edge', 0.16, 'n', 'uDark'], ['darkw', 'dark-edge-width', 0.7, 'px', 'uDarkW'],
    ['blur', 'blur', 0, 'px', 'uBlur'], ['eblur', 'edge-blur', 1.45, 'px', 'uEBlur'], ['frost', 'frost', 0.15, 'n', 'uFrost'], ['over', 'overhang', 0.9, 'n', 'uOver'],
    ['follow', 'lean', 0, 'n'], ['edge', 'pull', 0.35, 'n'], ['maxs', 'shift', 0, 'px'], ['stretch', 'stretch', 3, 'n'], ['squash', 'thin', 0, 'n'],
    ['ax', 'anchor-x', 0.43, 'n'], ['alag', 'anchor-lag', 140, 'ms'], ['afy', 'anchor-follow-y', 0, 'n'], ['amin', 'anchor-min', 0.42, 'n'], ['amax', 'anchor-max', 0.61, 'n'], ['ay', 'anchor-y', 1, 'n'],
    ['vfol', 'rise', 0.27, 'n'], ['vmax', 'rise-max', 3, 'px'], ['ubot', 'rise-bottom', 0.29, 'n'], ['uside', 'rise-spread', 0, 'n'], ['blift', 'rise-extra', 0, 'n'],
    ['swW', 'swell-width', 18.6, 'px'], ['swH', 'swell-height', 1.2, 'px'], ['resp', 'bar-time', 400, 'ms'], ['damp', 'bar-damping', 1, 'n'],
    ['ipsw', 'icon-swell', 0, 'n'], ['ipy', 'icon-swell-y', 0, 'n'], ['ride', 'icon-ride', 1, 'n'], ['ish', 'icon-rise', 0.5, 'n'], ['isw', 'icon-spread', 0, 'n'], ['iay', 'icon-rise-y', 0.84, 'n'],
    ['tap', 'tap', 120, 'ms'], ['orun', 'overrun', 20, 'px'], ['orate', 'overrun-rate', 0.35, 'n'],
  ].map((r) => ({ k: r[0], name: '--pk-bubble-' + r[1], v: r[2], kind: r[3], u: r[4] }));
  const BUBBLE_SPRINGS = { liftIn: 'bubble-in', liftOut: 'bubble-out', swellIn: 'bubble-swell', swellOut: 'bubble-unswell', follow: 'bubble-follow', travel: 'bubble-travel', snap: 'bubble-snap' };
  function bubbleValues(el) {
    const cs = getComputedStyle(el), V = {};
    BV.forEach((d) => {
      const raw = cs.getPropertyValue(d.name).trim();
      let n = parseFloat(raw);
      if (!isFinite(n)) n = d.v;
      else if (d.kind === 'ms' && /\ds$/.test(raw) && !/ms$/.test(raw)) n *= 1000;
      V[d.k] = n;
    });
    return V;
  }

  const BUBBLE_FS = [
    '#version 300 es', 'precision highp float;',
    'uniform sampler2D uA;uniform vec2 uRes,uSize;uniform float uDpr,uAH,uLift,uN;uniform vec4 uBar,uBub,uRest;uniform vec3 uTint,uOverC;out vec4 o;',
    'uniform float uBand,uStr,uFall,uFringe,uRings,uSpace,uSteps,uRep,uMag,uFlip,uLines,uRingFr,uBlur,uEBlur,uFrost,uOver;',
    'uniform float uLTop,uLBot,uLSide,uLThick,uLOff,uLSoft,uLAng,uLSpread,uGlow,uGlowSp,uDark,uDarkW;',
    'uniform vec4 uIW,uIP;uniform vec2 uITab,uIK;uniform float uIDy,uIMode;',
    // the drag-up icon stretch (each icon round its own centre, or the whole row round the anchor), then the press
    'vec2 iw(vec2 p){float ax=uIW.x;if(uIMode<.5){float i=clamp(floor((p.x-uITab.x)/uITab.y),0.,uN-1.);ax=uITab.x+(i+.5)*uITab.y;}p=vec2(ax+(p.x-ax)/uIW.z,uIW.y+uIDy+(p.y-uIW.y)/uIW.w);',
    ' p=uIP.xy+(p-uIP.xy)/uIP.zw;float j=clamp(floor((p.x-uITab.x)/uITab.y),0.,uN-1.);vec2 c=vec2(uITab.x+(j+.5)*uITab.y,uIK.y);return c+(p-c)/uIK.x;}',
    'float pill(vec2 p,vec4 s){float r=min(s.z,s.w);vec2 q=abs(p-s.xy)-s.zw+vec2(r);return length(max(q,0.))+min(max(q.x,q.y),0.)-r;}',
    // the icon picture: row 0 in the normal colour, row 1 in the accent colour
    'vec4 ic(vec2 p,float row){p=iw(p);if(p.x<0.||p.y<0.||p.x>uSize.x||p.y>uSize.y)return vec4(0.);return texture(uA,vec2(p.x/uSize.x,(p.y+row*(uSize.y+4.))/uAH));}',
    'vec4 bic(vec2 q,float r){if(r<.05)return ic(q,1.);vec4 s=ic(q,1.)*.2;for(int i=0;i<8;i++){float a=float(i)*.785398;vec2 d=vec2(cos(a),sin(a));s+=ic(q+d*r,1.)*.06+ic(q+d*r*.5,1.)*.04;}return s;}',
    'void main(){',
    ' vec2 p=vec2(gl_FragCoord.x,uRes.y-gl_FragCoord.y)/uDpr;',
    ' float d=pill(p,uBub);',
    ' float n=max(-d,0.),B=max(uBand,.01),t=clamp(1.-n/B,0.,1.),R=max(uRings,1.),u=pow(t,uSpace),uR=u*R,fw=max(fwidth(uR),1e-4);',
    ' vec4 base=ic(p,0.);',
    ' if(d>14.){o=base;return;}',
    ' float L=clamp(uLift,0.,1.);',
    ' float sh=0.09*L*exp(-max(pill(p-vec2(0.,3.),uBub),0.)/5.);',
    ' vec4 outside=base+vec4(0.,0.,0.,sh)*(1.-base.a);',
    ' float aa=1.2/uDpr;',
    ' if(d>aa){o=outside;return;}',
    ' float h=.5;vec2 g=vec2(pill(p+vec2(h,0.),uBub)-pill(p-vec2(h,0.),uBub),pill(p+vec2(0.,h),uBub)-pill(p-vec2(0.,h),uBub))/(2.*h);',
    ' float inB=step(.0001,t);',
    // the Fresnel profile: a smooth fade, cut into rings (steps), with an optional ramp inside each ring (repeat)
    ' float w=pow(t,uFall);',
    ' float idx=floor(min(uR,R-.001)),fr=uR-idx;',
    ' float wq=pow(pow((idx+1.)/R,1./uSpace),uFall);',
    ' float ws=mix(w,wq,uSteps);',
    ' float wf=mix(ws,wq*(.25+1.5*fr),uRep)*inB*L;',
    ' float fl=uFlip*B;vec2 pf=p;if(n<fl)pf=p-g*(2.*(fl-n))*L;',
    ' vec2 c=uBub.xy;vec2 q=c+(pf-c)/(1.+uMag*wf);',
    ' vec2 off=-g*uStr*wf;',
    ' float f=uFringe*wf+uRingFr*fr*wq*inB*L;',
    ' float rb=uBlur*L+uEBlur*wf;',
    ' vec4 cr=bic(q+off*(1.+f),rb),cg=bic(q+off,rb),cb=bic(q+off*(1.-f),rb);',
    ' vec4 icon=vec4(cr.r,cg.g,cb.b,max(cg.a,max(cr.a,cb.a)));',
    // the body: the picked tab's resting fill turns into frosted glass; where it hangs off the bar it's frosted more
    ' float ob=smoothstep(-.5,.5,pill(p,uBar))*L;',
    ' vec4 body=mix(uRest,vec4(uTint*uFrost,uFrost),L);',
    ' body=mix(body,vec4(uOverC*uOver,uOver),ob);',
    ' vec4 col=icon+body*(1.-icon.a);',
    ' float near=floor(uR+.5);float ld=abs(uR-near)/fw;',
    ' float ln2=uLines*L*inB*(1.-smoothstep(.5,1.5,ld))*step(.5,near)*step(near,R-.5);',
    ' col=vec4(ln2)+col*(1.-ln2);',
    // the rim light: a line of set thickness and softness, moved in from the edge, brightest where the light hits
    ' vec2 up=normalize(vec2(g.x,-g.y)+1e-5);',
    ' float la=radians(uLAng);vec2 ld2=vec2(cos(la),sin(la));',
    ' float kT=pow(max(dot(up,ld2),0.),uLSpread),kB=pow(max(dot(up,-ld2),0.),uLSpread);',
    ' float hw=uLThick*.5,sf=max(uLSoft,.5/uDpr);',
    ' float prof=(1.-smoothstep(hw,hw+sf,abs(n-(uLOff+hw))))*step(.001,uLThick+uLSoft);',
    ' float glw=uGlow*kT*exp(-max(n-uLOff,0.)/max(uGlowSp,.1))*step(uLOff-.5,n);',
    ' float lt=clamp(L*(prof*(uLSide+uLTop*kT+uLBot*kB)+glw),0.,1.);',
    ' col=vec4(lt)+col*(1.-lt);',
    ' float ln=L*uDark*(1.-smoothstep(0.,max(uDarkW,.05),n))*(1.-.7*abs(up.y));',
    ' col=vec4(0.,0.,0.,ln)+col*(1.-ln);',
    ' o=mix(col,outside,smoothstep(-aa,aa,d));',
    '}',
  ].join('\n');
  const BUBBLE_U = ['uA', 'uRes', 'uSize', 'uDpr', 'uAH', 'uLift', 'uN', 'uBar', 'uBub', 'uRest', 'uTint', 'uOverC', 'uIW', 'uIP', 'uITab', 'uIK', 'uIDy', 'uIMode'].concat(BV.filter((d) => d.u).map((d) => d.u));

  // a spring as iOS describes it, stepped at 240+ steps a second (and 4+ a radian) so it stays stable at any setting;
  // tween() is the Reduce Motion form: a straight ease over a fixed time
  function Spring(v) {
    this.v = v;
    this.t = v;
    this.vel = 0;
    this.k = 400;
    this.c = 40;
    this.tw = null;
  }
  Spring.prototype.to = function (t, s) {
    this.tw = null;
    this.t = t;
    const w = 2 * Math.PI * s.f;
    this.k = w * w;
    this.c = 2 * s.z * w;
  };
  Spring.prototype.tween = function (t, ms) {
    if (this.tw && this.t === t) return;
    this.t = t;
    this.vel = 0;
    this.tw = ms > 0 ? { from: this.v, e: 0, ms } : null;
    if (!this.tw) this.v = t;
  };
  Spring.prototype.jump = function (t) {
    this.v = this.t = t;
    this.vel = 0;
    this.tw = null;
  };
  Spring.prototype.step = function (dt, instant) {
    if (instant) return this.jump(this.t);
    if (this.tw) {
      this.tw.e += dt * 1000;
      const k = Math.min(1, this.tw.e / this.tw.ms);
      this.v = this.tw.from + (this.t - this.tw.from) * (1 - (1 - k) * (1 - k));
      if (k >= 1) this.tw = null;
      return;
    }
    const n = Math.max(1, Math.ceil(dt * Math.max(240, 4 * Math.sqrt(this.k)))), h = dt / n;
    for (let i = 0; i < n; i++) {
      this.vel += (-this.k * (this.v - this.t) - this.c * this.vel) * h;
      this.v += this.vel * h;
    }
  };
  Spring.prototype.still = function () {
    return !this.tw && Math.abs(this.v - this.t) < 0.002 && Math.abs(this.vel) < 0.05;
  };
  // the rubber band iOS uses at limits
  const band = (v, max) => (max <= 0 ? 0 : Math.sign(v) * max * (1 - 1 / ((Math.abs(v) * 0.55) / max + 1)));

  /* the icon picture: each tab's icon, label and badge, drawn into one 2D canvas twice (normal, then accent), in the
     canvas's points. Drawn straight from the SVG shapes (paths, circles, rects, lines, polygons) with their own
     styles, so it's ready at once with no image loading; paint that is the icon's own colour takes the row's colour. */
  function svgShape(el) {
    const a = (n) => parseFloat(el.getAttribute(n)) || 0;
    const p = new Path2D();
    switch (el.localName) {
      case 'path':
        return new Path2D(el.getAttribute('d') || '');
      case 'circle':
        p.arc(a('cx'), a('cy'), a('r'), 0, 2 * Math.PI);
        return p;
      case 'ellipse':
        p.ellipse(a('cx'), a('cy'), a('rx'), a('ry'), 0, 0, 2 * Math.PI);
        return p;
      case 'rect': {
        const x = a('x'), y = a('y'), w = a('width'), h = a('height');
        let rx = el.hasAttribute('rx') ? a('rx') : a('ry'), ry = el.hasAttribute('ry') ? a('ry') : rx;
        rx = Math.min(rx, w / 2);
        ry = Math.min(ry, h / 2);
        if (!rx && !ry) p.rect(x, y, w, h);
        else {
          p.moveTo(x + rx, y);
          p.lineTo(x + w - rx, y);
          p.ellipse(x + w - rx, y + ry, rx, ry, 0, -Math.PI / 2, 0);
          p.lineTo(x + w, y + h - ry);
          p.ellipse(x + w - rx, y + h - ry, rx, ry, 0, 0, Math.PI / 2);
          p.lineTo(x + rx, y + h);
          p.ellipse(x + rx, y + h - ry, rx, ry, 0, Math.PI / 2, Math.PI);
          p.lineTo(x, y + ry);
          p.ellipse(x + rx, y + ry, rx, ry, 0, Math.PI, 1.5 * Math.PI);
          p.closePath();
        }
        return p;
      }
      case 'line':
        p.moveTo(a('x1'), a('y1'));
        p.lineTo(a('x2'), a('y2'));
        return p;
      case 'polyline':
      case 'polygon': {
        const n = (el.getAttribute('points') || '').trim().split(/[\s,]+/).map(Number);
        for (let i = 0; i + 1 < n.length; i += 2) i ? p.lineTo(n[i], n[i + 1]) : p.moveTo(n[i], n[i + 1]);
        if (el.localName === 'polygon') p.closePath();
        return p;
      }
    }
    return null;
  }
  function paintSvg(x, svg, box, col, alpha) {
    const vb = svg.viewBox && svg.viewBox.baseVal && svg.viewBox.baseVal.width ? svg.viewBox.baseVal : { x: 0, y: 0, width: box.w, height: box.h };
    x.save();
    x.translate(box.x, box.y);
    x.scale(box.w / vb.width, box.h / vb.height);
    x.translate(-vb.x, -vb.y);
    const walk = (parent, op) => {
      Array.from(parent.children).forEach((el) => {
        const cs = getComputedStyle(el);
        if (cs.display === 'none' || cs.visibility === 'hidden') return;
        const o = op * (parseFloat(cs.opacity) || (cs.opacity === '0' ? 0 : 1));
        if (el.localName === 'g' || el.localName === 'a') return walk(el, o);
        const sh = svgShape(el);
        if (!sh) return;
        const own = cs.color;
        const paint = (v) => (v === own || /^url\(/.test(v) ? col : v);
        if (cs.fill && cs.fill !== 'none') {
          x.globalAlpha = alpha * o * (parseFloat(cs.fillOpacity) || 0);
          x.fillStyle = paint(cs.fill);
          x.fill(sh, cs.fillRule === 'evenodd' ? 'evenodd' : 'nonzero');
        }
        const sw = parseFloat(cs.strokeWidth) || 0;
        if (cs.stroke && cs.stroke !== 'none' && sw > 0) {
          x.globalAlpha = alpha * o * (parseFloat(cs.strokeOpacity) || 0);
          x.strokeStyle = paint(cs.stroke);
          x.lineWidth = sw;
          x.lineCap = cs.strokeLinecap || 'butt';
          x.lineJoin = cs.strokeLinejoin || 'miter';
          x.miterLimit = parseFloat(cs.strokeMiterlimit) || 4;
          x.stroke(sh);
        }
      });
    };
    walk(svg, 1);
    x.restore();
    x.globalAlpha = 1;
  }
  // what the picture depends on: when any of it changes, the picture is made again (never while the bubble is up).
  // (1.5) Not which tab is picked, and not a tab's own colour: the picture is drawn in --fg and --accent whatever is
  // picked, so going to and from any tab (one an app colours when picked too) reuses it. One per size and look.
  function pictureKey(b) {
    const cs = getComputedStyle(b.bar), t0 = b.tabs[0], ts = t0 ? getComputedStyle(t0) : cs;
    return [b.L.bw, b.L.bh, b.px, cs.getPropertyValue('--fg'), cs.getPropertyValue('--accent'), cs.getPropertyValue('--pk-rest'), ts.font,
      b.tabs.map((t) => t.innerHTML.length + ':' + t.textContent + ':' + t.offsetWidth).join('|')].join('¦');
  }
  function buildPicture(b) {
    const L = b.L, W = L.cw, H = L.ch, px = b.px;
    const c = b.pic || doc.createElement('canvas');
    c.width = Math.round(W * px);
    c.height = Math.round((2 * H + 4) * px);
    const x = c.getContext('2d', { willReadFrequently: true });
    x.setTransform(px, 0, 0, px, 0, 0);
    x.clearRect(0, 0, W, 2 * H + 4);
    const cs = getComputedStyle(b.bar), fg = cs.getPropertyValue('--fg').trim() || '#000', ac = cs.getPropertyValue('--accent').trim() || '#007aff';
    const br = b.bar.getBoundingClientRect(), s = b.s;
    // a box in canvas points, from the bar's own (untransformed) layout
    const box = (el) => {
      const r = el.getBoundingClientRect();
      return { x: (r.left - br.left) / s + PAD, y: (r.top - br.top) / s + PAD, w: r.width / s, h: r.height / s };
    };
    [fg, ac].forEach((col, row) => {
      x.save();
      x.translate(0, row * (H + 4));
      b.tabs.forEach((t) => {
        const svg = t.querySelector('svg');
        if (svg) paintSvg(x, svg, box(svg), col, 1);
        t.querySelectorAll(':scope > span:not(.pk-badge)').forEach((sp) => {
          const st = getComputedStyle(sp), bx = box(sp);
          x.font = st.fontStyle + ' ' + st.fontWeight + ' ' + st.fontSize + ' ' + st.fontFamily;
          x.fillStyle = col;
          x.textBaseline = 'alphabetic';
          let text = sp.textContent.trim();
          if (x.measureText(text).width > bx.w + 0.5) {
            while (text.length > 1 && x.measureText(text + '…').width > bx.w) text = text.slice(0, -1);
            text += '…';
          }
          const m = x.measureText(text), asc = m.fontBoundingBoxAscent || parseFloat(st.fontSize) * 0.8, desc = m.fontBoundingBoxDescent || parseFloat(st.fontSize) * 0.2;
          x.fillText(text, bx.x + (bx.w - m.width) / 2, bx.y + (bx.h + asc - desc) / 2);
        });
        // (19) a badge on a tab keeps its own colours in both copies
        t.querySelectorAll('.pk-badge').forEach((bd) => {
          const st = getComputedStyle(bd), bx = box(bd), r = Math.min(bx.h / 2, parseFloat(st.borderTopLeftRadius) || 0);
          const p = new Path2D();
          p.moveTo(bx.x + r, bx.y);
          p.arcTo(bx.x + bx.w, bx.y, bx.x + bx.w, bx.y + bx.h, r);
          p.arcTo(bx.x + bx.w, bx.y + bx.h, bx.x, bx.y + bx.h, r);
          p.arcTo(bx.x, bx.y + bx.h, bx.x, bx.y, r);
          p.arcTo(bx.x, bx.y, bx.x + bx.w, bx.y, r);
          x.fillStyle = st.backgroundColor;
          x.fill(p);
          x.font = st.fontStyle + ' ' + st.fontWeight + ' ' + st.fontSize + ' ' + st.fontFamily;
          x.fillStyle = st.color;
          x.textAlign = 'center';
          x.textBaseline = 'middle';
          x.fillText(bd.textContent.trim(), bx.x + bx.w / 2, bx.y + bx.h / 2 + 0.5);
          x.textAlign = 'start';
        });
      });
      x.restore();
    });
    b.pic = c;
    b.tex = lens.texture(c, b.tex);
    b.picKey = b.key;
    b.gen = lens.gen;
    b.builds = (b.builds || 0) + 1;
  }

  const bubbles = new WeakMap();
  const liveBubbles = new Set();
  let bubbleRaf = 0, bubbleLast = 0;
  const bubbleWanted = (bar) => {
    if (!S.tabBar.bubble.on || !bar.classList.contains('pk-tabbar')) return false;
    const dock = bar.closest('.pk-dock');
    return !(dock && (dock.classList.contains('pk-folded') || dock.classList.contains('pk-searching')));
  };
  // start the lens with the first tab bar the page shows, so the choice of WebGL or CSS is made once, up front
  let lensChosen = null;
  function chooseLens() {
    if (lensChosen === null) {
      lensChosen = lens.program('bubble', BUBBLE_FS, BUBBLE_U);
      if (lensChosen) warmLater();
    }
    return lensChosen;
  }
  // (1.5) a lost context ends every live bubble at once (taps meanwhile use the CSS bubble); when it comes back the
  // program is made again and the pictures are made again, so the bubble isn't stuck on its CSS look
  lens.on('lost', () => liveBubbles.forEach(bubbleEnd));
  lens.on('restored', () => {
    lensChosen = null;
    chooseLens();
  });
  function bubbleOf(bar) {
    let b = bubbles.get(bar);
    if (!b) {
      b = { bar, live: false, X: new Spring(0), LIFT: new Spring(0), SWELL: new Spring(0), PUFF: new Spring(1), BX: new Spring(0), BY: new Spring(0), SX: new Spring(0), AX: new Spring(0), AY: new Spring(0), ANC: { x: 0, y: 0 }, JG: { t: 1, at: 0 }, drag: null, drop: null, held: false, tex: null, pic: null, picKey: '' };
      bubbles.set(bar, b);
    }
    return b;
  }
  const slot = (b, i) => b.L.slots[Math.max(0, Math.min(b.L.slots.length - 1, i))];
  const nearSlot = (b, x) => {
    let k = 0, kd = 1e9;
    b.L.slots.forEach((c, i) => {
      if (Math.abs(c - x) < kd) {
        kd = Math.abs(c - x);
        k = i;
      }
    });
    return k;
  };
  const springFor = (b, k) => {
    const E2 = motion.springs(), n = motion.springOf(BUBBLE_SPRINGS[k], b.bar);
    return E2[n] || E2[BUBBLE_SPRINGS[k]];
  };
  const stiff = (time, damping) => ({ z: Math.min(1, Math.max(0.05, damping)), f: 1 / Math.max(0.02, time / 1000) });
  // the bar's layout, measured while it isn't moving (transforms don't change offsets, so it can be read any time)
  function measure(b) {
    const bar = b.bar;
    b.tabs = itemsOf(bar);
    b.s = scaleOf(bar);
    b.px = Math.min(window.devicePixelRatio || 1, 3) * b.s;
    const L = { bw: bar.offsetWidth, bh: bar.offsetHeight, bx: bar.offsetLeft, by: bar.offsetTop };
    L.slots = b.tabs.map((t) => t.offsetLeft + t.offsetWidth / 2);
    L.tw = b.tabs.length ? b.tabs[0].offsetWidth : L.bw;
    L.th = b.tabs.length ? b.tabs[0].offsetHeight : L.bh - 8;
    L.t0 = b.tabs.length ? b.tabs[0].offsetLeft : 4;
    L.cw = L.bw + 2 * PAD;
    L.ch = L.bh + 2 * PAD;
    b.L = L;
    b.host = bar.offsetParent || bar.parentElement;
  }
  function selIndex(b) {
    const i = b.tabs.findIndex((t) => t.classList.contains('on'));
    return i < 0 ? 0 : i;
  }
  function cssLayers(b, on) {
    if (!on) {
      (b.css || []).forEach((el) => el.remove());
      b.css = null;
      return;
    }
    if (b.css) return;
    const mk = (cls) => {
      const r = doc.createElement('div');
      r.className = cls;
      r.setAttribute('aria-hidden', 'true');
      r.inert = true;
      return r;
    };
    const bub = mk('pk-bubble-css');
    bub.dataset.name = 'Bubble';
    const rowN = mk('pk-bubble-row'), rowA = mk('pk-bubble-row pk-accent');
    [rowN, rowA].forEach((r) => {
      b.tabs.forEach((t) => {
        const c = t.cloneNode(true);
        c.removeAttribute('data-name');
        c.removeAttribute('id');
        c.tabIndex = -1;
        c.classList.remove('pk-under');
        r.append(c);
      });
      r.style.width = b.L.bw + 'px';
      r.style.height = b.L.bh + 'px';
    });
    b.host.append(bub, rowN, rowA);
    b.css = [bub, rowN, rowA];
    const cs = getComputedStyle(b.bar);
    b.cssFill = [parseRGBA(cs.getPropertyValue('--pk-rest')), parseRGBA(cs.getPropertyValue(b.solid ? '--pk-bubble-solid' : '--pk-bubble-css'))];
  }
  function parseRGBA(v) {
    const ctx = parseRGBA.c || (parseRGBA.c = doc.createElement('canvas').getContext('2d'));
    ctx.fillStyle = '#000';
    ctx.fillStyle = (v || '').trim() || 'transparent';
    const s = ctx.fillStyle;
    if (s[0] === '#') return [parseInt(s.slice(1, 3), 16), parseInt(s.slice(3, 5), 16), parseInt(s.slice(5, 7), 16), 1];
    const m = s.match(/[\d.]+/g) || [0, 0, 0, 0];
    return [+m[0], +m[1], +m[2], m[3] == null ? 1 : +m[3]];
  }
  // everything a touch reads before the bubble rises: the layout, the values, the modes, and (on WebGL) the picture
  function prepare(b) {
    const bar = b.bar;
    measure(b);
    b.V = bubbleValues(bar);
    b.modes = Object.assign({}, S.tabBar.bubble);
    b.solid = !!bar.closest('.glass-solid');
    b.gl = chooseLens() && !b.solid && lens.ok;
    b.reduced = motion.reduced();
    b.origin = bar.getBoundingClientRect();
    if (b.gl) {
      if (b.gen !== lens.gen) b.picKey = ''; // (1.5) drawn before the context was lost: its texture is gone
      b.key = pictureKey(b);
      if (b.key !== b.picKey) buildPicture(b);
      const cs = getComputedStyle(bar);
      b.colors = { rest: parseRGBA(cs.getPropertyValue('--pk-rest')), tint: parseRGBA(cs.getPropertyValue('--pk-bubble-tint')), over: parseRGBA(cs.getPropertyValue('--pk-bubble-over-tint')) };
    }
  }
  // (1.5) the warm-up: once the page is idle after it opens (and again when a lost context comes back), each tab bar
  // on show gets its picture made, the lens canvas sized beside it and one hidden draw, so the first touch doesn't pay
  // for setting up the lens
  let warmQueued = false;
  function warmLater() {
    if (warmQueued || !S.tabBar.bubble.on) return;
    warmQueued = true;
    const go = () => {
      warmQueued = false;
      if (!chooseLens() || !lens.ok) return;
      $$('.pk-tabbar').forEach((bar) => {
        if (!bar.isConnected || !bar.offsetWidth || !bubbleWanted(bar)) return;
        const b = bubbleOf(bar);
        if (b.live || (b.picKey && b.gen === lens.gen)) return;
        try {
          prepare(b);
          if (!b.gl) return;
          b.X.jump(slot(b, selIndex(b)));
          b.ANC = { x: b.L.bw * b.V.ax, y: b.L.bh * b.V.ay };
          // the canvas put in place at its size, still hidden: sizing it the first time is the costly part
          lens.attach(b.host, b.L.bx - PAD, b.L.by - PAD, b.L.cw, b.L.ch, b.px);
          drawBubble(b, bubbleGeometry(b, performance.now()));
          lens.read(0, 0, 1, 1); // reading a point back makes the draw happen now (the shader's real compile), not at the touch
          b.warm = (b.warm || 0) + 1;
        } catch (e) {}
      });
    };
    if (window.requestIdleCallback) requestIdleCallback(go, { timeout: 2000 });
    else setTimeout(go, 300);
  }
  // a finger lands on a bar with the bubble on
  function bubbleDown(bar, ev) {
    const b = bubbleOf(bar);
    liveBubbles.forEach((o) => o !== b && bubbleEnd(o));
    if (!b.live) {
      prepare(b);
      b.AX.jump(b.L.bw * b.V.ax);
      b.AY.jump(b.L.bh * b.V.ay);
      b.ANC = { x: b.L.bw * b.V.ax, y: b.L.bh * b.V.ay };
    }
    const x = (ev.clientX - b.origin.left) / b.s, y = (ev.clientY - b.origin.top) / b.s;
    const tap = nearSlot(b, x);
    b.drag = { id: ev.pointerId, x0: x, moved: false, tap, t0: performance.now(), fx: x, fy: y, fx0: x, fy0: y, touch: x };
    b.drop = null;
    if (b.modes.anchor === 'follow' && !b.reduced) b.AX.jump(fxA(b, x));
    if (!b.live) {
      b.X.jump(slot(b, selIndex(b)));
      bubbleStart(b);
    }
    const r = b.reduced;
    r ? b.LIFT.tween(1, dur('--dur-reduced', bar)) : b.LIFT.to(1, springFor(b, 'liftIn'));
    if (!r) b.SWELL.to(1, springFor(b, 'swellIn'));
    if (tap !== selIndex(b) || Math.abs(b.X.t - slot(b, tap)) > 1) r ? b.X.tween(slot(b, tap), dur('--dur-reduced', bar)) : b.X.to(slot(b, tap), springFor(b, 'travel'));
  }
  function bubbleMove(b, ev) {
    const d = b.drag;
    if (!d) return;
    let e = ev;
    if (ev.getPredictedEvents) {
      const p = ev.getPredictedEvents();
      if (p && p.length) e = p[0];
    } else if (ev.getCoalescedEvents) {
      const c = ev.getCoalescedEvents();
      if (c && c.length) e = c[c.length - 1];
    }
    d.fx = (e.clientX - b.origin.left) / b.s;
    d.fy = (ev.clientY - b.origin.top) / b.s;
    if (!d.moved && Math.abs(d.fx - d.x0) < N.tap && Math.abs(d.fy - d.fy0) < N.tap) return;
    d.moved = true;
  }
  // the finger lifts: a drag lands on the nearest tab, a tap travels to the tapped one; the pick changes now
  function bubbleUp(b, ev) {
    const d = b.drag;
    if (!d) return;
    const cur = selIndex(b);
    // (1.5) a cancelled touch, drag or not, goes back to the picked tab; a drag lands on the tab under the finger
    // now (the bubble's aim can be a frame behind on a quick flick)
    const i = ev.type === 'pointercancel' ? cur : d.moved ? nearSlot(b, clampX(b, d.fx - b.BX.v)) : d.tap;
    if (b.reduced) b.X.tween(slot(b, i), dur('--dur-reduced', b.bar));
    else b.X.to(slot(b, i), springFor(b, d.moved ? 'snap' : 'travel'));
    b.drop = { i, after: d.t0 + b.V.tap };
    b.drag = null;
    selectBar(b.bar, i);
    b.tabs = itemsOf(b.bar);
  }
  function fxA(b, x) {
    let u = Math.max(0, Math.min(1, x / b.L.bw));
    if (b.modes.invert) u = 1 - u;
    const lo = Math.min(b.V.amin, b.V.amax), hi = Math.max(b.V.amin, b.V.amax);
    return b.L.bw * (lo + (hi - lo) * u);
  }
  function clampX(b, x) {
    const lo = b.L.slots[0] - 8, hi = b.L.slots[b.L.slots.length - 1] + 8, V = b.V;
    if (x < lo) return lo - Math.min(V.orun, (lo - x) * V.orate);
    if (x > hi) return hi + Math.min(V.orun, (x - hi) * V.orate);
    return x;
  }
  function bubbleStart(b) {
    b.live = true;
    liveBubbles.add(b);
    b.JG = { t: 1, at: 0 };
    b.PUFF.jump(1);
    if (b.gl) {
      const L = b.L;
      lens.attach(b.host, L.bx - PAD, L.by - PAD, L.cw, L.ch, b.px);
    } else cssLayers(b, true);
    if (!bubbleRaf) {
      bubbleLast = performance.now();
      bubbleRaf = requestAnimationFrame(bubbleFrame);
    }
  }
  function bubbleEnd(b) {
    b.live = false;
    liveBubbles.delete(b);
    b.drag = b.drop = null;
    b.bar.classList.remove('pk-bubbling');
    b.bar.style.removeProperty('transform');
    b.bar.style.removeProperty('transform-origin');
    if (b.gl) {
      lens.show(false);
      lens.canvas.style.removeProperty('transform');
    }
    cssLayers(b, false);
    [b.X, b.LIFT, b.SWELL, b.BX, b.BY, b.SX].forEach((sp) => sp.jump(sp.t));
    b.LIFT.jump(0);
    b.SWELL.jump(0);
    b.BX.jump(0);
    b.BY.jump(0);
    b.SX.jump(0);
    // (1.5) the picture key isn't read again here: the next touch compares it anyway, before the bubble rises
    emit(b.bar, 'bubble', { up: false });
  }
  function bubbleFrame(now) {
    bubbleRaf = 0;
    const real = Math.min(0.05, (now - bubbleLast) / 1000);
    bubbleLast = now;
    liveBubbles.forEach((b) => {
      const t0 = performance.now();
      const sp = motion.speed();
      bubbleTick(b, sp > 0 ? real / sp : 0, now);
      if (b.gl) lens.frame(performance.now() - t0);
    });
    if (liveBubbles.size) bubbleRaf = requestAnimationFrame(bubbleFrame);
  }
  // one frame: the bar's motion, the springs, the drop, then the transforms and the one draw
  function bubbleTick(b, dt, now) {
    // (1.5) the bar left the page, or Search opened or the dock folded under the finger: the bubble goes with it
    if (!b.bar.isConnected || !bubbleWanted(b.bar)) return bubbleEnd(b);
    const V = b.V, L = b.L, d = b.drag, instant = motion.speed() <= 0, r = b.reduced;
    // the bar follows the drag
    const barSp = stiff(V.resp, V.damp);
    let pull = 0, lift = 0;
    if (d && d.moved) {
      const want = d.fx - b.BX.v, lo = L.slots[0] - 8, hi = L.slots[L.slots.length - 1] + 8, ex = want > hi ? want - hi : want < lo ? want - lo : 0;
      if (!r) {
        pull = band(V.follow * (d.fx - d.fx0) + V.edge * ex, V.maxs);
        lift = band(V.vfol * Math.max(0, d.fy0 - d.fy), V.vmax);
      }
      if (r) b.X.jump(clampX(b, want));
      else b.X.to(clampX(b, want), springFor(b, 'follow'));
    }
    b.BX.to(pull, barSp);
    b.BY.to(lift, barSp);
    b.SX.to(r ? 0 : (V.stretch * Math.abs(pull)) / 100, barSp);
    // the anchor: following the finger (mirrored across the bar), fixed, where it landed, or the far end
    const ay = L.bh * V.ay, mode = b.modes.anchor, lag = stiff(V.alag, 1);
    if (r) {
      b.ANC = { x: L.bw * V.ax, y: ay };
    } else if (mode === 'follow') {
      if (d) {
        b.AX.to(fxA(b, d.fx - b.BX.v), lag);
        let fyb = Math.max(0, Math.min(L.bh, d.fy));
        if (b.modes.invert) fyb = L.bh - fyb;
        b.AY.to(ay + (fyb - ay) * V.afy, lag);
      } else b.AY.to(ay, lag);
    } else {
      const ax = mode === 'touch' ? Math.max(0, Math.min(L.bw, d ? d.touch : b.ANC.x)) : mode === 'end' ? (b.BX.v > 0.05 ? 0 : b.BX.v < -0.05 ? L.bw : b.ANC.x) : L.bw * V.ax;
      b.AX.jump(ax);
      b.AY.jump(ay);
    }
    [b.X, b.LIFT, b.SWELL, b.PUFF, b.BX, b.BY, b.SX, b.AX, b.AY].forEach((s) => s.step(dt, instant));
    if (!r && mode === 'follow') b.ANC = { x: b.AX.v, y: b.AY.v };
    // a release drops the bubble once it has reached its tab
    if (b.drop && now >= b.drop.after && Math.abs(b.X.v - slot(b, b.drop.i)) < 1.5 && Math.abs(b.X.vel) < 80) {
      b.drop = null;
      if (!b.held) {
        r ? b.LIFT.tween(0, dur('--dur-reduced', b.bar)) : b.LIFT.to(0, springFor(b, 'liftOut'));
        if (!r) b.SWELL.to(0, springFor(b, 'swellOut'));
        if (instant) b.LIFT.jump(0), b.SWELL.jump(0);
      }
    }
    const g = bubbleGeometry(b, now);
    b.g = g;
    // the bar's own glass swells and stretches (its tabs are hidden meanwhile and drawn by the lens)
    const bs = b.bar.style, tx = b.BX.v;
    const same = Math.abs(g.rect[0]) < 0.01 && Math.abs(g.rect[1]) < 0.01 && Math.abs(g.rect[2] - 1) < 1e-4 && Math.abs(g.rect[3] - 1) < 1e-4 && Math.abs(tx) < 0.01;
    if (same) bs.removeProperty('transform');
    else {
      bs.transformOrigin = '0 0';
      bs.transform = 'translate(' + (g.rect[0] + tx).toFixed(2) + 'px,' + g.rect[1].toFixed(2) + 'px) scale(' + g.rect[2].toFixed(4) + ',' + g.rect[3].toFixed(4) + ')';
    }
    if (b.gl) {
      lens.canvas.style.transform = Math.abs(tx) > 0.01 ? 'translateX(' + tx.toFixed(2) + 'px)' : '';
      drawBubble(b, g);
      lens.show(true);
    } else drawBubbleCSS(b, g, tx);
    if (!b.bar.classList.contains('pk-bubbling')) {
      b.bar.classList.add('pk-bubbling');
      emit(b.bar, 'bubble', { up: true });
    }
    if (!b.held && !d && !b.drop && b.LIFT.t === 0 && b.LIFT.still() && b.SWELL.still() && b.BX.still() && b.BY.still() && b.SX.still()) bubbleEnd(b);
  }
  function bubbleGeometry(b, now) {
    const V = b.V, L = b.L, r = b.reduced, A = b.ANC;
    const sw = r ? 0 : Math.max(0, b.SWELL.v), lf = Math.max(0, b.LIFT.v), up = r ? 0 : Math.max(0, b.BY.v), sxv = r ? 0 : Math.max(0, b.SX.v);
    // the press swell and the sideways stretch, scaled round the anchor (bar points)
    const sx = (1 + (V.swW / L.bw) * sw) * (1 + sxv), sy = (1 + (V.swH / L.bh) * sw) * (1 - V.squash * sxv);
    let l = A.x * (1 - sx), rr = A.x + (L.bw - A.x) * sx, t = A.y * (1 - sy), bt = A.y + (L.bh - A.y) * sy;
    // dragging up: the top rises, the bottom follows a little, the sides spread from the anchor
    const fa = Math.max(0, Math.min(1, A.x / L.bw)), spread = up * V.uside;
    t -= up;
    bt -= up * V.ubot;
    l -= spread * 2 * fa;
    rr += spread * 2 * (1 - fa);
    const bhw = (rr - l) / 2, bhh = (bt - t) / 2, bcx = PAD + (l + rr) / 2, bcy = PAD + (t + bt) / 2;
    // the jiggle: compacting follows the drag speed with no bounce; after the delay it springs back and overshoots
    let dH = 0, dW = 0, spd = 0;
    if (!r) {
      spd = Math.min(1, Math.abs(b.X.vel) / Math.max(1, V.jfast));
      const tg = 1 - spd, JG = b.JG;
      if (tg <= JG.t) {
        JG.t = tg;
        JG.at = now;
        b.PUFF.to(JG.t, stiff(V.jsq, 1));
      } else if (now - JG.at >= V.jdel) {
        JG.t = tg;
        b.PUFF.to(JG.t, stiff(V.jresp, V.jdamp));
      }
      const j = b.PUFF.v - 1, z = Math.min(0.99, V.jdamp), pk = Math.max(0.02, Math.exp((-z * Math.PI) / Math.sqrt(1 - z * z)));
      const jn = Math.min(1, Math.max(0, -j)), jp = Math.min(1, Math.max(0, j) / pk);
      dH = -jn * V.jhmin + jp * V.jhmax;
      dW = b.modes.mirror ? -dH : jn * V.jwmax - jp * V.jwmin;
    }
    const hw = Math.max(8, L.tw / 2 + (V.bubw / 2 + dW / 2) * lf), hh = Math.max(8, L.th / 2 + (bhh + V.bubh + dH / 2 - L.th / 2) * lf);
    const by = bcy - V.blift * up * lf;
    // the icons: stretched only by dragging up, from the icon stretch point; they ride the bar's press swell
    const dy = up * V.ubot, isy = 1 + (V.ish * up * (1 - V.ubot)) / L.bh, isx = 1 + (V.isw * spread * 2) / L.bw;
    const ipy = V.iay * L.bh - dy, ipx = b.modes.icons === 'row' ? A.x : slot(b, nearSlot(b, b.X.v));
    return {
      bar: [bcx, bcy, bhw, bhh], bub: [PAD + b.X.v, by, hw, hh], lf, spd, dH: dH * lf, dW: dW * lf,
      rect: [l, t, (rr - l) / L.bw, (bt - t) / L.bh], iw: [PAD + A.x, PAD + ipy, isx, isy], idy: dy, ip: [ipx, ipy],
      ipr: [PAD + A.x, PAD + A.y, 1 + (V.ride * V.swW * sw) / L.bw, 1 + (V.ride * V.swH * sw) / L.bh], ik: [1 + (V.ipsw / 100) * sw, PAD + V.ipy * L.bh],
    };
  }
  function drawBubble(b, g) {
    const L = b.L, V = b.V, c = b.colors, pm = (a) => [(a[0] / 255) * a[3], (a[1] / 255) * a[3], (a[2] / 255) * a[3], a[3]];
    const rest = pm(c.rest);
    lens.draw('bubble', (gl, u) => {
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, b.tex);
      gl.uniform1i(u.uA, 0);
      gl.uniform2f(u.uRes, Math.round(L.cw * b.px), Math.round(L.ch * b.px));
      gl.uniform2f(u.uSize, L.cw, L.ch);
      gl.uniform1f(u.uDpr, b.px);
      gl.uniform1f(u.uAH, 2 * L.ch + 4);
      gl.uniform1f(u.uN, b.L.slots.length || 1);
      gl.uniform4f(u.uBar, g.bar[0], g.bar[1], g.bar[2], g.bar[3]);
      gl.uniform4f(u.uBub, g.bub[0], g.bub[1], g.bub[2], g.bub[3]);
      gl.uniform4f(u.uRest, rest[0], rest[1], rest[2], rest[3]);
      gl.uniform3f(u.uTint, c.tint[0] / 255, c.tint[1] / 255, c.tint[2] / 255);
      gl.uniform3f(u.uOverC, c.over[0] / 255, c.over[1] / 255, c.over[2] / 255);
      gl.uniform1f(u.uLift, g.lf);
      gl.uniform4f(u.uIW, g.iw[0], g.iw[1], g.iw[2], g.iw[3]);
      gl.uniform2f(u.uITab, PAD + L.t0, L.tw);
      gl.uniform4f(u.uIP, g.ipr[0], g.ipr[1], g.ipr[2], g.ipr[3]);
      gl.uniform2f(u.uIK, g.ik[0], g.ik[1]);
      gl.uniform1f(u.uIDy, g.idy);
      gl.uniform1f(u.uIMode, b.modes.icons === 'row' ? 1 : 0);
      BV.forEach((dd) => dd.u && gl.uniform1f(u[dd.u], V[dd.k]));
    });
  }
  // the CSS bubble: the same shape on top, no bending; the accent copy of the tabs is cut to it
  function drawBubbleCSS(b, g, tx) {
    const [bub, rowN, rowA] = b.css, L = b.L, lf = Math.min(1, Math.max(0, g.lf));
    const w = g.bub[2] * 2, h = g.bub[3] * 2, left = g.bub[0] - PAD - g.bub[2], top = g.bub[1] - PAD - g.bub[3];
    bub.style.width = w.toFixed(2) + 'px';
    bub.style.height = h.toFixed(2) + 'px';
    bub.style.transform = 'translate(' + (L.bx + left + tx).toFixed(2) + 'px,' + (L.by + top).toFixed(2) + 'px)';
    const [a, z] = b.cssFill, mix = (i) => Math.round(a[i] + (z[i] - a[i]) * lf);
    bub.style.background = 'rgba(' + mix(0) + ',' + mix(1) + ',' + mix(2) + ',' + (a[3] + (z[3] - a[3]) * lf).toFixed(3) + ')';
    bub.style.boxShadow = lf > 0.02 ? 'inset 0 1px 1px rgba(255,255,255,' + (0.7 * lf).toFixed(2) + '),inset 0 0 0 .5px rgba(0,0,0,' + (0.12 * lf).toFixed(2) + '),0 3px 8px rgba(0,0,0,' + (0.09 * lf).toFixed(2) + ')' : 'none';
    // the tab copies ride the bar exactly; the cut is the bubble in the copies' own (untransformed) points
    const [l0, t0, sx, sy] = g.rect, tf = 'translate(' + (L.bx + l0 + tx).toFixed(2) + 'px,' + (L.by + t0).toFixed(2) + 'px) scale(' + sx.toFixed(4) + ',' + sy.toFixed(4) + ')';
    [rowN, rowA].forEach((r) => {
      r.style.transformOrigin = '0 0';
      r.style.transform = tf;
    });
    const cl = (left - l0) / sx, ct = (top - t0) / sy, cw = w / sx, ch = h / sy, rad = Math.min(cw, ch) / 2;
    const clip = 'inset(' + ct.toFixed(1) + 'px ' + (L.bw - cl - cw).toFixed(1) + 'px ' + (L.bh - ct - ch).toFixed(1) + 'px ' + cl.toFixed(1) + 'px round ' + rad.toFixed(1) + 'px)';
    rowA.style.clipPath = clip;
    rowA.style.webkitClipPath = clip;
  }
  // (1.5) its sizes were measured at the touch: a resize or turn ends it, and so does the page being hidden
  const endAll = () => liveBubbles.forEach(bubbleEnd);
  window.addEventListener('resize', endAll);
  window.addEventListener('orientationchange', endAll);
  doc.addEventListener('visibilitychange', () => doc.hidden && endAll());
  window.addEventListener('pagehide', endAll);
  // the bubble's own calls (Parts.bubble): for a gallery's Tune panel and an app's checks
  const bubbleAPI = {
    // keep the bubble up on a bar (as if a finger were resting on its picked tab), or let it go
    hold(bar, on) {
      if (!bar || !bubbleWanted(bar)) return false;
      const b = bubbleOf(bar);
      if (on) {
        if (!b.live) {
          const r = bar.getBoundingClientRect(), i = itemsOf(bar).findIndex((t) => t.classList.contains('on'));
          const t = itemsOf(bar)[Math.max(0, i)], tr = t.getBoundingClientRect();
          bubbleDown(bar, { clientX: tr.left + tr.width / 2, clientY: r.top + r.height / 2, pointerId: -1 });
          b.drag = null;
          b.drop = null;
        }
        b.held = true;
      } else if (b.held) {
        b.held = false;
        if (b.live && !b.drag) b.drop = { i: selIndex(b), after: 0 };
      }
      return true;
    },
    // where everything is now, in the bar's points: whether it's up, how it's drawn, the bubble, the anchor and the jiggle
    state(bar) {
      const b = bar && bubbles.get(bar);
      if (!b || !b.L) return { up: false };
      const g = b.g || {};
      return {
        up: b.live, mode: b.gl ? 'webgl' : 'css', solid: !!b.solid, reduced: !!b.reduced, held: b.held,
        x: b.X.v, lift: b.LIFT.v, swell: b.SWELL.v,
        bubble: g.bub ? { x: g.bub[0] - PAD, y: g.bub[1] - PAD, w: g.bub[2] * 2, h: g.bub[3] * 2 } : null,
        bar: g.rect ? { x: g.rect[0], y: g.rect[1], sx: g.rect[2], sy: g.rect[3] } : null,
        anchor: { x: b.ANC.x, y: b.ANC.y }, icons: g.ip ? { x: g.ip[0], y: g.ip[1] } : null,
        range: [b.L.bw * Math.min(b.V.amin, b.V.amax), b.L.bw * Math.max(b.V.amin, b.V.amax)],
        jiggle: { height: g.dH || 0, width: g.dW || 0, speed: g.spd || 0 },
        slots: b.L.slots.slice(), size: { w: b.L.bw, h: b.L.bh },
        builds: b.builds || 0, warm: b.warm || 0,
      };
    },
    values: () => BV.map((d) => ({ name: d.name, kit: d.v, kind: d.kind })),
    springs: () => Object.keys(BUBBLE_SPRINGS).map((k) => BUBBLE_SPRINGS[k]),
    // what the lens drew in a box, in the bar's own points: rows of [r, g, b, a] (0–255), or null with the CSS bubble
    pixels(bar, x, y, w, h) {
      const b = bar && bubbles.get(bar);
      if (!b || !b.live || !b.gl) return null;
      return lens.read(x + PAD, y + PAD, w, h);
    },
  };

  /* (5, 6) the dock: the folded pill opens the bar; the search circle opens the search field; ✕ closes it */
  doc.addEventListener('click', (ev) => {
    const t = ev.target.closest && ev.target.closest('.pk-tab-pill, .pk-search-circle, .pk-search-close');
    if (!t) return;
    const dock = t.closest('.pk-dock');
    if (!dock) return;
    if (t.classList.contains('pk-tab-pill')) return dock.classList.remove('pk-folded');
    const on = t.classList.contains('pk-search-circle');
    dock.classList.toggle('pk-searching', on);
    if (on) kbFollow(dock);
    const inp = dock.querySelector('.pk-search-field input');
    if (inp) {
      if (on) setTimeout(() => inp.focus({ preventScroll: true }), 60);
      else {
        inp.value = '';
        inp.dispatchEvent(new Event('input', { bubbles: true }));
        inp.blur();
      }
    }
    kbWatch();
    emit(dock, 'search', { open: on });
  });

  /* (6) the keyboard: while a dock is searching, it rides --pk-kb-gap (8 pt) above the iPhone keyboard, so the field
     and what's typed stay in view. It follows the visible area (visualViewport) as the keyboard moves: no spring of
     its own, so Reduce Motion and speed 0 change nothing. The lift is published as --pk-kb on <html>, so an app can
     give its list that much more room at the bottom. After ✕ the dock stays lifted until the keyboard has gone, so it
     comes down with it. Pinch zoom (scale ≠ 1) is not a keyboard and lifts nothing. */
  let kbDock = null,
    kbLift = 0,
    kbUntil = 0;
  function kbSet(lift) {
    if (lift === kbLift) return;
    kbLift = lift;
    if (kbDock) {
      kbDock.classList.toggle('pk-kb', lift > 0);
      kbDock.style.setProperty('--pk-kb-lift', lift + 'px');
    }
    html.style.setProperty('--pk-kb', lift + 'px');
    if (kbDock) emit(kbDock, 'keyboard', { lift });
  }
  function kbFollow(dock) {
    if (kbDock && kbDock !== dock) {
      kbSet(0);
      kbDock.classList.remove('pk-kb');
      kbDock.style.removeProperty('--pk-kb-lift');
    }
    kbDock = dock;
  }
  function keyboard() {
    const dock = kbDock;
    if (!dock) return 0;
    const vv = window.visualViewport;
    let lift = 0;
    if (dock.isConnected && vv && Math.abs((vv.scale || 1) - 1) < 0.01) {
      const top = vv.offsetTop + vv.height; // the keyboard's top edge, in page coordinates
      if (html.clientHeight - top > 1) {
        const rest = dock.getBoundingClientRect().bottom + kbLift; // where the dock sits with no lift
        const gap = parseFloat(getComputedStyle(dock).getPropertyValue('--pk-kb-gap')) || 0;
        lift = Math.max(0, Math.round(rest + gap - top));
      }
    }
    kbSet(lift);
    if (!lift && !dock.classList.contains('pk-searching')) {
      dock.classList.remove('pk-kb');
      dock.style.removeProperty('--pk-kb-lift');
      kbDock = null;
    }
    return lift;
  }
  // iOS can report the visible area in steps while the keyboard moves: read it every frame for a moment after
  // anything that opens or closes the keyboard, as well as on every visualViewport event
  function kbWatch() {
    if (!kbDock) return;
    const was = kbUntil;
    kbUntil = performance.now() + 700;
    if (was > performance.now()) return;
    const tick = () => {
      keyboard();
      if (kbDock && performance.now() < kbUntil) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }
  if (window.visualViewport) {
    window.visualViewport.addEventListener('resize', keyboard);
    window.visualViewport.addEventListener('scroll', keyboard);
  }
  window.addEventListener('resize', keyboard);
  doc.addEventListener('focusin', (ev) => {
    const d = ev.target.closest && ev.target.closest('.pk-dock.pk-searching');
    if (d) {
      kbFollow(d);
      kbWatch();
    }
  });
  doc.addEventListener('focusout', () => kbWatch());

  /* (10) pushed page: Parts.push(page, {under}) slides it in; swipe right from anywhere on it, or Parts.pop(page) */
  const navDims = new WeakMap();
  function underOf(page, o) {
    const u = (o && o.under) || page.dataset.under;
    if (u) return typeof u === 'string' ? doc.querySelector(u) : u;
    return page.parentElement ? page.parentElement.querySelector(':scope > .pk-scroll') : null;
  }
  function navDim(page) {
    let d = navDims.get(page);
    if (!d || !d.isConnected) {
      d = doc.createElement('div');
      d.className = 'pk-navdim';
      page.before(d);
      navDims.set(page, d);
    }
    return d;
  }
  function push(page, o) {
    const u = underOf(page, o);
    page._pkUnder = u;
    page.classList.add('pk-shown');
    page.style.setProperty('--pk-px', '0px');
    void page.offsetWidth;
    page.classList.add('pk-on');
    if (u) {
      u.classList.remove('pk-pushed-back');
      u.classList.add('pk-pushed-under');
    }
    navDim(page).classList.add('pk-on');
    emit(page, 'push');
  }
  function pop(page) {
    const u = page._pkUnder;
    page.classList.remove('pk-on');
    page.style.setProperty('--pk-px', '0px');
    if (u) {
      u.classList.remove('pk-pushed-under');
      u.classList.add('pk-pushed-back');
      u.style.removeProperty('translate');
    }
    navDim(page).classList.remove('pk-on');
    after(() => {
      if (page.classList.contains('pk-on')) return;
      page.classList.remove('pk-shown');
      if (u) u.classList.remove('pk-pushed-back');
    }, motion.spring('nav', page));
    emit(page, 'pop');
  }
  let backDrag = null;
  doc.addEventListener('pointerdown', (ev) => {
    if (ev.button > 0) return;
    const page = ev.target.closest && ev.target.closest('.pk-push.pk-on');
    if (!page || ownedBy(ev.target, page) || ev.target.closest('button, a, .pk-hold')) return;
    backDrag = { page, x: ev.clientX, y: ev.clientY, id: ev.pointerId, on: false, tr: tracker() };
  });
  doc.addEventListener('pointermove', (ev) => {
    const d = backDrag;
    if (!d || ev.pointerId !== d.id) return;
    const page = d.page, s = scaleOf(page), dx = (ev.clientX - d.x) / s, dy = (ev.clientY - d.y) / s;
    if (!d.on) {
      if (dx > 8 && Math.abs(dx) > Math.abs(dy)) {
        d.on = true;
        try {
          page.setPointerCapture(ev.pointerId);
        } catch (e) {}
        page.classList.add('pk-tracking');
        if (page._pkUnder) page._pkUnder.classList.add('pk-tracking');
      } else if (Math.abs(dy) > 10) {
        backDrag = null;
        return;
      } else return;
    }
    const W = page.offsetWidth, p = Math.max(0, dx);
    page.style.setProperty('--pk-px', p + 'px');
    if (page._pkUnder && !motion.reduced()) page._pkUnder.style.translate = (-33 + (33 * p) / W).toFixed(2) + '% 0';
    navDim(page).style.opacity = String(1 - p / W);
    d.tr.add(dx);
  });
  function endBack(ev) {
    const d = backDrag;
    if (!d || ev.pointerId !== d.id) return;
    backDrag = null;
    if (!d.on) return;
    const page = d.page;
    page.classList.remove('pk-tracking');
    if (page._pkUnder) {
      page._pkUnder.classList.remove('pk-tracking');
      page._pkUnder.style.removeProperty('translate');
    }
    navDim(page).style.opacity = '';
    const dx = parseFloat(page.style.getPropertyValue('--pk-px')) || 0;
    if (dx > page.offsetWidth * N.back.distance || d.tr.v() > N.back.flick) pop(page);
    else page.style.setProperty('--pk-px', '0px');
  }
  doc.addEventListener('pointerup', endBack);
  doc.addEventListener('pointercancel', endBack);

  /* (11) top bar buttons changing between pages (measured): Parts.bar.swap(button, iconHTML) blurs the old icon out
     (σ 6) and the new one in (σ 3.5) while the circle swells up to 22%; Parts.bar.appear(slot, html) and
     Parts.bar.leave(slot) add or take away a button (250 ms in, 350 ms out). Reduce Motion: a short cross-fade. */
  const bar = {
    swap(btn, iconHTML) {
      const old = btn.querySelector(':scope > .pk-ico');
      const nu = doc.createElement('span');
      nu.className = 'pk-ico';
      nu.innerHTML = iconHTML;
      btn.append(nu);
      const T = dur('--dur-morph', btn);
      if (!old) return;
      if (!motion.on() || !T) {
        if (motion.reduced() && T) {
          old.animate([{ opacity: 1 }, { opacity: 0 }], { duration: dur('--dur-reduced', btn), fill: 'forwards' }).onfinish = () => old.remove();
          nu.animate([{ opacity: 0 }, { opacity: 1 }], { duration: dur('--dur-reduced', btn) });
        } else old.remove();
        return;
      }
      old.animate([{ opacity: 1, filter: 'blur(0px)' }, { opacity: 0, filter: 'blur(6px)' }], { duration: T * 0.42, easing: 'linear', fill: 'forwards' }).onfinish = () => old.remove();
      nu.animate([{ opacity: 0, filter: 'blur(3.5px)' }, { opacity: 0, filter: 'blur(3.5px)', offset: 0.25 }, { opacity: 1, filter: 'blur(0px)' }], { duration: T * 0.84, easing: ease('--ease-out', btn) });
      btn.animate([{ scale: '1' }, { scale: '1.22', offset: 0.6 }, { scale: '0.98', offset: 0.85 }, { scale: '1' }], { duration: T, easing: ease('--ease-out', btn), composite: 'add' });
    },
    appear(slot, buttonHTML) {
      slot.insertAdjacentHTML('beforeend', buttonHTML);
      const b = slot.lastElementChild;
      return appearAs(b, 1.1, true);
    },
    leave(slot, btn) {
      const b = btn || slot.lastElementChild;
      if (!b) return Promise.resolve();
      return leaveAs(b, true);
    },
  };
  // the materialize choreography (M): in over 250 ms (glass full at 92%, content sharpening from an 8 px blur over
  // the last 65%, scale from 1.15, or 1.1 inside a bar); out over 350 ms (content gone by 55%, then the empty glass)
  function appearAs(el, from, force) {
    const T = dur('--dur-appear', el);
    if (!force && !motion.on()) return Promise.resolve();
    if (!T) return Promise.resolve();
    if (motion.reduced()) return el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: dur('--dur-reduced', el) }).finished.catch(() => {});
    const inner = el.querySelector('svg, .pk-ico, span');
    if (inner) inner.animate([{ opacity: 0, filter: 'blur(8px)' }, { opacity: 0, filter: 'blur(8px)', offset: 0.35 }, { opacity: 1, filter: 'blur(0px)' }], { duration: T, easing: 'linear' });
    return el.animate([{ scale: String(from), opacity: 0 }, { scale: '1', opacity: 1, offset: 0.92 }, { scale: '1', opacity: 1 }], { duration: T, easing: 'linear' }).finished.catch(() => {});
  }
  function leaveAs(el) {
    const T = dur('--dur-leave', el);
    const done = () => el.remove();
    if (!T) {
      done();
      return Promise.resolve();
    }
    if (motion.reduced()) {
      const a = el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: dur('--dur-reduced', el), fill: 'forwards' });
      return a.finished.then(done, done);
    }
    const inner = el.querySelector('svg, .pk-ico, span');
    if (inner) inner.animate([{ opacity: 1, filter: 'blur(0px)' }, { opacity: 0, filter: 'blur(8px)', offset: 0.55 }, { opacity: 0, filter: 'blur(8px)' }], { duration: T, easing: 'linear', fill: 'forwards' });
    const a = el.animate([{ scale: '1', opacity: 1 }, { scale: '1.15', opacity: 0 }], { duration: T, easing: 'linear', fill: 'forwards' });
    return a.finished.then(done, done);
  }

  /* (15) buttons on a bar that toggle (.pk-group.pk-toggles): aria-pressed, and a pk:change */
  doc.addEventListener('click', (ev) => {
    const b = ev.target.closest && ev.target.closest('.pk-group.pk-toggles > .pk-btn');
    if (!b) return;
    const on = b.getAttribute('aria-pressed') !== 'true';
    b.setAttribute('aria-pressed', String(on));
    emit(b, 'change', { on });
  });

  /* (17) edit button: data-pk-edit="#list" (or the list it's in) toggles .pk-editing; its label becomes Done */
  doc.addEventListener('click', (ev) => {
    const b = ev.target.closest && ev.target.closest('[data-pk-edit]');
    if (!b) return;
    const sel = b.getAttribute('data-pk-edit');
    const list = (sel && doc.querySelector(sel)) || b.closest('.pk-list');
    if (!list) return;
    const on = !list.classList.contains('pk-editing');
    list.classList.toggle('pk-editing', on);
    if (!b.dataset.pkLabel) b.dataset.pkLabel = b.textContent.trim();
    b.textContent = on ? b.dataset.done || 'Done' : b.dataset.pkLabel;
    b.style.fontWeight = on ? '600' : '';
    if (motion.on()) b.animate([{ opacity: 0 }, { opacity: 1 }], { duration: dur('--dur-fade', b) });
    emit(list, 'edit', { on });
  });

  /* (18) chips: a tap picks or unpicks (not the "+ Your own" chip, and not in a .pk-chips.pk-static) */
  doc.addEventListener('click', (ev) => {
    const c = ev.target.closest && ev.target.closest('.pk-chip');
    if (!c || c.classList.contains('pk-chip-add') || c.closest('.pk-static')) return;
    const on = !c.classList.contains('on');
    c.classList.toggle('on', on);
    c.setAttribute('aria-pressed', String(on));
    emit(c, 'change', { on });
  });

  /* ============================================================================================================
     CONTROLS AND INPUTS
     ============================================================================================================ */

  /* (21) switch: .pk-switch (with a .pk-switch-knob inside); .on when on. Tap, or drag the knob: a flick faster than
     200 px/s decides, otherwise halfway. pk:change { on }. A .pk-switch-row toggles its switch when tapped too. */
  let swDrag = null;
  function setSwitch(sw, on, quiet) {
    const was = sw.classList.contains('on');
    sw.classList.toggle('on', on);
    sw.setAttribute('aria-checked', String(on));
    const k = sw.querySelector('.pk-switch-knob');
    if (k) k.style.removeProperty('--pk-sx');
    if (was !== on && motion.on()) {
      sw.classList.remove('pk-swell');
      void sw.offsetWidth;
      sw.classList.add('pk-swell');
      after(() => sw.classList.remove('pk-swell'), dur('--dur-switch', sw));
    }
    if (!quiet && was !== on) emit(sw, 'change', { on });
  }
  doc.addEventListener('pointerdown', (ev) => {
    if (ev.button > 0) return;
    const sw = ev.target.closest && ev.target.closest('.pk-switch');
    if (!sw || sw.getAttribute('aria-disabled') === 'true') return;
    swDrag = { sw, x: ev.clientX, id: ev.pointerId, on: sw.classList.contains('on'), moved: false, tr: tracker() };
    try {
      sw.setPointerCapture(ev.pointerId);
    } catch (e) {}
    sw.classList.add('pk-held');
  });
  doc.addEventListener('pointermove', (ev) => {
    const d = swDrag;
    if (!d || ev.pointerId !== d.id) return;
    const s = scaleOf(d.sw), dx = (ev.clientX - d.x) / s;
    d.tr.add(ev.clientX / s);
    if (!d.moved && Math.abs(dx) < 3) return;
    d.moved = true;
    d.sw.classList.add('pk-dragging');
    const x = Math.max(0, Math.min(N.switchTravel, (d.on ? N.switchTravel : 0) + dx));
    d.sw.querySelector('.pk-switch-knob').style.setProperty('--pk-sx', x + 'px');
  });
  function endSwitch(ev) {
    const d = swDrag;
    if (!d || ev.pointerId !== d.id) return;
    swDrag = null;
    const sw = d.sw;
    sw.classList.remove('pk-held', 'pk-dragging');
    if (ev.type === 'pointercancel' && !d.moved) return;
    let on;
    if (!d.moved) on = !d.on;
    else {
      const v = d.tr.v(), k = sw.querySelector('.pk-switch-knob');
      const x = parseFloat(k.style.getPropertyValue('--pk-sx')) || 0;
      on = Math.abs(v) > N.switchFlick ? v > 0 : x > N.switchTravel / 2;
    }
    setSwitch(sw, on);
    sw._pkJust = performance.now();
  }
  doc.addEventListener('pointerup', endSwitch);
  doc.addEventListener('pointercancel', endSwitch);
  doc.addEventListener('click', (ev) => {
    // keyboard (Space or Enter on a focused switch) and taps on a .pk-switch-row
    const sw = ev.target.closest && ev.target.closest('.pk-switch');
    if (sw) {
      if (ev.detail === 0) setSwitch(sw, !sw.classList.contains('on'));
      return;
    }
    const row = ev.target.closest && ev.target.closest('.pk-switch-row');
    const s2 = row && row.querySelector('.pk-switch');
    if (s2 && !ownedBy(ev.target, row)) setSwitch(s2, !s2.classList.contains('on'));
  });
  doc.addEventListener('keydown', (ev) => {
    const sw = ev.target.closest && ev.target.closest('.pk-switch');
    if (sw && (ev.key === ' ' || ev.key === 'Enter')) {
      ev.preventDefault();
      setSwitch(sw, !sw.classList.contains('on'));
    }
    const sl = ev.target.closest && ev.target.closest('.pk-slider');
    if (sl && (ev.key === 'ArrowLeft' || ev.key === 'ArrowRight')) {
      ev.preventDefault();
      const o = sliderOpts(sl);
      setSlider(sl, o.value + (ev.key === 'ArrowRight' ? 1 : -1) * (o.step || (o.max - o.min) / 20), true);
    }
  });

  /* (22) slider: .pk-slider with data-min, data-max, data-step, data-value (0–100 by default). The knob grows ×1.35
     while held; the fill follows the finger. pk:input while moving, pk:change on letting go. */
  function sliderOpts(sl) {
    const n = (k, d) => (sl.dataset[k] != null && sl.dataset[k] !== '' && !isNaN(+sl.dataset[k]) ? +sl.dataset[k] : d);
    return { min: n('min', 0), max: n('max', 100), step: n('step', 0), value: n('value', 50) };
  }
  function setSlider(sl, v, change) {
    const o = sliderOpts(sl);
    if (o.step) v = Math.round((v - o.min) / o.step) * o.step + o.min;
    v = Math.max(o.min, Math.min(o.max, v));
    v = +v.toFixed(4);
    sl.dataset.value = String(v);
    sl.style.setProperty('--pk-p', (((v - o.min) / (o.max - o.min || 1)) * 100).toFixed(2) + '%');
    sl.setAttribute('aria-valuenow', String(v));
    emit(sl, change ? 'change' : 'input', { value: v });
  }
  let slDrag = null;
  const slAt = (sl, ev) => {
    const r = sl.getBoundingClientRect(), o = sliderOpts(sl);
    return o.min + ((ev.clientX - r.left) / r.width) * (o.max - o.min);
  };
  doc.addEventListener('pointerdown', (ev) => {
    if (ev.button > 0) return;
    const sl = ev.target.closest && ev.target.closest('.pk-slider');
    if (!sl) return;
    slDrag = { sl, id: ev.pointerId };
    try {
      sl.setPointerCapture(ev.pointerId);
    } catch (e) {}
    sl.classList.add('pk-held');
    setSlider(sl, slAt(sl, ev));
  });
  doc.addEventListener('pointermove', (ev) => {
    if (slDrag && ev.pointerId === slDrag.id) setSlider(slDrag.sl, slAt(slDrag.sl, ev));
  });
  function endSlider(ev) {
    const d = slDrag;
    if (!d || ev.pointerId !== d.id) return;
    slDrag = null;
    d.sl.classList.remove('pk-held');
    setSlider(d.sl, +d.sl.dataset.value, true);
  }
  doc.addEventListener('pointerup', endSlider);
  doc.addEventListener('pointercancel', endSlider);
  const initSliders = () =>
    $$('.pk-slider').forEach((sl) => {
      if (sl.style.getPropertyValue('--pk-p')) return;
      const o = sliderOpts(sl);
      sl.style.setProperty('--pk-p', (((o.value - o.min) / (o.max - o.min || 1)) * 100).toFixed(2) + '%');
      if (!sl.hasAttribute('role')) {
        sl.setAttribute('role', 'slider');
        sl.setAttribute('aria-valuemin', String(o.min));
        sl.setAttribute('aria-valuemax', String(o.max));
        sl.setAttribute('aria-valuenow', String(o.value));
        if (!sl.hasAttribute('tabindex')) sl.tabIndex = 0;
      }
    });

  /* (24) stepper: .pk-stepper with data-value, data-min, data-max, data-step and two buttons with data-step="-1" / "1".
     A .pk-stepper-value inside (or [data-pk-value-of="#stepper-id"] anywhere) shows the value. pk:change { value } */
  function setStepper(st, v, quiet) {
    const n = (k, d) => (st.dataset[k] != null && st.dataset[k] !== '' && !isNaN(+st.dataset[k]) ? +st.dataset[k] : d);
    const min = n('min', -Infinity), max = n('max', Infinity);
    v = Math.max(min, Math.min(max, v));
    st.dataset.value = String(v);
    $$('[data-step]', st).forEach((b) => (b.disabled = (+b.dataset.step < 0 && v <= min) || (+b.dataset.step > 0 && v >= max)));
    const out = st.querySelector('.pk-stepper-value');
    const show = (o) => {
      if (o.textContent !== String(v)) o.textContent = String(v);
    };
    if (out) show(out);
    if (st.id) $$('[data-pk-value-of="#' + st.id + '"]').forEach(show);
    if (!quiet) emit(st, 'change', { value: v });
  }
  doc.addEventListener('click', (ev) => {
    const b = ev.target.closest && ev.target.closest('.pk-stepper [data-step]');
    if (!b) return;
    const st = b.closest('.pk-stepper');
    setStepper(st, (+st.dataset.value || 0) + (+b.dataset.step || 0) * (+st.dataset.step || 1));
  });
  const initSteppers = () => $$('.pk-stepper').forEach((st) => setStepper(st, +st.dataset.value || 0, true));

  /* (26, 27, 29) fields: the clear button shows once there's text; a .pk-area text area grows as you type */
  doc.addEventListener('input', (ev) => {
    const t = ev.target;
    const f = t.closest && t.closest('.pk-field, .pk-search, .pk-search-field');
    if (!f) return;
    f.classList.toggle('pk-has', !!t.value);
    if (t.tagName === 'TEXTAREA' && f.classList.contains('pk-area')) {
      t.style.height = 'auto';
      t.style.height = Math.max(66, t.scrollHeight) + 'px';
    }
  });
  doc.addEventListener('click', (ev) => {
    const c = ev.target.closest && ev.target.closest('.pk-field-clear');
    if (!c) return;
    ev.preventDefault();
    const f = c.parentElement, inp = f.querySelector('input, textarea');
    if (!inp) return;
    inp.value = '';
    f.classList.remove('pk-has');
    inp.dispatchEvent(new Event('input', { bubbles: true }));
    inp.focus();
  });
  // (26) dragging a search field stretches it a little toward the finger, then it springs back
  let stretch = null;
  doc.addEventListener('pointerdown', (ev) => {
    if (ev.button > 0) return;
    const f = ev.target.closest && ev.target.closest('.pk-search, .pk-dock.pk-searching .pk-search-field');
    if (!f || (ev.target.tagName === 'INPUT' && doc.activeElement === ev.target) || ev.target.closest('.pk-field-clear')) return;
    stretch = { f, x: ev.clientX, y: ev.clientY, id: ev.pointerId };
  });
  doc.addEventListener('pointermove', (ev) => {
    const d = stretch;
    if (!d || ev.pointerId !== d.id || motion.reduced()) return;
    const s = scaleOf(d.f), dx = (ev.clientX - d.x) / s, dy = (ev.clientY - d.y) / s;
    const sat = (v, max) => Math.sign(v) * max * (1 - Math.exp(-Math.abs(v) / 30));
    const sx = sat(dx, N.stretchLong), sy = sat(dy, N.stretchShort);
    d.f.classList.add('pk-stretching');
    d.f.style.transformOrigin = (dx > 0 ? 'left' : 'right') + ' ' + (dy > 0 ? 'top' : 'bottom');
    d.f.style.scale = (1 + Math.abs(sx) / d.f.offsetWidth).toFixed(4) + ' ' + (1 + Math.abs(sy) / d.f.offsetHeight).toFixed(4);
    d.f.style.translate = (sx * 0.3).toFixed(2) + 'px ' + (sy * 0.3).toFixed(2) + 'px';
  });
  function endStretch(ev) {
    const d = stretch;
    if (!d || ev.pointerId !== d.id) return;
    stretch = null;
    d.f.classList.remove('pk-stretching');
    d.f.style.removeProperty('scale');
    d.f.style.removeProperty('translate');
  }
  doc.addEventListener('pointerup', endStretch);
  doc.addEventListener('pointercancel', endStretch);

  /* ============================================================================================================
     LISTS
     ============================================================================================================ */

  /* (35) row press: rows that do something (button, link or .pk-tap) highlight while pressed (D06), or shrink with
     row.press 'shrink'. Moving more than 10 pt (a scroll) lets go. */
  let rowPress = null;
  doc.addEventListener('pointerdown', (ev) => {
    if (ev.button > 0) return;
    const row = ev.target.closest && ev.target.closest('button.pk-row, a.pk-row, .pk-row.pk-tap');
    if (!row) return;
    const inner = ev.target.closest('button, a, input, textarea, select, .pk-switch, .pk-slider, .pk-seg, .pk-stepper, [data-own-gesture]');
    if (inner && inner !== row) return;
    rowPress = { row, x: ev.clientX, y: ev.clientY, id: ev.pointerId };
    row.classList.add('pk-pressed');
  });
  doc.addEventListener('pointermove', (ev) => {
    const d = rowPress;
    if (!d || ev.pointerId !== d.id) return;
    const s = scaleOf(d.row);
    if (Math.hypot((ev.clientX - d.x) / s, (ev.clientY - d.y) / s) > N.holdMove) {
      d.row.classList.remove('pk-pressed');
      rowPress = null;
    }
  });
  const endRow = (ev) => {
    if (rowPress && ev.pointerId === rowPress.id) {
      rowPress.row.classList.remove('pk-pressed');
      rowPress = null;
    }
  };
  doc.addEventListener('pointerup', endRow);
  doc.addEventListener('pointercancel', endRow);

  /* (39) swipe actions: .pk-swipe holds .pk-swipe-actions (buttons) and a .pk-swipe-front. Swipe the front left past
     60 pt to open; tap elsewhere or an action to close. The front's own tap is ignored right after a swipe. */
  let swOpen = null, swipe = null;
  const actionsWidth = (sw) => {
    const a = sw.querySelector('.pk-swipe-actions');
    return a ? a.offsetWidth : 0;
  };
  function closeSwipe(front) {
    if (!front) return;
    front.style.setProperty('--pk-sx', '0px');
    const row = front.parentElement;
    later(() => {
      if (swOpen !== front && !front.classList.contains('pk-dragging')) row.classList.remove('pk-show');
    }, motion.spring('gentle', front) || 1);
    if (swOpen === front) swOpen = null;
  }
  doc.addEventListener('pointerdown', (ev) => {
    if (ev.button > 0) return;
    const front = ev.target.closest && ev.target.closest('.pk-swipe-front');
    if (swOpen && swOpen !== front && !(ev.target.closest && ev.target.closest('.pk-swipe-actions'))) closeSwipe(swOpen);
    if (!front) return;
    swipe = { front, x: ev.clientX, y: ev.clientY, base: parseFloat(front.style.getPropertyValue('--pk-sx')) || 0, on: false, id: ev.pointerId };
  });
  doc.addEventListener('pointermove', (ev) => {
    const d = swipe;
    if (!d || ev.pointerId !== d.id) return;
    const f = d.front, s = scaleOf(f), dx = (ev.clientX - d.x) / s, dy = (ev.clientY - d.y) / s;
    if (!d.on) {
      if (Math.abs(dx) > 8 && Math.abs(dx) > Math.abs(dy)) {
        d.on = true;
        f.classList.add('pk-dragging');
        f.parentElement.classList.add('pk-show');
        try {
          f.setPointerCapture(ev.pointerId);
        } catch (e) {}
      } else return;
    }
    const W = actionsWidth(f.parentElement);
    let x = d.base + dx;
    if (x > 0) x *= 0.2;
    if (x < -W) x = -W + (x + W) * 0.3;
    f.style.setProperty('--pk-sx', x.toFixed(1) + 'px');
  });
  function endSwipe(ev) {
    const d = swipe;
    if (!d || ev.pointerId !== d.id) return;
    swipe = null;
    const f = d.front;
    if (!d.on) {
      if (swOpen === f) closeSwipe(f);
      return;
    }
    f.classList.remove('pk-dragging');
    f._pkSwiped = performance.now();
    const x = parseFloat(f.style.getPropertyValue('--pk-sx')) || 0;
    if (x < -N.swipeOpen) {
      f.style.setProperty('--pk-sx', -actionsWidth(f.parentElement) + 'px');
      swOpen = f;
      emit(f.parentElement, 'swipe', { open: true });
    } else closeSwipe(f);
  }
  doc.addEventListener('pointerup', endSwipe);
  doc.addEventListener('pointercancel', endSwipe);
  doc.addEventListener('click', (ev) => {
    const f = ev.target.closest && ev.target.closest('.pk-swipe-front');
    if (f && f._pkSwiped && performance.now() - f._pkSwiped < 400) {
      ev.stopPropagation();
      ev.preventDefault();
      return;
    }
    const act = ev.target.closest && ev.target.closest('.pk-swipe-actions > button');
    if (act) closeSwipe(act.closest('.pk-swipe').querySelector('.pk-swipe-front'));
  }, true);

  /* (40) reorderable list: in a .pk-reorder, hold a row's .pk-grip and drag. pk:reorder { from, to } fires first; call
     preventDefault() on it to move the rows yourself (for an app that redraws). */
  let reo = null;
  doc.addEventListener('pointerdown', (ev) => {
    if (ev.button > 0) return;
    const g = ev.target.closest && ev.target.closest('.pk-reorder .pk-grip');
    if (!g) return;
    ev.preventDefault();
    const list = g.closest('.pk-reorder'), r = Array.from(list.children).find((c) => c.contains(g));
    const rows = Array.from(list.children);
    reo = { list, r, y0: ev.clientY, i0: rows.indexOf(r), to: rows.indexOf(r), h: r.offsetHeight, rows, id: ev.pointerId };
    try {
      g.setPointerCapture(ev.pointerId);
    } catch (e) {}
    r.classList.add('pk-lifted');
  });
  doc.addEventListener('pointermove', (ev) => {
    const d = reo;
    if (!d || ev.pointerId !== d.id) return;
    const dy = (ev.clientY - d.y0) / scaleOf(d.list);
    d.r.style.translate = '0 ' + dy.toFixed(1) + 'px';
    d.r.style.scale = motion.reduced() ? '' : '1.02';
    const to = Math.max(0, Math.min(d.rows.length - 1, d.i0 + Math.round(dy / d.h)));
    d.to = to;
    d.rows.forEach((x, j) => {
      if (x === d.r) return;
      let sh = 0;
      if (d.i0 < to && j > d.i0 && j <= to) sh = -d.h;
      if (d.i0 > to && j < d.i0 && j >= to) sh = d.h;
      x.style.translate = sh ? '0 ' + sh + 'px' : '';
    });
  });
  function endReo(ev) {
    const d = reo;
    if (!d || ev.pointerId !== d.id) return;
    reo = null;
    d.r.classList.remove('pk-lifted');
    d.rows.forEach((x) => {
      x.style.transition = 'none';
      x.style.translate = '';
      x.style.scale = '';
    });
    if (d.to !== d.i0) {
      const e = emit(d.list, 'reorder', { from: d.i0, to: d.to, row: d.r });
      if (!e.defaultPrevented) {
        const arr = d.rows.slice();
        arr.splice(d.i0, 1);
        arr.splice(d.to, 0, d.r);
        arr.forEach((x) => d.list.append(x));
      }
    }
    void d.list.offsetWidth;
    d.rows.forEach((x) => (x.style.transition = ''));
  }
  doc.addEventListener('pointerup', endReo);
  doc.addEventListener('pointercancel', endReo);

  /* ============================================================================================================
     OVERLAYS
     ============================================================================================================ */
  const closeBtn = (o, extra) =>
    '<button class="pk-btn pk-circle pk-sm ' + (extra || 'pk-clear') + ' pk-press pk-sheet-close" data-name="' + nm({ name: o && o.closeName }, 'Close button') + '" aria-label="Close">' + icon('x', 18) + '</button>';
  const content = (x) => (x == null ? '' : typeof x === 'string' ? x : '');
  const place = (el, x) => {
    if (x && x.nodeType === 1) el.append(x);
  };

  /* (41, 42) Parts.sheet({ title, html | node, key, name, style, closeName, opener, onClose }) → { el, body, close(), grow(),
     to(stop) }. key is the sheet's name in the settings: sheet.withStops gives it the 45% and full stops,
     sheet.growsToFull lets grow() raise it to full screen, sheet.fullScreen opens it as a cover instead. */
  function sheet(o) {
    o = o || {};
    if (allowed(S.sheet.fullScreen, o.key)) return cover(o);
    const H = screenH();
    const withStops = allowed(S.sheet.withStops, o.key);
    const canGrow = allowed(S.sheet.growsToFull, o.key);
    const el = doc.createElement('div');
    el.className = 'pk-sheet pk-glass' + (S.sheet.glass === 'strong' ? ' pk-strong' : '');
    named(el, o, 'Sheet');
    el.setAttribute('role', 'dialog');
    el.innerHTML =
      '<i class="pk-sheet-solid"></i><div class="pk-sheet-head"><i class="pk-grabber" data-name="Grabber"></i><div class="pk-sheet-title">' +
      esc(o.title || '') + '</div>' + closeBtn(o) + '</div><div class="pk-sheet-body">' + content(o.html) + '</div>';
    const body = el.querySelector('.pk-sheet-body');
    place(body, o.html);
    const dim = dimLayer('', () => ctl.close());
    layer().append(el);
    // the stops, as visible heights
    const margin = 8;
    // (1.6) measured and put in its starting place with its transition off, so it doesn't set off from where it ends
    const own = el.style.transition;
    el.style.transition = 'none';
    let stops;
    if (withStops) stops = [Math.round(H * N.medium), H - N.topInset];
    else {
      el.style.height = 'auto';
      el.style.maxHeight = H - N.topInset + 'px';
      el.style.setProperty('--pk-y', '0px');
      el.style.visibility = 'hidden';
      const h = Math.min(H - N.topInset, el.offsetHeight);
      el.style.visibility = '';
      el.style.maxHeight = '';
      stops = [h];
    }
    const full = H;
    let grown = false;
    const tall = () => (canGrow ? full : stops[stops.length - 1]);
    el.style.height = tall() + 'px';
    let cur = stops[0];
    const big = (h) => withStops && h >= H - N.topInset - 1;
    function setAt(h, how) {
      // how: 'snap' (spring), 'drag' (follows the finger), 'leave'
      el.classList.toggle('pk-dragging', how === 'drag');
      const m = big(h) || h >= full - 1 ? 0 : margin;
      el.style.setProperty('--pk-m', m + 'px');
      el.style.setProperty('--pk-y', (tall() - h + (m ? 0 : 0)).toFixed(1) + 'px');
      el.classList.toggle('pk-solid-now', big(h) || h >= full - 1);
    }
    const ctl = track({
      el,
      body,
      key: o.key,
      get stop() {
        return cur >= full - 1 ? 'full' : withStops && cur === stops[1] ? 'large' : withStops ? 'medium' : 'fit';
      },
      to(name) {
        const h = name === 'full' ? (canGrow ? full : stops[stops.length - 1]) : name === 'large' && withStops ? stops[1] : stops[0];
        cur = h;
        if (h >= full - 1) grown = true;
        setAt(h, 'snap');
      },
      grow() {
        if (!canGrow) return false;
        grown = true;
        cur = full;
        setAt(full, 'snap');
        emit(el, 'grow');
        return true;
      },
      close(why) {
        if (ctl.closed) return;
        ctl.closed = true;
        untrack(ctl);
        el.classList.add('pk-leaving');
        el.classList.remove('pk-dragging');
        if (motion.reduced()) el.style.opacity = '0';
        else el.style.setProperty('--pk-y', tall() + margin + 20 + 'px');
        dropDim(dim, dur('--dur-leave', el));
        after(() => el.remove(), motion.reduced() ? dur('--dur-reduced', el) : dur('--dur-leave', el));
        letGo();
        emit(el, 'close', { why: why || 'close' });
        if (o.onClose) o.onClose(why || 'close');
      },
    });
    el.querySelector('.pk-sheet-close').addEventListener('click', () => ctl.close('button'));
    // in: from below the screen to the first stop
    el.style.setProperty('--pk-m', margin + 'px');
    if (motion.reduced()) {
      el.style.opacity = '0';
      setAt(cur, 'snap');
      void el.offsetWidth;
      el.style.transition = 'opacity ' + dur('--dur-reduced', el) + 'ms';
      el.style.opacity = '1';
      after(() => (el.style.transition = own), dur('--dur-reduced', el));
    } else {
      el.style.setProperty('--pk-y', tall() + margin + 'px');
      void el.offsetWidth;
      el.style.transition = own;
      setAt(cur, 'snap');
    }
    // the content tells the sheet when it's scrolled to the top (so a pull down there moves the sheet)
    const atTop = () => body.classList.toggle('pk-at-top', body.scrollTop <= 0);
    body.addEventListener('scroll', atTop, { passive: true });
    atTop();
    // dragging: from the header always; from the content when it's at the top
    let d = null;
    el.addEventListener('pointerdown', (ev) => {
      if (ev.button > 0 || ctl.closed) return;
      if (ev.target.closest('button, a, input, textarea, select, [data-own-gesture], .pk-switch, .pk-slider, .pk-seg, .pk-swipe-front, .pk-grip')) return;
      const inBody = body.contains(ev.target);
      if (inBody && body.scrollTop > 0) return;
      d = { y: ev.clientY, id: ev.pointerId, base: cur, inBody, tr: tracker(), on: false, lastY: ev.clientY, gy: ev.clientY };
    });
    el.addEventListener('pointermove', (ev) => {
      if (!d || ev.pointerId !== d.id) return;
      const s = sc(), dy = (ev.clientY - d.y) / s;
      const step = (ev.clientY - d.lastY) / s;
      d.lastY = ev.clientY;
      const top = tall();
      // pulling up inside content that has more to show: scroll the content instead
      if (d.inBody && !d.on && cur >= stops[stops.length - 1] - 1 && (step < 0 || body.scrollTop > 0) && body.scrollHeight > body.clientHeight + 1) {
        body.scrollTop -= step;
        return;
      }
      if (!d.on) {
        if (Math.abs(dy) < 4) return;
        d.on = true;
        try {
          el.setPointerCapture(ev.pointerId);
        } catch (e) {}
      }
      let h = d.base - dy;
      if (h > top) h = top + (h - top) * 0.08;
      d.h = h;
      d.tr.add(-h);
      const lowest = stops[0];
      if (S.sheet.dragShrink && h < lowest && !motion.reduced()) {
        // (D14's alternative) shrink while dragged down: 1 − 0.64 × travel ÷ height, 1:1 to 0.48, then resisting to 0.33
        const t = (lowest - h) / el.offsetHeight;
        const k = N.shrink;
        const sAt = t <= k.linear ? 1 - k.k * t : k.floor + (1 - k.k * k.linear - k.floor) * Math.exp(-(t - k.linear) * 3);
        el.style.transformOrigin = '50% ' + (((d.gy - el.getBoundingClientRect().top) / s) | 0) + 'px';
        el.style.setProperty('--pk-shrink', sAt.toFixed(4));
      }
      setAt(h, 'drag');
    });
    function up(ev) {
      if (!d || ev.pointerId !== d.id) return;
      const was = d;
      d = null;
      if (!was.on || was.h == null) return;
      el.style.removeProperty('--pk-shrink');
      const v = was.tr.v(); // pt/s, positive = downward
      const h = was.h;
      const all = [0].concat(stops, grown && canGrow ? [full] : []);
      const i = Math.max(0, all.indexOf(was.base));
      let target;
      if (Math.abs(v) > N.flick) target = all[Math.max(0, Math.min(all.length - 1, i + (v > 0 ? -1 : 1)))];
      else {
        const dir = h < was.base ? -1 : 1, nx = all[Math.max(0, Math.min(all.length - 1, i + dir))];
        target = nx !== was.base && Math.abs(h - was.base) >= N.snapAt * Math.abs(nx - was.base) ? nx : was.base;
      }
      if (target === 0) ctl.close('drag');
      else {
        cur = target;
        setAt(target, 'snap');
        emit(el, 'stop', { stop: ctl.stop });
      }
    }
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
    sayName(el, o, 'Sheet');
    const letGo = holdFocus(el, o);
    emit(el, 'open', { key: o.key });
    return ctl;
  }

  /* (43) Parts.cover({ title, html | node, name, style, opener, onClose }) → { el, body, close() } */
  function cover(o) {
    o = o || {};
    const el = doc.createElement('div');
    el.className = 'pk-cover';
    named(el, o, 'Full-screen cover');
    el.setAttribute('role', 'dialog');
    el.innerHTML =
      '<div class="pk-bar-slot pk-right">' + closeBtn(o, 'pk-glass').replace('pk-sm ', '') + '</div><div class="pk-cover-body">' +
      (o.title ? '<h1 class="pk-large-title">' + esc(o.title) + '</h1>' : '') + content(o.html) + '</div>';
    const body = el.querySelector('.pk-cover-body');
    place(body, o.html);
    layer().append(el);
    void el.offsetWidth;
    el.classList.add('pk-on');
    const ctl = track({
      el,
      body,
      key: o.key,
      stop: 'full',
      grow: () => false,
      to() {},
      close(why) {
        if (ctl.closed) return;
        ctl.closed = true;
        untrack(ctl);
        el.classList.add('pk-leaving');
        el.classList.remove('pk-on');
        after(() => el.remove(), motion.reduced() ? dur('--dur-reduced', el) : dur('--dur-leave', el));
        letGo();
        emit(el, 'close', { why: why || 'close' });
        if (o.onClose) o.onClose(why || 'close');
      },
    });
    el.querySelector('.pk-sheet-close').addEventListener('click', () => ctl.close('button'));
    sayName(el, o, 'Sheet');
    const letGo = holdFocus(el, o);
    emit(el, 'open', { key: o.key });
    return ctl;
  }

  /* (16, 44) growing out of a button: place a panel next to its anchor and morph it out of the anchor */
  function morphFrom(anchor, panel, where) {
    layer().append(panel);
    const b = rel(anchor), pw = panel.offsetWidth, ph = panel.offsetHeight, W = screenW(), Hh = screenH();
    where = where || (b.x + b.w / 2 > (W * 2) / 3 ? 'right' : b.x + b.w / 2 < W / 3 ? 'left' : 'center');
    let x = where === 'right' ? b.x + b.w - pw : where === 'center' ? b.x + b.w / 2 - pw / 2 : b.x;
    x = Math.max(12, Math.min(W - pw - 12, x));
    let y = b.y + b.h + 8;
    if (y + ph > Hh - 24) y = Math.max(12, b.y - ph - 8);
    panel.style.left = x + 'px';
    panel.style.top = y + 'px';
    panel.style.setProperty('--pk-ox', (b.x + b.w / 2 - x).toFixed(1) + 'px');
    panel.style.setProperty('--pk-oy', (y > b.y ? 0 : ph) + 'px');
    panel.style.setProperty('--pk-s0x', Math.min(1, b.w / pw).toFixed(3));
    panel.style.setProperty('--pk-s0y', Math.min(1, b.h / ph).toFixed(3));
    void panel.offsetWidth;
    panel.classList.add('pk-on');
  }
  function unmorph(panel) {
    panel.classList.remove('pk-on');
    panel.classList.add('pk-leaving');
    after(() => panel.remove(), Math.max(motion.spring('menu-close', panel) * 0.6, dur('--dur-close', panel), motion.reduced() ? dur('--dur-reduced', panel) : 0));
  }

  /* menus: items are { label, icon (svg text), red, disabled, value, sub: [items] } or '-' for a gap */
  function menuRows(items, subsOn) {
    return items
      .map((it, i) => {
        if (it === '-') return '<div class="pk-menu-sep"></div>';
        if (it.sub && !subsOn)
          return '<div class="pk-menu-label">' + esc(it.label) + '</div>' + menuRows(it.sub, false) + (i < items.length - 1 && items[i + 1] !== '-' ? '<div class="pk-menu-sep"></div>' : '');
        return (
          '<button class="pk-menu-item' + (it.red ? ' pk-red' : '') + '" data-i="' + i + '"' + (it.disabled ? ' disabled' : '') + ' data-name="Menu row: ' + esc(it.label) + '"><span>' +
          esc(it.label) + '</span>' + (it.sub ? icon('chevR', 18) : it.icon || '') + '</button>'
        );
      })
      .join('');
  }
  function flatItems(items, subsOn) {
    // the item objects in the same order as their rows, for picking
    const out = [];
    items.forEach((it) => {
      if (it === '-') return;
      if (it.sub && !subsOn) out.push(...flatItems(it.sub, false));
      else out.push(it);
    });
    return out;
  }
  function buildMenu(items, o, subsOn) {
    const m = doc.createElement('div');
    m.className = 'pk-menu pk-morph';
    named(m, o, 'Menu');
    m.setAttribute('role', 'menu');
    m.innerHTML = menuRows(items, subsOn);
    // number the rows in order so a flattened submenu still picks the right item
    const list = flatItems(items, subsOn);
    $$('.pk-menu-item', m).forEach((b, i) => (b.dataset.i = i));
    m._items = list;
    return m;
  }
  /* Parts.menu(anchor, items, { key, name, style, place: 'left' | 'center' | 'right', onPick(item) }) → { el, close() }
     (16) a pull-down menu growing out of its button. (45, pinned) items with sub open a submenu where
     menu.submenus names the menu's key; elsewhere they're shown inline under a small label. */
  function menu(anchor, items, o) {
    o = o || {};
    const subsOn = allowed(S.menu.submenus, o.key);
    const m = buildMenu(items, o, subsOn);
    let sub = null;
    const dim = dimLayer('pk-clear-dim', () => ctl.close());
    morphFrom(anchor, m, o.place);
    const letGo = freeFocus();
    const ctl = track({
      el: m,
      close() {
        if (ctl.closed) return;
        ctl.closed = true;
        untrack(ctl);
        letGo();
        unmorph(m);
        if (sub) {
          const sb = sub;
          sb.classList.remove('pk-on');
          after(() => sb.remove(), dur('--dur-fade', sb));
        }
        dropDim(dim, 0);
        emit(anchor, 'close');
      },
    });
    function pick(it, row) {
      if (it.sub && subsOn) return openSub(it, row);
      ctl.close();
      emit(anchor, 'pick', { item: it, value: it.value != null ? it.value : it.label });
      if (o.onPick) o.onPick(it);
    }
    function openSub(it) {
      const sb = buildMenu([{ label: it.label, back: true }].concat(it.sub), { name: 'Submenu' }, false);
      sb.classList.remove('pk-morph');
      sb.classList.add('pk-submenu');
      sb.firstChild.innerHTML = icon('chevL', 18) + '<span style="font-weight:600">' + esc(it.label) + '</span>';
      layer().append(sb);
      const r = rel(m);
      sb.style.left = r.x + 10 + 'px';
      sb.style.top = r.y + 26 + 'px';
      m.classList.add('pk-recede');
      void sb.offsetWidth;
      sb.classList.add('pk-on');
      sub = sb;
      sb.addEventListener('click', (ev) => {
        const b = ev.target.closest('.pk-menu-item');
        if (!b) return;
        const x = sb._items[+b.dataset.i];
        if (x.back) {
          m.classList.remove('pk-recede');
          sb.classList.remove('pk-on');
          after(() => sb.remove(), dur('--dur-recede', sb));
          sub = null;
          return;
        }
        pick(Object.assign({ parent: it.label }, x));
      });
      emit(anchor, 'submenu', { item: it });
    }
    m.addEventListener('click', (ev) => {
      const b = ev.target.closest('.pk-menu-item');
      if (b && !b.disabled) pick(m._items[+b.dataset.i], b);
    });
    emit(anchor, 'open');
    return ctl;
  }

  /* (44) Parts.popover(anchor, html | node, { name, style }) → { el, close() }: grows out of its button; tap outside closes */
  function popover(anchor, html, o) {
    o = o || {};
    const p = doc.createElement('div');
    p.className = 'pk-popover pk-morph';
    named(p, o, 'Popover');
    p.innerHTML = content(html);
    place(p, html);
    const dim = dimLayer('pk-clear-dim', () => ctl.close());
    morphFrom(anchor, p, o.place || 'center');
    const letGo = freeFocus();
    const ctl = track({
      el: p,
      close() {
        if (ctl.closed) return;
        ctl.closed = true;
        untrack(ctl);
        letGo();
        unmorph(p);
        dropDim(dim, 0);
      },
    });
    return ctl;
  }

  /* (46) long-press: hold a .pk-hold. It lifts from timing.lift (200 ms) and at timing.hold (700 ms) sends pk:hold;
     call ev.detail.open(items, { onPick, name }) in your listener to show its menu. Moving more than 10 pt or letting
     go early cancels; right-click opens it at once. */
  let hold = null;
  function contextMenu(row, items, o) {
    o = o || {};
    row.classList.remove('pk-lifting');
    const b = rel(row);
    const clone = row.cloneNode(true);
    clone.removeAttribute('id');
    $$('[id]', clone).forEach((x) => x.removeAttribute('id'));
    clone.classList.remove('pk-hold', 'pk-lifting', 'pk-pressed');
    clone.classList.add('pk-lift-clone');
    clone.dataset.name = 'Lifted row';
    clone.style.cssText += ';left:' + b.x + 'px;top:' + b.y + 'px;width:' + b.w + 'px;height:' + b.h + 'px;background:' + (getComputedStyle(row).backgroundColor === 'rgba(0, 0, 0, 0)' ? 'var(--surface)' : getComputedStyle(row).backgroundColor);
    const dim = dimLayer('pk-soft', () => ctl.close());
    layer().append(clone);
    const m = buildMenu(items, o, allowed(S.menu.submenus, o.key));
    layer().append(m);
    const W = screenW(), mh = m.offsetHeight, mw = m.offsetWidth;
    let y = b.y + b.h * N.liftScale + 8;
    if (y + mh > screenH() - 24) y = Math.max(12, b.y - mh - 8);
    const x = Math.max(12, Math.min(W - mw - 12, b.x + 8));
    m.style.left = x + 'px';
    m.style.top = y + 'px';
    m.style.setProperty('--pk-ox', '30px');
    m.style.setProperty('--pk-oy', (y > b.y ? 0 : mh) + 'px');
    m.style.setProperty('--pk-s0x', '0.3');
    m.style.setProperty('--pk-s0y', '0.3');
    void m.offsetWidth;
    m.classList.add('pk-on');
    const letGo = freeFocus();
    const ctl = track({
      el: m,
      close() {
        if (ctl.closed) return;
        ctl.closed = true;
        untrack(ctl);
        letGo();
        unmorph(m);
        clone.style.opacity = '0';
        after(() => clone.remove(), dur('--dur-close', m));
        dropDim(dim, dur('--dur-close', m));
        emit(row, 'close');
      },
    });
    m.addEventListener('click', (ev) => {
      const bt = ev.target.closest('.pk-menu-item');
      if (!bt || bt.disabled) return;
      const it = m._items[+bt.dataset.i];
      ctl.close();
      emit(row, 'pick', { item: it, value: it.value != null ? it.value : it.label });
      if (o.onPick) o.onPick(it);
    });
    return ctl;
  }
  function fireHold(row, instant) {
    let opened = null;
    const ev = emit(row, 'hold', {
      instant: !!instant,
      open: (items, o) => (opened = contextMenu(row, items, o)),
    });
    if (!opened) row.classList.remove('pk-lifting');
    return ev;
  }
  const cancelHold = () => {
    if (!hold) return;
    clearTimeout(hold.t1);
    clearTimeout(hold.t2);
    hold.row.classList.remove('pk-lifting');
    hold = null;
  };
  doc.addEventListener('pointerdown', (ev) => {
    if (ev.button > 0) return;
    const row = ev.target.closest && ev.target.closest('.pk-hold');
    if (!row || ownedBy(ev.target, row)) return;
    cancelHold();
    const h = { row, x: ev.clientX, y: ev.clientY, id: ev.pointerId };
    h.t1 = later(() => {
      if (hold === h && !motion.reduced()) row.classList.add('pk-lifting');
    }, S.timing.lift);
    h.t2 = later(() => {
      if (hold !== h) return;
      hold = null;
      fireHold(row, false);
      row._pkHeld = performance.now();
    }, S.timing.hold);
    hold = h;
  });
  doc.addEventListener('pointermove', (ev) => {
    if (!hold || ev.pointerId !== hold.id) return;
    const s = scaleOf(hold.row);
    if (Math.hypot((ev.clientX - hold.x) / s, (ev.clientY - hold.y) / s) > N.holdMove) cancelHold();
  });
  doc.addEventListener('pointerup', cancelHold);
  doc.addEventListener('pointercancel', cancelHold);
  doc.addEventListener('contextmenu', (ev) => {
    const row = ev.target.closest && ev.target.closest('.pk-hold');
    if (!row) return;
    ev.preventDefault();
    cancelHold();
    fireHold(row, true);
  });
  // a tap that ends a hold isn't a click
  doc.addEventListener('click', (ev) => {
    const row = ev.target.closest && ev.target.closest('.pk-hold');
    if (row && row._pkHeld && performance.now() - row._pkHeld < 600) {
      ev.stopPropagation();
      ev.preventDefault();
    }
  }, true);

  /* (47) Parts.choices({ title, actions: [{ label, red, value }], cancel, key, name, style, opener }) → Promise of the picked action's
     value (its label if no value), or null for Cancel. An action sheet (choices 'actionSheet', D07) or a sheet. */
  function choices(o) {
    o = o || {};
    const acts = o.actions || [];
    return new Promise((resolve) => {
      const done = (v) => resolve(v);
      if (S.choices === 'sheet') {
        let picked = null;
        const sh = sheet({
          key: o.key,
          name: o.name || 'Choices',
          style: o.style,
          title: o.title || '',
          html: '<div class="pk-list">' + acts.map((a, i) => '<button class="pk-row pk-tap" data-i="' + i + '" style="' + (a.red ? 'color:var(--danger)' : 'color:var(--accent)') + '"><span class="pk-row-text">' + esc(a.label) + '</span></button>').join('') + '</div>',
          opener: o.opener,
          onClose: () => done(picked),
        });
        sh.body.addEventListener('click', (ev) => {
          const b = ev.target.closest('[data-i]');
          if (!b) return;
          const a = acts[+b.dataset.i];
          picked = a.value != null ? a.value : a.label;
          sh.close('pick');
        });
        return;
      }
      const el = doc.createElement('div');
      el.className = 'pk-actions';
      named(el, o, 'Action sheet');
      el.setAttribute('role', 'dialog');
      el.innerHTML =
        '<div class="pk-actions-group pk-glass pk-strong">' + (o.title ? '<div class="pk-actions-title">' + esc(o.title) + '</div>' : '') +
        acts.map((a, i) => '<button class="pk-action' + (a.red ? ' pk-red' : '') + '" data-i="' + i + '" data-name="Action: ' + esc(a.label) + '">' + esc(a.label) + '</button>').join('') +
        '</div><div class="pk-actions-group pk-glass pk-strong"><button class="pk-action pk-cancel" data-i="-1" data-name="Cancel">' + esc(o.cancel || 'Cancel') + '</button></div>';
      const dim = dimLayer('pk-soft', () => ctl.close(null));
      layer().append(el);
      void el.offsetWidth;
      el.classList.add('pk-on');
      const ctl = track({
        el,
        close(v) {
          if (ctl.closed) return;
          ctl.closed = true;
          untrack(ctl);
          letGo();
          el.classList.add('pk-leaving');
          el.classList.remove('pk-on');
          dropDim(dim, dur('--dur-rise', el));
          after(() => el.remove(), motion.reduced() ? dur('--dur-reduced', el) : dur('--dur-rise', el));
          done(v === undefined ? null : v);
        },
      });
      sayName(el, o, 'Actions');
      const letGo = holdFocus(el, o);
      el.addEventListener('click', (ev) => {
        const b = ev.target.closest('.pk-action');
        if (!b) return;
        const i = +b.dataset.i;
        ctl.close(i < 0 ? null : acts[i].value != null ? acts[i].value : acts[i].label);
      });
    });
  }

  /* (48) Parts.confirm({ title, message, action: 'Delete', red: true, cancel: 'Cancel', name, style, opener }) → Promise<boolean>.
     With actions (1.3): Parts.confirm({ title, message, actions: [{ label, red, value }], cancel }) → Promise of the chosen
     action's value (its label if it has none), or null for Cancel. Three or more buttons stack, Cancel last.
     An alert (confirm 'alert', D08: the app's own, never window.confirm) or a sheet. */
  function confirmBox(o) {
    o = o || {};
    const many = Array.isArray(o.actions) && o.actions.length > 0;
    const acts = many
      ? o.actions.map((a) => ({
          label: String((a && a.label) || 'OK'),
          red: !!(a && a.red),
          value: a && a.value !== undefined ? a.value : String((a && a.label) || 'OK'),
        }))
      : [{ label: o.action || 'OK', red: o.red !== false, value: true }];
    const none = many ? null : false;
    const result = (i) => (typeof i === 'number' && i >= 0 && i < acts.length ? acts[i].value : none);
    const key = (i) => (many ? String(i) : 'yes');
    const btn = (a, i) =>
      '<button class="pk-alert-btn ' + (a.red ? 'pk-red' : 'pk-blue') + '" data-a="' + key(i) + '" data-name="Action: ' + esc(a.label) + '">' + esc(a.label) + '</button>';
    const cancelBtn = '<button class="pk-alert-btn" data-a="no" data-name="Cancel">' + esc(o.cancel || 'Cancel') + '</button>';
    const index = (b) => (b.dataset.a === 'no' ? -1 : b.dataset.a === 'yes' ? 0 : +b.dataset.a);
    return new Promise((resolve) => {
      if (S.confirm === 'sheet') {
        let picked = -1;
        const sh = sheet({
          key: o.key,
          name: o.name || 'Confirmation',
          style: o.style,
          title: o.title || '',
          html:
            (o.message ? '<p class="pk-alert-text" style="text-align:center">' + esc(o.message) + '</p>' : '') +
            '<div style="display:flex;flex-direction:column;gap:10px">' + acts.map(btn).join('') + cancelBtn + '</div>',
          opener: o.opener,
          onClose: () => resolve(result(picked)),
        });
        describe(sh.el, sh.body.querySelector('.pk-alert-text'));
        sh.body.addEventListener('click', (ev) => {
          const b = ev.target.closest('[data-a]');
          if (!b) return;
          picked = index(b);
          sh.close(picked < 0 ? 'no' : 'yes');
        });
        return;
      }
      const g = doc.createElement('div');
      g.className = 'pk-alert pk-glass pk-strong';
      named(g, o, 'Alert');
      g.setAttribute('role', 'alertdialog');
      const stack = acts.length + 1 >= 3;
      g.innerHTML =
        '<p class="pk-alert-title">' + esc(o.title || '') + '</p>' + (o.message ? '<p class="pk-alert-text">' + esc(o.message) + '</p>' : '') +
        (stack
          ? '<div class="pk-alert-btns pk-stack">' + acts.map(btn).join('') + cancelBtn + '</div>'
          : '<div class="pk-alert-btns">' + cancelBtn + btn(acts[0], 0) + '</div>');
      const dim = dimLayer('pk-soft');
      layer().append(g);
      void g.offsetWidth;
      g.classList.add('pk-on');
      const ctl = track({
        el: g,
        close(i) {
          if (ctl.closed) return;
          ctl.closed = true;
          untrack(ctl);
          letGo();
          g.classList.add('pk-leaving');
          g.classList.remove('pk-on');
          dropDim(dim, dur('--dur-leave', g));
          after(() => g.remove(), motion.reduced() ? dur('--dur-reduced', g) : dur('--dur-leave', g));
          resolve(result(i));
        },
      });
      sayName(g, o, 'Alert');
      describe(g, g.querySelector('.pk-alert-text'));
      const letGo = holdFocus(g, o);
      g.addEventListener('click', (ev) => {
        const b = ev.target.closest('[data-a]');
        if (b) ctl.close(index(b));
      });
    });
  }

  /* (49) Parts.toast(text, { undo: fn, undoLabel, ms, name, style }) → { el, close() }: one at a time; a new one replaces it */
  let toastNow = null;
  function toast(text, o) {
    o = o || {};
    if (toastNow) toastNow.close();
    const t = doc.createElement('div');
    t.className = 'pk-toast pk-glass';
    named(t, o, 'Toast');
    t.setAttribute('role', 'status');
    t.innerHTML = '<span>' + esc(text) + '</span>' + (o.undo ? '<button class="pk-toast-undo" data-name="Undo">' + esc(o.undoLabel || 'Undo') + '</button>' : '');
    layer().append(t);
    void t.offsetWidth;
    t.classList.add('pk-on');
    const ctl = {
      el: t,
      close() {
        if (ctl.closed) return;
        ctl.closed = true;
        clearTimeout(ctl.timer);
        if (toastNow === ctl) toastNow = null;
        t.classList.add('pk-leaving');
        t.classList.remove('pk-on');
        after(() => t.remove(), motion.reduced() ? dur('--dur-reduced', t) : dur('--dur-toast-out', t));
      },
    };
    ctl.timer = later(ctl.close, o.ms || S.timing.toast);
    const u = t.querySelector('.pk-toast-undo');
    if (u)
      u.addEventListener('click', () => {
        ctl.close();
        o.undo();
      });
    toastNow = ctl;
    return ctl;
  }

  /* ==PARTS== (each group below adds its part) */

  /* ============================================================================================================
     THE PUBLIC CALLS
     ============================================================================================================ */
  const Parts = {
    version: VERSION,
    settings,
    get current() {
      return clone(Object.assign({}, S, { root: null }));
    },
    problems,
    check: () => problems.slice(),
    allowed: (group, key) => {
      const g = { submenus: S.menu.submenus, appear: S.glass.appear, glint: S.press.glint, withStops: S.sheet.withStops, growsToFull: S.sheet.growsToFull, fullScreen: S.sheet.fullScreen }[group];
      return allowed(g, key);
    },
    motion,
    N,
    SCHEMA,
    DEFAULTS: clone(DEFAULTS),
    own: () => S.own,
    layer,
    rel,
    refresh: refreshAll,
    differences,
    keyboard,
    focus: {
      hold: holdFocus,
      get tapped() {
        return tapped;
      },
    },
    sheet,
    cover,
    menu,
    popover,
    contextMenu,
    choices,
    confirm: confirmBox,
    toast,
    closeAll: () => open.slice().reverse().forEach((o) => o.close()),
    get open() {
      return open.length;
    },
    html: {
      // the 8-spoke iOS spinner
      spinner: () => {
        let l = '';
        for (let i = 0; i < 8; i++)
          l += '<line x1="12" y1="3" x2="12" y2="7.5" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" opacity="' + (0.25 + i * 0.1).toFixed(2) + '" transform="rotate(' + i * 45 + ' 12 12)"/>';
        return '<svg class="pk-spinner" viewBox="0 0 24 24" data-name="Spinner" aria-label="Loading">' + l + '</svg>';
      },
    },
    setSwitch: (sw, on) => setSwitch(sw, !!on, true),
    setSlider: (sl, v) => setSlider(sl, v, false),
    setStepper: (st, v) => setStepper(st, v, true),
    select: (barEl, i) => selectBar(barEl, i, true),
    lens,
    bubble: bubbleAPI,
    push,
    pop,
    bar,
    appear: (el, o) => (allowed(S.glass.appear, o && o.key) ? appearAs(el, (o && o.from) || 1.15) : Promise.resolve()),
    leave: (el, o) => (allowed(S.glass.appear, o && o.key) ? leaveAs(el) : (el.remove(), Promise.resolve())),
  };
  Object.assign(Parts, window.__pkParts || {});
  window.Parts = Parts;
  apply();
})();
