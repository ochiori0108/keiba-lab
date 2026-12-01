(function () {
  "use strict";

  window.installComboAnalysis = function installComboAnalysis({
    escape, icon, getBiasFactor, onModelChange, onBoardChange, normalizeWins, onRateInput, copyAllocation
  }) {
    const engine = window.EVCalculator;
    const audit = window.ResultAudit;
    const parser = window.EVParser;
    const get = id => document.getElementById(id);
    const container = get("comboAnalysisPanel");
    const panels = { rank: "comboRankPanel", compare: "comboComparePanel", batch: "comboBatchPanel" };
    const pasteControls = {
      axis: { text: "comboAxisOddsText", type: "comboAxisPasteType", preview: "comboAxisOddsPreview", apply: "btnComboAxisOddsApply" },
      batch: { text: "comboBatchText", type: "comboBatchType", preview: "comboBatchPreview", apply: "btnComboBatchApply" }
    };
    const tickets = new Map();
    const batch = new Set();
    const probabilitiesByTicket = new Map();
    const yen = new Intl.NumberFormat("ja-JP", { maximumFractionDigits: 2 });
    let activeView = "rank";
    const pageSize = 50;
    let rankPage = 0;
    let axis = null;
    let secondAxis = null;
    let names = new Map();
    let roster = [];
    let allocation = null;
    let normalization = null;
    let rateHorse = null;
    let rateBaseline = null;
    let prepared = null;
    let model = null;
    let typeProblems = {};
    let biasActive = false;
    let autoPlan = null;

    function problem() {
      if (prepared?.rateProblem) return prepared.rateProblem;
      if (roster.length > engine.MAX_ANALYSIS_HORSES) return "連系EVの一括分析は18頭までです。";
      return prepared?.error || (!model ? "レースを読み込んでください。" : "");
    }

    function rateIssueIndex() {
      const projected = normalization?.rateErrors?.findIndex(Boolean) ?? -1;
      return projected >= 0 ? projected : allocation?.rateErrors.findIndex(Boolean) ?? -1;
    }

    function renderWinPanel(globalProblem) {
      const panel = get("comboWinPanel");
      const hasHorses = roster.length > 0;
      const complete = hasHorses && allocation.rows.every(row => row.effective !== null);
      const gap = complete ? 100 - allocation.total : 0;
      const gapText = Math.abs(gap) <= engine.EPS ? "" : gap > 0
        ? `あと${gap.toFixed(2)}ポイント` : `${Math.abs(gap).toFixed(2)}ポイント超過`;
      const canNormalize = Boolean(normalization && !normalization.error);
      const issueIndex = rateIssueIndex();
      const issueHorse = [...names.values()].find(entry => entry.index === issueIndex)?.horse;
      const projectedRateError = issueIndex >= 0 && normalization?.rateErrors?.[issueIndex];
      const messages = [];
      if (prepared?.normalized && !globalProblem) messages.push("許容差内のため、連系EVは計算時に補正済みです。");
      if (Math.abs(gap) > engine.TOTAL_TOLERANCE + engine.EPS
        && Math.abs(100 - Number(allocation.total.toFixed(2))) <= engine.TOTAL_TOLERANCE + engine.EPS) {
        messages.push("丸め前の合計が許容差（±0.05ポイント）の範囲外です。");
      }
      if (projectedRateError) {
        messages.push(`${issueHorse.num}番 ${issueHorse.name}の連対・複勝率を先に確認してください。補正後の勝率は${normalization.wins[issueIndex].toFixed(2)}%です。`);
      } else if (normalization?.error) {
        messages.push(normalization.error);
      } else if (globalProblem) {
        messages.push(canNormalize && Math.abs(gap) > engine.TOTAL_TOLERANCE + engine.EPS
          ? "勝率を100.00%に揃えると、ここで連系EVを計算できます。" : globalProblem);
      }

      const fixRates = hasHorses && roster.length <= engine.MAX_ANALYSIS_HORSES && Boolean(issueHorse)
        && !canNormalize && (projectedRateError || (!normalization?.error && Boolean(prepared?.rateProblem)));
      const fixWins = !fixRates && hasHorses && Boolean(normalization?.error || allocation.problem);
      panel.hidden = !hasHorses && !globalProblem;
      panel.dataset.tone = globalProblem || normalization?.error ? "review" : "ready";
      get("comboWinSummary").hidden = !hasHorses;
      get("comboWinTotal").textContent = complete ? allocation.total.toFixed(2) + "%" : "—";
      get("comboWinGap").textContent = gapText;
      get("btnComboNormalize").hidden = !canNormalize;
      const message = get("comboModelProblem");
      message.textContent = messages.join(" ");
      message.hidden = !messages.length;
      get("comboFixActions").hidden = !fixRates && !fixWins;
      get("btnComboFixRates").hidden = !fixRates;
      get("btnComboFixWins").hidden = !fixWins;

      const preview = get("comboWinPreview");
      preview.hidden = !normalization?.wins;
      if (preview.hidden) preview.open = false;
      get("comboWinChanges").innerHTML = preview.hidden ? "" : roster.map(num => {
        const { horse, index } = names.get(num);
        const row = allocation.rows[index];
        return `<li><span>${num}番 ${escape(horse.name)}${row.floor ? ' <small>ロック</small>' : ""}</span>
          <strong>${row.effective.toFixed(2)}% → ${normalization.wins[index].toFixed(2)}%</strong></li>`;
      }).join("");
    }

    function indexTuple(ticket) {
      return ticket.numbers.map(num => names.get(num)?.index ?? -1);
    }

    function probability(ticket) {
      if (typeProblems[ticket.type]) return null;
      if (!probabilitiesByTicket.has(ticket.key)) {
        const indices = indexTuple(ticket);
        const value = !model || indices.includes(-1) ? null : model.hitProbability(ticket.type, indices);
        probabilitiesByTicket.set(ticket.key, value);
      }
      return probabilitiesByTicket.get(ticket.key);
    }

    function findTicket(type, numbers) {
      const key = engine.ticketKey(type, numbers);
      if (!tickets.has(key)) tickets.set(key, { key, type, numbers, odds: null, oddsMax: null, stake: null });
      return tickets.get(key);
    }

    function hasRomance(numbers) {
      return numbers.some(num => names.get(num)?.horse.tags.includes("romance"));
    }

    function label(ticket) {
      return ticket.numbers.map(num => `${num} ${names.get(num)?.horse.name ?? ""}`).join(ticket.type === "exacta" ? " → " : " ／ ");
    }

    function oddsText(ticket) {
      if (ticket.odds === null) return "";
      return ticket.oddsMax === null ? String(ticket.odds) : `${ticket.odds}〜${ticket.oddsMax}`;
    }

    function displayPct(value) {
      return value === null ? "—" : (value * 100).toFixed(2) + "%";
    }

    function displayDiff(value) {
      return value === null ? "" : `必要比 ${value > 0 ? "+" : ""}${value.toFixed(2)}%`;
    }

    function quoteBasis(ticket) {
      return ticket.oddsMax === null ? "" : `下限${ticket.odds}倍で判定`;
    }

    function ticketStatus(ticket, p, result) {
      if (ticket.invalidOdds) return "オッズ入力エラー";
      if (ticket.odds === null) return "実オッズ未入力";
      if (p === null) return "計算待ち";
      if (p === 0) return "的中確率0%";
      if (result.meetsTarget) return "GO";
      return result.rawEv < 1 ? "EV 1.00未満" : "EV 1.20未達";
    }

    function modelLabel() {
      const { second, third } = engine.HARVILLE_EXPONENTS;
      return get("comboDiscounted").checked
        ? `割引ハービル法（2着指数 ${second} ／ 3着指数 ${third}）` : "基礎ハービル法";
    }

    function refreshModel() {
      probabilitiesByTicket.clear();
      model = prepared?.probabilities && roster.length <= engine.MAX_ANALYSIS_HORSES
        ? engine.makeModel(prepared.probabilities, { discounted: get("comboDiscounted").checked, adjustments: prepared.adjustments }) : null;
      const baseProblem = problem() || prepared?.rateProblem || "";
      typeProblems = Object.fromEntries(Object.keys(engine.TYPES).map(type => [
        type, baseProblem || engine.typeProblem(prepared.probabilities, type)
      ]));
      get("comboModelNote").textContent = modelLabel() + "。実オッズでのEVは的中確率から試算します。"
        + (biasActive ? " バイアス補正後の確率を参考表示します。" : "");
    }

    function metric(key, labelText) {
      return `<div class="combo-metric"><span>${labelText}</span><strong data-combo-value="${key}"></strong></div>`;
    }

    function oddsInput(ticket, compact = false) {
      const input = `<input inputmode="decimal" data-combo-input="odds" aria-label="${escape(engine.TYPES[ticket.type] + " " + label(ticket))}の実オッズ" placeholder="倍">`;
      if (compact) return `<label class="combo-field combo-compare-odds"><span>実オッズ</span>${input}
        <small data-combo-value="quoteBasis"></small></label>`;
      return `<label class="combo-field combo-odds-field">
        <span>実オッズ</span>
        <span class="combo-odds-box">${input}<span class="combo-odds-unit" aria-hidden="true">倍</span></span>
        <small data-combo-value="quoteBasis"></small>
      </label>`;
    }

    function renderRow(ticket, mode) {
      const isBatch = mode === "batch";
      const title = label(ticket);
      return `<article class="combo-row ${isBatch ? "combo-batch-row" : ""}" data-combo-key="${ticket.key}">
        <div class="combo-label"><div class="combo-ticket-title"><span class="audit-caption">${engine.TYPES[ticket.type]}</span>
          <strong>${escape(title)}</strong>${hasRomance(ticket.numbers) ? '<span class="romance-indicator">✨ ロマン枠を含む</span>' : ""}
          </div>
          ${isBatch ? '<button type="button" class="btn-secondary combo-row-action" data-remove-combo>行を外す</button>' :
      '<button type="button" class="btn-secondary combo-row-action" data-add-combo>検討に追加</button>'}</div>
        <div class="combo-metric"><span>独自的中確率</span><strong data-combo-value="prob"></strong><small data-combo-value="bias"></small></div>
        ${isBatch ? "" : metric("fair", "フェアオッズ")}
        <div class="combo-metric"><span>EV 1.20に必要</span><strong class="combo-target" data-combo-value="target"></strong></div>
        ${oddsInput(ticket)}
        <div class="combo-metric"><span>実オッズEV（試算）</span><strong data-combo-value="ev"></strong><small data-combo-value="evStatus"></small><small data-combo-value="diff"></small></div>
        ${isBatch ? `<label class="combo-field">購入額（円）
          <input inputmode="numeric" data-combo-input="stake" aria-label="${escape(title)}の購入額"></label>
          ${metric("payout", "的中時払戻")}` : ""}
      </article>`;
    }

    function showRow(element, ticket, active = null) {
      const p = probability(ticket);
      const result = engine.priceLines(p, ticket.odds);
      const target = engine.requiredDisplay(result.requiredOdds);
      const needBias = biasActive && p !== null && element.querySelector("[data-combo-value='bias']");
      const high = result.meetsTarget;
      const below = result.rawEv !== null && result.rawEv < 1;
      const paid = ticket.odds === null || ticket.stake === null ? null : ticket.odds * ticket.stake;
      const compare = element.classList.contains("combo-compare-cell");
      const before = compare && p !== null && rateBaseline && !rateBaseline.typeProblems[ticket.type]
        ? rateBaseline.model.hitProbability(ticket.type, indexTuple(ticket)) : null;
      const probBefore = displayPct(before);
      const previousPrice = before === null ? null : engine.priceLines(before, ticket.odds);
      const targetBefore = engine.requiredDisplay(previousPrice?.requiredOdds);
      const values = {
        prob: displayPct(p),
        probBefore: before !== null && probBefore !== displayPct(p) ? probBefore + " →" : "",
        fair: p === 0 ? "計算不能" : result.fairOdds === null ? "—" : result.fairOdds.toFixed(1) + "倍",
        target: p === 0 ? "計算不能" : target === null ? "—" : target + (compare ? "倍" : "倍以上"),
        targetBefore: targetBefore !== null && targetBefore !== target ? targetBefore + "倍 →" : "",
        ev: result.ev === null ? "—" : result.ev.toFixed(2),
        evBefore: previousPrice?.ev != null && previousPrice.ev !== result.ev ? previousPrice.ev.toFixed(2) + " →" : "",
        evStatus: ticketStatus(ticket, p, result),
        quoteBasis: quoteBasis(ticket),
        diff: displayDiff(result.diffRatio),
        bias: needBias ? "補正後推定 " + displayPct(engine.biasAdjusted(p, getBiasFactor(indexTuple(ticket)))) : "",
        payout: Number.isFinite(paid) ? yen.format(paid) + "円" : "未判定"
      };
      element.querySelectorAll("[data-combo-value]").forEach(node => {
        node.textContent = values[node.dataset.comboValue];
        if (node.dataset.comboValue === "ev") node.classList.toggle("combo-ev-positive", high && !compare);
        if (node.dataset.comboValue === "evStatus") node.classList.toggle("combo-go", high);
      });
      element.querySelectorAll("[data-combo-input]").forEach(input => {
        const kind = input.dataset.comboInput;
        const invalid = kind === "odds" ? ticket.invalidOdds : ticket.invalidStake;
        if (input !== active) input.value = invalid || (kind === "odds" ? oddsText(ticket) : ticket.stake ?? "");
        input.setAttribute("aria-invalid", String(Boolean(invalid)));
      });
      if (compare) {
        element.classList.toggle("combo-muted", below && get("comboMuteBelow").checked);
      }
      const add = element.querySelector("[data-add-combo]");
      if (add) {
        add.disabled = batch.has(ticket.key);
        add.textContent = add.disabled ? "追加済み" : "検討に追加";
      }
    }

    function fillRows(list) {
      list.querySelectorAll("[data-combo-key]").forEach(node => showRow(node, tickets.get(node.dataset.comboKey)));
    }

    function renderRank(type) {
      const valid = !typeProblems[type];
      const length = engine.ticketSizes[type];
      const combinations = !valid ? [] : axis === null ? engine.combinations(roster, length)
        : engine.combinations(roster.filter(num => num !== axis), length - 1)
          .map(other => [...other, axis].sort((a, b) => a - b));
      const orders = type === "exacta" ? combinations.flatMap(pair => [pair, [...pair].reverse()]) : combinations;
      const ranking = orders.map(numbers => {
        const key = engine.ticketKey(type, numbers);
        return { key, numbers, probability: probability({ type, key, numbers }) };
      }).sort((a, b) => b.probability - a.probability);
      const goOnly = get("comboGoOnly").checked;
      const matches = goOnly ? ranking.filter(row =>
        engine.priceLines(row.probability, tickets.get(row.key)?.odds).meetsTarget) : ranking;
      const lastPage = Math.max(0, Math.ceil(matches.length / pageSize) - 1);
      rankPage = Math.min(rankPage, lastPage);
      const start = rankPage * pageSize;
      const page = matches.slice(start, start + pageSize);
      const list = get("comboRankList");
      list.innerHTML = page.map(row => renderRow(findTicket(type, row.numbers), "rank")).join("");
      fillRows(list);
      get("comboRankPages").hidden = lastPage === 0;
      get("comboPrevPage").disabled = rankPage === 0;
      get("comboNextPage").disabled = rankPage === lastPage;
      get("comboRankCount").textContent = valid
        ? `${ranking.length}点中 ${page.length}点を独自的中確率順に表示。`
          + (matches.length ? ` ${start + 1}〜${start + page.length}件目／該当${matches.length}点。` : " GOに該当する実オッズはありません。")
        : "";
    }

    function comparisonCell(type, numbers) {
      const typeName = engine.TYPES[type];
      const heading = `<span class="combo-cell-type" aria-hidden="true">${typeName}</span>`;
      if (!numbers) return `<td class="combo-compare-empty" role="cell">${heading}—</td>`;
      const ticket = findTicket(type, [...numbers].sort((a, b) => a - b));
      return `<td class="combo-compare-cell" role="cell" data-combo-key="${ticket.key}">
        <div class="combo-cell-stack">
          ${heading}
          <small class="combo-selection">${ticket.numbers.join("–")}${type === "trio" ? ` <span>${secondAxis === null ? "自動" : "指定"}</span>` : ""}</small>
          <div class="combo-cell-metric">
            <span>的中確率</span>
            <div class="combo-cell-values"><small data-combo-value="probBefore"></small><strong data-combo-value="prob"></strong></div>
          </div>
          <div class="combo-cell-metric combo-cell-target">
            <span>必要（EV 1.20）</span>
            <div class="combo-cell-values"><small data-combo-value="targetBefore"></small><strong data-combo-value="target"></strong></div>
          </div>
          ${oddsInput(ticket, true)}
          <div class="combo-cell-metric combo-cell-ev">
            <span>実オッズEV</span>
            <div class="combo-cell-values"><small data-combo-value="evBefore"></small><strong data-combo-value="ev"></strong></div>
          </div>
          <small data-combo-value="evStatus"></small>
          <small data-combo-value="diff"></small>
          <button type="button" class="btn-secondary" data-add-combo aria-label="${escape(typeName + " " + label(ticket))}を検討に追加">検討に追加</button>
        </div>
      </td>`;
    }

    function comparisonRow(num, byWinRate) {
      const { horse, index } = names.get(num);
      const value = allocation.rows[index].effective;
      const third = secondAxis ?? byWinRate.find(partner => partner !== num);
      const trio = third !== undefined && third !== num ? [axis, num, third] : null;
      return `<tr role="row"><th scope="row" role="rowheader"><strong>${num}番 ${escape(horse.name)}</strong><small>独自勝率 ${displayPct(value === null ? null : value / 100)}</small>${hasRomance([num]) ? '<span class="romance-indicator">✨ ロマン枠</span>' : ""}</th>
        ${comparisonCell("quinella", [axis, num])}
        ${comparisonCell("wide", [axis, num])}
        ${comparisonCell("trio", trio)}</tr>`;
    }

    function captureRateBaseline() {
      rateBaseline = get("comboRateDetails").open && model && !problem() ? { model, typeProblems } : null;
    }

    function renderRateEditor() {
      const details = get("comboRateDetails");
      details.hidden = !roster.length || roster.length > engine.MAX_ANALYSIS_HORSES;
      if (details.hidden) return;
      const select = get("comboRateHorse");
      select.innerHTML = roster.map(num => `<option value="${num}">${num}番 ${escape(names.get(num).horse.name)}</option>`).join("");
      select.value = rateHorse ?? axis ?? roster[0];
      const { horse, index } = names.get(Number(select.value));
      const currentWin = allocation.rows[index].effective;
      const modelWin = prepared?.probabilities ? prepared.probabilities[index] * 100 : currentWin;
      const automatic = modelWin === null ? {} : engine.automaticFinishRates(modelWin);
      const projectedError = normalization?.rateErrors?.[index];
      const invalid = allocation.rateErrors[index] || projectedError;
      for (const [field, suffix] of [["place2Rate", "2"], ["place3Rate", "3"]]) {
        const input = get("comboPlace" + suffix + "Rate");
        if (input !== document.activeElement) input.value = Number.isFinite(horse[field]) ? horse[field] : "";
        input.setAttribute("aria-invalid", String(Boolean(invalid && horse[field] != null)));
        const estimate = automatic[field];
        get("comboPlace" + suffix + "Source").textContent = horse[field] != null ? "手動入力"
          : Number.isFinite(estimate) ? `自動 ${estimate.toFixed(1)}%` : "自動 —";
      }
      const error = get("comboRateProblem");
      error.textContent = projectedError
        ? `補正後の勝率は${normalization.wins[index].toFixed(2)}%です。勝率 ≤ 連対率 ≤ 複勝率となるよう確認してください。`
        : invalid ? "勝率 ≤ 連対率 ≤ 複勝率 ≤ 100%の範囲で確認してください。" : "";
      error.hidden = !invalid;
      get("comboRateBeforeNote").hidden = !rateBaseline;
    }

    function renderComparison() {
      renderRateEditor();
      previewPaste("axis");
      const note = get("comboCompareNote");
      const list = get("comboCompareList");
      if (axis === null || roster.length > engine.MAX_ANALYSIS_HORSES) {
        note.textContent = axis === null ? "軸馬を1頭選択すると、相手馬ごとに比較できます。" : "";
        list.replaceChildren();
        return;
      }
      const others = roster.filter(num => num !== axis);
      const byWinRate = [...others].sort((a, b) =>
        (allocation.rows[names.get(b).index].effective ?? 0) - (allocation.rows[names.get(a).index].effective ?? 0) || a - b);
      note.textContent = secondAxis === null ? "3連複は軸馬・各行の相手に、残りで独自勝率が最も高い馬を組み合わせます。相手軸を指定して変更できます。" : "";
      list.innerHTML = `<div class="combo-compare-scroll" role="region" aria-label="軸馬からの買い目比較" tabindex="0">
        <table class="combo-compare-table" role="table" aria-label="${axis}番を軸にした連系EV比較">
          <thead role="rowgroup"><tr role="row"><th scope="col" role="columnheader">相手馬</th><th scope="col" role="columnheader">馬連</th><th scope="col" role="columnheader">ワイド</th><th scope="col" role="columnheader">3連複</th></tr></thead>
          <tbody role="rowgroup">${others.map(num => comparisonRow(num, byWinRate)).join("")}</tbody>
        </table></div>`;
      fillRows(list);
    }

    function metricBox(labelText, value) {
      return `<div class="audit-metric"><span>${labelText}</span><strong>${value}</strong></div>`;
    }

    function recoveryText(min, max) {
      if (min === null) return "未判定";
      return Math.abs(min - max) <= engine.EPS ? min.toFixed(2) + "倍" : `${min.toFixed(2)}〜${max.toFixed(2)}倍`;
    }

    function recoveryWarning(simulation) {
      return `<p class="${simulation.trigami ? "ken-status" : "card-desc"}">
        ${simulation.trigami ? icon("warning") + " トリガミあり" : icon("check") + " 的中パターン内にトリガミなし"}　
        ${simulation.trigami}／${simulation.patterns.length}通り。全不的中 ${simulation.losingPatterns}通り。
      </p>`;
    }

    function renderPortfolio(items) {
      const count = items.filter(ticket => ticket.odds !== null).length;
      const high = problem() ? null
        : items.filter(ticket => engine.priceLines(probability(ticket), ticket.odds).meetsTarget).length;
      const wagerProblem = roster.length > engine.MAX_ANALYSIS_HORSES ? "18頭以内でシミュレーションできます。"
        : items.some(ticket => ticket.numbers.some(num => !names.has(num)))
          ? "現在の出走馬にない買い目を外してください。" : "";
      const simulation = wagerProblem ? { error: wagerProblem, inputTotal: 0 } : engine.simulate(items, roster);
      const complete = !simulation.error && simulation.patterns.length > 0;
      const min = complete ? simulation.patterns[0].ratio : null;
      const max = complete ? simulation.patterns.at(-1).ratio : null;
      get("comboPortfolioResults").innerHTML = `
        <div class="audit-metrics">
          ${metricBox(items.some(ticket => ticket.stake === null) ? "入力済み購入額" : "総投資額", yen.format(simulation.inputTotal) + "円")}
          ${metricBox("実オッズ入力済み", `${count}／${items.length}点`)}
          ${metricBox("EV 1.20以上", high === null ? "計算待ち" : `${high}点`)}
          ${metricBox("最低的中時回収倍率", min === null ? "未判定" : min.toFixed(2) + "倍")}
        </div>
        ${simulation.error ? `<p class="audit-message">${escape(simulation.error)}</p>` : ""}
        ${complete ? `${recoveryWarning(simulation)}
        <details class="audit-details"><summary>的中時 ${recoveryText(min, max)}・低い回収倍率の着順例</summary>
          <ul>${simulation.patterns.slice(0, 12).map(result => `<li>${result.order.join(" → ")}　
            払戻 ${yen.format(result.paid)}円 ／ ${result.ratio.toFixed(2)}倍 ${result.trigami ? "・トリガミ" : ""}</li>`).join("")}</ul>
        </details>` : ""}
        <p class="audit-caption">入力した購入額と実オッズで、着順ごとの全的中払戻を合算します。仮想の払戻目安です。</p>`;
    }

    function renderAutomatic(items) {
      const method = get("comboAllocationMethod");
      const budget = Number(get("comboBudget").value);
      const candidates = items.map(ticket => ({ ...ticket, probability: probability(ticket) }));
      const excluded = candidates.flatMap(ticket => {
        const price = engine.priceLines(ticket.probability, ticket.odds);
        if (price.meetsTarget) return [];
        return [`${engine.TYPES[ticket.type]} ${label(ticket)} ／ ${ticketStatus(ticket, ticket.probability, price)}`];
      });
      const exclusions = excluded.length ? `<details class="audit-details combo-exclusions">
        <summary>配分対象外の理由（${excluded.length}点）</summary>
        <ul>${excluded.map(reason => `<li>${escape(reason)}</li>`).join("")}</ul>
      </details>` : "";
      const result = engine.allocateComboPortfolio(candidates, roster, budget, method.value);
      const output = get("comboAutoResults");
      autoPlan = result.error ? null : { ...result, method: method.selectedOptions[0].textContent, model: modelLabel(), excluded };
      get("btnCopyComboAllocation").disabled = !autoPlan;
      if (result.error) {
        output.innerHTML = `<p class="audit-message">${escape(result.error)}</p>${exclusions}`;
        return;
      }
      const { simulation, recoveryRange, unusedYen, eligibleCount, excludedCount } = result;
      const range = recoveryRange ? recoveryText(recoveryRange.min, recoveryRange.max) : "未判定";
      output.innerHTML = `
        <div class="audit-metrics">
          ${metricBox("配分額", yen.format(simulation.inputTotal) + "円")}
          ${metricBox("予算残額", yen.format(unusedYen) + "円")}
          ${metricBox("EV 1.20以上", `${eligibleCount}点`)}
          ${metricBox("合成オッズ（的中時）", range)}
        </div>
        ${recoveryWarning(simulation)}
        <p class="audit-caption">${(excludedCount ? `配分対象外 ${excludedCount}点。 ` : "") +
          (method.value === "equal" ? "100円単位で各買い目の払戻の下限を引き上げます。" : "各点に100円を確保し、残りをEVに比例して配分します。")}</p>
        <ul class="combo-plan-list">${result.tickets.map(ticket => `<li><strong>${engine.TYPES[ticket.type]} ${escape(label(ticket))}</strong>
          <span>実 ${oddsText(ticket)}倍${ticket.oddsMax === null ? "" : `（${quoteBasis(ticket)}）`}
            ／ <b class="combo-ev-positive">EV ${ticket.ev.toFixed(2)}</b></span>
          <span>${yen.format(ticket.stake)}円 → ${yen.format(ticket.stake * ticket.odds)}円</span></li>`).join("")}</ul>
        ${exclusions}`;
    }

    function selectedTickets() {
      return [...batch].map(key => tickets.get(key));
    }

    function renderBatch() {
      const items = selectedTickets();
      const list = get("comboBatchList");
      list.innerHTML = items.map(ticket => renderRow(ticket, "batch")).join("");
      fillRows(list);
      get("btnComboStake100").disabled = !batch.size;
      previewPaste("batch");
      renderPortfolio(items);
      renderAutomatic(items);
    }

    function previewPaste(mode) {
      const controls = pasteControls[mode];
      const raw = get(controls.text).value;
      const axisMissing = mode === "axis" && axis === null;
      const opts = mode === "axis" ? { axis, secondAxis } : undefined;
      const parsed = axisMissing ? { entries: [], errors: [] } : parser.parseBatch(raw, get(controls.type).value, roster, opts);
      const preview = get(controls.preview);
      get(controls.apply).disabled = roster.length > engine.MAX_ANALYSIS_HORSES || !parsed.entries.length || !!parsed.errors.length;
      if (axisMissing || !raw.trim()) {
        preview.textContent = axisMissing ? "先に軸馬を選んでください。" : "入力するとプレビューが表示されます。";
      } else {
        const items = parsed.entries.map(ticket => `${engine.TYPES[ticket.type]} ${ticket.numbers.join("−")} ／ ${ticket.odds === null ? "実オッズ未入力" : oddsText(ticket) + "倍"}`);
        const messages = [...parsed.errors, ...items];
        preview.innerHTML = `<strong>反映予定 ${items.length}点 ／ エラー ${parsed.errors.length}件</strong>
          <ul class="paste-preview-list">${messages.slice(0, 20).map(item => `<li>${escape(item)}</li>`).join("")}</ul>
          ${messages.length > 20 ? '<p class="audit-caption">プレビューは先頭20行を表示しています。</p>' : ""}`;
      }
      return parsed;
    }

    function render() {
      if (container.hidden || !container.closest(".tab-panel").classList.contains("active")) return;
      const globalProblem = problem();
      renderWinPanel(globalProblem);
      const type = get("comboType").value;
      const message = !globalProblem && activeView === "rank" ? typeProblems[type] : "";
      const alert = get("comboTypeProblem");
      alert.textContent = message || "";
      alert.hidden = !message;
      if (activeView === "rank") renderRank(type);
      else if (activeView === "compare") renderComparison();
      else renderBatch();
    }

    function selectView(mode) {
      activeView = mode;
      container.querySelectorAll("[data-combo-view]").forEach(button => button.setAttribute("aria-pressed", String(button.dataset.comboView === mode)));
      Object.entries(panels).forEach(([key, id]) => { get(id).hidden = mode !== key; });
      get("comboAxisControls").hidden = mode === "batch";
    }

    function axisOptions() {
      const runners = roster.map(num => {
        const { horse, index } = names.get(num);
        return `<option value="${num}">${num}番 ${escape(horse.name)}${audit.isEvTarget(allocation.rows[index].ev) ? "　◆ EV 1.20以上" : ""}</option>`;
      });
      get("comboAxis").innerHTML = '<option value="">全通り</option>' + runners.join("");
      get("comboAxis").value = axis ?? "";
      get("comboSecondAxis").innerHTML = '<option value="">自動（独自勝率順）</option>'
        + (axis === null ? "" : runners.filter((_, i) => roster[i] !== axis).join(""));
      get("comboSecondAxis").disabled = axis === null || roster.length < 3 || roster.length > engine.MAX_ANALYSIS_HORSES;
      get("comboSecondAxis").value = secondAxis ?? "";
    }

    function update(nextHorses, nextAllocation, bias, nextNormalization) {
      allocation = nextAllocation;
      normalization = nextNormalization;
      biasActive = bias !== "flat";
      names = new Map(nextHorses.map((horse, index) => [horse.num, { horse, index }]));
      roster = [...names.keys()].sort((a, b) => a - b);
      if (!names.has(axis)) axis = null;
      if (!names.has(rateHorse)) rateHorse = null;
      if (axis === null || secondAxis === axis || !names.has(secondAxis)) secondAxis = null;
      prepared = engine.prepareAllocation(allocation);
      refreshModel();
      if (!rateBaseline) captureRateBaseline();
      axisOptions();
      render();
    }

    function reset(saved) {
      rankPage = 0;
      rateHorse = null;
      rateBaseline = null;
      get("comboRateDetails").open = false;
      get("comboWinPreview").open = false;
      get("comboGoOnly").checked = false;
      tickets.clear();
      batch.clear();
      get("comboBatchText").value = "";
      get("comboAxisOddsText").value = "";
      axis = saved?.axis ?? null;
      secondAxis = saved?.secondAxis ?? null;
      get("comboDiscounted").checked = saved?.discounted ?? false;
      selectView(axis === null ? "rank" : "compare");
      for (const item of saved?.tickets ?? []) {
        const ticket = findTicket(item.type, item.numbers);
        ticket.odds = item.odds;
        ticket.oddsMax = item.oddsMax;
        if (item.selected) batch.add(ticket.key);
      }
    }

    function snapshot() {
      const keys = new Set([...batch, ...tickets.keys()]);
      const savedTickets = [...keys].map(key => tickets.get(key))
        .filter(ticket => batch.has(ticket.key) || ticket.odds !== null)
        .map(({ type, numbers, odds, oddsMax, key }) => ({ type, numbers, odds, oddsMax, selected: batch.has(key) }));
      const discounted = get("comboDiscounted").checked;
      if (discounted || axis !== null || savedTickets.length) return { discounted, axis, secondAxis, tickets: savedTickets };
    }

    function refreshTicket(ticket, active) {
      container.querySelectorAll(`[data-combo-key="${ticket.key}"]`).forEach(row => showRow(row, ticket, active));
    }

    container.addEventListener("click", event => {
      const button = event.target.closest("button");
      if (!button) return;
      if (button.dataset.comboView) {
        selectView(button.dataset.comboView);
        render();
        return;
      }
      const row = button.closest("[data-combo-key]");
      const key = row?.dataset.comboKey;
      if (!key) return;
      if (button.hasAttribute("data-add-combo") && !batch.has(key)) {
        batch.add(key);
        onBoardChange();
        refreshTicket(tickets.get(key));
      }
      if (button.hasAttribute("data-remove-combo")) {
        batch.delete(key);
        onBoardChange();
        renderBatch();
      }
    });
    container.addEventListener("input", event => {
      const input = event.target;
      if (input.dataset.comboRate) {
        const num = Number(get("comboRateHorse").value);
        if (!rateBaseline) captureRateBaseline();
        onRateInput(num, input.dataset.comboRate, input);
        return;
      }
      const kind = input.dataset.comboInput;
      if (!kind) return;
      const row = input.closest("[data-combo-key]");
      const ticket = tickets.get(row.dataset.comboKey);
      if (kind === "odds") {
        const quote = parser.readCombinationQuote(input.value, ticket.type);
        ticket.odds = quote?.odds ?? null;
        ticket.oddsMax = quote?.oddsMax ?? null;
        ticket.invalidOdds = quote ? "" : input.value.trim();
        onBoardChange();
      } else {
        ticket.stake = parser.readStake(input.value);
        ticket.invalidStake = ticket.stake === null ? input.value.trim() : "";
      }
      refreshTicket(ticket, input);
      if (activeView === "batch") {
        const items = selectedTickets();
        renderPortfolio(items);
        if (kind === "odds") renderAutomatic(items);
      }
    });

    get("btnComboNormalize").addEventListener("click", () => {
      rateBaseline = null;
      if (normalizeWins()) get("comboWinSummary").focus({ preventScroll: true });
    });
    get("btnComboFixRates").addEventListener("click", () => {
      rateHorse = [...names.values()].find(entry => entry.index === rateIssueIndex())?.horse.num ?? null;
      selectView("compare");
      get("comboRateDetails").open = true;
      render();
      const invalid = get("comboRateDetails").querySelector('input[aria-invalid="true"]');
      (invalid ?? get("comboRateHorse")).focus();
    });
    get("comboRateHorse").addEventListener("change", event => {
      rateHorse = Number(event.target.value);
      renderRateEditor();
    });
    get("comboRateDetails").addEventListener("toggle", event => {
      if (!event.target.open || !rateBaseline) captureRateBaseline();
      if (activeView === "compare" && !event.target.hidden) {
        get("comboRateBeforeNote").hidden = !rateBaseline;
        fillRows(get("comboCompareList"));
      }
    });
    get("comboDiscounted").addEventListener("change", () => {
      refreshModel();
      captureRateBaseline();
      render();
      onModelChange();
      onBoardChange();
    });
    for (const id of ["comboType", "comboGoOnly"]) {
      get(id).addEventListener("change", () => { rankPage = 0; render(); });
    }
    get("comboPrevPage").addEventListener("click", () => { rankPage--; render(); });
    get("comboNextPage").addEventListener("click", () => { rankPage++; render(); });
    get("comboRankList").addEventListener("change", event => {
      if (get("comboGoOnly").checked && event.target.dataset.comboInput === "odds") render();
    });
    get("comboAxis").addEventListener("change", event => {
      axis = Number(event.target.value) || null;
      onBoardChange();
      rankPage = 0;
      if (axis === null || secondAxis === axis) secondAxis = null;
      axisOptions();
      render();
    });
    get("comboSecondAxis").addEventListener("change", event => {
      secondAxis = Number(event.target.value) || null;
      onBoardChange();
      render();
    });
    get("comboMuteBelow").addEventListener("change", () => fillRows(get("comboCompareList")));
    for (const [mode, fields] of Object.entries(pasteControls)) {
      get(fields.type).addEventListener("change", () => previewPaste(mode));
      get(fields.text).addEventListener("input", () => previewPaste(mode));
      get(fields.apply).addEventListener("click", () => {
        const parsed = previewPaste(mode);
        if (get(fields.apply).disabled) return;
        if (mode === "batch") batch.clear();
        for (const item of parsed.entries) {
          const ticket = findTicket(item.type, item.numbers);
          ticket.odds = item.odds;
          ticket.oddsMax = item.oddsMax;
          ticket.invalidOdds = "";
          if (mode === "batch") batch.add(ticket.key);
        }
        onBoardChange();
        render();
      });
    }
    get("btnComboStake100").addEventListener("click", () => {
      batch.forEach(key => {
        const ticket = tickets.get(key);
        ticket.stake = 100;
        ticket.invalidStake = "";
      });
      renderBatch();
    });
    const refreshAuto = () => renderAutomatic(selectedTickets());
    get("comboBudget").addEventListener("input", refreshAuto);
    get("comboAllocationMethod").addEventListener("change", refreshAuto);
    get("btnCopyComboAllocation").addEventListener("click", () => {
      if (!autoPlan) return;
      const { method, model, simulation, recoveryRange, unusedYen, tickets: planned, excluded } = autoPlan;
      const range = recoveryRange ? recoveryText(recoveryRange.min, recoveryRange.max) : "未判定";
      const lines = [
        `EV 1.20以上 ／ 仮想資金配分 ${method}`,
        model,
        "仮想払戻は着順別に同時的中を合算します。ワイドの範囲は下限で試算します。",
        `配分 ${yen.format(simulation.inputTotal)}円 ／ 残額 ${yen.format(unusedYen)}円 ／ 合成オッズ（的中時） ${range}`,
        `トリガミ ${simulation.trigami}／${simulation.patterns.length}通り ／ 全不的中 ${simulation.losingPatterns}通り`,
        ...planned.map(ticket => {
          const quote = ticket.oddsMax === null ? oddsText(ticket) + "倍" : `${oddsText(ticket)}倍（${quoteBasis(ticket)}）`;
          return `${engine.TYPES[ticket.type]} ${label(ticket)}｜必要 ${engine.requiredDisplay(ticket.requiredOdds)}倍｜実 ${quote}｜EV ${ticket.ev.toFixed(2)}（GO）｜${yen.format(ticket.stake)}円 → ${yen.format(ticket.stake * ticket.odds)}円`;
        }),
        ...(excluded.length ? [`配分対象外（${excluded.length}点）`, ...excluded] : [])
      ];
      copyAllocation(lines.join("\n"));
    });

    return { update, reset, snapshot, render, get discounted() { return get("comboDiscounted").checked; } };
  };
})();
