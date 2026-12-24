// 入口：載入 Python、處理選單與輸入，每一格把資料交給 Python，再把結果畫出來。
import { Stage, handIcon } from "./stage.js";
import * as sound from "./sound.js";
import { openCamera, closeCamera, detect } from "./hands.js";

const PYODIDE = "https://cdn.jsdelivr.net/npm/pyodide@314.0.8/";
const PY_FILES = ["__init__", "gestures", "skills", "engine", "ai", "session"];
const KEYS = [
  { KeyQ: "one", KeyW: "two", KeyE: "three", KeyR: "horns", KeyA: "palm", KeyS: "fist", KeyD: "thumb", KeyF: "call" },
  { KeyU: "one", KeyI: "two", KeyO: "three", KeyP: "horns", KeyJ: "palm", KeyK: "fist", KeyL: "thumb", Semicolon: "call" },
];
const ROUND_NAMES = ["一", "二", "三", "四", "五", "六", "七", "八", "九"];

const $ = (q, root = document) => root.querySelector(q);
const frame = $("#frame"), video = $("#camera"), statusLine = $("#status");
const stage = new Stage($("#stage"));
const fx = stage.fx;
stage.video = video;

let py, skills = {}, templates = {}, state = null;
let screen = "menu", mode = "cpu", level = "normal", useCamera = true;
let paused = false, freeze = 0, slow = 0, pendingUltimate = null, readyTime = 0, starting = 0;
const pressed = [[], []];

// --- 載入 ---
async function loadPython() {
  const { loadPyodide } = await import(PYODIDE + "pyodide.mjs");
  const runtime = await loadPyodide({ indexURL: PYODIDE });
  const sources = await Promise.all(PY_FILES.map(async (name) => {
    const r = await fetch(`game/${name}.py`);
    if (!r.ok) throw new Error(`game/${name}.py ${r.status}`);
    return [name, await r.text()];
  }));
  runtime.FS.mkdirTree("/app/game");
  for (const [name, text] of sources) runtime.FS.writeFile(`/app/game/${name}.py`, text);
  runtime.runPython("import sys; sys.path.insert(0, '/app')");
  py = runtime.pyimport("game.session");
  ({ skills, templates } = JSON.parse(py.info()));
}

function say(text, error = false) {
  statusLine.textContent = text;
  statusLine.classList.toggle("error", error);
}

function setButtons(enabled) {
  document.querySelectorAll("[data-mode]").forEach((b) => (b.disabled = !enabled));
}

function buildGuide() {
  $("#guide").replaceChildren(...Object.values(skills).map((s) => {
    const el = document.createElement("div");
    el.style.setProperty("--c", s.color);
    el.innerHTML = `<canvas width="128" height="128"></canvas><b>${s.name}</b><small>${s.hint}</small>`;
    handIcon($("canvas", el), templates[s.gesture], s.color);
    return el;
  }));
}

function buildDecks() {
  const sides = mode === "versus" ? [0, 1] : [0];
  $("#skills").replaceChildren(...sides.map((side) => {
    const deck = document.createElement("div");
    deck.className = "deck" + (sides.length > 1 ? " compact" : "");
    deck.dataset.side = side;
    const keys = Object.fromEntries(Object.entries(KEYS[side]).map(([k, v]) => [v, k.replace("Key", "").replace("Semicolon", ";")]));
    for (const s of Object.values(skills)) {
      const chip = document.createElement("div");
      chip.className = "chip";
      chip.dataset.skill = s.id;
      chip.style.setProperty("--c", s.color);
      const cost = s.id === "ultimate" ? "奧義" : s.cost ? `靈力 ${s.cost}` : s.id === "shield" ? "持續消耗" : "恢復";
      chip.innerHTML = `<canvas width="96" height="96"></canvas><b>${sides.length > 1 ? s.kanji : s.name}</b><small>${useCamera ? cost : `按 ${keys[s.gesture]}`}</small>`;
      handIcon($("canvas", chip), templates[s.gesture], s.color);
      deck.append(chip);
    }
    return deck;
  }));
}

// --- 畫面切換 ---
function show(name) {
  screen = name;
  frame.dataset.screen = name;
  for (const id of ["menu", "ready", "result", "paused"]) $("#" + id).hidden = id !== name;
}

function toMenu() {
  paused = false;
  state = null;
  starting++;
  closeCamera(video);
  sound.music(false);
  fx.clear();
  stage.mode = "menu";
  stage.hands = [null, null];
  setButtons(true);
  say("");
  show("menu");
}

function cameraMessage(e) {
  return {
    NotAllowedError: "鏡頭被拒絕了。請在網址列旁允許使用鏡頭後再試一次，或把操作方式改成鍵盤。",
    NotFoundError: "找不到鏡頭。請接上鏡頭後再試一次，或把操作方式改成鍵盤。",
    NotReadableError: "鏡頭正被其他程式使用。請關掉其他視訊程式後再試一次。",
  }[e.name] ?? "手勢辨識載入失敗，請檢查網路後再試一次，或把操作方式改成鍵盤。";
}

async function choose(nextMode) {
  mode = nextMode;
  level = $("[name=level]:checked").value;
  useCamera = $("[name=input]:checked").value === "camera";
  sound.unlock();
  sound.play.click();
  if (!useCamera) return begin();
  const attempt = ++starting;
  setButtons(false);
  say("正在開啟鏡頭與手勢辨識，第一次需要下載約 20 MB…");
  try {
    await openCamera(video, mode === "versus" ? 2 : 1);
    if (attempt !== starting) return;
    say("");
    readyTime = 0;
    state = null;
    fx.clear();
    stage.mode = mode === "versus" ? "ready2" : "ready1";
    $("#readyHint").textContent = mode === "versus"
      ? "兩個人並排站，一人一邊，都舉起手掌。"
      : "離鏡頭大約一個手臂的距離，讓手完整出現在畫面裡。";
    show("ready");
  } catch (e) {
    console.error(e);
    closeCamera(video);
    say(cameraMessage(e), true);
  } finally {
    setButtons(true);
  }
}

function begin() {
  py.start(mode, level);
  fx.clear();
  freeze = slow = 0;
  pendingUltimate = null;
  paused = false;
  state = null;
  stage.mode = mode;
  stage.hands = [null, null];
  stage.hurt = [0, 0];
  buildDecks();
  const names = { cpu: ["你", `狐面術士・${{ easy: "簡單", normal: "普通", hard: "困難" }[level]}`], versus: ["一號玩家", "二號玩家"], practice: ["你", "練習對手"] }[mode];
  document.querySelectorAll(".player .name").forEach((el, i) => (el.textContent = names[i]));
  document.querySelectorAll(".player").forEach((el) => $(".ghost", el).style.setProperty("--v", 1));
  show("fight");
  sound.music(true);
}

function setPaused(value) {
  if (screen !== "fight") return;
  paused = value;
  $("#paused").hidden = !value;
  sound.music(!value);
  if (value) $("#paused .primary").focus();
}

// --- 事件演出 ---
function perform(e) {
  const s = skills[e.skill], { W, H } = stage;
  switch (e.type) {
    case "round":
      fx.text(mode === "practice" ? "自由練習" : `第${ROUND_NAMES[e.number - 1] ?? e.number}回合`, W / 2, H * 0.44, { size: 120, color: "#ffc56e", dur: 1.9, rise: 0 });
      sound.play.gong();
      break;
    case "fight":
      fx.text("開戰！", W / 2, H * 0.44, { size: 170, color: "#ff6a3c", dur: 1, rise: 0, slam: 3 });
      fx.ring(W / 2, H * 0.44, "#ffc56e", 700, 0.8, 30);
      fx.burst(W / 2, H * 0.44, "#ffb13d", 120, 1300, { kind: "streak" });
      fx.shake(14);
      sound.play.gong();
      break;
    case "cast": {
      const from = stage.handCenter(e.player);
      sound.play.cast(e.skill);
      if (e.skill === "ultimate") {
        fx.ultimateIntro(e.player, s);
        freeze = 1.35;
        pendingUltimate = { side: e.player, skill: s, from };
      } else {
        fx.cast(e.player, s, from);
      }
      break;
    }
    case "hit":
      fx.hit(e.player, s, e.damage, e.blocked, e.combo);
      if (e.blocked) {
        sound.play.block();
        if (e.skill === "ultimate") {
          fx.impact_ultimate(fx.target(e.player).x, fx.target(e.player).y, s.color);
          sound.play.bigHit();
        }
      } else {
        stage.hurt[e.player] = 1;
        freeze = Math.max(freeze, e.skill === "ultimate" ? 0.22 : 0.06);
        e.skill === "ultimate" ? sound.play.bigHit() : sound.play.hit(e.damage);
      }
      break;
    case "parry":
      fx.parry(e.player);
      fx.darkTarget = 0;
      freeze = Math.max(freeze, 0.16);
      sound.play.parry();
      break;
    case "clash":
      if (e.skills.includes("ultimate")) fx.darkTarget = 0;
      fx.clash(e, skills);
      freeze = Math.max(freeze, 0.08);
      sound.play.clash();
      break;
    case "shield": sound.play.shield(); break;
    case "shield_break": fx.shieldBreak(e.player); sound.play.break(); break;
    case "heal": fx.heal(e.player, e.amount, skills.heal.color); break;
    case "round_end":
      fx.darkTarget = 0;
      if (e.reason === "ko") {
        fx.knockout(e.winner === 0 ? 1 : 0);
        slow = 0.9;
        sound.play.bigHit();
      }
      fx.text(e.winner < 0 ? "平手" : e.reason === "ko" ? "擊破！" : "時間到", W / 2, H * 0.44, { size: 190, color: "#ff6a3c", dur: 2.6, rise: 0, slam: 3.4, tilt: -0.05 });
      break;
    case "match_end": finish(e.winner); break;
  }
}

function finish(winner) {
  sound.music(false);
  sound.play.gong();
  const solo = mode === "cpu", won = winner === 0;
  $("#result").classList.toggle("lose", solo && !won);
  $("#result h2").textContent = solo && !won ? "敗" : "勝";
  $("#result p").textContent = solo
    ? (won ? "你擊敗了狐面術士！" : "狐面術士獲勝。攻擊快打到你時才舉起手掌，就能完美反擊。")
    : `${won ? "一號" : "二號"}玩家獲勝！`;
  show("result");
  frame.dataset.screen = "result";
}

// --- HUD ---
function updateHud() {
  state.fighters.forEach((f, side) => {
    const el = $(`.player[data-side="${side}"]`), set = (q, v) => $(q, el).style.setProperty("--v", v);
    set(".hp .fill", f.hp / 100);
    set(".hp .ghost", f.hp / 100);
    set(".energy .fill", f.energy / 100);
    set(".rage .fill", f.rage / 100);
    $(".hp", el).classList.toggle("low", f.hp <= 25);
    $(".hp em", el).textContent = Math.ceil(f.hp);
    $(".rage", el).classList.toggle("full", f.rage >= 100);
    $(".wins", el).textContent = mode === "practice" ? "" : "●".repeat(f.wins) + "○".repeat(2 - f.wins);
    const deck = $(`.deck[data-side="${side}"]`);
    if (!deck) return;
    for (const chip of deck.children) {
      const s = skills[chip.dataset.skill];
      chip.style.setProperty("--cd", s.cooldown ? (f.cooldowns[s.id] ?? 0) / s.cooldown : 0);
      chip.classList.toggle("on", state.seen[side] === s.gesture);
      chip.classList.toggle("off", s.id === "ultimate" ? f.rage < 100 : s.id === "shield" ? f.broken : f.energy < s.cost);
    }
  });
  $("#time").textContent = mode === "practice" ? "∞" : Math.ceil(state.time);
  $("#round").textContent = mode === "practice" ? "練習" : `第 ${state.round} 回合`;
}

// --- 主迴圈 ---
const heldKeys = () => JSON.stringify(pressed.map((list) => list.at(-1) ?? null));
const aspect = () => (video.videoWidth || 4) / (video.videoHeight || 3);
const cameraHands = () => (useCamera ? JSON.stringify(detect(video)) : "[]");

function updateReady(dt) {
  const two = mode === "versus";
  const seen = JSON.parse(py.preview(dt, cameraHands(), heldKeys(), two, aspect()));
  const sides = two ? [0, 1] : [0];
  document.querySelectorAll(".checks span").forEach((el, i) => {
    const ok = seen.gestures[i] === "palm";
    el.textContent = !sides.includes(i) ? "" : `${two ? ["一號玩家", "二號玩家"][i] : "手勢"}：${ok ? "準備好了" : seen.gestures[i] ? "看到手了，請張開手掌" : "還沒看到手"}`;
    el.classList.toggle("ok", ok);
  });
  readyTime = sides.every((i) => seen.gestures[i] === "palm") ? readyTime + dt : 0;
  state = { seen: seen.gestures };
  stage.placeHands(seen.hands, seen.gestures, templates, dt);
  if (readyTime > 0.9) begin();
}

function updateFight(dt) {
  if (freeze > 0) {
    freeze -= dt;
    if (freeze <= 0 && pendingUltimate) {
      const { side, skill, from } = pendingUltimate;
      pendingUltimate = null;
      fx.darkTarget = 0.5;
      fx.cast(side, skill, from);
    }
    state.events = [];
    return;
  }
  const step = slow > 0 ? dt * 0.3 : dt;
  slow -= dt;
  state = JSON.parse(py.tick(step, cameraHands(), heldKeys(), aspect()));
  stage.placeHands(state.hands, state.seen, templates, dt);
  updateHud();
  state.events.forEach(perform);
}

let previous = performance.now(), average = 1 / 60;
function loop(now) {
  const real = (now - previous) / 1000, dt = Math.min(0.05, real);
  previous = now;
  if (real < 0.5) average += (real - average) * 0.03;
  fx.quality = average > 1 / 28 ? 0.35 : average > 1 / 42 ? 0.65 : 1;
  requestAnimationFrame(loop);
  if (paused) return;
  if (screen === "ready") updateReady(Math.min(0.3, real));
  else if (screen === "fight") updateFight(dt);
  stage.render(screen === "menu" ? null : state, skills, dt);
}

// --- 操作 ---
document.querySelectorAll("[data-mode]").forEach((b) => b.addEventListener("click", () => choose(b.dataset.mode)));
document.querySelectorAll("[data-action]").forEach((b) => b.addEventListener("click", () => {
  sound.play.click();
  ({ menu: toMenu, again: begin, resume: () => setPaused(false) })[b.dataset.action]();
}));
$("#pause").addEventListener("click", () => setPaused(true));
$("#sound").addEventListener("change", (e) => sound.setMuted(!e.target.checked));
$("#soft").checked = fx.soft = matchMedia("(prefers-reduced-motion: reduce)").matches;
$("#soft").addEventListener("change", (e) => (fx.soft = e.target.checked));
addEventListener("keydown", (e) => {
  if (e.code === "Escape") return setPaused(!paused);
  if (e.repeat || e.ctrlKey || e.metaKey) return;
  KEYS.forEach((map, side) => map[e.code] && pressed[side].push(map[e.code]));
});
addEventListener("keyup", (e) => KEYS.forEach((map, side) => (pressed[side] = pressed[side].filter((g) => g !== map[e.code]))));
addEventListener("blur", () => pressed.forEach((list) => (list.length = 0)));
document.addEventListener("visibilitychange", () => document.hidden && setPaused(true));

setButtons(false);
requestAnimationFrame(loop);
loadPython().then(() => {
  buildGuide();
  setButtons(true);
  say("");
  const words = Object.values(skills).map((s) => s.name + s.kanji).join("") + "第一二三四五回合開戰擊破平手時間到完美反擊護盾碎裂連相互抵消剋格擋體力全滿自由練習子丑寅卯辰巳午未申酉戌亥0123456789+-！";
  document.fonts.load('900 60px "Noto Serif TC"', words);
}).catch((e) => {
  console.error(e);
  say("Python 載入失敗，請檢查網路後重新整理頁面。", true);
});
