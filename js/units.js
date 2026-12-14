// Quantities, units, densities, conversion and kitchen-friendly rounding.

const UNICODE_FRACTIONS = { '½': .5, '⅓': 1 / 3, '⅔': 2 / 3, '¼': .25, '¾': .75, '⅛': .125, '⅜': .375, '⅝': .625, '⅞': .875, '⅕': .2 };

// kind: mass (grams) | volume (millilitres). sys: metric | us
export const UNITS = {
  mg: { kind: 'mass', f: 0.001, sys: 'metric' },
  g: { kind: 'mass', f: 1, sys: 'metric' },
  kg: { kind: 'mass', f: 1000, sys: 'metric' },
  oz: { kind: 'mass', f: 28.3495, sys: 'us' },
  lb: { kind: 'mass', f: 453.592, sys: 'us' },
  ml: { kind: 'volume', f: 1, sys: 'metric' },
  cl: { kind: 'volume', f: 10, sys: 'metric' },
  dl: { kind: 'volume', f: 100, sys: 'metric' },
  l: { kind: 'volume', f: 1000, sys: 'metric' },
  tsp: { kind: 'volume', f: 4.92892, sys: 'spoon' },
  tbsp: { kind: 'volume', f: 14.7868, sys: 'spoon' },
  cup: { kind: 'volume', f: 236.588, sys: 'us' },
  'fl oz': { kind: 'volume', f: 29.5735, sys: 'us' },
  pint: { kind: 'volume', f: 473.176, sys: 'us' },
  quart: { kind: 'volume', f: 946.353, sys: 'us' },
  gallon: { kind: 'volume', f: 3785.41, sys: 'us' },
};

const ALIASES = {
  milligram: 'mg', milligrams: 'mg', gram: 'g', grams: 'g', gr: 'g', kilogram: 'kg', kilograms: 'kg', kilo: 'kg', kilos: 'kg',
  ounce: 'oz', ounces: 'oz', pound: 'lb', pounds: 'lb', lbs: 'lb',
  millilitre: 'ml', milliliter: 'ml', millilitres: 'ml', milliliters: 'ml', litre: 'l', liter: 'l', litres: 'l', liters: 'l',
  teaspoon: 'tsp', teaspoons: 'tsp', tsps: 'tsp', t: 'tsp', tablespoon: 'tbsp', tablespoons: 'tbsp', tbsps: 'tbsp', tbs: 'tbsp', tbl: 'tbsp', T: 'tbsp',
  cups: 'cup', c: 'cup', 'fluid ounce': 'fl oz', 'fluid ounces': 'fl oz', floz: 'fl oz', 'fl. oz': 'fl oz',
  pints: 'pint', pt: 'pint', quarts: 'quart', qt: 'quart', gallons: 'gallon', gal: 'gallon',
};

// Grams per millilitre for a few staples whose density is well known and stable.
// Only these ever convert between cups and grams; everything else stays volume to volume
// or weight to weight unless the recipe line gives the second measure itself.
// Matched on whole words in the ingredient's short name, with exclusions, so "butternut" isn't butter.
const DENSITIES = [
  { re: /\bwater\b/, not: /\b(rose|orange blossom|coconut)\b/, d: 1.0, liquid: true },
  { re: /\bmilk\b/, not: /\b(condensed|evaporated|coconut|almond|oat|soy|powder(ed)?|chocolate)\b|buttermilk/, d: 1.03, liquid: true },
  { re: /\bbuttermilk\b/, d: 1.03, liquid: true },
  { re: /\b(heavy|whipping|double|single|light) cream\b|^cream\b/, not: /\b(sour|ice|cheese|of)\b/, d: 1.0, liquid: true },
  { re: /\b(stock|broth)\b/, d: 1.0, liquid: true },
  { re: /\boil\b/, d: 0.92, liquid: true },
  { re: /\bbutter\b/, not: /\b(peanut|almond|nut|apple|cocoa|shea)\b/, d: 0.96, liquid: false, stick: true },
  { re: /\b(granulated|white|caster|superfine|plain|toasted)?\s*sugar\b/, not: /\b(brown|powdered|icing|confectioners'?|coconut|demerara|muscovado|turbinado|raw)\b/, d: 0.85, liquid: false },
];

export function densityFor(name) {
  const n = shortName({ name }).toLowerCase();
  for (const x of DENSITIES) if (x.re.test(n) && !(x.not && x.not.test(n))) return x;
  return null;
}

// "2 1/4", "3/4", "1.5", "1,5", "½", "1½", "1-2"
export const NUM = String.raw`(?:\d+\s+\d+\/\d+|\d+\/\d+|\d*[½⅓⅔¼¾⅛⅜⅝⅞⅕]|\d+(?:[.,]\d+)?)`;
const QTY_RE = new RegExp(String.raw`^(${NUM})(?:\s*(?:-|–|to)\s*(${NUM}))?\s*`);

export function parseNumber(s) {
  s = s.trim().replace(',', '.');
  let total = 0;
  const uni = s.match(/[½⅓⅔¼¾⅛⅜⅝⅞⅕]/);
  if (uni) { total += UNICODE_FRACTIONS[uni[0]]; s = s.replace(uni[0], '').trim(); }
  for (const part of s.split(/\s+/).filter(Boolean)) {
    if (part.includes('/')) { const [a, b] = part.split('/').map(Number); total += a / b; }
    else total += Number(part);
  }
  return total;
}

function matchUnit(rest) {
  // Try two-word units first ("fl oz", "fluid ounces"), then one word. Unit must be followed by space/end/period.
  const words = rest.split(/\s+/);
  for (const n of [2, 1]) {
    if (words.length < n) continue;
    let cand = words.slice(0, n).join(' ').replace(/\.$/, '');
    const key = UNITS[cand] ? cand : ALIASES[cand] || ALIASES[cand.toLowerCase()] || (UNITS[cand.toLowerCase()] ? cand.toLowerCase() : null);
    // Single-letter aliases (t, T, c) are only units when followed by more text.
    if (key && !(['t', 'T', 'c'].includes(cand) && words.length === n)) {
      return { unit: key, rest: words.slice(n).join(' ') };
    }
  }
  return { unit: null, rest };
}

export function parseIngredientLine(line) {
  let text = line.trim();
  const flags = {};
  text = text.replace(/\s!(fixed|whole|warn|made)\b/g, (_, f) => { flags[f] = true; return ''; }).trim();

  const ing = { raw: line, qty: null, qtyMax: null, unit: null, name: text, flags };
  const m = text.match(QTY_RE);
  if (!m) return ing;
  ing.qty = parseNumber(m[1]);
  if (m[2]) ing.qtyMax = parseNumber(m[2]);
  let rest = text.slice(m[0].length);
  const u = matchUnit(rest);
  ing.unit = u.unit;
  ing.name = u.rest.replace(/^of\s+/, '');
  // Link to another recipe in the book: "19 oz sweetened condensed milk @sweetened-condensed-milk"
  ing.name = ing.name.replace(/\s@([\w-]+)\b/, (_, slug) => { ing.link = slug; return ''; }).trim();
  // Alternate amounts in brackets right after the unit: "1/2 cup (8 g) cilantro", "32 oz (4 cups; 910 g) milk".
  const alt = ing.unit && ing.name.match(/^\(([^()]*)\)\s*/);
  if (alt) {
    const alts = alt[1].split(';').map(part => {
      const m = part.trim().replace(/^about\s+/i, '').match(QTY_RE);
      if (!m || m[2]) return null;
      const au = matchUnit(part.trim().replace(/^about\s+/i, '').slice(m[0].length));
      return au.unit && !au.rest ? { qty: parseNumber(m[1]), unit: au.unit } : null;
    });
    if (alts.length && alts.every(Boolean)) {
      ing.alts = alts;
      ing.name = ing.name.slice(alt[0].length);
    }
  }
  if (/\begg(s)?\b/i.test(ing.name) && !ing.unit) flags.whole = true;
  return ing;
}

// ---------- formatting ----------

const FRACS = [[0, ''], [1 / 8, '⅛'], [1 / 4, '¼'], [1 / 3, '⅓'], [3 / 8, '⅜'], [1 / 2, '½'], [5 / 8, '⅝'], [2 / 3, '⅔'], [3 / 4, '¾'], [7 / 8, '⅞'], [1, '']];

export function fraction(x, allowed = [0, 1 / 8, 1 / 4, 1 / 3, 1 / 2, 2 / 3, 3 / 4, 1]) {
  let whole = Math.floor(x);
  let frac = x - whole;
  let best = allowed[0];
  for (const a of allowed) if (Math.abs(frac - a) < Math.abs(frac - best)) best = a;
  if (best === 1) { whole += 1; best = 0; }
  const sym = FRACS.find(([v]) => Math.abs(v - best) < 1e-6)?.[1] ?? '';
  if (!whole && !sym) return '0';
  return (whole ? String(whole) : '') + sym;
}

function roundTo(x, step) { return Math.round(x / step) * step; }

function trimNum(x, dp = 2) { return String(Number(x.toFixed(dp))); }

function fmtMetricMass(g) {
  if (g >= 1000) return { n: trimNum(roundTo(g, 50) / 1000), u: 'kg' };
  if (g < 10) return { n: trimNum(roundTo(g, 0.5), 1), u: 'g' };
  if (g < 50) return { n: String(Math.round(g)), u: 'g' };
  if (g < 1000) return { n: String(roundTo(g, 5)), u: 'g' };
  return { n: String(roundTo(g, 10)), u: 'g' };
}

function fmtMetricVolume(ml) {
  if (ml >= 1000) return { n: trimNum(roundTo(ml, 50) / 1000), u: 'l' };
  if (ml < 50) return { n: String(Math.max(1, Math.round(ml))), u: 'ml' };
  if (ml < 250) return { n: String(roundTo(ml, 5)), u: 'ml' };
  return { n: String(roundTo(ml, 10)), u: 'ml' };
}

function fmtSpoon(ml) {
  // Spoons are shared by both systems; good for small amounts.
  const tsp = ml / UNITS.tsp.f;
  if (tsp < 0.09) return { n: '', u: 'pinch' }; // never show "0 tsp"
  if (tsp < 2.9) { const n = fraction(tsp, [0, 1 / 8, 1 / 4, 1 / 2, 3 / 4, 1]); return { n: n === '0' ? '⅛' : n, u: 'tsp' }; }
  const tbsp = ml / UNITS.tbsp.f;
  return { n: fraction(tbsp, [0, 1 / 2, 1]), u: 'tbsp' };
}

function fmtUsVolume(ml) {
  if (ml < UNITS.cup.f / 4 - 1) return fmtSpoon(ml);
  const cups = ml / UNITS.cup.f;
  const q = [0, 1 / 4, 1 / 2, 3 / 4, 1];
  if (cups >= 15.5) { const n = fraction(ml / UNITS.gallon.f, q); return { n, u: n === '1' ? 'gallon' : 'gallons' }; }
  if (cups >= 7.5) { const n = fraction(ml / UNITS.quart.f, q); return { n, u: n === '1' ? 'quart' : 'quarts' }; }
  const allowed = [0, 1 / 4, 1 / 3, 1 / 2, 2 / 3, 3 / 4, 1];
  if (cups < 1) {
    const nearest = allowed.reduce((b, a) => Math.abs(cups - a) < Math.abs(cups - b) ? a : b);
    if (Math.abs(nearest - cups) / cups > 0.06) {
      if (cups < 0.5) return fmtSpoon(ml); // e.g. ⅜ cup reads better as 6 tbsp
      // "¾ cup + 1½ tbsp" rather than "13½ tbsp"
      const base = [3 / 4, 1 / 2].find(a => a <= cups);
      const tbsp = Math.round((cups - base) * 16 * 2) / 2;
      if (tbsp >= 0.5) return { n: `${fraction(base)} cup + ${fraction(tbsp, [0, 1 / 2, 1])}`, u: 'tbsp' };
    }
  }
  const n = fraction(cups, allowed);
  return { n, u: /^(1|[¼⅓½⅔¾])$/.test(n) ? 'cup' : 'cups' };
}

function fmtUsMass(g, keepOz = false) {
  const oz = g / UNITS.oz.f;
  if (oz < 16 || keepOz) return { n: oz < 4 ? fraction(oz, [0, 1 / 4, 1 / 2, 3 / 4, 1]) : String(Math.round(oz)), u: 'oz' };
  const lb = Math.floor(oz / 16);
  const rem = Math.round(oz - lb * 16);
  if (rem === 0 || rem === 16) return { n: String(rem === 16 ? lb + 1 : lb), u: 'lb' };
  return { n: `${lb} lb ${rem}`, u: 'oz' };
}

function fmtCount(x, whole) {
  if (whole) return String(Math.max(1, Math.round(x)));
  const n = fraction(x, [0, 1 / 4, 1 / 3, 1 / 2, 2 / 3, 3 / 4, 1]);
  return n === '0' && x > 0 ? '¼' : n;
}

// Convert an amount for display. mode: 'original' | 'metric' | 'us'
// Returns { n, u } plus est: true when the figure is an estimate from a density (cups <-> grams).
export function convert(ing, qty, mode) {
  const u = ing.unit ? UNITS[ing.unit] : null;
  if (!u) return { n: fmtCount(qty, ing.flags.whole), u: '' };
  // Original units at the original size: show exactly what the recipe says ("113 g", not "115 g").
  if (mode === 'original' && u.sys === 'metric' && Math.abs(qty - ing.qty) < 1e-9) return { n: trimNum(qty), u: ing.unit };

  // Prefer the author's own alternate amounts (e.g. "1/2 cup (8 g)") over anything estimated.
  if (ing.alts && mode !== 'original' && !(u.sys === 'spoon' && mode === 'metric' && qty * u.f <= 45)) {
    const all = [{ qty: ing.qty, unit: ing.unit }, ...ing.alts];
    const pick = mode === 'metric'
      ? all.find(a => UNITS[a.unit].sys === 'metric')
      : all.find(a => UNITS[a.unit].sys !== 'metric' && UNITS[a.unit].kind === 'volume') || all.find(a => UNITS[a.unit].sys === 'us');
    if (pick && pick !== all[0]) {
      const a = UNITS[pick.unit];
      const base = pick.qty * (qty / ing.qty) * a.f;
      if (a.kind === 'mass') return mode === 'us' ? fmtUsMass(base) : fmtMetricMass(base);
      return mode === 'us' ? fmtUsVolume(base) : (base <= 45 ? fmtSpoon(base) : fmtMetricVolume(base));
    }
  }

  const base = qty * u.f; // grams or ml
  let target = mode;
  if (mode === 'original') target = u.sys === 'spoon' ? 'spoon' : u.sys;
  // Cups <-> grams only for the few staples with a known density, and marked as an estimate.
  const dens = mode === 'original' ? null : densityFor(ing.name);

  if (u.kind === 'mass') {
    if (target === 'us' && dens) return { ...fmtUsVolume(base / dens.d), est: true };
    if (target === 'us') return fmtUsMass(base, mode === 'original' && ing.unit === 'oz');
    return fmtMetricMass(base);
  }

  // volume
  if (target === 'spoon') {
    return base < UNITS.cup.f / 4 - 1 ? fmtSpoon(base) : fmtUsVolume(base);
  }
  if (target === 'us') return fmtUsVolume(base);
  // metric
  if (base <= 45) return fmtSpoon(base); // small amounts stay in spoons
  if (dens && !dens.liquid) return { ...fmtMetricMass(base * dens.d), est: true };
  return fmtMetricVolume(base);
}

const joinAmt = a => (a.n ? (a.u ? `${a.n} ${a.u}` : a.n) : a.u === 'pinch' ? 'a pinch' : a.u);

export function formatAmount(ing, scale, mode) {
  if (ing.qty == null) return '';
  const s = ing.flags.fixed ? 1 : scale;
  const a = convert(ing, ing.qty * s, mode);
  let str = joinAmt(a);
  let est = a.est;
  if (ing.qtyMax != null) {
    const b = convert(ing, ing.qtyMax * s, mode);
    est = est || b.est;
    str = b.u === a.u && a.n && b.n ? `${a.n}–${b.n}${a.u ? ' ' + a.u : ''}` : `${str}–${joinAmt(b)}`;
  }
  // An estimate from a density: say so, and show the recipe's own measure beside it.
  if (est) str = `≈${str} (${formatAmount(ing, scale, 'original')})`;
  return str;
}

// Ingredient name without trailing prep notes (", softened").
export function shortName(ing) {
  return ing.name.replace(/\s*\([^)]*\)/g, '').split(',')[0].trim();
}

// Prep notes from the ingredient line ("1 onion, diced" -> "diced") for showing inside the steps.
// Notes about buying, splitting or seasoning ("divided", "plus more to taste", "see notes") are left out.
const NOT_PREP = /^(divided|plus\b|for table salt|see notes|homemade|store-bought|at most|for garnish|for dusting|for greasing|to serve|straight from|any percentage|such as|from \d|from one|about\b|optional|if desired|or more|preferably)/i;
export function prepNote(ing) {
  const short = shortName(ing);
  const rest = ing.name.replace(/\s*\([^)]*\)/g, '');
  const i = rest.indexOf(',');
  if (i < 0 || !rest.startsWith(short)) return '';
  return rest.slice(i + 1).split(',').map(x => x.trim()).filter(x => x && !NOT_PREP.test(x)).join(', ');
}
export const isOptional = ing => /\boptional\b/i.test(ing.name);

// Plain-text fractions in step text: "1 1/2 minutes" -> "1½ minutes".
const TEXT_FRACS = { '1/2': '½', '1/3': '⅓', '2/3': '⅔', '1/4': '¼', '3/4': '¾', '1/8': '⅛', '3/8': '⅜', '5/8': '⅝', '7/8': '⅞' };
export function prettyFractions(text) {
  return text.replace(/(?<![\d/])(?:(\d+)\s+)?([1-7]\/[2348])(?![\d/])/g, (all, whole, f) =>
    TEXT_FRACS[f] ? (whole || '') + TEXT_FRACS[f] : all);
}

// "medium onions" -> "medium onion" when the amount is one or less.
export function singular(name) {
  return name.replace(/\b([A-Za-zñé]{3,})\b/g, w => {
    const l = w.toLowerCase();
    if (l === 'leaves') return w.slice(0, -3) + 'f';
    if (/(ss|us|is|ous)$/.test(l) || !l.endsWith('s')) return w;
    if (/toes$/.test(l)) return w.slice(0, -2);
    if (/ies$/.test(l)) return w.slice(0, -3) + 'y';
    if (/(ches|shes)$/.test(l)) return w.slice(0, -2);
    return w.slice(0, -1);
  });
}

// Display name for an amount: singular for counts of one or less.
export function plural(name) {
  return name.replace(/([A-Za-zñé]+)$/, w => {
    const l = w.toLowerCase();
    if (l === 'leaf') return w.slice(0, -1) + 'ves';
    if (/(tomato|potato)$/.test(l)) return w + 'es';
    if (/[^aeiou]y$/.test(l)) return w.slice(0, -1) + 'ies';
    if (/(s|x|ch|sh)$/.test(l)) return w + 'es';
    return w + 's';
  });
}

export function nameFor(ing, amountText, full = false) {
  const short = shortName(ing);
  if (ing.unit || !amountText) return full ? ing.name : short;
  const v = parseNumber(amountText.split(/[–-]/).pop());
  let head = short;
  if (v > 0 && v <= 1) head = singular(short);
  else if (v > 1 && ing.qty <= 1) head = plural(short);
  if (!full) return head;
  return ing.name.startsWith(short) ? head + ing.name.slice(short.length) : ing.name;
}

// Temperatures and lengths inside free text.
const cmNum = c => (c < 5 ? Math.round(c * 2) / 2 : Math.round(c));

export function convertText(text, mode) {
  if (mode === 'original') return text;
  const toIn = v => fraction(v / 2.54, [0, 1 / 2, 1]);
  return text
    // "275°F (135°C)": keep only the one for this mode
    .replace(/(\d+)\s*°\s*([CF])\s*\(\s*(\d+)\s*°\s*([CF])\s*\)/g, (all, a, ua, b, ub) =>
      (mode === 'us' ? (ua === 'F' ? a : b) : (ua === 'C' ? a : b)) + ` °${mode === 'us' ? 'F' : 'C'}`)
    // "9- by 13-inch", "9 x 13 inch", "20 x 30 cm"
    .replace(/(\d+(?:[.,]\d+)?)\s*-?\s*(?:by|x|×)\s*(\d+(?:[.,]\d+)?)\s*-?\s*(cm|inch(?:es)?|in\b|")/g, (all, a, b, unit) => {
      const [x, y] = [a, b].map(v => Number(v.replace(',', '.')));
      if (mode === 'us' && unit === 'cm') return `${toIn(x)} by ${toIn(y)} inch`;
      if (mode === 'metric' && unit !== 'cm') return `${Math.round(x * 2.54)} by ${Math.round(y * 2.54)} cm`;
      return all;
    })
    .replace(/(\d+(?:[.,]\d+)?)\s*°\s*([CF])\b/g, (all, n, unit) => {
      const v = Number(n.replace(',', '.'));
      if (mode === 'us' && unit === 'C') return `${roundTo(v * 9 / 5 + 32, 5)} °F`;
      if (mode === 'metric' && unit === 'F') return `${roundTo((v - 32) * 5 / 9, 5)} °C`;
      return all;
    })
    // Ranges: "1/4 to 1/2 inch", "1/4- to 1/2-inch"
    .replace(new RegExp(String.raw`(?<![\d/])(${NUM})\s*-?\s*(?:to|–)\s*(${NUM})\s*-?\s*(cm|inch(?:es)?)(?=[\s,.;)]|$)`, 'g'), (all, a, b, unit) => {
      const [x, y] = [a, b].map(parseNumber);
      if (mode === 'us' && unit === 'cm') return `${toIn(x)} to ${toIn(y)} inch`;
      if (mode === 'metric' && unit !== 'cm') {
        if (y * 2.54 < 1) return `${Math.round(x * 25.4)} to ${Math.round(y * 25.4)} mm`;
        return `${cmNum(x * 2.54)} to ${cmNum(y * 2.54)} cm`;
      }
      return all;
    })
    .replace(new RegExp(String.raw`(?<![\d/])(${NUM})(\s*-?\s*)(cm|inch|inches|in\.|")(?=[\s,.;)x×]|$)`, 'g'), (all, n, sep, unit) => {
      const v = parseNumber(n);
      const dash = sep.includes('-') ? '-' : ' ';
      if (mode === 'us' && unit === 'cm') return `${toIn(v)}${dash}inch`;
      if (mode === 'metric' && unit !== 'cm') return v * 2.54 < 1 ? `${Math.round(v * 25.4)}${dash}mm` : `${cmNum(v * 2.54)}${dash}cm`;
      return all;
    });
}
