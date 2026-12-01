(function () {
  "use strict";

  window.installResultAudit = function installResultAudit(options) {
    const audit = window.ResultAudit;
    const { captureSnapshot, getSessionId, openTab, notify, escape, icon, characters, scenarios, riskTriggers, betLabels } = options;
    const labels = { ...betLabels, place: "複勝" };
    const states = { waiting: "結果待ち", draft: "結果入力中", complete: "検証完了", review: "データ不足・要確認" };
    const comparisons = { hit: "展開的中", miss: "展開ズレ", unknown: "判定不能・未入力" };
    const panel = document.getElementById("panel-audit");
    const get = id => document.getElementById(id);
    const resultDialog = get("auditResultDialog");
    const restoreDialog = get("auditRestoreDialog");
    const formatTime = new Intl.DateTimeFormat("ja-JP", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Tokyo" });
    let store = audit.emptyStore();
    let diskJSON = null;
    let corrupt = false;
    let selectedId = null;
    let selectedPredictionId = null;
    let message = "";
    let incoming = null;
    let restorePlan = null;
    let fileRead = 0;

    function reloadFromDisk() {
      try {
        diskJSON = localStorage.getItem(audit.STORAGE_KEY);
      } catch (_) {
        message = "このブラウザで検証ログを永続保存できません。画面を閉じる前にJSONへバックアップしてください。";
        return;
      }
      try {
        store = diskJSON === null ? audit.emptyStore() : audit.readStore(diskJSON);
        corrupt = false;
        message = "";
        get("btnAuditReload").hidden = true;
      } catch (_) {
        corrupt = true;
        message = "保存済みログの形式を読み取れません。正常なバックアップを選び、全件置き換えで復元できます。";
      }
    }

    function commit(next, replace = false) {
      if (corrupt && !replace) throw new Error("保存済みログを確認してください。バックアップから復元できます。");
      let stored;
      try {
        stored = localStorage.getItem(audit.STORAGE_KEY);
      } catch (_) {
        stored = undefined;
      }
      if (stored !== undefined && stored !== diskJSON) {
        get("btnAuditReload").hidden = false;
        throw new Error("別の画面で検証ログが更新されました。記録を読み直してから反映してください。");
      }
      const nextJSON = JSON.stringify(next);
      let persisted = false;
      try {
        localStorage.setItem(audit.STORAGE_KEY, nextJSON);
        diskJSON = nextJSON;
        corrupt = false;
        message = "";
        persisted = true;
      } catch (error) {
        message = error.name === "QuotaExceededError"
          ? "保存容量が不足しています。いまの変更はこの画面内にあります。JSONへバックアップしてください。"
          : "このブラウザで永続保存できません。いまの変更はこの画面内にあります。JSONへバックアップしてください。";
      }
      store = next;
      return persisted;
    }

    function showMessage() {
      const status = get("auditMessage");
      status.textContent = message;
      status.hidden = !message;
    }

    window.addEventListener("storage", event => {
      if ((event.key === audit.STORAGE_KEY || event.key === null) && event.newValue !== diskJSON) {
        message = "別の画面で検証ログが更新されました。最新の記録を読み直せます。";
        get("btnAuditReload").hidden = false;
        showMessage();
      }
    });

    function selectedRecord() {
      return store.races.find(record => record.id === selectedId) || store.races.at(-1);
    }

    function selectedPrediction(record) {
      return record.predictions.find(prediction => prediction.id === selectedPredictionId)
        || audit.referencePrediction(record) || record.predictions[0];
    }

    const scenarioName = key => scenarios[key]?.name || "未入力";
    const characterName = key => characters[key]?.name || "未選択";
    const money = yen => yen === null ? "未入力" : yen.toLocaleString("ja-JP") + "円";
    const fmtEV = value => value === null ? "—" : value.toFixed(2);
    const pct = value => value === null ? "—" : value.toFixed(2) + "%";
    const fraction = (hits, total) => total ? hits / total * 100 : null;
    const roi = totals => totals.investedYen > 0n ? Number(totals.returnedYen) / Number(totals.investedYen) * 100 : null;
    const time = value => formatTime.format(new Date(value));

    function statusBadge(record) {
      const status = audit.auditStatus(record);
      return `<span class="audit-status" data-state="${status}">${status === "complete" ? icon("check") : ""}${states[status]}</span>`;
    }

    function formatRace(race) {
      const surface = { turf: "芝", dirt: "ダート", jump: "障害" }[race.surface];
      const going = { good: "良", soft: "稍重", heavy: "重", sloppy: "不良" }[race.going];
      return [race.date || "日付未入力", race.venue, race.raceNumber === null ? "" : race.raceNumber + "R",
        [surface, race.distance === null ? "" : race.distance + "m"].filter(Boolean).join(""),
        going, race.fieldSize === null ? "" : race.fieldSize + "頭"].filter(Boolean).join(" ／ ");
    }

    function selectView(name) {
      panel.querySelectorAll("[data-audit-view]").forEach(button => {
        button.setAttribute("aria-pressed", String(button.dataset.auditView === name));
      });
      get("auditRecords").hidden = name !== "records";
      get("auditDashboard").hidden = name !== "dashboard";
    }

    function renderList() {
      const list = get("auditRaceList");
      if (!store.races.length) {
        list.innerHTML = `<p class="card-desc">保存した予測がここに並びます。</p>
          <button type="button" class="btn-secondary" data-open-tab="horses">勝率・印へ</button>`;
        return;
      }
      const records = [...store.races].sort((a, b) => b.auditMetadata.updatedAt.localeCompare(a.auditMetadata.updatedAt));
      list.innerHTML = records.map(record => {
        const snapshot = record.predictions.at(-1).preRaceSnapshot;
        const { race, forecast } = snapshot;
        const character = characters[forecast.raceCharacter];
        return `<button type="button" class="audit-race-button" data-audit-id="${record.id}" aria-pressed="${record.id === selectedRecord()?.id}">
          <strong>${escape(race.name)}</strong><small>${escape(formatRace(race))}</small>
          <small>${character ? icon(character.icon) : ""} ${characterName(forecast.raceCharacter)}</small>
          <small>${forecast.paceScenario ? icon(forecast.paceScenario) : ""} ${scenarioName(forecast.paceScenario)}</small>
          ${statusBadge(record)}
        </button>`;
      }).join("");
    }

    function payoutTable(result, relation) {
      if (!result) return "";
      const rows = [];
      if (result.winPayoutPer100 !== null || result.winOdds !== null) {
        rows.push(["単勝", result.finish[0] ?? "馬番未入力", result.winPayoutPer100, result.winOdds]);
      }
      for (const value of result.placePayouts) rows.push(["複勝", value.num, value.payoutPer100, value.odds]);
      for (const value of result.comboPayouts) rows.push([labels[value.type], value.numbers.join("−"), value.payoutPer100, value.odds]);
      if (!rows.length) return "";
      return `<details class="audit-details"><summary>${relation}の確定払戻・オッズ</summary>
        <div class="audit-table-wrap" tabindex="0" aria-label="確定払戻・オッズ">
          <table class="audit-table"><thead><tr><th>券種</th><th>買い目</th><th>100円あたり</th><th>確定オッズ</th></tr></thead>
            <tbody>${rows.map(([label, numbers, amount, odds]) => `<tr><td>${label}</td><td>${numbers}</td><td>${money(amount)}</td>
              <td>${odds === null ? "未入力" : odds + "倍"}</td></tr>`).join("")}</tbody>
          </table>
        </div></details>`;
    }

    function renderDetail() {
      const record = selectedRecord();
      const box = get("auditDetail");
      if (!record) {
        box.innerHTML = `<h3 class="card-title">予測と実績の比較</h3><p class="card-desc">予測を保存すると、結果入力と比較ができます。</p>`;
        return;
      }
      const prediction = selectedPrediction(record);
      const reference = audit.referencePrediction(record);
      const snapshot = prediction.preRaceSnapshot;
      const { race, forecast } = snapshot;
      const result = record.actualResult;
      const comparison = audit.compareScenario(prediction, result);
      const targets = snapshot.horses.filter(horse => horse.evTarget);
      const finish = result?.finish.map((num, i) => num === null ? "未入力" : `${num}番`) || [];
      const resultInfo = result
        ? `<p>着順　${finish.map((label, i) => `${i + 1}着 ${label}`).join(" ／ ")}</p>
           <p>実投資 ${money(result.investedYen)} ／ 実回収 ${money(result.returnedYen)}</p>
           ${result.resultDate ? `<p>結果入力日 ${escape(result.resultDate)}</p>` : ""}
           ${result.source ? `<p>情報源 ${escape(result.source)}</p>` : ""}
           ${result.memo ? `<p class="audit-note">${escape(result.memo)}</p>` : ""}`
        : "";
      box.innerHTML = `
        <div class="dialog-header"><h3 class="card-title">${escape(race.name)}</h3>${statusBadge(record)}</div>
        <p class="card-desc">${escape(formatRace(race))}</p>
        <label class="audit-input">表示する予測版
          <select id="auditPredictionChoice">${record.predictions.map(item => `
            <option value="${item.id}" ${item.id === prediction.id ? "selected" : ""}>
              第${item.version}版${item.id === reference?.id ? "・集計版" : ""}${item.savedAfterResult ? "・結果入力後" : ""}
            </option>`).join("")}</select>
        </label>
        <p class="audit-caption">${time(snapshot.savedAt)} JST ／ ローカル保存</p>
        <div class="audit-comparison">
          <div class="audit-compare-item"><h4>予測</h4><strong>${scenarioName(forecast.paceScenario)}</strong>
            <div>${characterName(forecast.raceCharacter)}</div><div>EV1.20以上 ${targets.length}頭</div></div>
          <div class="audit-compare-item"><h4>実績</h4><strong>${scenarioName(result?.scenario)}</strong>
            <div>${comparisons[comparison]}</div></div>
        </div>
        <div class="workflow-controls" style="margin-top:12px;">
          <button type="button" class="btn-primary" id="btnAuditEditResult">${result ? "結果を修正する" : "結果を入力する"}</button>
          ${result?.stage === "confirmed" ? '<button type="button" class="btn-secondary" data-audit-view="dashboard">集計を見る</button>' : ""}
        </div>
        ${resultInfo}
        ${payoutTable(result, "結果")}
        ${renderTicketMatches(result)}
        <details class="audit-details">
          <summary>固定した予測データ</summary>
          <p>印配分　${escape(forecast.strategyName)} ／ リスク　${escape(forecast.riskTriggers.map(key => riskTriggers[key].short).join("／") || "選択なし")}</p>
          ${forecast.riskMemo ? `<p class="audit-note">${escape(forecast.riskMemo)}</p>` : ""}
          <div class="audit-table-wrap" tabindex="0" aria-label="保存時の勝率">
            <table class="audit-table"><thead><tr><th>馬番・馬名</th><th>単勝</th><th>基準</th><th>市場</th><th>増減</th><th>配分</th><th>EV</th><th>根拠</th></tr></thead>
            <tbody>${snapshot.horses.map(horse => `<tr>
              <td>${horse.num} ${escape(horse.name)} ${horse.reboundOk ? "<small>オッズ反発</small>" : ""} ${horse.floorLock ? icon("shield") : ""}</td>
              <td>${horse.odds ?? "—"}</td><td>${horse.initialOdds ?? "—"}</td><td>${pct(horse.marketBase)}</td>
              <td>${fmtEV(horse.adjustDelta)}</td><td>${pct(horse.effectiveWin)}</td>
              <td class="${horse.evTarget ? "allocation-ev-high" : ""}">${fmtEV(horse.winEv)}</td><td class="audit-note">${escape(horse.reason)}</td></tr>`).join("")}</tbody></table>
          </div>
          ${snapshot.estimatedBets.length ? `<p class="audit-caption">保存時の買い目候補（概算）</p><ul>${snapshot.estimatedBets.map(bet =>
            `<li>${escape(bet.label)}　${labels[bet.type]}　EV ${fmtEV(bet.ev)} ／ ${bet.odds.toFixed(1)}倍</li>`).join("")}</ul>` : ""}
        </details>
        ${record.auditMetadata.resultRevisions.length ? `<details class="audit-details"><summary>結果の保存・修正履歴</summary>
          <ul>${[...record.auditMetadata.resultRevisions].reverse().map(revision => `
            <li>${time(revision.at)} JST　${revision.fields.map(key => audit.RESULT_FIELDS[key]).join("、")}</li>`).join("")}</ul></details>` : ""}
      `;
    }

    function renderTicketMatches(result) {
      if (!result?.tickets.length) return "";
      return `<details class="audit-details"><summary>実購入の買い目と確定払戻の照合</summary><ul>
        ${result.tickets.map(ticket => {
          const match = audit.matchedPayout(result, ticket);
          const amount = match?.payoutPer100;
          return `<li>${labels[ticket.type]} ${ticket.numbers.join("−")} ／ 購入 ${money(ticket.stake)}
            ／ ${amount === null || amount === undefined ? "確定払戻未照合" : "確定払戻 " + money(amount) + "／100円"}</li>`;
        }).join("")}</ul></details>`;
    }

    function metric(label, text, detail) {
      return `<div class="audit-metric"><span>${label}</span><strong>${text}</strong><p class="audit-caption">${detail}</p></div>`;
    }

    function roiMetric(label, totals, detail) {
      const rate = roi(totals);
      const maximum = Math.max(200, rate || 0);
      return `<div class="audit-metric"><span>${label}</span><strong>${pct(rate)}</strong>
        <div class="roi-track" aria-hidden="true" style="--roi-benchmark:${10000 / maximum}%"><span style="width:${100 * (rate || 0) / maximum}%"></span></div>
        <p class="audit-caption">${detail}</p></div>`;
    }

    function cohortCard(name, iconName, totals) {
      const count = totals.scenarios.hits + totals.scenarios.misses;
      return `<article class="audit-cohort"><h4>${icon(iconName)} ${name}</h4>
        <dl><dt>検証完了</dt><dd>${totals.completed}件</dd>
          <dt>展開的中率</dt><dd>${pct(fraction(totals.scenarios.hits, count))}（${totals.scenarios.hits}/${count}件）</dd>
          <dt>対象馬勝率</dt><dd>${pct(fraction(totals.wins.hits, totals.wins.total))}（${totals.wins.hits}/${totals.wins.total}頭）</dd>
          <dt>対象馬複勝圏率</dt><dd>${pct(fraction(totals.places.hits, totals.places.total))}（${totals.places.hits}/${totals.places.total}頭）</dd>
          <dt>仮想単勝回収率</dt><dd>${pct(roi(totals.virtual))}（${totals.virtual.races}件）</dd>
          <dt>実購入回収率</dt><dd>${totals.purchases.recorded ? pct(roi(totals.purchases)) : "未記録"}（${totals.purchases.races}件）</dd></dl>
        ${totals.completed < 5 ? '<p class="audit-caption">参考値・件数不足</p>' : ""}
      </article>`;
    }

    function renderDashboard() {
      const stats = audit.aggregate(store);
      const overall = stats.overall;
      const { scenarios: counts, wins, places, virtual, purchases } = overall;
      const n = counts.hits + counts.misses;
      const rate = fraction(counts.hits, n);
      const purchaseDetail = purchases.races
        ? `投資 ${money(purchases.investedYen)} ／ 回収 ${money(purchases.returnedYen)} ／ ${purchases.races}件`
        : purchases.recorded ? "投資額と回収額の入力待ち" : "未記録";
      get("auditDashboard").innerHTML = `
        <section class="card"><h3 class="card-title">全体の検証結果</h3>
          <p class="card-desc">同一レースは結果入力前の最初の有効な予測版を集計します。確定した項目ごとに分母を表示します。</p>
          <div class="audit-metrics">
            ${metric("保存済みレース", overall.saved + "件", "予測版はレース単位で集計")}
            ${metric("検証完了", overall.completed + "件", overall.completed < 5 ? "参考値・件数不足" : "着順を確認できた記録")}
            <div class="audit-metric"><span>展開シナリオ的中率</span>
              <div class="audit-ring" aria-label="的中 ${counts.hits}件、ズレ ${counts.misses}件">
                <svg viewBox="0 0 100 100" aria-hidden="true">
                  <circle cx="50" cy="50" r="42" fill="none" stroke="${n ? "#8394a7" : "#e2e9ef"}" stroke-width="9"/>
                  <circle cx="50" cy="50" r="42" fill="none" stroke="#237459" stroke-width="9" pathLength="100"
                    stroke-dasharray="${rate || 0} 100" transform="rotate(-90 50 50)"/>
                </svg><strong>${pct(rate)}</strong>
              </div><p class="audit-caption">的中 ${counts.hits} ／ ズレ ${counts.misses} ／ 比較 ${n}件</p>
            </div>
            ${metric("事前EV1.20以上", overall.targets + "頭", "予測時点で固定")}
            ${metric("対象馬の勝率", pct(fraction(wins.hits, wins.total)), `${wins.hits}勝 ／ ${wins.total}頭`)}
            ${metric("対象馬の複勝圏率", pct(fraction(places.hits, places.total)), `圏内 ${places.hits} ／ ${places.total}頭`)}
            ${roiMetric("仮想単勝回収率", virtual, `各100円・${virtual.bets}点・${virtual.races}件（データ不足 ${virtual.excluded}件）`)}
            ${roiMetric("実購入回収率", purchases, purchaseDetail)}
          </div>
        </section>
        <section class="card"><h3 class="card-title">レース性格別</h3>
          <div class="audit-cohorts">${Object.entries(characters).map(([key, item]) => cohortCard(item.name, item.icon, stats.characters[key])).join("")}</div>
        </section>
        <section class="card"><h3 class="card-title">事前の展開シナリオ別</h3>
          <div class="audit-cohorts">${Object.entries(scenarios).map(([key, item]) => cohortCard(item.name, key, stats.scenarios[key])).join("")}</div>
        </section>`;
    }

    function render() {
      showMessage();
      renderList();
      renderDetail();
      renderDashboard();
    }

    function optionsFor(items, current, blank = "未入力") {
      return `<option value="">${blank}</option>${items.map(([key, label]) =>
        `<option value="${key}" ${key === current ? "selected" : ""}>${escape(label)}</option>`).join("")}`;
    }

    function textInput(label, name, value, mode = "text") {
      return `<label class="audit-input">${label}<input name="${name}" inputmode="${mode}" value="${escape(value ?? "")}"></label>`;
    }

    function entryRow(kind, value = {}) {
      const place = kind === "place";
      const purchased = kind === "tickets";
      const betOptions = Object.entries(labels).filter(([type]) => purchased || !["win", "place"].includes(type));
      return `<div class="audit-row" data-audit-entry="${kind}">
        ${place ? "" : `<label class="audit-input">券種<select name="type">${optionsFor(betOptions, value.type)}</select></label>`}
        ${textInput(place ? "馬番" : "買い目", "numbers", place ? value.num : value.numbers?.join("−"), "text")}
        ${purchased ? textInput("購入額（円）", "stake", value.stake, "numeric") :
        textInput("100円あたり払戻（円）", "payoutPer100", value.payoutPer100, "numeric")
          + textInput("確定オッズ（倍）", "odds", value.odds, "decimal")}
        <button type="button" class="btn-secondary" data-remove-audit-row>行を削除</button></div>`;
    }

    function sectionRows(kind, label, rows) {
      return `<div data-audit-entries="${kind}">${rows.map(row => entryRow(kind, row)).join("")}</div>
        <button class="btn-secondary" type="button" data-add-audit-row="${kind}">${label}を追加</button>`;
    }

    function openResultEditor() {
      const record = selectedRecord();
      const prediction = selectedPrediction(record);
      const previous = record.actualResult;
      const rosterPrediction = record.predictions.find(item => item.id === previous?.rosterPredictionId) || prediction;
      const roster = rosterPrediction.preRaceSnapshot.horses;
      const horses = roster.map(horse => [horse.num, `${horse.num}番 ${horse.name}`]);
      const finishers = [0, 1, 2].map(i => `<label class="audit-input">${i + 1}着
        <select name="finish${i}" ${i === 0 ? "autofocus" : ""}>${optionsFor(horses, previous?.finish[i])}</select></label>`).join("");
      resultDialog.innerHTML = `<form id="auditResultForm" novalidate>
        <div class="dialog-header"><h2 class="card-title" id="auditResultTitle">結果入力</h2>
          <button class="modal-close" type="button" data-close-audit-result aria-label="閉じる">×</button></div>
        <p class="card-desc">${escape(rosterPrediction.preRaceSnapshot.race.name)} ／ 出走馬一覧は第${rosterPrediction.version}版</p>
        <div class="audit-form-grid">
          <label class="audit-input">実際の展開<select name="scenario">${optionsFor(Object.entries(scenarios).map(([key, item]) => [key, item.name]), previous?.scenario)}</select></label>
          ${finishers}
          ${textInput("出走取消・除外（馬番）", "scratches", previous?.scratches.join("、"))}
          <label class="audit-input">結果入力日（任意）<input type="date" name="resultDate" value="${escape(previous?.resultDate ?? "")}"></label>
        </div>
        <details class="audit-details" ${previous?.winPayoutPer100 !== null && previous?.winPayoutPer100 !== undefined ? "open" : ""}>
          <summary>確定払戻とオッズ</summary>
          <p class="card-desc">払戻は100円あたりの金額を入力してください。</p>
          <div class="audit-form-grid">
            ${textInput("確定単勝払戻（円）", "winPayoutPer100", previous?.winPayoutPer100, "numeric")}
            ${textInput("確定単勝オッズ（倍）", "winOdds", previous?.winOdds, "decimal")}
          </div>
          <label class="audit-input">複勝対象馬の確認
            <select name="placeStatus">
              <option value="unknown">未確認</option>
              <option value="confirmed" ${previous?.placeStatus === "confirmed" ? "selected" : ""}>確定した複勝対象馬を全頭入力</option>
              <option value="unavailable" ${previous?.placeStatus === "unavailable" ? "selected" : ""}>複勝発売なし</option>
            </select>
          </label>
          <p class="audit-caption">複勝の確定対象馬を公式結果で確認し、馬番を1頭ずつ追加してください。</p>
          ${sectionRows("place", "複勝の行", previous?.placePayouts || [])}
          <p class="audit-caption">連系買い目は馬番をハイフンか矢印で区切ります。</p>
          ${sectionRows("combos", "連系の行", previous?.comboPayouts || [])}
        </details>
        <details class="audit-details" ${previous?.investedYen !== null && previous?.investedYen !== undefined ? "open" : ""}>
          <summary>実購入の記録（任意）</summary>
          <div class="audit-form-grid">
            ${textInput("実投資総額（円）", "investedYen", previous?.investedYen, "numeric")}
            ${textInput("実回収総額（円）", "returnedYen", previous?.returnedYen, "numeric")}
          </div>
          ${sectionRows("tickets", "実購入の買い目", previous?.tickets || [])}
        </details>
        ${textInput("情報源（任意）", "source", previous?.source)}
        <label class="audit-input">振り返りメモ<textarea name="memo" rows="3">${escape(previous?.memo || "")}</textarea></label>
        <p class="form-error" id="auditResultError" role="alert"></p>
        <div class="dialog-footer">
          <button class="btn-secondary" type="submit" value="draft" id="btnAuditSaveDraft">途中保存</button>
          <button class="btn-primary" type="submit" value="confirmed" id="btnAuditConfirmResult">結果を確定保存</button>
        </div>
      </form>`;
      resultDialog.dataset.recordId = record.id;
      resultDialog.dataset.rosterId = rosterPrediction.id;
      resultDialog.showModal();
    }

    function readNumber(value, label, { minimum = 0, integer = true } = {}) {
      const clean = value.normalize("NFKC").trim();
      if (!clean) return null;
      const form = integer ? /^\d+$/ : /^\d+(?:\.\d+)?$/;
      const number = Number(clean);
      if (!form.test(clean) || !Number.isFinite(number) || number < minimum || (integer && !Number.isSafeInteger(number))) {
        throw new Error(label + (integer ? "は0以上の整数で入力してください。" : "は1.0倍以上の数値で入力してください。"));
      }
      return number;
    }

    function readNumbers(value, label) {
      const clean = value.normalize("NFKC").trim();
      if (!clean) return [];
      const parts = clean.split(/\s*(?:->|[−–—‐→,、/-])\s*|\s+/);
      if (parts.some(part => !/^\d+$/.test(part))) throw new Error(label + "の馬番を入力してください。");
      return parts.map(Number);
    }

    function readResultForm(form, stage) {
      const fields = new FormData(form);
      const getText = name => String(fields.get(name) || "");
      const amount = (value, label) => readNumber(value, label);
      const odds = (value, label) => readNumber(value, label, { minimum: 1, integer: false });
      const rowInputs = (kind, read) => [...form.querySelectorAll(`[data-audit-entry="${kind}"]`)].flatMap(row => {
        const values = Object.fromEntries([...row.querySelectorAll("[name]")].map(input => [input.name, input.value]));
        return Object.values(values).some(value => value.trim()) ? [read(values)] : [];
      });
      return {
        stage, rosterPredictionId: resultDialog.dataset.rosterId, scenario: getText("scenario") || null,
        finish: [0, 1, 2].map(i => getText("finish" + i) ? Number(getText("finish" + i)) : null),
        scratches: readNumbers(getText("scratches"), "出走取消・除外"),
        winPayoutPer100: amount(getText("winPayoutPer100"), "確定単勝払戻"),
        winOdds: odds(getText("winOdds"), "確定単勝オッズ"),
        placeStatus: getText("placeStatus"),
        placePayouts: rowInputs("place", row => ({
          num: amount(row.numbers, "複勝馬番"), payoutPer100: amount(row.payoutPer100, "複勝払戻"), odds: odds(row.odds, "複勝オッズ")
        })),
        comboPayouts: rowInputs("combos", row => ({
          type: row.type, numbers: readNumbers(row.numbers, "連系"), payoutPer100: amount(row.payoutPer100, "連系払戻"), odds: odds(row.odds, "連系オッズ")
        })),
        tickets: rowInputs("tickets", row => ({ type: row.type, numbers: readNumbers(row.numbers, "実購入"), stake: amount(row.stake, "購入金額") })),
        investedYen: amount(getText("investedYen"), "実投資総額"),
        returnedYen: amount(getText("returnedYen"), "実回収総額"),
        resultDate: getText("resultDate") || null, source: getText("source"), memo: getText("memo")
      };
    }

    resultDialog.addEventListener("click", event => {
      const button = event.target.closest("button");
      if (!button) return;
      if (button.hasAttribute("data-close-audit-result")) resultDialog.close();
      if (button.hasAttribute("data-remove-audit-row")) {
        button.closest("[data-audit-entry]").remove();
      }
      if (button.dataset.addAuditRow) {
        const kind = button.dataset.addAuditRow;
        const rows = resultDialog.querySelector(`[data-audit-entries="${kind}"]`);
        rows.insertAdjacentHTML("beforeend", entryRow(kind));
        rows.lastElementChild.querySelector("select, input")?.focus();
      }
    });
    resultDialog.addEventListener("submit", event => {
      event.preventDefault();
      const stage = event.submitter?.value || "draft";
      try {
        const result = readResultForm(event.target, stage);
        const saved = audit.saveActual(store, resultDialog.dataset.recordId, result, new Date().toISOString());
        const persisted = commit(saved.store);
        resultDialog.close();
        render();
        get("btnAuditEditResult")?.focus();
        notify(persisted ? "結果を保存しました" : "この画面に結果を保存しました");
      } catch (error) {
        get("auditResultError").textContent = error.message;
        showMessage();
      }
    });

    panel.addEventListener("click", event => {
      const button = event.target.closest("button");
      if (!button) return;
      if (button.dataset.auditView) selectView(button.dataset.auditView);
      if (button.dataset.auditId) {
        selectedId = button.dataset.auditId;
        selectedPredictionId = null;
        renderList();
        renderDetail();
        panel.querySelector(`[data-audit-id="${selectedId}"]`)?.focus();
      }
      if (button.id === "btnAuditEditResult") openResultEditor();
    });
    panel.addEventListener("change", event => {
      if (event.target.id === "auditPredictionChoice") {
        selectedPredictionId = event.target.value;
        renderDetail();
        get("auditPredictionChoice")?.focus();
      }
    });

    function savePrediction(event) {
      const banner = get(event.currentTarget.dataset.savePrediction);
      try {
        const snapshot = captureSnapshot();
        const saved = audit.savePrediction(store, snapshot, getSessionId());
        const persisted = commit(saved.store);
        selectedId = saved.record.id;
        selectedPredictionId = saved.prediction.id;
        selectView("records");
        render();
        banner.textContent = `予測 第${saved.prediction.version}版を${persisted ? "ローカル保存" : "画面に保存"}しました。`;
        openTab("audit", true);
        notify(banner.textContent);
      } catch (error) {
        banner.textContent = error.message;
      }
    }
    document.querySelectorAll("[data-save-prediction]").forEach(button => button.addEventListener("click", savePrediction));

    get("btnAuditReload").addEventListener("click", () => {
      reloadFromDisk();
      render();
    });
    get("btnAuditExport").addEventListener("click", () => {
      const now = new Date().toISOString();
      const blob = new Blob([audit.writeBackup(store, now)], { type: "application/json;charset=utf-8" });
      const anchor = document.createElement("a");
      anchor.href = URL.createObjectURL(blob);
      anchor.download = `TRICK-LOGIC_EV-Calibrator_検証ログ_${now.slice(0, 10)}.json`;
      document.body.append(anchor);
      anchor.click();
      anchor.remove();
      setTimeout(() => URL.revokeObjectURL(anchor.href), 1000);
    });

    const restorePreview = get("auditRestorePreview");
    const restoreMode = get("auditRestoreMode");
    const restoreApply = get("btnAuditRestoreApply");

    function previewRestore() {
      restorePlan = null;
      restoreApply.disabled = true;
      if (!incoming) return;
      const counts = audit.backupOverlap(store, incoming);
      const summary = `読込 ${counts.races}レース・${counts.predictions}予測版・${counts.results}結果 ／ 同一レース ${counts.sameRaces}件（同じレースID ${counts.sameRaceIds}件）／ 同じ予測ID ${counts.samePredictionIds}件 ／ 結果の差分 ${counts.resultConflicts}件`;
      const mode = restoreMode.value;
      restoreApply.textContent = mode === "replace" ? "ログ全件を置き換える" : "選択した方法で反映";
      if (!mode) {
        restorePreview.textContent = summary;
        return;
      }
      try {
        if (corrupt && mode === "merge") throw new Error("保存済みログが読み取れません。全件置き換えを選んで復元してください。");
        restorePlan = audit.restoreBackup(store, incoming, mode);
        restorePreview.textContent = summary + `。画面上の ${store.races.length}件から ${restorePlan.races.length}件になります。`;
        restoreApply.disabled = false;
      } catch (error) {
        restorePreview.textContent = summary + "。" + error.message;
      }
    }

    get("btnAuditImport").addEventListener("click", () => {
      incoming = null;
      restorePlan = null;
      get("auditBackupFile").value = "";
      restoreMode.value = "";
      restoreMode.disabled = true;
      restoreApply.disabled = true;
      restorePreview.textContent = "バックアップファイルを選択してください。";
      restoreDialog.showModal();
    });
    get("btnAuditRestoreClose").addEventListener("click", () => restoreDialog.close());
    restoreDialog.addEventListener("close", () => { fileRead++; });
    get("auditBackupFile").addEventListener("change", async event => {
      const read = ++fileRead;
      incoming = null;
      restoreMode.value = "";
      restoreMode.disabled = true;
      restoreApply.disabled = true;
      const file = event.target.files?.[0];
      if (!file) {
        restorePreview.textContent = "バックアップファイルを選択してください。";
        return;
      }
      try {
        const next = audit.readStore(await file.text());
        if (read !== fileRead) return;
        incoming = next;
        restoreMode.disabled = false;
        previewRestore();
      } catch (error) {
        if (read === fileRead) restorePreview.textContent = error.message;
      }
    });
    restoreMode.addEventListener("change", previewRestore);
    restoreApply.addEventListener("click", () => {
      previewRestore();
      if (!restorePlan) return;
      try {
        const persisted = commit(restorePlan, restoreMode.value === "replace");
        selectedId = null;
        selectedPredictionId = null;
        restoreDialog.close();
        render();
        notify(persisted ? "検証ログを復元しました" : "この画面に検証ログを復元しました");
      } catch (error) {
        restorePreview.textContent = error.message;
      }
    });

    reloadFromDisk();
    render();
  };
})();
