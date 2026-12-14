---
name: profifarmar-reels
description: "VARIANTA B (experiment, jen zpřesněný text bez nového skriptu). Vyrobí 1 reel (9:16 video) z článku Profifarmar.cz a naplánuje ho na Instagram, Facebook a YouTube na 18:00 přes Buffer. Pro naplánovanou úlohu PF - reels."
---

# Profi Farmář Reels - varianta B

Neinteraktivní běh. Na nic se neptej. Proveď kroky 1 až 7 přesně v tomto pořadí. Za běh vznikne
nejvýš **jeden** reel. Hodnoty klíčů nikdy nevypisuj.

Dočasné soubory dávej do vlastní složky: `W=$(mktemp -d)` a místo `/tmp/...` piš `$W/...` (v každém bloku ji nastav znovu).
Buffer `429` (limit požadavků) → `sleep 120` a stejné volání zopakuj, nejvýš 2x; post při 429 nevznikl.

**Režimy** (proměnná prostředí):
- `PF_DRY_RUN=1`: kroky 1-4, dál nic (jen video v `/tmp`).
- `PF_TEST=1`: vše jako normálně, ale public_id začni `test_` a do každého `create_post` přidej
  `"saveToDraft":true` a `"tagIds":[<id tagu TEST-HAIKU>]`; `dueAt` dej na zítřek. Na konci smaž
  všechny posty s tagem `TEST-HAIKU`. Kontrolu duplicit v kroku 2 ignoruj.

## Krok 1 - Repo a proměnné

```bash
set -euo pipefail
cd ~ && rm -rf Claude-Code-Skills
git clone https://github.com/kolderbenjamin-sys/Claude-Code-Skills.git
cd Claude-Code-Skills && git checkout -B main origin/main
for v in AI_API_KEY BUFFER_API_KEY CLOUDINARY_CLOUD_NAME CLOUDINARY_API_KEY CLOUDINARY_API_SECRET; do
  [ -n "${!v:-}" ] && echo "$v OK" || { echo "$v CHYBI"; exit 1; }; done
```

Chybí proměnná nebo selhal klon = konec, notifikace (krok 7).

**Buffer funkce** - vlož na začátek každého bash bloku, který volá Buffer:

```bash
call_buffer() {
  local raw; raw=$(curl -sS -m 120 -X POST https://mcp.buffer.com/mcp \
    -H "Authorization: Bearer $BUFFER_API_KEY" -H "Content-Type: application/json" \
    -H "Accept: text/event-stream, application/json" \
    -d "$(jq -n --arg n "$1" --argjson a "$2" '{jsonrpc:"2.0",id:1,method:"tools/call",params:{name:$n,arguments:$a}}')")
  printf '%s' "$raw" | sed -n 's/^data: //p' | tail -1 | grep . || printf '%s' "$raw"
}
unwrap() { jq -r 'if .error then "BUFFER_ERROR \(.error)" else .result.content[0].text end'; }
ORG=$(call_buffer get_account '{}' | unwrap | jq -r '.organizations[0].organizationId')
CH=$(call_buffer list_channels "{\"organizationId\":\"$ORG\"}" | unwrap)
chid() { echo "$CH" | jq -r --arg s "$1" '.[] | select(.service==$s and .isDisconnected==false) | .id'; }
IG=$(chid instagram); FB=$(chid facebook); YT=$(chid youtube)
```

ID organizace je v poli `organizationId`, ne `id`. Prázdné `IG`/`FB`/`YT` = kanál odpojený: vydej
na ostatní a nahlas to na prvním řádku shrnutí.

## Krok 2 - Vyber článek

```bash
# (vlož Buffer funkce)
call_buffer list_posts "{\"organizationId\":\"$ORG\",\"status\":[\"sent\",\"scheduled\",\"sending\",\"error\"],\"first\":100}" | unwrap \
  | jq -r '.edges[].node.assets[0].source // empty' | sed -n 's#.*/reel_[0-9-]*_\(.*\)\.mp4$#\1#p' | sort -u > /tmp/ma_reel.txt
curl -sS -m 60 -H "Authorization: Bearer $AI_API_KEY" "https://profifarmar.cz/api/webhook.php?limit=10000" -o /tmp/a.json
OD=$(TZ=Europe/Prague date -d "yesterday 18:00" +%s); DO=$(date +%s)
B='massey ferguson|case ih|john deere|fendt|new holland|kubota|claas|valtra|bednar|kinze|precision planting|amazone|strautmann|cutaro|kuhn|krone|rostselmash|zetor|väderstad|horsch|lemken|pöttinger|rauch|grimme|sms agro|agco|kverneland|monosem|joskin|tigo|farmet|maschio|gaspardo|deutz|steyr|mccormick|landini|arbos|solis|mahindra|iseki|yanmar|goldoni|antonio carraro'
jq -r --argjson od "$OD" --argjson do "$DO" --arg b "$B" --rawfile ma /tmp/ma_reel.txt '
  ($ma | split("\n")) as $hotove
  | (.data // .)[] | select(.status=="published" and .cover_image_url != null)
  | (.published_at[0:19] | strptime("%Y-%m-%d %H:%M:%S") | mktime) as $t0
  | (.published_at[19:22] | ltrimstr("+") | tonumber? // 0) as $off | ($t0 - $off*3600) as $t
  | select($t >= $od and $t <= $do)
  | (if .category_id==3 and (.title|ascii_downcase|test($b)) then 1 elif .category_id==3 then 2 else 3 end) as $tier
  | .id as $id
  | "\($tier)\t\($t)\t\(if ($hotove|index($id)) then "MA_REEL" else "volny" end)\t\(.id)\t\(.slug)\t\(.title)"' /tmp/a.json \
  | sort -t$'\t' -k1,1n -k2,2nr
```

Výstup je seřazený: tier 1 technika se značkou, tier 2 technika, tier 3 cokoli; uvnitř nejnovější.
**Vezmi první řádek se stavem `volny`.** Žádný řádek nebo všechny `MA_REEL` → dnes skip: napiš důvod
do shrnutí a skonči bez notifikace.

## Krok 3 - Texty

Perex vezmi z meta popisu stránky:
`curl -s https://profifarmar.cz/clanek/<slug>/ | grep -o '<meta name="description" content="[^"]*"'`
Napiš:
- **TITULEK**: ~50 znaků, max 60. Čísla zachovej, žádné `…`, neusekávej uprostřed slova.
- **FAKT**: jedna věta, max 200 znaků, fakt z titulku nebo perexu. Nic nedomýšlej. Bez hashtagů a emoji.
- **POPISEK** = FAKT + prázdný řádek + `Více si přečtěte v našem novém článku na profifarmar.cz`
- **KATEGORIE**: 1 ROSTLINNÁ VÝROBA, 2 ŽIVOČIŠNÁ VÝROBA, 3 TECHNIKA, 4 LEGISLATIVA, 5 TRHY & CENY, 6 AGROEKOLOGIE.
- **DATUM**: měsíc a rok publikace velkými česky + region, např. `PROSINEC 2026 · ČR`. Region = kde se
  zpráva odehrává: jedna cizí země → ta země velkými; téma celé EU → `EU`; jinak `ČR`.

## Krok 4 - Video

```bash
S=.claude/skills/profifarmar-reels
curl -sS -m 90 "$(echo '<cover_image_url>' | sed -E 's#/image/upload/(f_auto,q_auto,w_[0-9]+/)+#/image/upload/#')" -o /tmp/r.cover
jq -n --arg t "<TITULEK>" --arg k "<KATEGORIE>" --arg d "<DATUM>" \
  '{titulek:$t,kategorie:$k,datum:$d,coverPath:"/tmp/r.cover",assetsDir:"'$S'/assets",layout:"gradient",columns:"edge",layers:true}' > /tmp/r.json
node $S/scripts/render-reel.mjs /tmp/r.json /tmp/r.png
bash $S/scripts/png-to-reel.sh --overlay /tmp/r.fg.png /tmp/r.bg.png /tmp/r.mp4 8
FF=$(bash $S/scripts/ensure-ffmpeg.sh)
$FF -v error -i /tmp/r.cover -vf "scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,crop=900:420:0:1000,format=gray,scale=1:1" -f rawvideo - | od -An -tu1
```

Poslední číslo je jas pod titulkem (0-255). Nad 140 reel vydej, ale nahlas to. ffmpeg se stahuje
sám a může to trvat několik minut, to je normální.

## Krok 5 - Cloudinary

```bash
PID="reel_<RRRR-MM z published_at>_<id článku>"   # v PF_TEST=1: "test_reel_..."
TS=$(date +%s)
SIG=$(printf "folder=SOCIALS&overwrite=true&public_id=%s&timestamp=%s%s" "$PID" "$TS" "$CLOUDINARY_API_SECRET" | sha1sum | cut -d' ' -f1)
curl -sS -m 300 "https://api.cloudinary.com/v1_1/$CLOUDINARY_CLOUD_NAME/video/upload" \
  -F "file=@/tmp/r.mp4" -F "api_key=$CLOUDINARY_API_KEY" -F "timestamp=$TS" -F "signature=$SIG" \
  -F "folder=SOCIALS" -F "public_id=$PID" -F "overwrite=true" | jq -r '.secure_url'
```

Prázdná URL → zkus po 5 s ještě jednou, pak konec s notifikací.

## Krok 6 - Buffer (18:00 Praha)

Časy: IG 18:00:00, FB 18:01:30, YT 18:03:00. Když už je po 18:00, použij `"mode":"shareNow"` bez
`dueAt` a mezi kanály počkej 90 s (`sleep 90`).

```bash
# (vlož Buffer funkce)
T=$(TZ=Europe/Prague date -d "today 18:00" +%s); D() { date -u -d "@$(( T + $1 ))" +%Y-%m-%dT%H:%M:%SZ; }
post() {  # $1 kanál  $2 dueAt  $3 metadata JSON
  call_buffer create_post "$(jq -n --arg c "$1" --arg t "<POPISEK>" --arg u "<VIDEO_URL>" --arg n "<TITULEK>" --arg d "$2" --argjson m "$3" \
   '{channelId:$c, text:$t, assets:[{video:{url:$u, metadata:{title:$n, thumbnailOffset:1000}}}],
     mode:"customScheduled", dueAt:$d, schedulingType:"automatic", metadata:$m}')" | unwrap; }
post "$IG" "$(D 0)"   '{"instagram":{"type":"reel","shouldShareToFeed":false}}'
post "$FB" "$(D 90)"  '{"facebook":{"type":"reel"}}'
post "$YT" "$(D 180)" "$(jq -n --arg n "<TITULEK>" '{youtube:{type:"short",title:$n,categoryId:"22",notifySubscribers:false}}')"
```

- `shouldShareToFeed:false` je povinné: reel nesmí do mřížky profilu.
- YouTube potřebuje `title`, `type` a `categoryId`.
- Odpověď `BUFFER_ERROR` / `MCP error` → nahlas, ostatní kanály dokonči.
- Timeout → **neopakuj**. Zkontroluj `list_posts` se `status:["scheduled","sent"]`, jestli post nevznikl.

## Krok 7 - Shrnutí a notifikace

Shrnutí česky: první řádek `OK - reel naplánován na 18:00` / `skip - <důvod>` / co selhalo; který
tier vyhrál (a proč ne tier 1); titulek, celý popisek, jas, URL videa, ID a stav za IG, FB, YT.
Nic se nezapisuje ani necommituje.

`PushNotification` (text v `<routine_summary>`) jen při selhání, chybějícím kanálu, odmítnutém postu
nebo jasu nad 140. Úspěch a skip se nehlásí. První věta = co je rozbité a co má Ben udělat.
