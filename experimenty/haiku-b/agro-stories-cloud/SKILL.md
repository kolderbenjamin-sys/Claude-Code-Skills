---
name: agro-stories-cloud
description: "VARIANTA B (experiment, jen zpřesněný text bez nového skriptu). Vytvoří a naplánuje 3 zemědělské STORY (9:16) z článků Profifarmar.cz na Instagram a Facebook přes Buffer. Pro naplánovanou úlohu PF - stories."
---

# Agro-Stories Cloud - varianta B

Neinteraktivní běh. Na nic se neptej. Proveď kroky 1 až 8 přesně v tomto pořadí.
Každý blok bash spusť celý. Když blok skončí chybou, přečti hlášku a postupuj podle sloupce
„Když selže" u kroku. Hodnoty klíčů nikdy nevypisuj.

Na začátku si založ vlastní pracovní složku a všechny dočasné soubory dávej do ní (jiné běhy používají /tmp taky):
`W=$(mktemp -d)` a místo `/tmp/...` piš `$W/...`. Hodnotu `W` si zapamatuj, v každém bloku ji nastav znovu.

Buffer může vrátit `429` (limit požadavků). Pak počkej 120 s (`sleep 120`) a stejné volání zopakuj, nejvýš 2x. U `create_post` je to bezpečné, 429 znamená, že post nevznikl.

**Režimy** (proměnná prostředí):
- `PF_DRY_RUN=1`: proveď kroky 1-4 a z kroku 5 jen render PNG. Nic nenahrávej, neplánuj ani nemaž (krok 3 jen vypiš).
- `PF_TEST=1`: vše jako normálně, ale v kroku 6 přidej do každého `create_post` `"saveToDraft":true`
  a `"tagIds":[<id tagu TEST-HAIKU>]`, public_id začni `test_` a v kroku 7 nic nezapisuj.
  Na konci smaž všechny posty s tagem `TEST-HAIKU` (`list_posts` s `tagIds`, pak `delete_post`).

## Krok 1 - Repo a proměnné

```bash
set -euo pipefail
cd ~ && rm -rf Claude-Code-Skills
git clone https://github.com/kolderbenjamin-sys/Claude-Code-Skills.git
cd Claude-Code-Skills && git checkout -B main origin/main
for v in AI_API_KEY BUFFER_API_KEY CLOUDINARY_CLOUD_NAME CLOUDINARY_API_KEY CLOUDINARY_API_SECRET; do
  [ -n "${!v:-}" ] && echo "$v OK" || { echo "$v CHYBI"; exit 1; }; done
jq length posted-stories-log.json
```

Když selže: klon nebo chybějící proměnná = konec běhu, pošli notifikaci (krok 8).

## Krok 2 - Buffer pomocné funkce

Tento blok vlož na začátek **každého** dalšího bash bloku, který volá Buffer (funkce se mezi bloky nepamatují):

```bash
call_buffer() {  # $1 = nástroj, $2 = argumenty JSON. Vypíše payload, chybu jako "BUFFER_ERROR ..."
  local raw; raw=$(curl -sS -m 90 -X POST https://mcp.buffer.com/mcp \
    -H "Authorization: Bearer $BUFFER_API_KEY" -H "Content-Type: application/json" \
    -H "Accept: text/event-stream, application/json" \
    -d "$(jq -n --arg n "$1" --argjson a "$2" '{jsonrpc:"2.0",id:1,method:"tools/call",params:{name:$n,arguments:$a}}')")
  printf '%s' "$raw" | sed -n 's/^data: //p' | tail -1 | grep . || printf '%s' "$raw"
}
unwrap() { jq -r 'if .error then "BUFFER_ERROR \(.error)" else .result.content[0].text end'; }
ORG=$(call_buffer get_account '{}' | unwrap | jq -r '.organizations[0].organizationId')
CH=$(call_buffer list_channels "{\"organizationId\":\"$ORG\"}" | unwrap)
IG=$(echo "$CH" | jq -r '.[] | select(.service=="instagram" and .isDisconnected==false) | .id')
FB=$(echo "$CH" | jq -r '.[] | select(.service=="facebook" and .isDisconnected==false) | .id')
```

Pozor: ID organizace je v poli `organizationId`, ne `id`. Když `IG` nebo `FB` je prázdné,
ten kanál je odpojený: pokračuj s druhým a nahlas to.

## Krok 3 - Oprav včerejší story s chybou

```bash
# (vlož blok z kroku 2)
SINCE=$(date -u -d "36 hours ago" +%Y-%m-%dT%H:%M:%SZ)
call_buffer list_posts "{\"organizationId\":\"$ORG\",\"status\":[\"error\"],\"first\":50}" | unwrap \
 | jq -c --arg s "$SINCE" '.edges[].node | select(.dueAt >= $s)
   | select(.assets[0].source | test("/story_[^/]+$"))
   | {id, channelService, dueAt, src: .assets[0].source, alt: .assets[0].image.altText}'
```

Pro každý vypsaný řádek (jen soubory `story_*`):
1. `delete_post` s `{"postId":"<id>"}`.
2. Pošli znovu přes `create_post` stejně jako v kroku 6, ale `"mode":"shareNow"` (bez `dueAt`), stejný kanál, `src` a `alt`.
   Instagram `link` najdi v `posted-stories-log.json` (záznam se stejným `image`), jinak `https://profifarmar.cz/`.
3. Do shrnutí: `♻ opraveno: <alt> (<kanál>, původně <dueAt>)`.

V režimu `PF_TEST=1` nebo `PF_DRY_RUN=1` jen vypiš, nic nemaž ani neposílej.

## Krok 4 - Vyber 3 články

```bash
curl -sS -m 60 -H "Authorization: Bearer $AI_API_KEY" "https://profifarmar.cz/api/webhook.php?limit=10000" -o /tmp/a.json
DNES=$(TZ=Europe/Prague date +%F); VCERA=$(TZ=Europe/Prague date -d yesterday +%F)
jq -r --slurpfile log posted-stories-log.json --arg d "$DNES" --arg v "$VCERA" '
  ($log[0] | map(.id)) as $done
  | (.data // .) | map(select(.status=="published" and .cover_image_url != null and ((.id|IN($done[]))|not)))
  | sort_by(.published_at) | reverse | .[:20][]
  | "\(if (.published_at|startswith($d) or startswith($v)) then "ČERSTVÝ" else "starší " end)  \(.published_at[0:16])  cat=\(.category_id)  \(.id)  \(.title)"' /tmp/a.json
```

`published_at` je v pražském čase (`+01`/`+02`), prefix data stačí.

**Výběr, přesně v tomto pořadí:**
1. Vezmi všechny `ČERSTVÝ` od shora, nejvýš 3.
2. Když jich je méně než 3, doplň `starší` od shora. Článek starší než 42 dní **přeskoč**, když jde o
   počasí, fázi roku (setí, sklizeň, žně, orba), termíny a lhůty, ceny a trhy, nebo má v titulku
   „aktuálně / tento týden / právě teď". Technika, historie, portréty a vysvětlující články projdou vždy.
3. Když ani tak nejsou 3, vezmi kolik jich je.

Kategorie neřeš, klidně všechny tři ze stejné.

Pro každý vybraný článek si zapiš: `id`, `slug`, `title`, `category_id`, `cover_image_url`, `published_at`.

## Krok 5 - Vizuál (pro každý článek)

Hodnoty:
- **TITULEK**: max 70 znaků, zachovej čísla, žádné `…`, nevysekávej uprostřed slova. Krátký titulek nech.
- **KATEGORIE** podle `category_id`: 1 ROSTLINNÁ VÝROBA, 2 ŽIVOČIŠNÁ VÝROBA, 3 TECHNIKA, 4 LEGISLATIVA, 5 TRHY & CENY, 6 AGROEKOLOGIE.
- **DATUM**: měsíc a rok z `published_at` velkými česky + region, např. `PROSINEC 2026 · ČR`.
  Region = kde se zpráva odehrává: jedna cizí země → ta země velkými (`SLOVENSKO`, `BRAZÍLIE`);
  téma celé EU → `EU`; vše ostatní včetně globálních značek prodávaných u nás → `ČR`.
- **KRATKE_ID**: prvních 12 znaků `id` bez pomlček.

```bash
S=.claude/skills/agro-stories-cloud
# Originál coveru: z URL odstraň zmenšení, které dělá úloha cover kvalita (např. /f_auto,q_auto,w_600/)
curl -sS -m 90 "$(echo '<cover_image_url>' | sed -E 's#/image/upload/(f_auto,q_auto,w_[0-9]+/)+#/image/upload/#')" -o /tmp/cover_<KRATKE_ID>.bin
jq -n --arg t "<TITULEK>" --arg k "<KATEGORIE>" --arg d "<DATUM>" \
  '{titulek:$t,kategorie:$k,datum:$d,coverPath:"/tmp/cover_<KRATKE_ID>.bin",assetsDir:"'$S'/assets"}' > /tmp/s_<KRATKE_ID>.json
node $S/scripts/render-story.mjs /tmp/s_<KRATKE_ID>.json /tmp/s_<KRATKE_ID>.png
```

Upload na Cloudinary (JPEG baseline, jinak ho Instagram odmítne):

```bash
PID="story_<RRRR-MM z published_at>_<KRATKE_ID>"   # v PF_TEST=1 začni "test_"
EAGER="w_1080,c_scale,q_auto:good,f_jpg,fl_progressive:none"; TS=$(date +%s)
SIG=$(printf "eager=%s&folder=SOCIALS&overwrite=true&public_id=%s&timestamp=%s%s" "$EAGER" "$PID" "$TS" "$CLOUDINARY_API_SECRET" | sha1sum | cut -d' ' -f1)
curl -sS -m 120 "https://api.cloudinary.com/v1_1/$CLOUDINARY_CLOUD_NAME/image/upload" \
  -F "file=@/tmp/s_<KRATKE_ID>.png" -F "api_key=$CLOUDINARY_API_KEY" -F "timestamp=$TS" -F "signature=$SIG" \
  -F "folder=SOCIALS" -F "public_id=$PID" -F "overwrite=true" -F "eager=$EAGER" | jq -r '.eager[0].secure_url'
```

Výsledná URL musí končit `.jpg`. Když ne, zkus upload jednou znovu po 5 s, pak článek vynech a nahlas.

## Krok 6 - Naplánuj v Bufferu

Sloty v pražském čase: **06:30, 12:00, 20:00**. Nejnovější článek dostane nejbližší slot.
Slot, který už dnes uplynul, posuň na zítřek. Facebook jde o 90 s později než Instagram.

```bash
due() { local e; e=$(TZ=Europe/Prague date -d "today $1" +%s); [ "$e" -le "$(date +%s)" ] && e=$(TZ=Europe/Prague date -d "tomorrow $1" +%s); date -u -d "@$(( e + ${2:-0} ))" +%Y-%m-%dT%H:%M:%SZ; }
due 06:30; due 06:30 90   # IG, FB
```

Pro každý článek 2 volání (vlož blok z kroku 2):

```bash
call_buffer create_post "$(jq -n --arg c "$IG" --arg u "<JPG_URL>" --arg a "<TITULEK>" --arg d "$(due <SLOT>)" --arg l "https://profifarmar.cz/clanek/<slug>/" \
 '{channelId:$c, assets:[{image:{url:$u,metadata:{altText:$a}}}], mode:"customScheduled", dueAt:$d, schedulingType:"automatic",
   metadata:{instagram:{type:"story",shouldShareToFeed:false,link:$l}}}')" | unwrap
call_buffer create_post "$(jq -n --arg c "$FB" --arg u "<JPG_URL>" --arg a "<TITULEK>" --arg d "$(due <SLOT> 90)" \
 '{channelId:$c, assets:[{image:{url:$u,metadata:{altText:$a}}}], mode:"customScheduled", dueAt:$d, schedulingType:"automatic",
   metadata:{facebook:{type:"story"}}}')" | unwrap
```

- Story nemá žádný `text`. Odkaz článku končí lomítkem.
- Odpověď obsahuje `limit`, `quota`, `maximum` nebo `upgrade` → fronta je plná: pošli stejný post znovu
  s `"mode":"shareNow"` (bez `dueAt`) a do shrnutí napiš, že story vyšla ihned.
- Jiná chyba (`BUFFER_ERROR`, `MCP error`) → ten post vynech a nahlas.
- Timeout → **neopakuj**. Nejdřív `list_posts` se `status:["scheduled"]` a zkontroluj, jestli post nevznikl.

## Krok 7 - Log do main

Jen pro články, kde prošel aspoň jeden `create_post`, a ne v režimu `PF_TEST=1`:

```bash
jq --arg ts "$(TZ=Europe/Prague date +%F)" '. + [
  {id:"<id>", slug:"<slug>", posted_at:$ts, slot:"06:30", image:"<JPG_URL>", url:"https://profifarmar.cz/clanek/<slug>/"}
]' posted-stories-log.json > /tmp/log.json && mv /tmp/log.json posted-stories-log.json
git add posted-stories-log.json
git commit -m "agro-stories-cloud: naplánovány story $(TZ=Europe/Prague date +%F)"
git pull --rebase origin main && git push origin main
```

(Jeden záznam za článek, `slot` = jeho slot, nebo `shareNow (fallback)`.)
Když push selže: `git push origin HEAD:claude/stories-state` a nahlas to jako CHYBU BĚHU na prvním řádku.

## Krok 8 - Shrnutí a notifikace

Shrnutí česky: první řádek `OK - 3 story naplánovány` nebo co selhalo; za každou story slot, titulek,
kategorie, URL obrázku, Buffer ID za IG a FB; kolik bylo čerstvých článků a které starší jsi doplnil;
výsledek kroku 3; kam se uložil log.

`PushNotification` (text v `<routine_summary>`) jen při: chybějící proměnné, selhaném renderu nebo
uploadu, vynechaném postu, méně než 3 slotech, `shareNow` kvůli plné frontě, nebo push logu mimo main.
Úspěšný běh se nehlásí. První věta = co je rozbité a co má Ben udělat.
