"""
E2E de la Fase 3 con DOS participantes (A = rol martin en móvil, B = rol
alison en escritorio, C = alison en un segundo dispositivo con reloj
simulado) contra el emulador local de la API, que aplica RLS, privilegios
y políticas de Storage reales sobre Postgres.

Requisitos:
  1. ./tests/local/setup_local.sh
  2. psql ... -d local -f tests/local/fixture_phase3.sql
       (acuerdo confirmado, cartas reveladas, Alison ya eligió)
  3. DATABASE_URL=postgresql://postgres@/local?host=/tmp&port=5544 \
       python3 tests/local/supabase_api_emulator.py 54321
  4. Sitio servido en http://localhost:8080/navidad/
Uso: CHROME_PATH=/usr/bin/google-chrome python3 tests/e2e/phase3_flow_test.py
"""
import datetime as dt
import os
import struct
import subprocess
import sys
import zlib
from playwright.sync_api import sync_playwright, expect

BASE = os.environ.get("BASE_URL", "http://localhost:8080/navidad/") + "?edicion=prueba-2026"
EMU = os.environ.get("EMULATOR", "http://127.0.0.1:54321")
SUPA = "https://xfpydxgevlmiqpzljgiu.supabase.co"
OUT = os.environ.get("SHOTS_DIR", "/tmp/navidad-phase3")
PSQL = os.environ.get("PSQL", "psql -h /tmp -p 5544 -U postgres -d local").split()
os.makedirs(OUT, exist_ok=True)

results = []


def check(cond, msg):
    results.append((bool(cond), msg))
    print(("OK   " if cond else "FAIL ") + msg)


def sql(statement):
    out = subprocess.run(PSQL + ["-v", "ON_ERROR_STOP=1", "-qtAc", statement], capture_output=True, text=True)
    if out.returncode:
        raise RuntimeError(out.stderr)
    return out.stdout.strip()


def make_png(path, w=640, h=480):
    rows = b"".join(b"\x00" + bytes(v for x in range(w) for v in (120 + (y * 80) // h, 60, 70 + (x * 90) // w)) for y in range(h))
    def chunk(t, d): return struct.pack(">I", len(d)) + t + d + struct.pack(">I", zlib.crc32(t + d) & 0xFFFFFFFF)
    data = b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0)) + chunk(b"IDAT", zlib.compress(rows)) + chunk(b"IEND", b"")
    open(path, "wb").write(data)
    return path


PHOTO = make_png(os.path.join(OUT, "foto-pista.png"))
lima_now = dt.datetime.now(dt.timezone.utc) - dt.timedelta(hours=5)
TODAY = lima_now.date().isoformat()
TOMORROW = (lima_now.date() + dt.timedelta(days=1)).isoformat()


def no_overflow(page):
    return page.evaluate("document.documentElement.scrollWidth <= window.innerWidth")


def a11y_issues(page):
    return page.evaluate("""() => {
      const issues = [];
      document.querySelectorAll('input:not([type=hidden]):not([aria-hidden=true]), textarea, select').forEach(el => {
        const labelled = (el.id && document.querySelector(`label[for="${el.id}"]`)) || el.closest('label') || el.getAttribute('aria-label');
        if (!labelled) issues.push('campo sin etiqueta: ' + (el.name || el.type));
      });
      document.querySelectorAll('img').forEach(img => { if (!img.hasAttribute('alt')) issues.push('img sin alt'); });
      document.querySelectorAll('button, a[href]').forEach(b => {
        if (b.checkVisibility ? !b.checkVisibility({ contentVisibilityAuto: true }) : !b.getClientRects().length) return; // oculto (p. ej. en un <details> cerrado)
        if (!(b.innerText.trim() || b.getAttribute('aria-label'))) issues.push('control sin nombre: ' + b.className);
      });
      return issues;
    }""")


def on_screen(page, selector):
    return page.evaluate("""(sel) => { const el = document.querySelector(sel); if (!el) return false;
      const r = el.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight + 1 && r.height > 0; }""", selector)


def dialog_check(page, who):
    page.wait_for_selector("dialog[open]")
    page.wait_for_timeout(350)
    title = page.inner_text("dialog[open] .dialog__title")
    check(on_screen(page, "dialog[open]"), f"{who}: el diálogo «{title}» aparece entero en pantalla")


def confirm_dialog(page):
    page.locator("dialog[open] .dialog__actions .btn--primary").click()
    page.locator("dialog[open]").wait_for(state="detached")


def shoot(page, name):
    page.wait_for_timeout(700)
    page.screenshot(path=os.path.join(OUT, f"{name}.png"), full_page=True)


def page_ok(page, who, where):
    check(no_overflow(page), f"{who}: {where} sin desbordamiento horizontal")
    issues = a11y_issues(page)
    check(not issues, f"{who}: {where} sin problemas básicos de accesibilidad {issues if issues else ''}")


def go(page, path, wait):
    page.goto(BASE + "#" + path)
    page.wait_for_selector(wait)


def image_loaded(page, selector, timeout_ms=8000):
    """La imagen privada llega a cargarse (se desplaza a la vista: carga en diferido)."""
    try:
        img = page.locator(selector).first
        img.wait_for(state="attached", timeout=timeout_ms)
        img.scroll_into_view_if_needed()
        for _ in range(timeout_ms // 200):
            if img.evaluate("i => i.complete && i.naturalWidth > 0"):
                return True
            page.wait_for_timeout(200)
    except Exception:
        pass
    return False


with sync_playwright() as p:
    chrome = os.environ.get("CHROME_PATH")
    browser = p.chromium.launch(executable_path=chrome, args=["--no-sandbox"]) if chrome else p.chromium.launch()

    def person(email, password, viewport, scale, fake_clock=False):
        ctx = browser.new_context(viewport=viewport, device_scale_factor=scale, reduced_motion="reduce")
        ctx.route(f"{SUPA}/**", lambda r, req: r.fulfill(response=r.fetch(url=req.url.replace(SUPA, EMU))))
        page = ctx.new_page()
        if fake_clock:
            page.clock.install()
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
    # Navegación y árbol
    # ------------------------------------------------------------------
    tabs = A.locator(".tabs__label--short").all_inner_texts()
    check(tabs == ["Inicio", "Cartas", "Elección", "Pistas", "Encuentro"], f"A: barra inferior de cinco secciones {tabs}")
    check(A.locator(".tabs a.is-locked").count() == 1, "A: «Pistas» bloqueada hasta elegir (la elección ya está abierta)")
    check(A.locator(".tree-stage .tree").count() == 1, "A: el inicio muestra nuestro árbol")
    check(A.locator(".tree__lights circle.is-lit").count() == 12, "A: acuerdo confirmado → 12 luces encendidas")
    check(A.locator(".tree__ornament").count() == 2, "A: dos cartas selladas → dos adornos con inicial")
    check(A.locator(".tree__gift").count() == 1 and A.locator("rect.tree__placeholder").count() == 1,
          "A: un regalo envuelto (Alison eligió) y un hueco para el de Martin")
    check(A.locator(".tree-spot").count() == 6, "A: seis puntos del árbol pulsables")
    bar = A.evaluate("(() => { const r = document.querySelector('.tabs').getBoundingClientRect(); return [Math.round(r.bottom), Math.round(r.width)]; })()")
    check(bar == [844, 390], f"A: la barra inferior queda fija en la pantalla, a lo ancho ({bar})")
    sizes = A.locator(".tree-spot").evaluate_all("els => els.map(e => e.getBoundingClientRect().width)")
    check(min(sizes) >= 44, f"A: los objetivos táctiles del árbol miden al menos 44 px ({min(sizes)})")
    A.locator(".tree-spot[aria-label^='El regalo que preparará Alison']").click()
    check("expediente clasificado" in A.inner_text(".tree-message"), "A: el regalo de Alison muestra el mensaje de Sapi sin secretos")
    check(A.locator(".tree-message .character-note__name").inner_text().startswith("SAPI") or "Sapi" in A.inner_text(".tree-message"), "A: el mensaje lo firma Sapi")
    A.locator(".tree-legend summary").click()
    legend = A.inner_text(".tree-legend")
    check("12 de 12 encendidas" in legend and "colgado: su carta está sellada" in legend and "todavía sin elegir" in legend,
          "A: alternativa textual del árbol completa")
    check(A.locator(".countdown__value").count() == 4 and A.locator(".countdown__value").first.inner_text() in ("4", "5"),
          "A: cuenta regresiva con días, horas, minutos y segundos")
    v1 = A.locator(".countdown__value").nth(3).inner_text(); A.wait_for_timeout(1300)
    check(A.locator(".countdown__value").nth(3).inner_text() != v1, "A: la cuenta regresiva avanza")
    check(A.get_by_text("Seis deseos han sido escritos").is_visible(), "A: el siguiente paso lleva a elegir")
    shoot(A, "01-A-inicio-arbol-390")
    page_ok(A, "A", "inicio")

    A.locator(".tabs__link", has_text="Cartas").click()
    A.wait_for_selector(".subnav")
    check(A.locator(".subnav__link.is-current").inner_text() == "Mi carta", "A: «Cartas» abre «Mi carta» con subnavegación")
    A.locator(".subnav__link", has_text="La carta de Alison").click()
    A.wait_for_selector(".subnav__link.is-current >> text=La carta de Alison (prueba)")
    check(A.locator(".tabs__link.is-current .tabs__label--short").inner_text() == "Cartas", "A: la pestaña «Cartas» sigue activa en «Su carta»")

    go(A, "/pistas", ".clues-section")
    check(A.get_by_text("Las pistas se habilitan después de confirmar tu elección secreta.").is_visible(), "A: sin elección, sus pistas están bloqueadas con explicación")
    check(A.get_by_text("Todavía no hay pistas").is_visible(), "A: aún no ha recibido pistas")

    # ------------------------------------------------------------------
    # Elección + Etapa VII (detalle)
    # ------------------------------------------------------------------
    go(A, "/eleccion", ".choices")
    check(A.locator("form.detail").count() == 1, "A: «El detalle que no pediste» aparece en la elección")
    A.locator(".choice__card", has_text="Perfume de vainilla").click()
    A.get_by_role("button", name="Continuar").click()
    dialog_check(A, "A")
    confirm_dialog(A)
    A.locator(".ceremony button").click(); A.locator(".ceremony").wait_for(state="detached")
    A.wait_for_selector(".secret")
    A.locator("label[for=detail-prepared]").click()
    A.fill("textarea[name=detail-note]", "Una carta escrita a mano, guardada en el libro")
    A.get_by_role("button", name="Guardar en privado").click()
    A.wait_for_selector("text=Marcado como preparado el")
    check(A.locator("#detail-prepared").is_checked(), "A: el detalle queda marcado como preparado (privado)")
    shoot(A, "02-A-eleccion-detalle-390")
    page_ok(A, "A", "elección con detalle")

    # ------------------------------------------------------------------
    # Etapa VI · Pistas (A escribe)
    # ------------------------------------------------------------------
    go(A, "/pistas", ".clue-slots")
    check(A.locator(".clue-slot").count() == 3, "A: tres casillas de pista (canción, imagen, acertijo)")
    A.locator(".clue-slot[data-kind=song]").get_by_role("button", name="Escribir esta pista").click()
    expect(A.locator("input[name=song_title]")).to_be_focused()
    A.get_by_role("button", name="Guardar borrador").click()
    check("Escribe algo" in A.inner_text(".clue-editor .form__alert"), "A: no se guarda una pista vacía")
    A.fill("input[name=song_title]", "Libro abierto")
    A.fill("input[name=song_artist]", "Un artista")
    A.fill("input[name=link_url]", "http://inseguro.example")
    A.get_by_role("button", name="Guardar borrador").click()
    check("https://" in A.locator(".field:has(input[name=link_url]) .field__error").inner_text(), "A: rechaza enlaces sin https")
    A.fill("input[name=link_url]", "open.spotify.com/track/abc")
    A.fill("textarea[name=comment]", "Escúchala con atención")
    A.get_by_role("button", name="Guardar borrador").click()
    A.wait_for_selector(".clue-slot[data-kind=song].is-draft")
    check(A.locator(".clue-slot[data-kind=song] .clue__link").get_attribute("href") == "https://open.spotify.com/track/abc",
          "A: el enlace se normaliza a https://")
    check("Revelada" not in A.inner_text(".clue-slot[data-kind=song] .badge"), "A: la pista queda como borrador")

    A.locator(".clue-slot[data-kind=riddle]").get_by_role("button", name="Escribir esta pista").click()
    A.fill("textarea[name=riddle_text]", "Tiene hojas pero no es árbol; tiene lomo pero no es animal.")
    A.get_by_role("button", name="Guardar borrador").click()
    A.wait_for_selector(".clue-slot[data-kind=riddle].is-draft")
    A.locator(".clue-slot[data-kind=riddle]").get_by_role("button", name="Programar").click()
    dialog_check(A, "A")
    A.fill("dialog[open] input[name=release_date]", TODAY)
    A.fill("dialog[open] input[name=release_time]", "00:00")
    A.locator("dialog[open] .dialog__actions .btn--primary").click()
    A.wait_for_selector("dialog[open] .form__alert:not(:empty)")
    check("momento futuro" in A.inner_text("dialog[open] .form__alert"), "A: no se programa una pista en el pasado")
    A.fill("dialog[open] input[name=release_date]", TOMORROW)
    A.fill("dialog[open] input[name=release_time]", "21:15")
    confirm_dialog(A)
    A.wait_for_selector(".clue-slot[data-kind=riddle].is-scheduled")
    check("21:15" in A.inner_text(".clue-slot[data-kind=riddle] .clue-slot__meta") or "9:15" in A.inner_text(".clue-slot[data-kind=riddle] .clue-slot__meta"),
          "A: la pista programada muestra su hora de revelación (Lima)")
    A.locator(".clue-slot[data-kind=riddle]").get_by_role("button", name="Volver a borrador").click()
    A.wait_for_selector(".clue-slot[data-kind=riddle].is-draft")
    check(True, "A: una pista programada puede volver a borrador")
    A.locator(".clue-slot[data-kind=riddle]").get_by_role("button", name="Programar").click()
    A.fill("dialog[open] input[name=release_date]", TOMORROW)
    A.fill("dialog[open] input[name=release_time]", "21:15")
    confirm_dialog(A)
    A.wait_for_selector(".clue-slot[data-kind=riddle].is-scheduled")

    A.locator(".clue-slot[data-kind=image]").get_by_role("button", name="Escribir esta pista").click()
    A.set_input_files(".clue-editor input[type=file]", PHOTO)
    A.wait_for_selector("text=Se subirá al guardar")
    A.get_by_role("button", name="Guardar borrador").click()
    A.wait_for_selector(".clue-slot[data-kind=image].is-draft")
    check(image_loaded(A, ".clue-slot[data-kind=image] .private-image__img"), "A: el fragmento visual se sube a Storage privado y se ve")

    for kind in ("song", "image"):
        A.locator(f".clue-slot[data-kind={kind}]").get_by_role("button", name="Revelar ahora").click()
        dialog_check(A, "A")
        confirm_dialog(A)
        A.wait_for_selector(f".clue-slot[data-kind={kind}].is-released")
    check(A.locator(".clue-slot.is-released .clue-slot__actions").count() == 0, "A: una pista revelada ya no tiene acciones (no se edita ni borra)")
    shoot(A, "03-A-mis-pistas-390")
    page_ok(A, "A", "pistas")
    clues_db = sql("select string_agg(kind || ':' || case when release_at is null then 'draft' when release_at <= now() then 'released' else 'scheduled' end, ',' order by kind) from christmas_clues")
    check(clues_db == "image:released,riddle:scheduled,song:released", f"BD: estados de las pistas correctos ({clues_db})")

    # ------------------------------------------------------------------
    # B recibe las pistas
    # ------------------------------------------------------------------
    B.reload(); B.wait_for_selector(".home__greeting")
    check(B.get_by_text("Copito trae 2 pistas nuevas").is_visible(), "B: el inicio anuncia 2 pistas nuevas (no la programada)")
    check(B.locator(".tree__clue").count() == 2, "B: el árbol cuelga una pequeña estrella por pista revelada")
    B.get_by_role("link", name="Descubrir la pista").click()
    B.wait_for_selector(".clue-cards")
    check(B.locator(".clue-card").count() == 2, "B: solo ve las 2 pistas reveladas; la programada sigue oculta")
    check("Copito trae 2 pistas nuevas" in B.inner_text(".clues-section"), "B: Copito trae la novedad")
    check(B.locator(".clue-card__content:visible").count() == 0, "B: las pistas recibidas empiezan cerradas")
    for i in range(2):
        B.locator(".clue-card__reveal:visible").first.click()
    check("Libro abierto" in B.inner_text(".clue-cards"), "B: descubre la canción")
    check(B.locator(".clue-card .clue__link").get_attribute("href").startswith("https://"), "B: el enlace de la canción es https")
    check(image_loaded(B, ".clue-card .private-image__img"), "B: ve el fragmento visual revelado (Storage privado)")
    check(B.locator(".clue-slots .clue-slot").count() == 3 and B.get_by_text("Las pistas se habilitan después").count() == 0,
          "B: puede escribir sus propias pistas (ya eligió)")
    shoot(B, "04-B-pistas-recibidas-1440")
    B.reload(); B.wait_for_selector(".clue-cards")
    check(B.locator(".clue-card__reveal:visible").count() == 0 and "Copito trae" not in B.inner_text(".clues-section"),
          "B: las pistas abiertas y vistas se recuerdan en el dispositivo")
    page_ok(B, "B", "pistas")

    # Pista programada que llega sola: segundo dispositivo de B con reloj simulado
    C = person("prueba.alison@example.com", "clave-prueba-alison", {"width": 412, "height": 915}, 2, fake_clock=True)
    go(C, "/pistas", ".clue-cards")
    sql("update christmas_clues set release_at = now() - interval '1 second' where kind = 'riddle'")
    check(C.locator(".clue-card").count() == 2, "C: antes de la comprobación periódica no aparece (no hay señal en tiempo real)")
    C.clock.fast_forward("01:05")
    try:
        C.wait_for_selector(".clue-card[data-kind=riddle]", timeout=8000)
        arrived = True
    except Exception:
        arrived = False
    check(arrived, "C: la pista programada aparece sola con la comprobación periódica (60 s)")
    C.context.close()

    # ------------------------------------------------------------------
    # Etapa VIII · Encuentro
    # ------------------------------------------------------------------
    go(A, "/encuentro", ".meeting")
    check(A.locator(".meeting .countdown__value").count() == 4, "A: el encuentro muestra la cuenta regresiva")
    check(A.get_by_text("La confirmación se habilitará el").is_visible(), "A: la confirmación está bloqueada hasta el día")
    check(A.locator(".celebrate .btn--gold").count() == 0, "A: no hay botón de confirmar antes del día")
    A.get_by_role("button", name="Guardar mi predicción").click()
    check("Elige un deseo" in A.inner_text(".prediction .form__alert"), "A: la predicción exige una opción")
    A.locator(".prediction .choice__card", has_text="Bufanda de lana").click()
    A.fill("textarea[name=prediction-note]", "La mencioné dos veces este mes")
    A.get_by_role("button", name="Guardar mi predicción").click()
    A.wait_for_selector("text=Guardada el")
    check(sql("select count(*) from christmas_predictions") == "1", "BD: predicción guardada")
    shoot(A, "05-A-encuentro-390")
    page_ok(A, "A", "encuentro")

    sql("update christmas_exchanges set celebration_at = now() - interval '1 minute' where slug = 'prueba-2026'")
    go(B, "/encuentro", ".celebrate")
    check(B.locator(".celebrate .checklist li[data-ok=true]").count() == 3, "B: el día del encuentro se cumplen los tres requisitos")
    B.get_by_role("button", name="Confirmar que celebramos").click()
    dialog_check(B, "B")
    confirm_dialog(B)
    B.wait_for_selector("text=Confirmaste la celebración")
    B.get_by_role("button", name="Retirar mi confirmación").click()
    confirm_dialog(B)
    B.wait_for_selector(".celebrate .btn--gold")
    check(True, "B: puede retirar su confirmación")
    B.get_by_role("button", name="Confirmar que celebramos").click()
    confirm_dialog(B)
    B.wait_for_selector("text=Confirmaste la celebración")
    check(sql("select completed_at is null from christmas_exchanges where slug='prueba-2026'") == "t", "BD: una confirmación no completa el intercambio")

    A.reload(); A.wait_for_selector(".celebrate")
    check(A.get_by_text("Alison (prueba) ya confirmó. Solo faltas tú.").is_visible(), "A: ve que Alison ya confirmó")
    A.get_by_role("button", name="Confirmar que celebramos").click()
    dialog_check(A, "A")
    confirm_dialog(A)
    A.wait_for_selector(".ceremony")
    check(A.locator(".ceremony .tree--celebrate").count() == 1, "A: la revelación final ilumina el árbol")
    check(A.inner_text(".ceremony__title") == "Nuestra pequeña Navidad", "A: ceremonia final con su título")
    shoot(A, "06-A-revelacion-final-390")
    A.locator(".ceremony button").click(); A.locator(".ceremony").wait_for(state="detached")

    # ------------------------------------------------------------------
    # Recuerdo final
    # ------------------------------------------------------------------
    A.wait_for_selector(".memories__title")
    check(A.inner_text(".memories__title") == "Nuestra pequeña Navidad — 2026", "A: título del recuerdo con el año")
    check(A.locator(".memory-choice").count() == 2, "A: aparecen las dos elecciones")
    choices = A.inner_text(".memory-choice >> nth=0") + A.inner_text(".memory-choice >> nth=1")
    check("Perfume de vainilla" in choices and "Libro de poesía" in choices, "A: se revela qué eligió cada uno")
    check("creía que recibiría «Bufanda de lana»" in choices and "La mencioné dos veces" in choices, "A: la predicción de Martin y su nota")
    check("Alison (prueba) no dejó una predicción." in choices, "A: sin predicción de Alison, se dice con naturalidad")
    body = A.inner_text(".memories")
    check(not any(w in body.lower() for w in ("acertó", "puntos:", "ganador", "ganó")), "A: sin puntuaciones ni ganadores")
    check(A.locator(".memory-letter__list li.is-chosen").count() == 2, "A: en las cartas se marca el deseo elegido de cada uno")
    check(A.locator(".memory-clues").nth(0).locator(".clue-card").count() == 3, "A: el recuerdo guarda sus tres pistas reveladas")
    check("prefirió el misterio completo" in A.inner_text(".memory-clues >> nth=1"), "A: Alison no dejó pistas")
    check("Algunos regalos terminan cuando se abre el envoltorio" in body, "A: frase final del recuerdo")
    check(A.locator(".tabs__label--short").nth(4).inner_text() == "Recuerdo", "A: la quinta sección pasa a ser «Recuerdo»")
    A.fill("textarea[name=reflection]", "La mejor Navidad a distancia que pudimos imaginar.")
    A.set_input_files(".memory-form input[type=file]", PHOTO)
    A.wait_for_selector("text=Se subirá al guardar")
    A.get_by_role("button", name="Guardar mi recuerdo").click()
    A.wait_for_selector(".memory-slot .memory-words")
    check(A.locator("textarea[name=reflection]").count() == 0, "A: tras guardar, sus palabras se muestran como recuerdo, no como formulario")
    check("La mejor Navidad a distancia" in A.inner_text(".memory-slot"), "A: ve sus palabras guardadas")
    check(image_loaded(A, ".memory-slot .private-image__img"), "A: la fotografía del recuerdo se guarda en privado y se ve")
    expect(A.get_by_role("button", name="Editar mis palabras")).to_be_focused()
    check(True, "A: el foco queda en «Editar mis palabras»")
    check("p. m.." not in A.inner_text(".memory-slot"), "A: la hora no termina con doble punto")
    A.get_by_role("button", name="Editar mis palabras").click()
    expect(A.locator("textarea[name=reflection]")).to_be_focused()
    A.get_by_role("button", name="Cancelar").click()
    A.wait_for_selector(".memory-slot .memory-words")
    A.get_by_role("button", name="Editar mis palabras").click()
    A.fill("textarea[name=reflection]", "La mejor Navidad a distancia que pudimos imaginar. Gracias.")
    A.get_by_role("button", name="Guardar mi recuerdo").click()
    A.wait_for_selector(".memory-slot .memory-words:has-text('Gracias.')")
    check(True, "A: puede editar sus palabras y vuelven a mostrarse como recuerdo")
    check(A.get_by_role("button", name="Imprimir o guardar como PDF").count() == 0, "A: sin opción de imprimir")
    shoot(A, "07-A-recuerdo-390")
    page_ok(A, "A", "recuerdo")

    # Operaciones ordinarias bloqueadas
    go(A, "/pistas", ".clue-slots")
    check(A.locator(".clue-slot__actions").count() == 0, "A: tras completar, las pistas son de solo lectura")
    go(A, "/eleccion", ".secret")
    check(A.locator("details.reopen").count() == 0 and A.locator("#detail-prepared").is_disabled(), "A: tras completar, la elección y el detalle no se modifican")
    check("desclasificado" in A.inner_text(".stage"), "A: Sapi desclasifica el expediente")

    B.reload()
    B.wait_for_selector(".ceremony")
    check(True, "B: la revelación final también aparece en su dispositivo (una vez)")
    B.locator(".ceremony button").click(); B.locator(".ceremony").wait_for(state="detached")
    go(B, "/recuerdo", ".memories__title")
    check("La mejor Navidad a distancia" in B.inner_text(".memory-words"), "B: lee las palabras de Martin")
    check(image_loaded(B, ".memory-words .private-image__img"), "B: ve la fotografía del recuerdo de Martin")
    B.reload(); B.wait_for_selector(".memories__title")
    check(B.locator(".ceremony").count() == 0, "B: la ceremonia final no se repite")
    shoot(B, "08-B-recuerdo-1440")
    page_ok(B, "B", "recuerdo")
    go(B, "/", ".tree-stage")
    check(B.locator(".tree--star-lit").count() == 1 and B.locator(".tree__gift").count() == 2, "B: el árbol queda completo con la estrella encendida")

    for who, page in (("A", A), ("B", B)):
        errs = [e for e in page.errors if "status of 400" not in e]
        check(not errs, f"{who}: sin errores en la consola {errs[:3]}")
    browser.close()

failed = [m for ok, m in results if not ok]
print(f"\n{len(results) - len(failed)}/{len(results)} comprobaciones superadas")
sys.exit(1 if failed else 0)
