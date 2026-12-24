// 特效引擎：粒子、技能動畫、文字衝擊。只負責「好看」，不影響勝負。
export const SERIF = '900 {s}px "Noto Serif TC", "Songti TC", "PMingLiU", serif';
export const font = (size) => SERIF.replace("{s}", Math.round(size));
const TAU = Math.PI * 2;
const rand = (a, b) => a + Math.random() * (b - a);
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const easeOut = (p) => 1 - (1 - p) ** 3;
const lerp = (a, b, p) => a + (b - a) * p;

const sprites = new Map();
function cached(key, size, paint) {
  if (!sprites.has(key)) {
    const c = document.createElement("canvas");
    c.width = c.height = size;
    paint(c.getContext("2d"), size);
    sprites.set(key, c);
  }
  return sprites.get(key);
}

export function rgba(hex, a) {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`;
}

function glow(color) {
  return cached("glow" + color, 64, (g, s) => {
    const r = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
    r.addColorStop(0, "rgba(255,255,255,1)");
    r.addColorStop(0.18, rgba(color, 0.95));
    r.addColorStop(0.5, rgba(color, 0.28));
    r.addColorStop(1, rgba(color, 0));
    g.fillStyle = r;
    g.fillRect(0, 0, s, s);
  });
}

// 結印法陣：外圈是十二地支，中間是屬性漢字
function seal(color, kanji) {
  return cached("seal" + color + kanji, 512, (g, s) => {
    g.translate(s / 2, s / 2);
    g.strokeStyle = g.fillStyle = color;
    g.shadowColor = color;
    g.shadowBlur = 14;
    for (const [r, w] of [[240, 5], [228, 1.5], [178, 3], [120, 2]]) {
      g.lineWidth = w;
      g.beginPath();
      g.arc(0, 0, r, 0, TAU);
      g.stroke();
    }
    g.lineWidth = 2.5;
    for (const start of [0, Math.PI / 3]) {
      g.beginPath();
      for (let i = 0; i < 3; i++) {
        const a = start + (i * TAU) / 3 - Math.PI / 2;
        g.lineTo(Math.cos(a) * 176, Math.sin(a) * 176);
      }
      g.closePath();
      g.stroke();
    }
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.font = font(34);
    [..."子丑寅卯辰巳午未申酉戌亥"].forEach((c, i) => {
      g.save();
      g.rotate((i * TAU) / 12);
      g.fillText(c, 0, -202);
      g.restore();
    });
    if (kanji) {
      g.font = font(130);
      g.fillText(kanji, 0, 6);
    }
  });
}

export function drawSeal(g, x, y, r, color, kanji, angle, alpha, squash = 1) {
  if (alpha <= 0) return;
  g.save();
  g.globalAlpha *= alpha;
  g.translate(x, y);
  g.scale(squash, 1);
  g.rotate(angle);
  g.drawImage(seal(color, kanji), -r, -r, r * 2, r * 2);
  g.restore();
}

function dot(g, x, y, r, color, alpha = 1) {
  g.globalAlpha = clamp(alpha);
  g.drawImage(glow(color), x - r, y - r, r * 2, r * 2);
  g.globalAlpha = 1;
}

function bolt(g, x1, y1, x2, y2, color, width, wobble) {
  const n = Math.max(3, Math.round(Math.hypot(x2 - x1, y2 - y1) / 34));
  const len = Math.hypot(x2 - x1, y2 - y1) || 1;
  const nx = -(y2 - y1) / len, ny = (x2 - x1) / len;
  const pts = [[x1, y1]];
  for (let i = 1; i < n; i++) {
    const p = i / n, off = rand(-wobble, wobble) * Math.sin(p * Math.PI);
    pts.push([lerp(x1, x2, p) + nx * off, lerp(y1, y2, p) + ny * off]);
  }
  pts.push([x2, y2]);
  for (const [w, c] of [[width * 4, rgba(color, 0.25)], [width * 1.7, color], [width * 0.7, "#fff"]]) {
    g.strokeStyle = c;
    g.lineWidth = w;
    g.lineJoin = "round";
    g.beginPath();
    pts.forEach(([x, y]) => g.lineTo(x, y));
    g.stroke();
  }
  return pts;
}

export class Effects {
  constructor() {
    this.W = 1280;
    this.H = 720;
    this.soft = false;     // 柔和模式：不閃光、不震動
    this.quality = 1;      // 畫面太慢時自動調低粒子數
    this.clear();
  }

  clear() {
    this.particles = [];
    this.timed = [];
    this.texts = [];
    this.banners = [null, null];
    this.cutin = null;
    this.origins = new Map();
    this.shakePower = 0;
    this.flashes = [];
    this.dark = 0;
    this.darkTarget = 0;
    this.time = 0;
  }

  target(side) {
    return { x: this.W * (side ? 0.76 : 0.24), y: this.H * 0.47 };
  }

  // --- 基本零件 ---
  spawn(count, make) {
    const n = Math.round(count * this.quality * (this.soft ? 0.6 : 1));
    for (let i = 0; i < n && this.particles.length < 1500; i++) {
      const p = { x: 0, y: 0, vx: 0, vy: 0, life: 0.6, size: 8, drag: 1.5, grav: 0, kind: "glow", color: "#ffffff", spin: rand(-6, 6), rot: rand(0, TAU), ...make(i, n) };
      p.max = p.life;
      this.particles.push(p);
    }
  }

  burst(x, y, color, count, speed, extra = {}) {
    this.spawn(count, () => {
      const a = rand(0, TAU), v = speed * rand(0.15, 1);
      return { x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, color, life: rand(0.35, 1), size: rand(5, 16), ...extra };
    });
  }

  play(dur, draw, delay = 0) {
    this.timed.push({ t: -delay, dur, draw });
  }

  shake(power) {
    if (!this.soft) this.shakePower = Math.max(this.shakePower, power);
  }

  flash(color, alpha, dur = 0.25) {
    if (this.soft) alpha *= 0.15;
    this.flashes.push({ color, alpha, t: 0, dur });
  }

  ring(x, y, color, radius, dur = 0.55, width = 14, delay = 0) {
    this.play(dur, (g, p) => {
      const e = easeOut(p);
      g.globalAlpha = 1 - p;
      g.strokeStyle = color;
      g.lineWidth = width * (1 - p) + 1;
      g.beginPath();
      g.arc(x, y, radius * e, 0, TAU);
      g.stroke();
    }, delay);
  }

  text(str, x, y, { size = 48, color = "#fff", dur = 1, rise = 60, slam = 1.9, tilt = 0 } = {}) {
    // 同一位置的文字往上疊，避免互相蓋住
    for (const other of this.texts) {
      if (Math.abs(other.x - x) < 170 && Math.abs(other.y - y) < size * 0.9 && other.t < 0.55) y -= size;
    }
    y = Math.max(y, 170);
    this.texts.push({ str, x, y, size, color, dur, rise, slam, tilt, t: 0 });
  }

  // --- 遊戲事件對應的演出 ---
  cast(side, skill, from) {
    const { x, y } = from, dir = side ? -1 : 1;
    const heavy = skill.id === "ultimate";
    this.play(0.7, (g, p) => drawSeal(g, x, y, (heavy ? 260 : 130) * (0.45 + 0.75 * easeOut(p)), skill.color, skill.kanji, p * 2 * dir, (1 - p) * 1.1));
    this.ring(x, y, skill.color, heavy ? 420 : 190);
    this.burst(x, y, skill.color, heavy ? 120 : 42, heavy ? 900 : 480, { kind: "streak" });
    const c = this.target(side);
    this.play(0.8, (g, p) => {           // 背後的巨大漢字
      g.globalAlpha = 0.2 * Math.sin(Math.min(1, p * 1.2) * Math.PI);
      g.fillStyle = skill.color;
      g.font = font(400 * (0.9 + p * 0.18));
      g.textAlign = "center";
      g.textBaseline = "middle";
      g.fillText(skill.kanji, c.x, c.y);
    });
    if (!heavy) this.banners[side] = { skill, t: 0, dur: 1.15 };
    this.pendingOrigin ??= [null, null];
    this.pendingOrigin[side] = { x, y };
  }

  // 奧義演出：畫面定格，四個字依序砸下
  ultimateIntro(side, skill) {
    this.banners[side] = null;
    this.darkTarget = 0.86;
    const { W, H } = this, chars = [...skill.name];
    this.flash(skill.color, 0.7, 0.3);
    this.cutin = { t: 0, dur: 1.35, draw: (g, p, t) => {
      g.save();
      g.translate(W / 2, H / 2);
      g.rotate(-0.06);
      const open = easeOut(clamp(t / 0.18)) * (1 - easeOut(clamp((t - 1.15) / 0.2)));
      const band = 125 * open;
      const grad = g.createLinearGradient(-W / 2, 0, W / 2, 0);
      grad.addColorStop(0, "rgba(255,95,176,0)");
      grad.addColorStop(side ? 0.75 : 0.25, "rgba(150,30,130,.75)");
      grad.addColorStop(1, "rgba(60,40,190,.05)");
      g.fillStyle = grad;
      g.fillRect(-W, -band, W * 2, band * 2);
      g.lineCap = "round";
      for (let i = 0; i < 46; i++) {
        const seed = Math.sin(i * 91.7) * 0.5 + 0.5, sp = 2200 + seed * 2600;
        const x = ((((i * 379 + t * sp) % (W * 1.6)) - W * 0.8)) * (side ? -1 : 1);
        g.globalAlpha = 0.15 + seed * 0.6;
        g.strokeStyle = i % 3 ? "#ffb3da" : "#9ec8ff";
        g.lineWidth = 1 + seed * 3;
        g.beginPath();
        g.moveTo(x, (seed * 7919 % 1 - 0.5) * band * 2);
        g.lineTo(x + 130 + seed * 220, (seed * 7919 % 1 - 0.5) * band * 2);
        g.stroke();
      }
      g.textAlign = "center";
      g.textBaseline = "middle";
      const gap = Math.min(200, W * 0.17);
      chars.forEach((c, i) => {
        const q = clamp((t - 0.1 - i * 0.13) / 0.16);
        if (!q) return;
        g.save();
        g.translate((i - (chars.length - 1) / 2) * gap, 0);
        g.scale(lerp(3.4, 1, easeOut(q)), lerp(3.4, 1, easeOut(q)));
        g.globalAlpha = q * (1 - clamp((t - 1.15) / 0.2));
        g.font = font(gap * 0.88);
        g.shadowColor = skill.color;
        g.shadowBlur = 40;
        g.fillStyle = "#fff";
        g.fillText(c, 0, 0);
        g.restore();
      });
      g.restore();
    } };
  }

  origin(p) {
    if (!this.origins.has(p.id)) {
      const pending = this.pendingOrigin?.[p.owner];
      this.origins.set(p.id, p.reflected || !pending ? this.target(p.owner) : { ...pending });
    }
    return this.origins.get(p.id);
  }

  pointOn(p, progress) {
    const a = this.origin(p), b = this.target(1 - p.owner), e = clamp(progress);
    const arc = { fire: -40, ice: -90, shadow: 70, thunder: 0, ultimate: -170 }[p.skill] ?? 0;
    return { x: lerp(a.x, b.x, e), y: lerp(a.y, b.y, e) + Math.sin(e * Math.PI) * arc };
  }

  projectiles(g, list, skills, dt) {
    for (const p of list) {
      const s = skills[p.skill], now = this.pointOn(p, p.progress), prev = this.pointOn(p, p.progress - 0.03);
      const angle = Math.atan2(now.y - prev.y, now.x - prev.x);
      this["draw_" + p.skill]?.(g, p, now, angle, s.color, dt);
    }
    const alive = new Set(list.map((p) => p.id));
    for (const id of this.origins.keys()) if (!alive.has(id)) this.origins.delete(id);
  }

  draw_thunder(g, p, at, angle, color) {
    const from = this.pointOn(p, Math.max(0, p.progress - 0.55));
    const pts = bolt(g, from.x, from.y, at.x, at.y, color, 5, 46);
    for (let i = 0; i < 2; i++) {
      const [x, y] = pts[Math.floor(rand(0, pts.length))];
      bolt(g, x, y, x + rand(-120, 120), y + rand(-120, 120), color, 2, 22);
    }
    dot(g, at.x, at.y, 85, color);
    this.burst(at.x, at.y, color, 3, 320, { kind: "streak", life: 0.25 });
  }

  draw_fire(g, p, at, angle, color) {
    const nx = -Math.sin(angle), ny = Math.cos(angle);
    for (const twin of [-1, 1]) {
      for (let i = 0; i < 26; i++) {      // 兩條互相纏繞的火龍
        const q = p.progress - i * 0.014;
        if (q < 0) break;
        const c = this.pointOn(p, q), w = Math.sin(q * 17 + twin * 1.57) * 46;
        dot(g, c.x + nx * w, c.y + ny * w, 40 - i * 1.1, i < 3 ? "#ffb347" : i < 14 ? color : "#c4210f", 0.42 - i * 0.012);
      }
      const w = Math.sin(p.progress * 17 + twin * 1.57) * 46, hx = at.x + nx * w, hy = at.y + ny * w;
      g.save();                            // 龍頭
      g.translate(hx, hy);
      g.rotate(angle);
      g.globalCompositeOperation = "source-over";
      g.fillStyle = "#ffe08a";
      g.beginPath();
      g.moveTo(44, -4); g.lineTo(12, -16); g.lineTo(-34, -40); g.lineTo(-12, -12);
      g.lineTo(-40, 0); g.lineTo(-12, 10); g.lineTo(-26, 30); g.lineTo(14, 15); g.lineTo(38, 12); g.lineTo(18, 4);
      g.fill();
      g.fillStyle = "#c4210f";
      g.beginPath();
      g.arc(8, -5, 4, 0, TAU);
      g.fill();
      g.restore();
      this.spawn(2, () => ({ x: hx, y: hy, vx: rand(-90, 90) - Math.cos(angle) * 160, vy: rand(-140, 40), color: Math.random() < 0.5 ? "#ffb13d" : color, life: rand(0.3, 0.8), size: rand(6, 18), grav: -160 }));
    }
  }

  draw_ice(g, p, at, angle, color) {
    for (const k of [-1, 0, 1]) {
      const x = at.x - Math.sin(angle) * k * 58 - Math.cos(angle) * Math.abs(k) * 44;
      const y = at.y + Math.cos(angle) * k * 58 - Math.sin(angle) * Math.abs(k) * 44;
      dot(g, x, y, 62, color, 0.8);
      g.save();
      g.translate(x, y);
      g.rotate(angle);
      const face = g.createLinearGradient(0, -16, 0, 16);
      face.addColorStop(0, "#fff");
      face.addColorStop(0.5, color);
      face.addColorStop(1, "#2a7fd0");
      g.fillStyle = face;
      g.beginPath();
      g.moveTo(74, 0); g.lineTo(6, -17); g.lineTo(-62, 0); g.lineTo(6, 17);
      g.fill();
      g.strokeStyle = "#fff";
      g.lineWidth = 1.5;
      g.beginPath();
      g.moveTo(74, 0); g.lineTo(-62, 0); g.moveTo(6, -17); g.lineTo(-4, 0); g.lineTo(6, 17);
      g.stroke();
      g.restore();
      this.spawn(1, () => ({ x, y, vx: rand(-60, 60), vy: rand(-60, 60), color, kind: "shard", life: rand(0.4, 0.9), size: rand(4, 11), grav: 130 }));
    }
  }

  draw_shadow(g, p, at, angle, color) {
    g.globalCompositeOperation = "source-over";
    for (let i = 14; i >= 0; i--) {
      const q = p.progress - i * 0.018;
      if (q < 0) continue;
      const c = this.pointOn(p, q), r = 74 - i * 3.2, y = c.y + Math.sin(q * 30) * 9;
      dot(g, c.x, y, r * 1.35, color, 0.3);
      g.globalAlpha = 0.75 - i * 0.04;
      g.fillStyle = "#12041f";
      g.beginPath();
      g.arc(c.x, y, r * 0.62, 0, TAU);
      g.fill();
    }
    g.globalAlpha = 1;
    g.save();                              // 狼頭
    g.translate(at.x, at.y + Math.sin(p.progress * 30) * 9);
    g.scale(Math.cos(angle) < 0 ? -1.25 : 1.25, 1.25);
    g.fillStyle = "#1a0630";
    g.strokeStyle = color;
    g.lineWidth = 4;
    g.lineJoin = "round";
    g.beginPath();
    [[72, 2], [40, -16], [22, -34], [16, -66], [-4, -40], [-26, -62], [-30, -28], [-62, -18], [-42, 0], [-60, 22], [-24, 24], [4, 40], [18, 24], [58, 34], [34, 14]].forEach(([x, y]) => g.lineTo(x, y));
    g.closePath();
    g.fill();
    g.stroke();
    g.fillStyle = "#fff";
    g.beginPath();
    g.moveTo(8, -20); g.lineTo(32, -10); g.lineTo(12, -9);
    g.fill();
    g.restore();
    g.globalCompositeOperation = "lighter";
    this.spawn(3, () => ({ x: at.x + rand(-40, 20), y: at.y + rand(-40, 40), vx: -Math.cos(angle) * rand(60, 240), vy: rand(-80, 80), color, life: rand(0.4, 1), size: rand(8, 24) }));
  }

  draw_ultimate(g, p, at, angle, color, dt) {
    const spin = this.time * 5, R = 70 + 90 * Math.min(1, p.progress * 1.6);
    dot(g, at.x, at.y, R * 2.5, "#6a4dff", 0.85);
    dot(g, at.x, at.y, R * 1.5, color, 0.6);
    for (let arm = 0; arm < 4; arm++) {
      for (let i = 0; i < 30; i++) {
        const a = spin + (arm * TAU) / 4 + i * 0.15, r = R * 0.16 + (i / 30) * R * 1.65;
        dot(g, at.x + Math.cos(a) * r, at.y + Math.sin(a) * r * 0.62, 20 - i * 0.45, i % 3 ? color : "#9ec8ff", 1 - i / 34);
      }
    }
    dot(g, at.x, at.y, R * 0.55, "#ffffff", 0.8);
    this.spawn(5, () => {                  // 隕石雨
      const x = at.x + rand(-420, 420), y = at.y - rand(260, 520), d = rand(0.35, 0.7);
      return { x, y, vx: (at.x - x) / d, vy: (at.y - y) / d, color: Math.random() < 0.5 ? color : "#9ec8ff", kind: "streak", life: d, size: rand(8, 18), drag: 0 };
    });
    this.shake(5);
  }

  hit(side, skill, damage, blocked, combo) {
    const { x, y } = this.target(side), c = skill.color;
    if (blocked) {
      this.ring(x, y, "#ffd98a", 230, 0.4);
      this.burst(x, y, "#ffd98a", 36, 520, { kind: "streak", life: 0.4 });
      this.text(`格擋 -${damage}`, x, y - 40, { size: 38, color: "#ffe9b8", dur: 0.9 });
      this.shake(5);
      return;
    }
    const power = clamp(damage / 14, 0.6, 1.4);
    this.ring(x, y, c, 300 * power, 0.5, 22);
    this.ring(x, y, "#ffffff", 190 * power, 0.35, 8);
    this.flash(c, 0.28 * power, 0.22);
    this.shake(15 * power);
    this.burst(x, y, c, 80 * power, 780 * power, { kind: "streak" });
    this["impact_" + skill.id]?.(x, y, c);
    this.text(`${damage}`, x + rand(-40, 40), y - 60, { size: 74 + damage * 2.2, color: c, tilt: rand(-0.14, 0.14), dur: 1.1 });
    if (combo > 1) this.text(`${combo} 連擊`, this.target(1 - side).x, 215, { size: 44 + Math.min(combo, 8) * 4, color: "#fff1b0", dur: 1, rise: 10, tilt: -0.06 });
  }

  impact_thunder(x, y, c) {
    this.play(0.32, (g, p) => {
      g.globalAlpha = 1 - p;
      bolt(g, x + rand(-30, 30), -20, x, y, c, 10, 70);
      for (let i = 0; i < 6; i++) {
        const a = rand(0, TAU), r = rand(130, 290);
        bolt(g, x, y, x + Math.cos(a) * r, y + Math.sin(a) * r, c, 3, 34);
      }
    });
  }

  impact_fire(x, y, c) {
    this.burst(x, y, "#ffb13d", 60, 420, { size: 34, grav: -260, life: 0.9 });
    this.burst(x, y, c, 60, 620, { size: 26, grav: -120 });
    this.play(0.5, (g, p) => dot(g, x, y, 330 * easeOut(p), "#ff8a2b", 1 - p));
    this.spawn(26, () => ({ x: x + rand(-110, 110), y: y + 190, vy: rand(-620, -240), vx: rand(-50, 50), color: c, life: rand(0.5, 1), size: rand(16, 42) }));
  }

  impact_ice(x, y, c) {
    this.burst(x, y, c, 60, 720, { kind: "shard", size: 20, grav: 620, life: 1.1 });
    const rays = Array.from({ length: 11 }, (_, i) => ({ a: (i / 11) * TAU + rand(-0.2, 0.2), r: rand(120, 260), w: rand(14, 34) }));
    this.play(1.0, (g, p) => {             // 冰晶從中心竄出再碎掉
      const grow = easeOut(clamp(p * 5));
      g.globalAlpha = clamp((1 - p) * 1.6);
      for (const { a, r, w } of rays) {
        g.save();
        g.translate(x, y);
        g.rotate(a);
        g.fillStyle = "rgba(140,225,255,.5)";
        g.strokeStyle = "#e8fbff";
        g.lineWidth = 2;
        g.beginPath();
        g.moveTo(10, 0); g.lineTo(r * 0.55 * grow, -w / 2); g.lineTo(r * grow, 0); g.lineTo(r * 0.55 * grow, w / 2);
        g.closePath();
        g.fill();
        g.stroke();
        g.restore();
      }
    });
  }

  impact_shadow(x, y, c) {
    this.play(0.5, (g, p) => {             // 三道爪痕
      for (let i = -1; i <= 1; i++) {
        const q = easeOut(clamp(p * 4 - (i + 1) * 0.3));
        if (!q) continue;
        g.globalAlpha = clamp((1 - p) * 1.5);
        for (const [w, col] of [[34, c], [12, "#fff"]]) {
          g.fillStyle = col;
          g.beginPath();
          const x0 = x + i * 66 + 130, y0 = y - 190, x1 = x0 - 260 * q, y1 = y0 + 380 * q;
          g.moveTo(x0, y0);
          g.quadraticCurveTo((x0 + x1) / 2 + w, (y0 + y1) / 2 + w * 0.5, x1, y1);
          g.quadraticCurveTo((x0 + x1) / 2 - w * 0.4, (y0 + y1) / 2, x0, y0);
          g.fill();
        }
      }
    });
    this.burst(x, y, c, 50, 360, { size: 32, life: 1.1 });
  }

  impact_ultimate(x, y, c) {
    this.darkTarget = 0;
    this.flash("#ffffff", 1, 0.8);
    this.shake(46);
    [0, 0.12, 0.26, 0.42].forEach((d, i) => this.ring(x, y, i % 2 ? "#9ec8ff" : c, 520 + i * 220, 0.95, 38, d));
    for (const [col, n] of [[c, 170], ["#9ec8ff", 130], ["#ffffff", 80]]) this.burst(x, y, col, n, 1500, { kind: "streak", life: rand(0.8, 1.5), size: 20 });
    this.play(1.3, (g, p) => {
      dot(g, x, y, 720 * easeOut(p), c, (1 - p) * 0.9);
      drawSeal(g, x, y, 420 * easeOut(p), c, "滅", p * 1.4, 1 - p);
      g.globalAlpha = (1 - p) ** 2;
      const beam = 150 * (1 - p);
      const grad = g.createLinearGradient(x - beam, 0, x + beam, 0);
      grad.addColorStop(0, rgba(c, 0));
      grad.addColorStop(0.5, "#fff");
      grad.addColorStop(1, rgba(c, 0));
      g.fillStyle = grad;
      g.fillRect(x - beam, 0, beam * 2, this.H);
    });
  }

  parry(side) {
    const { x, y } = this.target(side);
    this.flash("#ffd98a", 0.45, 0.2);
    this.shake(12);
    this.ring(x, y, "#ffffff", 380, 0.5, 26);
    this.burst(x, y, "#ffd98a", 90, 1000, { kind: "streak" });
    this.play(0.6, (g, p) => drawSeal(g, x, y, 150 + 170 * easeOut(p), "#ffd98a", "反", -p * 2, 1 - p));
    this.text("完美反擊！", x, y - 90, { size: 74, color: "#ffe9b8", tilt: -0.07, dur: 1.2 });
  }

  clash(event, skills) {
    const x = this.W * lerp(0.3, 0.7, event.at), y = this.H * 0.45;
    const [a, b] = event.skills.map((id) => skills[id]);
    this.flash("#ffffff", 0.35, 0.18);
    this.shake(16);
    for (const s of [a, b]) this.burst(x, y, s.color, 60, 820, { kind: "streak" });
    this.ring(x, y, "#ffffff", 300, 0.45, 20);
    const won = event.winner < 0 ? null : [a, b][event.winner];
    const label = won ? `${won.kanji}剋${(won === a ? b : a).kanji}` : "相互抵消";
    this.text(label, x, y - 60, { size: 62, color: won?.color ?? "#ffffff", dur: 1.2 });
  }

  heal(side, amount, color) {
    const { x, y } = this.target(side);
    this.spawn(70, () => ({ x: x + rand(-190, 190), y: y + rand(40, 260), vx: rand(-30, 30), vy: rand(-330, -110), color: Math.random() < 0.3 ? "#ffd1ea" : color, kind: Math.random() < 0.5 ? "petal" : "glow", life: rand(0.8, 1.7), size: rand(8, 20), drag: 0.4 }));
    this.play(1.1, (g, p) => {
      g.save();
      g.translate(x, this.H * 0.86);
      g.scale(1, 0.3);
      drawSeal(g, 0, 0, 280 * easeOut(clamp(p * 2)), color, "", p * 2, 1 - p);
      g.restore();
    });
    this.text(amount ? `+${amount}` : "體力全滿", x, y - 50, { size: 72, color, dur: 1.2, rise: 110 });
  }

  shieldBreak(side) {
    const { x, y } = this.target(side);
    this.burst(x, y, "#ffd98a", 80, 720, { kind: "shard", size: 24, grav: 700, life: 1.2 });
    this.shake(14);
    this.text("護盾碎裂！", x, y - 80, { size: 62, color: "#ff9a6b", dur: 1.2 });
  }

  knockout(side) {
    const { x, y } = this.target(side);
    this.flash("#ffffff", 0.9, 0.5);
    this.shake(34);
    [0, 0.15, 0.3].forEach((d) => this.ring(x, y, "#ffffff", 700, 0.9, 30, d));
    this.burst(x, y, "#ffdf9e", 220, 1300, { kind: "streak", life: 1.2 });
  }

  // 持續狀態：聚氣、護盾、燃燒、冰緩、奧義集滿
  aura(g, side, f, hand, dt) {
    const c = this.target(side), t = this.time;
    if (f.charging) {
      this.spawn(4, () => {
        const a = rand(0, TAU), r = rand(130, 240);
        return { x: hand.x + Math.cos(a) * r, y: hand.y + Math.sin(a) * r, vx: -Math.cos(a) * r * 2.2, vy: -Math.sin(a) * r * 2.2, color: side ? "#7fe9e0" : "#ffc48a", kind: "streak", life: 0.42, size: 8, drag: 0 };
      });
      dot(g, hand.x, hand.y, 80 + Math.sin(t * 22) * 14, side ? "#7fe9e0" : "#ffc48a", 0.45);
    }
    if (f.shield) {
      const pulse = 1 + Math.sin(t * 9) * 0.02;
      drawSeal(g, c.x, c.y, 235 * pulse, "#ffd98a", "盾", t * 0.7, 0.7);
      drawSeal(g, c.x, c.y, 180 * pulse, "#fff3d0", "", -t * 1.2, 0.3);
      dot(g, c.x, c.y, 330, "#ffc861", 0.13);
    }
    if (f.burn) this.spawn(3, () => ({ x: c.x + rand(-110, 110), y: c.y + rand(20, 200), vy: rand(-260, -90), color: Math.random() < 0.4 ? "#ffc14d" : "#ff6a2b", life: rand(0.3, 0.7), size: rand(10, 26) }));
    if (f.slow) this.spawn(1.4, () => ({ x: c.x + rand(-190, 190), y: c.y - rand(60, 240), vy: rand(40, 120), vx: rand(-20, 20), color: "#a9ecff", kind: "shard", life: rand(0.7, 1.4), size: rand(4, 10), drag: 0 }));
    if (f.rage >= 100) this.spawn(2, () => ({ x: c.x + rand(-230, 230), y: this.H + 10, vy: rand(-520, -200), color: Math.random() < 0.5 ? "#ff5fb0" : "#9d7bff", kind: "streak", life: rand(0.5, 1.1), size: 10, drag: 0.2 }));
  }

  // --- 每一格更新與繪製 ---
  update(dt) {
    this.time += dt;
    this.shakePower *= Math.exp(-dt * 7);
    this.dark += (this.darkTarget - this.dark) * Math.min(1, dt * 9);
    for (const p of this.particles) {
      p.life -= dt;
      const k = Math.exp(-p.drag * dt);
      p.vx *= k;
      p.vy = p.vy * k + p.grav * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.rot += p.spin * dt;
    }
    this.particles = this.particles.filter((p) => p.life > 0);
    for (const list of [this.timed, this.texts, this.flashes]) {
      for (const e of list) e.t += dt;
      for (let i = list.length - 1; i >= 0; i--) if (list[i].t >= list[i].dur) list.splice(i, 1);
    }
    if (this.cutin && (this.cutin.t += dt) >= this.cutin.dur) this.cutin = null;
    this.banners = this.banners.map((b) => (b && (b.t += dt) < b.dur ? b : null));
  }

  drawParticles(g) {
    g.globalCompositeOperation = "lighter";
    g.lineCap = "round";
    for (const p of this.particles) {
      const a = clamp(p.life / p.max);
      if (p.kind === "glow") {
        dot(g, p.x, p.y, p.size * (0.5 + a * 0.8), p.color, a);
      } else if (p.kind === "streak") {
        g.globalAlpha = a;
        g.strokeStyle = p.color;
        g.lineWidth = p.size * 0.26 * a + 0.6;
        g.beginPath();
        g.moveTo(p.x, p.y);
        g.lineTo(p.x - p.vx * 0.045, p.y - p.vy * 0.045);
        g.stroke();
      } else {
        g.save();
        g.globalAlpha = a;
        g.translate(p.x, p.y);
        g.rotate(p.rot);
        g.fillStyle = p.color;
        g.beginPath();
        if (p.kind === "petal") {
          g.ellipse(0, 0, p.size * 0.7, p.size * 0.32, 0, 0, TAU);
        } else {
          g.moveTo(p.size, 0); g.lineTo(-p.size * 0.4, p.size * 0.42); g.lineTo(-p.size * 0.6, -p.size * 0.3);
        }
        g.fill();
        g.restore();
      }
    }
    g.globalAlpha = 1;
    for (const e of this.timed) {
      if (e.t < 0) continue;
      g.save();
      e.draw(g, e.t / e.dur, e.t);
      g.restore();
    }
    g.globalCompositeOperation = "source-over";
  }

  // 文字畫在光暈之後，確保永遠看得清楚
  drawTexts(g) {
    if (this.cutin) {
      const { t, dur, draw } = this.cutin;
      g.save();
      draw(g, t / dur, t);
      g.restore();
    }
    this.banners.forEach((b, side) => b && this.drawBanner(g, b, side));
    for (const t of this.texts) {
      const p = t.t / t.dur, inn = easeOut(clamp(t.t / 0.14));
      const s = lerp(t.slam, 1, inn);
      g.save();
      g.globalAlpha = inn * clamp((1 - p) * 3);
      g.translate(t.x, t.y - t.rise * easeOut(p));
      g.rotate(t.tilt);
      g.scale(s, s);
      outlined(g, t.str, 0, 0, t.size, t.color);
      g.restore();
    }
  }

  drawBanner(g, { skill, t, dur }, side) {
    const { W, H } = this, dir = side ? -1 : 1;
    const inn = easeOut(clamp(t / 0.16)), out = clamp((t - dur + 0.25) / 0.25);
    const size = Math.min(70, W * 0.052), w = size * 5.6;
    const cx = W * (side ? 0.75 : 0.25) + (1 - inn) * -W * 0.4 * dir + out * out * 160 * dir;
    g.save();
    g.globalAlpha = inn * (1 - out);
    g.translate(cx, H * 0.725);
    g.rotate(-0.05);
    g.fillStyle = "rgba(10,7,20,.86)";
    g.beginPath();
    g.moveTo(-w / 2 - 26, size * 0.68); g.lineTo(-w / 2 + 14, -size * 0.68); g.lineTo(w / 2 + 26, -size * 0.68); g.lineTo(w / 2 - 14, size * 0.68);
    g.fill();
    g.fillStyle = skill.color;
    g.fillRect(-w / 2 - 10, size * 0.62, w * inn, 5);
    g.textAlign = "center";
    g.textBaseline = "middle";
    [...skill.name].forEach((c, i) => {
      const q = easeOut(clamp((t - i * 0.045) / 0.15));
      g.save();
      g.translate((i - 1.5) * size * 1.12, 0);
      g.scale(lerp(2.2, 1, q), lerp(2.2, 1, q));
      g.globalAlpha *= q;
      g.font = font(size);
      g.fillStyle = i === 0 ? skill.color : "#fff";
      g.fillText(c, 0, 0);
      g.restore();
    });
    g.restore();
  }

  drawFlashes(g) {
    for (const f of this.flashes) {
      g.globalAlpha = clamp(f.alpha * (1 - f.t / f.dur));
      g.fillStyle = f.color;
      g.fillRect(-100, -100, this.W + 200, this.H + 200);
    }
    g.globalAlpha = 1;
  }
}

export function outlined(g, str, x, y, size, color) {
  g.font = font(size);
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.lineJoin = "round";
  g.strokeStyle = "rgba(10,6,20,.92)";
  g.lineWidth = size * 0.2;
  g.strokeText(str, x, y);
  const grad = g.createLinearGradient(0, y - size / 2, 0, y + size / 2);
  grad.addColorStop(0.15, "#fff");
  grad.addColorStop(0.8, color);
  g.fillStyle = grad;
  g.fillText(str, x, y);
}
