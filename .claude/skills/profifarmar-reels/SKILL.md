---
name: profifarmar-reels
description: "Vyrobí a publikuje REEL (9:16 video, 1080×1920, 8 s) z článku na Profifarmar.cz na Instagram, Facebook a YouTube Shorts přes Buffer. Fotka článku se pomalu přibližuje, titulek leží nehybně na tmavém přechodu mimo UI Instagramu. Na rozdíl od agro-stories-cloud (statické story na 24 h) a agro-socials-cloud (4:5 obrázek do feedu) dělá trvalé video do sekce Reels. Určeno pro cloud naplánovanou úlohu PF - reels (1 reel denně v 18:00), jde spustit i ručně. Trigger keywords: profifarmar reels, agro reel, udělej reel, reel z článku, video z článku, krátké video na instagram, animovaný příspěvek, statický post na video, ken burns, 9:16 video, reels routine, publikuj reel."
---

# Profi Farmář Reels

Běh je neinteraktivní. Na nic se neptej. Mechaniku (výběr článku, kontrola duplicit, render, video,
Cloudinary, Buffer, čas) dělá skript `scripts/reels.mjs`. Ty napíšeš jen **titulek**, **první větu
popisku** a **region**. Za běh vznikne **nejvýš jeden reel**.

Pravidla skriptu:
- Každý příkaz končí řádkem `RESULT {...}`. Řiď se jím.
- Exit `0` = v pořádku, `2` = hotovo s problémy (řádky `HLÁSIT:`), `1` = selhalo.
- Nikdy nevolej Buffer ani Cloudinary sám mimo skript. Nikdy nespouštěj `run` dvakrát.
- Když Buffer hlásí limit požadavků (429), skript sám počká a zkusí znovu. Ty nic neopakuj.

Všechny příkazy spouštěj z kořene repa `Claude-Code-Skills`.

## Krok 1 - Repo a prostředí

```bash
cd ~ && rm -rf Claude-Code-Skills
git clone https://github.com/kolderbenjamin-sys/Claude-Code-Skills.git
cd Claude-Code-Skills && git checkout -B main origin/main
node .claude/skills/profifarmar-reels/scripts/reels.mjs check
```

Exit `1` → konec běhu, jdi na Krok 5 a napiš, která proměnná chybí.

## Krok 2 - Vyber článek

```bash
node .claude/skills/profifarmar-reels/scripts/reels.mjs candidates
```

Skript vypíše články z okna **včera 18:00 → teď** a jeden označí `→ VYBRAT`. Ber **přesně ten**.
Pořadí: tier 1 technika se značkou (lepší dosahy), tier 2 technika, tier 3 cokoli; uvnitř tieru
nejnovější; články, které už reel mají, přeskočí.

Když `RESULT` má `"skip":true` → dnes reel není. Napiš důvod do shrnutí a skonči bez notifikace.

## Krok 3 - Plán

Z výstupu Kroku 2 vezmi titulek (`→ VYBRAT`) a řádek `Perex:`. Když perex chybí, otevři odkaz `Článek:`. Napiš:

- **titulek**: cíl **~50 znaků**, tvrdé maximum 60. Zachovej čísla a hlavní sdělení. Neusekávej
  uprostřed slova, nepiš `…` ani `...`.
- **fakt**: jedna věta, nejvýš 200 znaků, konkrétní fakt z titulku nebo perexu. Nic nedomýšlej a
  nepřeháněj. Bez hashtagů, emoji a odkazu. Uzavírací větu
  `Více si přečtěte v našem novém článku na profifarmar.cz` přidá skript sám.
- **region** (kde se zpráva odehrává): jedna cizí země → ta země velkými (`SLOVENSKO`, `USA`);
  téma celé EU → `EU`; všechno ostatní včetně globálních značek prodávaných u nás → `ČR`.

```bash
cat > /tmp/reel.json <<'JSON'
{"id":"<id z → VYBRAT>","titulek":"<~50 znaků>","fakt":"<jedna věta>","region":"ČR"}
JSON
```

## Krok 4 - Vydání

```bash
node .claude/skills/profifarmar-reels/scripts/reels.mjs run /tmp/reel.json
```

- `PLÁN: ...` a exit `1` → oprav `/tmp/reel.json` podle hlášky a spusť znovu. Nic se nevydalo.
- Jiný exit `1` → nic nevyšlo, jdi na Krok 5.
- Exit `0` / `2` → reel je naplánovaný na dnešní 18:00 (IG 18:00:00, FB 18:01:30, YT 18:03:00).
  Když skript běží po 18:00, pošle ho hned. Render a ffmpeg trvají 1-3 minuty, to je normální.

**Testy:**
- `--dry-run` (nebo `PF_DRY_RUN=1`): jen vyrenderuje video do `/tmp/reels-dry/`, nic nenahraje.
- `--test` (nebo `PF_TEST=1`): nahraje video a založí v Bufferu **koncepty** s tagem `TEST-HAIKU`.
  Nic se nepublikuje. Po testu vždy smaž: `node .claude/skills/profifarmar-reels/scripts/reels.mjs cleanup-test`.

Reel se nikam nezapisuje (žádný log, žádný commit). Duplicity skript pozná z Bufferu.

## Krok 5 - Shrnutí a notifikace

Shrnutí česky, bez dlouhých pomlček:
- první řádek: `OK - reel naplánován na 18:00` / `skip - <důvod>` / co selhalo,
- který tier vyhrál a proč (když ne tier 1, napiš že v okně nebyla technika se značkou),
- titulek, celý popisek, jas fotky, odkaz na video, stav a ID za IG, FB a YT.

**Notifikace** (`PushNotification`, text v `<routine_summary>`) jen když: exit `1` v Kroku 1 nebo 4,
nebo řádek `HLÁSIT:` (chybějící kanál, odmítnutý post, světlá fotka). Úspěch a skip se nehlásí.
První věta = co je rozbité a co má Ben udělat.

## Nastavení úlohy

- Cron: `CRON_TZ=Europe/Prague 45 6 * * *`.
- Environment: `AI_API_KEY`, `BUFFER_API_KEY`, `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`.
- Model: Haiku stačí.

## Když něco nejde

| Hláška | Co dělat |
|---|---|
| `chybí proměnné prostředí` / `401` | Klíč chybí nebo je neplatný. Běh ukonči. |
| `kanál ... chybí nebo je odpojený` | Ben musí kanál v Bufferu připojit. Ostatní sítě se vydaly. |
| `timeout/síť ... NEOPAKUJ` | Post možná vznikl. Neopakuj `run`, nahlas to. |
| `fotka je pod titulkem světlá` | Reel vyšel, jen to nahlas. |
| `render/video selhalo` | Nahlas. ffmpeg si skript stahuje sám (`ensure-ffmpeg.sh`), při výpadku sítě zkouší až 30 min. |
| `tenhle článek už reel má` | Spusť znovu `candidates` a vezmi nový `→ VYBRAT`. |

Rozvržení a bezpečné zóny (sloupec sazby x 80-860, sazba končí na y 1520, Instagram ořezává boky a
kreslí ikony vpravo) jsou v `scripts/render-reel.mjs`. Instagram reel jde s `shouldShareToFeed: false`,
takže nepřibude do mřížky profilu.
