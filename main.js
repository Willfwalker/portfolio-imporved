(() => {
  'use strict';

  // ---------- constants ----------
  const F = 800;            // focal length: at distance F, 1 world unit = 1 css px
  const GAP = 2600;         // distance between stations
  const DEPTH = 6000;       // star field depth
  const RING_GAP = 650;
  const RING_COUNT = 12;
  // the tunnel changes cross-section as you pass each station
  const RING_SIDES = [10, 6, 4, 8, 5, 6, 12, 16];
  const REDUCED = matchMedia('(prefers-reduced-motion: reduce)').matches;

  const canvas = document.getElementById('space');
  const ctx = canvas.getContext('2d');
  const panels = [...document.querySelectorAll('.panel')];
  const N = panels.length;
  const counter = document.getElementById('counter');
  const label = document.getElementById('label');
  const dotsNav = document.querySelector('.dots');
  const PORTAL_Z = (N - 1) * GAP + F + 1600;
  const MONO = '"JetBrains Mono", ui-monospace, monospace';

  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
  const rand = (a, b) => a + Math.random() * (b - a);
  const pad = n => String(n).padStart(2, '0');

  let W = 0, H = 0, cx = 0, cy = 0, t = 0;
  const wide = () => W >= 900;

  // ---------- camera ----------
  let camZ = 0, vel = 0, target = 0, home = 0;
  let pending = 0;          // un-applied scroll/drag travel
  let lastInput = -1e9;
  let current = -1;
  let jumping = false;      // true while a nav/keyboard jump is in flight (it passes straight through the reel)

  function go(i) {
    target = clamp(i, 0, N - 1);
    jumping = true;
    pending = 0;
    lastInput = -1e9;
    if (REDUCED) { camZ = target * GAP; vel = 0; }
  }

  function nudge(amount, now) {
    if (now - lastInput > 140 && Math.abs(pending) < 1) home = Math.round(camZ / GAP);
    pending += amount;
    jumping = false;
    lastInput = now;
  }

  // deep links: index.html#4 opens on the fifth section
  const jumpToHash = () => {
    const i = parseInt(location.hash.slice(1), 10);
    if (i >= 0 && i < N) { target = home = i; camZ = i * GAP; vel = 0; pending = 0; }
  };
  jumpToHash();
  addEventListener('hashchange', jumpToHash);

  // ---------- nav ----------
  panels.forEach((p, i) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.setAttribute('aria-label', p.dataset.title);
    b.innerHTML = `<span>${p.dataset.title}</span>`;
    b.addEventListener('click', e => { go(i); if (e.detail > 0) b.blur(); });
    dotsNav.appendChild(b);
    p.addEventListener('focusin', () => go(i));
  });
  const dots = [...dotsNav.children];
  document.querySelectorAll('[data-go]').forEach(el =>
    el.addEventListener('click', () => go(+el.dataset.go)));

  // ---------- research poster modal ----------
  const poster = document.getElementById('poster');
  const slides = [...poster.querySelectorAll('.slide')];
  const slideTabs = [...poster.querySelectorAll('[data-slide]')];
  const posterTitle = document.getElementById('poster-title');
  let slideIndex = 0;
  function showSlide(i) {
    slideIndex = (i + slides.length) % slides.length;
    slides.forEach((sl, n) => { sl.hidden = n !== slideIndex; });
    slideTabs.forEach((b, n) => b.setAttribute('aria-current', n === slideIndex ? 'true' : 'false'));
    posterTitle.textContent = slides[slideIndex].dataset.title;
    const frame = slides[slideIndex].querySelector('iframe[data-src]');   // load the 3D example on first view
    if (frame && !frame.src) frame.src = frame.dataset.src;
  }
  slideTabs.forEach(b => b.addEventListener('click', () => showSlide(+b.dataset.slide)));
  poster.querySelectorAll('[data-step]').forEach(b => b.addEventListener('click', () => showSlide(slideIndex + +b.dataset.step)));
  poster.addEventListener('keydown', e => {
    if (e.key === 'ArrowRight') showSlide(slideIndex + 1);
    else if (e.key === 'ArrowLeft') showSlide(slideIndex - 1);
  });
  // modals grow out of whatever was clicked (a shape, or a text link) and shrink back into it
  const GROW = [{ transform: 'scale(0.03)', opacity: 0 }, { opacity: 1, offset: 0.35 }, { transform: 'scale(1)', opacity: 1 }];
  const modalOpen = () => !!document.querySelector('dialog[open]');
  function openDialog(dlg, origin) {
    if (modalOpen()) return false;
    dlg.showModal();
    dlg._origin = origin || null;
    if (REDUCED || !origin) return true;
    const r = dlg.getBoundingClientRect();
    dlg.style.transformOrigin = `${origin.x - r.left}px ${origin.y - r.top}px`;
    dlg.animate(GROW, { duration: 520, easing: 'cubic-bezier(0.2, 0.9, 0.25, 1)' });
    return true;
  }
  function closeDialog(dlg) {
    if (!dlg.open || dlg._closing) return;
    if (REDUCED || !dlg._origin) { dlg.close(); return; }
    dlg._closing = true;
    const a = dlg.animate(GROW, { duration: 260, easing: 'ease-in', direction: 'reverse', fill: 'forwards' });
    const done = () => { if (!dlg._closing) return; dlg._closing = false; dlg.close(); a.cancel(); };
    a.onfinish = done;
    setTimeout(done, 400);   // in case the animation is paused (background tab)
  }
  document.querySelectorAll('dialog.modal').forEach(dlg => {
    dlg.addEventListener('cancel', e => { e.preventDefault(); closeDialog(dlg); });   // Escape
    dlg.querySelector('[data-close]').addEventListener('click', () => closeDialog(dlg));
    dlg.addEventListener('click', e => { if (e.target === dlg) closeDialog(dlg); });   // backdrop
  });
  const originOf = b => ({ x: b.sx, y: b.sy });

  const openPoster = origin => { if (!modalOpen()) { showSlide(0); openDialog(poster, origin); } };
  document.querySelectorAll('[data-open-poster]').forEach(el => el.addEventListener('click', () => {
    const r = el.getBoundingClientRect();
    openPoster({ x: r.left + r.width / 2, y: r.top + r.height / 2 });
  }));

  // shared preview modal: embeds a live site (`src`), plays a `video`, or shows a section's own details (`section`).
  // A video that is missing or fails to load falls back to the section details.
  const viewer = document.getElementById('viewer');
  const viewerFrame = viewer.querySelector('.viewer-frame');
  const viewerVideo = viewer.querySelector('.viewer-video');
  const viewerContent = viewer.querySelector('.viewer-content');
  const viewerFoot = viewer.querySelector('footer');
  function showDetails(section) {
    const panel = panels.find(p => p.dataset.title === section);
    viewerContent.replaceChildren(...[...panel.children].filter(el => el.tagName !== 'H2').map(el => el.cloneNode(true)));
    viewerVideo.hidden = true;
    viewerContent.hidden = false;
  }
  let viewerSection = null;
  viewerVideo.addEventListener('error', () => { if (viewer.open && viewerSection) showDetails(viewerSection); });
  function openViewer({ title, src, video, section, href, linkLabel }, origin) {
    if (modalOpen()) return;
    document.getElementById('viewer-title').textContent = title;
    viewerSection = section || null;
    viewerFrame.hidden = !src;
    viewerVideo.hidden = !video;
    viewerContent.hidden = true;
    if (src) { viewerFrame.title = title; viewerFrame.src = src; }
    else if (video) { viewerVideo.src = video; viewerVideo.play().catch(() => {}); }
    else showDetails(section);
    viewerFoot.hidden = !href;
    if (href) { viewerFoot.firstElementChild.href = href; viewerFoot.firstElementChild.textContent = linkLabel; }
    openDialog(viewer, origin);
  }
  viewer.addEventListener('close', () => {      // stop whatever was playing
    viewerSection = null;
    viewerFrame.removeAttribute('src');
    viewerVideo.pause(); viewerVideo.removeAttribute('src'); viewerVideo.load();
  });

  // ---------- wireframe shapes ----------
  // regular polyhedron: edges are the shortest vertex pairs
  function poly(verts) {
    const v = verts.map(([x, y, z]) => { const l = Math.hypot(x, y, z); return [x / l, y / l, z / l]; });
    let min = Infinity;
    const d = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
    for (let i = 0; i < v.length; i++) for (let j = i + 1; j < v.length; j++) min = Math.min(min, d(v[i], v[j]));
    const edges = [];
    for (let i = 0; i < v.length; i++) for (let j = i + 1; j < v.length; j++) if (d(v[i], v[j]) < min * 1.01) edges.push([i, j]);
    return { v, edges, dots: v.length };
  }
  // arbitrary mesh, scaled to fit a unit sphere; `dots` = how many leading vertices get a point
  function mesh(verts, edges, dots = 0) {
    const m = Math.max(...verts.map(p => Math.hypot(p[0], p[1], p[2])));
    return { v: verts.map(p => [p[0] / m, p[1] / m, p[2] / m]), edges, dots };
  }
  function addCircle(verts, edges, n, r, map) {
    const base = verts.length;
    for (let i = 0; i < n; i++) {
      const a = i / n * Math.PI * 2;
      verts.push(map(Math.cos(a) * r, Math.sin(a) * r));
      edges.push([base + i, base + (i + 1) % n]);
    }
  }
  function addBox(verts, edges, hx, hy, hz, ox = 0, oy = 0, oz = 0) {
    const b = verts.length;
    for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) verts.push([ox + sx * hx, oy + sy * hy, oz + sz * hz]);
    for (const [i, j] of [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]]) edges.push([b + i, b + j]);
  }

  const PHI = (1 + Math.sqrt(5)) / 2;
  const SHAPES = {
    tetra: poly([[1, 1, 1], [1, -1, -1], [-1, 1, -1], [-1, -1, 1]]),
    cube: poly([[1, 1, 1], [1, 1, -1], [1, -1, 1], [1, -1, -1], [-1, 1, 1], [-1, 1, -1], [-1, -1, 1], [-1, -1, -1]]),
    octa: poly([[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]),
    icosa: poly([
      [0, 1, PHI], [0, 1, -PHI], [0, -1, PHI], [0, -1, -PHI],
      [1, PHI, 0], [1, -PHI, 0], [-1, PHI, 0], [-1, -PHI, 0],
      [PHI, 0, 1], [PHI, 0, -1], [-PHI, 0, 1], [-PHI, 0, -1],
    ]),
  };

  // hero: three nested rings
  SHAPES.gyro = (() => {
    const v = [], e = [];
    addCircle(v, e, 40, 1, (a, b) => [a, b, 0]);
    addCircle(v, e, 40, 0.86, (a, b) => [a, 0, b]);
    addCircle(v, e, 40, 0.72, (a, b) => [0, a, b]);
    return mesh(v, e);
  })();

  // education: the Fano plane, the smallest matroid that is not graphic
  SHAPES.fano = (() => {
    const A = [0, -1, 0], B = [0.866, 0.5, 0], C = [-0.866, 0.5, 0];
    const mid = (p, q) => [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2, 0];
    const v = [A, B, C, mid(A, B), mid(B, C), mid(C, A), [0, 0, 0]];
    const e = [[0, 3], [3, 1], [1, 4], [4, 2], [2, 5], [5, 0], [0, 6], [6, 4], [1, 6], [6, 5], [2, 6], [6, 3]];
    addCircle(v, e, 36, 0.5, (a, b) => [a, b, 0]);
    return mesh(v, e, 7);
  })();

  // web work: stacked browser windows
  SHAPES.windows = (() => {
    const v = [], e = [];
    const seg = (x1, y1, x2, y2, z) => { v.push([x1, y1, z], [x2, y2, z]); e.push([v.length - 2, v.length - 1]); };
    [[-0.34, 0.16, 0.12], [0, 0, 0], [0.34, -0.16, -0.12]].forEach(([z, ox, oy], layer) => {
      const l = -0.8 + ox, r = 0.8 + ox, tp = -0.55 + oy, bt = 0.55 + oy;
      seg(l, tp, r, tp, z); seg(r, tp, r, bt, z); seg(r, bt, l, bt, z); seg(l, bt, l, tp, z);
      seg(l, tp + 0.2, r, tp + 0.2, z);
      if (layer === 0) {
        seg(l + 0.12, tp + 0.1, l + 0.3, tp + 0.1, z);
        seg(l + 0.14, tp + 0.4, l + 0.9, tp + 0.4, z);
        seg(l + 0.14, tp + 0.56, l + 1.25, tp + 0.56, z);
        seg(l + 0.26, tp + 0.72, l + 1.0, tp + 0.72, z);
        seg(l + 0.14, tp + 0.88, l + 0.6, tp + 0.88, z);
      }
    });
    return mesh(v, e);
  })();

  // LLM pipelines + graph data: a layered graph that carries pulses
  SHAPES.graph = (() => {
    const layers = [2, 3, 3, 1], v = [], e = [], idx = [];
    layers.forEach((n, li) => {
      idx.push([]);
      for (let i = 0; i < n; i++) {
        idx[li].push(v.length);
        v.push([-0.9 + li * 0.6, (i - (n - 1) / 2) * 0.62, ((i + li) % 2 ? 0.28 : -0.28)]);
      }
    });
    for (let li = 0; li < layers.length - 1; li++) for (const a of idx[li]) for (const b of idx[li + 1]) e.push([a, b]);
    return mesh(v, e, v.length);
  })();

  SHAPES.slab = (() => { const v = [], e = []; addBox(v, e, 1, 0.1, 0.62); return mesh(v, e); })();

  // Glide: a paper plane, nose along +x
  SHAPES.plane = mesh(
    [[1, 0, 0], [-0.8, -0.05, 0.75], [-0.8, -0.05, -0.75], [-0.55, 0, 0], [-0.7, 0.36, 0]],
    [[0, 1], [0, 2], [0, 3], [1, 3], [2, 3], [0, 4], [3, 4]]);

  // ---------- bodies (clickable, throwable objects) ----------
  const bodies = [];
  function addBody(station, shape, layout, o = {}) {
    const b = Object.assign({
      station, shape, layout, text: '', textSide: false,
      accent: null, accentDots: false, onClick: null, ghost: false, noCollide: false, dim: 1, flow: false, align: null, orbit: null, trail: null,
      x: 0, y: 0, z: 0, hx: 0, hy: 0, hz: 0, bx: 0, by: 0, bz: 0, r: 60,
      vx: 0, vy: 0, vz: 0,
      rx: rand(0, 6), ry: rand(0, 6),
      ix: rand(-0.35, 0.35), iy: rand(0.25, 0.6) * (Math.random() < 0.5 ? -1 : 1),
      wx: 0, wy: 0, held: false, placed: false,
      sx: 0, sy: 0, sr: 0, alpha: 0,
    }, o);
    if (b.align) { const g = b.align(0); b.rx = g.rx; b.ry = g.ry; }
    else { b.wx = b.ix; b.wy = b.iy; }
    bodies.push(b);
    return b;
  }

  // where a section's set-piece sits: beside the text on wide screens, above it on narrow ones
  // phone layout: the top `pieceBand()` px of the screen belongs to the section's shape, the rest to its text
  const pieceBand = () => clamp(H * 0.27, 150, 230);
  const pieceScale = () => 0.5 * clamp(H / 780, 0.72, 1);
  const piece = (side, r, dy = 0) => () => wide()
    ? { x: side * Math.min(W * 0.27, 380), y: dy, z: 120, r }
    : { x: 0, y: -H * 0.5 + pieceBand() * 0.5 + 18 + dy * pieceScale(), z: 0, r: r * pieceScale() };
  const corner = (fx, fy, r) => () => {
    const narrow = W < 700;
    return { x: fx * Math.min(W, 1500) * 0.5 * (narrow ? 0.85 : 1), y: fy * H * 0.5 * (narrow ? 1.2 : 1), z: 260, r: r * (narrow ? 0.5 : 1) };
  };
  const wobble = (ax, ay, bias = 0) => t => ({ rx: ax * Math.sin(t * 0.5), ry: bias + ay * Math.sin(t * 0.37) });

  // 0 · hero
  addBody(0, SHAPES.gyro, () => ({ x: 0, y: 0, z: 420, r: Math.min(W, H) * 0.6 }), { ghost: true, dim: 0.2, ix: 0.1, iy: 0.22 });
  addBody(0, SHAPES.icosa, corner(0.7, -0.74, 100), { text: 'Interact with shapes\nalong the way' });
  addBody(0, SHAPES.octa, corner(-0.74, 0.74, 70));

  // 1 · education
  addBody(1, SHAPES.fano, piece(1, 150), { text: 'Fano matroid · F7\nClick for research poster', onClick: b => openPoster(originOf(b)), align: wobble(0.35, 0.6), accent: Array.from({ length: 36 }, (_, i) => 12 + i) });

  // 2 · Mad Genius: stacked browser windows that open the agency's site
  addBody(2, SHAPES.windows, piece(-1, 165), {
    align: wobble(0.14, 0.3, 0.45), accent: [5, 7], text: 'Click to open madg.com',
    onClick: b => openViewer({ title: 'Mad Genius', src: 'https://madg.com', href: 'https://madg.com', linkLabel: 'Open madg.com in a new tab' }, originOf(b)),
  });

  // 3 · EOSWare
  addBody(3, SHAPES.graph, piece(1, 165), { flow: true, align: wobble(0.25, 0.55, -0.2), text: 'Click for details', onClick: b => openViewer({ title: 'EOSWare', section: 'EOSWare' }, originOf(b)) });

  // 4 · SolaStack: one slab per product area
  const STACK = ['Enrollment', 'Tuition billing', 'Parent portal', 'Gradebooks', 'Attendance'];
  STACK.forEach((text, i) => addBody(4, SHAPES.slab, piece(-1, 118, (i - (STACK.length - 1) / 2) * 52), {
    text, textSide: 'left', noCollide: true,
    // each slab plays its own clip: videos/solastack-enrollment.webm, …-tuition-billing.webm, and so on
    onClick: b => openViewer({
      title: `SolaStack · ${text}`, section: 'SolaStack',
      video: `videos/solastack-${text.toLowerCase().replace(/ /g, '-')}.webm`,
      href: 'https://solastack.com', linkLabel: 'Visit solastack.com',
    }, originOf(b)), accent: i === 1 ? 'all' : null, align: t => ({ rx: 0.42, ry: t * 0.35 }),
  }));

  // 5 · Glide Study: a plane circling the section
  const GLIDE_URL = 'https://glide-demo-one.vercel.app/landing';
  addBody(5, SHAPES.plane, piece(1, 62), {
    trail: [], text: 'Click to open the site',
    onClick: b => openViewer({ title: 'Glide Study', src: GLIDE_URL, href: GLIDE_URL, linkLabel: 'Open in a new tab' }, originOf(b)),
    orbit: t => { const a = t * 0.9, R = wide() ? 150 : 80; return { x: Math.cos(a) * R, y: Math.sin(a) * R * 0.35, z: Math.sin(a) * R, a }; },
    align: t => ({ rx: 0.3, ry: -(t * 0.9 + Math.PI / 2) }),
  });

  // 6 · skills orbit the heading
  const SKILLS = [
    ['TypeScript / JS', 'icosa'], ['React', 'octa'], ['Tailwind CSS', 'cube'],
    ['Laravel', 'tetra'], ['PHP', 'octa'], ['WordPress', 'icosa'],
  ];
  SKILLS.forEach(([text, sh], i) => addBody(6, SHAPES[sh], () => {
    const a = -Math.PI / 2 + (i + 0.5) * (Math.PI * 2 / SKILLS.length);
    return { x: Math.cos(a) * Math.min(W * 0.36, 440), y: Math.sin(a) * Math.min(H * 0.34, 290), z: 0, r: clamp(W * 0.065, 30, 56) };
  }, { text }));

  // 7 · contact
  addBody(7, SHAPES.icosa, corner(0.7, 0.6, 90));
  addBody(7, SHAPES.tetra, corner(-0.72, -0.56, 70));

  function layoutBodies() {
    for (const b of bodies) {
      const l = b.layout();
      b.bx = b.hx = l.x; b.by = b.hy = l.y; b.bz = b.hz = b.station * GAP + F + l.z; b.r = l.r;
      if (!b.placed) { b.x = b.hx; b.y = b.hy; b.z = b.hz; b.placed = true; }
    }
  }

  // ---------- stars ----------
  const stars = [];
  function makeStars() {
    stars.length = 0;
    const n = REDUCED ? 260 : Math.round(clamp(W * H / 1800, 350, 900));
    for (let i = 0; i < n; i++) {
      const a = rand(0, Math.PI * 2), r = rand(260, 2600);
      stars.push({ x: Math.cos(a) * r, y: Math.sin(a) * r, z: rand(0, DEPTH), size: rand(0.6, 1.8), purple: Math.random() < 0.12 });
    }
  }

  // ---------- intro reel: product footage scrubbed by scroll, between the intro and Education ----------
  const REEL_FREE = [0.06, 0.94];           // stretch (in sections) where scrolling is free instead of snapping
  const REEL_FRAMES = 72;
  const REEL_CAPTIONS = [[0, 'SolaStack · Enrollment'], [24, 'SolaStack · Gradebook'], [48, 'Glide Study']];
  const reel = [];
  const vignette = document.querySelector('.vignette');
  let reelAlpha = 0;
  addEventListener('load', () => {
    for (let i = 0; i < REEL_FRAMES; i++) { const im = new Image(); im.decoding = 'async'; im.src = `reel/${String(i).padStart(3, '0')}.jpg`; reel.push(im); }
  });
  function roundRect(x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
  }
  function drawReel() {
    const p = camZ / GAP;
    reelAlpha = 0;
    if (!reel.length || p < -0.1 || p > 0.95) return;
    // faint behind the name at rest, full strength while scrubbing, gone before Education arrives
    const a = p < 0.3 ? (wide() ? 0.1 : 0) + (wide() ? 0.9 : 1) * smooth(0.03, 0.2, p) : 1 - smooth(0.76, 0.9, p);
    if (a < 0.005) return;
    const prog = clamp((p - 0.1) / 0.68, 0, 1);
    let f = Math.round(prog * (REEL_FRAMES - 1));
    while (f > 0 && !(reel[f].complete && reel[f].naturalWidth)) f--;      // nearest frame that has loaded
    const im = reel[f];
    if (!(im.complete && im.naturalWidth)) return;
    reelAlpha = a;
    // a screen that approaches, holds while you scrub, then sweeps past
    const k = 0.42 + 0.58 * smooth(0, 0.22, p) + 0.55 * smooth(0.76, 0.92, p);
    const w = Math.min(W * (wide() ? 0.82 : 0.95), H * 0.7 * 16 / 9, 1120) * k, h = w * 9 / 16;
    const x = cx - w / 2, y = cy - h / 2 - 10 * k, r = 10 * k;
    ctx.save();
    ctx.globalAlpha = a;
    roundRect(x, y, w, h, r); ctx.save(); ctx.clip();
    ctx.drawImage(im, x, y, w, h);
    ctx.restore();
    ctx.strokeStyle = 'rgba(244, 241, 234, 0.55)'; ctx.lineWidth = 1; roundRect(x, y, w, h, r); ctx.stroke();
    if (a > 0.3) {
      const cap = REEL_CAPTIONS.filter(c => f >= c[0]).pop()[1];
      ctx.globalAlpha = a * smooth(0.3, 0.8, a);
      ctx.font = `500 ${Math.max(10, 12 * k)}px ${MONO}`;
      ctx.textBaseline = 'top'; ctx.textAlign = 'left'; ctx.fillStyle = '#f4f1ea';
      ctx.fillText(cap.toUpperCase(), x, y + h + 14 * k);
      ctx.textAlign = 'right'; ctx.fillStyle = 'rgba(244, 241, 234, 0.6)';
      ctx.fillText('SCROLL TO SCRUB', x + w, y + h + 14 * k);
      ctx.fillStyle = 'rgba(244, 241, 234, 0.2)'; ctx.fillRect(x, y + h + 6 * k, w, 2);
      ctx.fillStyle = '#ff5347'; ctx.fillRect(x, y + h + 6 * k, w * prog, 2);
    }
    ctx.restore();
  }

  const pulses = [];
  const SPIN_RATE = 0.00018;   // radians of star-field rotation per unit flown
  let starSpin = 0;

  // ---------- resize ----------
  const panelH = new Array(N).fill(0);
  function measurePanels() { panels.forEach((p, i) => { panelH[i] = p.offsetHeight; }); }
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(measurePanels);
  addEventListener('load', measurePanels);

  function resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    W = window.innerWidth; H = window.innerHeight; cx = W / 2; cy = H / 2;
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    layoutBodies();
    measurePanels();
    if (!stars.length) makeStars();
  }
  addEventListener('resize', resize);
  resize();

  // ---------- input ----------
  const ptr = { x: -999, y: -999, down: false, mode: null, moved: 0, lx: 0, ly: 0, id: null };
  let held = null, hover = null;

  function pick(x, y) {
    let best = null, bestD = 1;
    for (const b of bodies) {
      if (b.ghost || b.alpha < 0.3 || (reelAlpha > 0.4 && b.station === 1)) continue;
      const d = Math.hypot(x - b.sx, y - b.sy) / (b.sr + 12);
      if (d < bestD) { best = b; bestD = d; }
    }
    return best;
  }

  addEventListener('wheel', e => {
    if (modalOpen()) return;
    e.preventDefault();
    const unit = e.deltaMode === 1 ? 16 : 1;
    nudge(clamp(e.deltaY * unit, -220, 220) * 3, performance.now());
  }, { passive: false });

  addEventListener('pointerdown', e => {
    if (e.target.closest('a, button, dialog') || ptr.down) return;
    ptr.down = true; ptr.id = e.pointerId; ptr.moved = 0;
    ptr.x = ptr.lx = e.clientX; ptr.y = ptr.ly = e.clientY;
    held = pick(e.clientX, e.clientY);
    if (held) { held.held = true; ptr.mode = 'body'; }
    else { ptr.mode = 'fly'; }
    canvas.style.cursor = 'grabbing';
  });

  addEventListener('pointermove', e => {
    ptr.x = e.clientX; ptr.y = e.clientY;
    if (!ptr.down || e.pointerId !== ptr.id) return;
    const dx = e.clientX - ptr.lx, dy = e.clientY - ptr.ly;
    ptr.lx = e.clientX; ptr.ly = e.clientY;
    ptr.moved += Math.abs(dx) + Math.abs(dy);
    if (ptr.mode === 'fly') nudge(-dy * 3.4, performance.now());
  });

  function release(e) {
    if (!ptr.down || e.pointerId !== ptr.id) return;
    ptr.down = false;
    if (held) {
      held.held = false;
      if (ptr.moved < 6) { if (held.onClick) held.onClick(held); else kick(held, e.clientX, e.clientY); }
      else { held.wy += held.vx * 0.012; held.wx -= held.vy * 0.012; }
      held = null;
    }
    ptr.mode = null;
    if (e.pointerType !== 'mouse') { ptr.x = ptr.y = -999; }
  }
  addEventListener('pointerup', release);
  addEventListener('pointercancel', release);

  function kick(b, px, py) {
    let dx = b.sx - px, dy = b.sy - py;
    const l = Math.hypot(dx, dy);
    if (l < 2) { const a = rand(0, Math.PI * 2); dx = Math.cos(a); dy = Math.sin(a); } else { dx /= l; dy /= l; }
    b.vx += dx * 620; b.vy += dy * 620; b.vz += 1500;
    b.wy += dx * 11 + rand(-3, 3); b.wx += -dy * 11 + rand(-3, 3);
    pulses.push({ x: b.x, y: b.y, z: b.z, r: b.r, life: 0 });
  }

  addEventListener('keydown', e => {
    if (e.metaKey || e.ctrlKey || e.altKey || modalOpen()) return;
    const k = e.key;
    if (k === 'ArrowDown' || k === 'ArrowRight' || k === 'PageDown' || (k === ' ' && !e.target.closest('a, button'))) { go(target + 1); e.preventDefault(); }
    else if (k === 'ArrowUp' || k === 'ArrowLeft' || k === 'PageUp') { go(target - 1); e.preventDefault(); }
    else if (k === 'Home') go(0);
    else if (k === 'End') go(N - 1);
  });

  // ---------- simulation ----------
  function stepCamera(dt, now) {
    const active = ptr.mode === 'fly' || Math.abs(pending) > 1 || now - lastInput < 140;
    if (active) {
      const move = pending * (1 - Math.exp(-16 * dt));
      pending -= move;
      camZ += move;
      vel += (move / dt - vel) * 0.35;
      // pick where to settle: lean in the direction of travel
      const bias = GAP * 0.16;
      const d = camZ - home * GAP;
      target = clamp(d > 0 ? Math.ceil((camZ - bias) / GAP) : Math.floor((camZ + bias) / GAP), 0, N - 1);
    } else if (!jumping && camZ > REEL_FREE[0] * GAP && camZ < REEL_FREE[1] * GAP) {
      // inside the reel the camera coasts to a stop wherever you leave it, so scroll scrubs the footage
      vel *= Math.exp(-5 * dt);
      camZ += vel * dt;
    } else {
      const tz = target * GAP;
      vel += ((tz - camZ) * 12 - vel * 7) * dt;
      camZ += vel * dt;
      if (Math.abs(tz - camZ) < 2 && Math.abs(vel) < 20) jumping = false;
    }
    const lo = -500, hi = (N - 1) * GAP + 500;
    if (camZ < lo) { camZ = lo; vel = 0; pending = 0; }
    if (camZ > hi) { camZ = hi; vel = 0; pending = 0; }
  }

  function stepBodies(dt) {
    for (const b of bodies) {
      const dz = b.z - camZ;
      if (dz < -GAP || dz > GAP * 2) continue;
      if (b.orbit) { const o = b.orbit(t); b.hx = b.bx + o.x; b.hy = b.by + o.y; b.hz = b.bz + o.z; }
      if (b.held) {
        const s = F / Math.max(120, dz);
        const tx = (ptr.x - cx) / s, ty = (ptr.y - cy) / s;
        b.vx = clamp(b.vx * 0.6 + ((tx - b.x) / dt) * 0.4, -4000, 4000);
        b.vy = clamp(b.vy * 0.6 + ((ty - b.y) / dt) * 0.4, -4000, 4000);
        b.x = tx; b.y = ty;
      } else {
        b.vx += ((b.hx - b.x) * 5 - b.vx * 1.5) * dt;
        b.vy += ((b.hy - b.y) * 5 - b.vy * 1.5) * dt;
        b.x += b.vx * dt; b.y += b.vy * dt;
      }
      b.vz += ((b.hz - b.z) * 9 - b.vz * 3) * dt;
      b.z += b.vz * dt;

      if (b.align) {           // spring back to a posed orientation
        const g = b.align(t);
        b.wx += ((g.rx - b.rx) * 8 - b.wx * 3) * dt;
        b.wy += ((g.ry - b.ry) * 8 - b.wy * 3) * dt;
      } else {                 // free spin, easing back to an idle tumble
        const k = 1 - Math.exp(-0.9 * dt);
        b.wx += (b.ix - b.wx) * k; b.wy += (b.iy - b.wy) * k;
      }
      b.rx += b.wx * dt; b.ry += b.wy * dt;
      if (b.trail) { b.trail.push(b.x, b.y, b.z); if (b.trail.length > 42 * 3) b.trail.splice(0, 3); }
    }
    // collisions between neighbours in the same station
    for (let i = 0; i < bodies.length; i++) {
      const a = bodies[i];
      if (a.alpha < 0.05 || a.ghost || a.noCollide) continue;
      for (let j = i + 1; j < bodies.length; j++) {
        const b = bodies[j];
        if (b.station !== a.station || b.ghost || b.noCollide) continue;
        let dx = b.x - a.x, dy = b.y - a.y;
        const dist = Math.hypot(dx, dy) || 0.001, min = (a.r + b.r) * 1.02;
        if (dist >= min || Math.abs(a.z - b.z) > a.r + b.r) continue;
        dx /= dist; dy /= dist;
        const overlap = min - dist;
        const wa = a.held ? 0 : b.held ? 1 : 0.5, wb = 1 - wa;
        a.x -= dx * overlap * wa; a.y -= dy * overlap * wa;
        b.x += dx * overlap * wb; b.y += dy * overlap * wb;
        const rel = (b.vx - a.vx) * dx + (b.vy - a.vy) * dy;
        if (rel < 0) {
          const jn = -rel * 0.95;
          if (!a.held) { a.vx -= dx * jn; a.vy -= dy * jn; a.wy -= dx * jn * 0.004; }
          if (!b.held) { b.vx += dx * jn; b.vy += dy * jn; b.wy += dx * jn * 0.004; }
        }
      }
    }
  }

  // ---------- drawing ----------
  function drawBackdrop(speed) {
    ctx.fillStyle = '#0a1224';
    ctx.fillRect(0, 0, W, H);
    const R = Math.max(W, H) * 0.6;
    const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, R);
    g.addColorStop(0, `rgba(58, 92, 168, ${0.1 + speed * 0.35})`);
    g.addColorStop(0.5, 'rgba(34, 56, 110, 0.05)');
    g.addColorStop(1, 'rgba(10, 18, 36, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
  }

  function drawStars() {
    const stretch = REDUCED ? 0 : clamp(vel * 0.045, -1100, 1100);
    ctx.lineCap = 'round';
    // the field turns clockwise as you fly forward; streak tails lag behind, so they curl
    const cs = Math.cos(starSpin), sn = Math.sin(starSpin);
    const tail = starSpin - stretch * SPIN_RATE;
    const ct = Math.cos(tail), stn = Math.sin(tail);
    for (const st of stars) {
      let dz = st.z - camZ;
      if (dz < 20) { st.z += DEPTH * Math.ceil((20 - dz) / DEPTH); dz = st.z - camZ; }
      else if (dz > DEPTH + 20) { st.z -= DEPTH * Math.ceil((dz - DEPTH - 20) / DEPTH); dz = st.z - camZ; }
      const s = F / dz;
      const x = cx + (st.x * cs - st.y * sn) * s, y = cy + (st.x * sn + st.y * cs) * s;
      if (x < -50 || x > W + 50 || y < -50 || y > H + 50) continue;
      ctx.globalAlpha = Math.min(1, (1 - dz / DEPTH) * 1.5);
      const col = st.purple ? '#8fa3c8' : '#f4f1ea';
      if (Math.abs(stretch) < 6) {
        const sz = Math.max(1, st.size * s * 1.6);
        ctx.fillStyle = col;
        ctx.fillRect(x - sz / 2, y - sz / 2, sz, sz);
      } else {
        const s2 = F / Math.max(20, dz + stretch);
        ctx.strokeStyle = col;
        ctx.lineWidth = Math.max(1, st.size * s * 1.3);
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(cx + (st.x * ct - st.y * stn) * s2, cy + (st.x * stn + st.y * ct) * s2);
        ctx.stroke();
      }
    }
    ctx.globalAlpha = 1;
  }

  function drawTunnel(speed) {
    const R = Math.max(W, H) * 0.72;
    const k0 = Math.floor((camZ - F) / RING_GAP) + 1;
    const kMax = Math.floor((PORTAL_Z - F - 200) / RING_GAP);
    const far = RING_COUNT * RING_GAP;
    let prev = null, prevSides = 0;
    ctx.lineWidth = 1;
    for (let k = Math.min(k0 + RING_COUNT, kMax); k >= k0; k--) {
      const dz = k * RING_GAP + F - camZ;
      if (dz < 40) { prev = null; continue; }
      const s = F / dz;
      const sides = RING_SIDES[clamp(Math.round(k * RING_GAP / GAP), 0, N - 1)];
      const twist = k * 0.2 + t * 0.05;
      const pts = [];
      for (let i = 0; i < sides; i++) {
        const a = twist + i * (Math.PI * 2 / sides);
        pts.push(cx + Math.cos(a) * R * s, cy + Math.sin(a) * R * s);
      }
      const fade = Math.pow(clamp(1 - dz / far, 0, 1), 1.4) * smooth(40, 500, dz);
      const major = ((k % 4) + 4) % 4 === 0;
      const a = fade * (major ? 0.55 : 0.26) * (1 + speed * 1.6);
      ctx.strokeStyle = `rgba(244, 241, 234, ${a * (major ? 0.8 : 0.5)})`;
      ctx.beginPath();
      for (let i = 0; i < sides; i++) {
        if (i === 0) ctx.moveTo(pts[0], pts[1]); else ctx.lineTo(pts[i * 2], pts[i * 2 + 1]);
      }
      ctx.closePath();
      if (prev && prevSides === sides) {
        for (let i = 0; i < sides; i++) { ctx.moveTo(pts[i * 2], pts[i * 2 + 1]); ctx.lineTo(prev[i * 2], prev[i * 2 + 1]); }
      }
      ctx.stroke();
      prev = pts; prevSides = sides;
    }
  }

  const proj = new Float32Array(160 * 3);
  function drawBody(b) {
    const dz = b.z - camZ;
    if (dz < 160) { b.alpha = 0; return; }
    const s = F / dz;
    const alpha = (s <= 1 ? smooth(0.2, 0.7, s) : 1 - smooth(1.3, 2.6, s));
    b.alpha = alpha; b.sx = cx + b.x * s; b.sy = cy + b.y * s; b.sr = b.r * s;
    if (alpha < 0.01 || b.sx < -400 || b.sx > W + 400) return;
    const A = alpha * b.dim;

    ctx.save();
    if (b.trail && b.trail.length > 6) {       // contrail
      const n = b.trail.length / 3;
      ctx.strokeStyle = '#ff5347';
      ctx.lineWidth = Math.max(1, 1.4 * s);
      for (let i = 1; i < n; i++) {
        const z0 = b.trail[i * 3 - 1] - camZ, z1 = b.trail[i * 3 + 2] - camZ;
        if (z0 < 60 || z1 < 60) continue;
        ctx.globalAlpha = A * (i / n) * 0.7;
        ctx.beginPath();
        ctx.moveTo(cx + b.trail[i * 3 - 3] * F / z0, cy + b.trail[i * 3 - 2] * F / z0);
        ctx.lineTo(cx + b.trail[i * 3] * F / z1, cy + b.trail[i * 3 + 1] * F / z1);
        ctx.stroke();
      }
    }

    const cxr = Math.cos(b.rx), sxr = Math.sin(b.rx), cyr = Math.cos(b.ry), syr = Math.sin(b.ry);
    const V = b.shape.v;
    for (let i = 0; i < V.length; i++) {
      const [x, y, z] = V[i];
      const y1 = y * cxr - z * sxr, z1 = y * sxr + z * cxr;
      const x2 = x * cyr + z1 * syr, z2 = -x * syr + z1 * cyr;
      const ps = F / Math.max(60, dz + z2 * b.r);
      proj[i * 3] = cx + (b.x + x2 * b.r) * ps;
      proj[i * 3 + 1] = cy + (b.y + y1 * b.r) * ps;
      proj[i * 3 + 2] = z2;
    }
    const hot = b === hover || b.held;
    ctx.lineJoin = 'round';
    if (hot) { ctx.shadowColor = '#ff5347'; ctx.shadowBlur = 22; }
    for (let pass = 0; pass < 2; pass++) {          // back edges first, then front
      ctx.beginPath();
      for (const [i, j] of b.shape.edges) {
        const front = proj[i * 3 + 2] + proj[j * 3 + 2] <= 0;
        if (front !== (pass === 1)) continue;
        ctx.moveTo(proj[i * 3], proj[i * 3 + 1]);
        ctx.lineTo(proj[j * 3], proj[j * 3 + 1]);
      }
      ctx.globalAlpha = A * (pass ? 1 : 0.6);
      ctx.strokeStyle = pass ? '#f4f1ea' : (hot ? '#ff5347' : '#7d89a6');
      ctx.lineWidth = Math.max(1, (pass ? 1.8 : 1.3) * s);
      ctx.stroke();
    }
    ctx.shadowBlur = 0;
    ctx.globalAlpha = A;
    if (b.accent) {                              // the section's coral highlight
      const E = b.shape.edges;
      ctx.beginPath();
      for (let e = 0; e < E.length; e++) {
        if (b.accent !== 'all' && !b.accent.includes(e)) continue;
        ctx.moveTo(proj[E[e][0] * 3], proj[E[e][0] * 3 + 1]);
        ctx.lineTo(proj[E[e][1] * 3], proj[E[e][1] * 3 + 1]);
      }
      ctx.strokeStyle = '#ff5347';
      ctx.lineWidth = Math.max(1, 1.9 * s);
      ctx.stroke();
    }
    ctx.fillStyle = b.accentDots ? '#ff5347' : '#f4f1ea';
    const dot = Math.max(3, 4.5 * s);
    for (let i = 0; i < b.shape.dots; i++) ctx.fillRect(proj[i * 3] - dot / 2, proj[i * 3 + 1] - dot / 2, dot, dot);

    if (b.flow) {                                // pulses running along the edges
      ctx.fillStyle = '#ff5347';
      const E = b.shape.edges;
      for (let e = 0; e < E.length; e++) {
        const ph = REDUCED ? 0.5 : (t * 0.55 + e * 0.377) % 1;
        const i = E[e][0] * 3, j = E[e][1] * 3;
        ctx.globalAlpha = A * Math.sin(ph * Math.PI);
        ctx.beginPath();
        ctx.arc(proj[i] + (proj[j] - proj[i]) * ph, proj[i + 1] + (proj[j + 1] - proj[i + 1]) * ph, Math.max(1.5, 2.6 * s), 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = A;
    }

    if (b.text) {
      ctx.font = `500 ${Math.max(9, 12.5 * s)}px ${MONO}`;
      ctx.fillStyle = hot ? '#ff5347' : '#f4f1ea';
      if (b.textSide) {
        // labels sit on the outer side of the shape, away from the section text
        const side = b.textSide === 'left' ? -1 : 1;
        ctx.textAlign = side < 0 ? 'right' : 'left'; ctx.textBaseline = 'middle';
        ctx.fillText(b.text.toUpperCase(), b.sx + side * (b.sr * 0.92 + 12 * s), b.sy);
      } else {
        ctx.textAlign = 'center'; ctx.textBaseline = 'top';
        const size = Math.max(9, 12.5 * s);
        b.text.toUpperCase().split('\n').forEach((line, i) =>
          ctx.fillText(line, b.sx, b.sy + b.sr + 10 * s + i * size * 1.5));
      }
    }
    ctx.restore();
  }

  function drawPulses(dt) {
    for (let i = pulses.length - 1; i >= 0; i--) {
      const p = pulses[i];
      p.life += dt / 0.7;
      if (p.life >= 1) { pulses.splice(i, 1); continue; }
      const dz = p.z - camZ;
      if (dz < 100) continue;
      const s = F / dz, e = 1 - Math.pow(1 - p.life, 3);
      for (let ring = 0; ring < 2; ring++) {
        ctx.globalAlpha = (1 - p.life) * (ring ? 0.5 : 0.9);
        ctx.strokeStyle = ring ? '#f4f1ea' : '#ff5347';
        ctx.lineWidth = ring ? 1 : 1.5;
        ctx.beginPath();
        ctx.arc(cx + p.x * s, cy + p.y * s, p.r * s * (1 + e * (ring ? 3.4 : 2.2)), 0, Math.PI * 2);
        ctx.stroke();
      }
    }
    ctx.globalAlpha = 1;
  }

  function updatePanels() {
    const nearest = clamp(Math.round(camZ / GAP), 0, N - 1);
    const shift = wide() ? Math.min(W * 0.17, 230) : 0;
    for (let i = 0; i < N; i++) {
      const p = panels[i];
      const dz = i * GAP + F - camZ;
      let s = 0.2, o = 0;
      if (dz > 150) {
        s = F / dz;
        o = s <= 1 ? smooth(0.3, 0.9, s) : 1 - smooth(1.15, 2.4, s);
        if (i === 1) o *= smooth(0.8, 0.94, camZ / GAP);
        if (o <= 0.002) { s = 0.2; o = 0; }
      }
      // fit: shrink a panel that is taller than the room it has; on phones, sided panels start below the shape's band
      const sided = !!p.dataset.side, phone = !wide();
      const top = phone && sided ? pieceBand() + 46 : 64, room = H - top - 52;
      const fit = panelH[i] ? Math.min(1, room / panelH[i]) : 1;
      const dy = phone && sided ? (top + panelH[i] * fit / 2 - cy) * Math.min(s, 1) : 0;
      const ox = (sided ? +p.dataset.side : 0) * shift * s - (phone ? 9 : 0);
      p.style.opacity = o.toFixed(3);
      p.style.transform = `translate(calc(-50% + ${ox.toFixed(1)}px), calc(-50% + ${dy.toFixed(1)}px)) scale(${(s * fit).toFixed(4)})`;
      p.classList.toggle('active', i === nearest && o > 0.6);
      if (o > 0.4) p.classList.add('in'); else if (o < 0.06) p.classList.remove('in');
    }
    if (nearest !== current) {
      current = nearest;
      counter.textContent = `${pad(nearest + 1)} / ${pad(N)}`;
      label.textContent = panels[nearest].dataset.title;
      dots.forEach((d, i) => d.setAttribute('aria-current', i === nearest ? 'true' : 'false'));
    }
  }

  // ---------- loop ----------
  let last = performance.now();
  function frame(now) {
    const dt = clamp((now - last) / 1000, 0.001, 0.05);
    last = now; t += dt;

    stepCamera(dt, now);
    stepBodies(dt);
    if (!REDUCED) starSpin += vel * dt * SPIN_RATE;

    const speed = REDUCED ? 0 : Math.min(1, Math.abs(vel) / 14000);
    drawBackdrop(speed);
    drawTunnel(speed);
    drawStars();
    bodies.sort((a, b) => b.z - a.z);
    for (const b of bodies) {
      const dz = b.z - camZ;
      if (dz > 160 && dz < GAP * 1.8) drawBody(b); else b.alpha = 0;
    }
    drawReel();
    vignette.style.opacity = (1 - reelAlpha * 0.85).toFixed(2);   // don't shade the footage's corners
    drawPulses(dt);
    updatePanels();

    if (!ptr.down) {
      hover = pick(ptr.x, ptr.y);
      canvas.style.cursor = hover ? 'pointer' : 'grab';
    }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
})();
