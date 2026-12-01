(function (root, factory) {
  const resultAudit = typeof module === "object" && module.exports ? require("./result-audit.js") : root.ResultAudit;
  const api = factory(resultAudit);
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.EVCalculator = api;
})(globalThis, function (audit) {
  "use strict";

  const MAX_ANALYSIS_HORSES = 18;
  const TOTAL_TOLERANCE = audit.TOTAL_TOLERANCE;
  const EPS = 1e-9;
  const MIN_ODDS = 1;
  const MAX_ODDS = 999.9;
  const MAX_HORSES = 28;
  const WIN_FLOOR = 10;
  const FLOOR_LEVELS = [10, 10.5, 11, 11.5, 12];
  const validFloorOverride = value => value === 0 || FLOOR_LEVELS.includes(value);
  const HARVILLE_EXPONENTS = { second: 0.85, third: 0.75 };
  const MAX_COMBO_BUDGET = 1000000;
  const MARKS = ["◎", "○", "▲", "△", "☆", "✓", "消"];
  const TYPES = { quinella: "馬連", exacta: "馬単", wide: "ワイド", trio: "3連複" };
  const size = { win: 1, quinella: 2, exacta: 2, wide: 2, trio: 3, trifecta: 3 };

  function prepare(values, inputProblem = "") {
    if (inputProblem) return { error: inputProblem };
    if (!values.length || values.some(value => !Number.isFinite(value) || value < 0)) {
      return { error: "有効な勝率配分案を入力してください。" };
    }
    const total = sumValues(values);
    if (Math.abs(total - 100) > TOTAL_TOLERANCE + EPS) {
      return { error: "勝率配分案の合計を100.00%に揃えてください（許容差 ±0.05ポイント）。" };
    }
    return { probabilities: values.map(value => value / total), total, normalized: Math.abs(total - 100) > EPS };
  }

  function prepareAllocation(allocation) {
    const { rows, problem, floorTotal } = allocation;
    const result = prepare(rows.map(row => row.effective), problem);
    result.rateProblem = allocation.rateErrors?.some(Boolean) ? "連対率・複勝率を 勝率 ≤ 連対率 ≤ 複勝率 ≤ 100% の範囲で確認してください。" : "";
    result.adjustments = allocation.adjustments;
    if (result.error || !floorTotal) return result;
    const shares = redistributeUnlocked(rows, rows.map(row => row.effective));
    if (shares.error) return shares;
    result.probabilities = shares.wins.map(value => value / 100);
    return result;
  }

  function typeProblem(probabilities, type) {
    const count = size[type];
    if (!count) return "対応する券種を選択してください。";
    if (probabilities.length < count) return `この券種の計算には${count}頭以上が必要です。`;
    const needed = type === "wide" ? Math.min(3, probabilities.length) : count;
    if (probabilities.filter(value => value > 0).length < needed) {
      return `この券種の計算には正の勝率を持つ馬が${needed}頭以上必要です。`;
    }
    return "";
  }

  function combinations(items, k) {
    const results = [];
    function collect(start, picked) {
      if (picked.length === k) {
        results.push([...picked]);
        return;
      }
      for (let i = start; i <= items.length - (k - picked.length); i++) {
        picked.push(items[i]);
        collect(i + 1, picked);
        picked.pop();
      }
    }
    collect(0, []);
    return results;
  }

  function orderedTriples([a, b, c]) {
    return [[a, b, c], [a, c, b], [b, a, c], [b, c, a], [c, a, b], [c, b, a]];
  }

  function automaticFinishRates(winRate) {
    return { place2Rate: Math.min(95, winRate * 1.85), place3Rate: Math.min(98, winRate * 2.65) };
  }

  function makeModel(probabilities, { discounted = false, adjustments = [] } = {}) {
    const indices = probabilities.map((_, i) => i);
    const rates = probabilities.map(p => automaticFinishRates(p * 100));
    const weights = (key, exponent) => rates.map((row, i) => {
      const value = adjustments[i]?.[key] ?? row[key];
      return (value / 100) ** (discounted ? exponent : 1);
    });
    const place2Weights = weights("place2Rate", HARVILLE_EXPONENTS.second);
    const place3SecondWeights = weights("place3Rate", HARVILLE_EXPONENTS.second);
    const place3ThirdWeights = weights("place3Rate", HARVILLE_EXPONENTS.third);
    const pairOrders = buildOrders(place2Weights, place3ThirdWeights);
    const tripleOrders = buildOrders(place3SecondWeights, place3ThirdWeights);

    function buildOrders(seconds, thirds) {
      // Sum the remaining weights directly to retain tiny probabilities.
      const remaining = (weights, a, b = -1) => {
        let total = 0;
        for (const i of indices) if (i !== a && i !== b) total += weights[i];
        return total;
      };
      const afterFirst = probabilities.map((_, a) => remaining(seconds, a));
      const topTwo = probabilities.map((first, a) => seconds.map((weight, b) => {
        if (a === b || indices.length < 2) return 0;
        return first * (afterFirst[a] > 0 ? weight / afterFirst[a] : 1 / (indices.length - 1));
      }));
      const afterTwo = probabilities.map((_, a) => probabilities.map((_, b) => remaining(thirds, a, b)));

      return function ordered(a, b, c) {
        const pair = topTwo[a]?.[b] ?? 0;
        if (c === undefined) return pair;
        if (c === a || c === b || thirds[c] === undefined || indices.length < 3) return 0;
        const total = afterTwo[a][b];
        return pair * (total > 0 ? thirds[c] / total : 1 / (indices.length - 2));
      };
    }

    function hitProbability(type, runners) {
      const [a, b, c] = runners;
      const ordered = type === "quinella" || type === "exacta" ? pairOrders : tripleOrders;
      if (type === "win") return probabilities[a] ?? 0;
      if (type === "exacta") return ordered(a, b);
      if (type === "trifecta") return ordered(a, b, c);
      if (type === "trio") return Math.min(1,
        ordered(a, b, c) + ordered(a, c, b) + ordered(b, a, c)
        + ordered(b, c, a) + ordered(c, a, b) + ordered(c, b, a));
      let probability = ordered(a, b) + ordered(b, a);
      if (type === "wide" && indices.length > 2) {
        probability = 0;
        for (const other of indices) {
          if (other === a || other === b) continue;
          probability += ordered(a, b, other) + ordered(b, a, other) + ordered(a, other, b)
            + ordered(b, other, a) + ordered(other, a, b) + ordered(other, b, a);
        }
      }
      return Math.min(1, probability);
    }
    return { hitProbability };
  }

  function biasAdjusted(baseProbability, factor) {
    return Math.min(1, Math.max(0, baseProbability * factor));
  }

  const ticketKey = audit.ticketKey;

  // Allow only floating-point noise at an exact odds boundary (e.g. 4.8 for 25%).
  function meetsOddsLine(odds, target) {
    return odds >= target || target - odds <= 4 * Number.EPSILON * target;
  }

  function priceLines(probability, odds) {
    const actualOdds = Number.isFinite(odds) && odds > 0 ? odds : null;
    const fair = probability > 0 ? 1 / probability : null;
    const fairOdds = Number.isFinite(fair) ? fair : null;
    const target = fairOdds === null ? null : fairOdds * audit.EV_MIN;
    const requiredOdds = Number.isFinite(target) ? target : null;
    const rawEv = Number.isFinite(probability) && actualOdds !== null ? probability * actualOdds : null;
    const excess = actualOdds !== null && requiredOdds !== null ? (actualOdds - requiredOdds) / requiredOdds * 100 : null;
    return {
      fairOdds, requiredOdds, actualOdds, rawEv,
      meetsTarget: actualOdds !== null && requiredOdds !== null && meetsOddsLine(actualOdds, requiredOdds),
      ev: rawEv === null ? null : Number(rawEv.toFixed(2)),
      diffRatio: Number.isFinite(excess) ? excess : null
    };
  }

  function requiredDisplay(target) {
    if (!Number.isFinite(target)) return null;
    if (target > Number.MAX_SAFE_INTEGER / 10) return String(target);
    const lower = Math.floor(target * 10) / 10;
    return (meetsOddsLine(lower, target) ? lower : Math.ceil(target * 10) / 10).toFixed(1);
  }

  function simulate(tickets, horseNumbers) {
    const inputTotal = sumValues(tickets.map(ticket => ticket.stake ?? 0));
    const result = { inputTotal, patterns: [], allPatterns: 0, losingPatterns: 0, trigami: 0 };
    if (!tickets.length) return { ...result, error: "検討買い目を追加してください。" };
    if (tickets.some(ticket => ticket.stake === null)) return { ...result, error: "購入額を全行に入力してください。購入しない行は0円にできます。" };
    if (!Number.isSafeInteger(inputTotal) || inputTotal <= 0) return { ...result, error: "総投資額が0円か、計算できる範囲を超えています。" };
    const staked = tickets.filter(ticket => ticket.stake > 0);
    if (staked.some(ticket => ticket.odds === null || !Number.isFinite(ticket.stake * ticket.odds))) {
      return { ...result, error: "購入額のある行に有効な実オッズを入力してください。" };
    }
    const payoutByTicket = new Map(staked.map(ticket => [ticket.key, ticket.stake * ticket.odds]));
    const lastCount = Math.min(3, horseNumbers.length);
    const depth = staked.some(ticket => ticket.type === "wide" || ticket.type === "trio") ? lastCount : Math.min(2, lastCount);
    const finishGroups = combinations(horseNumbers, depth);
    const pay = (type, numbers) => payoutByTicket.get(ticketKey(type, numbers)) || 0;
    for (const group of finishGroups) {
      const orders = depth === 3 ? orderedTriples(group) : [group, [...group].reverse()];
      for (const order of orders) {
        const [a, b, c] = order;
        result.allPatterns++;
        const paid = pay("quinella", [a, b]) + pay("exacta", [a, b]) + pay("wide", [a, b])
          + (depth === 3 ? pay("wide", [a, c]) + pay("wide", [b, c]) + pay("trio", [a, b, c]) : 0);
        if (!Number.isFinite(paid)) return { ...result, patterns: [], error: "払戻額が計算できる範囲を超えています。" };
        if (paid === 0) {
          result.losingPatterns++;
          continue;
        }
        const trigami = paid + EPS < inputTotal;
        if (trigami) result.trigami++;
        result.patterns.push({ order, paid, ratio: paid / inputTotal, trigami });
      }
    }
    result.patterns.sort((a, b) => a.ratio - b.ratio);
    return result;
  }

  function allocateComboPortfolio(selected, horseNumbers, budgetYen, strategy) {
    const candidates = selected.map(ticket => ({ ...ticket, ...priceLines(ticket.probability, ticket.odds) }))
      .filter(ticket => ticket.meetsTarget);
    const selection = { eligibleCount: candidates.length, excludedCount: selected.length - candidates.length };
    if (!candidates.length) return { ...selection, error: "検討に追加した行に、実オッズがありEV 1.20を達成した買い目がありません。" };
    if (!Number.isInteger(budgetYen) || budgetYen < 100 || budgetYen > MAX_COMBO_BUDGET) {
      return { ...selection, error: "総予算を100〜1,000,000円の整数で入力してください。" };
    }
    const units = Math.floor(budgetYen / 100);
    if (units < candidates.length) {
      return { ...selection, error: `${candidates.length}点すべてに配分するには${candidates.length * 100}円以上必要です。` };
    }

    const extra = units - candidates.length;
    let counts;
    if (strategy === "equal") {
      // Increment the lowest individual payout first to maximize the minimum in 100-yen units.
      counts = candidates.map(() => 1);
      for (let unit = 0; unit < extra; unit++) {
        let lowest = 0;
        for (let i = 1; i < candidates.length; i++) {
          if (counts[i] * candidates[i].actualOdds < counts[lowest] * candidates[lowest].actualOdds) lowest = i;
        }
        counts[lowest]++;
      }
    } else if (strategy === "ev") {
      const maxEv = Math.max(...candidates.map(ticket => ticket.rawEv));
      const weights = candidates.map(ticket => ticket.rawEv / maxEv);
      counts = distributeUnits(weights, extra).map(count => count + 1);
    } else {
      return { ...selection, error: "配分方法を選択してください。" };
    }

    const tickets = candidates.map((ticket, i) => ({ ...ticket, stake: counts[i] * 100 }));
    const simulation = simulate(tickets, horseNumbers);
    if (simulation.error) return { ...selection, error: simulation.error };
    const min = simulation.patterns[0]?.ratio ?? null;
    const max = simulation.patterns.at(-1)?.ratio ?? null;
    return {
      ...selection, tickets, simulation, budgetYen,
      unusedYen: budgetYen - simulation.inputTotal,
      combinedOdds: min !== null && Math.abs(min - max) <= EPS ? min : null,
      recoveryRange: min === null ? null : { min, max }
    };
  }

  function readDecimal(value, suffix = "") {
    if (typeof value === "number") return Number.isFinite(value) ? value : null;
    if (typeof value !== "string") return null;
    let text = value.normalize("NFKC").trim().replace(/\u2212/g, "-");
    if (suffix && text.endsWith(suffix)) text = text.slice(0, -suffix.length).trim();
    if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(text)) return null;
    const number = Number(text);
    return Number.isFinite(number) ? number : null;
  }

  function readOdds(value) {
    const odds = readDecimal(value, "倍");
    return odds !== null && odds >= MIN_ODDS && odds <= MAX_ODDS ? odds : null;
  }

  function readUpdatedAt(value) {
    if (typeof value !== "string") return null;
    const match = value.trim().replaceAll("/", "-").match(
      /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2})(:\d{2}(?:\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})?$/
    );
    if (!match) return null;
    const [, date, clock, seconds = ":00", zone = "+09:00"] = match;
    const midnight = new Date(date + "T00:00:00Z");
    if (!Number.isFinite(+midnight) || midnight.toISOString().slice(0, 10) !== date) return null;
    if (clock.slice(0, 2) > "23") return null;
    const instant = new Date(date + "T" + clock + seconds + zone);
    return Number.isFinite(+instant) ? instant.toISOString() : null;
  }

  function readDelta(value) {
    const delta = readDecimal(value, "%");
    return delta !== null && Math.abs(delta * 100) <= Number.MAX_SAFE_INTEGER ? delta : null;
  }

  function sumValues(values) {
    return values.reduce((sum, value) => sum + value, 0);
  }

  // 配分と表示に使う整数の最大剰余方式。同じ余りは馬番の小さい順。
  function distributeUnits(weights, units, horses) {
    const total = sumValues(weights);
    if (total <= 0 || units <= 0) return weights.map(() => 0);
    const exacts = weights.map(w => (w / total) * units);
    const shares = exacts.map(Math.floor);
    const order = exacts
      .map((exact, i) => ({ i, remainder: exact - shares[i] }))
      .sort((a, b) => b.remainder - a.remainder || (horses ? horses[a.i].num - horses[b.i].num : a.i - b.i));
    const extra = units - sumValues(shares);
    for (let i = 0; i < extra; i++) shares[order[i].i]++;
    return shares;
  }

  function computeMarketProbs(horses) {
    const raws = horses.map(h => {
      const odds = readOdds(h.odds);
      return odds === null ? 0 : 80 / odds;
    });
    const rawTotal = sumValues(raws);
    const bases = raws.map(raw => rawTotal > 0 ? (raw / rawTotal) * 100 : 0);
    const displayUnits = distributeUnits(raws, 10000, horses);
    return { raws, rawTotal, bases, displayUnits };
  }

  function computePopularityRanks(horses) {
    const indexed = horses.map((h, i) => ({ i, num: h.num, odds: readOdds(h.odds) }))
      .filter(h => h.odds !== null)
      .sort((a, b) => a.odds - b.odds || a.num - b.num);
    const ranks = horses.map(() => 0);
    indexed.forEach(({ i }, pos) => { ranks[i] = pos + 1; });
    return ranks;
  }

  function migrateLegacyWinPct(horses) {
    const { bases } = computeMarketProbs(horses);
    horses.forEach((horse, i) => {
      if (!Object.hasOwn(horse, "adjustDelta")) {
        const oldWin = readDecimal(horse.winPct, "%");
        horse.adjustDelta = oldWin === null ? 0 : Math.max(0, oldWin) - bases[i];
      }
      delete horse.winPct;
    });
  }

  function computeRebound(horse, odds, rank) {
    const initialOdds = readOdds(horse.initialOdds);
    const reboundPct = initialOdds === null || odds === null ? null : (odds - initialOdds) / initialOdds * 100;
    const reboundOk = reboundPct !== null && reboundPct >= 15 - EPS && rank >= 4 && rank <= 7;
    return { initialOdds, reboundPct, reboundOk };
  }

  function computeWinAllocation(horses, floorEnabled) {
    const market = computeMarketProbs(horses);
    const ranks = computePopularityRanks(horses);
    const rows = horses.map((horse, i) => {
      const odds = readOdds(horse.odds);
      const validDelta = Number.isFinite(horse.adjustDelta);
      const popular = ranks[i] >= 4 && ranks[i] <= 6;
      const eligible = popular || horse.strengthFlag === true;
      const automaticFloor = floorEnabled && eligible && horse.floorLock !== false ? WIN_FLOOR : 0;
      const floor = validFloorOverride(horse.floorOverride) ? horse.floorOverride : automaticFloor;
      const requested = odds === null || !validDelta
        ? null : Math.max(0, market.bases[i] + horse.adjustDelta);
      const effective = requested === null ? null : Math.max(floor, requested);
      return {
        odds, validDelta, popular, eligible, floor, requested, effective,
        ...computeRebound(horse, odds, ranks[i]),
        raw: market.raws[i],
        base: market.bases[i],
        displayMarket: market.displayUnits[i] / 100,
        rank: ranks[i],
        correction: requested === null ? 0 : effective - requested,
        ev: effective === null ? null : (effective / 100) * odds
      };
    });
    const adjustments = horses.map(horse => ({ place2Rate: horse.place2Rate ?? null, place3Rate: horse.place3Rate ?? null }));
    const rateErrors = adjustments.map(({ place2Rate, place3Rate }, i) => {
      const win = rows[i].effective;
      const invalid = (value, min) => value !== null && (!Number.isFinite(value) || value < min - EPS || value > 100);
      return invalid(place2Rate, win ?? 0) || invalid(place3Rate, place2Rate ?? win ?? 0);
    });
    const total = sumValues(rows.map(row => row.effective ?? 0));
    const floorTotal = sumValues(rows.map(row => row.floor));
    const deltaTotal = rows.every(row => row.validDelta)
      ? sumValues(horses.map(h => h.adjustDelta)) : null;
    let problem = "";
    if (!rows.length) problem = "出走馬を読み込んでください。";
    else if (rows.some(row => row.odds === null)) problem = "単勝オッズを1.0〜999.9倍の範囲で入力してください。";
    else if (deltaTotal === null) problem = "増減調整を数値で入力してください。";
    else if (floorTotal > 100) problem = "再配分できません。下限ロックの合計が100.00%を超えています。一部のロックを解除してください。";
    const balanced = !problem && Math.abs(total - 100) <= EPS;
    const displayEffective = balanced
      ? distributeUnits(rows.map(row => row.effective), 10000, horses)
      : null;
    return { rows, market, total, floorTotal, deltaTotal, balanced, displayEffective, problem, adjustments, rateErrors };
  }

  function shownEffective(allocation, i) {
    return allocation.displayEffective ? allocation.displayEffective[i] / 100 : allocation.rows[i].effective;
  }

  function getDriftStats(horse) {
    const values = Array.isArray(horse.oddsHistory) && horse.oddsHistory.length
      ? horse.oddsHistory : [horse.odds];
    const hist = values.map(readOdds).filter(odds => odds !== null);
    const first = hist[0];
    const last = hist[hist.length - 1];
    const prev = hist.length >= 2 ? hist[hist.length - 2] : first;
    const reboundPct = prev > 0 ? ((last - prev) / prev) * 100 : 0;
    const totalShiftPct = first > 0 ? ((last - first) / first) * 100 : 0;
    const isRebound = reboundPct >= 15 || (totalShiftPct >= 15 && last > prev);
    return { hist, first, prev, last, reboundPct, totalShiftPct, isRebound };
  }

  function estimateComboOdds(horses, indices, betType, mktProbs) {
    if (betType === "win") return horses[indices[0]].odds;
    const mp = indices.map(i => Math.max(0.0005, (mktProbs[i] || 0.1) / 100));
    if (betType === "quinella" || betType === "exacta") {
      const raw = (1 / Math.max(0.001, mp[0] * mp[1] * (betType === "exacta" ? 1.1 : 2.2))) * 0.78;
      return Math.max(1.5, Math.min(999.9, raw));
    }
    if (betType === "wide") {
      const raw = (1 / Math.max(0.002, mp[0] * mp[1] * 4.8)) * 0.78;
      return Math.max(1.2, Math.min(499.9, raw));
    }
    if (betType === "trio") {
      const raw = (1 / Math.max(0.0002, mp[0] * mp[1] * mp[2] * 14)) * 0.75;
      return Math.max(2.0, Math.min(999.9, raw));
    }
    if (betType === "trifecta") {
      const raw = (1 / Math.max(0.00005, mp[0] * mp[1] * mp[2] * 6)) * 0.72;
      return Math.max(3.0, Math.min(999.9, raw));
    }
    return 10;
  }

  function allocateDutching(items, budgetYen) {
    const units = Math.max(0, Math.floor((Number(budgetYen) || 0) / 100));
    if (!items.length || units <= 0) return items.map(it => ({ ...it, stake: 0 }));

    const weights = items.map(it => Math.max(0.01, Math.pow(it.ev, 1.4) * Math.sqrt(Math.max(0.005, it.prob))));
    const wSum = weights.reduce((a, b) => a + b, 0);
    const counts = weights.map(w => Math.floor((w / wSum) * units));
    let used = counts.reduce((a, b) => a + b, 0);

    const rems = weights.map((w, i) => ({ i, rem: ((w / wSum) * units) - counts[i] })).sort((a, b) => b.rem - a.rem);
    for (let k = 0; k < units - used && k < rems.length; k++) {
      counts[rems[k].i]++;
    }

    return items.map((it, idx) => ({ ...it, stake: counts[idx] * 100 }));
  }

  function redistributeUnlocked(rows, desired, horses) {
    const wins = rows.map(row => row.floor > 0 ? row.effective : 0);
    const unlocked = rows.flatMap((row, i) => row.floor ? [] : [i]);
    const remainder = 100 - sumValues(wins);
    if (remainder < -EPS || (!unlocked.length && Math.abs(remainder) > EPS)) {
      return { error: "ロック中の勝率を保ったまま100%にできません。個別ロックか対象馬の配分を見直してください。" };
    }
    if (remainder <= 0 || !unlocked.length) return { wins };
    let weights = unlocked.map(i => Math.max(0, desired[i]));
    if (!weights.some(weight => weight > 0)) weights = unlocked.map(() => 1);
    const totalWeight = sumValues(weights);
    if (!horses) {
      unlocked.forEach((i, k) => { wins[i] = remainder * weights[k] / totalWeight; });
      return { wins };
    }
    const units = Math.round(remainder * 100);
    const distributed = distributeUnits(weights, units, unlocked.map(i => horses[i]));
    unlocked.forEach((i, k) => { wins[i] = distributed[k] / 100; });
    // A locked market share may contain fractions of a hundredth. Retain them exactly.
    const largest = unlocked.reduce((a, b) => wins[a] >= wins[b] ? a : b);
    wins[largest] += remainder - units / 100;
    return { wins };
  }

  function planWinRedistribution(horses, allocation, presetTargets = null) {
    if (allocation.problem) return { error: allocation.problem };
    const { rows } = allocation;
    const plan = redistributeUnlocked(rows, presetTargets || rows.map(row => row.requested), horses);
    if (plan.error) return plan;
    const adjustments = rows.map((row, i) => row.floor ? horses[i].adjustDelta : plan.wins[i] - row.base);
    return { wins: plan.wins, adjustments };
  }

  function suggestRaceCharacters(c) {
    const ageFit = c.age === "threeAutumn" || c.age === "older";
    const graded = ["g1", "g2", "g3"].includes(c.raceClass);
    const gradeName = { g1: "GⅠ", g2: "GⅡ", g3: "GⅢ" }[c.raceClass];
    const reasons = {
      highVariance: [
        c.age === "two" && "2歳戦",
        c.age === "threeSpring" && c.career === "shallow" && "キャリアが浅い馬の多い3歳春戦",
        c.weight === "handicap" && c.fieldSize >= 16 && `${c.fieldSize}頭のハンデ戦（16頭以上）`
      ],
      ability: [
        ["twoWin", "threeWin"].includes(c.raceClass) && "2勝〜3勝クラス",
        ageFit && graded && c.weight === "fixed" && `3歳秋〜古馬の定量${gradeName}`,
        ageFit && graded && c.weight === "separate" && `3歳秋〜古馬の別定${gradeName}`,
        ageFit && graded && !c.weight && `3歳秋〜古馬の${gradeName}（定量・別定か確認が必要）`
      ],
      endurance: [
        c.surface === "turf" && c.distance >= 2400 && `芝${c.distance}m（2400m以上）`,
        c.going === "heavy" && "重馬場",
        c.going === "sloppy" && "不良馬場",
        c.toughCourse === "confirmed" && "洋芝・急坂などタフなコース条件を確認"
      ]
    };
    const candidates = Object.entries(reasons).map(([key, tests]) => [key, tests.filter(Boolean)])
      .filter(([, matches]) => matches.length);
    const complete = c.age && c.raceClass && c.weight && c.surface && c.distance && c.going && c.toughCourse
      && (c.age !== "threeSpring" || c.career) && (c.weight !== "handicap" || c.fieldSize);
    return { candidates, complete };
  }

  function suggestPaceScenarios(c) {
    const reasons = {
      late: c.paceEvidence === "late" ? ["隊列・過去ラップに前半を抑えられる材料"] : [],
      steady: c.paceEvidence === "steady" ? ["隊列・過去ラップに高い巡航水準が続く材料"] : [],
      early: c.paceEvidence === "early" ? ["隊列・過去ラップに前半から競り合う材料"] : []
    };
    if (c.frontRunners >= 4) reasons.early.push(`逃げ・先行想定が${c.frontRunners}頭。主張の重なりを確認`);
    return Object.entries(reasons).filter(([, matches]) => matches.length);
  }

  return {
    MAX_ANALYSIS_HORSES, TYPES, TOTAL_TOLERANCE, biasAdjusted, combinations, makeModel, automaticFinishRates, orderedTriples,
    prepare, prepareAllocation, FLOOR_LEVELS, validFloorOverride, priceLines, requiredDisplay, simulate, allocateComboPortfolio, ticketKey, typeProblem, ticketSizes: size,
    HARVILLE_EXPONENTS, MAX_COMBO_BUDGET, EPS, MIN_ODDS, MAX_ODDS, MAX_HORSES, WIN_FLOOR, MARKS, readDecimal, readOdds, readDelta, readUpdatedAt, sumValues,
    computeMarketProbs, computePopularityRanks, computeWinAllocation, migrateLegacyWinPct, computeRebound,
    getDriftStats, shownEffective, estimateComboOdds, allocateDutching, planWinRedistribution,
    suggestRaceCharacters, suggestPaceScenarios
  };
});
