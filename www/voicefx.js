"use strict";

/* Stark's own voice: the speech from the server, played a little deeper and calmer, with a light digital sheen and
   a small room around it, so it sounds like a calm assistant rather than a plain reader. Made with the browser's
   own audio tools, the same on the laptop and the phones. If the sound system is not ready (a phone that hasn't
   been tapped yet), the speech plays as it is. */
const VoiceFx = (() => {
  const RATE = 0.93;          // about one semitone deeper and a touch slower
  let ctx = null;

  function context() {
    if (ctx) return ctx;
    const C = window.AudioContext || window.webkitAudioContext;
    if (!C) return null;
    try { ctx = new C(); } catch (_) { ctx = null; }
    return ctx;
  }

  /** Call from a tap: phones only start sound that a person allowed. */
  async function unlock() {
    const c = context();
    if (c && c.state !== "running") { try { await c.resume(); } catch (_) {} }
  }

  /** A short, soft room: decaying noise, the same every time. */
  function room(c, seconds = 0.5, decay = 3.4) {
    const n = Math.floor(c.sampleRate * seconds);
    const buf = c.createBuffer(2, n, c.sampleRate);
    let seed = 7;
    const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 * 2 - 1; };
    for (let ch = 0; ch < 2; ch++) {
      const d = buf.getChannelData(ch);
      for (let i = 0; i < n; i++) d[i] = rnd() * Math.pow(1 - i / n, decay);
    }
    return buf;
  }

  /** The chain the speech goes through. Returns its input node; the output goes to dest. */
  function chain(c, dest) {
    const input = c.createGain();
    const low = c.createBiquadFilter();       // nothing below the voice
    low.type = "highpass"; low.frequency.value = 85;
    const warm = c.createBiquadFilter();      // a fuller, deeper body
    warm.type = "lowshelf"; warm.frequency.value = 180; warm.gain.value = 3;
    const clear = c.createBiquadFilter();     // crisp, easy to understand
    clear.type = "peaking"; clear.frequency.value = 3200; clear.Q.value = 0.9; clear.gain.value = 2.5;
    input.connect(low).connect(warm).connect(clear);

    const mix = c.createGain();
    mix.gain.value = 0.85;
    const dry = c.createGain();
    dry.gain.value = 0.8;
    clear.connect(dry).connect(mix);

    // the digital sheen: a slightly moving copy a few milliseconds behind
    const delay = c.createDelay(0.05);
    delay.delayTime.value = 0.007;
    const lfo = c.createOscillator();
    lfo.frequency.value = 0.35;
    const depth = c.createGain();
    depth.gain.value = 0.0015;
    lfo.connect(depth).connect(delay.delayTime);
    lfo.start();
    const sheen = c.createGain();
    sheen.gain.value = 0.28;
    clear.connect(delay).connect(sheen).connect(mix);

    // a small room
    const verb = c.createConvolver();
    verb.buffer = room(c);
    const space = c.createGain();
    space.gain.value = 0.12;
    clear.connect(verb).connect(space).connect(mix);

    const level = c.createDynamicsCompressor();
    level.threshold.value = -20; level.knee.value = 12; level.ratio.value = 3; level.attack.value = 0.004; level.release.value = 0.2;
    mix.connect(level).connect(dest);
    return input;
  }

  /** Plays the speech in Stark's voice. session.cancel stops it. false: the sound system isn't ready. */
  async function play(blob, session) {
    const c = context();
    if (!c) return false;
    if (c.state !== "running") { try { await c.resume(); } catch (_) {} }
    if (c.state !== "running") return false;
    let buffer;
    try { buffer = await c.decodeAudioData(await blob.arrayBuffer()); } catch (_) { return false; }
    if (session.stopped) return true;
    await new Promise((resolve) => {
      const src = c.createBufferSource();
      src.buffer = buffer;
      src.playbackRate.value = RATE;
      const input = chain(c, c.destination);
      src.connect(input);
      let done = false;
      const end = () => {
        if (done) return;
        done = true;
        // let the room ring out, then let go of the chain
        setTimeout(() => { try { input.disconnect(); } catch (_) {} }, 600);
        resolve();
      };
      src.onended = end;
      session.cancel = () => { try { src.stop(); } catch (_) {} end(); };
      src.start();
    });
    return true;
  }

  /** The same voice, worked out without playing it (for checks): an AudioBuffer → the processed AudioBuffer. */
  async function render(buffer) {
    const seconds = buffer.duration / RATE + 0.3;   // a short ring-out, so pieces follow each other closely
    const C = window.OfflineAudioContext || window.webkitOfflineAudioContext;
    const off = new C(1, Math.ceil(seconds * buffer.sampleRate), buffer.sampleRate);
    const src = off.createBufferSource();
    src.buffer = buffer;
    src.playbackRate.value = RATE;
    src.connect(chain(off, off.destination));
    src.start();
    return off.startRendering();
  }

  /** A sound as a WAV file (16-bit, all channels mixed to one). */
  function encodeWav(buffer, from = 0, to = buffer.length) {
    const n = Math.max(0, to - from), rate = buffer.sampleRate, chans = buffer.numberOfChannels;
    const out = new ArrayBuffer(44 + n * 2);
    const v = new DataView(out);
    const str = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
    str(0, "RIFF"); v.setUint32(4, 36 + n * 2, true); str(8, "WAVE"); str(12, "fmt ");
    v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, rate, true);
    v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); str(36, "data"); v.setUint32(40, n * 2, true);
    const data = [];
    for (let c = 0; c < chans; c++) data.push(buffer.getChannelData(c));
    for (let i = 0; i < n; i++) {
      let s = 0;
      for (let c = 0; c < chans; c++) s += data[c][from + i];
      s = Math.max(-1, Math.min(1, s / chans));
      v.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
    }
    return out;
  }

  /** Stark's voice made ahead into a sound file, played like any other sound: the iPhone plays it even on silent,
      after the mic was used, and with no sound system to wake first. null if it can't be made here. */
  async function toWav(blob) {
    const C = window.OfflineAudioContext || window.webkitOfflineAudioContext;
    if (!C) return null;
    try {
      const decoder = new C(1, 1, 24000);
      const buffer = await decoder.decodeAudioData(await blob.arrayBuffer());
      const out = await render(buffer);
      // no long silence before or after the words: the pieces then join up without gaps
      const d = out.getChannelData(0), quiet = 0.008, pad = Math.round(out.sampleRate * 0.08);
      let a = 0, b = d.length - 1;
      while (a < d.length && Math.abs(d[a]) < quiet) a++;
      while (b > a && Math.abs(d[b]) < quiet) b--;
      if (a >= b) return new Blob([encodeWav(out)], { type: "audio/wav" });
      return new Blob([encodeWav(out, Math.max(0, a - pad), Math.min(d.length, b + pad * 2))], { type: "audio/wav" });
    } catch (_) { return null; }
  }

  return { RATE, unlock, play, render, toWav, encodeWav };
})();
if (typeof window !== "undefined") window.VoiceFx = VoiceFx;
