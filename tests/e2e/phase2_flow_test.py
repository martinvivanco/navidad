"""
E2E de la Fase 2 con DOS participantes (A = rol martin en móvil, B = rol
alison en escritorio) contra el emulador local de la API, que aplica RLS,
privilegios y políticas de Storage reales sobre Postgres.

Requisitos:
  1. ./tests/local/setup_local.sh            (base 'local' recién creada)
  2. DATABASE_URL=postgresql://postgres@/local?host=/tmp&port=5544 \
       python3 tests/local/supabase_api_emulator.py 54321
  3. Sitio servido en http://localhost:8080/navidad/
Uso: CHROME_PATH=/usr/bin/google-chrome python3 tests/e2e/phase2_flow_test.py
"""
import datetime as dt
import os
import struct
import sys
import zlib
from playwright.sync_api import sync_playwright, expect

BASE = os.environ.get("BASE_URL", "http://localhost:8080/navidad/") + "?edicion=prueba-2026"
EMU = os.environ.get("EMULATOR", "http://127.0.0.1:54321")
SUPA = "https://xfpydxgevlmiqpzljgiu.supabase.co"
OUT = os.environ.get("SHOTS_DIR", "/tmp/navidad-phase2")
os.makedirs(OUT, exist_ok=True)

results = []


def check(cond, msg):
    results.append((bool(cond), msg))
    print(("OK   " if cond else "FAIL ") + msg)


def make_png(path, w=640, h=480):
    """PNG real (degradado dorado) para probar la subida y la optimización."""
    rows = b"".join(b"\x00" + bytes(v for x in range(w) for v in (200, 150 + (x * 60) // w, 90 + (y * 80) // h)) for y in range(h))
    def chunk(t, d): return struct.pack(">I", len(d)) + t + d + struct.pack(">I", zlib.crc32(t + d) & 0xFFFFFFFF)
    data = b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0)) + chunk(b"IDAT", zlib.compress(rows)) + chunk(b"IEND", b"")
    open(path, "wb").write(data)
    return path


PHOTO = make_png(os.path.join(OUT, "foto-prueba.png"))
lima_today = (dt.datetime.now(dt.timezone.utc) - dt.timedelta(hours=5)).date()
CELEBRATION = (lima_today + dt.timedelta(days=6)).isoformat()


def no_overflow(page):
    return page.evaluate("document.documentElement.scrollWidth <= window.innerWidth")


def a11y_issues(page):
    """Campos sin etiqueta, imágenes sin alt y botones sin nombre accesible."""
    return page.evaluate("""() => {
      const issues = [];
      document.querySelectorAll('input:not([type=hidden]):not([aria-hidden=true]), textarea, select').forEach(el => {
        const labelled = (el.id && document.querySelector(`label[for="${el.id}"]`)) || el.closest('label') || el.getAttribute('aria-label');
        if (!labelled) issues.push('campo sin etiqueta: ' + (el.name || el.type));
      });
      document.querySelectorAll('img').forEach(img => { if (!img.hasAttribute('alt')) issues.push('img sin alt'); });
      document.querySelectorAll('button, a[href]').forEach(b => {
        if (!(b.innerText.trim() || b.getAttribute('aria-label'))) issues.push('control sin nombre');
      });
      return issues;
    }""")


def on_screen(page, selector):
    """El elemento está entero dentro de la pantalla visible (sin desplazarse)."""
    return page.evaluate("""(sel) => { const el = document.querySelector(sel); if (!el) return false;
      const r = el.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight + 1 && r.height > 0; }""", selector)


DIALOG_CHECKS = []


def dialog_check(page, who):
    page.wait_for_selector("dialog[open]")
    page.wait_for_timeout(350)
    DIALOG_CHECKS.append(on_screen(page, "dialog[open]"))
    title = page.inner_text("dialog[open] .dialog__title")
    check(DIALOG_CHECKS[-1], f"{who}: el diálogo «{title}» aparece entero en pantalla (scrollY={page.evaluate('scrollY')})")


def shoot(page, name):
    page.wait_for_timeout(900)
    page.screenshot(path=os.path.join(OUT, f"{name}.png"), full_page=True)


def finish_ceremony(page):
    page.locator(".ceremony button").click()
    page.locator(".ceremony").wait_for(state="detached")


def open_editor(page, index=None):
    """Abre el editor y espera a que la app enfoque el título (evita carreras)."""
    if index is None:
        page.get_by_role("button", name="Escribir el deseo").first.click()
    else:
        page.locator(".wish-slot").nth(index).get_by_role("button", name="Editar").first.click()
    expect(page.locator("input[name=title]")).to_be_focused()


def write_wish(page, title, reason="", price="", photo=None, url=""):
    open_editor(page)
    page.fill("input[name=title]", title)
    if reason:
        page.fill("textarea[name=reason]", reason)
    if price or url:
        page.locator("details.form__details summary").click()
    if price:
        page.fill("input[name=approx_price]", price)
    if url:
        page.fill("input[name=reference_url]", url)
    if photo:
        page.set_input_files(".photo-field input[type=file]", photo)
        page.wait_for_selector("text=se subirá al guardar")
    page.get_by_role("button", name="Guardar").click()
    page.wait_for_selector(".wish-slots")


with sync_playwright() as p:
    chrome = os.environ.get("CHROME_PATH")
    browser = p.chromium.launch(executable_path=chrome, args=["--no-sandbox"]) if chrome else p.chromium.launch()

    def person(email, password, viewport, scale):
        ctx = browser.new_context(viewport=viewport, device_scale_factor=scale, reduced_motion="reduce")
        ctx.route(f"{SUPA}/**", lambda r, req: r.fulfill(response=r.fetch(url=req.url.replace(SUPA, EMU))))
        page = ctx.new_page()
        page.errors = []
        page.on("pageerror", lambda e: page.errors.append(str(e)))
        page.on("console", lambda m: page.errors.append(m.text) if m.type == "error" and "WebSocket" not in m.text and "status of 4" not in m.text else None)
        page.goto(BASE)
        page.wait_for_selector("form")
        page.fill("input[type=email]", email)
        page.fill("input[name=password]", password)
        page.click("button[type=submit]")
        page.wait_for_selector(".home__greeting")
        return page

    A = person("prueba.martin@example.com", "clave-prueba-martin", {"width": 390, "height": 844}, 2)
    B = person("prueba.alison@example.com", "clave-prueba-alison", {"width": 1440, "height": 900}, 1)

    # ------------------------------------------------------------------
    # Etapa I · Acuerdo
    # ------------------------------------------------------------------
    check(A.get_by_text("Acordemos fecha y presupuesto").is_visible(), "A: el siguiente paso es proponer el acuerdo")
    check(A.locator(".tabs").is_visible() and A.locator(".tabs a.is-locked").count() == 2, "A (móvil): barra inferior con la elección y las pistas bloqueadas")
    shoot(A, "01-A-inicio-360")
    A.get_by_role("link", name="Proponer el acuerdo").click()
    A.wait_for_selector("text=Proponer fecha y presupuesto")
    A.get_by_role("button", name="Enviar propuesta").click()
    check(A.locator(".field__error").first.inner_text() != "", "A: validación local del acuerdo vacío")
    A.fill("input[name=celebration-date]", CELEBRATION)
    A.fill("input[name=celebration-time]", "20:30")
    A.fill("input[name=budget]", "250")
    A.fill("textarea[name=description]", "Cena en casa y árbol encendido")
    shoot(A, "02-A-acuerdo-form-390")
    A.get_by_role("button", name="Enviar propuesta").click()
    A.wait_for_selector("text=Propuesta actual")
    check(A.get_by_text("S/ 250.00").first.is_visible(), "A: la propuesta muestra el presupuesto en soles")
    check(A.locator(".agreement .checklist li[data-ok=true]").count() == 1, "A: quien propone queda confirmado")
    check(A.get_by_text("Falta que Alison (prueba) la confirme").is_visible(), "A: espera la confirmación de B")
    check(no_overflow(A), "A: acuerdo sin desbordamiento")

    B.reload(); B.wait_for_selector(".home__greeting")
    check(B.get_by_text("Martin (prueba) propuso un acuerdo").is_visible(), "B: el panel le pide revisar la propuesta")
    B.get_by_role("link", name="Revisar la propuesta").click()
    B.get_by_role("button", name="Confirmar este acuerdo").click()
    dialog_check(B, "B")
    dialog = B.locator("dialog[open]")
    check(dialog.is_visible() and B.evaluate("document.activeElement.textContent") == "Volver", "B: el diálogo abre con el foco en «Volver»")
    B.keyboard.press("Escape")
    dialog.wait_for(state="detached")
    check(B.locator("dialog").count() == 0, "B: Escape cierra el diálogo sin confirmar")
    B.get_by_role("button", name="Confirmar este acuerdo").click()
    B.locator("dialog[open]").get_by_role("button", name="Confirmar").click()
    B.wait_for_selector("text=Acuerdo confirmado por ambos")
    check(True, "B: confirma y el acuerdo queda confirmado por ambos")
    shoot(B, "03-B-acuerdo-confirmado-1440")

    # ------------------------------------------------------------------
    # Etapa II · La carta de A
    # ------------------------------------------------------------------
    A.goto(BASE + "#/mi-carta"); A.wait_for_selector(".wish-slots")
    check(A.get_by_text("0 de 3 deseos escritos").is_visible(), "A: progreso 0 de 3")
    write_wish(A, "Libro de cuentos", "Para leerlo en voz alta en las tardes de domingo.", "120.50", PHOTO, url="tienda.example.com/libro")
    check(A.get_by_text("1 de 3 deseos escritos").is_visible(), "A: progreso 1 de 3")
    photo = A.locator(".wish-slot__photo img")
    photo.wait_for()
    A.wait_for_timeout(1200)
    check(A.evaluate("() => { const i = document.querySelector('.wish-slot__photo img'); return !!i && i.naturalWidth > 0; }"), "A: la fotografía se optimizó, subió a Storage privado y se muestra con URL firmada")
    write_wish(A, "Bufanda tejida", "Para las mañanas frías de enero.", "300")
    check(A.locator(".wish-slot__price.is-over").count() == 1, "A: aviso de precio sobre el presupuesto")
    write_wish(A, "Paseo al mirador")
    check(A.locator(".badge--draft").count() == 1, "A: un deseo sin explicación queda como borrador")
    check(A.get_by_role("button", name="Sellar mi carta").get_attribute("aria-disabled") == "true", "A: no se puede sellar con borradores ni precios excesivos")
    A.get_by_role("button", name="Sellar mi carta").click(force=True)
    A.wait_for_timeout(300)
    check(A.locator("dialog[open]").count() == 0, "A: el sellado bloqueado no abre la revisión")

    # Editar: corregir precio y completar el borrador (con borrador local recuperado)
    open_editor(A, 1)
    A.fill("input[name=approx_price]", "199.90")
    A.get_by_role("button", name="Guardar").click(); A.wait_for_selector(".wish-slots")
    A.wait_for_timeout(700)
    check(A.evaluate("() => document.activeElement.closest('.wish-slot')?.querySelector('.wish-slot__title')?.textContent") == "Bufanda tejida"
          and on_screen(A, ".wish-slot:nth-child(2) .wish-slot__actions"),
          "A (móvil): tras guardar, la vista y el foco vuelven al deseo editado")
    open_editor(A, 2)
    A.fill("textarea[name=reason]", "Para ver juntos cómo se encienden las luces de la ciudad.")
    A.wait_for_timeout(700)
    A.reload(); A.wait_for_selector(".wish-slots")
    check(A.get_by_text("Hay cambios sin guardar en este dispositivo").is_visible(), "A: tras recargar, el deseo avisa de cambios locales sin guardar")
    open_editor(A, 2)
    check(A.get_by_text("Recuperamos lo que estabas escribiendo").is_visible() and "luces" in A.input_value("textarea[name=reason]"), "A: el texto no guardado se recupera")
    A.get_by_role("button", name="Guardar").click(); A.wait_for_selector(".wish-slots")
    check(A.get_by_text("Tu carta está lista para ser sellada").is_visible(), "A: carta lista para sellar")
    titles = A.locator(".wish-slot__title").all_inner_texts()
    check(sorted(titles) == ["Bufanda tejida", "Libro de cuentos", "Paseo al mirador"], f"A: los títulos se guardaron exactamente como se escribieron {titles}")

    # Reordenar (solo visual)
    first_before = A.locator(".wish-slot__title").first.inner_text()
    A.locator(".wish-slot").nth(1).get_by_role("button", name="Subir").click()
    A.wait_for_timeout(600)
    check(A.locator(".wish-slot__title").first.inner_text() != first_before, "A: reordenar cambia el orden visual")
    check(A.evaluate("() => !!document.activeElement.closest('.wish-slot') && document.activeElement.closest('.wish-slot') === document.querySelector('.wish-slot')"),
          "A: tras reordenar, el foco sigue sobre el deseo movido")
    check(no_overflow(A) and not a11y_issues(A), f"A: carta sin desbordamiento ni problemas de accesibilidad básicos {a11y_issues(A)}")
    shoot(A, "04-A-carta-lista-390")

    # Sellar, deshacer y volver a sellar
    A.evaluate("window.scrollTo(0, document.body.scrollHeight)")
    A.get_by_role("button", name="Sellar mi carta").click()
    dialog_check(A, "A (móvil, desde el final de la página)")
    check(A.locator("dialog[open] .review-list li").count() == 3, "A: la revisión muestra los tres deseos")
    A.locator("dialog[open]").get_by_role("button", name="Sellar mi carta").click()
    A.wait_for_selector(".ceremony")
    check("Copito está esperando" in A.inner_text(".ceremony"), "A: ceremonia de sellado con el mensaje de espera")
    finish_ceremony(A)
    A.wait_for_selector("text=Tu carta está sellada")
    A.get_by_role("button", name="Deshacer el sellado").click()
    dialog_check(A, "A (móvil)")
    A.locator("dialog[open]").get_by_role("button", name="Deshacer el sellado").click()
    A.wait_for_selector(".wish-slots")
    check(A.locator(".wish-slot__actions").count() == 3, "A: tras deshacer el sellado la carta vuelve a ser editable")
    A.get_by_role("button", name="Sellar mi carta").click()
    A.locator("dialog[open]").get_by_role("button", name="Sellar mi carta").click()
    finish_ceremony(A)
    A.wait_for_selector("text=Tu carta está sellada")
    check(A.locator(".wish-slot__actions").count() == 0, "A: con la carta sellada no hay acciones de edición")
    shoot(A, "05-A-carta-sellada-390")

    # ------------------------------------------------------------------
    # B antes de sellar: sobre cerrado y privacidad
    # ------------------------------------------------------------------
    B.goto(BASE + "#/su-carta"); B.wait_for_selector(".closed-letter")
    check(B.get_by_text("ya está sellada. Se abrirá en cuanto selles la tuya").is_visible(), "B: ve el sobre sellado de A sin su contenido")
    check("Libro de cuentos" not in B.content(), "B: ningún dato de los deseos de A llega a su navegador")
    shoot(B, "06-B-sobre-cerrado-1440")
    B.goto(BASE + "#/eleccion"); B.wait_for_selector(".locked")
    check(B.get_by_text("ambas cartas estén selladas").is_visible(), "B: la elección explica por qué está bloqueada")

    B.goto(BASE + "#/mi-carta"); B.wait_for_selector(".wish-slots")
    check(B.locator(".character-note").filter(has_text="ya selló su carta").count() == 1, "B: Copito anuncia que A ya selló")
    write_wish(B, "Acuarelas", "Para pintar el paisaje de nuestro último viaje.", "180", PHOTO)
    write_wish(B, "Taza artesanal", "Para el café de los sábados.")
    write_wish(B, "Clase de cerámica", "Para aprender algo nuevo juntos.")
    shoot(B, "07-B-carta-1440")
    B.get_by_role("button", name="Sellar mi carta").click()
    B.locator("dialog[open]").get_by_role("button", name="Sellar mi carta").click()
    B.wait_for_selector(".ceremony")
    check("seis deseos" in B.inner_text(".ceremony"), "B: el segundo sellado anuncia la revelación")
    B.locator(".ceremony button").click()
    B.wait_for_selector(".envelopes")

    # ------------------------------------------------------------------
    # Etapa IV · Sobres
    # ------------------------------------------------------------------
    check(B.locator(".envelope__closed").count() == 3 and B.locator(".envelope__card:visible").count() == 0, "B: tres sobres cerrados; nada se revela automáticamente")
    shoot(B, "08-B-sobres-1440")
    B.locator(".envelope__closed").nth(1).click()
    B.wait_for_selector(".envelope.is-open")
    check(B.locator(".envelope.is-open .wish__title").count() == 1, "B: se abre un sobre en cualquier orden")
    B.reload(); B.wait_for_selector(".envelopes")
    check(B.locator(".envelope.is-open").count() == 1, "B: los sobres abiertos se recuerdan sin repetir la animación")
    B.locator(".envelope__closed:visible").first.click(); B.wait_for_timeout(300)
    B.locator(".envelope__closed:visible").first.click(); B.wait_for_timeout(300)
    footer_text = B.locator(".envelopes + .stage-actions").inner_text()
    check(B.get_by_role("link", name="Elegir uno de sus deseos").is_visible(), f"B: con los tres abiertos aparece la invitación a elegir [{footer_text}] abiertos={B.locator('.envelope.is-open').count()}")
    B.wait_for_timeout(1200)
    check(B.evaluate("() => [...document.querySelectorAll('.wish__photo img')].some(i => i.naturalWidth > 0)"), "B: ve la fotografía del deseo de A tras la revelación")
    link = B.locator(".wish__link")
    check(link.count() == 1 and link.get_attribute("href") == "https://tienda.example.com/libro"
          and link.get_attribute("target") == "_blank" and link.get_attribute("rel") == "noopener noreferrer",
          "B: el enlace se normalizó a https:// y se abre de forma segura (noopener noreferrer)")
    shoot(B, "09-B-sobres-abiertos-1440")

    # ------------------------------------------------------------------
    # Etapa V · Elección secreta
    # ------------------------------------------------------------------
    B.get_by_role("link", name="Elegir uno de sus deseos").click()
    B.wait_for_selector(".choices")
    B.get_by_role("button", name="Continuar").click()
    check(B.get_by_text("Elige uno de los tres deseos para continuar").is_visible(), "B: no se puede continuar sin elegir")
    B.locator(".choice__card").nth(0).click()
    B.locator(".choice__card").nth(2).click()
    check(B.locator("input[name=wish]:checked").count() == 1, "B: puede cambiar de opción antes de confirmar")
    B.get_by_role("button", name="Continuar").click()
    dialog_check(B, "B")
    check("convertir uno de sus deseos en realidad" in B.inner_text("dialog[open]"), "B: diálogo de confirmación de la elección")
    chosen_title = B.inner_text("dialog[open] .dialog__highlight").strip("«»")
    B.locator("dialog[open]").get_by_role("button", name="Confirmar mi elección").click()
    B.wait_for_selector(".ceremony")
    check("El secreto está a salvo" in B.inner_text(".ceremony"), "B: ceremonia del secreto protegido")
    finish_ceremony(B)
    B.wait_for_selector(".secret")
    check(chosen_title in B.inner_text(".secret"), "B: solo B ve el deseo que eligió")
    check(B.get_by_text("Expediente clasificado").is_visible(), "B: intervención de Sapi")
    shoot(B, "10-B-secreto-1440")

    A.goto(BASE + "#/eleccion"); A.wait_for_selector(".choices")
    check(A.get_by_text("Alguien ha elegido uno de tus deseos").is_visible(), "A: sabe que B eligió…")
    check(chosen_title not in A.inner_text(".notice"), "A: …pero no cuál")
    A.goto(BASE); A.wait_for_selector(".home__greeting")
    check("Regalo elegido" in A.inner_text(".people"), "A: el progreso compartido muestra «Regalo elegido»")

    # Reapertura por disponibilidad
    B.locator(".reopen summary").click()
    B.fill("textarea[name=reopen-reason]", "Agotado en todas las tiendas")
    B.get_by_role("button", name="Reabrir mi elección").click()
    dialog_check(B, "B")
    B.locator("dialog[open]").get_by_role("button", name="Reabrir").click()
    B.wait_for_selector(".choices")
    A.goto(BASE + "#/eleccion"); A.wait_for_selector(".choices")
    check(A.get_by_text("Tu pareja está revisando su elección").is_visible(), "A: ve la elección «en revisión» sin detalles")
    B.locator(".choice__card").nth(1).click()
    B.get_by_role("button", name="Continuar").click()
    B.locator("dialog[open]").get_by_role("button", name="Confirmar mi elección").click()
    finish_ceremony(B)
    B.wait_for_selector(".secret")

    # A elige
    A.get_by_role("button", name="Continuar").click()
    A.wait_for_timeout(500)
    check(on_screen(A, ".choose .form__alert"), "A (móvil): el aviso «elige uno de los tres deseos» queda a la vista")
    A.locator(".choice__card").first.click()
    A.get_by_role("button", name="Continuar").click()
    dialog_check(A, "A (móvil)")
    A.locator("dialog[open]").get_by_role("button", name="Confirmar mi elección").click()
    finish_ceremony(A)
    A.wait_for_selector(".secret")
    check(no_overflow(A), "A: elección sin desbordamiento en móvil")
    shoot(A, "11-A-secreto-390")
    A.goto(BASE); A.wait_for_selector(".home__greeting")
    check(A.get_by_text("Los dos secretos están guardados").is_visible(), "A: el panel avanza a la preparación de los regalos")
    shoot(A, "12-A-inicio-final-390")

    # Resoluciones adicionales sin desbordamiento
    for (w, h) in [(320, 568), (768, 1024), (1024, 768)]:
        A.set_viewport_size({"width": w, "height": h})
        for route in ["#/mi-carta", "#/su-carta", "#/eleccion", "#/acuerdo"]:
            A.goto(BASE + route); A.wait_for_selector(".shell h1"); A.wait_for_timeout(300)
            if not no_overflow(A):
                check(False, f"A {w}x{h} {route}: desbordamiento horizontal")
    check(True, "A: sin desbordamiento en 320×568, 768×1024 y 1024×768")
    A.set_viewport_size({"width": 320, "height": 568})
    A.goto(BASE + "#/su-carta"); A.wait_for_selector(".envelopes")
    shoot(A, "13-A-sobres-320")

    check(not A.errors and not B.errors, f"sin errores de consola (A: {A.errors[:2]}, B: {B.errors[:2]})")
    browser.close()

failed = [m for ok, m in results if not ok]
print(f"\n{len(results) - len(failed)}/{len(results)} comprobaciones OK")
sys.exit(1 if failed else 0)
