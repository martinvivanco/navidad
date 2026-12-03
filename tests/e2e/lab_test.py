"""
Ejecuta tools/laboratorio.html contra el emulador local de la API
(tests/local/supabase_api_emulator.py): las peticiones a Supabase se
redirigen al emulador, que las aplica sobre un Postgres local real.

Uso: BASE_URL=http://localhost:8080/navidad/ EMULATOR=http://127.0.0.1:54321 python3 tests/e2e/lab_test.py
"""
import os
import sys
from playwright.sync_api import sync_playwright

BASE = os.environ.get("BASE_URL", "http://localhost:8080/navidad/")
EMU = os.environ.get("EMULATOR", "http://127.0.0.1:54321")
SUPA = "https://xfpydxgevlmiqpzljgiu.supabase.co"
SHOT = os.environ.get("SHOT", "/tmp/laboratorio.png")
ACCOUNTS = {
    "a_email": "prueba.martin@example.com", "a_password": "clave-prueba-martin",
    "b_email": "prueba.alison@example.com", "b_password": "clave-prueba-alison",
    "x_email": "prueba.intruso@example.com", "x_password": "clave-prueba-intruso",
}

with sync_playwright() as p:
    chrome = os.environ.get("CHROME_PATH")
    browser = p.chromium.launch(executable_path=chrome, args=["--no-sandbox"]) if chrome else p.chromium.launch()
    ctx = browser.new_context(viewport={"width": 1280, "height": 900})

    def forward(route, request):
        resp = route.fetch(url=request.url.replace(SUPA, EMU))
        route.fulfill(response=resp)

    ctx.route(f"{SUPA}/**", forward)
    page = ctx.new_page()
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.goto(BASE + "tools/laboratorio.html")
    for name, value in ACCOUNTS.items():
        page.fill(f"input[name={name}]", value)
    page.click("#lab-run")
    page.wait_for_selector("#lab-summary[data-state]", timeout=120_000)
    summary = page.inner_text("#lab-summary")
    items = page.eval_on_selector_all("#lab-log li", "els => els.map(e => e.dataset.result + ' | ' + e.innerText.replace(/\\n/g, ' — '))")
    page.screenshot(path=SHOT, full_page=True)
    browser.close()

for line in items:
    print(line)
print("\n" + summary)
print("Errores de página:", errors or "ninguno")
sys.exit(0 if "Validación superada" in summary else 1)
