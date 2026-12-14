---
name: agro-socials-cloud
description: "Denní feed post Profi Farmář na Instagram a Facebook přes Buffer, neinteraktivně (cloud Routine). Vezme jeden z nejnovějších publikovaných článků na Profifarmar.cz, který ještě nemá post, vyrenderuje vlastní vizuál 1080×1334 v brandu (stejný design jako story), nahraje ho na Cloudinary a naplánuje IG + FB na 14:30. Na rozdíl od agro-socials-local nepoužívá Canvu a na nic se neptá. Trigger keywords: agro social cloud, denní post, feed post, routine social, naplánuj příspěvek, PF posts."
---

# Denní feed post (IG + FB)

Běh je neinteraktivní: na nic se neptej. Celou mechaniku dělá `scripts/posts.mjs`
(výběr kandidátů, duplicity, render, Cloudinary, Buffer). Ty jen **vybereš článek a napíšeš
titulek, region a dva popisky**. Hodnoty klíčů nikdy nevypisuj.

Všechny příkazy spouštěj z kořene repa Claude-Code-Skills:

```bash
P=.claude/skills/agro-socials-cloud/scripts/posts.mjs
```

Skript končí řádkem `RESULT {json}`. Exit 0 = OK, 1 = chyba (nic nevyšlo), 2 = částečně,
řádky `HLÁSIT:` patří do shrnutí.

---

## Krok 1 - Kontrola

```bash
node $P check
```

Exit 1 = chybí proměnná nebo soubor. Běh ukonči a napiš, co chybí.

## Krok 2 - Kandidáti

```bash
node $P candidates
```

Vypíše až 3 nejnovější články z okna **včera 18:00 až teď**, které ještě nemají post,
s perexem a odkazem. Když vypíše `→ SKIP`, dnes se post nedělá: napiš to jednou větou a skonči
(není to chyba).

Vyber **jeden** článek:

- Přednost má ten, který zaujme nejvíc lidí: konkrétní číslo, dopad na hospodáře, známá značka.
- Když jsou rovnocenné, vezmi nejnovější.

## Krok 3 - Plán

Napiš `plan.json` do pracovní složky (ne do repa):

```json
{
  "id": "<id článku>",
  "titulek": "<titulek na obrázek>",
  "region": "ČR",
  "ig_text": "<popisek pro Instagram>",
  "fb_text": "<popisek pro Facebook>"
}
```

**titulek** - nejvýš 70 znaků, bez výpustky. Když se titulek článku vejde, nech ho beze změny.
Jinak ho zkrať tak, aby zůstal fakt a číslo.

**region** - VELKÝMI: jedna cizí země → ta země (SLOVENSKO, BRAZÍLIE); téma celé EU → EU;
všechno ostatní, i světové značky prodávané u nás → ČR.

**ig_text** - 1 až 3 věty, nejvýš 150 znaků bez hashtagů.
- Hlavní číslo nebo fakt z perexu hned na začátku. Nic nepřidávej, co v perexu není.
- Na konec věty CTA „Uložte si 🔖“ nebo „Celý článek v biu ↗“. Nejvýš 2 emoji.
- Prázdný řádek a pak **přesně 5 hashtagů**: `#zemedelstvi #agro #ceskezemedelstvi #profifarmar` + 1 tematický.
- Žádný odkaz.

**fb_text** - 2 až 4 věty, nejvýš 250 znaků bez hashtagů.
- Komunitní tón, oslov zemědělce. Fakt z perexu, pak otázka nebo výzva („Co na to říkáte? 💬“).
- Na konci **1 až 2 hashtagy** (tematický + `#profifarmar`).
- **Bez odkazu**, odkaz na článek přidá skript sám.

Značka se píše „Profi Farmář“ s mezerou. Nevymýšlej čísla.

## Krok 4 - Zkouška a ostrý běh

```bash
node $P run plan.json --dry-run
```

- Řádky `PLÁN:` = oprav `plan.json` podle nich a spusť znovu (nejvýš 3 kola).
- Dry-run projde = spusť ostře:

```bash
node $P run plan.json
```

Skript naplánuje IG na 14:30 a FB na 14:31:30 (Praha). Když už je po 14:30, pošle IG ihned
a FB o 90 s později. Při plné frontě Bufferu pošle post ihned a nahlásí to.

Při `PF_DRY_RUN=1` zůstane i tenhle ostrý `run` nanečisto.

Na limit požadavků Bufferu (429) skript čeká sám. Když přesto skončí hláškou o limitu,
počkej 2 minuty a spusť `run` znovu (nic se neodeslalo). Při jiné chybě sítě nejdřív spusť
`candidates`: článek, který už post má, tam nebude. Nikdy nespouštěj `run` dvakrát
pro článek, který už post má.

## Krok 5 - Shrnutí

Napiš: titulek a kategorii, slot (Praha), oba popisky, URL obrázku, Buffer ID pro IG i FB
a všechny řádky `HLÁSIT:` (ty patří na první řádek). Nikdy nehlas úspěch, který neproběhl.

Notifikaci (PushNotification) pošli **jen** když `check` nebo `run` skončí kódem 1 nebo 2.
První věta = co se stalo a co má Ben udělat.

---

## Jak se hlídají duplicity

Nic se necommituje. Článek už post má, když:
- je v zamrazeném logu `posted-social-log.json` (historie z repa ProfiFarmar-socials),
- nebo v Bufferu leží post se souborem `social_<YYYY-MM>_<id>.jpg`,
- nebo FB text postu v Bufferu obsahuje odkaz na jeho slug (starší posty).

## Testovací režimy

| Přepínač | Co se stane |
|---|---|
| `--dry-run` nebo `PF_DRY_RUN=1` | jen render, nic se nenahraje ani nenaplánuje, vypíše cestu k náhledu |
| `--test` nebo `PF_TEST=1` | nahraje `test_social_…`, v Bufferu uloží **koncepty** na zítřek s tagem TEST-HAIKU |
| `node $P cleanup-test` | smaže všechny posty s tagem TEST-HAIKU |

## Chybové stavy

| Hláška | Co udělat |
|---|---|
| `chybí proměnné prostředí` | Doplnit v Environment úlohy, běh ukončit |
| `Profifarmar API vrátilo 401` | Neplatný `AI_API_KEY`, běh ukončit |
| `Buffer list_posts: …` | Bez kontroly duplicit nic neposílat, nahlásit |
| `kanál facebook v Bufferu chybí` | Post jde aspoň na IG, nahlásit na první řádek |
| `render má …` / `cover HTTP …` | Nahlásit, nic neposílat |

Obrázky se nikdy negenerují přes placené API (viz CLAUDE.md). Skript bere jen titulní obrázek článku.
