#!/usr/bin/env python3
"""Mechanické kroky kolem článků Profi Farmář (Profifarmar API).

Píše Sonnet, tenhle skript jen kontroluje a odesílá. Klíč AI_API_KEY se čte
výhradně z prostředí (na Windows i z User scope v registru), nikdy se nevypisuje.

  python clanky.py check
  python clanky.py titles [--grep SLOVO] [--status published|draft|all]
  python clanky.py validate DAVKA.json
  python clanky.py post DAVKA.json [--dry-run]     # založí články jako DRAFT
  python clanky.py list [--status draft] [--no-cover] [--category N]
  python clanky.py get ID
  python clanky.py put ID pole=hodnota [...] [--dry-run]
  python clanky.py delete ID [--dry-run]

PF_DRY_RUN=1 vynutí --dry-run u post/put/delete.

Formát DAVKA.json: {"clanky": [{"title", "perex", "meta_title", "meta_description",
"body", "category_id", "tags": [..]}]}. Status se nezadává, POST je vždy draft.
"""
from __future__ import annotations

import argparse
import html
import json
import os
import re
import sys
import unicodedata
import urllib.error
import urllib.request
from datetime import datetime
from pathlib import Path

API = "https://profifarmar.cz/api/webhook.php"
TIMEOUT = 60
KATEGORIE = {1: "ROSTLINNÁ VÝROBA", 2: "ŽIVOČIŠNÁ VÝROBA", 3: "TECHNIKA", 4: "LEGISLATIVA",
             5: "TRHY & CENY", 6: "AGROEKOLOGIE"}
PUT_POLE = {"title", "perex", "body", "category_id", "tags", "status", "meta_title",
            "meta_description", "cover_image_url", "cover_image_alt"}
DRY_ENV = os.environ.get("PF_DRY_RUN") == "1"


def log(msg: str) -> None:
    print(msg, flush=True)


def die(msg: str, code: int = 1) -> None:
    log(f"[CLANKY] CHYBA: {msg}")
    sys.exit(code)


def token() -> str:
    t = os.environ.get("AI_API_KEY", "")
    if not t and sys.platform == "win32":
        try:
            import winreg  # type: ignore
            with winreg.OpenKey(winreg.HKEY_CURRENT_USER, "Environment") as k:
                t = winreg.QueryValueEx(k, "AI_API_KEY")[0]
        except OSError:
            t = ""
    if not t:
        die("AI_API_KEY není nastavena. Viz SECRETS.md.", 3)
    return t


def http(method: str, url: str, payload: dict | None = None) -> tuple[int, object]:
    data = json.dumps(payload, ensure_ascii=True).encode() if payload is not None else None
    headers = {"Authorization": f"Bearer {token()}", "Accept": "application/json",
               "User-Agent": "profifarmar-skill/1.0"}
    if data is not None:
        headers["Content-Type"] = "application/json; charset=utf-8"
    req = urllib.request.Request(url, data=data, headers=headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=TIMEOUT) as r:
            raw = r.read().decode("utf-8", "replace")
            status = r.status
    except urllib.error.HTTPError as e:
        raw, status = e.read().decode("utf-8", "replace"), e.code
    except urllib.error.URLError as e:
        die(f"API nedostupné: {e.reason}", 4)
    try:
        return status, json.loads(raw)
    except json.JSONDecodeError:
        return status, raw[:300]


def all_articles() -> list[dict]:
    status, data = http("GET", f"{API}?limit=10000")  # bez limitu vrací API jen 100 kusů
    if status == 401:
        die("API odmítlo AI_API_KEY (HTTP 401).", 3)
    if status != 200 or not isinstance(data, dict):
        die(f"GET skončil HTTP {status}: {data}", 4)
    return data.get("data") or []


def kat(x: dict) -> str:
    try:
        return KATEGORIE.get(int(x.get("category_id") or 0), "?")
    except (TypeError, ValueError):
        return "?"


def norm(text: str) -> str:
    t = unicodedata.normalize("NFD", (text or "").lower())
    t = "".join(ch for ch in t if unicodedata.category(ch) != "Mn")
    return re.sub(r"[^a-z0-9 ]+", " ", t)


STOP = set("a i v ve na do z ze s se o u k ke pro po za je jsou jak co ktery ktera ktere to by".split())


def words(text: str) -> set[str]:
    return {w for w in norm(text).split() if len(w) > 2 and w not in STOP}


def similarity(a: str, b: str) -> float:
    wa, wb = words(a), words(b)
    return len(wa & wb) / max(1, min(len(wa), len(wb))) if wa and wb else 0.0


def strip_tags(s: str) -> str:
    return html.unescape(re.sub(r"<[^>]+>", " ", s or ""))


# ---------- validace ----------
def check_article(a: dict, idx: int) -> tuple[list[str], list[str]]:
    err, warn = [], []
    p = f"článek {idx}"
    for f in ("title", "perex", "meta_title", "meta_description", "body", "category_id"):
        if not a.get(f):
            err.append(f"{p}: chybí pole {f}")
    if err:
        return err, warn
    title, perex, mt, md, body = (a[k].strip() for k in ("title", "perex", "meta_title", "meta_description", "body"))
    if title.endswith("?"):
        err.append(f"{p}: titulek nesmí být otázka")
    if len(title) > 110:
        warn.append(f"{p}: titulek má {len(title)} znaků, je dlouhý")
    if re.search(r"<[^>]+>", perex):
        err.append(f"{p}: perex obsahuje HTML")
    if len(perex) > 300:
        err.append(f"{p}: perex má {len(perex)} znaků (max 300)")
    if len(mt) > 60:
        err.append(f"{p}: meta_title má {len(mt)} znaků (max 60)")
    if not 150 <= len(md) <= 160:
        err.append(f"{p}: meta_description má {len(md)} znaků (má být 150 až 160)")
    if norm(md) == norm(perex):
        err.append(f"{p}: meta_description je opsaný perex")
    if not body.startswith("<h2>"):
        err.append(f"{p}: body musí začínat <h2> (ne perexem)")
    if re.search(r"(^|\n)\s*#{1,6}\s|\*\*|(?<![\w<])\*[^*\n]+\*", body):
        err.append(f"{p}: body obsahuje markdown (##, **, *kurzíva*)")
    if body.count("<h2>") < 2:
        err.append(f"{p}: body potřebuje aspoň 2 podnadpisy <h2>")
    if "<p>" not in body:
        err.append(f"{p}: body nemá odstavce <p>")
    if not re.search(r'<a href="https?://', body):
        err.append(f"{p}: chybí klikatelné zdroje <a href=\"https://...\">")
    else:
        domeny = {re.sub(r"^www\.", "", d) for d in re.findall(r'<a href="https?://([^/"]+)', body)}
        if len(domeny) < 2:
            err.append(f"{p}: zdroje jen z 1 webu ({', '.join(domeny)}), potřeba aspoň 2 různé, ideálně výrobce nebo úřad")
        elif len(domeny) < 3:
            warn.append(f"{p}: zdroje ze 2 webů, skill chce 3 nezávislé")
    n = len(strip_tags(body).split())
    if not 200 <= n <= 450:
        err.append(f"{p}: body má {n} slov (má být 200 až 400)")
    if norm(perex)[:80] and norm(perex)[:80] in norm(strip_tags(body)):
        err.append(f"{p}: perex se opakuje v body")
    if re.search(r"\b20\d\d-\d\d-\d\d\b|\b\d{1,2}\. ?\d{1,2}\. ?20\d\d\b", strip_tags(body)[:120]):
        warn.append(f"{p}: na začátku body je datum, CMS ho doplňuje samo")
    for name, val in (("title", title), ("perex", perex), ("meta_title", mt), ("meta_description", md), ("body", body)):
        if "—" in val or "–" in val:
            err.append(f"{p}: {name} obsahuje dlouhou pomlčku, použij - nebo přeformuluj")
        if "ProfiFarmář" in val:
            err.append(f"{p}: {name} píše ProfiFarmář, správně Profi Farmář")
    try:
        if int(a["category_id"]) not in KATEGORIE:
            err.append(f"{p}: category_id musí být 1 až 6")
    except (TypeError, ValueError):
        err.append(f"{p}: category_id není číslo")
    tags = a.get("tags") or []
    if not isinstance(tags, list) or not 2 <= len(tags) <= 8:
        warn.append(f"{p}: tags má být seznam 2 až 8 štítků")
    return err, warn


def validate_batch(batch: dict, existing: list[dict] | None) -> tuple[list[str], list[str]]:
    clanky = batch.get("clanky") if isinstance(batch, dict) else None
    if not clanky:
        return ["soubor nemá pole clanky se seznamem článků"], []
    err, warn = [], []
    for i, a in enumerate(clanky, 1):
        e, w = check_article(a, i)
        err += e
        warn += w
    from collections import Counter
    for k, n in Counter(str(a.get("category_id")) for a in clanky).items():
        if n > 2:
            warn.append(f"{n} články ve stejné kategorii {k}, dávka má být pestřejší")
    mts = [norm(a.get("meta_title", "")) for a in clanky]
    for i in range(len(clanky)):
        for j in range(i + 1, len(clanky)):
            if similarity(clanky[i].get("title", ""), clanky[j].get("title", "")) >= 0.6 or mts[i] == mts[j]:
                err.append(f"článek {i + 1} a {j + 1}: skoro stejné téma nebo meta_title")
    if existing is not None:
        for i, a in enumerate(clanky, 1):
            for ex in existing:
                if ex.get("status") == "deleted":
                    continue
                s = similarity(a.get("title", ""), ex.get("title", ""))
                if norm(a.get("title", "")) == norm(ex.get("title", "")):
                    err.append(f"článek {i}: titulek už na webu je ({ex.get('status')}): {ex.get('title')}")
                elif s >= 0.6:
                    warn.append(f"článek {i}: podobný existujícímu ({ex.get('status')}, shoda {s:.0%}): {ex.get('title')}")
                if ex.get("meta_title") and norm(ex["meta_title"]) == norm(a.get("meta_title", "")):
                    err.append(f"článek {i}: meta_title už má článek {ex.get('title')}")
    return err, warn


def load_batch(path: str) -> dict:
    try:
        return json.loads(Path(path).read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as e:
        die(f"nejde načíst {path}: {e}", 2)
    return {}


def print_result(err: list[str], warn: list[str]) -> None:
    for w in warn:
        log(f"  VAROVÁNÍ {w}")
    for e in err:
        log(f"  CHYBA {e}")
    log(f"Výsledek: {len(err)} chyb, {len(warn)} varování")


def write_markdown(batch: dict, out_dir: Path) -> Path:
    out_dir.mkdir(parents=True, exist_ok=True)
    path = out_dir / f"Články_{datetime.now():%d_%m_%Y}.md"
    parts = []
    for i, a in enumerate(batch["clanky"], 1):
        parts.append(f"---ČLÁNEK {i}---\n*{a['title']}*\n\nPEREX: {a['perex']}\n\nMETA_TITLE: {a['meta_title']}\n"
                     f"META_DESCRIPTION: {a['meta_description']}\nKATEGORIE: {a['category_id']} | TAGY: {', '.join(a.get('tags') or [])}\n\n"
                     f"{a['body']}\n---KONEC ČLÁNKU {i}---")
    path.write_text("\n\n".join(parts) + "\n", encoding="utf-8")
    return path


# ---------- příkazy ----------
def cmd_check(_a) -> int:
    status, data = http("GET", f"{API}?limit=1")
    if status == 401:
        die("API odmítlo AI_API_KEY (HTTP 401).", 3)
    log(f"AI_API_KEY OK, API odpovídá HTTP {status}")
    return 0 if status == 200 else 4


def cmd_titles(a) -> int:
    arts = all_articles()
    if a.status != "all":
        arts = [x for x in arts if x.get("status") == a.status]
    if a.grep:
        g = norm(a.grep)
        arts = [x for x in arts if g in norm(x.get("title", "") + " " + (x.get("perex") or ""))]
    for x in sorted(arts, key=lambda x: x.get("title", "")):
        log(f"{x.get('status', '?')[:5]:5} | {kat(x)[:10]:10} | {x.get('title')}")
    log(f"--- CELKEM: {len(arts)} ---")
    return 0


def cmd_validate(a) -> int:
    batch = load_batch(a.file)
    err, warn = validate_batch(batch, all_articles())
    print_result(err, warn)
    return 0 if not err else 2


def cmd_post(a) -> int:
    dry = a.dry_run or DRY_ENV
    batch = load_batch(a.file)
    existing = all_articles()
    err, warn = validate_batch(batch, existing)
    print_result(err, warn)
    if err:
        log("[CLANKY] Nic jsem neodeslal, nejdřív oprav chyby.")
        return 2
    md = write_markdown(batch, Path(a.out))
    log(f"Kopie dávky: {md}")
    if dry:
        log(f"[dry-run] nic jsem neodeslal ({len(batch['clanky'])} článků by šlo jako draft)")
        print("RESULT " + json.dumps({"ok": True, "dry_run": True, "ids": [], "file": str(md)}, ensure_ascii=False))
        return 0
    ids, problems = [], []
    for i, c in enumerate(batch["clanky"], 1):
        payload = {k: c[k] for k in ("title", "perex", "body", "meta_title", "meta_description", "tags") if k in c}
        payload["category_id"] = int(c["category_id"])
        payload["status"] = "draft"
        status, data = http("POST", API, payload)
        if status == 200 and isinstance(data, dict) and data.get("success"):
            ids.append(data.get("id"))
            log(f"  článek {i}: draft {data.get('id')} {data.get('url', '')}")
        else:
            hint = " (asi existuje stejný slug, změň titulek)" if status == 500 else ""
            problems.append(f"článek {i}: POST HTTP {status}{hint}: {str(data)[:200]}")
            log(f"  [CLANKY] WARN {problems[-1]}")
    after = {x.get("id"): x for x in all_articles()}
    for i in ids:
        x = after.get(i)
        if not x or x.get("status") != "draft":
            problems.append(f"{i}: po POST není v API jako draft")
    print("RESULT " + json.dumps({"ok": not problems, "dry_run": False, "ids": ids, "problems": problems,
                                  "file": str(md)}, ensure_ascii=False))
    return 0 if not problems else 2


def cmd_list(a) -> int:
    arts = all_articles()
    if a.status:
        arts = [x for x in arts if x.get("status") == a.status]
    if a.no_cover:
        arts = [x for x in arts if not x.get("cover_image_url")]
    if a.category:
        arts = [x for x in arts if str(x.get("category_id")) == str(a.category)]
    for x in arts:
        log(f"{x.get('id')} | {x.get('status')} | {kat(x)} | "
            f"{'cover' if x.get('cover_image_url') else 'BEZ COVERU'} | {x.get('title')}")
    log(f"--- CELKEM: {len(arts)} ---")
    return 0


def find(aid: str) -> dict:
    for x in all_articles():
        if x.get("id") == aid:
            return x
    die(f"článek {aid} v API není", 2)
    return {}


def cmd_get(a) -> int:
    print(json.dumps(find(a.id), ensure_ascii=False, indent=2))
    return 0


def cmd_put(a) -> int:
    dry = a.dry_run or DRY_ENV
    payload: dict = {"id": a.id}
    for kv in a.fields:
        if "=" not in kv:
            die(f"pole zadej jako pole=hodnota, ne {kv}", 2)
        k, v = kv.split("=", 1)
        if k not in PUT_POLE:
            die(f"pole {k} API nezná (povolené: {', '.join(sorted(PUT_POLE))}); jinak by tiše nic nezapsalo", 2)
        payload[k] = int(v) if k == "category_id" else (json.loads(v) if k == "tags" else v)
    cur = find(a.id)
    if payload.get("status") == "published" and not (payload.get("cover_image_url") or cur.get("cover_image_url")):
        die("článek nemá cover_image_url, bez obrázku se NIKDY nepublikuje", 2)
    if dry:
        log(f"[dry-run] PUT {json.dumps(payload, ensure_ascii=False)[:300]}")
        return 0
    status, data = http("PUT", API, payload)
    msg = data.get("message", "") if isinstance(data, dict) else str(data)
    if status != 200 or "Nebyly provedeny" in msg:
        die(f"PUT nic nezapsal (HTTP {status}): {msg}", 2)
    log(f"PUT OK: {msg}")
    return 0


def cmd_delete(a) -> int:
    x = find(a.id)
    if a.dry_run or DRY_ENV:
        log(f"[dry-run] smazal bych: {x.get('title')}")
        return 0
    status, data = http("DELETE", API, {"id": a.id})
    log(f"DELETE HTTP {status}: {data}")
    return 0 if status == 200 else 2


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="cmd", required=True)
    sub.add_parser("check").set_defaults(fn=cmd_check)
    p = sub.add_parser("titles"); p.add_argument("--grep"); p.add_argument("--status", default="all"); p.set_defaults(fn=cmd_titles)
    p = sub.add_parser("validate"); p.add_argument("file"); p.set_defaults(fn=cmd_validate)
    p = sub.add_parser("post"); p.add_argument("file"); p.add_argument("--dry-run", action="store_true")
    p.add_argument("--out", default="clanky-out"); p.set_defaults(fn=cmd_post)
    p = sub.add_parser("list"); p.add_argument("--status"); p.add_argument("--no-cover", action="store_true")
    p.add_argument("--category", type=int); p.set_defaults(fn=cmd_list)
    p = sub.add_parser("get"); p.add_argument("id"); p.set_defaults(fn=cmd_get)
    p = sub.add_parser("put"); p.add_argument("id"); p.add_argument("fields", nargs="+"); p.add_argument("--dry-run", action="store_true"); p.set_defaults(fn=cmd_put)
    p = sub.add_parser("delete"); p.add_argument("id"); p.add_argument("--dry-run", action="store_true"); p.set_defaults(fn=cmd_delete)
    a = ap.parse_args()
    return a.fn(a)


if __name__ == "__main__":
    sys.exit(main())
