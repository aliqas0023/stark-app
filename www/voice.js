"use strict";

/* Voice on the phone: Groq Whisper listens, Groq voices speak (the iPhone's own voices if that fails).
   iPhones only let a page play sound it was allowed to play once by a tap, so one player is unlocked and reused. */
const Voice = (() => {
  const t = (key) => (typeof I18n !== "undefined" ? I18n.t(key) : key);
  const TTS_MODELS = { ar: "canopylabs/orpheus-arabic-saudi", en: "canopylabs/orpheus-v1-english" };
  const STARK_BASE = { ar: "abdullah", en: "daniel" };
  const SILENT = "data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YQAAAAA=";
  let settings = () => ({});
  let onNote = () => {};
  let playing = null;
  const player = new Audio();
  player.playsInline = true;
  let unlocked = false;

  function unlock() {
    if (unlocked) return;
    unlocked = true;
    player.src = SILENT;
    player.play().then(() => player.pause()).catch(() => { unlocked = false; });
    if (window.VoiceFx) VoiceFx.unlock();
    if (window.speechSynthesis) speechSynthesis.getVoices();
  }

  function pickMime() {
    const types = ["audio/mp4", "audio/webm;codecs=opus", "audio/webm", "audio/aac"];
    return types.find((t) => window.MediaRecorder && MediaRecorder.isTypeSupported(t)) || "";
  }

  async function openMic() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) throw new Error(t("noMic"));
    try { if (navigator.audioSession) navigator.audioSession.type = "play-and-record"; } catch (_) {}
    try {
      return await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
    } catch (e) {
      throw new Error(t("micPermission"));
    }
  }

  /* Records until stop(), or (auto) until you stop talking. Resolves to a Blob, or null when nothing was said. */
  function record({ auto = false, waitMs = 8000, silenceMs = 1300, maxMs = 45000 } = {}) {
    let stopFn = () => {};
    const done = (async () => {
      const stream = await openMic();
      const mime = pickMime();
      const rec = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
      const parts = [];
      rec.ondataavailable = (e) => { if (e.data && e.data.size) parts.push(e.data); };
      const stopped = new Promise((resolve) => { rec.onstop = resolve; });
      let heard = !auto, timer = null, ctx = null;
      const finish = () => { if (timer) clearInterval(timer); if (rec.state !== "inactive") rec.stop(); };
      stopFn = finish;
      rec.start(250);
      if (auto) {
        ctx = new (window.AudioContext || window.webkitAudioContext)();
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 1024;
        ctx.createMediaStreamSource(stream).connect(analyser);
        const data = new Float32Array(analyser.fftSize);
        const start = performance.now();
        let floor = 0, samples = 0, lastVoice = 0;
        timer = setInterval(() => {
          analyser.getFloatTimeDomainData(data);
          let sum = 0;
          for (const v of data) sum += v * v;
          const rms = Math.sqrt(sum / data.length);
          const now = performance.now();
          if (now - start < 400) { floor += rms; samples += 1; return; }
          const threshold = Math.max((floor / Math.max(samples, 1)) * 2.5, 0.015);
          if (rms > threshold) { heard = true; lastVoice = now; }
          if ((heard && now - lastVoice > silenceMs) || (!heard && now - start > waitMs) || now - start > maxMs) finish();
        }, 50);
      } else {
        timer = setTimeout(finish, maxMs);
      }
      await stopped;
      stream.getTracks().forEach((t) => t.stop());
      if (ctx) ctx.close();
      if (!heard || !parts.length) return null;
      return new Blob(parts, { type: rec.mimeType || mime || "audio/mp4" });
    })();
    return { done, stop: () => stopFn() };
  }

  async function transcribe(blob) {
    const access = Brain.groqAccess(settings());
    if (!access) throw new Error(t("sttNeedsNet"));
    const ext = (blob.type || "").includes("webm") ? "webm" : "m4a";
    const form = new FormData();
    form.append("file", blob, "speech." + ext);
    form.append("model", "whisper-large-v3-turbo");
    form.append("response_format", "json");
    let res;
    try {
      res = await fetch(access.url + "/audio/transcriptions", { method: "POST", headers: access.headers, body: form });
    } catch (_) {
      throw new Error(t("sttOffline"));
    }
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(res.status === 429 ? t("sttLimit") : t("sttFailed"));
    return (body.text || "").trim();
  }

  /* ---------- speaking ---------- */
  function phoneVoice(lang) {
    const voices = window.speechSynthesis ? speechSynthesis.getVoices() : [];
    return voices.find((v) => v.lang.toLowerCase().startsWith(lang));
  }

  function speakWithPhone(chunk, session) {
    return new Promise((resolve) => {
      if (!window.speechSynthesis || session.stopped) return resolve();
      const u = new SpeechSynthesisUtterance(chunk.text);
      const voice = phoneVoice(chunk.lang);
      if (voice) u.voice = voice;
      u.lang = voice ? voice.lang : chunk.lang === "ar" ? "ar-SA" : "en-US";
      u.onend = u.onerror = () => resolve();
      session.cancel = () => { speechSynthesis.cancel(); resolve(); };
      speechSynthesis.speak(u);
    });
  }

  function fetchChunk(chunk) {
    const s = settings();
    const chosen = chunk.lang === "ar" ? s.voiceAr || "stark" : s.voiceEn || "stark";
    const voice = chosen === "stark" ? STARK_BASE[chunk.lang] : chosen;     // Stark's voice is built on a deep one
    const access = Brain.groqAccess(s);
    const p = fetch(access.url + "/audio/speech", {
      method: "POST",
      headers: { "Content-Type": "application/json", ...access.headers },
      body: JSON.stringify({ model: TTS_MODELS[chunk.lang], voice, input: chunk.text, response_format: "wav" }),
    }).then((res) => {
      if (res.ok) return res.blob();
      throw new Error(res.status === 429 ? t("ttsLimit") : t("ttsFailed"));
    });
    p.catch(() => {});
    return p;
  }

  /** The sound to play for one piece: Stark's voice (made into a sound file) when it is the one chosen. */
  async function prepare(blob, lang) {
    const s = settings();
    const chosen = lang === "ar" ? s.voiceAr || "stark" : s.voiceEn || "stark";
    if (window.VoiceFx && chosen === "stark") return (await VoiceFx.toWav(blob)) || blob;
    return blob;
  }

  function playPlain(blob, session) {
    // speak out loud (not the earpiece), also after the mic was used and with the phone on silent
    try { if (navigator.audioSession) navigator.audioSession.type = "playback"; } catch (_) {}
    return new Promise((resolve) => {
      const url = URL.createObjectURL(blob);
      const end = () => { player.onended = player.onerror = null; URL.revokeObjectURL(url); resolve(); };
      player.onended = player.onerror = end;
      session.cancel = () => { player.pause(); end(); };
      player.src = url;
      player.play().catch(end);
    });
  }

  async function speak(text) {
    stop();
    const session = { stopped: false, cancel: () => {} };
    playing = session;
    const chunks = Brain.speechChunks(text);
    let usePhone = !Brain.groqAccess(settings());
    // each piece is fetched and made ready while the one before it plays, so the speech flows without stops
    const ready = (i) => { const p = fetchChunk(chunks[i]).then((blob) => prepare(blob, chunks[i].lang)); p.catch(() => {}); return p; };
    let next = !usePhone && chunks.length ? ready(0) : null;
    for (let i = 0; i < chunks.length && !session.stopped; i++) {
      let sound = null;
      if (!usePhone) {
        try { sound = await next; } catch (e) { usePhone = true; onNote(e.message + t("usePhoneVoice")); }
        next = !usePhone && i + 1 < chunks.length ? ready(i + 1) : null;
      }
      if (session.stopped) break;
      if (sound) await playPlain(sound, session);
      else await speakWithPhone(chunks[i], session);
    }
    if (playing === session) playing = null;
  }

  function stop() {
    if (playing) { playing.stopped = true; playing.cancel(); playing = null; }
    if (window.speechSynthesis) speechSynthesis.cancel();
  }

  function setup(opts) {
    settings = opts.settings || settings;
    onNote = opts.onNote || onNote;
  }

  return { setup, unlock, record, transcribe, speak, stop, isSpeaking: () => !!playing };
})();
