---
name: agro-cover-image-gemini
description: >
  Vygeneruje NOVÝ cover (titulní) obrázek pro článek na Profifarmar.cz pomocí Gemini
  v prohlížeči a nastaví ho k článku. Na rozdíl od agro-cover-image (který nahrává JIŽ
  EXISTUJÍCÍ obrázek ze složky) tento skill obrázek sám VYTVOŘÍ: z článku vytáhne, co má být
  na obrázku (konkrétní stroj, období, plodina, místo), sestaví detailní prompt ve stylu
  dokumentární fotografie, nechá ho vygenerovat v Gemini, výsledek zkontroluje (sedí stroj,
  žádný text, logo ani AI chyby), nahraje na Cloudinary a nastaví cover_image_url a alt.
  Použij vždy, když uživatel chce VYGENEROVAT cover obrázek přes AI/Gemini, nebo řekne
  "vygeneruj obrázek k článku", "udělej cover přes Gemini", "AI obrázek na titulku",
  "vytvoř titulku pomocí AI", "nemám obrázek, vygeneruj nějaký", "Gemini cover image",
  "lepší obrázek k článku".
---

# Agro Cover Image — generování přes Gemini

Vytvoří titulní obrázek k článku na Profifarmar.cz v Gemini a nastaví ho k článku. Když
uživatel už hotový obrázek má, použij místo toho `agro-cover-image`.

Kroky jdou v pevném pořadí 1 → 8. Nepřeskakuj je a nic nezkracuj — hlavně ne prompt
v Kroku 3, na jeho délce a přesnosti stojí kvalita výsledku.

## Pravidla, která platí vždy

1. **Generuje se jen v Gemini v prohlížeči.** Nikdy `mcp__Cloudinary__generate-image`,
   `mcp__Cloudinary__generate-image-from-images` ani jiný placený generátor (OpenAI images,
   Replicate, Fal, Gemini API). Cloudinary je jen úložiště hotového souboru.
2. **Žádní lidé na obrázku.** Lidé v generovaných fotkách mají zdeformované ruce a obličeje
   a prompty s člověkem v Gemini opakovaně zamrzaly (25. 8. 2026).
3. **Žádný text, logo, nápis ani SPZ na obrázku.** AI je kreslí zkomoleně a falešné logo na
   stroji konkrétní značky je zavádějící. Značka se pozná podle barvy a tvaru.
4. **Status článku neměň, pokud zadání výslovně neříká „publikuj".** Některé drafty čekají
   na pozdější vydání (např. naplánované seriály). Bez pokynu jen doplň cover a alt.
5. **Nikdy nepublikuj článek bez obrázku.**
6. Klíče jen z proměnných prostředí (viz `SECRETS.md`), nikdy je nevypisuj.

---

## Krok 1 — Vyber článek

Když volající zadal článek (id, slug nebo titulek), vezmi ten. Jinak vezmi nejnovější
článek bez coveru.

```powershell
$token = [System.Environment]::GetEnvironmentVariable('AI_API_KEY', 'User')
if (-not $token) { Write-Output "[COVER-GEMINI] CHYBA — AI_API_KEY není nastavena. Viz SECRETS.md."; exit 1 }
# Bez ?limit vrací API jen 100 záznamů — vždy limit=10000.
$r = Invoke-WebRequest -Uri "https://profifarmar.cz/api/webhook.php?limit=10000" -Method GET `
  -Headers @{ "Authorization" = "Bearer $token" } -UseBasicParsing
$all = ($r.Content | ConvertFrom-Json).data
$todo = $all | Where-Object { -not $_.cover_image_url }
$todo | Select-Object id, slug, status, title, meta_description | Format-List
```

Bez coveru nic? Ukonči: `[COVER-GEMINI] INFO — všechny články už mají cover image. Žádná akce.`

Ulož si `[ARTICLE]` = `{ id, slug, title, meta_title, meta_description, status }`.

## Krok 2 — Karta obrázku (co přesně má být vidět)

API vrací jen titulek a `meta_description`. U publikovaného článku si přečti i text
stránky `https://profifarmar.cz/clanek/<slug>/` (WebFetch nebo `Invoke-WebRequest`).

Vyplň tuhle kartu. Každý řádek musí být **konkrétní a viditelný** — ne „zemědělství",
ale „pšenice ve fázi metání".

```
TYP ČLÁNKU:   novinka stroje | historický stroj | plodina/počasí | ekonomika/dotace | zvířata | krajina/tradice
HLAVNÍ OBJEKT: (stroj: značka, model, verze, typ; jinak plodina / zvíře / místo)
ZNAKY:        3 viditelné znaky, podle kterých ho čtenář pozná (barva, kabina, pásy, počet náprav, tvar kapoty…)
OBDOBÍ:       rok nebo dekáda (u historických strojů povinné)
DĚJ:          co objekt dělá (orba, sklizeň, stojí na dvoře, postřik…)
PROSTŘEDÍ:    kde v ČR (Haná, jižní Morava, Vysočina, statek, stáj, sad…)
SEZÓNA:       měsíc / fáze plodiny, musí sedět k ději (žádná sklizeň v březnu)
SVĚTLO:       denní doba a počasí
```

Když znaky stroje neznáš jistě, dohledej je (web výrobce, Wikipedie) — 1–2 hledání stačí.
Když je téma abstraktní (ceny, dotace, zákon), zvol fyzickou scénu, která ho nese — viz
recept R4 v `references/prompt-recepty.md`.

## Krok 3 — Sestav prompt

Otevři `references/prompt-recepty.md`, vyber recept podle TYPU ČLÁNKU a dosaď hodnoty
z karty. Prompt je **anglicky, celými větami** (jako zadání fotografovi, ne seznam
klíčových slov) a má šest bloků v tomhle pořadí:

1. **Objekt** — přesný stroj/plodina/zvíře + 3 znaky z karty
2. **Děj** — co dělá
3. **Prostředí** — kde v ČR, co je v pozadí
4. **Světlo a sezóna** — denní doba, počasí, měsíc
5. **Fotoaparát a kompozice** — úhel, výška, objektiv (35/50/70 mm), kolik místa objekt zabírá
6. **Společný konec** — vlož doslova z `references/prompt-recepty.md` (styl dokumentární
   fotografie, 16:9, objekt uprostřed kvůli ořezu na 4:5 a 1:1, zákazy lidí, textu, log a
   mechanických chyb)

Nepiš „4k, masterpiece, ultra realistic, trending" — dnešní modely na to nereagují a
výsledek pak vypadá jako reklamní render. Ulož jako `[IMAGE_PROMPT]`.

## Krok 4 — Vygeneruj obrázek v Gemini

### Který prohlížeč

Gemini (účet Profi Farmář) je přihlášené v obou prohlížečích na Benově PC. Liší se ve stahování:

| Prohlížeč | Nástroje | Generování | Stažení souboru |
|---|---|---|---|
| Claude in Chrome | `mcp__claude-in-chrome__*` | ano | **ano, rovnou do `Downloads`** |
| vestavěný prohlížeč Claude | `mcp__Claude_Browser__*` (session v desktopové aplikaci) nebo `mcp__remote-devices__Claude_Browser__*` (cloudová session připojená k PC) | ano | **ne samo**: klik na stažení otevře v panelu prohlížeče dialog Uložit, který musí potvrdit Ben (ověřeno 14. 12. 2026) |

- **Vždy Claude in Chrome**, od začátku do konce jedné dávky. Nepřepínej mezi prohlížeči:
  vestavěný prohlížeč u stažení čeká na Benův dialog Uložit, takže by obrázek uvízl
  a po odchodu z chatu zmizí (14. 12. 2026 to stálo zbytečný přechod na Chrome).
- Chrome nedostupný → vestavěný prohlížeč jen když je Ben u počítače; před stažením mu napiš,
  ať otevře panel prohlížeče (Ctrl+Shift+B) a potvrdí Uložit.
- Nástroje načti najednou přes ToolSearch s prefixem jména. Když vidíš jen
  `enable__mcp__remote-devices__Claude_Browser`, zavolej ho nejdřív.
- Není ani jeden prohlížeč nebo Gemini není přihlášené → **Krok 8, fallback A**.

### Postup (bez pevných souřadnic — řiď se tím, co vidíš)

Ověřeno 14. 12. 2026 (Gemini v češtině, model Nano Banana 3):

1. Otevři `https://gemini.google.com/image` — rovnou režim tvorby obrázků. (Jinak
   v chatu: „Nahrávání a nástroje" → „Vytvořit obrázek".) Na každý článek nový chat.
2. Udělej screenshot. Přihlášení poznáš podle ikony účtu vlevo dole a pole „Popište
   obrázek". Překryv s novinkami zavři klávesou Escape. Nepřihlášené → fallback A.
3. Klikni do pole „Popište obrázek" (`find` „Zadejte prompt") a napiš celé
   `[IMAGE_PROMPT]`. Ověř screenshotem, že text v poli je.
4. **Až po napsání** nastav poměr stran: klikni na „Poměr stran" (nebo na zobrazený
   poměr pod polem), pak `find` „16 : 9" a klikni na položku menu. Pod polem musí být
   „16 : 9". (Když se poměr nastaví před psaním, pole občas ztratí fokus a text se nezapíše.)
5. Odešli Enterem nebo modrou šipkou. Do 2 s se adresa změní na `/app/<id>`.
6. Čekej 45 s, pak screenshot. Hotovo = velký obrázek v odpovědi. Když se ještě
   generuje, čekej po 15 s, nejvýš 3 minuty celkem.
7. Odmítnutí nebo chyba → uprav prompt (ubrat specifika, která mohla vadit) a zkus
   jednou znovu v novém chatu. Druhé selhání → fallback B.

**Neodcházej z chatu, dokud obrázek nestáhneš.** Účet má vypnutou aktivitu v aplikacích,
takže se chaty neukládají: po odchodu (navigace jinam, nová karta přes stejný panel) je
obrázek pryč.

Text psaný klávesnicí funguje. JS vkládání do `div[contenteditable]` použij jen jako
poslední možnost.

### Stažení

1. Najdi tlačítko **„Stáhnout obrázek v plné velikosti"** (`find` „Stáhnout") a klikni
   na něj přes referenci. U posledního obrázku v chatu jsou ikony vidět i bez najetí myší;
   u staršího nejdřív `hover` na obrázek.
2. JS `.click()`, `fetch(blob:…)` ani přenos base64 nepoužívej — prohlížeč takové
   stažení zablokuje nebo ho bezpečnostní kontrola zastaví. Tlačítko „Zkopírovat
   obrázek" do schránky ve vestavěném prohlížeči nefungovalo.
3. Ověř soubor ve složce Stažené (Gemini dnes ukládá `.jpeg` kolem 4–5 MB, dřív `.png`):

```powershell
Start-Sleep -Seconds 6
$src = Get-ChildItem "$env:USERPROFILE\Downloads\Gemini_Generated_Image_*" |
       Sort-Object LastWriteTime -Descending | Select-Object -First 1
if (-not $src -or $src.LastWriteTime -lt (Get-Date).AddSeconds(-60)) {
    Write-Output "[COVER-GEMINI] WARN — soubor ve Stažených není"; exit 2 }
$workDir = "$env:USERPROFILE\Documents\Claude-code\agro-covers"
New-Item -ItemType Directory -Path $workDir -Force | Out-Null
$pngPath = "$workDir\[ARTICLE.slug]_cover_$([DateTimeOffset]::UtcNow.ToUnixTimeSeconds())$($src.Extension)"
Copy-Item $src.FullName $pngPath -Force
Write-Output "Saved: $pngPath"
```

Pozor: do `Downloads` stahují obrázky i jiná vlákna. Vezmi jen soubor novější než tvůj
klik a před nahráním ho otevři (Krok 5) — musí to být tvůj stroj.

Soubor tam do 20 s není → zopakuj hover + klik jednou. Pořád nic → fallback B.

Převeď stažený soubor na JPG kvality 85 (Gemini PNG má 5–10 MB, JPG kolem
1 MB). Když už má příponu `.jpg`, převod přeskoč a `$jpgPath = $pngPath`
(u `.jpeg` převod proveď, zmenší ho).

```powershell
Add-Type -AssemblyName System.Drawing
$jpgPath = [System.IO.Path]::ChangeExtension($pngPath, ".jpg")
$img = [System.Drawing.Image]::FromFile($pngPath)
$codec = [System.Drawing.Imaging.ImageCodecInfo]::GetImageEncoders() |
         Where-Object { $_.MimeType -eq "image/jpeg" }
$encoderParams = New-Object System.Drawing.Imaging.EncoderParameters(1)
$encoderParams.Param[0] = New-Object System.Drawing.Imaging.EncoderParameter(
    [System.Drawing.Imaging.Encoder]::Quality, 85L)
$img.Save($jpgPath, $codec, $encoderParams)
$img.Dispose()
```

`[IMG_PATH] = $jpgPath`, MIME `image/jpeg`.

## Krok 5 — Kontrola výsledku

Otevři `[IMG_PATH]` přes `Read` a projdi body. Každý je ANO/NE.

| # | Kontrola | Neprošlo, když… |
|---|---|---|
| 1 | Objekt odpovídá kartě | jiný typ stroje (traktor místo kombajnu), jiná verze (4×2 místo 4×4), jiné období, jiná barva výrobce |
| 2 | Mechanika dává smysl | chybí nebo přebývá kolo, kola různé velikosti na jedné nápravě, náprava mimo osu, nářadí visí ve vzduchu, kabina bez dveří, roztavené tvary |
| 3 | Žádný text | jakákoli čitelná i zkomolená písmena, logo, SPZ, cedule, popisek |
| 4 | Žádní lidé | postava, obličej, ruka (i malá v dálce) |
| 5 | Vypadá jako fotka | plastový lesk, přesycené barvy, HDR, hologramy, „sci-fi" prvky, které v článku nejsou |
| 6 | Scéna sedí | plodina a roční období odpovídají ději, prostředí je středoevropské |
| 7 | Kompozice pro ořez | hlavní objekt je ve středu, po ořezu na 4:5 zůstane celý |

Malý diamantový vodoznak Gemini v rohu je v pořádku — prompt ho neodstraní.

**Všech 7 ANO** → Krok 6.

**Něco NE** → oprav v **tom samém chatu** jednou krátkou větou, co změnit, a ponech zbytek:
`Keep everything else exactly the same, but [oprava, např. "give the tractor four wheels
of correct size: small front wheels, large rear wheels" / "remove all lettering from the
bonnet"].` Pak stáhni **nový** obrázek (ten poslední v chatu) a kontroluj znovu.
Nejvýš 2 opravy. Když po nich něco neprošlo → fallback B. (Ověřeno 14. 12.: věta
`Keep everything else exactly the same, but remove all lettering and logos from the cab
roof and the bonnet` odstranila nápis ZETOR a zbytek obrázku zůstal stejný.)

Při interaktivním běhu (uživatel je v chatu) mu obrázek ukaž a nech ho rozhodnout.

## Krok 6 — Nahraj na Cloudinary (složka ČLÁNKY)

Jen upload. Klíče z User env proměnných.

```powershell
$filePath = "[IMG_PATH]"
$cloudName = [System.Environment]::GetEnvironmentVariable('CLOUDINARY_CLOUD_NAME', 'User')
$apiKey    = [System.Environment]::GetEnvironmentVariable('CLOUDINARY_API_KEY', 'User')
$apiSecret = [System.Environment]::GetEnvironmentVariable('CLOUDINARY_API_SECRET', 'User')
if (-not $cloudName -or -not $apiKey -or -not $apiSecret) {
    Write-Output "[COVER-GEMINI] CHYBA — Cloudinary env proměnné chybí (CLOUDINARY_CLOUD_NAME / CLOUDINARY_API_KEY / CLOUDINARY_API_SECRET). Viz SECRETS.md."
    exit 1
}
$folder = "ČLÁNKY"

$epoch = [DateTimeOffset]::UtcNow.ToUnixTimeSeconds()
$timestamp = $epoch.ToString()
$paramString = "folder=$folder&overwrite=true&timestamp=$timestamp" + $apiSecret
$sha1 = [System.Security.Cryptography.SHA1]::Create()
$bytes = [System.Text.Encoding]::UTF8.GetBytes($paramString)
$hash = $sha1.ComputeHash($bytes)
$signature = -join ($hash | ForEach-Object { $_.ToString("x2") })

$boundary = [System.Guid]::NewGuid().ToString()
$LF = "`r`n"
$url = "https://api.cloudinary.com/v1_1/$cloudName/image/upload"
$webRequest = [System.Net.HttpWebRequest]::Create($url)
$webRequest.Method = "POST"
$webRequest.ContentType = "multipart/form-data; boundary=$boundary"
$webRequest.Timeout = 120000
$requestStream = $webRequest.GetRequestStream()
$encoding = [System.Text.Encoding]::UTF8

function Add-FormField($stream, $boundary, $name, $value) {
    $fieldData = "--$boundary$LF" + "Content-Disposition: form-data; name=`"$name`"$LF$LF" + "$value$LF"
    $b = $encoding.GetBytes($fieldData)
    $stream.Write($b, 0, $b.Length)
}
Add-FormField $requestStream $boundary "api_key" $apiKey
Add-FormField $requestStream $boundary "timestamp" $timestamp
Add-FormField $requestStream $boundary "signature" $signature
Add-FormField $requestStream $boundary "folder" $folder
Add-FormField $requestStream $boundary "overwrite" "true"

$mimeType = "[MIME_TYPE]"
$fileName = [System.IO.Path]::GetFileName($filePath)
$fileHeader = "--$boundary$LF" + "Content-Disposition: form-data; name=`"file`"; filename=`"$fileName`"$LF" + "Content-Type: $mimeType$LF$LF"
$headerBytes = $encoding.GetBytes($fileHeader)
$requestStream.Write($headerBytes, 0, $headerBytes.Length)

$fileStream = [System.IO.File]::OpenRead($filePath)
$fileStream.CopyTo($requestStream)
$fileStream.Close()
$endBytes = $encoding.GetBytes("$LF--$boundary--$LF")
$requestStream.Write($endBytes, 0, $endBytes.Length)
$requestStream.Close()

try {
    $response = $webRequest.GetResponse()
    $reader = New-Object System.IO.StreamReader($response.GetResponseStream())
    Write-Output "SUCCESS: $($reader.ReadToEnd())"
} catch [System.Net.WebException] {
    $errReader = New-Object System.IO.StreamReader($_.Exception.Response.GetResponseStream())
    Write-Output "ERROR: $($errReader.ReadToEnd())"
}
```

Z odpovědi `SUCCESS:` vezmi `secure_url` → `[CLOUDINARY_URL]`.

## Krok 7 — Nastav cover a alt (PUT)

**Alt text:** česky, 1 věta, 60–125 znaků, popisuje, co je na obrázku vidět (ne titulek
článku), nezačíná „Obrázek…"/„Fotka…". Např. „Starý červený traktor MTZ-82 na blátivé
cestě u bývalého družstevního statku". Uvozovky v altu nepoužívej.

```powershell
$token = [System.Environment]::GetEnvironmentVariable('AI_API_KEY', 'User')
$body = @{ id = "[ARTICLE.id]"; cover_image_url = "[CLOUDINARY_URL]"; cover_image_alt = "[ALT_TEXT]" }
# Jen když zadání výslovně řeklo „publikuj" a článek je draft:
# $body.status = "published"
$bytes = [System.Text.Encoding]::UTF8.GetBytes(($body | ConvertTo-Json -Compress))
$r = Invoke-WebRequest -Uri "https://profifarmar.cz/api/webhook.php" -Method PUT `
  -Headers @{ "Authorization" = "Bearer $token"; "Content-Type" = "application/json; charset=utf-8" } `
  -Body $bytes -UseBasicParsing
Write-Output $r.Content
```

Ověř `"success":true`. Jinak jednou zopakuj, pak nahlas chybu.

## Krok 8 — Úklid, shrnutí, fallbacky

Smaž lokální PNG i JPG (obrázek je na Cloudinary) a vypiš:

```
✅ Cover vygenerován
  📰 Článek: [ARTICLE.title]
  🖼️ Recept: [R1–R6], opravy: [0–2], model: [jaký byl vybraný]
  🔗 Cover: [CLOUDINARY_URL]
  📊 Status: [beze změny / published]
```

**Fallback A — Gemini není dostupné** (žádný prohlížeč, nepřihlášeno, cloud Routine bez PC):
nic nenahrávej, cover nech prázdný, status neměň a zapiš:

```
[COVER] Obrázek nevygenerován — Gemini není dostupné. Článek zůstává draft bez coveru.
```

**Fallback B — obrázek neprošel kontrolou nebo se nepodařilo stáhnout:** nic
nenahrávej, status neměň, zapiš
`[COVER-GEMINI] CHYBA — [důvod]. Prompt: [IMAGE_PROMPT]` a nech prompt ve shrnutí, aby ho
šlo pustit ručně. Placenou náhradu nehledej.

## Obrázek bez článku (FB příspěvek, kampaň, seriál)

Když je potřeba jen obrázek ke stroji nebo tématu (např. příspěvek do FB skupiny), udělej
Krok 2–5: kartu vyplň podle textu příspěvku, prompt podle receptu, vygeneruj, zkontroluj.
Krok 6–7 vynech, hotový soubor předej volajícímu. U skutečných historických strojů je
nejdůležitější Krok 2: znaky stroje vždy dohledej, nevymýšlej je.

## Víc článků najednou

**Generuj souběžně, každý obrázek ve vlastní záložce Chrome** (ne jeden po druhém). Bez
významného důvodu se nečeká na první obrázek, než se začne druhý.

1. Pro každý článek `tabs_create_mcp` (nová záložka, `/image`). Pořadí záložek = pořadí článků.
2. V každé záložce: klik do pole, napsat prompt, nastavit 16 : 9, odeslat. Hned po odeslání
   přejdi do další záložky a udělej totéž; obrázky se generují zároveň.
3. Po 45 s zkontroluj záložky po řadě. Stahuj vždy jen z jedné záložky, po kliknutí počkej,
   až v `Downloads` přibude nový soubor, a hned zapiš, který článek to je (soubory jsou
   pojmenované náhodně). Až pak stahuj z další záložky.
4. Obrázek, který neprošel kontrolou (Krok 5), oprav v jeho záložce, ostatní nech být.

## Záložky: po sobě uklid
Každou záložku, kterou jsi otevřel (Gemini, weby při rešerši), **zavři** (`tabs_close_mcp`)
hned, jak ji nepotřebuješ, nejpozději před koncem běhu. Po sobě nenechávej žádnou otevřenou
záložku ani prázdné okno vestavěného prohlížeče (`tabs_close`). Cizí záložky nezavírej.

## Chybové stavy

| Stav | Řešení |
|---|---|
| AI_API_KEY / CLOUDINARY_* chybí | Ukonči s hláškou, viz `SECRETS.md` |
| Gemini nepřihlášené / prohlížeč nedostupný | Fallback A |
| Generování visí na šedé ploše | Zkontroluj, že prompt nemá lidi; nový chat, jednou znovu |
| Gemini odmítne | Ubrat specifika, nový chat, jednou znovu; pak fallback B |
| Klik na stažení nic neudělal (Chrome) | Klik přes referenci tlačítka „Stáhnout obrázek v plné velikosti", u staršího obrázku nejdřív hover |
| Klik na stažení ve vestavěném prohlížeči nic neuložil | Čeká dialog Uložit v panelu prohlížeče — požádej Bena o potvrzení, nebo použij Chrome |
| Obrázek zmizel po přechodu jinam | Chaty se neukládají — vygeneruj znovu a stáhni dřív, než odejdeš |
| Stáhl se starý obrázek | Stahuješ z chatu s víc obrázky — klikni na ikonu u **posledního** |
| Kontrola neprošla ani po 2 opravách | Fallback B |
| Cloudinary nebo PUT selže | Jednou zopakuj, pak nahlas chybu |
