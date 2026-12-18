# Režim STORIES

3 statické story 9:16 denně na Instagram i Facebook. Ty děláš jen tři rozhodnutí: **které starší
články doplnit**, **zkrácený titulek** a **region**. Ve všech příkazech `P` = složka skillu (viz SKILL.md).

## Krok 1 - Prostředí

```bash
P="<složka skillu>"; node "$P/scripts/stories.mjs" check
```

Exit `1` → konec běhu, napiš ve shrnutí, která proměnná chybí.

## Krok 2 - Oprav story s chybou

```bash
P="<složka skillu>"; node "$P/scripts/stories.mjs" repair
```

Najde story, které Meta v čase slotu odmítla (posledních 36 h), a pošle je znovu. Exit `2` neznamená
konec, pokračuj Krokem 3.

## Krok 3 - Kandidáti

```bash
P="<složka skillu>"; node "$P/scripts/stories.mjs" candidates
```

- `ČERSTVÝ` = publikované včera nebo dnes, ještě bez story.
- `starší` = vypíše se, jen když čerstvých je méně než 3.

**Výběr:**
1. Všechny čerstvé, od nejnovějšího, bez horního limitu (denně je článků tolik, kolik jich vyšlo). Sloty se při víc než 3 story rozloží rovnoměrně mezi 06:30 a 20:00.
2. Když jich je méně, doplň ze `starší` shora dolů, každý nejdřív projdi testem níže.
3. Když ani tak nejsou 3, vezmi kolik jich je. Kategorie neřeš.

**Test sezónnosti.** Článek starší než 42 dní (`stáří` ve výpisu) **vyřaď**, když jde o počasí a jeho
následky, fázi roku (setí, sklizeň, žně, orba), termíny a lhůty (dotační výzvy, uzávěrky), ceny a trhy,
nebo cokoli s „aktuálně“, „tento týden“. Technika, historie, portréty farem, vysvětlující články
a víceletá legislativa projdou v jakémkoli stáří.

## Krok 4 - Plán

- **titulek**: max **70 znaků**, zachovej sdělení a čísla. Neusekávej slovo, žádné `…`. Vypusť dovětky
  za pomlčkou nebo dvojtečkou, když nenesou pointu. Titulek do 70 znaků, který se čte dobře, nech být.
  Příklad: `Brusel navrhuje zemědělský rozpočet 300 miliard eur pro roky 2028-2034 - propad o 22 procent vůči současné CAP rozpoutal protesty`
  → `Brusel navrhuje rozpočet 300 miliard eur, propad o 22 procent`
- **region**: podle SKILL.md.

Pořadí v plánu = pořadí slotů, nejnovější článek dej první:

```bash
cat > /tmp/stories-plan.json <<'JSON'
{"stories":[
  {"id":"<id z výpisu>","titulek":"<max 70 znaků>","region":"ČR"},
  {"id":"<id>","titulek":"<...>","region":"EU"}
]}
JSON
```

## Krok 5 - Vydání

```bash
P="<složka skillu>"; node "$P/scripts/stories.mjs" run /tmp/stories-plan.json
```

- `PLÁN: ...` a exit `1` → oprav plán podle hlášky a spusť znovu. Nic se zatím nevydalo.
- Jiný exit `1` → nic nevyšlo, napiš to do shrnutí.
- Exit `0` / `2` → story jsou naplánované. Sloty IG 06:30, 12:00, 20:00 (FB o 90 s později).
  Sloty, které dnes už uplynuly, skript přeskočí: první story jde na nejbližší další slot,
  ostatní na další v pořadí (i zítra ráno). Při plné frontě Bufferu (strop 10) pošle story hned.

## Krok 6 - Shrnutí

První řádek `OK - 3 story naplánovány` nebo co selhalo. Za každou story slot, titulek, kategorie,
odkaz na obrázek, Buffer ID za IG a FB. Kolik bylo čerstvých článků, které starší jsi doplnil a proč,
a výsledek Kroku 2.

## Když něco nejde

| Hláška | Co dělat |
|---|---|
| `chybí proměnné prostředí` / `401` | Klíč chybí nebo je neplatný. Běh ukonči. |
| `kanál instagram/facebook v Bufferu chybí` | Ben musí kanál připojit. Druhá síť se vydala. |
| `šla ven ihned (plná fronta)` | Story vyšla hned místo ve slotu, jen nahlásit. |
| `timeout/síť ... NEOPAKUJ` | Post možná vznikl. Neopakuj `run`, nahlas to. |
| `429` / limit Bufferu u části story (exit 2) | Skript už čekal a zkoušel znovu. Neopakuj `run` (zdvojil by hotové story). Do shrnutí napiš `ČÁSTEČNĚ - X z N`, která story chybí a na jaký slot. Limit hrozí, jen když běží víc úloh naráz. |
| `render má ...` / chyba Chromia | Nahlas. Renderer hledá Chromium v `/opt/pw-browsers` nebo `CHROMIUM_PATH`. |
| Obdélníky místo háčků | Písma v `assets/` jsou bez češtiny. |

Naplánovaná úloha: `CRON_TZ=Europe/Prague 20 5 * * *`, model Haiku.
