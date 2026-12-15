# Režim POSTY

1 feed post denně (obrázek 1080×1334) na Instagram a Facebook. Ty jen **vybereš článek a napíšeš
titulek, region a dva popisky**. Ve všech příkazech `P` = složka skillu (viz SKILL.md).

## Krok 1 - Prostředí

```bash
P="<složka skillu>"; node "$P/scripts/posts.mjs" check
```

Exit `1` → běh ukonči a napiš, co chybí.

## Krok 2 - Kandidáti

```bash
P="<složka skillu>"; node "$P/scripts/posts.mjs" candidates
```

Vypíše až 3 nejnovější články z okna **včera 18:00 až teď** bez postu, s perexem a odkazem.
`→ SKIP` = dnes se post nedělá, napiš to jednou větou a skonči (není to chyba).

Vyber **jeden**: přednost má ten, který zaujme nejvíc lidí (konkrétní číslo, dopad na hospodáře,
známá značka). Když jsou rovnocenné, vezmi nejnovější.

## Krok 3 - Plán

```bash
cat > /tmp/posty-plan.json <<'JSON'
{"id":"<id článku>","titulek":"<na obrázek>","region":"ČR","ig_text":"<IG>","fb_text":"<FB>"}
JSON
```

- **titulek**: nejvýš 70 znaků, bez výpustky. Když se titulek článku vejde, nech ho. Jinak zkrať
  tak, aby zůstal fakt a číslo (vypouštěj slova, nepřepisuj smysl).
- **region**: podle SKILL.md.
- **ig_text**: 1 až 3 věty, nejvýš 150 znaků bez hashtagů. Hlavní číslo nebo fakt z perexu na začátku.
  Na konec CTA „Uložte si 🔖“ nebo „Celý článek v biu ↗“, nejvýš 2 emoji. Pak prázdný řádek a
  **přesně 5 hashtagů celkem**: 4 pevné `#zemedelstvi #agro #ceskezemedelstvi #profifarmar` + 1 tematický.
  Žádný odkaz.
- **fb_text**: 2 až 4 věty, nejvýš 250 znaků bez hashtagů. Oslov zemědělce, fakt z perexu, pak
  otázka („Co na to říkáte? 💬“). Na konci 1 až 2 hashtagy (tematický + `#profifarmar`). **Bez odkazu**,
  odkaz na článek přidá skript na konec sám (za hashtagy, to je v pořádku).

## Krok 4 - Zkouška a ostrý běh

```bash
P="<složka skillu>"; node "$P/scripts/posts.mjs" run /tmp/posty-plan.json --dry-run
```

Řádky `PLÁN:` = oprav plán a spusť znovu (nejvýš 3 kola). Když dry-run projde:

```bash
P="<složka skillu>"; node "$P/scripts/posts.mjs" run /tmp/posty-plan.json
```

IG jde na 14:30, FB na 14:31:30 (Praha). Po 14:30 pošle IG hned a FB o 90 s později. Při plné frontě
pošle hned a nahlásí to. Když skončí hláškou o limitu Bufferu, počkej 2 minuty a spusť `run` znovu
(nic se neodeslalo). Při jiné chybě sítě nejdřív spusť `candidates`: článek, který už post má,
tam nebude.

## Krok 5 - Shrnutí

Titulek a kategorie, slot (Praha), oba popisky, URL obrázku, Buffer ID pro IG i FB, řádky `HLÁSIT:`
na první řádek.

## Když něco nejde

| Hláška | Co dělat |
|---|---|
| `chybí proměnné prostředí` / `401` | Klíč chybí nebo je neplatný. Běh ukonči. |
| `Buffer list_posts: …` | Bez kontroly duplicit nic neposílat, nahlásit. |
| `kanál facebook v Bufferu chybí` | Post jde aspoň na IG, nahlásit na první řádek. |
| `render má …` / `cover HTTP …` | Nahlásit, nic neposílat. |

Naplánovaná úloha: `CRON_TZ=Europe/Prague 0 6 * * *`, model Haiku.
