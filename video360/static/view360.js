// 360-degree video viewer: equirectangular video on the inside of a sphere, drag / swipe to look around,
// wheel / pinch to zoom. Video comes as fMP4 segments (init.mp4 + seg_*.m4s, each far below GitHub's 100 MB limit):
// Safari plays the HLS playlist natively, other browsers get the segments through Media Source Extensions.
import * as THREE from 'three';

const $ = (s) => document.querySelector(s);
const LANG = (navigator.language || '').startsWith('zh') ? 'zh' : 'en';
const T = {
  en: { demo: 'Interactive version: pick any two points →', drag: 'Drag to look around · scroll / pinch to zoom', play: 'Play', pause: 'Pause', loading: 'Loading…',
        front: 'Look ahead', tierHi: 'Sharper (6K)', tierLo: 'Standard (4K)', tierSharp: 'Sharper (8K)' },
  zh: { demo: '交互版：任选两个点 →', drag: '拖动画面向四周看 · 滚轮 / 双指缩放', play: '播放', pause: '暂停', loading: '加载中…',
        front: '看向前方', tierHi: '更清晰 (6K)', tierLo: '标准 (4K)', tierSharp: '更清晰 (8K)' },
};
const t = (k) => T[LANG][k] || T.en[k];

// Minimap: house floor plan (north up) with the route, the robot and the direction you are looking.
// videos/<id>/map.json comes from tmp/ue360_export/tools/make_g1_minimap.py (robot / rig yaw at `hz`).
function makeMinimap(canvas) {
  const ctx = canvas.getContext('2d');
  let m = null, base = null, W = 0, H = 0, sc = 1, ox = 0, oy = 0;
  const X = (x) => ox + (x - m.bounds[0]) * sc, Y = (y) => H - oy - (y - m.bounds[2]) * sc;
  const path = (c, pts, close) => { c.beginPath(); pts.forEach(([x, y], i) => (i ? c.lineTo(X(x), Y(y)) : c.moveTo(X(x), Y(y)))); if (close) c.closePath(); };
  function layout() {
    const dpr = Math.min(2, window.devicePixelRatio || 1), r = canvas.getBoundingClientRect();
    W = Math.round(r.width * dpr); H = Math.round(r.height * dpr);
    canvas.width = W; canvas.height = H;
    if (!m) return;
    const bw = m.bounds[1] - m.bounds[0], bh = m.bounds[3] - m.bounds[2];
    sc = Math.min((W - 16) / bw, (H - 16) / bh); ox = (W - bw * sc) / 2; oy = (H - bh * sc) / 2;
    base = document.createElement('canvas'); base.width = W; base.height = H;
    const c = base.getContext('2d');
    c.fillStyle = 'rgba(20,24,28,0.72)'; c.fillRect(0, 0, W, H);
    m.floors.forEach((f) => { path(c, f.p, true); c.fillStyle = 'rgba(235,228,214,0.95)'; c.fill(); });
    m.things.forEach((p) => { path(c, p, true); c.fillStyle = 'rgba(150,140,128,0.9)'; c.fill(); });
    m.walls.forEach((p) => { path(c, p, true); c.fillStyle = 'rgba(70,74,80,1)'; c.fill(); });
    c.font = `${Math.round(8 * dpr)}px system-ui, sans-serif`; c.textAlign = 'center'; c.fillStyle = 'rgba(60,64,70,0.85)';
    const short = { 'kids room': 'kids', 'master bedroom': 'master', 'living room': 'living', 'en-suite': 'en-suite' };
    m.labels.forEach((l) => c.fillText((short[l.t] || l.t).toUpperCase(), X(l.x), Y(l.y)));
    c.lineWidth = 2 * dpr; c.strokeStyle = 'rgba(40,160,90,0.45)'; c.setLineDash([4 * dpr, 4 * dpr]);
    path(c, m.robot.map((r) => [r[0], r[1]])); c.stroke(); c.setLineDash([]);
    const dot = (p, col) => { c.beginPath(); c.arc(X(p[0]), Y(p[1]), 4.5 * dpr, 0, 7); c.fillStyle = col; c.fill(); c.lineWidth = 1.5 * dpr; c.strokeStyle = '#fff'; c.stroke(); };
    dot(m.start, '#2fa35b'); dot(m.goal, '#e04545');
  }
  return {
    async load(url) {
      m = null; canvas.hidden = true;
      try { const r = await fetch(url, { cache: 'no-cache' }); if (!r.ok) return; m = await r.json(); } catch (_) { return; }
      canvas.hidden = false; layout();
    },
    resize() { layout(); },
    draw(time, lookYaw) {
      if (!m || !base) return;
      const dpr = W / Math.max(1, canvas.getBoundingClientRect().width);
      const k = Math.max(0, Math.min(m.robot.length - 1, Math.round(time * m.hz)));
      ctx.clearRect(0, 0, W, H); ctx.drawImage(base, 0, 0);
      ctx.lineWidth = 2.5 * dpr; ctx.strokeStyle = '#2fa35b';
      path(ctx, m.robot.slice(0, k + 1).map((r) => [r[0], r[1]])); ctx.stroke();
      const [rx, ry, ryaw] = m.robot[k];
      // view direction in the world: rig heading minus the viewer's yaw (equirect longitude grows to the right = clockwise)
      const vd = m.rig_yaw[Math.min(k, m.rig_yaw.length - 1)] - lookYaw;
      const cx = X(rx), cy = Y(ry), L = 34 * dpr, half = 0.62;
      ctx.beginPath(); ctx.moveTo(cx, cy);
      ctx.arc(cx, cy, L, -(vd + half), -(vd - half)); ctx.closePath();
      const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, L); g.addColorStop(0, 'rgba(255,180,0,0.75)'); g.addColorStop(1, 'rgba(255,180,0,0.05)');
      ctx.fillStyle = g; ctx.fill();
      ctx.beginPath(); ctx.arc(cx, cy, 5 * dpr, 0, 7); ctx.fillStyle = '#ffcc33'; ctx.fill();
      ctx.lineWidth = 1.5 * dpr; ctx.strokeStyle = '#222'; ctx.stroke();
      ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx + Math.cos(ryaw) * 9 * dpr, cy - Math.sin(ryaw) * 9 * dpr); ctx.stroke();
    },
  };
}

export async function start() {
  const cat = await (await fetch('videos/catalog.json', { cache: 'no-cache' })).json();
  // list only the videos that are already encoded (catalog may name ones still rendering)
  const ok = await Promise.all(cat.videos.map((v) => fetch(`videos/${v.id}/lo/segments.json`, { method: 'HEAD' })
    .then((r) => r.ok).catch(() => false)));
  cat.videos = cat.videos.filter((_, i) => ok[i]);
  const canvas = $('#v360');
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false });
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(80, 1, 0.1, 100);
  const video = document.createElement('video');
  video.crossOrigin = 'anonymous';
  video.playsInline = true;
  video.muted = true;
  video.loop = true;
  video.setAttribute('webkit-playsinline', '');
  const tex = new THREE.VideoTexture(video);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  const geo = new THREE.SphereGeometry(10, 96, 64);
  geo.scale(-1, 1, 1);                       // view from inside
  const sphere = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: tex }));
  // equirect centre (u = 0.5) = rig forward; three's sphere puts u = 0.5 at -X... rotate so forward is -Z
  sphere.rotation.y = -Math.PI / 2;
  scene.add(sphere);

  const mini = $('#v360-map') ? makeMinimap($('#v360-map')) : null;

  // look state: yaw / pitch in radians, fov in degrees
  const look = { yaw: 0, pitch: -0.18, fov: 80 };
  const setView = () => {
    look.pitch = Math.max(-1.45, Math.min(1.45, look.pitch));
    look.fov = Math.max(35, Math.min(100, look.fov));
    camera.fov = look.fov;
    camera.updateProjectionMatrix();
    const d = new THREE.Vector3(Math.sin(look.yaw) * Math.cos(look.pitch), Math.sin(look.pitch),
      -Math.cos(look.yaw) * Math.cos(look.pitch));
    camera.lookAt(d);
  };
  const resize = () => {
    const r = canvas.getBoundingClientRect();
    renderer.setSize(r.width, r.height, false);
    camera.aspect = r.width / Math.max(1, r.height);
    setView();
    if (mini) mini.resize();
  };
  window.addEventListener('resize', resize);

  // pointer drag + pinch
  const pts = new Map();
  let pinch0 = 0, fov0 = 80;
  canvas.addEventListener('pointerdown', (e) => { canvas.setPointerCapture(e.pointerId); pts.set(e.pointerId, [e.clientX, e.clientY]);
    if (pts.size === 2) { const [a, b] = [...pts.values()]; pinch0 = Math.hypot(a[0] - b[0], a[1] - b[1]); fov0 = look.fov; } });
  canvas.addEventListener('pointermove', (e) => {
    if (!pts.has(e.pointerId)) return;
    const [x0, y0] = pts.get(e.pointerId);
    pts.set(e.pointerId, [e.clientX, e.clientY]);
    if (pts.size === 1) {
      const k = (look.fov / 80) * 0.0045;
      look.yaw -= (e.clientX - x0) * k;
      look.pitch += (e.clientY - y0) * k;
    } else if (pts.size === 2) {
      const [a, b] = [...pts.values()];
      look.fov = fov0 * pinch0 / Math.max(1, Math.hypot(a[0] - b[0], a[1] - b[1]));
    }
    setView();
  });
  const up = (e) => pts.delete(e.pointerId);
  canvas.addEventListener('pointerup', up);
  canvas.addEventListener('pointercancel', up);
  canvas.addEventListener('wheel', (e) => { e.preventDefault(); look.fov += e.deltaY * 0.03; setView(); }, { passive: false });

  // segment loading
  let mse = null;
  // catalog.tiers = { lo: mime, hi: mime }: offer the sharper tier only where this browser decodes its codec.
  // A video with item.sharp (mime of videos/<id>/sharp, e.g. 8K AV1) offers that tier behind the button on desktops
  // that decode it. Every video opens in lo (4K H.264): 12-14, the 8K / 6K AV1 tiers dropped 17-26 % of frames in
  // Chrome on the user's PC. item.hi === false: the video has no 6K 'hi' folder. item.fov = the video's default vertical field of view (degrees, else 80).
  const canType = (m) => !!m && ((window.MediaSource && MediaSource.isTypeSupported(m)) || video.canPlayType(m) === 'probably');
  const mobile = /iPhone|iPad|Android/i.test(navigator.userAgent);
  const hiOK = !!(cat.tiers && cat.tiers.hi) && canType(cat.tiers.hi) && !mobile;
  const alt = (item) => (!mobile && item.sharp && canType(item.sharp)) ? 'sharp' : (hiOK && item.hi !== false ? 'hi' : null);
  const pick = () => 'lo';
  let tier = 'lo';
  async function load(item) {
    $('#v360-status').textContent = t('loading');
    const base = `videos/${item.id}/${tier}`;
    if (mse) { try { video.removeAttribute('src'); video.load(); } catch (_) {} mse = null; }
    if (video.canPlayType('application/vnd.apple.mpegurl')) {
      video.src = `${base}/index.m3u8`;
    } else {
      const man = await (await fetch(`${base}/segments.json`)).json();
      const ms = new MediaSource();
      mse = ms;
      video.src = URL.createObjectURL(ms);
      await new Promise((r) => ms.addEventListener('sourceopen', r, { once: true }));
      const sb = ms.addSourceBuffer(man.mime);
      const append = (buf) => new Promise((r) => { sb.addEventListener('updateend', r, { once: true }); sb.appendBuffer(buf); });
      await append(await (await fetch(`${base}/${man.init}`)).arrayBuffer());
      (async () => {
        for (const s of man.segments) {
          if (mse !== ms) return;
          await append(await (await fetch(`${base}/${s}`)).arrayBuffer());
        }
        if (mse === ms && ms.readyState === 'open') ms.endOfStream();
      })();
    }
    look.yaw = 0; look.pitch = item.pitch ?? -0.18; look.fov = item.fov ?? 80; setView();
    syncTier();
    if (mini) mini.load(`videos/${item.id}/map.json`);
    try { await video.play(); } catch (_) {}
    $('#v360-status').textContent = '';
    $('#v360-title').textContent = item[LANG] || item.en;
    $('#v360-sub').textContent = item[LANG + '_sub'] || item.en_sub || '';
  }

  // UI
  const list = $('#v360-list');
  cat.videos.forEach((item, i) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = item[LANG + '_short'] || item[LANG] || item.en;
    b.addEventListener('click', () => { list.querySelectorAll('button').forEach((x) => x.setAttribute('aria-pressed', 'false'));
      b.setAttribute('aria-pressed', 'true'); cur = item; tier = pick(item); load(item); });
    list.appendChild(b);
  });
  // ?v=<id> opens that video first (shareable link); unknown ids fall back to the first one
  const want = new URLSearchParams(location.search).get('v');
  const i0 = Math.max(0, cat.videos.findIndex((x) => x.id === want));
  let cur = cat.videos[i0];
  tier = pick(cur);
  list.querySelectorAll('button')[i0].setAttribute('aria-pressed', 'true');
  $('#v360-hint').textContent = t('drag');
  if ($('#v360-demo')) $('#v360-demo').textContent = t('demo');
  const pb = $('#v360-play');
  const sync = () => { pb.textContent = video.paused ? t('play') : t('pause'); };
  pb.addEventListener('click', () => { video.paused ? video.play() : video.pause(); });
  video.addEventListener('play', sync);
  video.addEventListener('pause', sync);
  $('#v360-front').textContent = t('front');
  $('#v360-front').addEventListener('click', () => { look.yaw = 0; look.pitch = cur.pitch ?? -0.18; look.fov = cur.fov ?? 80; setView(); });
  const tb = $('#v360-tier');
  // tier button: switches the current video between lo and its sharper tier (8K "sharp" if it has one, else 6K "hi")
  function syncTier() {
    const a = alt(cur);
    tb.hidden = !a;
    if (a) tb.textContent = tier === 'lo' ? t(a === 'sharp' ? 'tierSharp' : 'tierHi') : t('tierLo');
  }
  tb.addEventListener('click', () => { const a = alt(cur); if (!a) return; tier = tier === 'lo' ? a : 'lo'; syncTier();
    const tm = video.currentTime, v = { ...look }; load(cur).then(() => { video.currentTime = tm; Object.assign(look, v); setView(); }); });
  const bar = $('#v360-bar');
  video.addEventListener('timeupdate', () => { if (video.duration) bar.value = String(video.currentTime / video.duration * 1000); });
  bar.addEventListener('input', () => { if (video.duration) video.currentTime = Number(bar.value) / 1000 * video.duration; });

  resize();
  load(cur);
  renderer.setAnimationLoop(() => { renderer.render(scene, camera); if (mini) mini.draw(video.currentTime, look.yaw); });
}
