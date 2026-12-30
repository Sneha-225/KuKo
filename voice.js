// The microphone: records you, stops by itself when you stop talking, and returns a small WAV file as text.
const ears = (() => {
  const QUIET_FOR = 1700, GIVE_UP = 8000, LONGEST = 60000;
  let session = null;

  async function toWav(blob, context) {
    const sound = await context.decodeAudioData(await blob.arrayBuffer());
    const off = new OfflineAudioContext(1, Math.max(1, Math.ceil(sound.duration * 16000)), 16000), src = off.createBufferSource();
    src.buffer = sound; src.connect(off.destination); src.start();
    const wave = (await off.startRendering()).getChannelData(0), bytes = new Uint8Array(44 + wave.length * 2), v = new DataView(bytes.buffer);
    const word = (at, s) => [...s].forEach((c, i) => v.setUint8(at + i, c.charCodeAt(0)));
    word(0, "RIFF"); v.setUint32(4, 36 + wave.length * 2, true); word(8, "WAVEfmt "); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
    v.setUint32(24, 16000, true); v.setUint32(28, 32000, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); word(36, "data"); v.setUint32(40, wave.length * 2, true);
    wave.forEach((x, i) => v.setInt16(44 + i * 2, Math.max(-1, Math.min(1, x)) * 32767, true));
    let text = ""; for (let i = 0; i < bytes.length; i += 32768) text += String.fromCharCode(...bytes.subarray(i, i + 32768));
    return btoa(text);
  }

  // Resolves with the recording, or null if nothing was said or it was cancelled
  async function listen(onLevel) {
    const mine = (session = { done: null, cancelled: false });
    const context = new AudioContext(); context.resume(); // must start at the moment of the tap, or browsers keep it silent
    let stream;
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } }); }
    catch (error) { context.close(); throw error; }
    const stopMic = () => stream.getTracks().forEach((t) => t.stop());
    if (mine.cancelled) { stopMic(); context.close(); return null; }
    const meter = context.createAnalyser(); meter.fftSize = 1024; context.createMediaStreamSource(stream).connect(meter);
    const recorder = new MediaRecorder(stream), parts = [], samples = new Float32Array(1024);
    recorder.ondataavailable = (e) => parts.push(e.data);
    const ended = new Promise((r) => (recorder.onstop = r));
    let heard = false, voiceAt = 0, room = 0.004; const start = performance.now();
    recorder.start();
    const timer = setInterval(() => {
      meter.getFloatTimeDomainData(samples);
      const level = Math.sqrt(samples.reduce((s, x) => s + x * x, 0) / samples.length), t = performance.now();
      if (level > Math.max(0.011, room * 2.6)) { heard = true; voiceAt = t; } else room += (level - room) * 0.05;
      onLevel(Math.min(1, level * 9));
      if ((heard && t - voiceAt > QUIET_FOR) || (!heard && t - start > GIVE_UP) || t - start > LONGEST) mine.done();
    }, 60);
    mine.done = () => { if (recorder.state !== "inactive") recorder.stop(); };
    await ended; clearInterval(timer); stopMic(); onLevel(0);
    try { return heard && !mine.cancelled ? await toWav(new Blob(parts, { type: recorder.mimeType }), context) : null; }
    finally { context.close(); }
  }
  return {
    possible: () => !!(navigator.mediaDevices?.getUserMedia && window.MediaRecorder),
    listen,
    stop: () => session?.done?.(),
    cancel: () => { if (session) { session.cancelled = true; session.done?.(); } }
  };
})();
