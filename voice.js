// The microphone: writes your words while you speak, and stops by itself when you stop talking.
// If live writing is not available, it returns the recording as a small WAV file instead.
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

  // Sends the sound to Gemini while you speak; words come back a moment later
  function liveWords(context, source, onWords) {
    let socket, ready = false, broken = false, sure = "", maybe = "", waiting = [], batch = [], size = 0, settle = () => {}, node;
    const join = (a, b) => (a && b && !/^[\s,.!?;:]/.test(b) && !/\s$/.test(a) ? a + " " + b : a + b).trimStart();
    const words = () => join(sure, maybe).trim();
    const fail = () => { broken = true; waiting = []; settle(); };
    const post = (message) => { if (ready && socket.readyState === 1) socket.send(JSON.stringify(message)); else if (!broken) waiting.push(message); };
    function flush() {
      if (!size || broken) return;
      const all = new Float32Array(size); let at = 0; for (const b of batch) { all.set(b, at); at += b.length; } batch = []; size = 0;
      const step = context.sampleRate / 16000, count = Math.floor(all.length / step), bytes = new Uint8Array(count * 2), view = new DataView(bytes.buffer);
      for (let i = 0; i < count; i++) { // average neighbours down to 16,000 samples a second
        const from = Math.floor(i * step), to = Math.max(from + 1, Math.floor((i + 1) * step)); let sum = 0;
        for (let j = from; j < to; j++) sum += all[j];
        view.setInt16(i * 2, Math.max(-1, Math.min(1, sum / (to - from))) * 32767, true);
      }
      let text = ""; for (let i = 0; i < bytes.length; i += 8192) text += String.fromCharCode(...bytes.subarray(i, i + 8192));
      post({ realtimeInput: { audio: { data: btoa(text), mimeType: "audio/pcm;rate=16000" } } });
    }
    (async () => { // collect sound from the first moment, even before the connection is ready
      const code = "registerProcessor('tap', class extends AudioWorkletProcessor { process(i) { if (i[0][0]) this.port.postMessage(i[0][0].slice()); return true; } })";
      const url = URL.createObjectURL(new Blob([code], { type: "text/javascript" }));
      try { await context.audioWorklet.addModule(url); } finally { URL.revokeObjectURL(url); }
      node = new AudioWorkletNode(context, "tap", { numberOfOutputs: 0 });
      node.port.onmessage = (e) => { batch.push(e.data); size += e.data.length; if (size >= context.sampleRate / 10) flush(); };
      source.connect(node);
    })().catch(fail);
    (async () => {
      const response = await fetch("/api/ears", { method: "POST" }); if (!response.ok) throw new Error("no pass");
      const { pass, setup } = await response.json(); if (broken) return;
      socket = new WebSocket("wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContentConstrained?access_token=" + encodeURIComponent(pass));
      socket.binaryType = "arraybuffer";
      socket.onopen = () => socket.send(JSON.stringify({ setup }));
      socket.onclose = socket.onerror = fail;
      socket.onmessage = (e) => {
        const message = JSON.parse(typeof e.data === "string" ? e.data : new TextDecoder().decode(e.data)), said = message.serverContent;
        if (message.setupComplete) { ready = true; waiting.splice(0).forEach(post); }
        if (said?.interimInputTranscription) { maybe = said.interimInputTranscription.text ?? ""; onWords(words()); }
        if (said?.inputTranscription) { sure = join(sure, said.inputTranscription.text ?? ""); maybe = ""; onWords(words()); settle(); }
      };
    })().catch(fail);
    return {
      // Waits a moment for the last, checked words
      async finish() {
        flush(); node?.disconnect();
        if (!broken) {
          if (maybe || !sure) { const last = new Promise((r) => (settle = r)); post({ realtimeInput: { audioStreamEnd: true } }); await Promise.race([last, new Promise((r) => setTimeout(r, 2500))]); }
        }
        const text = words(); this.close(); return text;
      },
      close() { broken = true; node?.disconnect(); if (socket) { socket.onclose = socket.onerror = socket.onmessage = null; socket.close(); } },
    };
  }

  // Resolves with { text } or { audio }, or null if nothing was said or it was cancelled
  async function listen(onLevel, onWords = () => {}) {
    const mine = (session = { done: null, cancelled: false });
    const context = new AudioContext(); context.resume(); // must start at the moment of the tap, or browsers keep it silent
    let stream;
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } }); }
    catch (error) { context.close(); throw error; }
    const stopMic = () => stream.getTracks().forEach((t) => t.stop());
    if (mine.cancelled) { stopMic(); context.close(); return null; }
    const meter = context.createAnalyser(); meter.fftSize = 1024; const source = context.createMediaStreamSource(stream); source.connect(meter);
    const recorder = new MediaRecorder(stream), parts = [], samples = new Float32Array(1024);
    recorder.ondataavailable = (e) => parts.push(e.data);
    const ended = new Promise((r) => (recorder.onstop = r));
    let heard = false, voiceAt = 0, room = null, loudest = 0; const start = performance.now();
    const live = liveWords(context, source, (text) => { if (mine.cancelled || !text) return; heard = true; voiceAt = performance.now(); onWords(text); });
    recorder.start();
    const timer = setInterval(() => {
      meter.getFloatTimeDomainData(samples);
      const level = Math.sqrt(samples.reduce((s, x) => s + x * x, 0) / samples.length), t = performance.now();
      // learn how loud the room is: follow it down quickly and up slowly, so quiet microphones work too
      room = room === null ? level : room + (level - room) * (level < room ? 0.3 : 0.006);
      loudest = Math.max(loudest, level);
      if (level > Math.max(0.003, room * 2.6)) { heard = true; voiceAt = t; }
      onLevel(Math.min(1, level / Math.max(0.03, loudest)));
      if ((heard && t - voiceAt > QUIET_FOR) || (!heard && t - start > GIVE_UP) || t - start > LONGEST) mine.done();
    }, 60);
    mine.done = () => { if (recorder.state !== "inactive") recorder.stop(); };
    await ended; clearInterval(timer); onLevel(0);
    if (mine.cancelled) live.close();
    else if (heard || loudest > 0.003) { const text = await live.finish(); if (text && !mine.cancelled) { stopMic(); context.close(); return { text }; } }
    live.close(); stopMic();
    // a completely silent microphone is a different problem from nobody speaking
    if (!mine.cancelled && loudest < 0.0002) { context.close(); throw Object.assign(new Error("silent microphone"), { name: "SilentMicError" }); }
    try { return (heard || loudest > 0.003) && !mine.cancelled ? { audio: await toWav(new Blob(parts, { type: recorder.mimeType }), context) } : null; }
    finally { context.close(); }
  }
  return {
    possible: () => !!(navigator.mediaDevices?.getUserMedia && window.MediaRecorder),
    listen,
    stop: () => session?.done?.(),
    cancel: () => { if (session) { session.cancelled = true; session.done?.(); } }
  };
})();
