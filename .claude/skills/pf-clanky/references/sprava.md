# Režim SPRÁVA - výpis, úpravy, publikace, import z Drive

Všechny operace jdou přes skript `S="$P/scripts/clanky.py"` (`P` = složka skillu; lokálně `python`).
Každý Bash příkaz je nový shell, `S=` piš znovu. Klíč `AI_API_KEY` čte skript z prostředí
(na Windows i z User scope), nikdy ho nevypisuj. `PF_DRY_RUN=1` nebo `--dry-run` = nic se nezmění.

Mechanické kroky zvládne kterýkoli model. Kdykoli je potřeba **psát text** (chybějící
meta tagy, přepis perexu, nový titulek), dělá to Sonnet: na Haiku s nástrojem Agent předej
psaní subagentovi `model: "sonnet"` s pravidly z `psani.md`.

## Pravidla, která platí vždy
- **Článek bez titulního obrázku se nikdy nepublikuje.** Skript `put ... status=published`
  bez `cover_image_url` odmítne.
- Bez výslovného pokynu Bena nic nepublikuj ani nemaž. Výchozí stav nového článku je `draft`.
- Některé drafty čekají na pozdější vydání (seriály, naplánovaná témata). Draft nikdy
  nepublikuj jen proto, že má cover; publikuje se jen ten, který Ben výslovně jmenoval.

## Příkazy
```bash
python3 $S list [--status draft|published] [--no-cover] [--category 1-6]   # id | stav | kategorie | cover | titulek
python3 $S titles --grep "slovo"          # hledání v titulcích i perexech
python3 $S get ID                         # celý článek jako JSON
python3 $S put ID status=published --dry-run
python3 $S put ID meta_title="..." meta_description="..."
python3 $S put ID tags='["a","b"]'
python3 $S delete ID --dry-run
python3 $S cover ID SOUBOR --alt "popis" --dry-run   # titulní obrázek, viz režim OBRÁZEK ZE SLOŽKY
```
- `put` zná jen pole: title, perex, body, category_id, tags, status, meta_title,
  meta_description, cover_image_url, cover_image_alt. Jiné odmítne (API by jinak vrátilo
  "Nebyly provedeny žádné změny" a nic nezapsalo; tu hlášku skript hlásí jako chybu).
- Kategorie: 1 Rostlinná, 2 Živočišná, 3 Technika, 4 Legislativa, 5 Trhy & ceny, 6 Agroekologie.
- Stavy: draft, published, deleted.
- Vždy nejdřív `--dry-run`, pak ostře.

## Nahrání článků z Google Drive
1. V Drive složce `1xgPZilJp-Tgika4pEG5lpcnalsJ4xIeh` najdi nejnovější doc `Články_DD_MM_RRRR`
   (dnešní, jinak až 7 dní zpět, jinak nejnovější). Nic → `[PUBLISHER] Žádný doc s články.` a konec.
2. Rozděl text podle `---ČLÁNEK N---` / `---KONEC ČLÁNKU N---`. Z bloku: `*Nadpis*` → title,
   `PEREX:` → perex, `META_TITLE:`, `META_DESCRIPTION:`, `KATEGORIE: N | TAGY: a, b`,
   zbytek od prvního `<h2>` → body. Řádek s datem ignoruj.
   Starý markdown v body převeď: `## X` → `<h2>X</h2>`, odstavec → `<p>`, `*x*` → `<em>x</em>`,
   surové URL zdrojů → `<a href="url">doména</a>`. Tučný souhrn na začátku body vyhoď.
   Chybí meta tagy nebo kategorie → doplní je Sonnet.
3. Ulož jako `/tmp/davka.json` ve formátu `{"clanky": [...]}` (viz psani.md, část 5).
   Doc v novém formátu má řádky `ZDROJ: typ | datum | url | název`, z nich udělej pole `zdroje`
   a odstavec Zdroje z body vyhoď. Starý doc (zdroje jen jako odkazy v body) nech, jak je,
   a k článku přidej `"stary_format": true`.
4. `python3 $S post /tmp/davka.json --dry-run`, oprav chyby, pak bez `--dry-run`.
   Články vzniknou jako draft. HTTP 500 = stejný slug, uprav titulek.
5. Lokálně na Windows po úspěchu toast přes `mcp__Windows-MCP__Notification`
   (title `Nový článek na Profifarmar`, message `Vytvořen draft: <titulek>`), v cloudu ne.

## Shrnutí
```
[PUBLISHER] N/N hotovo: <titulek> -> <url> (draft) | chyby: ...
```
