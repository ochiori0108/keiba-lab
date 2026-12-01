const PRESETS = {
  "◎": { m3: 1.65, m2: 1.85, wc: 1.35 },
  "○": { m3: 1.40, m2: 1.50, wc: 1.15 },
  "▲": { m3: 1.25, m2: 1.25, wc: 1.00 },
  "△": { m3: 1.12, m2: 1.05, wc: 0.85 },
  "☆": { m3: 1.20, m2: 1.10, wc: 0.95 },
  "消": { m3: 0.10, m2: 0.05, wc: 0.30 }
};
const ALL_BET_TYPES = ["単勝", "複勝", "ワイド", "馬連", "馬単", "3連複", "3連単"];
function normalizeRace(raw) {
  let list = Array.isArray(raw.horses) ? [...raw.horses] : [];
  if (list.length > 18) list = list.slice(0, 18);
  let mSum = 0;
  list.forEach(h => {
    h.odds_win = Math.max(1.1, parseFloat(h.odds_win) || 10.0);
    h.odds_place = Math.max(1.1, parseFloat(h.odds_place) || Math.round((1 + (h.odds_win - 1) * 0.24) * 10) / 10);
    h.rawM = 80 / h.odds_win;
    mSum += h.rawM;
    h.mark = h.mark || "";
    h.tags = h.tags || [];
    h.course_rank = h.course_rank || (h.tags.some(t => t.includes("好転") || t.includes("BEST")) ? "A" : "B");
    h.jockey_rank = h.jockey_rank || (h.tags.some(t => t.includes("勝負") || t.includes("100%")) ? "S" : "B");
  });
  const byOdds = [...list].sort((a, b) => a.odds_win - b.odds_win);
  list.forEach(h => {
    h.pop = byOdds.findIndex(x => x.umaban === h.umaban) + 1;
    h.marketP1 = mSum > 0 ? (h.rawM / mSum) * 100 : (100 / Math.max(1, list.length));
    h.baseP3 = 80 / h.odds_place;
    h.baseP2 = h.baseP3 * 0.65;
  });
  return { race_id: raw.race_id || "R_" + Date.now(), place: raw.place || "", race_name: raw.race_name || "名称未設定", course: raw.course || "", time: raw.time || "15:30", race_tags: raw.race_tags || [], horses: list };
}
function evaluateRace(race) {
  const hs = race.horses.map(h => {
    let mult = 1.0;
    if (h.course_rank === "S") mult += 0.14; else if (h.course_rank === "A") mult += 0.08; else if (h.course_rank === "E") mult -= 0.18;
    if (h.jockey_rank === "S") mult += 0.14; else if (h.jockey_rank === "A") mult += 0.08; else if (h.jockey_rank === "E") mult -= 0.18;
    (h.tags || []).forEach(t => {
      if (t.includes("BEST") || t.includes("勝負") || t.includes("揺り戻し")) mult += 0.10;
      if (t.includes("注意")) mult -= 0.12;
    });
    const p = PRESETS[h.mark] || { m3: 1.0, m2: 1.0, wc: 1.0 };
    return { ...h, adj3: h.baseP3 * p.m3 * mult, adj2: h.baseP2 * p.m2 * mult, wc: p.wc };
  });
  const s3 = hs.reduce((a, b) => a + b.adj3, 0) || 1;
  const s2 = hs.reduce((a, b) => a + b.adj2, 0) || 1;
  hs.forEach(h => { h.p3 = Math.min(95, (h.adj3 / s3) * 300); h.p2 = Math.min(h.p3, (h.adj2 / s2) * 200); h.s1 = h.p2 * h.wc; });
  const s1 = hs.reduce((a, b) => a + b.s1, 0) || 1;
  hs.forEach(h => {
    h.p1 = (h.s1 / s1) * 100;
    h.evWin = (h.p1 / 100) * h.odds_win;
    h.evPlace = (h.p3 / 100) * h.odds_place;
    h.isTrap = (h.pop <= 3) && (h.course_rank === "E" || h.jockey_rank === "E" || h.evWin < 0.72);
    h.isGem = (!h.isTrap) && (h.evPlace >= 1.15 || h.evWin >= 1.18 || (h.pop >= 4 && (h.course_rank === "S" || h.jockey_rank === "S")));
  });
  return hs;
}
function generateAllPools(horses, axisMode) {
  const pool = horses.filter(h => h.mark && h.mark !== "消").sort((a, b) => b.p2 - a.p2);
  const res = { "単勝": [], "複勝": [], "ワイド": [], "馬連": [], "馬単": [], "3連複": [], "3連単": [] };
  if (!pool.length) return res;
  const axes = axisMode === "double" ? pool.slice(0, 2) : pool.slice(0, 1);
  const mates = pool.filter(h => !axes.some(a => a.umaban === h.umaban)).slice(0, 5);
  pool.slice(0, 4).forEach(h => {
    const p1 = h.p1 / 100;
    if (p1 * h.odds_win >= 0.95) res["単勝"].push({ key: `WIN_${h.umaban}`, type: "単勝", label: `${h.umaban}`, odds: h.odds_win, prob: p1, ev: p1 * h.odds_win });
    const p3 = h.p3 / 100;
    if (p3 * h.odds_place >= 0.95) res["複勝"].push({ key: `PLC_${h.umaban}`, type: "複勝", label: `${h.umaban}`, odds: h.odds_place, prob: p3, ev: p3 * h.odds_place });
  });
  if (mates.length >= 1) {
    axes.forEach(ax => mates.forEach(mt => {
      const pr = [ax.umaban, mt.umaban].sort((x, y) => x - y);
      const wk = `W_${pr[0]}_${pr[1]}`;
      if (!res["ワイド"].some(x => x.key === wk)) {
        const pw = Math.min(0.75, (ax.p3 / 100) * (mt.p3 / 100) * 1.45);
        const ow = Math.max(1.4, Math.round((0.775 / Math.max(0.02, (ax.marketP1/100)*(mt.marketP1/100)*3.2)) * 10) / 10);
        if (pw * ow >= 1.02) res["ワイド"].push({ key: wk, type: "ワイド", label: `${pr[0]}-${pr[1]}`, odds: ow, prob: pw, ev: pw * ow });
      }
      const uk = `U_${pr[0]}_${pr[1]}`;
      if (!res["馬連"].some(x => x.key === uk)) {
        const pu = Math.min(0.65, (ax.p2 / 100) * (mt.p2 / 100) * 1.15);
        const ou = Math.max(2.2, Math.round((0.775 / Math.max(0.01, (ax.marketP1/100)*(mt.marketP1/100)*1.9)) * 10) / 10);
        if (pu * ou >= 1.05) res["馬連"].push({ key: uk, type: "馬連", label: `${pr[0]}-${pr[1]}`, odds: ou, prob: pu, ev: pu * ou });
      }
      const tk = `T_${ax.umaban}_${mt.umaban}`;
      if (!res["馬単"].some(x => x.key === tk)) {
        const pt = Math.min(0.45, (ax.p1 / 100) * (mt.p2 / 100) * 1.35);
        const ot = Math.max(3.5, Math.round((0.75 / Math.max(0.005, (ax.marketP1/100)*(mt.marketP1/100)*1.1)) * 10) / 10);
        if (pt * ot >= 1.08) res["馬単"].push({ key: tk, type: "馬単", label: `${ax.umaban}→${mt.umaban}`, odds: ot, prob: pt, ev: pt * ot });
      }
    }));
  }
  if (axes[0] && mates.length >= 2) {
    const ax = axes[0];
    for (let i = 0; i < mates.length; i++) for (let j = i + 1; j < mates.length; j++) {
      const tri = [ax.umaban, mates[i].umaban, mates[j].umaban].sort((x, y) => x - y);
      const ps = Math.min(0.45, (ax.p3 / 100) * (mates[i].p3 / 100) * (mates[j].p3 / 100) * 2.1);
      const os = Math.max(4.5, Math.round((0.75 / Math.max(0.005, (ax.marketP1/100)*(mates[i].marketP1/100)*(mates[j].marketP1/100)*5.5)) * 10) / 10);
      if (ps * os >= 1.10) res["3連複"].push({ key: `S3F_${tri.join("_")}`, type: "3連複", label: tri.join("-"), odds: os, prob: ps, ev: ps * os });
      [[mates[i], mates[j]], [mates[j], mates[i]]].forEach(([m2, m3]) => {
        const p3t = Math.min(0.25, (ax.p1 / 100) * (m2.p2 / 100) * (m3.p3 / 100) * 2.4);
        const o3t = Math.max(12.0, Math.round((0.725 / Math.max(0.001, (ax.marketP1/100)*(m2.marketP1/100)*(m3.marketP1/100)*1.4)) * 10) / 10);
        if (p3t * o3t >= 1.15) res["3連単"].push({ key: `S3T_${ax.umaban}_${m2.umaban}_${m3.umaban}`, type: "3連単", label: `${ax.umaban}→${m2.umaban}→${m3.umaban}`, odds: o3t, prob: p3t, ev: p3t * o3t });
      });
    }
  }
  Object.keys(res).forEach(k => res[k].sort((a, b) => b.ev - a.ev));
  return res;
}
