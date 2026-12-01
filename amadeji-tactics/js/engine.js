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
        const ot = Math.max(3.5, Math.round((0.75 / Math.max(0.0001, (ax.marketP1/100)*(mt.marketP1/100)*1.1)) * 10) / 10);
        if (pt * ot >= 1.08) res["馬単"].push({ key: tk, type: "馬単", label: `${ax.umaban}→${mt.umaban}`, odds: ot, prob: pt, ev: pt * ot });
      }
    }));
  }
  if (axes[0] && mates.length >= 2) {
    const ax = axes[0];
    for (let i = 0; i < mates.length; i++) for (let j = i + 1; j < mates.length; j++) {
      const tri = [ax.umaban, mates[i].umaban, mates[j].umaban].sort((x, y) => x - y);
      const ps = Math.min(0.45, (ax.p3 / 100) * (mates[i].p3 / 100) * (mates[j].p3 / 100) * 2.1);
      const os = Math.max(4.5, Math.round((0.75 / Math.max(0.0001, (ax.marketP1/100)*(mates[i].marketP1/100)*(mates[j].marketP1/100)*5.5)) * 10) / 10);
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

function allocateBoardTickets(tickets, budget, defenseType) {
  const unit = 100;
  let available = Math.floor(budget / unit);
  const defense = [];
  const upside = [];
  for (const ticket of tickets) {
    if (ticket.type === defenseType) {
      const needed = Math.max(1, Math.ceil(budget / (ticket.odds * unit)));
      defense.push({ ticket, needed, units: 0 });
    } else {
      upside.push(ticket);
    }
  }

  // Protect the greatest number of defensive tickets within the budget.
  const byCost = [...defense].sort((a, b) => a.needed - b.needed);
  for (const row of byCost) {
    if (row.needed > available) break;
    row.units = row.needed;
    available -= row.units;
  }
  for (const row of byCost) {
    if (available === 0) break;
    if (row.units === 0) {
      row.units = 1;
      available--;
    }
  }
  const rows = defense.filter(row => row.units > 0)
    .map(({ ticket, units }) => ({ ...ticket, role: "防衛", stake: units * unit }));

  // Keep every eligible upside ticket at one unit, then distribute the rest
  // in proportion to inverse odds, assigning leftover units by largest remainder.
  const fundedUpside = upside.slice(0, available);
  if (fundedUpside.length) {
    const extra = available - fundedUpside.length;
    const inverseOdds = fundedUpside.reduce((total, ticket) => total + 1 / ticket.odds, 0);
    const shares = fundedUpside.map(ticket => {
      const quota = extra / ticket.odds / inverseOdds;
      const whole = Math.floor(quota);
      return { ticket, units: 1 + whole, remainder: quota - whole };
    });
    const leftover = available - shares.reduce((total, share) => total + share.units, 0);
    [...shares].sort((a, b) => b.remainder - a.remainder).slice(0, leftover).forEach(share => share.units++);
    rows.push(...shares.map(({ ticket, units }) => ({ ...ticket, role: "上振れ", stake: units * unit })));
  }

  return {
    rows,
    used: rows.reduce((total, row) => total + row.stake, 0),
    uncovered: defense.filter(row => row.units < row.needed).length,
    unfunded: tickets.length - rows.length
  };
}

function calculateBoardSettlements(rows, horses) {
  const entries = rows.filter(row => row.stake > 0).map(row => ({
    type: row.type,
    picks: row.label.split(/[-→]/).map(Number),
    payout: Math.round(row.stake * row.odds)
  }));
  const horseNumbers = [...new Set(horses.map(horse => Number(horse.umaban)))];
  const placeCount = horseNumbers.length >= 8 ? 3 : 2;
  const topTwoTypes = new Set(["単勝", "馬連", "馬単", "ワイド"]);
  let single = null;
  let topTwo = null;
  let allTypes = null;

  for (const first of horseNumbers) for (const second of horseNumbers.length < 2 ? [null] : horseNumbers) {
    if (first === second) continue;
    for (const third of horseNumbers.length < 3 ? [null] : horseNumbers) {
      if (third !== null && (third === first || third === second)) continue;
      const finish = [first, second, third];
      const winners = entries.filter(({ type, picks }) => {
        switch (type) {
          case "単勝": return picks[0] === first;
          case "複勝": return finish.slice(0, placeCount).includes(picks[0]);
          case "馬連": return picks.includes(first) && picks.includes(second);
          case "馬単": return picks[0] === first && picks[1] === second;
          case "ワイド": return picks.every(number => finish.includes(number));
          case "3連複": return third !== null && picks.every(number => finish.includes(number));
          case "3連単": return third !== null && picks.every((number, index) => number === finish[index]);
          default: return false;
        }
      });
      if (winners.length === 1) single = Math.min(single ?? Infinity, winners[0].payout);

      const thirdInvolved = third !== null && winners.some(row => row.picks.includes(third));
      if (!thirdInvolved) {
        const payout = winners.reduce((total, row) => total + (topTwoTypes.has(row.type) ? row.payout : 0), 0);
        if (payout > 0) topTwo = Math.max(topTwo ?? 0, payout);
      } else if (winners.length > 0) {
        const payout = winners.reduce((total, row) => total + row.payout, 0);
        allTypes = Math.max(allTypes ?? 0, payout);
      }
    }
  }
  return { single, topTwo, allTypes };
}

/* === TYCHE CO-HIT MAX PAYOUT START === */
function calcCoHitMaxPayout(rows) {
  if (!Array.isArray(rows) || rows.length === 0) return 0;
  const horseSet = new Set();
  rows.forEach(r => {
    const nums = String(r.label || '').match(/\\d+/g) || [];
    nums.forEach(n => horseSet.add(Number(n)));
  });
  const horses = Array.from(horseSet);
  if (horses.length < 3) {
    return rows.reduce((sum, r) => sum + (Number(r.payout) || 0), 0);
  }
  let maxSum = 0;
  for (let i = 0; i < horses.length; i++) {
    for (let j = i + 1; j < horses.length; j++) {
      for (let k = j + 1; k < horses.length; k++) {
        const top3 = new Set([horses[i], horses[j], horses[k]]);
        const hitSum = rows.reduce((acc, r) => {
          const nums = (String(r.label || '').match(/\\d+/g) || []).map(Number);
          if (nums.length === 0) return acc;
          const isHit = nums.every(n => top3.has(n));
          return acc + (isHit ? (Number(r.payout) || 0) : 0);
        }, 0);
        if (hitSum > maxSum) maxSum = hitSum;
      }
    }
  }
  return maxSum;
}
/* === TYCHE CO-HIT MAX PAYOUT END === */