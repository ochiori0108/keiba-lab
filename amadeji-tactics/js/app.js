const DEFAULT_SAMPLE_RACES = [
  {
    race_id: "SMP_09",
    place: "中山",
    race_name: "中山9R 南総S [サンプル]",
    course: "中山 芝1200m",
    time: "14:10",
    race_tags: ["サンプル", "混戦"],
    horses: [
      { umaban: 1, name: "アサクサグレース", jockey: "荻野極", odds_win: 4.5, odds_place: 1.8, course_rank: "A", jockey_rank: "S", tags: ["勝負ライン"] },
      { umaban: 2, name: "アメリカンマーチ", jockey: "小沢", odds_win: 6.8, odds_place: 2.4, course_rank: "A", jockey_rank: "A", tags: ["BEST+加速"] },
      { umaban: 3, name: "アンビバレント", jockey: "幸", odds_win: 9.1, odds_place: 2.9, course_rank: "B", jockey_rank: "A", tags: ["先行有利"] },
      { umaban: 4, name: "カウンターセブン", jockey: "河原田", odds_win: 11.4, odds_place: 3.5, course_rank: "B", jockey_rank: "B", tags: [] }
    ]
  },
  {
    race_id: "SMP_10",
    place: "阪神",
    race_name: "阪神10R 摩耶S [サンプル]",
    course: "阪神 ダ1800m",
    time: "15:00",
    race_tags: ["サンプル", "妙味"],
    horses: [
      { umaban: 5, name: "サンライズジパング", jockey: "鮫島駿", odds_win: 3.6, odds_place: 1.5, course_rank: "S", jockey_rank: "A", tags: ["軸安定"] },
      { umaban: 8, name: "ミッキーヌチバナ", jockey: "松山", odds_win: 7.4, odds_place: 2.5, course_rank: "A", jockey_rank: "S", tags: ["差し警戒"] },
      { umaban: 11, name: "カズペトシーン", jockey: "団野", odds_win: 12.8, odds_place: 3.8, course_rank: "B", jockey_rank: "B", tags: ["特注穴候補"] }
    ]
  },
  {
    race_id: "SMP_11",
    place: "中京",
    race_name: "中京11R 師走S [サンプル]",
    course: "中京 ダ1800m",
    time: "15:25",
    race_tags: ["サンプル", "ハンデ戦"],
    horses: [
      { umaban: 6, name: "ペプチドナイル", jockey: "藤岡佑", odds_win: 5.2, odds_place: 1.9, course_rank: "A", jockey_rank: "S", tags: ["実績上位"] },
      { umaban: 9, name: "ハギノアレグリアス", jockey: "岩田望", odds_win: 8.5, odds_place: 2.7, course_rank: "A", jockey_rank: "A", tags: ["好位差し"] },
      { umaban: 13, name: "ラインオブソウル", jockey: "坂井", odds_win: 15.6, odds_place: 4.4, course_rank: "B", jockey_rank: "A", tags: ["穴サイン"] }
    ]
  }
];
let races = [];
let curIdx = 0;
let axisMode = "single";
let curPlace = "中山";
let onlyPlay = false;
const raceDecisionLabels = { play: "やる", skip: "やらない", watch: "様子見" };
const raceDecisions = new Map();
const raceMarkOrder = typeof MARK_ORDER === "undefined" ? ["◎", "○", "▲", "△", "☆", "消"] : MARK_ORDER;
const raceMarkRank = new Map(raceMarkOrder.map((mark, index) => [mark, index]));
const raceMarkPriority = mark => raceMarkRank.get(mark) ?? raceMarkRank.size;
const compareRaceMarks = (a, b) => raceMarkPriority(a.mark) - raceMarkPriority(b.mark);
try {
  Object.entries(JSON.parse(localStorage.getItem("tyche_race_decisions") || "{}")).forEach(([id, value]) => {
    if (Object.hasOwn(raceDecisionLabels, value)) raceDecisions.set(id, value);
  });
} catch (_) {}
let sortByRank = false;
let activeTypes = ["ワイド", "3連複"];
let selTickets = new Set();
let copyMemo = "";
let bankroll = 20000;
let winStop = 5000;
let pnlLogs = [];
let lastAllocRows = [];
let raceResults = {};
try { raceResults = JSON.parse(localStorage.getItem("tyche_results") || "{}"); } catch (_) {}
function getRaceResult(r) {
  return raceResults[r.race_id] || r.result || null;
}
let _pendingResCtx = null;
function inputRaceResult(id, name) {
  _pendingResCtx = { id: id, name: name };
  const titleEl = document.getElementById("resModalTitle");
  const topEl = document.getElementById("resTopInput");
  const payEl = document.getElementById("resPayInput");
  const prev = (typeof raceResults !== "undefined" && raceResults && raceResults[id]) ? raceResults[id] : null;
  if (titleEl) titleEl.textContent = (name || "") + " の結果入力";
  if (topEl) {
    topEl.value = prev && prev.top3 ? (Array.isArray(prev.top3) ? prev.top3.join(",") : String(prev.top3)) : "";
    setTimeout(() => { topEl.focus(); topEl.select(); }, 30);
  }
  if (payEl) {
    payEl.value = prev && prev.payouts ? (Array.isArray(prev.payouts) ? prev.payouts.join(" / ") : String(prev.payouts)) : "";
  }
  openModal("raceResultModal");
}
function cancelRaceResultModal() {
  _pendingResCtx = null;
  closeModal("raceResultModal");
}
function submitRaceResultModal() {
  const ctx = _pendingResCtx;
  const topEl = document.getElementById("resTopInput");
  const payEl = document.getElementById("resPayInput");
  _pendingResCtx = null;
  closeModal("raceResultModal");
  if (!ctx || !topEl) return;
  const topStr = topEl.value.trim();
  if (!topStr) return;
  const payStr = payEl ? payEl.value.trim() : "";
  const top3 = topStr.split(/[,\s、/]+/).map(s => parseInt(s, 10)).filter(n => !isNaN(n));
  const payouts = payStr ? payStr.split(/[,\s、/]+/).map(s => s.trim()).filter(Boolean) : [];
  if (typeof raceResults === "undefined" || !raceResults) { window.raceResults = {}; }
  raceResults[ctx.id] = { top3: top3, topStr: topStr, payouts: payouts, payStr: payStr, updatedAt: Date.now() };
  try { localStorage.setItem("tyche_results", JSON.stringify(raceResults)); } catch (e) {}
  if (typeof renderAll === "function") renderAll();
}
function buildResultPodiumHtml(r, rankedList) {
  const res = getRaceResult(r);
  if (!res || !Array.isArray(res.top3) || res.top3.length < 3) return "";
  const medals = [
    { icon: "🥇", bg: "#fff1f2", bd: "#fecdd3" },
    { icon: "🥈", bg: "#fffbeb", bd: "#fde68a" },
    { icon: "🥉", bg: "var(--sub)", bd: "var(--accent-border)" }
  ];
  const cols = res.top3.slice(0, 3).map((uma, idx) => {
    const h = rankedList.find(x => x.umaban === uma) || { umaban: uma, name: uma + "番", pop: "-", aiRank: "-", mark: "" };
    const m = medals[idx];
    const rk = typeof h.aiRank === "number" ? h.aiRank : 99;
    const rkBadgeStyle = rk === 1 ? "background:#e11d48;color:#fff;" : (rk <= 3 ? "background:#f97316;color:#fff;" : "background:var(--border);color:var(--text-secondary);");
    const markTag = h.mark ? `<span style="margin-left:3px;font-weight:900;color:var(--accent);">(${h.mark})</span>` : "";
    return `<div style="background:${m.bg};border:1px solid ${m.bd};border-radius:12px;padding:10px 6px;text-align:center;min-width:0;">
      <div style="font-size:18px;line-height:1.1;margin-bottom:4px;">${m.icon}</div>
      <div style="font-size:14px;font-weight:900;color:var(--text);line-height:1.3;word-break:break-all;"><span style="display:inline-block;background:var(--text);color:#fff;border-radius:999px;padding:0 6px;font-size:12px;margin-right:3px;">${escapeHtml(h.umaban)}</span>${escapeHtml(h.name)}</div>
      <div style="font-size:12px;font-weight:700;color:var(--muted);margin:3px 0 6px;">${h.pop !== "-" ? h.pop + "人気" : ""}${markTag}</div>
      <span style="display:inline-block;font-size:12px;font-weight:900;padding:2px 9px;border-radius:999px;${rkBadgeStyle}">予測${h.aiRank}位</span>
    </div>`;
  }).join("");
  const p = res.payouts || {};
  const payRows = [];
  if (p.win) payRows.push(`<div style="display:flex;justify-content:space-between;padding:5px 0;border-bottom:1px solid var(--surface-muted);"><span><b style="color:var(--muted);margin-right:8px;">単勝</b>${escapeHtml(res.top3[0])}</span><b>${Number(p.win).toLocaleString()}円</b></div>`);
  if (Array.isArray(p.place) && p.place.length) {
    p.place.forEach((val, k) => { if (val) payRows.push(`<div style="display:flex;justify-content:space-between;padding:5px 0;border-bottom:1px solid var(--surface-muted);"><span><b style="color:var(--muted);margin-right:8px;">${k === 0 ? "複勝" : "  "}</b>${escapeHtml(res.top3[k] || "")}</span><b>${Number(val).toLocaleString()}円</b></div>`); });
  }
  if (p.quinella) payRows.push(`<div style="display:flex;justify-content:space-between;padding:5px 0;border-bottom:1px solid var(--surface-muted);"><span><b style="color:var(--muted);margin-right:8px;">馬連</b>${[res.top3[0], res.top3[1]].sort((a,b)=>a-b).join("-")}</span><b>${Number(p.quinella).toLocaleString()}円</b></div>`);
  if (Array.isArray(p.wide) && p.wide.length) {
    p.wide.forEach((w, k) => { payRows.push(`<div style="display:flex;justify-content:space-between;padding:5px 0;border-bottom:1px solid var(--surface-muted);"><span><b style="color:var(--muted);margin-right:8px;">${k === 0 ? "ワイド" : "   "}</b>${escapeHtml(w)}</span></div>`); });
  }
  const payHtml = payRows.length ? `<div style="margin-top:8px;padding:6px 10px;background:#fff;border:1px solid var(--border);border-radius:10px;font-size:14px;color:var(--text);">${payRows.join("")}</div>` : "";
  return `<div style="margin-top:10px;"><div style="display:grid;grid-template-columns:repeat(3,1fr);gap:6px;">${cols}</div>${payHtml}</div>`;
}
const escapeHtml = value => String(value ?? "").replace(/[&<>"']/g, char => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
})[char]);

function savedMarks(race) {
  try {
    return JSON.parse(localStorage.getItem("tyche_mk_" + race.race_id) || "{}") || {};
  } catch (_) { return {}; }
}

function storeMarks(race) {
  const marks = Object.fromEntries(race.horses.map(horse => [horse.umaban, horse.mark]));
  try { localStorage.setItem("tyche_mk_" + race.race_id, JSON.stringify(marks)); } catch (_) {}
}

function setRaceFeed(next) {
  const previous = races[curIdx];
  next.forEach(race => {
    const marks = savedMarks(race);
    race.horses.forEach(horse => {
      const mark = marks[horse.umaban];
      if (mark === "" || raceMarkRank.has(mark)) horse.mark = mark;
    });
  });
  const matched = previous ? next.findIndex(race => race.race_id === previous.race_id) : -1;
  const home = next.findIndex(race => race.place === "中山");
  if (matched < 0) selTickets.clear();
  races = next;
  curIdx = matched >= 0 ? matched : Math.max(0, home);
}
function seedInitialSelection() {
  if (!races.length) return;
  curIdx = 0;
  const r = races[0];
  curPlace = r.place || "中山";
  const hs = evaluateRace(r);
  const top2 = [...hs].sort((a, b) => b.p2 - a.p2).slice(0, 2);
  if (top2[0] && !r.horses.some(x => x.mark)) {
    const h1 = r.horses.find(x => x.umaban === top2[0].umaban);
    if (h1) h1.mark = "◎";
    if (top2[1]) {
      const h2 = r.horses.find(x => x.umaban === top2[1].umaban);
      if (h2) h2.mark = "○";
    }
  }
  selTickets.clear();
}
async function init() {
  try {
    bankroll = parseInt(localStorage.getItem("tyche_bank") || "20000", 10);
    winStop = parseInt(localStorage.getItem("tyche_stop") || "5000", 10);
    pnlLogs = JSON.parse(localStorage.getItem("tyche_pnl") || "[]");
  } catch (_) {}
  const bIn = document.getElementById("totalBankrollInput"); if (bIn) bIn.value = bankroll;
  const wIn = document.getElementById("winStopInput"); if (wIn) wIn.value = winStop;
  await refreshRaceFeed();
}

const PRIMARY_FEED_URL = "https://raw.githubusercontent.com/ochiori0108/keiba-lab/tyche-modern/amadeji-tactics/data/latest.json";
const LOCAL_FEED_URL = "./data/latest.json";
const latestFeedOverride = new URLSearchParams(location.search).get("src")?.trim();
let verificationMode = false;
let hideBelowHighEv = false;
let raceFeedRequest = 0;
function normalizeRaceFeed(raw) {
  const source = Array.isArray(raw) ? raw : Array.isArray(raw?.races) ? raw.races : [raw];
  if (!source.length) throw new Error("配信にレースがありません。");

  const text = value => typeof value === "string" ? value.trim() : "";
  const number = value => {
    const input = typeof value === "string" ? value.normalize("NFKC").trim() : value;
    if (typeof input !== "number" && (typeof input !== "string" || !/^[+-]?(?:\d+(?:\.\d+)?|\.\d+)$/.test(input))) return null;
    const parsed = Number(input);
    return Number.isFinite(parsed) ? parsed : null;
  };
  const odds = (value, range = false) => {
    const input = typeof value === "string" ? value.normalize("NFKC").trim().replace(/倍$/, "") : value;
    const quotes = range && typeof input === "string" ? input.split(/[-~〜～−–]/).map(number) : [number(input)];
    if (quotes.length > 2 || quotes.some(quote => quote === null || quote < 1 || quote > 1000000) || quotes[0] > quotes.at(-1)) return null;
    return quotes[0];
  };

  const next = source.map((race, index) => {
    if (!Array.isArray(race?.horses) || !race.horses.length || race.horses.length > 18) {
      throw new Error("出走馬は1〜18頭必要です。");
    }
    const name = text(race.race_name ?? race.raceName) || "名称未設定";
    const place = text(race.place ?? race.venue) || name.match(/^(札幌|函館|福島|新潟|東京|中山|中京|京都|阪神|小倉)/)?.[1] || "中央";
    const time = text(race.time ?? race.postTime) || "15:30";
    const id = race.race_id ?? race.raceId ?? race.id;
    const raceId = (typeof id === "number" ? String(id) : text(id))
      || JSON.stringify([race.date ?? "", place, race.raceNumber ?? index + 1, name, time]);

    const horseNumbers = race.horses.map(horse => number(horse?.umaban ?? horse?.number ?? horse?.num));
    const validNumber = value => Number.isInteger(value) && value >= 1 && value <= 18;
    const available = Array.from({ length: 18 }, (_, i) => i + 1).filter(value => !horseNumbers.includes(value));
    const seen = new Set();
    const entries = race.horses.map((horse, i) => {
      const value = horse ?? {};
      const recordedNumber = horseNumbers[i];
      const umaban = validNumber(recordedNumber) && !seen.has(recordedNumber) ? recordedNumber : available.shift();
      seen.add(umaban);
      const win = odds(value.odds_win ?? value.winOdds ?? value.odds);
      const place = odds(value.odds_place ?? value.placeOdds, true);
      const score = number(value.baseScore ?? value.score);
      const bonus = number(value.trackBonus ?? value.trackAdj);
      return {
        win, place,
        horse: {
          umaban, name: text(value.name) || `${umaban}番（馬名未確認）`, jockey: text(value.jockey) || "未確認",
          // エンジンへの入力だけ仮の単勝を渡し、欠損値は計算後に 0 へ戻す。
          odds_win: win ?? 1.1, odds_place: place,
          baseScore: score !== null && score >= 0 && score <= 1000000 ? score : null,
          trackBonus: bonus !== null && Math.abs(bonus) <= 1000000 ? bonus : 0,
          mark: raceMarkRank.has(value.mark) ? value.mark : "",
          tags: Array.isArray(value.tags) ? value.tags.filter(tag => typeof tag === "string") : [],
          course_rank: text(value.course_rank), jockey_rank: text(value.jockey_rank),
        },
        marketProb: number(value.marketProb), modelProb: number(value.modelProb), ev: number(value.ev),
      };
    });

    const normalized = normalizeRace({
      race_id: raceId, place, race_name: name, time,
      course: text(race.course) || [place, text(race.surface), race.distance ? `${race.distance}m` : ""].filter(Boolean).join(" "),
      race_tags: Array.isArray(race.race_tags) ? race.race_tags.filter(tag => typeof tag === "string") : [],
      horses: entries.map(entry => entry.horse),
    });
    normalized.result = race.result;

    // 配信元の確率・EVは保持し、盤面の評価は従来どおりエンジンで計算する。
    normalized.horses.forEach((horse, i) => {
      const { win, place, marketProb, modelProb, ev } = entries[i];
      Object.assign(horse, { marketProb, modelProb, ev, estimatedPlaceOdds: place === null && win !== null });
      if (win !== null) return;
      horse.odds_win = 0;
      horse.rawM = 0;
      horse.pop = "—";
      if (place === null) Object.assign(horse, { odds_place: 0, baseP3: 0, baseP2: 0 });
    });
    if (entries.some(entry => entry.win === null)) {
      const quoted = normalized.horses.filter(horse => horse.odds_win > 0).sort((a, b) => a.pop - b.pop);
      const marketTotal = quoted.reduce((total, horse) => total + horse.rawM, 0);
      normalized.horses.filter(horse => !horse.odds_win).forEach(horse => { horse.marketP1 = 0; });
      quoted.forEach((horse, i) => {
        horse.pop = i + 1;
        horse.marketP1 = horse.rawM / marketTotal * 100;
      });
    }
    const totalScore = normalized.horses.reduce((s, h) => s + (Number(h.score) > 0 ? Number(h.score) : 0), 0);
    if (totalScore > 0) { normalized.horses.forEach(h => { const sc = Number(h.score) > 0 ? Number(h.score) : 0; const wo = Number(h.odds_win) > 0 ? Number(h.odds_win) : 0; const cp = sc / totalScore; if (!(Number(h.modelProb) > 0)) h.modelProb = Number((cp * 100).toFixed(2)); if (!(Number(h.ev) > 0)) h.ev = wo > 0 ? Number((cp * wo).toFixed(2)) : 0; }); }
    normalized.maxEv = normalized.horses.reduce((m, h) => Math.max(m, Number(h.ev) || 0), 0);
    normalized.highEvCount = normalized.horses.filter(h => (Number(h.ev) || 0) >= 1.20).length;
    return normalized;
  });
  if (new Set(next.map(race => race.race_id)).size !== next.length) throw new Error("レースIDが重複しています。");
  return next;
}

async function refreshRaceFeed(source = latestFeedOverride || PRIMARY_FEED_URL) {
  const request = ++raceFeedRequest;
  const status = document.getElementById("latestRaceFeedStatus");
  const button = document.getElementById("refreshLatestRace");
  button.disabled = true;
  status.textContent = "最新データを読み込んでいます…";
  try {
    const url = new URL(source, document.baseURI);
    if (!["http:", "https:"].includes(url.protocol)) throw new Error("HTTP(S)の配信URLを指定してください。");
    const options = { cache: "no-store", signal: AbortSignal.timeout(10000) };
    let raw;
    let feedLabel = "EV Calibrator";
    try {
      const response = await fetch(url, options);
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      raw = await response.json();
    } catch (primaryError) {
      feedLabel = "ローカルフォールバック";
      const fallback = await fetch(new URL(LOCAL_FEED_URL, document.baseURI), options);
      if (!fallback.ok) throw new Error(`primary=${primaryError.message}; local=HTTP ${fallback.status}`);
      raw = await fallback.json();
    }
    const next = normalizeRaceFeed(raw);
    if (request !== raceFeedRequest) return false;
    setRaceFeed(next);
    const stamp = raw.updated_at ?? raw.updatedAt;
    status.textContent = `${feedLabel}: ${races.length}レースを読込${typeof stamp === "string" && stamp.trim() ? " ／ 配信 " + stamp.trim() : ""}`;
    renderAll();
    return true;
  } catch (error) {
    if (request !== raceFeedRequest) return false;
    if (!races.length) {
      setRaceFeed(normalizeRaceFeed(DEFAULT_SAMPLE_RACES));
      seedInitialSelection();
      renderAll();
      status.textContent = "最新データを取得できず、サンプルを表示中です。 " + error.message;
    } else {
      status.textContent = "更新できませんでした。現在の盤面を保持しています。 " + error.message;
    }
    return false;
  } finally {
    if (request === raceFeedRequest) button.disabled = false;
  }
}
document.getElementById("refreshLatestRace").addEventListener("click", () => refreshRaceFeed());
document.getElementById("evHighOnlyToggle")?.addEventListener("change", event => {
  hideBelowHighEv = event.target.checked;
  renderAll();
});
document.getElementById("evUnlockToggle")?.addEventListener("click", event => {
  const button = event.currentTarget;
  if (verificationMode) {
    verificationMode = false;
    button.setAttribute("aria-pressed", "false");
    button.textContent = "ロック一時解除（検証モード）";
    document.getElementById("evUnlockStatus").textContent = "強制ロックON";
    renderAll();
    return;
  }
  if (button.dataset.confirmed !== "true") {
    button.dataset.confirmed = "true";
    button.textContent = "もう一度押して解除を確認";
    document.getElementById("evUnlockStatus").textContent = "確認待ち（もう一度押してください）";
    return;
  }
  button.dataset.confirmed = "false";
  if (!window.confirm("検証モードではEV 1.00未満のロックを解除します。続行しますか？")) return;
  verificationMode = true;
  button.setAttribute("aria-pressed", "true");
  button.textContent = "検証モードを解除";
  document.getElementById("evUnlockStatus").textContent = "検証モードON（強制ロックOFF）";
  renderAll();
});
function autoFixTorigami() {
  if (!lastAllocRows.length) return;
  const totalUsed = lastAllocRows.reduce((a, b) => a + b.stake, 0);
  const badKeys = lastAllocRows.filter(r => Math.round(r.stake * r.odds) < totalUsed).map(r => r.key);
  if (!badKeys.length) return;
  if (selTickets.size > badKeys.length) {
    badKeys.forEach(k => selTickets.delete(k));
  } else {
    const sorted = [...lastAllocRows].sort((a, b) => a.odds - b.odds);
    if (sorted.length > 1) selTickets.delete(sorted[0].key);
  }
  renderAll();
}
function toggleBetType(t) {
  if (activeTypes.includes(t)) {
    if (activeTypes.length === 1) return;
    activeTypes = activeTypes.filter(x => x !== t);
  } else {
    if (activeTypes.length >= 3) {
      alert("複合買いは最大3券種までやで。どれか1つ外してから選んでな。");
      return;
    }
    activeTypes.push(t);
  }
  selTickets.clear();
  renderAll();
}
function toggleSort() {
  const race = races[curIdx] || races[0];
  if (!race) return;
  sortByRank = !sortByRank;
  renderHorseRanking(evaluateRace(race));
}
const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
const numberMotions = new Map();
const listSignatures = new WeakMap();
const pressAnimations = new Set();
const wholeNumber = new Intl.NumberFormat("ja-JP", { maximumFractionDigits: 0 });
const yen = value => wholeNumber.format(value) + "円";
const signedYen = value => (value > 0 ? "+" : "") + yen(value);
const pnlYen = value => (value === 0 ? "+" : "") + signedYen(value);

function stopNumberMotion(el) {
  const motion = numberMotions.get(el);
  if (motion) cancelAnimationFrame(motion.frame);
  numberMotions.delete(el);
}

function showBoardNumber(el, target, format, from) {
  const motion = numberMotions.get(el);
  if (motion?.target === target && !reducedMotion.matches) return;
  const current = from ?? (el.dataset.displayNumber === undefined ? null : Number(el.dataset.displayNumber));
  stopNumberMotion(el);
  const finalText = target === null ? "—" : format(target);
  const finish = () => {
    el.textContent = finalText;
    if (target === null) delete el.dataset.displayNumber;
    else el.dataset.displayNumber = target;
    numberMotions.delete(el);
  };
  if (reducedMotion.matches || target === null || current === null || current === target || !el.getClientRects().length) {
    finish();
    return;
  }

  const exact = document.createElement("span");
  exact.className = "motion-exact";
  exact.textContent = finalText;
  const visual = document.createElement("span");
  visual.setAttribute("aria-hidden", "true");
  visual.textContent = format(current);
  el.dataset.displayNumber = current;
  el.replaceChildren(visual, exact);
  const started = performance.now();
  const next = { target, finish, frame: 0 };
  function step(now) {
    const progress = Math.min((now - started) / 300, 1);
    if (progress === 1 || reducedMotion.matches) {
      finish();
      return;
    }
    const value = current + (target - current) * (1 - (1 - progress) ** 3);
    el.dataset.displayNumber = value;
    visual.textContent = format(value);
    next.frame = requestAnimationFrame(step);
  }
  numberMotions.set(el, next);
  next.frame = requestAnimationFrame(step);
}

function revealBoardCards(cards) {
  if (reducedMotion.matches) return;
  [...cards].filter(card => card.getClientRects().length).forEach((card, index) => {
    if (card.classList.contains("motion-rise")) return;
    card.style.setProperty("--rise-delay", Math.min(index * 25, 300) + "ms");
    card.classList.add("motion-rise");
  });
}

function revealBoardList(list, signature, animate = true) {
  const changed = listSignatures.get(list) !== signature;
  listSignatures.set(list, signature);
  if (changed && animate) revealBoardCards(list.children);
}

const pressSelector = "button:is(.primary-btn, .p-tab, .type-btn, .t-btn, .nav-item, .sb-nav-item, .mini-btn, .sb-btn, .candidate-ticket, .race-card)";
document.addEventListener("click", event => {
  const button = event.target.closest(pressSelector);
  if (reducedMotion.matches || !button || button.disabled) return;
  const { left, top, width, height } = button.getBoundingClientRect();
  if (!width || !height) return;
  const x = event.detail ? event.clientX - left : width / 2;
  const y = event.detail ? event.clientY - top : height / 2;
  const layer = document.createElement("span");
  layer.className = "motion-ripple";
  layer.setAttribute("aria-hidden", "true");
  Object.assign(layer.style, {
    left: left + "px", top: top + "px", width: width + "px", height: height + "px",
    borderRadius: getComputedStyle(button).borderRadius
  });
  layer.style.setProperty("--ripple-x", x + "px");
  layer.style.setProperty("--ripple-y", y + "px");
  layer.style.setProperty("--ripple-size", 2 * Math.hypot(width, height) + "px");
  document.body.append(layer);
  layer.addEventListener("animationend", () => layer.remove());
  window.setTimeout(() => layer.remove(), 350);

  // Ranking and filter actions can replace the tapped button during the same click.
  const action = button.getAttribute("onclick");
  requestAnimationFrame(() => {
    if (reducedMotion.matches) return;
    const next = button.isConnected ? button : [...document.querySelectorAll(pressSelector)]
      .find(el => action && el.getAttribute("onclick") === action);
    if (!next?.animate) return;
    const spring = next.animate([
      { scale: .96 }, { scale: 1 }
    ], { duration: 260, easing: "cubic-bezier(0.34, 1.56, 0.64, 1)" });
    pressAnimations.add(spring);
    const forget = () => pressAnimations.delete(spring);
    spring.finished.then(forget, forget);
  });
}, { capture: true, passive: true });

function clearRise(el) {
  el.classList.remove("motion-rise");
  el.style.removeProperty("--rise-delay");
}
for (const type of ["animationend", "animationcancel"]) {
  document.addEventListener(type, event => {
    if (event.animationName === "board-rise") clearRise(event.target);
  });
}
reducedMotion.addEventListener("change", () => {
  if (!reducedMotion.matches) return;
  numberMotions.forEach((motion, el) => {
    stopNumberMotion(el);
    motion.finish();
  });
  pressAnimations.forEach(animation => animation.cancel());
  document.querySelectorAll(".motion-rise").forEach(clearRise);
  document.querySelectorAll(".motion-ripple").forEach(el => el.remove());
});

function renderHorseRanking(horses, animate = true) {
  const winEv = horse => horse.evWin ?? horse.p1 / 100 * horse.odds_win;
  const byNumber = (a, b) => a.umaban - b.umaban;
  const ranked = [...horses].sort((a, b) => (winEv(b) || 0) - (winEv(a) || 0) || compareRaceMarks(a, b) || byNumber(a, b));
  const visibleHorses = hideBelowHighEv ? horses.filter(h => (winEv(h) || 0) >= 1.20) : horses;
  const shown = sortByRank ? [...visibleHorses].sort((a, b) => (winEv(b) || 0) - (winEv(a) || 0) || compareRaceMarks(a, b) || byNumber(a, b)) : [...visibleHorses].sort(byNumber);
  const label = sortByRank ? "期待値順" : "馬番順";
  const sortButton = document.getElementById("sortToggleBtn");
  sortButton.dataset.order = sortByRank ? "ev" : "number";
  sortButton.setAttribute("aria-label", "並び順を切り替え。現在は" + label);
  sortButton.title = sortButton.getAttribute("aria-label");
  const list = document.getElementById("horseCards");
    const highEv = value => Number.isFinite(value) && value >= 1.20;
  list.innerHTML = shown.map(h => {
    const win = winEv(h);
    const highlight = highEv(win) || highEv(h.evPlace);
    const cls = h.isTrap ? "is-trap" : (h.isGem ? "is-gem" : "");
    const [tone, label, description] = win >= 2
      ? ["gold", "🔥 超お宝・期待値◎", "オッズに対して勝率期待値が大幅に上振れ"]
      : win >= 1.2
        ? ["good", "✨ 妙味あり（狙い目）", "回収期待値がプラス圏の美味しいオッズ"]
        : win >= .85 || h.evPlace >= 1.15
          ? ["fair", "⚖️ 適正・相手候補", "極端な割高感なし・ヒモや軸の相手向き"]
          : h.pop <= 3
            ? ["warn", "⚠️ 危険な人気馬（妙味薄）", "人気先行でオッズと期待値が見合わない"]
            : ["low", "💤 妙味薄・見送り圏", "期待値不足のため積極的には狙いづらい"];
    const badges = (h.tags || []).map(tag => '<span class="tag">' + escapeHtml(tag) + '</span>');
    const lowEv = !Number.isFinite(win) || win < 1.00;
    const evBand = lowEv ? "ev-low" : (win < 1.20 ? "ev-amber" : "ev-high-band");
    const evBadge = lowEv ? "⛔ 買うなアラート（EV 1.00未満）" : (win < 1.20 ? "薄利圏（防衛枠のみ推奨）" : "期待値優位圏");
    const marks = raceMarkOrder.map(m => `<button type="button" class="mk-btn ${h.mark === m ? "active" : ""}" aria-pressed="${h.mark === m}"${lowEv && !verificationMode ? " disabled" : ""} onclick="tapMark(${h.umaban},'${m}')">${m}</button>`).join("");
    return `<article class="h-card ${cls}${highlight ? " is-high-ev" : ""} ${evBand}" data-horse-number="${h.umaban}">
      <div class="h-main">
        <span class="uma-no" aria-label="${h.umaban}番">${h.umaban}</span>
        <div class="h-identity"><div class="h-title">${escapeHtml(h.name)}</div><div class="h-jk">${escapeHtml(h.jockey)}（${h.pop}人気）</div></div>
        <div class="horse-value-actions">
          <span class="tyche-ev-pink-pill${win < 1 ? " is-low" : ""}${highEv(win) ? " ev-high" : ""}">EV ${Number.isFinite(win) ? win.toFixed(2) : "—"}</span>
          <span class="ev-band-badge">${evBadge}</span>
          <button type="button" class="mini-btn value-check-open" data-value-check="${h.umaban}">妙味チェック</button>
        </div>
      </div>
      <div class="jp-verdict-box verdict-${tone}">
        <div class="jp-verdict-main">${label}</div><div class="jp-verdict-sub">${description}</div>
      </div>
      <div class="jp-odds-strip">
        <span>単勝 <b>${h.odds_win.toFixed(1)}</b><small>倍</small></span>
        <span>複勝${h.estimatedPlaceOdds ? "（推定）" : ""} <b>${h.odds_place.toFixed(1)}</b><small>倍</small></span>
      </div>
      ${badges.length ? `<div class="tag-row mt-8">${badges.join("")}</div>` : ""}
      <div class="mark-row">${marks}</div>
    </article>`;
  }).join("");
  revealBoardList(list, [races[curIdx]?.race_id, ...shown.map(h => [h.umaban, highEv(winEv(h)), highEv(h.evPlace)])].join("|"), animate);
}
const valueCheck = document.getElementById("valueCheck");
const valueCheckRate = document.getElementById("valueCheckRate");
const valueCheckOdds = document.getElementById("valueCheckOdds");
const valueCheckPresets = {
  a: [35, 4],
  b: [15, 10],
  c: [30, 2.5]
};
const valueCheckNumber = new Intl.NumberFormat("ja-JP", { maximumFractionDigits: 2 });
let valueCheckInitial = null;

function updateValueCheck(activePreset) {
  const rate = valueCheckRate.valueAsNumber;
  const odds = valueCheckOdds.valueAsNumber;
  const expectedReturn = Math.round(rate * odds * 100) / 100;
  const breakEven = 100 / odds;
  const gap = rate - breakEven;
  const difference = expectedReturn - 100;
  const signed = (value, digits) => (value >= 0 ? "+" : "") + (digits === undefined ? valueCheckNumber.format(value) : value.toFixed(digits));
  const qualifies = expectedReturn >= 100;
  const returnText = valueCheckNumber.format(expectedReturn) + "円";
  const write = (key, text) => { document.getElementById("valueCheck" + key).textContent = text; };

  write("RateText", rate.toFixed(1) + "%");
  write("OddsText", odds.toFixed(1) + "倍");
  write("Return", returnText + "（" + valueCheckNumber.format(expectedReturn) + "%）");
  write("BreakEven", breakEven.toFixed(1) + "%");
  write("Gap", "想定との差 " + signed(gap, 1) + "pt");
  write("Verdict", qualifies ? "お買い得 / 買い" : "割高 / 見送り");
  write("ChartLabel", returnText);
  const judgement = expectedReturn === 100 ? "損益分岐ライン到達" : qualifies ? "損益分岐ライン突破" : "損益分岐ライン未達";
  write("Status", judgement + "（" + signed(difference) + "円 / 必要勝率 " + breakEven.toFixed(1) + "%）");
  valueCheck.dataset.tone = qualifies ? "good" : "low";

  const chart = document.getElementById("valueCheckChart");
  const scale = Math.ceil(Math.max(125, expectedReturn * 1.15) / 25) * 25;
  chart.style.setProperty("--expected-height", expectedReturn / scale * 100 + "%");
  chart.style.setProperty("--break-even-height", 100 / scale * 100 + "%");
  valueCheck.querySelectorAll("[data-value-preset]").forEach(button => {
    button.setAttribute("aria-pressed", String(button.dataset.valuePreset === activePreset));
  });
}

function setValueCheck(rate, odds, activePreset) {
  valueCheckRate.value = rate;
  valueCheckOdds.value = odds;
  updateValueCheck(activePreset);
}

document.getElementById("horseCards").addEventListener("click", event => {
  const trigger = event.target.closest("[data-value-check]");
  if (!trigger) return;
  const race = races[curIdx] || races[0];
  const horse = evaluateRace(race).find(item => item.umaban === Number(trigger.dataset.valueCheck));
  if (!horse) return;
  valueCheckInitial = [horse.p1, horse.odds_win];
  valueCheckOdds.max = Math.max(100, Math.ceil(horse.odds_win));
  document.getElementById("valueCheckTitle").textContent = horse.umaban + ". " + horse.name + "（単勝 " + horse.odds_win.toFixed(1) + "倍）";
  setValueCheck(...valueCheckInitial);
  valueCheck.showModal();
});
valueCheck.addEventListener("input", event => {
  if (event.target === valueCheckRate || event.target === valueCheckOdds) updateValueCheck();
});
valueCheck.addEventListener("click", event => {
  const button = event.target.closest("button");
  if (!button) return;
  const preset = button.dataset.valuePreset;
  if (preset) setValueCheck(...valueCheckPresets[preset], preset);
  else if (button.id === "valueCheckReset" && valueCheckInitial) setValueCheck(...valueCheckInitial);
  else if (button.dataset.rate) setValueCheck(Number(button.dataset.rate), valueCheckOdds.valueAsNumber);
  else if (button.dataset.odds) setValueCheck(valueCheckRate.valueAsNumber, Number(button.dataset.odds));
});


function renderSettlementScenarios(rows, used, horses) {
  const panel = document.getElementById("settlementScenarios");
  const previousMetrics = [...panel.querySelectorAll("[data-scenario-amount]")];
  const previousValues = previousMetrics.map(el => el.dataset.displayNumber === undefined ? null : Number(el.dataset.displayNumber));
  previousMetrics.forEach(stopNumberMotion);
  panel.classList.toggle("hidden", !rows.length);
  if (!rows.length) {
    panel.innerHTML = "";
    return;
  }
  const { single, topTwo, allTypes } = calculateBoardSettlements(rows, horses);
  const scenarios = [
    ["① 最小1点", single, "購入したうち1点だけが的中する着順での最小払戻"],
    ["② 1-2着系", topTwo, "3着が的中に絡まない着順で、単勝・馬連・馬単・ワイド1点を合算した最大払戻"],
    ["③ 全券種総取り", allTypes, "3着馬が的中に絡む着順で、実際に同時成立しうる組み合わせで合算した最大払戻"]
  ];
  panel.innerHTML = `<h3>決着パターン別着地シミュレーション</h3>
    <div class="metric-grid">${scenarios.map(([title, payout, note]) => {
      const net = payout === null ? null : payout - used;
      const outcome = net === null ? "none" : net < 0 ? "loss" : net > 0 ? "gain" : "even";
      return `<article class="scenario-card" data-outcome="${outcome}">
        <div class="scenario-heading"><h4>${title}</h4><span class="tag ${net === null ? "" : net < 0 ? "tag-danger" : "tag-good"}">${net === null ? "該当なし" : net < 0 ? "元本割れ" : net === 0 ? "収支均衡" : "プラス"}</span></div>
        <p>${note}</p>
        <div class="metric-grid"><div class="metric"><span>想定払戻</span><b data-scenario-amount></b></div>
        <div class="metric"><span>想定収支</span><b data-scenario-amount></b></div></div>
      </article>`;
    }).join("")}</div>`;
  const amounts = scenarios.flatMap(([, payout]) => [payout, payout === null ? null : payout - used]);
  panel.querySelectorAll("[data-scenario-amount]").forEach((el, index) => {
    showBoardNumber(el, amounts[index], index % 2 ? signedYen : yen, previousValues[index]);
  });
}
document.getElementById("placeTabs").addEventListener("click", event => {
  const tab = event.target.closest("[data-race-place]");
  if (tab) setPlace(tab.dataset.racePlace);
});
function setPlace(p) { curPlace = p; renderAll(); }
function togglePlayFilter() { onlyPlay = !onlyPlay; renderAll(); }
function positionRaceDecision(menu) {
  const { top, right, bottom } = menu.parentElement.querySelector(".race-decision-trigger").getBoundingClientRect();
  const viewHeight = document.documentElement.clientHeight;
  const gap = 6;
  const edge = 8;
  const below = viewHeight - bottom - gap - edge;
  const above = top - gap - edge;
  const opensBelow = below >= 146 || below >= above;
  menu.style.right = `${Math.max(edge, document.documentElement.clientWidth - right)}px`;
  menu.style.top = opensBelow ? `${bottom + gap}px` : "auto";
  menu.style.bottom = opensBelow ? "auto" : `${viewHeight - top + gap}px`;
  menu.style.maxHeight = `${Math.max(0, opensBelow ? below : above)}px`;
}
document.addEventListener("beforetoggle", event => {
  if (event.target.matches?.(".race-decision-menu") && event.newState === "open") {
    positionRaceDecision(event.target);
  }
}, true);
function repositionOpenRaceDecision(event) {
  const menu = document.querySelector(".race-decision-menu:popover-open");
  if (menu && (!(event.target instanceof Node) || !menu.contains(event.target))) positionRaceDecision(menu);
}
window.addEventListener("scroll", repositionOpenRaceDecision, { capture: true, passive: true });
window.addEventListener("resize", repositionOpenRaceDecision);

function changeRaceDecision(index, option) {
  const decision = option.value;
  if (!Object.hasOwn(raceDecisionLabels, decision)) return;
  const menu = option.closest(".race-decision-menu");
  const trigger = menu.parentElement.querySelector(".race-decision-trigger");
  menu.hidePopover();
  raceDecisions.set(races[index].race_id, decision);
  try {
    localStorage.setItem("tyche_race_decisions", JSON.stringify(Object.fromEntries(raceDecisions)));
  } catch (_) {}
  if (onlyPlay && decision !== "play") {
    renderAll();
    document.getElementById("racePlayFilter").focus({ preventScroll: true });
  } else {
    option.closest(".race-card").dataset.decision = decision;
    trigger.querySelector(".race-decision-value").textContent = raceDecisionLabels[decision];
    const previousOption = menu.querySelector('[aria-pressed="true"]');
    previousOption.setAttribute("aria-pressed", "false");
    previousOption.removeAttribute("autofocus");
    option.setAttribute("autofocus", "");
    option.setAttribute("aria-pressed", "true");
    trigger.focus({ preventScroll: true });
  }
}
function renderAllocationList(rows, budget, used) {
  document.getElementById("allocationList").innerHTML = rows.map(row => {
    const payout = Math.round(row.stake * row.odds);
    const underTotal = payout < used;
    return `<li class="allocation-ticket${underTotal ? " is-under-total" : ""}">
      <div class="allocation-pick">
        <div class="allocation-meta"><span class="tag">${row.role}</span><span>${row.odds.toFixed(1)}倍</span></div>
        <strong>${row.type} ${row.label}</strong>
      </div>
      <div class="allocation-money">
        <dl class="allocation-amounts">
          <dt>配分額</dt><dd>${yen(row.stake)}</dd>
          <dt>想定払戻</dt><dd class="allocation-payout">→ ${yen(payout)}</dd>
        </dl>
        ${underTotal ? '<div class="allocation-warning">総投資額割れ</div>' : ""}
      </div>
    </li>`;
  }).join("");
  document.getElementById("allocationBudget").textContent = yen(budget);
  document.getElementById("allocationUsed").textContent = yen(used);
}

function renderAll(animateRanking = true) {
  if (!races.length) return;
  const betTypes = (typeof ALL_BET_TYPES !== "undefined" && Array.isArray(ALL_BET_TYPES)) ? ALL_BET_TYPES : ["ワイド", "3連複", "馬連", "単勝"];
  const netPnl = pnlLogs.reduce((a, b) => a + b.diff, 0);
  showBoardNumber(document.getElementById("hdrBankroll"), bankroll + netPnl, yen);
  const pnlEl = document.getElementById("hdrPnl");
  showBoardNumber(pnlEl, netPnl, pnlYen);
  pnlEl.className = netPnl > 0 ? "pnl-plus" : (netPnl < 0 ? "pnl-minus" : "pnl-zero");
  const isWinStopped = netPnl >= winStop;
  const lockEl = document.getElementById("hdrLock");
  lockEl.textContent = isWinStopped ? "勝ち逃げ達成" : "稼働中";
  lockEl.className = isWinStopped ? "lock-pill stopped" : "lock-pill";
  const goalPercent = winStop > 0 ? Math.round(Math.max(0, netPnl) / winStop * 100) : null;
  document.getElementById("goalProgress").value = Math.min(goalPercent ?? 0, 100);
  showBoardNumber(document.getElementById("goalPercent"), goalPercent, value => Math.round(value) + "%");
  document.getElementById("goalAmount").textContent = winStop > 0 ? "目標 +" + winStop.toLocaleString() + "円" : "目標未設定";
  const preferredOrder = ["中山", "阪神", "中京", "東京", "京都", "新潟", "福島", "小倉", "札幌", "函館"];
  const presentPlaces = [...new Set(races.map(r => r.place).filter(Boolean))];
  const sortedPlaces = [...preferredOrder.filter(p => presentPlaces.includes(p)), ...presentPlaces.filter(p => !preferredOrder.includes(p))];
  if (curPlace !== "ALL" && !sortedPlaces.includes(curPlace) && sortedPlaces.length) curPlace = sortedPlaces[0];
  const placeBtns = sortedPlaces.map(p => `<button class="p-tab ${curPlace === p ? "active" : ""}" data-race-place="${escapeHtml(p)}">${escapeHtml(p)}</button>`).join("");
  const allBtn = `<button class="p-tab ${curPlace === "ALL" ? "active" : ""}" onclick="setPlace('ALL')">全場 (${races.length})</button>`;
  const playBtn = `<button id="racePlayFilter" class="p-tab ${onlyPlay ? "active" : ""}" aria-pressed="${onlyPlay}" onclick="togglePlayFilter()">やるのみ</button>`;
  document.getElementById("placeTabs").innerHTML = placeBtns + allBtn + playBtn;
  const raceList = document.getElementById("raceMatrix");
  raceList.innerHTML = races.map((r, i) => {
    if (curPlace !== "ALL" && r.place !== curPlace) return "";
    const hs = evaluateRace(r);
    const raceLocked = !hs.some(h => (h.evWin ?? 0) >= 1.00) && !verificationMode;
    const decision = raceLocked ? "skip" : (raceDecisions.get(r.race_id) || "watch");
    if (onlyPlay && decision !== "play") return "";
    const top = [...hs].sort((a, b) => (b.p2 * (b.isGem ? 1.2 : 1)) - (a.p2 * (a.isGem ? 1.2 : 1)) || compareRaceMarks(a, b) || a.umaban - b.umaban)[0];
    if (!top) return "";
    const isSel = i === curIdx;
    const options = Object.entries(raceDecisionLabels).map(([value, label]) =>
      `<button type="button" class="race-decision-option" value="${value}" aria-pressed="${decision === value}"${raceLocked ? " disabled" : ""}${decision === value ? " autofocus" : ""}
        onclick="changeRaceDecision(${i}, this)">${label}<span aria-hidden="true">✓</span></button>`).join("");
    return `<article class="race-card${isSel ? " is-selected" : ""}" data-race-index="${i}" data-decision="${decision}">
      <div class="race-heading">
        <div>
          <span class="eyebrow">${escapeHtml(r.time)}${r.course ? " ・ " + escapeHtml(r.course) : ""}</span>
          <button class="race-name race-open" type="button" id="raceOpen${i}" onclick="pickRace(${i})">${escapeHtml(r.race_name)}</button>
        </div>
        <div class="race-decision">
          <span id="raceDecision${i}">参加判断</span>
          <button class="race-decision-trigger" type="button" popovertarget="raceDecisionMenu${i}"
            aria-labelledby="raceOpen${i} raceDecision${i} raceDecisionValue${i}">
            <span class="race-decision-value" id="raceDecisionValue${i}">${raceDecisionLabels[decision]}</span>
          </button>
          <div id="raceDecisionMenu${i}" class="race-decision-menu" popover role="group"
            aria-labelledby="raceOpen${i} raceDecision${i}">${options}</div>
        </div>
      </div>
      ${raceLocked ? '<div class="race-lock-banner">EV不足・見送り推奨</div>' : ''}
      <span class="race-pick">
        <span><span class="eyebrow">AI評価 1位</span><strong>${top.umaban}. ${escapeHtml(top.name)}</strong></span>
        <span class="race-pick-odds"><span class="eyebrow">単勝目安</span><strong>${top.odds_win.toFixed(1)}<small>倍</small></strong></span>
      </span>
    </article>`;
  }).join("");
  revealBoardList(raceList, [...raceList.children].map(card => races[card.dataset.raceIndex].race_id).join("|"));
  if (onlyPlay && !raceList.children.length) {
    raceList.innerHTML = '<p class="race-empty">「やる」に設定したレースはありません。</p>';
  }
  const race = races[curIdx] || races[0];
  const horses = evaluateRace(race);
  document.getElementById("betRaceName").textContent = race.race_name;
  document.getElementById("betRaceCourse").textContent = `${race.course || ""} (${horses.length}頭)`;
  document.getElementById("betRaceTags").innerHTML = (race.race_tags || []).map(t => `<span class="tag">${escapeHtml(t)}</span>`).join("");
  const byOdds = horses.filter(horse => horse.odds_win > 0).sort((a, b) => a.odds_win - b.odds_win);
  const cw = document.getElementById("chaosWarn");
  if (cw) cw.classList.toggle("hidden", !(byOdds.filter(x => x.odds_win <= 5.0).length >= 3 && byOdds.slice(0, 3).every(x => x.mark === "消")));
  renderHorseRanking(horses, animateRanking);
  document.getElementById("betTypeBar").innerHTML = betTypes.map(t => `<button class="type-btn ${activeTypes.includes(t) ? "active" : ""}" onclick="toggleBetType('${t}')">${t}</button>`).join("");
  const allPools = generateAllPools(horses.filter(horse => horse.odds_win > 0), axisMode);
  if (!verificationMode) {
    Object.keys(allPools).forEach(type => {
      allPools[type] = allPools[type].filter(ticket => {
        const numbers = ticket.label.split(/[-/]/).map(Number).filter(Number.isFinite);
        return numbers.every(number => (horses.find(h => h.umaban === number)?.evWin ?? 0) >= 1.00);
      });
    });
  }
  const orderedTypes = betTypes.filter(t => activeTypes.includes(t));
  const availableKeys = new Set(orderedTypes.flatMap(type => (allPools[type] || []).slice(0, 8).map(ticket => ticket.key)));
  selTickets = new Set([...selTickets].filter(key => availableKeys.has(key)));
  if (!selTickets.size) {
    orderedTypes.forEach(t => (allPools[t] || []).slice(0, 2).forEach(c => selTickets.add(c.key)));
  }
  const pools = document.getElementById("dynamicPools");
  const focusedKey = pools.contains(document.activeElement) ? document.activeElement.dataset.ticketKey : null;
  pools.innerHTML = orderedTypes.map((type, index) => {
    const role = index === 0 && orderedTypes.length >= 2 ? "防衛枠・元本回収ライン" : "上振れ枠・目標回収ライン";
    const tickets = (allPools[type] || []).slice(0, 8);
    const rows = tickets.map(ticket => {
      const selected = selTickets.has(ticket.key);
      return `<li><button type="button" class="candidate-ticket" data-ticket-key="${ticket.key}" aria-pressed="${selected}" onclick="togTicket('${ticket.key}')">
        <span class="candidate-check" aria-hidden="true"></span>
        <strong>${ticket.label}</strong><span class="candidate-odds">${ticket.odds.toFixed(1)}倍</span>
      </button></li>`;
    }).join("");
    return `<section class="candidate-card" aria-labelledby="candidateType${index}">
      <div class="candidate-card-heading"><h3 id="candidateType${index}">${type}</h3><span>${role}</span></div>
      ${rows ? `<ul class="candidate-list">${rows}</ul>` : '<p class="candidate-empty">印を選ぶと候補が表示されます</p>'}
    </section>`;
  }).join("");
  if (focusedKey) {
    [...pools.querySelectorAll(".candidate-ticket")].find(button => button.dataset.ticketKey === focusedKey)?.focus({ preventScroll: true });
  }

  const flatCandidates = orderedTypes.flatMap(t => allPools[t] || []);
  const candidateCount = orderedTypes.reduce((count, type) => count + Math.min(8, (allPools[type] || []).length), 0);
  document.getElementById("betPoolSummary").textContent = candidateCount ? candidateCount + "件" : "印を選ぶと候補が表示されます";
  const active = flatCandidates.filter(c => selTickets.has(c.key));
  const rBudget = Math.max(1000, parseInt((document.getElementById("raceBudgetInput") || {}).value || "5000", 10));
  if (!active.length) {
    lastAllocRows = [];
    renderSettlementScenarios([], 0, horses);
    document.getElementById("betJudgeBanner").innerHTML = `<div class="banner banner-warn">下のランキング1位・2位…に印（◎○▲）を付けると買い目と配分が出るで</div>`;
    const synEl = document.getElementById("outSynOdds");
    synEl.textContent = "-";
    synEl.classList.remove("bet-kpi-warning");
    document.getElementById("outHitProb").textContent = "-";
    showBoardNumber(document.getElementById("outTargetRet"), null, yen);
    renderAllocationList([], rBudget, 0);
    copyMemo = "";
  } else {
    const defType = orderedTypes.length >= 2 ? orderedTypes[0] : null;
    const { rows, used, uncovered, unfunded } = allocateBoardTickets(active, rBudget, defType);
    const syn = 1 / rows.reduce((a, b) => a + (1 / b.odds), 0);
    const hitP = Math.min(0.88, rows.reduce((a, b) => a + b.prob, 0));
    const avgEv = syn * hitP;
    const tgtRet = Math.round(rBudget * Math.max(1.1, avgEv));
    const isSynTorigami = syn < 1.0;
    const synEl = document.getElementById("outSynOdds");
    synEl.textContent = syn.toFixed(2) + "倍";
    synEl.classList.toggle("bet-kpi-warning", isSynTorigami);
    document.getElementById("outHitProb").textContent = Math.round(hitP * 100) + "%";
    showBoardNumber(document.getElementById("outTargetRet"), tgtRet, yen);
    lastAllocRows = rows;
    renderSettlementScenarios(rows, used, horses);
    const hasRowTorigami = rows.some(r => Math.round(r.stake * r.odds) < used);
    const fixBtnHtml = (isSynTorigami || hasRowTorigami) ? ` <button class="mini-btn" onclick="autoFixTorigami()" style="background:#dc2626;color:#fff;border-color:#dc2626;margin-left:6px;">トリガミ自動調整</button>` : "";
    if (isSynTorigami || hasRowTorigami) {
      document.getElementById("betJudgeBanner").innerHTML = `<div class="banner banner-danger" style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:6px;"><span>トリガミ警戒：総投資（${used.toLocaleString()}円）割れの買い目があります</span>${fixBtnHtml}</div>`;
    } else if (avgEv < 1.0) {
      document.getElementById("betJudgeBanner").innerHTML = `<div class="banner banner-danger">この組み合わせは期待値割れです（買わない・見送り）</div>`;
    } else {
      document.getElementById("betJudgeBanner").innerHTML = `<div class="banner banner-ok">投資OK：複合買い（${orderedTypes.join("＋")}）自動配分</div>`;
    }
    if (uncovered || unfunded) {
      const warnings = [];
      if (uncovered) warnings.push("予算回収ライン未達の防衛枠 " + uncovered + "点");
      if (unfunded) warnings.push("予算内に収まらない未配分 " + unfunded + "点");
      const warning = document.createElement("p");
      warning.className = "banner banner-warn";
      warning.textContent = warnings.join("／");
      document.getElementById("betJudgeBanner").append(warning);
    }
    renderAllocationList(rows, rBudget, used);
    const marks = [...horses].filter(horse => raceMarkRank.has(horse.mark))
      .sort((a, b) => compareRaceMarks(a, b) || a.umaban - b.umaban);
    const markLine = marks.map(horse => horse.mark + horse.umaban + " " + horse.name).join(" ／ ");
    const horseByNumber = new Map(horses.map(horse => [horse.umaban, horse]));
    const ticketRank = row => row.label.split(/[-→]/).map(Number)
      .map(number => raceMarkPriority(horseByNumber.get(number)?.mark)).sort((a, b) => a - b);
    const memoRows = [...rows].sort((a, b) => {
      const typeOrder = orderedTypes.indexOf(a.type) - orderedTypes.indexOf(b.type);
      if (typeOrder) return typeOrder;
      const first = ticketRank(a), second = ticketRank(b);
      return first.reduce((order, rank, i) => order || rank - second[i], 0);
    });
    copyMemo = "【TYCHE】" + race.race_name + " (" + orderedTypes.join("+") + ")\n"
      + (markLine ? "印 " + markLine + "\n" : "")
      + memoRows.map(r => r.type + " " + r.label + " : " + r.stake + "円").join("\n")
      + "\n計 " + used + "円 (合成" + syn.toFixed(2) + "倍)";
  }
  document.getElementById("pnlAlert").innerHTML = isWinStopped ? `<div class="banner banner-warn">本日の勝ち逃げライン（+${winStop.toLocaleString()}円）に到達しました。無理な追加投資はストップ推奨。</div>` : `<div class="banner banner-ok">残り軍資金：${(bankroll + netPnl).toLocaleString()}円（目標まであと ${Math.max(0, winStop - netPnl).toLocaleString()}円）</div>`;
  const pnlRaces = curPlace === "ALL" ? races : races.filter(r => r.place === curPlace);
  let doneCnt = 0, winHitCnt = 0, placeHitCnt = 0;
  const pnlCardsHtml = pnlRaces.map(r => {
    const rec = pnlLogs.find(x => x.id === r.race_id);
    const hsEval = evaluateRace(r);
    const rkList = [...hsEval].sort((a, b) => ((b.mark === "消" ? -999 : b.p2) + (b.isGem ? 12 : 0) - (b.isTrap ? 15 : 0)) - ((a.mark === "消" ? -999 : a.p2) + (a.isGem ? 12 : 0) - (a.isTrap ? 15 : 0)) || compareRaceMarks(a, b) || a.umaban - b.umaban);
    rkList.forEach((h, idx) => { h.aiRank = idx + 1; });
    const res = getRaceResult(r);
    if (res && Array.isArray(res.top3) && res.top3.length >= 3) {
      doneCnt++;
      const top1Uma = rkList[0] ? rkList[0].umaban : -1;
      if (res.top3[0] === top1Uma) winHitCnt++;
      if (res.top3.slice(0, 3).includes(top1Uma)) placeHitCnt++;
    }
    const podiumHtml = buildResultPodiumHtml(r, rkList);
    const index = races.indexOf(r);
    const bd = rec ? (rec.diff >= 0 ? "var(--accent-border)" : "#fecdd3") : "var(--border-strong)";
    const badgeStyle = rec ? (rec.diff >= 0 ? "background:var(--accent);color:#fff;" : "background:#e11d48;color:#fff;") : (podiumHtml ? "background:var(--text);color:#fff;" : "background:var(--surface-muted);color:var(--muted);");
    const badgeTxt = rec ? `${rec.diff >= 0 ? "+" : ""}${rec.diff.toLocaleString()}円` : (podiumHtml ? "結果確定" : "未確定");
    return `<div class="result-card" style="--result-accent:${bd}">
      <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:8px;">
        <div><div style="font-size:12px;font-weight:700;color:var(--muted);">${escapeHtml(r.time)} ${escapeHtml(r.course)}</div><div style="font-size:17px;font-weight:900;color:var(--text);line-height:1.3;">${escapeHtml(r.race_name)}</div></div>
        <span style="font-size:13px;font-weight:800;padding:4px 10px;border-radius:999px;white-space:nowrap;flex-shrink:0;${badgeStyle}">${badgeTxt}</span>
      </div>
      ${podiumHtml}
      <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:6px;margin-top:10px;">
        <button type="button" onclick="inputRaceResult(races[${index}].race_id,races[${index}].race_name)" style="font-size:14px;font-weight:800;padding:10px 4px;border-radius:10px;border:1px solid var(--border-strong);background:#fff;color:var(--text);cursor:pointer;">🏆 結果入力</button>
        <button type="button" onclick="recordPnl(races[${index}].race_id,races[${index}].race_name,1)" style="font-size:14px;font-weight:800;padding:10px 4px;border-radius:10px;border:1px solid var(--accent-border);background:var(--accent-bg);color:var(--accent-deep);cursor:pointer;">🎯 的中</button>
        <button type="button" onclick="recordPnl(races[${index}].race_id,races[${index}].race_name,-1)" style="font-size:14px;font-weight:800;padding:10px 4px;border-radius:10px;border:1px solid var(--border-strong);background:var(--surface-muted);color:var(--text-secondary);cursor:pointer;">✕ ハズレ</button>
      </div>
    </div>`;
  }).join("");
  const statBarHtml = doneCnt > 0 ? `<div class="performance-grid">${[
    ["予測1位の勝率", winHitCnt], ["予測1位の複勝率", placeHitCnt]
  ].map(([label, hits]) => {
    const percent = Math.round(hits / doneCnt * 100);
    return `<div class="performance-card"><span class="eyebrow">${label}</span>
      <div class="performance-value"><b>${percent}%</b><span>${hits} / ${doneCnt} レース</span></div>
      <progress class="board-progress" max="100" value="${percent}" aria-label="${label}"></progress></div>`;
  }).join("")}</div>` : "";
  document.getElementById("raceResultList").innerHTML = statBarHtml + pnlCardsHtml;
}
function pickRace(i) { curIdx = i; selTickets.clear(); switchTab("bet"); renderAll(); }
function tapMark(uma, mk) {
  const r = races[curIdx];
  const h = r.horses.find(x => x.umaban === uma);
  if (!h || !raceMarkRank.has(mk)) return;
  const evaluated = evaluateRace(r).find(item => item.umaban === uma);
  if (!verificationMode && (evaluated?.evWin ?? 0) < 1.00) return;
  const getMarkButton = () => [...document.querySelectorAll(`[data-horse-number="${uma}"] .mk-btn`)]
    .find(button => button.textContent === mk);
  const previous = getMarkButton();
  const top = previous?.getBoundingClientRect().top;
  const wasFocused = previous === document.activeElement;
  h.mark = (h.mark === mk) ? "" : mk;
  storeMarks(r);
  selTickets.clear();
  renderAll(false);
  const current = getMarkButton();
  if (wasFocused) current?.focus({ preventScroll: true });
  if (current && top >= 0 && top < window.innerHeight) {
    const delta = current.getBoundingClientRect().top - top;
    if (Math.abs(delta) > 0.5) window.scrollBy({ top: delta, behavior: "instant" });
  }
}
function resetCurrentMarks() {
  const r = races[curIdx];
  r.horses.forEach(h => { h.mark = ""; });
  storeMarks(r);
  selTickets.clear();
  renderAll();
}
function setAxis(m) {
  axisMode = m;
  document.getElementById("axSingle").classList.toggle("active", m === "single");
  document.getElementById("axDouble").classList.toggle("active", m === "double");
  selTickets.clear();
  renderAll();
}
function togTicket(k) {
  if (!verificationMode) {
    const race = races[curIdx];
    const horses = evaluateRace(race);
    const numbers = String(k).split(/[-_]/).map(Number).filter(Number.isFinite);
    if (numbers.some(number => (horses.find(h => h.umaban === number)?.evWin ?? 0) < 1.00)) return;
  }
  selTickets.has(k) ? selTickets.delete(k) : selTickets.add(k); renderAll();
}
function switchTab(t) {
  const showBet = t === "bet";
  const enteringBet = showBet && document.getElementById("tabBet").classList.contains("hidden");
  document.getElementById("fundsHero").classList.toggle("hidden", showBet);
  document.body.classList.toggle("bet-view", showBet);
  ["races", "bet", "pnl"].forEach(x => {
    const tab = document.getElementById("tab" + x[0].toUpperCase() + x.slice(1));
    const nav = document.getElementById("nav" + x[0].toUpperCase() + x.slice(1));
    const sb = document.getElementById("sbNav" + x[0].toUpperCase() + x.slice(1));
    const entering = tab && x === t && tab.classList.contains("hidden");
    if (tab) tab.classList.toggle("hidden", x !== t);
    if (entering && !reducedMotion.matches) requestAnimationFrame(() => {
      revealBoardCards(tab.querySelectorAll(".card, .race-card, .h-card, .result-card, .performance-card"));
    });
    if (nav) nav.classList.toggle("active", x === t);
    if (sb) sb.classList.toggle("active", x === t);
  });
  if (enteringBet) window.scrollTo(0, 0);
}
function updateBankroll() {
  bankroll = parseInt(document.getElementById("totalBankrollInput").value || "20000", 10);
  winStop = parseInt(document.getElementById("winStopInput").value || "5000", 10);
  localStorage.setItem("tyche_bank", bankroll);
  localStorage.setItem("tyche_stop", winStop);
  renderAll();
}
let _pendingPnlCtx = null;
function recordPnl(id, name, sign) {
  _pendingPnlCtx = { id: id, name: name, sign: sign };
  const titleEl = document.getElementById("pnlModalTitle");
  const descEl = document.getElementById("pnlModalDesc");
  const inputEl = document.getElementById("pnlModalInput");
  const label = sign > 0 ? "払戻プラス額（円）" : "投資マイナス額（円）";
  if (titleEl) titleEl.textContent = (name || "") + " の収支入力";
  if (descEl) descEl.textContent = label + " を入力してください（目安：" + (sign > 0 ? "6500" : "500") + "円）";
  if (inputEl) {
    inputEl.value = sign > 0 ? "6500" : "500";
    setTimeout(() => { inputEl.focus(); inputEl.select(); }, 30);
  }
  openModal("pnlInputModal");
}
function cancelPnlModal() {
  _pendingPnlCtx = null;
  closeModal("pnlInputModal");
}
function submitPnlModal() {
  const ctx = _pendingPnlCtx;
  const inputEl = document.getElementById("pnlModalInput");
  _pendingPnlCtx = null;
  closeModal("pnlInputModal");
  if (!ctx || !inputEl) return;
  const val = inputEl.value;
  if (!val) return;
  const num = parseInt(val, 10);
  if (isNaN(num)) return;
  const diff = Math.abs(num) * ctx.sign;
  pnlLogs = pnlLogs.filter(x => x.id !== ctx.id);
  pnlLogs.push({ id: ctx.id, name: ctx.name, diff: diff });
  localStorage.setItem("tyche_pnl", JSON.stringify(pnlLogs));
  renderAll();
}
function clearResults() { pnlLogs = []; localStorage.removeItem("tyche_pnl"); renderAll(); }
function openModal(id) { const el = document.getElementById(id); if (el) el.classList.remove("hidden"); }
function closeModal(id) { const el = document.getElementById(id); if (el) el.classList.add("hidden"); }
function copyBetText() { if (!copyMemo) return; navigator.clipboard.writeText(copyMemo); alert("コピーしました。\n\n" + copyMemo); }
function parsePaste() {
  const raw = document.getElementById("pasteArea").value.trim();
  if (!raw) { alert("テキストが空やで。"); return; }
  if (raw.startsWith("{") || raw.startsWith("[")) {
    try {
      const parsed = JSON.parse(raw);
      const arr = Array.isArray(parsed) ? parsed : (Array.isArray(parsed.races) ? parsed.races : [parsed]);
      if (arr.length && Array.isArray(arr[0].horses) && arr[0].horses.length) {
        setRaceFeed(normalizeRaceFeed(arr));
        closeModal("pasteModal"); renderAll();
        alert("拡張機能JSONから " + races.length + "レース を一括反映しました。");
        return;
      }
    } catch (e) { alert("JSONの構文エラーや：" + e.message); return; }
  }
  const lines = raw.split(/\r?\n/).map(s => s.trim()).filter(Boolean);
  const hs = []; let idx = 0;
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(/^([ァ-ヶー]{3,12})$/);
    if (m && !["キャンセル", "ニュース", "データベース", "コラム", "スケジュール"].includes(m[1])) {
      idx++; let odds = 10.0;
      for (let j = i + 1; j < Math.min(lines.length, i + 6); j++) {
        const om = lines[j].match(/^(\d+\.\d)$/);
        if (om && parseFloat(om[1]) >= 1.0 && parseFloat(om[1]) < 500) { odds = parseFloat(om[1]); break; }
      }
      hs.push({ umaban: idx, name: m[1], odds_win: odds });
    }
  }
  if (hs.length >= 2) {
    races.unshift(normalizeRace({ race_name: "貼付取込 (" + hs.length + "頭)", course: "手動取込", horses: hs }));
    curIdx = 0; selTickets.clear(); closeModal("pasteModal"); renderAll();
  } else { alert("読み取れませんでした。"); }
}
async function loadUrl() {
  const u = document.getElementById("urlInput").value.trim();
  if (!u) return;
  try {
    if (await refreshRaceFeed(u)) closeModal("urlModal");
    else alert(document.getElementById("latestRaceFeedStatus").textContent);
  } catch (_) { alert("読込に失敗しました。"); }
}
init();

/* === 50代向け 「?」バッジ解説モーダル制御（ヘッダー配置版・UTF-8 No-BOM） === */
function openBadgeHelpModal() {
  const el = document.getElementById("badgeHelpModal");
  if (!el) return;
  el.classList.remove("hidden");
  el.style.display = "flex";
}
function closeBadgeHelpModal() {
  const el = document.getElementById("badgeHelpModal");
  if (!el) return;
  el.classList.add("hidden");
  el.style.display = "none";
}
(function syncBadgeHelpModalState() {
  function hideIfHidden() {
    const modal = document.getElementById("badgeHelpModal");
    if (modal && modal.classList.contains("hidden")) {
      modal.style.display = "none";
    }
    const oldBtn = document.getElementById("badgeHelpBtn");
    if (oldBtn) oldBtn.remove();
  }
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", hideIfHidden);
  } else {
    hideIfHidden();
  }
  setTimeout(hideIfHidden, 300);
})();

/* === 50代向け：コース/騎手バッジDOM非表示同期 (UTF-8 No-BOM) === */
(function hideCourseJockeyBadges() {
  function sweepBadges() {
    const nodes = Array.from(document.querySelectorAll("span, div, small, b, label"));
    nodes.forEach(el => {
      if (el.id === "headerBadgeHelpBtn" || el.id === "badgeHelpModal") return;
      if (el.closest && el.closest("#badgeHelpModal")) return;
      const txt = (el.textContent || "").replace(/\s+/g, "").trim();
      if (/^(コース|ｺｰｽ|騎手)[A-Za-z0-9Ａ-Ｚａ-ｚ０-９\-+]*$/.test(txt)) {
        el.classList.add("hide-unverified-badge");
        el.style.display = "none";
      }
    });
  }
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", sweepBadges);
  } else {
    sweepBadges();
  }
  const observer = new MutationObserver(() => sweepBadges());
  if (document.body) {
    observer.observe(document.body, { childList: true, subtree: true });
  } else {
    document.addEventListener("DOMContentLoaded", () => {
      if (document.body) observer.observe(document.body, { childList: true, subtree: true });
    });
  }
  setTimeout(sweepBadges, 200);
  setTimeout(sweepBadges, 800);
})();

/* === TYCHE NUM UNIT FORMATTER START === */
(function () {
  function splitMetricUnits() {
    const selectors = [
      '.bet-kpi b', '.bet-kpi strong', '.bet-kpi .val', '.bet-kpi-val',
      '.kpi-card b', '.kpi-card strong', '.kpi-val', '.stat-val',
      '.sim-val', '.sim-card strong', '.sim-card b',
      '.alloc-yen', '.alloc-payout'
    ];
    document.querySelectorAll(selectors.join(',')).forEach(el => {
      if (el.children.length > 0) return;
      const t = (el.textContent || '').trim();
      const m = t.match(/^([+\-−→\s]*[0-9,]+(?:\.[0-9]+)?)\s*(倍|%|円)$/);
      if (m) {
        el.innerHTML = '<span class="num-big">' + m[1] + '</span><span class="num-unit">' + m[2] + '</span>';
      }
    });
  }
  const obs = new MutationObserver(() => splitMetricUnits());
  window.addEventListener('DOMContentLoaded', () => {
    splitMetricUnits();
    obs.observe(document.body, { childList: true, subtree: true, characterData: true });
  });
})();
/* === TYCHE NUM UNIT FORMATTER END === */
