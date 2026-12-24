// 舞台：鏡頭畫面、狐面對手、手部骨架，以及最後的光暈合成。
import { Effects, drawSeal, rgba } from "./fx.js";

const TAU = Math.PI * 2;
const BONES = [[0, 1], [1, 2], [2, 3], [3, 4], [0, 5], [5, 6], [6, 7], [7, 8], [5, 9], [9, 10], [10, 11], [11, 12], [9, 13], [13, 14], [14, 15], [15, 16], [13, 17], [17, 18], [18, 19], [19, 20], [0, 17]];
const SLANT = 46;

// 把 21 個點畫成一隻手的剪影，用在技能圖示
export function handIcon(canvas, points, color) {
  const g = canvas.getContext("2d"), s = canvas.width;
  const xs = points.map((p) => p[0]), ys = points.map((p) => p[1]);
  const w = Math.max(...xs) - Math.min(...xs), h = Math.max(...ys) - Math.min(...ys);
  const k = (s * 0.74) / Math.max(w, h, 1.5);
  g.clearRect(0, 0, s, s);
  g.save();
  g.translate(s / 2 - ((Math.max(...xs) + Math.min(...xs)) / 2) * k, s / 2 - ((Math.max(...ys) + Math.min(...ys)) / 2) * k);
  g.scale(k, k);
  g.lineCap = g.lineJoin = "round";
  g.strokeStyle = g.fillStyle = color;
  g.lineWidth = 0.22;
  g.beginPath();
  [0, 2, 5, 9, 13, 17].forEach((i) => g.lineTo(...points[i]));
  g.closePath();
  g.fill();
  g.stroke();
  for (const finger of [[1, 2, 3, 4], [5, 6, 7, 8], [9, 10, 11, 12], [13, 14, 15, 16], [17, 18, 19, 20]]) {
    g.lineWidth = 0.27;
    g.strokeStyle = "rgba(12,8,24,.9)";
    g.beginPath();
    finger.forEach((i) => g.lineTo(...points[i]));
    g.stroke();
    g.lineWidth = 0.2;
    g.strokeStyle = color;
    g.stroke();
  }
  g.restore();
}

export class Stage {
  constructor(canvas) {
    this.canvas = canvas;
    this.g = canvas.getContext("2d");
    this.layer = document.createElement("canvas");
    this.lg = this.layer.getContext("2d");
    this.small = [0, 1].map(() => document.createElement("canvas"));
    this.fx = new Effects();
    this.hands = [null, null];
    this.hurt = [0, 0];
    this.video = null;
    this.mode = "menu";
    this.resize();
    addEventListener("resize", () => this.resize());
  }

  resize() {
    const aspect = Math.min(2.3, Math.max(1.25, innerWidth / innerHeight));
    const box = innerWidth / innerHeight > aspect ? [innerHeight * aspect, innerHeight] : [innerWidth, innerWidth / aspect];
    this.H = 720;
    this.W = Math.round(720 * aspect);
    this.k = Math.min(1080, Math.max(480, box[1] * Math.min(devicePixelRatio, 1.5))) / 720;
    for (const c of [this.canvas, this.layer]) {
      c.width = Math.round(this.W * this.k);
      c.height = Math.round(this.H * this.k);
    }
    const frame = this.canvas.parentElement.style;
    frame.width = box[0] + "px";
    frame.height = box[1] + "px";
    frame.setProperty("--u", box[1] / 720 + "px");
    this.small.forEach((c, i) => {
      c.width = Math.ceil(this.layer.width / (i ? 16 : 5));
      c.height = Math.ceil(this.layer.height / (i ? 16 : 5));
    });
    this.fx.W = this.W;
    this.fx.H = this.H;
    this.night = this.paintNight([0.24, 0.76]);
    this.menuNight = this.paintNight([0.5]);
  }

  region(side) {
    if (["versus", "ready1", "ready2"].includes(this.mode)) return { x: 0, w: this.W };
    return side ? { x: this.W * 0.46, w: this.W * 0.54 } : { x: 0, w: this.W * 0.54 };
  }

  // 鏡頭座標（0 到 1，已鏡像）換算成舞台座標；畫面會裁切填滿，所以要用同一套算法
  toStage([x, y], side) {
    const r = this.region(side), vw = this.video?.videoWidth || 640, vh = this.video?.videoHeight || 480;
    const s = Math.max(r.w / vw, this.H / vh);
    return [r.x + r.w / 2 + (x - 0.5) * vw * s, this.H / 2 + (y - 0.5) * vh * s];
  }

  restHand(side) {
    return this.mode === "cpu" || this.mode === "practice"
      ? (side ? [this.W * 0.635, this.H * 0.66] : [this.W * 0.3, this.H * 0.66])
      : [this.W * (side ? 0.72 : 0.28), this.H * 0.66];
  }

  // 決定每位玩家的手畫在哪裡：看得到真手就用真手，否則用示範手勢
  placeHands(live, gestures, templates, dt) {
    for (const side of [0, 1]) {
      let points = null;
      if (live[side]) {
        points = live[side].map((p) => this.toStage(p, side));
      } else if (gestures[side]) {
        const [x, y] = this.restHand(side), flip = side ? -1 : 1;
        points = templates[gestures[side]].map(([a, b]) => [x + a * 88 * flip, y + b * 88]);
      }
      const old = this.hands[side];
      if (points && old) {
        const k = Math.min(1, dt * 26);
        points = points.map((p, i) => [old[i][0] + (p[0] - old[i][0]) * k, old[i][1] + (p[1] - old[i][1]) * k]);
      }
      this.hands[side] = points;
    }
  }

  handCenter(side) {
    const h = this.hands[side];
    if (!h) {
      const [x, y] = this.restHand(side);
      return { x, y: y - 60 };
    }
    const x = (h[0][0] + h[9][0]) / 2, y = (h[0][1] + h[9][1]) / 2;
    const solo = this.mode === "cpu" || this.mode === "practice";
    return { x: solo && side === 0 ? Math.max(40, Math.min(this.W * 0.45, x)) : x, y };
  }

  paintNight(moons) {
    const c = document.createElement("canvas");
    c.width = this.W;
    c.height = this.H;
    const g = c.getContext("2d"), { W, H } = this;
    const sky = g.createLinearGradient(0, 0, 0, H);
    sky.addColorStop(0, "#0a0c22");
    sky.addColorStop(0.6, "#2a1540");
    sky.addColorStop(1, "#5a1f3d");
    g.fillStyle = sky;
    g.fillRect(0, 0, W, H);
    for (let i = 0; i < 160; i++) {
      g.fillStyle = `rgba(255,240,220,${Math.random() * 0.7})`;
      g.fillRect(Math.random() * W, Math.random() * H * 0.7, 1.6, 1.6);
    }
    for (const mx of moons.map((m) => m * W)) {
      const halo = g.createRadialGradient(mx, 290, 100, mx, 290, 420);
      halo.addColorStop(0, "rgba(255,150,120,.3)");
      halo.addColorStop(1, "rgba(255,120,120,0)");
      g.fillStyle = halo;
      g.fillRect(mx - 420, 0, 840, H);
      const moon = g.createRadialGradient(mx - 50, 240, 20, mx, 290, 210);
      moon.addColorStop(0, "#d9a283");
      moon.addColorStop(1, "#7d3a4c");
      g.fillStyle = moon;
      g.beginPath();
      g.arc(mx, 290, 200, 0, TAU);
      g.fill();
    }
    for (let layer = 0; layer < 3; layer++) {
      g.fillStyle = ["#33183f", "#1f0f2e", "#120a1e"][layer];
      g.beginPath();
      g.moveTo(0, H);
      for (let x = 0; x <= W; x += 12) g.lineTo(x, H * (0.72 + layer * 0.08) + Math.sin(x * 0.006 + layer * 2) * 42 + Math.sin(x * 0.021 + layer) * 14);
      g.lineTo(W, H);
      g.fill();
    }
    return c;
  }

  halfPath(g, side) {
    const { W, H } = this;
    g.beginPath();
    const edge = side ? W + 60 : -60;
    g.moveTo(edge, -60);
    g.lineTo(W / 2 + SLANT * 1.17, -60);
    g.lineTo(W / 2 - SLANT * 1.17, H + 60);
    g.lineTo(edge, H + 60);
    g.closePath();
  }

  drawSide(g, side, showVideo) {
    const { W, H, fx } = this;
    g.save();
    this.halfPath(g, side);
    g.clip();
    if (showVideo) {
      const r = this.region(side), v = this.video, s = Math.max(r.w / v.videoWidth, H / v.videoHeight);
      g.save();
      g.translate(r.x + r.w / 2, H / 2);
      g.scale(-s, s);
      g.drawImage(v, -v.videoWidth / 2, -v.videoHeight / 2);
      g.restore();
      g.globalCompositeOperation = "saturation";
      g.fillStyle = "rgba(128,128,128,.55)";
      g.fillRect(0, 0, W, H);
      g.globalCompositeOperation = "multiply";
      const tint = g.createLinearGradient(0, 0, 0, H);
      tint.addColorStop(0, side ? "#b4d6f0" : "#ffd6c8");
      tint.addColorStop(1, side ? "#4f86ab" : "#b0647f");
      g.fillStyle = tint;
      g.fillRect(0, 0, W, H);
      g.globalCompositeOperation = "source-over";
    } else {
      const drift = Math.sin(fx.time * 0.25) * 14;
      g.drawImage(this.mode === "menu" ? this.menuNight : this.night, drift - W * 0.03, -H * 0.03, W * 1.06, H * 1.06);
    }
    if (this.hurt[side] > 0) {
      g.fillStyle = `rgba(255,40,40,${this.hurt[side] * 0.4})`;
      g.fillRect(0, 0, W, H);
    }
    g.restore();
  }

  // 狐面術士：電腦對手
  drawFox(g, state) {
    const { fx } = this, t = fx.time, hurt = this.hurt[1];
    const x = this.W * 0.76 + (hurt > 0 ? Math.sin(t * 90) * 16 * hurt : 0), y = this.H * 0.4 + Math.sin(t * 1.7) * 10 + hurt * 16;
    g.save();
    g.translate(x, y);
    g.rotate(hurt * 0.14);
    for (const [i, color] of [[0, "#1c1236"], [1, "#120b24"]]) {   // 飄動的長袍
      g.fillStyle = color;
      g.beginPath();
      const w = 190 - i * 34;
      g.moveTo(-62, 20);
      g.bezierCurveTo(-w * 0.9, 70, -w, 220, -w - 40 + Math.sin(t * 2 + i) * 16, 440);
      for (let k = 0; k <= 6; k++) g.lineTo(-w - 40 + ((w + 40) * 2 * k) / 6, 440 - (k % 2) * 34 + Math.sin(t * 3 + k) * 9);
      g.bezierCurveTo(w, 220, w * 0.9, 70, 62, 20);
      g.fill();
    }
    g.strokeStyle = "#d9a441";
    g.lineWidth = 5;
    g.beginPath();
    g.moveTo(-58, 66); g.lineTo(0, 170); g.lineTo(58, 66);
    g.moveTo(0, 170); g.lineTo(0, 430);
    g.stroke();
    g.fillStyle = "#b3262f";
    g.fillRect(-92, 196, 184, 34);
    g.fillStyle = "#0d0819";                                       // 頭髮
    g.beginPath();
    g.ellipse(0, -14, 92, 100, 0, 0, TAU);
    g.fill();
    const mask = g.createLinearGradient(0, -90, 0, 90);
    mask.addColorStop(0, "#fffaf0");
    mask.addColorStop(1, "#e4d3c4");
    g.fillStyle = mask;
    g.beginPath();                                                 // 狐狸面具
    g.moveTo(0, 88);
    g.bezierCurveTo(-24, 78, -34, 48, -70, 16);
    g.bezierCurveTo(-84, -14, -80, -60, -76, -136);
    g.bezierCurveTo(-56, -112, -36, -84, -24, -72);
    g.quadraticCurveTo(0, -80, 24, -72);
    g.bezierCurveTo(36, -84, 56, -112, 76, -136);
    g.bezierCurveTo(80, -60, 84, -14, 70, 16);
    g.bezierCurveTo(34, 48, 24, 78, 0, 88);
    g.fill();
    g.fillStyle = "#c22b34";
    for (const s of [-1, 1]) {
      g.beginPath(); g.moveTo(s * 68, -108); g.lineTo(s * 38, -70); g.lineTo(s * 66, -58); g.fill();
      g.beginPath(); g.moveTo(s * 72, 4); g.quadraticCurveTo(s * 52, 12, s * 34, 34); g.quadraticCurveTo(s * 50, 8, s * 74, -8); g.fill();
      g.beginPath(); g.moveTo(s * 70, -8); g.quadraticCurveTo(s * 48, 2, s * 30, 20); g.quadraticCurveTo(s * 46, -4, s * 72, -20); g.fill();
    }
    g.beginPath(); g.ellipse(0, -46, 7, 17, 0, 0, TAU); g.fill();
    g.fillStyle = "#1a0c14";
    g.beginPath(); g.ellipse(0, 70, 9, 6, 0, 0, TAU); g.fill();
    const eye = state?.rage >= 100 ? "#ff5fb0" : state?.broken ? "#777777" : "#ffb13d";
    for (const s of [-1, 1]) {
      g.fillStyle = "#1a0c14";
      g.beginPath(); g.moveTo(s * 58, -34); g.quadraticCurveTo(s * 36, -32, s * 14, -6); g.quadraticCurveTo(s * 40, -4, s * 58, -34); g.fill();
      g.fillStyle = eye;
      g.shadowColor = eye;
      g.shadowBlur = 18;
      g.beginPath(); g.ellipse(s * 38, -18, 8, 5, -s * 0.5, 0, TAU); g.fill();
      g.shadowBlur = 0;
    }
    g.restore();
  }

  drawHand(g, side, skill) {
    const h = this.hands[side];
    if (!h) return;
    const color = skill?.color ?? "#cfd6e6", t = this.fx.time;
    const size = Math.hypot(h[9][0] - h[0][0], h[9][1] - h[0][1]);
    if (skill) {
      const c = this.handCenter(side);
      drawSeal(g, c.x, c.y, Math.min(190, Math.max(80, size * 1.75)), color, "", t * (side ? -1.4 : 1.4), 0.75);
    }
    g.lineCap = "round";
    for (const [w, c] of [[size * 0.09, rgba(color, 0.35)], [size * 0.045, "#ffffff"]]) {
      g.strokeStyle = c;
      g.lineWidth = Math.max(2, w);
      g.beginPath();
      for (const [a, b] of BONES) { g.moveTo(...h[a]); g.lineTo(...h[b]); }
      g.stroke();
    }
    g.fillStyle = color;
    for (const [x, y] of h) { g.beginPath(); g.arc(x, y, Math.max(3, size * 0.05), 0, TAU); g.fill(); }
  }

  render(state, skills, dt) {
    const { g, lg, fx, W, H, k } = this;
    const videoReady = this.video?.readyState >= 2 && this.mode !== "menu";
    const solo = this.mode === "cpu" || this.mode === "practice";
    fx.update(dt);
    this.hurt = this.hurt.map((v) => Math.max(0, v - dt * 2.6));
    const sx = (Math.random() - 0.5) * fx.shakePower * 2, sy = (Math.random() - 0.5) * fx.shakePower * 2;

    g.setTransform(k, 0, 0, k, sx * k, sy * k);
    if (this.mode === "ready1" && videoReady) {
      this.drawWide(g);
    } else {
      this.drawSide(g, 0, videoReady);
      this.drawSide(g, 1, videoReady && !solo);
    }
    if (solo) {
      g.save();
      this.halfPath(g, 1);
      g.clip();
      this.drawFox(g, state?.fighters?.[1]);
      g.restore();
    }
    if (fx.dark > 0.01) {
      g.fillStyle = `rgba(5,2,14,${fx.dark})`;
      g.fillRect(-60, -60, W + 120, H + 120);
    }

    // 發光物件畫在獨立圖層，縮小後再放大疊回去，就會產生光暈
    lg.setTransform(1, 0, 0, 1, 0, 0);
    lg.clearRect(0, 0, this.layer.width, this.layer.height);
    lg.setTransform(k, 0, 0, k, sx * k, sy * k);
    lg.globalCompositeOperation = "lighter";
    if (this.mode !== "menu" && this.mode !== "ready1") this.drawDivider(lg);
    if (this.mode === "menu") this.drawMenuSeals(lg, skills);
    const seen = state?.seen ?? [];
    for (const side of [0, 1]) {
      const skill = Object.values(skills).find((s) => s.gesture === seen[side]);
      if (state?.fighters) fx.aura(lg, side, state.fighters[side], this.handCenter(side), dt);
      lg.save();
      if (solo) {                          // 單人模式：手不會畫到對手那一側
        this.halfPath(lg, side);
        lg.clip();
      }
      this.drawHand(lg, side, skill);
      lg.restore();
    }
    if (state?.projectiles) fx.projectiles(lg, state.projectiles, skills, dt);
    fx.drawParticles(lg);

    const [a, b] = this.small, ag = a.getContext("2d"), bg = b.getContext("2d");
    ag.clearRect(0, 0, a.width, a.height);
    ag.drawImage(this.layer, 0, 0, a.width, a.height);
    bg.clearRect(0, 0, b.width, b.height);
    bg.drawImage(a, 0, 0, b.width, b.height);
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.drawImage(this.layer, 0, 0);
    g.globalCompositeOperation = "lighter";
    g.globalAlpha = 0.42;
    g.drawImage(a, 0, 0, this.canvas.width, this.canvas.height);
    g.globalAlpha = 0.6;
    g.drawImage(b, 0, 0, this.canvas.width, this.canvas.height);
    g.globalAlpha = 1;
    g.globalCompositeOperation = "source-over";
    g.setTransform(k, 0, 0, k, 0, 0);
    fx.drawTexts(g);
    fx.drawFlashes(g);
  }

  // 單人準備畫面：用整個鏡頭畫面，方便調整位置
  drawWide(g) {
    const mode = this.mode;
    this.mode = "ready2";
    this.drawSide(g, 0, true);
    this.drawSide(g, 1, true);
    this.mode = mode;
  }

  drawDivider(g) {
    const { W, H, fx } = this;
    for (const [w, c] of [[14, "rgba(255,190,120,.25)"], [4, "#ffd9a0"]]) {
      g.strokeStyle = c;
      g.lineWidth = w;
      g.beginPath();
      for (let i = 0; i <= 24; i++) {
        const p = i / 24, off = Math.sin(p * 21 + fx.time * 7) * 3 + Math.sin(p * 57 - fx.time * 13) * 2;
        g.lineTo(W / 2 + SLANT * (1 - 2 * p) + off, H * p);
      }
      g.stroke();
    }
  }

  drawMenuSeals(g, skills) {
    const t = this.fx.time, list = Object.values(skills);
    drawSeal(g, this.W * 0.5, this.H * 0.42, 470, "#ff7a4a", "", t * 0.08, 0.32);
    drawSeal(g, this.W * 0.5, this.H * 0.42, 330, "#35d6c8", "", -t * 0.12, 0.22);
    if (list.length && Math.random() < 0.5) {
      const color = list[Math.floor(Math.random() * list.length)].color;
      this.fx.spawn(1, () => ({ x: Math.random() * this.W, y: this.H + 10, vy: -60 - Math.random() * 160, vx: (Math.random() - 0.5) * 40, color, life: 3 + Math.random() * 2, size: 4 + Math.random() * 10, drag: 0 }));
    }
  }
}

