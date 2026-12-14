---
name: agro-stories-cloud
description: "Vytvoří a naplánuje zemědělské STORY (9:16, 1080×1920) z publikovaných článků na Profifarmar.cz na Instagram i Facebook přes Buffer. Jeden neinteraktivní běh vezme 3 články, ze kterých ještě story nebyla, vyrenderuje vizuál v brandu Profi Farmář a naplánuje je na ráno, poledne a večer. Na rozdíl od agro-socials-local a agro-socials-cloud (4:5 příspěvky do feedu) a profifarmar-reels (video) dělá jen vertikální statické story. Určeno pro cloud naplánovanou úlohu PF - stories, jde spustit i ručně. Trigger keywords: agro stories, story z článku, dej to na story, naplánuj story, 9:16 story, vertikální příspěvek, instagram story agro, facebook story agro, tři story denně, stories cloud, story routine."
---

# Agro-Stories Cloud

Běh je neinteraktivní. Na nic se neptej. Mechaniku (výběr čerstvých článků, render, Cloudinary,
Buffer, časy slotů, log) dělá skript `scripts/stories.mjs`. Ty děláš jen tři rozhodnutí:
**které starší články doplnit**, **zkrácený titulek** a **region**. Zbytek jen spouštěj a čti výsledek.

Pravidla skriptu:
- Každý příkaz končí řádkem `RESULT {...}`. Řiď se jím, ne dojmem z výpisu.
- Exit `0` = v pořádku, `2` = hotovo s problémy (řádky `HLÁSIT:`), `1` = selhalo.
- Nikdy nevolej Buffer ani Cloudinary sám mimo skript. Nikdy nespouštěj `run` dvakrát se stejným plánem.

Všechny příkazy spouštěj z kořene repa `Claude-Code-Skills`.

## Krok 1 - Repo a prostředí

```bash
cd ~ && rm -rf Claude-Code-Skills
git clone https://github.com/kolderbenjamin-sys/Claude-Code-Skills.git
cd Claude-Code-Skills && git checkout -B main origin/main
node .claude/skills/agro-stories-cloud/scripts/stories.mjs check
```

Když je repo už naklonované (ruční běh), místo prvních tří řádků jen `git checkout main && git pull origin main`.
Když `check` skončí exit `1` → konec běhu, jdi na Krok 7 (notifikace) a napiš, která proměnná chybí.

## Krok 2 - Oprav včerejší story s chybou

```bash
node .claude/skills/agro-stories-cloud/scripts/stories.mjs repair
```

Skript najde story, které Meta v čase slotu odmítla (posledních 36 h), a pošle je znovu hned.
Výsledek si poznamenej do shrnutí. Exit `2` neznamená konec běhu, pokračuj Krokem 3.

## Krok 3 - Kandidáti

```bash
node .claude/skills/agro-stories-cloud/scripts/stories.mjs candidates
```

Výpis má dvě skupiny:
- `ČERSTVÝ` = publikované včera nebo dnes (večerní dávka přetéká přes půlnoc), ještě bez story.
- `starší` = vypíše se, jen když čerstvých je méně než 3.

**Výběr (přesně v tomto pořadí):**
1. Vezmi všechny čerstvé, od nejnovějšího, maximálně 3.
2. Když jsou méně než 3, doplň ze `starší` shora dolů. Každý starší článek nejdřív projdi testem níže.
   Neprošel = přeskoč a vezmi další.
3. Když ani tak nejsou 3, vezmi kolik jich je. Nic nevymýšlej.
4. Když je na výběr víc rovnocenných, dej přednost různým kategoriím.

**Test sezónnosti pro starší článek.** Článek starší než 42 dní (`stáří` ve výpisu) **vyřaď**, když jde o:
- počasí a jeho následky (sucho, povodně, kroupy, mrazy, vedra),
- fázi roku (setí, sklizeň, žně, orba, senoseč, vinobraní),
- termíny a lhůty (dotační výzvy, uzávěrky, „od pondělí platí"),
- ceny a trhy,
- cokoli s „aktuálně", „tento týden", „právě teď".

Technika, historie, portréty farem, vysvětlující články a víceletá legislativa projdou v jakémkoli stáří.
Článek mladší než 42 dní projde vždy.

## Krok 4 - Plán (titulek a region)

Pro každý vybraný článek napiš:

- **titulek**: max **70 znaků**. Zachovej hlavní sdělení a čísla. Neusekávej uprostřed slova,
  nepiš `…` ani `...`. Vypusť redakční dovětky za pomlčkou nebo dvojtečkou, když nenesou pointu.
  Když má původní titulek do 70 znaků a čte se dobře, nech ho beze změny.
  Příklad: `Brusel navrhuje zemědělský rozpočet 300 miliard eur pro roky 2028-2034 - propad o 22 procent vůči současné CAP rozpoutal protesty českých farmářů`
  → `Brusel navrhuje rozpočet 300 miliard eur, propad o 22 procent`
- **region**: `ČR` (výchozí). `EU` u celoevropských témat. Název země velkými písmeny
  (`FRANCIE`, `DÁNSKO`, `USA`), když je článek hlavně o jedné cizí zemi. Nejsi-li si jistý, `ČR`.

Ulož plán. Pořadí = pořadí slotů (první položka jde na nejbližší slot), takže nejnovější článek dej první:

```bash
cat > /tmp/plan.json <<'JSON'
{"stories":[
  {"id":"<id z výpisu>","titulek":"<max 70 znaků>","region":"ČR"},
  {"id":"<id>","titulek":"<...>","region":"EU"},
  {"id":"<id>","titulek":"<...>","region":"ČR"}
]}
JSON
```

## Krok 5 - Vydání

```bash
node .claude/skills/agro-stories-cloud/scripts/stories.mjs run /tmp/plan.json
```

- `PLÁN: ...` a exit `1` → plán je neplatný (dlouhý titulek, špatné id, region). Oprav `/tmp/plan.json`
  podle hlášky a spusť znovu. Nic se zatím nevydalo.
- Jiný exit `1` → nic nevyšlo, jdi na Krok 7.
- Exit `0` nebo `2` → story jsou naplánované (IG v 06:30, 12:00, 20:00, FB o 90 s později),
  skript zapsal `posted-stories-log.json`. Pokračuj Krokem 6.

**Test bez publikování:** přidej `--dry-run`. Vyrenderuje PNG do `/tmp/stories-dry/`, nic nenahraje,
nic nenaplánuje a log nezmění. Pro test vždy použij `--dry-run`. Proměnná prostředí
`PF_DRY_RUN=1` vynutí dry-run u všech příkazů, i když `--dry-run` zapomeneš (nastavuje se u testovacích úloh).

**Test přes Buffer:** `--test` (nebo `PF_TEST=1`) nahraje obrázky a založí v Bufferu **koncepty**
s tagem `TEST-HAIKU`. Nic se nepublikuje a log se nemění. Po testu vždy smaž:
`node .claude/skills/agro-stories-cloud/scripts/stories.mjs cleanup-test`.

## Krok 6 - Ulož log do main

Proveď, jen když `RESULT` má `"log_changed":true`:

```bash
git add posted-stories-log.json
git commit -m "agro-stories-cloud: naplánovány story $(TZ=Europe/Prague date +%F)"
git pull --rebase origin main && git push origin main
```

Když push selže: `git push origin HEAD:claude/stories-state` a nahlas to jako **CHYBU BĚHU**
na prvním řádku shrnutí. Bez logu v main vybere zítřejší běh stejné články.

## Krok 7 - Shrnutí a notifikace

Shrnutí (do transkriptu), česky, bez dlouhých pomlček:
- první řádek: `OK - 3 story naplánovány` nebo co selhalo,
- za každou story: slot, titulek, kategorie, odkaz na obrázek, Buffer ID za IG a FB,
- kolik čerstvých článků bylo, a když jsi doplnil starší, které a proč prošly testem,
- výsledek Kroku 2 (opravené story),
- kam se uložil log (main / claude/stories-state / nikam).

**Notifikace** (`PushNotification`, text zabalený do `<routine_summary>`) jen když: Krok 1 nebo 5 skončil
exit `1`, některý řádek `HLÁSIT:`, push logu do main selhal. Úspěšný běh se nehlásí.
Doplnění staršího článku není chyba. První věta zprávy = co je rozbité a co má Ben udělat.

## Nastavení úlohy

- Cron: `CRON_TZ=Europe/Prague 20 5 * * *` (po večerní dávce článků, před slotem 06:30).
- Environment: `AI_API_KEY`, `BUFFER_API_KEY`, `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`.
- Model: Haiku stačí. Kreativní část je jen zkrácení titulku.

## Když něco nejde

| Hláška | Co dělat |
|---|---|
| `chybí proměnné prostředí` | Doplnit v Environment u úlohy. Běh ukonči. |
| `Profifarmar API vrátilo 401` | Neplatný `AI_API_KEY`. Běh ukonči. |
| `kanál instagram/facebook v Bufferu chybí` | Kanál je v Bufferu odpojený, Ben ho musí připojit. Druhá síť se vydala. |
| `šla ven ihned (plná fronta)` | Buffer free má strop 10 naplánovaných postů. Story vyšla hned místo ve slotu, není co opravovat, jen nahlásit. |
| `timeout/síť ... NEOPAKUJ` | Post možná vznikl. Neopakuj `run`. Nahlas to, Ben zkontroluje Buffer. |
| `render má ...` / chyba Chromia | Nahlas chybu. Renderer hledá Chromium v `/opt/pw-browsers` nebo `CHROMIUM_PATH`. |
| Obdélníky místo háčků | Někdo vyměnil písma v `assets/` za subset bez češtiny. |

Design story (barvy, písma, bezpečné zóny) je v konstantách `scripts/render-story.mjs`.
Když ho měníš, změň i feedové příspěvky, ať formáty vypadají jako jedna rodina (viz `BRAND.md`).
