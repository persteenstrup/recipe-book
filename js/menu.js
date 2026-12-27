// Menu (saved on this device) and the combined shopping list built from it.
import { UNITS, densityFor, shortName, singular, plural, formatAmount, fraction, isOptional } from './units.js';

// ---------- menu storage ----------
const KEY = 'rb:menu';
export function getMenu() {
  try { return JSON.parse(localStorage.getItem(KEY)) || []; } catch { return []; }
}
export function saveMenu(menu) {
  try { localStorage.setItem(KEY, JSON.stringify(menu)); } catch { /* ignore */ }
  window.dispatchEvent(new Event('menuchange'));
}
export function addToMenu(slug, servings) {
  const menu = getMenu();
  const item = menu.find(m => m.slug === slug);
  if (item) item.servings = servings; else menu.push({ slug, servings, make: {} });
  saveMenu(menu);
}
export function removeFromMenu(slug) {
  saveMenu(getMenu().filter(m => m.slug !== slug));
}

// ---------- amounts ----------
// The best base amount for an ingredient line: mass if known (most accurate), else volume, else a count.
function baseAmounts(ing) {
  if (ing.qty == null) return null;
  const all = [{ qty: ing.qty, unit: ing.unit }, ...(ing.alts || [])];
  const masses = all.filter(a => a.unit && UNITS[a.unit].kind === 'mass');
  const mass = masses.find(a => UNITS[a.unit].sys === 'metric') || masses[0]; // grams are the most precise
  const vol = all.find(a => a.unit && UNITS[a.unit].kind === 'volume');
  const out = { ratio: ing.qtyMax != null ? ing.qtyMax / ing.qty : 1 };
  // Spoon-measured amounts stay as spoons on the list.
  if (mass && !(ing.unit && UNITS[ing.unit].sys === 'spoon')) out.mass = mass.qty * UNITS[mass.unit].f;
  else if (mass) out.spoonMass = mass.qty * UNITS[mass.unit].f; // used only if the item is otherwise weighed
  if (vol) out.volume = vol.qty * UNITS[vol.unit].f;
  if (!ing.unit) out.count = ing.qty;
  return out;
}

// ---------- names ----------
const PREP = /\b(chopped|diced|minced|sliced|fresh|freshly|finely|roughly|crumbled|melted|softened|peeled|cubed|halved|large|medium|small|whole(?!-)|ripe|boneless|skinless|packed|firmly|warm|cold|room-temperature|plain or|homemade|american-style|tap|unsalted|low-sodium|store-bought|low-protein|good)\b/gi;

// One shopping line per thing you buy: these names are merged whatever the recipe calls them.
// Order matters: the first match wins.
const CANON = [
  [/\begg (yolk|white)s?\b/, 'eggs'],
  [/\bdiamond crystal\b|\bkosher salt\b|^salt$|^sea salt$/, 'kosher salt'],
  [/\bblack pepper\b|^pepper$/, 'black pepper'],
  [/\b(stock|broth)\b/, s => /vegetable/.test(s) && !/chicken/.test(s) ? 'vegetable stock' : 'chicken stock'],
  [/\bbread flour\b/, 'bread flour'],
  [/^(all-purpose |plain )?flour\b|\ball-purpose flour\b/, 'all-purpose flour'],
  [/\bbrown sugar\b/, 'light brown sugar'],
  [/^(granulated )?(white )?sugar$|^granulated sugar$|^granulated white sugar$/, 'granulated sugar'],
  [/\bbutter\b/, s => /peanut|nut butter/.test(s) ? s : 'butter'],
  [/\bheavy cream\b/, 'heavy cream'],
  [/^(a splash of )?(whole )?milk\b/, 'milk'],
  [/\b(yellow )?onions?\b/, s => /green|spring|red/.test(s) ? s : 'onions'],
  [/\bcelery\b/, 'celery stalks'],
  [/\bshiitake\b/, 'shiitake mushrooms'],
  [/\bcremini mushrooms\b/, s => /button/.test(s) ? 'button mushrooms' : 'cremini mushrooms'],
  [/\bmushrooms\b/, 'button mushrooms'],
  [/\bmarmite\b/, 'Marmite'],
  [/\bsoy sauce\b/, 'soy sauce'],
  [/\b(lemon|lime) juice\b/, s => s.includes('lime') ? 'limes' : 'lemons'],
  [/\bcheddar\b/, 'cheddar'],
  [/\bparmigiano|\bparmesan\b/, 'Parmesan'],
  [/\bbay leaves\b/, 'bay leaves'],
  [/\bnutmeg\b/, 'nutmeg'],
  [/\bvanilla extract\b/, 'vanilla extract'],
  [/\bground cinnamon\b/, 'ground cinnamon'],
];

export function itemName(ing) {
  let n = shortName(ing).replace(PREP, ' ').replace(/\s+/g, ' ').trim();
  if (/garlic/i.test(n)) n = 'garlic cloves';
  n = n || shortName(ing);
  const l = n.toLowerCase();
  for (const [re, to] of CANON) if (re.test(l)) return typeof to === 'function' ? to(l) : to;
  return n;
}
function keyFor(name) {
  return singular(name.toLowerCase()).replace(/[^a-zæøåäöüéèñ ]/g, '').replace(/\s+/g, ' ').trim();
}

// "1 large yellow onion (about 10 oz / 285 g each)" -> 285 grams per item, so counts can join weights.
function eachWeight(ing) {
  const m = ing.name.match(/\(about[^)]*?(\d+(?:\.\d+)?)\s*(g|kg|oz|lb)\b[^)]*each\)/i)
    || ing.name.match(/\(about\s+(\d+(?:\.\d+)?)\s*(g|kg|oz|lb)\s+each\)/i);
  if (!m) return null;
  // Prefer grams when both are given ("10 oz / 285 g each").
  const g = ing.name.match(/(\d+(?:\.\d+)?)\s*(g|kg)\s+each/i);
  const [qty, unit] = g ? [g[1], g[2]] : [m[1], m[2]];
  return Number(qty) * UNITS[unit.toLowerCase()].f;
}

const FRESH_HERB = /\b(cilantro|coriander leaves|parsley|basil|mint|dill|chives|tarragon|sage|rosemary)\b|\bthyme leaves\b|\bthyme or sage\b/;

// ---------- store sections ----------
const SECTIONS = [
  ['Frozen', /\bfrozen\b/],
  ['Pantry', /stock|broth|paste|sauce|\boil\b|vinegar|canned|tinned/],
  ['Produce', /lemons|limes|thyme leaves|sage leaves|garlic|onion|shallot|carrot|celery|mushroom|potato|squash|pumpkin|lime|lemon|orange|apple|tomatillo|tomato(?! paste)|jalape|chil|pepper(?!corn)s?\b(?<!salt and pepper)(?<!black pepper)|cilantro|parsley|basil|mint|herb|ginger root|lettuce|spinach|cabbage|leek|zucchini|courgette|avocado|banana|berr/],
  ['Meat & fish', /chicken|pork|beef|lamb|bacon|sausage|turkey|fish|salmon|shrimp|prawn|mince/],
  ['Dairy & eggs', /milk|cream|butter|cheese|cheddar|parmesan|queso|egg|yogurt|yoghurt|crème/],
  ['Bread & tortillas', /tortilla|bread(?! flour)|bun|pita|wrap|pie dough|pie crust|pastry/],
  ['Check you have', /\bground\b|salt|pepper|cinnamon|nutmeg|clove|dried (thyme|oregano|basil|herbs|rosemary|sage|parsley|mint)|oregano|bay lea|cumin|paprika|chili powder|vanilla|espresso powder|marmite|worcestershire|soy sauce|tomato paste/],
  ['Baking', /flour|sugar|baking|yeast|cocoa|chocolate|syrup|honey|cornstarch/],
  ['Pantry', /.*/],
];
export const SECTION_ORDER = ['Produce', 'Meat & fish', 'Dairy & eggs', 'Bread & tortillas', 'Frozen', 'Pantry', 'Baking', 'Check you have'];
// Sections listed by name only: you probably have them, so just check.
export const CHECK_ONLY = new Set(['Check you have']);
function sectionFor(name) {
  const n = name.toLowerCase();
  return SECTIONS.find(([, re]) => re.test(n))[0];
}

// ---------- sub-recipes ----------
// How many batches of a linked recipe are needed for this ingredient amount.
function batchesFor(ing, scale, sub) {
  const unit = sub.yieldUnit && (UNITS[sub.yieldUnit] ? sub.yieldUnit : Object.keys(UNITS).find(u => sub.yieldUnit.replace(/s$/, '') === u));
  const b = baseAmounts(ing);
  if (unit && b) {
    const yieldBase = sub.yield * UNITS[unit].f;
    if (UNITS[unit].kind === 'volume' && b.volume) return (b.volume * scale) / yieldBase;
    if (UNITS[unit].kind === 'mass' && b.mass) return (b.mass * scale) / yieldBase;
  }
  // Counted yields: "makes: 2 pie crusts" and an ingredient "1 pie crust".
  if (!ing.unit && ing.qty != null && sub.yieldUnit) {
    const noun = singular(sub.yieldUnit.toLowerCase());
    if (singular(ing.name.toLowerCase()).includes(noun)) return (ing.qty * scale) / sub.yield;
  }
  return Math.max(1, Math.ceil(scale)); // fall back to whole batches
}

// Expand the menu into a flat list of { recipe, scale, forTitle } including sub-recipes being made.
export function expandMenu(menu, recipes) {
  const bySlug = Object.fromEntries(recipes.map(r => [r.slug, r]));
  const out = [];
  const walk = (r, scale, make, forTitle, depth) => {
    out.push({ recipe: r, scale, forTitle, make, depth });
    for (const ing of r.ingredients) {
      if (ing.link && make[`${r.slug}:${ing.id}`] && bySlug[ing.link] && depth < 4) {
        const sub = bySlug[ing.link];
        walk(sub, batchesFor(ing, scale, sub), make, r.title, depth + 1);
      }
    }
  };
  for (const m of menu) {
    const r = bySlug[m.slug];
    if (r) walk(r, m.servings / r.yield, m.make || {}, null, 0);
  }
  return out;
}

// ---------- shopping list ----------
export function buildShoppingList(menu, recipes) {
  const items = new Map();
  const add = (name, ing, recipe, scale) => {
    const key = keyFor(name);
    let it = items.get(key);
    if (!it) items.set(key, it = { key, name, mass: 0, volume: 0, count: 0, countMass: 0, countAllWeighed: true, volMass: 0, volAllWeighed: true, volEq: 0, volEqOk: true, uncounted: false, whole: false, dens: densityFor(name), from: new Set(), section: sectionFor(name), optional: isOptional(ing) });
    it.from.add(recipe.title);
    if (!isOptional(ing)) it.optional = false;
    const b = baseAmounts(ing);
    if (!b) { it.uncounted = true; return; }
    const s = ing.flags.fixed ? 1 : scale;
    const r = b.ratio; // use the top of a range
    // Lemon or lime juice: buy the fruit, about 3 tbsp (45 ml) of juice each.
    if (/^(lemons|limes)$/.test(name) && b.volume != null) { it.count += b.volume * s * r / 45; it.whole = true; return; }
    if (b.volume != null) it.volEq += b.volume * s * r; else it.volEqOk = false;
    // Liquids are bought by volume, so keep their volume even when a weight is given too.
    const liquid = it.dens && it.dens.liquid;
    if (liquid && b.volume != null) it.volume += b.volume * s * r;
    else if (b.mass != null) it.mass += b.mass * s * r;
    else if (b.volume != null) {
      it.volume += b.volume * s * r;
      if (b.spoonMass != null) it.volMass += b.spoonMass * s * r; else it.volAllWeighed = false;
    } else {
      it.count += b.count * s * r;
      if (ing.flags.whole) it.whole = true;
      const w = eachWeight(ing);
      if (w) it.countMass += w * b.count * s * r; else it.countAllWeighed = false;
    }
  };
  for (const { recipe, scale, make } of expandMenu(menu, recipes)) {
    for (const ing of recipe.ingredients) {
      if (ing.link && make[`${recipe.slug}:${ing.id}`]) continue; // made from scratch: its ingredients are listed instead
      if (ing.flags.made) continue; // made in an earlier step of the recipe
      if (/^(cold |warm |hot |ice[- ]?|tap )*water\b/i.test(shortName(ing))) continue; // tap water isn't shopping
      if (ing.qty == null) {
        // "Salt and pepper", "Kosher salt and freshly ground black pepper": two things to check.
        const names = /\bsalt\b.*\band\b.*\bpepper\b/i.test(ing.name) ? ['kosher salt', 'black pepper']
          : [itemName(ing)];
        for (const n of names) add(n, ing, recipe, scale);
      } else add(itemName(ing), ing, recipe, scale);
    }
  }
  for (const it of items.values()) {
    // Counted items with a known weight each ("1 butternut squash (about 680 g each)") join the weight.
    if (it.count && it.mass && it.countAllWeighed && it.countMass) { it.mass += it.countMass; it.count = 0; }
    // Spoonfuls with the author's weight ("2 tbsp (16 g) flour") join a weighed item.
    if (it.volume && it.mass && it.volAllWeighed && !(it.dens && it.dens.liquid)) { it.mass += it.volMass; it.volume = 0; }
  }
  return [...items.values()];
}

const STICK = 113.4; // grams in a US stick of butter

// Text for one shopping list amount. mode: 'metric' | 'us'
export function formatItem(it, mode) {
  if (CHECK_ONLY.has(it.section)) return '';
  const parts = [];
  let { mass, volume } = it;
  const liquid = it.dens && it.dens.liquid;
  // In US mode, use cups when every recipe gave a volume (e.g. "32 oz (4 cups; 910 g) milk").
  if (mode === 'us' && it.volEqOk && it.volEq && mass && !it.count && !it.dens?.stick) { mass = 0; volume = it.volEq; }
  // Weight and volume of the same thing only add up when its density is known; otherwise both are listed.
  if (mass && volume && it.dens) {
    if (liquid) { volume += mass / it.dens.d; mass = 0; } else { mass += volume * it.dens.d; volume = 0; }
  }
  if (liquid && mass && !volume) { volume = mass / it.dens.d; mass = 0; }
  // Fresh herbs: buy a bunch (about 1 cup of leaves, 30 g).
  if (FRESH_HERB.test(it.name.toLowerCase()) && !/dried/.test(it.name.toLowerCase()) && (mass || volume)) {
    const n = Math.max(1, Math.ceil(Math.max(mass / 30, volume / 240) - 0.05));
    return `${n} ${n === 1 ? 'bunch' : 'bunches'}`;
  }
  // Lemons and limes: about 3 tbsp (45 ml) of juice each.
  if (mode === 'us' && it.dens?.stick && mass && !volume) {
    const st = fraction(mass / STICK, [0, 1 / 4, 1 / 2, 3 / 4, 1]);
    return `${st} ${st === '1' || /^[¼½¾]$/.test(st) ? 'stick' : 'sticks'}`;
  }
  const fmt = (qty, unit) => formatAmount({ qty, unit, name: it.name, flags: {}, alts: null }, 1, mode);
  if (mass) parts.push(fmt(mass, 'g'));
  if (volume) parts.push(fmt(volume, 'ml'));
  if (it.count) parts.push(String(Math.ceil(it.count - 0.01)));
  return parts.join(' + ');
}

export function itemLabel(it) {
  // Plural/singular agreement for counted items.
  if (it.count && !it.mass && !it.volume) {
    const n = Math.ceil(it.count - 0.01);
    return n <= 1 ? singular(it.name) : (singular(it.name) === it.name ? plural(it.name) : it.name);
  }
  return it.name;
}

export { fraction };
