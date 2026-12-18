# Pravidla pro práci se skilly v tomhle repu

Sbírka vlastních Claude skillů pro Profi Farmář (`pf-*`: `pf-clanky`, `pf-socialni-site`,
`pf-kampan`, `pf-aktuality`, `pf-views`) a pár dalších (`calendar-skill`, `skills-sync`, `gapahuk-map-scraping`). **Repozitář je veřejný.**

## 1. Žádné klíče ve skillech — nikdy

V červenci 2026 tu ležel Cloudinary API secret a Profifarmar token natvrdo ve
čtyřech skillech. Veřejně, v git historii. Oba se musely rotovat.

Klíče se čtou **výhradně z proměnných prostředí**. Kam patří a jak se nastavují,
popisuje [`SECRETS.md`](SECRETS.md).

```powershell
# lokální skilly (Windows) — MCP PowerShell session NEDĚDÍ $env:, čti User scope
$token = [System.Environment]::GetEnvironmentVariable('AI_API_KEY', 'User')
if (-not $token) { Write-Output "[SKILL] CHYBA — AI_API_KEY není nastavena. Viz SECRETS.md."; exit 1 }
```

```bash
# cloud Routine
: "${AI_API_KEY:?AI_API_KEY chybí — nastav v Environment routine}"
```

Nikdy:

- hodnota klíče přímo v souboru, ani „dočasně, než to rozjedu"
- čtení tokenů z `claude_desktop_config.json` a podobných konfiguráků
- `echo $AI_API_KEY` / `Write-Output $token` — klíč skončí v logu Routine i v chatu
- diktování klíče do PowerShellu jako literál — uloží se do historie na disku;
  použij `Read-Host`

Když proměnná chybí, skill **skončí s jasnou hláškou**. Nepokouší se pokračovat.

Před commitem:

```bash
./scripts/check-secrets.sh
```

## 2. Limity pro upload na claude.ai

Upload odmítne skill tvrdou chybou, když:

| Limit | Hodnota |
|---|---|
| `description` | max **1024 znaků** |
| povolená pole ve frontmatteru | `name`, `description`, `license`, `compatibility`, `metadata`, `allowed-tools` — nic jiného |
| balíček | `.zip` nebo `.skill`, musí obsahovat `SKILL.md` |

Do `description` patří jen to, podle čeho se pozná, **kdy skill spustit** — co dělá,
čím se liší od podobných skillů, a trigger keywords. Implementační detaily
(přesné časy, endpointy, postupy) patří do těla `SKILL.md`, ne do description.

Kontrola před balením:

```bash
python3 -c "
import pathlib,re,yaml
for p in sorted(pathlib.Path('.claude/skills').glob('*/SKILL.md')):
    fm=yaml.safe_load(re.match(r'^---\n(.*?)\n---\n',p.read_text(encoding='utf-8'),re.S).group(1))
    n=len((fm.get('description') or '').strip())
    extra=set(fm)-{'name','description','license','compatibility','metadata','allowed-tools'}
    print(f\"{p.parent.name:26} {n:>5} {'❌' if n>1024 or extra else '✅'} {extra or ''}\")"
```

Při balení vynech `__pycache__` a `*.pyc`.

## 3. Kde skilly žijí: účet claude.ai, repo je záloha

**Skilly běží z účtu claude.ai** (rozhodnutí Bena 14. 12. 2026). Naplánované cloud úlohy i
interaktivní sessions je načtou přes nástroj Skill, i se skripty zabalenými v zipu; nic se neklonuje.
Repo je záloha a historie verzí: změna se dělá tady, pak se skill zabalí a nahraje na účet
(Customize → Skills). Dokud zip není na účtu, změna nikde neplatí.

Proto platí:
- **Každý skill je soběstačný.** Skripty, písma a data má ve své složce, cesty počítá od své
  složky (`import.meta.url`, `__dirname`, „Base directory for this skill“), nikdy od kořene repa.
  Žádné sdílené skripty mezi skilly.
- **Skript nic necommituje.** Stav (co už vyšlo) se zjišťuje z Bufferu nebo z webu.
- Jeden skill = jedna oblast práce. Víc úloh v jednom skillu řeší režimy: SKILL.md je rozcestník
  a každý režim má vlastní návod v `references/`, takže se čte a spouští jen ten potřebný.
- PF skilly se jmenují `pf-<oblast>` (malá písmena, claude.ai velká nebere).

Lokální kopie `~/.claude/skills/synced/` se při syncu přepisuje, nezapisuj do ní.
Porovnání a zipy: skill [`skills-sync`](.claude/skills/skills-sync/SKILL.md)
(`skills_diff.py --repo .`, `zabal.py --zmenene`). Nepoužívané skilly leží v `archiv/`.

## 4. Obrázky se generují jen v Gemini — nikdy přes placené API

Titulní obrázky k článkům vznikají **výhradně v Gemini v prohlížeči** postupem, který
popisuje skill [`pf-clanky`](.claude/skills/pf-clanky/SKILL.md), režim OBRÁZEK GEMINI.
Cloudinary slouží **jen jako úložiště** — hotový soubor se tam nahraje (`upload`), nic se
tam negeneruje.

Zakázané je volat generování obrázků přes MCP nebo API, které se účtuje:

- `mcp__Cloudinary__generate-image`, `mcp__Cloudinary__generate-image-from-images`
- jakýkoli jiný placený generátor obrázků (OpenAI images, Replicate, Fal, …)

Cloudinary má generování jako **placený add-on** — free kredity jsou omezené (kvóta 50
generací) a po jejich vyčerpání se za každou další účtuje. Jedno „rychlejší" vygenerování
obrázku tímhle způsobem tedy stojí peníze, i když to na první pohled vypadá jako součást
už zaplaceného úložiště.

Když Gemini není po ruce (běh bez prohlížeče, cloud Routine), **nesahej po placené
alternativě**. Nech `cover_image_url` prázdný, článek nech ve stavu `draft` a zapiš do logu:

```
[COVER] Obrázek nevygenerován — Gemini není dostupné. Článek zůstává draft bez coveru.
```

Obrázek doplní uživatel ručně nebo pozdější běh `pf-clanky` v režimu OBRÁZEK GEMINI.

## 5. Brandová pravidla

Psaní názvu `Profi Farmář`, brandové barvy, logo a formáty pro sociální sítě popisuje
[`BRAND.md`](BRAND.md). Platí pro všechno, co uvidí čtenář — texty příspěvků, Canva
vizuály, story i titulní obrázky.

## 6. Duplicity bez logů

Nic se necommituje. `pf-socialni-site` a `pf-kampan` poznají, co už vyšlo, z Bufferu podle názvu
souboru (`story_`, `social_`, `reel_` + `RRRR-MM_<id článku>`, kampaň `KAMPAN/<id kusu>_…`).
`pf-socialni-site/data/` drží zamrazenou historii starých úloh (jen čtení). `pf-aktuality` hlídá
duplicity proti tomu, co v pásku běží. Staré logy leží v `archiv/`.

## 7. Testovací režimy

Všechny skripty denních úloh znají `PF_DRY_RUN=1` (nic se nenahraje ani nezveřejní)
a `pf-socialni-site` i `PF_TEST=1` (koncepty v Bufferu s tagem TEST-HAIKU, smaže je
`scripts/stories.mjs cleanup-test`). Testovací články se na web nikdy neposílají.

**Úklid testů (Ben 18. 12. 2026):** každý testovací běh nejdřív spustí `cleanup-test` (Buffer koncepty
`TEST-HAIKU` i Cloudinary `SOCIALS/test_*`) a po vyhodnocení ho spustí znovu. Testy se nehromadí.
