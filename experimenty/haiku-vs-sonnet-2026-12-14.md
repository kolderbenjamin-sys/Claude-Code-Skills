# Testy 14. 12. 2026: Haiku běhy, cena, Haiku vs Sonnet texty

## Běhy na Haiku (skilly z větve claude/project-thread-5v5y6r)
| Úloha | Režim | Výsledek | Tool cally | Tokeny |
|---|---|---|---|---|
| Stories | koncepty v Bufferu | OK, 3 stories (6 konceptů) | 5 | 105k |
| Posts | koncepty v Bufferu | OK, IG + FB | 7 | 98k |
| Reels | koncepty v Bufferu | OK, IG + FB + YT, video 8 s | 6 | 97k |
| Kampaň (K2 top5 na 20. 12.) | nanečisto | OK, 6 slidů + story | 8 | 104k |
| Aktuality | nanečisto | OK, 5 položek, 0 varování | 8 | 111k |
Testovací koncepty smazány (11 ks). Repair ve stories v testu nic neodesílá (ověřeno v kódu).

## Cena jednoho běhu (odhad z tokenů subagenta, ceník API)
Haiku 5.5 $0.10/$0.50 za MTok, Sonnet 5/5.5 $2/$10, Opus 5.5 $4/$20.
| | Haiku | Sonnet | Opus (výchozí model?) |
|---|---|---|---|
| 1 běh (~100k vstup, ~3k výstup) | ~$0.01-0.02 | ~$0.23 | ~$0.46 |
| měsíc (5 běhů denně + aktuality, ~155 běhů) | ~$3 | ~$36 | ~$70 |
| hybrid: Haiku + texty Sonnetem | ~$0.06 / běh, ~$9 / měsíc | | |
Pozn.: úlohy běží v rámci předplatného, takže jde spíš o podíl limitu; poměr mezi modely platí stejně. Staré úlohy měly delší skilly a víc kroků, skutečná spotřeba je u nich nejspíš vyšší, nejde ji zpětně zjistit.

## Kvalita textů, stejné vstupy
| Úloha | Haiku | Sonnet | Verdikt |
|---|---|---|---|
| Stories | 3 titulky + regiony | identické | stejné |
| Post | klece EK (stejné téma jako reel) | sucho a řepka, aby se téma nezdvojilo s reelem | Sonnet lepší úsudek |
| Reel | fakt se středníkem, správně | úplnější fakt (lhůty 1 rok / 12 let) | mírně Sonnet |
| Kampaň top5 | středník místo čárky (obešel pravidlo) | bez čárky, "clo ... bez šampaňského" trochu kostrbaté | vyrovnané |
| Aktuality | vynechal Tatru (slabá vazba na hospodáře), fakt Orbitrol ověřen v článku | zařadil Tatru, ale odhalil rozpor u Kuhn (titulek 14-27 m³ vs perex 19-27 m³) | vyrovnané |
Faktické chyby: žádné u obou. Čeština a styl PF: obojí v pořádku, Sonnet o chlup přirozenější.

## Doporučení
Zůstat u Haiku na celé běhy. Rozdíl v textech je malý, cena ~10x. Hybrid se vyplatí jen tam, kde se vybírá téma (posts), a to se dá vyřešit pravidlem ve skillu (nebrat článek, ze kterého je ten den reel).

## Nálezy k opravě
- Web: článek Kuhn Antea má v titulku 14 až 27 m³, v perexu 19 až 27 m³.
- Kampaň: upřesnit, že středník v short také nepatří.
- Aktuality: výpis articles bez id; ujasnit "neopakovat téma z pásku" vs týdenní výměna.
- Reels SKILL krok 1 maže ~/Claude-Code-Skills (v cloudu OK, lokálně nebezpečné).
