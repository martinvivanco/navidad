"""
Auditoría de calidad (Fase 4) contra el emulador local:

  - Accesibilidad automática con axe-core (WCAG 2.0/2.1/2.2 A y AA) en
    todas las vistas y estados, a 390 px y 1440 px, incluido un diálogo.
  - Responsive: las 9 resoluciones del pliego en todas las vistas:
    sin desbordamiento horizontal y objetivos táctiles de al menos 44 px.
  - Teclado: cada elemento que recibe el foco tiene un indicador visible.
  - Movimiento reducido: ninguna animación dura más de 1 ms.
  - Estabilidad visual: CLS acumulado de cada vista.
  - Capturas de referencia a 360 px y 1440 px.

Requisitos: emulador en 54321, sitio en 8080, Postgres local (ver
tests/local/setup_local.sh) y axe-core en AXE_PATH
(npm i axe-core@4 → node_modules/axe-core/axe.min.js).
Uso: CHROME_PATH=/usr/bin/google-chrome AXE_PATH=... python3 tests/e2e/quality_audit.py
"""
import json
import os
import subprocess
import sys
from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
BASE = os.environ.get("BASE_URL", "http://localhost:8080/navidad/") + "?edicion=prueba-2026"
EMU = os.environ.get("EMULATOR", "http://127.0.0.1:54321")
SUPA = "https://xfpydxgevlmiqpzljgiu.supabase.co"
OUT = os.environ.get("SHOTS_DIR", "/tmp/navidad-quality")
AXE = os.environ.get("AXE_PATH", "/tmp/axe/node_modules/axe-core/axe.min.js")
PSQL = os.environ.get("PSQL", "psql -h /tmp -p 5544 -U postgres -d local").split()
os.makedirs(OUT, exist_ok=True)

RESOLUTIONS = [(320, 568), (360, 800), (390, 844), (412, 915), (768, 1024),
               (1024, 768), (1366, 768), (1440, 900), (1920, 1080)]
AXE_AT = {(390, 844), (1440, 900)}
SHOT_AT = {(360, 800), (1440, 900)}
ALL_ROUTES = ["/", "/acuerdo", "/mi-carta", "/su-carta", "/eleccion", "/pistas", "/encuentro", "/recuerdo", "/clave"]
STATES = [
    ("inicio", [], ALL_ROUTES),
    ("cartas", ["tests/local/fixture_phase3.sql"], ALL_ROUTES),
    ("preparacion", ["tests/local/fixture_phase3.sql", ("tests/local/fixture_complete.sql", "preparation")], ALL_ROUTES),
    ("recuerdo", ["tests/local/fixture_phase3.sql", ("tests/local/fixture_complete.sql", "completed")], ALL_ROUTES),
]

findings = {"axe": [], "overflow": [], "targets": [], "focus": [], "motion": [], "cls": []}
counts = {"pages": 0, "axe_runs": 0}


def run_sql_file(item):
    path, stage = (item, None) if isinstance(item, str) else item
    cmd = PSQL + ["-q", "-v", "ON_ERROR_STOP=1"] + (["-v", f"stage={stage}"] if stage else []) + ["-f", os.path.join(ROOT, path)]
    subprocess.run(cmd, check=True, capture_output=True)


def reset(fixtures):
    subprocess.run([os.path.join(ROOT, "tests/local/setup_local.sh")], check=True, capture_output=True)
    for item in fixtures:
        run_sql_file(item)


OVERFLOW_JS = "document.documentElement.scrollWidth > window.innerWidth + 1"

TARGETS_JS = """() => {
  const small = [];
  const visible = (el) => el.checkVisibility ? el.checkVisibility({ visibilityProperty: true }) : el.getClientRects().length > 0;
  const inlineInText = (el) => {
    if (getComputedStyle(el).display !== 'inline') return false;
    const p = el.parentElement;
    return p && (p.textContent || '').trim().length > (el.textContent || '').trim().length;
  };
  document.querySelectorAll('button, a[href], summary, input[type=checkbox], input[type=radio], label.choice__card').forEach((el) => {
    if (!visible(el) || el.closest('[aria-hidden="true"]')) return;
    if (el.matches('.choice__input, .skip-link')) return;            // la etiqueta es el objetivo / solo con foco
    if (el.tagName === 'A' && inlineInText(el)) return;               // excepción WCAG: enlace dentro de un texto
    let r = el.getBoundingClientRect();
    if (el.matches('input[type=checkbox]')) {                         // la etiqueta asociada amplía el objetivo
      const label = el.id && document.querySelector(`label[for="${el.id}"]`);
      if (label) { const l = label.getBoundingClientRect(); r = { width: r.width + l.width, height: Math.max(r.height, l.height) }; }
    }
    if (r.width < 43.5 || r.height < 43.5) {
      small.push(`${el.tagName.toLowerCase()}.${(el.className && el.className.baseVal === undefined ? el.className : '').split(' ').join('.')} «${(el.innerText || el.getAttribute('aria-label') || '').trim().slice(0, 30)}» ${Math.round(r.width)}×${Math.round(r.height)}`);
    }
  });
  return small;
}"""

CLS_INIT = """() => { window.__cls = 0; try { new PerformanceObserver((list) => { for (const e of list.getEntries()) if (!e.hadRecentInput) window.__cls += e.value; }).observe({ type: 'layout-shift', buffered: true }); } catch (e) {} }"""


def axe_run(page, label):
    page.add_script_tag(path=AXE)
    result = page.evaluate("""async () => {
      const r = await axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] }, resultTypes: ['violations'] });
      return r.violations.map(v => ({ id: v.id, impact: v.impact, help: v.help, nodes: v.nodes.slice(0, 4).map(n => n.target.join(' ') + ' :: ' + (n.failureSummary || '').split('\\n').slice(1, 2).join('')) }));
    }""")
    counts["axe_runs"] += 1
    for v in result:
        findings["axe"].append({"where": label, **v})


def wait_view(page):
    page.wait_for_selector("h1", timeout=10000)
    page.wait_for_function("document.getElementById('app').getAttribute('aria-busy') === 'false'", timeout=10000)
    page.wait_for_timeout(350)
    if page.locator(".ceremony button").count():
        page.locator(".ceremony button").click()
        page.locator(".ceremony").wait_for(state="detached")


def audit_page(page, label, size):
    counts["pages"] += 1
    if page.evaluate(OVERFLOW_JS):
        findings["overflow"].append(f"{label} @ {size[0]}×{size[1]}")
    small = page.evaluate(TARGETS_JS)
    for s in small:
        findings["targets"].append(f"{label} @ {size[0]}×{size[1]}: {s}")
    if size in AXE_AT:
        axe_run(page, f"{label} @ {size[0]}")
    if size in SHOT_AT:
        page.screenshot(path=os.path.join(OUT, f"{label.strip('/').replace('/', '_').replace(' ', '_') or 'x'}-{size[0]}.png"), full_page=True)


def keyboard_focus(page, label, presses=40):
    seen = set()
    for _ in range(presses):
        page.keyboard.press("Tab")
        info = page.evaluate("""() => { const el = document.activeElement; if (!el || el === document.body) return null;
          const cs = getComputedStyle(el);
          const visible = (cs.outlineStyle !== 'none' && parseFloat(cs.outlineWidth) > 0) || (cs.boxShadow && cs.boxShadow !== 'none');
          return { key: el.tagName + '|' + (el.innerText || el.getAttribute('aria-label') || el.name || '').trim().slice(0, 25), visible }; }""")
        if not info or info["key"] in seen:
            continue
        seen.add(info["key"])
        if not info["visible"]:
            findings["focus"].append(f"{label}: {info['key']}")
    return len(seen)


with sync_playwright() as p:
    chrome = os.environ.get("CHROME_PATH")
    browser = p.chromium.launch(executable_path=chrome, args=["--no-sandbox"]) if chrome else p.chromium.launch()

    def context(reduced=True):
        ctx = browser.new_context(viewport={"width": 390, "height": 844}, bypass_csp=True,
                                  reduced_motion="reduce" if reduced else "no-preference")
        ctx.route(f"{SUPA}/**", lambda r, req: r.fulfill(response=r.fetch(url=req.url.replace(SUPA, EMU))))
        return ctx

    def login(ctx, email, password):
        page = ctx.new_page()
        page.add_init_script(CLS_INIT)
        page.goto(BASE)
        page.wait_for_selector("form")
        page.fill("input[type=email]", email)
        page.fill("input[name=password]", password)
        page.click("button[type=submit]")
        page.wait_for_selector(".home__greeting")
        return page

    # --- Pantallas sin sesión --------------------------------------------
    reset([])
    ctx = context()
    page = ctx.new_page()
    page.add_init_script(CLS_INIT)
    for route in ["/entrar", "/acceso?motivo=caducado", "/privado"]:
        for size in RESOLUTIONS:
            page.set_viewport_size({"width": size[0], "height": size[1]})
            page.goto(BASE + "#" + route)
            page.wait_for_selector("h1")
            page.wait_for_timeout(300)
            audit_page(page, f"sin-sesion{route.split('?')[0]}", size)
    page.goto(BASE + "#/entrar"); page.wait_for_selector("form")
    keyboard_focus(page, "entrar", 12)
    ctx.close()

    # --- Estados del intercambio -----------------------------------------
    for state_name, fixtures, routes in STATES:
        reset(fixtures)
        for who, email, password in (("martin", "prueba.martin@example.com", "clave-prueba-martin"),
                                     ("alison", "prueba.alison@example.com", "clave-prueba-alison")):
            ctx = context()
            page = login(ctx, email, password)
            for route in routes:
                page.goto(BASE + "#" + route)
                wait_view(page)
                cls = page.evaluate("window.__cls || 0")
                if cls > 0.1:
                    findings["cls"].append(f"{state_name}/{who}{route}: CLS {cls:.3f}")
                for size in RESOLUTIONS:
                    page.set_viewport_size({"width": size[0], "height": size[1]})
                    page.wait_for_timeout(120)
                    audit_page(page, f"{state_name}-{who}{route}", size)
                page.set_viewport_size({"width": 390, "height": 844})
            # Teclado en el inicio y en la sección más interactiva del estado
            for route in ("/", "/pistas" if state_name == "preparacion" else "/mi-carta"):
                page.set_viewport_size({"width": 1440, "height": 900})
                page.goto(BASE + "#" + route); wait_view(page)
                keyboard_focus(page, f"{state_name}-{who}{route}")
            # Un diálogo abierto, auditado con axe
            if state_name == "cartas" and who == "martin":
                page.set_viewport_size({"width": 390, "height": 844})
                page.goto(BASE + "#/eleccion"); wait_view(page)
                page.locator(".choice__card").first.click()
                page.get_by_role("button", name="Continuar").click()
                page.wait_for_selector("dialog[open]")
                axe_run(page, "dialogo-eleccion @ 390")
                page.keyboard.press("Escape")
            # Movimiento reducido: ninguna animación larga
            long_anims = page.evaluate("""() => document.getAnimations()
              .filter(a => { const t = a.effect && a.effect.getComputedTiming(); return t && t.duration > 1; })
              .map(a => (a.animationName || a.constructor.name) + ' ' + (a.effect.target && a.effect.target.className))""")
            for a in long_anims:
                findings["motion"].append(f"{state_name}-{who}: {a}")
            ctx.close()

    browser.close()

summary = {k: len(v) for k, v in findings.items()}
with open(os.path.join(OUT, "informe.json"), "w") as fh:
    json.dump({"counts": counts, "summary": summary, "findings": findings}, fh, ensure_ascii=False, indent=2)
print(f"Vistas auditadas: {counts['pages']} · ejecuciones de axe: {counts['axe_runs']}")
for key, items in findings.items():
    print(f"\n[{key}] {len(items)}")
    seen = set()
    for item in items:
        sig = json.dumps({"id": item.get("id"), "nodes": item.get("nodes", [])[:1]}, ensure_ascii=False) if isinstance(item, dict) else item.split(" @ ")[0].split(": ", 1)[-1] if key == "targets" else item
        if sig in seen:
            continue
        seen.add(sig)
        print("  -", json.dumps(item, ensure_ascii=False) if isinstance(item, dict) else item)
sys.exit(1 if any(summary.values()) else 0)
