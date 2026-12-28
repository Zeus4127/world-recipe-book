/* World Recipe Book: pure logic (no DOM). Runs in the browser and in Node for tests. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.WRBCore = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var FACTORS = [0.5, 1, 2, 3, 4];
  var MAX_FACTOR = 6;

  /* ---------- Scaling: same results as scale_recipe() in verify_recipe_engine.py ---------- */

  // Python's round() sends exact ties to the even digit; toFixed() sends them up.
  function pyRound(x, digits) {
    var tie = x * Math.pow(2, digits + 1);
    if (Number.isInteger(tie) && Math.abs(tie % 2) === 1) {
      var p = Math.pow(10, digits);
      var low = Math.floor(x * p);
      return (low % 2 === 0 ? low : low + 1) / p;
    }
    return Number(x.toFixed(digits));
  }

  function isNum(n) { return typeof n === 'number' && Number.isFinite(n); }

  function scaleRecipe(recipe, multiplier) {
    if (!isNum(multiplier) || multiplier <= 0) throw new RangeError('Invalid multiplier');
    var base = recipe.servings;
    if (!isNum(base) || base <= 0) throw new RangeError('Invalid base servings');
    var servings = pyRound(base * multiplier, 2);
    if (!isNum(servings) || servings <= 0) throw new RangeError('Invalid scaled servings');
    return {
      id: recipe.id,
      multiplier: multiplier,
      servings: servings,
      ingredients: recipe.metric_ingredients.map(function (ing) {
        if (!isNum(ing.amount) || ing.amount <= 0) throw new RangeError('Invalid amount');
        var amt = pyRound(ing.scalable === false ? ing.amount : ing.amount * multiplier, 2);
        if (!isNum(amt) || amt <= 0) throw new RangeError('Invalid scaled amount');
        return { item: ing.item, amount: amt, unit: ing.unit, per_serving: pyRound(ing.amount / base, 3) };
      })
    };
  }

  /* ---------- Formatting ---------- */

  function trim(n, digits) { return String(Number(n.toFixed(digits))); }

  var FRACTIONS = { 0: '', 25: '¼', 50: '½', 75: '¾' };
  function quarters(n) {
    var q = Math.round(n * 4) / 4;
    var whole = Math.floor(q);
    var frac = FRACTIONS[Math.round((q - whole) * 100)];
    return (whole || !frac ? String(whole) : '') + frac;
  }

  // Australian spoons: 1 tbsp = 20 mL, 1 tsp = 5 mL.
  function spoons(ml) {
    if (ml < 1 || ml > 100) return '';
    var q = Math.max(1, Math.round(ml / 1.25)); // quarter teaspoons
    var approx = q * 1.25;
    if (Math.abs(approx - ml) / ml > 0.12) return '';
    var tbsp = Math.floor(q / 16);
    var tsp = (q - tbsp * 16) / 4;
    var parts = [];
    if (tbsp && (tsp === 2 || tsp === 3)) parts.push(quarters(tbsp + tsp / 4) + ' tbsp');
    else {
      if (tbsp) parts.push(tbsp + ' tbsp');
      if (tsp) parts.push(quarters(tsp) + ' tsp');
    }
    return (Math.abs(approx - ml) > 0.001 ? 'about ' : '') + parts.join(' + ');
  }

  // main: what to weigh. sub: a kitchen-friendly equivalent, when an honest one exists.
  function formatAmount(amount, unit, item) {
    var main, sub = '';
    if (unit === 'g' || unit === 'mL') {
      if (amount >= 1000) main = trim(amount / 1000, 2) + (unit === 'g' ? ' kg' : ' L');
      else main = trim(amount, amount < 10 ? 2 : amount < 100 ? 1 : 0) + ' ' + unit;
      if (unit === 'mL') sub = spoons(amount);
      else if (/^large (fresh )?eggs\b/i.test(item || '')) {
        var eggs = quarters(amount / 55); // the seed weighs a large egg at 55 g without shell
        sub = 'about ' + eggs + (eggs === '1' || eggs === '½' || eggs === '¾' ? ' egg' : ' eggs');
      }
    } else if (unit === 'pinch') {
      main = quarters(amount) + (amount === 1 ? ' pinch' : ' pinches');
    } else {
      // whole, clove, leaf, stalk, sheet: the ingredient name already says which
      main = quarters(amount);
      if (Math.abs(Math.round(amount * 4) / 4 - amount) > 0.001) main = 'about ' + main;
    }
    return { main: main, sub: sub };
  }

  function formatServes(n) {
    var q = Math.round(n * 4) / 4;
    return Math.abs(q - n) < 0.001 ? quarters(n) : trim(n, 1);
  }

  function formatMinutes(min) {
    if (min < 60) return min + ' min';
    var h = Math.floor(min / 60), m = min % 60;
    return h + ' hr' + (m ? ' ' + m + ' min' : '');
  }

  function formatClock(sec) {
    sec = Math.max(0, Math.ceil(sec));
    var h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
    var two = function (n) { return (n < 10 ? '0' : '') + n; };
    return h ? h + ':' + two(m) + ':' + two(s) : m + ':' + two(s);
  }

  function totalMinutes(r) { return r.prep_min + r.cook_min + r.rest_or_chill_min; }

  /* ---------- Waiting time ----------
     What rest_or_chill_min is made of, so a long soak or chill is never a surprise.
     Each list adds up to rest_or_chill_min; the verifier checks it. Other dishes simply rest. */
  var WAITS = {
    'au-classic-pavlova-passionfruit-curd': [['Cool', 180]],
    'it-authentic-tiramisu': [['Chill', 360]],
    'th-mango-sticky-rice': [['Soak', 240], ['Rest', 20]],
    'in-silky-butter-chicken': [['Marinate', 30], ['Rest', 5]],
    'in-garlic-butter-naan': [['Rise', 60], ['Rest', 10]],
    'fr-creme-brulee': [['Cool', 30], ['Chill', 240]],
    'kr-beef-bulgogi-bowl': [['Freeze', 25], ['Marinate', 30], ['Rest', 2]],
    'lb-spiced-lamb-kofta': [['Chill', 15], ['Rest', 4]],
    'lb-charred-chicken-shawarma-toum': [['Marinate', 60], ['Rest', 8]]
  };
  function waits(recipe) {
    if (Object.prototype.hasOwnProperty.call(WAITS, recipe.id)) return WAITS[recipe.id].map(function (w) { return { label: w[0], min: w[1] }; });
    return recipe.rest_or_chill_min > 0 ? [{ label: 'Rest', min: recipe.rest_or_chill_min }] : [];
  }
  // For cards: "5 hr 8 min, with 4 hr soaking".
  var DOING = { Cool: 'cooling', Chill: 'chilling', Soak: 'soaking', Marinate: 'marinating', Rise: 'rising', Rest: 'resting', Freeze: 'freezing' };
  function timeSummary(recipe) {
    var long = waits(recipe).filter(function (w) { return w.min >= 60; })
      .map(function (w) { return formatMinutes(w.min) + ' ' + DOING[w.label]; });
    return formatMinutes(totalMinutes(recipe)) + (long.length ? ', with ' + long.join(' and ') : '');
  }

  /* ---------- To serve with ----------
     Sides the method mentions without an amount. `quote` must appear word for word in a step. */
  var SERVE_WITH = {
    'it-four-hour-bolognese-ragu': [{ item: 'Egg tagliatelle', quote: 'cooked egg tagliatelle' }, { item: 'Parmigiano', quote: 'grated Parmigiano' }],
    'jp-golden-chicken-katsu-curry': [{ item: 'Short-grain rice', quote: 'HALF-on-rice' }],
    'th-charred-wok-pad-see-ew': [{ item: 'Lime', quote: 'serve hot with lime' }, { item: 'Chilli vinegar', quote: 'chilli vinegar' }],
    'mx-smoky-chicken-tinga': [{ item: 'Corn tortillas (labelled gluten-free if you need it)', quote: 'warm corn tortillas' }, { item: 'Avocado', quote: 'avocado and lime' }, { item: 'Lime', quote: 'avocado and lime' }],
    'kr-kimchi-jjigae-comfort-stew': [{ item: 'Short-grain rice', quote: 'steamed short-grain rice' }],
    'kr-beef-bulgogi-bowl': [{ item: 'Short-grain rice', quote: 'bowls of steamed rice' }, { item: 'Cucumber or kimchi', quote: 'cucumber slices or kimchi' }],
    'lb-spiced-lamb-kofta': [{ item: 'Flatbread', quote: 'warm flatbread, hummus' }, { item: 'Hummus', quote: 'warm flatbread, hummus' }, { item: 'Parsley and onion salad', quote: 'parsley-onion salad' }]
  };
  function serveWith(recipe) {
    return Object.prototype.hasOwnProperty.call(SERVE_WITH, recipe.id) ? SERVE_WITH[recipe.id].map(function (x) { return x.item; }) : [];
  }

  /* ---------- Allergens ----------
     The seed's own list, plus a word check of everything the reader could put in the pan:
       dish      ingredient names, prep notes and sides
       michelin  the three chef upgrades
       swaps     the "where to buy and swaps" text
     The word check is a safety net, not an allergy guarantee, so it leans towards warning. */

  var ALLERGEN_NAMES = {
    gluten: 'gluten', dairy: 'dairy', egg: 'egg', fish: 'fish', crustacean: 'crustacean', soy: 'soy', sesame: 'sesame',
    peanut: 'peanut', tree_nut: 'tree nuts', sulphites: 'sulphites', lupin: 'lupin', mollusc: 'mollusc', celery: 'celery', mustard: 'mustard'
  };
  // [allergen, words that mean it, phrases to ignore first]
  var ALLERGEN_RULES = [
    // Most hing (asafoetida) sold in shops is cut with wheat flour, so it always warns, even where the recipe asks for gluten-free.
    ['gluten', /\b(wheat|wheaten|barley|malt|oat|(?:plain|bread|strong) flour|bread mix|panko|breadcrumbs?|filo|spaghetti|pasta|tagliatelle|savoiardi|flatbreads?|pita|semolina|couscous|bulgur|soy sauce|regular soy|kecap manis|oyster sauce|gochujang|miso|curry roux|ramen|worcestershire|tonkatsu|cornflour|asafoetida|hing)\b/i,
      /\bnot (?:standard )?wheaten cornflour|\bgluten[- ]free (?:maize )?cornflour|\bzero wheat flour/gi],
    ['dairy', /\b(butter|cream|milk|yoghurt|cheese|mascarpone|ricotta|feta|paneer|ghee|parmesan|pecorino|parmigiano|dark chocolate)\b/i,
      /\bcoconut (?:milk or cream|cream\/milk|cream|milk)|\bcream of tartar|\bnot butter|\bdairy-free (?:70% )?dark chocolate|\bcocoa butter/gi],
    ['egg', /\b(eggs?|yolks?|meringue|mayonnaise)\b/i, /\begg-free|\bzero egg/gi],
    ['fish', /\b(fish|barramundi|snapper|tuna|anchov(?:y|ies)|worcestershire|kimchi|dashi)\b/i],
    ['crustacean', /\b(shrimps?|prawns?|crab|green curry paste|kimchi)\b/i],
    ['mollusc', /\b(oysters?|mussels?|squid|scallops?|clams?)\b/i, /\bsquid brand/gi],
    ['soy', /\b(soy|soya|tofu|miso|kecap manis|gochujang|curry roux|tonkatsu|dark chocolate)\b/i],
    ['sesame', /\b(sesame|tahini|hummus)\b/i],
    ['peanut', /\bpeanuts?\b/i],
    ['tree_nut', /\b(cashews?|almonds?|walnuts?|hazelnuts?|pistachios?|pine nuts?)\b/i],
    ['sulphites', /\b(wine|shiraz|cabernet|merlot|pinot|marsala|brandy|cognac|mirin)\b/i, /\bwine vinegar/gi]
  ];
  // Extra allergens that packets must name in the EU and UK but not in Australia.
  var EU_RULES = [['celery', /\bcelery\b/i], ['mustard', /\bmustard\b/i]];

  // sources: [{ name, text }]. Returns [{ allergen, because: [name, ...] }], leaving out allergens in `known`.
  function scanAllergens(sources, known, rules) {
    var out = [];
    rules.forEach(function (rule) {
      if (known.indexOf(rule[0]) !== -1) return;
      var because = sources.filter(function (s) { return rule[1].test(rule[2] ? s.text.replace(rule[2], ' ') : s.text); })
        .map(function (s) { return s.name; });
      if (because.length) out.push({ allergen: rule[0], because: because });
    });
    return out;
  }

  // opts: { chef, swaps } say which options the reader has switched on; those count as part of the dish in `all`.
  function allergenCheck(recipe, opts) {
    opts = opts || {};
    var id = function (x) { return x.allergen; };
    var listed = recipe.allergens.filter(function (a) { return a !== 'none'; });
    var dish = recipe.metric_ingredients.map(function (i) { return { name: i.item, text: i.item + '. ' + i.prep_note }; })
      .concat(serveWith(recipe).map(function (x) { return { name: x, text: x }; }));
    var chef = recipe.michelin_3star_secrets.map(function (s) { return { name: s.technique_name, text: s.technique_name + '. ' + s.chef_upgrade }; });
    var swap = recipe.metric_ingredients.map(function (i) { return { name: i.item, text: i.au_supermarket_swap }; });
    var extra = scanAllergens(dish, listed, ALLERGEN_RULES);
    var base = listed.concat(extra.map(id));
    var michelin = scanAllergens(chef, base, ALLERGEN_RULES);
    var swaps = scanAllergens(swap, base, ALLERGEN_RULES);
    var all = base.concat(opts.chef ? michelin.map(id) : [], opts.swaps ? swaps.map(id) : []);
    return {
      listed: listed, extra: extra, michelin: michelin, swaps: swaps,
      all: all.filter(function (a, i) { return all.indexOf(a) === i; }),
      eu: { dish: scanAllergens(dish, [], EU_RULES), swaps: scanAllergens(swap, [], EU_RULES), michelin: scanAllergens(chef, [], EU_RULES) }
    };
  }

  var MEAT = /\b(chicken|duck|beef|pork|lamb|bacon|pancetta|fish|barramundi|anchov(?:y|ies)|oyster|shrimp|gelatine)\b/i;
  function isMeatFree(recipe) {
    return !recipe.metric_ingredients.some(function (i) { return MEAT.test(i.item); });
  }
  // Traditional versions of these cheeses are set with rennet from calves, lambs or kids.
  function rennetCheeses(recipe) {
    return recipe.metric_ingredients.filter(function (i) { return /pecorino|parmigiano|parmesan|feta|kefalotyri/i.test(i.item); }).map(function (i) { return i.item; });
  }

  var DIETS = [
    { id: 'meatfree', label: 'Meat-free' },
    { id: 'gluten', label: 'No gluten', avoid: ['gluten'] },
    { id: 'dairy', label: 'No dairy', avoid: ['dairy'] },
    { id: 'egg', label: 'No egg', avoid: ['egg'] },
    { id: 'nuts', label: 'No nuts', avoid: ['tree_nut', 'peanut'] },
    { id: 'soy', label: 'No soy', avoid: ['soy'] },
    { id: 'sesame', label: 'No sesame', avoid: ['sesame'] },
    { id: 'seafood', label: 'No seafood', avoid: ['fish', 'crustacean', 'mollusc'] }
  ];
  function dietAvoids(diet) { return DIETS.filter(function (d) { return d.id === diet; })[0].avoid || []; }
  function matchesDiet(recipe, diet, opts) {
    if (diet === 'meatfree') return isMeatFree(recipe);
    var all = allergenCheck(recipe, opts).all;
    return dietAvoids(diet).every(function (a) { return all.indexOf(a) === -1; });
  }
  // A dish can pass a filter as written while an upgrade or swap would break it. These lines go on its card.
  function dietWarnings(recipe, diets) {
    var out = [], a = allergenCheck(recipe);
    var names = function (list, avoid) {
      return list.filter(function (x) { return avoid.indexOf(x.allergen) !== -1; }).map(function (x) { return ALLERGEN_NAMES[x.allergen]; });
    };
    var avoid = diets.reduce(function (l, d) { return l.concat(dietAvoids(d)); }, []);
    var chef = names(a.michelin, avoid), swap = names(a.swaps, avoid);
    if (chef.length) out.push('Michelin upgrade adds ' + chef.join(', '));
    if (swap.length) out.push('A swap can add ' + swap.join(', '));
    if (diets.indexOf('meatfree') !== -1 && isMeatFree(recipe) && rennetCheeses(recipe).length) out.push('Cheese may use animal rennet');
    return out;
  }

  /* ---------- Search and filters ---------- */

  var TIMES = [
    { id: 'prep15', label: 'Prep 15 min or less', test: function (r) { return r.prep_min <= 15; } },
    { id: 'total30', label: 'Ready in 30 min', test: function (r) { return totalMinutes(r) <= 30; } },
    { id: 'total60', label: 'Ready in 1 hour', test: function (r) { return totalMinutes(r) <= 60; } },
    { id: 'slow', label: 'Slow, 2 hours or more', test: function (r) { return totalMinutes(r) >= 120; } }
  ];
  var DIFFICULTY = { easy: 'Easy', medium: 'Medium', ambitious: 'Ambitious' };
  var CATEGORY = {
    everyday_comfort: 'Everyday comfort', weekend_showstopper: 'Weekend showstopper', street_or_sweet_classic: 'Street or sweet classic'
  };
  var SLOT = { breakfast: 'Breakfast', lunch: 'Lunch', dinner: 'Dinner', dessert: 'Dessert', side_or_street: 'Side or snack' };
  var SYNONYMS = { cilantro: 'coriander', scallion: 'spring onion', scallions: 'spring onion', shallot: 'eschalot', cornstarch: 'cornflour', yogurt: 'yoghurt', chili: 'chilli', vegetarian: 'meat-free', veggie: 'meat-free', hamburger: 'mince', aubergine: 'eggplant' };

  function normalise(s) {
    return String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  }

  function buildIndex(recipes, countries) {
    var regions = {};
    countries.forEach(function (c) { regions[c.code] = c.region; });
    return recipes.map(function (r) {
      var fields = [
        ['', [r.title], 10],
        ['', [r.country, regions[r.country_code] || ''], 7],
        ['Ingredient', r.metric_ingredients.map(function (i) { return i.item; }), 5],
        ['', [CATEGORY[r.category] || '', SLOT[r.meal_slot] || '', DIFFICULTY[r.difficulty] || ''], 4],
        ['', DIETS.filter(function (d) { return matchesDiet(r, d.id, { chef: true, swaps: true }); }).map(function (d) { return d.label; }), 4],
        ['Technique', r.michelin_3star_secrets.map(function (s) { return s.technique_name; }), 3],
        ['Step', r.mums_comfort_steps.map(function (s) { return s.title; }), 3],
        ['Equipment', r.equipment_needed, 2],
        ['', [r.zero_jargon_summary], 2]
      ];
      var terms = [];
      fields.forEach(function (f) {
        f[1].forEach(function (t) { if (t) terms.push({ kind: f[0], text: t, norm: normalise(t), weight: f[2] }); });
      });
      return { recipe: r, terms: terms };
    });
  }

  // Every word must match at the start of a word somewhere in the recipe.
  function search(index, query) {
    var words = normalise(query).split(/[^a-z0-9-]+/).filter(Boolean).map(function (w) {
      return Object.prototype.hasOwnProperty.call(SYNONYMS, w) ? SYNONYMS[w] : w;
    });
    if (!words.length) return index.map(function (e) { return { recipe: e.recipe, score: 0, why: '' }; });
    var out = [];
    index.forEach(function (e) {
      var score = 0, why = '';
      var ok = words.every(function (w) {
        var best = null;
        e.terms.forEach(function (t) {
          if ((' ' + t.norm.replace(/[^a-z0-9]+/g, ' ')).indexOf(' ' + w.replace(/[^a-z0-9]+/g, ' ')) === -1) return;
          if (!best || t.weight > best.weight) best = t;
        });
        if (!best) return false;
        score += best.weight;
        if (best.kind && !why) why = best.kind + ': ' + best.text;
        return true;
      });
      if (ok) out.push({ recipe: e.recipe, score: score, why: why });
    });
    return out.sort(function (a, b) { return b.score - a.score; });
  }

  function applyFilters(results, f, opts) {
    var time = TIMES.filter(function (t) { return t.id === f.time; })[0];
    return results.filter(function (x) {
      var r = x.recipe;
      return (!f.country || r.country_code === f.country) &&
        (!time || time.test(r)) &&
        (!f.difficulty.length || f.difficulty.indexOf(r.difficulty) !== -1) &&
        f.diets.every(function (d) { return matchesDiet(r, d, opts); });
    });
  }

  /* ---------- Things that do not scale in a straight line ---------- */

  function scalingTips(recipe, multiplier) {
    if (Math.abs(multiplier - 1) < 0.001) return [];
    var up = multiplier > 1;
    var names = recipe.metric_ingredients.map(function (i) { return i.item; }).join(' | ');
    var steps = recipe.mums_comfort_steps.map(function (s) { return s.instruction; }).join(' ');
    var dough = /dough|meringue|choux/i.test(steps);
    var tips = [];
    if (up && !dough && /\bsalt|soy sauce|fish sauce/i.test(names)) {
      tips.push({ title: 'Salt', text: 'Start with about three-quarters of the scaled salt and salty sauces. Taste once the food is cooked, then add the rest if it needs it.' });
    }
    if (up && /cumin|garam|spice|chipotle|gochujang|curry paste|cinnamon|peppercorn|oregano/i.test(names)) {
      tips.push({ title: 'Spices', text: 'Strong spices and chilli can take over a big batch. Hold back about a quarter, then adjust to taste.' });
    }
    if (/baking powder|bicarbonate|yeast/i.test(names)) {
      tips.push({ title: 'Raising agents', text: up
        ? 'Weigh these exactly. For 3x or more, mix separate batches instead of one giant one, so the lift stays even.'
        : 'Small amounts matter here. Use scales that read to 1 g or finer, or level measuring spoons.' });
    }
    var fixed = recipe.metric_ingredients.filter(function (i) { return i.scalable === false; });
    if (fixed.length) {
      tips.push({ title: 'Frying oil', text: 'The oil stays the same because it only has to fill the pan. ' + (up ? 'Fry in more batches and let the oil come back to temperature between them.' : 'A smaller pan needs less, as long as the depth is right.') });
    } else if (up && /\b(sear|fry|brown|char)\b/i.test(steps)) {
      tips.push({ title: 'Browning', text: 'Brown in batches with space between the pieces. A crowded pan steams instead.' });
    }
    if (/cm (disc|dish|baking pan|deep dish)|ramekins|20 × 25 cm|22 × 3/i.test(steps)) {
      tips.push({ title: 'Dish size', text: up ? 'Use more dishes of the same size. A deeper one cooks unevenly in the middle.' : 'Use a smaller dish so the depth stays the same, and check early.' });
    }
    if (recipe.metric_ingredients.some(function (i) { return i.unit === 'sheet' && (i.amount * multiplier) % 1 !== 0; })) {
      tips.push({ title: 'Whole items', text: 'Round part sheets up to the next whole one.' });
    }
    tips.push({ title: 'Cooking time', text: 'Timers stay at the original times. ' + (up
      ? 'Bigger pots take longer to heat and sauces take longer to reduce, so go by the thermometer and the look of the food.'
      : 'Smaller amounts can cook faster, so start checking early.') });
    return tips;
  }

  // The few amounts that cannot follow the scaler are marked "at 1x base" in the recipe text.
  function hasFixedAmount(text) { return /\bat 1x base\b/i.test(text); }

  /* ---------- Food safety ---------- */

  function safety(recipe) {
    var t = recipe.internal_temps_c;
    var ceiling = /at or below/i.test(t.probe_location);
    var cooled = waits(recipe).map(function (w) { return w.label; }).filter(function (l) { return l === 'Cool' || l === 'Chill'; });
    var chilled = t.rest_min >= 60 && cooled.length > 0;
    var meat = ['poultry', 'ground_meat', 'whole_red_meat', 'pork_whole', 'seafood'].indexOf(recipe.protein_type) !== -1;
    return { target: t.target_c, min: t.min_safe_c, ceiling: ceiling, probe: t.probe_location, rest: t.rest_min, restLabel: chilled ? cooled.join(' and ').replace('and Chill', 'and chill') : 'Rest', meat: meat,
      egg: t.raw_egg_safety_required === true && recipe.metric_ingredients.some(function (i) { return /\beggs?\b/i.test(i.item); }), note: t.safety_note };
  }

  /* ---------- Shopping list ---------- */

  var AISLES = [
    ['Bottle shop', /shiraz|cabernet|pinot|\bred wine|white wine \(|marsala|brandy|cognac/i],
    ['Freezer', /filo/i],
    ['Oils, sauces and vinegars', /\boil\b|vinegar|sauce|mirin|maple syrup|honey/i],
    ['Spices and seasoning', /\bsalt|pepper|cumin|turmeric|garam|oregano|cinnamon|spice|sumac|methi|dried bay|paprika|kashmiri|gochugaru|nutmeg(?!.*zest)|zest/i],
    ['Baking', /sugar|flour|baking|bicarb|yeast|cocoa|chocolate|vanilla|potato starch|semolina/i],
    ['Canned and stock', /canned|passata|tomato paste|stock|coconut|chickpeas/i],
    ['Asian and world foods', /roux|panko|noodles|curry paste|gochujang|kimchi|tahini|tofu|chipotle|sesame seeds/i],
    ['Bakery', /tortillas|flatbread/i],
    ['Meat and seafood', /chicken|beef|pork|lamb|bacon|barramundi|duck/i],
    ['Dairy and eggs', /\beggs?\b|butter|cream|milk|yoghurt|cheese|mascarpone|ghee/i],
    ['Pantry', /spaghetti|tagliatelle|lentils|rice\b|cashews|savoiardi|coffee|pickles|capers|hummus/i],
    ['Fruit and veg', /./]
  ];
  var FRESH = /onion|carrot|celery|garlic|lemon|lime|parsley|rosemary|thyme|dill|coriander|basil|ginger|tomatoes|spinach|mushroom|potatoes|eggplant|mango|passionfruit|apple|pear|orange|broccoli|gai lan|beans|eschalot|cucumber|avocado|salad|mint/i;
  function aisleFor(item) {
    if (/^fresh (lemon|lime) (juice|zest)/i.test(item)) return 'Fruit and veg';
    if (/^green beans|^roma|ripe roma/i.test(item)) return 'Fruit and veg';
    for (var i = 0; i < AISLES.length; i++) if (AISLES[i][1].test(item)) return AISLES[i][0];
    return 'Fruit and veg';
  }
  function aisleIsConfident(item) { return aisleFor(item) !== 'Fruit and veg' || FRESH.test(item); }

  // "(for the toum)" and similar only matter while cooking.
  function tidyName(item) {
    if (/kimchi$/i.test(item)) return item + ', with its brine';
    return item.replace(/\s*\((?:for |cold|minced|slivered|separated|grated|thinly|unshaken|chilled|starch|sweet rice)[^)]*\)/i, '');
  }
  function mergeKey(item, unit) {
    var k = normalise(item).replace(/\([^)]*\)/g, ' ').replace(/\b(fresh|toasted white|toasted)\b/g, function (m) { return m === 'fresh' ? '' : 'toasted'; })
      .replace(/[^a-z0-9]+/g, ' ').trim().replace(/([^s])s$/, '$1');
    return k + '|' + unit;
  }

  // picks: { recipeId: servings }. The list is always worked out fresh, so nothing doubles up.
  function shoppingList(recipes, picks) {
    var byKey = {}, order = [], serve = [];
    recipes.forEach(function (r) {
      if (!Object.prototype.hasOwnProperty.call(picks, r.id)) return;
      var mult = picks[r.id] / r.servings;
      scaleRecipe(r, mult).ingredients.forEach(function (i) {
        if (/^(ice-cold |warm )?water\b|^kimchi brine/i.test(i.item)) return; // tap water, and brine from the kimchi jar
        var key = mergeKey(i.item, i.unit);
        if (!byKey[key]) {
          byKey[key] = { key: key, item: tidyName(i.item), unit: i.unit, amount: 0, from: [] };
          order.push(key);
        }
        byKey[key].amount = pyRound(byKey[key].amount + i.amount, 2);
        if (byKey[key].from.indexOf(r.title) === -1) byKey[key].from.push(r.title);
      });
      serveWith(r).forEach(function (item) {
        var hit = serve.filter(function (s) { return s.item === item; })[0];
        if (hit) hit.from.push(r.title);
        else serve.push({ key: 'serve|' + normalise(item), item: item, unit: '', amount: null, from: [r.title] });
      });
    });
    var groups = AISLES.map(function (a) { return { aisle: a[0], items: [] }; });
    order.forEach(function (key) {
      var it = byKey[key], a = aisleFor(it.item);
      groups.filter(function (g) { return g.aisle === a; })[0].items.push(it);
    });
    // Walk order: fresh food first, freezer and bottle shop last.
    var walk = ['Fruit and veg', 'Meat and seafood', 'Dairy and eggs', 'Bakery', 'Pantry', 'Canned and stock', 'Asian and world foods', 'Oils, sauces and vinegars', 'Spices and seasoning', 'Baking', 'Freezer', 'Bottle shop'];
    groups.sort(function (a, b) { return walk.indexOf(a.aisle) - walk.indexOf(b.aisle); });
    if (serve.length) groups.push({ aisle: 'To serve with', items: serve });
    groups = groups.filter(function (g) { return g.items.length; });
    groups.forEach(function (g) { g.items.sort(function (a, b) { return a.item.localeCompare(b.item); }); });
    return groups;
  }

  function shoppingText(groups, checked) {
    var lines = ['Shopping list'];
    groups.forEach(function (g) {
      var left = g.items.filter(function (i) { return !checked[i.key]; });
      if (!left.length) return;
      lines.push('', g.aisle);
      left.forEach(function (i) {
        lines.push('- ' + i.item + (i.amount === null ? '' : ': ' + formatAmount(i.amount, i.unit, i.item).main));
      });
    });
    return lines.join('\n');
  }

  return {
    FACTORS: FACTORS, MAX_FACTOR: MAX_FACTOR, TIMES: TIMES, DIETS: DIETS, DIFFICULTY: DIFFICULTY, CATEGORY: CATEGORY, SLOT: SLOT,
    ALLERGEN_NAMES: ALLERGEN_NAMES, ALLERGEN_RULES: ALLERGEN_RULES, SERVE_WITH: SERVE_WITH, WAITS: WAITS,
    pyRound: pyRound, scaleRecipe: scaleRecipe, formatAmount: formatAmount, formatServes: formatServes, formatMinutes: formatMinutes,
    formatClock: formatClock, totalMinutes: totalMinutes, waits: waits, timeSummary: timeSummary, serveWith: serveWith, allergenCheck: allergenCheck, isMeatFree: isMeatFree,
    matchesDiet: matchesDiet, dietWarnings: dietWarnings, rennetCheeses: rennetCheeses, scanAllergens: scanAllergens, buildIndex: buildIndex, search: search, applyFilters: applyFilters, scalingTips: scalingTips,
    hasFixedAmount: hasFixedAmount, safety: safety, aisleFor: aisleFor, aisleIsConfident: aisleIsConfident, shoppingList: shoppingList, shoppingText: shoppingText
  };
});
