// KuKo, a tiny clay doll in a soft hooded suit. Real 3D, drawn with a WebGL shader.
// Every movement is a spring, so KuKo never stops or starts suddenly.

const DOLL = {
  suit: "#d9835f",  // CHANGE ME: the hooded suit
  skin: "#f6e2d2",  // CHANGE ME: face and hands
  dots: ["#d9835f", "#9aa0ea", "#f0c56a"] // CHANGE ME: the three thinking dots
};

const kuko = (() => {
  const canvas = document.getElementById("kuko"), touch = document.getElementById("touch");
  const calm = matchMedia("(prefers-reduced-motion: reduce)");
  const gl = canvas.getContext("webgl", { alpha: true, premultipliedAlpha: true, antialias: false });

  const SHADER = `
  precision highp float;
  uniform vec2 res;
  uniform vec4 body;   // x, y, squash, lean
  uniform vec4 head;   // turn, nod, tilt, curl
  uniform vec4 eye;    // look x, look y, open, curve when closed
  uniform vec4 mouth;  // open, width, smile, blush
  uniform vec3 handL, handR;
  uniform float turn;
  uniform vec2 feet;
  uniform vec4 dot0, dot1, dot2;
  uniform vec3 suit, skin, c0, c1, c2;

  float smin(float a, float b, float k) { float h = max(k - abs(a - b), 0.) / k; return min(a, b) - h * h * k * .25; }
  float smax(float a, float b, float k) { return -smin(-a, -b, k); }
  float egg(vec3 p, vec3 r) { float a = length(p / r), b = length(p / (r * r)); return a * (a - 1.) / max(b, .001); }
  float pill(vec3 p, vec3 a, vec3 b, float r) { vec3 q = p - a, d = b - a; return length(q - d * clamp(dot(q, d) / dot(d, d), 0., 1.)) - r; }
  mat2 rot(float a) { float c = cos(a), s = sin(a); return mat2(c, -s, s, c); }
  float grain(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }

  vec3 toBody(vec3 p) {
    p.xy -= body.xy; p.xy = rot(body.w) * p.xy;
    p.y /= 1. - body.z; p.xz /= 1. + body.z * .55;
    p.xz = rot(turn) * p.xz; return p;
  }
  vec3 toHead(vec3 q) {
    q.y -= .84; q.xy = rot(head.z) * q.xy; q.yz = rot(head.y) * q.yz; q.xz = rot(head.x) * q.xz;
    q.y += .84; return q;
  }
  float faceZ(vec2 e) { vec2 k = vec2(e.x / .735, (e.y - 1.3) / .655); return .655 * sqrt(max(.02, 1. - dot(k, k))); }
  vec2 eyeAt() { return vec2(.275, 1.215 + eye.y * .05); }

  float pupil; // distance to the nearest eye
  float edge; // how close the suit and skin are, to blend their border softly
  float id; // 0 suit, 1 face, 2 eye, 3 hand, 4-6 dots
  float map(vec3 p) {
    vec3 q = toBody(p), h = toHead(q), m = vec3(abs(q.x), q.yz);
    // body, feet and arms
    float d = egg(q - vec3(0., .45, 0.), vec3(.45, .45, .39));
    float st = q.x > 0. ? feet.y : feet.x; // steps while walking
    d = smin(d, egg(m - vec3(.205, .10 + max(st, 0.) * .10, .09 + st * .16), vec3(.18, .115, .235)), .07);
    d = smin(d, pill(q, vec3(-.33, .64, .06), handL, .105), .08);
    d = smin(d, pill(q, vec3(.33, .64, .06), handR, .105), .08);
    // hood with a round opening, and a little curl on top
    float hood = egg(h - vec3(0., 1.32, -.03), vec3(.805, .725, .725));
    hood = smax(hood, -egg(h - vec3(0., 1.25, .80), vec3(.665, .545, .54)), .10);
    vec3 k1 = vec3(.02 + head.w * .22, 2.18, -.02), k2 = vec3(.15 + head.w * .5, 2.27 - abs(head.w) * .08, 0.);
    hood = smin(hood, pill(h, vec3(0., 1.98, -.03), k1, .062), .16);
    hood = smin(hood, pill(h, k1, k2, .062), .05);
    hood = smin(hood, length(h - k2) - .088, .05);
    d = smin(d, hood, .05); id = 0.; float cloth = d; pupil = 1.;
    float f = egg(h - vec3(0., 1.3, 0.), vec3(.735, .655, .655)); if (f < d) { d = f; id = 1.; }
    float g = min(length(q - handL), length(q - handR)) - .122; edge = cloth - min(f, g); if (g < d) { d = g; id = 3.; }
    if (eye.z > .22) {
      vec2 e = eyeAt(); float sx = h.x > 0. ? 1. : -1.; e.x = sx * e.x + eye.x * .06;
      float o = egg(h - vec3(e, faceZ(e)), vec3(.070, .100 * eye.z, .048)); pupil = o; if (o < d) { d = o; id = 2.; }
    }
    d *= .82;
    float a = length(p - dot0.xyz) - dot0.w; if (dot0.w > .01 && a < d) { d = a; id = 4.; }
    a = length(p - dot1.xyz) - dot1.w; if (dot1.w > .01 && a < d) { d = a; id = 5.; }
    a = length(p - dot2.xyz) - dot2.w; if (dot2.w > .01 && a < d) { d = a; id = 6.; }
    return d;
  }
  vec3 normal(vec3 p) {
    vec2 e = vec2(1., -1.) * .0015;
    return normalize(e.xyy * map(p + e.xyy) + e.yyx * map(p + e.yyx) + e.yxy * map(p + e.yxy) + e.xxx * map(p + e.xxx));
  }
  float shadow(vec3 p, vec3 l) {
    float s = 1., g = grain(gl_FragCoord.xy), t = .04 + .06 * g;
    for (int i = 0; i < 22; i++) { float d = map(p + l * t); s = min(s, 4.5 * d / t); t += clamp(d * (.6 + .3 * g), .04, .2); if (s < .01 || t > 3.) break; }
    s = clamp(s, 0., 1.); return s * s * (3. - 2. * s);
  }
  float arc(vec2 p, float w, float bend, float thick) { return max(abs(p.y - bend * (p.x * p.x / (w * w) - .5) * w) - thick, abs(p.x) - w); }

  void main() {
    vec2 uv = (gl_FragCoord.xy - .5 * res) / res.y;
    vec3 ro = vec3(0., 1.78, 12.), rd = normalize(vec3(uv * 3.6 / 12., -1.)), L = normalize(vec3(-.5, .95, .8));
    float px = 3.6 / res.y, t = 10.4, near = 1e3, tn = t; bool found = false;
    for (int i = 0; i < 64; i++) {
      float d = map(ro + rd * t);
      if (d < near) { near = d; tn = t; }
      if (d < .0012) { found = true; break; }
      t += d; if (t > 13.4) break;
    }
    float alpha = found ? 1. : 1. - near / px; // soft, clean edges
    if (alpha <= 0.) { gl_FragColor = vec4(0.); return; }
    vec3 p = ro + rd * (found ? t : tn), n = normal(p); map(p);
    float what = id, dark = smoothstep(1.8 * px, 0., pupil), soft = smoothstep(-1.6 * px, 1.6 * px, edge); vec3 q = toBody(p), h = toHead(q), hv = normalize(L - rd), c;
    float fres = pow(1. - clamp(dot(n, -rd), 0., 1.), 3.);
    if (what == 2.) {
      c = vec3(.014, .010, .012) + pow(max(dot(n, hv), 0.), 70.) * 1.3 + pow(max(dot(n, normalize(vec3(.5, -.5, 1.))), 0.), 24.) * .05;
    } else {
      vec3 b = what == 0. ? suit : what == 4. ? c0 : what == 5. ? c1 : what == 6. ? c2 : skin;
      if (what == 1. && h.z > .1) {
        vec2 bl = (vec2(abs(h.x), h.y) - vec2(.44, 1.045)) / vec2(1.2, 1.);
        b = mix(b, vec3(.93, .30, .26), clamp(.16 + mouth.w * .42, 0., .7) * smoothstep(.16, .0, length(bl)));
        float ink = 1.;
        if (eye.z <= .22) { vec2 e = eyeAt(); float sx = h.x > 0. ? 1. : -1.; ink = arc(h.xy - vec2(sx * e.x + eye.x * .06, e.y), .078, -eye.w * .9, .0135); }
        vec2 k = h.xy - vec2(eye.x * .035, 1.06 + eye.y * .03); float w = .068 * mouth.y;
        if (mouth.x < .08) ink = min(ink, arc(k, w, mouth.z * .85, .0115));
        b = mix(b, vec3(.10, .035, .03), smoothstep(.006, -.004, ink));
        if (mouth.x >= .08) { // open mouth: flat on top when smiling, with a tongue
          vec2 r = vec2(w * 1.02, .13 * mouth.x + .012); vec2 o = k + vec2(0., r.y * .35);
          float e = (length(o / r) - 1.) * min(r.x, r.y); e = max(e, (o.y - r.y * mix(1., .35, clamp(mouth.z, 0., 1.))));
          b = mix(b, mix(vec3(.24, .03, .03), vec3(.86, .22, .20), smoothstep(-.1, -.5, o.y / r.y)), smoothstep(.006, -.004, e));
        }
      }
      if (what == 0. && q.z > .1 && q.y < .8) { // two small buttons
        float u = min(length(q.xy - vec2(0., .56)), length(q.xy - vec2(0., .38))) - .032; b = mix(b, skin, smoothstep(.006, -.004, u));
      }
      if (what < 4. && what != 2.) b = mix(what == 0. ? b : suit, what == 0. ? skin : b, soft);
      if (what == 1.) b *= 1. - dark;
      float ao = clamp(.35 + .65 * map(p + n * .16) / .13, 0., 1.), sh = shadow(p + n * .02, L);
      float dif = clamp(dot(n, L) * .7 + .3, 0., 1.);
      vec3 light = vec3(1., .96, .91) * dif * mix(.45, 1., sh) + mix(vec3(.33, .24, .22), vec3(.32, .33, .38), n.y * .5 + .5) * ao;
      c = b * light + b * b * .12 * (1. - sh * dif) + pow(max(dot(n, hv), 0.), 12.) * .04 * sh + fres * vec3(.20, .16, .17) * ao;
      c *= .985 + .03 * grain(floor(p.xy * 210.));
    }
    c = pow(clamp(c, 0., 1.), vec3(1. / 2.2));
    gl_FragColor = vec4(c * alpha, alpha);
  }`;

  let tiny = false; // true while KuKo is a little pet on the type bar
  let U = null, scale = Math.min(window.devicePixelRatio || 1, 2);
  if (gl) {
    const make = (type, code) => {
      const s = gl.createShader(type); gl.shaderSource(s, code); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) console.error(gl.getShaderInfoLog(s));
      return s;
    };
    const prog = gl.createProgram();
    gl.attachShader(prog, make(gl.VERTEX_SHADER, "attribute vec2 p; void main() { gl_Position = vec4(p, 0., 1.); }"));
    gl.attachShader(prog, make(gl.FRAGMENT_SHADER, SHADER));
    gl.linkProgram(prog); gl.useProgram(prog);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const spot = gl.getAttribLocation(prog, "p");
    gl.enableVertexAttribArray(spot); gl.vertexAttribPointer(spot, 2, gl.FLOAT, false, 0, 0);
    U = new Proxy({}, { get: (o, k) => (o[k] ??= gl.getUniformLocation(prog, k)) });
    const rgb = (hex) => [1, 3, 5].map((i) => Math.pow(parseInt(hex.slice(i, i + 2), 16) / 255, 2.2));
    gl.uniform3fv(U.suit, rgb(DOLL.suit)); gl.uniform3fv(U.skin, rgb(DOLL.skin));
    DOLL.dots.forEach((c, i) => gl.uniform3fv(U["c" + i], rgb(c)));
    resize();
  }
  function resize() {
    canvas.width = canvas.height = Math.round((tiny ? 190 : 340) * scale);
    gl.viewport(0, 0, canvas.width, canvas.height); gl.uniform2f(U.res, canvas.width, canvas.height);
  }

  // --- Springs: [stiffness, damping]. Lower damping = more wobble ---
  const FEEL = { soft: [90, 15], quick: [260, 24], bouncy: [230, 11], floppy: [130, 7] };
  const springs = {};
  function spring(name, feel, start = 0) { springs[name] = { p: start, v: 0, to: start, k: FEEL[feel][0], d: FEEL[feel][1] }; }
  spring("x", "bouncy"); spring("y", "bouncy", 3.2); spring("squash", "bouncy"); spring("lean", "bouncy");
  spring("turn", "soft"); spring("yaw", "soft"); spring("nod", "soft"); spring("tilt", "soft"); spring("curl", "floppy");
  spring("lookX", "quick"); spring("lookY", "quick"); spring("open", "quick", 1); spring("curve", "quick", 1);
  spring("mouth", "quick"); spring("width", "quick", 1); spring("smile", "quick", 1); spring("blush", "soft"); spring("dots", "quick");
  for (const s of ["L", "R"]) for (const a of ["x", "y", "z"]) spring("hand" + s + a, "bouncy", { x: s === "L" ? -0.5 : 0.5, y: 0.36, z: 0.16 }[a]);
  const S = springs;
  function step(dt) {
    for (const s of Object.values(springs)) { s.v += ((s.to - s.p) * s.k - s.v * s.d) * dt; s.p += s.v * dt; }
  }

  // --- Feelings. Hands are [x, y, z]; "out" is mirrored for the left hand ---
  const REST = [0.5, 0.36, 0.16];
  const FEELINGS = {
    idle:      { smile: 1 },
    listening: { smile: 1, nod: 0.2, tilt: 0.07, hands: [0.3, 0.46, 0.42] },
    reading:   { smile: 0.8, nod: 0.26, hands: [0.3, 0.46, 0.42] },
    catching:  { smile: 1, mouth: 0.6, nod: -0.05, hands: [0.36, 0.84, 0.5], open: 1.1 },
    thinking:  { smile: 0.5, width: 0.7, nod: -0.2, hands: [0.9, 0.78, 0.3] },
    calm:      { smile: 1, hands: [0.14, 0.44, 0.44] },
    happy:     { smile: 1, open: 0, curve: 1, mouth: 0.75, width: 1.25, blush: 0.6, hands: [0.88, 0.94, 0.34], bounce: 1 },
    excited:   { smile: 1, open: 1.14, mouth: 1, width: 1.35, blush: 0.6, hands: [0.90, 1.04, 0.34], bounce: 1.4 },
    curious:   { smile: 0.6, open: 1.1, width: 0.7, tilt: 0.24, right: [0.24, 0.86, 0.70] },
    caring:    { smile: 1, open: 1, blush: 0.75, tilt: 0.13, hands: [0.11, 0.56, 0.45] },
    sad:       { smile: -0.9, open: 0.95, width: 0.8, nod: 0.18, tilt: -0.1, hands: [0.42, 0.26, 0.2] },
    shy:       { smile: 1, open: 0, curve: 1, blush: 1, nod: 0.1, tilt: 0.1, hands: [0.36, 0.95, 0.66] },
    playing:   { smile: 1, width: 1.1, nod: -0.2, hands: [0.9, 0.78, 0.3] },
    dancing:   { smile: 1, open: 0, curve: 1, mouth: 0.5, blush: 0.5, hands: [0.86, 0.8, 0.34], bounce: 0.7 },
    yawning:   { smile: 0, open: 0, curve: -0.6, mouth: 1.2, width: 0.9, nod: -0.22, hands: [0.86, 1.0, 0.3] },
    peeking:   { smile: 1, open: 1.12, hands: [0.56, 1.02, 0.55] },
    sleeping:  { smile: 0.5, open: 0, curve: -1, width: 0.6, nod: 0.3, tilt: 0.2, hands: [0.12, 0.40, 0.44] }
  };
  let feeling = "idle", feelTimer = 0, base = "idle";
  const looking = { x: 0, y: 0, until: 0 }, now = () => performance.now();
  let glance = { x: 0, y: 0 }, nextGlance = 0, nextBlink = 2500, blinkUntil = 0, waveUntil = 0, wokenAt = now(), held = null;

  function feel(name, ms) {
    clearTimeout(feelTimer);
    feeling = FEELINGS[name] ? name : "idle";
    if (ms) feelTimer = setTimeout(() => { feeling = base; }, ms);
    else base = ["idle", "calm", "curious", "caring"].includes(feeling) ? feeling : "idle";
    if (name !== "sleeping") wokenAt = now();
  }
  function wake() {
    wokenAt = now(); nextAct = now() + 5000;
    if (feeling !== "sleeping") { if (ACTS.includes(feeling)) feel(base); return; }
    feel("idle"); emit("awake"); S.y.v += 4; S.open.v += 6; blinkUntil = 0; // a little startled hop
  }

  // --- Tiny life on the type bar: what KuKo does when nobody needs them ---
  const ACTS = ["playing", "dancing", "yawning", "peeking"];
  const walk = { x: 0, to: 0, speed: 42, step: 0 };
  let nextAct = 0, lastAct = "";
  const reach = () => Math.max(0, document.getElementById("form").clientWidth / 2 - 62); // how far left and right KuKo can go
  function goTo(x, speed = 42) { walk.to = Math.max(-reach(), Math.min(reach(), x)); walk.speed = speed; }
  function live(t) {
    if (!tiny || calm.matches || held || feeling !== base || t < nextAct || Math.abs(walk.to - walk.x) > 2) return;

    let act; do { act = ["walk", "walk", "walk", "walk", "walk", "nap", "nap", "playing", "dancing", "peeking", "wave", "hop"][Math.floor(Math.random() * 12)]; } while (act === lastAct && act !== "walk");
    doing(act);
  }
  function doing(act) {
    if (calm.matches) return feel("happy", 1400);
    lastAct = act; const t = now(); let ms = 1500;
    if (act === "walk") { goTo((walk.x > 0 ? -1 : 1) * reach() * (0.35 + Math.random() * 0.65)); ms = 600; } // the moonwalk: glides one way while facing the other
    else if (act === "nap") { feel("yawning", 1500); setTimeout(() => { if (feeling === base && tiny && !held) nap(9000 + Math.random() * 9000); }, 1650); ms = 3000; }
    else if (act === "wave") { waveUntil = t + 1900; ms = 2200; }
    else if (act === "hop") { S.y.v += 5; S.turn.p -= Math.PI * 2; }

    else { ms = { playing: 5200, dancing: 3600, peeking: 3800 }[act]; feel(act, ms); }
    nextAct = t + ms + 1500 + Math.random() * 2500;
  }
  function nap(ms) { feel("sleeping"); emit("z"); feelTimer = setTimeout(() => { if (feeling === "sleeping") wake(); }, ms); }
  function stroll(dt) {
    if (!tiny) walk.to = 0;
    const gap = walk.to - walk.x, busy = held || feeling === "sleeping" || ACTS.includes(feeling);
    const moving = Math.abs(gap) > 1.5 && !busy;
    if (moving) { const d = Math.sign(gap) * Math.min(Math.abs(gap), (tiny ? walk.speed : 320) * dt); walk.x += d; walk.step += Math.abs(d) * 0.2; }
    walk.on = moving && !calm.matches ? Math.sign(gap) : 0;
  }

  function pose(t) {
    const f = FEELINGS[feeling], still = calm.matches;
    live(t);
    if (t - wokenAt > (tiny ? 90000 : 45000) && feeling !== "sleeping" && FEELINGS[base] && !held && feeling === base) { feel("sleeping"); emit("z"); }

    // eyes wander, unless there is something to look at
    if (t > nextGlance) { glance = Math.random() < 0.45 ? { x: 0, y: 0 } : { x: Math.random() * 1.5 - 0.75, y: Math.random() * 0.8 - 0.3 }; nextGlance = t + 1400 + Math.random() * 2800; }
    let look = t < looking.until ? looking : glance;
    if (feeling === "thinking" || feeling === "playing") { const b = still ? 0 : Math.sin(t / 330); look = { x: b * 0.9, y: 0.9 }; }
    if (feeling === "sleeping") look = { x: 0, y: 0 };
    S.lookX.to = look.x; S.lookY.to = look.y;
    if (feeling === "peeking") look = { x: Math.sin(t / 420) * 0.9, y: 0.1 };
    if (walk.on) look = { x: walk.on * 0.8, y: look.y * 0.4 };
    S.yaw.to = look.x * (walk.on ? 0.42 : -0.42); S.turn.to = walk.on ? walk.on * 0.95 : feeling === "dancing" ? Math.sin(t / 300) * 0.6 : look.x * -0.14;
    S.nod.to = (f.nod ?? 0) - look.y * 0.13;
    S.tilt.to = (f.tilt ?? 0) + (still ? 0 : Math.sin(t / 1500) * 0.025);

    if (t > nextBlink) { blinkUntil = t + 95; nextBlink = t + (Math.random() < 0.18 ? 260 : 2300 + Math.random() * 3500); }
    S.open.to = t < blinkUntil ? 0 : f.open ?? 1; S.curve.to = f.curve ?? 0.15;
    S.mouth.to = f.mouth ?? 0; S.width.to = f.width ?? 1; S.smile.to = f.smile; S.blush.to = f.blush ?? 0.1;

    const right = f.right ?? f.hands ?? REST, left = f.hands ?? REST;
    let rx = right[0], ry = right[1], rz = right[2], ly = left[1];
    if ((feeling === "thinking" || feeling === "playing") && !still) { ry += Math.sin(t / 165) * 0.1; ly -= Math.sin(t / 165) * 0.1; }
    if (walk.on) { ry += Math.sin(walk.step) * 0.12; ly -= Math.sin(walk.step) * 0.12; }
    if (t < waveUntil) { rx = 0.92 + Math.sin(t / 95) * 0.12; ry = 1.1; rz = 0.34; }
    S.handLx.to = -left[0]; S.handLy.to = ly; S.handLz.to = left[2];
    S.handRx.to = rx; S.handRy.to = ry; S.handRz.to = rz;

    // hold and pull, or stand and bounce
    if (held) { S.x.to = held.x; S.y.to = held.y; S.lean.to = held.x * -0.28; S.squash.to = -Math.max(0, held.y) * 0.2 + Math.max(0, -held.y) * 0.7; }
    else {
      const b = still ? 0 : f.bounce ?? 0, beat = Math.sin(t / 150);
      S.x.to = 0; S.lean.to = 0;
      S.y.to = Math.max(0, beat) * 0.26 * b;
      S.squash.to = Math.max(0, -beat) * 0.1 * b + (still ? 0 : Math.sin(t / (feeling === "sleeping" ? 1100 : 780)) * (feeling === "sleeping" ? 0.03 : 0.014));
    }
    if (tiny && feeling === "sleeping" && !held) { S.x.to = -0.62; S.lean.to = -1.17; S.y.to = 0.25; S.tilt.to = 0; S.nod.to = 0.05; } // lies down on the bar
    if (tiny && feeling === "peeking" && !held) S.y.to = -1.0; // hides behind the bar
    if (walk.on) S.y.to = Math.abs(Math.sin(walk.step)) * 0.07;
    if (S.y.p < 0 && S.y.v < 0 && !held && S.y.to >= 0) { S.squash.v += Math.min(5, -S.y.v * 0.6); S.y.p = 0; S.y.v *= -0.22; } // land softly
    S.curl.to = -S.yaw.v * 0.12 - S.x.v * 0.12 - S.tilt.p * 0.6; // the curl always arrives a bit late
    S.dots.to = feeling === "thinking" || feeling === "playing" ? 1 : 0;
  }

  const ground = document.getElementById("form");
  function draw(t) {
    ground.style.setProperty("--up", Math.max(0, Math.min(1, S.y.p * 1.3)).toFixed(2)); // the shadow fades as KuKo jumps
    ground.style.setProperty("--side", (tiny && feeling === "sleeping" ? 0 : S.x.p * 28).toFixed(1) + "%");
    ground.parentElement.style.setProperty("--walk", walk.x.toFixed(1) + "px");
    if (!gl) return;
    const v = (n) => S[n].p;
    gl.uniform4f(U.body, v("x"), Math.max(v("y"), held ? -0.1 : feeling === "peeking" || S.y.v > 0 ? -1.1 : 0), Math.max(-0.3, Math.min(0.34, v("squash"))), v("lean"));
    gl.uniform4f(U.head, v("yaw"), v("nod"), v("tilt"), Math.max(-0.8, Math.min(0.8, v("curl"))));
    gl.uniform4f(U.eye, v("lookX"), v("lookY"), Math.min(1.2, v("open")), v("curve"));
    gl.uniform4f(U.mouth, Math.max(0, v("mouth")), Math.max(0.3, v("width")), v("smile"), Math.max(0, v("blush")));
    gl.uniform3f(U.handL, v("handLx"), v("handLy"), v("handLz")); gl.uniform3f(U.handR, v("handRx"), v("handRy"), v("handRz"));
    gl.uniform1f(U.turn, v("turn"));
    const s = walk.on ? Math.sin(walk.step) : 0; gl.uniform2f(U.feet, s, -s);
    for (let i = 0; i < 3; i++) { // three dots, juggled over KuKo's head
      const u = ((calm.matches ? 0 : t / 1040) + i / 3) % 1, there = u < 0.5, k = (there ? u : u - 0.5) * 2;
      const side = there ? k * 2 - 1 : 1 - k * 2;
      gl.uniform4f(U["dot" + i], side * 0.96, 0.98 + (1 - side * side) * 1.72, 0.45, 0.105 * Math.max(0, v("dots")));
    }
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  let last = now(), slow = 0;
  function loop() {
    const t = now(), gap = t - last; last = t;
    if (gl && gap > 30 && gap < 200) { if (++slow > 30 && scale > 0.8) { scale *= 0.8; slow = 0; resize(); } } else slow = Math.max(0, slow - 0.5);
    const dt = Math.min(gap, 50) / 1000;
    stroll(dt); pose(t);
    const n = Math.max(1, Math.ceil(dt / 0.006));
    for (let i = 0; i < n; i++) step(dt / n);
    draw(t); requestAnimationFrame(loop);
  }
  requestAnimationFrame(loop);

  // --- Touch: poke, stroke, pull, wake ---
  const listeners = {};
  const emit = (name) => (listeners[name] ?? []).forEach((f) => f());
  let grab = null, taps = [];
  const unit = () => canvas.getBoundingClientRect().height / 3.6;
  addEventListener("pointermove", (e) => {
    const b = touch.getBoundingClientRect(), cx = b.left + b.width / 2, cy = b.top + b.height * 0.35;
    if (e.pointerType === "mouse" && feeling !== "sleeping") lookAt((e.clientX - cx) / 280, (cy - e.clientY) / 280, 1800);
    if (!grab) return;
    const dx = (e.clientX - grab.x) / unit(), dy = (grab.y - e.clientY) / unit(), dir = Math.sign(e.clientX - grab.lastX);
    if (Math.abs(e.clientX - grab.lastX) > 5) { if (dir !== grab.dir && grab.dir) grab.turns.push(now()); grab.dir = dir; grab.lastX = e.clientX; }
    grab.moved = Math.max(grab.moved, Math.hypot(dx, dy));
    if (grab.moved < 0.06) return;
    grab.turns = grab.turns.filter((t) => now() - t < 1200);
    const rubber = (d, max) => (max * d) / (max + Math.abs(d)); // the further you pull, the harder it gets
    held = { x: rubber(dx, 0.8), y: Math.max(-0.35, rubber(dy, 1.1)) };
    if (grab.turns.length >= 2) { held = { x: held.x * 0.3, y: 0 }; if (feeling !== "shy") { feel("shy"); } if (now() - grab.heart > 420) { grab.heart = now(); emit("heart"); } }
    else if (feeling !== "shy" && held.y > 0.25) feel("excited");
  });
  touch.addEventListener("pointerdown", (e) => { wake(); grab = { x: e.clientX, y: e.clientY, lastX: e.clientX, dir: 0, turns: [], moved: 0, heart: 0 }; S.squash.v += 1.2; });
  function letGo() {
    if (!grab) return;
    const moved = grab.moved; grab = null; held = null;
    if (moved >= 0.06) { feel(feeling === "shy" ? "shy" : "happy", 1300); emit("drop"); }
  }
  addEventListener("pointerup", letGo); addEventListener("pointercancel", letGo);
  let ignoreClick = false;
  touch.addEventListener("pointermove", () => { ignoreClick = !!grab && grab.moved >= 0.06; });
  touch.addEventListener("click", () => {
    if (ignoreClick) { ignoreClick = false; return; }
    wake(); S.squash.v += 4.5; blinkUntil = now() + 160; emit("poke");
    taps = [...taps, now()].filter((t) => now() - t < 1100);
    if (taps.length >= 3 && !calm.matches) { taps = []; S.turn.p -= Math.PI * 2; S.y.v += 6; feel("excited", 1300); } // three quick pokes: a twirl
    else if (feeling === base) feel("happy", 900);
  });

  function lookAt(x, y, ms = 1500) { looking.x = Math.max(-1, Math.min(1, x)); looking.y = Math.max(-1, Math.min(1, y)); looking.until = now() + ms; }

  return {
    feel, wake, lookAt, goTo, doing,
    tiny: (on) => { if (tiny === on) return; tiny = on; nextAct = now() + 4000; S.squash.v += 3; if (gl) resize(); },
    on: (name, f) => (listeners[name] ??= []).push(f),
    wave: () => { waveUntil = now() + 1900; },
    tap: () => { S.nod.v += 0.7; S.squash.v += 0.35; },                 // each key you press
    gulp: () => { S.squash.v += 4; S.blush.v += 3; },                   // your words arrive
    say: () => { S.mouth.p = Math.max(S.mouth.p, 0.55 + Math.random() * 0.4); S.nod.v += (Math.random() - 0.5) * 0.9; } // each spoken word
  };
})();
