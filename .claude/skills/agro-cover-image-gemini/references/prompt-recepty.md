# Recepty a ukázky promptů pro cover obrázky

Doplněk ke Kroku 3 v `SKILL.md`. Každý recept je hotová kostra — dosaď hodnoty z karty
obrázku (Krok 2) a nic nezkracuj. Prompt piš anglicky, celými větami, jako zadání pro
fotografa. Šest bloků vždy v tomhle pořadí: **objekt → děj → prostředí → světlo a sezóna →
fotoaparát a kompozice → styl a zákazy**.

---

## Společný konec každého promptu (vlož doslova)

```
Shot as a documentary editorial photograph for an agricultural news website: natural,
true-to-life colours, realistic dirt, dust and wear, slight film grain, no HDR look, no
CGI or 3D-render gloss, no lens flare, no oversaturation. Wide 16:9 landscape frame. Keep
the main subject in the central part of the frame with breathing room on all sides, so the
image still works when cropped to 4:5 and 1:1. No people, no faces, no hands. No text,
no lettering, no logos, no brand badges, no number plates, no watermarks, no captions,
no borders. Mechanically plausible: correct number of wheels, consistent wheel sizes,
symmetric axles, attachments properly connected to the machine.
```

---

## R1 — Nový stroj / novinka výrobce

Kdy: článek představuje konkrétní nový model (traktor, kombajn, secí stroj, pluh, postřikovač).

```
A [značka a typ stroje anglicky, např. "large modern four-wheel-drive tractor"] in
[barva výrobce, např. "John Deere green with yellow rims"], [2–3 viditelné konstrukční
znaky z článku, např. "tracked rear axle, glass cab with roof-mounted work lights, front
three-point hitch"], [děj, např. "pulling a six-furrow reversible plough"] across
[plodina/půda a fáze, např. "a stubble field after wheat harvest"] in the gently rolling
farmland of South Moravia, Czech Republic, [sezóna podle článku]. [Světlo, např. "Late
afternoon autumn sun low from the side, long soft shadows, a little dust in the air"].
Photographed from a low three-quarter front angle at about 1.5 m height with a 70 mm
lens, machine filling about half of the frame width, field and a line of trees softly out
of focus behind it.
+ společný konec
```

Pozn.: logo a nápisy zakazujeme vždy — AI je kreslí špatně a falešné logo na stroji
konkrétní značky by bylo zavádějící. Značku poznáš podle barvy a tvaru, ne podle nápisu.

## R2 — Historický stroj (seriál o legendách)

Kdy: MTZ-80, Zetor Crystal, Fortschritt E 512, Tatra 148, Multicar, Unimog…

```
A [stroj a období, např. "1970s Belarus MTZ-80 tractor, the classic Soviet-built
two-wheel-drive version"] in [původní barva, např. "faded red bonnet and grey wheels"],
[3 typické znaky, např. "narrow bonnet with a vertical front grille, simple square cab
with flat glass, large rear wheels with deep lugs"], [děj, např. "standing at the edge
of a muddy farm track"] at [prostředí doby, např. "a former cooperative farm yard in the
Czech countryside, concrete silos and a brick barn behind"], [sezóna]. [Světlo, např.
"overcast late-autumn light, wet ground reflecting the sky"]. Authentic period
condition: original paint with patina, small dents, mud on the tyres, nothing restored to
showroom shine. Photographed from a three-quarter front angle at eye level with a 50 mm
lens, the whole machine visible.
+ společný konec
```

Pozn.: když článek mluví o konkrétní verzi (MTZ-82 = pohon 4×4 s menšími předními koly),
napiš to výslovně — Gemini jinak smíchá verze.

## R3 — Plodina, počasí, sucho, mráz

```
[Plodina a stav, např. "Winter wheat at tillering stage, leaves curled and grey-green from
drought"] in a [prostředí, např. "large field in the Haná lowland, Czech Republic"],
[detail, např. "deep cracks in the dry clay soil between the rows"]. [Světlo a počasí,
např. "Harsh midday sun, pale hazy sky, heat shimmer on the horizon"]. Photographed from
a low angle close to the ground with a 35 mm lens, sharp foreground plants and the field
receding to the horizon.
+ společný konec
```

## R4 — Ekonomika, dotace, ceny, legislativa

Abstraktní téma = vyber **konkrétní fyzickou scénu**, která téma nese. Nikdy grafy,
bankovky, paragrafy, budovy úřadů s nápisy ani lidi.

- ceny obilí → plný přívěs zrna vysypávaný do skladu, detail zrna
- ceny mléka → nerezové chladicí tanky v mléčnici, kapky kondenzace
- hnojiva → rozmetadlo na jarní ozimé pšenici, granule ve vzduchu
- dotace na sady → mladý jabloňový sad s kůly a kapkovou závlahou
- uhlíkové kredity → meziplodina v zimě na poli s tmavou humózní půdou

```
[Konkrétní scéna z tabulky výše] in [prostředí v ČR], [sezóna]. [Světlo].
Photographed [úhel, objektiv, co je ostré].
+ společný konec
```

## R5 — Zvířata a stáje

```
[Zvíře, plemeno a počet, např. "Holstein dairy cows, five or six of them"] [děj, např.
"feeding at a feed fence"] in [prostředí, např. "a modern free-stall barn with open
curtain walls, straw bedding"], [světlo, např. "soft morning light coming through the
side walls"]. Photographed at the animals' eye level with a 35 mm lens. Anatomically
correct animals: correct number of legs, ears and eyes, natural proportions.
+ společný konec
```

## R6 — Krajina, historie, tradice (bez stroje)

```
[Krajina a prvek, např. "A historic wooden windmill on a low hill above autumn fields in
Moravia"], [detail]. [Světlo, např. "blue hour after sunset, first fog in the valleys"].
Photographed with a 35 mm lens from a slightly elevated position.
+ společný konec
```

---

## Ukázka: starý vs. nový prompt

Článek: *„MTZ-80 a MTZ-82: běloruský traktor, kterého vzniklo skoro půldruhého milionu"*

Starý postup (krátká kostra):

```
A photorealistic photograph of an old Belarus MTZ-80 tractor in a field, professional
agricultural/editorial photography, natural lighting, high detail, wide shot, 16:9 aspect
ratio, no people, no text or watermarks
```

Nový postup (recept R2):

```
A late-1970s Belarus MTZ-82 tractor, the four-wheel-drive version with noticeably smaller
front wheels, in faded red paint with grey wheel rims. Narrow bonnet with a vertical
slatted front grille, simple square cab with flat glass panes, large rear wheels with deep
chevron lugs, exhaust pipe rising in front of the cab. It stands at the edge of a muddy
farm track at a former cooperative farm in the Czech countryside, concrete silos and a
weathered brick barn behind it, late November. Overcast soft light, wet ground reflecting
the grey sky, a few bare poplars on the horizon. Authentic period condition: original
paint with patina, small dents, mud on the tyres, nothing restored to showroom shine.
Photographed from a three-quarter front angle at eye level with a 50 mm lens, the whole
tractor visible and filling about half of the frame width.
Shot as a documentary editorial photograph for an agricultural news website: natural,
true-to-life colours, realistic dirt, dust and wear, slight film grain, no HDR look, no
CGI or 3D-render gloss, no lens flare, no oversaturation. Wide 16:9 landscape frame. Keep
the main subject in the central part of the frame with breathing room on all sides, so the
image still works when cropped to 4:5 and 1:1. No people, no faces, no hands. No text,
no lettering, no logos, no brand badges, no number plates, no watermarks, no captions,
no borders. Mechanically plausible: correct number of wheels, consistent wheel sizes,
symmetric axles, attachments properly connected to the machine.
```

Rozdíl: konkrétní verze stroje a jeho znaky, místo a doba, světlo, objektiv, kompozice
pro ořez na sítě a výslovné zákazy typických AI chyb.
