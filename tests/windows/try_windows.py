"""Stark for Windows on a clean Windows, the way somebody new meets it: install, open, answer the first questions, ask
something (the real server answers), look at every settings page, run code, change to Arabic, close, update over it,
uninstall. This Windows is an English one, so Stark must meet them in English.
python tests/windows/try_windows.py <Stark-Setup.exe> <folder for pictures>"""
import json, os, shutil, subprocess, sys, time, urllib.request, winreg
from pathlib import Path

SETUP, OUT = Path(sys.argv[1]).resolve(), Path(sys.argv[2]).resolve()
HOME = Path(os.environ["LOCALAPPDATA"]) / "Programs" / "Stark"
START = Path(os.environ["APPDATA"]) / "Microsoft/Windows/Start Menu/Programs/Stark.lnk"
KEY = r"Software\Microsoft\Windows\CurrentVersion\Uninstall\Stark"
URL = "http://127.0.0.1:8765"
LOG = HOME / "data/app.log"
FAILS = []
# Arabic words on the page, other than the language's own name in the language switches
ARABIC_LEFT = r"""() => { const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT), out = []; while (w.nextNode()) { const n = w.currentNode;
  if (/[\u0600-\u06ff]/.test(n.data) && !n.parentElement.closest('.lang-pick, [name=ui_lang], label:has([name=ui_lang]), script')) out.push(n.data.trim().slice(0, 60)); } return out; }"""


def check(cond, what):
    print(("PASS " if cond else "FAIL ") + what, flush=True)
    if not cond:
        FAILS.append(what)


def info():
    try:
        return json.load(urllib.request.urlopen(URL + "/api/info", timeout=5))
    except Exception:
        return None


def in_registry():
    try:
        with winreg.OpenKey(winreg.HKEY_CURRENT_USER, KEY) as k:
            return winreg.QueryValueEx(k, "DisplayVersion")[0]
    except OSError:
        return None


def desktop_picture(name):
    ps = ("Add-Type -AssemblyName System.Windows.Forms,System.Drawing; $b=[Windows.Forms.Screen]::PrimaryScreen.Bounds;"
          "$i=New-Object Drawing.Bitmap $b.Width,$b.Height; [Drawing.Graphics]::FromImage($i).CopyFromScreen(0,0,0,0,$i.Size);"
          f"$i.Save('{OUT / name}')")
    subprocess.run(["powershell", "-NoProfile", "-Command", ps], check=False)


def open_stark():
    env = dict(os.environ)
    for name in ("PYTHONHOME", "PYTHONPATH", "pythonLocation"):
        env.pop(name, None)
    env["STARK_TRACE"] = "1"
    env["PATH"] = r"C:\Windows\System32;C:\Windows"   # a computer with no Python and no tools of its own
    started = time.time()
    p = subprocess.Popen([str(HOME / "python/pythonw.exe"), str(HOME / "run_assistant.pyw")], cwd=HOME, env=env)
    while time.time() - started < 90 and not info():
        time.sleep(.5)
    print(f"open after {time.time() - started:.1f}s", flush=True)
    return p


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    t = time.time()
    r = subprocess.run([str(SETUP), "/S"], timeout=300)
    check(r.returncode == 0 and in_registry(), f"installed quietly in {time.time() - t:.0f}s, version {in_registry()}")
    check(START.exists(), "in the Start menu")
    py = HOME / "python/python.exe"
    code = ("import ssl,sqlite3,ctypes,lzma,bz2,tkinter,asyncio,sys;print(sys.version);print(ssl.OPENSSL_VERSION,tkinter.Tcl().eval('info patchlevel'));"
            "import fastapi,httpx,webview,clr,pylnk3,pip;print('libraries')")
    r = subprocess.run([str(py), "-c", code], capture_output=True, text=True, env={"SystemRoot": r"C:\Windows", "PATH": r"C:\Windows\System32", "TEMP": os.environ["TEMP"]})
    print(r.stdout, r.stderr[-1500:])
    check("libraries" in r.stdout, "its own Python has everything")

    p = open_stark()
    check(bool(info()), "Stark opens")
    i = info() or {}
    check(i.get("first_time") and i.get("served") and i.get("version"), f"a first visit, no keys: {i}")
    from playwright.sync_api import sync_playwright
    with sync_playwright() as pw:
        # the real window is seen with pictures of the desktop; its pages are worked in Edge at the same address
        b = pw.chromium.launch(channel="msedge")
        page = b.new_context(viewport={"width": 1120, "height": 780}, device_scale_factor=1.5).new_page()
        page.goto(URL)
        page.wait_for_selector("#hello[open]", timeout=30000)
        page.wait_for_timeout(2500)
        print("free:", page.inner_text("#hello-free"))
        check("40" in page.inner_text("#hello-free"), "the server says 40 a day")
        check(page.evaluate("document.documentElement.lang + document.documentElement.dir") == "enltr" and "I'm Stark" in page.inner_text("#hello"), "an English Windows is met in English")
        check(page.evaluate(ARABIC_LEFT) == [], f"no Arabic left at the start {page.evaluate(ARABIC_LEFT)}")
        desktop_picture("0-window.png")
        page.screenshot(path=OUT / "1-hello.png")
        page.fill("#hello-form [name=user_name]", "Sara")
        page.fill("#hello-form [name=city]", "London")
        page.click("#hello-form [type=submit]")
        page.wait_for_function("document.querySelector('#greeting').textContent.includes('Sara')")
        try:
            page.wait_for_selector("#today:not([hidden])", timeout=30000)
        except Exception:
            print("no Today")
        page.wait_for_timeout(1500)
        page.screenshot(path=OUT / "2-home.png")
        p.terminate()   # opened again, so his real window is past the first questions too
        p.wait(20)
        time.sleep(3)
        p = open_stark()
        page.goto(URL)
        page.wait_for_function("typeof state !== 'undefined' && state.info && !state.info.first_time")
        logs = LOG.read_text(encoding="utf-8", errors="replace")
        check("WebView2" not in logs, "in his own window")

        def ask(text, name, limit=150):
            began = time.time()
            page.fill("#input", text)
            page.press("#input", "Enter")
            page.wait_for_timeout(1500)
            while time.time() - began < limit and page.evaluate("state.busy"):
                card = page.locator(".confirm-actions .primary:visible")
                if card.count():
                    print("  approved a card")
                    card.first.click()
                page.wait_for_timeout(700)
            answer = page.locator("#messages .msg.assistant").last.inner_text()
            print(f"--- {text}\n{answer}\n--- {time.time() - began:.1f}s", flush=True)
            page.wait_for_timeout(900)
            page.screenshot(path=OUT / f"{name}.png")
            desktop_picture(f"{name}-window.png")
            return answer
        a = ask("Hi! What can you do for me on this laptop?", "3-chat")
        check(len(a) > 60 and "key" not in a[:80] and not any("\u0600" <= c <= "\u06ff" for c in a), "a real answer in English, with no keys")
        a = ask("Make a folder called Trips in my Documents", "4-folder")
        docs = [Path(os.environ["USERPROFILE"]) / "Documents" / "Trips", Path(os.environ["USERPROFILE"]) / "OneDrive/Documents/Trips"]
        check(any(d.is_dir() for d in docs), "he really made the folder")
        page.click("#new-chat")
        a = ask("Write a Python program that adds up the prime numbers below 1000, run it, and tell me the result", "5-code", 240)
        check("76127" in "".join(c for c in a if c not in ",٬\u202f\u00a0\u2009 ").translate(str.maketrans("٠١٢٣٤٥٦٧٨٩", "0123456789")), "he wrote and ran a program")
        # looking things up, with no keys
        page.click("#new-chat")
        a = ask("Search the web: in which year was Python 3.0 released? Give me a link.", "5d-web")
        check("tool web_search" in LOG.read_text(encoding="utf-8", errors="replace"), "the search was a real one")
        check("2008" in a and page.locator("#messages .msg.assistant .body a").count() > 0, "he searched the web and gave a link")
        # deep research, in his files too
        trips = next(d for d in docs if d.is_dir())
        (trips / "tigris lecture.txt").write_text("Lecture 4: the Tigris river is about 1,900 km long and starts in Turkey.", encoding="utf-8")
        page.click("#new-chat")
        page.click("#deep")
        page.check("#extras input")
        a = ask("How long is the Tigris river, and where does it start?", "5e-research", 300)
        titles = page.eval_on_selector_all("#messages h2", "hs => hs.map(h => h.textContent)")
        links = page.eval_on_selector_all("#messages .msg.assistant .body a", "as => as.map(a => a.href)")
        print("sources:", links)
        check("Sources" in titles and len(set(links)) >= 2, "a deep research with its sources")
        check("tigris lecture.txt" in a, "his own file is one of them")
        # skills: the checked list, one added from GitHub, and used
        shutil.copy2(SETUP.parent / "skills.json", HOME / "data" / "skills-list.json")
        page.click("#open-skills")
        page.click("#skills-page .ex-top .ex-tab:has-text('Add skills')")
        page.wait_for_selector("#skills-page .sk-card[data-name]")
        page.wait_for_timeout(800)
        page.screenshot(path=OUT / "5f-skills.png")
        page.fill("#skills-page .sk-search input", "swot analysis")
        page.press("#skills-page .sk-search input", "Enter")
        page.click("#skills-page [data-name=swot-analysis] .ghost-btn")
        page.click(".toast-action", timeout=40000)
        check("wot" in page.inner_text("#extras").lower(), "a skill came from its project and is ready to use")
        a = ask("A small tea shop near a university", "5g-skill", 200)
        check("strength" in a.lower() and "threat" in a.lower(), "and he worked by it")
        # work by himself: a reminder now, and the morning
        def keys(*pressed):
            import ctypes
            for k in pressed:
                ctypes.windll.user32.keybd_event(k, 0, 0, 0)
            for k in reversed(pressed):
                ctypes.windll.user32.keybd_event(k, 0, 2, 0)
        keys(0x5B, 0x4E)   # Win+N, where a new Windows starts with "do not disturb" on; its button is the first
        time.sleep(3)
        keys(0x0D)
        time.sleep(1)
        desktop_picture("5h-0-quiet-off.png")
        keys(0x1B)
        time.sleep(1)
        done = page.evaluate("""async () => { const h = {'Content-Type': 'application/json', 'X-Stark-Token': TOKEN};
            const make = async (b) => (await (await fetch('/api/tasks', {method: 'POST', headers: h, body: JSON.stringify(b)})).json()).tasks;
            const a = await make({kind: 'remind', title: 'Study', prompt: 'Study the electricity chapter', when: {kind: 'every', hours: 5}});
            const b = await make({kind: 'morning', title: 'Morning', when: {kind: 'days', at: '08:00'}});
            const id = (l, t) => l.find((x) => x.title === t).id;
            await fetch('/api/tasks/' + id(b, 'Study') + '/run', {method: 'POST', headers: h, body: '{}'});
            return id(b, 'Morning'); }""")
        page.wait_for_function("document.querySelector('#toast').innerText.includes('Study the electricity')", timeout=20000)
        time.sleep(1.5)
        desktop_picture("5h-notification.png")
        keys(0x5B, 0x4E)
        time.sleep(2.5)
        desktop_picture("5h-notification-list.png")
        keys(0x1B)
        time.sleep(1)
        check("No notification" not in LOG.read_text(encoding="utf-8", errors="replace"), "a Windows notification with no trouble")
        page.evaluate("id => fetch('/api/tasks/' + id + '/run', {method: 'POST', headers: {'Content-Type': 'application/json', 'X-Stark-Token': TOKEN}, body: '{}'})", done)
        page.wait_for_function("document.querySelector('#toast').innerText.startsWith('Morning')", timeout=90000)
        said = page.evaluate("fetch('/api/tasks', {headers: {'X-Stark-Token': TOKEN}}).then(r => r.json()).then(d => d.tasks.find(t => t.title === 'Morning').last)")
        print("morning:", said)
        check(said["ok"] and len(said["text"]) > 80, "he told the morning")
        page.click("#open-tasks")
        page.wait_for_selector("#tasks-page .task")
        page.wait_for_timeout(700)
        page.screenshot(path=OUT / "5i-tasks.png")
        check(page.evaluate(ARABIC_LEFT) == [], f"no Arabic left on the tasks {page.evaluate(ARABIC_LEFT)}")
        page.click("#new-chat")
        page.click("#open-settings")
        page.wait_for_selector("#settings[open]")
        for n, name in enumerate(["identity", "voice", "memory", "brain", "tools", "today", "phone"], 1):
            page.click(f"#settings .set-row[data-page={name}]")
            page.wait_for_timeout(1500 if name == "brain" else 600)
            page.screenshot(path=OUT / f"settings-{n}-{name}.png")
            check(page.evaluate(ARABIC_LEFT) == [], f"no Arabic left on {name} {page.evaluate(ARABIC_LEFT)}")
        page.click("#settings .set-row[data-page=identity]")
        page.check("[name=start_with_windows]")
        page.click("#settings-form [type=submit]")
        page.wait_for_timeout(2500)
        startup = Path(os.environ["APPDATA"]) / "Microsoft/Windows/Start Menu/Programs/Startup/Stark.lnk"
        check(startup.exists(), "start with Windows works from the installed copy")
        page.click("#open-settings")
        page.wait_for_selector("#settings[open]")
        page.click("#settings .set-row[data-page=identity]")
        page.select_option("[name=ui_lang]", "ar")
        page.click("#settings-form [type=submit]")
        page.wait_for_function("document.documentElement.dir === 'rtl' && typeof state !== 'undefined' && state.info")
        page.wait_for_timeout(2500)
        page.screenshot(path=OUT / "5a-arabic.png")
        page.click("#open-skills")
        page.wait_for_selector("#skills-page .sk-card")
        page.click("#skills-page .ex-top .ex-tab:nth-of-type(2)")
        page.wait_for_selector("#skills-page .sk-card[data-name]")
        page.wait_for_timeout(800)
        page.screenshot(path=OUT / "5j-skills-ar.png")
        page.click("#new-chat")
        check("محادثة جديدة" in page.inner_text("body"), "the switch in settings turns it all Arabic")
        speech = page.evaluate("""async () => { const r = await fetch('/api/speak', {method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({text:'هلا بيك، آني ستارك.', lang:'ar'})});
            const b = await r.arrayBuffer(); return [r.status, b.byteLength, r.status===200 ? '' : new TextDecoder().decode(b).slice(0,300)]; }""")
        print("speech:", speech)
        check(speech[0] == 200 and speech[1] > 10000, "he speaks with no keys")
        desktop_picture("5b-before-browser.png")
        done = page.evaluate("""() => fetch('/api/browser/do', {method: 'POST', headers: {'Content-Type': 'application/json', 'X-Stark-Token': TOKEN},
            body: JSON.stringify({what: 'go', url: 'https://example.org'})}).then(async (r) => [r.status, await r.text()])""")
        print("by hand:", str(done)[:500])
        time.sleep(4)
        desktop_picture("5c-by-hand.png")
        page.click("#new-chat")
        a = ask("افتح موقع https://example.com بالمتصفح مالتك وكلي شنو مكتوب بيه", "6-browser", 240)
        state = page.evaluate("fetch('/api/browser/wait?seen=-1', {headers: {'X-Stark-Token': TOKEN}}).then(r => r.json())")
        print("browser:", json.dumps(state, ensure_ascii=False)[:600])
        check(any(u in json.dumps(state) for u in ("example.com", "iana.org")), "his own browser opened the site, with no keys")
    again = subprocess.run([str(SETUP), "/S"], timeout=120)
    check(again.returncode == 3, f"an update while Stark is open waits for him to be closed ({again.returncode})")
    p.terminate()
    p.wait(20)
    time.sleep(3)
    kept = (HOME / "settings.json").read_text(encoding="utf-8")
    (HOME / "app" / "old_file.py").write_text("x")
    r = subprocess.run([str(SETUP), "/S"], timeout=300)
    check(r.returncode == 0 and (HOME / "settings.json").read_text(encoding="utf-8") == kept and any((HOME / "data/chats").iterdir()), "an update keeps settings and chats")
    check(not (HOME / "app" / "old_file.py").exists(), "and leaves no old program files")
    p = open_stark()
    i = info() or {}
    check(i.get("user_name") == "Sara" and not i.get("first_time"), "after it he knows her still")
    time.sleep(4)
    desktop_picture("7-after-update.png")
    p.terminate()
    p.wait(20)
    time.sleep(3)
    subprocess.run([str(HOME / "Uninstall.exe"), "/S", f"_?={HOME}"], timeout=200)
    check(in_registry() is None and not START.exists() and not (HOME / "python").exists() and not startup.exists(), "uninstalled")
    check((HOME / "settings.json").exists(), "a quiet uninstall keeps her chats and settings")
    print("ALL GOOD" if not FAILS else f"FAILED: {FAILS}")
    return bool(FAILS)


try:
    bad = main()
finally:
    import base64, io
    from PIL import Image
    for f in sorted(OUT.glob("*.png")):   # small copies in the log
        im, buf = Image.open(f).convert("RGB"), io.BytesIO()
        im.save(buf, "JPEG", quality=80)
        print(f"@@{f.stem} " + base64.b64encode(buf.getvalue()).decode())
    try:
        print("==== app.log\n" + (LOG.read_text(encoding="utf-8", errors="replace"))[-9000:], flush=True)
    except OSError:
        pass
sys.exit(bad)
