(function () {
  "use strict";

  const storageKey = "trick_logic_race_snapshots_v1";

  window.installRaceSnapshots = function installRaceSnapshots(getBoard) {
    const get = id => document.getElementById(id);
    const before = get("snapshotBefore");
    const after = get("snapshotAfter");
    const status = get("snapshotStatus");
    const comparison = get("snapshotComparison");
    const remove = get("deleteSnapshot");
    const node = (tag, text) => {
      const element = document.createElement(tag);
      element.textContent = text;
      return element;
    };
    const signed = value => (Math.abs(value) < 0.005 ? "0.00" : (value > 0 ? "+" : "") + value.toFixed(2));
    const identity = board => JSON.stringify([
      board.raceTitle.trim(), board.raceConditions.date, board.raceConditions.venue, board.raceConditions.raceNumber,
      board.horses.map(horse => [horse.num, horse.name]).sort(([a], [b]) => a - b)
    ]);

    function read() {
      const entries = JSON.parse(localStorage.getItem(storageKey) || "[]");
      if (!Array.isArray(entries)) throw new Error("保存データの形式を確認してください。");
      return entries;
    }

    function compare(entries) {
      const left = entries.find(item => item.id === before.value);
      const right = entries.find(item => item.id === after.value);
      remove.disabled = !right;
      comparison.replaceChildren();
      if (!left || !right || left.id === right.id) {
        comparison.textContent = "保存した異なる2時点を選ぶと比較できます。";
        return;
      }
      if (identity(left.board) !== identity(right.board)) {
        comparison.textContent = "レース情報と出走馬一覧が一致する2時点を選んでください。";
        return;
      }
      const label = node("p", left.label + " → " + right.label + " ｜ " + right.board.raceTitle);
      const list = node("ul", "");
      list.className = "snapshot-comparison-list";
      const prior = new Map(left.board.horses.map((horse, i) => [horse.num, { horse, win: left.wins[i] }]));
      right.board.horses.forEach((horse, i) => {
        const old = prior.get(horse.num);
        const win = right.wins[i];
        const line = node("li", "");
        const stat = node("dl", "");
        const values = [
          ["独自勝率", old.win.toFixed(2) + "% → " + win.toFixed(2) + "%", signed(win - old.win) + " pp"],
          ["単勝オッズ", old.horse.odds + "倍 → " + horse.odds + "倍", signed((horse.odds / old.horse.odds - 1) * 100) + "%"]
        ];
        for (const [title, change, delta] of values) {
          const value = node("dd", change + " ");
          value.append(node("strong", delta));
          stat.append(node("dt", title), value);
        }
        line.append(node("strong", horse.num + "番 " + horse.name), stat);
        list.append(line);
      });
      comparison.append(label, list);
    }

    function refresh(entries, from = before.value, to = after.value) {
      for (const select of [before, after]) {
        select.replaceChildren(new Option("選択してください", ""));
        entries.forEach(item => select.add(new Option(
          item.label + " ｜ " + item.board.raceTitle + " ｜ " + new Date(item.savedAt).toLocaleString("ja-JP"), item.id
        )));
      }
      before.value = entries.some(item => item.id === from) ? from : "";
      after.value = entries.some(item => item.id === to) ? to : "";
      compare(entries);
    }

    function run(action) {
      try { action(read()); }
      catch (error) { status.textContent = "スナップショットを処理できません。 " + error.message; }
    }

    get("snapshotForm").addEventListener("submit", event => {
      event.preventDefault();
      const input = get("snapshotLabel");
      const label = input.value.trim();
      if (!label) {
        status.textContent = "時点ラベルを入力してください。";
        return;
      }
      const { state, allocation, combo } = getBoard();
      if (allocation.problem) {
        status.textContent = allocation.problem;
        return;
      }
      run(entries => {
        const board = window.EVShare.buildBoard(state, { combo });
        const item = { id: crypto.randomUUID(), savedAt: new Date().toISOString(), label, board,
          wins: allocation.rows.map(row => row.effective) };
        const previous = entries.findLast(existing => identity(existing.board) === identity(board));
        const next = [...entries, item];
        localStorage.setItem(storageKey, JSON.stringify(next));
        refresh(next, previous?.id, item.id);
        status.textContent = "「" + label + "」を保存しました。";
        input.value = "";
      });
    });

    before.addEventListener("change", () => run(compare));
    after.addEventListener("change", () => run(compare));
    remove.addEventListener("click", () => run(entries => {
      const target = entries.find(item => item.id === after.value);
      if (!target || !window.confirm("「" + target.label + "」を削除しますか？")) return;
      const next = entries.filter(item => item.id !== target.id);
      localStorage.setItem(storageKey, JSON.stringify(next));
      refresh(next);
      status.textContent = "「" + target.label + "」を削除しました。";
    }));
    window.addEventListener("storage", event => {
      if (event.key === storageKey) run(refresh);
    });
    run(refresh);
  };
})();
