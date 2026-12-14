---
name: agro-journalist
description: >
  Napíše nové zemědělské zpravodajské články pro Profifarmar.cz: rešerše z agro zdrojů,
  text s perexem a SEO meta poli, kontrola duplicit proti celému webu a založení článků
  přes Profifarmar API jako draft (nic nezveřejní). Rešerši a psaní dělá vždy Sonnet,
  mechanické kroky (kontroly, odeslání) skript. Na rozdíl od agro-publisher (úpravy,
  mazání, změna statusu existujících článků) a agro-cover-image(-gemini) (titulní obrázky)
  tenhle skill články vytváří. Trigger keywords: agro článek, napiš článek, nové články,
  nová várka článků, piš články, zemědělské novinky, rešerše agro, zpravodajství ze
  zemědělství, obsah pro agroweb, write agro.
metadata:
  version: "1.0.0"
  author: "Benjamin Kolder"
---

# agro-journalist

Vytvoří dávku článků (výchozí 3) jako **draft** na Profifarmar.cz. Nikdy nic nepublikuje:
publikuje se až s titulním obrázkem (agro-cover-image-gemini) nebo na Benův pokyn.

Skript: `S=.claude/skills/agro-journalist/scripts/clanky.py` (cesta od kořene repa; lokálně
`python` místo `python3`). Každý Bash příkaz je nový shell: `S=...` i `PF_DRY_RUN=1` piš do každého příkazu znovu. Klíč `AI_API_KEY` čte skript sám z prostředí. Nikdy ho nevypisuj.

## Kdo co dělá
- **Rešerši a psaní (kroky 2 a 3) dělá vždy Sonnet** (nebo Opus). Mechaniku obstará skript,
  takže celý skill běží na Sonnetu levně.
- Běžíš na Sonnetu nebo Opusu: dělej vše sám, texty podle `references/psani.md`.
- Běžíš na jiném modelu (Haiku) a máš nástroj Agent: kroky 2 a 3 předej subagentovi
  (`model: "sonnet"`, prompt podle `references/zadani-sonnet.md`), texty po něm nepřepisuj.
- Běžíš na Haiku bez nástroje Agent (třeba jako subagent): články nepiš, vypiš
  `[JOURNALIST] STOP: psaní patří Sonnetu, spusť skill na Sonnetu.` a skonči.
- Naplánovaná úloha má práci předat subagentovi s `model: "sonnet"`, ne Haiku.

## Krok 1: kontrola a seznam článků
```bash
python3 $S check
python3 $S titles > /tmp/titulky.txt; tail -1 /tmp/titulky.txt
```
`check` skončí chybou → zapiš hlášku a skonči. `titles` vypisuje **všechny** články
(publikované i drafty, `?limit=10000`). Nikdy nekontroluj jen výřez "posledních N".

## Krok 2: témata a rešerše (Sonnet)
Podle `references/psani.md` části 1 a 2. Pokud Ben zadal témata, použij jeho.
Tabulku zdrojů v Google Docu ČLÁNKY (`1ndQjRavkWKXrmsJ1N3e36r9ifiluWq0dzlvdAGc8wuY`)
ber jen jako seznam webů, staré náměty v ní jsou dávno zpracované.

## Krok 3: psaní (Sonnet)
Podle `references/psani.md` části 3 až 5. Výsledek do `davka.json` v pracovní složce
(v cloudu `/tmp/davka.json`). Pak:
```bash
python3 $S validate /tmp/davka.json
```
Opravuj, dokud není `0 chyb`. Varování posuď (podobný článek na webu = nejspíš duplicita,
téma vyměň).

## Krok 4: odeslání jako draft
```bash
python3 $S post /tmp/davka.json --dry-run     # vždy nejdřív nanečisto
python3 $S post /tmp/davka.json               # ostře, jen když dry-run prošel
```
- Běží-li s `PF_DRY_RUN=1` nebo jde o test, ostrý `post` nespouštěj vůbec. **Testovací
  články se na web nikdy neposílají.**
- `post` znovu zkontroluje dávku, uloží kopii `clanky-out/Články_DD_MM_RRRR.md` a založí
  články se `status: draft`. Na konci `RESULT {...}` s `ids`.
- HTTP 500 u článku = existuje stejný slug. Uprav titulek (Sonnet) a pošli jen ten článek.

## Krok 5: Google Drive (když je connector)
Máš-li Google Drive connector, nahraj kopii `.md` jako Google Doc `Články_DD_MM_RRRR` do
složky `1xgPZilJp-Tgika4pEG5lpcnalsJ4xIeh`. Bez connectoru krok přeskoč, zdroj pravdy je API.

## Krok 6: shrnutí
```
[JOURNALIST] Hotovo: N/N draft (IDs: ...) | kopie: Články_DD_MM_RRRR.md
```
U každého článku titulek, kategorie a zdroje. Další krok je titulní obrázek
(agro-cover-image-gemini). Článek bez obrázku se nikdy nepublikuje.
