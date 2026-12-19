"use strict";

/* Voice on the phone: Groq Whisper listens, Groq voices speak (the iPhone's own voices if that fails).
   iPhones only let a page play sound it was allowed to play once by a tap, so one player is unlocked and reused. */
const Voice = (() => {
  const TTS_MODELS = { ar: "canopylabs/orpheus-arabic-saudi", en: "canopylabs/orpheus-v1-english" };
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
    if (window.speechSynthesis) speechSynthesis.getVoices();
  }

  function pickMime() {
    const types = ["audio/mp4", "audio/webm;codecs=opus", "audio/webm", "audio/aac"];
    return types.find((t) => window.MediaRecorder && MediaRecorder.isTypeSupported(t)) || "";
  }

  async function openMic() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) throw new Error("هذا الجهاز ما يدعم المايك.");
    try {
      return await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
    } catch (e) {
      throw new Error("Stark ما يكدر يسمعك: اسمحله بالمايك من إعدادات الآيفون.");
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
    const key = (settings().groqKey || "").trim();
    if (!key) throw new Error("تحويل الصوت لكتابة يحتاج مفتاح Groq. حطه بالإعدادات.");
    const ext = (blob.type || "").includes("webm") ? "webm" : "m4a";
    const form = new FormData();
    form.append("file", blob, "speech." + ext);
    form.append("model", "whisper-large-v3-turbo");
    form.append("response_format", "json");
    let res;
    try {
      res = await fetch(Brain.GROQ_URL + "/audio/transcriptions", { method: "POST", headers: { Authorization: "Bearer " + key }, body: form });
    } catch (_) {
      throw new Error("ماكو نت، فما كدرت أحوّل الصوت لكتابة.");
    }
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(res.status === 429 ? "خلص حد الصوت المجاني لهسه. جرّب بعد شوية." : "ما كدرت أحوّل الصوت لكتابة.");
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
    const voice = chunk.lang === "ar" ? s.voiceAr || "abdullah" : s.voiceEn || "daniel";
    const p = fetch(Brain.GROQ_URL + "/audio/speech", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: "Bearer " + (s.groqKey || "").trim() },
      body: JSON.stringify({ model: TTS_MODELS[chunk.lang], voice, input: chunk.text, response_format: "wav" }),
    }).then((res) => {
      if (res.ok) return res.blob();
      throw new Error(res.status === 429 ? "خلص حد الصوت المجاني." : "صوت Groq ما اشتغل.");
    });
    p.catch(() => {});
    return p;
  }

  function playBlob(blob, session) {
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
    let usePhone = !(settings().groqKey || "").trim();
    let next = !usePhone && chunks.length ? fetchChunk(chunks[0]) : null;
    for (let i = 0; i < chunks.length && !session.stopped; i++) {
      let blob = null;
      if (!usePhone) {
        try { blob = await next; } catch (e) { usePhone = true; onNote(e.message + " راح يحجي بصوت الآيفون."); }
        next = !usePhone && i + 1 < chunks.length ? fetchChunk(chunks[i + 1]) : null;
      }
      if (session.stopped) break;
      if (blob) await playBlob(blob, session);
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
