"""E2E del flujo de autenticación con Supabase simulado.
Requiere: pip install playwright && playwright install chromium (o Chrome instalado).
Uso: sirve el sitio en http://localhost:8080/navidad/ y ejecuta python3 tests/e2e/auth_flow_test.py
"""
import base64, json, time, sys, os
from playwright.sync_api import sync_playwright, expect

BASE = os.environ.get("BASE_URL", "http://localhost:8080/navidad/")
SUPA = "https://xfpydxgevlmiqpzljgiu.supabase.co"
OUT = os.environ.get("SHOTS_DIR", "/tmp/navidad-shots")
os.makedirs(OUT, exist_ok=True)

def b64(d): return base64.urlsafe_b64encode(json.dumps(d).encode()).decode().rstrip("=")
def jwt(sub, exp_in=3600):
    return f'{b64({"alg":"HS256","typ":"JWT"})}.{b64({"sub":sub,"exp":int(time.time())+exp_in,"role":"authenticated","aud":"authenticated"})}.sig'

USERS = {
  "alison@example.com": "aaaaaaaa-0000-4000-8000-000000000002",
  "intruso@example.com": "aaaaaaaa-0000-4000-8000-000000000009",
}
def user(uid, email): return {"id": uid, "aud": "authenticated", "role": "authenticated", "email": email,
                              "app_metadata": {}, "user_metadata": {}, "created_at": "2026-12-01T00:00:00Z"}
def session(uid, email):
    return {"access_token": jwt(uid), "token_type": "bearer", "expires_in": 3600,
            "expires_at": int(time.time()) + 3600, "refresh_token": "rt-" + uid, "user": user(uid, email)}

def state(intro_seen=False):
    return {"authorized": True, "server_now": "2026-12-03T05:00:00Z", "stage": "wishes",
      "exchange": {"id": "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee", "slug": "weihnachten-2026", "title": "El arte de desear",
                   "edition_label": "Weihnachten 2026", "timezone": "America/Lima", "currency": "PEN",
                   "letters_revealed_at": None, "completed_at": None, "celebration_open": False},
      "config": {"version": 2, "celebration_at": "2026-12-27T20:00:00-05:00", "budget_max": 250, "confirmed_at": "x"},
      "me": {"participant_id": "p2", "role": "alison", "display_name": "Alison", "greeting": "Willkommen, meine Liebe", "intro_seen": intro_seen},
      "partner": {"participant_id": "p1", "role": "martin", "display_name": "Martin"},
      "progress": {
        "alison": {"display_name": "Alison", "is_me": True, "config_confirmed": True, "letter_sealed_at": None,
                   "selection_status": "pending", "clues_released": 0, "celebration_confirmed_at": None, "wishes_saved": 2},
        "martin": {"display_name": "Martin", "is_me": False, "config_confirmed": True, "letter_sealed_at": "2026-12-02T10:00:00Z",
                   "selection_status": "pending", "clues_released": 0, "celebration_confirmed_at": None}}}

class Mock:
    def __init__(self): self.calls = []; self.intro_seen = False; self.state_mode = "ok"; self.offline = False; self.temp_password = False; self.slugs = []
    def handle(self, route, request):
        url = request.url; method = request.method
        self.calls.append((method, url.split("?")[0].replace(SUPA, ""), request.post_data))
        if self.offline: return route.abort("internetdisconnected")
        def ok(body, status=200): return route.fulfill(status=status, content_type="application/json",
                                                     headers={"access-control-allow-origin": "*"}, body=json.dumps(body))
        if method == "OPTIONS":
            return route.fulfill(status=200, headers={"access-control-allow-origin": "*", "access-control-allow-headers": "*",
                                                      "access-control-allow-methods": "*"})
        if "/auth/v1/token" in url and "grant_type=password" in url:
            body = json.loads(request.post_data)
            if body["password"] != "una frase muy larga" or body["email"] not in USERS:
                return ok({"code": 400, "error_code": "invalid_credentials", "msg": "Invalid login credentials"}, 400)
            return ok(session(USERS[body["email"]], body["email"]))
        if "/auth/v1/token" in url and "refresh_token" in url:
            return ok({"code": 400, "error_code": "refresh_token_not_found", "msg": "x"}, 400)
        if url.endswith("/auth/v1/user") and method == "GET":
            auth = request.headers.get("authorization", "")
            uid = json.loads(base64.urlsafe_b64decode(auth.split(".")[1] + "==="))["sub"]
            return ok(user(uid, "alison@example.com"))
        if url.endswith("/auth/v1/user") and method == "PUT":
            return ok(user(USERS["alison@example.com"], "alison@example.com"))
        if "/auth/v1/recover" in url: return ok({})
        if "/auth/v1/logout" in url: return route.fulfill(status=204, headers={"access-control-allow-origin": "*"})
        if url.endswith("/rpc/christmas_get_state"):
            auth = request.headers.get("authorization", "")
            uid = json.loads(base64.urlsafe_b64decode(auth.split(".")[1] + "==="))["sub"]
            if self.state_mode == "expired":
                return ok({"code": "PGRST303", "message": "JWT expired"}, 401)
            if uid != USERS["alison@example.com"]:
                return ok({"authorized": False, "reason": "not_participant"})
            self.slugs.append(json.loads(request.post_data)["p_slug"])
            st = state(self.intro_seen); st["me"]["password_change_required"] = self.temp_password
            return ok(st)
        if url.endswith("/rpc/christmas_acknowledge_password_change"):
            self.temp_password = False
            return route.fulfill(status=204, headers={"access-control-allow-origin": "*"})
        if url.endswith("/rpc/christmas_mark_intro_seen"):
            self.intro_seen = True
            return route.fulfill(status=204, headers={"access-control-allow-origin": "*"})
        if "/storage/v1/object/sign/" in url:
            # Retratos de los personajes aún no subidos: Supabase responde 400 «Object not found».
            return ok({"statusCode": "404", "error": "not_found", "message": "Object not found"}, 400)
        return ok({"message": "unmocked " + url}, 404)

results = []
def check(cond, msg):
    results.append((bool(cond), msg)); print(("OK   " if cond else "FAIL ") + msg)

def no_overflow(page):
    return page.evaluate("document.documentElement.scrollWidth <= window.innerWidth")

with sync_playwright() as p:
    chrome = os.environ.get("CHROME_PATH")
    browser = p.chromium.launch(executable_path=chrome, args=["--no-sandbox"]) if chrome else p.chromium.launch()

    def new_page(w=390, h=844, mock=None, reduced=False):
        ctx = browser.new_context(viewport={"width": w, "height": h}, device_scale_factor=2 if w < 800 else 1,
                                  reduced_motion="reduce" if reduced else "no-preference")
        m = mock or Mock()
        ctx.route(f"{SUPA}/**", m.handle)
        pg = ctx.new_page()
        errors = []
        pg.on("pageerror", lambda e: errors.append(str(e)))
        pg.on("console", lambda msg: errors.append(msg.text) if msg.type == "error" and "status of 400" not in msg.text and "WebSocket" not in msg.text and "realtime" not in msg.text.lower() else None)
        return ctx, pg, m, errors

    # 1. Entrada: render, sin desbordamiento, en varias resoluciones
    for (w, h) in [(320, 568), (360, 800), (390, 844), (412, 915), (768, 1024), (1024, 768), (1366, 768), (1440, 900), (1920, 1080)]:
        ctx, pg, m, errs = new_page(w, h, reduced=True)
        pg.goto(BASE)
        pg.wait_for_selector("form")
        check(pg.url.endswith("#/entrar"), f"{w}x{h}: redirige a #/entrar sin sesión")
        check(no_overflow(pg), f"{w}x{h}: sin desbordamiento horizontal")
        small = pg.evaluate("""[...document.querySelectorAll('button, a.btn, a.link-btn, input')].filter(e => e.offsetParent)
              .map(e => e.getBoundingClientRect()).filter(r => r.height < 44 || r.width < 44).length""")
        check(small == 0, f"{w}x{h}: objetivos táctiles >= 44px")
        if (w, h) in [(320, 568), (360, 800), (1440, 900), (1024, 768)]:
            pg.wait_for_timeout(1400); pg.screenshot(path=f"{OUT}/entrar-{w}x{h}.png", full_page=True)
        check(not errs, f"{w}x{h}: sin errores de consola {errs[:2]}")
        ctx.close()

    # 2. Login incorrecto y correcto, intro, saludo, logout
    ctx, pg, m, errs = new_page(390, 844)
    pg.goto(BASE + "#/entrar"); pg.wait_for_selector("form")
    pg.click("button[type=submit]")
    check(pg.locator(".field__error").first.inner_text() != "", "validación local de campos vacíos")
    pg.fill("input[type=email]", "alison@example.com"); pg.fill("input[name=password]", "incorrecta")
    pg.click("button[type=submit]")
    pg.wait_for_selector(".form__alert:not(:empty)")
    check("no coinciden" in pg.inner_text(".form__alert"), "credenciales incorrectas: mensaje claro")
    check(pg.input_value("input[name=password]") == "", "la contraseña se limpia tras el error")
    pg.fill("input[name=password]", "una frase muy larga"); pg.click("button[type=submit]")
    pg.wait_for_selector(".home__greeting")
    check(pg.inner_text(".home__greeting") == "Willkommen, meine Liebe", "saludo personalizado desde la base de datos")
    check(pg.locator(".intro").count() == 1, "primera visita: introducción visible")
    check(no_overflow(pg), "panel sin desbordamiento (390px)")
    pg.wait_for_timeout(1400); pg.screenshot(path=f"{OUT}/panel-intro-390.png", full_page=True)
    pg.click("text=Omitir introducción")
    pg.locator('.intro').wait_for(state='detached')
    check(m.intro_seen, "omitir introducción persiste en el servidor")
    try:  # el foco se mueve en el siguiente fotograma tras montar la vista
        expect(pg.locator(".home__greeting")).to_be_focused(timeout=3000)
        focused = True
    except Exception:
        focused = False
    check(focused, "el foco va al encabezado")
    ls = pg.evaluate("Object.keys(localStorage)")
    check(ls == ["el-arte-de-desear.auth.v1"], f"sesión guardada con clave propia: {ls}")
    pg.wait_for_timeout(1400); pg.screenshot(path=f"{OUT}/panel-390.png", full_page=True)
    pg.reload(); pg.wait_for_selector(".home__greeting")
    check(pg.locator(".intro").count() == 0, "la sesión persiste al recargar y no repite la introducción")
    pg.goto(BASE + "#/entrar"); pg.wait_for_selector(".home__greeting")
    check(pg.url.endswith("#/"), "con sesión, #/entrar redirige al panel")
    pg.click("text=Cerrar sesión"); pg.wait_for_selector("form")
    check("Has cerrado sesión" in pg.inner_text(".form__alert"), "cierre de sesión con mensaje")
    check(pg.evaluate("localStorage.getItem('el-arte-de-desear.auth.v1')") is None, "la sesión local se elimina")
    check(any(c[1] == "/auth/v1/logout" and "scope=local" in "" or c[1] == "/auth/v1/logout" for c in m.calls), "logout llamado")
    check(not errs, f"login/logout sin errores de consola {errs[:2]}")
    ctx.close()

    # 3. Panel en escritorio
    mk = Mock(); mk.intro_seen = True
    ctx, pg, m, errs = new_page(1440, 900, mk)
    pg.goto(BASE); pg.wait_for_selector("form")
    pg.fill("input[type=email]", "alison@example.com"); pg.fill("input[name=password]", "una frase muy larga")
    pg.click("button[type=submit]"); pg.wait_for_selector(".home__greeting")
    pg.wait_for_timeout(1400); pg.screenshot(path=f"{OUT}/panel-1440.png", full_page=True)
    check(no_overflow(pg), "panel sin desbordamiento (1440px)")
    check(pg.inner_text(".stage-steps [aria-current=step]").startswith("Registro de los tres deseos"), "etapa en curso marcada con aria-current")
    ctx.close()

    # 4. Intruso: cuenta válida pero no participante
    ctx, pg, m, errs = new_page(390, 844)
    pg.goto(BASE); pg.wait_for_selector("form")
    pg.fill("input[type=email]", "intruso@example.com"); pg.fill("input[name=password]", "una frase muy larga")
    pg.click("button[type=submit]"); pg.wait_for_selector("text=Esta puerta pertenece a otra historia")
    check(pg.url.endswith("#/privado"), "usuario ajeno → puerta privada")
    check(pg.evaluate("localStorage.getItem('el-arte-de-desear.auth.v1')") is None, "la sesión del intruso se cierra")
    pg.wait_for_timeout(1400); pg.screenshot(path=f"{OUT}/privado-390.png", full_page=True)
    pg.goto(BASE + "#/"); pg.wait_for_selector("form")
    check(pg.url.endswith("#/entrar"), "el intruso no puede volver al panel")
    ctx.close()

    # 5. Enlace de invitación → crear contraseña
    ctx, pg, m, errs = new_page(360, 800)
    uid = USERS["alison@example.com"]
    pg.goto(BASE + f"#access_token={jwt(uid)}&expires_at={int(time.time())+3600}&expires_in=3600&refresh_token=rt1&token_type=bearer&type=invite")
    pg.wait_for_selector("text=Crea tu contraseña")
    check("access_token" not in pg.url, "los tokens desaparecen de la URL")
    check(pg.url.endswith("#/clave"), "invitación → #/clave")
    hist = pg.evaluate("history.length")
    pg.wait_for_timeout(1400); pg.screenshot(path=f"{OUT}/clave-invitacion-360.png", full_page=True)
    pg.goto(BASE + "#/"); pg.wait_for_selector("text=Crea tu contraseña")
    check(pg.url.endswith("#/clave"), "sin contraseña creada no se accede al panel")
    pg.fill("input[name=new-password]", "corta"); pg.fill("input[name=confirm-password]", "corta")
    pg.click("button[type=submit]")
    check("10 caracteres" in pg.inner_text(".field__error >> nth=0"), "valida longitud mínima")
    pg.fill("input[name=new-password]", "una frase muy larga"); pg.fill("input[name=confirm-password]", "una frase muy largaX")
    check(pg.get_attribute(".checklist li >> nth=1", "data-ok") == "false", "la lista indica que no coinciden")
    pg.fill("input[name=confirm-password]", "una frase muy larga")
    check(pg.get_attribute(".checklist li >> nth=0", "data-ok") == "true" and pg.get_attribute(".checklist li >> nth=1", "data-ok") == "true", "requisitos cumplidos marcados con texto e icono")
    pg.click("button.field__toggle >> nth=0")
    check(pg.get_attribute("input[name=new-password]", "type") == "text", "botón Mostrar contraseña")
    pg.click("button[type=submit]"); pg.wait_for_selector(".home__greeting")
    check(any(c[0] == "PUT" and c[1] == "/auth/v1/user" for c in m.calls), "updateUser llamado")
    check(pg.evaluate("localStorage.getItem('el-arte-de-desear.password-setup')") is None, "marca de contraseña pendiente eliminada")
    check(not errs, f"invitación sin errores de consola {errs[:2]}")
    ctx.close()

    # 6. Enlace caducado → solicitar uno nuevo (mensaje neutro)
    ctx, pg, m, errs = new_page(390, 844)
    pg.goto(BASE + "#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired")
    pg.wait_for_selector("text=Recibir un enlace de acceso")
    check("caducó" in pg.inner_text(".form__alert"), "enlace caducado: explicación clara")
    check("error_description" not in pg.url, "el error desaparece de la URL")
    pg.fill("input[type=email]", "desconocido@example.com"); pg.click("button[type=submit]")
    pg.wait_for_selector("text=Copito ya va en camino")
    rec = [c for c in m.calls if c[1] == "/auth/v1/recover"]
    check(len(rec) == 1, "se solicita el enlace de recuperación")
    pg.wait_for_timeout(1400); pg.screenshot(path=f"{OUT}/acceso-enviado-390.png", full_page=True)
    ctx.close()

    # 7. Redirect correcto bajo /navidad/
    ctx, pg, m, errs = new_page(390, 844)
    captured = {}
    def cap(route, request):
        if "/auth/v1/recover" in request.url: captured["url"] = request.url
        return m.handle(route, request)
    ctx.unroute(f"{SUPA}/**"); ctx.route(f"{SUPA}/**", cap)
    pg.goto(BASE + "#/acceso"); pg.wait_for_selector("form")
    pg.fill("input[type=email]", "alison@example.com"); pg.click("button[type=submit]")
    pg.wait_for_selector("text=Copito ya va en camino")
    check("redirect_to=http%3A%2F%2Flocalhost%3A8080%2Fnavidad%2F" in captured.get("url", ""), f"redirect_to apunta a /navidad/ sin hash: {captured.get('url','')[-70:]}")
    ctx.close()

    # 8. Sesión expirada en el servidor
    mk = Mock(); mk.intro_seen = True
    ctx, pg, m, errs = new_page(390, 844, mk)
    pg.goto(BASE); pg.wait_for_selector("form")
    pg.fill("input[type=email]", "alison@example.com"); pg.fill("input[name=password]", "una frase muy larga")
    pg.click("button[type=submit]"); pg.wait_for_selector(".home__greeting")
    mk.state_mode = "expired"
    pg.reload(); pg.wait_for_selector("text=Tu sesión terminó")
    check(pg.url.endswith("#/entrar"), "sesión expirada → vuelta a la entrada con aviso")
    ctx.close()

    # 9. Sin conexión: el formulario conserva los datos y no hay falso éxito
    mk = Mock()
    ctx, pg, m, errs = new_page(390, 844, mk)
    pg.goto(BASE); pg.wait_for_selector("form")
    ctx.set_offline(True); mk.offline = True
    pg.fill("input[type=email]", "alison@example.com"); pg.fill("input[name=password]", "una frase muy larga")
    pg.click("button[type=submit]"); pg.wait_for_selector(".form__alert:not(:empty)")
    check("señal" in pg.inner_text(".form__alert"), "sin conexión: mensaje de mensajeros sin señal")
    check(pg.is_visible("#connection-banner"), "banner de conexión visible")
    check(pg.input_value("input[type=email]") == "alison@example.com", "el correo introducido se conserva")
    pg.wait_for_timeout(1400); pg.screenshot(path=f"{OUT}/offline-390.png", full_page=True)
    ctx.close()

    # 10. Teclado: el formulario se recorre y envía sin ratón
    ctx, pg, m, errs = new_page(1366, 768)
    pg.goto(BASE); pg.wait_for_selector("form")
    focused = []
    for _ in range(6):
        pg.keyboard.press("Tab"); focused.append(pg.evaluate("document.activeElement.name || document.activeElement.textContent.trim()"))
    check(focused[:5] == ["email", "password", "Mostrar", "Entrar", "¿Primera vez o no recuerdas tu contraseña?"], f"orden de tabulación lógico: {focused[:5]}")
    ctx.close()

    # 11. Contraseña temporal: cambio obligatorio antes de entrar al panel
    mk = Mock(); mk.intro_seen = True; mk.temp_password = True
    ctx, pg, m, errs = new_page(412, 915, mk)
    pg.goto(BASE); pg.wait_for_selector("form")
    pg.fill("input[type=email]", "alison@example.com"); pg.fill("input[name=password]", "una frase muy larga")
    pg.click("button[type=submit]"); pg.wait_for_selector("text=Elige tu contraseña definitiva")
    check(pg.url.endswith("#/clave"), "contraseña temporal → cambio obligatorio")
    pg.goto(BASE + "#/"); pg.wait_for_selector("text=Elige tu contraseña definitiva")
    check(pg.url.endswith("#/clave"), "no se puede saltar el cambio navegando al panel")
    pg.fill("input[name=new-password]", "mi frase definitiva"); pg.fill("input[name=confirm-password]", "mi frase definitiva")
    pg.click("button[type=submit]"); pg.wait_for_selector(".home__greeting")
    check(not mk.temp_password, "el cambio se confirma en la base de datos")
    check(any(c[1] == "/rest/v1/rpc/christmas_acknowledge_password_change" for c in m.calls), "RPC de confirmación llamada")
    pg.wait_for_timeout(1400); pg.screenshot(path=f"{OUT}/clave-temporal-412.png", full_page=True)
    check(not errs, f"contraseña temporal sin errores de consola {errs[:2]}")
    ctx.close()

    # 12. Edición de prueba por parámetro
    mk = Mock(); mk.intro_seen = True
    ctx, pg, m, errs = new_page(390, 844, mk)
    pg.goto(BASE + "?edicion=prueba-2026"); pg.wait_for_selector("form")
    check(pg.is_visible(".edition-badge") and "prueba-2026" in pg.inner_text(".edition-badge"), "distintivo de edición de prueba visible")
    pg.fill("input[type=email]", "alison@example.com"); pg.fill("input[name=password]", "una frase muy larga")
    pg.click("button[type=submit]"); pg.wait_for_selector(".home__greeting")
    check(mk.slugs and mk.slugs[-1] == "prueba-2026", f"la app consulta la edición de prueba: {mk.slugs[-1:]}")
    check("edicion=prueba-2026" in pg.url, "el parámetro se conserva al navegar")
    pg.goto(BASE + "?edicion=<script>"); pg.wait_for_selector(".home__greeting")
    check(mk.slugs[-1] == "weihnachten-2026" and pg.locator(".edition-badge").count() == 0, "un parámetro inválido se ignora")
    ctx.close()

    browser.close()

failed = [m for ok, m in results if not ok]
print(f"\n{len(results) - len(failed)}/{len(results)} comprobaciones OK")
sys.exit(1 if failed else 0)
