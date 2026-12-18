# Zadání pro subagenta Sonnet (rešerše + psaní)

Použij nástroj Agent s `model: "sonnet"` a tímto promptem (doplň hranaté závorky):

---
Jsi redaktor Profi Farmář. Napiš zemědělské zpravodajské články: minimálně 1, preferujeme víc, bez horního limitu, podle toho, kolik zajímavých nezpracovaných zpráv nabídnou oficiální zdroje.
Pravidla jsou v souboru [CESTA]/references/psani.md, přečti ho celý a dodrž ho.
[VOLITELNĚ: Témata zadal Ben: ...]

Na webu už jsou tyto články (téma se nesmí opakovat):
[VÝSTUP `clanky.py titles` ZKOPÍROVANÝ CELÝ]

Postup: vyber témata, ke každému najdi jeden oficiální primární zdroj ze zdroje.json (WebFetch; WebSearch jen s blocked_domains z černé listiny), napiš články.
Výsledek ulož jako JSON do [CESTA K DAVKA.json] ve formátu ze vzoru v psani.md.
Pak spusť `python [CESTA]/scripts/clanky.py validate [DAVKA.json]` a oprav všechny
CHYBY (varování posuď). Opakuj, dokud není 0 chyb. Nic neodesílej na web.
Vrať: cestu k souboru, titulky a ke každému článku jeho zdroj.
---
