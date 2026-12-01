import os, re, json, time, urllib.request
from html import unescape
from datetime import datetime, timezone, timedelta

JST = timezone(timedelta(hours=9))
HEADERS = {"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124.0.0.0 Safari/537.36"}
BASE_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
OUT_JSON = os.path.join(BASE_DIR, "apps", "amadeji-tactics", "data", "latest_race.json")
PRE_RANK_JSON = os.path.join(BASE_DIR, "01_engine_logic", "data", "pre_ranks.json")

PLACE_MAP = {"01":"札幌","02":"函館","03":"福島","04":"新潟","05":"東京","06":"中山","07":"中京","08":"京都","09":"阪神","10":"小倉"}

def clean_html(s):
    return re.sub(r"\s+", " ", unescape(re.sub(r"<[^>]+>", "", s))).strip()

def fetch_html(url, encoding="utf-8"):
    req = urllib.request.Request(url, headers=HEADERS)
    with urllib.request.urlopen(req, timeout=15) as res:
        return res.read().decode(encoding, errors="replace")

def load_pre_ranks():
    if os.path.exists(PRE_RANK_JSON):
        try:
            with open(PRE_RANK_JSON, "r", encoding="utf-8") as f:
                return json.load(f)
        except Exception:
            pass
    return {"horses": {}, "jockeys": {}}

def find_target_kaisai(now):
    if os.environ.get("TARGET_DATE"):
        d = os.environ.get("TARGET_DATE")
        url = f"https://race.netkeiba.com/top/race_list_sub.html?kaisai_date={d}"
        ids = list(dict.fromkeys(re.findall(r"race_id=(\d{12})", fetch_html(url, "utf-8"))))
        return [(d, ids)] if ids else []
    found = []
    for offset in range(0, 7):
        cand = (now + timedelta(days=offset)).strftime("%Y%m%d")
        url = f"https://race.netkeiba.com/top/race_list_sub.html?kaisai_date={cand}"
        ids = list(dict.fromkeys(re.findall(r"race_id=(\d{12})", fetch_html(url, "utf-8"))))
        if ids:
            found.append((cand, ids))
            if len(found) >= 2:
                break
    return found

def parse_race(race_id, date_str, pre_ranks):
    url = f"https://race.netkeiba.com/race/shutuba.html?race_id={race_id}"
    html = fetch_html(url, "utf-8")
    place = PLACE_MAP.get(race_id[4:6], "")
    rnum = int(race_id[-2:])
    md_lbl = f"{int(date_str[4:6])}/{int(date_str[6:8])}"
    tm_name = re.search(r'class="RaceName"[^>]*>(.*?)</', html, re.S)
    raw_title = clean_html(tm_name.group(1)) if tm_name else f"{rnum}R"
    race_name = f"{place}{rnum}R {raw_title}"

    tm_data = re.search(r'class="RaceData01"[^>]*>(.*?)</div>', html, re.S)
    raw_data = clean_html(tm_data.group(1)) if tm_data else ""
    t_match = re.search(r"(\d{1,2}:\d{2})", raw_data)
    r_time = f"{md_lbl} {t_match.group(1)}" if t_match else f"{md_lbl} 15:00"
    c_match = re.search(r"([芝ダ障]\d+m)", raw_data)
    course = f"{place} {c_match.group(1)}" if c_match else f"{place} {raw_data[:14]}"

    horses = []
    rows = re.findall(r'<tr[^>]*class="[^"]*(?:HorseList|Horse_Info)[^"]*"[^>]*>(.*?)</tr>', html, re.S)
    if not rows:
        rows = re.findall(r'<tr[^>]*>(.*?)</tr>', html, re.S)

    has_odds = False
    for tr in rows:
        name_m = re.search(r'class="HorseName"[^>]*>.*?<a[^>]*>(.*?)</a>', tr, re.S) or re.search(r'href="[^"]*/horse/\d+[^"]*"[^>]*>(.*?)</a>', tr, re.S)
        if not name_m:
            continue
        name = clean_html(name_m.group(1))
        if not name or len(name) > 15:
            continue
        uma_m = re.search(r'class="Umaban[^"]*"[^>]*>(\d+)<', tr)
        umaban = int(uma_m.group(1)) if uma_m else len(horses) + 1
        jk_m = re.search(r'class="Jockey"[^>]*>.*?<a[^>]*>(.*?)</a>', tr, re.S) or re.search(r'href="[^"]*/jockey/[^"]*"[^>]*>(.*?)</a>', tr, re.S)
        jockey = clean_html(jk_m.group(1)) if jk_m else "未定"
        odds_m = re.search(r'id="odds-[^"]*"[^>]*>([\d\.]+)<', tr)
        if odds_m:
            has_odds = True
        try:
            odds_win = float(odds_m.group(1)) if odds_m else round(4.5 + len(horses) * 2.3, 1)
        except Exception:
            odds_win = round(4.5 + len(horses) * 2.3, 1)
        odds_place = round(max(1.1, 1.0 + (odds_win - 1.0) * 0.24), 1)

        h_meta = pre_ranks.get("horses", {}).get(name, {})
        j_meta = pre_ranks.get("jockeys", {}).get(jockey, {})
        tags = list(dict.fromkeys(h_meta.get("tags", []) + j_meta.get("tags", [])))
        horses.append({
            "umaban": umaban,
            "name": name,
            "jockey": jockey,
            "odds_win": odds_win,
            "odds_place": odds_place,
            "course_rank": h_meta.get("course_rank", "B"),
            "jockey_rank": j_meta.get("jockey_rank", "B"),
            "tags": tags
        })

    uniq = []
    seen = set()
    for h in horses:
        if h["name"] not in seen:
            seen.add(h["name"])
            uniq.append(h)
    if len(uniq) > 18:
        uniq = uniq[:18]
    if len(uniq) < 2:
        return None

    r_tags = [md_lbl, "オッズ確定" if has_odds else "枠順/登録段階"]
    if len([h for h in uniq if h["odds_win"] <= 5.0]) >= 3:
        r_tags.append("混戦")
    return {
        "race_id": race_id,
        "place": place,
        "race_name": race_name,
        "course": course,
        "time": r_time,
        "race_tags": r_tags,
        "horses": uniq
    }

def main():
    now = datetime.now(JST)
    pre_ranks = load_pre_ranks()
    kaisai_list = find_target_kaisai(now)
    print(f"[{now.isoformat()}] Found kaisai dates: {[d for d, _ in kaisai_list]}")

    races = []
    for d_str, rids in kaisai_list:
        for rid in rids:
            try:
                rdata = parse_race(rid, d_str, pre_ranks)
                if rdata:
                    races.append(rdata)
                time.sleep(0.2)
            except Exception as e:
                print(f"Skip {rid}: {e}")

    if not races:
        print("No races parsed. Keeping existing JSON.")
        return

    payload = {
        "updated_at": now.strftime("%Y-%m-%d %H:%M JST"),
        "target_dates": [d for d, _ in kaisai_list],
        "total_races": len(races),
        "races": races
    }
    os.makedirs(os.path.dirname(OUT_JSON), exist_ok=True)
    with open(OUT_JSON, "w", encoding="utf-8") as f:
        json.dump(payload, f, ensure_ascii=False, indent=2)
    print(f"SUCCESS: Saved {len(races)} races to {OUT_JSON}")

if __name__ == "__main__":
    main()

# === RESULT_ENRICH_START ===
import json
import os
import re
import sys
import time
from datetime import datetime
from urllib.request import Request, urlopen
from bs4 import BeautifulSoup

BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
JSON_PATH = os.path.join(os.path.dirname(BASE_DIR), "apps", "amadeji-tactics", "data", "latest_race.json") if os.path.exists(os.path.join(os.path.dirname(BASE_DIR), "apps", "amadeji-tactics", "data", "latest_race.json")) else os.path.join(BASE_DIR, "data", "latest_race.json")
HEADERS = {"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36"}

def fetch_html(url):
    req = Request(url, headers=HEADERS)
    with urlopen(req, timeout=15) as res:
        raw = res.read()
        for enc in ("euc-jp", "utf-8", "cp932"):
            try:
                return raw.decode(enc)
            except UnicodeDecodeError:
                continue
        return raw.decode("utf-8", errors="ignore")

def parse_int_list(text):
    return [int(x) for x in re.findall(r"\d+", text)]

def parse_yen_list(text):
    cleaned = text.replace(",", "")
    return [int(x) for x in re.findall(r"\d+", cleaned)]

def fetch_race_result(race_id):
    if not re.match(r"^\d{12}$", str(race_id)):
        return None
    url = f"https://race.netkeiba.com/race/result.html?race_id={race_id}"
    try:
        html = fetch_html(url)
    except Exception:
        return None
    soup = BeautifulSoup(html, "html.parser")
    top3 = []
    for tr in soup.select("table.RaceTable01 tr, table#All_Result_Table tr"):
        rank_td = tr.select_one("td.Result_Num, td:first-child")
        uma_td = tr.select_one("td.Num.Txt_C, td.UmaBan")
        if not rank_td or not uma_td:
            continue
        rk_txt = rank_td.get_text(strip=True)
        uma_txt = uma_td.get_text(strip=True)
        if rk_txt in ("1", "2", "3") and uma_txt.isdigit():
            uma_num = int(uma_txt)
            if uma_num not in top3:
                top3.append(uma_num)
        if len(top3) == 3:
            break
    if len(top3) < 3:
        return None

    payouts = {"win": 0, "place": [], "quinella": 0, "wide": []}
    for tr in soup.select("table.Payout_Detail_Table tr"):
        th = tr.select_one("th")
        if not th:
            continue
        kind = th.get_text(strip=True)
        tds = tr.select("td")
        if len(tds) < 2:
            continue
        comb_txt = tds[0].get_text("\n", strip=True)
        pay_txt = tds[1].get_text("\n", strip=True)
        yens = parse_yen_list(pay_txt)
        if kind == "単勝" and yens:
            payouts["win"] = yens[0]
        elif kind == "複勝" and yens:
            payouts["place"] = yens[:3]
        elif kind == "馬連" and yens:
            payouts["quinella"] = yens[0]
        elif kind == "ワイド" and yens:
            comb_lines = [c.strip() for c in comb_txt.splitlines() if c.strip()]
            for idx, y in enumerate(yens):
                c_lbl = comb_lines[idx] if idx < len(comb_lines) else ""
                c_lbl = re.sub(r"\s+", "-", c_lbl)
                payouts["wide"].append(f"{c_lbl} : {y:,}円" if c_lbl else f"{y:,}円")

    return {"top3": top3, "payouts": payouts}

def enrich_results_in_json():
    if not os.path.exists(JSON_PATH):
        print("latest_race.json not found")
        return
    with open(JSON_PATH, "r", encoding="utf-8") as f:
        data = json.load(f)
    races = data.get("races", []) if isinstance(data, dict) else (data if isinstance(data, list) else [])
    updated = 0
    for r in races:
        rid = str(r.get("race_id", ""))
        if r.get("result") and len(r["result"].get("top3", [])) == 3:
            continue
        res = fetch_race_result(rid)
        if res:
            r["result"] = res
            updated += 1
            print("[RESULT OK]", rid, r.get("race_name", ""), "->", res.get("top3"))
        time.sleep(0.4)
    if isinstance(data, dict):
        data["updated_at"] = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
        data["races"] = races
    with open(JSON_PATH, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, indent=2)
    print(f"Done. Newly settled races: {updated}")

if __name__ == "__main__":
    try:
        enrich_results_in_json()
    except Exception as _e:
        print("[WARN] result enrich skipped:", _e)
