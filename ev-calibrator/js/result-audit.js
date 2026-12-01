(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.ResultAudit = factory();
})(globalThis, function () {
  "use strict";

  const APP_TITLE = "TRICK LOGIC // EV Calibrator";
  const FORMAT = "trick-logic-result-audit";
  const STORAGE_KEY = "trick_logic_result_audit_v1";
  const VERSION = 1;
  const EV_MIN = 1.20;
  const TOTAL_TOLERANCE = 0.05;
  const EPS = 1e-9;
  const MAX_HORSES = 28;
  const CHARACTERS = ["highVariance", "ability", "endurance", "balance"];
  const SCENARIOS = ["late", "steady", "early"];
  const RISKS = ["frontPressure", "slowTraffic", "biasShift", "conditionChange"];
  const TICKET_SIZE = { win: 1, place: 1, quinella: 2, exacta: 2, wide: 2, trio: 3, trifecta: 3 };
  const RESULT_FIELDS = {
    stage: "保存状態",
    rosterPredictionId: "出走馬一覧",
    scenario: "実際の展開",
    finish: "着順",
    scratches: "出走取消・除外",
    winPayoutPer100: "単勝払戻",
    winOdds: "確定単勝オッズ",
    placeStatus: "複勝対象馬の確認状態",
    placePayouts: "複勝の払戻・オッズ",
    comboPayouts: "連系の払戻・オッズ",
    tickets: "実購入の券種・買い目",
    investedYen: "実投資額",
    returnedYen: "実回収額",
    resultDate: "結果入力日",
    source: "情報源",
    memo: "振り返りメモ"
  };

  function check(condition, message) {
    if (!condition) throw new Error(message);
  }

  const isObject = value => value !== null && typeof value === "object" && !Array.isArray(value);
  const isText = value => typeof value === "string";
  const isInteger = (value, min, max = Number.MAX_SAFE_INTEGER) =>
    Number.isSafeInteger(value) && value >= min && value <= max;
  const isNumber = (value, min, max = Number.MAX_VALUE) =>
    Number.isFinite(value) && value >= min && value <= max;
  const optional = (value, predicate) => value === null || predicate(value);
  const isMoney = value => isInteger(value, 0);
  const isOdds = value => isNumber(value, 1);
  const isId = value => isText(value) && /^[a-z0-9][a-z0-9_-]{0,99}$/i.test(value);
  const distinct = values => new Set(values).size === values.length;
  const member = (value, options) => value === null || options.includes(value);
  const clone = value => JSON.parse(JSON.stringify(value));
  const isEvTarget = ev => Number.isFinite(ev) && ev + EPS >= EV_MIN;

  function isDate(value) {
    if (!isText(value) || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const time = Date.parse(value);
    return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === value;
  }

  function isTimestamp(value) {
    if (!isText(value) || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value)) return false;
    const time = Date.parse(value);
    return Number.isFinite(time) && new Date(time).toISOString() === value;
  }

  function newId() {
    if (globalThis.crypto.randomUUID) return globalThis.crypto.randomUUID();
    return Array.from(globalThis.crypto.getRandomValues(new Uint8Array(16)),
      byte => byte.toString(16).padStart(2, "0")).join("");
  }

  function canonicalName(name) {
    return name.normalize("NFKC").replace(/\s+/gu, "").toLowerCase();
  }

  function raceKey(race) {
    if (!race.date || !race.venue.trim() || race.raceNumber === null) return null;
    return JSON.stringify([race.date, canonicalName(race.venue), race.raceNumber]);
  }

  function emptyStore() {
    return { format: FORMAT, schemaVersion: VERSION, races: [] };
  }

  function validateSnapshot(snapshot) {
    check(isObject(snapshot) && snapshot.predictionDataVersion === VERSION && isTimestamp(snapshot.savedAt),
      "予測データの版または保存日時が無効です。");
    const { race, forecast, horses, allocationBalanced, estimatedBets } = snapshot;
    check(isObject(race) && isText(race.name) && race.name.trim() && isText(race.venue)
      && optional(race.date, isDate) && optional(race.raceNumber, n => isInteger(n, 1, 99))
      && member(race.surface, ["turf", "dirt", "jump"])
      && optional(race.distance, n => isInteger(n, 1, 10000))
      && member(race.going, ["good", "soft", "heavy", "sloppy"])
      && optional(race.fieldSize, n => isInteger(n, 1, MAX_HORSES)),
    "レース基本情報が無効です。");
    check(isObject(forecast) && member(forecast.raceCharacter, CHARACTERS)
      && member(forecast.paceScenario, SCENARIOS) && Array.isArray(forecast.riskTriggers)
      && distinct(forecast.riskTriggers) && forecast.riskTriggers.every(key => RISKS.includes(key))
      && [forecast.riskMemo, forecast.strategyPreset, forecast.strategyName, forecast.bias].every(isText)
      && Object.hasOwn(TICKET_SIZE, forecast.betType) && isNumber(forecast.budget, 0)
      && isNumber(forecast.minEv, 0) && isNumber(forecast.minHit, 0)
      && typeof forecast.floorLockEnabled === "boolean", "予測設定が無効です。");
    check(typeof allocationBalanced === "boolean" && Array.isArray(horses)
      && horses.length > 0 && horses.length <= MAX_HORSES, "予測時の出走馬データが無効です。");
    const nullableDecimal = value => optional(value, Number.isFinite);
    for (const horse of horses) {
      check(isObject(horse) && isInteger(horse.num, 1, MAX_HORSES)
        && isText(horse.name) && horse.name.trim()
        && optional(horse.odds, n => isNumber(n, 1, 999.9))
        && optional(horse.initialOdds, n => isNumber(n, 1, 999.9))
        && [horse.reason, horse.initialOddsTime].every(isText)
        && optional(horse.marketBase, n => isNumber(n, 0, 100 + EPS))
        && nullableDecimal(horse.adjustDelta)
        && optional(horse.effectiveWin, n => isNumber(n, 0))
        && optional(horse.winEv, n => isNumber(n, 0))
        && optional(horse.reboundOk, value => typeof value === "boolean")
        && [horse.strengthFlag, horse.floorLock, horse.evTarget].every(value => typeof value === "boolean"),
      "予測時の馬番・オッズ・勝率のいずれかが無効です。");
      check(horse.evTarget === (allocationBalanced && isEvTarget(horse.winEv)),
        "保存時のEV対象フラグが勝率・EVと一致しません。");
      if (horse.winEv !== null) {
        check(horse.odds !== null && horse.effectiveWin !== null
          && Math.abs(horse.winEv - horse.effectiveWin / 100 * horse.odds) <= EPS,
        "単勝EVが保存時の勝率・オッズと一致しません。");
      }
    }
    check(distinct(horses.map(horse => horse.num)), "予測の馬番が重複しています。");
    if (allocationBalanced) {
      check(horses.every(horse => horse.odds !== null && horse.marketBase !== null && horse.adjustDelta !== null && horse.winEv !== null)
        && Math.abs(horses.reduce((sum, horse) => sum + horse.effectiveWin, 0) - 100) <= TOTAL_TOLERANCE + EPS,
      "検証対象の勝率合計が100%の許容範囲外です。");
    }
    check(Array.isArray(estimatedBets) && estimatedBets.every(bet => isObject(bet) && isText(bet.label)
      && Object.hasOwn(TICKET_SIZE, bet.type) && isOdds(bet.odds) && isNumber(bet.ev, 0)
      && isNumber(bet.prob, 0, 1 + EPS) && isMoney(bet.suggestedStake)), "保存時の買い目候補が無効です。");
  }

  function referencePrediction(record) {
    const pre = record.predictions.filter(prediction => !prediction.savedAfterResult);
    return pre.find(prediction => prediction.preRaceSnapshot.allocationBalanced) || pre[0] || null;
  }

  function actualRoster(record, result = record.actualResult) {
    return record.predictions.find(prediction => prediction.id === result?.rosterPredictionId)?.preRaceSnapshot.horses || [];
  }

  function ticketKey(type, numbers) {
    const ordered = type === "trifecta" || type === "exacta" ? numbers : [...numbers].sort((a, b) => a - b);
    return type + ":" + ordered.join("-");
  }

  function validateActual(result, record) {
    check(isObject(result) && ["draft", "confirmed"].includes(result.stage)
      && isId(result.rosterPredictionId) && member(result.scenario, SCENARIOS), "結果の形式が無効です。");
    const roster = actualRoster(record, result);
    check(roster.length > 0, "結果の照合に使う予測版が見つかりません。");
    const registered = new Set(roster.map(horse => horse.num));
    check(Array.isArray(result.scratches) && result.scratches.every(num => registered.has(num)) && distinct(result.scratches),
      "出走取消・除外に未登録または重複の馬番があります。");
    const isRunner = num => registered.has(num) && !result.scratches.includes(num);
    check(Array.isArray(result.finish) && result.finish.length === 3
      && result.finish.every(num => num === null || isRunner(num)), "着順に出走馬以外の馬番があります。");
    check(distinct(result.finish.filter(num => num !== null)), "着順の馬番が重複しています。");
    const places = Math.min(3, roster.length - result.scratches.length);
    check(result.finish.slice(places).every(num => num === null), "実出走頭数を超える着順が入力されています。");
    check([result.investedYen, result.returnedYen, result.winPayoutPer100].every(n => optional(n, isMoney)),
      "金額は0円以上の整数で入力してください。");
    check(optional(result.winOdds, isOdds), "確定単勝オッズは1.0倍以上で入力してください。");
    check(optional(result.resultDate, isDate) && [result.source, result.memo].every(isText),
      "結果入力日またはメモの形式が無効です。");
    check(["unknown", "confirmed", "unavailable"].includes(result.placeStatus)
      && Array.isArray(result.placePayouts), "複勝の確認状態が無効です。");
    check(result.placeStatus !== "confirmed" || result.placePayouts.length > 0,
      "複勝の確定対象馬を入力してください。");
    check(result.placeStatus !== "unavailable" || result.placePayouts.length === 0,
      "複勝発売なしを選ぶ場合は、複勝払戻の行を空にしてください。");

    check(result.placePayouts.every(payout => isObject(payout) && isRunner(payout.num)
      && optional(payout.payoutPer100, isMoney) && optional(payout.odds, isOdds))
      && distinct(result.placePayouts.map(payout => payout.num)),
    "複勝の馬番・払戻・オッズを確認してください。重複や出走馬以外は入力できません。");
    check(Array.isArray(result.comboPayouts) && result.comboPayouts.every(payout =>
      isObject(payout) && !["place", "win"].includes(payout.type)
      && validateTicket(payout, isRunner) && optional(payout.payoutPer100, isMoney)
      && optional(payout.odds, isOdds) && (payout.payoutPer100 !== null || payout.odds !== null)),
    "連系の券種・買い目・払戻・オッズを確認してください。");
    check(distinct(result.comboPayouts.map(payout => ticketKey(payout.type, payout.numbers))),
      "同じ連系買い目の払戻が重複しています。");
    check(Array.isArray(result.tickets) && result.tickets.every(ticket =>
      isObject(ticket) && validateTicket(ticket, num => registered.has(num)) && optional(ticket.stake, isMoney)),
    "実購入の券種・買い目・金額を確認してください。");
  }

  function validateTicket(ticket, isRunner) {
    return Object.hasOwn(TICKET_SIZE, ticket.type) && Array.isArray(ticket.numbers)
      && ticket.numbers.length === TICKET_SIZE[ticket.type] && distinct(ticket.numbers)
      && ticket.numbers.every(isRunner);
  }

  function validateStore(store) {
    check(isObject(store) && store.format === FORMAT && Array.isArray(store.races), "検証ログのJSON形式ではありません。");
    check(store.schemaVersion === VERSION, "この検証ログのデータ版には対応していません。");
    const ids = new Set();
    const keys = new Set();
    const addId = id => {
      check(isId(id) && !ids.has(id), "レースIDまたは予測IDが重複・無効です。");
      ids.add(id);
    };
    for (const record of store.races) {
      check(isObject(record) && optional(record.sessionId, isId) && Array.isArray(record.predictions)
        && record.predictions.length > 0, "レース記録が無効です。");
      addId(record.id);
      const snapshotKeys = new Set();
      record.predictions.forEach((prediction, i) => {
        check(isObject(prediction) && prediction.version === i + 1 && typeof prediction.savedAfterResult === "boolean",
          "予測版の順序または保存区分が無効です。");
        addId(prediction.id);
        validateSnapshot(prediction.preRaceSnapshot);
        const key = raceKey(prediction.preRaceSnapshot.race);
        if (key !== null) snapshotKeys.add(key);
      });
      check(snapshotKeys.size <= 1 && record.raceKey === ([...snapshotKeys][0] ?? null),
        "同じレースに異なる開催情報が含まれています。");
      if (record.raceKey !== null) {
        check(!keys.has(record.raceKey), "同じ開催日・競馬場・レース番号がファイル内で重複しています。");
        keys.add(record.raceKey);
      }
      const meta = record.auditMetadata;
      check(isObject(meta) && isTimestamp(meta.createdAt) && isTimestamp(meta.updatedAt)
        && Array.isArray(meta.resultRevisions) && meta.resultRevisions.every(revision =>
          isObject(revision) && isTimestamp(revision.at) && Array.isArray(revision.fields)
          && revision.fields.every(key => Object.hasOwn(RESULT_FIELDS, key))),
      "保存日時または結果修正履歴が無効です。");
      if (record.actualResult !== null) validateActual(record.actualResult, record);
    }
    return store;
  }

  function savePrediction(store, snapshot, sessionId) {
    validateSnapshot(snapshot);
    check(isId(sessionId), "編集セッションの識別子が無効です。");
    const key = raceKey(snapshot.race);
    const record = (key === null ? null : store.races.find(item => item.raceKey === key))
      || store.races.find(item => item.raceKey === null && item.sessionId === sessionId);
    const prediction = {
      id: newId(),
      version: (record?.predictions.length || 0) + 1,
      savedAfterResult: Boolean(record?.actualResult),
      preRaceSnapshot: clone(snapshot)
    };
    const saved = {
      id: record?.id || newId(),
      raceKey: key,
      sessionId,
      predictions: [...(record?.predictions || []), prediction],
      actualResult: record?.actualResult || null,
      auditMetadata: {
        createdAt: record?.auditMetadata.createdAt || snapshot.savedAt,
        updatedAt: snapshot.savedAt,
        resultRevisions: record?.auditMetadata.resultRevisions || []
      }
    };
    const races = record ? store.races.map(item => item.id === record.id ? saved : item) : [...store.races, saved];
    return { store: { ...store, races }, record: saved, prediction };
  }

  function saveActual(store, recordId, result, at) {
    const record = store.races.find(item => item.id === recordId);
    check(record, "このレースの記録が見つかりません。");
    check(isTimestamp(at), "修正日時が無効です。");
    validateActual(result, record);
    const before = record.actualResult;
    const fields = Object.keys(RESULT_FIELDS).filter(key =>
      JSON.stringify(before?.[key]) !== JSON.stringify(result[key]));
    if (!fields.length) return { store, record };
    const saved = {
      ...record,
      actualResult: clone(result),
      auditMetadata: {
        ...record.auditMetadata, updatedAt: at,
        resultRevisions: [...record.auditMetadata.resultRevisions, { at, fields }]
      }
    };
    return { store: { ...store, races: store.races.map(item => item.id === recordId ? saved : item) }, record: saved };
  }

  function auditStatus(record) {
    const result = record.actualResult;
    if (!result) return "waiting";
    if (result.stage === "draft") return "draft";
    const numberOfFinishers = Math.min(3, actualRoster(record).length - result.scratches.length);
    if (!referencePrediction(record)?.preRaceSnapshot.allocationBalanced || numberOfFinishers <= 0
      || result.finish.slice(0, numberOfFinishers).some(num => num === null)) return "review";
    return "complete";
  }

  function compareScenario(prediction, result) {
    const expected = prediction?.preRaceSnapshot.forecast.paceScenario;
    if (!expected || prediction.savedAfterResult || !result?.scenario || result.stage !== "confirmed") return "unknown";
    return expected === result.scenario ? "hit" : "miss";
  }

  function matchedPayout(result, ticket) {
    if (ticket.type === "win") {
      return result.finish[0] === ticket.numbers[0] ? { payoutPer100: result.winPayoutPer100, odds: result.winOdds } : null;
    }
    if (ticket.type === "place") {
      return result.placePayouts.find(payout => payout.num === ticket.numbers[0]) || null;
    }
    return result.comboPayouts.find(payout => ticketKey(payout.type, payout.numbers) === ticketKey(ticket.type, ticket.numbers)) || null;
  }

  function summarize(records) {
    const stats = {
      saved: records.length,
      completed: 0,
      scenarios: { hits: 0, misses: 0 },
      targets: 0,
      wins: { hits: 0, total: 0 },
      places: { hits: 0, total: 0 },
      virtual: { races: 0, excluded: 0, bets: 0, investedYen: 0n, returnedYen: 0n },
      purchases: { recorded: 0, races: 0, investedYen: 0n, returnedYen: 0n }
    };
    for (const record of records) {
      const prediction = referencePrediction(record);
      const targets = prediction?.preRaceSnapshot.horses.filter(horse => horse.evTarget) || [];
      stats.targets += targets.length;

      const result = record.actualResult;
      if (result?.stage !== "confirmed") {
        if (targets.length) stats.virtual.excluded++;
        continue;
      }
      if (auditStatus(record) === "complete") stats.completed++;
      const comparison = compareScenario(prediction, result);
      if (comparison === "hit") stats.scenarios.hits++;
      if (comparison === "miss") stats.scenarios.misses++;

      const roster = new Map(actualRoster(record).map(horse => [horse.num, canonicalName(horse.name)]));
      const targetRunners = targets.filter(horse => !result.scratches.includes(horse.num));
      const matched = targetRunners.filter(horse => roster.get(horse.num) === canonicalName(horse.name));
      const winner = result.finish[0];
      const won = matched.some(horse => horse.num === winner);
      if (winner !== null) {
        stats.wins.total += matched.length;
        if (won) stats.wins.hits++;
      }
      if (result.placeStatus === "confirmed") {
        const placed = new Set(result.placePayouts.map(payout => payout.num));
        stats.places.total += matched.length;
        stats.places.hits += matched.filter(horse => placed.has(horse.num)).length;
      }
      if (targetRunners.length) {
        if (matched.length === targetRunners.length && winner !== null && result.winPayoutPer100 !== null) {
          stats.virtual.races++;
          stats.virtual.bets += matched.length;
          stats.virtual.investedYen += BigInt(matched.length) * 100n;
          if (won) stats.virtual.returnedYen += BigInt(result.winPayoutPer100);
        } else {
          stats.virtual.excluded++;
        }
      }

      if (result.investedYen !== null || result.returnedYen !== null) stats.purchases.recorded++;
      if (result.investedYen !== null && result.returnedYen !== null) {
        stats.purchases.races++;
        stats.purchases.investedYen += BigInt(result.investedYen);
        stats.purchases.returnedYen += BigInt(result.returnedYen);
      }
    }
    return stats;
  }

  function aggregate(store) {
    const by = (keys, field) => Object.fromEntries(keys.map(key => [key, summarize(store.races.filter(record =>
      referencePrediction(record)?.preRaceSnapshot.forecast[field] === key))]));
    return {
      overall: summarize(store.races),
      characters: by(CHARACTERS, "raceCharacter"),
      scenarios: by(SCENARIOS, "paceScenario")
    };
  }

  function readStore(raw) {
    let parsed;
    try {
      parsed = JSON.parse(raw);
    } catch (_) {
      throw new Error("JSONを読み取れませんでした。");
    }
    validateStore(parsed);
    return { ...emptyStore(), races: parsed.races };
  }

  function writeBackup(store, exportedAt) {
    return JSON.stringify({ ...store, title: APP_TITLE + "｜検証ログ", exportedAt }, null, 2);
  }

  function stableJSON(value) {
    return JSON.stringify(value, (_, child) => isObject(child)
      ? Object.fromEntries(Object.keys(child).sort().map(key => [key, child[key]]))
      : child);
  }

  function backupOverlap(current, incoming) {
    const ids = new Set(current.races.map(record => record.id));
    const keys = new Set(current.races.map(record => record.raceKey).filter(Boolean));
    const predictionIds = new Set(current.races.flatMap(record => record.predictions.map(prediction => prediction.id)));
    return {
      races: incoming.races.length,
      predictions: incoming.races.reduce((sum, record) => sum + record.predictions.length, 0),
      results: incoming.races.filter(record => record.actualResult).length,
      sameRaceIds: incoming.races.filter(record => ids.has(record.id)).length,
      sameRaces: incoming.races.filter(record => ids.has(record.id) || keys.has(record.raceKey)).length,
      samePredictionIds: incoming.races.reduce((sum, record) => sum
        + record.predictions.filter(prediction => predictionIds.has(prediction.id)).length, 0),
      resultConflicts: incoming.races.filter(record => {
        const match = current.races.find(existing => existing.id === record.id || (record.raceKey && existing.raceKey === record.raceKey));
        return match?.actualResult && record.actualResult && stableJSON(match.actualResult) !== stableJSON(record.actualResult);
      }).length
    };
  }

  function restoreBackup(current, incoming, mode) {
    if (mode === "replace") return validateStore(clone(incoming));
    check(mode === "merge", "復元方法を選択してください。");
    const races = [...current.races];
    for (const source of incoming.races) {
      const byId = races.find(record => record.id === source.id);
      const byRace = source.raceKey ? races.find(record => record.raceKey === source.raceKey) : null;
      check(!byId || !byRace || byId.id === byRace.id, "レースIDと開催情報が異なる記録に一致しました。");
      const existing = byId || byRace;
      if (!existing) {
        races.push(clone(source));
        continue;
      }
      check(!existing.raceKey || !source.raceKey || existing.raceKey === source.raceKey,
        "同じレースIDに異なる開催情報があります。");
      const predictions = [...existing.predictions];
      for (const item of source.predictions) {
        const duplicate = predictions.find(prediction => prediction.id === item.id);
        if (duplicate) {
          check(duplicate.savedAfterResult === item.savedAfterResult
            && stableJSON(duplicate.preRaceSnapshot) === stableJSON(item.preRaceSnapshot),
          "同じ予測IDに異なる予測データがあります。");
        } else {
          predictions.push({ ...clone(item), version: predictions.length + 1 });
        }
      }
      const keepsResult = existing.actualResult !== null;
      const merged = {
        ...existing,
        raceKey: existing.raceKey || source.raceKey,
        predictions,
        actualResult: keepsResult ? existing.actualResult : clone(source.actualResult),
        auditMetadata: {
          ...existing.auditMetadata,
          updatedAt: [existing.auditMetadata.updatedAt, source.auditMetadata.updatedAt].sort().at(-1),
          resultRevisions: keepsResult ? existing.auditMetadata.resultRevisions : clone(source.auditMetadata.resultRevisions)
        }
      };
      races[races.indexOf(existing)] = merged;
    }
    return validateStore({ ...current, races });
  }

  return {
    APP_TITLE, STORAGE_KEY, VERSION, EV_MIN, TOTAL_TOLERANCE, RESULT_FIELDS, TICKET_SIZE,
    aggregate, actualRoster, auditStatus, backupOverlap, compareScenario, emptyStore, isEvTarget,
    matchedPayout, newId, readStore, referencePrediction, restoreBackup, saveActual, savePrediction, ticketKey,
    writeBackup
  };
});
