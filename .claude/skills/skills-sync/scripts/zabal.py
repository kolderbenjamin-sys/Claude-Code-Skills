#!/usr/bin/env python3
"""Zabalí skilly z repa do zipů pro ruční upload na claude.ai (Customize -> Skills).

  python3 zabal.py agro-journalist agro-publisher [--out DIR]
  python3 zabal.py --zmenene [--out DIR]     # všechny, které se liší od účtu (podle skills_diff)

Vynechá __pycache__, *.pyc a soubory .DS_Store. Před zabalením zkontroluje frontmatter
(description max 1024 znaků, jen povolená pole), jinak upload na claude.ai selže.
"""
from __future__ import annotations

import argparse
import json
import re
import subprocess
import sys
import zipfile
from pathlib import Path

REPO = Path(__file__).resolve().parents[4]
SKILLS = REPO / ".claude" / "skills"
POVOLENA = {"name", "description", "license", "compatibility", "metadata", "allowed-tools"}


def kontrola(skill: Path) -> list[str]:
    import yaml  # type: ignore
    text = (skill / "SKILL.md").read_text(encoding="utf-8")
    m = re.match(r"^---\n(.*?)\n---\n", text, re.S)
    if not m:
        return ["chybí frontmatter"]
    try:
        fm = yaml.safe_load(m.group(1)) or {}
    except yaml.YAMLError as e:
        return [f"frontmatter není platný YAML: {str(e).splitlines()[0]}"]
    chyby = []
    if len((fm.get("description") or "").strip()) > 1024:
        chyby.append("description přes 1024 znaků")
    if set(fm) - POVOLENA:
        chyby.append(f"nepovolená pole {set(fm) - POVOLENA}")
    if fm.get("name") != skill.name:
        chyby.append(f"name {fm.get('name')} neodpovídá složce")
    return chyby


def zmenene() -> list[str]:
    out = subprocess.run([sys.executable, str(Path(__file__).with_name("skills_diff.py")), "--repo", str(REPO), "--json"],
                         capture_output=True, text=True).stdout
    data = json.loads(out)
    return [e["name"] for e in data["skills"] if e["status"] in ("differs", "only_repo")]


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("skills", nargs="*")
    ap.add_argument("--zmenene", action="store_true")
    ap.add_argument("--out", default=str(REPO / "dist"))
    a = ap.parse_args()
    names = zmenene() if a.zmenene else a.skills
    if not names:
        print("Nic k zabalení."); return 0
    out = Path(a.out); out.mkdir(parents=True, exist_ok=True)
    rc = 0
    for n in names:
        sk = SKILLS / n
        if not (sk / "SKILL.md").is_file():
            print(f"CHYBA {n}: skill v repu není"); rc = 1; continue
        ch = kontrola(sk)
        if ch:
            print(f"CHYBA {n}: {'; '.join(ch)}"); rc = 1; continue
        z = out / f"{n}.zip"
        with zipfile.ZipFile(z, "w", zipfile.ZIP_DEFLATED) as zf:
            for f in sorted(sk.rglob("*")):
                if f.is_file() and "__pycache__" not in f.parts and f.suffix != ".pyc" and f.name != ".DS_Store":
                    zf.write(f, Path(n) / f.relative_to(sk))
        print(f"OK {z}")
    return rc


if __name__ == "__main__":
    sys.exit(main())
