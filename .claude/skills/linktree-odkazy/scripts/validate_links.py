#!/usr/bin/env python3
"""Validace public/links.json pro linktree Profi Farmáře.
Použití: validate_links.py cesta/links.json [--check-urls]"""
import json, sys, urllib.request, urllib.error

def fail(msg): print("CHYBA:", msg); sys.exit(1)

def main():
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    if not args: fail("chybí cesta k links.json")
    try: d = json.load(open(args[0], encoding="utf-8"))
    except Exception as e: fail(f"neplatný JSON: {e}")
    errs, urls = [], []
    for k in ("name", "tagline", "feed", "articleCount", "main", "tools", "channels"):
        if k not in d: errs.append(f"chybí klíč '{k}'")
    if errs: fail("; ".join(errs))
    if not isinstance(d["articleCount"], int) or not 1 <= d["articleCount"] <= 10: errs.append("articleCount musí být 1-10")
    def item(path, o, need):
        if not isinstance(o, dict): errs.append(f"{path}: není objekt"); return
        for k in need:
            if not str(o.get(k, "")).strip(): errs.append(f"{path}: chybí '{k}'")
        u = o.get("url", "")
        if u:
            if not u.startswith("https://"): errs.append(f"{path}: URL musí začínat https:// ({u})")
            urls.append((path, u))
    pa = d.get("pinnedArticles", [])
    if not isinstance(pa, list) or not all(isinstance(x, str) and x.strip() for x in pa): errs.append("pinnedArticles musí být seznam textů (slug nebo URL článku)")
    elif len(pa) > 10: errs.append("pinnedArticles: nejvýš 10 článků")
    elif pa and "--check-urls" in sys.argv:
        try:
            import re
            api = d.get("articlesApi", "https://profifarmar.cz/api/clanky.php")
            allsl = {a["slug"] for a in json.load(urllib.request.urlopen(api + "?limit=500", timeout=30))["data"]}
            for x in pa:
                sl = re.sub(r"[/?#].*$", "", re.sub(r"^https?://[^/]+/clanek/", "", x.strip()))
                print(("  ok  článek " if sl in allsl else "  !!  článek NEEXISTUJE (bude přeskočen) ") + sl[:70])
        except Exception as e: print("VAROVÁNÍ: články se nepodařilo ověřit:", str(e)[:60])
    item("main", d["main"], ("title", "url"))
    for i, t in enumerate(d["tools"]): item(f"tools[{i}]", t, ("title", "url"))
    ids = set()
    for i, c in enumerate(d["channels"]):
        item(f"channels[{i}]", c, ("id", "title", "url"))
        if c.get("id") in ids: errs.append(f"channels[{i}]: duplicitní id '{c.get('id')}'")
        ids.add(c.get("id"))
        if c.get("id") not in ("instagram", "youtube", "facebook", "tiktok"):
            print(f"VAROVÁNÍ: channels[{i}] id '{c.get('id')}' nemá ikonu v public/app.js")
    seen = {}
    for p, u in urls:
        if u in seen: errs.append(f"{p}: duplicitní URL jako {seen[u]}")
        seen[u] = p
    if errs: fail("; ".join(errs))
    print(f"OK: struktura platná ({len(urls)} odkazů)")
    if "--check-urls" in sys.argv:
        bad = 0
        for p, u in urls:
            try:
                r = urllib.request.urlopen(urllib.request.Request(u, headers={"User-Agent": "Mozilla/5.0"}), timeout=20); code = r.status
            except urllib.error.HTTPError as e: code = e.code
            except Exception as e: code = str(e)[:40]
            ok = isinstance(code, int) and code < 400
            if not ok: bad += 1
            print(("  ok  " if ok else "  !!  ") + f"{code} {p} {u[:80]}")
        if bad: print(f"VAROVÁNÍ: {bad} URL nevrátilo 2xx/3xx (sociální sítě často blokují boty, ověř ručně)")
main()
