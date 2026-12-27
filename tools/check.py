"""The parts kit's own check. Run it before every release.

Usage: python tools/check.py [shots-folder]        (needs Python and Playwright: pip install playwright)

1. Static: the value rule (tools/values.py), the two dark blocks identical, no personal data or app names in what an
   app loads or in the demo, the pinned prototype kit unchanged, the release checksums right.
2. Settings: unknown or wrong settings are refused; the Vocal Sessions sample loads with none; an app's MOTION is
   followed and its springs match the kit's.
3. The demo page (bundled, as published) at 402 × 874 and 820 × 1180, in light and dark, with Reduce transparency,
   Reduce Motion and motion off: screenshots, and no errors, sideways scroll, "NaN", "undefined" or "null".
   2b. Differences (1.1): a spring override changes only its spring, in the CSS and the code; one element's timing or
   spring changes only that element; Parts.differences() lists exactly what changed; nothing moves under Reduce
   Motion or at speed 0; bad overrides are refused and left as they were; opening a sheet and a menu stays quick.
   Keyboard (1.2): with a faked smaller visible area, an open search field rides --pk-kb-gap above the keyboard and
   drops back when it grows (in 4, keyboard_lift).
   Alert actions (1.3): more than one action stacks with Cancel last, gives back the chosen value or null, works as a
   sheet, and calls without actions behave as 1.2.0 (in 4, alert_actions).
   The Liquid Glass bubble (1.4): up only while touched, one draw a frame under 2 ms (with a busy page too), half an
   icon under it half accent, landing and tap travel with the pick following, the jiggle following the drag speed with
   the width mirroring the height, and each fallback (folded, searching, Reduce Motion, Reduce transparency, no WebGL,
   tabBar.bubble off), in light and dark at 402 × 874 and 820 × 1180 (in 4, bubble_*, and bubble_looks).
   Lag and kit fixes (1.5): the picture made once and warmed up when idle, not rebuilt going to and from any tab; a
   cancelled drag goes back and a quick flick lands under the finger; a lost and restored WebGL context; the bubble
   ending with its bar, Search, a resize and a hidden page; Escape closing one overlay; a fading dim letting taps through
   (in 4, bubble_picture_once, bubble_cancel_and_flick, bubble_context_lost, bubble_ends_with_its_bar, escape_and_dim).
   Focus and the rise (1.6): every overlay takes focus, keeps 14 Tabs each way and gives focus back; openers redrawn,
   never focused or chosen by the app; overlays over overlays, and menus over a sheet; Parts.focus.hold; a fitted sheet
   rising over time, and only fading under Reduce Motion (in 4, focus_* and sheet_rise).
4. Every behaviour, and every setting both ways (BEHAVIOURS below).
Prints each problem and exits 1 if there are any.
"""
import hashlib
import http.server
import functools
import json
import pathlib
import re
import subprocess
import sys
import threading

KIT = pathlib.Path(__file__).resolve().parent.parent
sys.path.insert(0, str(KIT / "tools"))
import values  # noqa: E402

from playwright.sync_api import sync_playwright  # noqa: E402

BAD = re.compile(r"\bNaN\b|\bundefined\b|\bnull\b")
# nothing personal and no app's names, colours or screens in the kit or its demo
PRIVATE = re.compile(r"vocal|suki|ivanc|ivan\b|imperialfox|sgNew|sgKey|VS-\d|North Designer|@[a-z0-9-]+\.(com|co\.uk)|coral", re.I)
RUNTIME = ["parts-kit.css", "parts-kit.js"]
problems = []


def fail(msg):
    problems.append(msg)
    print("  ✗ " + msg)


def ok(cond, msg):
    if not cond:
        fail(msg)
    return cond


# ------------------------------------------------------------------------------------------------ 1. static
def static():
    print("Static")
    css = (KIT / "parts-kit.css").read_text(encoding="utf-8")
    bad, named = values.strays(css)
    ok(values.guard(), "the value rule's guard catches raw values")
    for b in bad:
        fail(f"value rule · line {b[4]}: raw {b[0]} {b[3]} in {b[1]} {{ {b[2]} }}")
    print(f"  named uses: corners {named['corner']}, presses {named['press']}, easings {named['ease']}, durations {named['duration']}")
    m1 = re.search(r":where\(:root:not\(\.pk-light\)\) \{(.*?)\n  \}", css, re.S)
    m2 = re.search(r":where\(\.pk-dark\) \{(.*?)\n\}", css, re.S)
    norm = lambda s: [l.strip() for l in s.strip().splitlines() if l.strip()]
    ok(m1 and m2 and norm(m1.group(1)) == norm(m2.group(1)), "the dark block and .pk-dark are identical")
    light = re.search(r":where\(:root, \.pk-light\) \{(.*?)\n\}", css, re.S)
    names = lambda s: set(re.findall(r"(--[a-z0-9-]+):", s))
    ok(light and m1 and names(m1.group(1)) <= names(light.group(1)), "every dark value also has a light default")
    for f in RUNTIME + ["demo/index.html"]:
        text = (KIT / f).read_text(encoding="utf-8")
        for m in PRIVATE.finditer(text):
            fail(f"{f}: '{m.group(0)}' (no personal data or app names in the kit)")
    ver = (KIT / "demo/vendor/prototype-kit/VERSION.md").read_text(encoding="utf-8")
    for f in ["kit.css", "kit.js"]:
        h = hashlib.sha256((KIT / "demo/vendor/prototype-kit" / f).read_bytes()).hexdigest()
        ok(h in ver, f"the pinned prototype kit's {f} is unchanged")
    sums = KIT / "SHA256SUMS.txt"
    if sums.exists():
        for line in sums.read_text().splitlines():
            h, name = line.split()
            ok(hashlib.sha256((KIT / name).read_bytes()).hexdigest() == h, f"SHA256SUMS.txt matches {name}")
    jsv = re.search(r"const VERSION = '([\d.]+)'", (KIT / "parts-kit.js").read_text())
    cssv = re.search(r"Parts kit ([\d.]+)", css)
    ok(jsv and cssv and jsv.group(1) == cssv.group(1), "parts-kit.css and parts-kit.js carry the same version")


def serve(folder):
    class Quiet(http.server.SimpleHTTPRequestHandler):
        def log_message(self, *a):
            pass
    srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Quiet, directory=str(folder)))
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv


# ------------------------------------------------------------------------------------------------ 2. settings
def settings_checks(browser, base):
    print("Settings")
    page = browser.new_page()
    errs = []
    page.on("pageerror", lambda e: errs.append(str(e)))
    page.goto(base + "tools/plain.html")
    page.wait_for_function("window.Parts")
    sample = (KIT / "samples/vocal-sessions.settings.js").read_text(encoding="utf-8")
    page.evaluate("window.MOTION = undefined")
    got = page.evaluate("(src) => { const before = Parts.problems.length; new Function(src)(); return Parts.problems.slice(before); }", sample)
    ok(got == [], f"the Vocal Sessions sample loads with no unknown settings ({got})")
    r = page.evaluate("""() => {
      const a = Parts.settings({ tabBar: { foldd: true } }), b = Parts.settings({ choices: 'popup' }), c = Parts.settings({ sheet: { withStops: 'x' } }),
            d = Parts.settings({ timing: { hold: '700' } }), e = Parts.settings({ wat: 1 });
      return { a, b, c, d, e, fold: Parts.current.tabBar.fold, choices: Parts.current.choices };
    }""")
    ok(r["a"] == ["Unknown setting: tabBar.foldd"], f"a typo in a setting is refused ({r['a']})")
    ok(len(r["b"]) == 1 and len(r["c"]) == 1 and len(r["d"]) == 1 and r["e"] == ["Unknown setting: wat"], "wrong values are refused")
    ok(r["choices"] == "actionSheet", "a refused value leaves the setting as it was")
    # every setting in the README exists, and every setting is in the README
    readme = (KIT / "README.md").read_text(encoding="utf-8") if (KIT / "README.md").exists() else ""
    schema = page.evaluate("""() => { const out = []; const walk = (o, p) => Object.keys(o).forEach(k => { const v = o[k];
      if (v && typeof v === 'object' && !Array.isArray(v)) walk(v, p + k + '.'); else out.push(p + k); }); walk(Parts.SCHEMA, ''); return out; }""")
    for s in schema:
        ok(f"`{s}`" in readme, f"README describes the setting {s}")
    # an app's own MOTION: followed, and the shared springs match
    r = page.evaluate("""() => {
      const springs = { gentle: { z: 0.82, f: 1.9 }, nav: { z: 0.86, f: 2.2 }, ripple: { z: 0.6, f: 2.4 }, press: { z: 0.75, f: 4 }, release: { z: 0.55, f: 3.6 } };
      let speed = 1, red = false;
      window.MOTION = { SPRINGS: springs, speed: () => speed, reduced: () => red, on: () => speed > 0 && !red,
        publish() { document.documentElement.style.setProperty('--dur-gentle', '999ms'); }, setSpeed(n) { speed = n; this.publish(); } };
      Parts.settings({ motion: 'app' }); MOTION.setSpeed(1);
      const st = document.documentElement.style;
      const a = { diff: Parts.motion.compare(), gentle: st.getPropertyValue('--dur-gentle'), snap: st.getPropertyValue('--dur-snap'), speed: st.getPropertyValue('--pk-speed') };
      MOTION.setSpeed(4);
      a.speed4 = st.getPropertyValue('--pk-speed'); a.snap4 = st.getPropertyValue('--dur-snap');
      a.bad = Parts.motion.compare({ gentle: { z: 0.8, f: 1.9 } });
      Parts.settings({ motion: 'kit' }); window.MOTION = undefined; Parts.motion.setSpeed(1);
      return a;
    }""")
    ok(r["diff"] == [], f"the kit's springs match the app's MOTION ({r['diff']})")
    ok(r["gentle"] == "999ms", "with motion: 'app' the app's own springs are left to the app")
    ok(r["speed"] == "1" and r["speed4"] == "4" and int(r["snap4"][:-2]) > int(r["snap"][:-2]) * 3, f"the kit follows the app's speed ({r})")
    ok(r["bad"] == ["gentle"], "a spring that differs from the app's is found")
    ok(not errs, f"no errors on the plain page ({errs[:1]})")
    page.close()


# ------------------------------------------------------------------------------------------------ 2b. differences
def differences_checks(browser, base):
    print("Differences")
    page = browser.new_page()
    errs = []
    page.on("pageerror", lambda e: errs.append(str(e)))
    page.goto(base + "tools/plain.html")
    page.wait_for_function("window.Parts")
    keys = "() => Parts.differences().map(d => d.key)"
    ok(page.evaluate(keys) == [], f"differences: none on a page that changes nothing ({page.evaluate(keys)})")
    # an app-wide spring: only that spring changes, in the CSS and in the code; null puts it back
    r = page.evaluate("""() => {
      const st = document.documentElement.style, names = Object.keys(Parts.motion.SPRINGS);
      const read = () => Object.fromEntries(names.map(k => [k, [st.getPropertyValue('--ease-' + k), st.getPropertyValue('--dur-' + k), Parts.motion.spring(k)]]));
      const a = read(); const p = Parts.settings({ springs: { press: { z: 0.9, f: 2 } } }); const b = read();
      const changed = names.filter(k => JSON.stringify(a[k]) !== JSON.stringify(b[k]));
      const want = Parts.motion.curve(0.9, 2).ms;
      const out = { p, changed, css: parseInt(b.press[1]), code: b.press[2], want, kit: a.press[2] };
      Parts.settings({ springs: { press: null } }); out.back = JSON.stringify(read()) === JSON.stringify(a); out.left = Parts.current.springs;
      return out; }""")
    ok(r["p"] == [] and r["changed"] == ["press"], f"a spring override changes only its own spring ({r['changed']})")
    ok(r["css"] == r["want"] and r["code"] == r["want"] and r["want"] != r["kit"], f"the override reaches the CSS and the code alike ({r})")
    ok(r["back"] and r["left"] == {}, "null gives a spring back to the kit")
    # bad overrides are refused and leave the setting as it was
    r = page.evaluate("""() => { Parts.settings({ springs: { snap: { z: 0.7, f: 3 } } });
      const tries = [{ presss: { z: 0.8, f: 3 } }, { press: { z: 1.5, f: 3 } }, { press: { z: 0.8 } }, { press: { z: 0.8, f: 3, x: 1 } }, { press: { z: '0.8', f: 3 } }, { press: { z: 0.8, f: 0 } }, 'soft', [1]];
      const got = tries.map(t => Parts.settings({ springs: t }).length);
      const left = Parts.current.springs, dur = getComputedStyle(document.documentElement).getPropertyValue('--dur-press');
      Parts.settings({ springs: { snap: null } }); return { got, left, dur, kit: Parts.motion.curve(0.75, 4).ms }; }""")
    ok(r["got"] == [1] * 8, f"every bad spring override is refused ({r['got']})")
    ok(r["left"] == {"snap": {"z": 0.7, "f": 3}} and int(r["dur"][:-2]) == r["kit"], f"a refused override leaves the springs as they were ({r})")
    # one element: its own timing and its own spring; its neighbours keep theirs
    r = page.evaluate("""async () => {
      const box = document.createElement('div'), a = document.createElement('div'), b = document.createElement('div'), kid = document.createElement('span');
      a.dataset.name = 'Own'; a.style.cssText = '--dur-rise: 600ms; --spring-sheet: gentle'; b.dataset.name = 'Neighbour'; a.append(kid); box.append(a, b); document.body.append(box);
      await new Promise(r => setTimeout(r, 0));
      const v = (el, n) => getComputedStyle(el).getPropertyValue(n).trim();
      const out = { rise: [v(a, '--dur-rise'), v(kid, '--dur-rise'), v(b, '--dur-rise')], sheet: [v(a, '--dur-sheet'), v(b, '--dur-sheet'), v(a, '--dur-gentle')],
        code: [Parts.motion.spring('sheet', a), Parts.motion.spring('sheet', b), Parts.motion.spring('gentle')],
        diff: Parts.differences().map(d => d.key) };
      a.style.removeProperty('--spring-sheet'); await new Promise(r => setTimeout(r, 0));
      out.off = [v(a, '--dur-sheet') === v(b, '--dur-sheet'), Parts.differences().map(d => d.key)];
      box.remove(); return out; }""")
    ok(r["rise"] == ["600ms", "600ms", "350ms"], f"an element's own timing changes only it and what's inside it ({r['rise']})")
    ok(r["sheet"][0] == r["sheet"][2] and r["sheet"][0] != r["sheet"][1], f"an element's own spring reaches its CSS, not its neighbour's ({r['sheet']})")
    ok(r["code"][0] == r["code"][2] and r["code"][1] != r["code"][0], f"the code follows an element's own spring ({r['code']})")
    ok(r["diff"] == ["element Own › --dur-rise", "element Own › spring sheet"], f"differences: one element, exactly ({r['diff']})")
    ok(r["off"][0] and r["off"][1] == ["element Own › --dur-rise"], f"taking --spring-… away gives the element the kit's spring again ({r['off']})")
    # the whole list at once, then nothing again
    r = page.evaluate("""async () => {
      const css = document.createElement('style'); css.textContent = ':root { --dur-close: 250ms; --ease-decel: ease-out }'; document.head.append(css);
      Parts.settings({ springs: { release: { z: 0.6, f: 3.2 } }, segmented: { style: 'squish' }, timing: { hold: 500 } });
      const el = document.createElement('div'); el.id = 'solo'; el.style.cssText = '--dur-fade: 0.4s'; document.body.append(el);
      const all = Parts.differences(); const keys = all.map(d => d.key), texts = all.map(d => d.text);
      css.remove(); el.remove(); Parts.settings({ springs: { release: null }, segmented: { style: 'gallery' }, timing: { hold: 700 } });
      return { keys, texts, after: Parts.differences().map(d => d.key) }; }""")
    want = ["setting segmented.style", "setting timing.hold", "spring release", "timing --ease-decel", "timing --dur-close", "element #solo › --dur-fade"]
    ok(sorted(r["keys"]) == sorted(want), f"differences: the app-wide list is exact ({r['keys']})")
    ok(r["after"] == [], f"differences: back to none once they're gone ({r['after']})")
    ok(not any(BAD.search(t) for t in r["texts"]), f"differences read cleanly ({r['texts'][:2]})")
    # Reduce Motion and speed 0 win over every override
    r = page.evaluate("""async () => {
      Parts.settings({ springs: { press: { z: 0.9, f: 2 } } });
      const el = document.createElement('div'); el.style.cssText = '--spring-nav: ripple'; document.body.append(el); await new Promise(r => setTimeout(r, 0));
      const st = document.documentElement.style, read = () => [st.getPropertyValue('--dur-press'), Parts.motion.spring('press'), getComputedStyle(el).getPropertyValue('--dur-nav').trim(), Parts.motion.spring('nav', el)];
      Parts.motion.setSpeed(0); const off = read(); Parts.motion.setSpeed(1);
      Parts.motion.setReduced(true); const red = read(); Parts.motion.setReduced(null);
      el.remove(); Parts.settings({ springs: { press: null } }); return { off, red }; }""")
    ok(r["off"] == ["0ms", 0, "0ms", 0] and r["red"] == ["0ms", 0, "0ms", 0], f"Reduce Motion and speed 0: overridden springs don't move ({r})")
    # (1.4) the bubble's named values: app-wide and for one tab bar; tabBar.bubble: false is short for { on: false }
    r = page.evaluate("""async () => {
      const css = document.createElement('style'); css.textContent = ':root { --pk-bubble-width: 30px; --pk-bubble-jiggle-time: 0.4s }'; document.head.append(css);
      const bar = document.createElement('nav'); bar.className = 'pk-tabbar'; bar.dataset.name = 'Own bar'; bar.style.cssText = '--pk-bubble-frost: 0.3'; document.body.append(bar);
      const p = Parts.settings({ tabBar: { bubble: false } }); const on = Parts.current.tabBar.bubble.on;
      const keys = Parts.differences().map(d => d.key);
      css.remove(); bar.remove(); Parts.settings({ tabBar: { bubble: true } });
      const bad = [Parts.settings({ tabBar: { bubble: { anchor: 'middle' } } }).length, Parts.settings({ tabBar: { bubble: 'yes' } }).length, Parts.settings({ tabBar: { bubble: { wobble: 1 } } }).length];
      const vals = Parts.bubble.values().map(v => [v.name, v.kit, parseFloat(getComputedStyle(document.documentElement).getPropertyValue(v.name))]).filter(v => Math.abs(v[1] - (v[2] * (/s$/.test(getComputedStyle(document.documentElement).getPropertyValue(v.name).trim()) && !/ms$/.test(getComputedStyle(document.documentElement).getPropertyValue(v.name).trim()) ? 1000 : 1))) > 1e-9);
      return { p, on, keys, after: Parts.differences().map(d => d.key), bad, vals, cur: Parts.current.tabBar.bubble }; }""")
    ok(r["p"] == [] and r["on"] is False, f"tabBar.bubble: false turns the bubble off ({r['p']})")
    ok(sorted(r["keys"]) == sorted(["setting tabBar.bubble.on", "value --pk-bubble-width", "element Own bar › --pk-bubble-frost"]),
       f"differences: the bubble's values, app-wide and for one bar, and its setting ({r['keys']})")
    ok(r["after"] == [] and r["cur"] == {"on": True, "anchor": "follow", "invert": True, "icons": "row", "mirror": True}, f"the bubble's settings and values go back to the kit's ({r['after']}, {r['cur']})")
    ok(r["bad"] == [1, 1, 1], f"a wrong bubble setting is refused ({r['bad']})")
    ok(r["vals"] == [], f"every bubble value in parts-kit.css matches the kit's own number ({r['vals'][:3]})")
    # the Vocal Sessions sample: motion 'kit' and an empty springs line
    sample = (KIT / "samples/vocal-sessions.settings.js").read_text(encoding="utf-8")
    ok(re.search(r"motion: 'kit', // D18", sample) and re.search(r"springs: \{\},", sample), "the Vocal Sessions sample says motion: 'kit' (D18) and has an empty springs line")
    got = page.evaluate("(src) => { const before = Parts.problems.length; new Function(src)(); return { p: Parts.problems.slice(before), d: Parts.differences().map(d => d.key) }; }", sample)
    ok(got["p"] == [], f"the Vocal Sessions sample loads cleanly on 1.1 ({got['p']})")
    print(f"  the sample's differences from the kit: {got['d'] or 'none'}")
    ok(not errs, f"no errors on the plain page ({errs[:1]})")
    page.close()


# ------------------------------------------------------------------------------------------------ 3. the demo page
DEVICES = {"iphone": ({"width": 402, "height": 874}, True, 0), "ipad": ({"width": 1300, "height": 1300}, False, 1)}


def open_demo(browser, url, device="iphone"):
    vp, mobile, dev = DEVICES[device]
    ctx = browser.new_context(viewport=vp, device_scale_factor=1 if device == "ipad" else 2, has_touch=mobile, is_mobile=mobile)
    page = ctx.new_page()
    page.errors = []
    page.on("pageerror", lambda e: page.errors.append(str(e)))
    page.on("console", lambda m: page.errors.append(m.text) if m.type == "error" else None)
    page.goto(url)
    page.wait_for_function("window.Kit && window.Parts && document.querySelector('#wrap .gal-part, #wrap .gal-sub')")
    page.evaluate("localStorage.clear()")
    page.reload()
    page.wait_for_function("window.Kit && window.Parts && document.querySelector('#wrap .gal-sub')")
    page.evaluate(f"Kit.set('Device', {dev})")
    page.wait_for_timeout(150)
    return page


def screen_state(page, label):
    r = page.evaluate("""() => {
      const pg = document.querySelector('#pg'), app = document.querySelector('#app');
      return { side: pg.scrollWidth > pg.clientWidth + 1 || document.documentElement.scrollWidth > innerWidth + 1, text: app.innerText };
    }""")
    ok(not r["side"], f"{label}: no sideways scroll")
    m = BAD.search(r["text"])
    ok(not m, f"{label}: no '{m.group(0) if m else ''}' on screen")
    if page.errors:
        fail(f"{label}: error: {page.errors[-1]}")
        page.errors.clear()


def looks(browser, url, shots):
    print("Looks")
    for device in DEVICES:
        page = open_demo(browser, url, device)
        el = page.locator(".kit-screen")
        for look in (0, 1):
            for mode in ("normal", "rt", "reduced", "off"):
                page.evaluate(f"Kit.set('Look', {look})")
                page.evaluate("Kit.set('Reduce transparency', %d)" % (1 if mode == "rt" else 0))
                page.evaluate("Kit.set('Motion', %d)" % (2 if mode == "reduced" else 0))
                page.evaluate("Parts.motion.setSpeed(%d)" % (0 if mode == "off" else 1))
                page.evaluate("document.querySelector('#pg').scrollTop = 0")
                page.wait_for_timeout(120)
                label = f"{device} · {'dark' if look else 'light'} · {mode}"
                screen_state(page, label)
                name = f"{device}-{'dark' if look else 'light'}-{mode}"
                el.screenshot(path=str(shots / f"{name}.png"))
                if mode == "normal" or (device == "iphone" and mode == "rt"):
                    # every section, scrolled into view
                    secs = page.evaluate("[...document.querySelectorAll('.gal-sh')].map(h => h.id)")
                    for sid in secs:
                        page.evaluate(f"(() => {{ const pg = document.querySelector('#pg'); pg.scrollTop = document.getElementById('{sid}').offsetTop - 100; }})()")
                        page.wait_for_timeout(80)
                        screen_state(page, f"{label} · {sid}")
                        el.screenshot(path=str(shots / f"{name}-{sid}.png"))
        page.context.close()


# ------------------------------------------------------------------------------------------------ 4. behaviours
BEHAVIOURS = []


def behaviour(fn):
    BEHAVIOURS.append(fn)
    return fn


def center(page, sel):
    b = page.locator(sel).first.bounding_box()
    return b["x"] + b["width"] / 2, b["y"] + b["height"] / 2


def scroll_to(page, sel):
    page.evaluate(f"""(() => {{ const el = document.querySelector({json.dumps(sel)}), pg = document.querySelector('#pg');
      let y = 0, n = el; while (n && n !== pg) {{ y += n.offsetTop; n = n.offsetParent; }} pg.scrollTop = Math.max(0, y - 200); }})()""")
    page.wait_for_timeout(60)


def drag(page, x0, y0, x1, y1, steps=10, hold=0, release=True):
    page.mouse.move(x0, y0)
    page.mouse.down()
    if hold:
        page.wait_for_timeout(hold)
    for i in range(1, steps + 1):
        page.mouse.move(x0 + (x1 - x0) * i / steps, y0 + (y1 - y0) * i / steps)
        page.wait_for_timeout(8)
    if release:
        page.mouse.up()


@behaviour
def foundations(page):
    # the glass press on a 44 pt circle: ×1.39 (17 pt along its longest side)
    r = page.evaluate("""() => {
      const b = document.createElement('button'); b.className = 'pk-btn pk-circle pk-glass pk-press'; b.style.cssText = 'position:absolute;left:100px;top:300px';
      document.querySelector('#app').append(b); b.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerId: 9, button: 0 }));
      const ps = b.style.getPropertyValue('--pk-ps'), on = b.classList.contains('pk-pressed');
      window.dispatchEvent(new PointerEvent('pointerup', { pointerId: 9 })); const off = !b.classList.contains('pk-pressed'); b.remove();
      return { ps, on, off };
    }""")
    ok(abs(float(r["ps"]) - 1.3864) < 0.001 and r["on"] and r["off"], f"press: a 44 pt glass circle grows ×1.39 and lets go ({r})")
    r = page.evaluate("""() => { const st = document.documentElement.style; return { e: st.getPropertyValue('--ease-sheet').startsWith('linear('), d: parseInt(st.getPropertyValue('--dur-sheet')), sp: st.getPropertyValue('--pk-speed') }; }""")
    ok(r["e"] and r["d"] > 300 and r["sp"] == "1", f"motion: the springs are published as --ease-/--dur- ({r})")


@behaviour
def bars_and_buttons(page):
    page.evaluate("Parts.motion.setSpeed(0)")
    # glass press on the gallery's own 44 pt circle
    scroll_to(page, "#p12")
    x, y = center(page, "#p12 .pk-circle")
    page.mouse.move(x, y); page.mouse.down(); page.wait_for_timeout(30)
    ps = page.evaluate("getComputedStyle(document.querySelector('#p12 .pk-circle')).scale")
    page.mouse.up()
    ok(ps.startswith("1.38"), f"12: a 44 pt glass circle grows ×1.39 (scale {ps})")
    # 4: tab tap and tab drag
    scroll_to(page, "#p4")
    tabs = page.locator("#p4 .pk-tab")
    x, y = center(page, "#p4 .pk-tab:nth-of-type(3)")
    page.mouse.click(x, y)
    ok(page.evaluate("document.querySelectorAll('#p4 .pk-tab')[2].classList.contains('on')"), "4: tapping a tab picks it")
    x0, y0 = center(page, "#p4 .pk-tab:nth-of-type(3)"); x1, _ = center(page, "#p4 .pk-tab:nth-of-type(1)")
    drag(page, x0, y0, x1, y0, steps=12)
    ok(page.evaluate("document.querySelectorAll('#p4 .pk-tab')[0].classList.contains('on')"), "4: dragging along the bar moves the pick")
    # 6: search opens and closes
    scroll_to(page, "#p6")
    page.click("#p6 .pk-search-circle")
    ok(page.evaluate("document.querySelector('#p6 .pk-dock').classList.contains('pk-searching')"), "6: the search circle opens the field")
    page.click("#p6 .pk-search-close")
    ok(not page.evaluate("document.querySelector('#p6 .pk-dock').classList.contains('pk-searching')"), "6: ✕ closes the field")
    # 6: search gap both ways (D02)
    g8 = page.evaluate("getComputedStyle(document.querySelector('#dock')).columnGap")
    page.evaluate("Kit.set('Search gap (D02)', 1)")
    g12 = page.evaluate("getComputedStyle(document.querySelector('#dock')).columnGap")
    page.evaluate("Kit.set('Search gap (D02)', 0)")
    ok(g8 == "8px" and g12 == "12px", f"D02: tabBar.searchGap 8 and 12 ({g8}, {g12})")
    # 5: folding both ways (D01)
    page.evaluate("document.querySelector('#pg').scrollTop = 0")
    page.evaluate("(() => { const pg = document.querySelector('#pg'); for (let y = 0; y <= 300; y += 30) { pg.scrollTop = y; pg.dispatchEvent(new Event('scroll')); } })()")
    page.wait_for_timeout(50)
    off = page.evaluate("document.querySelector('#dock').classList.contains('pk-folded')")
    page.evaluate("Kit.set('Tab bar folds (D01)', 1)")
    page.evaluate("(() => { const pg = document.querySelector('#pg'); for (let y = 300; y <= 600; y += 30) { pg.scrollTop = y; pg.dispatchEvent(new Event('scroll')); } })()")
    page.wait_for_timeout(50)
    on = page.evaluate("document.querySelector('#dock').classList.contains('pk-folded')")
    page.evaluate("(() => { const pg = document.querySelector('#pg'); for (let y = 600; y >= 540; y -= 15) { pg.scrollTop = y; pg.dispatchEvent(new Event('scroll')); } })()")
    page.wait_for_timeout(50)
    back = page.evaluate("document.querySelector('#dock').classList.contains('pk-folded')")
    page.evaluate("Kit.set('Tab bar folds (D01)', 0)")
    ok(not off and on and not back, f"D01: the tab bar folds only with tabBar.fold on, and opens on scrolling up ({off}, {on}, {back})")
    # 2: the top bar's soft edge after 36 pt
    page.evaluate("document.querySelector('#pg').scrollTop = 0; document.querySelector('#pg').dispatchEvent(new Event('scroll'))")
    a = page.evaluate("document.querySelector('#topbar').classList.contains('pk-scrolled')")
    page.evaluate("document.querySelector('#pg').scrollTop = 80; document.querySelector('#pg').dispatchEvent(new Event('scroll'))")
    b = page.evaluate("document.querySelector('#topbar').classList.contains('pk-scrolled')")
    ok(not a and b, "2: the soft edge and small title appear after 36 pt of scrolling")
    # 10: pushed page, then swipe back
    scroll_to(page, "#pushOpen")
    page.click("#pushOpen")
    ok(page.evaluate("document.querySelector('#push').classList.contains('pk-on') && document.querySelector('#pg').classList.contains('pk-pushed-under')"), "10: a pushed page slides in over the page")
    drag(page, 80, 500, 330, 505, steps=12)
    page.wait_for_timeout(60)
    ok(not page.evaluate("document.querySelector('#push').classList.contains('pk-on')"), "10: swiping right from the middle of the page goes back")
    page.click("#pushOpen"); page.wait_for_timeout(30); page.click("#pushBack")
    ok(not page.evaluate("document.querySelector('#push').classList.contains('pk-on')"), "10: Back goes back")
    # 11: top bar buttons changing, at normal speed
    page.evaluate("Parts.motion.setSpeed(1)")
    scroll_to(page, "#p11")
    page.click("#mbGo"); page.wait_for_timeout(500)
    r = page.evaluate("({ l: document.querySelectorAll('#mbL .pk-btn').length, icons: document.querySelectorAll('#mbR .pk-ico').length })")
    page.click("#mbGo"); page.wait_for_timeout(500)
    r2 = page.evaluate("({ l: document.querySelectorAll('#mbL .pk-btn').length, icons: document.querySelectorAll('#mbR .pk-ico').length })")
    ok(r == {"l": 1, "icons": 1} and r2 == {"l": 0, "icons": 1}, f"11: Back appears and leaves, and the icon swaps cleanly ({r}, {r2})")
    page.evaluate("Parts.motion.setSpeed(0)")
    # 15, 17, 18
    scroll_to(page, "#p15")
    page.click("#p15 .pk-btn:nth-of-type(2)")
    ok(page.evaluate("document.querySelectorAll('#p15 .pk-btn')[1].getAttribute('aria-pressed')") == "true", "15: a button on a bar toggles")
    scroll_to(page, "#p17")
    page.click("#p17 [data-pk-edit]")
    ok(page.evaluate("document.querySelector('#editList').classList.contains('pk-editing') && document.querySelector('#p17 [data-pk-edit]').textContent === 'Done'"), "17: Edit turns into Done and shows the delete circles")
    scroll_to(page, "#p18")
    page.click("#p18 .pk-chip:nth-of-type(1)")
    ok(page.evaluate("document.querySelector('#p18 .pk-chip').classList.contains('on')"), "18: a chip picks")


KB_FAKE = """window.__kb = (h, top = 0, scale = 1) => {
  // a stand-in visible area: the keyboard covers whatever is below top + h
  Object.defineProperty(window, 'visualViewport', { configurable: true, value: { width: innerWidth, height: h, offsetTop: top, offsetLeft: 0, scale, addEventListener() {}, removeEventListener() {} } });
  window.dispatchEvent(new Event('resize'));
};
true"""


@behaviour
def keyboard_lift(page):
    """1.2: an open search field rides --pk-kb-gap above a faked keyboard, and drops back when it goes."""
    page.evaluate(KB_FAKE)
    H = page.evaluate("document.documentElement.clientHeight")
    KB = 336  # an iPhone's keyboard with its suggestion bar, upright
    st = lambda sel: page.evaluate(f"""(() => {{ const d = document.querySelector('{sel}'), r = d.getBoundingClientRect();
      return {{ bottom: r.bottom, kb: getComputedStyle(document.documentElement).getPropertyValue('--pk-kb').trim(), cls: d.classList.contains('pk-kb'), searching: d.classList.contains('pk-searching') }}; }})()""")
    frame = lambda: page.evaluate("new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))")
    # the screen's own dock: open search, no keyboard yet → nothing moves
    rest = st("#dock")["bottom"]
    page.click("#dock .pk-search-circle")
    page.wait_for_timeout(120)
    s = st("#dock")
    ok(s["searching"] and abs(s["bottom"] - rest) < 0.5 and s["kb"] == "0px" and not s["cls"], f"6 keyboard: opening search with no keyboard moves nothing ({s})")
    ok(page.evaluate("document.activeElement && document.activeElement.id") == "findIn", "6 keyboard: opening search focuses the field")
    for mode, setup in (("normal", "Parts.motion.setSpeed(1)"), ("speed 0", "Parts.motion.setSpeed(0)"), ("Reduce Motion", "Parts.motion.setSpeed(1); Kit.set('Motion', 2)")):
        page.evaluate(setup)
        # the keyboard comes up: the dock's bottom sits 8 pt above it, at once (no curve of its own)
        page.evaluate(f"__kb({H - KB})")
        s = st("#dock")
        want = H - KB - 8
        lift = round(rest - want)
        ok(abs(s["bottom"] - want) < 0.6 and s["kb"] == f"{lift}px" and s["cls"], f"6 keyboard ({mode}): the dock rides 8 pt above the keyboard, --pk-kb {lift}px ({s}, want bottom {want})")
        # iOS panning the visible area down: the same keyboard top, the same lift
        page.evaluate(f"__kb({H - KB - 120}, 120)")
        s = st("#dock")
        ok(abs(s["bottom"] - want) < 0.6, f"6 keyboard ({mode}): a panned visible area gives the same place ({s})")
        # a smaller keyboard (no suggestion bar) moves it with it
        page.evaluate(f"__kb({H - 291})")
        s = st("#dock")
        ok(abs(s["bottom"] - (H - 291 - 8)) < 0.6, f"6 keyboard ({mode}): it follows the keyboard's height ({s})")
        # the keyboard goes: back where it was, --pk-kb 0, still searching
        page.evaluate(f"__kb({H})")
        s = st("#dock")
        ok(abs(s["bottom"] - rest) < 0.5 and s["kb"] == "0px" and not s["cls"] and s["searching"], f"6 keyboard ({mode}): closing the keyboard brings it back down, search still open ({s})")
    page.evaluate("Kit.set('Motion', 0); Parts.motion.setSpeed(1)")
    # the gap is a named value an app can change
    page.evaluate("document.documentElement.style.setProperty('--pk-kb-gap', '20px')")
    page.evaluate(f"__kb({H - KB})")
    s = st("#dock")
    ok(abs(s["bottom"] - (H - KB - 20)) < 0.6, f"6 keyboard: --pk-kb-gap 20px gives a 20 pt gap ({s})")
    page.evaluate("document.documentElement.style.removeProperty('--pk-kb-gap')")
    page.evaluate(f"__kb({H - KB})")
    # pinch zoom is not a keyboard
    page.evaluate(f"__kb({H / 2}, 0, 2)")
    s = st("#dock")
    ok(abs(s["bottom"] - rest) < 0.5 and s["kb"] == "0px", f"6 keyboard: pinch zoom lifts nothing ({s})")
    # ✕ with the keyboard still up: search closes, the dock stays up until the keyboard has gone, then comes down
    page.evaluate(f"__kb({H - KB})")
    page.click("#dock .pk-search-close")
    frame()
    s = st("#dock")
    ok(not s["searching"] and abs(s["bottom"] - (H - KB - 8)) < 0.6, f"6 keyboard: after ✕ the dock waits for the keyboard ({s})")
    page.evaluate(f"__kb({H})")
    s = st("#dock")
    ok(abs(s["bottom"] - rest) < 0.5 and s["kb"] == "0px" and not s["cls"], f"6 keyboard: … and comes down with it ({s})")
    # no keyboard on a computer: ✕ brings everything straight back
    page.click("#dock .pk-search-circle")
    page.wait_for_timeout(100)
    page.click("#dock .pk-search-close")
    page.wait_for_timeout(100)
    s = st("#dock")
    ok(abs(s["bottom"] - rest) < 0.5 and s["kb"] == "0px" and not s["cls"], f"6 keyboard: with no keyboard ✕ leaves nothing lifted ({s})")
    # part 6's own dock, in the page: opening it doesn't scroll the page; above the keyboard it stays put
    scroll_to(page, "#p6")
    y0 = page.evaluate("document.querySelector('#pg').scrollTop")
    b0 = st("#p6 .pk-dock")["bottom"]
    page.click("#p6 .pk-search-circle")
    page.wait_for_timeout(150)
    ok(abs(page.evaluate("document.querySelector('#pg').scrollTop") - y0) < 1, "6 keyboard: opening the field doesn't scroll the page")
    top = b0 + 60  # a keyboard whose top is below the dock
    page.evaluate(f"__kb({top})")
    s = st("#p6 .pk-dock")
    ok(abs(s["bottom"] - b0) < 0.5 and not s["cls"], f"6 keyboard: a dock already above the keyboard stays put ({s})")
    top = b0 - 40  # … and one that would cover it
    page.evaluate(f"__kb({top})")
    s = st("#p6 .pk-dock")
    ok(abs(s["bottom"] - (top - 8)) < 0.6 and s["cls"], f"6 keyboard: part 6's dock in the page rides 8 pt above it too ({s})")
    page.evaluate(f"__kb({H})")
    page.click("#p6 .pk-search-close")
    ok(not st("#dock")["cls"] and st("#p6 .pk-dock")["kb"] == "0px", "6 keyboard: only the searching dock was lifted")


@behaviour
def controls_and_inputs(page):
    page.evaluate("Parts.motion.setSpeed(0)")
    scroll_to(page, "#p21")
    on = lambda i: page.evaluate(f"document.querySelectorAll('#p21 .pk-switch')[{i}].classList.contains('on')")
    page.click("#p21 .pk-switch >> nth=1")
    ok(on(1), "21: tapping a switch turns it on")
    page.click("#p21 .pk-switch-row >> nth=1", position={"x": 60, "y": 20})
    ok(not on(1), "21: tapping its row turns it off")
    b = page.locator("#p21 .pk-switch").nth(1).bounding_box()
    # a slow drag past halfway
    drag(page, b["x"] + 14, b["y"] + 14, b["x"] + 50, b["y"] + 14, steps=20)
    ok(on(1), "21: dragging the knob past halfway turns it on")
    # a short fast flick back (not past halfway) still decides
    page.mouse.move(b["x"] + 48, b["y"] + 14); page.mouse.down(); page.mouse.move(b["x"] + 44, b["y"] + 14); page.mouse.move(b["x"] + 38, b["y"] + 14); page.mouse.up()
    ok(not on(1), "21: a quick flick decides the switch")
    # 22 slider
    scroll_to(page, "#p22")
    b = page.locator("#vol").bounding_box()
    page.mouse.move(b["x"] + b["width"] * 0.2, b["y"] + 17); page.mouse.down()
    held = page.evaluate("getComputedStyle(document.querySelector('#vol .pk-slider-thumb')).scale")
    page.mouse.move(b["x"] + b["width"] * 0.75, b["y"] + 17); page.mouse.up()
    v = float(page.evaluate("document.querySelector('#vol').dataset.value"))
    ok(abs(v - 75) < 2 and page.inner_text("#slv") == str(round(v)), f"22: the slider follows the finger ({v})")
    ok(held == "1.35", f"22: the knob grows ×1.35 while held ({held})")
    # 23 segmented: tap, drag, and the squish setting
    scroll_to(page, "#p23")
    seg = "#segDWM"
    page.click(f"{seg} button >> nth=2")
    ok(page.evaluate(f"document.querySelectorAll('{seg} button')[2].classList.contains('on')"), "23: tapping a segment picks it")
    x0, y0 = center(page, f"{seg} button >> nth=2"); x1, _ = center(page, f"{seg} button >> nth=0")
    page.mouse.move(x0, y0); page.mouse.down()
    live = page.evaluate(f"document.querySelector('{seg} .pk-seg-ind').classList.contains('pk-live')")
    for i in range(1, 11):
        page.mouse.move(x0 + (x1 - x0) * i / 10, y0); page.wait_for_timeout(8)
    page.mouse.up()
    ok(live and page.evaluate(f"document.querySelectorAll('{seg} button')[0].classList.contains('on')"), "23: the knob swells to glass and can be dragged")
    page.evaluate("Kit.set('Segmented (D04)', 1)"); page.evaluate("Parts.motion.setSpeed(1)")
    page.mouse.move(x0, y0); page.mouse.down()
    live2 = page.evaluate(f"document.querySelector('{seg} .pk-seg-ind').classList.contains('pk-live')")
    page.mouse.up()
    sq = page.evaluate(f"document.querySelector('{seg} .pk-seg-ind').classList.contains('pk-squish')")
    page.evaluate("Kit.set('Segmented (D04)', 0)"); page.evaluate("Parts.motion.setSpeed(0)")
    ok(not live2 and sq, f"D04: with segmented.style 'squish' a tap squishes and nothing swells ({live2}, {sq})")
    # 24 stepper, 25 progress
    scroll_to(page, "#p24")
    page.click("#sets [data-step='1']"); page.click("#sets [data-step='1']"); page.click("#sets [data-step='-1']")
    ok(page.inner_text("#p24 [data-pk-value-of]") == "4", "24: the stepper counts")
    scroll_to(page, "#p25"); page.click("#runBtn")
    ok(page.evaluate("getComputedStyle(document.querySelector('#pb i')).width") != "0px", "25: the progress bar shows its value")
    # 26 search stretch: at most about 7 pt lengthwise and 2 pt across
    scroll_to(page, "#p26")
    b = page.locator("#p26 .pk-search").bounding_box()
    page.mouse.move(b["x"] + 30, b["y"] + 22); page.mouse.down()
    for i in range(1, 16):
        page.mouse.move(b["x"] + 30 + i * 20, b["y"] + 22 + i * 4); page.wait_for_timeout(5)
    r = page.evaluate("(() => { const f = document.querySelector('#p26 .pk-search'), r = f.getBoundingClientRect(); return { w: r.width - f.offsetWidth, h: r.height - f.offsetHeight }; })()")
    page.mouse.up()
    page.wait_for_timeout(30)
    back = page.evaluate("document.querySelector('#p26 .pk-search').style.scale")
    ok(4 < r["w"] <= 7.05 and 0.5 < r["h"] <= 2.05 and back == "", f"26: the search field stretches about 7 pt and 2 pt, then springs back ({r})")
    # 27 clear button, 29 grows
    scroll_to(page, "#p27")
    page.fill("#p27 input", "Hello")
    ok(page.evaluate("document.querySelector('#p27 .pk-field').classList.contains('pk-has')"), "27: the clear button shows once there's text")
    page.click("#p27 .pk-field-clear")
    ok(page.input_value("#p27 input") == "", "27: the clear button clears it")
    scroll_to(page, "#p29")
    h0 = page.evaluate("document.querySelector('#p29 textarea').offsetHeight")
    page.fill("#p29 textarea", "line\n" * 8)
    h1 = page.evaluate("document.querySelector('#p29 textarea').offsetHeight")
    ok(h1 > h0, f"29: the text area grows as you type ({h0} → {h1})")


@behaviour
def lists(page):
    page.evaluate("Parts.motion.setSpeed(0)")
    scroll_to(page, "#p35")
    x, y = center(page, "#p35 .pk-row")
    page.mouse.move(x, y); page.mouse.down()
    r = page.evaluate("(() => { const s = getComputedStyle(document.querySelector('#p35 .pk-row')); return { bg: s.backgroundColor, sc: s.scale }; })()")
    page.mouse.up()
    page.evaluate("Kit.set('Row press (D06)', 1)")
    page.mouse.move(x, y); page.mouse.down()
    r2 = page.evaluate("(() => { const s = getComputedStyle(document.querySelector('#p35 .pk-row')); return { bg: s.backgroundColor, sc: s.scale }; })()")
    page.mouse.up()
    page.evaluate("Kit.set('Row press (D06)', 0)")
    ok(r["sc"] in ("none", "1") and r["bg"] == "rgb(209, 209, 214)", f"35/D06: a pressed row highlights and doesn't shrink ({r})")
    ok(r2["sc"] == "0.98" and r2["bg"] == "rgb(255, 255, 255)", f"35/D06: with row.press 'shrink' it shrinks to 0.98 instead ({r2})")
    # 39 swipe a row open, then tap elsewhere to close it
    scroll_to(page, "#p39")
    b = page.locator("#p39 .pk-swipe-front").nth(1).bounding_box()
    drag(page, b["x"] + b["width"] - 20, b["y"] + 25, b["x"] + b["width"] - 200, b["y"] + 27, steps=12)
    sx = page.evaluate("document.querySelectorAll('#p39 .pk-swipe-front')[1].style.getPropertyValue('--pk-sx')")
    ok(sx == "-176px" and page.evaluate("document.querySelectorAll('#p39 .pk-swipe')[1].classList.contains('pk-show')"), f"39: swiping left opens Flag and Delete ({sx})")
    page.mouse.click(b["x"] + 40, b["y"] - 80)
    page.wait_for_timeout(50)
    ok(page.evaluate("document.querySelectorAll('#p39 .pk-swipe-front')[1].style.getPropertyValue('--pk-sx')") == "0px", "39: tapping elsewhere closes it")
    # 40 reorder: drag Warm up below Cool down
    scroll_to(page, "#p40")
    g = page.locator("#reo .pk-grip").nth(0).bounding_box()
    h = page.locator("#reo .pk-row").nth(0).bounding_box()["height"]
    drag(page, g["x"] + 10, g["y"] + 10, g["x"] + 10, g["y"] + 10 + h * 2.1, steps=14)
    order = page.evaluate("[...document.querySelectorAll('#reo .pk-row-text')].map(x => x.textContent)")
    ok(order == ["Main set", "Cool down", "Warm up", "Stretch"], f"40: holding the handle and dragging reorders ({order})")


def visible(page, sel=".pk-sheet"):
    return page.evaluate(f"(() => {{ const a = document.querySelector('#app').getBoundingClientRect(), s = document.querySelector('{sel}:not(.pk-leaving)'); if (!s) return -1; return a.bottom - s.getBoundingClientRect().top; }})()")


def gone(page, sel):
    page.wait_for_timeout(450)
    return page.evaluate(f"document.querySelectorAll('{sel}').length") == 0


@behaviour
def overlays(page):
    page.evaluate("Parts.motion.setSpeed(0)")
    H = page.evaluate("document.querySelector('#app').offsetHeight")
    # 41: a sheet fitting its content; drag down past 40% to close
    scroll_to(page, "#p41"); page.click("#o-sheet")
    v = visible(page)
    ok(80 < v < H * 0.6, f"41: the sheet opens at its content's height ({v})")
    ok(page.evaluate("document.querySelector('.pk-sheet').classList.contains('pk-strong')"), "41/D15: sheets use the strong glass")
    top = page.locator(".pk-sheet").bounding_box()["y"]
    drag(page, 200, top + 20, 200, top + 20 + v * 0.6, steps=30)
    ok(gone(page, ".pk-sheet"), "41: dragging a sheet down past 40% closes it")
    # a short quick flick closes it too
    page.click("#o-sheet"); top = page.locator(".pk-sheet").bounding_box()["y"]
    page.mouse.move(200, top + 20); page.mouse.down(); page.mouse.move(200, top + 30); page.mouse.move(200, top + 55); page.mouse.up()
    ok(gone(page, ".pk-sheet"), "41: a quick flick down closes the sheet")
    # pull down from the content
    page.click("#o-sheet"); b = page.locator(".pk-sheet .pk-sheet-body .pk-row").nth(1).bounding_box()
    drag(page, 200, b["y"] + 10, 200, b["y"] + 260, steps=30)
    ok(gone(page, ".pk-sheet"), "41/D17: pulling down from the content (at its top) closes the sheet")
    # D14 both ways: dragging shrinks only with sheet.dragShrink
    page.evaluate("Kit.set('Sheet drag (D14)', 1)")
    page.click("#o-sheet"); top = page.locator(".pk-sheet").bounding_box()["y"]
    drag(page, 200, top + 20, 200, top + 140, steps=20, release=False)
    sh = page.evaluate("document.querySelector('.pk-sheet').style.getPropertyValue('--pk-shrink')")
    page.mouse.up(); page.wait_for_timeout(400)
    page.evaluate("Kit.set('Sheet drag (D14)', 0)")
    page.click("#o-sheet"); top = page.locator(".pk-sheet").bounding_box()["y"]
    drag(page, 200, top + 20, 200, top + 140, steps=20, release=False)
    sh0 = page.evaluate("document.querySelector('.pk-sheet').style.getPropertyValue('--pk-shrink')")
    page.mouse.up(); page.wait_for_timeout(400)
    ok(sh and float(sh) < 0.95 and sh0 == "", f"D14: the sheet shrinks while dragged only with sheet.dragShrink ({sh}, {sh0!r})")
    page.evaluate("Parts.closeAll()"); page.wait_for_timeout(400)
    # D15 both ways
    page.evaluate("Kit.set('Sheet glass (D15)', 1)"); page.click("#o-sheet")
    reg = not page.evaluate("document.querySelector('.pk-sheet').classList.contains('pk-strong')")
    page.evaluate("Parts.closeAll()"); page.evaluate("Kit.set('Sheet glass (D15)', 0)"); page.wait_for_timeout(400)
    ok(reg, "D15: with sheet.glass 'regular' the sheet uses the regular glass")
    # 42: stops at 45% and full; content scrolls at full, then pulls the sheet down from its top
    scroll_to(page, "#p42"); page.click("#o-stops")
    v = visible(page)
    ok(abs(v - (H * 0.45 + 8)) < 6, f"42/D09: a sheet with stops opens at 45% ({v} of {H})")
    top = page.locator(".pk-sheet").bounding_box()["y"]
    drag(page, 200, top + 20, 200, top - 250, steps=25)
    v2 = visible(page)
    ok(abs(v2 - (H - 90)) < 3 and page.evaluate("document.querySelector('.pk-sheet').classList.contains('pk-solid-now')"), f"42: dragging up reaches the full stop and turns solid ({v2})")
    body = page.locator(".pk-sheet-body").bounding_box()
    drag(page, 200, body["y"] + 300, 200, body["y"] + 100, steps=15)
    st = page.evaluate("document.querySelector('.pk-sheet-body').scrollTop")
    ok(st > 100 and abs(visible(page) - (H - 90)) < 3, f"42: at full, dragging up the content scrolls it ({st})")
    page.evaluate("document.querySelector('.pk-sheet-body').scrollTop = 0; document.querySelector('.pk-sheet-body').dispatchEvent(new Event('scroll'))")
    drag(page, 200, body["y"] + 100, 200, body["y"] + 300, steps=25)
    v3 = visible(page)
    ok(abs(v3 - (H * 0.45 + 8)) < 6, f"42: pulling down from the top of the content goes back to 45% ({v3})")
    top = page.locator(".pk-sheet").bounding_box()["y"]
    page.mouse.move(200, top + 20); page.mouse.down(); page.mouse.move(200, top + 12); page.mouse.move(200, top - 20); page.mouse.up()
    ok(abs(visible(page) - (H - 90)) < 3, "42: a quick flick up jumps to the next stop")
    page.evaluate("Parts.closeAll()"); page.wait_for_timeout(400)
    # 42/D10: growing to full
    page.click("#o-grows"); page.click("#growBtn")
    vg = visible(page)
    ok(abs(vg - H) < 2, f"42/D10: a sheet in growsToFull grows to full screen ({vg})")
    page.evaluate("Parts.closeAll()"); page.wait_for_timeout(400)
    # 43: a sheet in fullScreen opens as a cover
    scroll_to(page, "#p43"); page.click("#o-cover")
    ok(page.evaluate("!!document.querySelector('.pk-cover.pk-on') && document.querySelector('.pk-cover').getBoundingClientRect().top === document.querySelector('#app').getBoundingClientRect().top"), "43/D10: a sheet in fullScreen opens as a full-screen cover")
    page.click(".pk-cover .pk-sheet-close")
    ok(gone(page, ".pk-cover"), "43: ✕ closes the cover")
    # 16: pull-down menu grows from its button and closes on a pick
    scroll_to(page, "#p16"); page.click("#pullBtn")
    r = page.evaluate("(() => { const m = document.querySelector('.pk-menu'); if (!m) return null; const s = getComputedStyle(m); return { r: s.borderTopLeftRadius, items: m.querySelectorAll('.pk-menu-item').length }; })()")
    ok(r and r["r"] == "20px" and r["items"] == 4, f"16/D16: a pull-down menu opens, corners 20 ({r})")
    page.click(".pk-menu .pk-menu-item >> nth=1")
    ok(gone(page, ".pk-menu") and page.evaluate("!!document.querySelector('.pk-toast')"), "16: picking closes the menu")
    # 44 popover
    scroll_to(page, "#p44"); page.click("#o-pop")
    ok(page.evaluate("!!document.querySelector('.pk-popover.pk-on')"), "44: the popover grows out of its button")
    page.mouse.click(30, 300)
    ok(gone(page, ".pk-popover"), "44: tapping outside closes it")
    # 46: long-press timing — no menu before 700 ms
    page.evaluate("Parts.motion.setSpeed(1)")
    scroll_to(page, "#p46")
    x, y = center(page, "#ctxList .pk-hold >> nth=1")
    page.mouse.move(x, y); page.mouse.down(); page.wait_for_timeout(330)
    lifted = page.evaluate("document.querySelectorAll('#ctxList .pk-hold')[1].classList.contains('pk-lifting')")
    page.wait_for_timeout(280)
    early = page.evaluate("!!document.querySelector('.pk-menu')")
    page.wait_for_timeout(250)
    late = page.evaluate("!!document.querySelector('.pk-menu')")
    page.mouse.up()
    ok(lifted, "46: the held row lifts from 200 ms")
    ok(not early and late, f"46: no menu before 700 ms, then the menu ({early}, {late})")
    ok(page.evaluate("!!document.querySelector('.pk-lift-clone') && getComputedStyle(document.querySelector('.pk-dim.pk-soft')).backgroundColor") == "rgba(0, 0, 0, 0.2)", "46: the row stays above a 20% dim with no blur")
    page.mouse.click(30, 120)
    ok(gone(page, ".pk-menu"), "46: tapping outside closes it")
    page.mouse.move(x, y); page.mouse.down(); page.wait_for_timeout(300); page.mouse.move(x + 30, y); page.wait_for_timeout(600)
    ok(not page.evaluate("!!document.querySelector('.pk-menu')"), "46: moving more than 10 pt cancels")
    page.mouse.up()
    page.evaluate("Parts.motion.setSpeed(0)")
    # 47: action sheet, and D07 as a sheet
    scroll_to(page, "#p47"); page.click("#o-as")
    ok(page.evaluate("document.querySelectorAll('.pk-actions .pk-action').length") == 4, "47/D07: choices open as an action sheet with Cancel apart")
    page.click(".pk-action >> nth=0")
    ok(gone(page, ".pk-actions") and "Duplicate" in page.inner_text(".pk-toast"), "47: picking an action closes it and returns the action")
    page.evaluate("Kit.set('Choices (D07)', 1)"); page.click("#o-as")
    ok(page.evaluate("!!document.querySelector('.pk-sheet') && !document.querySelector('.pk-actions')"), "D07: with choices 'sheet' they open as a sheet")
    page.evaluate("Parts.closeAll()"); page.evaluate("Kit.set('Choices (D07)', 0)"); page.wait_for_timeout(400)
    # 48: alert, and D08 as a sheet
    scroll_to(page, "#p48"); page.click("#o-dlg")
    ok(page.evaluate("!!document.querySelector('.pk-alert.pk-on') && getComputedStyle(document.querySelector('.pk-alert .pk-red')).backgroundColor !== ''"), "48/D08: confirmations open as an alert with a red action")
    page.click(".pk-alert [data-a='yes']")
    ok(gone(page, ".pk-alert") and "Deleted" in page.inner_text(".pk-toast"), "48: the red action confirms")
    page.evaluate("Kit.set('Confirm (D08)', 1)"); page.click("#o-dlg")
    ok(page.evaluate("!!document.querySelector('.pk-sheet [data-a=yes]') && !document.querySelector('.pk-alert')"), "D08: with confirm 'sheet' it opens as a sheet")
    page.evaluate("Parts.closeAll()"); page.evaluate("Kit.set('Confirm (D08)', 0)"); page.wait_for_timeout(400)
    # 49: toast timing (3 s), at normal speed
    page.evaluate("Parts.motion.setSpeed(1)")
    scroll_to(page, "#p49"); page.click("#o-toast")
    page.wait_for_timeout(600)
    shown = page.evaluate("(() => { const t = document.querySelector('.pk-toast'); return !!t && t.getBoundingClientRect().top > document.querySelector('#app').getBoundingClientRect().top; })()")
    page.wait_for_timeout(2100)
    still = page.evaluate("document.querySelectorAll('.pk-toast:not(.pk-leaving)').length")
    page.wait_for_timeout(900)
    after3 = page.evaluate("document.querySelectorAll('.pk-toast').length")
    ok(shown and still == 1 and after3 == 0, f"49: the toast drops in, stays 3 s, then leaves ({shown}, {still}, {after3})")


@behaviour
def alert_actions(page):
    """1.3: an alert with more than one action. Stacked with Cancel last, gives back the chosen value or null, works
    as a sheet too, looks right in light, dark and Reduce Motion; calls without actions behave exactly as 1.2.0."""
    page.evaluate("Parts.motion.setSpeed(0)")
    page.evaluate("window.ask = (o) => { window.got = 'pending'; Parts.confirm(o).then(v => { window.got = v; }); }; 0")
    three = {"title": "Reset all data?", "message": "Gone for good.", "actions": [
        {"label": "Back up first", "value": "backup"}, {"label": "Delete everything", "red": True, "value": "delete"}]}

    def answer(fn):
        page.wait_for_timeout(50)
        fn()
        page.wait_for_function("window.got !== 'pending'", timeout=3000)
        v = page.evaluate("window.got")
        page.wait_for_timeout(450)
        return v

    def layout():
        return page.evaluate("""() => {
          const g = document.querySelector('.pk-alert:not(.pk-leaving)'); if (!g) return null;
          const row = g.querySelector('.pk-alert-btns'), bs = [...row.querySelectorAll('.pk-alert-btn')], gr = g.getBoundingClientRect();
          return { stack: row.classList.contains('pk-stack'), labels: bs.map(b => b.textContent), keys: bs.map(b => b.dataset.a),
            names: bs.map(b => b.dataset.name), cls: bs.map(b => b.classList.contains('pk-red') ? 'red' : b.classList.contains('pk-blue') ? 'blue' : 'plain'),
            r: bs.map(b => { const r = b.getBoundingClientRect(); return [r.left, r.top, r.width, r.height]; }), box: [gr.left, gr.top, gr.right, gr.bottom] };
        }""")

    # three buttons: stacked, actions in order, Cancel last
    page.evaluate("o => ask(o)", three)
    L = layout()
    ok(L and L["stack"] and L["labels"] == ["Back up first", "Delete everything", "Cancel"], f"48 (1.3): three buttons stack, actions in order, Cancel last ({L and L['labels']})")
    if L:
        tops = [r[1] for r in L["r"]]
        ok(all(tops[i + 1] >= tops[i] + L["r"][i][3] for i in range(2)), f"48 (1.3): the stacked buttons don't overlap ({tops})")
        ok(len({round(r[0]) for r in L["r"]}) == 1 and len({round(r[2]) for r in L["r"]}) == 1, "48 (1.3): the stacked buttons line up at one width")
        ok(all(abs(r[3] - 48) < 1 for r in L["r"]), "48 (1.3): each stacked button keeps the 48 pt height")
        ok(L["r"][2][1] + L["r"][2][3] <= L["box"][3] and L["r"][0][1] >= L["box"][1], "48 (1.3): every button sits inside the alert")
        ok(L["cls"] == ["blue", "red", "plain"], f"48 (1.3): red only where asked, Cancel plain ({L['cls']})")
        ok(L["names"] == ["Action: Back up first", "Action: Delete everything", "Cancel"], "48 (1.3): each button is named")
    ok(answer(lambda: page.click(".pk-alert [data-a='1']")) == "delete", "48 (1.3): the second action gives back its value")
    page.evaluate("o => ask(o)", three)
    ok(answer(lambda: page.click(".pk-alert [data-a='0']")) == "backup", "48 (1.3): the first action gives back its value")
    page.evaluate("o => ask(o)", three)
    ok(answer(lambda: page.click(".pk-alert [data-a='no']")) is None, "48 (1.3): Cancel gives back null")
    page.evaluate("o => ask(o)", three)
    ok(answer(lambda: page.keyboard.press("Escape")) is None, "48 (1.3): Escape gives back null")
    page.evaluate("o => ask(o)", three)
    ok(answer(lambda: page.evaluate("Parts.closeAll()")) is None, "48 (1.3): closeAll gives back null")
    ok(gone(page, ".pk-alert") and gone(page, ".pk-dim"), "48 (1.3): nothing is left behind after it closes")
    page.evaluate("ask({ title: 'Pick', actions: [{ label: 'Keep' }, { label: 'Move' }, { label: 'Copy' }], cancel: 'Not now' })")
    L = layout()
    ok(L and L["labels"] == ["Keep", "Move", "Copy", "Not now"], "48 (1.3): four buttons stack, with the cancel label passed")
    ok(answer(lambda: page.click(".pk-alert [data-a='2']")) == "Copy", "48 (1.3): an action with no value gives back its label")
    # one action in actions: two buttons side by side, value or null
    page.evaluate("ask({ title: 'Move?', actions: [{ label: 'Move', value: 7 }] })")
    L = layout()
    ok(L and not L["stack"] and L["labels"] == ["Cancel", "Move"] and abs(L["r"][0][1] - L["r"][1][1]) < 1, "48 (1.3): one action plus Cancel stays side by side")
    ok(answer(lambda: page.click(".pk-alert [data-a='0']")) == 7, "48 (1.3): one action gives back its value")
    page.evaluate("ask({ title: 'Move?', actions: [{ label: 'Move', value: 7 }] })")
    ok(answer(lambda: page.click(".pk-alert [data-a='no']")) is None, "48 (1.3): Cancel with one action gives back null")
    # without actions: exactly 1.2.0
    page.evaluate("ask({ title: 'Delete?', action: 'Delete' })")
    L = layout()
    ok(L and not L["stack"] and L["keys"] == ["no", "yes"] and L["cls"] == ["plain", "red"] and L["names"] == ["Cancel", "Action: Delete"], "48: without actions the alert is as in 1.2.0 (Cancel, then a red action)")
    ok(answer(lambda: page.click(".pk-alert [data-a='yes']")) is True, "48: without actions the action gives back true")
    page.evaluate("ask({ title: 'Delete?', action: 'Delete' })")
    ok(answer(lambda: page.click(".pk-alert [data-a='no']")) is False, "48: without actions Cancel gives back false")
    page.evaluate("ask({ title: 'Delete?' })")
    ok(answer(lambda: page.keyboard.press("Escape")) is False, "48: without actions Escape gives back false")
    page.evaluate("ask({ title: 'Save?', action: 'Save', red: false })")
    L = layout()
    ok(L and L["cls"] == ["plain", "blue"] and L["labels"] == ["Cancel", "Save"], "48: red: false still gives a blue action")
    answer(lambda: page.evaluate("Parts.closeAll()"))
    # as a sheet (D08)
    page.evaluate("Kit.set('Confirm (D08)', 1)")
    page.evaluate("o => ask(o)", three)
    page.wait_for_timeout(100)
    labels = page.evaluate("[...document.querySelectorAll('.pk-sheet:not(.pk-leaving) [data-a]')].map(b => b.textContent)")
    ok(labels == ["Back up first", "Delete everything", "Cancel"] and not page.evaluate("!!document.querySelector('.pk-alert')"), f"D08 (1.3): as a sheet, every action then Cancel ({labels})")
    ok(answer(lambda: page.click(".pk-sheet [data-a='1']")) == "delete", "D08 (1.3): the sheet gives back the chosen value")
    page.evaluate("o => ask(o)", three)
    ok(answer(lambda: page.evaluate("Parts.closeAll()")) is None, "D08 (1.3): closing the sheet gives back null")
    page.evaluate("ask({ title: 'Delete?', action: 'Delete' })")
    ok(answer(lambda: page.click(".pk-sheet [data-a='yes']")) is True, "D08: without actions the sheet gives back true")
    page.evaluate("ask({ title: 'Delete?', action: 'Delete' })")
    ok(answer(lambda: page.evaluate("Parts.closeAll()")) is False, "D08: without actions closing the sheet gives back false")
    page.evaluate("Kit.set('Confirm (D08)', 0)")
    # the gallery's three-button alert in light, dark and Reduce Motion, at normal speed
    scroll_to(page, "#p48")
    page.evaluate("Parts.motion.setSpeed(1)")
    for look in (0, 1):
        for reduced in (0, 1):
            label = f"48 (1.3) · {'dark' if look else 'light'}{' · Reduce Motion' if reduced else ''}"
            page.evaluate(f"Kit.set('Look', {look})")
            page.evaluate(f"Kit.set('Motion', {2 if reduced else 0})")
            page.wait_for_timeout(150)
            page.click("#o-dlg3")
            page.wait_for_timeout(450)
            st = page.evaluate("""() => { const g = document.querySelector('.pk-alert.pk-on'); if (!g) return null; const c = getComputedStyle(g);
              const bs = [...g.querySelectorAll('.pk-alert-btn')].map(b => getComputedStyle(b));
              return { op: +c.opacity, scale: c.scale, n: bs.length, bg: bs.map(b => b.backgroundColor), fg: bs.map(b => b.color) }; }""")
            ok(st and st["op"] > 0.99 and st["n"] == 3, f"{label}: the gallery's alert opens with three buttons")
            if st:
                ok(st["scale"] == ("none" if reduced else "1"), f"{label}: {'no scaling, only a fade' if reduced else 'settles at full size'} ({st['scale']})")
                ok(len(set(st["bg"])) == 3 and all(st["bg"][i] != st["fg"][i] for i in range(3)), f"{label}: three distinct buttons with readable text")
            page.locator(".kit-screen").screenshot(path=str(SHOTS / f"alert-actions-{'dark' if look else 'light'}{'-reduced' if reduced else ''}.png"))
            page.click(".pk-alert [data-a='1']")
            ok(gone(page, ".pk-alert") and "Deleted everything" in page.inner_text(".pk-toast"), f"{label}: Delete everything closes it and the gallery gets 'delete'")
            page.evaluate("Parts.closeAll()")
    page.evaluate("Kit.set('Look', 0)"); page.evaluate("Kit.set('Motion', 0)")


@behaviour
def pinned(page):
    page.evaluate("Parts.motion.setSpeed(1)")
    # 45 submenus (D11): on for this menu in the gallery
    scroll_to(page, "#p45"); page.click("#o-sub"); page.wait_for_timeout(300)
    page.click(".pk-menu .pk-menu-item >> nth=0"); page.wait_for_timeout(400)
    r = page.evaluate("({ sub: !!document.querySelector('.pk-submenu.pk-on'), recede: getComputedStyle(document.querySelector('.pk-menu.pk-recede') || document.body).scale })")
    ok(r["sub"] and r["recede"] == "0.971", f"45/D11: a submenu opens over its menu, which recedes to 0.971 ({r})")
    page.click(".pk-submenu .pk-menu-item >> nth=3"); page.wait_for_timeout(450)
    ok(page.evaluate("!document.querySelector('.pk-menu') && document.querySelector('.pk-toast').textContent.includes('Sort by: Size')"), "45: picking in the submenu closes both and returns the item")
    # 50 glass appearing and leaving (D12)
    scroll_to(page, "#p50"); page.click("#mzBtn"); page.wait_for_timeout(60)
    anim = page.evaluate("(() => { const g = document.querySelector('#mzslot .pk-btn'); return g ? g.getAnimations().length : -1; })()")
    page.wait_for_timeout(450)
    gone1 = page.evaluate("document.querySelectorAll('#mzslot .pk-btn').length")
    page.click("#mzBtn"); page.wait_for_timeout(60)
    anim2 = page.evaluate("document.querySelector('#mzslot .pk-btn').getAnimations().length")
    ok(anim > 0 and gone1 == 0 and anim2 > 0, f"50/D12: named glass leaves and appears with its animation ({anim}, {gone1}, {anim2})")
    # 52 finger glint and drag (D13)
    scroll_to(page, "#p52"); page.wait_for_timeout(400)
    x, y = center(page, "#pad")
    page.mouse.move(x, y); page.mouse.down(); page.wait_for_timeout(200); page.mouse.move(x + 40, y + 10); page.wait_for_timeout(200)
    r = page.evaluate("(() => { const p = document.querySelector('#pad'), g = p.querySelector('.pk-glint'); return { g: g ? getComputedStyle(g).opacity : null, tx: parseFloat(p.style.getPropertyValue('--pk-tx')) || 0 }; })()")
    page.mouse.up()
    ok(r["g"] == "1" and 0 < r["tx"] <= 4, f"52/D13: a glint follows the finger and the button leans a few points ({r})")
    # all three off: submenus inline, appearing at once, no glint
    page.evaluate("Kit.set('Pinned parts (D11–D13)', 1)"); page.wait_for_timeout(500)
    scroll_to(page, "#p45"); page.click("#o-sub"); page.wait_for_timeout(300)
    r = page.evaluate("({ labels: document.querySelectorAll('.pk-menu .pk-menu-label').length, items: document.querySelectorAll('.pk-menu .pk-menu-item').length })")
    page.evaluate("Parts.closeAll()"); page.wait_for_timeout(400)
    ok(r == {"labels": 2, "items": 7}, f"D11 off: submenu items show inline under their labels ({r})")
    scroll_to(page, "#p50"); page.click("#mzBtn"); page.wait_for_timeout(40)
    off_gone = page.evaluate("document.querySelectorAll('#mzslot .pk-btn').length")
    page.click("#mzBtn"); page.wait_for_timeout(40)
    off_anim = page.evaluate("document.querySelector('#mzslot .pk-btn').getAnimations().filter(a => a.playState === 'running').length")
    ok(off_gone == 0 and off_anim == 0, f"D12 off: glass appears and leaves at once ({off_gone}, {off_anim})")
    scroll_to(page, "#p52"); x, y = center(page, "#pad")
    page.mouse.move(x, y); page.mouse.down(); page.mouse.move(x + 40, y + 10); page.wait_for_timeout(100)
    r = page.evaluate("(() => { const p = document.querySelector('#pad'), g = p.querySelector('.pk-glint'); return { g: g ? getComputedStyle(g).opacity : '0', tx: p.style.getPropertyValue('--pk-tx') }; })()")
    page.mouse.up()
    ok(r["g"] == "0" and r["tx"] == "", f"D13 off: no glint and no lean ({r})")


@behaviour
def one_element(page):
    # (47) the demo element with its own timing: only it rises slower, the switch gives it the kit's, and the demo's
    # own differences are exactly what it sets (the way an app's test checks its list, one decision per line)
    want = {"setting sheet.withStops": "demo", "setting sheet.growsToFull": "demo", "setting sheet.fullScreen": "demo",
            "setting menu.submenus": "demo", "setting glass.appear": "demo", "setting press.glint": "demo"}
    keys = page.evaluate("Parts.differences().map(d => d.key)")
    ok(sorted(keys) == sorted(want), f"the demo's differences are exactly its list ({keys})")
    scroll_to(page, "#p47")
    def rise(btn):
        page.click(btn)
        page.wait_for_function("document.querySelector('.pk-actions.pk-on')")
        page.wait_for_timeout(50)
        t = page.evaluate("getComputedStyle(document.querySelector('.pk-actions')).transitionDuration")
        k = page.evaluate("Parts.differences().map(d => d.key).filter(k => k.startsWith('element'))")
        page.evaluate("Parts.closeAll()")
        page.wait_for_timeout(450)
        left = page.evaluate("document.querySelectorAll('.pk-actions').length")
        page.wait_for_timeout(700)
        return t, k, left, page.evaluate("document.querySelectorAll('.pk-actions').length")
    t0, k0, l0, g0 = rise("#o-as")
    t1, k1, l1, g1 = rise("#o-as-slow")
    ok(t0 == "0.35s" and t1 == "0.9s", f"only the slow action sheet rises over 900 ms ({t0}, {t1})")
    ok(l0 == 0 and l1 == 1 and g1 == 0, f"the code waits for the element's own timing before removing it ({l0}, {l1}, {g1})")
    ok(k0 == [] and k1 == ["element Slow action sheet › --dur-rise"], f"differences list the element while it's open ({k1})")
    x, y = center(page, "#slowSw")
    page.mouse.click(x, y)
    page.wait_for_timeout(450)
    t2, k2, _, _ = rise("#o-as-slow")
    ok(t2 == "0.35s" and k2 == [], f"the switch gives it the kit's timing again ({t2}, {k2})")
    # Reduce Motion: the slow one only fades, in the short fade
    page.evaluate("Kit.set('Motion', 2)")
    page.mouse.click(x, y)
    page.wait_for_timeout(300)
    page.click("#o-as-slow")
    page.wait_for_function("document.querySelector('.pk-actions.pk-on')")
    tr = page.evaluate("getComputedStyle(document.querySelector('.pk-actions')).translate")
    page.evaluate("Parts.closeAll()")
    page.wait_for_timeout(250)
    ok(tr in ("none", "0px", "0px 0px") and page.evaluate("document.querySelectorAll('.pk-actions').length") == 0,
       f"Reduce Motion: an element's own timing brings back no movement ({tr})")
    page.evaluate("Kit.set('Motion', 0)")
    # reading timings from each element stays quick: a sheet and a menu open in a few milliseconds
    r = page.evaluate("""() => { const t = []; for (let i = 0; i < 5; i++) {
      let a = performance.now(); const s = Parts.sheet({ html: '<p>x</p>', style: '--dur-leave: 500ms' }); t.push(['sheet', performance.now() - a]); s.close();
      a = performance.now(); const m = Parts.menu(document.querySelector('#moreBtn'), [{ label: 'A' }, { label: 'B' }]); t.push(['menu', performance.now() - a]); m.close(); }
      const a = performance.now(); Parts.differences(); return { t, diff: performance.now() - a }; }""")
    worst = max(x[1] for x in r["t"])
    print(f"  opening a sheet or menu: at most {worst:.1f} ms; Parts.differences() on the whole gallery: {r['diff']:.0f} ms")
    ok(worst < 40, f"opening a sheet or menu stays quick ({worst:.1f} ms)")


@behaviour
def settings_both_ways(page):
    page.evaluate("Parts.motion.setSpeed(0)")
    # sheet lists: a name not listed gets no stops, can't grow and isn't a cover
    r = page.evaluate("""(() => { const a = Parts.sheet({ key: 'other', html: '<p>x</p>' }); const g = a.grow(); const st = a.stop; const cov = !!document.querySelector('.pk-cover'); a.close();
      const b = Parts.sheet({ key: 'grows', html: '<p>x</p>' }); const g2 = b.grow(); b.close(); return { g, st, cov, g2 }; })()""")
    ok(r == {"g": False, "st": "fit", "cov": False, "g2": True}, f"D09/D10: only listed sheets get stops, grow or open as covers ({r})")
    # timing.hold: a shorter hold opens the menu sooner
    page.evaluate("Parts.settings({ timing: { hold: 300 } })")
    scroll_to(page, "#p46")
    x, y = center(page, "#ctxList .pk-hold >> nth=0")
    page.mouse.move(x, y); page.mouse.down(); page.wait_for_timeout(420)
    early = page.evaluate("!!document.querySelector('.pk-menu')")
    page.mouse.up()
    page.evaluate("Parts.closeAll(); Parts.settings({ timing: { hold: 700 } })")
    ok(early, "timing.hold: the hold time is one number")
    # Reduce Motion: no movement (no press growth), fades only
    page.evaluate("Kit.set('Motion', 2)")
    scroll_to(page, "#p12")
    x, y = center(page, "#p12 .pk-circle")
    page.mouse.move(x, y); page.mouse.down(); page.wait_for_timeout(30)
    sc = page.evaluate("getComputedStyle(document.querySelector('#p12 .pk-circle')).scale")
    page.mouse.up()
    ok(sc in ("none", "1"), f"Reduce Motion: glass buttons don't grow ({sc})")
    ok(page.evaluate("document.documentElement.classList.contains('motion-reduced')"), "Reduce Motion: html.motion-reduced is set")
    page.evaluate("Kit.set('Motion', 0)")


# ------------------------------------------------------------------------------------------------ 4b. the bubble (1.4)
BAR4 = "document.querySelector('#p4 .pk-tabbar')"


def bstate(page, bar=BAR4):
    return page.evaluate(f"Parts.bubble.state({bar})")


def tab_center(page, sel, i):
    b = page.locator(sel + " .pk-tab").nth(i).bounding_box()
    return b["x"] + b["width"] / 2, b["y"] + b["height"] / 2


def settle(page, bar=BAR4, ms=2500):
    page.wait_for_function(f"!Parts.bubble.state({bar}).up", timeout=ms)


@behaviour
def bubble_up_only_while_touched(page):
    page.evaluate("Parts.motion.setSpeed(1)")
    scroll_to(page, "#p4")
    ok(page.evaluate("Parts.lens.ok"), "bubble: WebGL started once for the page's tab bars")
    rest = page.evaluate(f"(() => {{ const c = Parts.lens.canvas; return {{ shown: !!c.isConnected && getComputedStyle(c).visibility === 'visible', cls: {BAR4}.classList.contains('pk-bubbling') }}; }})()")
    ok(rest == {"shown": False, "cls": False}, f"bubble: at rest the canvas is hidden and the tabs are the real ones ({rest})")
    x, y = tab_center(page, "#p4", 0)
    page.mouse.move(x, y); page.mouse.down(); page.wait_for_timeout(700)
    st = bstate(page)
    up = page.evaluate(f"(() => {{ const c = Parts.lens.canvas, b = {BAR4}; return {{ vis: getComputedStyle(c).visibility, cls: b.classList.contains('pk-bubbling'), tabs: getComputedStyle(b.querySelector('.pk-tab')).visibility, here: c.parentElement === b.parentElement || c.parentElement === b.offsetParent }}; }})()")
    ok(st["up"] and st["mode"] == "webgl" and st["lift"] > 0.95, f"bubble: touched, it rises on WebGL ({st.get('mode')}, lift {st.get('lift')})")
    ok(up == {"vis": "visible", "cls": True, "tabs": "hidden", "here": True}, f"bubble: the canvas shows over this bar and draws its tabs ({up})")
    w = st["bubble"]["w"] - page.evaluate(f"{BAR4}.querySelector('.pk-tab').offsetWidth")
    ok(abs(w - 27) < 1.5, f"bubble: one tab's width plus 27 pt ({w:.1f})")
    ok(st["bar"]["sx"] > 1.04 and st["swell"] > 0.9, f"bubble: the bar swells while touched ({st['bar']})")
    page.mouse.up()
    settle(page)
    after = page.evaluate(f"(() => {{ const c = Parts.lens.canvas, b = {BAR4}; return {{ vis: getComputedStyle(c).visibility, cls: b.classList.contains('pk-bubbling'), tf: b.style.transform, tabs: getComputedStyle(b.querySelector('.pk-tab')).visibility }}; }})()")
    ok(after == {"vis": "hidden", "cls": False, "tf": "", "tabs": "visible"}, f"bubble: let go, it settles and the canvas hides again ({after})")
    ok(page.evaluate("document.querySelectorAll('.pk-lens').length") == 1, "bubble: one canvas for the whole page")


@behaviour
def bubble_cost(page):
    page.evaluate("Parts.motion.setSpeed(1)")
    scroll_to(page, "#p4")
    x0, y = tab_center(page, "#p4", 0); x3, _ = tab_center(page, "#p4", 3)
    res = {}
    for busy in (False, True):
        if busy:
            page.evaluate("window.__busy = true; (function spin() { if (!window.__busy) return; const e = performance.now() + 8; while (performance.now() < e) {} requestAnimationFrame(spin); })(); 0")
        page.evaluate("Parts.lens.stats({ reset: true })")
        page.mouse.move(x0, y); page.mouse.down()
        for k in range(3):
            drag(page, x0, y, x3, y, steps=14, release=False)
            drag(page, x3, y, x0, y, steps=14, release=False)
        page.mouse.up(); settle(page)
        res[busy] = page.evaluate("Parts.lens.stats()")
        page.evaluate("window.__busy = false; 0")
    for busy, r in res.items():
        label = "with a busy page" if busy else "alone"
        print(f"  bubble cost {label}: {r['frames']} frames, {r['avg']:.2f} ms average, {r['max']:.2f} ms longest")
        ok(r["frames"] > 20 and r["draws"] == r["frames"] and r["worst"] == 1, f"bubble: one draw a frame {label} ({r})")
        ok(r["avg"] < 2, f"bubble: its script costs under 2 ms a frame {label} ({r['avg']} ms)")


@behaviour
def bubble_half_accent(page):
    page.evaluate("Parts.motion.setSpeed(0)")
    scroll_to(page, "#p4")
    # the recolour on its own: with the rim's bending off on this bar, the split is exactly at the bubble's edge
    page.evaluate(f"{BAR4}.style.cssText += ';--pk-bubble-band: 0px; --pk-bubble-strength: 0px'; 0")
    bar = page.evaluate(f"(() => {{ const b = {BAR4}, t = b.querySelectorAll('.pk-tab'); return {{ tw: t[0].offsetWidth, s2: t[2].offsetLeft + t[2].offsetWidth / 2, x: b.getBoundingClientRect().left, s: b.getBoundingClientRect().width / b.offsetWidth }}; }})()")
    x, y = tab_center(page, "#p4", 1)
    page.mouse.move(x, y); page.mouse.down()
    # the bubble's right edge on the middle of tab 3's icon
    hw = (bar["tw"] + 27) / 2
    tx = bar["x"] + (bar["s2"] - hw) * bar["s"]
    drag(page, x, y, tx, y, steps=6, release=False)
    page.wait_for_timeout(120)
    st = bstate(page)
    bb = st["bubble"]
    left, top = bar["s2"] - bar["tw"] / 2, 6
    px = page.evaluate(f"Parts.bubble.pixels({BAR4}, {left}, {top}, {bar['tw']}, 34)")

    def edge(x, y):  # how far outside the bubble's capsule a point is (negative inside)
        hw, hh = bb["w"] / 2, bb["h"] / 2
        r = min(hw, hh)
        qx, qy = abs(x - bb["x"]) - hw + r, abs(y - bb["y"]) - hh + r
        return (max(qx, 0) ** 2 + max(qy, 0) ** 2) ** 0.5 + min(max(qx, qy), 0) - r
    acc_l = acc_r = dark_l = dark_r = 0
    for j, row in enumerate(px):
        for i, (r, g, b, a) in enumerate(row):
            xx, yy = left + i + 0.5, top + j + 0.5
            e = edge(xx, yy)
            if a < 140 or abs(e) < 2:
                continue
            accent = b > 150 and b > r + 70
            dark = r < 90 and g < 90 and b < 90
            if e < 0:
                acc_l += accent; dark_l += dark
            else:
                acc_r += accent; dark_r += dark
    page.mouse.up()
    print(f"  half an icon: accent {acc_l} / {acc_r}, normal {dark_l} / {dark_r} (inside / outside the bubble)")
    ok(acc_l > 15 and dark_r > 15, f"bubble: the part of the icon under the bubble is accent and the rest normal ({acc_l}, {dark_r})")
    ok(acc_r <= max(2, acc_l // 20) and dark_l <= max(2, dark_r // 20), f"bubble: no accent outside it, no normal colour inside it ({acc_r}, {dark_l})")


@behaviour
def bubble_landing(page):
    page.evaluate("Parts.motion.setSpeed(1)")
    scroll_to(page, "#p4")
    events = "window.__ch = []; document.querySelector('#p4 .pk-tabbar').addEventListener('pk:change', e => window.__ch.push(e.detail.index)); 0"
    page.evaluate(events)
    # a tap on another tab: the bubble travels there, and the pick follows
    x, y = tab_center(page, "#p4", 3)
    page.mouse.move(x, y); page.mouse.down(); page.wait_for_timeout(16); page.mouse.up()
    sel = page.evaluate(f"[...{BAR4}.querySelectorAll('.pk-tab')].map(t => t.getAttribute('aria-selected'))")
    page.wait_for_timeout(60)
    mid = bstate(page)
    page.wait_for_timeout(500)
    end = bstate(page)
    slots = end["slots"]
    ok(sel == ["false", "false", "false", "true"], f"bubble: a tap picks the tab at once, with aria-selected ({sel})")
    ok(slots[0] + 10 < mid["x"] < slots[3] - 5, f"bubble: a tap travels from the picked tab to the tapped one ({mid['x']:.1f} on the way to {slots[3]:.1f})")
    ok(abs(end["x"] - slots[3]) < 1.5, f"bubble: it lands on the tapped tab ({end['x']:.1f})")
    settle(page)
    # a drag let go between tabs lands on the nearest one
    x0, y = tab_center(page, "#p4", 3); x1, _ = tab_center(page, "#p4", 1); x2, _ = tab_center(page, "#p4", 2)
    drag(page, x0, y, x1 + (x2 - x1) * 0.3, y, steps=12)
    page.wait_for_timeout(600)
    end = bstate(page)
    sel = page.evaluate(f"[...{BAR4}.querySelectorAll('.pk-tab')].map(t => t.getAttribute('aria-selected'))")
    ok(sel == ["false", "true", "false", "false"] and abs(end["x"] - slots[1]) < 1.5, f"bubble: a drag lands on the nearest tab ({sel}, {end['x']:.1f})")
    ok(page.evaluate("window.__ch") == [3, 1], f"bubble: pk:change fires once for each new pick ({page.evaluate('window.__ch')})")
    settle(page)


@behaviour
def bubble_jiggle(page):
    page.evaluate("Parts.motion.setSpeed(1)")
    scroll_to(page, "#p4")
    x0, y = tab_center(page, "#p4", 0); x3, _ = tab_center(page, "#p4", 3)
    page.evaluate("window.__jig = []; (function rec() { const s = Parts.bubble.state(document.querySelector('#p4 .pk-tabbar')); if (s.up && s.lift > 0.97) window.__jig.push([s.jiggle.height, s.jiggle.width, s.jiggle.speed]); window.__jr = requestAnimationFrame(rec); })(); 0")
    def run(steps, pause):
        page.evaluate("window.__jig = []; 0")
        page.mouse.move(x0, y); page.mouse.down(); page.wait_for_timeout(260)
        for i in range(1, steps + 1):
            page.mouse.move(x0 + (x3 - x0) * i / steps, y); page.wait_for_timeout(pause)
        page.wait_for_timeout(500)
        page.mouse.up(); settle(page)
        return page.evaluate("window.__jig")
    slow, fast = run(40, 25), run(5, 16)
    lo = lambda j: min([h for h, w, s in j] or [0])
    hi = lambda j: max([h for h, w, s in j] or [0])
    print(f"  jiggle: slow drag squashes {lo(slow):.2f} pt, fast {lo(fast):.2f} pt; fast bounces {hi(fast):.2f} pt")
    ok(lo(fast) < lo(slow) - 0.5 and lo(fast) < -2, f"bubble: a faster drag squashes it more ({lo(slow):.2f}, {lo(fast):.2f})")
    ok(hi(fast) > 1, f"bubble: let go of a squash, it bounces taller ({hi(fast):.2f})")
    ok(all(abs(h + w) < 1e-6 for h, w, s in fast + slow), "bubble: the width mirrors the height (wider when flat, narrower when tall)")
    page.evaluate("Parts.settings({ tabBar: { bubble: { mirror: false } } }); 0")
    off = run(5, 16)
    page.evaluate("Parts.settings({ tabBar: { bubble: { mirror: true } } }); cancelAnimationFrame(window.__jr); 0")
    ok(any(abs(h + w) > 0.2 for h, w, s in off), "bubble: with mirror off, the width follows its own two values")


@behaviour
def bubble_fallbacks(page):
    page.evaluate("Parts.motion.setSpeed(1)")
    # folded or searching: no bubble
    scroll_to(page, "#p5")
    page.click("#foldBtn"); page.wait_for_timeout(50)
    r = page.evaluate("""(() => { const b = document.querySelector('#foldDemo .pk-tabbar'), t = b.querySelector('.pk-tab'), r = t.getBoundingClientRect();
      b.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerId: 31, button: 0, clientX: r.left + 5, clientY: r.top + 5 }));
      const up = Parts.bubble.state(b).up; window.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerId: 31 })); document.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerId: 31 })); return up; })()""")
    page.click("#foldBtn")
    ok(r is False, "bubble: none while the bar is folded")
    scroll_to(page, "#p6"); page.click("#p6 .pk-search-circle"); page.wait_for_timeout(50)
    r = page.evaluate("""(() => { const b = document.querySelector('#p6 .pk-tabbar'), r = b.getBoundingClientRect();
      b.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerId: 32, button: 0, clientX: r.left + 30, clientY: r.top + 30 }));
      const up = Parts.bubble.state(b).up; document.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerId: 32 })); return up; })()""")
    page.click("#p6 .pk-search-close")
    ok(r is False, "bubble: none while searching")
    # Reduce Motion: no jiggle, swell, stretch, rise or moving anchor; it appears and travels on the 100 ms fade
    page.evaluate("Kit.set('Motion', 2)")
    scroll_to(page, "#p4")
    x0, y = tab_center(page, "#p4", 0); x3, _ = tab_center(page, "#p4", 3)
    page.evaluate("window.__rm = []; (function rec() { const s = Parts.bubble.state(document.querySelector('#p4 .pk-tabbar')); if (s.up) window.__rm.push([s.jiggle.height, s.bar ? s.bar.sx : 1, s.bar ? s.bar.y : 0, s.anchor.x, s.lift]); window.__rr = requestAnimationFrame(rec); })(); 0")
    page.mouse.move(x0, y); page.mouse.down()
    for i in range(1, 6):
        page.mouse.move(x0 + (x3 - x0) * i / 5, y - 12 * i); page.wait_for_timeout(16)
    page.wait_for_timeout(200)
    st = bstate(page)
    page.mouse.up(); settle(page)
    rm = page.evaluate("cancelAnimationFrame(window.__rr); window.__rm")
    ok(st["reduced"] and all(h == 0 for h, *_ in rm) and all(abs(sx - 1) < 1e-6 and abs(by) < 1e-6 for _, sx, by, *_ in rm),
       f"Reduce Motion: no jiggle, swell, stretch or rise ({rm[-1] if rm else None})")
    ok(len({round(a, 3) for *_, a, l in rm}) == 1, "Reduce Motion: the anchor doesn't move")
    x1, _ = tab_center(page, "#p4", 1)
    page.mouse.click(x1, y)
    page.wait_for_timeout(250)
    st = bstate(page)
    ok(abs(st["x"] - st["slots"][1]) < 1 and st["lift"] > 0.99, f"Reduce Motion: a tap travels and appears on the short fade, well before a spring would ({st['x']:.1f}, lift {st['lift']:.2f})")
    settle(page)
    page.evaluate("Kit.set('Motion', 0)")
    # Reduce transparency: the CSS bubble, solid
    page.evaluate("Kit.set('Reduce transparency', 1)")
    page.mouse.move(x0, y); page.mouse.down(); page.wait_for_timeout(350)
    r = page.evaluate(f"""(() => {{ const b = {BAR4}, h = b.offsetParent, bub = h.querySelector('.pk-bubble-css'), acc = h.querySelector('.pk-bubble-row.pk-accent');
      const want = getComputedStyle(b).getPropertyValue('--pk-bubble-solid').trim();
      return {{ st: Parts.bubble.state(b), lens: getComputedStyle(Parts.lens.canvas).visibility, bg: bub && getComputedStyle(bub).backgroundColor, want,
        clip: acc && getComputedStyle(acc).clipPath.startsWith('inset('), copies: h.querySelectorAll('.pk-bubble-row .pk-tab').length, accent: acc && getComputedStyle(acc.querySelector('.pk-tab')).color, ac: getComputedStyle(b).getPropertyValue('--accent').trim() }}; }})()""")
    page.mouse.up(); settle(page)
    ok(r["st"]["mode"] == "css" and r["st"]["solid"] and r["lens"] == "hidden", f"Reduce transparency: the CSS bubble, no canvas ({r['st'].get('mode')}, {r['lens']})")
    ok(r["bg"] in ("rgb(255, 255, 255)", "rgba(255, 255, 255, 1)") and r["clip"] and r["copies"] == 8, f"Reduce transparency: a solid bubble with the accent copy cut to it ({r['bg']}, {r['clip']}, {r['copies']})")
    left = page.evaluate(f"{BAR4}.offsetParent.querySelectorAll('.pk-bubble-css, .pk-bubble-row').length")
    ok(left == 0, f"Reduce transparency: the CSS bubble is cleared away after ({left})")
    page.evaluate("Kit.set('Reduce transparency', 0)")
    # tabBar.bubble off: 1.3's highlight, exactly
    page.evaluate("Kit.set('Tab bar bubble', 1)")
    page.evaluate("Parts.motion.setSpeed(0)")
    x2, _ = tab_center(page, "#p4", 2)
    page.mouse.move(x2, y); page.mouse.down(); page.wait_for_timeout(30)
    r = page.evaluate(f"""(() => {{ const b = {BAR4}, k = b.querySelector('.pk-tab-ind'), t = b.querySelectorAll('.pk-tab')[2];
      return {{ live: k.classList.contains('pk-live'), under: t.classList.contains('pk-under'), bx: k.style.getPropertyValue('--pk-bx'), want: ((k.offsetWidth + 12) / k.offsetWidth).toFixed(3),
        bubbling: b.classList.contains('pk-bubbling'), up: Parts.bubble.state(b).up, lens: getComputedStyle(Parts.lens.canvas).visibility }}; }})()""")
    page.mouse.up(); page.wait_for_timeout(50)
    ok(r["live"] and r["under"] and r["bx"] == r["want"] and not r["bubbling"] and not r["up"] and r["lens"] == "hidden",
       f"tabBar.bubble off: the 1.3 highlight turns to glass, swells 12 × 8 pt and grows the icon; no bubble ({r})")
    ok(page.evaluate(f"{BAR4}.querySelectorAll('.pk-tab')[2].getAttribute('aria-selected')") == "true", "tabBar.bubble off: a tap still picks")
    page.evaluate("Kit.set('Tab bar bubble', 0)")


@behaviour
def bubble_tab_counts(page):
    # 2 and 6 tabs (a badge on one): the bubble is one tab's width plus 27 pt, and the badge keeps its colour in the picture
    page.evaluate("Parts.motion.setSpeed(0)")
    scroll_to(page, "#p4")
    for n in (2, 6):
        page.evaluate(f"""(() => {{ const st = document.querySelector('#p4 .gal-stage'), d = document.createElement('div'); d.className = 'pk-dock pk-inline'; d.id = 'tc';
          d.innerHTML = '<nav class="pk-tabbar pk-glass" data-name="Tab bar"><span class="pk-tab-ind"></span>' + Array.from({{ length: {n} }}, (_, i) => '<button class="pk-tab' + (i ? '' : ' on') + '"><svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="8"/></svg><span>T' + (i + 1) + '</span>' + (i === {n} - 1 ? '<span class="pk-badge">3</span>' : '') + '</button>').join('') + '</nav>';
          st.append(d); 0; }})()""")
        page.wait_for_timeout(60)
        bar = "document.querySelector('#tc .pk-tabbar')"
        x, y = tab_center(page, "#tc", n - 1)
        page.mouse.move(x, y); page.mouse.down(); page.wait_for_timeout(150)
        st = bstate(page, bar)
        tw = page.evaluate(f"{bar}.querySelector('.pk-tab').offsetWidth")
        badge = page.evaluate(f"(() => {{ const b = {bar}, r = b.getBoundingClientRect(), k = b.querySelector('.pk-badge').getBoundingClientRect(), s = r.width / b.offsetWidth; return [(k.left - r.left) / s, (k.top - r.top) / s, k.width / s, k.height / s]; }})()")
        px = page.evaluate(f"Parts.bubble.pixels({bar}, {badge[0]}, {badge[1]}, {badge[2]}, {badge[3]})")
        page.mouse.up(); page.wait_for_timeout(200)
        sel = page.evaluate(f"[...{bar}.querySelectorAll('.pk-tab')].findIndex(t => t.getAttribute('aria-selected') === 'true')")
        page.evaluate("document.querySelector('#tc').remove(); 0")
        ok(st["up"] and abs(st["bubble"]["w"] - tw - 27) < 1 and abs(st["x"] - st["slots"][n - 1]) < 1, f"bubble: {n} tabs, one tab's width plus 27 pt, over the tapped tab ({st.get('bubble')}, {tw})")
        ok(sel == n - 1, f"bubble: {n} tabs, the tap picks the last tab ({sel})")
        red = sum(1 for row in px for (r, g, b, a) in row if a > 150 and r > 180 and g < 120 and b < 120)
        ok(red > 20, f"bubble: a badge keeps its own colour in the lens ({red} red points)")


# ------------------------------------------------------------------------------------------------ 4c. 1.5: lag and kit fixes
SEL4 = f"[...{BAR4}.querySelectorAll('.pk-tab')].map(t => t.getAttribute('aria-selected') === 'true')"


def ptr(page, kind, x, y, pid=51, target="document"):
    """one pointer event at a page point, sent the way a finger's would be (down on the element, the rest on document)"""
    page.evaluate(f"""(() => {{ const el = {target} === document ? document : {target};
      el.dispatchEvent(new PointerEvent('{kind}', {{ bubbles: true, cancelable: true, pointerId: {pid}, pointerType: 'touch', isPrimary: true, button: 0, buttons: {0 if kind in ('pointerup', 'pointercancel') else 1}, clientX: {x}, clientY: {y} }})); }})()""")


@behaviour
def bubble_picture_once(page):
    # the picture is made once (warmed up when the page is idle), and never again going to and from any tab, even one
    # whose own colour changes when picked (as an app's first tab can)
    page.evaluate("Parts.motion.setSpeed(1)")
    scroll_to(page, "#p4")
    page.wait_for_function(f"Parts.bubble.state({BAR4}).warm >= 1", timeout=4000)
    st = bstate(page)
    ok(st["builds"] == 1 and not st["up"], f"1.5: the lens warms up when the page is idle, the picture made before any touch ({st.get('builds')}, warm {st.get('warm')})")
    page.add_style_tag(content="#p4 .pk-tab:first-of-type.on { color: rgb(0, 122, 255) !important; }")
    for i in (0, 2, 0, 1, 3, 0):
        x, y = tab_center(page, "#p4", i)
        page.mouse.click(x, y); page.wait_for_timeout(30)
        settle(page)
    st = bstate(page)
    ok(st["builds"] == 1, f"1.5: no picture rebuilt going to and from the first tab or any other ({st['builds']} builds)")
    ok(page.evaluate(SEL4) == [True, False, False, False], "1.5: the taps still picked each tab")
    # a change the picture shows (the accent) still makes it again, once
    page.evaluate(f"{BAR4}.style.setProperty('--accent', 'rgb(255, 45, 85)'); 0")
    x, y = tab_center(page, "#p4", 1)
    page.mouse.click(x, y); settle(page)
    page.evaluate(f"{BAR4}.style.removeProperty('--accent'); 0")
    ok(bstate(page)["builds"] == 2, f"1.5: a new accent colour makes the picture again ({bstate(page)['builds']})")


@behaviour
def bubble_cancel_and_flick(page):
    page.evaluate("Parts.motion.setSpeed(1)")
    scroll_to(page, "#p4")
    x0, y = tab_center(page, "#p4", 0); x2, _ = tab_center(page, "#p4", 2); x3, _ = tab_center(page, "#p4", 3)
    # a drag that the system cancels goes back to the tab it started on: the pick and the bubble
    ptr(page, "pointerdown", x0, y, target=f"{BAR4}.querySelector('.pk-tab')")
    for i in range(1, 9):
        ptr(page, "pointermove", x0 + (x2 - x0) * i / 8, y); page.wait_for_timeout(16)
    page.wait_for_timeout(80)
    ptr(page, "pointercancel", x2, y)
    page.wait_for_timeout(700)
    st = bstate(page)
    ok(page.evaluate(SEL4) == [True, False, False, False], f"1.5: a cancelled drag keeps the tab it started on ({page.evaluate(SEL4)})")
    ok(abs(st["x"] - st["slots"][0]) < 1.5, f"1.5: a cancelled drag's bubble goes back to that tab ({st['x']:.1f})")
    settle(page)
    # a quick flick lifted before the next frame lands under the finger, not where the bubble was aiming
    ptr(page, "pointerdown", x0, y, pid=52, target=f"{BAR4}.querySelector('.pk-tab')")
    page.wait_for_timeout(40)
    page.evaluate(f"""(() => {{ const o = {{ bubbles: true, pointerId: 52, pointerType: 'touch', isPrimary: true, clientY: {y} }};
      [0.3, 0.7, 1].forEach(f => document.dispatchEvent(new PointerEvent('pointermove', Object.assign({{ clientX: {x0} + ({x3} - {x0}) * f, buttons: 1 }}, o))));
      document.dispatchEvent(new PointerEvent('pointerup', Object.assign({{ clientX: {x3} }}, o))); }})()""")
    page.wait_for_timeout(700)
    ok(page.evaluate(SEL4) == [False, False, False, True], f"1.5: a quick flick lands on the tab under the finger ({page.evaluate(SEL4)})")
    settle(page)
    # tabBar.bubble off (1.3's highlight): a cancelled drag goes back too
    page.evaluate("Kit.set('Tab bar bubble', 1)")
    ptr(page, "pointerdown", x3, y, pid=53, target=f"{BAR4}.querySelectorAll('.pk-tab')[3]")
    for i in range(1, 9):
        ptr(page, "pointermove", x3 + (x0 - x3) * i / 8, y, pid=53); page.wait_for_timeout(16)
    ptr(page, "pointercancel", x0, y, pid=53)
    page.wait_for_timeout(100)
    ok(page.evaluate(SEL4) == [False, False, False, True], f"1.5: without the bubble a cancelled drag keeps its tab too ({page.evaluate(SEL4)})")
    page.evaluate("Kit.set('Tab bar bubble', 0)")


@behaviour
def bubble_context_lost(page):
    page.evaluate("Parts.motion.setSpeed(1)")
    scroll_to(page, "#p4")
    page.wait_for_function(f"Parts.bubble.state({BAR4}).warm >= 1", timeout=4000)
    page.evaluate("window.__lc = Parts.lens.gl().getExtension('WEBGL_lose_context'); 0")
    ok(page.evaluate("!!window.__lc"), "1.5: WEBGL_lose_context is there to test with")
    page.evaluate(f"Parts.bubble.hold({BAR4}, true)"); page.wait_for_timeout(200)
    page.evaluate("__lc.loseContext(); 0")
    page.wait_for_function("Parts.lens.lost", timeout=2000); page.wait_for_timeout(50)
    st = bstate(page)
    ok(not st["up"], f"1.5: a lost context ends the live bubble at once (up {st['up']})")
    page.evaluate(f"Parts.bubble.hold({BAR4}, false)")
    x1, y = tab_center(page, "#p4", 1)
    page.mouse.move(x1, y); page.mouse.down(); page.wait_for_timeout(200)
    mid = bstate(page)
    page.mouse.up(); settle(page)
    ok(mid["up"] and mid["mode"] == "css", f"1.5: while it's lost, a touch uses the CSS bubble ({mid.get('mode')})")
    builds = bstate(page)["builds"]
    page.evaluate("__lc.restoreContext(); 0")
    page.wait_for_function("!Parts.lens.lost && Parts.lens.gen === 1", timeout=3000); page.wait_for_timeout(300)
    x2, _ = tab_center(page, "#p4", 2)
    page.mouse.move(x2, y); page.mouse.down(); page.wait_for_timeout(500)
    st = bstate(page)
    px = page.evaluate(f"Parts.bubble.pixels({BAR4}, {st['bubble']['x'] - 10}, {st['bubble']['y'] - 10}, 20, 20)") if st.get("bubble") else None
    page.mouse.up(); settle(page)
    seen = sum(1 for row in (px or []) for p in row if p[3] > 100)
    ok(st["up"] and st["mode"] == "webgl", f"1.5: when the context comes back, the bubble is on WebGL again ({st.get('mode')})")
    ok(seen > 100, f"1.5: and the lens draws it again ({seen} points drawn)")
    ok(bstate(page)["builds"] == builds + 1, f"1.5: the picture was made again once for the new context ({builds} → {bstate(page)['builds']})")


@behaviour
def bubble_ends_with_its_bar(page):
    page.evaluate("Parts.motion.setSpeed(1)")
    scroll_to(page, "#p4")
    def held_then(js, label):
        page.evaluate(f"Parts.bubble.hold({BAR4}, true)"); page.wait_for_timeout(150)
        was = bstate(page)["up"]
        page.evaluate(js); page.wait_for_timeout(120)
        st = bstate(page)
        tf = page.evaluate(f"{BAR4}.style.transform")
        page.evaluate(f"Parts.bubble.hold({BAR4}, false)"); page.wait_for_timeout(50)
        ok(was and not st["up"] and tf == "", f"1.5: the bubble ends {label} ({was}, {st['up']}, {tf!r})")
    held_then(f"{BAR4}.closest('.pk-dock').classList.add('pk-searching'); 0", "when Search opens")
    page.evaluate(f"{BAR4}.closest('.pk-dock').classList.remove('pk-searching'); 0")
    held_then("window.dispatchEvent(new Event('resize')); 0", "on a resize or turn")
    held_then("Object.defineProperty(document, 'hidden', { configurable: true, get: () => true }); document.dispatchEvent(new Event('visibilitychange')); delete document.hidden; 0", "when the page is hidden")
    # the bar taken off the page
    page.evaluate(f"window.__b4 = {BAR4}; window.__p4 = __b4.parentElement; window.__n4 = __b4.nextSibling; 0")
    page.evaluate("Parts.bubble.hold(__b4, true)"); page.wait_for_timeout(150)
    page.evaluate("__b4.remove(); 0"); page.wait_for_timeout(120)
    gone_ = page.evaluate("!Parts.bubble.state(__b4).up && getComputedStyle(Parts.lens.canvas).visibility === 'hidden'")
    page.evaluate("Parts.bubble.hold(__b4, false); __p4.insertBefore(__b4, __n4); 0")
    ok(gone_, "1.5: the bubble ends when its bar leaves the page")


@behaviour
def escape_and_dim(page):
    page.evaluate("Parts.motion.setSpeed(1)")
    page.evaluate("Parts.sheet({ title: 'One', html: '<p>one</p>' }); 0"); page.wait_for_timeout(400)
    page.evaluate("Parts.sheet({ title: 'Two', html: '<p>two</p>' }); 0"); page.wait_for_timeout(400)
    page.evaluate("window.__esc = 0; document.addEventListener('keydown', e => { if (e.key === 'Escape') window.__esc++; }); 0")
    page.keyboard.press("Escape"); page.wait_for_timeout(600)
    n = page.evaluate("document.querySelectorAll('.pk-sheet').length")
    ok(n == 1 and page.evaluate("window.__esc") == 0, f"1.5: Escape closes one overlay and stops there ({n} left open, {page.evaluate('window.__esc')} later listeners)")
    page.keyboard.press("Escape"); page.wait_for_timeout(50)
    pe = page.evaluate("[...document.querySelectorAll('.pk-dim')].map(d => d.classList.contains('pk-on') + ':' + getComputedStyle(d).pointerEvents)")
    ok(pe and all(x == "false:none" for x in pe), f"1.5: a dim fading out stops catching taps ({pe})")
    page.wait_for_timeout(600)
    page.keyboard.press("Escape")
    ok(page.evaluate("window.__esc") == 1, "1.5: with nothing open, Escape goes on to the page")


@behaviour
def bars_start_in_place(page):
    page.evaluate("Parts.motion.setSpeed(1)")
    where = page.evaluate("""async () => {
      const host = document.createElement('div');
      host.style.cssText = 'position:fixed;left:20px;top:300px;width:320px;z-index:999';
      document.body.append(host);
      const cls = { seg: ['pk-seg', 'pk-seg-ind', ''], tab: ['pk-tabbar', 'pk-tab-ind', 'pk-tab'] };
      const html = (kind, on, own) => `<div class="${cls[kind][0]}"${own === undefined ? '' : ` style="--pk-n:4;--pk-i:${own}"`}><span class="${cls[kind][1]}"></span>` +
        [0, 1, 2, 3].map((i) => `<button class="${cls[kind][2]}${i === on ? ' on' : ''}">${i}</button>`).join('') + '</div>';
      const at = () => parseFloat(getComputedStyle(host.querySelector('[class$="-ind"]')).translate) || 0;
      const watch = async (n) => { const o = []; for (let i = 0; i < n; i++) { await new Promise(requestAnimationFrame); o.push(at()); } return o; };
      const out = {};
      for (const kind of ['seg', 'tab']) {
        host.innerHTML = html(kind, 2); void host.offsetWidth; out[kind] = await watch(12);
        host.innerHTML = html(kind, 3); void host.offsetWidth; out[kind + 'Again'] = await watch(12);
      }
      host.innerHTML = html('seg', 2); await watch(3);
      Parts.select(host.querySelector('.pk-seg'), 0); out.tap = await watch(40);
      for (const [name, wait] of [['redraw', 0], ['redrawLater', 120]]) {
        host.innerHTML = html('seg', 3); await watch(3);
        Parts.select(host.querySelector('.pk-seg'), 1);
        const before = wait ? await watch(8) : [300];
        host.innerHTML = html('seg', 1); void host.offsetWidth;
        out[name] = [before[before.length - 1], ...await watch(40)];
      }
      await new Promise((r) => setTimeout(r, 400));
      host.innerHTML = html('seg', 3); out.later = await watch(3);
      host.innerHTML = html('seg', 2, 0); void host.offsetWidth; out.own = await watch(3);
      host.remove();
      return out;
    }""")
    for k, want, what in (("seg", 200, "a segmented control just drawn"), ("segAgain", 300, "one drawn again on another segment"),
                          ("tab", 200, "a tab bar just drawn"), ("tabAgain", 300, "a tab bar drawn again on another tab")):
        ok(all(v == want for v in where[k]), f"1.5.1: {what} has its highlight on the pick from the first frame ({where[k][:4]})")
    ok(any(5 < v < 195 for v in where["tap"]) and where["tap"][-1] < 5, f"1.5.1: picking another segment still slides ({[round(v) for v in where['tap'][:6]]})")
    for k in ("redraw", "redrawLater"):
        v = where[k]
        ok(v[1] > 110 and abs(v[1] - v[0]) < 75 and max(v) <= 301 and abs(v[-1] - 100) < 5, f"1.5.1: drawn again just after a pick, the slide carries on ({k}: {[round(x) for x in v[:6]]})")
    ok(all(v == 300 for v in where["later"]), f"1.5.1: drawn again once the slide is over, it's just in place ({where['later']})")
    ok(where["own"][0] < 150, f"1.5.1: a bar drawn with its own --pk-i starts from there ({where['own']})")


FOCUS_KINDS = {
    # each overlay the kit opens: (how it's opened, its selector)
    "41 sheet": ("Parts.sheet({ title: 'T', html: H })", ".pk-sheet"),
    "42 sheet with stops": ("Parts.sheet({ title: 'T', key: 'filters', html: H })", ".pk-sheet"),
    "43 cover": ("Parts.cover({ title: 'T', html: H })", ".pk-cover"),
    "47 action sheet": ("Parts.choices({ title: 'T', actions: [{ label: 'One' }, { label: 'Two', red: true }] })", ".pk-actions"),
    "48 alert": ("Parts.confirm({ title: 'T', message: 'Gone for good.', action: 'Delete' })", ".pk-alert"),
    "48 alert, three buttons": ("Parts.confirm({ title: 'T', message: 'Gone for good.', actions: [{ label: 'One' }, { label: 'Two', red: true }] })", ".pk-alert"),
}
FOCUS_PAGE = """() => {
  window.H = '<p>Some text</p><button id="f-a">A</button><input id="f-b" value="b"><button id="f-c">C</button>';
  const box = document.createElement('div'); box.id = 'f-box'; box.style.cssText = 'position:fixed;left:0;top:0;z-index:50';
  box.innerHTML = '<button id="f-open">Open</button><button id="f-other">Other</button><input id="f-field">'; document.body.append(box);
  document.querySelector('#f-open').addEventListener('click', () => window.opens && window.opens());
  window.at = () => { const a = document.activeElement; return !a || a === document.body ? 'body' : a.id || a.dataset.name || a.className; };
  window.inside = (s) => { const e = document.querySelector(s + ':not(.pk-leaving)'), a = document.activeElement; return !!e && e.contains(a); };
  window.isIt = (s) => document.querySelector(s + ':not(.pk-leaving)') === document.activeElement;
}"""


def tabs(page, sel, key, n=14):
    """Press Tab n times: how many landed inside, and where."""
    seen = []
    for _ in range(n):
        page.keyboard.press(key)
        seen.append(page.evaluate(f"inside('{sel}') ? at() : 'OUT ' + at()"))
    return sum(not s.startswith("OUT") for s in seen), seen


@behaviour
def focus_each_overlay(page):
    """1.6: every overlay takes focus itself, keeps 14 Tabs each way, and gives focus back; tapped and by keyboard."""
    page.evaluate("Parts.motion.setSpeed(0)")
    page.evaluate(FOCUS_PAGE)
    variants = [(k, js, sel, None) for k, (js, sel) in FOCUS_KINDS.items()]
    variants += [("47 as a sheet", FOCUS_KINDS["47 action sheet"][0], ".pk-sheet", {"choices": "sheet"}),
                 ("48 as a sheet", FOCUS_KINDS["48 alert"][0], ".pk-sheet", {"confirm": "sheet"})]
    for name, js, sel, setting in variants:
        if setting:
            page.evaluate("s => { Parts.settings(s); }", setting)
        page.evaluate(f"window.opens = () => {{ {js}; }}; 0")
        for how in ("tap", "key"):
            label = f"1.6 · {name} · {how}"
            if how == "tap":
                page.click("#f-open")
            else:
                page.focus("#f-open"); page.keyboard.press("Enter")
            ok(page.evaluate(f"isIt('{sel}')"), f"{label}: focus goes to the overlay itself ({page.evaluate('at()')})")
            a = page.evaluate(f"""(() => {{ const e = document.querySelector('{sel}:not(.pk-leaving)'), d = e.getAttribute('aria-describedby');
              return {{ modal: e.getAttribute('aria-modal'), role: e.getAttribute('role'), name: e.getAttribute('aria-label'), says: d && document.getElementById(d).textContent, ring: getComputedStyle(e).outlineStyle }}; }})()""")
            ok(a["modal"] == "true" and a["name"] == "T" and a["ring"] == "none" and a["role"] in ("dialog", "alertdialog"), f"{label}: modal, named, no ring ({a})")
            if name.startswith("48"):
                ok(a["says"] == "Gone for good.", f"{label}: the alert's message is read out ({a['says']})")
            n1, s1 = tabs(page, sel, "Tab")
            n2, s2 = tabs(page, sel, "Shift+Tab")
            ok(n1 == 14 and len(set(s1)) > 1, f"{label}: 14 Tabs stay inside ({n1}: {s1})")
            ok(n2 == 14 and len(set(s2)) == len(set(s1)), f"{label}: 14 Shift+Tabs stay inside ({n2}: {s2})")
            page.keyboard.press("Escape")
            ok(page.evaluate("at()") == "f-open", f"{label}: focus goes back to what opened it ({page.evaluate('at()')})")
            ok(gone(page, sel) and page.evaluate("at()") == "f-open", f"{label}: and stays there once it's gone")
        if setting:
            page.evaluate("Parts.settings({ choices: 'actionSheet', confirm: 'alert' }); 0")
    # Shift+Tab straight after opening goes to the last thing in it
    page.evaluate("window.opens = () => { Parts.sheet({ title: 'T', html: H }); }; 0"); page.click("#f-open")
    page.keyboard.press("Shift+Tab")
    ok(page.evaluate("at()") == "f-c", f"1.6: Shift+Tab from the sheet itself goes to its last button ({page.evaluate('at()')})")
    # Enter as it opens presses nothing
    page.evaluate("Parts.closeAll()"); page.wait_for_timeout(100)
    page.evaluate("window.got = 'pending'; Parts.confirm({ title: 'T' }).then(v => { window.got = v; }); 0")
    page.keyboard.press("Enter"); page.wait_for_timeout(50)
    ok(page.evaluate("window.got") == "pending", "1.6: Enter as an alert opens can't press its red button")
    page.evaluate("Parts.closeAll()")
    # a tap leaves no ring on the opener as it gets focus back; a keyboard does
    page.evaluate("Parts.closeAll()"); page.wait_for_timeout(100)
    page.click("#f-open"); page.click(".pk-sheet .pk-sheet-close")
    r = page.evaluate("[at(), getComputedStyle(document.activeElement).outlineStyle]")
    page.focus("#f-open"); page.keyboard.press("Enter"); page.keyboard.press("Escape")
    r2 = page.evaluate("[at(), getComputedStyle(document.activeElement).outlineStyle]")
    ok(r == ["f-open", "none"] and r2[0] == "f-open" and r2[1] != "none", f"1.6: focus given back shows a ring only with a keyboard ({r}, {r2})")
    # how the overlay is marked is taken off as it closes
    left = page.evaluate("(() => { const c = Parts.sheet({ title: 'T', html: H }); c.close(); return ['aria-modal', 'data-pk-held'].filter(k => c.el.hasAttribute(k)); })()")
    ok(left == [], f"1.6: a closing overlay is no longer modal ({left})")


@behaviour
def focus_openers(page):
    """1.6: who gets focus back: an opener redrawn meanwhile, one a browser didn't focus, a field, one the app chose."""
    page.evaluate("Parts.motion.setSpeed(0)")
    page.evaluate(FOCUS_PAGE)
    redraw = "document.querySelector('#f-other').outerHTML = '<button id=\"f-other\" data-new=\"1\">Other</button>'"
    # opener as a function: redrawn while it's open, in onClose, and just after
    for when in ("open", "onClose", "after", "later"):
        page.evaluate(f"document.querySelector('#f-other').removeAttribute('data-new'); window.c = Parts.sheet({{ title: 'T', html: H, opener: () => document.querySelector('#f-other'), onClose: () => {{ if ('{when}' === 'onClose') {redraw}; }} }}); 0")
        if when == "open":
            page.evaluate(redraw)
        page.evaluate(f"c.close(); if ('{when}' === 'after') Promise.resolve().then(() => {{ {redraw}; }}); 0")
        if when == "later":
            page.wait_for_timeout(10); page.evaluate(redraw)
        page.wait_for_timeout(450)
        r = page.evaluate("[at(), document.activeElement.dataset.new]")
        ok(r == ["f-other", "1"], f"1.6: an opener redrawn ({when}) still gets focus back ({r})")
    # opener as an element; and one the page can't use until the app's onClose
    page.evaluate("window.c = Parts.sheet({ title: 'T', html: H, opener: document.querySelector('#f-other') }); c.close(); 0")
    ok(page.evaluate("at()") == "f-other", "1.6: opener can be an element")
    page.evaluate("window.box = document.querySelector('#f-box'); box.inert = true; window.c = Parts.sheet({ title: 'T', html: H, opener: document.querySelector('#f-other'), onClose: () => { box.inert = false; } }); c.close(); 0")
    page.wait_for_timeout(50)
    ok(page.evaluate("at()") == "f-other", f"1.6: an opener the app frees in onClose gets focus ({page.evaluate('at()')})")
    # a browser that doesn't focus a tapped button (Safari): the last tapped, not a field focused earlier
    page.evaluate("document.querySelector('#f-open').addEventListener('mousedown', e => e.preventDefault()); window.opens = () => { window.c = Parts.sheet({ title: 'T', html: H }); }; document.activeElement.blur()")
    page.click("#f-open")
    ok(page.evaluate("Parts.focus.tapped && Parts.focus.tapped.id") == "f-open", "1.6: Parts.focus.tapped is what was last tapped")
    page.keyboard.press("Escape")
    ok(page.evaluate("at()") == "f-open", f"1.6: a tapped button that never had focus gets it back ({page.evaluate('at()')})")
    page.focus("#f-field"); page.click("#f-open"); page.keyboard.press("Escape")
    ok(page.evaluate("at()") == "f-open", f"1.6: and before a field that had focus earlier ({page.evaluate('at()')})")
    # the app has moved focus itself: left alone, straight away and later
    page.click("#f-open"); page.evaluate("document.querySelector('#f-field').focus(); c.close(); 0"); page.wait_for_timeout(450)
    ok(page.evaluate("at()") == "f-field", f"1.6: focus the app has moved is left there ({page.evaluate('at()')})")
    page.click("#f-open"); page.evaluate("c.close(); document.querySelector('#f-field').focus(); 0"); page.wait_for_timeout(450)
    ok(page.evaluate("at()") == "f-field", f"1.6: also when it moves it just after ({page.evaluate('at()')})")
    # nothing to give it back to: no focus left in what's gone
    page.evaluate("window.c = Parts.sheet({ title: 'T', html: H, opener: () => null }); c.close(); 0")
    ok(page.evaluate("at()") == "body", f"1.6: with no opener, focus just leaves ({page.evaluate('at()')})")


@behaviour
def focus_stacked(page):
    """1.6: overlays over overlays. The newest holds focus and hands back to the one under it."""
    page.evaluate("Parts.motion.setSpeed(0)")
    page.evaluate(FOCUS_PAGE)
    page.evaluate("window.opens = () => { window.one = Parts.sheet({ title: 'One', html: H }); document.querySelector('#f-a').addEventListener('click', () => window.next()); }; 0")
    second = {
        "alert": ("Parts.confirm({ title: 'Two' })", ".pk-alert"),
        "action sheet": ("Parts.choices({ title: 'Two', actions: [{ label: 'One' }] })", ".pk-actions"),
        "cover": ("Parts.cover({ title: 'Two', html: '<button>x</button>' })", ".pk-cover"),
        "sheet": ("Parts.sheet({ title: 'Two', name: 'Two', html: '<button>x</button>' })", ".pk-sheet[data-name=Two]"),
    }
    for name, (js, sel) in second.items():
        page.evaluate(f"window.next = () => {{ {js}; }}; 0")
        page.click("#f-open"); page.click("#f-a")
        n, s = tabs(page, sel, "Tab")
        ok(n == 14, f"1.6: {name} over a sheet: 14 Tabs stay in the newest ({n}: {s})")
        page.keyboard.press("Escape")
        ok(page.evaluate("at()") == "f-a", f"1.6: {name} over a sheet hands back to the button in the sheet ({page.evaluate('at()')})")
        page.wait_for_timeout(450)
        n, s = tabs(page, ".pk-sheet", "Tab")
        ok(n == 14 and page.evaluate("one.el.getAttribute('aria-modal')") == "true", f"1.6: after the {name}, the sheet holds focus again ({n}: {s})")
        page.keyboard.press("Escape")
        ok(page.evaluate("at()") == "f-open", f"1.6: and then the page's button ({page.evaluate('at()')})")
        page.wait_for_timeout(450)
    # the button in the sheet redrawn while the alert is up: focus goes to the sheet, not the page
    page.evaluate("window.next = () => { Parts.confirm({ title: 'Two' }); }; 0")
    page.click("#f-open"); page.click("#f-a"); page.evaluate("one.body.innerHTML = H; 0"); page.keyboard.press("Escape"); page.wait_for_timeout(450)
    ok(page.evaluate("isIt('.pk-sheet')"), f"1.6: with its button gone, focus waits on the sheet ({page.evaluate('at()')})")
    page.evaluate("Parts.closeAll()"); page.wait_for_timeout(450)
    # the sheet closed from under the alert: the alert keeps focus, then the page's button gets it
    page.click("#f-open"); page.click("#f-a"); page.evaluate("one.close(); 0"); page.wait_for_timeout(450)
    ok(page.evaluate("inside('.pk-alert')"), f"1.6: a sheet closed from under an alert leaves focus in the alert ({page.evaluate('at()')})")
    page.keyboard.press("Escape")
    ok(page.evaluate("at()") == "f-open", f"1.6: which then gives it to what opened the sheet ({page.evaluate('at()')})")
    page.wait_for_timeout(450)
    # all at once
    page.click("#f-open"); page.click("#f-a"); page.evaluate("Parts.closeAll()"); page.wait_for_timeout(450)
    ok(page.evaluate("at()") == "f-open", f"1.6: closeAll() ends on the page's button ({page.evaluate('at()')})")
    # one after another: the second gives back to what opened the first
    page.evaluate("window.next = () => { one.close(); Parts.sheet({ title: 'Two', html: H }); }; 0")
    page.click("#f-open"); page.click("#f-a"); page.wait_for_timeout(450)
    ok(page.evaluate("isIt('.pk-sheet')"), f"1.6: a sheet that takes another's place holds focus ({page.evaluate('at()')})")
    page.keyboard.press("Escape"); page.wait_for_timeout(450)
    ok(page.evaluate("at()") == "f-open", f"1.6: and gives it back to the page's button ({page.evaluate('at()')})")
    # a menu or popover over a sheet isn't held (they wait for arrow keys): its rows stay reachable, as before 1.6
    for js, sel in (("Parts.menu(document.querySelector('#f-a'), [{ label: 'M1' }, { label: 'M2' }])", ".pk-menu"), ("Parts.popover(document.querySelector('#f-a'), '<button>P</button>')", ".pk-popover")):
        page.evaluate(f"window.next = () => {{ window.two = {js}; }}; 0")
        page.click("#f-open"); page.click("#f-a")
        modal = page.evaluate("one.el.hasAttribute('aria-modal')")
        n, s = tabs(page, sel, "Tab", 6)
        ok(not modal and n > 0, f"1.6: {sel} over a sheet can be reached ({modal}, {s})")
        page.evaluate("two.close()"); page.wait_for_timeout(450)
        n, s = tabs(page, ".pk-sheet", "Tab")
        ok(n == 14 and page.evaluate("one.el.getAttribute('aria-modal')") == "true", f"1.6: the sheet holds focus again after {sel} ({n}: {s})")
        page.evaluate("Parts.closeAll()"); page.wait_for_timeout(450)


@behaviour
def focus_hold_own(page):
    """1.6: Parts.focus.hold for an app's own overlay, and what Tab does with fields, radios and hidden things."""
    page.evaluate("Parts.motion.setSpeed(0)")
    page.evaluate(FOCUS_PAGE)
    page.evaluate("""() => { const d = window.own = document.createElement('div'); d.id = 'own'; d.style.cssText = 'position:fixed;left:0;top:60px;z-index:60;background:#fff';
      d.innerHTML = '<button id="o1">1</button><button disabled>off</button><button style="display:none">none</button><button style="visibility:hidden">hid</button><button tabindex="-1" id="skip">skip</button>' +
        '<input id="o2" value="abc"><input type="radio" name="r" id="r1"><input type="radio" name="r" id="r2" checked><input type="radio" name="r" id="r3">';
      document.body.append(d); }""")
    page.focus("#f-other")
    page.evaluate("window.letGo = Parts.focus.hold(own, { opener: () => document.querySelector('#f-other'), name: 'Mine' }); 0")
    a = page.evaluate("[at(), own.getAttribute('aria-modal'), own.getAttribute('role'), own.getAttribute('aria-label'), getComputedStyle(own).outlineStyle]")
    ok(a == ["own", "true", "dialog", "Mine", "none"], f"1.6: Parts.focus.hold holds an app's own overlay ({a})")
    n, s = tabs(page, "#own", "Tab", 6)
    ok(s == ["o1", "o2", "r2"] * 2, f"1.6: Tab stops at what can be used, once for a radio group, and wraps ({s})")
    n, s = tabs(page, "#own", "Shift+Tab", 6)
    ok(s == ["o2", "o1", "r2"] * 2, f"1.6: and backwards ({s})")
    page.click("#skip"); page.keyboard.press("Tab")
    ok(page.evaluate("at()") == "o2" and page.evaluate("getSelection().toString()") == "abc", f"1.6: from something Tab skips, it carries on from there, and selects a field's text ({page.evaluate('at()')})")
    page.evaluate("letGo(); letGo(); 0")
    a = page.evaluate("[at(), own.hasAttribute('aria-modal'), own.hasAttribute('tabindex'), own.hasAttribute('data-pk-held')]")
    ok(a == ["f-other", False, False, False], f"1.6: letting go gives focus back and leaves the overlay as it was ({a})")
    # a field the app has already put focus in keeps it, before and after
    page.click("#f-open"); page.evaluate("document.querySelector('#o2').focus(); window.letGo = Parts.focus.hold(own); 0")
    here = page.evaluate("at()"); page.evaluate("letGo(); 0")
    ok(here == "o2" and page.evaluate("at()") == "f-open", f"1.6: an app's field keeps the focus it was given ({here}, then {page.evaluate('at()')})")
    page.evaluate("window.opens = () => { window.c = Parts.sheet({ title: 'T', html: H }); document.querySelector('#f-b').focus(); }; 0"); page.click("#f-open"); page.wait_for_timeout(450)
    here = page.evaluate("at()"); page.keyboard.press("Escape")
    ok(here == "f-b" and page.evaluate("at()") == "f-open", f"1.6: also in the kit's own sheet ({here}, then {page.evaluate('at()')})")
    # redrawn by the app (a new element held before the old one lets go), then taken off the page without letting go
    page.focus("#f-other")
    page.evaluate("""() => { const a = Parts.focus.hold(own, { opener: document.querySelector('#f-other') }); const n = own.cloneNode(true); own.replaceWith(n); window.own = n;
      window.letGo = Parts.focus.hold(n, { opener: document.querySelector('#f-other') }); a(); }""")
    page.wait_for_timeout(450)
    ok(page.evaluate("inside('#own')"), f"1.6: an overlay redrawn by its app keeps holding focus ({page.evaluate('at()')})")
    page.evaluate("own.remove()"); page.focus("#f-open"); page.keyboard.press("Tab")
    ok(page.evaluate("at()") == "f-other", f"1.6: one taken off the page no longer catches Tab ({page.evaluate('at()')})")


@behaviour
def sheet_rise(page):
    """1.6: a sheet that fits its content rises from below the screen over time; under Reduce Motion it only fades."""
    watch = """(o) => new Promise(done => { const app = document.querySelector('#app').getBoundingClientRect(), c = Parts.sheet(o), out = [], t0 = performance.now();
      const step = () => { const r = c.el.getBoundingClientRect(); out.push([Math.round(performance.now() - t0), Math.round(app.bottom - r.top), +getComputedStyle(c.el).opacity]);
        if (performance.now() - t0 < 900) requestAnimationFrame(step); else { c.close(); done(out); } }; step(); })"""
    page.evaluate("Parts.motion.setSpeed(1)")
    for name, o in {"41 fitted": {"title": "T", "html": "<p>Some text</p><p>More</p>"}, "42 fitted, can grow": {"title": "T", "key": "grows", "html": "<p>Some text</p><p>More</p>"},
                    "41 with its own transition kept": {"title": "T", "html": "<p>x</p>", "style": "--dur-rise: 600ms"}}.items():
        r = page.evaluate(watch, o)
        end = r[-1][1]
        moving = [v for t, v, _ in r if 0 < v < end - 3]
        ok(r[0][1] <= 1, f"1.6: {name}: starts below the screen ({r[:3]})")
        ok(len(moving) >= 4 and end > 80, f"1.6: {name}: rises over several frames ({[v for _, v, _ in r[:12]]} to {end})")
        page.wait_for_timeout(450)
    page.evaluate("Parts.motion.setReduced(true)")
    r = page.evaluate(watch, {"title": "T", "html": "<p>Some text</p>"})
    ok(len({v for _, v, _ in r}) == 1 and r[0][2] < 0.5 and r[-1][2] == 1, f"1.6: Reduce Motion: in place, only a fade ({r[:4]})")
    page.evaluate("Parts.motion.setReduced(null)")


def bubble_no_webgl(browser, url):
    print("Bubble without WebGL")
    vp, mobile, dev = DEVICES["iphone"]
    ctx = browser.new_context(viewport=vp, device_scale_factor=2, has_touch=True, is_mobile=True)
    ctx.add_init_script("""(() => { const g = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (t, o) { return /^webgl/.test(t) ? null : g.call(this, t, o); }; })()""")
    page = ctx.new_page()
    page.errors = []
    page.on("pageerror", lambda e: page.errors.append(str(e)))
    page.on("console", lambda m: page.errors.append(m.text) if m.type == "error" else None)
    page.goto(url)
    page.wait_for_function("window.Kit && window.Parts && document.querySelector('#wrap .gal-sub')")
    page.evaluate("Parts.motion.setSpeed(1)")
    ok(page.evaluate("Parts.lens.ok") is False, "no WebGL: the lens says so, once, at start-up")
    scroll_to(page, "#p4")
    x0, y = tab_center(page, "#p4", 0); x2, _ = tab_center(page, "#p4", 2)
    page.mouse.move(x0, y); page.mouse.down(); page.wait_for_timeout(300)
    drag(page, x0, y, x2, y, steps=10, release=False); page.wait_for_timeout(200)
    r = page.evaluate(f"""(() => {{ const b = {BAR4}, h = b.offsetParent, bub = h.querySelector('.pk-bubble-css'), acc = h.querySelector('.pk-bubble-row.pk-accent');
      return {{ st: Parts.bubble.state(b), bg: bub && getComputedStyle(bub).backgroundColor, clip: acc && getComputedStyle(acc).clipPath }}; }})()""")
    page.locator(".kit-screen").screenshot(path=str(SHOTS / "bubble-css.png"))
    page.mouse.up(); page.wait_for_timeout(700)
    ok(r["st"]["mode"] == "css" and not r["st"]["solid"] and r["bg"] and "0.6" in r["bg"], f"no WebGL: the CSS bubble, see-through ({r['st'].get('mode')}, {r['bg']})")
    ok(r["clip"] and r["clip"].startswith("inset("), f"no WebGL: the accent copy is cut to the bubble ({r['clip']})")
    sel = page.evaluate(f"[...{BAR4}.querySelectorAll('.pk-tab')].map(t => t.getAttribute('aria-selected'))")
    ok(sel == ["false", "false", "true", "false"], f"no WebGL: the drag still picks ({sel})")
    screen_state(page, "no WebGL")
    ctx.close()


def bubble_looks(browser, url, shots):
    print("Bubble looks")
    for device in DEVICES:
        page = open_demo(browser, url, device)
        page.evaluate("Parts.motion.setSpeed(1)")
        for look in (0, 1):
            page.evaluate(f"Kit.set('Look', {look})")
            scroll_to(page, "#p4")
            page.wait_for_timeout(100)
            page.evaluate(f"Parts.bubble.hold({BAR4}, true)")
            page.wait_for_timeout(450)
            st = bstate(page)
            label = f"bubble · {device} · {'dark' if look else 'light'}"
            ok(st["up"] and st["mode"] == "webgl" and st["lift"] > 0.97, f"{label}: up on WebGL ({st.get('mode')})")
            # the overhang just above the bar: light frost in light, the dark glass colour in dark
            bx = st["bubble"]["x"]
            top = st["bar"]["y"] - 1.6
            px = page.evaluate(f"Parts.bubble.pixels({BAR4}, {bx - 6}, {top}, 12, 1)")[0]
            lum = sum((p[0] + p[1] + p[2]) / 3 for p in px) / len(px)
            ok((lum > 170) if not look else (lum < 120), f"{label}: the overhang uses the look's colour (brightness {lum:.0f})")
            page.locator("#p4 .gal-stage").screenshot(path=str(shots / f"bubble-{device}-{'dark' if look else 'light'}.png"))
            screen_state(page, label)
            page.evaluate(f"Parts.bubble.hold({BAR4}, false)")
            settle(page)
            # a tap still picks in this size (the scaled frame on iPad)
            x, y = tab_center(page, "#p4", 1 + look)
            page.mouse.click(x, y); page.wait_for_timeout(500)
            sel = page.evaluate(f"[...{BAR4}.querySelectorAll('.pk-tab')].findIndex(t => t.getAttribute('aria-selected') === 'true')")
            ok(sel == 1 + look, f"{label}: a tap picks the tab under the finger ({sel})")
            settle(page)
        page.evaluate("Kit.set('Look', 0)")
        page.context.close()


SHOTS = KIT / "shots"


def main():
    global SHOTS
    shots = pathlib.Path(sys.argv[1] if len(sys.argv) > 1 else KIT / "shots").resolve()
    shots.mkdir(parents=True, exist_ok=True)
    SHOTS = shots
    static()
    subprocess.run([sys.executable, str(KIT / "tools/bundle.py")], check=True, stdout=subprocess.DEVNULL)
    srv = serve(KIT)
    base = f"http://127.0.0.1:{srv.server_address[1]}/"
    url = base + "dist/parts-gallery.html"
    with sync_playwright() as pw:
        browser = pw.chromium.launch()
        settings_checks(browser, base)
        differences_checks(browser, base)
        looks(browser, url, shots)
        bubble_looks(browser, url, shots)
        bubble_no_webgl(browser, url)
        print("Behaviours")
        for fn in BEHAVIOURS:
            page = open_demo(browser, url, "iphone")
            try:
                fn(page)
            except Exception as e:  # a broken behaviour is a problem, not a crash
                fail(f"{fn.__name__}: {type(e).__name__}: {str(e).splitlines()[0][:200]}")
            if page.errors:
                fail(f"{fn.__name__}: error: {page.errors[-1]}")
            page.context.close()
        browser.close()
    print(f"\n{len(problems)} problem(s)" if problems else "\nAll checks passed")
    return 1 if problems else 0


if __name__ == "__main__":
    sys.exit(main())
