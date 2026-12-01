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
let onlyHot = false;
let sortByRank = true;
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
    { icon: "🥉", bg: "#f0f9ff", bd: "#bae6fd" }
  ];
  const cols = res.top3.slice(0, 3).map((uma, idx) => {
    const h = rankedList.find(x => x.umaban === uma) || { umaban: uma, name: uma + "番", pop: "-", aiRank: "-", mark: "" };
    const m = medals[idx];
    const rk = typeof h.aiRank === "number" ? h.aiRank : 99;
    const rkBadgeStyle = rk === 1 ? "background:#e11d48;color:#fff;" : (rk <= 3 ? "background:#f97316;color:#fff;" : "background:#e2e8f0;color:#475569;");
    const markTag = h.mark ? `<span style="margin-left:3px;font-weight:900;color:#0284c7;">(${h.mark})</span>` : "";
    return `<div style="background:${m.bg};border:1px solid ${m.bd};border-radius:12px;padding:10px 6px;text-align:center;min-width:0;">
      <div style="font-size:18px;line-height:1.1;margin-bottom:4px;">${m.icon}</div>
      <div style="font-size:14px;font-weight:900;color:#0f172a;line-height:1.3;word-break:break-all;"><span style="display:inline-block;background:#0f172a;color:#fff;border-radius:999px;padding:0 6px;font-size:12px;margin-right:3px;">${h.umaban}</span>${h.name}</div>
      <div style="font-size:12px;font-weight:700;color:#64748b;margin:3px 0 6px;">${h.pop !== "-" ? h.pop + "人気" : ""}${markTag}</div>
      <span style="display:inline-block;font-size:12px;font-weight:900;padding:2px 9px;border-radius:999px;${rkBadgeStyle}">予測${h.aiRank}位</span>
    </div>`;
  }).join("");
  const p = res.payouts || {};
  const payRows = [];
  if (p.win) payRows.push(`<div style="display:flex;justify-content:space-between;padding:5px 0;border-bottom:1px solid #f1f5f9;"><span><b style="color:#64748b;margin-right:8px;">単勝</b>${res.top3[0]}</span><b>${Number(p.win).toLocaleString()}円</b></div>`);
  if (Array.isArray(p.place) && p.place.length) {
    p.place.forEach((val, k) => { if (val) payRows.push(`<div style="display:flex;justify-content:space-between;padding:5px 0;border-bottom:1px solid #f1f5f9;"><span><b style="color:#64748b;margin-right:8px;">${k === 0 ? "複勝" : "  "}</b>${res.top3[k] || ""}</span><b>${Number(val).toLocaleString()}円</b></div>`); });
  }
  if (p.quinella) payRows.push(`<div style="display:flex;justify-content:space-between;padding:5px 0;border-bottom:1px solid #f1f5f9;"><span><b style="color:#64748b;margin-right:8px;">馬連</b>${[res.top3[0], res.top3[1]].sort((a,b)=>a-b).join("-")}</span><b>${Number(p.quinella).toLocaleString()}円</b></div>`);
  if (Array.isArray(p.wide) && p.wide.length) {
    p.wide.forEach((w, k) => { payRows.push(`<div style="display:flex;justify-content:space-between;padding:5px 0;border-bottom:1px solid #f1f5f9;"><span><b style="color:#64748b;margin-right:8px;">${k === 0 ? "ワイド" : "   "}</b>${w}</span></div>`); });
  }
  const payHtml = payRows.length ? `<div style="margin-top:8px;padding:6px 10px;background:#fff;border:1px solid #e2e8f0;border-radius:10px;font-size:14px;color:#0f172a;">${payRows.join("")}</div>` : "";
  return `<div style="margin-top:10px;"><div style="display:grid;grid-template-columns:repeat(3,1fr);gap:6px;">${cols}</div>${payHtml}</div>`;
}
function safeNormalize(r) {
  if (typeof normalizeRace === "function") return normalizeRace(r);
  const hs = (r.horses || []).map((h, i) => ({
    umaban: h.umaban || (i + 1),
    name: h.name || ("馬" + (i + 1)),
    jockey: h.jockey || "",
    odds_win: parseFloat(h.odds_win) || 10.0,
    odds_place: parseFloat(h.odds_place) || 2.5,
    course_rank: h.course_rank || "B",
    jockey_rank: h.jockey_rank || "B",
    tags: h.tags || [],
    mark: h.mark || ""
  }));
  return { ...r, race_id: r.race_id || ("R_" + Date.now()), place: r.place || "中山", horses: hs };
}
function safeEvaluate(r) {
  if (typeof evaluateRace === "function") return evaluateRace(r);
  const sorted = [...(r.horses || [])].sort((a, b) => a.odds_win - b.odds_win);
  return (r.horses || []).map(h => {
    const pop = sorted.findIndex(x => x.umaban === h.umaban) + 1;
    const baseP = Math.min(80, Math.round((80 / Math.max(1.1, h.odds_win)) * 10) / 10);
    const cBoost = h.course_rank === "S" ? 8 : (h.course_rank === "A" ? 4 : 0);
    const jBoost = h.jockey_rank === "S" ? 8 : (h.jockey_rank === "A" ? 4 : 0);
    const p2 = Math.round((baseP + cBoost + jBoost) * 10) / 10;
    const isTrap = pop <= 2 && h.course_rank !== "S" && h.course_rank !== "A";
    const isGem = pop >= 4 && Number(h.odds_win || 0) >= 10 && Number(p2 || 0) >= 35;
    return { ...h, pop, p2, isTrap, isGem };
  });
}
function safePools(horses, mode) {
  if (typeof generateAllPools === "function") return generateAllPools(horses, mode);
  const active = horses.filter(h => h.mark && h.mark !== "消");
  const src = active.length >= 2 ? active : [...horses].sort((a, b) => b.p2 - a.p2).slice(0, 4);
  const axis = src[0];
  const wide = [];
  const trio = [];
  if (axis) {
    src.slice(1).forEach(o => {
      const odds = Math.max(1.5, Math.round(((axis.odds_win + o.odds_win) * 0.45) * 10) / 10);
      const prob = Math.min(0.45, Math.round((1.15 / odds) * 100) / 100);
      wide.push({ key: "W_" + axis.umaban + "-" + o.umaban, type: "ワイド", label: axis.umaban + "-" + o.umaban, odds: odds, prob: prob, ev: odds * prob });
    });
    for (let i = 1; i < src.length; i++) {
      for (let j = i + 1; j < src.length; j++) {
        const a = src[i];
        const b = src[j];
        const odds = Math.max(4.0, Math.round((axis.odds_win * a.odds_win * b.odds_win * 0.14) * 10) / 10);
        const prob = Math.min(0.25, Math.round((1.2 / odds) * 100) / 100);
        trio.push({ key: "T_" + axis.umaban + "-" + a.umaban + "-" + b.umaban, type: "3連複", label: axis.umaban + "-" + a.umaban + "-" + b.umaban, odds: odds, prob: prob, ev: odds * prob });
      }
    }
  }
  return {
    "ワイド": wide,
    "3連複": trio,
    "馬連": wide.map(x => ({ ...x, key: "U_" + x.label, type: "馬連", odds: Math.round(x.odds * 2.1 * 10) / 10 })),
    "単勝": src.slice(0, 2).map(h => ({ key: "S_" + h.umaban, type: "単勝", label: "" + h.umaban, odds: h.odds_win, prob: Math.min(0.5, 0.85 / h.odds_win), ev: 1.05 }))
  };
}
function setSimPreset(kind, val) {
  if (kind === "prob") {
    const el = document.getElementById("simProbRange");
    if (el) el.value = val;
  } else {
    const el = document.getElementById("simOddsRange");
    if (el) el.value = val;
  }
  updateSim();
}
function updateSim() {
  const pEl = document.getElementById("simProbRange");
  const oEl = document.getElementById("simOddsRange");
  if (!pEl || !oEl) return;
  const probPct = parseFloat(pEl.value);
  const odds = parseFloat(oEl.value);
  const marketRate = 80 / Math.max(1.1, odds);
  const mktPct = Math.round(marketRate * 10) / 10;
  const diffPct = Math.round((probPct - mktPct) * 10) / 10;
  const expYen = Math.round((probPct / 100) * odds * 100);
  const isPlus = expYen >= 120;
  document.getElementById("simProbVal").textContent = Math.round(probPct) + "%";
  document.getElementById("simOddsVal").textContent = odds.toFixed(1) + "倍";
  const gapEl = document.getElementById("simGapLine");
  if (gapEl) {
    const sign = diffPct >= 0 ? "+" : "";
    const gapTag = diffPct >= 5 ? "（目標ライン突破）" : (diffPct <= -5 ? "（目標未達）" : "");
    gapEl.innerHTML = `目標勝率 <b>${mktPct.toFixed(1)}%</b> 自分との差 <b style="color:${diffPct >= 0 ? "#2563eb" : "#be123c"};">${sign}${diffPct.toFixed(1)}%</b>${gapTag}`;
  }
  const bar = document.getElementById("simBarMy");
  const barVal = document.getElementById("simBarMyVal");
  const marketBar = document.getElementById("simBarMkt");
  const marketBarVal = document.getElementById("simBarMktVal");
  const marketYen = 120;
  const barHeight = yen => Math.min(100, yen / 200 * 100) + "%";
  if (marketBar) marketBar.style.height = barHeight(marketYen);
  if (marketBarVal) marketBarVal.textContent = marketYen + "円";
  if (bar) {
    bar.style.height = barHeight(expYen);
    bar.style.background = isPlus ? "#2563eb" : "#db657b";
  }
  if (barVal) {
    barVal.textContent = expYen + "円";
    barVal.style.color = isPlus ? "#2563eb" : "#be123c";
  }
  const vEl = document.getElementById("simVerdict");
  if (vEl) {
    vEl.style.background = isPlus ? "#eff6ff" : "#fff1f2";
    vEl.style.color = isPlus ? "#1d4ed8" : "#be123c";
    vEl.textContent = isPlus ? `✅ 100円ライン突破（+${expYen - 100}円 / 買い検討OK）` : `⚠️ 100円ライン割れ（${expYen - 100}円 / 見送り推奨）`;
  }
}
function seedInitialSelection() {
  if (!races.length) return;
  curIdx = 0;
  const r = races[0];
  curPlace = r.place || "中山";
  const hs = safeEvaluate(r);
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
  const ext = new URLSearchParams(location.search).get("src");
  let loadedFromSample = false;
  try {
    const res = await fetch(ext ? ext : ("./data/latest_race.json?t=" + Date.now()));
    if (!res.ok) throw new Error("err");
    const j = await res.json();
    const list = Array.isArray(j.races) ? j.races : (Array.isArray(j.horses) ? [j] : []);
    if (list.length) {
      races = list.map(safeNormalize);
    } else {
      races = DEFAULT_SAMPLE_RACES.map(safeNormalize);
      loadedFromSample = true;
    }
  } catch (_) {
    races = DEFAULT_SAMPLE_RACES.map(safeNormalize);
    loadedFromSample = true;
  }
  races.forEach(r => {
    r.place = r.place || (r.race_name.match(/^(札幌|函館|福島|新潟|東京|中山|中京|京都|阪神|小倉)/) || ["", "中央"])[1];
    try {
      const m = JSON.parse(localStorage.getItem("tyche_mk_" + r.race_id) || "{}");
      r.horses.forEach(h => { if (m[h.umaban]) h.mark = m[h.umaban]; });
    } catch (_) {}
  });
  if (loadedFromSample) {
    seedInitialSelection();
  } else {
    const nakayamaIdx = races.findIndex(r => r.place === "中山");
    if (nakayamaIdx >= 0) curIdx = nakayamaIdx;
  }
  updateSim();
  renderAll();
}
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
  sortByRank = !sortByRank;
  const b = document.getElementById("sortToggleBtn");
  if (b) b.textContent = sortByRank ? "馬番順に切替" : "ランキング順に切替";
  renderAll();
}
function setPlace(p) { curPlace = p; renderAll(); }
function toggleHot() { onlyHot = !onlyHot; renderAll(); }
function renderAll() {
  if (!races.length) return;
  const betTypes = (typeof ALL_BET_TYPES !== "undefined" && Array.isArray(ALL_BET_TYPES)) ? ALL_BET_TYPES : ["ワイド", "3連複", "馬連", "単勝"];
  const netPnl = pnlLogs.reduce((a, b) => a + b.diff, 0);
  document.getElementById("hdrBankroll").textContent = (bankroll + netPnl).toLocaleString() + "円";
  const pnlEl = document.getElementById("hdrPnl");
  pnlEl.textContent = (netPnl >= 0 ? "+" : "") + netPnl.toLocaleString() + "円";
  pnlEl.className = netPnl > 0 ? "pnl-plus" : (netPnl < 0 ? "pnl-minus" : "pnl-zero");
  const isWinStopped = netPnl >= winStop;
  const lockEl = document.getElementById("hdrLock");
  lockEl.textContent = isWinStopped ? "勝ち逃げ達成" : "稼働中";
  lockEl.className = isWinStopped ? "lock-pill stopped" : "lock-pill";
  const preferredOrder = ["中山", "阪神", "中京", "東京", "京都", "新潟", "福島", "小倉", "札幌", "函館"];
  const presentPlaces = [...new Set(races.map(r => r.place).filter(Boolean))];
  const sortedPlaces = [...preferredOrder.filter(p => presentPlaces.includes(p)), ...presentPlaces.filter(p => !preferredOrder.includes(p))];
  if (curPlace !== "ALL" && !sortedPlaces.includes(curPlace) && sortedPlaces.length) curPlace = sortedPlaces[0];
  const placeBtns = sortedPlaces.map(p => `<button class="p-tab ${curPlace === p ? "active" : ""}" onclick="setPlace('${p}')">${p}</button>`).join("");
  const allBtn = `<button class="p-tab ${curPlace === "ALL" ? "active" : ""}" onclick="setPlace('ALL')">全場 (${races.length})</button>`;
  const hotBtn = `<button class="p-tab ${onlyHot ? "active" : ""}" onclick="toggleHot()">勝負のみ</button>`;
  document.getElementById("placeTabs").innerHTML = placeBtns + allBtn + hotBtn;
  document.getElementById("raceMatrix").innerHTML = races.map((r, i) => {
    if (curPlace !== "ALL" && r.place !== curPlace) return "";
    const hs = safeEvaluate(r);
    const top = [...hs].sort((a, b) => (b.p2 * (b.isGem ? 1.2 : 1)) - (a.p2 * (a.isGem ? 1.2 : 1)))[0];
    if (!top) return "";
    const traps = hs.filter(x => x.isTrap).length;
    const gems = hs.filter(x => x.isGem).length;
    if (onlyHot && gems === 0) return "";
    const isSel = i === curIdx;
    const bg = isSel ? "#f0f9ff" : "#ffffff";
    const bd = isSel ? "2px solid #0284c7" : "1px solid #cbd5e1";
    const jIcon = gems >= 2 ? "🔥" : (gems === 1 ? "✨" : "－");
    const jTitle = gems >= 2 ? "激アツ" : (gems === 1 ? "妙味あり" : "見送り");
    const jStyle = gems >= 2 ? "background:#ffe4e6;color:#e11d48;border:1px solid #fecdd3;" : (gems === 1 ? "background:#e0f2fe;color:#0284c7;border:1px solid #bae6fd;" : "background:#f1f5f9;color:#94a3b8;border:1px solid #e2e8f0;");
    const trapBoxStyle = traps > 0 ? "background:#fff1f2;border:1px solid #fecdd3;color:#be123c;" : "background:#f8fafc;border:1px solid #e2e8f0;color:#475569;";
    const gemBoxStyle = gems > 0 ? "background:#eff6ff;border:1px solid #bfdbfe;color:#1d4ed8;" : "background:#f8fafc;border:1px solid #e2e8f0;color:#475569;";
    return `<div onclick="pickRace(${i})" style="background:${bg};border:${bd};border-radius:16px;padding:14px;margin-bottom:12px;box-shadow:0 2px 8px rgba(15,23,42,0.04);cursor:pointer;">
      <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:10px;margin-bottom:10px;">
        <div>
          <div style="font-size:12px;font-weight:700;color:#64748b;margin-bottom:2px;">${r.time || ""} ${r.course ? "・" + r.course : ""}</div>
          <div style="font-size:17px;font-weight:900;color:#0f172a;line-height:1.3;">${r.race_name}</div>
        </div>
        <div title="${jTitle}" style="width:36px;height:36px;border-radius:999px;display:inline-flex;align-items:center;justify-content:center;font-size:17px;font-weight:900;flex-shrink:0;${jStyle}">${jIcon}</div>
      </div>
      <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:12px;padding:10px 12px;margin-bottom:10px;display:flex;align-items:center;justify-content:space-between;gap:8px;">
        <div style="display:flex;align-items:center;gap:8px;min-width:0;">
          <span class="rank-sq rank-${top.course_rank}" style="flex-shrink:0;">ｺｰｽ<b>${top.course_rank}</b></span>
          <span class="rank-sq rank-${top.jockey_rank}" style="flex-shrink:0;">騎手<b>${top.jockey_rank}</b></span>
          <div style="min-width:0;">
            <div style="font-size:11px;font-weight:700;color:#64748b;">AI評価 1位</div>
            <div style="font-size:16px;font-weight:900;color:#0f172a;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${top.umaban}. ${top.name}</div>
          </div>
        </div>
        <div style="text-align:right;flex-shrink:0;">
          <div style="font-size:11px;font-weight:700;color:#64748b;">単勝目安</div>
          <div style="font-size:16px;font-weight:900;color:#0284c7;">${top.odds_win.toFixed(1)}倍</div>
        </div>
      </div>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">
        <div style="border-radius:10px;padding:8px 10px;${trapBoxStyle}">
          <div style="font-size:11px;font-weight:700;opacity:0.85;">危険な人気馬</div>
          <div style="font-size:15px;font-weight:900;margin-top:2px;">${traps > 0 ? "⚠️ " + traps + "頭 あり" : "なし（堅調）"}</div>
        </div>
        <div style="border-radius:10px;padding:8px 10px;${gemBoxStyle}">
          <div style="font-size:11px;font-weight:700;opacity:0.85;">お宝穴サイン</div>
          <div style="font-size:15px;font-weight:900;margin-top:2px;">${gems > 0 ? "💎 " + gems + "頭 該当" : "0頭"}</div>
        </div>
      </div>
    </div>`;
  }).join("");
  const race = races[curIdx] || races[0];
  const horses = safeEvaluate(race);
  const rankedList = [...horses].sort((a, b) => {
    const sa = (a.mark === "消" ? -999 : a.p2) + (a.isGem ? 12 : 0) - (a.isTrap ? 15 : 0);
    const sb = (b.mark === "消" ? -999 : b.p2) + (b.isGem ? 12 : 0) - (b.isTrap ? 15 : 0);
    return sb - sa;
  });
  rankedList.forEach((h, idx) => { h.aiRank = idx + 1; });
  const displayHorses = sortByRank ? rankedList : [...horses].sort((a, b) => a.umaban - b.umaban);
  document.getElementById("betRaceName").textContent = race.race_name;
  document.getElementById("betRaceCourse").textContent = `${race.course || ""} (${horses.length}頭)`;
  document.getElementById("betRaceTags").innerHTML = (race.race_tags || []).map(t => `<span class="tag">${t}</span>`).join("");
  const byOdds = [...horses].sort((a, b) => a.odds_win - b.odds_win);
  const cw = document.getElementById("chaosWarn");
  if (cw) cw.classList.toggle("hidden", !(byOdds.filter(x => x.odds_win <= 5.0).length >= 3 && byOdds.slice(0, 3).every(x => x.mark === "消")));
  document.getElementById("horseCards").innerHTML = displayHorses.map(h => {
    const cls = h.isTrap ? "is-trap" : (h.isGem ? "is-gem" : "");
    const rkCls = h.aiRank <= 3 ? `rk-${h.aiRank}` : "";
    const badges = [];
    if (h.isTrap) badges.push(`<span class="tag tag-danger">危険な人気馬</span>`);
    if (h.isGem) badges.push(`<span class="tag tag-good">特注穴サイン</span>`);
    (h.tags || []).forEach(t => badges.push(`<span class="tag">${t}</span>`));
    const mks = ["◎", "○", "▲", "△", "☆", "消"].map(m => `<button class="mk-btn ${h.mark === m ? "active" : ""}" onclick="tapMark(${h.umaban},'${m}')">${m}</button>`).join("");
    return `<div class="h-card ${cls}"><div class="h-main"><div class="h-left"><span class="rk-badge ${rkCls}">${h.aiRank}位</span><span class="uma-no">${h.umaban}</span><span class="rank-sq rank-${h.course_rank}">ｺｰｽ<b>${h.course_rank}</b></span><span class="rank-sq rank-${h.jockey_rank}">騎手<b>${h.jockey_rank}</b></span><div><div class="h-title">${h.name}</div><div class="h-jk">${h.jockey || ""} (${h.pop}人気)</div></div></div><div class="h-odds">${h.odds_win.toFixed(1)}倍<small>複 ${h.odds_place.toFixed(1)}倍</small></div></div>${badges.length ? `<div class="tag-row mt-8">${badges.join("")}</div>` : ""}<div class="mark-row">${mks}</div>${(["◎","○","▲","△","☆"].includes(h.mark)) ? `<button class="mini-btn" style="width:100%;margin-top:8px;border-color:#0284c7;color:#0284c7;background:#f0f9ff;font-weight:800;font-size:12px;padding:6px 10px;" onclick="openHorseSim(${h.umaban})">🎯 「${h.mark} ${h.name}」の体感・妙味をチェック（${h.odds_win.toFixed(1)}倍）</button>` : ""}</div>`;
  }).join("");
  document.getElementById("betTypeBar").innerHTML = betTypes.map(t => `<button class="type-btn ${activeTypes.includes(t) ? "active" : ""}" onclick="toggleBetType('${t}')">${t}</button>`).join("");
  const allPools = safePools(horses, axisMode);
  const orderedTypes = betTypes.filter(t => activeTypes.includes(t));
  if (!selTickets.size) {
    orderedTypes.forEach(t => (allPools[t] || []).slice(0, 2).forEach(c => selTickets.add(c.key)));
  }
  document.getElementById("dynamicPools").innerHTML = orderedTypes.map((t, idx) => {
    const list = allPools[t] || [];
    const roleLbl = (idx === 0 && orderedTypes.length >= 2) ? "【防衛枠：元本回収ライン】" : "【上振れ枠：目標回収ライン】";
    const chips = list.slice(0, 8).map(c => `<span class="chip ${selTickets.has(c.key) ? "active" : ""}" onclick="togTicket('${c.key}')">${c.label} (${c.odds.toFixed(1)}倍)</span>`).join("") || `<span class="sub-txt">印を選択すると候補表示</span>`;
    return `<div class="pool-sec"><div class="group-lbl ${idx === 0 ? "good-txt" : "accent-txt"}">▼ ${t} ${roleLbl}</div><div class="chip-wrap">${chips}</div></div>`;
  }).join("");
  const flatCandidates = orderedTypes.flatMap(t => allPools[t] || []);
  const active = flatCandidates.filter(c => selTickets.has(c.key));
  const rBudget = Math.max(1000, parseInt((document.getElementById("raceBudgetInput") || {}).value || "5000", 10));
  if (!active.length) {
    lastAllocRows = [];
    document.getElementById("betJudgeBanner").innerHTML = `<div class="banner banner-warn">下のランキング1位・2位…に印（◎○▲）を付けると買い目と配分が出るで</div>`;
    document.getElementById("outSynOdds").textContent = "-";
    document.getElementById("outHitProb").textContent = "-";
    document.getElementById("outTargetRet").textContent = "-";
    document.getElementById("allocTable").innerHTML = "";
    copyMemo = "";
  } else {
    const syn = 1 / active.reduce((a, b) => a + (1 / b.odds), 0);
    const hitP = Math.min(0.88, active.reduce((a, b) => a + b.prob, 0));
    const avgEv = syn * hitP;
    const tgtRet = Math.round(rBudget * Math.max(1.1, avgEv));
    const isSynTorigami = syn < 1.0;
    const synEl = document.getElementById("outSynOdds");
    if (isSynTorigami) {
      synEl.innerHTML = `<span style="color:#dc2626;font-weight:800;">${syn.toFixed(2)}倍</span><div style="font-size:10px;color:#dc2626;font-weight:700;line-height:1.2;">トリガミ警告（合成1.0倍未満）</div>`;
    } else {
      synEl.textContent = syn.toFixed(2) + "倍";
    }
    document.getElementById("outHitProb").textContent = Math.round(hitP * 100) + "%";
    document.getElementById("outTargetRet").textContent = tgtRet.toLocaleString() + "円";
    const defType = orderedTypes.length >= 2 ? orderedTypes[0] : null;
    const defList = defType ? active.filter(x => x.type === defType) : [];
    const upList = defType ? active.filter(x => x.type !== defType) : active;
    const defLine = Math.round(rBudget * 1.02);
    let used = 0;
    const rows = [];
    defList.forEach(w => { const st = Math.max(100, Math.round((defLine / w.odds) / 100) * 100); used += st; rows.push({ ...w, role: "防衛", stake: st }); });
    const rem = Math.max(0, rBudget - used);
    if (upList.length) {
      const sInv = upList.reduce((a, b) => a + (1 / b.odds), 0);
      upList.forEach(s => { const st = rem >= upList.length * 100 ? Math.max(100, Math.round((rem * ((1 / s.odds) / sInv)) / 100) * 100) : 100; used += st; rows.push({ ...s, role: "上振れ", stake: st }); });
    }
    while (used > rBudget && rows.some(r => r.stake > 100)) { rows.sort((a, b) => a.ev - b.ev); const t = rows.find(r => r.stake > 100); if (!t) break; t.stake -= 100; used -= 100; }
    lastAllocRows = rows;
    const hasRowTorigami = rows.some(r => Math.round(r.stake * r.odds) < used);
    const fixBtnHtml = (isSynTorigami || hasRowTorigami) ? ` <button class="mini-btn" onclick="autoFixTorigami()" style="background:#dc2626;color:#fff;border-color:#dc2626;margin-left:6px;">トリガミ自動調整</button>` : "";
    if (isSynTorigami || hasRowTorigami) {
      document.getElementById("betJudgeBanner").innerHTML = `<div class="banner banner-danger" style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:6px;"><span>トリガミ警戒：総投資（${used.toLocaleString()}円）割れの買い目があります</span>${fixBtnHtml}</div>`;
    } else if (avgEv < 1.0) {
      document.getElementById("betJudgeBanner").innerHTML = `<div class="banner banner-danger">この組み合わせは期待値割れです（買わない・見送り）</div>`;
    } else {
      document.getElementById("betJudgeBanner").innerHTML = `<div class="banner banner-ok">投資OK：複合買い（${orderedTypes.join("＋")}）自動配分</div>`;
    }
    let simPanel = document.getElementById("scenarioPayoutPanel");
  if (!simPanel) {
    const tblEl = document.getElementById("allocTable")?.closest("table");
    if (tblEl) {
      simPanel = document.createElement("div");
      simPanel.id = "scenarioPayoutPanel";
      simPanel.style.cssText = "margin-top:12px;margin-bottom:4px;";
      tblEl.insertAdjacentElement("afterend", simPanel);
    }
  }
  if (simPanel && used > 0 && rows.length > 0) {
    const byType = (t) => rows.filter(x => x.type === t).map(x => Math.round(x.stake * x.odds)).sort((a, b) => a - b);
    const tTan = byType("単勝"), tFuku = byType("複勝"), tWide = byType("ワイド");
    const tUmaren = byType("馬連"), tUmatan = byType("馬単"), tSanfuku = byType("3連複"), tSantan = byType("3連単");
    const allRets = rows.map(x => Math.round(x.stake * x.odds)).sort((a, b) => a - b);

    // ① 最小ヒット（全買い目のうち一番低い1点が当たった場合）
    const p1 = allRets[0] || 0;

    // ② 中間・本線着地（3連系を除く1-2着系の合算：単勝/複勝最大2点/ワイド1点/馬連/馬単）
    const p2 = (tTan[0] || 0)
             + tFuku.slice(0, 2).reduce((s, v) => s + v, 0)
             + (tWide[0] || 0)
             + (tUmaren[0] || 0)
             + (tUmatan[0] || 0);

    // ③ 全券種総取り（1-2-3着パーフェクト決着時の全券種合算）
    const p3 = (tTan[0] || 0)
             + tFuku.slice(0, 3).reduce((s, v) => s + v, 0)
             + tWide.slice(0, 3).reduce((s, v) => s + v, 0)
             + (tUmaren[0] || 0)
             + (tUmatan[0] || 0)
             + (tSanfuku[0] || 0)
             + (tSantan[0] || 0);

    const card = (step, title, sub, val) => {
      if (val <= 0) {
        return `<div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:12px;padding:12px 14px;display:flex;justify-content:space-between;align-items:center;">
          <div><div style="font-size:13px;font-weight:800;color:#64748b;">${step} ${title}</div><div style="font-size:11px;color:#94a3b8;">${sub}</div></div>
          <div style="font-size:14px;font-weight:700;color:#94a3b8;">対象なし</div>
        </div>`;
      }
      const pct = Math.round((val / used) * 100);
      const isOk = pct >= 100;
      const bg = isOk ? "#eff6ff" : "#fff1f2";
      const bd = isOk ? "#bfdbfe" : "#fecdd3";
      const col = isOk ? "#1d4ed8" : "#be123c";
      const badgeBg = isOk ? "#dbeafe" : "#ffe4e6";
      return `<div style="background:${bg};border:1.5px solid ${bd};border-radius:12px;padding:12px 14px;display:flex;justify-content:space-between;align-items:center;gap:8px;">
        <div>
          <div style="font-size:13px;font-weight:800;color:#0f172a;">${step} ${title}</div>
          <div style="font-size:11px;color:#475569;margin-top:2px;">${sub}</div>
        </div>
        <div style="text-align:right;flex-shrink:0;">
          <div style="font-size:18px;font-weight:900;color:${col};line-height:1.2;">${val.toLocaleString()}円</div>
          <span style="display:inline-block;margin-top:3px;padding:2px 8px;border-radius:999px;background:${badgeBg};color:${col};font-size:12px;font-weight:800;">回収率 ${pct}%</span>
        </div>
      </div>`;
    };

    simPanel.innerHTML = `
      <div style="font-size:13px;font-weight:800;color:#0f172a;margin-bottom:8px;">📊 決着パターン別 着地シミュレーション（投資 ${used.toLocaleString()}円）</div>
      <div style="display:flex;flex-direction:column;gap:8px;">
        ${card("①", "最小1点的中時", "下限目安（クッション枠）", p1)}
        ${card("②", "1-2着系 本線着地", "単・複・ワイド・連系の合算", p2)}
        ${card("③", "全券種パーフェクト総取り", "1-2-3着完全決着（最大上振れ）", p3)}
      </div>
    `;
  }
  document.getElementById("allocTable").innerHTML = rows.map(r => {
      const retYen = Math.round(r.stake * r.odds);
      const isLow = retYen < used;
      const retHtml = isLow ? `<td style="color:#dc2626;background:#fef2f2;"><b>${retYen.toLocaleString()}円</b></td>` : `<td class="accent-txt"><b>${retYen.toLocaleString()}円</b></td>`;
      return `<tr><td><span class="tag">${r.role}</span> ${r.type} <b>${r.label}</b></td><td>${r.odds.toFixed(1)}倍</td><td><b>${r.stake.toLocaleString()}円</b></td>${retHtml}</tr>`;
    }).join("") + `<tr><td colspan="2"><b>合計（予算 ${rBudget.toLocaleString()}円）</b></td><td><b>${used.toLocaleString()}円</b></td><td>-</td></tr>`;
    copyMemo = "【TYCHE】" + race.race_name + " (" + orderedTypes.join("+") + ")\n" + rows.map(r => r.type + " " + r.label + " : " + r.stake + "円").join("\n") + "\n計 " + used + "円 (合成" + syn.toFixed(2) + "倍)";
  }
  document.getElementById("pnlAlert").innerHTML = isWinStopped ? `<div class="banner banner-warn">本日の勝ち逃げライン（+${winStop.toLocaleString()}円）に到達しました。無理な追加投資はストップ推奨。</div>` : `<div class="banner banner-ok">残り軍資金：${(bankroll + netPnl).toLocaleString()}円（目標まであと ${Math.max(0, winStop - netPnl).toLocaleString()}円）</div>`;
  const pnlRaces = curPlace === "ALL" ? races : races.filter(r => r.place === curPlace);
  let doneCnt = 0, winHitCnt = 0, placeHitCnt = 0;
  const pnlCardsHtml = pnlRaces.map(r => {
    const rec = pnlLogs.find(x => x.id === r.race_id);
    const hsEval = safeEvaluate(r);
    const rkList = [...hsEval].sort((a, b) => ((b.mark === "消" ? -999 : b.p2) + (b.isGem ? 12 : 0) - (b.isTrap ? 15 : 0)) - ((a.mark === "消" ? -999 : a.p2) + (a.isGem ? 12 : 0) - (a.isTrap ? 15 : 0)));
    rkList.forEach((h, idx) => { h.aiRank = idx + 1; });
    const res = getRaceResult(r);
    if (res && Array.isArray(res.top3) && res.top3.length >= 3) {
      doneCnt++;
      const top1Uma = rkList[0] ? rkList[0].umaban : -1;
      if (res.top3[0] === top1Uma) winHitCnt++;
      if (res.top3.slice(0, 3).includes(top1Uma)) placeHitCnt++;
    }
    const podiumHtml = buildResultPodiumHtml(r, rkList);
    const bg = rec ? (rec.diff >= 0 ? "#f0f9ff" : "#fff1f2") : "#ffffff";
    const bd = rec ? (rec.diff >= 0 ? "#7dd3fc" : "#fecdd3") : "#cbd5e1";
    const badgeStyle = rec ? (rec.diff >= 0 ? "background:#0284c7;color:#fff;" : "background:#e11d48;color:#fff;") : (podiumHtml ? "background:#0f172a;color:#fff;" : "background:#f1f5f9;color:#64748b;");
    const badgeTxt = rec ? `${rec.diff >= 0 ? "+" : ""}${rec.diff.toLocaleString()}円` : (podiumHtml ? "結果確定" : "未確定");
    return `<div style="background:${bg};border:1px solid ${bd};border-radius:16px;padding:14px;margin-bottom:12px;box-shadow:0 2px 8px rgba(15,23,42,0.04);">
      <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:8px;">
        <div><div style="font-size:12px;font-weight:700;color:#64748b;">${r.time || ""} ${r.course || ""}</div><div style="font-size:17px;font-weight:900;color:#0f172a;line-height:1.3;">${r.race_name}</div></div>
        <span style="font-size:13px;font-weight:800;padding:4px 10px;border-radius:999px;white-space:nowrap;flex-shrink:0;${badgeStyle}">${badgeTxt}</span>
      </div>
      ${podiumHtml}
      <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:6px;margin-top:10px;">
        <button type="button" onclick="inputRaceResult('${r.race_id}','${r.race_name}')" style="font-size:14px;font-weight:800;padding:10px 4px;border-radius:10px;border:1px solid #cbd5e1;background:#fff;color:#0f172a;cursor:pointer;">🏆 結果入力</button>
        <button type="button" onclick="recordPnl('${r.race_id}','${r.race_name}',1)" style="font-size:14px;font-weight:800;padding:10px 4px;border-radius:10px;border:1px solid #38bdf8;background:#e0f2fe;color:#0369a1;cursor:pointer;">🎯 的中</button>
        <button type="button" onclick="recordPnl('${r.race_id}','${r.race_name}',-1)" style="font-size:14px;font-weight:800;padding:10px 4px;border-radius:10px;border:1px solid #cbd5e1;background:#f8fafc;color:#334155;cursor:pointer;">✕ ハズレ</button>
      </div>
    </div>`;
  }).join("");
  const statBarHtml = doneCnt > 0 ? `<div style="background:#fff;border:1px solid #cbd5e1;border-radius:14px;padding:12px;margin-bottom:12px;display:grid;grid-template-columns:1fr 1fr;gap:8px;text-align:center;"><div style="border-right:1px solid #e2e8f0;"><div style="font-size:12px;font-weight:700;color:#64748b;">予測1位 1着的中</div><div style="font-size:18px;font-weight:900;color:#e11d48;">${winHitCnt}/${doneCnt} <span style="font-size:13px;color:#475569;">(${Math.round(winHitCnt/doneCnt*100)}%)</span></div></div><div><div style="font-size:12px;font-weight:700;color:#64748b;">予測1位 複勝圏</div><div style="font-size:18px;font-weight:900;color:#0284c7;">${placeHitCnt}/${doneCnt} <span style="font-size:13px;color:#475569;">(${Math.round(placeHitCnt/doneCnt*100)}%)</span></div></div></div>` : "";
  document.getElementById("raceResultList").innerHTML = statBarHtml + pnlCardsHtml;
}
function pickRace(i) { curIdx = i; selTickets.clear(); switchTab("bet"); renderAll(); }
function tapMark(uma, mk) {
  const r = races[curIdx];
  const h = r.horses.find(x => x.umaban === uma);
  if (!h) return;
  h.mark = (h.mark === mk) ? "" : mk;
  const m = {};
  r.horses.forEach(x => { if (x.mark) m[x.umaban] = x.mark; });
  localStorage.setItem("tyche_mk_" + r.race_id, JSON.stringify(m));
  selTickets.clear();
  renderAll();
}
function resetCurrentMarks() {
  const r = races[curIdx];
  r.horses.forEach(h => { h.mark = ""; });
  localStorage.removeItem("tyche_mk_" + r.race_id);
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
function togTicket(k) { selTickets.has(k) ? selTickets.delete(k) : selTickets.add(k); renderAll(); }
function switchTab(t) {
  ["races", "bet", "pnl"].forEach(x => {
    const tab = document.getElementById("tab" + x[0].toUpperCase() + x.slice(1));
    const nav = document.getElementById("nav" + x[0].toUpperCase() + x.slice(1));
    const sb = document.getElementById("sbNav" + x[0].toUpperCase() + x.slice(1));
    if (tab) tab.classList.toggle("hidden", x !== t);
    if (nav) nav.classList.toggle("active", x === t);
    if (sb) sb.classList.toggle("active", x === t);
  });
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
        races = arr.map(safeNormalize);
        curIdx = 0; selTickets.clear(); closeModal("pasteModal"); renderAll();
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
    races.unshift(safeNormalize({ race_name: "貼付取込 (" + hs.length + "頭)", course: "手動取込", horses: hs }));
    curIdx = 0; selTickets.clear(); closeModal("pasteModal"); renderAll();
  } else { alert("読み取れませんでした。"); }
}
async function loadUrl() {
  const u = document.getElementById("urlInput").value.trim();
  if (!u) return;
  try {
    const res = await fetch(u);
    const j = await res.json();
    races = Array.isArray(j.races) ? j.races.map(safeNormalize) : [safeNormalize(j)];
    curIdx = 0; selTickets.clear(); closeModal("urlModal"); renderAll();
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




function openHorseSim(uma) {
  const r = races[curIdx];
  if (!r) return;
  const h = r.horses.find(x => x.umaban === uma);
  if (!h) return;
  const odds = parseFloat(h.odds_win) || 4.0;
  const titleEl = document.getElementById("simModalTitle");
  if (titleEl) titleEl.textContent = h.umaban + ". " + h.name + "（単勝 " + odds.toFixed(1) + "倍）";
  const modal = document.getElementById("simModal");
  if (modal) {
    const ranges = modal.querySelectorAll('input[type="range"]');
    if (ranges.length >= 2) {
      const oddsInput = ranges[1];
      oddsInput.value = Math.min(Math.max(odds, parseFloat(oddsInput.min) || 1.1), parseFloat(oddsInput.max) || 50);
      oddsInput.dispatchEvent(new Event("input"));
    }
  }
  openModal("simModal");
}