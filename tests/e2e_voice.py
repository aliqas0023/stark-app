"""Stark's own voice: the speech from the server is played through Stark's voice (a little deeper and calmer, with a
light digital sheen and a small room), and the plain voice is kept for whoever prefers it."""
import asyncio
import io
import json
import math
import struct
import subprocess
import sys
import time
import wave
from pathlib import Path

from playwright.async_api import async_playwright

HERE = Path(__file__).resolve().parent.parent
PORT = 8802
failures = []


def tone(seconds=0.6, rate=24000):
    buf = io.BytesIO()
    with wave.open(buf, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(rate)
        w.writeframes(b"".join(struct.pack("<h", int(9000 * math.sin(2 * math.pi * 220 * i / rate))) for i in range(int(seconds * rate))))
    return buf.getvalue()


def check(cond, what):
    print(("PASS " if cond else "FAIL ") + what)
    if not cond:
        failures.append(what)


async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox", "--autoplay-policy=no-user-gesture-required"])
        ctx = await b.new_context(viewport={"width": 390, "height": 844}, locale="ar-IQ")
        await ctx.add_init_script("""if (window === window.top && !localStorage.getItem('stark.settings'))
          localStorage.setItem('stark.settings', JSON.stringify({ groqKey: 'gsk_test', uiLang: 'ar' }));""")
        spoken = []

        async def tts(route):
            spoken.append(json.loads(route.request.post_data or "{}"))
            await route.fulfill(status=200, headers={"Content-Type": "audio/wav", "Access-Control-Allow-Origin": "*"}, body=tone())
        await ctx.route("https://api.groq.com/openai/v1/audio/speech", tts)
        page = await ctx.new_page()

        async def slow_tts(route):
            spoken.append(json.loads(route.request.post_data or "{}"))
            await route.fulfill(status=200, headers={"Content-Type": "audio/wav", "Access-Control-Allow-Origin": "*"}, body=tone(1.5))
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        await page.goto(f"http://127.0.0.1:{PORT}/www/")
        await page.wait_for_selector("#input")

        r = await page.evaluate("""(async () => {
          const c = new OfflineAudioContext(1, 24000, 24000);
          const b = c.createBuffer(1, 24000, 24000);
          const d = b.getChannelData(0);
          for (let i = 0; i < d.length; i++) d[i] = 0.3 * Math.sin(2 * Math.PI * 220 * i / 24000);
          const out = await VoiceFx.render(b);
          const x = out.getChannelData(0);
          let sum = 0, peak = 0;
          for (const v of x) { sum += v * v; peak = Math.max(peak, Math.abs(v)); }
          return { seconds: out.duration, rms: Math.sqrt(sum / x.length), peak, rate: VoiceFx.RATE };
        })()""")
        check(0.9 < r["rate"] < 1, f"Stark's voice is a little deeper and calmer (rate {r['rate']})")
        check(r["seconds"] >= 1 / r["rate"] - 0.01, f"nothing is cut off: {r['seconds']:.2f}s for 1s of speech")
        check(r["rms"] > 0.05, f"it is not silent (rms {r['rms']:.3f})")
        check(r["peak"] <= 1.0, f"it never clips (peak {r['peak']:.2f})")

        # Stark's voice is made ahead (rendered to a sound file) and played like any other sound, so the iPhone
        # plays it even on silent and after the mic was used; it is one of the voices in the lists
        w = await page.evaluate("""(async () => {
          const c = new OfflineAudioContext(1, 24000, 24000);
          const b = c.createBuffer(1, 24000, 24000);
          const d = b.getChannelData(0);
          for (let i = 0; i < d.length; i++) d[i] = 0.3 * Math.sin(2 * Math.PI * 220 * i / 24000);
          const wav = await VoiceFx.toWav(new Blob([VoiceFx.encodeWav(b)], { type: 'audio/wav' }));
          const head = new TextDecoder().decode(new Uint8Array(await wav.slice(0, 4).arrayBuffer()));
          return { type: wav.type, head, size: wav.size };
        })()""")
        check(w["head"] == "RIFF" and w["type"] == "audio/wav" and w["size"] > 40000, f"Stark's voice is made into a sound file {w}")

        await page.evaluate("""(() => { window.__fx = 0; window.__played = 0; const real = VoiceFx.toWav;
          VoiceFx.toWav = (...a) => { window.__fx++; return real(...a); };
          const play = HTMLMediaElement.prototype.play;
          HTMLMediaElement.prototype.play = function () { window.__played++; return play.call(this); }; })()""")
        await page.evaluate("Voice.speak('هلا، شلونك؟')")
        await page.wait_for_function("!Voice.isSpeaking()", timeout=15000)
        check(len(spoken) == 1, "the words were turned into speech once")
        check(spoken[0]["voice"] == "abdullah", f"Stark's Arabic voice is built on a deep voice ({spoken[0]['voice']})")
        check(await page.evaluate("window.__fx") == 1, "the speech went through Stark's voice")
        check(await page.evaluate("window.__played") == 1, "and played as a sound file")

        # the next piece is fetched and made ready while the one before it plays, so the speech doesn't stop between pieces
        await page.evaluate("""(() => { window.__t = { ended: [], made: [] };
          const play = HTMLMediaElement.prototype.play;
          HTMLMediaElement.prototype.play = function () {
            this.addEventListener('ended', () => window.__t.ended.push(performance.now()), { once: true });
            return play.call(this);
          };
          const toWav = VoiceFx.toWav;
          VoiceFx.toWav = (...a) => { window.__t.made.push(performance.now()); return toWav(...a); }; })()""")
        times_before = len(spoken)
        await page.evaluate("""(() => { window.__reqs = []; const f = window.fetch;
          window.fetch = (u, o) => { if (String(u).includes('/audio/speech')) window.__reqs.push(performance.now()); return f(u, o); }; })()""")
        await page.route("https://api.groq.com/openai/v1/audio/speech", lambda r: asyncio.ensure_future(slow_tts(r)))
        long_ar = "هذا أول جزء من الكلام وهو طويل شوية حتى ينقسم على أكثر من قطعة واحدة بالصوت ونشوف شلون يكمل بدون ما يوكف. " * 1 + \
                  "وهذا الجزء الثاني من الكلام وهم طويل شوية حتى يصير قطعة ثانية بالصوت وما يوكف بين القطع أبداً بالمرة هنا. " + \
                  "وهذا الجزء الثالث والأخير من الكلام حتى نتأكد إن كل قطعة تتجهز قبل ما تخلص اللي قبلها بالضبط وبدون أي توقف."
        await page.evaluate(f"Voice.speak({long_ar!r})")
        await page.wait_for_function("!Voice.isSpeaking()", timeout=30000)
        reqs = await page.evaluate("window.__reqs")
        ended = await page.evaluate("window.__t.ended")
        made = await page.evaluate("window.__t.made")
        check(len(reqs) >= 3, f"the speech came in pieces ({len(reqs)}) {[round(x) for x in reqs]} ended {[round(x) for x in ended]}")
        check(len(made) >= 2 and len(ended) >= 1 and made[1] < ended[0] - 300,
              f"the second piece was made in Stark's voice before the first one finished {[round(x) for x in made]} {[round(x) for x in ended]}")

        await page.evaluate("saveSettings({ voiceEn: 'hannah' })")
        fx_before = await page.evaluate("window.__fx")
        await page.evaluate("Voice.speak('hello there')")
        await page.wait_for_function("!Voice.isSpeaking()", timeout=15000)
        check(spoken[-1]["voice"] == "hannah", "another voice is used as it is")
        check(await page.evaluate("window.__fx") == fx_before, "a plain voice skips the effect")

        await page.evaluate("openSettings('voice')")
        await page.wait_for_timeout(300)
        en = await page.locator("#voice-en option").all_inner_texts()
        check(en[-1] == "Stark" and en[-2] == "Hannah", f"Stark is in the English list, next to Hannah {en}")
        check("ستارك" in await page.locator("#voice-ar").inner_text() or "Stark" in await page.locator("#voice-ar").inner_text(),
              "and in the Arabic list")
        check(await page.locator("#voice-style").count() == 0, "no separate switch: it is chosen like any voice")

        # English speech that Groq refuses (its terms not yet accepted on that account) does not take the Arabic voice
        # down with it, and the note says exactly why and what to do
        await page.evaluate("document.getElementById('settings-page') && closeSettings && closeSettings()")
        asked = []
        async def picky(route):
            body = json.loads(route.request.post_data or "{}")
            asked.append(body)
            if body["model"].endswith("english"):
                await route.fulfill(status=400, headers={"Content-Type": "application/json", "Access-Control-Allow-Origin": "*"},
                    body=json.dumps({"error": {"message": "The model `canopylabs/orpheus-v1-english` requires terms acceptance. Please have the org admin accept the terms at https://console.groq.com/playground?model=canopylabs%2Forpheus-v1-english",
                                               "type": "invalid_request_error", "code": "model_terms_required"}}))
            else:
                await route.fulfill(status=200, headers={"Content-Type": "audio/wav", "Access-Control-Allow-Origin": "*"}, body=tone(0.3))
        await page.unroute("https://api.groq.com/openai/v1/audio/speech")
        await page.route("https://api.groq.com/openai/v1/audio/speech", picky)
        await page.evaluate("""(() => { window.__notes = []; window.__phone = [];
          Voice.setup({ onNote: (m) => window.__notes.push(m) });
          window.speechSynthesis.speak = (u) => { window.__phone.push(u.text); setTimeout(() => u.onend && u.onend(), 10); }; })()""")
        await page.evaluate("Voice.speak('هلا بيك. This part is in English. ورجعنا للعربي.')")
        await page.wait_for_function("!Voice.isSpeaking()", timeout=20000)
        models = [x["model"].split("-")[-1] for x in asked]
        phone = await page.evaluate("window.__phone")
        notes = await page.evaluate("window.__notes")
        check(models.count("saudi") == 2, f"both Arabic pieces still came from Groq's voice {models}")
        check(phone == ["This part is in English."], f"only the English piece used the phone's voice {phone}")
        check(len(notes) == 1 and "console.groq.com" in notes[0] and ("شروط" in notes[0] or "terms" in notes[0].lower()),
              f"the note says the English voice needs its terms accepted, and where {notes}")
        asked.clear()
        await page.evaluate("Voice.speak('Again in English.')")
        await page.wait_for_function("!Voice.isSpeaking()", timeout=20000)
        check(asked == [], f"a refused voice is not asked again right away {asked}")
        check(len(await page.evaluate("window.__notes")) == 1, "and the note is not repeated")
        check(not errors, f"no errors {errors}")
        await b.close()


if __name__ == "__main__":
    server = subprocess.Popen([sys.executable, "-m", "http.server", str(PORT), "--bind", "127.0.0.1"], cwd=HERE,
                              stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    time.sleep(0.8)
    try:
        asyncio.run(main())
    finally:
        server.terminate()
    print("FAILED: " + (", ".join(failures) if failures else "none"))
    sys.exit(1 if failures else 0)
