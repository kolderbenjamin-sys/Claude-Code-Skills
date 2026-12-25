# Režim REELS

1 video 9:16 (8 s) denně na Instagram, Facebook a YouTube Shorts. Fotka článku se pomalu přibližuje,
titulek leží nehybně na tmavém přechodu. Ty napíšeš jen **titulek**, **jednu větu popisku** a
**region**. Za běh vznikne nejvýš jeden reel. Ve všech příkazech `P` = složka skillu (viz SKILL.md).

## Krok 1 - Prostředí

```bash
P="<složka skillu>"; node "$P/scripts/reels.mjs" check
```

Exit `1` → konec běhu, napiš, která proměnná chybí.

## Krok 2 - Článek

```bash
P="<složka skillu>"; node "$P/scripts/reels.mjs" candidates
```

Skript vypíše články z okna **včera 18:00 → teď** a jeden označí `→ VYBRAT`. Ber **přesně ten**
(tier 1 technika se značkou, tier 2 technika, tier 3 cokoli; uvnitř tieru nejnovější).
`"skip":true` v `RESULT` → dnes reel není, napiš důvod a skonči bez notifikace.

## Krok 3 - Plán

Z výstupu vezmi titulek `→ VYBRAT` a řádek `Perex:` (když chybí, otevři odkaz `Článek:`):

- **titulek**: cíl ~50 znaků, max 60. Zachovej čísla, neusekávej slovo, žádné `…`.
- **fakt**: jedna věta do 200 znaků, konkrétní fakt z titulku nebo perexu. Bez hashtagů, emoji
  a odkazu. Větu `Více si přečtěte v našem novém článku na profifarmar.cz` přidá skript.
- **region**: podle SKILL.md.

```bash
cat > /tmp/reel-plan.json <<'JSON'
{"id":"<id z → VYBRAT>","titulek":"<~50 znaků>","fakt":"<jedna věta>","region":"ČR"}
JSON
```

## Krok 4 - Vydání

```bash
P="<složka skillu>"; node "$P/scripts/reels.mjs" run /tmp/reel-plan.json
```

- `PLÁN: ...` a exit `1` → oprav plán a spusť znovu. Nic se nevydalo.
- Jiný exit `1` → nic nevyšlo.
- Exit `0` / `2` → reel je naplánovaný na 18:00 (IG 18:00:00, FB 18:01:30, YT 18:03:00). Po 18:00
  ho skript pošle hned. Render a ffmpeg trvají 1 až 3 minuty, ffmpeg si skript stáhne sám.

## Krok 5 - Shrnutí

První řádek `OK - reel naplánován na 18:00` / `skip - <důvod>` / co selhalo. Který tier vyhrál
(když ne tier 1, napiš, že v okně nebyla technika se značkou), titulek, celý popisek, jas fotky,
odkaz na video, stav a ID za IG, FB a YT.

## Když něco nejde

| Hláška | Co dělat |
|---|---|
| `chybí proměnné prostředí` / `401` | Klíč chybí nebo je neplatný. Běh ukonči. |
| `kanál ... chybí nebo je odpojený` | Ben musí kanál připojit. Ostatní sítě se vydaly. |
| `timeout/síť ... NEOPAKUJ` | Post možná vznikl. Neopakuj `run`, nahlas to. |
| `429` / limit Bufferu u některé sítě (exit 2) | Skript už čekal a zkoušel znovu. Neopakuj `run`, další běh by článek přeskočil jako hotový. První řádek shrnutí `ČÁSTEČNĚ - reel jen na <sítě>`, chybějící sítě nahlas. Limit hrozí, jen když běží víc úloh naráz. |
| `fotka je pod titulkem světlá` | Reel vyšel, jen to nahlas. |
| `render/video selhalo` | Nahlas. |
| `tenhle článek už reel má` | Spusť znovu `candidates` a vezmi nový `→ VYBRAT`. |

YouTube video jde vždy se štítkem AI (`isAiGenerated`), skript ho nastaví sám.
Instagram reel jde s `shouldShareToFeed: false`, nepřibude do mřížky profilu.
Naplánovaná úloha: `CRON_TZ=Europe/Prague 45 6 * * *`, model Haiku.
