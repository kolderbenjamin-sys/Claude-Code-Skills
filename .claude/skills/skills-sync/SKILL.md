---
name: skills-sync
description: >
  Porovná vlastní Claude skilly na účtu claude.ai (lokální kopie ze syncu) s repem
  kolderbenjamin-sys/Claude-Code-Skills, vypíše rozdíly a připraví zipy k nahrání na účet.
  Zdroj pravdy je repo. Použij, když uživatel chce zkontrolovat nebo porovnat skilly,
  srovnat účet s GitHubem, zabalit skilly k nahrání, zjistit, co se ve skillech změnilo,
  nebo převzít skill, který existuje jen na účtu. Trigger keywords: skills sync, sync skilly,
  zkontroluj skilly, porovnej skilly, srovnej skilly, skilly na githubu, zabal skilly,
  nahraj skilly na účet, rozdíly ve skillech, jsou skilly stejné.
metadata:
  version: "2.0.0"
  author: "Benjamin Kolder"
---

# skills-sync

**Skilly běží z účtu claude.ai** (naplánované cloud úlohy i interaktivní sessions), repo
(`.claude/skills/` v `main`) je záloha a místo, kde se mění. Změna platí, až když se zip nahraje
na účet. Účet se aktualizuje jen ručně nahráním zipu
(Customize → Skills), lokální kopie `~/.claude/skills/synced/` se při každém syncu přepíše,
takže do ní nikdy nezapisuj.

Skripty: `.claude/skills/skills-sync/scripts/` (spouštěj z kořene repa, nejdřív `git fetch origin`).

## 1. Porovnej
```bash
python3 .claude/skills/skills-sync/scripts/skills_diff.py --repo .
```
| Stav | Co s tím |
|---|---|
| OK | nic |
| LIŠÍ SE | repo je novější → zabalit a nahrát na účet. Účet je novější (někdo upravil skill na webu) → ukaž diff (`diff -u <(tr -d '\r' < ~/.claude/skills/synced/*/JMENO/SKILL.md) .claude/skills/JMENO/SKILL.md`) a zeptej se, jestli to převzít do repa |
| JEN LOKÁL | skill je jen na účtu → zeptej se, jestli ho převzít do repa (`apply_sync.py --direction local-to-repo`) |
| JEN REPO | zabalit a nahrát na účet |
| ARCHIV | skill je v `archiv/`, uživatel ho má smazat z účtu |

Skript hlásí i jiné větve, které mění skilly. Rozdíl z nesloučené větve není rozdíl
účtu a repa, nejdřív vyjasni, která větev platí.

## 2. Převzetí z účtu do repa (jen po souhlasu)
```bash
python3 .claude/skills/skills-sync/scripts/apply_sync.py --skill JMENO --direction local-to-repo --repo . --dry-run
```
Pak bez `--dry-run`, převeď CRLF na LF, spusť `./scripts/check-secrets.sh` a commitni do větve.
**Repo je veřejné**: před převzetím zkontroluj, že ve skillu nejsou klíče ani soukromé údaje.

## 3. Zabalení pro účet
```bash
git checkout main && git pull origin main                            # zipy vždy ze sloučeného stavu
python3 .claude/skills/skills-sync/scripts/zabal.py --zmenene [--out DIR]   # nebo jména skillů
```
`--zmenene` = stavy LIŠÍ SE a JEN REPO. Když změny ještě nejsou v `main`, nezabaluj
a řekni uživateli, že se nejdřív musí sloučit PR.
Zipy jsou v `dist/` (necommitují se), jinak v `--out`. Skript ověří frontmatter (YAML, description do
1024 znaků, povolená pole). Uživateli řekni, které zipy nahrát a které ARCHIV skilly smazat.

## Časté nálezy
- Zdvojená frontmatter hlavička po ručním uploadu: oprav v repu, nahraj znovu.
- Konce řádků: kopie z účtu mají CRLF, skript to normalizuje.
- Manifest účtu značí vlastní skilly `source: plugin` + `isOwn: true`; skript je bere jako vlastní.
