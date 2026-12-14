# Recipe file format

Each recipe is one YAML file in `recipes/`, listed in `recipes/index.yaml`.
Amounts are written once, in the units the original recipe uses (metric or US).
The site scales, converts and rounds them in the browser.

```yaml
title: Pancakes
serves: 4                 # base yield; can also be e.g. "makes: 12"
tags: [breakfast, quick]
source: Grandma           # optional
url: https://example.com  # optional link to the original
time: 30 mins             # optional
description: One or two sentences shown under the title.
notes: Optional free text.

ingredients:
  # id: amount unit name    (id is what steps refer to)
  flour:  250 g plain flour
  milk:   500 ml whole milk
  eggs:   2 eggs                 # unitless counts round to whole numbers
  salt:   1 pinch salt !fixed    # !fixed = never scales
  puree:  400 g squash purée !made # !made = made in an earlier step, left off shopping lists
  butter: 2 tbsp butter, for frying

equipment:
  - 24 cm frying pan !warn       # !warn = shown as a warning when scaled a lot

steps:
  - Whisk {flour} with {milk} and {salt} until smooth.
  - Beat in {eggs}; rest the batter 20 minutes.
  - Fry in {butter}, using {butter:half} per batch.   # {id:half} / {id:third} / {id:quarter} = portion of the amount
```

If the original gives both measures, put the second one in brackets right after the unit,
e.g. `1/2 cup (8 g) chopped cilantro`. Switching to metric then uses the author's own figure.
Without a second measure, cups only become grams (and grams cups) for a few staples with a well-known
density: water, milk, buttermilk, cream, stock, oil, butter and white sugar. Those show as an estimate
with the recipe's own measure beside it, e.g. `≈225 g (1 cup)`. Everything else converts volume to
volume and weight to weight only, so give the second measure whenever the source has one.
Several alternates are fine, separated by semicolons: `32 oz (4 cups; 910 g) milk`.
To link an ingredient to another recipe in the book, add `@` and its file name:
`19 oz (2 cups; 540 g) sweetened condensed milk @sweetened-condensed-milk`.
`makes:` can carry a unit, e.g. `makes: 2 cups`.

Prep notes go after a comma: `onion: 1 onion, diced`. The first time a step uses that ingredient it shows
the note too ("1 onion (diced)"); write `{onion:plain}` to leave it out, or `{oil:half:plain}` with a portion.
Notes about buying or splitting ("divided", "plus more to taste", "see notes") are not shown in steps,
and "(optional)" is shown every time.
A weight per item in brackets, e.g. `1 large onion (about 10 oz / 285 g each)`, lets the shopping list
add counted items to weighed ones.
To link to another recipe from a step, write `{@pie-crust}`; it shows that recipe's title as a link.

Write counted things the way they read naturally (`1 onion`, `2 bay leaves`); the site fixes
singular and plural when amounts change.

Other amounts in the steps that aren't ingredients (e.g. "you'll have about 1/2 cup liquid") go in
double brackets so they scale and convert too: `about [[1/2 cup]] cooking liquid`.
Add `!fixed` for amounts that should convert but never scale, e.g. `[[2 to 3 tbsp !fixed]] per taco`.
Amounts that apply per item and must not scale (e.g. "each loaf weighs about 567 g") also take `!fixed`.
Any amount left unmarked is still converted, and shows a small "not scaled" note when the recipe is scaled.

Ingredient groups (e.g. "For the sauce") use a nested map:

```yaml
ingredients:
  For the dough:
    flour: 500 g bread flour
  For the topping:
    cheese: 200 g mozzarella
```
