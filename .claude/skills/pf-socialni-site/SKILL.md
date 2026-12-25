---
name: pf-socialni-site
description: "Příspěvky Profi Farmář na Instagram, Facebook a YouTube Shorts přes Buffer z publikovaných článků na Profifarmar.cz. Tři samostatné režimy: STORIES (statické story 9:16, jedna za každý nový článek, starší se nedoplňují), POSTY (1 feed post 1080×1334 denně) a REELS (1 video 9:16, 8 s, i na YouTube Shorts). Vždy proveď JEN režim, o který jde, ostatní nespouštěj. Mechaniku (výběr článků, render, Cloudinary, Buffer, duplicity) dělají skripty, model píše jen titulky, region a popisky. Funguje v cloudu i lokálně, neinteraktivně pro naplánované úlohy i ručně. Nepoužívej pro kampaně K1/K2 (pf-kampan) ani pro psaní článků (pf-clanky). Trigger keywords: story z článku, udělej stories, naplánuj story, denní post, feed post, udělej post z článku, udělej reel, reel z článku, video z článku, YouTube shorts z článku, PF stories, PF posts, PF reels."
---

# Profi Farmář - sociální sítě

Skill má tři režimy. **Proveď jen ten, o který jde**, a přečti jen jeho návod:

| Režim | Kdy | Návod | Skript |
|---|---|---|---|
| STORIES | story, 9:16 statické, jedna za každý nový článek, bez nových žádná | [references/stories.md](references/stories.md) | `scripts/stories.mjs` |
| POSTY | feed post, příspěvek do feedu | [references/posty.md](references/posty.md) | `scripts/posts.mjs` |
| REELS | reel, video, YouTube Shorts | [references/reels.md](references/reels.md) | `scripts/reels.mjs` |

Když zadání režim neříká a z kontextu není jasný, zeptej se (v neinteraktivní úloze nedělej nic
a napiš, že chybí režim). Nikdy nespouštěj víc režimů, než kolik jich zadání chce.

## Společná pravidla

**Cesta ke skillu.** Skripty leží ve složce tohoto skillu (řádek „Base directory for this skill“
při jeho načtení). Každý příkaz Bash běží v novém shellu, proto ji dej na začátek každého příkazu:

```bash
P="<složka skillu>"; node "$P/scripts/stories.mjs" check
```

Když cestu neznáš: `P=$(dirname "$(find ~ /home /mnt -path '*pf-socialni-site/SKILL.md' 2>/dev/null | head -1)")`.

**Skripty.**
- Každý příkaz končí řádkem `RESULT {...}`. Řiď se jím, ne dojmem z výpisu.
- Exit `0` = v pořádku, `2` = hotovo s problémy (řádky `HLÁSIT:`), `1` = selhalo.
- Buffer ani Cloudinary nikdy nevolej sám mimo skript. `run` nikdy nespouštěj dvakrát se stejným plánem.
- Limit požadavků Bufferu (429) skript čeká sám. Ty nic neopakuj.
- Pracovní soubory (plán) piš do `/tmp`, ne do složky skillu.
- Hodnoty klíčů nikdy nevypisuj. Proměnné: `AI_API_KEY`, `BUFFER_API_KEY`, `CLOUDINARY_CLOUD_NAME`,
  `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`.

**Region** (VELKÝMI, kde se zpráva odehrává, ne odkud je čtenář):
- firma, stroj, farma nebo událost v jedné cizí zemi → ta země: `SLOVENSKO`, `BRAZÍLIE`, `USA`
- rozhodnutí nebo peníze EU (Komise, Rada, CAP, mimořádná pomoc z Bruselu), i když se týká Česka → `EU`
- všechno ostatní, včetně českých opatření a globálních značek prodávaných u nás → `ČR`

**Texty.** Česky, sledujícím vykáme, žádné dlouhé pomlčky. Značka se píše „Profi Farmář“ s mezerou.
Čísla a fakta jen z článku, nic nedomýšlej.

**Duplicity.** Nic se necommituje ani nezapisuje. Co už vyšlo, poznají skripty z Bufferu podle názvu
souboru (`story_`, `social_`, `reel_` + `<RRRR-MM>_<id článku>`) a ze zamrazené historie v `data/`.

**Testy.**
- `--dry-run` nebo `PF_DRY_RUN=1`: jen render do `/tmp`, nic se nenahraje ani nenaplánuje.
- `--test` nebo `PF_TEST=1`: v Bufferu vzniknou jen **koncepty** s tagem `TEST-HAIKU`, nic nevyjde.
  Smaže je `node "$P/scripts/stories.mjs" cleanup-test` (maže všechny koncepty s tímto tagem).
  `cleanup-test` maže i testovací soubory na Cloudinary (jen `SOCIALS/test_*`, ostré mají `story_`/`social_`/`reel_`).
  **Pravidlo úklidu (Ben 18. 12.):** každý testovací běh začíná `cleanup-test` (smaže zbytky předchozího testu)
  a po vyhodnocení se spustí `cleanup-test` znovu. Testovací koncepty a soubory se nikdy nehromadí.
  Žádné `rm -rf` ani subagent kvůli úklidu, stačí tento příkaz.
  Testovací koncept postu a reelu má čas zítra (Buffer chce budoucí čas), ostrý běh jde na dnešní slot.
- Testy jednotlivých režimů nespouštěj souběžně: Buffer pak vrací limit požadavků (429).

**Shrnutí a notifikace.** Shrnutí česky, první řádek = výsledek nebo co selhalo. Nikdy nehlas úspěch,
který neproběhl. `PushNotification` (text v `<routine_summary>`) jen při exit `1` nebo řádku `HLÁSIT:`;
první věta = co je rozbité a co má Ben udělat. Úspěch a skip se nehlásí.

**Obrázky** se nikdy negenerují přes placené API. Skripty berou jen titulní obrázek článku.
Design (barvy, písma, bezpečné zóny) je v `scripts/render-story.mjs` a `scripts/render-reel.mjs`;
story a feed post sdílejí jeden renderer, ať vypadají jako jedna rodina.
