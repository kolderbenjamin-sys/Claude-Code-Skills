---
name: "linktree-odkazy"
description: "Úprava pevných odkazů na vlastním linktree Profi Farmáře (links.profifarmar.cz / profifarmar-linktree.vercel.app) - přidat, změnit, odstranit nebo přeřadit odkaz v sekci Nástroje, hlavní web nebo sociální sítě, pak validace, commit, push a ověření nasazení. Zvládá i volbu článků: připnout konkrétní články nebo se vrátit k automatickým nejnovějším. Použij vždy, když uživatel řekne “dej tam články X, Y, Z“, “změň články na nejnovější“,  “přidej odkaz do linktree“, “změň odkaz v linktree“, “odstraň z linktree“, “přidej nástroj/sociální síť do bia“, “uprav links.json“ nebo se ptá na odkazy na stránce s odkazy Profi Farmáře, i když neřekne přesný název souboru."
---

# Úprava odkazů na linktree Profi Farmáře

Stránka je statická, odkazy leží v `public/links.json` v repu `kolderbenjamin-sys/profifarmar-linktree` (soukromé). Vercel po pushi do `main` sám přenasadí, ostrá adresa je https://profifarmar-linktree.vercel.app. Články v sekci Nejnovější články načítá `api/articles.js` z veřejného API webu `https://profifarmar.cz/api/clanky.php` (RSS `feed.xml` je jen záloha a bývá zastaralý, proto mu nevěř). Počet je `articleCount`. Cache je ~15 min, nový článek se tedy objeví do čtvrt hodiny.

## Postup

1. **Repo.** Najdi existující klon: `ls -d /home/user/profifarmar-linktree /home/user/linktree 2>/dev/null` a u kandidáta ověř `git remote -v` (musí ukazovat na `kolderbenjamin-sys/profifarmar-linktree`). Klon může ležet i jinde, protože cesta se v různých session liší. Pokud existuje, udělej `git pull origin main`, ať nepřepíšeš cizí změnu. Pokud ne, zavolej `add_repo` (owner `kolderbenjamin-sys`, repo `profifarmar-linktree`, access `push`) a naklonuj ho jednou do `/home/user/profifarmar-linktree` (`git clone --depth 1 ...`, timeout ~10 min). Dál pracuj v nalezené cestě a níže ji označuji jako `<repo>`.
2. **Změna.** Uprav `public/links.json` podle zadání (struktura níže). Neznámé údaje, hlavně URL, si nevymýšlej a zeptej se uživatele.
3. **Validace.** Spusť `python3 <skill>/scripts/validate_links.py <repo>/public/links.json`. Skript ověří JSON, povinná pole, `https://` a volitelně HTTP stav URL (`--check-urls`). Spusť ho s `--check-urls` vždy, když přibyl nebo se změnil odkaz. Rozbitý JSON stránku vyprázdní, proto tenhle krok neslož.
4. **Commit a push do `main`.** Zpráva česky a stručně, např. `Linktree: přidán odkaz Kalkulačka postřiku`. Push: `git push -u origin main`. Při síťové chybě zkus až 4x se zpožděním 2/4/8/16 s.
5. **Ověření nasazení.** Počkej ~30-60 s a opakovaně stahuj `https://profifarmar-linktree.vercel.app/links.json`, dokud neobsahuje změnu (nejvýš ~3 min). Pak ověř, že `/` vrací 200 a nový odkaz je na stránce. Pokud změna po 3 minutách není vidět, neslibuj úspěch. Napiš, že push proběhl, ale nasazení nemáš potvrzené, a ať uživatel zkontroluje Vercel → Deployments.
6. **Shrnutí.** Dvě až tři věty: co se změnilo, výsledek validace a ověření, odkaz na stránku.

## Články: nejnovější vs. připnuté

Pole `pinnedArticles` v `links.json` (seznam slugů nebo celých URL článků) určuje, co stránka ukáže:
- **Prázdné `[]` = automaticky nejnovější** (výchozí). „Vrať nejnovější“ znamená vyprázdnit pole.
- **Neprázdné = přesně tyto články v tomto pořadí** a zůstanou, dokud je uživatel nezmění. Nové články je nevytlačí, proto to uživateli vždy připomeň.

Postup pro „dej tam články …“: slug najdi přes API (`curl 'https://profifarmar.cz/api/clanky.php?search=<slovo>'` vrací `data[].slug`, `title`, `published_at`; `limit=500` vrátí všechny články). Při více shodách se zeptej, který článek uživatel myslí, a při datu („z 4. listopadu“) filtruj podle `published_at`. Nepřipínej víc než `articleCount` článků (víc se zobrazí, ale stránka je delší) a zapiš slugy, ne titulky. Validátor s `--check-urls` ověří, že slug existuje. Neexistující slug se na stránce tiše přeskočí a když nezbude žádný platný, zobrazí se nejnovější, takže chybu je třeba zachytit už při validaci.

## Struktura `public/links.json`

```json
{
  "name": "...", "tagline": "...",
  "feed": "https://profifarmar.cz/feed.xml", "articleCount": 3, "pinnedArticles": [],
  "main":  { "title": "...", "url": "https://..." },
  "tools": [ { "icon": "⛅", "title": "...", "url": "https://..." } ],
  "channels": [ { "id": "instagram", "title": "Instagram", "url": "https://..." } ]
}
```

- **Pořadí v poli = pořadí na stránce.** Přeřazení znamená přesunout objekt v poli.
- **`tools`:** `icon` je jeden emoji, `title` krátký a srozumitelný. U odkazů na profifarmar.cz zachovej UTM: `?utm_source=linktree&utm_medium=social&utm_campaign=nastroje` (nebo `&` když už v URL je `?`). Kampaň `nastroje` použij u nástrojů.
- **`channels`:** ikony v kódu jsou jen pro `id` = `instagram`, `youtube`, `facebook`, `tiktok`. Pro jinou síť (LinkedIn, X...) je nutné přidat SVG ikonu do objektu `ICONS` v `public/app.js`, jinak se zobrazí prázdný kruh. Řekni to uživateli a nabídni úpravu.
- Neměň `articlesApi`, `feed`, `articleCount`, `name` ani `tagline`, pokud to uživatel výslovně nechce.

## Chování a pasti

- Nepřidávej odkaz bez potvrzené URL a ověř, že vrací 2xx/3xx. Instagram, Facebook a TikTok někdy vrací 4xx botům, takže u nich výsledek označ jako nejistý a ne jako chybu a nech to na uživateli.
- JSON zapisuj s odsazením 2 mezery a bez koncových čárek, ať je diff čitelný.
- Odkazy na soukromé nebo rozpracované stránky uživateli připomeň, protože je uvidí všichni návštěvníci.
- Doména `links.profifarmar.cz` zatím nemusí být nastavená. Ověřuj vždy na `.vercel.app` adrese.
- Změny kódu (vzhled, ikony, API) jsou mimo rozsah tohoto skillu. Pro ně uprav `public/*.html`, `public/app.js` nebo `api/articles.js` jako běžnou změnu kódu a znovu ověř stránku v prohlížeči.
