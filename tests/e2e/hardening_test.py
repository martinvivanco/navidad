"""
Endurecimiento y persistencia (Fase 4), contra el emulador local:
  - La sesión sobrevive a cerrar y volver a abrir el navegador.
  - Dentro de un iframe de otro origen la app no muestra nada interactivo.
  - Los módulos de las secciones se cargan bajo demanda (no en el arranque).
  - Sin conexión, abrir una sección nueva da un mensaje comprensible.
Uso: CHROME_PATH=/usr/bin/google-chrome python3 tests/e2e/hardening_test.py
"""
import os
import sys
import tempfile
from playwright.sync_api import sync_playwright

BASE = os.environ.get("BASE_URL", "http://localhost:8080/navidad/") + "?edicion=prueba-2026"
EMU = os.environ.get("EMULATOR", "http://127.0.0.1:54321")
SUPA = "https://xfpydxgevlmiqpzljgiu.supabase.co"
results = []


def check(cond, msg):
    results.append((bool(cond), msg))
    print(("OK   " if cond else "FAIL ") + msg)


with sync_playwright() as p:
    chrome = os.environ.get("CHROME_PATH")
    # Las comprobaciones de red local de Chrome tratan como «pública» la página
    # simulada que incrusta la app; se desactivan solo en esta prueba.
    args = ["--no-sandbox", "--disable-features=LocalNetworkAccessChecks,BlockInsecurePrivateNetworkRequests,PrivateNetworkAccessForNavigations"]
    browser = p.chromium.launch(executable_path=chrome, args=args) if chrome else p.chromium.launch(args=args[1:])

    def route(ctx):
        ctx.route(f"{SUPA}/**", lambda r, req: r.fulfill(response=r.fetch(url=req.url.replace(SUPA, EMU))))

    # 1 · Persistencia de la sesión entre aperturas del navegador
    ctx = browser.new_context(viewport={"width": 390, "height": 844})
    route(ctx)
    page = ctx.new_page()
    loaded = []
    page.on("request", lambda r: loaded.append(r.url))
    page.goto(BASE)
    page.wait_for_selector("form")
    page.wait_for_timeout(1500)
    lazy = [u for u in loaded if any(v in u for v in ("views/clues.js", "views/memories.js", "views/encounter.js", "views/my-letter.js"))]
    check(not lazy, f"la pantalla de acceso no descarga las secciones de la experiencia {lazy}")
    page.fill("input[type=email]", "prueba.martin@example.com")
    page.fill("input[name=password]", "clave-prueba-martin")
    page.click("button[type=submit]")
    page.wait_for_selector(".home__greeting")
    state_file = os.path.join(tempfile.gettempdir(), "navidad-storage.json")
    ctx.storage_state(path=state_file)
    ctx.close()

    ctx = browser.new_context(viewport={"width": 390, "height": 844}, storage_state=state_file)
    route(ctx)
    page = ctx.new_page()
    page.goto(BASE)
    try:
        page.wait_for_selector(".home__greeting", timeout=10000)
        persisted = True
    except Exception:
        persisted = False
    check(persisted, "la sesión sigue abierta al volver a abrir el navegador")

    # 2 · Carga diferida y comportamiento sin conexión
    requested = []
    page.on("request", lambda r: requested.append(r.url))
    page.wait_for_timeout(5000)  # precarga en reposo
    check(any("views/clues.js" in u for u in requested) or page.evaluate("performance.getEntriesByType('resource').some(e => e.name.includes('views/clues.js'))"),
          "las secciones se descargan en segundo plano tras la primera vista")
    ctx.close()

    ctx = browser.new_context(viewport={"width": 390, "height": 844}, storage_state=state_file)
    route(ctx)
    page = ctx.new_page()
    page.route("**/js/views/memories.js", lambda r: r.abort("internetdisconnected"))
    page.goto(BASE + "#/recuerdo")
    page.wait_for_selector(".gate__card, .toast", timeout=10000)
    text = page.inner_text("body")
    check("perdido momentáneamente la señal" in text, "sin conexión, una sección que no llega muestra el mensaje de los mensajeros")
    check(page.get_by_role("button", name="Reintentar").count() == 1, "y ofrece reintentar")
    ctx.close()

    # 3 · Dentro de un iframe de otro origen
    ctx = browser.new_context(viewport={"width": 800, "height": 900})
    route(ctx)
    page = ctx.new_page()
    # Otro origen (127.0.0.1 ≠ localhost) que incrusta la app en un iframe.
    evil = "http://127.0.0.1:8080/pagina-ajena.html"
    page.route(evil, lambda r: r.fulfill(status=200, content_type="text/html",
               body=f'<html><body><iframe src="{BASE}" width="700" height="800"></iframe></body></html>'))
    page.goto(evil)
    frame = page.frame_locator("iframe")
    try:
        frame.locator("text=Esta experiencia solo se abre directamente").wait_for(timeout=10000)
        framed_ok = True
    except Exception:
        framed_ok = False
    check(framed_ok, "dentro de un iframe ajeno no se muestra el formulario de acceso")
    check(frame.locator("input[type=password]").count() == 0, "ni ningún campo de contraseña")
    ctx.close()
    browser.close()

failed = [m for ok, m in results if not ok]
print(f"\n{len(results) - len(failed)}/{len(results)} comprobaciones superadas")
sys.exit(1 if failed else 0)
