---
name: pf-hlidac
description: "Hlídač naplánovaných úloh Profi Farmář: zkontroluje, že stories, feed post, reel, kampaň i aktuality opravdu vznikly a nic v Bufferu nespadlo, jednoduché chyby sám opraví (spadlý post pošle znovu, chybějící běh doběhne) a zbytek nahlásí Benovi. Neinteraktivní, pro naplánovanou úlohu i ruční kontrolu. Nepoužívej pro běžné vytváření příspěvků (pf-socialni-site, pf-kampan). Trigger keywords: zkontroluj běhy, hlídač, spadlo něco, vyšlo všechno, kontrola úloh, spadlý post, PF hlídač."
---

# Profi Farmář - hlídač běhů

`P` = složka tohoto skillu (řádek „Base directory for this skill“). Proměnné: `AI_API_KEY`,
`BUFFER_API_KEY`; hodnoty nikdy nevypisuj.

## Postup

1. `node "$P/scripts/hlidac.mjs" oprav` (ruční kontrola bez zásahu: `kontrola`). Spouštěj jen jednou.
   Spadlé story, feed posty a reely (36 h zpět) pošle znovu sám a hned.
2. Řádky `CHYBÍ [stories|posts|reels]`: doběhni příslušný režim skillu `pf-socialni-site` (nástrojem
   Skill, jen ten jeden režim). Duplicity hlídá jeho skript. Když selže, nezkoušej to podruhé a nahlas to.
3. `CHYBÍ [kampan]`: skill `pf-kampan`, jeho běžný postup, jen když běží ve stejný den.
4. `CHYBÍ [aktuality]`: skill `pf-aktuality`, jeho běžný postup.
5. Všechny řádky `HLÁSIT:` jen nahlas. Běh úlohy s články skript zkontrolovat neumí (web u draftů
   nevrací datum vzniku), uvádí jen počet draftů.
6. Na konec krátké shrnutí: co vyšlo v pořádku, co jsi opravil, co potřebuje Bena a kolik draftů
   čeká na schválení.

## Co smíš sám

- poslat znovu spadlý post a doběhnout chybějící běh,
- připravit opravu drobné chyby ve skriptu nebo v návodu skillu jako **draft PR** a nahlásit ji.

## Co nikdy

- nic nemazat (posty, soubory, články) a nepoužívat subagenty,
- nepublikovat články na web,
- neslučovat PR, neměnit naplánované úlohy a neupravovat skilly bez Benova schválení.
  Větší úpravu jen popiš a zeptej se.

Exit `0` = vše v pořádku (bez notifikace). Exit `2` po opravách nebo `1`: `PushNotification`
jen když zbývá něco, co musí udělat Ben.

Naplánovaná úloha: `CRON_TZ=Europe/Prague 0 8,21 * * *`.
