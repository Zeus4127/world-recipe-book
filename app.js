/* World Recipe Book: screens, cook mode, timers, shopping list.
   Every piece of recipe text reaches the page as a text node, never as HTML. */
(function () {
  'use strict';

  var C = window.WRBCore;
  var DATA = window.WRB_DATA || { recipes: [], countries: [] };
  if (DATA.ingredient_dictionary) C.setDictionary(DATA.ingredient_dictionary, DATA.safety_rules_catalog);
  var RECIPES = DATA.recipes, COUNTRIES = DATA.countries;
  var byId = {};
  RECIPES.forEach(function (r) { byId[r.id] = r; });
  var has = function (o, k) { return Object.prototype.hasOwnProperty.call(o, k); };
  var recipe = function (id) { return has(byId, id) ? byId[id] : null; };
  var INDEX = C.buildIndex(RECIPES, COUNTRIES);
  var $ = function (id) { return document.getElementById(id); };
  var view = $('view');

  /* ---------- DOM helpers ---------- */

  function add(el, kid) {
    if (kid === null || kid === undefined || kid === false) return;
    if (Array.isArray(kid)) kid.forEach(function (k) { add(el, k); });
    else el.appendChild(kid instanceof Node ? kid : document.createTextNode(String(kid)));
  }
  function h(tag, attrs) {
    var el = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) {
      var v = attrs[k];
      if (v === null || v === undefined || v === false) return;
      if (k.slice(0, 2) === 'on') el.addEventListener(k.slice(2), v);
      else if (k === 'checked' || k === 'value') el[k] = v;
      else el.setAttribute(k, v === true ? '' : v);
    });
    for (var i = 2; i < arguments.length; i++) add(el, arguments[i]);
    return el;
  }
  function icon(name) { return document.importNode($('i-' + name).content, true); }
  function fill(el) { el.textContent = ''; for (var i = 1; i < arguments.length; i++) add(el, arguments[i]); }
  function art(r, cls) {
    var safe = /^[a-z0-9-]+$/.test(r.id) ? r.id : '';
    return h('img', { class: cls, src: safe && 'art/' + safe + '.svg', alt: '', width: 400, height: 400, loading: cls === 'card-art' ? 'lazy' : 'eager', decoding: 'async' });
  }
  function heading(text) {
    return String(text).split(/( )/).map(function (w) { return /-/.test(w) && w.length < 18 ? h('span', { class: 'nowrap' }, w) : w; });
  }
  function plural(n, one, many) { return n + ' ' + (n === 1 ? one : many || one + 's'); }

  /* ---------- Saved on this device ---------- */

  var memory = {};
  var KEY = 'world-recipe-book.';
  function load(name, fallback, valid) {
    try {
      var raw = localStorage.getItem(KEY + name);
      var v = raw === null ? fallback : JSON.parse(raw);
      return valid(v) ? v : fallback;
    } catch (e) { return fallback; }
  }
  function save(name, value) {
    memory[name] = value;
    try { localStorage.setItem(KEY + name, JSON.stringify(value)); }
    catch (e) { if (!memory.warned) { memory.warned = true; toast('This browser is blocking storage, so your list will not be kept after you close it.'); } }
  }
  var isObj = function (v) { return !!v && typeof v === 'object' && !Array.isArray(v); };
  var okServes = function (r, n) { return typeof n === 'number' && isFinite(n) && n >= 0.5 && n <= r.servings * C.MAX_FACTOR; };

  var saved = load('saved', [], Array.isArray).filter(function (id) { return typeof id === 'string' && recipe(id); });
  var picks = load('shopping', {}, isObj);
  Object.keys(picks).forEach(function (id) { if (!recipe(id) || !okServes(recipe(id), picks[id])) delete picks[id]; });
  var ticked = load('ticked', {}, isObj);
  var prefs = load('prefs', {}, isObj);
  var serves = {};
  var cooking = load('cooking', null, function (v) {
    return v === null || (isObj(v) && !!recipe(v.id) && Number.isInteger(v.step) && v.step >= 0 && isObj(v.ticks) && okServes(recipe(v.id), v.serves));
  });
  var timers = load('timers', [], Array.isArray).filter(function (t) {
    return isObj(t) && typeof t.key === 'string' && recipe(t.id) && typeof t.total === 'number' && t.total > 0 && t.total <= 86400 &&
      typeof t.left === 'number' && isFinite(t.left) && ['run', 'pause', 'done'].indexOf(t.state) !== -1 && (t.state !== 'run' || typeof t.ends === 'number');
  }).map(function (t) {
    var seed = recipe(t.id).timers.filter(function (x) { return t.key === t.id + ':' + x.id; })[0];
    return seed ? { key: t.key, id: t.id, label: seed.label, total: t.total, left: Math.min(t.left, 86400), ends: t.ends, state: t.state } : null;
  }).filter(Boolean);

  var filters = { q: '', country: '', time: '', difficulty: [], diets: [] };
  var filtersOpen = false;

  function multiplier(r) { return (has(serves, r.id) ? serves[r.id] : r.servings) / r.servings; }

  /* ---------- Small shared pieces ---------- */

  var toastTimer;
  function toast(msg, action, run) {
    var t = $('toast');
    fill(t, h('span', {}, msg), action && h('button', { type: 'button', onclick: function () { t.hidden = true; run(); } }, action));
    t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.hidden = true; }, action ? 8000 : 4000);
  }

  function updateNav(route) {
    document.querySelectorAll('[data-nav]').forEach(function (a) {
      if (a.dataset.nav === route) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    });
    var n = Object.keys(picks).length;
    [['navSaved', saved.length, 'saved'], ['navList', n, n === 1 ? 'dish on the list' : 'dishes on the list']].forEach(function (x) {
      $(x[0]).hidden = !x[1];
      fill($(x[0]), String(x[1]), h('span', { class: 'vh' }, ' ' + x[2]));
    });
  }

  function toggleSaved(r) {
    var i = saved.indexOf(r.id);
    if (i === -1) saved.push(r.id); else saved.splice(i, 1);
    save('saved', saved);
    updateNav(route.name);
    return i === -1;
  }

  function saveButton(r, label) {
    var on = saved.indexOf(r.id) !== -1;
    var btn = h('button', { type: 'button', class: label ? 'btn' : 'card-save', 'data-fk': 'save-' + r.id, 'aria-pressed': String(on), 'aria-label': label ? null : 'Save ' + r.title });
    var words = label && h('span', {}, on ? 'Saved' : 'Save');
    add(btn, [icon('bookmark'), words]);
    btn.addEventListener('click', function () {
      var now = toggleSaved(r);
      btn.setAttribute('aria-pressed', String(now));
      if (words) words.textContent = now ? 'Saved' : 'Save';
      if (route.name === 'saved' && !now) {
        rerender();
        toast(r.title + ' removed from saved.', 'Undo', function () { toggleSaved(r); rerender(); });
      }
    });
    return btn;
  }

  function badge(code) { return h('span', { class: 'badge', 'aria-hidden': 'true' }, code); }

  function card(r, why, warnings) {
    return h('li', { class: 'card', 'data-id': r.id },
      h('a', { href: '#/dish/' + encodeURIComponent(r.id) },
        art(r, 'card-art'),
        h('span', { class: 'card-text' },
          h('span', { class: 'card-title' }, heading(r.title)),
          h('span', { class: 'card-meta' }, C.timeSummary(r) + ' · ' + (C.DIFFICULTY[r.difficulty] || r.difficulty) + (C.isMeatFree(r) ? ' · Meat-free' : '')),
          why && h('span', { class: 'card-why' }, why),
          (warnings || []).map(function (w) { return h('span', { class: 'card-warn' }, w); }))),
      saveButton(r),
      allergenLine(r, true));
  }

  /* ---------- Home ---------- */

  function setFilter(change) {
    change();
    syncFilters();
    results();
    var top = view.querySelector('.home-main').getBoundingClientRect().top - 76;
    if (top < 0) window.scrollBy(0, top);
  }
  function filterCount() { return (filters.time ? 1 : 0) + filters.difficulty.length + filters.diets.length; }

  function countryButton(code, name, n) {
    return h('button', { type: 'button', class: 'country', 'data-country': code, 'data-fk': 'c-' + code, 'aria-label': name + ', ' + plural(n, 'dish', 'dishes'),
      onclick: function () { setFilter(function () { filters.country = filters.country === code ? '' : code; }); } },
      code ? badge(code) : null, h('span', { class: 'country-name' }, name), h('span', { class: 'leader', 'aria-hidden': 'true' }), h('span', { class: 'count' }, String(n)));
  }
  function chip(group, id, label, toggle) {
    return h('button', { type: 'button', class: 'chip', 'data-group': group, 'data-value': id, onclick: function () { setFilter(toggle); } }, label);
  }
  function toggleIn(list, v) { var i = list.indexOf(v); if (i === -1) list.push(v); else list.splice(i, 1); }

  function syncFilters() {
    view.querySelectorAll('[data-country]').forEach(function (b) { b.setAttribute('aria-pressed', String(b.dataset.country === filters.country)); });
    view.querySelectorAll('.chip').forEach(function (b) {
      var g = b.dataset.group, v = b.dataset.value;
      b.setAttribute('aria-pressed', String(g === 'time' ? filters.time === v : filters[g].indexOf(v) !== -1));
    });
    var n = filterCount(), t = $('filterToggle');
    fill(t, icon('filter'), n ? 'Filters (' + n + ')' : 'Filters');
    t.setAttribute('aria-expanded', String(filtersOpen));
    $('filterPanel').classList.toggle('open', filtersOpen);
  }

  function clearFilters() {
    filters = { q: '', country: '', time: '', difficulty: [], diets: [] };
    $('q').value = '';
    setFilter(function () {});
  }

  function results() {
    var box = $('results');
    var opts = { swaps: !!prefs.swaps };
    var found = C.applyFilters(C.search(INDEX, filters.q), filters, opts);
    var show = function (f) { return card(f.recipe, f.why, C.dietWarnings(f.recipe, filters.diets, opts)); };
    var browsing = !filters.q.trim() && !filterCount() && !filters.country;
    $('clearAll').parentNode.hidden = browsing;
    $('showFound').textContent = 'Show ' + plural(found.length, 'dish', 'dishes');
    $('found').textContent = browsing ? '' : plural(found.length, 'dish', 'dishes') + ' found';
    if (!found.length) {
      fill(box, h('div', { class: 'empty' },
        h('h2', {}, 'No dishes match'),
        h('p', {}, filters.q.trim() ? 'Nothing here for “' + filters.q.trim() + '” with these filters. Try one ingredient, like lemon or chicken.' : 'Try removing a filter.'),
        h('button', { type: 'button', class: 'btn', onclick: clearFilters }, 'Clear search and filters')));
      return;
    }
    if (filters.q.trim()) { fill(box, h('ul', { class: 'cards flat' }, found.map(show))); return; }
    fill(box, COUNTRIES.map(function (c) {
      var mine = found.filter(function (f) { return f.recipe.country_code === c.code; });
      return mine.length ? h('section', { class: 'chapter' },
        h('header', {}, h('h2', {}, c.name), h('p', {}, c.culinary_identity)),
        h('ul', { class: 'cards' }, mine.map(show))) : null;
    }));
  }

  function homeView() {
    var search = h('input', { id: 'q', type: 'search', placeholder: 'Dish, ingredient or technique', autocomplete: 'off', enterkeyhint: 'search', value: filters.q,
      oninput: function (e) { filters.q = e.target.value; results(); } });
    fill(view, h('div', { class: 'home' },
      h('div', { class: 'home-top' },
        h('h1', {}, plural(RECIPES.length, 'dish', 'dishes') + ' from ' + plural(COUNTRIES.length, 'country', 'countries')),
        h('p', { class: 'lede' }, 'Pick one and start cooking. Everything is in grams, millilitres and Celsius (Australian 20 mL tablespoon, 250 mL cup), and it all works with no internet.'),
        h('form', { class: 'search', role: 'search', onsubmit: function (e) { e.preventDefault(); search.blur(); } }, h('label', { for: 'q', class: 'vh' }, 'Search recipes'), icon('search'), search)),
      h('aside', { class: 'side', 'aria-label': 'Browse' },
        h('div', { class: 'countries', role: 'group', 'aria-label': 'Country' },
          countryButton('', 'All countries', RECIPES.length),
          COUNTRIES.map(function (c) { return countryButton(c.code, c.name, RECIPES.filter(function (r) { return r.country_code === c.code; }).length); })),
        h('button', { type: 'button', class: 'btn', id: 'filterToggle', 'aria-controls': 'filterPanel', onclick: function () { filtersOpen = !filtersOpen; syncFilters(); } }),
        h('div', { class: 'filters', id: 'filterPanel' },
          h('fieldset', {}, h('legend', {}, 'Time'), C.TIMES.map(function (t) { return chip('time', t.id, t.label, function () { filters.time = filters.time === t.id ? '' : t.id; }); })),
          h('fieldset', {}, h('legend', {}, 'Difficulty'), Object.keys(C.DIFFICULTY).map(function (d) { return chip('difficulty', d, C.DIFFICULTY[d], function () { toggleIn(filters.difficulty, d); }); })),
          h('fieldset', {}, h('legend', {}, 'Dietary'), C.DIETS.map(function (d) { return chip('diets', d.id, d.label, function () { toggleIn(filters.diets, d.id); }); }),
            h('p', { class: 'hint' }, 'Worked out from each ingredient, side and Chef Mode tip (including brand-varying products), plus swaps when switched on. ' + C.ALLERGEN_DISCLAIMER)),
          h('button', { type: 'button', class: 'btn primary', id: 'showFound', onclick: function () { filtersOpen = false; syncFilters(); view.querySelector('.home-main').scrollIntoView(); } }))),
      h('div', { class: 'home-main' },
        h('div', { class: 'found-row' }, h('p', { id: 'found', role: 'status' }), h('button', { type: 'button', class: 'link', id: 'clearAll', onclick: clearFilters }, 'Clear all')),
        h('div', { id: 'results' }))));
    syncFilters();
    results();
  }

  /* ---------- Dish ---------- */

  function amountEl(a) {
    var f = C.formatAmount(a.amount, a.unit, a.item);
    return h('span', { class: 'amt', 'data-amount': a.amount, 'data-unit': a.unit }, h('b', {}, f.main), f.sub && h('small', {}, f.sub));
  }

  function ingredientRow(r, ing, scaled, mult) {
    var off = Math.abs(mult - 1) > 0.001;
    return h('li', { class: 'ing' }, amountEl(scaled),
      h('span', { class: 'ing-text' },
        h('span', { class: 'ing-name' }, ing.item),
        ing.prep_note && h('span', { class: 'ing-note' }, ing.prep_note),
        ing.alcohol_free_swap && h('span', { class: 'ing-note ing-free' }, h('b', {}, 'Alcohol-free swap: '), ing.alcohol_free_swap + '.'),
        off && ing.scalable === false && h('span', { class: 'ing-note' }, h('em', {}, 'Same amount at any size')),
        prefs.swaps && h('span', { class: 'ing-swap' }, ing.au_supermarket_swap)));
  }

  function setServes(r, n) {
    n = Math.round(n * 100) / 100;
    if (!okServes(r, n)) return;
    serves[r.id] = n;
    rerender();
  }

  function scaler(r, mult) {
    var now = r.servings * mult;
    var down = Number.isInteger(now) ? now - 1 : Math.floor(now), up = Math.floor(now) + 1;
    return h('div', { class: 'scaler' },
      h('div', { class: 'stepper', role: 'group', 'aria-label': 'Serves' },
        h('button', { type: 'button', 'data-fk': 'less', 'aria-label': 'One serve less', disabled: down < 1, onclick: function () { setServes(r, down); } }, icon('minus')),
        h('output', { id: 'servesNow', 'aria-live': 'polite' }, 'Serves ', h('b', {}, C.formatServes(now))),
        h('button', { type: 'button', 'data-fk': 'more', 'aria-label': 'One serve more', disabled: up > r.servings * C.MAX_FACTOR, onclick: function () { setServes(r, up); } }, icon('plus'))),
      h('div', { class: 'factors', role: 'group', 'aria-label': 'Multiply the recipe' }, C.FACTORS.map(function (f) {
        return h('button', { type: 'button', 'data-fk': 'x' + f, 'data-factor': f, 'aria-pressed': String(Math.abs(mult - f) < 0.001), onclick: function () { setServes(r, r.servings * f); } }, (f === 0.5 ? '½' : f) + '×');
      })));
  }

  function toggle(label, key, hint) {
    return h('button', { type: 'button', class: 'switch ' + key, role: 'switch', 'data-fk': 'sw-' + key, 'aria-checked': String(!!prefs[key]), onclick: function () {
      prefs[key] = !prefs[key];
      save('prefs', prefs);
      rerender();
    } }, h('span', { class: 'knob', 'aria-hidden': 'true' }), h('span', {}, h('b', {}, label), hint && h('small', {}, hint)));
  }

  var allergenName = function (x) { return C.ALLERGEN_NAMES[x] || x; };
  function because(list) {
    return list.map(function (x) {
      return allergenName(x.allergen) + ' (' + x.because.join(', ') + (x.checkLabel ? ' — check the label' : '') + ')';
    }).join('; ');
  }
  // Shown whether or not Chef Mode is on, so nobody finds out after switching it.
  function chefWarning(r) {
    var adds = C.allergenCheck(r).chef;
    if (!adds.length) return null;
    var upgText = C.upgradesOf(r).map(function (s) { return s.chef_upgrade; }).join(' ');
    var sources = [];
    adds.forEach(function (x) {
      x.because.forEach(function (b) { if (sources.indexOf(b) === -1) sources.push(b); });
    });
    return h('p', { class: 'chef-warn' },
      h('b', {}, 'Chef Mode adds: ' + adds.map(function (x) { return allergenName(x.allergen) + (x.checkLabel ? ' (check the label)' : ''); }).join(', ') + '. '),
      'It comes from “' + sources.join('” and “') + '”. ' +
      (/\bhing\b/i.test(upgText) ? 'Most shop-bought hing is mixed with wheat flour. Use the smoked garlic instead, or skip the upgrade, unless the label says gluten-free.' : 'Skip that upgrade if you avoid it.'));
  }
  function fixedNote(r) {
    return h('p', { class: 'fixed-note' }, 'Amounts marked “at 1x base” are for the original ' + C.formatServes(r.servings) + ' serves.');
  }

  function upgrades(r, mult) {
    var list = C.upgradesOf(r);
    var fixed = Math.abs(mult - 1) > 0.001 && list.some(function (s) { return C.hasFixedAmount(s.chef_upgrade); });
    return [fixed && fixedNote(r), h('ol', { class: 'upgrades' }, list.map(function (s) {
      return h('li', { class: 'upgrade' }, h('h3', {}, s.technique_name), h('p', {}, s.chef_upgrade), h('p', { class: 'why' }, h('b', {}, 'Why it works: '), s.food_science_why));
    }))];
  }

  var LISTERIA_LABEL = 'Listeria: pregnant and higher-risk diners';
  var CUSTARD_LABEL = 'Home-made custard: pregnant and higher-risk diners';
  var ALCOHOL_LABEL = 'Contains alcohol';
  function alcoholLabel(s) { return s.alcoholFromVanilla ? 'May contain alcohol' : ALCOHOL_LABEL; }
  var SEAWEED_LABEL = 'Kombu and kelp';
  function safetyPanel(r) {
    var s = C.safety(r);
    var spot = function (n, cls, label) { return h('span', { class: 'mark ' + cls, 'data-at': n }, h('i', {}, label + ' ' + n + '°')); };
    var bar = h('div', { class: 'tbar', 'aria-hidden': 'true' }, h('span', { class: 'cold' }), h('span', { class: 'danger' }, h('i', {}, '5–60° danger zone')),
      spot(s.target, 'target' + (s.target >= 65 ? ' flip' : ''), s.ceiling ? 'Limit' : 'Target'), !s.ceiling && s.min !== s.target && spot(s.min, 'min' + (s.min >= 65 ? ' flip' : ''), 'Minimum'));
    bar.querySelectorAll('[data-at]').forEach(function (m) { m.style.left = m.dataset.at + '%'; });
    return h('section', { class: 'safety', id: 'safety', 'aria-labelledby': 'safety-h' },
      h('h2', { id: 'safety-h' }, 'Food safety temperatures'),
      h('dl', { class: 'temps' },
        s.ceiling ? h('div', {}, h('dt', {}, 'Stay at or below'), h('dd', {}, s.target + ' °C'))
          : [h('div', {}, h('dt', {}, 'Cook the centre to'), h('dd', {}, s.target + ' °C')), h('div', {}, h('dt', {}, 'Safe minimum'), h('dd', {}, s.min + ' °C'))],
        s.rest > 0 && h('div', {}, h('dt', {}, s.restLabel), h('dd', {}, C.formatMinutes(s.rest)))),
      bar,
      h('p', {}, h('b', {}, 'Where to measure: '), s.probe + '.'),
      s.preCook && h('p', {}, h('b', {}, 'Before you start: '), s.preCook),
      h('p', {}, s.note),
      s.honey && h('p', { class: 'honey-warn' }, h('b', {}, 'Honey and babies under 12 months: '), 'do not give honey (raw, pasteurised or cooked) to babies under 12 months — infant botulism risk (check labels or use sugar or maple syrup instead).'),
      s.rice && h('p', { class: 'rule-warn' }, h('b', {}, 'Rice safety: '), 'soak rice over 2 hours in the fridge at 5 °C or below, chill cooked rice within 2 hours, eat within 1–2 days and reheat steaming hot once only.'),
      s.driedBeans && h('p', { class: 'rule-warn' }, h('b', {}, 'Dried beans: '), 'soak overnight in the fridge at 5 °C or below, drain and rinse, then boil thoroughly until completely soft (never undercook dried kidney beans).'),
      s.cookedHold && h('p', { class: 'rule-warn' }, h('b', {}, 'Holding cooked meat: '), 'do not leave cooked meat in the 5–60 °C danger zone while broth finishes — chill at 5 °C or below (or hold at 60 °C+), then reheat steaming hot in the broth.'),
      s.garlicOil && h('p', { class: 'rule-warn' }, h('b', {}, 'Garlic in oil: '), 'chill immediately at 5 °C or below, use within 3–4 days or freeze, and discard if left at room temperature over 2 hours.'),
      s.alcohol && h('p', { class: 'rule-warn' }, h('b', {}, alcoholLabel(s) + ': '), s.alcohol),
      s.listeria && h('p', { class: 'rule-warn' }, h('b', {}, LISTERIA_LABEL + ': '), s.listeria),
      s.custard && h('p', { class: 'rule-warn' }, h('b', {}, CUSTARD_LABEL + ': '), s.custard),
      s.seaweed && h('p', { class: 'rule-warn' }, h('b', {}, SEAWEED_LABEL + ': '), s.seaweed),
      s.meat && s.rest > 0 && h('p', {}, h('b', {}, 'Resting: '), 'the centre usually climbs a few more degrees as heat moves inward. Reach ' + s.min + ' °C before you rest it, and do not count on the rise.'),
      s.egg && h('p', {}, h('b', {}, 'Contains egg: '), 'use clean, uncracked eggs from the fridge. Take extra care for pregnant, elderly, very young or unwell people.'),
      h('p', {}, h('b', {}, 'Leftovers and reheating: '), s.leftoversNote));
  }

  // One shared allergen block used on Dish pages, Cook Mode (Before you start + Ingredients drawer),
  // Saved cards, and Search/Home cards so every warning is reachable everywhere.
  function allergenLine(r, compact) {
    var a = C.allergenCheck(r), rennet = C.isMeatFree(r) ? C.rennetCheeses(r, { swaps: !!prefs.swaps }) : [];
    var line = function (cls, label, text) { return text ? h('p', { class: cls }, h('b', {}, label), text) : null; };
    var ifUse = function (x) { return allergenName(x.allergen) + ' if you use ' + x.because.join(' or '); };
    var euBase = because(a.eu.definite.concat(a.eu.checkLabel));
    var euChoice = a.eu.ifYouUse.map(ifUse).join('; ');
    var euSwaps = a.eu.swaps.map(function (x) { return allergenName(x.allergen) + ' if you use the swap' + (x.checkLabel ? ' (check the label)' : ''); }).join('; ');
    var euChef = a.eu.chef.map(function (x) { return allergenName(x.allergen) + ' in Chef Mode' + (x.checkLabel ? ' (check the label)' : ''); }).join('; ');
    var eu = [euBase, euChoice, euSwaps, euChef].filter(Boolean).join('; ');
    var hasAnyBase = a.definite.length || a.ifYouUse.length || a.checkLabel.length;
    var hasAnyExtra = a.chef.length || a.swaps.length;
    var block = h('div', { class: 'allergens' },
      a.definite.length ? line('', 'Contains: ', a.definite.map(function (x) { return allergenName(x.allergen); }).join(', ')) : (!hasAnyBase ? line('', 'Allergens: ', hasAnyExtra ? 'none listed in base recipe' : 'none listed for this recipe') : null),
      line('watch', 'Also contains, depending on your choice: ', a.ifYouUse.map(ifUse).join('; ')),
      line('watch', 'Check the label: ', a.checkLabel.map(function (x) { return allergenName(x.allergen) + ' (' + x.because.join(', ') + ')'; }).join('; ')),
      line('watch', 'Chef Mode adds: ', because(a.chef)),
      line('watch', 'Swaps can add: ', because(a.swaps)),
      line('', 'Also on EU and UK labels: ', eu),
      line('', 'Strict vegetarians: ', rennet.length ? 'traditional versions of this cheese use animal rennet. Pick one labelled vegetarian.' : ''),
      h('p', { class: 'hint' }, C.ALLERGEN_DISCLAIMER));
    if (!compact) return block;
    var head = a.definite.map(function (x) { return allergenName(x.allergen); }).concat(a.ifYouUse.map(ifUse));
    var sum = head.length
      ? 'Allergens: ' + head.join(', ') + (a.checkLabel.length || hasAnyExtra || eu || rennet.length ? ' (+ check labels)' : '')
      : (hasAnyBase || hasAnyExtra || eu || rennet.length ? 'Allergens: check labels' : 'Allergens: none listed');
    return h('details', { class: 'allergen-details' }, h('summary', {}, sum), block);
  }

  function timerButton(r, t) {
    return h('button', { type: 'button', class: 'btn timer-btn', 'data-fk': 'timer-' + t.id, onclick: function () { startTimer(r, t); } }, icon('clock'), h('span', {}, t.label + ', ' + C.formatClock(t.duration_sec)));
  }

  function addToList(r, n) {
    var before = has(picks, r.id) ? picks[r.id] : null;
    picks[r.id] = n;
    save('shopping', picks);
    updateNav(route.name);
    toast((before === null ? 'Added ' : 'Updated ') + r.title + ' for ' + C.formatServes(n) + '.', 'See list', function () { location.hash = '#/list'; });
  }

  function serveBlock(r) {
    var sides = C.serveWith(r);
    return sides.length ? h('div', { class: 'sides' }, h('h3', {}, 'To serve with'), h('p', {}, sides.join(', ') + '.')) : null;
  }

  // How large this dish can print and still fit one A4 page, worked out from how much text is on it.
  // The three figures were fitted to all 30 dishes in every mode and batch size, then eased back for other browsers' fonts.
  function setPrintSize(dish) {
    var chars = 0, rows = dish.querySelectorAll('.ing, .steps li, .upgrade, .safety p, .allergens p, .tips dl > div, .sides, .units-key, .fixed-note');
    rows.forEach(function (el) {
      var why = el.querySelector('.why'); // not printed
      chars += el.textContent.length - (why ? why.textContent.length : 0);
    });
    var size = 0.95 / Math.sqrt(0.000131 * chars + 0.00472 * rows.length + 0.0192);
    dish.style.setProperty('--print-size', Math.max(0.5, Math.min(1.25, size)).toFixed(3));
  }

  function dishView(r) {
    var mult = multiplier(r), scaled = C.scaleRecipe(r, mult), off = Math.abs(mult - 1) > 0.001;
    var s = C.safety(r), tips = C.scalingTips(r, mult);
    var fact = function (k, v) { return h('div', {}, h('dt', {}, k), h('dd', {}, v)); };
    var dishCls = 'dish' + (prefs.chef ? ' has-chef' : '') + (prefs.swaps ? ' has-swaps' : '');
    fill(view, h('article', { class: dishCls, 'data-id': r.id },
      h('a', { class: 'back', href: '#/' }, icon('left'), 'All recipes'),
      h('header', { class: 'dish-head' },
        h('div', { class: 'dish-intro' },
          h('p', { class: 'origin' }, badge(r.country_code), r.country + ', ' + (C.CATEGORY[r.category] || '').toLowerCase()),
          h('h1', {}, heading(r.title)),
          h('p', { class: 'lede' }, r.zero_jargon_summary),
          h('dl', { class: 'facts' },
            fact('Prep', C.formatMinutes(r.prep_min)), fact('Cook', C.formatMinutes(r.cook_min)),
            C.waits(r).map(function (w) { return fact(w.label, C.formatMinutes(w.min)); }),
            fact('Total', C.formatMinutes(C.totalMinutes(r))),
            fact('Level', C.DIFFICULTY[r.difficulty] || r.difficulty),
            fact(s.ceiling ? 'Keep below' : 'Cook to', s.target + ' °C')),
          h('div', { class: 'actions' },
            h('a', { class: 'btn primary', href: '#/cook/' + encodeURIComponent(r.id) }, icon('play'), cooking && cooking.id === r.id ? 'Keep cooking' : 'Start cooking'),
            h('button', { type: 'button', class: 'btn', 'data-fk': 'add', onclick: function () { addToList(r, r.servings * mult); } }, icon('basket'), 'Add to shopping'),
            saveButton(r, true),
            h('button', { type: 'button', class: 'btn', 'data-fk': 'print', onclick: function () { window.print(); } }, icon('print'), 'Print'))),
        art(r, 'dish-art')),
      h('div', { class: 'dish-body' },
        h('section', { class: 'ingredients', 'aria-labelledby': 'ing-h' },
          h('h2', { id: 'ing-h' }, 'Ingredients', h('span', { class: 'print-only' }, ' for ' + C.formatServes(r.servings * mult))),
          scaler(r, mult),
          h('p', { class: 'hint units-key' }, 'Australian measures: 1 tbsp = 20 mL, 1 cup = 250 mL.'),
          toggle('Where to buy and swaps', 'swaps'),
          h('ul', { class: 'ings', id: 'ings' }, r.metric_ingredients.map(function (ing, i) { return ingredientRow(r, ing, scaled.ingredients[i], mult); })),
          serveBlock(r),
          tips.length ? h('div', { class: 'tips', id: 'tips' }, h('h3', {}, 'What does not scale evenly'), h('dl', {}, tips.map(function (t) { return h('div', {}, h('dt', {}, t.title), h('dd', {}, t.text)); }))) : null,
          allergenLine(r),
          h('div', { class: 'gear' }, h('h3', {}, 'Equipment'), h('ul', {}, r.equipment_needed.map(function (e) { return h('li', {}, e); })))),
        h('div', { class: 'method-col' },
          toggle('Chef Mode', 'chef', 'Three restaurant-science upgrades for this dish'),
          chefWarning(r),
          prefs.chef ? h('section', { class: 'chef', id: 'chef', 'aria-labelledby': 'chef-h' }, h('h2', { id: 'chef-h' }, 'Chef Mode upgrades'), upgrades(r, mult)) : null,
          h('section', { class: 'method', 'aria-labelledby': 'method-h' },
            h('h2', { id: 'method-h' }, 'Method'),
            off && r.mums_comfort_steps.some(function (st) { return C.hasFixedAmount(st.instruction); }) && fixedNote(r),
            h('ol', { class: 'steps' }, r.mums_comfort_steps.map(function (st) {
              var ts = r.timers.filter(function (t) { return t.step_number === st.step_number; });
              return h('li', {}, h('h3', {}, st.title), h('p', {}, st.instruction), ts.map(function (t) { return timerButton(r, t); }));
            }))),
          safetyPanel(r)))));
    setPrintSize(view.querySelector('.dish'));
  }

  /* ---------- Cook mode ---------- */

  function cookSafetyBox(label, text) {
    return text ? h('aside', { class: 'cook-safety', role: 'note' }, icon('temp'), h('div', {}, h('b', {}, label + ': '), text)) : null;
  }

  function cookView(r) {
    if (!cooking || cooking.id !== r.id) cooking = { id: r.id, step: 0, ticks: {}, serves: r.servings * multiplier(r) };
    else if (has(serves, r.id)) cooking.serves = serves[r.id];
    serves[r.id] = cooking.serves;
    save('cooking', cooking);

    var steps = r.mums_comfort_steps, last = steps.length + 1;
    cooking.step = Math.min(cooking.step, last);
    var n = cooking.step, st = n > 0 && n < last ? steps[n - 1] : null;
    var mult = multiplier(r), scaled = C.scaleRecipe(r, mult).ingredients, s = C.safety(r), sides = C.serveWith(r);

    function go(to) {
      if (to < 0 || to > last) return;
      cooking.step = to;
      save('cooking', cooking);
      cookView(r);
      $('cookBody').scrollTop = 0;
      $('cookTitle').focus({ preventScroll: true });
    }
    function tick(key, a, name, note) {
      var box = h('input', { type: 'checkbox', checked: !!cooking.ticks[key], onchange: function () {
        if (box.checked) cooking.ticks[key] = true; else delete cooking.ticks[key];
        save('cooking', cooking);
        view.querySelectorAll('[data-tick="' + key + '"] input').forEach(function (o) { o.checked = box.checked; });
        countTicks();
      } });
      return h('li', { 'data-tick': key }, h('label', { class: 'tick' }, box, h('span', { class: 'box', 'aria-hidden': 'true' }, icon('check')), amountEl(a), h('span', { class: 'ing-name' }, name, note && h('small', {}, note))));
    }
    var allTicks = function () {
      return h('ul', { class: 'ticks' }, r.metric_ingredients.map(function (ing, i) { return tick('i' + i, scaled[i], ing.item, ing.prep_note); }));
    };
    function countTicks() {
      var total = r.metric_ingredients.length, done = Object.keys(cooking.ticks).length;
      $('drawerCount').textContent = done + ' of ' + total;
    }
    function leave() {
      cooking = null;
      save('cooking', null);
      location.hash = '#/dish/' + encodeURIComponent(r.id);
    }

    var body;
    if (n === 0) {
      body = h('div', { class: 'cook-ready' },
        h('div', {}, h('h1', { id: 'cookTitle', tabindex: '-1' }, 'Get everything out'),
          h('p', { class: 'cook-text' }, 'Weigh it now and the cooking is easy. Tick things off as you go.'),
          cookSafetyBox('Before you start', s.preCook),
          s.honey && cookSafetyBox('Honey and babies under 12 months', 'Do not give honey (raw, pasteurised or cooked) to babies under 12 months — infant botulism risk (use sugar or maple syrup instead).'),
          cookSafetyBox(alcoholLabel(s), s.alcohol && s.alcohol + s.alcoholFree.map(function (a) { return ' ' + a.item + ': ' + a.text + '.'; }).join('')),
          cookSafetyBox(LISTERIA_LABEL, s.listeria),
          cookSafetyBox(CUSTARD_LABEL, s.custard),
          cookSafetyBox(SEAWEED_LABEL, s.seaweed),
          allergenLine(r),
          h('h2', {}, 'Equipment'), h('ul', { class: 'gear-list' }, r.equipment_needed.map(function (e) { return h('li', {}, e); })),
          sides.length ? [h('h2', {}, 'To serve with'), h('p', {}, sides.join(', ') + '.')] : null,
          prefs.chef && h('section', { class: 'chef' }, h('h2', {}, 'Chef Mode upgrades to plan for'), chefWarning(r), upgrades(r, mult))),
        h('div', {}, h('h2', {}, 'Ingredients for ' + C.formatServes(cooking.serves)), allTicks()));
    } else if (n === last) {
      body = h('div', { class: 'cook-step' },
        h('div', {}, h('h1', { id: 'cookTitle', tabindex: '-1' }, 'Time to eat'),
          h('p', { class: 'cook-text' }, s.ceiling ? 'Serve straight away while the sauce is glossy.' : 'Last check: the centre should have reached ' + s.min + ' °C or more.'),
          cookSafetyBox('Food safety', s.note),
          s.honey && cookSafetyBox('Honey and babies under 12 months', 'Do not give honey (raw, pasteurised or cooked) to babies under 12 months — infant botulism risk.'),
          s.alcohol && cookSafetyBox(alcoholLabel(s), 'Unless you used the alcohol-free swap, do not serve this to children or to anyone who is pregnant, breastfeeding or avoiding alcohol.'),
          cookSafetyBox(LISTERIA_LABEL, s.listeria),
          cookSafetyBox(CUSTARD_LABEL, s.custard),
          cookSafetyBox(SEAWEED_LABEL, s.seaweed),
          cookSafetyBox('Leftovers and reheating', s.leftoversNote),
          h('div', { class: 'actions' }, h('button', { type: 'button', class: 'btn primary big', onclick: leave }, icon('check'), 'Finish'))));
    } else {
      var linked = r.metric_ingredients.map(function (ing, i) { return st.linked_ingredients.indexOf(ing.item) !== -1 ? tick('i' + i, scaled[i], ing.item, '') : null; }).filter(Boolean);
      body = h('div', { class: 'cook-step' },
        h('div', {},
          h('h1', { id: 'cookTitle', tabindex: '-1' }, heading(st.title)),
          h('p', { class: 'cook-text' }, st.instruction),
          cookSafetyBox('Food safety', st.safety_note),
          Math.abs(mult - 1) > 0.001 && C.hasFixedAmount(st.instruction) && fixedNote(r),
          r.timers.filter(function (t) { return t.step_number === st.step_number; }).map(function (t) { return timerButton(r, t); })),
        linked.length ? h('aside', { class: 'step-ings' }, h('h2', {}, 'For this step'), h('ul', { class: 'ticks' }, linked)) : null);
    }

    var drawer = h('dialog', { id: 'drawer', class: 'drawer', 'aria-labelledby': 'drawer-h', onclick: function (e) { if (e.target === drawer) drawer.close(); } },
      h('div', { class: 'drawer-in' }, h('header', {}, h('h2', { id: 'drawer-h' }, 'Ingredients for ' + C.formatServes(cooking.serves)), h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Close ingredients', onclick: function () { drawer.close(); } }, icon('x'))), allTicks(), allergenLine(r)));

    fill(view, h('div', { class: 'cook', 'data-id': r.id, 'data-step': n },
      h('header', { class: 'cook-top' },
        h('a', { class: 'icon-btn', href: '#/dish/' + encodeURIComponent(r.id), 'aria-label': 'Leave cook mode' }, icon('x')),
        h('div', { class: 'cook-name' }, h('b', {}, r.title), h('span', { id: 'cookWhere' }, n === 0 ? 'Before you start' : n === last ? 'All done' : 'Step ' + n + ' of ' + steps.length)),
        h('button', { type: 'button', class: 'btn awake', id: 'awake', onclick: function () { wantAwake = !wantAwake; syncAwake(); } })),
      h('nav', { class: 'progress', 'aria-label': 'Steps' }, Array.from({ length: last + 1 }, function (_, i) {
        return h('button', { type: 'button', class: i < n ? 'done' : '', 'aria-current': i === n ? 'step' : null, 'aria-label': i === 0 ? 'Before you start' : i === last ? 'Finish' : 'Step ' + i, onclick: function () { go(i); } });
      })),
      h('div', { class: 'cook-body', id: 'cookBody' }, body),
      h('footer', { class: 'cook-nav' },
        h('button', { type: 'button', class: 'btn big', 'data-fk': 'prev', disabled: n === 0, onclick: function () { go(n - 1); } }, icon('left'), 'Back'),
        h('button', { type: 'button', class: 'btn big mid', 'data-fk': 'drawer', onclick: function () { drawer.showModal ? drawer.showModal() : drawer.setAttribute('open', ''); } }, icon('basket'), h('span', {}, h('span', {}, 'Ingredients'), h('small', { id: 'drawerCount' }))),
        n === last ? h('button', { type: 'button', class: 'btn big primary', onclick: leave }, 'Finish') :
          h('button', { type: 'button', class: 'btn big primary', id: 'next', 'data-fk': 'next', onclick: function () { go(n + 1); } }, n === 0 ? 'Start' : n === last - 1 ? 'Serve' : 'Next', icon('right'))),
      drawer));
    countTicks();
    paintAwake();
    cookKeys = function (e) {
      if (drawer.open || e.altKey || e.ctrlKey || e.metaKey || /^(INPUT|TEXTAREA)$/.test(e.target.tagName)) return;
      if (e.key === 'ArrowRight') { e.preventDefault(); go(n + 1); }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); go(n - 1); }
    };
  }
  var cookKeys = null;
  document.addEventListener('keydown', function (e) { if (cookKeys) cookKeys(e); });

  /* ---------- Keep the screen on ---------- */

  var lock = null, wantAwake = true, awakeState = 'off';
  function paintAwake() {
    var b = $('awake');
    if (!b) return;
    var words = { on: 'Screen stays on', off: 'Screen can sleep', no: 'Screen may sleep' }[awakeState];
    b.setAttribute('aria-pressed', String(awakeState === 'on'));
    b.title = awakeState === 'no' ? 'This browser cannot hold the screen on. Set a longer screen timeout in your device settings.' : '';
    fill(b, icon('lamp'), h('span', {}, words));
  }
  var asking = false;
  function syncAwake() {
    var need = route.name === 'cook' && wantAwake && document.visibilityState === 'visible';
    if (!need) {
      awakeState = 'off';
      if (lock) { var l = lock; lock = null; l.release().catch(function () {}); }
      return paintAwake();
    }
    if (lock || asking) return paintAwake();
    if (!('wakeLock' in navigator)) { awakeState = 'no'; return paintAwake(); }
    asking = true;
    navigator.wakeLock.request('screen').then(function (l) {
      asking = false;
      lock = l;
      awakeState = 'on';
      l.addEventListener('release', function () { if (lock === l) { lock = null; awakeState = 'off'; paintAwake(); } });
      if (route.name !== 'cook' || !wantAwake) syncAwake(); else paintAwake();
    }).catch(function () { asking = false; awakeState = 'no'; paintAwake(); });
  }
  document.addEventListener('visibilitychange', function () { syncAwake(); tickTimers(); });

  /* ---------- Timers ---------- */

  var audio = null;
  function wakeAudio() {
    var A = window.AudioContext || window.webkitAudioContext;
    if (!A) return;
    try {
      if (!audio) audio = new A();
      if (audio.state === 'suspended') audio.resume().catch(function () {});
    } catch (e) { audio = null; }
  }
  function chime() {
    if (!audio || audio.state !== 'running') return;
    [523.25, 659.25, 783.99].forEach(function (hz, i) {
      var t = audio.currentTime + i * 0.28;
      [[1, 0.22], [2.01, 0.05]].forEach(function (p) {
        var o = audio.createOscillator(), g = audio.createGain();
        o.type = 'sine';
        o.frequency.value = hz * p[0];
        g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime(p[1], t + 0.03);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 1.6);
        o.connect(g).connect(audio.destination);
        o.start(t);
        o.stop(t + 1.7);
      });
    });
  }
  document.addEventListener('pointerdown', function () { if (timers.length) wakeAudio(); });

  function startTimer(r, t) {
    wakeAudio();
    var key = r.id + ':' + t.id;
    if (timers.some(function (x) { return x.key === key && x.state !== 'done'; })) { toast(t.label + ' is already on the timer bar.'); return; }
    timers = timers.filter(function (x) { return x.key !== key; });
    timers.push({ key: key, id: r.id, label: t.label, total: t.duration_sec, left: t.duration_sec, ends: Date.now() + t.duration_sec * 1000, state: 'run' });
    drawDock();
  }
  function left(t) { return t.state === 'run' ? (t.ends - Date.now()) / 1000 : t.left; }

  function drawDock() {
    save('timers', timers);
    var dock = $('dock'), focused = dock.contains(document.activeElement) && document.activeElement.dataset.fk;
    dock.hidden = !timers.length;
    fill(dock, h('ul', {}, timers.map(function (t) {
      var act = function (fk, name, ic, fn) { return h('button', { type: 'button', class: 'icon-btn', 'data-fk': fk + t.key, 'aria-label': name + ' ' + t.label, onclick: function () { wakeAudio(); fn(); drawDock(); } }, icon(ic)); };
      var bar = h('span', { class: 'tm-bar', 'aria-hidden': 'true' }, h('i', {}));
      return h('li', { class: 'tm ' + t.state, 'data-key': t.key },
        h('a', { class: 'tm-text', href: '#/' + (cooking && cooking.id === t.id ? 'cook/' : 'dish/') + encodeURIComponent(t.id) }, h('b', { role: 'timer' }, C.formatClock(left(t))), h('span', {}, t.label)),
        t.state === 'run' ? act('p', 'Pause', 'pause', function () { t.left = Math.max(0, left(t)); t.state = 'pause'; }) : null,
        t.state === 'pause' ? act('p', 'Resume', 'play', function () { t.ends = Date.now() + t.left * 1000; t.state = 'run'; }) : null,
        t.state === 'done' ? h('button', { type: 'button', class: 'tm-more', onclick: function () { wakeAudio(); t.left = 60; t.total = 60; t.ends = Date.now() + 60000; t.state = 'run'; drawDock(); } }, '+1 min') : null,
        act('r', 'Reset', 'reset', function () { var s = recipe(t.id).timers.filter(function (x) { return t.key === t.id + ':' + x.id; })[0]; t.total = t.left = s.duration_sec; t.state = 'pause'; }),
        act('x', t.state === 'done' ? 'Dismiss' : 'Remove', 'x', function () { timers = timers.filter(function (x) { return x !== t; }); }), bar);
    })));
    if (focused) dock.querySelectorAll('[data-fk]').forEach(function (b) { if (b.dataset.fk === focused) b.focus(); });
    tickTimers();
  }

  function tickTimers() {
    var finished = timers.filter(function (t) { return t.state === 'run' && left(t) <= 0; });
    if (finished.length) {
      finished.forEach(function (t) { t.state = 'done'; t.left = 0; t.rungAt = 0; t.since = Date.now(); });
      $('alarm').textContent = finished.map(function (t) { return t.label; }).join(', ') + ': time is up';
      if (navigator.vibrate) { try { navigator.vibrate([300, 150, 300]); } catch (e) {} }
      timers.sort(function (a, b) { return (b.state === 'done') - (a.state === 'done'); });
      drawDock();
      $('dock').firstChild.scrollLeft = 0;
      return;
    }
    var ringing = timers.filter(function (t) { return t.state === 'done' && t.since && Date.now() - t.since < 120000; });
    if (ringing.length && ringing.every(function (t) { return Date.now() - t.rungAt > 5000; })) {
      ringing.forEach(function (t) { t.rungAt = Date.now(); });
      chime();
    }
    timers.forEach(function (t) {
      var el = null;
      $('dock').querySelectorAll('.tm').forEach(function (x) { if (x.dataset.key === t.key) el = x; });
      if (!el) return;
      var txt = t.state === 'done' ? 'Time is up' : C.formatClock(left(t)), b = el.querySelector('b');
      if (b.textContent !== txt) b.textContent = txt;
      el.querySelector('.tm-bar i').style.transform = 'scaleX(' + Math.max(0, Math.min(1, 1 - left(t) / t.total)) + ')';
    });
    var up = timers.some(function (t) { return t.state === 'done'; });
    document.title = (up ? 'Time is up · ' : '') + baseTitle;
  }
  setInterval(tickTimers, 250);
  if (window.ResizeObserver) new ResizeObserver(function () { document.documentElement.style.setProperty('--dock-h', $('dock').offsetHeight + 'px'); }).observe($('dock'));

  /* ---------- Shopping list ---------- */

  function copyText(text) {
    var ok = function () { toast('Shopping list copied.'); };
    var old = function () {
      var t = h('textarea', { class: 'vh', readonly: true, value: text });
      document.body.appendChild(t);
      t.select();
      var done = false;
      try { done = document.execCommand('copy'); } catch (e) { done = false; }
      t.remove();
      if (done) ok(); else toast('Copy is blocked in this browser. You can print the list instead.');
    };
    if (navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(text).then(ok, old); else old();
  }

  function listView() {
    var groups = C.shoppingList(RECIPES, picks), ids = Object.keys(picks);
    if (!ids.length) {
      fill(view, h('div', { class: 'empty' }, h('h1', {}, 'Your shopping list is empty'), h('p', {}, 'Open a dish, set how many you are feeding, then choose Add to shopping. Everything gets grouped by aisle here.'), h('a', { class: 'btn primary', href: '#/' }, 'Find a dish')));
      return;
    }
    var keys = {};
    groups.forEach(function (g) { g.items.forEach(function (i) { keys[i.key] = true; }); });
    Object.keys(ticked).forEach(function (k) { if (!has(keys, k)) delete ticked[k]; });
    var leftCount = function () { var all = Object.keys(keys).length; return (all - Object.keys(ticked).length) + ' of ' + all + ' still to get'; };
    var count = h('p', { class: 'lede', role: 'status', id: 'listCount' }, leftCount());
    fill(view, h('div', { class: 'list' },
      h('header', { class: 'list-head' }, h('div', {}, h('h1', {}, 'Shopping list'), count),
        h('div', { class: 'actions' },
          h('button', { type: 'button', class: 'btn primary', onclick: function () { copyText(C.shoppingText(groups, ticked)); } }, icon('copy'), 'Copy as text'),
          h('button', { type: 'button', class: 'btn', onclick: function () { window.print(); } }, icon('print'), 'Print'),
          h('button', { type: 'button', class: 'btn', onclick: function () {
            var was = [picks, ticked];
            picks = {}; ticked = {};
            save('shopping', picks); save('ticked', ticked); render();
            toast('Shopping list cleared.', 'Undo', function () { picks = was[0]; ticked = was[1]; save('shopping', picks); save('ticked', ticked); rerender(); });
          } }, 'Clear list'))),
      h('ul', { class: 'picked' }, ids.map(function (id) {
        var r = recipe(id);
        return h('li', {}, h('a', { href: '#/dish/' + encodeURIComponent(id), onclick: function () { serves[id] = picks[id]; } }, r.title), h('span', {}, 'serves ' + C.formatServes(picks[id])),
          h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Remove ' + r.title, onclick: function () { delete picks[id]; save('shopping', picks); rerender(); } }, icon('x')));
      })),
      h('div', { class: 'aisles' }, groups.map(function (g) {
        return h('section', {}, h('h2', {}, g.aisle), h('ul', { class: 'ticks' }, g.items.map(function (i) {
          var box = h('input', { type: 'checkbox', checked: has(ticked, i.key), onchange: function () {
            if (box.checked) ticked[i.key] = true; else delete ticked[i.key];
            save('ticked', ticked);
            count.textContent = leftCount();
          } });
          return h('li', {}, h('label', { class: 'tick' }, box, h('span', { class: 'box', 'aria-hidden': 'true' }, icon('check')),
            h('span', { class: 'ing-name' }, i.item, ids.length > 1 && h('small', {}, i.from.join(', '))), i.amount !== null && amountEl(i)));
        })));
      })),
      h('p', { class: 'hint' }, 'Water is left off. Amounts are what the recipes use, so round up to the nearest pack.')));
  }

  function savedView() {
    var mine = saved.map(recipe), opts = { swaps: !!prefs.swaps };
    fill(view, mine.length
      ? h('div', { class: 'saved' }, h('h1', {}, 'Saved dishes'), h('ul', { class: 'cards flat' }, mine.map(function (r) { return card(r, '', C.dietWarnings(r, filters.diets, opts)); })))
      : h('div', { class: 'empty' }, h('h1', {}, 'Nothing saved yet'), h('p', {}, 'Tap the bookmark on any dish to keep it here.'), h('a', { class: 'btn primary', href: '#/' }, 'Browse recipes')));
  }

  /* ---------- Routes ---------- */

  var route = { name: 'home', id: '' }, baseTitle = 'World Recipe Book', homeScroll = 0;

  function readRoute() {
    var m = /^#\/(dish|cook)\/([^/?]+)$/.exec(location.hash), id = '';
    if (m) { try { id = decodeURIComponent(m[2]); } catch (e) { id = ''; } return { name: recipe(id) ? m[1] : 'lost', id: id }; }
    if (location.hash === '#/saved') return { name: 'saved', id: '' };
    if (location.hash === '#/list') return { name: 'list', id: '' };
    return { name: /^(#\/?)?$/.test(location.hash) ? 'home' : 'lost', id: '' };
  }

  function render() {
    var r = recipe(route.id);
    cookKeys = null;
    document.body.dataset.route = route.name;
    if (route.name === 'dish') dishView(r);
    else if (route.name === 'cook') cookView(r);
    else if (route.name === 'saved') savedView();
    else if (route.name === 'list') listView();
    else if (route.name === 'lost') fill(view, h('div', { class: 'empty' }, h('h1', {}, 'That page is not in the book'), h('p', {}, 'The link may be old or mistyped.'), h('a', { class: 'btn primary', href: '#/' }, 'Browse recipes')));
    else homeView();
    baseTitle = (r && route.name !== 'lost' ? r.title + ' · ' : route.name === 'list' ? 'Shopping list · ' : route.name === 'saved' ? 'Saved · ' : '') + 'World Recipe Book';
    document.title = baseTitle;
    updateNav(route.name);
    syncAwake();
  }

  function rerender() {
    var y = window.scrollY, fk = document.activeElement && document.activeElement.dataset ? document.activeElement.dataset.fk : '';
    render();
    window.scrollTo(0, y);
    if (fk) view.querySelectorAll('[data-fk]').forEach(function (b) { if (b.dataset.fk === fk) b.focus({ preventScroll: true }); });
  }

  window.addEventListener('scroll', function () { if (route.name === 'home') homeScroll = window.scrollY; }, { passive: true });
  window.addEventListener('hashchange', function () {
    if (location.hash === '#view') return;
    var keep = homeScroll;
    $('toast').hidden = true;
    route = readRoute();
    render();
    window.scrollTo(0, route.name === 'home' ? keep : 0);
    var title = view.querySelector('h1');
    if (title) { title.setAttribute('tabindex', '-1'); title.focus({ preventScroll: true }); }
    drawDock();
  });
  document.querySelector('.skip').addEventListener('click', function (e) { e.preventDefault(); view.focus(); });

  if (!RECIPES.length) { fill(view, h('div', { class: 'empty' }, h('h1', {}, 'The recipes did not load'), h('p', {}, 'Keep recipes-data.js in the same folder as index.html, then open the page again.'))); return; }
  route = readRoute();
  render();
  drawDock();

  /* ---------- Install and offline (web only; a double-clicked file is already offline) ---------- */

  if (/^https?:$/.test(location.protocol)) {
    document.head.appendChild(h('link', { rel: 'manifest', href: 'manifest.webmanifest' }));
    if ('serviceWorker' in navigator) {
      var hadWorker = !!navigator.serviceWorker.controller, reloading = false;
      navigator.serviceWorker.register('sw.js', { scope: './' }).then(function (reg) {
        var offer = function (w) { toast('A new version is ready.', 'Update', function () { w.postMessage('use-new-version'); }); };
        if (reg.waiting && hadWorker) offer(reg.waiting);
        reg.addEventListener('updatefound', function () {
          var w = reg.installing;
          w.addEventListener('statechange', function () { if (w.state === 'installed' && navigator.serviceWorker.controller) offer(w); });
        });
      }).catch(function () { /* still works online */ });
      navigator.serviceWorker.addEventListener('controllerchange', function () {
        if (hadWorker && !reloading) { reloading = true; location.reload(); }
      });
    }
  }
})();
