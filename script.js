// ============================================================
// НАСТРОЙКИ
// ============================================================
const CONFIG = {
  SPEED: 185,
  FOLLOW_SPEED: 178,
  ICE_FRICTION: 0.90,
  ICE_ACCEL: 0.55,
  WARM_GOAL: 12,
  BASE_ZOOM: 1.28,
  ZOOM_HUG: 1.72,
  ZOOM_KISS: 2.05,
  FINAL_TEXT:
    "Мы обошли всю вечернюю деревню, зашли в кафе и выпили какао,\n" +
    "покатались на катке и с горки на санках, поиграли в снежки\n" +
    "и обнялись под самой большой ёлкой. 🎄\n\n" +
    "Спасибо, что ты рядом. С Новым годом, любимый! ❤️",
  FOUND: [
    "Выпить какао в кафе",
    "Покататься на катке",
    "Слепить снеговика",
    "Обняться под большой ёлкой",
    "Поцеловаться на мостике",
    "Найти потерянный подарок"
  ]
};

// ============================================================
// БАЗА
// ============================================================
const $ = s => document.querySelector(s);
const screens = {
  start: $('#start-screen'),
  game: $('#game-screen'),
  final: $('#final-screen')
};

const gameCanvas = $('#game');
const ctx = gameCanvas.getContext('2d');
const intro = $('#intro-art');
const introCtx = intro.getContext('2d');
const weather = $('#weather');
const wctx = weather.getContext('2d');

const WORLD = { w: 96, h: 60 };
const T = 32;

let running = false, paused = false, lastTime = 0, soundOn = false, toastTimer = 0;
const keys = {};

const state = {
  warm: 0,
  done: new Set(),
  gifts: 0,
  finaleStarted: false,
  scene: 'outside',
  seated: false,
  seatedSpot: null,
  skating: false,
  sledding: false,
  sledT: 0,
  sledStart: null,
  sledEnd: null,
  currentZone: 'Площадь'
};

const player = {
  x: 48 * T, y: 32 * T, dir: 'down', moving: false, frame: 0, jump: 0,
  vx: 0, vy: 0
};
const girl = {
  x: player.x - 28, y: player.y + 10, dir: 'down', moving: false, frame: 0, jump: 0,
  vx: 0, vy: 0
};

let map = [], objects = [], particles = [], snowflakes = [], lastAction = 0;
let hugTimer = 0, kissTimer = 0;
let camCenterX = player.x, camCenterY = player.y;
let viewW = 960, viewH = 600, dpr = 1;
const skateMarks = [];
let cafeObjects = [];
let snowballs = [];
let floatingTexts = [];
let nextDialogueAt = 0;
let zoom = CONFIG.BASE_ZOOM;
let flashAlpha = 0;

// ============================================================
// АУДИО-МЕНЕДЖЕР (2 дорожки + громкость + fade)
// ============================================================
const music = $('#music');
const finalMusic = $('#finalMusic');
const volumeSlider = $('#volume-slider');
const soundBtn = $('#sound-btn');

let musicVolume = 0.4; // 0..1, сохраняется между сессиями
let musicStarted = false;
let finalMusicStarted = false;
let audioCtx = null;

// Восстанавливаем громкость
try {
  const savedVol = localStorage.getItem('winterGameVolume');
  if (savedVol !== null) {
    const v = Math.max(0, Math.min(1, parseFloat(savedVol)));
    if (!Number.isNaN(v)) musicVolume = v;
  }
} catch (e) {}
if (volumeSlider) volumeSlider.value = String(Math.round(musicVolume * 100));

function applyVolume() {
  const target = soundOn ? musicVolume : 0;
  if (!fadeState.music) music.volume = target;
  if (!fadeState.final) finalMusic.volume = target;
}
if (volumeSlider) {
  volumeSlider.addEventListener('input', () => {
    musicVolume = Math.max(0, Math.min(1, parseFloat(volumeSlider.value) / 100));
    try { localStorage.setItem('winterGameVolume', String(musicVolume)); } catch (e) {}
    applyVolume();
  });
}

// Плавное изменение громкости конкретного аудио
const fadeState = { music: false, final: false };

function fadeAudio(audio, target, ms = 1200, onDone = null) {
  const key = audio === music ? 'music' : 'final';
  const start = audio.volume;
  const t0 = performance.now();
  fadeState[key] = true;

  function step(t) {
    const k = Math.min(1, (t - t0) / ms);
    // Лёгкая плавная кривая
    const eased = k * k * (3 - 2 * k);
    audio.volume = Math.max(0, Math.min(1, start + (target - start) * eased));
    if (k < 1) {
      requestAnimationFrame(step);
    } else {
      fadeState[key] = false;
      if (onDone) onDone();
    }
  }
  requestAnimationFrame(step);
}

// Автозапуск основной музыки (после клика «Начать прогулку»)
function startMusicWithFade() {
  if (musicStarted) return;
  musicStarted = true;
  music.volume = 0;
  const p = music.play();
  if (p && p.catch) {
    p.catch(() => {
      toast('Положи music.mp3 рядом с index.html, чтобы играла музыка.');
      musicStarted = false;
    });
  }
  fadeAudio(music, soundOn ? musicVolume : 0, 1400);
}

// Запуск финальной музыки
function startFinalMusicWithFade() {
  if (finalMusicStarted) return;
  finalMusicStarted = true;
  finalMusic.volume = 0;
  const p = finalMusic.play();
  if (p && p.catch) {
    p.catch(() => {
      toast('Положи final.mp3 рядом с index.html для финальной мелодии.');
      finalMusicStarted = false;
    });
  }
  fadeAudio(finalMusic, soundOn ? musicVolume : 0, 1600);
}

// Включение/выключение звука кнопкой
if (soundBtn) {
  soundBtn.addEventListener('click', () => {
    soundOn = !soundOn;
    soundBtn.textContent = soundOn ? '♫' : '♪';

    if (soundOn) {
      // Запускаем актуальную дорожку
      if (screens.final.classList.contains('active')) {
        if (!finalMusicStarted) startFinalMusicWithFade();
        else fadeAudio(finalMusic, musicVolume, 800);
      } else {
        if (!musicStarted) startMusicWithFade();
        else fadeAudio(music, musicVolume, 800);
      }
      // Короткий приятный звук-подтверждение (WebAudio)
      try {
        audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
        const o = audioCtx.createOscillator(), g = audioCtx.createGain();
        o.frequency.value = 880; o.type = 'sine';
        g.gain.setValueAtTime(0.05, audioCtx.currentTime);
        g.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + 0.15);
        o.connect(g); g.connect(audioCtx.destination);
        o.start(); o.stop(audioCtx.currentTime + 0.15);
      } catch (e) {}
    } else {
      // Плавно выключаем актуальную дорожку
      if (screens.final.classList.contains('active')) fadeAudio(finalMusic, 0, 500);
      else fadeAudio(music, 0, 500);
    }
  });
}

// ============================================================
// УТИЛИТЫ
// ============================================================
function showScreen(name) {
  Object.values(screens).forEach(s => s.classList.remove('active'));
  screens[name].classList.add('active');
}
function toast(text) {
  const el = $('#toast');
  el.textContent = text;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 2600);
}
function beep(freq = 650, duration = 0.12) {
  if (!soundOn) return;
  try {
    audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
    const o = audioCtx.createOscillator(), g = audioCtx.createGain();
    o.frequency.value = freq; o.type = 'sine';
    g.gain.setValueAtTime(0.08, audioCtx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + duration);
    o.connect(g); g.connect(audioCtx.destination);
    o.start(); o.stop(audioCtx.currentTime + duration);
  } catch (e) {}
}
function confetti(x, y, count = 18) {
  for (let i = 0; i < count; i++) {
    particles.push({
      x, y,
      vx: (Math.random() - 0.5) * 160,
      vy: -Math.random() * 160 - 30,
      life: 1,
      color: ['#ffd700', '#ffb6c8', '#98f5e1', '#ffffff'][i % 4],
      heart: i % 3 === 0
    });
  }
}
function hearts(x, y, count = 14) {
  for (let i = 0; i < count; i++) {
    particles.push({
      x: x + (Math.random() - 0.5) * 30,
      y: y - Math.random() * 20,
      vx: (Math.random() - 0.5) * 40,
      vy: -30 - Math.random() * 50,
      life: 1,
      color: ['#ff8fa8', '#ffb6c8', '#e63946'][i % 3],
      heart: true
    });
  }
}
function snowBurst(x, y, count = 14) {
  for (let i = 0; i < count; i++) {
    particles.push({
      x, y,
      vx: (Math.random() - 0.5) * 120,
      vy: (Math.random() - 0.5) * 120 - 20,
      life: 0.8,
      color: '#ffffff',
      heart: false
    });
  }
}
function say(who, text) {
  const p = who === 'girl' ? girl : player;
  floatingTexts.push({ x: p.x, y: p.y - 44, text, life: 2.2, who });
  toast(text);
}

// ============================================================
// КАРТА
// ============================================================
function makeWorld() {
  map = Array.from({ length: WORLD.h }, () => Array.from({ length: WORLD.w }, () => 0));

  for (let x = 0; x < WORLD.w; x++) {
    map[0][x] = 1; map[1][x] = 1; map[2][x] = 1;
    map[WORLD.h - 1][x] = 1; map[WORLD.h - 2][x] = 1; map[WORLD.h - 3][x] = 1;
  }
  for (let y = 0; y < WORLD.h; y++) {
    map[y][0] = 1; map[y][1] = 1; map[y][2] = 1;
    map[y][WORLD.w - 1] = 1; map[y][WORLD.w - 2] = 1; map[y][WORLD.w - 3] = 1;
  }

  for (let x = 34; x <= 62; x++) for (let y = 28; y <= 44; y++) map[y][x] = 3;
  for (let x = 5; x < WORLD.w - 5; x++) { map[24][x] = 3; map[25][x] = 3; map[26][x] = 3; }
  for (let y = 5; y < WORLD.h - 5; y++) { map[y][48] = 3; map[y][49] = 3; }
  for (let x = 12; x <= 36; x++) { map[31][x] = 3; map[32][x] = 3; }
  for (let x = 68; x <= 88; x++) for (let y = 18; y <= 30; y++) map[y][x] = 4;
  for (let x = 62; x <= 68; x++) map[24][x] = 3;
  for (let x = 68; x <= 88; x++) for (let y = 44; y <= 52; y++) map[y][x] = 4;
  for (let x = 68; x <= 88; x++) map[48][x] = 3;
  for (let y = 4; y <= 24; y++) { map[y][52] = 3; map[y][53] = 3; }
  for (let x = 56; x <= 74; x++) map[8][x] = 3;
  for (let x = 14; x <= 32; x++) for (let y = 8; y <= 18; y++) map[y][x] = 3;
  for (let x = 22; x <= 36; x++) map[14][x] = 3;
  for (let x = 14; x <= 36; x++) map[46][x] = 3;
  for (let y = 46; y <= 54; y++) { map[y][22] = 3; map[y][23] = 3; }

  for (let i = 0; i < 220; i++) {
    const x = 4 + Math.floor(Math.random() * (WORLD.w - 8));
    const y = 4 + Math.floor(Math.random() * (WORLD.h - 8));
    if (map[y][x] === 0) map[y][x] = 2;
  }

  objects = [];
  const add = (type, tx, ty, extra = {}) => {
    objects.push({ type, x: tx * T + T / 2, y: ty * T + T / 2, active: true, ...extra });
  };

  add('cafe', 14, 27, { w: 5, h: 4 });
  add('cafeDoor', 18, 29, {});
  add('bigTree', 48, 34, {});

  add('stall', 42, 31, { color: '#e63946' });
  add('stall', 54, 31, { color: '#2e8b57' });
  add('stall', 42, 38, { color: '#3a6a8a' });
  add('stall', 54, 38, { color: '#e6a23c' });

  add('skateSign', 66, 24, {});
  add('bridgeSign', 78, 47, {});
  add('sled', 64, 8, {});

  [[44, 28], [52, 28], [44, 42], [52, 42], [18, 10], [28, 16], [24, 48], [34, 46], [62, 20], [82, 32]]
    .forEach(p => add('bench', ...p));

  [[20, 28], [28, 30], [36, 26], [56, 26], [36, 40], [56, 40], [48, 18], [49, 12],
   [60, 24], [72, 24], [84, 20], [84, 42], [68, 44], [56, 12], [16, 14], [28, 12],
   [26, 46], [34, 46], [62, 26], [56, 46]]
    .forEach(p => add('lamp', ...p));

  [[8, 10], [10, 36], [34, 8], [38, 14], [40, 48], [58, 8], [74, 14], [90, 12],
   [90, 34], [90, 54], [10, 52], [38, 54], [58, 54], [66, 54], [78, 6], [28, 22],
   [30, 36], [64, 40], [70, 52], [84, 8], [46, 6], [54, 18], [88, 24], [60, 50]]
    .forEach(p => add('pine', ...p));

  add('house', 16, 14, {});
  add('house', 24, 14, {});
  add('house', 32, 14, {});
  add('house', 58, 14, {});
  add('house', 66, 14, {});
  add('house', 30, 48, {});
  add('house', 76, 12, {});
  add('house', 18, 42, {});

  add('snowmanDecor', 38, 24, {});
  add('snowmanDecor', 58, 42, {});
  add('snowmanBuild', 40, 34, {});

  add('gift', 26, 36, {});
  add('gift', 64, 44, {});
  add('gift', 82, 16, {});
  add('gift', 20, 16, {});
  add('note', 34, 18, {});
  add('note', 74, 34, {});
  add('note', 50, 50, {});
  add('star', 48, 22, {});
  add('lostGift', 52, 52, {});

  add('well', 28, 32, {});
  add('post', 60, 30, {});

  buildCafeInterior();
}

function zoneName(x, y) {
  const tx = x / T, ty = y / T;
  if (tx < 34 && ty < 22) return 'Тихая поляна';
  if (tx < 34 && ty > 22) return 'Кафе и тропинка';
  if (tx > 62 && ty < 34) return 'Каток и горка';
  if (tx > 62 && ty >= 34) return 'Пруд и мостик';
  if (ty > 44) return 'Южная тропа';
  if (tx >= 34 && tx <= 62 && ty >= 28 && ty <= 44) return 'Площадь';
  return 'Деревня';
}

const CAFE = { w: 22, h: 14, T: 32 };

function buildCafeInterior() {
  cafeObjects = [];
  const add = (type, tx, ty, extra = {}) => {
    cafeObjects.push({ type, x: tx * CAFE.T + CAFE.T / 2, y: ty * CAFE.T + CAFE.T / 2, active: true, ...extra });
  };
  add('table', 5, 6, { id: 1 });
  add('table', 9, 6, { id: 2 });
  add('table', 14, 6, { id: 3 });
  add('table', 5, 10, { id: 4 });
  add('table', 14, 10, { id: 5 });
  add('counter', 11, 2, { w: 7 });
  add('cafeExit', 11, 12, {});
  add('fireplace', 2, 2, {});
  add('plant', 18, 4, {});
  add('plant', 18, 10, {});
}

function resizeGame() {
  dpr = Math.min(2, window.devicePixelRatio || 1);
  viewW = gameCanvas.clientWidth;
  viewH = gameCanvas.clientHeight;
  gameCanvas.width = Math.round(viewW * dpr);
  gameCanvas.height = Math.round(viewH * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}

// ============================================================
// ТАЙЛЫ
// ============================================================
function tileDraw(x, y, t) {
  const px = x * T, py = y * T;
  if (t === 1) {
    ctx.fillStyle = '#0c2a2b'; ctx.fillRect(px, py, T, T);
    ctx.fillStyle = '#081d1f'; ctx.fillRect(px + 4, py + 4, T - 8, T - 8);
    ctx.fillStyle = '#ffffff14'; ctx.fillRect(px + 6, py + 5, 8, 3);
    return;
  }
  if (t === 4) {
    ctx.fillStyle = '#4a7fa3'; ctx.fillRect(px, py, T, T);
    ctx.fillStyle = '#6fa8c4'; ctx.fillRect(px + 5, py + 6, 12, 3);
    ctx.fillRect(px + 14, py + 20, 10, 2);
    ctx.fillStyle = '#c6ecf544'; ctx.fillRect(px + 3, py + 14, 8, 2);
    ctx.strokeStyle = '#c6ecf5aa'; ctx.strokeRect(px + 1, py + 1, T - 2, T - 2);
    return;
  }
  if (t === 3) {
    ctx.fillStyle = (x + y) % 2 ? '#5a6d86' : '#54677f';
    ctx.fillRect(px, py, T, T);
    ctx.strokeStyle = '#3f5068'; ctx.lineWidth = 1;
    ctx.strokeRect(px + 0.5, py + 0.5, T - 1, T - 1);
    ctx.fillStyle = '#7a8ea8'; ctx.fillRect(px + 3, py + 3, T - 6, 1);
    ctx.fillStyle = '#ffffff33'; ctx.fillRect(px + 6, py + 8, 3, 2);
    return;
  }
  if (t === 2) {
    ctx.fillStyle = (x + y) % 2 ? '#8fa6bd' : '#849bb3';
    ctx.fillRect(px, py, T, T);
    ctx.fillStyle = '#c7dbe8';
    ctx.beginPath();
    ctx.arc(px + 16, py + 20, 11, Math.PI, 0);
    ctx.fill();
    ctx.fillStyle = '#7c92a8';
    ctx.fillRect(px + 8, py + 20, 16, 3);
    return;
  }
  ctx.fillStyle = (x + y) % 2 ? '#9db2c6' : '#94aabe';
  ctx.fillRect(px, py, T, T);
  ctx.fillStyle = '#ffffff22';
  ctx.fillRect(px + 6, py + 6, 2, 2);
  ctx.fillRect(px + 20, py + 18, 2, 2);
}

function cafeTileDraw(x, y) {
  const px = x * CAFE.T, py = y * CAFE.T;
  if (x === 0 || y === 0 || x === CAFE.w - 1 || y === CAFE.h - 1) {
    ctx.fillStyle = '#4a2618';
    ctx.fillRect(px, py, CAFE.T, CAFE.T);
    ctx.fillStyle = '#6b3a26';
    ctx.fillRect(px + 2, py + 2, CAFE.T - 4, CAFE.T - 4);
    ctx.fillStyle = '#7d4630';
    ctx.fillRect(px + 8, py + 2, 5, CAFE.T - 4);
    ctx.fillRect(px + 19, py + 2, 5, CAFE.T - 4);
    if (y === CAFE.h - 1) {
      ctx.fillStyle = '#2f150c';
      ctx.fillRect(px, py + CAFE.T - 6, CAFE.T, 6);
    }
    return;
  }
  ctx.fillStyle = (x + y) % 2 ? '#b87a4a' : '#a86a3e';
  ctx.fillRect(px, py, CAFE.T, CAFE.T);
  ctx.fillStyle = '#00000018';
  ctx.fillRect(px, py, CAFE.T, 2);
  ctx.fillStyle = '#ffffff12';
  ctx.fillRect(px + 2, py + 2, CAFE.T - 4, 1);
  if (x === 1) {
    const g = ctx.createLinearGradient(px, 0, px + 14, 0);
    g.addColorStop(0, 'rgba(30,12,4,0.35)');
    g.addColorStop(1, 'rgba(30,12,4,0)');
    ctx.fillStyle = g; ctx.fillRect(px, py, 14, CAFE.T);
  }
  if (x === CAFE.w - 2) {
    const g = ctx.createLinearGradient(px + CAFE.T, 0, px + CAFE.T - 14, 0);
    g.addColorStop(0, 'rgba(30,12,4,0.35)');
    g.addColorStop(1, 'rgba(30,12,4,0)');
    ctx.fillStyle = g; ctx.fillRect(px + CAFE.T - 14, py, 14, CAFE.T);
  }
  if (y === 1) {
    const g = ctx.createLinearGradient(0, py, 0, py + 14);
    g.addColorStop(0, 'rgba(30,12,4,0.35)');
    g.addColorStop(1, 'rgba(30,12,4,0)');
    ctx.fillStyle = g; ctx.fillRect(px, py, CAFE.T, 14);
  }
  if (y === CAFE.h - 2) {
    const g = ctx.createLinearGradient(0, py + CAFE.T, 0, py + CAFE.T - 14);
    g.addColorStop(0, 'rgba(30,12,4,0.35)');
    g.addColorStop(1, 'rgba(30,12,4,0)');
    ctx.fillStyle = g; ctx.fillRect(px, py + CAFE.T - 14, CAFE.T, 14);
  }
}

// ============================================================
// ОБЪЕКТЫ
// ============================================================
function drawObject(o) {
  const x = o.x, y = o.y;
  ctx.save();
  ctx.translate(x, y);

  if (o.type === 'pine') {
    ctx.fillStyle = '#4a3322'; ctx.fillRect(-3, 4, 6, 13);
    for (let i = 0; i < 3; i++) {
      ctx.fillStyle = ['#0f4a3b', '#145a47', '#0d4034'][i];
      ctx.beginPath();
      ctx.moveTo(0, -27 + i * 10);
      ctx.lineTo(-15, 8 + i * 5);
      ctx.lineTo(15, 8 + i * 5);
      ctx.fill();
    }
    ctx.fillStyle = '#dbe8f0';
    ctx.beginPath(); ctx.moveTo(0, -27); ctx.lineTo(-10, -14); ctx.lineTo(10, -14); ctx.fill();
    ctx.fillStyle = '#ffd700'; ctx.fillRect(-2, -24, 4, 4);
    ctx.fillStyle = '#e63946'; ctx.fillRect(-9, -3, 4, 4);
    ctx.fillStyle = '#a8dadc'; ctx.fillRect(6, -9, 4, 4);
  } else if (o.type === 'lamp') {
    ctx.fillStyle = '#2b3a47'; ctx.fillRect(-2, -18, 4, 37);
    ctx.fillStyle = '#ffd700'; ctx.fillRect(-7, -23, 14, 9);
    ctx.fillStyle = '#fff4a8'; ctx.fillRect(-4, -21, 8, 5);

    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const pulse = 0.85 + Math.sin(performance.now() / 500) * 0.15;
    const g = ctx.createRadialGradient(0, -18, 4, 0, -18, 90);
    g.addColorStop(0, `rgba(255,220,120,${0.55 * pulse})`);
    g.addColorStop(0.35, `rgba(255,190,90,${0.22 * pulse})`);
    g.addColorStop(1, 'rgba(255,180,80,0)');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(0, -18, 90, 0, Math.PI * 2); ctx.fill();

    const cone = ctx.createLinearGradient(0, -14, 0, 40);
    cone.addColorStop(0, `rgba(255,220,130,${0.25 * pulse})`);
    cone.addColorStop(1, 'rgba(255,220,130,0)');
    ctx.fillStyle = cone;
    ctx.beginPath();
    ctx.moveTo(-8, -14); ctx.lineTo(-36, 40); ctx.lineTo(36, 40); ctx.lineTo(8, -14);
    ctx.fill();

    ctx.fillStyle = `rgba(255,215,120,${0.18 * pulse})`;
    ctx.beginPath(); ctx.ellipse(0, 22, 34, 12, 0, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  } else if (o.type === 'house') {
    ctx.fillStyle = '#6f4a3e'; ctx.fillRect(-30, -18, 60, 38);
    ctx.fillStyle = '#59372c'; ctx.fillRect(-30, 8, 60, 4);
    ctx.fillStyle = '#b8c8d4';
    ctx.beginPath(); ctx.moveTo(-36, -17); ctx.lineTo(0, -43); ctx.lineTo(36, -17); ctx.fill();
    ctx.fillStyle = '#e2eef6';
    ctx.beginPath(); ctx.moveTo(-36, -17); ctx.lineTo(0, -43); ctx.lineTo(0, -36); ctx.lineTo(-28, -16); ctx.fill();
    ctx.fillStyle = '#4a3328'; ctx.fillRect(18, -48, 8, 14);
    ctx.fillStyle = '#ffffff'; ctx.fillRect(17, -50, 10, 4);
    ctx.fillStyle = '#2f1a10'; ctx.fillRect(-8, 0, 16, 20);
    ctx.shadowColor = '#ffd88b'; ctx.shadowBlur = 22;
    ctx.fillStyle = '#ffd88b'; ctx.fillRect(13, -9, 10, 10); ctx.fillRect(-24, -9, 10, 10);
    ctx.shadowBlur = 0;
    ctx.strokeStyle = '#4a3328'; ctx.lineWidth = 1.5;
    ctx.strokeRect(13, -9, 10, 10); ctx.strokeRect(-24, -9, 10, 10);
    ctx.fillStyle = '#ffd700'; ctx.fillRect(4, 8, 3, 3);
  } else if (o.type === 'cafe') {
    const w = (o.w || 5) * T, h = (o.h || 4) * T;
    ctx.fillStyle = '#6b3f2e'; ctx.fillRect(-w / 2, -h / 2, w, h);
    ctx.fillStyle = '#4f2e22'; ctx.fillRect(-w / 2, h / 2 - 8, w, 8);
    ctx.fillStyle = '#b87a4c';
    ctx.beginPath(); ctx.moveTo(-w / 2 - 10, -h / 2); ctx.lineTo(0, -h / 2 - 30); ctx.lineTo(w / 2 + 10, -h / 2); ctx.fill();
    ctx.fillStyle = '#eef6f8';
    ctx.beginPath(); ctx.moveTo(-w / 2 - 8, -h / 2); ctx.lineTo(0, -h / 2 - 28); ctx.lineTo(w / 2 + 8, -h / 2); ctx.lineTo(w / 2, -h / 2 + 4); ctx.lineTo(0, -h / 2 - 22); ctx.lineTo(-w / 2, -h / 2 + 4); ctx.fill();
    ctx.shadowColor = '#ffd88b'; ctx.shadowBlur = 24;
    ctx.fillStyle = '#ffe0a0';
    ctx.fillRect(-w / 2 + 14, -h / 2 + 20, 26, 22);
    ctx.fillRect(w / 2 - 40, -h / 2 + 20, 26, 22);
    ctx.shadowBlur = 0;
    ctx.strokeStyle = '#3d2216'; ctx.lineWidth = 2;
    ctx.strokeRect(-w / 2 + 14, -h / 2 + 20, 26, 22);
    ctx.strokeRect(w / 2 - 40, -h / 2 + 20, 26, 22);
    ctx.fillStyle = '#3d2216'; ctx.fillRect(-12, h / 2 - 34, 24, 34);
    ctx.fillStyle = '#ffd700'; ctx.fillRect(8, h / 2 - 18, 3, 3);
    ctx.fillStyle = '#fffaf0'; ctx.fillRect(-36, -h / 2 - 22, 72, 16);
    ctx.strokeStyle = '#b87a4c'; ctx.lineWidth = 1.5; ctx.strokeRect(-36, -h / 2 - 22, 72, 16);
    ctx.fillStyle = '#6b3f2e';
    ctx.font = "bold 11px 'Pixelify Sans', sans-serif";
    ctx.textAlign = 'center';
    ctx.fillText('☕ КАКАО', 0, -h / 2 - 10);
    ctx.fillStyle = '#ffffff88';
    for (let i = 0; i < 3; i++) {
      const t = (performance.now() / 1000 + i * 0.4) % 2;
      ctx.globalAlpha = 0.5 - t * 0.25;
      ctx.beginPath();
      ctx.arc(w / 2 - 12 + Math.sin(t * 3) * 4, -h / 2 - 36 - t * 18, 4 + t * 3, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  } else if (o.type === 'stall') {
    const c = o.color || '#e63946';
    ctx.fillStyle = '#5a3d28'; ctx.fillRect(-22, 4, 44, 16);
    ctx.fillStyle = '#7a5538'; ctx.fillRect(-22, 4, 44, 4);
    for (let i = 0; i < 6; i++) {
      ctx.fillStyle = i % 2 ? '#f4f0e6' : c;
      ctx.beginPath();
      ctx.moveTo(-24 + i * 8, -16);
      ctx.lineTo(-24 + (i + 1) * 8, -16);
      ctx.lineTo(-24 + (i + 1) * 8, -2);
      ctx.lineTo(-24 + i * 8, -2);
      ctx.fill();
    }
    ctx.fillStyle = '#ffd700';
    ctx.beginPath(); ctx.moveTo(0, -24); ctx.lineTo(8, -20); ctx.lineTo(0, -16); ctx.fill();
    ctx.fillStyle = '#ffd88b'; ctx.fillRect(-16, 8, 6, 6);
    ctx.fillStyle = '#e63946'; ctx.fillRect(-6, 8, 6, 6);
    ctx.fillStyle = '#98f5e1'; ctx.fillRect(6, 8, 6, 6);
    ctx.fillStyle = '#ffd700'; ctx.fillRect(14, 8, 4, 6);
    ctx.shadowColor = '#ffd88b'; ctx.shadowBlur = 12;
    ctx.fillStyle = '#ffd88b66'; ctx.fillRect(-20, 6, 40, 8);
    ctx.shadowBlur = 0;
  } else if (o.type === 'bench') {
    ctx.fillStyle = '#6e4630'; ctx.fillRect(-16, -4, 32, 6);
    ctx.fillRect(-16, -12, 32, 5);
    ctx.fillStyle = '#4a2f20'; ctx.fillRect(-14, 2, 3, 8); ctx.fillRect(11, 2, 3, 8);
    ctx.fillStyle = '#dbe8f0'; ctx.fillRect(-16, -14, 32, 3);
  } else if (o.type === 'bigTree') {
    const lit = state.finaleStarted || state.warm >= CONFIG.WARM_GOAL;
    ctx.fillStyle = '#4a3322'; ctx.fillRect(-6, 14, 12, 20);
    for (let i = 0; i < 4; i++) {
      ctx.fillStyle = ['#0d4a3a', '#125a47', '#166a52', '#0d4a3a'][i];
      ctx.beginPath();
      ctx.moveTo(0, -56 + i * 19);
      ctx.lineTo(-30, 14 + i * 10);
      ctx.lineTo(30, 14 + i * 10);
      ctx.fill();
    }
    ctx.fillStyle = '#dbe8f0';
    for (let i = 0; i < 4; i++) {
      ctx.beginPath();
      ctx.moveTo(0, -56 + i * 19);
      ctx.lineTo(-12, -40 + i * 19);
      ctx.lineTo(12, -40 + i * 19);
      ctx.fill();
    }
    ctx.fillStyle = lit ? '#ffd700' : '#8a9aa0';
    ctx.fillRect(-5, -58, 10, 10);
    if (lit) {
      ctx.shadowColor = '#ffd700'; ctx.shadowBlur = 26;
      ctx.fillStyle = '#fff4a8'; ctx.fillRect(-3, -56, 6, 6);
      ctx.shadowBlur = 0;
    }
    for (let i = 0; i < 12; i++) {
      ctx.fillStyle = lit ? ['#ffd700', '#e63946', '#a8dadc'][i % 3] : '#5a6a70';
      ctx.fillRect(Math.sin(i * 4) * 20 - 2, -26 + i * 7, 5, 5);
    }
    if (lit) {
      ctx.shadowColor = '#ffd700'; ctx.shadowBlur = 34;
      ctx.fillStyle = '#fff4a855';
      ctx.beginPath(); ctx.arc(0, -10, 64, 0, Math.PI * 2); ctx.fill();
      ctx.shadowBlur = 0;
    }
    ctx.fillStyle = '#dbe8f0'; ctx.fillRect(-28, 12, 56, 4);
  } else if (o.type === 'snowmanDecor') {
    ctx.fillStyle = '#f2f8fc';
    ctx.beginPath(); ctx.arc(0, 6, 12, 0, Math.PI * 2); ctx.arc(0, -9, 9, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#c9d8e2';
    ctx.beginPath(); ctx.arc(0, 6, 12, 0.2, 1.2); ctx.fill();
    ctx.fillStyle = '#1b2836'; ctx.fillRect(-4, -12, 2, 2); ctx.fillRect(3, -12, 2, 2);
    ctx.fillStyle = '#e88b42'; ctx.fillRect(0, -8, 5, 2);
    ctx.fillStyle = '#e63946'; ctx.fillRect(-7, -21, 14, 4); ctx.fillRect(-5, -28, 10, 8);
  } else if (o.type === 'snowmanBuild') {
    const stage = state.done.has('snowman') ? 3
      : (state.done.has('snowman1') ? 2
      : (state.done.has('snowman0') ? 1 : 0));

    ctx.fillStyle = '#7d93a8';
    ctx.beginPath(); ctx.ellipse(0, 14, 24, 9, 0, 0, Math.PI * 2); ctx.fill();

    if (stage < 3) {
      ctx.strokeStyle = '#c9ecf5';
      ctx.lineWidth = 2;
      ctx.setLineDash([5, 4]);
      ctx.beginPath(); ctx.arc(0, 6, 14, 0, Math.PI * 2); ctx.stroke();
      ctx.beginPath(); ctx.arc(0, -12, 11, 0, Math.PI * 2); ctx.stroke();
      ctx.beginPath(); ctx.arc(0, -28, 8, 0, Math.PI * 2); ctx.stroke();
      ctx.setLineDash([]);
    }
    ctx.fillStyle = '#f2f8fc';
    if (stage >= 1) { ctx.beginPath(); ctx.arc(0, 6, 14, 0, Math.PI * 2); ctx.fill(); }
    if (stage >= 2) { ctx.beginPath(); ctx.arc(0, -12, 11, 0, Math.PI * 2); ctx.fill(); }
    if (stage >= 3) {
      ctx.beginPath(); ctx.arc(0, -28, 8, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#1b2836';
      ctx.fillRect(-4, -31, 2, 2); ctx.fillRect(2, -31, 2, 2);
      ctx.fillStyle = '#e88b42'; ctx.fillRect(0, -27, 5, 2);
      ctx.fillStyle = '#e63946'; ctx.fillRect(-8, -40, 16, 4); ctx.fillRect(-6, -47, 12, 8);
      ctx.fillStyle = '#ffd700'; ctx.fillRect(-2, -6, 4, 4); ctx.fillRect(-2, -18, 4, 4);
    }
    if (stage < 3) {
      const t = performance.now() / 300;
      ctx.fillStyle = '#ffd700';
      ctx.globalAlpha = 0.6 + Math.sin(t) * 0.3;
      ctx.font = '16px sans-serif'; ctx.textAlign = 'center';
      ctx.fillText('✦', 0, -46);
      ctx.globalAlpha = 1;
    }
  } else if (o.type === 'gift') {
    ctx.fillStyle = o.active ? '#e63946' : '#55656e';
    ctx.fillRect(-10, -9, 20, 19);
    ctx.fillStyle = o.active ? '#ffd700' : '#7f8f98';
    ctx.fillRect(-2, -9, 4, 19); ctx.fillRect(-10, -2, 20, 4);
    ctx.fillRect(-6, -14, 12, 5);
    if (o.active) {
      ctx.shadowColor = '#ffd700'; ctx.shadowBlur = 12;
      ctx.fillStyle = '#ffd700'; ctx.beginPath(); ctx.arc(0, -14, 3, 0, Math.PI * 2); ctx.fill();
      ctx.shadowBlur = 0;
    }
  } else if (o.type === 'lostGift') {
    if (o.active) {
      ctx.fillStyle = '#e63946'; ctx.fillRect(-10, -9, 20, 19);
      ctx.fillStyle = '#ffd700'; ctx.fillRect(-2, -9, 4, 19); ctx.fillRect(-10, -2, 20, 4);
      ctx.fillRect(-6, -14, 12, 5);
      ctx.shadowColor = '#ffd700'; ctx.shadowBlur = 22;
      ctx.fillStyle = '#ffd70088'; ctx.beginPath(); ctx.arc(0, 0, 20, 0, Math.PI * 2); ctx.fill();
      ctx.shadowBlur = 0;
    }
  } else if (o.type === 'note') {
    if (o.active) {
      ctx.fillStyle = '#fffaf0'; ctx.fillRect(-8, -10, 16, 20);
      ctx.strokeStyle = '#d0b070'; ctx.strokeRect(-8, -10, 16, 20);
      ctx.fillStyle = '#d0b070';
      for (let i = -6; i < 8; i += 4) ctx.fillRect(-5, i, 10, 1);
      ctx.shadowColor = '#fff4a8'; ctx.shadowBlur = 12;
      ctx.fillStyle = '#fff4a822'; ctx.beginPath(); ctx.arc(0, 0, 14, 0, Math.PI * 2); ctx.fill();
      ctx.shadowBlur = 0;
    }
  } else if (o.type === 'star') {
    if (o.active) {
      ctx.fillStyle = '#ffd700';
      ctx.font = '20px sans-serif'; ctx.textAlign = 'center';
      ctx.fillText('✦', 0, 6);
      ctx.shadowColor = '#ffd700'; ctx.shadowBlur = 16;
      ctx.fillStyle = '#fff4a866'; ctx.beginPath(); ctx.arc(0, 0, 14, 0, Math.PI * 2); ctx.fill();
      ctx.shadowBlur = 0;
    }
  } else if (o.type === 'well') {
    ctx.fillStyle = '#6e5540'; ctx.fillRect(-12, -6, 24, 16);
    ctx.fillStyle = '#4a3324'; ctx.fillRect(-14, -8, 28, 4);
    ctx.fillStyle = '#7fb8c9'; ctx.fillRect(-8, -4, 16, 6);
    ctx.fillStyle = '#4a3324'; ctx.fillRect(-10, -22, 3, 14); ctx.fillRect(7, -22, 3, 14);
    ctx.fillStyle = '#633d2e'; ctx.fillRect(-14, -26, 28, 4);
    ctx.fillStyle = '#dbe8f0'; ctx.fillRect(-14, -30, 28, 4);
  } else if (o.type === 'post') {
    ctx.fillStyle = '#4a3324'; ctx.fillRect(-2, -10, 4, 20);
    ctx.fillStyle = '#e63946'; ctx.fillRect(-10, -22, 20, 14);
    ctx.fillStyle = '#fffaf0'; ctx.fillRect(-6, -18, 12, 6);
    ctx.fillStyle = '#ffffff'; ctx.fillRect(-10, -24, 20, 3);
  } else if (o.type === 'skateSign') {
    ctx.fillStyle = '#4a3324'; ctx.fillRect(-2, -8, 4, 18);
    ctx.fillStyle = '#fffaf0'; ctx.fillRect(-16, -24, 32, 16);
    ctx.strokeStyle = '#3a6a8a'; ctx.lineWidth = 1; ctx.strokeRect(-16, -24, 32, 16);
    ctx.fillStyle = '#3a6a8a'; ctx.font = "bold 9px 'Pixelify Sans', sans-serif";
    ctx.textAlign = 'center'; ctx.fillText('⛸ КАТОК', 0, -13);
  } else if (o.type === 'bridgeSign') {
    ctx.fillStyle = '#4a3324'; ctx.fillRect(-2, -8, 4, 18);
    ctx.fillStyle = '#fffaf0'; ctx.fillRect(-16, -24, 32, 16);
    ctx.strokeStyle = '#3a6a8a'; ctx.lineWidth = 1; ctx.strokeRect(-16, -24, 32, 16);
    ctx.fillStyle = '#3a6a8a'; ctx.font = "bold 9px 'Pixelify Sans', sans-serif";
    ctx.textAlign = 'center'; ctx.fillText('МОСТИК', 0, -13);
  } else if (o.type === 'sled') {
    ctx.fillStyle = '#00000022';
    ctx.beginPath(); ctx.ellipse(0, 22, 60, 12, 0, 0, Math.PI * 2); ctx.fill();

    ctx.fillStyle = '#c7d8e4';
    ctx.beginPath();
    ctx.moveTo(-58, 20);
    ctx.quadraticCurveTo(-40, -22, 0, -26);
    ctx.quadraticCurveTo(40, -22, 58, 20);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#eef6f8';
    ctx.beginPath();
    ctx.moveTo(-52, 16);
    ctx.quadraticCurveTo(-36, -18, 0, -22);
    ctx.quadraticCurveTo(36, -18, 52, 16);
    ctx.closePath();
    ctx.fill();

    ctx.strokeStyle = '#8fb8c8';
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(0, -22);
    ctx.quadraticCurveTo(28, -12, 46, 16);
    ctx.stroke();
    ctx.strokeStyle = '#c9ecf5';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(0, -22);
    ctx.quadraticCurveTo(28, -12, 46, 16);
    ctx.stroke();

    ctx.fillStyle = '#c0392b';
    ctx.fillRect(-14, -30, 26, 6);
    ctx.fillStyle = '#8e2a20';
    ctx.fillRect(-16, -24, 30, 3);
    ctx.fillStyle = '#5a3d28';
    ctx.fillRect(-14, -24, 3, 10);
    ctx.fillRect(9, -24, 3, 10);
    ctx.fillStyle = '#ffd700';
    ctx.fillRect(-1, -30, 4, 6);

    ctx.strokeStyle = '#5c3522';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(-22, -26); ctx.lineTo(-22, -40); ctx.stroke();
    ctx.fillStyle = '#e63946';
    ctx.beginPath(); ctx.moveTo(-22, -40); ctx.lineTo(-8, -37); ctx.lineTo(-22, -34); ctx.fill();

    ctx.fillStyle = '#fffaf0';
    ctx.fillRect(-18, -58, 36, 12);
    ctx.strokeStyle = '#c0392b'; ctx.lineWidth = 1; ctx.strokeRect(-18, -58, 36, 12);
    ctx.fillStyle = '#c0392b';
    ctx.font = "bold 8px 'Pixelify Sans', sans-serif";
    ctx.textAlign = 'center';
    ctx.fillText('ГОРКА', 0, -49);

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(-30, 0, 2, 2); ctx.fillRect(-40, 8, 2, 2);
    ctx.fillRect(20, 4, 2, 2); ctx.fillRect(36, 10, 2, 2);
  }

  ctx.restore();
}

function drawCafeObject(o) {
  const x = o.x, y = o.y;
  ctx.save();
  ctx.translate(x, y);

  if (o.type === 'table') {
    ctx.fillStyle = '#7a3e2a';
    ctx.beginPath(); ctx.ellipse(0, 10, 36, 15, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#9a5038';
    ctx.beginPath(); ctx.ellipse(0, 10, 30, 11, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#b86a4a';
    ctx.beginPath(); ctx.ellipse(0, 10, 24, 8, 0, 0, Math.PI * 2); ctx.fill();

    ctx.fillStyle = '#00000030';
    ctx.beginPath(); ctx.ellipse(0, 2, 20, 7, 0, 0, Math.PI * 2); ctx.fill();

    ctx.fillStyle = '#4f2e1e'; ctx.fillRect(-3, -2, 6, 16);
    ctx.fillStyle = '#3a1f14'; ctx.fillRect(-6, 12, 12, 3);

    ctx.fillStyle = '#6b3f2a';
    ctx.beginPath(); ctx.ellipse(0, -4, 19, 9, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#b87a4a';
    ctx.beginPath(); ctx.ellipse(0, -6, 17, 7, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#d09060';
    ctx.beginPath(); ctx.ellipse(-3, -8, 10, 3, 0, 0, Math.PI * 2); ctx.fill();

    ctx.fillStyle = '#fffaf0';
    ctx.beginPath(); ctx.ellipse(0, -7, 9, 4, 0, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#e8d8b8'; ctx.lineWidth = 1; ctx.stroke();

    ctx.fillStyle = '#fffaf0';
    ctx.fillRect(-9, -14, 6, 7); ctx.fillRect(3, -14, 6, 7);
    ctx.fillStyle = '#6b3f2e';
    ctx.fillRect(-9, -14, 6, 2); ctx.fillRect(3, -14, 6, 2);
    ctx.fillStyle = '#d9a066';
    ctx.fillRect(-8, -13, 4, 2); ctx.fillRect(4, -13, 4, 2);
    ctx.fillStyle = '#ffffff88';
    ctx.fillRect(-7, -19, 2, 4); ctx.fillRect(5, -19, 2, 4);

    ctx.shadowColor = '#ffd88b'; ctx.shadowBlur = 16;
    ctx.fillStyle = '#ffd88b';
    ctx.beginPath(); ctx.arc(0, -16, 3, 0, Math.PI * 2); ctx.fill();
    ctx.shadowBlur = 0;

    ctx.fillStyle = '#5c3522';
    ctx.fillRect(-28, 2, 10, 16); ctx.fillRect(18, 2, 10, 16);
    ctx.fillStyle = '#7a4a30';
    ctx.fillRect(-28, 2, 10, 5); ctx.fillRect(18, 2, 10, 5);
    ctx.fillStyle = '#9a6040';
    ctx.fillRect(-26, 0, 6, 3); ctx.fillRect(20, 0, 6, 3);

  } else if (o.type === 'counter') {
    const w = (o.w || 7) * CAFE.T;
    ctx.fillStyle = '#4f2e1e'; ctx.fillRect(-w / 2, -14, w, 28);
    ctx.fillStyle = '#7a4a30'; ctx.fillRect(-w / 2, -18, w, 10);
    ctx.fillStyle = '#a86b45'; ctx.fillRect(-w / 2, -20, w, 4);
    ctx.strokeStyle = '#3a1f14'; ctx.lineWidth = 1;
    for (let i = -w / 2 + 20; i < w / 2; i += 22) {
      ctx.beginPath(); ctx.moveTo(i, -12); ctx.lineTo(i, 12); ctx.stroke();
    }
    for (let i = 0; i < 5; i++) {
      const cx = -w / 2 + 22 + i * 40;
      ctx.fillStyle = '#fffaf0'; ctx.fillRect(cx, -28, 9, 9);
      ctx.fillStyle = '#6b3f2e'; ctx.fillRect(cx, -28, 9, 2);
      ctx.fillStyle = '#d9a066'; ctx.fillRect(cx + 2, -26, 5, 3);
      ctx.fillStyle = '#ffffff88'; ctx.fillRect(cx + 3, -34, 2, 5);
      ctx.fillStyle = '#ffd88b'; ctx.fillRect(cx + 15, -26, 8, 6);
    }
    ctx.fillStyle = '#fffaf0';
    ctx.fillRect(-w / 2 + 20, -54, w - 40, 18);
    ctx.strokeStyle = '#b87a4c'; ctx.lineWidth = 2;
    ctx.strokeRect(-w / 2 + 20, -54, w - 40, 18);
    ctx.fillStyle = '#6b3f2e';
    ctx.font = "bold 11px 'Pixelify Sans', sans-serif";
    ctx.textAlign = 'center';
    ctx.fillText('☕ КАКАО И СЛАДОСТИ', 0, -41);

  } else if (o.type === 'cafeExit') {
    ctx.fillStyle = '#2f1a10'; ctx.fillRect(-22, -26, 44, 52);
    ctx.fillStyle = '#5c3522'; ctx.fillRect(-18, -22, 36, 44);
    ctx.fillStyle = '#7a4a30'; ctx.fillRect(-14, -18, 28, 16);
    ctx.strokeStyle = '#3a1f14'; ctx.lineWidth = 1.5;
    ctx.strokeRect(-14, -18, 28, 16);
    ctx.fillStyle = '#ffd700';
    ctx.beginPath(); ctx.arc(10, 6, 3, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#fffaf0';
    ctx.font = "bold 9px 'Pixelify Sans', sans-serif";
    ctx.textAlign = 'center';
    ctx.fillText('ВЫХОД', 0, -30);

  } else if (o.type === 'fireplace') {
    ctx.fillStyle = '#3a1f14'; ctx.fillRect(-28, -28, 56, 48);
    ctx.fillStyle = '#5c3522'; ctx.fillRect(-24, -24, 48, 40);
    ctx.strokeStyle = '#2f1a10'; ctx.lineWidth = 1;
    for (let i = -20; i < 20; i += 10) {
      ctx.beginPath(); ctx.moveTo(-24, i); ctx.lineTo(24, i); ctx.stroke();
    }
    ctx.fillStyle = '#1a0d08'; ctx.fillRect(-16, -10, 32, 26);
    ctx.shadowColor = '#ff8c42'; ctx.shadowBlur = 26;
    ctx.fillStyle = '#ff8c42';
    ctx.beginPath();
    ctx.moveTo(-8, 14); ctx.quadraticCurveTo(-10, -2, 0, -10);
    ctx.quadraticCurveTo(10, -2, 8, 14);
    ctx.fill();
    ctx.fillStyle = '#ffd700';
    ctx.beginPath();
    ctx.moveTo(-4, 14); ctx.quadraticCurveTo(-5, 2, 0, -4);
    ctx.quadraticCurveTo(5, 2, 4, 14);
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.fillStyle = '#dbe8f0'; ctx.fillRect(-30, -32, 60, 6);
    ctx.fillStyle = '#e63946'; ctx.fillRect(-22, 16, 8, 8);
    ctx.fillStyle = '#ffd700'; ctx.fillRect(-18, 16, 2, 8);
    ctx.fillStyle = '#98f5e1'; ctx.fillRect(12, 16, 8, 8);
    ctx.fillStyle = '#e63946'; ctx.fillRect(16, 16, 2, 8);

  } else if (o.type === 'plant') {
    ctx.fillStyle = '#8a4a2a'; ctx.fillRect(-8, 6, 16, 12);
    ctx.fillStyle = '#6b3a20'; ctx.fillRect(-10, 4, 20, 4);
    ctx.fillStyle = '#2e6a4a';
    for (let i = 0; i < 5; i++) {
      const a = -Math.PI / 2 + (i - 2) * 0.4;
      ctx.beginPath();
      ctx.ellipse(Math.cos(a) * 10, -4 + Math.sin(a) * 8, 5, 10, a, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  ctx.restore();
}

// ============================================================
// ПЕРСОНАЖИ
// ============================================================
function drawCharacter(c, isGirl = false) {
  const bob = c.moving && !state.skating ? Math.sin(c.frame * 12) * 1.6 : Math.sin(performance.now() / 400) * 0.6;
  const jumpY = c.jump ? -Math.sin(c.jump * Math.PI) * 15 : 0;
  const x = c.x, y = c.y + jumpY + bob;

  ctx.save();
  ctx.translate(Math.round(x), Math.round(y));

  const step = c.moving && !state.skating ? Math.sin(c.frame * 12) * 3 : 0;
  const scale = isGirl ? 0.92 : 1;

  ctx.scale(scale, scale);

  const seated = state.seated && state.scene === 'cafe';

  ctx.fillStyle = '#2a3b4a55';
  ctx.beginPath();
  ctx.ellipse(0, 12, 11, 4, 0, 0, Math.PI * 2);
  ctx.fill();

  if (!seated) {
    ctx.fillStyle = isGirl ? '#3a222e' : '#161f2b';
    ctx.fillRect(-7, 6 + step, 6, 6);
    ctx.fillRect(1, 6 - step, 6, 6);
    ctx.fillStyle = isGirl ? '#5a3040' : '#2a3a50';
    ctx.fillRect(-7, 6 + step, 6, 2);
    ctx.fillRect(1, 6 - step, 6, 2);

    ctx.fillStyle = isGirl ? '#4a3040' : '#1f2a3a';
    ctx.fillRect(-6, 0 + step, 5, 7);
    ctx.fillRect(1, 0 - step, 5, 7);
  } else {
    ctx.fillStyle = isGirl ? '#4a3040' : '#1f2a3a';
    ctx.fillRect(-7, 2, 14, 5);
  }

  if (isGirl) {
    ctx.fillStyle = '#d94f70';
    ctx.fillRect(-9, -10, 18, 15);
    ctx.fillStyle = '#ff8fa8';
    ctx.fillRect(-8, -9, 16, 4);
    ctx.fillStyle = '#f5c5d0';
    ctx.fillRect(-9, 3, 18, 4);
    ctx.fillStyle = '#fff0d9';
    ctx.fillRect(-1, -6, 2, 2);
    ctx.fillRect(-1, -1, 2, 2);
  } else {
    ctx.fillStyle = '#203d66';
    ctx.fillRect(-9, -10, 18, 18);
    ctx.fillStyle = '#41678b';
    ctx.fillRect(-8, -9, 16, 5);
    ctx.fillStyle = '#a8dadc';
    ctx.fillRect(-1, -9, 2, 17);
    ctx.fillStyle = '#2c507a';
    ctx.fillRect(-7, -1, 5, 4);
    ctx.fillRect(2, -1, 5, 4);
  }

  ctx.fillStyle = isGirl ? '#d94f70' : '#203d66';
  if (seated) {
    ctx.fillRect(-13, -6, 5, 6);
    ctx.fillRect(8, -6, 5, 6);
  } else if (hugTimer > 0 || kissTimer > 0) {
    const reach = isGirl ? -1 : 1;
    ctx.fillRect(-13 + reach * 4, -8, 4, 9);
    ctx.fillRect(9 + reach * 4, -8, 4, 9);
  } else {
    ctx.fillRect(-13, -8, 4, 11 + step);
    ctx.fillRect(9, -8, 4, 11 - step);
  }
  ctx.fillStyle = isGirl ? '#fff0d9' : '#a8dadc';
  if (seated) {
    ctx.fillRect(-13, 0, 5, 4);
    ctx.fillRect(8, 0, 5, 4);
  } else if (hugTimer > 0 || kissTimer > 0) {
    const reach = isGirl ? -1 : 1;
    ctx.fillRect(-13 + reach * 4, 1, 4, 4);
    ctx.fillRect(9 + reach * 4, 1, 4, 4);
  } else {
    ctx.fillRect(-13, 3 + step, 4, 4);
    ctx.fillRect(9, 3 - step, 4, 4);
  }

  ctx.fillStyle = isGirl ? '#f4c9ad' : '#f2c8a5';
  ctx.fillRect(-10, -27, 20, 18);
  ctx.fillStyle = '#e0b090';
  ctx.fillRect(-10, -11, 20, 2);

  if (isGirl) {
    ctx.fillStyle = '#6b3f2e';
    ctx.fillRect(-11, -29, 22, 8);
    ctx.fillRect(-12, -24, 4, 13);
    ctx.fillRect(8, -24, 4, 13);
    ctx.fillRect(-6, -21, 5, 3);
    ctx.fillStyle = '#7a4a36';
    ctx.fillRect(-8, -26, 16, 3);
    ctx.fillStyle = '#fff4ed';
    ctx.fillRect(-11, -34, 22, 6);
    ctx.fillRect(-4, -40, 8, 7);
    ctx.fillStyle = '#ffd9e2';
    ctx.fillRect(-2, -38, 4, 3);
  } else {
    ctx.fillStyle = '#c9a66c';
    ctx.fillRect(-11, -30, 22, 7);
    ctx.fillRect(-11, -26, 4, 6);
    ctx.fillRect(-6, -31, 6, 4);
    ctx.fillRect(4, -29, 7, 4);
    ctx.fillStyle = '#d8b87e';
    ctx.fillRect(-8, -27, 16, 2);
  }

  if (c.dir === 'down' || seated || hugTimer > 0 || kissTimer > 0) {
    ctx.fillStyle = isGirl ? '#6a4028' : '#4fc3ff';
    if (kissTimer > 0) {
      ctx.fillRect(-6, -21, 4, 1);
      ctx.fillRect(3, -21, 4, 1);
    } else {
      ctx.fillRect(-6, -22, 3, 4);
      ctx.fillRect(3, -22, 3, 4);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(-5, -21, 1, 1);
      ctx.fillRect(4, -21, 1, 1);
    }
    ctx.fillStyle = '#6d4140';
    ctx.fillRect(-1, -14, 3, 1);
    ctx.fillStyle = '#f29b9b';
    ctx.fillRect(-9, -16, 3, 2);
    ctx.fillRect(7, -16, 3, 2);
  } else if (c.dir === 'up') {
    ctx.fillStyle = isGirl ? '#6b3f2e' : '#c9a66c';
    ctx.fillRect(-10, -27, 20, 9);
    if (isGirl) {
      ctx.fillStyle = '#fff4ed';
      ctx.fillRect(-11, -34, 22, 6);
    }
  } else {
    const flip = c.dir === 'left' ? -1 : 1;
    ctx.scale(flip, 1);
    ctx.fillStyle = isGirl ? '#6a4028' : '#4fc3ff';
    ctx.fillRect(4, -22, 3, 4);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(5, -21, 1, 1);
    ctx.fillStyle = '#f29b9b';
    ctx.fillRect(7, -16, 3, 2);
    ctx.fillStyle = isGirl ? '#6b3f2e' : '#c9a66c';
    ctx.fillRect(-10, -29, 20, 5);
    if (isGirl) {
      ctx.fillStyle = '#fff4ed';
      ctx.fillRect(-11, -34, 22, 6);
    }
  }

  ctx.fillStyle = isGirl ? '#fff0d9' : '#a8dadc';
  ctx.fillRect(-6, -11, 12, 4);
  ctx.fillRect(3, -8, 4, 10);
  ctx.fillStyle = isGirl ? '#ffb6c8' : '#41678b';
  ctx.fillRect(-6, -10, 12, 1);

  if (kissTimer > 0) {
    ctx.fillStyle = '#ff8fa8aa';
    ctx.beginPath(); ctx.arc(-7, -15, 4.5, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(7, -15, 4.5, 0, Math.PI * 2); ctx.fill();
  } else if (hugTimer > 0) {
    ctx.fillStyle = '#ff8fa866';
    ctx.beginPath(); ctx.arc(-7, -15, 3.5, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(7, -15, 3.5, 0, Math.PI * 2); ctx.fill();
  }

  ctx.restore();
}

// ============================================================
// КАМЕРА
// ============================================================
function getWorldSize() {
  if (state.scene === 'cafe') {
    return { w: CAFE.w * CAFE.T, h: CAFE.h * CAFE.T };
  }
  return { w: WORLD.w * T, h: WORLD.h * T };
}

function cameraFocusPoint() {
  if (hugTimer > 0 || kissTimer > 0) {
    return { x: (player.x + girl.x) / 2, y: (player.y + girl.y) / 2 - 12 };
  }
  if (state.scene === 'cafe') {
    return { x: player.x, y: player.y - 8 };
  }
  return { x: player.x, y: player.y - 6 };
}

function clampCameraCenter(cx, cy, currentZoom) {
  const size = getWorldSize();
  const visW = viewW / currentZoom;
  const visH = viewH / currentZoom;

  if (size.w <= visW) {
    cx = size.w / 2;
  } else {
    const minX = visW / 2;
    const maxX = size.w - visW / 2;
    cx = Math.max(minX, Math.min(maxX, cx));
  }

  if (size.h <= visH) {
    cy = size.h / 2;
  } else {
    const minY = visH / 2;
    const maxY = size.h - visH / 2;
    cy = Math.max(minY, Math.min(maxY, cy));
  }

  return { x: cx, y: cy };
}

function updateCamera(dt) {
  let wantZoom = CONFIG.BASE_ZOOM;
  if (kissTimer > 0) wantZoom = CONFIG.ZOOM_KISS;
  else if (hugTimer > 0) wantZoom = CONFIG.ZOOM_HUG;
  if (state.scene === 'cafe' && kissTimer <= 0 && hugTimer <= 0) {
    wantZoom = Math.max(CONFIG.BASE_ZOOM, Math.min(1.5, viewW / (CAFE.w * CAFE.T) * 1.15));
  }

  zoom += (wantZoom - zoom) * Math.min(1, dt * 6);

  const focus = cameraFocusPoint();
  const clamped = clampCameraCenter(focus.x, focus.y, zoom);

  camCenterX += (clamped.x - camCenterX) * Math.min(1, dt * 6);
  camCenterY += (clamped.y - camCenterY) * Math.min(1, dt * 6);

  if (flashAlpha > 0) flashAlpha = Math.max(0, flashAlpha - dt * 2.2);
}

// ============================================================
// РЕНДЕР
// ============================================================
function renderOutside() {
  const visW = viewW / zoom;
  const visH = viewH / zoom;
  const left = camCenterX - visW / 2;
  const top = camCenterY - visH / 2;

  const startX = Math.max(0, Math.floor(left / T) - 1);
  const startY = Math.max(0, Math.floor(top / T) - 1);
  const endX = Math.min(WORLD.w, Math.ceil((left + visW) / T) + 1);
  const endY = Math.min(WORLD.h, Math.ceil((top + visH) / T) + 1);

  for (let y = startY; y < endY; y++) {
    for (let x = startX; x < endX; x++) {
      tileDraw(x, y, map[y][x]);
    }
  }

  skateMarks.forEach(m => {
    ctx.globalAlpha = m.life;
    ctx.strokeStyle = '#ffffffaa';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(m.x1, m.y1);
    ctx.lineTo(m.x2, m.y2);
    ctx.stroke();
  });
  ctx.globalAlpha = 1;

  objects.filter(o => o.active).sort((a, b) => a.y - b.y).forEach(drawObject);

  if (state.sledding) {
    ctx.strokeStyle = '#ffffff88';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(state.sledStart.x + 30, state.sledStart.y);
    ctx.lineTo(player.x, player.y);
    ctx.stroke();
  }

  if (hugTimer > 0 || kissTimer > 0) {
    const savedG = { x: girl.x, y: girl.y };
    const dir = player.dir === 'left' ? -1 : 1;
    girl.x = player.x + dir * (kissTimer > 0 ? 11 : 14);
    girl.y = player.y + (kissTimer > 0 ? 0 : 2);
    drawCharacter(girl, true);
    drawCharacter(player, false);
    girl.x = savedG.x; girl.y = savedG.y;
  } else {
    drawCharacter(girl, true);
    drawCharacter(player, false);
  }

  if (state.sledding) {
    ctx.save();
    ctx.translate(player.x, player.y + 10);
    ctx.fillStyle = '#c0392b';
    ctx.fillRect(-16, -4, 32, 7);
    ctx.fillStyle = '#8e2a20';
    ctx.fillRect(-18, 2, 36, 3);
    ctx.restore();
  }

  snowballs.forEach(b => {
    ctx.fillStyle = '#ffffff';
    ctx.beginPath(); ctx.arc(b.x, b.y, 5, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#cfe6f0';
    ctx.beginPath(); ctx.arc(b.x + 1, b.y + 1, 3, 0, Math.PI * 2); ctx.fill();
  });
}

function renderCafe() {
  for (let y = 0; y < CAFE.h; y++) {
    for (let x = 0; x < CAFE.w; x++) {
      cafeTileDraw(x, y);
    }
  }

  for (let x = 4; x <= CAFE.w - 5; x += 5) {
    const px = x * CAFE.T, py = 0;
    ctx.fillStyle = '#1a3554';
    ctx.fillRect(px + 4, py + 4, CAFE.T - 8, CAFE.T - 8);
    ctx.fillStyle = '#5d8aa8';
    ctx.fillRect(px + 8, py + 12, CAFE.T - 16, 10);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(px + 10, py + 8, 3, 3);
    ctx.fillRect(px + 18, py + 16, 2, 2);
    ctx.strokeStyle = '#5c3522';
    ctx.lineWidth = 2;
    ctx.strokeRect(px + 4, py + 4, CAFE.T - 8, CAFE.T - 8);
    ctx.beginPath();
    ctx.moveTo(px + CAFE.T / 2, py + 4);
    ctx.lineTo(px + CAFE.T / 2, py + CAFE.T - 4);
    ctx.stroke();
    ctx.fillStyle = '#e8b88a';
    ctx.fillRect(px + 4, py + 4, 5, CAFE.T - 8);
    ctx.fillRect(px + CAFE.T - 9, py + 4, 5, CAFE.T - 8);
  }

  ctx.strokeStyle = '#2f1a10';
  ctx.lineWidth = 2;
  ctx.beginPath();
  for (let x = 0; x <= CAFE.w * CAFE.T; x += 8) {
    const y = 24 + Math.sin(x / 32) * 7;
    if (x === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  }
  ctx.stroke();
  for (let x = 16; x < CAFE.w * CAFE.T; x += 32) {
    const y = 28 + Math.sin(x / 32) * 7;
    const col = ['#ffd700', '#e63946', '#98f5e1', '#ffb6c8'][(x / 32 | 0) % 4];
    ctx.shadowColor = col; ctx.shadowBlur = 14;
    ctx.fillStyle = col;
    ctx.beginPath(); ctx.arc(x, y, 4, 0, Math.PI * 2); ctx.fill();
    ctx.shadowBlur = 0;
  }

  cafeObjects.forEach(drawCafeObject);

  if (state.seated) {
    const spot = state.seatedSpot;
    const offset = 22;
    const savedP = { x: player.x, y: player.y };
    const savedG = { x: girl.x, y: girl.y };
    player.x = spot.x - offset;
    player.y = spot.y - 6;
    girl.x = spot.x + offset;
    girl.y = spot.y - 6;
    drawCharacter(girl, true);
    drawCharacter(player, false);
    player.x = savedP.x; player.y = savedP.y;
    girl.x = savedG.x; girl.y = savedG.y;
  } else if (hugTimer > 0 || kissTimer > 0) {
    const savedG = { x: girl.x, y: girl.y };
    const dir = player.dir === 'left' ? -1 : 1;
    girl.x = player.x + dir * (kissTimer > 0 ? 11 : 14);
    girl.y = player.y;
    drawCharacter(girl, true);
    drawCharacter(player, false);
    girl.x = savedG.x; girl.y = savedG.y;
  } else {
    drawCharacter(girl, true);
    drawCharacter(player, false);
  }
}

function render() {
  ctx.clearRect(0, 0, viewW, viewH);

  ctx.save();
  ctx.translate(viewW / 2, viewH / 2);
  ctx.scale(zoom, zoom);
  ctx.translate(-camCenterX, -camCenterY);

  if (state.scene === 'cafe') renderCafe();
  else renderOutside();

  particles.forEach(p => {
    ctx.globalAlpha = Math.max(0, p.life);
    ctx.fillStyle = p.color;
    ctx.font = '16px sans-serif';
    ctx.fillText(p.heart ? '♥' : '✦', p.x, p.y);
  });
  ctx.globalAlpha = 1;

  floatingTexts.forEach(ft => {
    ctx.save();
    ctx.globalAlpha = Math.min(1, ft.life);
    const text = ft.text;
    ctx.font = "bold 11px 'Comfortaa', sans-serif";
    const w = ctx.measureText(text).width + 16;
    const h = 24;
    const bx = ft.x - w / 2;
    const by = ft.y - h;
    ctx.fillStyle = ft.who === 'girl' ? '#fff0f5' : '#eef8ff';
    ctx.beginPath(); ctx.roundRect(bx, by, w, h, 8); ctx.fill();
    ctx.strokeStyle = ft.who === 'girl' ? '#e78aa2' : '#6ba8d6';
    ctx.lineWidth = 1.5; ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(ft.x - 4, by + h);
    ctx.lineTo(ft.x, by + h + 6);
    ctx.lineTo(ft.x + 4, by + h);
    ctx.fillStyle = ft.who === 'girl' ? '#fff0f5' : '#eef8ff';
    ctx.fill();
    ctx.fillStyle = '#2a2430';
    ctx.textAlign = 'center';
    ctx.fillText(text, ft.x, by + 16);
    ctx.restore();
  });

  if (kissTimer > 0) {
    ctx.save();
    const px = (player.x + girl.x) / 2;
    const py = (player.y + girl.y) / 2;
    for (let i = 0; i < 3; i++) {
      const t = (performance.now() / 400 + i * 0.7) % 2;
      const a = 1 - t / 2;
      ctx.globalAlpha = a;
      ctx.fillStyle = ['#ff8fa8', '#ffd700', '#ffb6c8'][i];
      ctx.font = `${18 + i * 4}px sans-serif`;
      ctx.textAlign = 'center';
      ctx.fillText('♥', px + Math.sin(t * 3 + i) * 10, py - 30 - t * 24);
    }
    ctx.restore();
  }

  ctx.restore();

  const g = ctx.createRadialGradient(viewW / 2, viewH / 2, viewH * 0.35, viewW / 2, viewH / 2, viewH * 0.95);
  g.addColorStop(0, 'rgba(4,10,26,0)');
  g.addColorStop(1, state.scene === 'outside' ? 'rgba(4,10,26,0.55)' : 'rgba(30,12,4,0.5)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, viewW, viewH);

  if (flashAlpha > 0) {
    ctx.fillStyle = `rgba(255, 200, 220, ${flashAlpha * 0.55})`;
    ctx.fillRect(0, 0, viewW, viewH);
  }
}

// ============================================================
// ЛОГИКА
// ============================================================
function nearObject() {
  const list = state.scene === 'cafe' ? cafeObjects : objects;
  let best = null, dist = 52;
  for (const o of list) {
    if (!o.active) continue;
    const d = Math.hypot(o.x - player.x, o.y - player.y);
    if (d < dist) { dist = d; best = o; }
  }
  return best;
}

function getActionText(o) {
  if (!o) return '';
  if (o.type === 'cafe') return 'Зайти в кафе';
  if (o.type === 'cafeDoor') return 'Зайти в кафе';
  if (o.type === 'stall') return 'Посмотреть товары';
  if (o.type === 'snowmanBuild') return 'Слепить снеговика';
  if (o.type === 'gift') return 'Взять подарок';
  if (o.type === 'lostGift') return 'Забрать потерянный подарок';
  if (o.type === 'note') return 'Прочитать записку';
  if (o.type === 'star') return 'Поймать звёздочку';
  if (o.type === 'bench') return 'Присесть отдохнуть';
  if (o.type === 'bigTree') return 'Зажечь большую ёлку';
  if (o.type === 'skateSign') return 'Покататься на катке';
  if (o.type === 'bridgeSign') return 'Постоять на мостике';
  if (o.type === 'sled') return 'Покататься на санках';
  if (o.type === 'table') return state.seated ? 'Встать' : 'Сесть за столик';
  if (o.type === 'counter') return 'Заказать какао';
  if (o.type === 'cafeExit') return 'Выйти на улицу';
  return 'Взаимодействовать';
}

function addWarm(amount) {
  state.warm = Math.min(CONFIG.WARM_GOAL, state.warm + amount);
  updateHUD();
  if (state.warm >= CONFIG.WARM_GOAL && !state.finaleStarted) {
    state.finaleStarted = true;
    toast('Ёлка загорелась! Подойди к ней и зажги ♥');
    beep(880, 0.25);
  }
}

function markDone(key, toastText, warm = 1) {
  if (state.done.has(key)) return;
  state.done.add(key);
  toast(toastText);
  addWarm(warm);
  beep(740, 0.16);
}

function enterCafe() {
  state.scene = 'cafe';
  state.seated = false;
  player.x = 11 * CAFE.T;
  player.y = (CAFE.h - 2) * CAFE.T;
  player.dir = 'up';
  girl.x = player.x - 26;
  girl.y = player.y + 4;
  girl.dir = 'up';
  player.vx = player.vy = girl.vx = girl.vy = 0;

  const wantZoom = Math.max(CONFIG.BASE_ZOOM, Math.min(1.5, viewW / (CAFE.w * CAFE.T) * 1.15));
  zoom = wantZoom;
  const c = clampCameraCenter(player.x, player.y - 8, zoom);
  camCenterX = c.x; camCenterY = c.y;

  toast('Как тут тепло и уютно! Подойди к столику и нажми E ☕');
}

function exitCafe() {
  state.scene = 'outside';
  state.seated = false;
  player.x = 18 * T;
  player.y = 29 * T;
  player.dir = 'down';
  girl.x = player.x - 26;
  girl.y = player.y + 6;
  girl.dir = 'down';
  player.vx = player.vy = girl.vx = girl.vy = 0;

  zoom = CONFIG.BASE_ZOOM;
  const c = clampCameraCenter(player.x, player.y - 6, zoom);
  camCenterX = c.x; camCenterY = c.y;

  toast('Снова на улице! Не замёрзли? ♥');
}

function interact() {
  const now = performance.now();
  if (now - lastAction < 350) return;
  lastAction = now;

  const o = nearObject();
  if (!o) { toast('Здесь тихо и снежно. Идём дальше!'); return; }

  if (o.type === 'cafe' || o.type === 'cafeDoor') enterCafe();
  else if (o.type === 'cafeExit') exitCafe();
  else if (o.type === 'stall') {
    toast('На лавке — ёлочные игрушки и сладости ✨');
    confetti(o.x, o.y - 16, 10);
    beep(700, 0.12);
  } else if (o.type === 'table') {
    if (state.seated) {
      state.seated = false; state.seatedSpot = null;
      toast('Встали из-за столика');
    } else {
      state.seated = true; state.seatedSpot = { x: o.x, y: o.y };
      toast('Устроились за столиком ☕');
      beep(520, 0.15);
      say('girl', 'Как тут уютно!');
      setTimeout(() => say('boy', 'И какао пахнет!'), 1200);
      markDone('cafeTable', 'Посидели за столиком в кафе ☕', 1);
    }
  } else if (o.type === 'counter') {
    markDone('cafe', 'Ммм, горячее какао с маршмеллоу ☕♥', 2);
    hearts(o.x, o.y - 20, 18);
  } else if (o.type === 'snowmanBuild') {
    const stages = ['snowman0', 'snowman1', 'snowman2'];
    const next = stages.find(s => !state.done.has(s));
    if (!next) toast('Снеговик уже готов! ☃');
    else {
      state.done.add(next);
      const names = ['Скатали первый комок!', 'Второй комок готов!', 'Снеговик готов! ☃'];
      toast(names[stages.indexOf(next)]);
      beep(620, 0.12);
      if (stages.indexOf(next) === 2) {
        state.done.add('snowman');
        markDone('snowman', 'Наш снеговичок улыбается! ☃', 2);
        say('girl', 'Какой милый!');
      }
    }
  } else if (o.type === 'gift') {
    o.active = false; state.gifts++;
    toast('Подарок! Какой приятный сюрприз 🎁');
    addWarm(1); confetti(o.x, o.y - 12); beep(780, 0.16);
    say('boy', 'Смотри, что нашёл!');
  } else if (o.type === 'lostGift') {
    o.active = false;
    markDone('lostGift', 'Нашёлся потерянный подарок! 🎁', 2);
    confetti(o.x, o.y - 12, 26);
  } else if (o.type === 'note') {
    o.active = false;
    markDone('note', 'Записка: «Спасибо, что ты есть. Люблю.» ♥', 1);
    hearts(o.x, o.y - 10);
  } else if (o.type === 'star') {
    o.active = false;
    markDone('star', 'Поймали звёздочку с ёлки! ✦', 1);
    confetti(o.x, o.y - 10, 14);
  } else if (o.type === 'bench') {
    toast('Уютная скамейка. Можно обняться ♥');
    hearts(o.x, o.y - 20, 10);
    say('girl', 'Посидим минутку?');
  } else if (o.type === 'bigTree') {
    if (!state.finaleStarted) toast('Ёлочка ещё не готова. Собери больше тепла ♥');
    else finishGame();
  } else if (o.type === 'skateSign') {
    state.skating = true;
    markDone('skate', 'Покатались на катке! Ух, как весело ⛸', 2);
    hearts(o.x, o.y - 20, 12);
    say('boy', 'Держись за меня!');
  } else if (o.type === 'bridgeSign') {
    markDone('bridge', 'Постояли на мостике и загадали желание ♥', 1);
    hearts(o.x, o.y - 20, 12);
  } else if (o.type === 'sled') {
    startSledding();
  } else toast('Какое уютное местечко!');

  updateHUD();
}

// ============================================================
// САНКИ
// ============================================================
function startSledding() {
  if (state.sledding) return;
  state.sledding = true;
  state.sledT = 0;
  const sledObj = objects.find(o => o.type === 'sled');
  state.sledStart = { x: sledObj.x, y: sledObj.y - 26 };
  state.sledEnd = { x: sledObj.x + 46, y: sledObj.y + 56 };
  player.x = state.sledStart.x;
  player.y = state.sledStart.y;
  girl.x = player.x - 14;
  girl.y = player.y - 4;
  toast('Ух, покатились с горки! 🛷');
  beep(600, 0.2);
  say('girl', 'Уиии!');
}

function updateSledding(dt) {
  if (!state.sledding) return;
  state.sledT += dt * 0.55;
  const t = Math.min(1, state.sledT);
  const s = state.sledStart, e = state.sledEnd;
  player.x = s.x + (e.x - s.x) * t;
  player.y = s.y + (e.y - s.y) * (t * t);
  player.dir = 'down';
  player.moving = true;
  player.frame += dt * 14;
  girl.x = player.x - 14;
  girl.y = player.y - 4;
  girl.dir = 'down';
  girl.moving = true;

  if (Math.random() < 0.5) {
    snowBurst(player.x + (Math.random() - 0.5) * 20, player.y + 10, 2);
  }

  if (t >= 1) {
    state.sledding = false;
    state.skating = false;
    hearts(player.x, player.y - 20, 22);
    markDone('sled', 'Прокатились на санках с горки! 🛷♥', 2);
    say('boy', 'Было круто!');
    setTimeout(() => say('girl', 'Ещё разок?'), 1200);
  }
}

// ============================================================
// ОБЪЯТИЯ И ПОЦЕЛУЙ
// ============================================================
function hug() {
  if (state.scene === 'cafe' && state.seated) { toast('Вы уже рядышком ♥'); return; }
  hugTimer = 1.8;
  hearts(player.x, player.y - 20, 24);
  toast('Обнимашки! ♥');
  beep(520, 0.18);
  say('girl', 'Обнимашки ♥');
  const tree = objects.find(o => o.type === 'bigTree');
  if (state.scene === 'outside' && tree && Math.hypot(tree.x - player.x, tree.y - player.y) < 140) {
    markDone('hugTree', 'Обнялись под большой ёлкой ♥', 1);
  }
}

function kiss() {
  if (state.scene === 'cafe' && state.seated) { toast('Сладкий поцелуй за столиком ♥'); }
  kissTimer = 2.2;
  flashAlpha = 0.8;
  hearts((player.x + girl.x) / 2, (player.y + girl.y) / 2 - 24, 34);
  toast('Поцелуйчик! ♥');
  beep(660, 0.2);
  say('boy', 'Люблю тебя ♥');
  const bridge = objects.find(o => o.type === 'bridgeSign');
  if (state.scene === 'outside' && bridge && Math.hypot(bridge.x - player.x, bridge.y - player.y) < 140) {
    markDone('kissBridge', 'Поцелуй на мостике ♥', 1);
  }
}

// ============================================================
// СНЕЖКИ
// ============================================================
function throwSnowball() {
  if (state.scene === 'cafe') { toast('В кафе снежками нельзя ♥'); return; }
  const fromX = player.x, fromY = player.y - 8;
  const toX = girl.x + (girl.x < player.x ? -10 : 10);
  const toY = girl.y - 8;
  const midX = (fromX + toX) / 2;
  const midY = Math.min(fromY, toY) - 40;

  snowballs.push({
    x: fromX, y: fromY,
    sx: fromX, sy: fromY,
    ex: toX, ey: toY,
    mx: midX, my: midY,
    t: 0, duration: 0.55,
    hit: false
  });
  beep(500, 0.1);
  say('boy', 'Лови снежок!');
}

function updateSnowballs(dt) {
  for (let i = snowballs.length - 1; i >= 0; i--) {
    const b = snowballs[i];
    b.t += dt / b.duration;
    const t = Math.min(1, b.t);
    const u = 1 - t;
    b.x = u * u * b.sx + 2 * u * t * b.mx + t * t * b.ex;
    b.y = u * u * b.sy + 2 * u * t * b.my + t * t * b.ey;
    if (t >= 1 && !b.hit) {
      b.hit = true;
      snowBurst(b.ex, b.ey, 16);
      hearts(b.ex, b.ey - 10, 6);
      toast('Попал! Снежки — это весело ♥');
      say('girl', 'Ах ты! ♥');
      beep(720, 0.14);
      snowballs.splice(i, 1);
    }
  }
}

// ============================================================
// HUD
// ============================================================
function updateHUD() {
  const warmPct = (state.warm / CONFIG.WARM_GOAL) * 100;
  $('#warm-bar').style.width = warmPct + '%';
  $('#warm-label').textContent = `${state.warm} / ${CONFIG.WARM_GOAL} тепла`;
  $('#warm-count').textContent = state.warm;

  const keyMap = {
    'Выпить какао в кафе': 'cafe',
    'Покататься на катке': 'skate',
    'Слепить снеговика': 'snowman',
    'Обняться под большой ёлкой': 'hugTree',
    'Поцеловаться на мостике': 'kissBridge',
    'Найти потерянный подарок': 'lostGift'
  };
  $('#found-list').innerHTML = CONFIG.FOUND.map(item => {
    const done = state.done.has(keyMap[item]);
    return `<li class="${done ? 'done' : ''}">${item}</li>`;
  }).join('');

  const hints = [
    'Вечерняя деревня большая: исследуй дорожки и новые места.',
    'Снеговик ждёт на площади рядом с ёлкой. Нажми E три раза.',
    'В кафе сядь за столик (E) и закажи какао на стойке.',
    'На катке скольжение — попробуй разбежаться и затормозить!',
    'На севере — горка с санками, на юго-востоке — мостик.',
    'Нажми G, чтобы кинуть снежок, Q — обняться, F — поцеловаться.',
    'Набери 12 тепла — и большая ёлка загорится!'
  ];
  $('#hint-text').textContent = hints[Math.min(hints.length - 1, Math.floor(state.warm / 2))];
}

// ============================================================
// ДВИЖЕНИЕ
// ============================================================
function isWalkableOutside(x, y) {
  const tx = Math.floor(x / T), ty = Math.floor(y / T);
  if (tx < 0 || ty < 0 || tx >= WORLD.w || ty >= WORLD.h) return false;
  if (map[ty][tx] === 1) return false;
  return true;
}

function isWalkableCafe(x, y) {
  const tx = Math.floor(x / CAFE.T), ty = Math.floor(y / CAFE.T);
  if (tx < 1 || ty < 1 || tx >= CAFE.w - 1 || ty >= CAFE.h - 1) return false;
  if (!state.seated) {
    for (const o of cafeObjects) {
      if (o.type === 'table' || o.type === 'counter' || o.type === 'plant') {
        if (Math.hypot(o.x - x, o.y - y) < 26) return false;
      }
    }
  }
  return true;
}

function move(dt) {
  if (paused) return;

  if (state.sledding) {
    updateSledding(dt);
    $('#action-prompt').classList.add('hidden');
    return;
  }

  if (state.seated) {
    player.moving = false;
    girl.moving = false;
    const o = nearObject();
    const prompt = $('#action-prompt');
    if (o) {
      prompt.classList.remove('hidden');
      $('#action-text').textContent = getActionText(o);
    } else prompt.classList.add('hidden');
    return;
  }

  let dx = 0, dy = 0;
  if (keys.KeyA || keys.ArrowLeft) dx--;
  if (keys.KeyD || keys.ArrowRight) dx++;
  if (keys.KeyW || keys.ArrowUp) dy--;
  if (keys.KeyS || keys.ArrowDown) dy++;

  const len = Math.hypot(dx, dy) || 1;
  dx /= len; dy /= len;

  const onIce = state.scene === 'outside' &&
    map[Math.floor(player.y / T)]?.[Math.floor(player.x / T)] === 4;

  if (onIce) {
    player.vx += dx * CONFIG.SPEED * CONFIG.ICE_ACCEL * dt;
    player.vy += dy * CONFIG.SPEED * CONFIG.ICE_ACCEL * dt;
    player.vx *= Math.pow(CONFIG.ICE_FRICTION, dt * 60);
    player.vy *= Math.pow(CONFIG.ICE_FRICTION, dt * 60);
    const sp = Math.hypot(player.vx, player.vy);
    const maxSp = CONFIG.SPEED * 1.15;
    if (sp > maxSp) {
      player.vx = player.vx / sp * maxSp;
      player.vy = player.vy / sp * maxSp;
    }
    const nx = player.x + player.vx * dt;
    const ny = player.y + player.vy * dt;
    if (isWalkableOutside(nx, player.y)) player.x = nx; else player.vx = 0;
    if (isWalkableOutside(player.x, ny)) player.y = ny; else player.vy = 0;

    if (sp > 20) {
      skateMarks.push({
        x1: player.x, y1: player.y,
        x2: player.x - player.vx * 0.05, y2: player.y - player.vy * 0.05,
        life: 1
      });
      if (skateMarks.length > 140) skateMarks.shift();
    }

    player.moving = sp > 20;
    if (player.moving) {
      player.dir = Math.abs(player.vx) > Math.abs(player.vy)
        ? (player.vx > 0 ? 'right' : 'left')
        : (player.vy > 0 ? 'down' : 'up');
      player.frame += dt * 6;
    }
  } else {
    player.vx = dx * CONFIG.SPEED;
    player.vy = dy * CONFIG.SPEED;
    player.moving = !!(dx || dy);
    if (dx || dy) {
      const nx = player.x + dx * CONFIG.SPEED * dt;
      const ny = player.y + dy * CONFIG.SPEED * dt;
      const walkable = state.scene === 'cafe' ? isWalkableCafe : isWalkableOutside;
      if (walkable(nx, player.y)) player.x = nx;
      if (walkable(player.x, ny)) player.y = ny;
      player.dir = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : (dy > 0 ? 'down' : 'up');
      player.frame += dt * 8;
    }
  }

  if (state.scene === 'cafe') {
    player.x = Math.max(CAFE.T * 1.2, Math.min(CAFE.w * CAFE.T - CAFE.T * 1.2, player.x));
    player.y = Math.max(CAFE.T * 1.2, Math.min(CAFE.h * CAFE.T - CAFE.T * 1.2, player.y));
  } else {
    player.x = Math.max(T * 3, Math.min(WORLD.w * T - T * 3, player.x));
    player.y = Math.max(T * 3, Math.min(WORLD.h * T - T * 3, player.y));
  }

  const followSpeed = onIce ? CONFIG.FOLLOW_SPEED * 1.05 : CONFIG.FOLLOW_SPEED;
  let targetX = player.x - (player.dir === 'right' ? 27 : player.dir === 'left' ? -27 : 22);
  let targetY = player.y + (player.dir === 'down' ? -5 : player.dir === 'up' ? 17 : 8);

  if (hugTimer > 0 || kissTimer > 0) {
    const dir = player.dir === 'left' ? -1 : 1;
    targetX = player.x + dir * (kissTimer > 0 ? 11 : 14);
    targetY = player.y + (kissTimer > 0 ? 0 : 2);
  }

  const ddx = targetX - girl.x, ddy = targetY - girl.y;
  const d = Math.hypot(ddx, ddy);
  if (d > 4) {
    girl.x += ddx * Math.min(1, followSpeed * 1.6 * dt / d);
    girl.y += ddy * Math.min(1, followSpeed * 1.6 * dt / d);
    girl.moving = true;
    girl.frame += dt * 8;
    girl.dir = Math.abs(ddx) > Math.abs(ddy) ? (ddx > 0 ? 'right' : 'left') : (ddy > 0 ? 'down' : 'up');
  } else {
    girl.moving = false;
    if (hugTimer > 0 || kissTimer > 0) {
      girl.dir = player.dir === 'right' ? 'left' : player.dir === 'left' ? 'right' : player.dir;
    } else girl.dir = player.dir;
  }

  if (player.jump > 0) player.jump = Math.max(0, player.jump - dt * 2.5);
  if (girl.jump > 0) girl.jump = Math.max(0, girl.jump - dt * 2.5);
  if (hugTimer > 0) hugTimer = Math.max(0, hugTimer - dt);
  if (kissTimer > 0) kissTimer = Math.max(0, kissTimer - dt);

  for (let i = skateMarks.length - 1; i >= 0; i--) {
    skateMarks[i].life -= dt * 0.08;
    if (skateMarks[i].life <= 0) skateMarks.splice(i, 1);
  }

  if (state.scene === 'outside') {
    const z = zoneName(player.x, player.y);
    if (z !== state.currentZone) {
      state.currentZone = z;
      const badge = $('#zone-badge');
      if (badge) badge.textContent = z;
      toast(`Добро пожаловать: ${z}`);
    }
  } else {
    const badge = $('#zone-badge');
    if (badge) badge.textContent = 'Кафе';
  }

  const o = nearObject();
  const prompt = $('#action-prompt');
  if (o) {
    prompt.classList.remove('hidden');
    $('#action-text').textContent = getActionText(o);
  } else prompt.classList.add('hidden');
}

// ============================================================
// ЦИКЛ
// ============================================================
function loop(t) {
  if (!running) return;
  const dt = Math.min(0.04, (t - lastTime) / 1000 || 0);
  lastTime = t;

  move(dt);
  updateCamera(dt);
  updateSnowballs(dt);

  if (t > nextDialogueAt && !state.seated && !state.sledding) {
    nextDialogueAt = t + 12000 + Math.random() * 8000;
    const lines = [
      ['girl', 'Как красиво светятся фонари!'],
      ['boy', 'Пойдём в кафе? Там тепло.'],
      ['girl', 'Смотри, сколько снега!'],
      ['boy', 'Люблю гулять с тобой зимой.'],
      ['girl', 'Обнимешь меня? ♥'],
      ['boy', 'Ты замёрзла? Держи руку.'],
      ['girl', 'А давай на горку?'],
      ['boy', 'Снежки — это святое!']
    ];
    const [who, text] = lines[Math.floor(Math.random() * lines.length)];
    floatingTexts.push({
      x: who === 'girl' ? girl.x : player.x,
      y: (who === 'girl' ? girl.y : player.y) - 44,
      text, life: 2.2, who
    });
  }

  particles = particles.filter(p => p.life > 0);
  particles.forEach(p => {
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.vy += 220 * dt;
    p.life -= dt;
  });

  floatingTexts = floatingTexts.filter(ft => {
    ft.life -= dt;
    return ft.life > 0;
  });

  render();
  requestAnimationFrame(loop);
}

// ============================================================
// СТАРТ / ФИНАЛ
// ============================================================
function reset() {
  state.warm = 0;
  state.done = new Set();
  state.gifts = 0;
  state.finaleStarted = false;
  state.scene = 'outside';
  state.seated = false;
  state.seatedSpot = null;
  state.skating = false;
  state.sledding = false;
  state.sledT = 0;
  state.currentZone = 'Площадь';

  player.x = 48 * T;
  player.y = 32 * T;
  player.dir = 'down';
  player.vx = player.vy = 0;
  girl.x = player.x - 28;
  girl.y = player.y + 10;
  girl.dir = 'down';
  girl.vx = girl.vy = 0;

  particles = [];
  snowballs = [];
  floatingTexts = [];
  skateMarks.length = 0;
  paused = false;
  hugTimer = 0;
  kissTimer = 0;
  zoom = CONFIG.BASE_ZOOM;
  flashAlpha = 0;

  makeWorld();
  updateHUD();
  const badge = $('#zone-badge');
  if (badge) badge.textContent = 'Площадь';
}

function begin() {
  reset();
  showScreen('game');
  resizeGame();
  running = true;
  lastTime = performance.now();

  const c = clampCameraCenter(player.x, player.y - 6, zoom);
  camCenterX = c.x;
  camCenterY = c.y;

  // Автозапуск основной музыки после клика «Начать прогулку»
  soundOn = true;
  if (soundBtn) soundBtn.textContent = '♫';
  fadeAudio(finalMusic, 0, 400, () => finalMusic.pause());
  finalMusicStarted = false;
  startMusicWithFade();

  toast('Большая вечерняя деревня ждёт нас! Исследуй новые места ♥');
  requestAnimationFrame(loop);
}

function finishGame() {
  running = false;
  $('#final-message').textContent = CONFIG.FINAL_TEXT;
  showScreen('final');
  startFireworks();

  // Плавно затухает основная музыка и входит финальная
  fadeAudio(music, 0, 1200, () => music.pause());
  startFinalMusicWithFade();
}

function startFireworks() {
  const c = $('#fireworks'), g = c.getContext('2d');
  c.width = c.clientWidth * devicePixelRatio;
  c.height = c.clientHeight * devicePixelRatio;
  g.scale(devicePixelRatio, devicePixelRatio);
  const W = c.clientWidth, H = c.clientHeight;
  let sparks = [], count = 0;

  function burst() {
    const x = Math.random() * W, y = Math.random() * H * 0.55;
    for (let i = 0; i < 45; i++) {
      const a = Math.random() * Math.PI * 2, s = 40 + Math.random() * 130;
      sparks.push({
        x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: 1,
        color: ['#ffd700', '#ff7b9c', '#98f5e1', '#fff'][Math.floor(Math.random() * 4)]
      });
    }
  }

  function frame() {
    g.clearRect(0, 0, W, H);
    if (count++ % 35 === 0) burst();
    sparks = sparks.filter(p => p.life > 0);
    sparks.forEach(p => {
      p.x += p.vx * 0.016; p.y += p.vy * 0.016; p.vy += 1.3; p.life -= 0.012;
      g.globalAlpha = p.life; g.fillStyle = p.color; g.fillRect(p.x, p.y, 3, 3);
    });
    g.globalAlpha = 1;
    if (screens.final.classList.contains('active')) requestAnimationFrame(frame);
  }
  frame();
}

// ============================================================
// ФОНОВЫЙ СНЕГ
// ============================================================
function resizeWeather() {
  weather.width = innerWidth * devicePixelRatio;
  weather.height = innerHeight * devicePixelRatio;
  wctx.setTransform(devicePixelRatio, 0, 0, devicePixelRatio, 0, 0);
  snowflakes = Array.from({ length: Math.min(130, Math.floor(innerWidth / 8)) }, () => ({
    x: Math.random() * innerWidth, y: Math.random() * innerHeight,
    r: 1 + Math.random() * 2.2, s: 20 + Math.random() * 45, w: Math.random() * 20
  }));
}
function weatherLoop() {
  wctx.clearRect(0, 0, innerWidth, innerHeight);
  wctx.fillStyle = '#fff';
  snowflakes.forEach(f => {
    f.y += f.s / 60;
    f.x += Math.sin(f.y / 35 + f.w) * 0.25;
    if (f.y > innerHeight + 5) { f.y = -5; f.x = Math.random() * innerWidth; }
    wctx.globalAlpha = 0.35 + f.r / 4;
    wctx.beginPath(); wctx.arc(f.x, f.y, f.r, 0, Math.PI * 2); wctx.fill();
  });
  wctx.globalAlpha = 1;
  requestAnimationFrame(weatherLoop);
}

// ============================================================
// СТАРТОВАЯ КАРТИНКА
// ============================================================
function drawIntro() {
  introCtx.clearRect(0, 0, 460, 260);
  const g = introCtx.createLinearGradient(0, 0, 0, 260);
  g.addColorStop(0, '#0e2340');
  g.addColorStop(1, '#1d3d5c');
  introCtx.fillStyle = g;
  introCtx.fillRect(0, 0, 460, 260);
  introCtx.fillStyle = '#c7dbe8';
  introCtx.fillRect(0, 211, 460, 49);
  introCtx.fillStyle = '#ffffff88';
  for (let i = 0; i < 20; i++) {
    introCtx.fillRect((i * 73) % 460, (i * 41) % 100, 2, 2);
  }

  introCtx.fillStyle = '#4a3322';
  introCtx.fillRect(350, 130, 10, 75);
  for (let i = 0; i < 4; i++) {
    introCtx.fillStyle = ['#0d4a3a', '#125a47', '#166a52', '#0d4a3a'][i];
    introCtx.beginPath();
    introCtx.moveTo(355, 35 + i * 35);
    introCtx.lineTo(300, 150 + i * 23);
    introCtx.lineTo(410, 150 + i * 23);
    introCtx.fill();
  }
  introCtx.shadowColor = '#ffd700'; introCtx.shadowBlur = 16;
  introCtx.fillStyle = '#ffd700';
  introCtx.fillRect(350, 28, 10, 10);
  introCtx.shadowBlur = 0;
  for (let i = 0; i < 10; i++) {
    const col = ['#ffd700', '#e63946', '#a8dadc'][i % 3];
    introCtx.shadowColor = col; introCtx.shadowBlur = 8;
    introCtx.fillStyle = col;
    introCtx.fillRect(320 + Math.sin(i * 3) * 25, 100 + i * 9, 6, 6);
    introCtx.shadowBlur = 0;
  }

  function mini(x, y, girl = false) {
    introCtx.save();
    introCtx.translate(x, y);
    introCtx.scale(girl ? 0.92 : 1, girl ? 0.92 : 1);

    introCtx.fillStyle = '#2a3b4a55';
    introCtx.beginPath(); introCtx.ellipse(0, 14, 11, 4, 0, 0, Math.PI * 2); introCtx.fill();

    introCtx.fillStyle = girl ? '#3a222e' : '#161f2b';
    introCtx.fillRect(-7, 6, 6, 6); introCtx.fillRect(1, 6, 6, 6);

    introCtx.fillStyle = girl ? '#d94f70' : '#203d66';
    introCtx.fillRect(-9, -10, 18, 16);
    if (girl) {
      introCtx.fillStyle = '#f5c5d0';
      introCtx.fillRect(-9, 2, 18, 4);
    } else {
      introCtx.fillStyle = '#41678b';
      introCtx.fillRect(-8, -9, 16, 4);
      introCtx.fillStyle = '#a8dadc';
      introCtx.fillRect(-1, -9, 2, 15);
    }

    introCtx.fillStyle = girl ? '#d94f70' : '#203d66';
    introCtx.fillRect(-13, -8, 4, 11); introCtx.fillRect(9, -8, 4, 11);
    introCtx.fillStyle = girl ? '#fff0d9' : '#a8dadc';
    introCtx.fillRect(-13, 3, 4, 4); introCtx.fillRect(9, 3, 4, 4);

    introCtx.fillStyle = girl ? '#f4c9ad' : '#f2c8a5';
    introCtx.fillRect(-10, -27, 20, 18);

    if (girl) {
      introCtx.fillStyle = '#6b3f2e';
      introCtx.fillRect(-11, -29, 22, 8);
      introCtx.fillRect(-12, -24, 4, 12);
      introCtx.fillRect(8, -24, 4, 12);
      introCtx.fillStyle = '#fff4ed';
      introCtx.fillRect(-11, -34, 22, 6);
      introCtx.fillRect(-4, -40, 8, 7);
      introCtx.fillStyle = '#ffd9e2';
      introCtx.fillRect(-2, -38, 4, 3);
    } else {
      introCtx.fillStyle = '#c9a66c';
      introCtx.fillRect(-11, -30, 22, 7);
      introCtx.fillRect(-11, -26, 4, 6);
      introCtx.fillRect(-6, -31, 6, 4);
      introCtx.fillRect(4, -29, 7, 4);
    }

    introCtx.fillStyle = girl ? '#6a4028' : '#4fc3ff';
    introCtx.fillRect(-6, -22, 3, 4); introCtx.fillRect(3, -22, 3, 4);
    introCtx.fillStyle = '#ffffff';
    introCtx.fillRect(-5, -21, 1, 1); introCtx.fillRect(4, -21, 1, 1);
    introCtx.fillStyle = '#f29b9b';
    introCtx.fillRect(-9, -16, 3, 2); introCtx.fillRect(7, -16, 3, 2);

    introCtx.fillStyle = girl ? '#fff0d9' : '#a8dadc';
    introCtx.fillRect(-6, -11, 12, 4);

    introCtx.restore();
  }

  mini(170, 170, false);
  mini(220, 180, true);

  introCtx.fillStyle = '#ffd700';
  introCtx.font = '20px sans-serif';
  introCtx.fillText('✦', 120, 80);
  introCtx.fillText('✧', 260, 105);
}

// ============================================================
// СОБЫТИЯ
// ============================================================
$('#start-btn').addEventListener('click', begin);
$('#replay-btn').addEventListener('click', begin);

$('#pause-btn').addEventListener('click', togglePause);
$('#resume-btn').addEventListener('click', togglePause);

function togglePause() {
  paused = !paused;
  $('#pause-overlay').classList.toggle('hidden', !paused);
  $('#pause-btn').textContent = paused ? '▶' : 'Ⅱ';

  // При паузе тихо приглушаем музыку, при продолжении возвращаем
  if (soundOn) {
    if (screens.final.classList.contains('active')) {
      fadeAudio(finalMusic, paused ? musicVolume * 0.25 : musicVolume, 500);
    } else {
      fadeAudio(music, paused ? musicVolume * 0.25 : musicVolume, 500);
    }
  }
}

const questPanel = $('#quest-panel');
$('#quests-toggle').addEventListener('click', () => {
  questPanel.classList.toggle('collapsed');
});

const helpPanel = $('#help-panel');
$('#help-toggle').addEventListener('click', () => {
  helpPanel.classList.toggle('hidden');
});

window.addEventListener('keydown', e => {
  if (['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) {
    e.preventDefault();
  }
  keys[e.code] = true;

  if (e.code === 'KeyE' || e.code === 'Enter') {
    if (!e.repeat) interact();
  }
  if (e.code === 'KeyQ' && !e.repeat) hug();
  if (e.code === 'KeyF' && !e.repeat) kiss();
  if (e.code === 'KeyG' && !e.repeat) throwSnowball();
  if ((e.code === 'Escape' || e.code === 'KeyP') && !e.repeat) togglePause();
  if (e.code === 'Space' && !e.repeat) {
    player.jump = 1;
    girl.jump = 1;
    beep(420, 0.08);
  }
});
window.addEventListener('keyup', e => { keys[e.code] = false; });

document.querySelectorAll('[data-dir]').forEach(b => {
  const dir = b.dataset.dir;
  const mapKey = { up: 'ArrowUp', down: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight' };
  const k = mapKey[dir];
  b.addEventListener('pointerdown', e => { e.preventDefault(); keys[k] = true; });
  ['pointerup', 'pointerleave', 'pointercancel'].forEach(ev =>
    b.addEventListener(ev, () => keys[k] = false)
  );
});
$('#mobile-jump').addEventListener('pointerdown', e => { e.preventDefault(); player.jump = 1; girl.jump = 1; });
$('#mobile-act').addEventListener('pointerdown', e => { e.preventDefault(); interact(); });
$('#mobile-hug').addEventListener('pointerdown', e => { e.preventDefault(); hug(); });
$('#mobile-kiss').addEventListener('pointerdown', e => { e.preventDefault(); kiss(); });
$('#mobile-snowball').addEventListener('pointerdown', e => { e.preventDefault(); throwSnowball(); });

window.addEventListener('blur', () => Object.keys(keys).forEach(k => keys[k] = false));

// ============================================================
// ИНИЦИАЛИЗАЦИЯ
// ============================================================
resizeWeather();
window.addEventListener('resize', () => {
  resizeWeather();
  if (screens.game.classList.contains('active')) resizeGame();
});
weatherLoop();
drawIntro();
makeWorld();
updateHUD();

// ============================================================
// ЛАЙТБОКС ДЛЯ ФОТО
// ============================================================
(function initLightbox() {
  const lightbox = document.getElementById('lightbox');
  if (!lightbox) return;

  const lbImg = document.getElementById('lb-img');
  const lbCaption = document.getElementById('lb-caption');
  const lbCounter = document.getElementById('lb-counter');
  const btnClose = document.getElementById('lb-close');
  const btnPrev = document.getElementById('lb-prev');
  const btnNext = document.getElementById('lb-next');

  let items = [];
  let index = 0;
  let touchStartX = 0;

  function collectItems() {
    items = Array.from(document.querySelectorAll('.gallery .polaroid')).map(fig => {
      const img = fig.querySelector('img');
      const cap = fig.querySelector('figcaption');
      return {
        src: img ? img.getAttribute('src') : '',
        alt: img ? (img.getAttribute('alt') || '') : '',
        caption: cap ? cap.textContent.trim() : ''
      };
    });
  }

  function show(i) {
    if (!items.length) return;
    index = (i + items.length) % items.length;
    const item = items[index];
    lbImg.src = item.src;
    lbImg.alt = item.alt || item.caption || 'фото';
    lbCaption.textContent = item.caption || '';
    lbCaption.style.display = item.caption ? '' : 'none';
    lbCounter.textContent = `${index + 1} / ${items.length}`;
  }

  function open(i) {
    collectItems();
    if (!items.length) return;
    show(i);
    lightbox.classList.remove('hidden');
    document.body.style.overflow = 'hidden';
  }

  function close() {
    lightbox.classList.add('hidden');
    document.body.style.overflow = '';
    lbImg.src = '';
  }

  // Клик по поляроиду
  document.addEventListener('click', e => {
    const fig = e.target.closest('.gallery .polaroid');
    if (!fig) return;
    const all = Array.from(document.querySelectorAll('.gallery .polaroid'));
    const idx = all.indexOf(fig);
    if (idx >= 0) open(idx);
  });

  btnClose.addEventListener('click', close);
  btnPrev.addEventListener('click', e => { e.stopPropagation(); show(index - 1); });
  btnNext.addEventListener('click', e => { e.stopPropagation(); show(index + 1); });

  // Клик по фону закрывает
  lightbox.addEventListener('click', e => {
    if (e.target === lightbox) close();
  });

  // Клавиатура
  window.addEventListener('keydown', e => {
    if (lightbox.classList.contains('hidden')) return;
    if (e.code === 'Escape') close();
    if (e.code === 'ArrowLeft') show(index - 1);
    if (e.code === 'ArrowRight') show(index + 1);
  });

  // Свайпы на телефоне
  lightbox.addEventListener('touchstart', e => {
    touchStartX = e.changedTouches[0].clientX;
  }, { passive: true });

  lightbox.addEventListener('touchend', e => {
    const dx = e.changedTouches[0].clientX - touchStartX;
    if (Math.abs(dx) > 50) {
      if (dx < 0) show(index + 1);
      else show(index - 1);
    }
  }, { passive: true });
})();

