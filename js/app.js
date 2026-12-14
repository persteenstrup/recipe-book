import { parseRecipe, parseIndex } from './parse.js';
import { auth, loadNotes, addNote, deleteNote, checkToken, TOKEN_URL } from './notes.js';
import { formatAmount, nameFor, convertText, parseIngredientLine, prepNote, isOptional, prettyFractions, NUM } from './units.js';
import { getMenu, saveMenu, addToMenu, removeFromMenu, expandMenu, buildShoppingList, formatItem, itemLabel, SECTION_ORDER } from './menu.js';

const $ = (sel, el = document) => el.querySelector(sel);
let app = $('#app');

// ---------- preferences (per device) ----------
const store = {
  get(k, d) { try { const v = localStorage.getItem('rb:' + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem('rb:' + k, JSON.stringify(v)); } catch { /* private mode */ } },
};
let units = store.get('units', 'original');

// ---------- data ----------
const cache = new Map();
async function loadRecipe(slug) {
  if (cache.has(slug)) return cache.get(slug);
  const res = await fetch(`recipes/${encodeURIComponent(slug)}.yaml`);
  if (!res.ok) throw new Error(`Recipe "${slug}" not found`);
  const r = parseRecipe(await res.text(), slug);
  cache.set(slug, r);
  return r;
}
async function loadAll() {
  const res = await fetch('recipes/index.yaml');
  const slugs = parseIndex(await res.text());
  const out = await Promise.all(slugs.map(s => loadRecipe(s).catch(() => null)));
  return out.filter(Boolean);
}

const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// ---------- list view ----------
async function renderList() {
  document.title = 'Recipe Book';
  app.innerHTML = '<p class="muted">Loading…</p>';
  const recipes = await loadAll();
  const tags = [...new Set(recipes.flatMap(r => r.tags))].sort();
  let q = '', tag = '';

  app.innerHTML = `
    <header class="top"><h1>Recipe Book</h1>${menuLink()}</header>
    <input id="search" type="search" placeholder="Search recipes or ingredients" autocomplete="off">
    <div class="chips" id="tags">${tags.map(t => `<button class="chip" data-tag="${esc(t)}">${esc(t)}</button>`).join('')}</div>
    <ul class="cards" id="cards"></ul>`;

  const draw = () => {
    const ql = q.toLowerCase();
    const list = recipes.filter(r =>
      (!tag || r.tags.includes(tag)) &&
      (!ql || r.title.toLowerCase().includes(ql) || r.ingredients.some(i => i.name.toLowerCase().includes(ql))));
    $('#cards').innerHTML = list.map(r => `
      <li><a class="card" href="#/r/${encodeURIComponent(r.slug)}">
        <span class="card-title">${esc(r.title)}</span>
        <span class="muted">${r.yieldLabel === 'makes' ? 'Makes' : 'Serves'} ${r.yield}${r.yieldUnit ? ' ' + esc(r.yieldUnit) : ''}${r.tags.length ? ' · ' + r.tags.map(esc).join(', ') : ''}</span>
      </a></li>`).join('') || '<li class="muted">No recipes match.</li>';
    for (const b of app.querySelectorAll('.chip')) b.classList.toggle('on', b.dataset.tag === tag);
  };
  $('#search').addEventListener('input', e => { q = e.target.value; draw(); });
  $('#tags').addEventListener('click', e => {
    const t = e.target.closest('.chip')?.dataset.tag; if (t == null) return;
    tag = tag === t ? '' : t; draw();
  });
  draw();
}

// ---------- recipe view ----------
const PORTIONS = { half: 1 / 2, third: 1 / 3, quarter: 1 / 4, twothirds: 2 / 3, threequarters: 3 / 4 };

// Ingredients that are recipes in the book link to them.
const linked = (ing, html) => ing.link ? `<a href="#/r/${encodeURIComponent(ing.link)}">${html}</a>` : html;

// Units that may appear as loose amounts inside step text.
const TEXT_UNIT = String.raw`(?:cups?|tablespoons?|tbsps?|teaspoons?|tsps?|grams?|g|kilograms?|kg|millilitres?|milliliters?|ml|litres?|liters?|l|ounces?|oz|pounds?|lbs?|lb|quarts?|pints?|fl\.? oz)`;
const LOOSE_RE = new RegExp(String.raw`(?<![\w/-])(${NUM}(?:\s*(?:-|–|to)\s*${NUM})?)\s+(${TEXT_UNIT})(?![\w-])`, 'g');

function amountSpan(line, scale, fixed) {
  const ing = parseIngredientLine(line);
  if (ing.qty == null || !ing.unit) return null;
  const amt = formatAmount(ing, fixed ? 1 : scale, units);
  const note = fixed && Math.abs(scale - 1) > 1e-6 ? ' <span class="not-scaled">not scaled</span>' : '';
  return `<b class="${fixed ? 'fixed-amt' : 'inline-amt'}">${esc(amt)}</b>${note}`;
}

// Step text markup:
//   {id} / {id:half}      ingredient amount + name, scaled; the first mention also shows its prep note ("diced")
//   {id:plain}            the same without the prep note (combine as {id:half:plain})
//   {@slug}               link to another recipe in the book
//   [[1/2 cup]]           a loose amount that scales with the recipe
//   [[2 to 3 tbsp !fixed]] converted but never scaled (e.g. "per taco")
// Any other amount with a cooking unit is converted and flagged "not scaled".
function renderStep(text, r, scale, seen, titles) {
  const byId = Object.fromEntries(r.ingredients.map(i => [i.id, i]));
  const parts = [];
  const hold = html => String.fromCharCode(0xE000 + parts.push(html) - 1); // private-use char as placeholder

  let t = text.replace(/\[\[(.+?)\]\]/g, (all, inner) => {
    const fixed = /\s!fixed\b/.test(inner);
    const span = amountSpan(inner.replace(/\s!fixed\b/, ''), scale, fixed);
    return span ? hold(span) : inner;
  });
  t = t.replace(/\{@([\w-]+)\}/g, (all, slug) =>
    hold(`<a href="#/r/${encodeURIComponent(slug)}">${esc(titles[slug] ? titles[slug].toLowerCase() : slug.replace(/-/g, ' '))}</a>`));
  t = t.replace(/\{([\w-]+)((?::\w+)*)\}/g, (all, id, mods) => {
    const ing = byId[id];
    if (!ing) return all;
    mods = mods.split(':').filter(Boolean);
    const part = mods.find(m => PORTIONS[m]);
    const f = part ? PORTIONS[part] : 1;
    const amt = formatAmount(ing, scale * f, units);
    const name = linked(ing, esc(nameFor(ing, amt)));
    const notes = [];
    const prep = prepNote(ing);
    if (prep && !mods.includes('plain') && !seen.has(id)) notes.push(prettyFractions(esc(convertText(prep, units))));
    if (isOptional(ing)) notes.push('optional');
    seen.add(id);
    const extra = notes.length ? ` <span class="prep">(${notes.join(', ')})</span>` : '';
    return hold((amt ? `<span class="inline-amt"><b>${esc(amt)}</b> ${name}</span>` : `<span class="inline-amt">${name}</span>`) + extra);
  });
  t = t.replace(LOOSE_RE, all => {
    const span = amountSpan(all, scale, true);
    return span ? hold(span) : all;
  });
  t = prettyFractions(esc(convertText(t, units)));
  return t.replace(/[\uE000-\uF8FF]/g, c => parts[c.charCodeAt(0) - 0xE000]);
}

// Keep the screen on while cooking (where the browser supports it).
let wakeLock = null;
let wantAwake = false;
async function setAwake(on) {
  wantAwake = on;
  try {
    if (on && !wakeLock && 'wakeLock' in navigator) {
      wakeLock = await navigator.wakeLock.request('screen');
      wakeLock.addEventListener('release', () => { wakeLock = null; });
    } else if (!on && wakeLock) { await wakeLock.release(); wakeLock = null; }
  } catch { wakeLock = null; }
}
document.addEventListener('visibilitychange', () => { if (wantAwake && document.visibilityState === 'visible') setAwake(true); });

let stickyObserver = null;

async function renderRecipe(slug) {
  app.innerHTML = '<p class="muted">Loading…</p>';
  let r;
  try { r = await loadRecipe(slug); }
  catch (e) { app.innerHTML = `<p>${esc(e.message)}. <a href="#/">Back to recipes</a></p>`; return; }
  document.title = r.title + ' · Recipe Book';

  // Titles of recipes linked from the steps with {@slug}.
  const titles = {};
  const stepLinks = [...new Set(r.steps.flatMap(s => [...s.matchAll(/\{@([\w-]+)\}/g)].map(m => m[1])))];
  await Promise.all(stepLinks.map(l => loadRecipe(l).then(x => { titles[l] = x.title; }).catch(() => {})));

  let servings = store.get('servings:' + slug, r.yield);

  // Ticked ingredients and finished steps survive changes to servings or units (for this visit).
  const tickKey = 'rb:ticks:' + slug;
  let ticks = { steps: [], ings: [] };
  try { ticks = JSON.parse(sessionStorage.getItem(tickKey)) || ticks; } catch { /* ignore */ }
  const saveTicks = () => { try { sessionStorage.setItem(tickKey, JSON.stringify(ticks)); } catch { /* ignore */ } };
  const toggle = (list, v) => { const i = list.indexOf(v); if (i < 0) list.push(v); else list.splice(i, 1); saveTicks(); };

  app.innerHTML = '<div id="rbody"></div><section id="my-notes" class="my-notes" aria-label="Notes"></section>';
  const body = $('#rbody', app);
  const notesEl = $('#my-notes', app);
  const canWake = 'wakeLock' in navigator;

  const draw = () => {
    const scale = servings / r.yield;
    const byId = Object.fromEntries(r.ingredients.map(i => [i.id, i]));
    const bigChange = scale >= 1.75 || scale <= 0.6;
    const inMenu = getMenu().find(m => m.slug === slug);
    const warnItems = r.equipment.filter(e => e.warn).map(e => convertText(e.text, units));
    const seen = new Set(); // prep notes show on the first mention only
    body.innerHTML = `
      <header class="top"><a href="#/" class="back" aria-label="All recipes">‹ Recipes</a>${menuLink()}</header>
      <h1>${esc(r.title)}</h1>
      ${r.description ? `<p class="lede">${esc(r.description)}</p>` : ''}
      ${r.source || r.time ? `<p class="muted">${[
        r.source ? 'From ' + (r.url && /^https?:\/\//.test(r.url) ? `<a href="${esc(r.url)}" rel="noopener">${esc(r.source)}</a>` : esc(r.source)) : '',
        r.time ? esc(r.time) : '',
      ].filter(Boolean).join(' · ')}</p>` : ''}

      <div id="sticky-sentinel"></div>
      <section class="controls" aria-label="Scale and units">
        <div class="scaler">
          <span class="label">${r.yieldLabel === 'makes' ? 'Makes' : 'Serves'}</span>
          <button data-act="minus" aria-label="Fewer">−</button>
          <input id="servings" type="number" inputmode="decimal" min="0.25" step="any" value="${+servings.toFixed(2)}">
          <button data-act="plus" aria-label="More">+</button>
          ${r.yieldUnit ? `<span class="label">${esc(r.yieldUnit)}</span>` : ''}
        </div>
        <div class="multipliers">
          ${[0.5, 1, 2, 3].map(m => `<button data-mult="${m}" class="${Math.abs(scale - m) < 1e-6 ? 'on' : ''}">×${m === 0.5 ? '½' : m}</button>`).join('')}
        </div>
        <button data-act="menu" class="menu-btn ${inMenu ? 'on' : ''}">${inMenu ? (Math.abs(inMenu.servings - servings) > 1e-6 ? 'Update menu' : '✓ On menu') : '+ Add to menu'}</button>
        ${canWake ? `<button data-act="awake" class="awake-btn ${wantAwake ? 'on' : ''}" aria-pressed="${wantAwake}">${wantAwake ? '☀ Screen stays on' : 'Keep screen on'}</button>` : ''}
        <div class="seg" role="radiogroup" aria-label="Units">
          ${[['original', 'Original'], ['metric', 'Metric'], ['us', 'US']].map(([k, l]) =>
            `<button role="radio" aria-checked="${units === k}" data-units="${k}" class="${units === k ? 'on' : ''}">${l}</button>`).join('')}
        </div>
      </section>

      ${bigChange && r.equipment.length ? `<p class="warn">Scaled ×${+scale.toFixed(2)}: ${warnItems.length
        ? `check that your ${esc(warnItems.join(' and '))} still ${warnItems.length > 1 ? 'fit' : 'fits'}, or use a different size, and adjust cooking times.`
        : 'check that your pan, tin or pot sizes still fit, and adjust cooking times.'}</p>` : ''}

      <div class="layout">
        <section class="ingredients">
          <h2>Ingredients</h2>
          ${r.groups.map(g => `
            ${g.name ? `<h3>${esc(g.name)}</h3>` : ''}
            <ul>${g.ids.map(id => byId[id]).map(i => {
              const amt = formatAmount(i, scale, units);
              return `<li><label><input type="checkbox" data-ing="${esc(i.id)}" ${ticks.ings.includes(i.id) ? 'checked' : ''}> <span><b>${esc(amt)}</b> ${linked(i, prettyFractions(esc(convertText(nameFor(i, amt, true), units))))}${i.flags.fixed && scale !== 1 ? ' <span class="muted">(not scaled)</span>' : ''}</span></label></li>`;
            }).join('')}</ul>`).join('')}
          ${r.equipment.length ? `<h3>Equipment</h3><ul class="plain">${r.equipment.map(e => `<li class="${bigChange && e.warn ? 'warn-item' : ''}">${prettyFractions(esc(convertText(e.text, units)))}</li>`).join('')}</ul>` : ''}
        </section>
        <section class="steps">
          <h2>Method</h2>
          <ol>${r.steps.map((s, n) => `<li data-step="${n}" class="${ticks.steps.includes(n) ? 'done' : ''}"><p>${renderStep(s, r, scale, seen, titles)}</p></li>`).join('')}</ol>
          ${r.notes ? `<h3>Recipe notes</h3><p>${prettyFractions(esc(convertText(r.notes, units))).replace(/\n/g, '<br>')}</p>` : ''}
        </section>
      </div>`;

    // Slim down the controls bar once it sticks to the top of the screen.
    stickyObserver?.disconnect();
    const controls = $('.controls', body);
    stickyObserver = new IntersectionObserver(([e]) => controls.classList.toggle('compact', !e.isIntersecting && e.boundingClientRect.top < 0));
    stickyObserver.observe($('#sticky-sentinel', body));
  };

  const setServings = v => {
    if (!(v > 0)) return;
    servings = v;
    store.set('servings:' + slug, v);
    draw();
  };

  app.onclick = e => {
    const b = e.target.closest('button');
    if (!b) {
      const li = e.target.closest('.steps li');
      if (li && !e.target.closest('a')) { li.classList.toggle('done'); toggle(ticks.steps, Number(li.dataset.step)); }
      return;
    }
    if (b.dataset.act === 'menu') {
      const m = getMenu().find(x => x.slug === slug);
      if (m && Math.abs(m.servings - servings) < 1e-6) removeFromMenu(slug); else addToMenu(slug, servings);
      draw();
    }
    else if (b.dataset.act === 'awake') setAwake(!wantAwake).then(draw);
    else if (b.dataset.act === 'minus') setServings(Math.max(r.yield / 4, servings - (r.yield >= 8 ? Math.round(r.yield / 4) : 1)));
    else if (b.dataset.act === 'plus') setServings(servings + (r.yield >= 8 ? Math.round(r.yield / 4) : 1));
    else if (b.dataset.mult) setServings(r.yield * Number(b.dataset.mult));
    else if (b.dataset.units) { units = b.dataset.units; store.set('units', units); draw(); }
  };
  app.onchange = e => {
    if (e.target.id === 'servings') setServings(Number(e.target.value));
    else if (e.target.dataset.ing) toggle(ticks.ings, e.target.dataset.ing);
  };

  draw();
  renderNotes(slug, notesEl);
}

// ---------- menu & shopping list ----------
function menuLink() {
  const n = getMenu().length;
  return `<a href="#/menu" class="menu-link">Menu &amp; shopping${n ? ` <span class="badge">${n}</span>` : ''}</a>`;
}

const shopStore = {
  get checked() { return new Set(store.get('shop-checked', [])); },
  set checked(s) { store.set('shop-checked', [...s]); },
  get extras() { return store.get('shop-extras', []); },
  set extras(v) { store.set('shop-extras', v); },
};

async function renderMenu() {
  document.title = 'Menu & shopping · Recipe Book';
  app.innerHTML = '<p class="muted">Loading…</p>';
  const recipes = await loadAll();
  const bySlug = Object.fromEntries(recipes.map(r => [r.slug, r]));
  const shopMode = () => (units === 'us' ? 'us' : 'metric');

  const draw = () => {
    const menu = getMenu().filter(m => bySlug[m.slug]);
    const expanded = expandMenu(menu, recipes);
    const list = buildShoppingList(menu, recipes);
    const checked = shopStore.checked;
    const extras = shopStore.extras;
    const mode = shopMode();
    const left = list.filter(i => !checked.has(i.key)).length + extras.filter(e => !checked.has('x:' + e)).length;

    const recipeCard = m => {
      const r = bySlug[m.slug];
            const links = (rr, depth) => rr.ingredients.filter(i => i.link && bySlug[i.link]).map(i => {
        const k = `${rr.slug}:${i.id}`;
        const on = !!(m.make || {})[k];
        const sub = bySlug[i.link];
        const parent = expanded.find(e => e.recipe.slug === rr.slug);
        const need = parent ? formatAmount(i, parent.scale, shopMode()) : '';
        return `<label class="make" style="margin-left:${depth * 22}px"><input type="checkbox" data-make="${esc(m.slug)}|${esc(k)}" ${on ? 'checked' : ''}>
          <span>Make the <a href="#/r/${encodeURIComponent(sub.slug)}">${esc(sub.title.toLowerCase())}</a> from scratch${need ? ` <span class="muted">(${esc(need)} needed)</span>` : ''}</span></label>
          ${on ? links(sub, depth + 1) : ''}`;
      }).join('');
      const step = r.yield >= 8 ? Math.round(r.yield / 4) : 1;
      return `<li class="menu-item">
        <div class="menu-row">
          <a class="card-title" href="#/r/${encodeURIComponent(r.slug)}">${esc(r.title)}</a>
          <button class="link" data-remove="${esc(r.slug)}" aria-label="Remove ${esc(r.title)} from menu">Remove</button>
        </div>
        <div class="scaler">
          <span class="label">${r.yieldLabel === 'makes' ? 'Makes' : 'Serves'}</span>
          <button data-step="${esc(r.slug)}|-${step}" aria-label="Fewer">−</button>
          <input type="number" inputmode="decimal" min="0.25" step="any" data-servings="${esc(r.slug)}" value="${+m.servings.toFixed(2)}">
          <button data-step="${esc(r.slug)}|${step}" aria-label="More">+</button>
          ${r.yieldUnit ? `<span class="label">${esc(r.yieldUnit)}</span>` : ''}
        </div>
        ${links(r, 0)}
      </li>`;
    };

    const sections = SECTION_ORDER.map(sec => {
      const items = list.filter(i => i.section === sec);
      if (!items.length) return '';
      items.sort((a, b) => (checked.has(a.key) - checked.has(b.key)));
      return `<h3>${esc(sec)}</h3><ul class="shop">${items.map(it => {
        const amt = formatItem(it, mode);
        return `<li class="${checked.has(it.key) ? 'got' : ''}"><label><input type="checkbox" data-check="${esc(it.key)}" ${checked.has(it.key) ? 'checked' : ''}>
          <span><b>${esc(amt)}</b> ${esc(itemLabel(it))}${it.optional ? ' <span class="muted">(optional)</span>' : ''}
          <span class="from">${[...it.from].map(esc).join(' · ')}</span></span></label></li>`;
      }).join('')}</ul>`;
    }).join('');

    app.innerHTML = `
      <header class="top"><a href="#/" class="back">‹ Recipes</a></header>
      <h1>Menu</h1>
      ${menu.length ? `<ul class="menu-list">${menu.map(recipeCard).join('')}</ul>
        <p><button class="link" data-clear-menu>Clear menu</button></p>`
        : `<p class="muted">Your menu is empty. Open a recipe, set the servings, and tap <b>+ Add to menu</b>.</p>`}

      <div class="shop-head">
        <h2>Shopping list ${left ? `<span class="muted">· ${left} to get</span>` : ''}</h2>
        <div class="seg" role="radiogroup" aria-label="Units">
          ${[['metric', 'Metric'], ['us', 'US']].map(([k, l]) => `<button role="radio" aria-checked="${mode === k}" data-units="${k}" class="${mode === k ? 'on' : ''}">${l}</button>`).join('')}
        </div>
      </div>
      ${sections || (menu.length ? '' : '<p class="muted">Add recipes to the menu to build a list.</p>')}
      <h3>Other things</h3>
      <ul class="shop">${extras.map(e => `<li class="${checked.has('x:' + e) ? 'got' : ''}"><label><input type="checkbox" data-check="x:${esc(e)}" ${checked.has('x:' + e) ? 'checked' : ''}> <span>${esc(e)}</span></label>
        <button class="link" data-del-extra="${esc(e)}" aria-label="Remove ${esc(e)}">×</button></li>`).join('')}</ul>
      <form id="extra-form" class="extra-form"><input id="extra" placeholder="Add an item, e.g. coffee" autocomplete="off"><button type="submit">Add</button></form>
      <div class="shop-actions">
        <button data-share>Share / copy list</button>
        <button class="link" data-uncheck>Untick everything</button>
      </div>`;
  };

  const listText = () => {
    const menu = getMenu();
    const list = buildShoppingList(menu, recipes);
    const checked = shopStore.checked;
    const lines = [];
    for (const sec of SECTION_ORDER) {
      const items = list.filter(i => i.section === sec && !checked.has(i.key));
      if (!items.length) continue;
      lines.push(sec.toUpperCase());
      for (const it of items) { const a = formatItem(it, shopMode()); lines.push(`- ${a ? a + ' ' : ''}${itemLabel(it)}`); }
      lines.push('');
    }
    const ex = shopStore.extras.filter(e => !checked.has('x:' + e));
    if (ex.length) lines.push('OTHER', ...ex.map(e => '- ' + e));
    return lines.join('\n').trim();
  };

  const updateMenu = fn => { const menu = getMenu(); fn(menu); saveMenu(menu); draw(); };

  app.addEventListener('click', async e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.remove) updateMenu(m => m.splice(m.findIndex(x => x.slug === b.dataset.remove), 1));
    else if (b.dataset.step) {
      const [slug, d] = b.dataset.step.split('|');
      updateMenu(m => { const it = m.find(x => x.slug === slug); const r = bySlug[slug]; it.servings = Math.max(r.yield / 4, it.servings + Number(d)); });
    }
    else if (b.dataset.units) { units = b.dataset.units; store.set('units', units); draw(); }
    else if (b.dataset.clearMenu != null) { if (confirm('Remove all recipes from the menu?')) { saveMenu([]); shopStore.checked = new Set(); draw(); } }
    else if (b.dataset.uncheck != null) { shopStore.checked = new Set(); draw(); }
    else if (b.dataset.delExtra != null) { shopStore.extras = shopStore.extras.filter(x => x !== b.dataset.delExtra); draw(); }
    else if (b.dataset.share != null) {
      const text = listText();
      try {
        if (navigator.share) await navigator.share({ title: 'Shopping list', text });
        else { await navigator.clipboard.writeText(text); b.textContent = 'Copied!'; setTimeout(() => (b.textContent = 'Share / copy list'), 1500); }
      } catch { /* cancelled */ }
    }
  });
  app.addEventListener('change', e => {
    const t = e.target;
    if (t.dataset.check != null) {
      const s = shopStore.checked; t.checked ? s.add(t.dataset.check) : s.delete(t.dataset.check); shopStore.checked = s; draw();
    } else if (t.dataset.servings) {
      const v = Number(t.value); if (v > 0) updateMenu(m => { m.find(x => x.slug === t.dataset.servings).servings = v; });
    } else if (t.dataset.make) {
      const [slug, k] = t.dataset.make.split('|');
      updateMenu(m => { const it = m.find(x => x.slug === slug); it.make = it.make || {}; if (t.checked) it.make[k] = true; else delete it.make[k]; });
    }
  });
  app.addEventListener('submit', e => {
    if (e.target.id !== 'extra-form') return;
    e.preventDefault();
    const v = $('#extra', app).value.trim();
    if (v && !shopStore.extras.includes(v)) shopStore.extras = [...shopStore.extras, v];
    draw(); $('#extra', app)?.focus();
  });

  draw();
}

// ---------- notes ----------
const fmtDate = d => { try { return new Date(d + 'T12:00:00').toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' }); } catch { return d; } };

async function renderNotes(slug, el) {
  let notes = [];
  let status = 'Loading notes…';
  let signingIn = false;

  const draw = () => {
    el.innerHTML = `
      <h2>Our notes</h2>
      ${status ? `<p class="muted">${esc(status)}</p>` : ''}
      <ul class="note-list">${notes.map(n => `
        <li>
          <p>${esc(n.text).replace(/\n/g, '<br>')}</p>
          <div class="note-meta muted">${esc(fmtDate(n.date))}${n.author ? ' · ' + esc(n.author) : ''}
            ${auth.signedIn ? `<button class="link" data-del="${esc(n.id)}">Delete</button>` : ''}</div>
        </li>`).join('')}</ul>
      ${!status && !notes.length ? '<p class="muted">No notes yet.</p>' : ''}
      ${auth.signedIn ? `
        <form id="note-form" class="note-form">
          <textarea id="note-text" rows="3" placeholder="How did it go? What would you change next time?" required></textarea>
          <div class="row"><button type="submit" class="primary">Save note</button>
          <span class="muted">Saving as ${esc(auth.name || 'you')} · <button type="button" class="link" data-signout>Sign out</button></span></div>
        </form>` : signingIn ? `
        <form id="signin-form" class="note-form">
          <p>Notes are saved in your GitHub recipe book, so they show on every device. To save from this device, paste a GitHub key once:</p>
          <ol class="howto">
            <li>Open <a href="${TOKEN_URL}" target="_blank" rel="noopener">GitHub's new key page</a>.</li>
            <li>Name it "Recipe book", and set expiration to a year (or "No expiration").</li>
            <li>Under Repository access choose <b>Only select repositories</b> → <b>recipe-book</b>.</li>
            <li>Under Permissions → Repository permissions set <b>Contents</b> to <b>Read and write</b>.</li>
            <li>Click Generate, copy the key and paste it below.</li>
          </ol>
          <label>Your name <input id="si-name" value="${esc(auth.name)}" placeholder="Shown on your notes" required></label>
          <label>GitHub key <input id="si-token" type="password" autocomplete="off" placeholder="github_pat_…" required></label>
          <div class="row"><button type="submit" class="primary">Save key</button> <button type="button" class="link" data-cancel>Cancel</button></div>
        </form>` : `<button data-signin>Add a note</button>`}`;
  };

  el.addEventListener('click', async e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.signin != null) { signingIn = true; draw(); $('#si-name', el)?.focus(); }
    else if (b.dataset.cancel != null) { signingIn = false; draw(); }
    else if (b.dataset.signout != null) { auth.signOut(); draw(); }
    else if (b.dataset.del && confirm('Delete this note?')) {
      status = 'Deleting…'; draw();
      try { notes = await deleteNote(slug, b.dataset.del); status = ''; } catch (err) { status = err.message; }
      draw();
    }
  });

  el.addEventListener('submit', async e => {
    e.preventDefault();
    if (e.target.id === 'signin-form') {
      const token = $('#si-token', el).value, name = $('#si-name', el).value;
      status = 'Checking key…'; draw(); $('#si-name', el).value = name; $('#si-token', el).value = token;
      const ok = await checkToken(token).catch(() => false);
      if (!ok) {
        status = 'That key didn\'t work. Check that it has Contents: Read and write on recipe-book.';
        draw(); $('#si-name', el).value = name; $('#si-token', el).value = token; return;
      }
      auth.save(token, name); signingIn = false; status = '';
      draw();
    } else if (e.target.id === 'note-form') {
      const text = $('#note-text', el).value;
      if (!text.trim()) return;
      const btn = e.target.querySelector('button[type=submit]');
      btn.disabled = true; btn.textContent = 'Saving…';
      try { notes = await addNote(slug, text); status = ''; draw(); }
      catch (err) { status = err.message; btn.disabled = false; btn.textContent = 'Save note'; draw(); $('#note-text', el).value = text; }
    }
  });

  draw();
  try { notes = await loadNotes(slug); status = ''; } catch (err) { status = err.message; }
  draw();
}

// ---------- router ----------
function route() {
  stickyObserver?.disconnect();
  if (wantAwake && !location.hash.startsWith('#/r/')) setAwake(false);
  const fresh = app.cloneNode(false); app.replaceWith(fresh); app = fresh; // drop old listeners
  const m = location.hash.match(/^#\/r\/(.+)$/);
  if (m) renderRecipe(decodeURIComponent(m[1]));
  else if (location.hash === '#/menu') renderMenu();
  else renderList();
  window.scrollTo(0, 0);
}
window.addEventListener('hashchange', route);
route();

if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
