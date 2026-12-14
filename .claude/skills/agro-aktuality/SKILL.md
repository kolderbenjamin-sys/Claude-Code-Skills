---
name: agro-aktuality
description: "Plní a udržuje Aktuality (Ticker) na Profifarmar.cz, červený běžící pruh nahoře na titulce (max 5 krátkých zpráv). Jednou týdně neinteraktivně načte, co v pásku běží, z vlastních článků za uplynulý týden vybere až pět nejdůležitějších zpráv, případně doplní rešerší z ověřených zdrojů (MZe, SZIF, ČHMÚ, ČSÚ, Evropská komise), napíše je krátce a nechá skript ticker.py ohlídat limity, duplicity a prošlé položky. Pro cloud Routine i ruční běh z chatu. Použij vždy, když uživatel chce dát něco do pásku, aktualizovat pásek, přidat aktualitu nebo naplnit ticker na profifarmaru. Trigger keywords: agro ticker, pásek na webu, běžící pruh, červený pruh, aktuality profifarmar, přidej aktualitu, naplň ticker, aktualizuj pásek."
---

# Aktuality (Ticker) na Profifarmar.cz

Běh je neinteraktivní: na nic se neptej, chyby zapiš do shrnutí. Veškerou práci s API dělá
`scripts/ticker.py`. API přes curl nevolej. Klíč `AI_API_KEY` je v prostředí, **nikdy ho nevypisuj**.

| Část | Tvrdý limit API | Cíl |
|---|---|---|
| `label` | 50 znaků | 2–3 slova VELKÝMI, do 25 znaků |
| `text` | 200 znaků | jedna věta, 45–130 znaků |

V pásku je max **5 položek**. Skript drží strop, maže prošlé (starší 6 dní) a hlídá duplicity
proti pásku i proti `posted-ticker-log.json` (14 dní).

V příkazech níže `T=.claude/skills/agro-aktuality/scripts/ticker.py` (cesta od kořene repa).

---

## Krok 1 - Stav pásku

```bash
T=.claude/skills/agro-aktuality/scripts/ticker.py
python3 $T check
python3 $T list
```

- `check` pošle na webhook prázdný požadavek (server ho odmítne, nic nevznikne) a ověří klíč.
  Skončí-li kódem 2 = špatný nebo chybějící klíč. Běh ukonči a napiš to na první řádek shrnutí.
- Z `list` si zapamatuj témata, která už běží. Nová položka je nesmí opakovat.

## Krok 2 - Kandidáti z vlastních článků

```bash
python3 $T articles --days 7
```

Vypíše publikované články za 7 dní: datum, kategorie, titulek, **perex** a URL. Fakta ber jen
z titulku a perexu. Když perex chybí a článek chceš použít, otevři jeho URL (`curl -sSL`)
a přečti první dva odstavce.

Vyber **5** zpráv (méně jen když vhodných není dost). Týdenní běh vymění celý pásek: skript
nové položky vloží a nejstarší vytlačí, i když ještě neprošly. To je v pořádku.

Postup výběru:

1. **Vyhoď**, co do neděle zestárne (uzávěrky, které mezitím proběhnou, akce, které skončí),
   historické a vysvětlovací články, vlastní PR a pozvánky.
2. **Seřaď** podle naléhavosti pro hospodáře: počasí a sucho → termíny a dotace → ceny a trhy →
   sklizeň a agronomie → technika a ostatní.
3. **Rozlož témata.** Nejvýš 2 položky ze stejné kategorie (kategorie vidíš ve výpisu `articles`).
4. Ze dvou článků na stejné téma vezmi ten trvanlivější (dopad na sklizeň, ne víkendové srážky).

## Krok 3 - Rešerše (jen když máš méně než 3 položky)

Doplň přes WebSearch jen z: eagri.cz, szif.cz, chmi.cz, intersucho.cz, czso.cz, Agrární komora,
Zemědělský svaz, agriculture.ec.europa.eu.

- Zpráva nejvýš 7 dní stará.
- Číslo i instituci máš **přímo ze zdroje**. Když fakt neověříš, položku vynech.
- Do `source` dej doménu zdroje.
- Méně položek je v pořádku. Nikdy nevymýšlej.

## Krok 4 - Napiš položky

Řiď se pravidly v sekci **Jak se píše aktualita** níže. Krátce:

- `label` = háček té zprávy, ne rubrika a ne značka (`REKORD`, ne `TECHNIKA`, ne `CLAAS`). Žádné dva stejné.
- `text` = jedna věta, nejtvrdší fakt (číslo, instituce) hned na začátku, končí tečkou.
  Žádná otázka, emoji, odkaz, HTML, uvozovky kolem celku. Neopisuj perex ani titulek.

- `label` nejvýš 3 slova. Čtyři slova skript hlásí jako varování.

Ulož jako `navrh.json` do kořene repa (pořadí = priorita, nejdůležitější první):

```json
[
  {"label": "NEJSUŠŠÍ LÉTO", "text": "Chmelaři na Žatecku čekají o pětinu nižší úrodu, může za to nejsušší léto od roku 1961.", "source": "profifarmar.cz"},
  {"label": "2,4 MILIARDY", "text": "Osmé kolo dotací na rozvoj venkova rozdělí 2,4 miliardy korun.", "source": "eagri.cz"}
]
```

## Krok 5 - Zkouška a ostrý zápis

```bash
python3 $T apply --file navrh.json --dry-run
```

- **Chyba** (délka, HTML, odkaz) = běh skončí. Položku přepiš a zkus znovu.
- **Varování** (verzálky v textu, chybí tečka, text nad 130 znaků, víc vět) = přepiš znění a spusť dry-run znovu.
- Opakuj, dokud dry-run nemá varování (nejvýš 3 kola, pak pošli, co máš).

Pak ostře (při `PF_DRY_RUN=1` zůstane i tohle nanečisto):

```bash
python3 $T apply --file navrh.json
```

## Krok 6 - Ulož log do main

Bez logu si příští běh nepamatuje, co už v pásku bylo. Commituj jen když se log změnil
a když neběží `PF_DRY_RUN=1`:

```bash
if [ "${PF_DRY_RUN:-}" != "1" ] && ! git diff --quiet posted-ticker-log.json; then
  git add posted-ticker-log.json
  git commit -m "agro-aktuality: rotace $(TZ=Europe/Prague date +%F)"
  git pull --rebase origin main && git push origin main
fi
```

Když push selže, napiš **CHYBA BĚHU: log neuložen** na první řádek shrnutí.

## Krok 7 - Shrnutí

```
[TICKER] Běh DD.MM.RRRR HH:MM
  + NEJSUŠŠÍ LÉTO - Chmelaři na Žatecku čekají o pětinu nižší úrodu…
  - #2 SUCHO (prošlá, 8 dní)
  V pásku: 5/5 · zdroje: 4× vlastní článek, 1× eagri.cz · log: main
```

Když nebylo co přidat, napiš to jednou větou. Nikdy nehlas úspěch, který neproběhl.

---

## Jak se píše aktualita do pásku

Tohle je jádro skillu. Pásek není nadpis článku ani tweet - je to **rozhlasová zpravodajská znělka v jedné větě**.

### Label - háček té konkrétní zprávy, 2–3 slova

Label není rubrika. Je to **návnada**: to jediné slovo, kvůli kterému čtenář zpomalí a dočte zbytek. Ptej se „co je na téhle zprávě nejpřekvapivější?“ - a to napiš.

- VELKÝMI, česky, s diakritikou. Jedno slovo je ideál, dvě až tři, když samo o sobě nic neřeknou.
- **Konkrétní háček, ne kategorie.** U zprávy o řezačce, která pokořila světový rekord, je label `REKORD` - ne `TECHNIKA`. Rubriku má web nahoře v menu, v pásku by byla ztracené místo.
- **Ale ne značka.** Ne `AGDATA SPOUŠTÍ AGÁTU` a ne `CLAAS` - firmu si čtenář přečte v textu.
- Čtyři a víc slov už je titulek - zkrať. Do 25 znaků.
- Dvě položky v pásku nesmí mít stejný label - čtenář by je slil dohromady. Háčky se naštěstí neopakují tak snadno jako rubriky.

| Zpráva | Slabý label | Silný label |
|---|---|---|
| Řezačka pokořila světový rekord | `TECHNIKA` | `REKORD` |
| Chmelu ubude pětina kvůli nejsuššímu létu od 1961 | `CHMEL` | `NEJSUŠŠÍ LÉTO` |
| V oboru chybí 5 000 pracovníků | `TRHY A CENY` | `CHYBÍ LIDÉ` |
| Startup spustil první AI pro řízení farmy | `AGROTECH` | `PRVNÍ AI PRO FARMU` |
| Osmé kolo rozdělí 2,4 miliardy | `DOTACE` | `2,4 MILIARDY` |

Obecné slovo jako `SUCHO` nebo `ŽNĚ` obstojí jen tehdy, když **je** tou zprávou - tedy když je samotné sucho tou událostí, ne kulisa něčeho konkrétnějšího.

### Text - jedna věta, punchline

- **Jedna věta.** Dvě jen tehdy, když druhá nese dopad na hospodáře a bez ní zpráva nedává smysl. Nikdy tři.
- **Nejtvrdší fakt hned dopředu.** Číslo a instituce, ne rozjezd. Ne „Podle informací ministerstva, které…“, ale „Ministerstvo zmírnilo…“.
- **Škrtej.** Po napsání projdi větu a vyhoď všechno, co nemění smysl: „v rámci“, „aktuálního“, „podle dostupných informací“, „zhruba“, přívlastky. Zbytek je aktualita.
- **Nikdy otázka a nikdy klikbejt.** Ne „Víte, kolik letos přijdete o výnos?“ Ne „čtěte více v článku“ - pásek není klikatelný.
- Žádné odrážky, HTML, emoji, odkazy ani uvozovky kolem celku. Končí tečkou.
- **Bez zkratek, které se musí luštit** (`SZIF` a `MZe` jsou v pořádku, `PGRLF VZ 3/26` ne).
- Čísla piš tak, jak se čtou: `4 515 tun`, `1,7 milionu hektarů`, `o pětinu nižší`.

**Dobře:**

> **NEJSUŠŠÍ LÉTO** - Chmelaři na Žatecku čekají o pětinu nižší úrodu, může za to nejsušší léto od roku 1961. *(101 znaků, jedna věta, číslo hned)*

> **SUCHO** - Ministerstvo kvůli suchu zmírnilo podmínky dotací pro nejhůř zasažené oblasti. *(80 znaků)*

**Špatně:**

> **SUCHO** - Ministerstvo zemědělství kvůli přetrvávajícímu suchu zmírnilo podmínky dotací pro nejhůře zasažené oblasti. Zemědělci mohou o úlevy žádat v rámci aktuálního kola příjmu žádostí. → 177 znaků, dvě věty, druhá nepřidá nic, co by čtenář nedomyslel

> **NOVINKA** - Máme pro vás nový článek o technice! 🚜 Čtěte více na našem webu. → prázdný label, klikbejt, emoji, odkaz na nic

> **DOTAČNÍ TITUL 4.1.1 PRO MLADÉ ZEMĚDĚLCE V 8. KOLE PŘÍJMU ŽÁDOSTÍ** - … → label je titulek, v běžícím pruhu se nedočte

### Co do pásku nepatří

- Cokoli, co **za tři dny nebude platit** a nikdo to nepřepíše (uzávěrky, které mezitím proběhnou).
- Historické a vysvětlovací články („Sedm století rybníkářství“) - ty jsou skvělé na story, ale v pruhu s nápisem AKTUALITY působí divně.
- Marketing, vlastní PR, pozvánky na vlastní obsah.
- Nepotvrzené zprávy. **Nikdy si nevymýšlej číslo ani citaci** - když fakt není v článku ani ve zdroji, položku vynech.

---

## Ruční úpravy (mimo týdenní běh)

```bash
python3 $T update --id 4 --text "Nové, kratší znění."   # PUT, nemění pořadí
python3 $T delete --id 5
```

Oprava překlepu = `update`, ne `delete` + `add`. Kontrakt API: [`reference/aktuality-api.md`](reference/aktuality-api.md).

## Chybové stavy

| Stav | Co udělat |
|---|---|
| `AI_API_KEY není nastavena` / HTTP 401 | Běh ukonči, napiš na první řádek |
| Mazání vrací 405 | Skript doplní jen volné sloty a vypíše, co smazat ručně v adminu |
| `404 Aktualita nenalezena` | Spusť znovu `list` a pracuj s aktuálními id |
| Všechny návrhy duplicitní | Skript nic nepošle, napiš to jednou větou |
| Slabý týden (1–2 zprávy) | Pošli, co máš. Starší položka je lepší než vymyšlená |

## Testovací režim

`PF_DRY_RUN=1` nebo `--dry-run`: skript nic nezapíše na web a log se necommituje.
