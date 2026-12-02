(function (root, factory) {
  const calc = typeof module === "object" && module.exports ? require("./calculator.js") : root.EVCalculator;
  const api = factory(calc);
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.EVParser = api;
})(globalThis, function (calc) {
  "use strict";

  const {
    TYPES, ticketKey, ticketSizes: size, MARKS, MAX_HORSES, EPS,
    readDecimal, readOdds, readDelta, getDriftStats, computeWinAllocation, shownEffective
  } = calc;
  const DEFAULT_GAS_WIN_ODDS = 10.0;

  function readHorseNum(value) {
    const stripped = String(value ?? "").normalize("NFKC").replace(/[【\[\(】\]\)]/g, "").trim();
    if (!/^\d+$/.test(stripped)) return null;
    const num = Number(stripped);
    return num >= 1 && num <= MAX_HORSES ? num : null;
  }

  function canonicalHorseName(name) {
    return name.normalize("NFKC").replace(/\s+/gu, "").toLowerCase();
  }

  function splitMarkdownRow(line) {
    const text = line.trim();
    const cells = [""];
    let hasDelimiter = false;
    let trailingDelimiter = false;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (ch === "\\" && (text[i + 1] === "|" || text[i + 1] === "\\")) {
        cells[cells.length - 1] += text[++i];
        trailingDelimiter = false;
      } else if (ch === "|") {
        cells.push("");
        hasDelimiter = true;
        trailingDelimiter = true;
      } else {
        cells[cells.length - 1] += ch;
        trailingDelimiter = false;
      }
    }
    if (!hasDelimiter) return null;
    if (text.startsWith("|")) cells.shift();
    if (trailingDelimiter) cells.pop();
    return cells.map(cell => cell.trim());
  }

  function allocationCells(line) {
    return line.includes("\t") ? line.split("\t") : splitMarkdownRow(line);
  }

  function isAllocationHeader(cells) {
    const first = cells[0]?.normalize("NFKC").replace(/[*_`\s]/g, "") || "";
    return /^(馬番|馬番号|番号|horse(?:number|no\.?)|num|no\.?)$/i.test(first);
  }

  function isAllocationSummary(cells) {
    const first = cells[0]?.normalize("NFKC").replace(/[*_`\s]/g, "") || "";
    return /^(計|合計|総計|全\d+頭)(?:[(:（：].*)?$/.test(first)
      || (!first && /^(計|合計|総計|全\d+頭)$/.test(cells[1]?.normalize("NFKC").trim() || ""));
  }

  function looksLikeAllocation(lines) {
    const hasTimes = lines.some(({ text }) => /^#\s*TIME\b/i.test(text.trim()));
    return lines.some(({ text }) => {
      const cells = allocationCells(text);
      if (!cells) return false;
      if (isAllocationHeader(cells) && cells.some(cell => /勝率|増減|EV/i.test(cell))) return true;
      if (!text.includes("\t")) return cells.length >= 6 || (/^\s*\|/.test(text) && cells.length >= 2);
      if (cells.length >= 6 && cells.slice(3, 7).some(cell => /[%％]/.test(cell))) return true;
      return !hasTimes && cells.length >= 9;
    });
  }

  function parseAllocationRows(lines) {
    const rows = [];
    const errors = [];
    const columnErrors = [];
    const seen = new Set();
    let skipped = 0;
    for (const { text, line } of lines) {
      if (/^`{3}/.test(text.trim())) {
        skipped++;
        continue;
      }
      const cells = allocationCells(text);
      if (cells && (isAllocationHeader(cells) || isAllocationSummary(cells)
        || cells.every(cell => /^:?-{3,}:?$/.test(cell.trim())))) {
        skipped++;
        continue;
      }
      if (!cells || cells.length !== 9) {
        const columns = cells?.length ?? oddsColumns(text.trim()).length;
        columnErrors.push(columns);
        errors.push(`${line}行目　タブ区切りまたはMarkdownで9列必要です（${columns}列を検出）。`);
        continue;
      }
      const num = readHorseNum(cells[0]);
      const name = cells[1].trim();
      const odds = readOdds(cells[2]);
      const adjustDelta = readDelta(cells[5]);
      const problems = [];
      if (num === null) problems.push("馬番が欠落、または範囲外");
      else if (seen.has(num)) problems.push(`${num}番が重複`);
      if (num !== null) seen.add(num);
      if (!name) problems.push("馬名が空欄");
      if (odds === null) problems.push("単勝オッズが無効（1.0〜999.9倍）");
      if (adjustDelta === null) problems.push("増減調整が無効（例 +2.50%）");
      if (problems.length) {
        errors.push(`${line}行目　${problems.join("、")}。`);
        continue;
      }
      rows.push({ line, num, name, odds, adjustDelta, cells, reason: cells[8].trim() });
    }
    return { rows, errors, skipped, columnErrors };
  }

  function oddsColumns(text) {
    return /^[【\[(（]?[0-9０-９]+[】\])）]?\s*[,，]/.test(text)
      ? text.split(/[,，]/).map(value => value.trim())
      : text.split(/\s+/);
  }

  function parseOddsRows(lines) {
    const rows = [];
    const errors = [];
    const columnErrors = [];
    const seen = new Set();
    let timestamps = [];
    let skipped = 0;
    for (const { text, line } of lines) {
      const trimmed = text.trim();
      if (/^#\s*TIME\b/i.test(trimmed)) {
        timestamps = trimmed.replace(/^#\s*TIME\b/i, "").trim().split(/\s+/).filter(Boolean);
        skipped++;
        continue;
      }
      const parts = oddsColumns(trimmed);
      if (!/^[【\[(（]?[0-9０-９]/.test(parts[0])) {
        skipped++;
        continue;
      }
      const num = readHorseNum(parts[0]);
      if (parts.length < 3) {
        columnErrors.push(parts.length);
        errors.push(`${line}行目　馬番・馬名・単勝オッズの3列が必要です。`);
        continue;
      }
      if (num === null || seen.has(num)) {
        errors.push(num === null ? `${line}行目　馬番が無効です。` : `${line}行目　${num}番が重複しています。`);
        continue;
      }
      seen.add(num);
      const nameTokens = [];
      const oddsHistory = [];
      let invalidOdds = false;
      for (const token of parts.slice(1)) {
        const number = readDecimal(token, "倍");
        if (number !== null && !nameTokens.length) continue; // 馬名の前の人気欄
        if (number !== null || /^(?:NaN|Infinity|[-−―]+)$/i.test(token)) {
          const odds = readOdds(token);
          if (odds === null) invalidOdds = true;
          else oddsHistory.push(odds);
        } else if (!oddsHistory.length && !/^(牡|牝|セ)\d$/.test(token)) {
          nameTokens.push(token);
        }
      }
      if (!nameTokens.length || !oddsHistory.length || invalidOdds) {
        errors.push(`${line}行目　馬名と有効な単勝オッズ（1.0〜999.9倍）が必要です。`);
        continue;
      }
      rows.push({ line, num, name: nameTokens.join(" "), odds: oddsHistory.at(-1), oddsHistory, adjustDelta: 0, reason: "" });
    }
    return { rows, errors, skipped, timestamps, columnErrors };
  }

  function newRaceHorse(row, i) {
    const oddsHistory = row.oddsHistory || [row.odds];
    return {
      num: row.num, name: row.name, odds: row.odds, oddsHistory,
      mark: MARKS[Math.min(i, 3)],
      tags: getDriftStats({ odds: row.odds, oddsHistory }).isRebound ? ["反発"] : [],
      adjustDelta: row.adjustDelta, reason: row.reason, strengthFlag: false, floorLock: true,
      initialOdds: null, initialOddsTime: ""
    };
  }

  function readLatestRace(data, raceTypes) {
    if (!data || typeof data.raceName !== "string" || !data.raceName.trim() || data.raceName.length > 160) {
      throw new Error("raceNameを確認してください。");
    }
    const raceCharacter = data.raceType == null ? null
      : Object.keys(raceTypes).find(key => key === data.raceType || raceTypes[key].name === data.raceType);
    if (raceCharacter === undefined) throw new Error("raceTypeを確認してください。");
    if (!Array.isArray(data.horses) || !data.horses.length || data.horses.length > 18) {
      throw new Error("出走馬は1〜18頭で指定してください。");
    }

    const used = new Set();
    const horses = data.horses.map((row, index) => {
      if (!row || typeof row !== "object") throw new Error((index + 1) + "行目の馬データを確認してください。");
      const { num, name, odds, adj = 0, place2Rate = null, place3Rate = null, locked10 = false, roman = false, memo = "" } = row;
      const validRate = value => value === null || (Number.isFinite(value) && value >= 0 && value <= 100);
      if (!Number.isInteger(num) || num < 1 || num > 28 || used.has(num)
        || typeof name !== "string" || !name.trim() || name.length > 80 || !Number.isFinite(odds) || readOdds(odds) === null
        || !Number.isFinite(adj) || Math.abs(adj) > 100 || !validRate(place2Rate) || !validRate(place3Rate)
        || typeof locked10 !== "boolean" || typeof roman !== "boolean" || typeof memo !== "string" || memo.length > 1024) {
        throw new Error((index + 1) + "行目の馬番・数値・タグ・メモを確認してください。");
      }
      used.add(num);
      const horse = newRaceHorse({ num, name: name.trim(), odds, adjustDelta: adj, reason: memo }, index);
      return { ...horse, place2Rate, place3Rate, floorOverride: locked10 ? 10 : 0, tags: roman ? ["romance"] : [] };
    });
    const allocation = computeWinAllocation(horses, false);
    if (allocation.problem) throw new Error(allocation.problem);
    if (allocation.rateErrors.some(Boolean)) throw new Error("勝率・連対率・複勝率の大小関係を確認してください。");
    const updatedAt = data.updatedAt ?? null;
    if (updatedAt !== null && !calc.readUpdatedAt(updatedAt)) throw new Error("updatedAtの日付と時刻を確認してください。");
    return { title: data.raceName.trim(), raceCharacter, updatedAt, horses };
  }

  function readRaceFeed(data, raceTypes, raceTypeAliases) {
    const isGas = Array.isArray(data?.races);
    const races = isGas ? data.races : [data];
    return {
      isGas,
      races: races.map(race => {
        const title = (typeof race?.raceName === "string" && race.raceName.trim()) || "名称未設定のレース";
        const id = String(race?.raceId ?? [race?.date, race?.venue, race?.raceNumber, title].join("|"));
        const entry = { id, title, label: [race?.venue, race?.raceNumber && `${race.raceNumber}R`, title].filter(Boolean).join(" ") };
        if (Array.isArray(race?.horses) && race.horses.length === 0) return { ...entry, waiting: true };
        try {
          const raceType = raceTypeAliases.get(race?.raceType) ?? race?.raceType;
          const stamp = race?.updatedAt ?? (isGas ? data.updatedAt : null);
          const updatedAt = typeof stamp === "string" ? stamp.trim().replace(/\s+最終更新(?:（[^）]*）)?$/, "") : stamp;
          const latest = readLatestRace({
            ...race, raceType, updatedAt,
            horses: isGas && Array.isArray(race.horses) ? race.horses.map(row => ({
              ...row, num: readHorseNum(row?.number ?? row?.num),
              odds: readOdds(row?.winOdds ?? row?.odds ?? DEFAULT_GAS_WIN_ODDS)
            })) : race?.horses
          }, raceTypes);
          const conditions = { ...race };
          if (isGas) {
            // Spreadsheet dates can include a time and UTC offset. Use the JST calendar date.
            const date = typeof race.date === "string" ? race.date.trim() : "";
            if (date && !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
              const instant = Date.parse(date);
              conditions.date = Number.isFinite(instant) ? new Date(instant + 9 * 3600000).toISOString().slice(0, 10) : "";
            }
            latest.horses.forEach((horse, index) => {
              const row = race.horses[index];
              horse.feedDetails = Object.entries({ 騎手: row.jockey, 父: row.sire, 母父: row.bms,
                素点: row.baseScore, 馬場補正: row.trackBonus, 複勝オッズ: row.placeOdds,
                仮単勝オッズ: row.winOdds == null && row.odds == null ? horse.odds.toFixed(1) : null })
                .filter(([, value]) => typeof value === "number" || (typeof value === "string" && value.trim()))
                .map(([label, value]) => `${label} ${String(value).trim().slice(0, 80)}`).join(" ／ ");
            });
          }
          return { ...entry, latest, conditions };
        } catch (error) {
          return { ...entry, error: error.message };
        }
      })
    };
  }

  function planPasteImport(raw, format, mode, { horses, floorLockEnabled }) {
    const lines = raw.split(/\r?\n/).map((text, i) => ({ text, line: i + 1 })).filter(({ text }) => text.trim());
    const ai = format === "allocation" || (format === "auto" && looksLikeAllocation(lines));
    const parsed = ai ? parseAllocationRows(lines) : parseOddsRows(lines);
    const update = ai && mode === "update";
    const nextHorses = update ? JSON.parse(JSON.stringify(horses)) : [];
    const entries = [];
    const warnings = [];
    for (const row of parsed.rows) {
      if (!update) {
        entries.push({ row, i: nextHorses.length });
        nextHorses.push(newRaceHorse(row, nextHorses.length));
        continue;
      }
      const i = nextHorses.findIndex(horse => horse.num === row.num);
      const horse = nextHorses[i];
      if (!horse) {
        parsed.errors.push(`${row.line}行目　現レースに${row.num}番（${row.name}）がいません。`);
        continue;
      }
      if (canonicalHorseName(horse.name) !== canonicalHorseName(row.name)) {
        parsed.errors.push(`${row.line}行目　${row.num}番の馬名不一致（現 ${horse.name} ／ 貼付 ${row.name}）。`);
        continue;
      }
      updateCurrentOdds(horse, row.odds);
      horse.adjustDelta = row.adjustDelta;
      horse.reason = row.reason;
      entries.push({ row, i });
    }

    const allocation = computeWinAllocation(nextHorses, update && floorLockEnabled);
    if (ai) entries.forEach(({ row, i }) => {
      const result = allocation.rows[i];
      const columns = [
        [3, result.raw, "80÷オッズ", "%"],
        [4, result.displayMarket, "市場基準勝率", "%"],
        [6, shownEffective(allocation, i), "勝率配分案", "%"],
        [7, result.ev, "単勝EV", ""]
      ];
      const different = columns.filter(([col, actual, label, suffix]) => {
        if (!row.cells[col].trim()) return false;
        const supplied = readDecimal(row.cells[col], suffix);
        return supplied === null || actual === null || Math.abs(supplied - Number(actual.toFixed(2))) > 0.005 + EPS;
      }).map(([, actual, label, suffix]) => `${label} ${actual?.toFixed(2) ?? "—"}${actual === null ? "" : suffix}`);
      if (different.length) warnings.push(`${row.line}行目 ${row.num}番　計算列が不一致。再計算値 ${different.join(" ／ ")}`);
    });
    const hasShortRows = parsed.columnErrors.some(count => count < 3)
      || (!ai && !parsed.rows.length && lines.length > 0 && lines.every(({ text }) => oddsColumns(text.trim()).length < 3));
    const problem = !lines.length ? "empty" : hasShortRows ? "short-columns"
      : parsed.columnErrors.length ? "format" : !parsed.rows.length ? "no-runners"
        : parsed.errors.length || !entries.length ? "row-errors" : null;
    return {
      ai, update, entries, nextHorses, allocation, warnings,
      errors: parsed.errors, problem, skipped: parsed.skipped, timestamps: parsed.timestamps || []
    };
  }

  function updateCurrentOdds(horse, odds) {
    horse.odds = odds;
    if (odds === null) return;
    if (horse.oddsHistory.length) horse.oddsHistory[horse.oddsHistory.length - 1] = odds;
    else horse.oddsHistory.push(odds);
  }

  function readCombinationOdds(value) {
    const text = String(value ?? "").normalize("NFKC").trim().replace(/倍$/, "").trim();
    if (!/^(?:(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d*)?|\.\d+)$/.test(text)) return null;
    const number = Number(text.replaceAll(",", ""));
    return Number.isFinite(number) && number > 0 ? number : null;
  }

  function readCombinationQuote(value, type) {
    const odds = readCombinationOdds(value);
    if (odds !== null) return { odds, oddsMax: null };
    if (type !== "wide") return null;
    const range = String(value ?? "").normalize("NFKC").split(/[-−–—‐ー~〜]/);
    if (range.length !== 2) return null;
    const low = readCombinationOdds(range[0]);
    const high = readCombinationOdds(range[1]);
    return low !== null && high !== null && low <= high ? { odds: low, oddsMax: high } : null;
  }

  function readStake(value) {
    const text = String(value ?? "").normalize("NFKC").trim();
    if (!/^\d+$/.test(text)) return null;
    const number = Number(text);
    return Number.isSafeInteger(number) ? number : null;
  }

  const TICKET_ALIASES = {
    ...Object.fromEntries(Object.entries(TYPES).flatMap(([key, label]) => [[key, key], [label, key]])),
    三連複: "trio"
  };

  function combinationParts(text, type, axes) {
    const dashed = /^(\d+(?:\s*[-−–—‐ー→]\s*\d+)+)(?:\s+(.+))?$/.exec(text);
    if (dashed) return { numbers: dashed[1].split(/\s*[-−–—‐ー→]\s*/).map(Number), oddsText: dashed[2] ?? "" };

    const fields = text.split(/\s+/);
    let fallback = null;
    for (let count = size[type]; count >= size[type] - axes.length; count--) {
      const numbers = fields.slice(0, count);
      if (numbers.length !== count || numbers.some(num => !/^\d+$/.test(num))) continue;
      const oddsText = fields.slice(count).join(" ");
      const parts = { numbers: numbers.map(Number), oddsText };
      if (readCombinationQuote(oddsText, type) || (!axes.length && !oddsText)) return parts;
      fallback ??= parts;
    }
    return fallback;
  }

  function parseBatch(raw, defaultType, horseNumbers, { axis = null, secondAxis = null } = {}) {
    const roster = new Set(horseNumbers);
    const seen = new Set();
    const entries = [];
    const errors = [];
    const lines = raw.split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      let text = lines[i].normalize("NFKC").trim();
      if (!text || /^(?:相手(?:馬番)?|馬番|買い目|組合せ)(?:\s+馬番)*\s+(?:実)?オッズ$/.test(text)) continue;
      let type = defaultType;
      const prefix = text.match(/^([^\s:]+)(?::\s*|\s+)/);
      if (prefix && Object.hasOwn(TICKET_ALIASES, prefix[1])) {
        type = TICKET_ALIASES[prefix[1]];
        text = text.slice(prefix[0].length);
      }
      const line = i + 1;
      const fail = message => errors.push(line + "行目　" + message);
      const axes = [axis, type === "trio" ? secondAxis : null].filter(num => num !== null);
      const parts = Object.hasOwn(TYPES, type) ? combinationParts(text, type, axes) : null;
      if (!parts) {
        fail("馬番と実オッズを、空白またはタブで区切ってください。");
        continue;
      }

      const { numbers, oddsText } = parts;
      const missingAxes = axes.filter(num => !numbers.includes(num));
      if (numbers.length + missingAxes.length === size[type]) {
        if (type === "exacta") numbers.unshift(...missingAxes);
        else numbers.push(...missingAxes);
      }
      const quote = oddsText ? readCombinationQuote(oddsText, type) : null;
      if (numbers.length !== size[type]) {
        fail(TYPES[type] + "は" + size[type] + "頭の組合せです。");
      } else if (new Set(numbers).size !== numbers.length) {
        fail("買い目の中に同じ馬番があります。");
      } else if (numbers.some(num => !roster.has(num))) {
        fail("出走馬に存在しない馬番があります。");
      } else if (axes.some(num => !numbers.includes(num))) {
        fail("選択中の軸馬を含む買い目を指定してください。");
      } else if ((oddsText || axes.length) && !quote) {
        fail(type === "wide" ? "実オッズは正の数値、または下限〜上限で入力してください。" : "実オッズは0より大きい数値で入力してください。");
      } else {
        if (type !== "exacta") numbers.sort((a, b) => a - b);
        const key = ticketKey(type, numbers);
        if (seen.has(key)) fail("同じ券種・買い目が重複しています。");
        else {
          seen.add(key);
          entries.push({ key, type, numbers, odds: quote?.odds ?? null, oddsMax: quote?.oddsMax ?? null, stake: null });
        }
      }
    }
    return { entries, errors };
  }

  return { planPasteImport, readLatestRace, readRaceFeed, parseBatch, readHorseNum, readCombinationOdds, readCombinationQuote, readStake, newRaceHorse, updateCurrentOdds };
});
