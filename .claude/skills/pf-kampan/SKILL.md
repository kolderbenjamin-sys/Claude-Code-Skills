---
name: pf-kampan
description: "Denní release social kampaní @profi.farmar (K1 'Co umí profifarmar.cz' + K2 'Týdenní monitor') přes Buffer shareNow na Instagram, Facebook a YouTube shorts. Řídí se manifest.json: hotové kusy (post/carousel + story + reel na Cloudinary) jen vydá, K2 kusy (nejčtenější týdne v neděli, půdní monitor ve středu) nejdřív vyrenderuje z reálných dat (API profifarmar.cz, Intersucho) přes Chromium a ffmpeg, nahraje na Cloudinary a pak vydá. Neinteraktivní, pro cloud Routine v 11:55 a 16:55 Europe/Prague; nic neplánuje do fronty Bufferu (free limit 10), vše jde shareNow v čase běhu. Co už vyšlo, pozná z Bufferu, nic necommituje. Trigger keywords: kampaň release, profifarmar kampan, vydej dnešní kus kampaně, týdenní monitor, nejčtenější týdne, půdní monitor, co umí profifarmar, kampan routine."
---

# Profi Farmář kampaně - release

Běh je neinteraktivní: na nic se neptej. Celý běh obsluhuje `scripts/kampan.js` (slot, podklady,
render, upload, vydání přes Buffer shareNow, kontrola duplicit z Bufferu). Ty jen **píšeš texty** a u půdy
**čteš graf a mapu sucha**. Hodnoty klíčů nikdy nevypisuj.

Skript leží ve složce tohoto skillu (řádek „Base directory for this skill“ při jeho načtení).
Každý příkaz Bash je nový shell, proto na začátek každého příkazu:

```bash
K="<složka skillu>/scripts/kampan.js"
```

Když cestu neznáš: `K=$(dirname "$(find ~ /home /mnt -path '*pf-kampan/SKILL.md' 2>/dev/null | head -1)")/scripts/kampan.js`.

Výstup končí `RESULT {json}`. Exit 0 OK, 1 chyba, 2 část selhala (řádky `HLÁSIT:`).

Pravidla, která platí vždy (Ben, září 2026): vše jde **shareNow**, nikdy do fronty Bufferu. Story bez popisku (text je jen v obrázku).
Reel nejde do mřížky. IG popisek **bez URL** („profifarmar.cz (odkaz v biu)“), FB popisek **s čistým URL**.
Hotové kusy se jen vydají, nic se nepřerenderovává. Žádné dlouhé pomlčky.

## Krok 1 - Kontrola

```bash
node $K check
```

Exit 1 = chybí `BUFFER_API_KEY` nebo manifest. Běh ukonči.

## Krok 2 - Co je na řadě

```bash
node $K today
```

Skript sám pozná slot (běh před 14:00 = slot 12:00, jinak 17:00).

- `→ NIC` = konec běhu, žádná notifikace.
- `ready` = kus je hotový, jdi rovnou na Krok 4.
- `generate=top5` nebo `generate=puda` = skript připravil podklady do `/tmp/kampan/<ID>/`, udělej Krok 3.

## Krok 3 - Texty (jen generate)

### top5 (neděle, nejčtenější týdne)

1. V `top5.json` přepiš u všech 5 položek `short`: max 60 znaků, celá myšlenka, žádné „…“ ani „—“
   a **bez čárky** (v popisku se titulky oddělují čárkou).
   `full` neměň.
2. Napiš `ig.txt`:

```
<5 krátkých titulků oddělených čárkou>. Pět článků, které jste tento týden četli nejvíc.

Nejčtenější týdne: každou neděli žebříček z profifarmar.cz. Kdo něco minul, má druhou šanci. Celé články na webu.

👉 profifarmar.cz (odkaz v biu)

#zemedelstvi #agro #profifarmar #zpravy #agronom #tydennimonitor
```

3. Napiš `fb.txt`: stejný první odstavec, pak `👉 https://profifarmar.cz/`, pak stejné tělo,
   hashtagy `#zemedelstvi #agro #profifarmar #zpravy #agronom`.

### puda (středa, půdní monitor)

1. Přečti `perex.txt` a `tyden.txt` (čísla z PDF piš přesně).
2. Otevři přes Read `graf.png` (podíl území se suchem, svislá osa = % území) a `mapa.png`
   (nejhůř postižené oblasti; když je nedostupná, oblasti vezmi z textu). Sucho = pásma S1 až S5,
   S0 je jen snížená vláha a nepočítá se. Odečti poslední bod před čarou Předpověď. Hodnoty odečtené z grafu piš s „≈“. Když podíl území z grafu
   spolehlivě neodečteš, vezmi číslo z PDF, a když ani tam není, řádek nahraď (viz níže).
3. Napiš `puda.json`. **Přesně 4 řádky**, stále stejné, mění se jen hodnoty:

```json
{"chip":"týdenní monitor · půda","eyebrow":"51. týden · středa 16. 12. 2026",
 "title":"Povrch půdy je po deštích vlhký, hlouběji sucho trvá",
 "photo_post":"puda-post.jpg","photo_story":"puda-story.jpg","acc":"green",
 "rows":[
  {"n":"Půdní sucho · ČR","v":"≈ 40","u":"% území","d":"▼","dir":"down"},
  {"n":"Vrstva 0 až 40 cm","v":"doplněná","u":"","d":"✓","dir":"up"},
  {"n":"Vrstva do 100 cm","v":"sucho trvá","u":"","d":"▼","dir":"down"},
  {"n":"Nejsušší oblasti","v":"jih Čech, Vysočina","u":"","d":"▼","dir":"down"}],
 "foot_l":"↗ profifarmar.cz/pocasi","foot_r":"zdroj: intersucho.cz"}
```

- `n` max 20 znaků, `v` max 18 (u vrstev 1 až 2 slova: doplněná, mírně suchá, sucho trvá, nasycená).
- `d` + `dir`: dobrá zpráva pro polní práce = `✓` + `up`, špatná = `▼` + `down`. Žádné věty.
- `title` max ~50 znaků, říká, co stav znamená pro práci na poli v tomhle týdnu.
- `eyebrow` = ISO týden a datum vydání.
- Číslo, které v podkladech není, **nevymýšlej**: řádek nahraď údajem, který tam je
  (srážky za 10 dní v mm, výhled na 9 dní).

4. `ig.txt`: hook = hlavní sdělení + 1 číslo, prázdný řádek, tělo „Půdní monitor: každou středu souhrn
   z Intersucha (Mendelu a CzechGlobe) za celou ČR. Nejhůř je na tom <oblast>. Detail počasí pro váš kraj
   na profifarmar.cz/pocasi.“, pak `👉 profifarmar.cz/pocasi (odkaz v biu)` a
   `#zemedelstvi #agro #profifarmar #pocasi #seti #tydennimonitor`.
5. `fb.txt`: stejné, ale `👉 https://profifarmar.cz/pocasi/` a hashtagy bez `#tydennimonitor`.

## Krok 4 - Zkouška a vydání

```bash
node $K run <ID> --dry-run
```

- Řádky `OPRAV:` = oprav soubory v `/tmp/kampan/<ID>/` a spusť znovu (nejvýš 3 kola).
- Dry-run vyrenderuje a vypíše cesty k náhledům. Prohlédni si přes Read aspoň první obrázek.
- Pak ostře:

```bash
node $K run <ID>
```

Skript nahraje soubory do Cloudinary `KAMPAN/`, vydá IG/FB/YT a čeká na stav `sent` (až 8 min).
Nic se necommituje: sloty, které už v Bufferu leží (posledních 7 dní, podle názvu souboru), přeskočí.
Při `PF_DRY_RUN=1` zůstane nanečisto i tohle (skončí po renderu, nic nenahraje).

Když skončí kódem 2, pusť `run <ID>` znovu: hotové sloty se přeskočí.

YouTube pustí jen 1 video za 24 h a přednost mají reely z článků: když tam nějaké video vyšlo nebo
čeká, skript `yt-reel` sám vynechá. Není to chyba, jen to uveď ve shrnutí.

## Krok 5 - Shrnutí a notifikace

Shrnutí: ID a název kusu, slot, které formáty vyšly (IG/FB/YT)
a všechny řádky `HLÁSIT:` na první řádek.

Notifikaci (PushNotification, `status: "proactive"`) pošli jen když:
- `check`, `today` nebo `run` skončí kódem 1 nebo 2,
- nebo má kus v RESULT pole `notify`: pak i při úspěchu, první věta = text z `notify`.

První věta = co se stalo a co má Ben udělat. Tichý běh = úspěch.

## Údržba manifestu

`manifest.json` je součástí skillu (běh si ho kopíruje do `/tmp/kampan/`). Změna manifestu =
upravit ho v repu a nahrát nový zip skillu na účet claude.ai.

- `status: manual` = Ben vydal ručně (K1-01 14. 9., K2-puda-38 16. 9.), `waiting` = čeká na obsah
  (K1-15 O nás, odpovědi Bena a Ondry), `done` lze nastavit ručně pro vynechání.
- Nový hotový kus: nahrát soubory (`upload.js`) a doplnit `images/story/reel/ig/fb` přes `set-item.js`.
- Assety leží v Cloudinary složce **`KAMPAN/`**, ne v `SOCIALS/`: pondělní úklidová routine maže v `SOCIALS/`
  vše starší 48 h bez odeslaného postu, což by kampaňové kusy nahrané dopředu smazalo.
- **Opakované rubriky** se řídí `manifest.recurring` (`prefix`, `weekday` 0 = neděle ... 6 = sobota, `time`,
  `generate`, `from`/`until`, `enabled`). Vypnout rubriku = `"enabled": false`, ukončit = `"until": "RRRR-MM-DD"`.
  Vynechat jeden týden = do `items` přidat `{"id":"K2-puda-2026-44","date":...,"status":"skip"}`.
- K1-06 Cenový pásek vyšel 12. 10. 2026 (web přepnut na Kč/t). K2 Ceny komodit zatím vypnuté: až bude chtít Ben týdenní ceny, přidat pravidlo
  `{"prefix":"K2-ceny","weekday":1,...,"generate":"ceny"}` a krok renderu podle šablon `monitor-*`.
- Zdrojové šablony, data a rendery všech K1 kusů jsou lokálně u Bena v
  `Claude-Workspace/Agro/ProfiFarmar-info/social-kampane/` (`make_manifest.py` manifest přegeneruje).

## Poznámky

- Assety leží v Cloudinary složce `KAMPAN/`, ne v `SOCIALS/` (tu maže pondělní úklid).
- Obrázky jdou vždy jako baseline JPEG (Instagram odmítá PNG a progresivní JPEG).
- Selhání reelu „issue with the media“ není vada souboru, ale nespolehlivý fetch Mety z Cloudinary.
  publish.js to zkouší až 3× s prodlevou.
- Nízkoúrovňové skripty (`today.js`, `top5.js`, `build.js`, `upload.js`, `set-item.js`, `publish.js`)
  zůstávají pro ruční údržbu, běh je volá přes `kampan.js`.
