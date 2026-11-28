"""Capture Guild Hall screenshots. Usage: python3 tools/screenshot.py [base_url] [--gemini] [--cursor] [--notify]"""
import sys, os
from playwright.sync_api import sync_playwright
flags = {a for a in sys.argv[1:] if a.startswith('--')}
args = [a for a in sys.argv[1:] if not a.startswith('--')]
BASE = args[0] if args else 'http://127.0.0.1:8787'
OUT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
errors = []
with sync_playwright() as p:
    try: b = p.chromium.launch(executable_path='/usr/bin/google-chrome')
    except Exception: b = p.chromium.launch()
    def shot(path, url, w=1440, h=900, dpr=1, wait=1400, js=None, grant_notifications=False):
        pg = b.new_page(viewport={'width': w, 'height': h}, device_scale_factor=dpr)
        if grant_notifications:
            try: pg.context.grant_permissions(['notifications'])
            except Exception: pass
        pg.on('pageerror', lambda e: errors.append(str(e)))
        pg.on('console', lambda m: errors.append(m.text) if m.type == 'error' else None)
        pg.goto(BASE + url); pg.wait_for_timeout(wait)
        if js: pg.evaluate(js); pg.wait_for_timeout(900)
        dest = path if os.path.isabs(path) else os.path.join(OUT, path)
        os.makedirs(os.path.dirname(dest) or '.', exist_ok=True)
        pg.screenshot(path=dest); pg.close()
    if '--notify' in flags:
        os.makedirs(os.path.join(OUT, 'screenshots'), exist_ok=True)
        shot(os.path.join(OUT, 'screenshots', 'quest-notify.png'), '/?still&log#/home', wait=2500, grant_notifications=True)
        b.close()
        print('wrote', os.path.join(OUT, 'screenshots', 'quest-notify.png'))
        print('errors:', errors or 'none')
        raise SystemExit(0)
    shot('app-home.png', '/?still&t=3.3#/home')
    shot('preview.png', '/?still&t=3.3#/home')
    shot('app-quests.png', '/?still#/quests')
    shot('app-mobile.png', '/?still&t=3.3#/home', 390, 844, 3)
    if '--gemini' in sys.argv:
        shot('preview-gemini.png', '/?still&t=3.3&open=gemini#/home', wait=2500)
        shot('app-inbox.png', '/?still#/inbox', wait=2000)
    if '--cursor' in sys.argv:
        shot('preview-cursor.png', '/?still&t=3.3&open=cursor#/home', wait=2500)
    b.close()
print('errors:', errors or 'none')
