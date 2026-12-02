(function() {
  "use strict";

  const NERAI_EV_MIN = 1.05; // 適正ゾーン内の「狙い目」ライン
  const ComboEngine = window.EVCalculator;
  const {
    MIN_ODDS, MAX_ODDS, MAX_HORSES, WIN_FLOOR, MARKS, EPS, TOTAL_TOLERANCE: SUM_WARNING, readDecimal, readOdds, readDelta,
    sumValues, computeMarketProbs, computeWinAllocation, migrateLegacyWinPct,
    getDriftStats, shownEffective, estimateComboOdds, allocateDutching, planWinRedistribution,
    suggestRaceCharacters, suggestPaceScenarios
  } = ComboEngine;
  const { planPasteImport, readHorseNum, newRaceHorse, updateCurrentOdds } = window.EVParser;
  const share = window.EVShare;
  const LATEST_RACE_PATHS = ["./races/latest.json", "../../app/races/latest.json", "./races/gas-latest.json"];
  const LATEST_RACE_TYPE_ALIASES = new Map([
    ["chaos", "highVariance"], ["speed", "ability"], ["tough", "endurance"], ["stamina", "endurance"]
  ]);
  const GITHUB_MANUAL_URL = "https://raw.githubusercontent.com/<owner>/<repo>/main/_docs/MANUAL.md";
  const CUSTOM_STORAGE_KEY = "trick_logic_custom_presets_v1";
  const BET_TYPE_LABELS = {
    wide: "ワイド",
    quinella: "馬連",
    exacta: "馬単",
    win: "単勝",
    trio: "3連複",
    trifecta: "3連単"
  };

  const TAGS = [
    { key: "枠", label: "有利枠" },
    { key: "不利", label: "前走不利" },
    { key: "時計", label: "同舞台・着差◎" },
    { key: "海外", label: "海外R122+" },
    { key: "反発", label: "直前反発+" },
    { key: "過剰", label: "過剰人気(削)", warn: true }
  ];

  const DEFAULT_CUSTOM_SLOTS = [
    {
      id: "custom1",
      name: "マイ配分1（本命厚め）",
      memo: "古馬G1・少頭数・能力差がはっきりしているとき用",
      weights: { "◎": 32.0, "○": 22.0, "▲": 14.0, "△": 8.0, "☆": 4.0, "✓": 1.5, "消": 0.0 }
    },
    {
      id: "custom2",
      name: "マイ配分2（中穴フラット）",
      memo: "混戦重賞・多頭数・直前反発馬を厚めに拾いたいとき用",
      weights: { "◎": 22.0, "○": 18.0, "▲": 16.0, "△": 12.0, "☆": 8.0, "✓": 2.0, "消": 0.0 }
    },
    {
      id: "custom3",
      name: "マイ配分3（予備スロット）",
      memo: "使うレース条件・バイアス前提などを自由にメモ",
      weights: { "◎": 25.0, "○": 19.0, "▲": 15.0, "△": 10.0, "☆": 6.0, "✓": 2.0, "消": 0.0 }
    }
  ];

  function loadCustomSlots() {
    try {
      const raw = localStorage.getItem(CUSTOM_STORAGE_KEY);
      if (!raw) return cloneState(DEFAULT_CUSTOM_SLOTS);
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed) || parsed.length !== 3) return cloneState(DEFAULT_CUSTOM_SLOTS);
      return parsed.map((slot, idx) => {
        const def = DEFAULT_CUSTOM_SLOTS[idx];
        const w = {};
        MARKS.forEach(mk => {
          const v = Number(slot.weights && slot.weights[mk]);
          w[mk] = Number.isFinite(v) && v >= 0 ? v : def.weights[mk];
        });
        return {
          id: def.id,
          name: String(slot.name || def.name),
          memo: String(slot.memo ?? def.memo),
          weights: w
        };
      });
    } catch (_) {
      return cloneState(DEFAULT_CUSTOM_SLOTS);
    }
  }

  function saveCustomSlots() {
    try {
      localStorage.setItem(CUSTOM_STORAGE_KEY, JSON.stringify(customSlots));
    } catch (_) {}
  }

  const PRESETS = {
    convergence: {
      id: "convergence",
      icon: "target",
      name: "② 能力・時計収束型",
      short: "古馬重賞・2〜3勝クラス（主戦場）",
      targetRace: "3歳秋〜古馬の定量・別定重賞（G1〜G3）、2勝〜3勝クラス",
      physics: "キャリアを積んだ完成馬同士の対戦やから、持ち時計・脚質・陣営の勝負気配がデータ通りに収束しやすい土俵。",
      rule: "S/Aランク馬に◎〜▲を集中。過剰人気（ルメール×有力厩舎の1〜2倍台など）の買い目を弾き、EV 1.20以上を抜く。",
      weights: { "◎": 28.0, "○": 20.0, "▲": 15.0, "△": 10.0, "☆": 5.0, "✓": 2.0, "消": 0.0 }
    },
    highVar: {
      id: "highVar",
      icon: "storm",
      name: "① 高分散・事故多発型",
      short: "2歳戦・ハンデ戦（原則ケン／観測）",
      targetRace: "2歳新馬・未勝利・2歳重賞・3歳春条件戦・多頭数ハンデ戦",
      physics: "馬が若く経験が浅い、またはハンデ差で出遅れ・前詰まり・進路詰まりなどのノイズが起きやすい構造。",
      rule: "原則見送り（ケン）。1番人気の1着固定は避け、4〜7番人気・直前反発馬は最低10〜12%（△以上）を下限に残し、ワイド・3連複中心に点検。",
      weights: { "◎": 20.0, "○": 17.0, "▲": 15.0, "△": 12.0, "☆": 8.0, "✓": 2.0, "消": 0.0 }
    },
    upsetFav: {
      id: "upsetFav",
      icon: "sliders",
      name: "③ 1番人気取りこぼし型",
      short: "能力拮抗・血統役割分離",
      targetRace: "1番人気が外枠・初条件・展開不利などで2〜3着付けが妥当な重賞",
      physics: "大衆が1番人気をアタマ固定で買う一方、別血統や差し・持続力馬が勝ち切る歪みが出やすい形。",
      rule: "1番人気は○または▲（15〜18%帯）に抑え、アタマ候補を◎に据えて「1番人気1着固定」の養分ゾーンを回避。",
      weights: { "◎": 22.0, "○": 18.0, "▲": 14.0, "△": 11.0, "☆": 7.0, "✓": 2.0, "消": 0.0 }
    }
  };

  const BIASES = {
    outer: {
      id: "outer",
      icon: "late",
      name: "外差し・瞬発力補正",
      short: "上り3F速い差し馬の2・3着率UP",
      detail: "直線の外目や瞬発力勝負が活きる馬場想定で、差し・追込系の連対・3着圏確率に補正を掛ける。"
    },
    flat: {
      id: "flat",
      icon: "sliders",
      name: "フラット / 補正なし",
      short: "純粋ハービル法ベース",
      detail: "極端な馬場バイアスがない標準状態。独自勝率からハービル法（条件付き確率）で素直に連系確率を計算する。"
    },
    inner: {
      id: "inner",
      icon: "shield",
      name: "内前残り補正",
      short: "内枠・先行馬の2・3着率UP",
      detail: "内ラチ沿いのロスが少なく先行勢が粘りやすい馬場想定で、先行・内枠馬の2・3着圏に補正を掛ける。"
    }
  };

  const HELP_TOPICS = {
    guide: {
      title: "使い方",
      html: `<ol>
        <li>「条件・展開」でレース条件、候補シナリオとリスクを確認します。</li>
        <li>「勝率・印」で市場との差を調整し、「レース前の予測を保存」を押します。</li>
        <li>「買い目・連系EV」で必要オッズと資金配分を確認できます。</li>
        <li>「検証ログ」で確定結果を入力し、展開と回収率を比較します。</li>
      </ol>`
    },
    total: {
      title: "勝率配分案の合計",
      html: `
        <p>勝率の目標は<strong>100.00%</strong>です。連系の計算では±0.05ポイント以内の差だけを補正します。配分案の表示値は保持します。</p>
        <p>「100%に揃える」を押すと、各馬のロック下限を確保したうえで、残りを0.01ポイント単位で再配分します。</p>
      `
    },
    ev: {
      title: "期待値（EV）とは？",
      html: `
        <p><strong>期待値（EV） ＝ 勝率 × オッズ</strong> や。</p>
        <p>たとえば勝率20%（0.20）の馬が単勝6.0倍なら、<code>0.20 × 6.0 ＝ 1.20</code> で<strong>EV 1.20</strong>になるで。</p>
        <p>EV 1.00は損益分岐の目安です。勝率配分表ではEV 1.20以上を強調します。</p>
      `
    },
    radar: {
      title: "歪みレーダーの見方",
      html: `
        <p>横軸が<strong>「ウチの独自勝率」</strong>、縦軸が<strong>「単勝オッズ」</strong>や。</p>
        <p>点線の右上（EV &gt; 1.00）にある馬は、オッズが高いのにウチの評価が高い<strong>「割安ゾーン」</strong>。逆に左下に固まる人気馬は、オッズの割に勝率を低く見ている<strong>「割高（過剰人気）ゾーン」</strong>や。</p>
      `
    },
    drift: {
      title: "時系列オッズ推移 ＆ 揺り戻し監視とは？",
      html: `
        <p>昼過ぎ→締切前など、オッズがどう動いたかを追うグラフや。</p>
        <p>一度売れたあとにオッズが<strong>＋15〜30%ほど跳ね上がる（＝人気が落ちてオッズが上がる）「揺り戻し・直前反発」</strong>が起きると、中穴の割安感が一気に高まることがあるで。</p>
      `
    },
    dutching: {
      title: "100円単位ダッチング配分とは？",
      html: `
        <p>抽出した買い目の中から、指定した<strong>総予算（100円単位）</strong>の範囲内で、期待値（EV）と的中率のバランスを見ながら100円刻みで資金を割り振る計算や。</p>
        <p>「どの馬券を何百円買うか」を迷わず決められるように目安を出すで。</p>
      `
    },
    preset: {
      title: "戦術・印配分プリセット",
      html: `
        <p>印（◎〜消）の重みを配分案に適用できます。プレビューで各馬の反映前後を確認してください。</p>
        <p>「レース性格・展開」の選択は、配分の根拠を整理するために使えます。</p>
      `
    },
    harville: {
      title: "ハービル法 ＆ バイアス補正とは？",
      html: `
        <p>単勝の勝率から、2着・3着に入る確率を順番に掛け合わせて連系（ワイド・馬連・3連複・3連単）の確率を概算するのが<strong>ハービル法</strong>や。</p>
        <p>連系補正を入れると、2着は0.85、3着は0.75の指数で重みを調整します。連系EVでは入力した実オッズを使います。</p>
        <p>「外差し」「内前残り」のトラックバイアス補正と、推定オッズを使う概算の買い目配分は、別に表示します。</p>
      `
    }
  };

  const RACE_CHARACTERS = {
    highVariance: {
      name: "高分散・事故多発型", icon: "storm",
      conditions: "2歳戦、キャリアの浅い3歳春の条件戦、16頭以上のハンデ戦",
      features: "出遅れや暴走、進路詰まりが能力順の決着を崩す可能性があります。",
      policy: "観測・見送りを基本に、評価する場合はワイド・3連複を中心に検討。",
      focus: ["スタート", "折り合い", "進路"]
    },
    ability: {
      name: "能力・時計収束型", icon: "target",
      conditions: "3歳秋〜古馬の定量・別定のGⅠ〜GⅢ、2勝〜3勝クラス",
      features: "持ち時計・脚質・コース適性を比較しやすい条件です。",
      policy: "独自勝率とEVを重点検証し、EV 1.20以上を確認候補として扱う。",
      focus: ["持ち時計", "脚質", "コース適性"]
    },
    endurance: {
      name: "消耗・サバイバル型", icon: "mountain",
      conditions: "芝2400m以上、重〜不良馬場、確認済みの洋芝・急坂など",
      features: "スタミナと持続力、厳しい馬場への対応力が重要になる可能性があります。",
      policy: "距離適性、持続力、血統、厳しい条件での実績を重点評価。",
      focus: ["スタミナ", "持続力", "重馬場実績"]
    },
    balance: {
      name: "バランス型", icon: "sliders",
      conditions: "速度と持続力の両面を検討する場合。",
      features: "時計と距離適性の両方を確認する分類です。",
      policy: "時計・距離適性と、隊列や過去ラップを確認。",
      focus: ["時計", "距離適性", "隊列・過去ラップ"]
    }
  };

  const PACE_SCENARIOS = {
    late: {
      name: "前半抑制・後半加速型",
      path: "M28 72 C76 72 111 72 147 68 S229 57 298 25",
      focus: ["折り合い", "加速力", "上がり3F", "直線進入時の位置取り"]
    },
    steady: {
      name: "持続力勝負",
      path: "M28 35 C74 31 105 37 148 35 S229 31 298 34",
      focus: ["同距離実績", "高い巡航能力", "ロングスパート適性", "早めに動く展開への対応"]
    },
    early: {
      name: "前半負荷・消耗型",
      path: "M28 27 C79 28 116 43 152 52 S232 69 298 74",
      focus: ["先行負荷耐性", "スタミナ", "余力", "タフな馬場への適性"]
    }
  };

  const RISK_TRIGGERS = {
    frontPressure: {
      name: "先行過密・ハイペース消耗リスク", icon: "speed", short: "先行過密",
      review: "同型先行馬の主張と、前崩れで差し・追込が届く条件を確認。"
    },
    slowTraffic: {
      name: "超スロー・位置取り＆進路詰まりリスク", icon: "barrier", short: "超スロー・進路詰まり",
      review: "馬群が密集した場合の後方勢の届き方と、進路確保を確認。"
    },
    biasShift: {
      name: "コース替わり・トラックバイアス急変リスク", icon: "rain", short: "馬場バイアス急変",
      review: "仮柵移動・馬場悪化の有無と、当日の内外・脚質傾向を確認。"
    },
    conditionChange: {
      name: "条件替わり・ラベル誤認集中リスク", icon: "switch", short: "条件替わり・ラベル誤認",
      review: "初距離、海外帰り、別条件での実績が上位人気馬に偏っているかを確認。"
    }
  };

  const INITIAL_STATE = {
    updatedAt: null,
    raceTitle: "ジャパンカップ（東京芝2400m・サンプル）",
    timestamps: ["13:25", "14:31", "15:18"],
    preset: "convergence",
    bias: "flat",
    minEv: 1.15,
    minHit: 0.8,
    budget: 2000,
    betType: "wide",
    floorLockEnabled: false,
    raceCharacter: null,
    paceScenario: null,
    raceConditions: {},
    riskTriggers: [],
    riskMemo: "",
    selectedRadarNum: 3,
    selectedDriftNum: 5,
    horses: [
      { num: 1, name: "クロワデュノール", mark: "○", odds: 2.8, oddsHistory: [2.7, 2.8, 2.8], winPct: 19.0, tags: ["時計"] },
      { num: 2, name: "オンブズマン", mark: "◎", odds: 4.2, oddsHistory: [4.5, 4.3, 4.2], winPct: 26.0, tags: ["海外", "時計"] },
      { num: 3, name: "ミニーホーク", mark: "▲", odds: 6.5, oddsHistory: [6.0, 6.2, 6.5], winPct: 20.0, tags: ["海外", "反発"] },
      { num: 4, name: "チェルヴィニア", mark: "△", odds: 7.8, oddsHistory: [7.2, 7.5, 7.8], winPct: 7.0, tags: [] },
      { num: 5, name: "ジャスティンパレス", mark: "△", odds: 10.4, oddsHistory: [8.4, 9.1, 10.4], winPct: 12.5, tags: ["時計", "反発"] },
      { num: 6, name: "シンエンペラー", mark: "☆", odds: 12.0, oddsHistory: [11.5, 11.8, 12.0], winPct: 6.0, tags: ["枠"] },
      { num: 7, name: "ドゥレッツァ", mark: "☆", odds: 15.6, oddsHistory: [14.0, 15.0, 15.6], winPct: 4.5, tags: [] },
      { num: 8, name: "ソールオリエンス", mark: "✓", odds: 22.5, oddsHistory: [20.0, 21.5, 22.5], winPct: 2.0, tags: [] },
      { num: 9, name: "ダノンベルーガ", mark: "✓", odds: 28.0, oddsHistory: [25.0, 26.5, 28.0], winPct: 1.5, tags: [] },
      { num: 10, name: "タスティエーラ", mark: "✓", odds: 34.0, oddsHistory: [30.0, 32.0, 34.0], winPct: 1.5, tags: [] }
    ]
  };

  function cloneState(obj) {
    return JSON.parse(JSON.stringify(obj));
  }

  let state = cloneState(INITIAL_STATE);
  let auditSessionId = ResultAudit.newId();
  let comboAnalysis;
  migrateLegacyWinPct(state.horses);
  let customSlots = loadCustomSlots();
  let lastAllocatedBets = [];

  function showToast(msg) {
    const el = document.getElementById("toast");
    el.textContent = msg;
    el.classList.add("show");
    clearTimeout(showToast._timer);
    showToast._timer = setTimeout(() => el.classList.remove("show"), 2200);
  }

  function iconSvg(name) {
    return `<svg class="ui-icon" aria-hidden="true"><use href="#i-${name}"></use></svg>`;
  }

  function getEvMeta(evVal) {
    if (evVal >= 1.15) {
      return { cls: "ev-good", icon: "late", label: "割安", fill: "#15803D" };
    }
    if (evVal >= NERAI_EV_MIN) {
      return { cls: "ev-nerai", icon: "target", label: "適正・狙い目", fill: "#1D4ED8" };
    }
    if (evVal < 0.85) {
      return { cls: "ev-bad", icon: "warning", label: "割高", fill: "#B91C1C" };
    }
    return { cls: "ev-mid", icon: "sliders", label: "適正", fill: "#1E3A5F" };
  }

  function formatEvDisplay(evVal) {
    const m = getEvMeta(evVal);
    return `<span class="ev-pill ${m.cls}">${iconSvg(m.icon)}<span>EV</span><strong>${evVal.toFixed(2)}</strong><span>${m.label}</span></span>`;
  }

  function signedDecimal(value) {
    const fixed = value.toFixed(2);
    return fixed === "-0.00" ? "0.00" : value > 0 && fixed !== "0.00" ? "+" + fixed : fixed;
  }

  function percent(value) {
    return value === null ? "—" : value.toFixed(2) + "%";
  }

  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  const kpiMotions = new Map();
  const KPI_DURATION = 300;

  function renderKpi(id, value, format) {
    const el = document.getElementById(id);
    const nextText = value === null ? "—" : format(value);
    const previous = kpiMotions.get(el);
    if (!reducedMotion.matches && previous?.text === nextText) return;
    if (!previous && el.textContent === nextText) return;

    const current = previous?.value ?? (Number.parseFloat(el.textContent) || 0);
    if (previous) cancelAnimationFrame(previous.frame);
    kpiMotions.delete(el);
    if (reducedMotion.matches || value === null || format(current) === nextText || !el.getClientRects().length) {
      el.textContent = nextText;
      return;
    }

    const exact = document.createElement("span");
    exact.className = "ui-kpi-exact";
    exact.textContent = nextText;
    const visual = document.createElement("span");
    visual.setAttribute("aria-hidden", "true");
    visual.textContent = format(current);
    el.replaceChildren(visual, exact);

    const motion = { value: current, text: nextText, frame: 0 };
    const started = performance.now();
    function step(now) {
      const progress = Math.max(0, Math.min(1, (now - started) / KPI_DURATION));
      if (reducedMotion.matches || progress === 1) {
        el.textContent = nextText;
        kpiMotions.delete(el);
        return;
      }
      motion.value = current + (value - current) * (1 - (1 - progress) ** 3);
      visual.textContent = format(motion.value);
      motion.frame = requestAnimationFrame(step);
    }
    kpiMotions.set(el, motion);
    motion.frame = requestAnimationFrame(step);
  }

  function formatHorseCount(value) {
    return Math.round(value) + "頭";
  }

  function revealCards(cards) {
    if (reducedMotion.matches) return;
    cards.forEach((card, index) => {
      card.style.setProperty("--ui-reveal-delay", Math.min(index * 25, 300) + "ms");
      card.classList.add("ui-reveal");
    });
  }

  const revealedHorseCards = new WeakSet();

  function revealHorseCards(cards) {
    if (reducedMotion.matches) return;
    cards.forEach(card => {
      revealedHorseCards.add(card);
      card.querySelector('[data-value="ev"].allocation-ev-high')?.classList.add("ui-ev-shimmer");
    });
    revealCards(cards);
  }

  const horseRevealObserver = typeof IntersectionObserver === "function"
    ? new IntersectionObserver(entries => {
        const visible = entries.filter(entry => entry.isIntersecting).map(entry => entry.target);
        visible.forEach(card => horseRevealObserver.unobserve(card));
        revealHorseCards(visible);
      })
    : null;

  function observeHorseCards(container) {
    horseRevealObserver?.disconnect();
    if (reducedMotion.matches) return;
    const cards = [...container.querySelectorAll(".horse-card")].filter(card => !revealedHorseCards.has(card));
    if (horseRevealObserver) cards.forEach(card => horseRevealObserver.observe(card));
    else revealHorseCards(cards);
  }

  const pressSelector = [
    ".mark-btn", ".btn-primary", ".btn-success", "#btnApplyMarks", ".header-actions button",
    ".nav-btn", ".bottom-tab", ".subtab-btn", ".bet-type-btn", "[data-bet-view]"
  ].join(", ");
  document.addEventListener("click", event => {
    if (reducedMotion.matches) return;
    const button = event.target.closest("button");
    if (!button?.matches(pressSelector) || button.disabled) return;
    const { left, top, width, height } = button.getBoundingClientRect();
    if (!width || !height) return;

    const activeRipple = button.querySelector(".ui-press-ripple");
    if (activeRipple) {
      activeRipple.remove();
      button.classList.remove("ui-pressing");
      // Restart the spring on successive clicks before the first one has settled.
      void button.offsetWidth;
    }
    button.classList.toggle("ui-press-anchor", getComputedStyle(button).position === "static" ||
      button.classList.contains("ui-press-anchor"));

    const ripple = document.createElement("span");
    ripple.className = "ui-press-ripple";
    ripple.setAttribute("aria-hidden", "true");
    ripple.style.setProperty("--ui-ripple-x", (event.detail ? event.clientX - left : width / 2) + "px");
    ripple.style.setProperty("--ui-ripple-y", (event.detail ? event.clientY - top : height / 2) + "px");
    ripple.style.setProperty("--ui-ripple-size", Math.ceil(2 * Math.hypot(width, height)) + "px");
    button.classList.add("ui-pressing");
    button.append(ripple);
    // A modal can hide the button before its animation dispatches an event.
    window.setTimeout(() => finishPress(ripple), 350);
  }, { capture: true, passive: true });

  function finishPress(ripple) {
    ripple.parentElement?.classList.remove("ui-pressing", "ui-press-anchor");
    ripple.remove();
  }

  function finishUiMotion(event) {
    const el = event.target;
    if (event.animationName === "ui-ripple") {
      finishPress(el);
    } else if (event.animationName === "shimmer") {
      el.classList.remove("ui-ev-shimmer");
    } else if (event.animationName === "ui-rise") {
      el.classList.remove("ui-reveal");
      el.style.removeProperty("--ui-reveal-delay");
    }
  }

  document.addEventListener("animationend", finishUiMotion);
  document.addEventListener("animationcancel", finishUiMotion);
  reducedMotion.addEventListener("change", () => {
    if (!reducedMotion.matches) {
      observeHorseCards(document.getElementById("horseList"));
      return;
    }
    kpiMotions.forEach((motion, el) => {
      cancelAnimationFrame(motion.frame);
      el.textContent = motion.text;
    });
    kpiMotions.clear();
    horseRevealObserver?.disconnect();
    document.querySelectorAll(".ui-press-ripple").forEach(el => el.remove());
    document.querySelectorAll(".ui-pressing, .ui-reveal, .ui-ev-shimmer").forEach(el => {
      el.classList.remove("ui-pressing", "ui-press-anchor", "ui-reveal", "ui-ev-shimmer");
      el.style.removeProperty("--ui-reveal-delay");
    });
  });

  const updateTimeFormat = new Intl.DateTimeFormat("ja-JP", {
    timeZone: "Asia/Tokyo", year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", hourCycle: "h23"
  });

  function renderUpdatedAt() {
    const badge = document.getElementById("boardUpdatedAt");
    badge.textContent = state.updatedAt ?? "未記録";
    if (state.updatedAt) badge.dateTime = ComboEngine.readUpdatedAt(state.updatedAt);
    else badge.removeAttribute("datetime");
  }

  function markBoardUpdated() {
    state.updatedAt = updateTimeFormat.format(new Date());
    renderUpdatedAt();
  }

  function renderAll() {
    renderUpdatedAt();
    renderRaceWorkspace();
    renderHorses();
    refreshWinAllocation();
    renderDriftDashboard();
    renderSettings();
  }

  function refreshWinAllocation() {
    const allocation = computeWinAllocation(state.horses, state.floorLockEnabled);
    renderTotalBar(allocation);
    renderKenStatus(allocation);
    updateHorseControls(allocation);
    renderReboundDashboard(allocation);
    renderRadar(allocation);
    renderBets(allocation);
    comboAnalysis?.update(state.horses, allocation, state.bias, planComboNormalization(allocation));
  }

  function renderTotalBar(allocation) {
    const { rows, market, total, deltaTotal, balanced, problem } = allocation;
    const hasCompleteRows = rows.length > 0 && rows.every(row => row.effective !== null);
    const displayedTotal = hasCompleteRows ? percent(total) : "—";
    const diff = 100 - total;
    const display = document.getElementById("totalWinDisplay");
    const badge = document.getElementById("totalStatusBadge");
    renderKpi("totalWinDisplay", hasCompleteRows ? total : null, percent);
    display.dataset.tone = balanced ? "clear" : !problem && diff < -SUM_WARNING - EPS ? "hold" : "unknown";
    badge.className = "sum-badge " + (balanced ? "badge-ok" : "badge-warn");
    badge.dataset.sign = balanced ? "✓" : !problem && diff > SUM_WARNING + EPS ? "↓"
      : !problem && diff < -SUM_WARNING - EPS ? "↑" : "!";
    if (problem) badge.textContent = !rows.length ? "出走馬なし" : allocation.floorTotal > 100 ? "再配分不可" : "入力を確認";
    else if (balanced) badge.textContent = "100.00% 適正";
    else if (diff > SUM_WARNING + EPS) badge.textContent = `残り ${signedDecimal(diff)}% 配分可能`;
    else if (diff < -SUM_WARNING - EPS) badge.textContent = `${signedDecimal(diff)}% 超過`;
    else badge.textContent = "許容差内・連系計算時に補正";
    document.getElementById("allocationError").textContent = problem || (allocation.rateErrors.some(Boolean) ? "勝率 ≤ 連対率 ≤ 複勝率 ≤ 100% となるよう入力を確認してください。" : "");
    document.getElementById("floorLockEnabled").checked = state.floorLockEnabled;
    const gauge = document.getElementById("winGauge");
    const fill = hasCompleteRows ? Math.min(100, Math.max(0, total)) : 0;
    gauge.dataset.level = balanced ? "complete" : "warning";
    gauge.setAttribute("aria-valuenow", String(fill));
    gauge.setAttribute("aria-valuetext", displayedTotal + " ／ 目標 100.00%");
    gauge.firstElementChild.style.width = fill + "%";
    const hasMarket = market.rawTotal > 0;
    renderKpi("marketRawSum", hasMarket ? market.rawTotal : null, percent);
    renderKpi("marketNormalizedSum", hasMarket ? 100 : null, percent);
    const totals = {
      raw: market.rawTotal > 0 ? percent(market.rawTotal) : "—",
      market: market.rawTotal > 0 ? "100.00%" : "—",
      delta: rows.length && deltaTotal !== null ? signedDecimal(deltaTotal) + " pp" : "—",
      effective: displayedTotal
    };
    document.querySelectorAll("[data-total]").forEach(el => {
      el.textContent = totals[el.dataset.total];
    });
  }

  function winEvTargets(allocation) {
    return allocation.balanced ? allocation.rows.flatMap((row, i) => {
      const { num, name } = state.horses[i];
      return ResultAudit.isEvTarget(row.ev) ? [{ num, name, ev: row.ev }] : [];
    }) : [];
  }

  function renderKenStatus(allocation = computeWinAllocation(state.horses, state.floorLockEnabled)) {
    const targets = winEvTargets(allocation);
    const targetCount = allocation.balanced ? targets.length : null;
    renderKpi("evTargetCount", targetCount, formatHorseCount);
    document.getElementById("stickyEvCount").textContent = targetCount === null ? "—" : formatHorseCount(targetCount);
    document.getElementById("evTargetDetail").textContent = allocation.balanced
      ? allocation.rows.length + "頭の単勝EVを集計"
      : "勝率合計100.00%で集計";
    const reasons = [];
    if (state.raceCharacter === "highVariance") reasons.push("高分散・事故多発型");
    if (allocation.balanced && targets.length === 0) reasons.push("単勝EV 1.20以上が0頭");
    const status = document.getElementById("kenStatus");
    status.hidden = !reasons.length;
    status.textContent = reasons.length ? "見送り（ケン）候補　" + reasons.join(" ／ ") : "";
    const review = !state.raceCharacter || !state.paceScenario || state.riskTriggers.length > 0;
    const gate = reasons.length ? ["見送り推奨", "hold", ""]
      : !allocation.balanced ? ["未判定", "unknown", "勝率配分・オッズを確認"]
        : review ? ["観測・要確認", "review", "レース性格・展開・リスクを確認"]
          : ["ケン条件非該当", "clear", "購入判断は各条件を確認"];
    const badge = document.getElementById("raceGateBadge");
    badge.textContent = gate[0];
    badge.dataset.tone = gate[1];
    document.getElementById("raceGateDetail").textContent = gate[2];
  }

  function probabilityTrack(key) {
    return `<span class="probability-track" data-prob-bar="${key}" aria-hidden="true"><span></span></span>`;
  }

  function oddsEditor(horse, key) {
    return `<input type="number" class="odds-input" step="any" min="${MIN_ODDS}" max="${MAX_ODDS}"
      inputmode="decimal" data-field="odds" aria-label="${escapeHtml(horse.name)}の単勝オッズ" aria-describedby="${key}-odds-error">
      <span class="allocation-error" data-value="oddsError" id="${key}-odds-error" hidden>1.0〜999.9倍を入力</span>`;
  }

  function deltaEditor(horse, key) {
    return `<div class="win-adjust">
      <button type="button" class="step-btn" data-step="-0.01" aria-label="${escapeHtml(horse.name)}の増減調整を0.01ポイント下げる">−</button>
      <input type="text" class="delta-input" data-field="adjustDelta"
        aria-label="${escapeHtml(horse.name)}の増減調整（パーセントポイント）" aria-describedby="${key}-delta-error">
      <button type="button" class="step-btn" data-step="0.01" aria-label="${escapeHtml(horse.name)}の増減調整を0.01ポイント上げる">＋</button>
    </div>
    <span class="allocation-error" data-value="deltaError" id="${key}-delta-error" hidden>増減調整の数値を入力</span>`;
  }

  function guardControls(horse) {
    const name = escapeHtml(horse.name);
    return `<div class="horse-guard-controls">
      <label><input type="checkbox" data-field="strengthFlag" aria-label="${name}の実力裏付けあり"> 実力裏付けあり</label>
      <label class="floor-lock-switch"><input type="checkbox" data-field="floorLock" aria-label="${name}の下限ロック"> 🔒 <span data-lock-label>10%ロック</span></label>
      <label class="floor-level" hidden>下限
        <select data-field="floorLevel" aria-label="${name}のロック下限">
          <option value="auto">自動設定</option><option value="0">個別OFF</option>
          ${ComboEngine.FLOOR_LEVELS.map(n => `<option value="${n}">${n.toFixed(1)}%</option>`).join("")}
        </select>
      </label>
    </div>`;
  }

  function reasonEditor(horse, rows) {
    return `<textarea class="reason-input" rows="${rows}" data-field="reason"
      aria-label="${escapeHtml(horse.name)}の第1層根拠" placeholder="削る・足す理由"></textarea>`;
  }

  function rateEditor(horse, field = null) {
    const fields = [["place2Rate", "連対"], ["place3Rate", "複勝"]].filter(([key]) => field === null || key === field);
    return `<div class="finish-rate-fields${field ? " finish-rate-single" : ""}">${fields.map(([key, label]) => `
      <label>${label}%<input type="number" inputmode="decimal" min="0" max="100" step="0.1" data-field="${key}"
        aria-label="${escapeHtml(horse.name)}の${label}率（%）"><small data-auto-rate="${key}"></small></label>`).join("")}</div>`;
  }

  function romanceButton(horse) {
    return `<button type="button" class="romance-tag" data-tag="romance" aria-pressed="${horse.tags.includes("romance")}"
      aria-label="${escapeHtml(horse.name)}のロマン枠">✨ ロマン枠</button>`;
  }

  function renderHorses() {
    const container = document.getElementById("horseList");
    if (marketTrigger && container.contains(marketTrigger)) closeMarketHelp();
    document.getElementById("allocationTableBody").innerHTML = state.horses.map((h, i) => `
      <tr data-horse-row="${i}">
        <th scope="row"><span class="horse-num">${h.num}</span></th>
        <td><strong>${escapeHtml(h.name)}</strong> <span class="pop-chip" data-value="rank"></span>
          <span class="rebound-badge" data-value="reboundBadge" tabindex="0" hidden>REBOUND_OK</span>
          ${guardControls(h)}
        </td>
        <td>${oddsEditor(h, "table-" + i)}</td>
        <td class="numeric" data-value="raw"></td>
        <td class="numeric"><span data-value="market"></span>${probabilityTrack("market")}</td>
        <td>${deltaEditor(h, "table-" + i)}</td>
        <td class="numeric">
          <strong data-value="effective"></strong>${probabilityTrack("effective")}
          <span class="allocation-detail" data-value="correction" hidden></span>
          <span class="allocation-error allocation-warning" data-value="warning" tabindex="0" hidden></span>
        </td>
        <td class="numeric"><span data-value="ev"></span></td>
        <td>${rateEditor(h, "place2Rate")}</td>
        <td>${rateEditor(h, "place3Rate")}</td>
        <td>${romanceButton(h)}</td>
        <td>${reasonEditor(h, 2)}</td>
      </tr>
    `).join("");

    if (!state.horses.length) {
      horseRevealObserver?.disconnect();
      container.innerHTML = `<div class="card"><p class="card-desc">出走馬がありません。「レース読込」から追加してください。</p></div>`;
      return;
    }

    container.innerHTML = state.horses.map((h, i) => {
      const markButtons = MARKS.map(mark => {
        const active = h.mark === mark;
        return `<button type="button" class="mark-btn ${active ? "active" : ""}"
          data-mark="${mark}" aria-pressed="${active}">${mark}</button>`;
      }).join("");
      const tagButtons = TAGS.map(tag => {
        const active = h.tags.includes(tag.key);
        const cls = active ? (tag.warn ? "active warn-tag" : "active") : "";
        return `<button type="button" class="tag-btn ${cls}" data-tag="${tag.key}"
          aria-pressed="${active}">${tag.label}</button>`;
      }).join("");

      return `
        <article class="horse-card" data-horse-row="${i}">
          <div class="horse-top">
            <div class="horse-name-wrap">
              <span class="horse-num">${h.num}</span>
              <h3 class="horse-name">${escapeHtml(h.name)}</h3>
              <span class="pop-chip" data-value="rank"></span>
            </div>
            <div class="horse-top-odds">
              <div class="metric-label">単勝オッズ</div>
              ${oddsEditor(h, "card-" + i)}
              <span data-value="ev" data-format="pill"></span>
            </div>
          </div>
          ${h.feedDetails ? `<p class="card-desc">${escapeHtml(h.feedDetails)}</p>` : ""}
          <div class="mark-row horse-marks" role="group" aria-label="${escapeHtml(h.name)}の印">${markButtons}</div>
          <div class="horse-grid">
            <div class="metric-box">
              <div class="metric-label market-help-label">市場基準 <button type="button" class="market-help-button" data-help="market" aria-label="素点と市場基準勝率の違いの説明" aria-haspopup="dialog" aria-controls="marketExplanation" aria-expanded="false">?</button></div>
              <strong class="mkt-val" data-value="market"></strong>${probabilityTrack("market")}
              <span class="allocation-detail">素点 <span data-value="raw"></span></span>
            </div>
            <div class="metric-box">
              <div class="metric-label">増減調整（pp）</div>
              ${deltaEditor(h, "card-" + i)}
            </div>
            <div class="metric-box horse-effective">
            <div class="metric-label">勝率配分案</div>
            <strong class="mkt-val" data-value="effective"></strong>
            <span class="allocation-warning" data-value="warning" tabindex="0" hidden></span>${probabilityTrack("effective")}
            <span class="allocation-detail" data-value="correction" hidden></span>
            </div>
          </div>
          ${guardControls(h)}
          <div class="card-rate-editor">2着・3着以内率 <button type="button" class="release-badge" data-release="rates">NEW!!</button>
            <button type="button" class="market-help-button" data-help="rates" aria-label="連対率・複勝率の説明" aria-haspopup="dialog" aria-controls="marketExplanation" aria-expanded="false">?</button>
            ${rateEditor(h)}
          </div>
          <div class="mark-row">
            ${romanceButton(h)} <button type="button" class="release-badge" data-release="romance">NEW!!</button>
            <button type="button" class="market-help-button" data-help="romance" aria-label="ロマン枠の説明" aria-haspopup="dialog" aria-controls="marketExplanation" aria-expanded="false">?</button>
          </div>
          <span class="rebound-badge" data-value="reboundBadge" tabindex="0" hidden>REBOUND_OK</span>
          <p class="card-desc" data-value="reboundText"></p>
          <details class="rebound-fields">
            <summary>反発判定の基準オッズを設定</summary>
            <div class="rebound-editor">
              <label>基準オッズ（倍）
                <span class="rebound-odds-field">
                  <input class="odds-input" type="number" min="${MIN_ODDS}" max="${MAX_ODDS}" step="any" inputmode="decimal"
                    placeholder="例 4.8" data-field="initialOdds" aria-label="${escapeHtml(h.name)}の基準オッズ" aria-describedby="initial-odds-error-${i}">
                  <span class="rebound-unit" aria-hidden="true">倍</span>
                </span>
              </label>
              <label>基準時点・ラベル（任意）
                <input type="text" class="reason-input" data-field="initialOddsTime" placeholder="例  前日 20:00"
                  aria-label="${escapeHtml(h.name)}の基準時点">
              </label>
            </div>
            <span class="allocation-error" id="initial-odds-error-${i}" data-value="initialOddsError" hidden>基準オッズは1.0〜999.9倍です。</span>
          </details>
          <div class="reason-label">
            <span class="metric-label">第1層根拠（削る・足す理由）</span>
            ${reasonEditor(h, 2)}
          </div>
          <div class="tag-row">${tagButtons}</div>
        </article>
      `;
    }).join("");
    observeHorseCards(container);
  }

  function updateHorseControls(allocation) {
    document.querySelectorAll("[data-horse-row]").forEach(view => {
      const i = Number(view.dataset.horseRow);
      const horse = state.horses[i];
      const row = allocation.rows[i];
      const odds = view.querySelector('[data-field="odds"]');
      const delta = view.querySelector('[data-field="adjustDelta"]');
      const reason = view.querySelector('[data-field="reason"]');
      const strength = view.querySelector('[data-field="strengthFlag"]');
      const lock = view.querySelector('[data-field="floorLock"]');
      if (odds !== document.activeElement) odds.value = row.odds ?? "";
      if (delta !== document.activeElement) delta.value = row.validDelta ? signedDecimal(horse.adjustDelta) : "";
      if (reason !== document.activeElement) reason.value = horse.reason || "";
      odds.setAttribute("aria-invalid", String(row.odds === null));
      delta.setAttribute("aria-invalid", String(!row.validDelta));
      strength.checked = horse.strengthFlag === true;
      view.querySelector('[data-tag="romance"]').setAttribute("aria-pressed", String(horse.tags.includes("romance")));
      const automatic = row.effective === null ? {} : ComboEngine.automaticFinishRates(row.effective);
      for (const key of ["place2Rate", "place3Rate"]) {
        const input = view.querySelector(`[data-field="${key}"]`);
        if (input !== document.activeElement) input.value = Number.isFinite(horse[key]) ? horse[key] : "";
        input.setAttribute("aria-invalid", String(allocation.rateErrors[i] && horse[key] != null));
        const estimate = automatic[key];
        view.querySelector(`[data-auto-rate="${key}"]`).textContent = Number.isFinite(estimate) ? "自動 " + estimate.toFixed(1) + "%" : "自動 —";
        input.placeholder = Number.isFinite(estimate) ? estimate.toFixed(1) : "—";
      }
      lock.checked = row.floor > 0;
      view.classList.toggle("popular-floor", row.popular);
      view.querySelector("[data-lock-label]").textContent = (row.floor || WIN_FLOOR) + "%ロック";
      const level = view.querySelector('[data-field="floorLevel"]');
      level.closest("label").hidden = !lock.checked && horse.floorOverride === undefined;
      level.value = horse.floorOverride ?? "auto";

      const labels = {
        rank: row.rank ? row.rank + "人気" : "人気 —",
        raw: row.odds === null ? "—" : percent(row.raw),
        market: row.odds === null ? "—" : percent(row.displayMarket),
        effective: percent(shownEffective(allocation, i)),
        correction: row.correction > EPS
          ? `調整後 ${percent(row.requested)} ／ ロック ${signedDecimal(row.correction)} pp` : ""
      };
      Object.entries(labels).forEach(([key, text]) => {
        view.querySelector(`[data-value="${key}"]`).textContent = text;
      });
      view.querySelector('[data-value="correction"]').hidden = row.correction <= EPS;
      view.querySelector('[data-prob-bar="market"] span').style.width = (row.odds === null ? 0 : row.base) + "%";
      view.querySelector('[data-prob-bar="effective"] span').style.width = Math.min(100, row.effective ?? 0) + "%";
      view.querySelector('[data-value="oddsError"]').hidden = row.odds !== null;
      view.querySelector('[data-value="deltaError"]').hidden = row.validDelta;

      const warning = view.querySelector('[data-value="warning"]');
      const target = row.popular ? "4〜6番人気帯" : "実力裏付けありの馬";
      const warningText = `${target}の勝率が10.00%未満です。連系候補のヒモ抜けを確認してください。`;
      warning.hidden = !row.eligible || row.effective === null || row.effective >= WIN_FLOOR - EPS;
      view.classList.toggle("floor-warning", !warning.hidden);
      warning.innerHTML = iconSvg("warning") + " 10%未満";
      warning.title = warningText;
      warning.setAttribute("aria-label", warningText);

      const reboundBadge = view.querySelector('[data-value="reboundBadge"]');
      const reboundText = describeRebound(horse, row);
      reboundBadge.hidden = !row.reboundOk;
      reboundBadge.textContent = row.reboundOk ? "オッズ反発 " + signedDecimal(row.reboundPct) + "%" : "";
      reboundBadge.title = reboundText + "。指定した基準からのオッズ反発を検知した候補です。連系の相手枠を検討する目安になります。";
      reboundBadge.setAttribute("aria-label", "REBOUND_OK " + reboundBadge.title);
      const initialOdds = view.querySelector('[data-field="initialOdds"]');
      if (initialOdds) {
        const initialTime = view.querySelector('[data-field="initialOddsTime"]');
        if (initialOdds !== document.activeElement && !initialOdds.hasAttribute("aria-invalid")) {
          initialOdds.value = row.initialOdds ?? "";
        }
        if (initialTime !== document.activeElement) initialTime.value = horse.initialOddsTime || "";
        view.querySelector('[data-value="reboundText"]').textContent = reboundText;
      }

      const ev = view.querySelector('[data-value="ev"]');
      const evTarget = ResultAudit.isEvTarget(row.ev);
      const wasTarget = ev.classList.contains("allocation-ev-high");
      ev.classList.toggle("allocation-ev-high", evTarget);
      if (!evTarget) ev.classList.remove("ui-ev-shimmer");
      else if (!wasTarget && !reducedMotion.matches &&
        (!view.classList.contains("horse-card") || revealedHorseCards.has(view))) {
        ev.classList.add("ui-ev-shimmer");
      }
      if (row.ev !== null && ev.dataset.format === "pill") ev.innerHTML = formatEvDisplay(row.ev);
      else ev.textContent = row.ev === null ? "—" : row.ev.toFixed(2);
    });
  }

  function renderRadar(allocation) {
    const wrap = document.getElementById("radarContainer");
    const detailBox = document.getElementById("radarDetailBox");
    const plotted = allocation.rows.map((row, i) => ({ ...row, i, horse: state.horses[i] }))
      .filter(row => row.effective !== null);
    if (!plotted.length) {
      wrap.innerHTML = `<p class="card-desc">表示できる勝率配分案がありません。</p>`;
      detailBox.textContent = "有効な単勝オッズと増減調整を入力してください。";
      return;
    }

    const w = 720, h = 380;
    const padL = 62, padR = 28, padT = 24, padB = 48;
    const plotW = w - padL - padR;
    const plotH = h - padT - padB;

    const maxWin = Math.max(30, ...plotted.map(row => row.effective)) * 1.1;
    const maxOdds = Math.max(40, ...plotted.map(row => Math.min(80, row.odds))) * 1.08;

    const xScale = val => padL + (Math.max(0, val) / maxWin) * plotW;
    const yScale = oddsVal => padT + plotH - (Math.min(maxOdds, Math.max(0, oddsVal)) / maxOdds) * plotH;

    let gridLines = "";
    for (let i = 0; i <= 4; i++) {
      const gx = padL + (plotW * i) / 4;
      const gy = padT + (plotH * i) / 4;
      const winTick = ((maxWin * i) / 4).toFixed(0) + "%";
      const oddsTick = ((maxOdds * (4 - i)) / 4).toFixed(0) + "倍";
      gridLines += `<line x1="${gx}" y1="${padT}" x2="${gx}" y2="${padT + plotH}" stroke="#E2E8F0" stroke-width="1"/>`;
      gridLines += `<text x="${gx}" y="${padT + plotH + 20}" text-anchor="middle" font-size="13" fill="#475569">${winTick}</text>`;
      gridLines += `<line x1="${padL}" y1="${gy}" x2="${padL + plotW}" y2="${gy}" stroke="#E2E8F0" stroke-width="1"/>`;
      gridLines += `<text x="${padL - 8}" y="${gy + 4}" text-anchor="end" font-size="13" fill="#475569">${oddsTick}</text>`;
    }

    let curvePts = [];
    for (let p = 2.0; p <= Math.min(100, maxWin); p += 0.5) {
      const breakevenOdds = 100 / p;
      if (breakevenOdds <= maxOdds) {
        curvePts.push(`${xScale(p).toFixed(1)},${yScale(breakevenOdds).toFixed(1)}`);
      }
    }
    const curvePath = curvePts.length > 1
      ? `<polyline points="${curvePts.join(" ")}" fill="none" stroke="#B45309" stroke-width="2.5" stroke-dasharray="6,5"/>
         <text x="${padL + plotW - 6}" y="${padT + 18}" text-anchor="end" font-size="13" font-weight="700" fill="#92400E">損益分岐ライン (EV = 1.00)</text>`
      : "";

    const dots = plotted.map(({ horse, effective, odds, ev, i }) => {
      const cx = xScale(effective);
      const cy = yScale(odds);
      const isSel = Number(state.selectedRadarNum) === Number(horse.num);
      const fill = getEvMeta(ev).fill;
      const ring = isSel ? `<circle cx="${cx}" cy="${cy}" r="18" fill="none" stroke="#1E293B" stroke-width="3"/>` : "";
      return `
        <g class="radar-dot" data-num="${horse.num}" data-idx="${i}" style="cursor:pointer;">
          ${ring}
          <circle cx="${cx}" cy="${cy}" r="13" fill="${fill}" stroke="#FFFFFF" stroke-width="2"/>
          <text x="${cx}" y="${cy + 5}" text-anchor="middle" font-size="13" font-weight="700" fill="#FFFFFF">${horse.num}</text>
        </g>
      `;
    }).join("");

    wrap.innerHTML = `
      <svg viewBox="0 0 ${w} ${h}" role="img" aria-label="歪みレーダーグラフ">
        <rect x="${padL}" y="${padT}" width="${plotW}" height="${plotH}" fill="#FFFFFF" stroke="#94A3B8" stroke-width="1.2"/>
        ${gridLines}
        ${curvePath}
        <text x="${padL + plotW / 2}" y="${h - 8}" text-anchor="middle" font-size="14" font-weight="700" fill="#1E293B">勝率配分案（%） → 右に行くほど高い</text>
        <text x="16" y="${padT + plotH / 2}" text-anchor="middle" font-size="14" font-weight="700" fill="#1E293B" transform="rotate(-90 16 ${padT + plotH / 2})">単勝オッズ（倍）</text>
        ${dots}
      </svg>
    `;

    wrap.querySelectorAll(".radar-dot").forEach(g => {
      g.addEventListener("click", () => {
        state.selectedRadarNum = Number(g.dataset.num);
        renderRadar(allocation);
      });
    });

    const selected = plotted.find(row => row.horse.num === state.selectedRadarNum) || plotted[0];
    const { horse, odds, effective, displayMarket, base, ev, i } = selected;
    const tagLabels = horse.tags.map(key => TAGS.find(tag => tag.key === key)?.label || key).join(" / ") || "なし";
    detailBox.innerHTML = `
      <strong>${horse.num}番 ${escapeHtml(horse.name)}（印 ${horse.mark}）</strong> ${formatEvDisplay(ev)}<br>
      単勝オッズ <strong>${odds}倍</strong> ／ 勝率配分案 <strong>${percent(shownEffective(allocation, i))}</strong>
      （市場基準 ${percent(displayMarket)}、差 ${signedDecimal(effective - base)} pp）<br>
      根拠タグ ${escapeHtml(tagLabels)}
    `;
  }

  function describeRebound(horse, row) {
    if (row.initialOdds === null) return "REBOUND_OK 未判定（基準オッズ未設定）";
    if (row.reboundPct === null) return "REBOUND_OK 未判定（現在オッズを確認）";
    const time = horse.initialOddsTime || "時点ラベル未入力";
    return `${row.reboundOk ? "" : "REBOUND_OK 対象外 ／ "}${signedDecimal(row.reboundPct)}% ／ ${row.rank}番人気 ／ 基準 ${row.initialOdds}倍（${time}）`;
  }

  function renderReboundDashboard(allocation) {
    const matches = allocation.rows.map((row, i) => ({ row, horse: state.horses[i] })).filter(({ row }) => row.reboundOk);
    const pending = allocation.rows.filter(row => row.reboundPct === null).length;
    document.getElementById("reboundDashboard").innerHTML =
      `<strong>オッズ反発（REBOUND_OK）</strong>　${matches.length}頭 ／ 未判定 ${pending}頭`
      + `<div>基準比15.00%以上かつ現在4〜7番人気の馬を表示します。オッズ反発の観測候補です。</div>`
      + (matches.length ? `<ul class="paste-preview-list">${matches.map(({ horse, row }) =>
        `<li>${horse.num}番 ${escapeHtml(horse.name)}　${escapeHtml(describeRebound(horse, row))}</li>`).join("")}</ul>` : "");
  }

  function renderDriftDashboard() {
    const summaryEl = document.getElementById("driftSummaryCards");
    const chartEl = document.getElementById("driftChartContainer");
    const detailEl = document.getElementById("driftDetailBox");

    const statsList = state.horses.map(horse => ({ horse, ...getDriftStats(horse) })).filter(s => s.hist.length);
    if (!statsList.length) {
      summaryEl.innerHTML = "";
      chartEl.innerHTML = `<p class="card-desc">表示できるオッズがありません。</p>`;
      detailEl.textContent = "";
      return;
    }

    const reboundHorses = statsList.filter(s => s.isRebound);
    const biggestRise = [...statsList].sort((a, b) => b.totalShiftPct - a.totalShiftPct)[0];
    const biggestDrop = [...statsList].sort((a, b) => a.totalShiftPct - b.totalShiftPct)[0];

    summaryEl.innerHTML = `
      <div class="drift-stat-card">
        <div class="drift-stat-title">直前反発・揺り戻し候補（＋15%超）</div>
        <div class="drift-stat-val" style="color:var(--green);">
          ${reboundHorses.length ? reboundHorses.map(s => `${s.horse.num}番 ${escapeHtml(s.horse.name)}`).join("、") : "該当なし（現状維持）"}
        </div>
      </div>
      <div class="drift-stat-card">
        <div class="drift-stat-title">オッズ上昇（人気落ち）最大</div>
        <div class="drift-stat-val" style="color:var(--amber);">
          ${biggestRise ? `${biggestRise.horse.num}番 ${escapeHtml(biggestRise.horse.name)} (${biggestRise.totalShiftPct >= 0 ? "+" : ""}${biggestRise.totalShiftPct.toFixed(1)}%)` : "-"}
        </div>
      </div>
      <div class="drift-stat-card">
        <div class="drift-stat-title">オッズ低下（資金流入）最大</div>
        <div class="drift-stat-val" style="color:var(--navy);">
          ${biggestDrop ? `${biggestDrop.horse.num}番 ${escapeHtml(biggestDrop.horse.name)} (${biggestDrop.totalShiftPct >= 0 ? "+" : ""}${biggestDrop.totalShiftPct.toFixed(1)}%)` : "-"}
        </div>
      </div>
    `;

    const maxPoints = Math.max(2, ...statsList.map(s => s.hist.length));
    const labels = [];
    for (let i = 0; i < maxPoints; i++) {
      labels.push(state.timestamps[i] || `時点${i + 1}`);
    }

    const w = 720, h = 360;
    const padL = 56, padR = 26, padT = 26, padB = 46;
    const plotW = w - padL - padR;
    const plotH = h - padT - padB;

    const allVals = statsList.flatMap(s => s.hist);
    const minVal = Math.max(0, Math.floor(Math.min(...allVals) * 0.85));
    const maxVal = Math.max(10, Math.ceil(Math.max(...allVals) * 1.1));

    const xAt = i => padL + (maxPoints === 1 ? plotW / 2 : (plotW * i) / (maxPoints - 1));
    const yAt = v => padT + plotH - ((v - minVal) / Math.max(1, maxVal - minVal)) * plotH;

    let grid = "";
    for (let r = 0; r <= 4; r++) {
      const gy = padT + (plotH * r) / 4;
      const tickVal = (maxVal - ((maxVal - minVal) * r) / 4).toFixed(1);
      grid += `<line x1="${padL}" y1="${gy}" x2="${padL + plotW}" y2="${gy}" stroke="#E2E8F0" stroke-width="1"/>`;
      grid += `<text x="${padL - 8}" y="${gy + 4}" text-anchor="end" font-size="13" fill="#475569">${tickVal}倍</text>`;
    }

    labels.forEach((lbl, i) => {
      const gx = xAt(i);
      grid += `<line x1="${gx}" y1="${padT}" x2="${gx}" y2="${padT + plotH}" stroke="#F1F5F9" stroke-width="1"/>`;
      grid += `<text x="${gx}" y="${padT + plotH + 22}" text-anchor="middle" font-size="13" font-weight="700" fill="#1E293B">${escapeHtml(lbl)}</text>`;
    });

    const palette = ["#1E3A5F", "#15803D", "#B45309", "#B91C1C", "#0369A1", "#6D28D9", "#475569", "#0F766E", "#A16207", "#BE123C"];

    const seriesSvg = statsList.map((s, idx) => {
      const isSelected = Number(state.selectedDriftNum) === Number(s.horse.num);
      const color = palette[idx % palette.length];
      const opacity = isSelected ? "1" : "0.45";
      const strokeW = isSelected ? "4" : "2";

      const pts = s.hist.map((val, i) => `${xAt(i).toFixed(1)},${yAt(val).toFixed(1)}`).join(" ");
      const nodes = s.hist.map((val, i) => {
        const cx = xAt(i);
        const cy = yAt(val);
        return `
          <g class="drift-node" data-num="${s.horse.num}" style="cursor:pointer;">
            <circle cx="${cx}" cy="${cy}" r="${isSelected ? 7 : 5}" fill="${color}" stroke="#FFFFFF" stroke-width="1.5"/>
            <title>${s.horse.num}番 ${escapeHtml(s.horse.name)}（${escapeHtml(labels[i])}）：${val.toFixed(1)}倍</title>
          </g>
        `;
      }).join("");

      return `
        <g opacity="${opacity}">
          <polyline points="${pts}" fill="none" stroke="${color}" stroke-width="${strokeW}"/>
          ${nodes}
        </g>
      `;
    }).join("");

    chartEl.innerHTML = `
      <svg viewBox="0 0 ${w} ${h}" role="img" aria-label="時系列オッズ推移グラフ">
        <rect x="${padL}" y="${padT}" width="${plotW}" height="${plotH}" fill="#FFFFFF" stroke="#94A3B8" stroke-width="1.2"/>
        ${grid}
        ${seriesSvg}
      </svg>
    `;

    chartEl.querySelectorAll(".drift-node").forEach(el => {
      el.addEventListener("click", () => {
        state.selectedDriftNum = Number(el.dataset.num);
        renderDriftDashboard();
      });
    });

    const activeStat = statsList.find(s => Number(s.horse.num) === Number(state.selectedDriftNum)) || statsList[0];
    if (activeStat) {
      const seqStr = activeStat.hist.map((v, i) => `${labels[i]}:${v.toFixed(1)}倍`).join(" → ");
      const reboundBadge = activeStat.isRebound
        ? `<span class="sum-badge badge-ok" style="margin-left:6px;">直前反発・揺り戻し検知</span>`
        : `<span class="sum-badge badge-warn" style="margin-left:6px;">通常推移</span>`;

      detailEl.innerHTML = `
        <strong>${activeStat.horse.num}番 ${escapeHtml(activeStat.horse.name)}</strong> ${reboundBadge}<br>
        推移：<strong>${escapeHtml(seqStr)}</strong><br>
        通算変化率：<strong>${activeStat.totalShiftPct >= 0 ? "+" : ""}${activeStat.totalShiftPct.toFixed(1)}%</strong> ／ 直前ステップ変化率：<strong>${activeStat.reboundPct >= 0 ? "+" : ""}${activeStat.reboundPct.toFixed(1)}%</strong>
      `;
    }
  }

  function getBiasFactor(horses, indices) {
    if (state.bias === "flat") return 1.0;
    let boost = 0;
    indices.forEach(idx => {
      const tags = horses[idx].tags || [];
      if (state.bias === "outer" && (tags.includes("時計") || tags.includes("反発"))) boost += 0.04;
      if (state.bias === "inner" && (tags.includes("枠") || tags.includes("不利"))) boost += 0.04;
    });
    return 1.0 + boost;
  }

  function renderBets(allocation = computeWinAllocation(state.horses, state.floorLockEnabled)) {
    const minEv = Number(state.minEv) || 1.0;
    const minHitPct = Number(state.minHit) || 0;
    const budget = Number(state.budget) || 0;
    const betType = state.betType;
    const isWin = betType === "win";
    const discounted = Object.hasOwn(ComboEngine.TYPES, betType) && comboAnalysis?.discounted === true;
    const oddsLabel = isWin ? "単勝オッズ" : "推定オッズ";
    const evLabel = isWin ? "単勝EV" : "概算EV";
    const k = isWin ? 1 : (betType === "trio" || betType === "trifecta" ? 3 : 2);
    document.getElementById("betOddsHeader").textContent = oddsLabel;
    document.getElementById("betEvHeader").textContent = evLabel;
    document.getElementById("betModelNote").textContent = isWin
      ? "入力した単勝オッズと勝率配分案から算出します。"
      : "連系のオッズは単勝市場基準から推定します。EVと払戻は概算です。"
        + (discounted ? " 割引ハービル法の的中確率を使っています。" : "")
        + (state.bias !== "flat" ? " モデルの確率とトラックバイアス補正後の推定値を表示し、EVと資金配分には推定値を使います。" : "")
        + (k === 3 ? " 3連系の候補は勝率配分案の上位10頭から生成します。" : "");

    document.getElementById("minEvLabel").textContent = minEv.toFixed(2) + " 以上";
    document.getElementById("minHitLabel").textContent = minHitPct.toFixed(1) + "% 以上";

    document.querySelectorAll(".bet-type-btn").forEach(btn => {
      btn.classList.toggle("active", btn.dataset.type === betType);
    });

    const emptyGuide = document.getElementById("betEmptyGuide");
    const tbody = document.getElementById("betTableBody");
    const mobileBox = document.getElementById("betCardsMobile");
    const copyButton = document.getElementById("btnCopyBets");
    const prepared = ComboEngine.prepareAllocation(allocation);
    const probabilities = prepared.probabilities;
    const problem = prepared.error || (!isWin && prepared.rateProblem) || (isWin && !allocation.balanced
      ? "単勝の買い目配分には勝率合計を100.00%に揃えてください。"
      : ComboEngine.typeProblem(probabilities, betType));
    if (problem) {
      emptyGuide.hidden = false;
      emptyGuide.innerHTML = `<div class="empty-bet-box">${escapeHtml(problem)}</div>`;
      document.getElementById("betSummaryLine").textContent = "買い目配分を停止中";
      tbody.innerHTML = "";
      mobileBox.innerHTML = "";
      copyButton.disabled = true;
      lastAllocatedBets = [];
      return;
    }

    const sep = betType === "trifecta" || betType === "exacta" ? " → " : " - ";
    const activeIdxs = probabilities.map((p, i) => ({ p, i }))
      .sort((a, b) => b.p - a.p || state.horses[a.i].num - state.horses[b.i].num)
      .slice(0, k === 3 ? 10 : state.horses.length)
      .map(x => x.i);

    const combinations = ComboEngine.combinations(activeIdxs, k);
    const indexTuples = betType === "trifecta" ? combinations.flatMap(ComboEngine.orderedTriples)
      : betType === "exacta" ? combinations.flatMap(pair => [pair, [...pair].reverse()]) : combinations;
    const model = ComboEngine.makeModel(probabilities, { discounted, adjustments: prepared.adjustments });

    const candidates = [];
    for (const idxs of indexTuples) {
      const baseProbability = isWin ? allocation.rows[idxs[0]].effective / 100 : model.hitProbability(betType, idxs);
      const prob = isWin ? baseProbability : ComboEngine.biasAdjusted(baseProbability, getBiasFactor(state.horses, idxs));
      const hitPct = baseProbability * 100;
      const adjustedHitPct = state.bias === "flat" || isWin ? null : prob * 100;
      const oddsEst = estimateComboOdds(state.horses, idxs, betType, allocation.market.bases);
      const ev = prob * oddsEst;
      if (ev + EPS >= minEv && prob * 100 + EPS >= minHitPct) {
        const label = idxs.map(i => `${state.horses[i].num}(${shortenName(state.horses[i].name)})`).join(sep);
        candidates.push({ label, prob, hitPct, adjustedHitPct, oddsEst, ev });
      }
    }

    candidates.sort((a, b) => b.ev - a.ev);
    const allocated = allocateDutching(candidates.slice(0, 20), budget);
    lastAllocatedBets = allocated;

    const totalStake = allocated.reduce((s, x) => s + x.stake, 0);
    document.getElementById("betSummaryLine").textContent =
      `抽出買い目：${allocated.length}点 / 配分合計：${totalStake.toLocaleString()}円（予算 ${budget.toLocaleString()}円）`;

    copyButton.disabled = !allocated.length;
    if (!allocated.length) {
      emptyGuide.hidden = false;
      emptyGuide.innerHTML = `
        <div class="empty-bet-box">
          <strong>今の条件（EV ${minEv.toFixed(2)}以上 ／ 的中率 ${minHitPct.toFixed(1)}%以上）を満たす買い目が0点やで。</strong><br>
          見送り（ケン）の判断もアリやし、狙い目ライン（EV 1.05）まで緩めて候補を見ることもできるよ。
          <div style="margin-top:8px;">
            <button type="button" class="btn-primary" id="btnRelaxEv">最低EVを 1.05 に緩めて見る</button>
          </div>
        </div>
      `;
      document.getElementById("btnRelaxEv").addEventListener("click", () => {
        state.minEv = 1.05;
        minEvInput.value = "1.05";
        minEvRange.value = "1.05";
        renderBets();
        showToast("最低EVを1.05に緩めたで");
      });
      tbody.innerHTML = "";
      mobileBox.innerHTML = "";
      return;
    }

    emptyGuide.hidden = true;
    emptyGuide.innerHTML = "";

    tbody.innerHTML = allocated.map((item, idx) => {
      const payout = Math.round(item.stake * item.oddsEst);
      return `
        <tr>
          <td><strong>#${idx + 1}</strong></td>
          <td><strong>${escapeHtml(item.label)}</strong></td>
          <td>${item.hitPct.toFixed(2)}%${item.adjustedHitPct === null ? "" :
            `<span class="allocation-detail">補正後推定 ${item.adjustedHitPct.toFixed(2)}%</span>`}</td>
          <td>${isWin ? item.oddsEst : item.oddsEst.toFixed(1)}倍</td>
          <td>${formatEvDisplay(item.ev)}</td>
          <td><strong>${item.stake.toLocaleString()}円</strong></td>
          <td>${payout.toLocaleString()}円</td>
        </tr>
      `;
    }).join("");

    mobileBox.innerHTML = allocated.map((item, idx) => {
      const payout = Math.round(item.stake * item.oddsEst);
      return `
        <div class="bet-m-card">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;flex-wrap:wrap;margin-bottom:6px;">
            <strong>#${idx + 1} ${escapeHtml(item.label)}</strong>
            <span>${evLabel} ${formatEvDisplay(item.ev)}</span>
          </div>
          <div style="font-size:14px;color:var(--text-sub);">
            独自的中確率 <strong>${item.hitPct.toFixed(2)}%</strong> ／ ${oddsLabel} <strong>${isWin ? item.oddsEst : item.oddsEst.toFixed(1)}倍</strong>
            ${item.adjustedHitPct === null ? "" : `<span class="allocation-detail">補正後推定 ${item.adjustedHitPct.toFixed(2)}%</span>`}
          </div>
          <div style="margin-top:6px;font-size:16px;font-weight:700;color:var(--navy);">
            推奨投資：${item.stake.toLocaleString()}円 → 的中時払戻目安：${payout.toLocaleString()}円
          </div>
        </div>
      `;
    }).join("");
  }

  function renderSettings() {
    const customContainer = document.getElementById("customPresetList");
    customContainer.innerHTML = customSlots.map((slot, sIdx) => {
      const selected = state.preset === slot.id;
      const weightInputs = MARKS.map(mk => `
        <div class="cw-item">
          <label>${mk}</label>
          <input type="number" step="0.5" min="0" max="100" class="cw-val" data-sidx="${sIdx}" data-mark="${mk}" value="${Number(slot.weights[mk] ?? 0).toFixed(1)}" aria-label="${escapeHtml(slot.name)}の${mk}">
        </div>
      `).join("");

      return `
        <div class="custom-slot-card ${selected ? "selected" : ""}">
          <div class="preset-head" style="margin-bottom:10px;">
            <span style="font-weight:700;color:var(--navy);">スロット ${sIdx + 1}${selected ? "（適用中）" : ""}</span>
          </div>
          <label class="custom-field-label">スロット名</label>
          <input type="text" class="custom-name-input" data-sidx="${sIdx}" value="${escapeHtml(slot.name)}" placeholder="例：古馬G1・本命厚め">

          <label class="custom-field-label">使うレース条件のメモ</label>
          <textarea class="custom-memo-input" data-sidx="${sIdx}" placeholder="例：東京芝2400m・能力収束・1番人気信頼のとき">${escapeHtml(slot.memo)}</textarea>

          <label class="custom-field-label">各印の基準勝率（%）</label>
          <div class="custom-weights-grid">${weightInputs}</div>

          <div class="custom-actions">
            <button type="button" class="btn-secondary btn-save-custom" data-sidx="${sIdx}">このスロットを保存</button>
            <button type="button" class="${selected ? "btn-success" : "btn-primary"} btn-apply-custom" data-sidx="${sIdx}">
              ${selected ? "適用中の配分を確認" : "この配分を確認"}
            </button>
          </div>
        </div>
      `;
    }).join("");

    customContainer.querySelectorAll(".btn-save-custom").forEach(btn => {
      btn.addEventListener("click", () => {
        const sIdx = Number(btn.dataset.sidx);
        readCustomSlotFromDom(sIdx);
        saveCustomSlots();
        renderSettings();
        showToast(customSlots[sIdx].name + " を保存したで");
      });
    });

    customContainer.querySelectorAll(".btn-apply-custom").forEach(btn => {
      btn.addEventListener("click", () => {
        const sIdx = Number(btn.dataset.sidx);
        readCustomSlotFromDom(sIdx);
        saveCustomSlots();
        previewPresetWeights(customSlots[sIdx]);
      });
    });

    const presetContainer = document.getElementById("presetList");
    presetContainer.innerHTML = Object.values(PRESETS).map(p => {
      const selected = state.preset === p.id;
      const wText = Object.entries(p.weights).map(([mk, val]) => `${mk}:${val}%`).join(" / ");
      return `
        <div class="preset-card ${selected ? "selected" : ""}">
          <div class="preset-head">
            <div class="preset-title-wrap">
              <span class="preset-icon">${iconSvg(p.icon)}</span>
              <div>
                <h3 class="preset-title">${escapeHtml(p.name)}</h3>
                <div style="font-size:13px;color:var(--text-sub);">${escapeHtml(p.short)}</div>
              </div>
            </div>
            <div style="display:flex;gap:6px;flex-wrap:wrap;">
              <button type="button" class="btn-secondary btn-toggle-acc" data-acc="acc-p-${p.id}">詳細を見る ▼</button>
              <button type="button" class="${selected ? "btn-success" : "btn-primary"} btn-select-preset" data-preset="${p.id}">
                ${selected ? "適用中の配分を確認" : "この印配分を確認"}
              </button>
            </div>
          </div>
          <div class="accordion-body" id="acc-p-${p.id}">
            <p><strong>該当レース：</strong>${escapeHtml(p.targetRace)}</p>
            <p><strong>構造の特徴：</strong>${escapeHtml(p.physics)}</p>
            <p><strong>基準配分目安：</strong>${escapeHtml(wText)}</p>
            <p style="margin-bottom:0;"><strong>立ち回り規律：</strong>${escapeHtml(p.rule)}</p>
          </div>
        </div>
      `;
    }).join("");

    const biasContainer = document.getElementById("biasList");
    biasContainer.innerHTML = Object.values(BIASES).map(b => {
      const selected = state.bias === b.id;
      return `
        <div class="preset-card ${selected ? "selected" : ""}">
          <div class="preset-head">
            <div class="preset-title-wrap">
              <span class="preset-icon">${iconSvg(b.icon)}</span>
              <div>
                <h3 class="preset-title">${escapeHtml(b.name)}</h3>
                <div style="font-size:13px;color:var(--text-sub);">${escapeHtml(b.short)}</div>
              </div>
            </div>
            <div style="display:flex;gap:6px;flex-wrap:wrap;">
              <button type="button" class="btn-secondary btn-toggle-acc" data-acc="acc-b-${b.id}">詳細を見る ▼</button>
              <button type="button" class="${selected ? "btn-success" : "btn-primary"} btn-select-bias" data-bias="${b.id}">
                ${selected ? "選択中" : "適用する"}
              </button>
            </div>
          </div>
          <div class="accordion-body" id="acc-b-${b.id}">
            <p style="margin-bottom:0;">${escapeHtml(b.detail)}</p>
          </div>
        </div>
      `;
    }).join("");

    presetContainer.querySelectorAll(".btn-toggle-acc, .btn-select-preset").forEach(btn => {
      if (btn.classList.contains("btn-toggle-acc")) {
        btn.addEventListener("click", () => {
          const body = document.getElementById(btn.dataset.acc);
          body.classList.toggle("open");
        });
      } else {
        btn.addEventListener("click", () => {
          previewPresetWeights(PRESETS[btn.dataset.preset]);
        });
      }
    });

    biasContainer.querySelectorAll(".btn-toggle-acc, .btn-select-bias").forEach(btn => {
      if (btn.classList.contains("btn-toggle-acc")) {
        btn.addEventListener("click", () => {
          const body = document.getElementById(btn.dataset.acc);
          body.classList.toggle("open");
        });
      } else {
        btn.addEventListener("click", () => {
          state.bias = btn.dataset.bias;
          renderAll();
          showToast(BIASES[state.bias].name + " に切り替えたで");
        });
      }
    });
  }

  function readCustomSlotFromDom(sIdx) {
    const container = document.getElementById("customPresetList");
    const nameEl = container.querySelector(`.custom-name-input[data-sidx="${sIdx}"]`);
    const memoEl = container.querySelector(`.custom-memo-input[data-sidx="${sIdx}"]`);
    if (nameEl) customSlots[sIdx].name = nameEl.value.trim() || `マイ配分${sIdx + 1}`;
    if (memoEl) customSlots[sIdx].memo = memoEl.value.trim();

    container.querySelectorAll(`.cw-val[data-sidx="${sIdx}"]`).forEach(inp => {
      const mk = inp.dataset.mark;
      const val = Math.max(0, Math.min(100, Number(inp.value) || 0));
      customSlots[sIdx].weights[mk] = Math.round(val * 10) / 10;
    });
  }

  const racePanel = document.getElementById("panel-race");
  const raceInputs = [...racePanel.querySelectorAll("[data-race-key]")];

  function resetRaceContext(title) {
    comboAnalysis?.reset();
    auditSessionId = ResultAudit.newId();
    state.raceTitle = title;
    delete state.live;
    state.raceCharacter = null;
    state.paceScenario = null;
    state.raceConditions = {};
    state.riskTriggers = [];
    state.riskMemo = "";
  }

  function readRaceCondition(input, value) {
    if (input.tagName === "SELECT") {
      return [...input.options].some(option => option.value === value) ? value : "";
    }
    if (input.type === "number") {
      const n = readDecimal(value);
      return Number.isInteger(n) && n >= Number(input.min) && n <= Number(input.max) ? n : "";
    }
    if (typeof value !== "string") return "";
    if (input.type === "date" && value) {
      const date = /^\d{4}-\d{2}-\d{2}$/.test(value) ? Date.parse(value) : NaN;
      return Number.isFinite(date) && new Date(date).toISOString().startsWith(value) ? value : "";
    }
    return value;
  }

  function applyImportedRaceConditions(data, title, horseCount, character = null) {
    const text = title.normalize("NFKC");
    const course = text.match(/(?:(札幌|函館|福島|新潟|東京|中山|中京|京都|阪神|小倉)(?:競馬場)?\s*(?:\d{1,2}\s*R)?[\s・/]*)?(芝|ダート)\s*(\d{3,4})(?:\s*(?:m|メートル))?(?![a-z0-9])/i);
    const venue = course?.[1] ?? text.match(/(札幌|函館|福島|新潟|東京|中山|中京|京都|阪神|小倉)競馬場/)?.[1];
    const supplied = {
      ...data,
      venue: data?.venue ?? venue,
      surface: data?.surface ?? course?.[2],
      distance: data?.distance ?? course?.[3],
      going: data?.trackCondition ?? data?.going,
      fieldSize: data?.fieldSize ?? horseCount
    };

    const changed = [];
    for (const input of raceInputs) {
      const key = input.dataset.raceKey;
      if (state.raceConditions[key] !== undefined && state.raceConditions[key] !== "") continue;
      const raw = typeof supplied[key] === "string" ? supplied[key].trim() : supplied[key];
      const value = input.tagName === "SELECT" && typeof raw === "string"
        ? [...input.options].find(option => option.value === raw || option.text === raw)?.value
        : raw;
      const condition = readRaceCondition(input, value);
      if (condition === "") continue;
      state.raceConditions[key] = condition;
      changed.push(input);
    }

    const { candidates } = suggestRaceCharacters(state.raceConditions);
    state.raceCharacter ??= character ?? (candidates.length === 1 ? candidates[0][0] : null);
    const paceCandidates = suggestPaceScenarios(state.raceConditions);
    const explicitPace = typeof data?.paceScenario === "string" && Object.hasOwn(PACE_SCENARIOS, data.paceScenario)
      ? data.paceScenario : null;
    state.paceScenario ??= explicitPace ?? (paceCandidates.length === 1 ? paceCandidates[0][0] : null);
    return changed;
  }

  function renderImportedRace(changed) {
    renderAll();
    // Notify condition listeners without replacing the data's update time.
    changed.forEach(input => input.dispatchEvent(new Event("input", { bubbles: true })));
  }

  function paceDiagram(scenario) {
    return `<svg class="scenario-chart" viewBox="0 0 326 113" role="img" aria-label="${scenario.name}の相対的な速度イメージ。序盤、中盤、終盤">
      <text x="12" y="16" font-size="12" fill="#475569">相対的な速度イメージ</text>
      <path d="M26 24 V86 H306" fill="none" stroke="#64748B"/>
      <path d="M26 43 H306 M26 65 H306 M166 24 V86" fill="none" stroke="#CBD5E1" stroke-dasharray="3 3"/>
      <path d="${scenario.path}" fill="none" stroke="#166534" stroke-width="3" stroke-linecap="round"/>
      <text x="28" y="104" font-size="12" fill="#475569">序盤 →</text>
      <text x="140" y="104" font-size="12" fill="#475569">中盤 →</text>
      <text x="270" y="104" font-size="12" fill="#475569">終盤</text>
    </svg><span class="scenario-caption">概念図。実測ラップ・予測ラップではありません</span>`;
  }

  function setupRaceChoices() {
    document.getElementById("raceCharacterPicks").innerHTML = Object.entries(RACE_CHARACTERS).filter(([key]) => key !== "balance").map(([key, type]) => `
      <label class="race-option">
        <span class="race-option-name"><input type="radio" name="raceCharacter" value="${key}" aria-label="${type.name}">${iconSvg(type.icon)}${type.name}</span>
        <span><strong>条件</strong>　${type.conditions}</span>
        <span><strong>特徴</strong>　${type.features}</span>
        <span><strong>方針</strong>　${type.policy}</span>
      </label>`).join("");
    document.getElementById("paceScenarioPicks").innerHTML = Object.entries(PACE_SCENARIOS).map(([key, scenario]) => `
      <label class="race-option">
        <span class="race-option-name"><input type="radio" name="paceScenario" value="${key}" aria-label="${scenario.name}">${iconSvg(key)}${scenario.name}</span>
        ${paceDiagram(scenario)}
        <span><strong>確認項目</strong>　${scenario.focus.join("／")}</span>
      </label>`).join("");
    document.getElementById("riskTriggers").innerHTML = Object.entries(RISK_TRIGGERS).map(([key, risk]) => `
      <label class="risk-option">
        <input type="checkbox" data-risk="${key}" aria-label="${risk.name}">
        ${iconSvg(risk.icon)}<span><strong>${risk.name}</strong>${risk.review}</span>
      </label>`).join("");
  }

  function raceContextSummary() {
    const character = RACE_CHARACTERS[state.raceCharacter];
    const pace = PACE_SCENARIOS[state.paceScenario];
    const risks = state.riskTriggers.map(key => RISK_TRIGGERS[key]);
    const focus = [...new Set([...(character?.focus || []), ...(pace?.focus || [])])];
    return [
      ["レース性格", character?.name],
      ["方針", character?.policy],
      ["展開", pace?.name],
      ["重点確認", focus.join("／")],
      ["構造リスク", risks.map(risk => risk.short).join("／")],
      ["リスクメモ", state.riskMemo.trim()]
    ].filter(([, value]) => value);
  }

  function showSuggestions(id, candidates, definitions, empty) {
    const box = document.getElementById(id);
    box.innerHTML = candidates.length
      ? `<strong>条件からの候補</strong><ul>${candidates.map(([key, reasons]) =>
        `<li><strong>${definitions[key].name}</strong>　${escapeHtml(reasons.join("／"))}</li>`
      ).join("")}</ul>`
      : escapeHtml(empty);
  }

  function renderRaceAnalysis() {
    document.getElementById("importedRaceCharacter").hidden = state.raceCharacter !== "balance";
    const { candidates, complete } = suggestRaceCharacters(state.raceConditions);
    showSuggestions("raceCharacterSuggestions", candidates, RACE_CHARACTERS,
      complete ? "入力された条件で該当する候補はありません。" : "情報不足。年齢、距離、馬場など確認できた条件を入力してください。");
    showSuggestions("paceSuggestions", suggestPaceScenarios(state.raceConditions), PACE_SCENARIOS,
      "展開を提案する情報が不足しています。脚質・隊列・過去ラップの材料を入力するか、シナリオを手動で選択してください。");

    const scenario = PACE_SCENARIOS[state.paceScenario];
    const checks = state.riskTriggers.map(key => RISK_TRIGGERS[key].review);
    if (scenario) checks.unshift("選択した展開で " + scenario.focus.join("／") + " を確認。");
    document.getElementById("riskReview").innerHTML = checks.length
      ? `<strong>確認する観点</strong><ul>${checks.map(check => `<li>${escapeHtml(check)}</li>`).join("")}</ul>`
      : "展開やリスクを選ぶと確認する観点が表示されます。";

    const context = raceContextSummary();
    document.getElementById("allocationRaceContext").hidden = !context.length;
    document.getElementById("raceContextValues").innerHTML = context.map(([label, value]) =>
      `<dt>${label}</dt><dd>${escapeHtml(value)}</dd>`).join("");
    document.getElementById("raceMetaLabel").textContent = (state.live ? "配信データ（LIVE） ／ " : "")
      + (state.raceTitle || "レース観測データ");
    renderKenStatus();
  }

  function renderRaceWorkspace() {
    raceInputs.forEach(input => { input.value = state.raceConditions[input.dataset.raceKey] ?? ""; });
    document.getElementById("editRaceTitle").value = state.raceTitle;
    document.getElementById("riskMemo").value = state.riskMemo;
    racePanel.querySelectorAll("input[type=radio]").forEach(input => {
      input.checked = state[input.name] === input.value;
    });
    racePanel.querySelectorAll("[data-risk]").forEach(input => {
      input.checked = state.riskTriggers.includes(input.dataset.risk);
    });
    renderRaceAnalysis();
  }

  racePanel.addEventListener("input", event => {
    const input = event.target;
    if (input.id === "editRaceTitle") state.raceTitle = input.value;
    else if (input.id === "riskMemo") state.riskMemo = input.value;
    else if (input.dataset.raceKey) {
      const key = input.dataset.raceKey;
      const value = readRaceCondition(input, input.value);
      if (state.raceConditions[key] === value) return;
      state.raceConditions[key] = value;
    } else return;
    markBoardUpdated();
    renderRaceAnalysis();
  });

  racePanel.addEventListener("change", event => {
    const input = event.target;
    if (input.name === "raceCharacter" || input.name === "paceScenario") state[input.name] = input.value;
    else if (input.dataset.risk) {
      const key = input.dataset.risk;
      state.riskTriggers = input.checked ? [...state.riskTriggers, key] : state.riskTriggers.filter(risk => risk !== key);
    } else return;
    markBoardUpdated();
    renderRaceAnalysis();
  });

  racePanel.addEventListener("click", event => {
    const button = event.target.closest("[data-clear-race]");
    if (!button) return;
    const field = button.dataset.clearRace;
    state[field] = null;
    markBoardUpdated();
    racePanel.querySelectorAll(`input[name="${field}"]`).forEach(input => { input.checked = false; });
    renderRaceAnalysis();
  });

  document.getElementById("btnCopyRaceContext").addEventListener("click", () => {
    const summary = raceContextSummary().map(([label, value]) => `${label}　${value}`).join("\n");
    copyText(summary, "根拠メモ用の要約をコピーしました");
  });

  function applyWinRedistribution(plan) {
    state.horses.forEach((horse, i) => { horse.adjustDelta = plan.adjustments[i]; });
    markBoardUpdated();
  }

  function normalizeWinPct() {
    const plan = planWinRedistribution(state.horses, computeWinAllocation(state.horses, state.floorLockEnabled));
    if (!plan.error) applyWinRedistribution(plan);
    return plan.error || "";
  }

  function planComboNormalization(allocation) {
    if (allocation.balanced || !allocation.rows.length || allocation.rows.length > ComboEngine.MAX_ANALYSIS_HORSES) return null;
    const plan = planWinRedistribution(state.horses, allocation);
    if (plan.error) return plan;

    const candidates = state.horses.map((horse, i) => ({ ...horse, adjustDelta: plan.adjustments[i] }));
    const projected = computeWinAllocation(candidates, state.floorLockEnabled);
    const prepared = ComboEngine.prepareAllocation(projected);
    const error = prepared.error || prepared.rateProblem || ComboEngine.typeProblem(prepared.probabilities, "quinella");
    return { ...plan, rateErrors: projected.rateErrors, error };
  }

  function normalizeFromCombo() {
    const plan = planComboNormalization(computeWinAllocation(state.horses, state.floorLockEnabled));
    if (!plan || plan.error) return false;
    applyWinRedistribution(plan);
    refreshWinAllocation();
    showToast("独自勝率を100.00%に揃え、連系EVを更新しました。");
    return true;
  }

  function previewPresetWeights(preset) {
    const allocation = computeWinAllocation(state.horses, state.floorLockEnabled);
    const counts = {};
    state.horses.forEach(horse => { counts[horse.mark] = (counts[horse.mark] || 0) + 1; });
    const weights = state.horses.map(horse => {
      const base = preset.weights[horse.mark] ?? 2;
      return ["△", "☆", "✓"].includes(horse.mark)
        ? Math.max(0, base / Math.max(1, counts[horse.mark] / 2)) : base;
    });
    const sum = sumValues(weights);
    const plan = allocation.problem ? { error: allocation.problem }
      : sum > 0 ? planWinRedistribution(state.horses, allocation, weights.map(w => w / sum * 100))
      : { error: "印に正の配分が設定されている馬がいません。" };
    const preview = document.getElementById("presetPreview");
    const confirm = document.getElementById("btnConfirmPreset");
    confirm.disabled = Boolean(plan.error);
    if (plan.error) {
      preview.textContent = plan.error;
    } else {
      preview.innerHTML = `<strong>${escapeHtml(preset.name)}</strong><ul class="paste-preview-list">${
        state.horses.map((horse, i) => `<li>${horse.num}番 ${escapeHtml(horse.name)}　
          ${percent(shownEffective(allocation, i))} → <strong>${percent(plan.wins[i])}</strong></li>`).join("")
      }</ul>`;
    }
    const modal = document.getElementById("presetPreviewModal");
    modal.classList.add("open");
    confirm.onclick = () => {
      if (plan.error) return;
      state.preset = preset.id;
      applyWinRedistribution(plan);
      modal.classList.remove("open");
      refreshWinAllocation();
      renderSettings();
      showToast(preset.name + " を適用しました");
    };
  }

  document.getElementById("btnCancelPreset").addEventListener("click", () => {
    document.getElementById("presetPreviewModal").classList.remove("open");
  });

  const horsePanel = document.getElementById("panel-horses");
  const marketPopup = document.getElementById("marketExplanation");
  const marketClose = marketPopup.querySelector("button");
  const helpTitles = {
    market: document.getElementById("marketExplanationTitle").textContent,
    rates: "連対率と複勝率の違い",
    romance: "ロマン枠とは"
  };
  const marketButton = '[data-help="market"], [data-help="rates"], [data-help="romance"]';
  let marketTrigger = null;
  let marketPinned = false;
  let marketHideTimer;

  function closeMarketHelp(restoreFocus = false) {
    clearTimeout(marketHideTimer);
    if (!marketTrigger) return;
    const previous = marketTrigger;
    previous.setAttribute("aria-expanded", "false");
    marketTrigger = null;
    marketPinned = false;
    marketPopup.hidden = true;
    if (restoreFocus && previous.isConnected) previous.focus({ preventScroll: true });
  }

  function positionMarketHelp() {
    if (!marketTrigger) return;
    const anchor = marketTrigger.getBoundingClientRect();
    if (!anchor.width || anchor.bottom <= 0 || anchor.top >= innerHeight) {
      closeMarketHelp();
      return;
    }
    if (matchMedia("(max-width: 768px)").matches) return;
    const { offsetWidth: width, offsetHeight: height } = marketPopup;
    const left = Math.min(innerWidth - width - 8, Math.max(8, anchor.left + (anchor.width - width) / 2));
    const top = anchor.bottom + height + 12 <= innerHeight ? anchor.bottom + 4 : Math.max(8, anchor.top - height - 4);
    marketPopup.style.setProperty("--help-left", left + "px");
    marketPopup.style.setProperty("--help-top", top + "px");
  }

  function openMarketHelp(button, pin) {
    clearTimeout(marketHideTimer);
    marketTrigger?.setAttribute("aria-expanded", "false");
    marketTrigger = button;
    marketPinned = pin;
    document.getElementById("marketExplanationTitle").textContent = helpTitles[button.dataset.help];
    marketPopup.querySelectorAll("[data-help-content]").forEach(content => {
      content.hidden = content.dataset.helpContent !== button.dataset.help;
    });
    button.setAttribute("aria-expanded", "true");
    marketPopup.hidden = false;
    positionMarketHelp();
    if (pin && !marketPopup.hidden) marketClose.focus({ preventScroll: true });
  }

  function deferMarketClose() {
    clearTimeout(marketHideTimer);
    if (!marketPinned) marketHideTimer = setTimeout(closeMarketHelp, 200);
  }

  horsePanel.addEventListener("pointerover", event => {
    const button = event.target.closest(marketButton);
    if (button && !marketPinned && event.pointerType === "mouse") openMarketHelp(button, false);
  });
  horsePanel.addEventListener("pointerout", event => {
    if (event.target.closest(marketButton)) deferMarketClose();
  });
  marketPopup.addEventListener("pointerenter", () => clearTimeout(marketHideTimer));
  marketPopup.addEventListener("pointerleave", deferMarketClose);
  marketClose.addEventListener("click", () => closeMarketHelp(true));
  document.addEventListener("click", event => {
    if (marketTrigger && !event.target.closest(marketButton) && !marketPopup.contains(event.target)) closeMarketHelp();
  });
  document.addEventListener("focusin", event => {
    if (marketPinned && event.target !== marketTrigger && !marketPopup.contains(event.target)) closeMarketHelp();
  });
  document.addEventListener("keydown", event => {
    if (marketTrigger && event.key === "Escape") closeMarketHelp(marketPinned);
  });
  window.addEventListener("resize", positionMarketHelp);
  document.addEventListener("scroll", positionMarketHelp, { capture: true, passive: true });
  horsePanel.addEventListener("click", event => {
    const button = event.target.closest("button");
    if (!button) return;
    if (button.dataset.help) {
      if (Object.hasOwn(helpTitles, button.dataset.help)) {
        if (marketTrigger === button && marketPinned) closeMarketHelp(true);
        else openMarketHelp(button, true);
      } else {
        openHelp(button.dataset.help);
      }
      return;
    }
    const view = button.closest("[data-horse-row]");
    if (!view) return;
    const horse = state.horses[Number(view.dataset.horseRow)];
    if (button.dataset.step) {
      horse.adjustDelta = readDelta((horse.adjustDelta ?? 0) + Number(button.dataset.step));
    } else if (button.dataset.mark) {
      horse.mark = button.dataset.mark;
      view.querySelectorAll(".mark-btn").forEach(btn => {
        const selected = btn.dataset.mark === horse.mark;
        btn.classList.toggle("active", selected);
        btn.setAttribute("aria-pressed", String(selected));
      });
    } else if (button.dataset.tag) {
      const tag = button.dataset.tag;
      const selected = !horse.tags.includes(tag);
      horse.tags = selected ? [...horse.tags, tag] : horse.tags.filter(t => t !== tag);
      button.classList.toggle("active", selected);
      button.classList.toggle("warn-tag", selected && TAGS.some(t => t.key === tag && t.warn));
      button.setAttribute("aria-pressed", String(selected));
    } else {
      return;
    }
    markBoardUpdated();
    refreshWinAllocation();
  });

  function setFinishRate(horse, field, input) {
    horse[field] = input.validity.badInput ? NaN : readDecimal(input.value);
  }

  horsePanel.addEventListener("input", event => {
    const input = event.target;
    const view = input.closest("[data-horse-row]");
    if (!view) return;
    const i = Number(view.dataset.horseRow);
    const horse = state.horses[i];
    if (input.dataset.field === "odds") horse.odds = readOdds(input.value);
    else if (input.dataset.field === "adjustDelta") horse.adjustDelta = readDelta(input.value);
    else if (input.dataset.field === "place2Rate" || input.dataset.field === "place3Rate") {
      setFinishRate(horse, input.dataset.field, input);
    }
    else if (input.dataset.field === "initialOdds") {
      horse.initialOdds = readOdds(input.value);
      const invalid = horse.initialOdds === null && (input.value !== "" || input.validity.badInput);
      if (invalid) input.setAttribute("aria-invalid", "true");
      else input.removeAttribute("aria-invalid");
      view.querySelector('[data-value="initialOddsError"]').hidden = !invalid;
    } else if (input.dataset.field === "initialOddsTime") {
      horse.initialOddsTime = input.value;
    } else if (input.dataset.field === "reason") {
      horse.reason = input.value;
      markBoardUpdated();
      horsePanel.querySelectorAll(`[data-horse-row="${i}"] [data-field="reason"]`).forEach(editor => {
        if (editor !== input) editor.value = horse.reason;
      });
      return;
    } else {
      return;
    }
    markBoardUpdated();
    refreshWinAllocation();
  });

  horsePanel.addEventListener("change", event => {
    const input = event.target;
    if (input.id === "floorLockEnabled") {
      state.floorLockEnabled = input.checked;
      markBoardUpdated();
      refreshWinAllocation();
      return;
    }
    const view = input.closest("[data-horse-row]");
    if (!view) return;
    const horse = state.horses[Number(view.dataset.horseRow)];
    if (input.dataset.field === "odds") {
      updateCurrentOdds(horse, readOdds(input.value));
      renderDriftDashboard();
    } else if (input.dataset.field === "strengthFlag") {
      horse.strengthFlag = input.checked;
    } else if (input.dataset.field === "floorLock") {
      horse.floorOverride = input.checked ? WIN_FLOOR : 0;
    } else if (input.dataset.field === "floorLevel") {
      if (input.value === "auto") {
        delete horse.floorOverride;
        horse.floorLock = true;
      } else {
        const value = Number(input.value);
        if (!ComboEngine.validFloorOverride(value)) return;
        horse.floorOverride = value;
      }
    } else {
      return;
    }
    markBoardUpdated();
    refreshWinAllocation();
  });

  horsePanel.addEventListener("focusout", event => {
    const input = event.target;
    if (input.dataset.field !== "adjustDelta") return;
    const view = input.closest("[data-horse-row]");
    const delta = state.horses[Number(view.dataset.horseRow)].adjustDelta;
    if (Number.isFinite(delta)) input.value = signedDecimal(delta);
  });

  const nav = document.getElementById("sidebar");
  const moreButton = document.getElementById("btnNavMore");
  const views = {
    horses: ["Dashboard", "勝率配分・単勝EV"],
    bets: ["Combination EV", "連系EV・買い目配分"],
    race: ["Race Audit", "レース性格・展開"],
    audit: ["Result Log", "検証ログ・回収分析"],
    radar: ["Dashboard", "時系列オッズ・歪み図"],
    settings: ["Dashboard", "マイ印配分・設定"]
  };

  function toggleNavMenu(open) {
    nav.classList.toggle("menu-open", open);
    moreButton.setAttribute("aria-expanded", String(open));
  }

  function openAppTab(tab, focusPanel = false) {
    if (!Object.hasOwn(views, tab)) return;
    if (tab !== "horses") closeMarketHelp();
    const panel = document.getElementById("panel-" + tab);
    const outgoing = document.querySelector(".tab-panel.active");
    document.querySelectorAll(".nav-btn, .bottom-tab").forEach(button => {
      const active = button.getAttribute("aria-controls") === panel.id;
      button.classList.toggle("active", active);
      if (active) button.setAttribute("aria-current", "page");
      else button.removeAttribute("aria-current");
    });
    document.querySelectorAll(".tab-panel").forEach(item => item.classList.toggle("active", item === panel));
    const [section, title] = views[tab];
    document.getElementById("viewSection").textContent = section;
    document.getElementById("viewTitle").textContent = title;
    toggleNavMenu(false);
    if (focusPanel) document.getElementById("viewTitle").focus({ preventScroll: true });
    window.scrollTo(0, 0);
    if (tab === "bets") comboAnalysis?.render();
    if (panel !== outgoing) {
      outgoing?.querySelectorAll(".ui-reveal").forEach(card => {
        card.classList.remove("ui-reveal");
        card.style.removeProperty("--ui-reveal-delay");
      });
      revealCards(panel.querySelectorAll(":scope > .card, :scope > .kpi-grid > .kpi-card"));
    }
  }

  moreButton.addEventListener("click", event => {
    const open = !nav.classList.contains("menu-open");
    toggleNavMenu(open);
    if (open && event.detail === 0) nav.querySelector(".nav-btn.active")?.focus();
  });
  document.addEventListener("click", event => {
    const target = event.target.closest("[data-tab], [data-open-tab]");
    if (target) {
      if (target.hasAttribute("data-open-combo")) switchBetView("combo");
      openAppTab(target.dataset.tab || target.dataset.openTab, true);
    } else if (!nav.contains(event.target)) toggleNavMenu(false);
    const betView = event.target.closest("[data-bet-view]");
    if (betView) switchBetView(betView.dataset.betView);
  });
  nav.addEventListener("keydown", event => {
    if (event.key === "Escape" && nav.classList.contains("menu-open")) {
      toggleNavMenu(false);
      moreButton.focus();
    }
  });

  function switchBetView(view) {
    document.querySelectorAll("[data-bet-view]").forEach(button => {
      button.setAttribute("aria-pressed", String(button.dataset.betView === view));
    });
    document.getElementById("betAllocationPanel").hidden = view !== "allocation";
    document.getElementById("comboAnalysisPanel").hidden = view !== "combo";
    if (view === "combo") comboAnalysis?.render();
  }

  document.getElementById("btnNormalize").addEventListener("click", () => {
    const error = normalizeWinPct();
    refreshWinAllocation();
    if (error) {
      document.getElementById("allocationError").textContent = error;
      showToast(error);
    } else {
      showToast("増減調整を更新し、合計を100.00%に揃えました");
    }
  });

  document.getElementById("btnApplyMarks").addEventListener("click", () => {
    const preset = customSlots.find(slot => slot.id === state.preset) || PRESETS[state.preset];
    previewPresetWeights(preset);
  });

  // 買い目テキストコピー
  document.getElementById("btnCopyBets").addEventListener("click", () => {
    if (!lastAllocatedBets.length) {
      showToast("コピーできる買い目が0点やで");
      return;
    }
    const typeName = BET_TYPE_LABELS[state.betType];
    const isWin = state.betType === "win";
    const totalStake = lastAllocatedBets.reduce((s, x) => s + x.stake, 0);
    const lines = [
      `【${ResultAudit.APP_TITLE}｜${typeName}】${state.raceTitle}`,
      `条件：EV ${Number(state.minEv).toFixed(2)}以上 / 的中率 ${Number(state.minHit).toFixed(1)}%以上 / 計${totalStake.toLocaleString()}円`,
      ...lastAllocatedBets.map((it, i) =>
        `#${i + 1} ${it.label}｜${isWin ? "単勝EV" : "概算EV"} ${it.ev.toFixed(2)}｜${isWin ? "単勝" : "推定"}オッズ ${isWin ? it.oddsEst : it.oddsEst.toFixed(1)}倍｜${it.stake.toLocaleString()}円`
      )
    ];
    copyText(lines.join("\n"), "買い目リストをコピーしたで");
  });

  // フィルター・予算・券種
  const minEvInput = document.getElementById("minEvInput");
  const minEvRange = document.getElementById("minEvRange");
  minEvInput.addEventListener("input", () => {
    state.minEv = Math.max(0.1, Number(minEvInput.value) || 1.0);
    minEvRange.value = Math.min(3.0, state.minEv);
    renderBets();
  });
  minEvRange.addEventListener("input", () => {
    state.minEv = Number(minEvRange.value);
    minEvInput.value = state.minEv.toFixed(2);
    renderBets();
  });

  const minHitInput = document.getElementById("minHitInput");
  const minHitRange = document.getElementById("minHitRange");
  minHitInput.addEventListener("input", () => {
    state.minHit = Math.max(0, Number(minHitInput.value) || 0);
    minHitRange.value = Math.min(20, state.minHit);
    renderBets();
  });
  minHitRange.addEventListener("input", () => {
    state.minHit = Number(minHitRange.value);
    minHitInput.value = state.minHit.toFixed(1);
    renderBets();
  });

  document.getElementById("budgetInput").addEventListener("input", e => {
    state.budget = Math.max(100, Number(e.target.value) || 1000);
    renderBets();
  });

  document.getElementById("betTypeBar").addEventListener("click", e => {
    const btn = e.target.closest(".bet-type-btn");
    if (!btn) return;
    state.betType = btn.dataset.type;
    renderBets();
  });

  // 解説モーダル
  function openHelp(key) {
    const topic = HELP_TOPICS[key] || HELP_TOPICS.guide;
    document.getElementById("helpModalTitle").textContent = topic.title;
    document.getElementById("helpModalBody").innerHTML = topic.html;
    document.getElementById("helpGuideVersion").hidden = key !== "guide";
    document.getElementById("helpGuideManual").hidden = key !== "guide";
    document.getElementById("helpModal").classList.add("open");
  }

  document.getElementById("btnGuide").addEventListener("click", () => openHelp("guide"));
  document.getElementById("btnHelpTotal").addEventListener("click", () => openHelp("total"));
  document.getElementById("btnHelpRadar").addEventListener("click", () => openHelp("radar"));
  document.getElementById("btnHelpDrift").addEventListener("click", () => openHelp("drift"));
  document.getElementById("btnHelpEv").addEventListener("click", () => openHelp("ev"));
  document.getElementById("btnHelpDutching").addEventListener("click", () => openHelp("dutching"));
  document.getElementById("btnHelpPreset").addEventListener("click", () => openHelp("preset"));
  document.getElementById("btnHelpHarville").addEventListener("click", () => openHelp("harville"));
  document.getElementById("btnCloseHelp").addEventListener("click", () => {
    document.getElementById("helpModal").classList.remove("open");
  });

  // レース読込モーダル
  const importModal = document.getElementById("importModal");
  const pasteInput = document.getElementById("pasteInput");
  const pasteRaceName = document.getElementById("pasteRaceName");
  const inputErrorDialog = document.getElementById("inputErrorDialog");
  let inputToCorrect = null;

  function markInputInvalid(field) {
    field.classList.add("is-invalid");
    field.setAttribute("aria-invalid", "true");
  }

  function clearInputError(field) {
    if (!field.classList.contains("is-invalid")) return;
    field.classList.remove("is-invalid");
    field.removeAttribute("aria-invalid");
  }

  function showInputError(field, message, details = []) {
    inputToCorrect = field;
    if (field.matches("input, textarea")) markInputInvalid(field);
    field.scrollIntoView({ block: "nearest" });
    document.getElementById("inputErrorMessage").textContent = message;
    const list = document.getElementById("inputErrorDetails");
    list.replaceChildren(...details.map(detail => {
      const item = document.createElement("li");
      item.textContent = detail;
      return item;
    }));
    list.hidden = details.length === 0;
    inputErrorDialog.showModal();
  }

  inputErrorDialog.addEventListener("close", () => {
    inputToCorrect?.focus();
    inputToCorrect = null;
  });
  importModal.addEventListener("input", event => clearInputError(event.target));

  function selectImportTab(sub) {
    document.querySelectorAll(".subtab-btn").forEach(b => b.classList.toggle("active", b.dataset.subtab === sub));
    ["paste", "code", "manual"].forEach(id => {
      document.getElementById("subtab-" + id).hidden = id !== sub;
    });
    if (sub === "manual") renderManualRows();
  }

  document.getElementById("btnOpenImport").addEventListener("click", () => {
    document.getElementById("pasteFormat").value = "auto";
    manualDraft = null;
    selectImportTab("paste");
    parsePasteText();
    importModal.classList.add("open");
    importModal.querySelector(".modal-dialog").scrollTop = 0;
    latestButton.focus({ preventScroll: true });
  });
  document.getElementById("btnOpenAiPaste").addEventListener("click", () => {
    document.getElementById("pasteFormat").value = "allocation";
    document.getElementById("pasteMode").value = "update";
    selectImportTab("paste");
    parsePasteText();
    importModal.classList.add("open");
    document.getElementById("pasteInput").focus();
  });
  document.getElementById("btnCloseImport").addEventListener("click", () => {
    importModal.classList.remove("open");
  });

  document.querySelectorAll(".subtab-btn").forEach(btn => {
    btn.addEventListener("click", () => selectImportTab(btn.dataset.subtab));
  });

  function parsePasteText() {
    const raw = document.getElementById("pasteInput").value;
    const format = document.getElementById("pasteFormat").value;
    const mode = document.getElementById("pasteMode");
    const plan = planPasteImport(raw, format, mode.value, state);
    const titleMode = plan.update ? "update" : "replace";
    if (pasteRaceName.dataset.mode !== titleMode) {
      pasteRaceName.dataset.mode = titleMode;
      pasteRaceName.value = plan.update ? state.raceTitle : "貼り付けたレース";
      clearInputError(pasteRaceName);
    }
    mode.hidden = !plan.ai;
    document.getElementById("pasteModeLabel").hidden = !plan.ai;
    const preview = document.getElementById("pastePreview");
    const apply = document.getElementById("btnApplyPaste");
    apply.textContent = plan.update ? "一致した馬を更新する" : "全頭を置き換える";
    if (!raw.trim()) {
      preview.textContent = "貼り付けると反映内容を確認できます。";
      return plan;
    }
    const action = plan.update ? "一致行を更新" : "全頭置き換え（下限ロックOFFで開始）";
    const stats = `${action}　反映予定 ${plan.entries.length}頭 ／ エラー ${plan.errors.length}件 ／ 計算列の不一致 ${plan.warnings.length}件 ／ スキップ ${plan.skipped}行`;
    const list = messages => `<ul class="paste-preview-list">${messages.map(message => `<li>${escapeHtml(message)}</li>`).join("")}</ul>`;
    const entries = plan.entries.map(({ row, i }) => {
      const calc = plan.allocation.rows[i];
      const odds = plan.update ? `${state.horses[i].odds ?? "—"} → ${row.odds}倍` : `${row.odds}倍`;
      const note = row.reason ? ` ／ ${row.reason}` : "";
      return `${row.num}番 ${row.name}　${odds} ／ 80÷オッズ ${percent(calc.raw)} ／ 市場 ${percent(calc.displayMarket)}`
        + ` ／ 増減 ${signedDecimal(row.adjustDelta)} pp ／ 配分案 ${percent(shownEffective(plan.allocation, i))} ／ EV ${calc.ev?.toFixed(2) ?? "—"}${note}`;
    });
    const noEntries = !entries.length ? "<p>反映できる行がありません。</p>" : "";
    const blocked = plan.errors.length ? "<p><strong>エラーを直すと反映できます。</strong></p>" : "";
    preview.innerHTML = `<strong>${stats}</strong>${noEntries}${blocked}`
      + (plan.errors.length ? list(plan.errors) : "")
      + (plan.warnings.length ? list(plan.warnings) : "")
      + (plan.timestamps.length ? `<p>時点 ${escapeHtml(plan.timestamps.join(" → "))}</p>` : "")
      + (entries.length ? list(entries) : "");
    return plan;
  }

  document.getElementById("pasteInput").addEventListener("input", parsePasteText);
  document.getElementById("pasteFormat").addEventListener("change", parsePasteText);
  document.getElementById("pasteMode").addEventListener("change", parsePasteText);

  document.getElementById("btnInsertSamplePaste").addEventListener("click", () => {
    document.getElementById("pasteFormat").value = "odds";
    clearInputError(pasteInput);
    document.getElementById("pasteInput").value =
`1 クロワデュノール 2.7 2.8 2.8
2 オンブズマン 4.5 4.3 4.2
3 ミニーホーク 6.0 6.2 6.5
5 ジャスティンパレス 8.2 9.0 10.4
12 穴馬サンプル 11.0 11.5 14.5`;
    parsePasteText();
  });

  document.getElementById("btnClearPaste").addEventListener("click", () => {
    document.getElementById("pasteInput").value = "";
    parsePasteText();
  });

  document.getElementById("btnApplyPaste").addEventListener("click", () => {
    const plan = parsePasteText();
    const problems = {
      empty: "貼付欄が空です。AIが出力した9列テーブル（TSV）を貼り付けてから押してください。",
      "short-columns": "データの列数が不足しています。最低でも「馬番・馬名・単勝オッズ」の3列が必要です。コピー範囲を確認してください。",
      format: "AIテーブルはタブ区切り（TSV）またはMarkdownで9列が必要です。表の形式とコピー範囲を確認してください。",
      "no-runners": "有効な出走馬データを読み取れませんでした。馬番と単勝オッズが半角数字になっているか確認してください。",
      "row-errors": "反映できない行があります。行番号と原因を確認してから、もう一度反映してください。"
    };
    if (plan.problem) {
      showInputError(pasteInput, problems[plan.problem], plan.errors);
      return;
    }
    const name = pasteRaceName.value.trim();
    if (!name) {
      showInputError(pasteRaceName, "必須項目（レース名）が未入力です。赤枠の入力欄を確認してください。");
      return;
    }
    state.horses = plan.nextHorses;
    if (!plan.update) {
      resetRaceContext(name);
      state.floorLockEnabled = false;
      state.timestamps = plan.timestamps;
      state.selectedRadarNum = state.horses[0].num;
      state.selectedDriftNum = state.horses[0].num;
    } else state.raceTitle = name;
    delete pasteRaceName.dataset.mode;
    manualDraft = null;
    importModal.classList.remove("open");
    const changed = applyImportedRaceConditions(null, name, state.horses.length);
    markBoardUpdated();
    renderImportedRace(changed);
    showToast(`${plan.entries.length}頭のデータを${plan.update ? "更新" : "反映"}しました`);
  });

  // 共有コード読込とURLハッシュで同じ互換処理を使う。
  let decodedShareState = null;
  let importShareRequest = 0;
  const MAX_LEGACY_SHARE_LENGTH = 220000;

  function readSharedState(encoded) {
    if (encoded.length > MAX_LEGACY_SHARE_LENGTH) throw new Error("共有コードが長すぎます。");
    const binary = atob(decodeURIComponent(encoded));
    const bytes = Uint8Array.from(binary, char => char.charCodeAt(0));
    const parsed = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
    if (!parsed || !Array.isArray(parsed.horses) || parsed.horses.length < 1 || parsed.horses.length > MAX_HORSES) {
      throw new Error("invalid race");
    }

    const seen = new Set();
    const horses = parsed.horses.map((h, i) => {
      if (!h || typeof h !== "object") throw new Error("invalid horse");
      const num = readHorseNum(h.num) ?? i + 1;
      if (seen.has(num)) throw new Error("duplicate horse number");
      seen.add(num);
      const odds = readOdds(h.odds);
      const history = Array.isArray(h.oddsHistory) ? h.oddsHistory.map(readOdds).filter(value => value !== null) : [];
      const horse = {
        num,
        name: typeof h.name === "string" && h.name.trim() ? h.name : "馬" + num,
        odds,
        oddsHistory: history.length ? history : (odds === null ? [] : [odds]),
        mark: MARKS.includes(h.mark) ? h.mark : "△",
        tags: Array.isArray(h.tags) ? h.tags.filter(tag => typeof tag === "string") : [],
        reason: typeof h.reason === "string" ? h.reason : "",
        strengthFlag: h.strengthFlag === true,
        place2Rate: readDecimal(h.place2Rate),
        place3Rate: readDecimal(h.place3Rate),
        floorLock: h.floorLock !== false,
        ...(ComboEngine.validFloorOverride(h.floorOverride) ? { floorOverride: h.floorOverride } : {}),
        initialOdds: readOdds(h.initialOdds),
        initialOddsTime: typeof h.initialOddsTime === "string" ? h.initialOddsTime : ""
      };
      if (Object.hasOwn(h, "adjustDelta")) horse.adjustDelta = readDelta(h.adjustDelta);
      else horse.winPct = h.winPct;
      return horse;
    });
    migrateLegacyWinPct(horses);

    const defaults = cloneState(INITIAL_STATE);
    const preset = typeof parsed.preset === "string" && (Object.hasOwn(PRESETS, parsed.preset)
      || customSlots.some(slot => slot.id === parsed.preset)) ? parsed.preset : defaults.preset;
    const bias = typeof parsed.bias === "string" && Object.hasOwn(BIASES, parsed.bias) ? parsed.bias : defaults.bias;
    const betType = typeof parsed.betType === "string" && Object.hasOwn(BET_TYPE_LABELS, parsed.betType) ? parsed.betType : defaults.betType;
    const stringList = value => Array.isArray(value) ? value.filter(item => typeof item === "string") : [];
    const minEv = readDecimal(parsed.minEv);
    const minHit = readDecimal(parsed.minHit);
    const budget = readDecimal(parsed.budget);
    return {
      raceTitle: typeof parsed.raceTitle === "string" ? parsed.raceTitle : "共有レース",
      updatedAt: ComboEngine.readUpdatedAt(parsed.updatedAt) ? parsed.updatedAt : null,
      timestamps: Array.isArray(parsed.timestamps) ? stringList(parsed.timestamps) : defaults.timestamps,
      preset,
      bias,
      minEv: minEv > 0 ? minEv : defaults.minEv,
      minHit: minHit !== null && minHit >= 0 ? minHit : defaults.minHit,
      budget: budget > 0 ? budget : defaults.budget,
      betType,
      floorLockEnabled: parsed.floorLockEnabled === true,
      raceCharacter: typeof parsed.raceCharacter === "string" && Object.hasOwn(RACE_CHARACTERS, parsed.raceCharacter) ? parsed.raceCharacter : null,
      paceScenario: typeof parsed.paceScenario === "string" && Object.hasOwn(PACE_SCENARIOS, parsed.paceScenario) ? parsed.paceScenario : null,
      raceConditions: Object.fromEntries(raceInputs.map(input => {
        const key = input.dataset.raceKey;
        return [key, readRaceCondition(input, parsed.raceConditions?.[key])];
      })),
      riskTriggers: [...new Set(stringList(parsed.riskTriggers).filter(key => Object.hasOwn(RISK_TRIGGERS, key)))],
      riskMemo: typeof parsed.riskMemo === "string" ? parsed.riskMemo : "",
      selectedRadarNum: horses.some(h => h.num === parsed.selectedRadarNum) ? parsed.selectedRadarNum : horses[0].num,
      selectedDriftNum: horses.some(h => h.num === parsed.selectedDriftNum) ? parsed.selectedDriftNum : horses[0].num,
      horses
    };
  }

  function applySharedState(sharedState) {
    const { combo, ...appState } = sharedState;
    comboAnalysis?.reset(combo);
    auditSessionId = ResultAudit.newId();
    state = appState;
    minEvInput.value = state.minEv;
    minEvRange.value = Math.min(3.0, state.minEv);
    minHitInput.value = state.minHit;
    minHitRange.value = Math.min(20, state.minHit);
    document.getElementById("budgetInput").value = state.budget;
    manualDraft = null;
  }

  function boardToAppState(board) {
    const { format, version, ...data } = board;
    return { ...cloneState(INITIAL_STATE), ...data, preset: state.preset, budget: state.budget };
  }

  function startShareImport(message) {
    importShareRequest++;
    decodedShareState = null;
    document.getElementById("btnApplyCode").disabled = true;
    document.getElementById("codePreview").textContent = message;
    return importShareRequest;
  }

  function previewShareImport(request, nextState, error) {
    if (request !== importShareRequest) return;
    decodedShareState = nextState;
    document.getElementById("btnApplyCode").disabled = !nextState;
    document.getElementById("codePreview").textContent = nextState
      ? `全頭を置き換えます。${nextState.raceTitle || "レース名未入力"}（${nextState.horses.length}頭）`
      : error;
  }

  async function validateCodeInput() {
    const raw = document.getElementById("codeInput").value.trim();
    document.getElementById("boardJsonInput").value = "";
    const request = startShareImport(raw ? "共有データを確認しています。" : "共有コード、URL、または盤面JSONを選んでください。");
    if (!raw) return;
    try {
      if (raw.length > MAX_LEGACY_SHARE_LENGTH) throw new Error("共有データが長すぎます。");
      const tokens = raw.includes("?") ? new URL(raw, window.location.href).searchParams.getAll("state") : [];
      if (tokens.length) {
        if (tokens.length !== 1 || raw.length > share.MAX_URL_LENGTH) throw new Error("盤面URLの長さやパラメータを確認してください。");
        const board = await share.decodeBoard(tokens[0]);
        previewShareImport(request, boardToAppState(board));
        return;
      }
      const encoded = raw.match(/#tl=([^&#\s]+)/)?.[1] || raw.match(/^TRICK_LOGIC_SHARE:(\S+)$/)?.[1];
      if (!encoded) throw new Error("盤面URL、従来の共有コード、または #tl= 付きのURLを貼り付けてください。");
      try {
        previewShareImport(request, readSharedState(encoded));
      } catch (_) {
        throw new Error("共有データを読み取れませんでした。コード全文と馬番の重複を確認してください。");
      }
    } catch (error) {
      previewShareImport(request, null, error.message);
    }
  }

  document.getElementById("codeInput").addEventListener("input", validateCodeInput);
  document.getElementById("boardJsonInput").addEventListener("change", async event => {
    const file = event.currentTarget.files[0];
    document.getElementById("codeInput").value = "";
    const request = startShareImport(file ? "盤面JSONを確認しています。" : "盤面JSONを選んでください。");
    if (!file) return;
    try {
      if (file.size > share.MAX_JSON_BYTES) throw new Error("盤面JSONが大きすぎます。");
      const board = share.readBoardJSON(await file.text());
      previewShareImport(request, boardToAppState(board));
    } catch (error) {
      previewShareImport(request, null, error.message);
    }
  });
  document.getElementById("btnApplyCode").addEventListener("click", () => {
    if (!decodedShareState) return;
    applySharedState(cloneState(decodedShareState));
    importModal.classList.remove("open");
    renderAll();
    showToast("共有データを読み込みました");
  });

  // カンタン手入力
  let manualDraft = null;

  function renderManualRows() {
    if (manualDraft === null) {
      manualDraft = state.horses.map(h => ({ originalNum: h.num, num: h.num, name: h.name, odds: h.odds ?? "" }));
    }
    const container = document.getElementById("manualRows");
    container.innerHTML = manualDraft.length ? manualDraft.map((row, i) => `
      <div class="edit-row">
        <input type="number" class="m-num" data-i="${i}" data-manual-field="num" value="${escapeHtml(row.num)}" min="1" max="${MAX_HORSES}" aria-label="馬番">
        <input type="text" class="m-name" data-i="${i}" data-manual-field="name" value="${escapeHtml(row.name)}" placeholder="馬名" aria-label="馬名">
        <input type="number" class="m-odds" data-i="${i}" data-manual-field="odds" value="${escapeHtml(row.odds)}" step="any" min="${MIN_ODDS}" max="${MAX_ODDS}" aria-label="単勝オッズ">
        <span class="edit-mkt-cell" data-manual-market="${i}"></span>
        <button type="button" class="btn-secondary m-del" data-i="${i}" aria-label="削除">✕</button>
      </div>
    `).join("") : `<p class="card-desc">「＋ 1頭追加」で出走馬を入力できます。</p>`;
    validateManualRows();
  }

  function validateManualRows(report = false) {
    const seen = new Set();
    const problems = [];
    const fields = [];
    function invalid(i, name, message) {
      problems.push(message);
      fields.push(document.querySelector(`#manualRows [data-i="${i}"][data-manual-field="${name}"]`));
    }
    if (!manualDraft.length) problems.push("出走馬を1頭以上入力してください。");
    const rows = manualDraft.map((row, i) => {
      const num = readHorseNum(row.num);
      const odds = readOdds(row.odds);
      const name = row.name.trim();
      if (num === null) invalid(i, "num", `${i + 1}行目の馬番を確認`);
      else if (seen.has(num)) invalid(i, "num", `${i + 1}行目の${num}番が重複`);
      seen.add(num);
      if (odds === null) invalid(i, "odds", `${i + 1}行目のオッズを確認（1.0〜999.9倍）`);
      if (!name) invalid(i, "name", `${i + 1}行目の馬名を入力`);
      return { ...row, num, odds, name };
    });
    const market = computeMarketProbs(rows);
    document.querySelectorAll("[data-manual-market]").forEach(el => {
      const i = Number(el.dataset.manualMarket);
      el.textContent = rows[i].odds === null ? "基準 —" : "基準 " + percent(market.displayUnits[i] / 100);
    });
    document.getElementById("manualErrors").textContent = problems.join(" ／ ");
    if (report && problems.length) {
      fields.forEach(markInputInvalid);
      const first = fields[0] || document.getElementById("btnAddManualRow");
      const message = fields.length ? "馬番・馬名・単勝オッズは必須です。赤枠の入力欄を確認してください。" : problems[0];
      showInputError(first, message, fields.length ? problems : []);
    }
    return problems.length ? null : rows;
  }

  document.getElementById("manualRows").addEventListener("input", event => {
    const input = event.target;
    const field = input.dataset.manualField;
    if (!field) return;
    manualDraft[Number(input.dataset.i)][field] = input.value;
    validateManualRows();
  });

  document.getElementById("manualRows").addEventListener("click", event => {
    const del = event.target.closest(".m-del");
    if (!del) return;
    manualDraft.splice(Number(del.dataset.i), 1);
    renderManualRows();
  });

  document.getElementById("btnAddManualRow").addEventListener("click", () => {
    const used = new Set(manualDraft.map(row => readHorseNum(row.num)));
    const next = Array.from({ length: MAX_HORSES }, (_, i) => i + 1).find(num => !used.has(num));
    if (!next || manualDraft.length >= MAX_HORSES) {
      showToast(`出走馬は${MAX_HORSES}頭まで入力できます`);
      return;
    }
    manualDraft.push({ num: next, name: "", odds: 10 });
    renderManualRows();
  });

  document.getElementById("btnClearManualRows").addEventListener("click", () => {
    manualDraft = [];
    renderManualRows();
  });

  document.getElementById("btnApplyManual").addEventListener("click", () => {
    const rows = validateManualRows(true);
    if (!rows) return;
    const keepsRace = rows.some(row => row.originalNum !== undefined);
    const before = state.horses;
    state.horses = rows.map((row, i) => {
      const original = before.find(horse => horse.num === row.originalNum);
      if (!original) return newRaceHorse({ ...row, adjustDelta: 0, reason: "" }, i);
      const horse = { ...cloneState(original), num: row.num, name: row.name };
      updateCurrentOdds(horse, row.odds);
      return horse;
    });
    if (!keepsRace) {
      resetRaceContext("手入力レース");
      state.floorLockEnabled = false;
      state.timestamps = [];
    }
    state.selectedRadarNum = state.horses[0].num;
    state.selectedDriftNum = state.horses[0].num;
    manualDraft = null;
    importModal.classList.remove("open");
    markBoardUpdated();
    renderAll();
    showToast("手入力データを反映しました");
  });

  // シェアモーダル
  const shareModal = document.getElementById("shareModal");
  document.getElementById("btnOpenShare").addEventListener("click", () => {
    const allocation = computeWinAllocation(state.horses, state.floorLockEnabled);
    const payload = {
      ...state,
      schemaVersion: 2,
      horses: state.horses.map((horse, i) => ({ ...horse, winPct: allocation.rows[i].effective }))
    };
    const bytes = new TextEncoder().encode(JSON.stringify(payload));
    const encoded = btoa(Array.from(bytes, byte => String.fromCharCode(byte)).join(""));
    const baseUrl = new URL(window.location.href);
    baseUrl.searchParams.delete("state");
    baseUrl.hash = "tl=" + encoded;
    const shareUrl = baseUrl.href;
    const shareCode = "TRICK_LOGIC_SHARE:" + encoded;

    document.getElementById("shareUrlBox").value = shareUrl;
    document.getElementById("shareCodeBox").value = shareCode;

    document.getElementById("btnNativeShare").hidden = typeof navigator.share !== "function";
    shareModal.classList.add("open");
  });

  document.getElementById("btnCloseShare").addEventListener("click", () => {
    shareModal.classList.remove("open");
  });

  document.getElementById("btnCopyShareUrl").addEventListener("click", () => {
    copyText(document.getElementById("shareUrlBox").value, "共有URLをコピーしたで");
  });

  document.getElementById("btnCopyShareCode").addEventListener("click", () => {
    copyText(document.getElementById("shareCodeBox").value, "共有コードをコピーしたで");
  });

  document.getElementById("btnNativeShare").addEventListener("click", async () => {
    const url = document.getElementById("shareUrlBox").value;
    try {
      await navigator.share({ title: ResultAudit.APP_TITLE + "｜" + state.raceTitle, url });
    } catch (_) {}
  });

  async function copyText(text, msg) {
    let copied;
    try {
      await navigator.clipboard.writeText(text);
      copied = true;
    } catch (_) {
      copied = fallbackCopy(text);
    }
    showToast(copied ? msg : "自動コピーできませんでした。表示された内容を選択してください。");
    return copied;
  }

  function fallbackCopy(text) {
    const focused = document.activeElement;
    const ta = document.createElement("textarea");
    ta.className = "copy-fallback";
    ta.readOnly = true;
    ta.value = text;
    (document.querySelector("dialog[open]") || document.body).append(ta);
    try {
      ta.select();
      return document.execCommand("copy");
    } catch (_) {
      return false;
    } finally {
      ta.remove();
      focused?.focus({ preventScroll: true });
    }
  }

  function showBoardStatus(message, tone = "") {
    const banner = document.getElementById("sharedBoardStatus");
    banner.dataset.tone = tone;
    banner.textContent = message;
    banner.hidden = !message;
  }

  async function loadInitialShare() {
    const url = new URL(window.location.href);
    if (url.search.length > share.MAX_URL_LENGTH) {
      showBoardStatus("盤面URLが長すぎます。盤面JSONで読み込んでください。", "error");
      return;
    }
    const tokens = url.searchParams.getAll("state");
    if (tokens.length) {
      try {
        if (tokens.length !== 1 || url.href.length > share.MAX_URL_LENGTH) throw new Error("盤面URLの長さやパラメータを確認してください。");
        applySharedState(boardToAppState(await share.decodeBoard(tokens[0])));
        showBoardStatus("共有の盤面を読み込みました。");
      } catch (error) {
        showBoardStatus("盤面を読み込めませんでした。 " + error.message, "error");
      }
      return;
    }
    const encoded = window.location.hash.match(/^#tl=([^&#]+)/)?.[1];
    if (!encoded) return;
    try {
      applySharedState(readSharedState(encoded));
    } catch (_) {
      showToast("共有URLを読み取れませんでした");
    }
  }

  document.getElementById("btnShareX").addEventListener("click", () => {
    const allocation = computeWinAllocation(state.horses, state.floorLockEnabled);
    const targets = winEvTargets(allocation);
    const post = share.xPost({
      title: state.raceTitle, date: state.raceConditions.date,
      character: RACE_CHARACTERS[state.raceCharacter]?.name, scenario: PACE_SCENARIOS[state.paceScenario]?.name,
      targets, hasAllocation: allocation.balanced
    });
    document.getElementById("xSharePreview").textContent = post.preview;
    document.getElementById("xShareDetail").textContent = post.included < targets.length
      ? `文字数に収まるEV上位 ${post.included}頭／${targets.length}頭を掲載します。` : "";
    document.getElementById("openXIntent").href = post.intent;
    document.getElementById("xShareDialog").showModal();
  });

  const boardDialog = document.getElementById("boardShareDialog");
  const boardEvidence = document.getElementById("boardIncludeReasons");
  const boardComboScope = document.getElementById("boardComboScope");
  const boardOnlySelectedCombos = document.getElementById("boardOnlySelectedCombos");
  const boardPreview = document.getElementById("boardPreview");
  const boardRawPreview = document.getElementById("boardPayloadPreview");
  const boardMessage = document.getElementById("boardShareMessage");
  const boardUrlField = document.getElementById("boardUrlField");
  const boardUrlInput = document.getElementById("boardUrlBox");
  const copyBoardButton = document.getElementById("btnCopyBoard");
  const saveBoardButton = document.getElementById("btnSaveBoardJson");
  let boardShareRequest = 0;
  let boardForShare = null;

  async function previewBoardShare() {
    const request = ++boardShareRequest;
    boardForShare = null;
    boardPreview.replaceChildren();
    boardRawPreview.textContent = "";
    boardUrlField.hidden = true;
    boardUrlInput.value = "";
    copyBoardButton.disabled = true;
    saveBoardButton.disabled = true;
    boardMessage.textContent = "共有データを確認しています。";
    try {
      const fullCombo = comboAnalysis?.snapshot();
      boardComboScope.hidden = !fullCombo?.tickets.some(ticket => !ticket.selected);
      const combo = !boardComboScope.hidden && boardOnlySelectedCombos.checked
        ? { ...fullCombo, tickets: fullCombo.tickets.filter(ticket => ticket.selected) } : fullCombo;
      const board = share.buildBoard(state, { includeReasons: boardEvidence.checked, combo });
      const summary = document.createElement("strong");
      summary.textContent = [board.raceTitle || "レース名未入力", board.raceConditions.date, board.horses.length + "頭"].filter(Boolean).join(" ／ ");
      const horses = document.createElement("ul");
      for (const horse of board.horses) {
        const item = document.createElement("li");
        item.textContent = `${horse.num}番 ${horse.name}　${horse.odds}倍 ／ ${signedDecimal(horse.adjustDelta)} pp`
          + (horse.reason ? ` ／ ${horse.reason}` : "");
        horses.append(item);
      }
      boardPreview.append(summary, horses);
      if (board.combo) {
        const comboSummary = document.createElement("p");
        const quotes = board.combo.tickets.filter(ticket => ticket.odds !== null).length;
        const selected = board.combo.tickets.filter(ticket => ticket.selected).length;
        comboSummary.textContent = `連系補正 ${board.combo.discounted ? "ON" : "OFF"} ／ 軸馬 ${board.combo.axis ?? "指定なし"} ／ 実オッズ ${quotes}点 ／ 検討 ${selected}点`;
        boardPreview.append(comboSummary);
      }
      boardRawPreview.textContent = JSON.stringify(board, null, 2);
      const result = await share.boardURL(board, window.location.href);
      if (request !== boardShareRequest || !boardDialog.open) return;
      boardForShare = board;
      saveBoardButton.disabled = false;
      if (!result.url) {
        boardMessage.textContent = result.reason === "file"
          ? "HTMLを直接開いています。盤面JSONを保存するか、ローカルHTTPで開いてください。"
          : boardComboScope.hidden || boardOnlySelectedCombos.checked
            ? "URLの長さ上限を超えました。盤面JSONを保存できます。"
            : "URLの長さ上限を超えました。検討中の買い目だけに絞るか、盤面JSONを保存してください。";
        return;
      }
      boardUrlInput.value = result.url;
      boardUrlField.hidden = false;
      copyBoardButton.disabled = false;
      const host = new URL(result.url).hostname;
      boardMessage.textContent = ["localhost", "127.0.0.1", "[::1]"].includes(host)
        ? "ローカル確認用のURLです。別端末へ渡す場合は盤面JSONを使えます。" : "";
    } catch (error) {
      if (request === boardShareRequest) boardMessage.textContent = error.message;
    }
  }

  document.getElementById("btnShareBoard").addEventListener("click", () => {
    boardDialog.showModal();
    previewBoardShare();
  });
  boardEvidence.addEventListener("change", previewBoardShare);
  boardOnlySelectedCombos.addEventListener("change", previewBoardShare);
  copyBoardButton.addEventListener("click", async () => {
    if (await copyText(boardUrlInput.value, "盤面URLをコピーしました。")) {
      boardMessage.textContent = "盤面URLをコピーしました。";
    } else {
      boardMessage.textContent = "URLを選択しました。ご利用の端末のコピー操作で取得できます。";
      boardUrlInput.focus();
      boardUrlInput.select();
    }
  });
  saveBoardButton.addEventListener("click", () => {
    if (!boardForShare) return;
    const json = new Blob([JSON.stringify(boardForShare)], { type: "application/json;charset=utf-8" });
    const download = document.createElement("a");
    download.href = URL.createObjectURL(json);
    download.download = "TRICK-LOGIC_盤面.json";
    boardDialog.append(download);
    download.click();
    download.remove();
    setTimeout(() => URL.revokeObjectURL(download.href), 500);
  });

  function escapeHtml(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function shortenName(name) {
    const s = String(name || "");
    return s.length > 6 ? s.slice(0, 6) : s;
  }

  function enableLegacyDialogKeyboard() {
    const triggers = new WeakMap();
    let pageFocus = null;
    const focusable = dialog => [...dialog.querySelectorAll("button, input, textarea, select, a[href], [tabindex='0']")]
      .filter(element => !element.disabled && element.getClientRects().length);
    const observer = new MutationObserver(records => {
      records.forEach(({ target }) => {
        if (target.classList.contains("open")) {
          triggers.set(target, pageFocus);
          if (!target.contains(document.activeElement)) focusable(target)[0]?.focus();
        } else {
          const trigger = triggers.get(target);
          if (trigger?.getClientRects().length && (target.contains(document.activeElement) || document.activeElement === document.body)) {
            trigger.focus({ preventScroll: true });
          }
        }
      });
    });
    document.addEventListener("focusin", event => {
      if (!event.target.closest(".modal-backdrop, dialog")) pageFocus = event.target;
    });
    document.querySelectorAll(".modal-backdrop").forEach(dialog => observer.observe(dialog, { attributes: true, attributeFilter: ["class"] }));
    document.addEventListener("keydown", event => {
      const dialog = [...document.querySelectorAll(".modal-backdrop.open")].at(-1);
      if (!dialog || document.querySelector("dialog[open]")) return;
      if (event.key === "Escape") {
        event.preventDefault();
        dialog.classList.remove("open");
      } else if (event.key === "Tab") {
        const items = focusable(dialog);
        const outside = !dialog.contains(document.activeElement);
        if (outside || document.activeElement === (event.shiftKey ? items[0] : items.at(-1))) {
          event.preventDefault();
          (event.shiftKey ? items.at(-1) : items[0])?.focus();
        }
      }
    });
  }

  function captureAuditSnapshot() {
    const allocation = computeWinAllocation(state.horses, state.floorLockEnabled);
    const preset = customSlots.find(slot => slot.id === state.preset) || PRESETS[state.preset];
    const c = state.raceConditions;
    const auditReady = !ComboEngine.prepareAllocation(allocation).error;
    return {
      predictionDataVersion: ResultAudit.VERSION, savedAt: new Date().toISOString(),
      race: {
        name: state.raceTitle.trim() || "レース名未入力", date: c.date || null, venue: c.venue || "",
        raceNumber: c.raceNumber || null, surface: c.surface || null, distance: c.distance || null,
        going: c.going || null, fieldSize: c.fieldSize || (state.horses.length || null)
      },
      forecast: {
        raceCharacter: state.raceCharacter, paceScenario: state.paceScenario,
        riskTriggers: [...state.riskTriggers], riskMemo: state.riskMemo, strategyPreset: state.preset,
        strategyName: preset.name, bias: state.bias, betType: state.betType, budget: state.budget,
        minEv: state.minEv, minHit: state.minHit, floorLockEnabled: state.floorLockEnabled
      },
      allocationBalanced: auditReady,
      horses: allocation.rows.map((row, i) => {
        const horse = state.horses[i];
        return {
          num: horse.num, name: horse.name, odds: row.odds, initialOdds: row.initialOdds,
          initialOddsTime: horse.initialOddsTime || "", marketBase: row.odds === null ? null : row.base,
          adjustDelta: row.validDelta ? horse.adjustDelta : null, effectiveWin: row.effective, winEv: row.ev,
          reason: horse.reason || "", reboundOk: row.reboundPct === null ? null : row.reboundOk,
          strengthFlag: horse.strengthFlag === true, floorLock: row.floor > 0, floorLimit: row.floor,
          evTarget: auditReady && ResultAudit.isEvTarget(row.ev)
        };
      }),
      estimatedBets: lastAllocatedBets.map(bet => ({
        type: state.betType, label: bet.label, prob: bet.prob, odds: bet.oddsEst, ev: bet.ev, suggestedStake: bet.stake
      }))
    };
  }

  async function startApp() {
    const brandIcon = document.getElementById("brandIcon");
    const showBrandFallback = () => { brandIcon.hidden = true; };
    brandIcon.addEventListener("error", showBrandFallback);
    if (brandIcon.complete && !brandIcon.naturalWidth) showBrandFallback();
    setupRaceChoices();
    comboAnalysis = installComboAnalysis({
      escape: escapeHtml, icon: iconSvg, getBiasFactor: indices => getBiasFactor(state.horses, indices),
      onModelChange: () => renderBets(),
      onBoardChange: markBoardUpdated,
      normalizeWins: normalizeFromCombo,
      onRateInput: (num, field, input) => {
        const horse = state.horses.find(candidate => candidate.num === num);
        if (!horse) return;
        setFinishRate(horse, field, input);
        markBoardUpdated();
        refreshWinAllocation();
      },
      copyAllocation: text => copyText(state.raceTitle + "\n" + text, "連系EVの買い目と配分結果をコピーしました。")
    });
    await loadInitialShare();
    installResultAudit({
      captureSnapshot: captureAuditSnapshot, getSessionId: () => auditSessionId,
      openTab: openAppTab, notify: showToast, escape: escapeHtml, icon: iconSvg,
      characters: RACE_CHARACTERS, scenarios: PACE_SCENARIOS, riskTriggers: RISK_TRIGGERS, betLabels: BET_TYPE_LABELS
    });
    enableLegacyDialogKeyboard();
    window.installRaceSnapshots(() => ({ state, allocation: computeWinAllocation(state.horses, state.floorLockEnabled), combo: comboAnalysis.snapshot() }));
    renderAll();
    document.documentElement.dataset.appReady = "true";
    refreshLatestRaces(true);
  }

  const releaseDialog = document.getElementById("releaseDialog");
  const manualStatus = document.getElementById("manualStatus");
  const manualBody = document.getElementById("manualMarkdown");
  let manualRequest;

  function freshUrl(address) {
    const url = new URL(address, document.baseURI);
    url.searchParams.set("t", Date.now());
    return url;
  }

  async function fetchText(address, signal) {
    const response = await fetch(freshUrl(address), { cache: "no-store", signal });
    if (!response.ok) throw new Error("HTTP " + response.status);
    const source = await response.text();
    if (!source.trim() || source.length > 128 * 1024 || /^\s*<(?:!doctype|html)\b/i.test(source)) {
      throw new Error("ファイル形式を確認してください。");
    }
    return source;
  }

  function renderManual(source) {
    const fragment = document.createDocumentFragment();
    let group = null;
    for (const raw of source.split(/\r?\n/)) {
      const line = raw.trim();
      if (!line) {
        group = null;
        continue;
      }
      const heading = line.match(/^(#{1,6})\s+(.+)/);
      const bullet = line.match(/^([-*]|\d+\.)\s+(.+)/);
      const tag = heading ? "h" + Math.min(6, heading[1].length + 2) : bullet ? "li" : "p";
      const element = document.createElement(tag);
      // Use text nodes so remotely authored HTML or script is displayed as text.
      const parts = (heading?.[2] ?? bullet?.[2] ?? line).split(/(\*\*[^*]+\*\*|`[^`]+`)/);
      for (const part of parts) {
        const style = part.startsWith("**") ? "strong" : part.startsWith("`") ? "code" : null;
        if (!style) element.append(part);
        else {
          const inline = document.createElement(style);
          inline.textContent = style === "strong" ? part.slice(2, -2) : part.slice(1, -1);
          element.append(inline);
        }
      }
      if (bullet) {
        const listType = bullet[1].endsWith(".") ? "ol" : "ul";
        if (group?.localName !== listType) {
          group = document.createElement(listType);
          fragment.append(group);
        }
        group.append(element);
      } else {
        group = null;
        fragment.append(element);
      }
    }
    manualBody.replaceChildren(fragment);
  }

  async function loadManual() {
    manualRequest?.abort();
    const request = new AbortController();
    manualRequest = request;
    manualBody.hidden = true;
    manualStatus.hidden = false;
    manualStatus.textContent = "マニュアルを読み込んでいます。";
    const configured = !GITHUB_MANUAL_URL.includes("<") && GITHUB_MANUAL_URL.startsWith("https://raw.githubusercontent.com/");
    const sources = [...(configured ? [GITHUB_MANUAL_URL] : []), "../_docs/MANUAL.md", "./MANUAL.md"];
    for (const source of sources) {
      try {
        const signal = AbortSignal.any([request.signal, AbortSignal.timeout(5000)]);
        const markdown = await fetchText(source, signal);
        if (request.signal.aborted) return;
        renderManual(markdown);
        manualBody.hidden = false;
        manualStatus.hidden = true;
        return;
      } catch {
        if (request.signal.aborted) return;
      }
    }
    manualStatus.hidden = true;
  }

  releaseDialog.addEventListener("close", () => manualRequest?.abort());

  const AI_DATA_PROMPT = [
    "以下の出馬表データから、期待値計算ツール用の「9列タブ区切りデータ（TSV・ヘッダー行なし）」を出力してください。",
    "【出力列の順番（必ずタブ区切り・9列固定）】",
    "1.馬番（半角数字のみ） / 2.馬名 / 3.単勝オッズ（半角数字） / 4.素点勝率（80÷オッズ、小数2位） / 5.市場基準勝率（合計100%正規化、小数2位） / 6.増減調整（初期値 0） / 7.勝率配分案（5と同じ値） / 8.単勝EV（7÷5、小数2位） / 9.第1層根拠（脚質やコース適性を15文字以内で簡潔に）",
    "※コードブロック（```）内にTSVのみ出力してください。"
  ].join("\n");
  const SAMPLE_TSV = [
    [1, "サンプル馬A", "2.0", "40.00", "57.14", 0, "57.14", "1.14", "サンプル根拠"],
    [2, "サンプル馬B", "4.0", "20.00", "28.57", 0, "28.57", "1.14", "サンプル根拠"],
    [3, "サンプル馬C", "8.0", "10.00", "14.29", 0, "14.29", "1.14", "サンプル根拠"]
  ].map(columns => columns.join("\t")).join("\r\n") + "\r\n";
  const copyPromptMessage = "AI用プロンプトをコピーしました！ChatGPT/Geminiに貼り付けて出馬表を渡してください";
  const guideTemplate = document.getElementById("dataGuideTemplate");
  document.querySelectorAll("[data-data-guide]").forEach(guide => {
    guide.append(guideTemplate.content.cloneNode(true));
    const status = guide.querySelector(".data-guide-status");
    guide.querySelector("[data-copy-ai]").addEventListener("click", async () => {
      const copied = await copyText(AI_DATA_PROMPT, copyPromptMessage);
      status.hidden = false;
      status.textContent = copied ? copyPromptMessage : "下のプロンプトを選択してコピーしてください。";
      const fallback = guide.querySelector("[data-ai-fallback]");
      fallback.hidden = copied;
      if (!copied) {
        fallback.value = AI_DATA_PROMPT;
        fallback.focus();
        fallback.select();
      }
    });
    guide.querySelector("[data-download-tsv]").addEventListener("click", () => {
      const url = URL.createObjectURL(new Blob(["\uFEFF", SAMPLE_TSV], { type: "text/tab-separated-values;charset=utf-8" }));
      const link = document.createElement("a");
      link.href = url;
      link.download = "tricklogic_template.tsv";
      guide.append(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    });
    guide.querySelector("[data-insert-tsv]").addEventListener("click", () => {
      if (releaseDialog.open) {
        releaseDialog.close();
        document.getElementById("btnOpenAiPaste").click();
      }
      document.getElementById("pasteFormat").value = "allocation";
      document.getElementById("pasteMode").value = "replace";
      document.getElementById("pasteInput").value = SAMPLE_TSV;
      clearInputError(pasteInput);
      parsePasteText();
      document.getElementById("pasteInput").focus();
    });
  });

  const latestButton = document.getElementById("btnLoadLatestRace");
  const latestRaceStatus = document.getElementById("latestRaceStatus");
  const liveFeedNotice = document.getElementById("liveFeedNotice");
  const liveRaceChoices = document.getElementById("liveRaceChoices");
  const liveRaceSelect = document.getElementById("liveRaceSelect");
  const applyLiveButton = document.getElementById("btnApplyLiveRace");
  let liveRaces = [];
  let activeLiveRaceId;
  let autoApplyBoard;

  async function fetchLatestRaces() {
    let legacy;
    let problem;
    for (const path of LATEST_RACE_PATHS) {
      try {
        const source = await fetchText(path, AbortSignal.timeout(7000));
        const data = JSON.parse(source.replace(/^\uFEFF/, ""));
        if (!Array.isArray(data?.races) && !Array.isArray(data?.horses)) throw new Error("配信JSONの形式を確認してください。");
        const feed = window.EVParser.readRaceFeed(data, RACE_CHARACTERS, LATEST_RACE_TYPE_ALIASES);
        // The app's local latest.json can still contain the legacy distribution.
        if (feed.isGas) return feed.races;
        if (feed.races[0]?.error) throw new Error(feed.races[0].error);
        legacy ??= feed.races;
      } catch (error) {
        if (!problem || problem.message === "HTTP 404") problem = error;
      }
    }
    if (legacy) return legacy;
    throw problem;
  }

  function setLiveNotice(message) {
    liveFeedNotice.textContent = message;
    liveFeedNotice.hidden = !message;
  }

  function describeLiveSelection() {
    const entry = liveRaces[liveRaceSelect.value];
    applyLiveButton.disabled = latestButton.disabled || !entry?.latest;
    const message = !entry || entry.waiting ? "配信データ待機中（出走馬0頭）"
      : entry.error ? "配信レースを読み込めません。 " + entry.error : "";
    setLiveNotice(message);
    latestRaceStatus.textContent = message || `${entry.latest.horses.length}頭を取得しました。`;
    return entry;
  }

  function applyLiveRace(entry, automatic = false) {
    const { latest, conditions, id } = entry;
    resetRaceContext(latest.title);
    state.live = true;
    state.horses = cloneState(latest.horses);
    const changed = applyImportedRaceConditions(conditions, latest.title, latest.horses.length, latest.raceCharacter);
    state.updatedAt = latest.updatedAt;
    state.floorLockEnabled = false;
    state.timestamps = [];
    state.selectedRadarNum = state.selectedDriftNum = latest.horses[0].num;
    renderImportedRace(changed);
    activeLiveRaceId = id;
    autoApplyBoard = auditSessionId + JSON.stringify(state);
    if (!automatic && importModal.classList.contains("open")) {
      importModal.classList.remove("open");
      openAppTab("horses", true);
    }
    if (!automatic) showToast("「" + latest.title + "」を読み込みました。");
  }

  async function refreshLatestRaces(automatic = false) {
    if (latestButton.disabled) return;
    if (automatic && !new URL(location.href).searchParams.has("state") && !location.hash.startsWith("#tl=")) {
      autoApplyBoard = auditSessionId + JSON.stringify(state);
    }
    latestButton.disabled = true;
    applyLiveButton.disabled = true;
    liveRaceSelect.disabled = true;
    latestRaceStatus.textContent = "最新レースを読み込んでいます…";
    try {
      const selectedId = liveRaces[liveRaceSelect.value]?.id ?? activeLiveRaceId;
      liveRaces = await fetchLatestRaces();
      liveRaceChoices.hidden = !liveRaces.length;
      liveRaceSelect.replaceChildren(...liveRaces.map((race, index) =>
        new Option(race.label + (race.waiting ? "（出走馬0頭）" : ""), String(index))));
      liveRaceSelect.selectedIndex = liveRaces.length ? Math.max(0, liveRaces.findIndex(race => race.id === selectedId)) : -1;
      const entry = describeLiveSelection();
      if (entry?.latest && autoApplyBoard === auditSessionId + JSON.stringify(state)) applyLiveRace(entry, automatic);
    } catch (error) {
      const message = error.message === "HTTP 404"
        ? "最新レースはまだ配信されていません。表の貼り付けや手入力で読み込めます。"
        : "最新レースを読み込めません。 " + error.message;
      latestRaceStatus.textContent = message;
      setLiveNotice(message);
    } finally {
      latestButton.disabled = false;
      liveRaceSelect.disabled = false;
      applyLiveButton.disabled = !liveRaces[liveRaceSelect.value]?.latest;
    }
  }

  latestButton.addEventListener("click", () => refreshLatestRaces());
  liveRaceSelect.addEventListener("change", describeLiveSelection);
  applyLiveButton.addEventListener("click", () => {
    const entry = liveRaces[liveRaceSelect.value];
    if (entry?.latest) applyLiveRace(entry);
  });
  document.addEventListener("click", event => {
    const button = event.target.closest("[data-release]");
    if (!button) return;
    closeMarketHelp();
    releaseDialog.showModal();
    const section = document.getElementById("release-" + button.dataset.release);
    if (section) {
      section.focus();
      section.scrollIntoView({ block: "nearest" });
    } else {
      releaseDialog.scrollTop = 0;
      loadManual();
    }
  });

  startApp();
})();
