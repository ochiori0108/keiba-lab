(function (root, factory) {
  const calculator = typeof module === "object" && module.exports ? require("./calculator.js") : root.EVCalculator;
  const api = factory(calculator);
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.EVShare = api;
})(globalThis, function (calculator) {
  "use strict";

  const PUBLIC_APP_URL = "https://ochiori0108.github.io/keiba-lab/";
  const HASHTAGS = ["TRICKLOGIC", "歪み標本メソッド"];
  const FORMAT = "trick-logic-board";
  const VERSION = 1;
  const MAX_URL_LENGTH = 6500;
  const MAX_JSON_BYTES = 128 * 1024;
  const MAX_HISTORY = 96;
  const TAGS = ["枠", "不利", "時計", "海外", "反発", "過剰", "romance"];
  const RISKS = ["frontPressure", "slowTraffic", "biasShift", "conditionChange"];
  const SCENARIOS = ["late", "steady", "early"];
  const CHARACTER_TYPES = ["highVariance", "ability", "endurance", "balance"];
  const BIASES = ["flat", "inner", "outer"];
  const CONDITIONS = {
    surface: ["turf", "dirt", "jump"],
    going: ["good", "soft", "heavy", "sloppy"],
    age: ["two", "threeSpring", "threeAutumn", "older"],
    raceClass: ["new", "maiden", "oneWin", "twoWin", "threeWin", "open", "g1", "g2", "g3"],
    weight: ["fixed", "separate", "handicap"],
    career: ["shallow", "other"],
    toughCourse: ["confirmed", "no"],
    paceEvidence: SCENARIOS
  };
  const CONDITION_BOUNDS = { raceNumber: [1, 99], distance: [1, 10000], fieldSize: [1, 28], frontRunners: [0, 28] };
  const { MIN_ODDS, MAX_ODDS, MAX_HORSES, MAX_ANALYSIS_HORSES, MARKS, TYPES, ticketKey, ticketSizes } = calculator;
  const hasValue = value => value !== null && value !== undefined && value !== "";
  const textEncoder = new TextEncoder();
  const textDecoder = new TextDecoder("utf-8", { fatal: true });

  function requireValue(ok, message) {
    if (!ok) throw new Error(message);
  }

  function text(value, max, label) {
    requireValue(typeof value === "string" && value.length <= max, label + "の文字数・形式を確認してください。");
    return value;
  }

  function number(value, min, max, label) {
    requireValue(Number.isFinite(value) && value >= min && value <= max, label + "の範囲を確認してください。");
    return value;
  }

  function integer(value, min, max, label) {
    requireValue(Number.isInteger(value), label + "は整数で入力してください。");
    return number(value, min, max, label);
  }

  function choice(value, allowed, label) {
    requireValue(allowed.includes(value), label + "の設定を確認してください。");
    return value;
  }

  function record(value) {
    return value !== null && typeof value === "object" && !Array.isArray(value);
  }

  function list(value, max, label) {
    requireValue(Array.isArray(value) && value.length <= max, label + "の形式・件数を確認してください。");
    return value;
  }

  function flag(value, label) {
    requireValue(typeof value === "boolean", label + "の設定を確認してください。");
    return value;
  }

  function validateConditions(input) {
    requireValue(record(input), "レース基本情報の形式を確認してください。");
    const conditions = {};
    if (hasValue(input.date)) {
      const date = text(input.date, 10, "開催日");
      const parsed = /^\d{4}-\d{2}-\d{2}$/.test(date) ? Date.parse(date) : NaN;
      requireValue(Number.isFinite(parsed) && new Date(parsed).toISOString().slice(0, 10) === date, "開催日を確認してください。");
      conditions.date = date;
    }
    if (hasValue(input.venue)) conditions.venue = text(input.venue, 40, "競馬場");
    for (const [key, options] of Object.entries(CONDITIONS)) {
      if (hasValue(input[key])) conditions[key] = choice(input[key], options, "レース条件");
    }
    for (const [key, [min, max]] of Object.entries(CONDITION_BOUNDS)) {
      if (hasValue(input[key])) conditions[key] = integer(input[key], min, max, "レース条件の数値");
    }
    return conditions;
  }

  function validateHorse(horse) {
    requireValue(record(horse), "出走馬の形式を確認してください。");
    const num = integer(horse.num, 1, MAX_HORSES, "馬番");
    const name = text(horse.name, 80, num + "番の馬名");
    requireValue(name.trim().length > 0, num + "番の馬名が空欄です。");
    const oddsLabel = num + "番の単勝オッズ（1.0〜999.9倍）";
    const odds = number(horse.odds, MIN_ODDS, MAX_ODDS, oddsLabel);
    return {
      num, name, odds,
      adjustDelta: number(horse.adjustDelta, -100, 100, num + "番の増減（−100〜100ポイント）"),
      reason: text(horse.reason ?? "", 1024, num + "番の第1層根拠"),
      ...(horse.feedDetails ? { feedDetails: text(horse.feedDetails, 600, num + "番の配信情報") } : {}),
      initialOdds: horse.initialOdds === null ? null : number(horse.initialOdds, MIN_ODDS, MAX_ODDS, num + "番の基準オッズ"),
      initialOddsTime: text(horse.initialOddsTime ?? "", 60, num + "番の基準時点"),
      oddsHistory: list(horse.oddsHistory, MAX_HISTORY, num + "番のオッズ推移")
        .map(value => number(value, MIN_ODDS, MAX_ODDS, oddsLabel)),
      mark: choice(horse.mark, MARKS, num + "番の印"),
      tags: list(horse.tags, TAGS.length, num + "番のタグ")
        .map(value => choice(value, TAGS, num + "番のタグ")),
      strengthFlag: flag(horse.strengthFlag, num + "番の実力裏付け"),
      floorLock: flag(horse.floorLock, num + "番の下限ロック"),
      ...(horse.place2Rate == null ? {} : { place2Rate: number(horse.place2Rate, 0, 100, num + "番の連対率") }),
      ...(horse.place3Rate == null ? {} : { place3Rate: number(horse.place3Rate, 0, 100, num + "番の複勝率") }),
      ...(horse.floorOverride === undefined ? {} : { floorOverride: choice(horse.floorOverride, [0, ...calculator.FLOOR_LEVELS], num + "番の個別ロック") })
    };
  }

  function validateCombo(input, roster) {
    requireValue(record(input), "連系EVの共有データを確認してください。");
    const rosterNumber = (value, label) => {
      requireValue(roster.has(value), label + "を出走馬から選んでください。");
      return value;
    };
    const axis = input.axis === null ? null : rosterNumber(input.axis, "軸馬");
    const secondAxis = input.secondAxis === null ? null : rosterNumber(input.secondAxis, "3連複の相手軸");
    requireValue(secondAxis === null || (axis !== null && axis !== secondAxis), "軸馬と相手軸は別の馬を指定してください。");
    const n = roster.size <= MAX_ANALYSIS_HORSES ? roster.size : 0;
    const limit = 2 * n * (n - 1) + n * (n - 1) * (n - 2) / 6;
    const seen = new Set();
    const tickets = list(input.tickets, limit, "連系買い目").map(ticket => {
      requireValue(record(ticket), "連系買い目の形式を確認してください。");
      const type = choice(ticket.type, Object.keys(TYPES), "連系券種");
      const numbers = list(ticket.numbers, ticketSizes[type], "買い目の馬番")
        .map(num => rosterNumber(num, "買い目の馬番"));
      if (type !== "exacta") numbers.sort((a, b) => a - b);
      requireValue(numbers.length === ticketSizes[type] && new Set(numbers).size === numbers.length, "買い目の頭数・馬番を確認してください。");
      const key = ticketKey(type, numbers);
      requireValue(!seen.has(key), "同じ連系買い目が重複しています。");
      seen.add(key);
      const odds = ticket.odds === null ? null : number(ticket.odds, Number.MIN_VALUE, Number.MAX_VALUE, "連系実オッズ");
      const oddsMax = ticket.oddsMax === null ? null
        : number(ticket.oddsMax, odds ?? Number.MIN_VALUE, Number.MAX_VALUE, "ワイドの上限オッズ");
      requireValue(oddsMax === null || (type === "wide" && odds !== null), "ワイドのオッズ範囲を確認してください。");
      const selected = flag(ticket.selected, "検討買い目");
      requireValue(selected || odds !== null, "連系実オッズまたは検討買い目を指定してください。");
      return { type, numbers, odds, oddsMax, selected };
    });
    return { discounted: flag(input.discounted, "連系補正モード"), axis, secondAxis, tickets };
  }

  function validateUpdatedAt(value) {
    const stamp = calculator.readUpdatedAt(value);
    requireValue(stamp !== null, "盤面の最終更新日時を確認してください。");
    return value;
  }

  function validateBoard(board) {
    requireValue(record(board) && board.format === FORMAT && board.version === VERSION, "対応していない盤面データ形式です。");
    const horses = list(board.horses, MAX_HORSES, "出走馬").map(validateHorse);
    requireValue(horses.length > 0, "出走馬を読み込んでください。");
    const roster = new Set(horses.map(horse => horse.num));
    requireValue(roster.size === horses.length, "同じ馬番が重複しています。");
    return {
      format: FORMAT, version: VERSION,
      raceTitle: text(board.raceTitle, 160, "レース名"),
      ...(board.live === true ? { live: true } : {}),
      ...(board.updatedAt == null ? {} : { updatedAt: validateUpdatedAt(board.updatedAt) }),
      raceConditions: validateConditions(board.raceConditions),
      raceCharacter: choice(board.raceCharacter, [null, ...CHARACTER_TYPES], "レース性格"),
      paceScenario: choice(board.paceScenario, [null, ...SCENARIOS], "展開シナリオ"),
      riskTriggers: [...new Set(list(board.riskTriggers, RISKS.length, "波乱リスク").map(risk => choice(risk, RISKS, "波乱リスク")))],
      timestamps: list(board.timestamps, MAX_HISTORY, "観測時点").map(time => text(time, 60, "観測時点")),
      floorLockEnabled: flag(board.floorLockEnabled, "下限ロック"),
      bias: choice(board.bias, BIASES, "バイアス"),
      betType: choice(board.betType, Object.keys(ticketSizes), "券種"),
      minEv: number(board.minEv, 0.1, 1000, "最低EV"),
      minHit: number(board.minHit, 0, 100, "最低的中率"),
      selectedRadarNum: roster.has(board.selectedRadarNum) ? board.selectedRadarNum : horses[0].num,
      selectedDriftNum: roster.has(board.selectedDriftNum) ? board.selectedDriftNum : horses[0].num,
      ...(board.combo === undefined ? {} : { combo: validateCombo(board.combo, roster) }),
      horses
    };
  }

  function buildBoard(state, { includeReasons = true, combo } = {}) {
    return validateBoard({
      format: FORMAT, version: VERSION,
      raceTitle: state.raceTitle,
      live: state.live,
      updatedAt: state.updatedAt,
      raceConditions: state.raceConditions,
      raceCharacter: state.raceCharacter,
      paceScenario: state.paceScenario,
      riskTriggers: state.riskTriggers,
      timestamps: state.timestamps,
      floorLockEnabled: state.floorLockEnabled,
      bias: state.bias,
      betType: state.betType,
      minEv: state.minEv,
      minHit: state.minHit,
      selectedRadarNum: state.selectedRadarNum,
      selectedDriftNum: state.selectedDriftNum,
      combo,
      horses: state.horses.map(horse => ({
        num: horse.num, name: horse.name, odds: horse.odds, adjustDelta: horse.adjustDelta,
        reason: includeReasons ? horse.reason : "",
        feedDetails: horse.feedDetails,
        initialOdds: horse.initialOdds ?? null,
        initialOddsTime: horse.initialOddsTime,
        oddsHistory: horse.oddsHistory ?? [horse.odds],
        mark: MARKS.includes(horse.mark) ? horse.mark : "△",
        tags: [...new Set((horse.tags || []).filter(tag => TAGS.includes(tag)))],
        strengthFlag: horse.strengthFlag === true,
        floorLock: horse.floorLock !== false,
        place2Rate: horse.place2Rate,
        place3Rate: horse.place3Rate,
        floorOverride: horse.floorOverride
      }))
    });
  }

  function readBoardJSON(json) {
    requireValue(typeof json === "string" && json.length <= MAX_JSON_BYTES
      && textEncoder.encode(json).length <= MAX_JSON_BYTES, "盤面データが大きすぎます。");
    let parsed;
    try {
      parsed = JSON.parse(json.replace(/^\uFEFF/, ""));
    } catch (_) {
      throw new Error("盤面JSONを読み取れませんでした。");
    }
    return validateBoard(parsed);
  }

  function base64URL(bytes) {
    let binary = "";
    for (const byte of bytes) binary += String.fromCharCode(byte);
    return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  }

  async function encodeBoard(board) {
    const bytes = textEncoder.encode(JSON.stringify(board));
    requireValue(bytes.length <= MAX_JSON_BYTES, "盤面データが大きすぎます。共有する第1層根拠を見直してください。");
    if (typeof CompressionStream === "function" && typeof DecompressionStream === "function") {
      try {
        const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream("gzip"));
        const compressed = new Uint8Array(await new Response(stream).arrayBuffer());
        if (compressed.length < bytes.length) return "g." + base64URL(compressed);
      } catch (_) {
        // A host with limited stream support can still share the uncompressed form.
      }
    }
    return "j." + base64URL(bytes);
  }

  async function readBounded(stream) {
    const reader = stream.getReader();
    const buffer = new Uint8Array(MAX_JSON_BYTES);
    let size = 0;
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) return buffer.subarray(0, size);
        if (value.length > MAX_JSON_BYTES - size) {
          await reader.cancel();
          throw new Error("展開した盤面データが大きすぎます。");
        }
        buffer.set(value, size);
        size += value.length;
      }
    } finally {
      reader.releaseLock();
    }
  }

  async function decodeBoard(token) {
    requireValue(typeof token === "string" && token.length <= MAX_URL_LENGTH, "盤面URLが長すぎます。");
    const parts = /^([gj])\.([A-Za-z0-9_-]+)$/.exec(token);
    requireValue(parts, "盤面URLの形式を確認してください。");
    const [, kind, base64] = parts;
    let bytes;
    try {
      const decoded = atob(base64.replace(/-/g, "+").replace(/_/g, "/"));
      bytes = Uint8Array.from(decoded, ch => ch.charCodeAt(0));
    } catch (_) {
      throw new Error("盤面URLの文字を読み取れませんでした。");
    }
    if (kind === "g") {
      requireValue(typeof DecompressionStream === "function", "このブラウザでは圧縮盤面を読めません。盤面JSONを読み込んでください。");
      try {
        bytes = await readBounded(new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip")));
      } catch (error) {
        throw new Error(error.message === "展開した盤面データが大きすぎます。" ? error.message : "圧縮された盤面を読み取れませんでした。");
      }
    }
    return readBoardJSON(textDecoder.decode(bytes));
  }

  async function boardURL(board, address) {
    const url = new URL(address);
    if (!["http:", "https:"].includes(url.protocol)) return { url: null, reason: "file" };
    url.hash = "";
    url.search = "";
    url.searchParams.set("state", await encodeBoard(board));
    return url.href.length > MAX_URL_LENGTH
      ? { url: null, reason: "length" }
      : { url: url.href, reason: "" };
  }

  function line(value, limit) {
    const clean = String(value ?? "").normalize("NFC")
      .replace(/https?:\/\/\S+/gi, "").replace(/[\s\u0000-\u001F\u007F]+/g, " ").trim();
    const characters = [...clean];
    return characters.length > limit ? characters.slice(0, limit - 1).join("") + "…" : clean;
  }

  // Conservative counting for Japanese text. The one app link is counted at X's transformed length.
  function xWeight(value) {
    return [...value].reduce((total, char) => total + (char.codePointAt(0) <= 0x7f ? 1 : 2), 0);
  }

  function xPost({ title, date, character, scenario, targets, hasAllocation }) {
    const tags = HASHTAGS.map(tag => "#" + tag).join(" ");
    const name = line(title, 32) || "レース名未入力";
    const lines = [
      "観測・期待値抽出ログ",
      [line(date, 10), name].filter(Boolean).join(" "),
      "性格 " + (line(character, 18) || "未選択") + " ／ 展開 " + (line(scenario, 18) || "未選択"),
      "単勝EV 1.20以上 " + (hasAllocation ? targets.length + "頭" : "未判定")
    ];
    const weight = content => xWeight(content) + 2 + 23 + xWeight(tags);
    const sorted = [...targets].sort((a, b) => b.ev - a.ev || a.num - b.num);
    let included = 0;
    for (const target of sorted) {
      const prefix = target.num + "番 ";
      const suffix = " EV " + target.ev.toFixed(2);
      const remaining = 280 - weight([...lines, prefix + suffix].join("\n"));
      if (remaining < 2) break;
      const nameLimit = included === 0 ? Math.min(24, Math.floor(remaining / 2)) : 24;
      const entry = prefix + line(target.name, nameLimit) + suffix;
      if (weight([...lines, entry].join("\n")) > 280) break;
      lines.push(entry);
      included++;
    }
    const body = lines.join("\n");
    const intent = new URL("https://twitter.com/intent/tweet");
    intent.searchParams.set("text", body);
    intent.searchParams.set("url", PUBLIC_APP_URL);
    intent.searchParams.set("hashtags", HASHTAGS.join(","));
    return { preview: body + "\n" + PUBLIC_APP_URL + "\n" + tags, intent: intent.href, included, weight: weight(body) };
  }

  return { MAX_JSON_BYTES, MAX_URL_LENGTH, buildBoard, readBoardJSON, encodeBoard, decodeBoard, boardURL, xPost };
});
