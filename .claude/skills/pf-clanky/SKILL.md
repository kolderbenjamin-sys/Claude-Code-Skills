---
name: pf-clanky
description: "Články na Profifarmar.cz přes API: PSANÍ nových zpravodajských článků (rešerše, ozdrojování, text, SEO, kontrola duplicit, založení jako draft), SPRÁVA existujících (výpis, úpravy polí, meta tagy, změna statusu, publikace, mazání, import z Google Drive dokumentu Články_DD_MM_RRRR) a TITULNÍ OBRÁZKY (spárovat existující fotky ze složky, nebo vygenerovat nový obrázek v Gemini v prohlížeči a nastavit ho jako cover). Vždy proveď jen režim, o který jde. Texty píše jen Sonnet, mechaniku skript. Nepoužívej pro příspěvky na sociální sítě (pf-socialni-site). Trigger keywords: napiš článek, nové články, várka článků, rešerše agro, publikuj článek, uprav článek, smaž článek, změň status, doplň meta tagy, výpis článků, nahraj články z Drive, cover obrázek, titulní obrázek, přiřaď fotky k článkům, vygeneruj obrázek k článku, Gemini cover."
---

# Profi Farmář - články

Skill má čtyři režimy. **Proveď jen ten, o který jde**, a přečti jen jeho návod:

| Režim | Kdy | Návod |
|---|---|---|
| PSANÍ | nové články, rešerše, várka | [references/psani-postup.md](references/psani-postup.md) (+ `psani.md`, `zadani-sonnet.md`) |
| SPRÁVA | výpis, úprava, publikace, mazání, import z Drive | [references/sprava.md](references/sprava.md) |
| OBRÁZEK ZE SLOŽKY | uživatel má fotky a chce je přiřadit | [references/obrazek-ze-slozky.md](references/obrazek-ze-slozky.md) |
| OBRÁZEK GEMINI | obrázek není, má se vygenerovat | [references/obrazek-gemini.md](references/obrazek-gemini.md) (+ `prompt-recepty.md`) |

Bez Pythonu (jen PowerShell) postupuj u obrázků podle `references/powershell-zaloha.md`.

## Společná pravidla

**Zdroje.** Jeden primární zdroj na článek, jen oficiální weby ze `references/zdroje.json`. Web z černé listiny (konkurenční agroportály) se nepoužije ani jako zdroj faktů, ani jako inspirace k tématu. Počet článků: minimálně 1 denně, preferujeme víc, bez horního limitu. Nedostupný web nejdřív zkus všemi cestami (cloud, vestavěný prohlížeč, Claude in Chrome, browser in cloud).

**Skript.** Všechno, co jde přes API, dělá `scripts/clanky.py` ve složce tohoto skillu (řádek
„Base directory for this skill“ při jeho načtení). Každý příkaz Bash je nový shell, proto:

```bash
P="<složka skillu>"; S="$P/scripts/clanky.py"; python3 "$S" check
```

Když cestu neznáš: `P=$(dirname "$(find ~ /home /mnt -path '*pf-clanky/SKILL.md' 2>/dev/null | head -1)")`.
Lokálně na Windows `python` místo `python3`. `PF_DRY_RUN=1` nebo `--dry-run` = nic se nezmění;
vždy nejdřív nanečisto, pak ostře. Výstup končí řádkem `RESULT {...}`.

**Klíče** čte skript z prostředí (`AI_API_KEY`, pro obrázky i `CLOUDINARY_*`), na Windows i z User
scope. Hodnoty nikdy nevypisuj. Když chybí, skonči s hláškou.

**Publikace.**
- Článek bez titulního obrázku se nikdy nepublikuje (skript to odmítne).
- Bez výslovného pokynu Bena nic nepublikuj ani nemaž. Nový článek je vždy `draft`.
- Některé drafty čekají na pozdější vydání. Publikuj jen ten, který Ben výslovně jmenoval.
- Testovací články se na web nikdy neposílají.

**Kdo píše.** Jakýkoli text pro čtenáře (článek, perex, titulek, meta tagy) píše **Sonnet** (nebo Opus).
Na Haiku s nástrojem Agent předej psaní subagentovi `model: "sonnet"`; na Haiku bez něj nepiš
a skonči hláškou. Mechanické kroky zvládne kterýkoli model.

**Obrázky** vznikají jen v Gemini v prohlížeči, nikdy přes placené API
(`mcp__Cloudinary__generate-image*`, OpenAI images apod.). Cloudinary je jen úložiště.
Když prohlížeč s Gemini není (třeba v cloudu bez připojeného PC), cover nech prázdný,
článek nech jako draft a napiš `[COVER] Obrázek nevygenerován - Gemini není dostupné.`

**Texty.** Značka „Profi Farmář“ s mezerou, čtenářům vykáme, žádné dlouhé pomlčky.
Kategorie: 1 Rostlinná, 2 Živočišná, 3 Technika, 4 Legislativa, 5 Trhy & ceny, 6 Agroekologie.
