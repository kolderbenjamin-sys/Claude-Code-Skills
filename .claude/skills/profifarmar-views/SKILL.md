---
name: "profifarmar-views"
description: "Sleduje a vyhodnocuje počet zobrazení (views) článků na Profifarmar.cz – aktuální views u každého článku, průměr a medián na článek za období, nejčtenější články a denní přírůstek views na celém webu (automaticky se sbírá denním úkolem ve Windows od 18. 11. 2026 do souboru na počítači). Použij vždy, když uživatel chce zjistit, zkontrolovat nebo zobrazit views/zobrazení/čtenost/návštevnost článků, průměr či medián views, denní návštevnost webu, graf zhlédnutí, nejčtenější články, nebo chce tyto statistiky přidat či opravit v dashboardu (artifact databaze-profifarmar, „db pf“), případně řeší sběr snímků views. Trigger keywords: views, zobrazení, zhlédnutí, čtenost, návštevnost, denní přírůstek, view_count, průměr views, medián views, statistika článků, graf views, pf views, profifarmar návštěvnost."
---

# Profifarmar – sledování views

Skill popisuje, jak se zjišťují a vyhodnocují zobrazení článků na Profifarmar.cz a jak je zapojené v dashboardu (live artifact `databaze-profifarmar`, uživatel mu říká „db pf“). Piš česky a stručně.

## 1. Zdroj dat o views

Jediný zdroj views je **veřejné API bez tokenu**:

```
GET https://profifarmar.cz/api/clanky.php?limit=10000&offset=0
```

- Vrací `{ "data": [...], "total": N, "limit": 1000, "offset": 0 }`. Server limit sníží na 1000, takže 10000 jen zajistí maximum najednou. Je-li `data.length < total`, dočítej stránkováním (`offset` = počet už načtených).
- Pole článku: `id` (UUID), `title`, `slug`, `perex`, `cover_image_url`, `tags`, `published_at` (např. `2026-11-06 18:08:41+01`), **`view_count`** (celé číslo), `category_name`, `category_slug`, `category_emoji`, `author_name`, `author_slug`.
- Parametry `category`, `sort`, `order` API ignoruje – filtruj a řaď v kódu.
- **Nepoužívej `api/webhook.php`** na views: vyžaduje token (`AI_API_KEY`, Bearer) a view_count nevrací (vrací jen id, title, slug, category_id, status, published_at, cover_image_url, meta_*). Webhook slouží k úpravám článků (PUT/DELETE s ID v těle) a vidí i koncepty; `clanky.php` jen publikované.
- Párování článků mezi webhookem a `clanky.php` dělej podle `slug` (případně `id`), nikdy podle titulku. Článek, který v `clanky.php` chybí, má views „—“ (neznámé), ne 0.
- **API nevrací historii.** `view_count` je součet od publikace. Proto „views za období“ ve skutečnosti znamená „views článků vydaných v období“. Skutečný denní přírůstek jde zjistit jen vlastním sběrem (viz bod 3).

Rychlé ad hoc ověření v PowerShellu (nástroj `mcp__Windows-MCP__PowerShell`):

```powershell
$c = Invoke-WebRequest -Uri 'https://profifarmar.cz/api/clanky.php?limit=10000' -UseBasicParsing
$j = $c.Content | ConvertFrom-Json
"total=$($j.total) sum=" + ($j.data | Measure-Object view_count -Sum).Sum
```

## 2. Statistiky článků (průměr, medián)

Počítej nad pole `view_count` článků s datem publikace v zvoleném období (publikované, podle `published_at`):

- počet článků, součet, **průměr = součet / počet**, **medián**, podíl článků s nenulovými views, nejčtenější článek;
- srovnání s předchozím obdobím stejné délky (změna průměru v %);
- rozpad po měsících a po kategoriích (`category_name`);
- graf po intervalech: do 35 dní po dnech, do 150 dní po týdnech, jinak po měsících; prázdné intervaly nech jako mezeru (průměr, medián) nebo 0 (views celkem).

Vždy uveď poznámku, že views jsou kumulativní, takže novější články mají přirozeně méně views než starší.

## 3. Denní přírůstek views na celém webu

Protože API historii nemá, ukládá se **snímek** součtu views do souboru na počítači uživatele:
`%USERPROFILE%\Claude-Workspace\pf-views-history.json` (formát: `{version, start, days:{"YYYY-MM-DD":{v,ms}}, last:{t, counts:{id:view_count}}}`; ~20 kB). Sledování začalo **18. 11. 2026**, zpětně data neexistují.

### Jak se snímky vytvářejí (dva způsoby, doplňují se)

1. **Automaticky – úloha v Plánovači úloh Windows** `ProfiFarmar views snapshot`, každý den ve **20:13**, spouští `powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "%USERPROFILE%\Claude-Workspace\pf-views-snapshot.ps1"`. Běží nezávisle na Claudovi; když je počítač ve 20:13 vypnutý, spustí se po zapnutí (`StartWhenAvailable`); vyžaduje přihlášeného uživatele. Správa: `Get-ScheduledTaskInfo -TaskName 'ProfiFarmar views snapshot'` (LastTaskResult 0 = OK), `Start-ScheduledTask`, změna času `Set-ScheduledTask`, zrušení `Unregister-ScheduledTask -TaskName "ProfiFarmar views snapshot" -Confirm:$false`. Skript `pf-views-snapshot.ps1` je uložený s UTF-8 BOM a obsahuje přesně skript níže.
2. **Ručně z dashboardu** – při každém načtení views (po „Načíst data“ / „Obnovit views“) artifact spustí tentýž skript přes PowerShell MCP.

Nový lokální Cowork „scheduled task“ na tomto počítači už vytvořit nejde (nástroj odpoví, že nové úlohy běží v cloudu); cloudový úkol by ale neměl přístup k souboru ani k PowerShellu uživatele, proto je správná cesta Plánovač Windows.

### Algoritmus snímku

1. Stáhni všechny články z `clanky.php` (id → view_count, id → published_at).
2. Přírůstek od posledního snímku = součet kladných rozdílů `view_count` u článků přítomných v obou snímcích + celé `view_count` u nových článků, které vyšly po předchozím snímku. Smazané články se ignorují.
3. Přírůstek rozděl na kalendářní dny (místní čas) podle délky překryvu mezi snímky; každý den si pamatuje `v` (views) a `ms` (pokrytý čas). Den s `ms < 90 % dne` je neúplný (dnešek, první den, mezera mezi snímky) – ukaž to v UI („pokryto X h“).
4. Snímky mladší než 60 s od předchozího ignoruj.
5. Průměr za den počítej jako `součet v / (součet ms / 86 400 000)`, ať neúplné dny neznehodnotí průměr.

Počítají se jen zobrazení článků, ne úvodní stránka ani ostatní podstránky. Při mezeře mezi snímky se přírůstek rozloží rovnoměrně mezi dny (odhad – řekni to uživateli).

### Skript snímku (otestovaný, Windows PowerShell 5.1)

V dashboardu běží jako **inline příkaz** přes PowerShell MCP; v Plánovači jako soubor s `-ExecutionPolicy Bypass`. Vrací JSON `{success,start,last,articles,total,days:[{date,v,ms}]}`.

```powershell
$f = Join-Path $env:USERPROFILE 'Claude-Workspace\pf-views-history.json'
$now = [datetime]::UtcNow
$cur = @{}; $pub = @{}; $off = 0; $total = 0
for ($i = 0; $i -lt 100; $i++) {
  $r = Invoke-WebRequest -Uri ('https://profifarmar.cz/api/clanky.php?limit=10000&offset=' + $off) -UseBasicParsing
  $j = $r.Content | ConvertFrom-Json
  $total = [int]$j.total
  foreach ($x in $j.data) { $cur[[string]$x.id] = [int]$x.view_count; $pub[[string]$x.id] = [string]$x.published_at }
  if ($j.data.Count -eq 0 -or $cur.Count -ge $total) { break }
  $off = $cur.Count
}
Add-Type -AssemblyName System.Web.Extensions
$ser = New-Object System.Web.Script.Serialization.JavaScriptSerializer
$ser.MaxJsonLength = 67108864
$old = $null
if (Test-Path $f) { try { $old = $ser.DeserializeObject([System.IO.File]::ReadAllText($f)) } catch { $old = $null } }
$start = $now.ToString('o'); $daysH = @{}; $lastT = $null; $prevH = @{}
if ($old -and $old.ContainsKey('days')) {
  $start = [string]$old['start']
  foreach ($k in $old['days'].Keys) { $daysH[[string]$k] = @{ v = [double]$old['days'][$k]['v']; ms = [double]$old['days'][$k]['ms'] } }
  if ($old['last']) { $lastT = [string]$old['last']['t']; foreach ($k in $old['last']['counts'].Keys) { $prevH[[string]$k] = [int]$old['last']['counts'][$k] } }
}
$newLast = @{ t = $now.ToString('o'); counts = $cur }
if ($lastT) {
  $pt = [datetime]::Parse($lastT, [System.Globalization.CultureInfo]::InvariantCulture, [System.Globalization.DateTimeStyles]::RoundtripKind)
  $ms = ($now - $pt).TotalMilliseconds
  if ($ms -le 60000) {
    $newLast = @{ t = $lastT; counts = $prevH }
  } else {
    $g = 0
    foreach ($id in $cur.Keys) {
      if ($prevH.ContainsKey($id)) { $d = $cur[$id] - $prevH[$id]; if ($d -gt 0) { $g += $d } }
      else { try { $pd = [datetimeoffset]::Parse(($pub[$id] -replace '([+-]\d{2})$', '$1:00')); if ($pd.UtcDateTime -gt $pt) { $g += $cur[$id] } } catch {} }
    }
    $a = $pt.ToLocalTime(); $b = $now.ToLocalTime(); $day = $a.Date
    while ($day -le $b.Date) {
      $s = $a; if ($day -gt $a) { $s = $day }
      $e = $b; if ($day.AddDays(1) -lt $b) { $e = $day.AddDays(1) }
      $ov = ($e - $s).TotalMilliseconds
      if ($ov -gt 0) {
        $k = $day.ToString('yyyy-MM-dd')
        $v0 = 0.0; $m0 = 0.0
        if ($daysH.ContainsKey($k)) { $v0 = $daysH[$k]['v']; $m0 = $daysH[$k]['ms'] }
        $daysH[$k] = @{ v = $v0 + $g * $ov / $ms; ms = $m0 + $ov }
      }
      $day = $day.AddDays(1)
    }
  }
}
New-Item -ItemType Directory -Force -Path (Split-Path $f) | Out-Null
$out = @{ version = 1; start = $start; days = $daysH; last = $newLast }
[System.IO.File]::WriteAllText($f, $ser.Serialize($out), (New-Object System.Text.UTF8Encoding($false)))
$days = @(); foreach ($k in ($daysH.Keys | Sort-Object)) { $days += @{ date = [string]$k; v = [double][math]::Round($daysH[$k]['v'], 2); ms = [double][math]::Round($daysH[$k]['ms'], 0) } }
$sum = 0; foreach ($v in $cur.Values) { $sum += $v }
$ser.Serialize(@{ success = $true; start = $start; last = $newLast['t']; articles = $cur.Count; total = $sum; days = $days })
```

Denní statistiku mimo artifact získáš spuštěním skriptu: z `days` vezmi `v` za dnešek a včerejšek a průměr přes `v / (ms / 86 400 000)`. Při změně skriptu uprav všechna tři místa: kód v artifactu (`TRAFFIC_PS`), soubor `pf-views-snapshot.ps1` a tento skill.

## 4. Dashboard (artifact `databaze-profifarmar`)

V artifactu je u karty **„Zobrazení (views) ↗“** detailní okno se dvěma záložkami („Články a průměry“, „Denní návštevnost“), tlačítkem „Obnovit views“, časem poslední aktualizace, sloupcem Views v tabulce (řazení, „—“ u nenalezených) a spojitými interaktivními grafy (crosshair, tooltip, klik na interval vypíše články, přepínač Dny/Týdny/Měsíce, vypínání řad v legendě). Období: 7/30/90 dní, Letos, Vše, vlastní Od–Do, filtr kategorie.

Při úpravách artifactu pamatuj na tyto **pasti** (všechny jsme už narazili):

- **CSP artifactu: `connect-src 'none'`.** `fetch` na `profifarmar.cz` je zablokovaný (i když API povoluje CORS). Data se musí tahat přes `window.cowork.callMcpTool('mcp__Windows-MCP__PowerShell', {command, timeout})` – stejně jako zbytek dashboardu. Žádné cizí proxy.
- **CSP `img-src 'self' data:`** – obrázky z Cloudinary (cover) se v artifactu nezobrazí.
- **Žádné externí knihovny** pro grafy; grafy jsou inline SVG (vlastní hladká monotónní kubická křivka).
- **PowerShell má zakázané spouštění .ps1 souborů** (`running scripts is disabled`) – v artifactu a při testech spouštěj kód inline nebo přes `Invoke-Expression` na načteném textu; Plánovač Windows používá `-ExecutionPolicy Bypass`.
- **Serializace v PS 5.1:** do `JavaScriptSerializer` dávej jen čisté hashtable/čísla/`[string]`. Řetězce z `Sort-Object`/pipeline jsou PSObject a způsobí chybu „circular reference … PSParameterizedProperty“ – přetypuj na `[string]`/`[double]` a výstup pro artifact sestavuj z čistých hashtable.
- **Diakritika:** výstup MCP může kazit non-ASCII; kritické JSON escapuj (`[regex]::Replace($out,'[^\x00-\x7F]',{param($m)('\u{0:x4}' -f [int][char]$m.Value)})`). Při zápisu těla PUT používej UTF-8 bajty a `-ContentType 'application/json; charset=utf-8'`.
- **Odpověď MCP má tvar** `{"result":"Response: <JSON>\r\n\nStatus Code: 0"}`; v artifactu ji rozbaluje `parseMcpResponse`.
- **Soubor artifactu bývá jen pro čtení** (`Claude-Workspace\Artifacts\databaze-profifarmar\index.html`). Udělej kopii do složky outputs, uprav ji a nasaď přes `update_artifact` (id `databaze-profifarmar`, `html_path` kopie). Pak `verify_artifact`.
- Artifact se po aktualizaci sám nepřipojí – uživatel musí kliknout na „Načíst data“; views se pak načtou samy.

## 5. Jak ověřovat

Ověřuj naostro, ne jen očima:

1. Skript/API zkus přes PowerShell tool a zkontroluj počty (`total`, součet views, počet nenulových).
2. Logiku UI otestuj v Node s `jsdom`: načti HTML artifactu, podstrč `window.cowork.callMcpTool` odpovědi se skutečným vzorkem dat, simuluj kliky a `pointermove` (u SVG nastav `getBoundingClientRect`), porovnej čísla s nezávislým výpočtem.
3. Výpočet přírůstku testuj na dočasném souboru (`$env:TEMP`): první běh vytvoří baseline, pak uměle posuň čas posledního snímku o 2 h a sniž u pár článků `view_count`; druhý běh musí dát očekávaný přírůstek a opakované spuštění do 60 s nesmí nic změnit. Skutečný soubor `pf-views-history.json` při testech nemaž ani nepřepisuj.
4. Kontrolní hodnoty ze 6. 11. 2026 (čísla rostou): článek „Před 80 lety předala Zbrojovka Brno první Zetory 25“ měl 102 views, celkem ~1 626 views, ~318 nenulových článků z 469.
5. Hlas upřímně, co jsi ověřit nemohl (typicky vykreslení přímo v Coworku a chování CSP po aktualizaci).

