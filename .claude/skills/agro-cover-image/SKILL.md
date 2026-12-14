---
name: agro-cover-image
description: >
  Nahraje JIŽ EXISTUJÍCÍ obrázky (fotky z pracovní složky) jako titulní obrázky k článkům na
  Profifarmar.cz: prohlédne každý obrázek, spáruje ho s článkem bez coveru podle obsahu, nahraje
  na Cloudinary a nastaví cover_image_url a alt. Obrázky negeneruje, na to je
  agro-cover-image-gemini. Použij vždy, když uživatel chce přidat nebo nahrát titulní / cover
  obrázek k článku, má fotky ve složce a chce je přiřadit, nebo publikovat článek s obrázkem.
  Trigger keywords: cover obrázek, titulní obrázek, nahraj obrázek k článku, přiřaď fotky
  k článkům, cover image, fotka k článku.
metadata:
  version: "2.0.0"
  author: "Benjamin Kolder"
---

# agro-cover-image

Páruje a nahrává obrázky, které už existují. Když žádný není, použij `agro-cover-image-gemini`.
Nikdy nepoužívej placené generování (`mcp__Cloudinary__generate-image*` apod.), Cloudinary je
jen úložiště.

Mechaniku dělá skript `S=.claude/skills/agro-journalist/scripts/clanky.py` (od kořene repa,
lokálně `python`). Bez Pythonu postupuj podle `references/powershell-zaloha.md`.

## Pravidla
- Status článku **neměň**, pokud uživatel výslovně neřekl „publikuj“ (některé drafty čekají
  na pozdější vydání). Článek bez obrázku se nikdy nepublikuje.
- Obrázek, který k článku obsahem nesedí, **nepřiřazuj**. Raději článek nech bez coveru.
- Článek, který cover už má, přepisuj jen na výslovný pokyn uživatele: najdi ho přes
  `python3 $S titles --grep "slovo"` nebo `list`, a `cover` spusť s `--prepsat`.

## Krok 1: obrázky a články
- Obrázky: `.jpg .jpeg .png .webp` v pracovní složce, kterou zadal uživatel (bez soubory
  `_compressed`). Ve cloudové session je nejdřív přenes z PC přes `device_stage_files`.
  Žádný obrázek → `[COVER] Žádný obrázek ve složce.` a konec.
- Články bez coveru: `python3 $S list --no-cover` (nic → `[COVER] Všechny články mají cover.`).

## Krok 2: párování
Každý obrázek otevři přes `Read` a popiš si jednou větou, co na něm je. Pak přiřaď k článkům:
1. přímá shoda (na obrázku je přesně to, o čem článek je),
2. tematická shoda (suché pole → článek o suchu),
3. kategorie (krávy → chov) jen když to čtenáře nezmate.
Jeden obrázek = nejvýš jeden článek a naopak. Při interaktivním běhu ukaž páry uživateli
a nech je potvrdit.

## Krok 3: nahrání a nastavení
Alt: česky, 1 věta, ideálně 60 až 125 znaků (skript odmítne pod 30 a nad 160), popisuje, co je vidět, ne titulek článku, nezačíná
„Obrázek“ ani „Fotka“, bez uvozovek.
```bash
python3 $S cover ID SOUBOR --alt "Zralé pole ozimé pšenice před sklizní pod zataženou oblohou" --dry-run
python3 $S cover ID SOUBOR --alt "..."            # + --publish jen na výslovný pokyn
```
Skript zmenší soubor nad 10 MB, nahraje do Cloudinary složky ČLÁNKY, nastaví cover + alt
a ověří zápis (`RESULT {...}`).

## Krok 4: shrnutí a úklid
```
✅ Cover přiřazen (N/M): <titulek> ← <popis obrázku> | <url> | status <beze změny/published>
❌ Selhalo: <titulek>: <důvod>
⏳ Bez coveru zůstává: <titulek> (id)
```
Nahrané soubory ze složky na PC smaž jen, když to uživatel chce (obrázek už je na Cloudinary).
