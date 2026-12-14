# Test skillů na Haiku: varianta A vs B (14. 12. 2026)

**A** = skript + krátký SKILL.md (model jen rozhoduje), **B** = jen zpřesněný text, model píše bash sám.
Každá varianta 3 běhy na Haiku, nanečisto (`PF_DRY_RUN=1`), proti živým datům. Nic nevyšlo, žádné posty v Bufferu nevznikly (ověřeno).

## Výsledky

| | Stories A | Stories B | Reels A | Reels B |
|---|---|---|---|---|
| Běh dokončen správně | 2/3 (1 spadl na limit Bufferu 429) | 3/3, ale 2× se musel zotavit z přepsaných souborů | 3/3 | 3/3 |
| Výběr článků | stejný ve všech 3 | 3. článek se lišil (NEXAT vs MF, stejný čas publikace) | stejný ve všech 3 | stejný ve všech 3 |
| Volání nástrojů | 6-8 | 15-18 | 6-7 | 9-11 |
| Tokeny (průměr) | ~106 k | ~125 k | ~98 k | ~107 k |
| Test sezónnosti starších článků | správně (sucho, termíny vyřazeny) | správně | - | - |
| Titulky v limitu | ano (skript hlídá) | ano | ano (skript hlídá) | ano |

## Chyby nalezené testem a opravené
- Buffer 429 (limit požadavků) neměl ošetření: skripty teď čekají podle Retry-After, B má pokyn `sleep 120`.
- Pevné cesty v /tmp: souběžné běhy si přepisovaly soubory. A používá vlastní složku na běh, B `mktemp -d`.
- Region nejednoznačný (Slovensko vs ČR): pravidlo zpřesněno (kde se zpráva odehrává).
- Úloha „PF cover kvalita" zmenšuje covery starších článků na 600 px a story/reel z nich byly rozmazané. A i B teď stahují originál.
- B: kontrola proměnných neukončila běh, číslování kroků v režimu dry-run nesedělo. Opraveno.
- Reels: perex teď dodá skript (meta popis stránky), Haiku ho nemusí hledat v HTML.

## Doporučení
**A.** Stejný výsledek ve všech bězích, poloviční počet kroků, méně tokenů a chyby v mechanice nejdou udělat (skript je hlídá).
B funguje, ale Haiku u něj improvizuje (vlastní pomocné soubory, opakování po chybě), a to je v neobsluhovaném běhu riziko.
Další skilly (posts, kampaň, aktuality) navrhuji dělat jen jako A.

## agro-aktuality, varianta A (Haiku, PF_DRY_RUN=1, 2 běhy)

- Oba běhy prošly bez chyby, 7 a 9 volání nástrojů, žádná rešerše (vlastních článků dost).
- Běh 1 navrhl 3 položky (2 kola dry-runu, 1 varování u čtyřslovného labelu), běh 2 navrhl 5 položek (bez varování).
- Shoda: oba vybrali clo na víno, Tatru 7,5 mld a Case IH AF10; historické články správně vyřadili.
- Nejasnosti opraveny v 39538e6: vybírat 5 položek, výměna čerstvého pásku je v pořádku, max 2 na kategorii, label max 3 slova, navrh.json do kořene repa.

## agro-socials-cloud (posts), varianta A (Haiku, PF_DRY_RUN=1, 2 běhy souběžně)

- Oba běhy prošly, 8 a 9 volání, plán prošel validací napoprvé (bez kola oprav).
- Oba vybrali stejný článek (EK zákaz klecí, region EU), popisky v limitech, hashtagy správně.
- Oba narazili na limit požadavků Bufferu (souběžné běhy), skript ho hlásil jako chybu uvnitř odpovědi. Opraveno: všechny tři skripty (posts, stories, reels) teď na limit čekají 75 s a zkusí to až 3×.
- Živý test --test: IG + FB koncepty v Bufferu prošly, cleanup-test smazal 2.

## profifarmar-kampan, varianta A (Haiku, PF_DRY_RUN=1)

- Neděle (nejčtenější, K2-top5-2026-51): prošlo napoprvé, 6 slidů + story vyrenderováno, ~12–17 volání.
- Středa (půdní monitor, K2-puda-2026-51): prošlo napoprvé včetně reelu, Haiku četl graf a mapu sucha, čísla z PDF uvedl se zdrojem, ~17 volání.
- Doladěno: titulky top5 bez čárky, upřesnění story bez popisku, co dělat, když graf nejde odečíst, notifikace jen při neuloženém logu v ostrém běhu.
- Pozn.: test běžel v pondělí, takže Intersucho mělo ještě vydání 49/2026; ve středu bude nejnovější.
