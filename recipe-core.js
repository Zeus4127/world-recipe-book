/* World Recipe Book: pure logic (no DOM). Runs in the browser and in Node for tests. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.WRBCore = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var FACTORS = [0.5, 1, 2, 3, 4];
  var MAX_FACTOR = 6;
  var AU_TSP_ML = 5;
  var AU_TBSP_ML = 20;
  var AU_CUP_ML = 250;

  /* ---------- Scaling ---------- */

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

  /* ---------- Formatting (Australian 20 mL tbsp, 5 mL tsp, 250 mL cup) ---------- */

  function trim(n, digits) { return String(Number(n.toFixed(digits))); }

  var FRACTIONS = { 0: '', 25: '¼', 50: '½', 75: '¾' };
  function quarters(n) {
    var q = Math.round(n * 4) / 4;
    var whole = Math.floor(q);
    var frac = FRACTIONS[Math.round((q - whole) * 100)];
    return (whole || !frac ? String(whole) : '') + frac;
  }

  // Australian spoons & cups: 1 tsp = 5 mL, 1 tbsp = 20 mL, 1 cup = 250 mL.
  function volumeEquiv(ml) {
    if (ml < 1) return '';
    if (ml >= 115) {
      var qCup = Math.max(1, Math.round(ml / (AU_CUP_ML / 4))); // quarter cups (62.5 mL)
      var approxCup = qCup * (AU_CUP_ML / 4);
      if (Math.abs(approxCup - ml) / ml <= 0.08) {
        var cups = qCup / 4;
        return (Math.abs(approxCup - ml) > 0.001 ? 'about ' : '') + quarters(cups) + (cups <= 1 ? ' cup' : ' cups');
      }
      return '';
    }
    if (ml > 100) return '';
    var q = Math.max(1, Math.round(ml / (AU_TSP_ML / 4))); // quarter teaspoons (1.25 mL)
    var approx = q * (AU_TSP_ML / 4);
    if (Math.abs(approx - ml) / ml > 0.12) return '';
    var perTbsp = (AU_TBSP_ML / AU_TSP_ML) * 4; // 16 quarter-tsps per 20 mL AU tbsp
    var tbsp = Math.floor(q / perTbsp);
    var tsp = (q - tbsp * perTbsp) / 4;
    var parts = [];
    if (tbsp && (tsp === 2 || tsp === 3)) parts.push(quarters(tbsp + tsp / 4) + ' tbsp');
    else {
      if (tbsp) parts.push(tbsp + ' tbsp');
      if (tsp) parts.push(quarters(tsp) + ' tsp');
    }
    return (Math.abs(approx - ml) > 0.001 ? 'about ' : '') + parts.join(' + ');
  }

  // main: what to weigh. sub: an Australian kitchen-friendly equivalent, when an honest one exists.
  function formatAmount(amount, unit, item) {
    var main, sub = '';
    if (unit === 'g' || unit === 'mL') {
      if (amount >= 1000) main = trim(amount / 1000, 2) + (unit === 'g' ? ' kg' : ' L');
      else main = trim(amount, amount < 10 ? 2 : amount < 100 ? 1 : 0) + ' ' + unit;
      if (unit === 'mL') sub = volumeEquiv(amount);
      else if (/^large (fresh )?eggs\b/i.test(item || '')) {
        var rawEggs = amount / 55; // seed weighs a large AU egg at 55 g without shell
        if (rawEggs >= 0.2) {
          var eggs = quarters(Math.max(0.25, rawEggs));
          sub = 'about ' + eggs + (rawEggs <= 1.12 ? ' egg' : ' eggs');
        }
      }
    } else if (unit === 'pinch') {
      if (amount < 0.25) main = amount < 0.1 ? 'tiny pinch' : '⅛ pinch';
      else main = quarters(amount) + (amount <= 1 ? ' pinch' : ' pinches');
    } else {
      // whole, clove, leaf, stalk, sheet: never display 0 for a positive amount
      var roundedQ = Math.round(amount * 4) / 4;
      if (roundedQ <= 0) main = 'about ⅛';
      else {
        main = quarters(amount);
        if (Math.abs(roundedQ - amount) > 0.001) main = 'about ' + main;
      }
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

  /* ---------- Waiting time ---------- */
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
  var DOING = { Cool: 'cooling', Chill: 'chilling', Soak: 'soaking', Marinate: 'marinating', Rise: 'rising', Rest: 'resting', Freeze: 'freezing' };
  function timeSummary(recipe) {
    var long = waits(recipe).filter(function (w) { return w.min >= 60; })
      .map(function (w) { return formatMinutes(w.min) + ' ' + DOING[w.label]; });
    return formatMinutes(totalMinutes(recipe)) + (long.length ? ', with ' + long.join(' and ') : '');
  }

  /* ---------- To serve with (from recipe seed) ---------- */
  function serveWithEntries(recipe) {
    return Array.isArray(recipe.serve_with) ? recipe.serve_with : [];
  }
  function serveWith(recipe) {
    return serveWithEntries(recipe).map(function (x) { return x.item; });
  }

  /* ---------- Allergens: ONE ingredient dictionary + exact FSANZ PEAL names ----------
     Never typed by hand on dishes, ingredients, sides, swaps or Chef Mode tips.
     Every reference resolves through the canonical ingredient dictionary.
     A dish passes 'No X' only if nothing in its ingredients, sides OR Chef Mode tips
     contains X or varies by brand for X (and swaps too when swaps are switched on). */

  var TREE_NUT_ALLERGENS = ['almond', 'brazil_nut', 'cashew', 'hazelnut', 'macadamia', 'pecan', 'pine_nut', 'pistachio', 'walnut'];
  var ALLERGEN_NAMES = {
    wheat: 'wheat', gluten: 'gluten', milk: 'milk', egg: 'egg',
    fish: 'fish', crustacean: 'crustacean', mollusc: 'mollusc',
    soy: 'soy', sesame: 'sesame', peanut: 'peanut', lupin: 'lupin', sulphites: 'sulphites',
    almond: 'almond', brazil_nut: 'Brazil nut', cashew: 'cashew', hazelnut: 'hazelnut',
    macadamia: 'macadamia', pecan: 'pecan', pine_nut: 'pine nut', pistachio: 'pistachio', walnut: 'walnut',
    celery: 'celery', mustard: 'mustard'
  };
  var FSANZ_ALLERGENS = ['wheat', 'gluten', 'milk', 'egg', 'fish', 'crustacean', 'mollusc', 'soy', 'sesame', 'peanut']
    .concat(TREE_NUT_ALLERGENS, ['sulphites', 'lupin']);
  var EU_EXTRA_ALLERGENS = ['celery', 'mustard'];
  var ALLERGEN_DISCLAIMER = 'Always read packet labels — brands vary. This is a kitchen guide, not medical advice.';

  var _dictionary = null;
  var _safetyCatalog = null;

  function setDictionary(dict, catalog) {
    if (dict) _dictionary = dict.ingredients ? dict.ingredients : dict;
    if (catalog) _safetyCatalog = catalog;
  }

  function getDictionary(opts) {
    if (opts && opts.dict) return opts.dict.ingredients ? opts.dict.ingredients : opts.dict;
    if (_dictionary) return _dictionary;
    if (typeof window !== 'undefined' && window.WRB_DATA && window.WRB_DATA.ingredient_dictionary) {
      _dictionary = window.WRB_DATA.ingredient_dictionary;
      return _dictionary;
    }
    if (typeof require === 'function') {
      try {
        var d = require('./ingredients_dictionary.json');
        _dictionary = d.ingredients ? d.ingredients : d;
        return _dictionary;
      } catch (e) { /* ignore */ }
    }
    throw new Error('Ingredient dictionary is not loaded.');
  }

  function getSafetyCatalog(opts) {
    if (opts && opts.catalog) return opts.catalog;
    if (_safetyCatalog) return _safetyCatalog;
    if (typeof window !== 'undefined' && window.WRB_DATA && window.WRB_DATA.safety_rules_catalog) {
      _safetyCatalog = window.WRB_DATA.safety_rules_catalog;
      return _safetyCatalog;
    }
    if (typeof require === 'function') {
      try {
        var s = require('./recipes_10_countries_seed.json');
        _safetyCatalog = s.safety_rules_catalog || {};
        return _safetyCatalog;
      } catch (e) { /* ignore */ }
    }
    return {};
  }

  function lookupDict(dict, id) {
    if (!id || !Object.prototype.hasOwnProperty.call(dict, id)) {
      throw new Error('Ingredient missing from dictionary: ' + id);
    }
    return dict[id];
  }

  function upgradesOf(recipe) {
    return Array.isArray(recipe.chef_mode_upgrades) ? recipe.chef_mode_upgrades : [];
  }

  function addMap(map, allergen, label) {
    if (!map[allergen]) map[allergen] = [];
    if (map[allergen].indexOf(label) === -1) map[allergen].push(label);
  }

  function collectChoiceEntries(items, dict, defField, vbbField, allowOrder, defMap, chkMap, choiceMap) {
    items.forEach(function (item) {
      var ids = [item.dict_id].concat(Array.isArray(item.alt_dict_ids) ? item.alt_dict_ids : []);
      var entries = ids.map(function (id) { return lookupDict(dict, id); });
      allowOrder.forEach(function (a) {
        var allHaveDef = entries.every(function (en) { return (en[defField] || []).indexOf(a) !== -1; });
        if (allHaveDef) {
          entries.forEach(function (en) { addMap(defMap, a, en.name); });
        } else {
          entries.forEach(function (en) {
            // A choice that definitely has it is named plainly ('if you use ...') and never repeated as 'check the label'.
            if ((en[defField] || []).indexOf(a) !== -1) addMap(choiceMap, a, en.name);
            else if ((en[vbbField] || []).indexOf(a) !== -1) addMap(chkMap, a, en.name);
          });
        }
      });
    });
  }

  function collectIdList(pairs, dict, defField, vbbField, allowOrder, defMap, chkMap, skipChkIds) {
    pairs.forEach(function (pair) {
      var en = lookupDict(dict, pair.id);
      var label = pair.label || en.name;
      (en[defField] || []).forEach(function (a) {
        if (allowOrder.indexOf(a) !== -1) addMap(defMap, a, label);
      });
      (en[vbbField] || []).forEach(function (a) {
        if (allowOrder.indexOf(a) !== -1 && !(skipChkIds && skipChkIds[pair.id])) addMap(chkMap, a, label);
      });
    });
  }

  function singleMapEntries(map, excludeSet, order) {
    var out = [];
    order.forEach(function (a) {
      if (excludeSet && excludeSet.indexOf(a) !== -1) return;
      if (map[a] && map[a].length) out.push({ allergen: a, because: map[a].slice(), checkLabel: false });
    });
    return out;
  }

  // A Chef Mode or Swap allergen (definite OR varies_by_brand) ALWAYS shows its own warning,
  // even if the base recipe already says 'check the label' for it. Only skip if already definite in base.
  function buildExtraWarnings(defMap, chkMap, baseDefIds, order) {
    var out = [];
    order.forEach(function (a) {
      var def = defMap[a] || [], chk = chkMap[a] || [];
      if (def.length) {
        if (baseDefIds.indexOf(a) !== -1) return; // already definitely in base dish
        var because = def.slice();
        chk.forEach(function (n) { if (because.indexOf(n) === -1) because.push(n); });
        out.push({ allergen: a, because: because, checkLabel: false });
      } else if (chk.length) {
        if (baseDefIds.indexOf(a) !== -1) return; // only skip if already definitely in base dish
        out.push({ allergen: a, because: chk.slice(), checkLabel: true });
      }
    });
    return out;
  }

  function allKeysFromMaps(maps, order) {
    var out = [];
    order.forEach(function (a) {
      if (maps.some(function (m) { return m[a] && m[a].length; })) out.push(a);
    });
    return out;
  }

  // opts: { swaps, dict }
  // Per R4 filter rule: a dish passes 'No X' only if NOTHING in its ingredients, sides, or Chef Mode tips
  // contains X or varies by brand for X (plus swaps when opts.swaps is true).
  function allergenCheck(recipe, opts) {
    opts = opts || {};
    var dict = getDictionary(opts);
    var ings = recipe.metric_ingredients || [];
    var sides = serveWithEntries(recipe);
    var upgs = upgradesOf(recipe);
    var baseSources = ings.concat(sides);
    var baseDictIds = {};
    baseSources.forEach(function (i) {
      baseDictIds[i.dict_id] = true;
      (i.alt_dict_ids || []).forEach(function (id) { baseDictIds[id] = true; });
    });

    var chefPairs = [];
    upgs.forEach(function (u) {
      (u.dict_ids || []).forEach(function (id) {
        var en = lookupDict(dict, id);
        chefPairs.push({ id: id, label: en.name + ' (' + u.technique_name + ')' });
      });
    });

    var swapPairs = [];
    ings.forEach(function (i) {
      (i.swap_dict_ids || []).forEach(function (id) {
        var en = lookupDict(dict, id);
        swapPairs.push({ id: id, label: en.name });
      });
    });
    // Alcohol-free swaps are on show even when swaps are off, so the filters always scan them.
    var alwaysPairs = [];
    ings.forEach(function (i) {
      (i.alcohol_free_dict_ids || []).forEach(function (id) { alwaysPairs.push({ id: id, label: lookupDict(dict, id).name }); });
    });

    function buildFor(allowOrder, defField, vbbField) {
      var baseDefMap = {}, baseChkMap = {}, baseChoiceMap = {};
      collectChoiceEntries(baseSources, dict, defField, vbbField, allowOrder, baseDefMap, baseChkMap, baseChoiceMap);
      var definite = singleMapEntries(baseDefMap, [], allowOrder);
      var definiteIds = definite.map(function (x) { return x.allergen; });
      var checkLabel = singleMapEntries(baseChkMap, definiteIds, allowOrder).map(function (x) {
        return { allergen: x.allergen, because: x.because, checkLabel: true };
      });
      var ifYouUse = singleMapEntries(baseChoiceMap, definiteIds, allowOrder);
      var baseIds = allKeysFromMaps([baseDefMap, baseChkMap, baseChoiceMap], allowOrder);

      var chefDefMap = {}, chefChkMap = {};
      collectIdList(chefPairs, dict, defField, vbbField, allowOrder, chefDefMap, chefChkMap, baseDictIds);
      var chef = buildExtraWarnings(chefDefMap, chefChkMap, definiteIds, allowOrder);

      var swapDefMap = {}, swapChkMap = {};
      collectIdList(swapPairs, dict, defField, vbbField, allowOrder, swapDefMap, swapChkMap, baseDictIds);
      var swaps = buildExtraWarnings(swapDefMap, swapChkMap, definiteIds, allowOrder);

      // Filter-blocking allergens ALWAYS include every base ingredient, optional alt, side, and Chef Mode tip
      // (definite AND varies_by_brand), plus swaps when opts.swaps is switched on. No exceptions.
      var filterMaps = [baseDefMap, baseChkMap, baseChoiceMap, chefDefMap, chefChkMap];
      if (opts.swaps) filterMaps.push(swapDefMap, swapChkMap);
      else {
        var freeDefMap = {}, freeChkMap = {};
        collectIdList(alwaysPairs, dict, defField, vbbField, allowOrder, freeDefMap, freeChkMap, baseDictIds);
        filterMaps.push(freeDefMap, freeChkMap);
      }
      var filterAll = allKeysFromMaps(filterMaps, allowOrder);

      return { definite: definite, ifYouUse: ifYouUse, checkLabel: checkLabel, baseIds: baseIds, chef: chef, swaps: swaps, filterAll: filterAll };
    }

    var fsanz = buildFor(FSANZ_ALLERGENS, 'allergens', 'varies_by_brand');
    var eu = buildFor(EU_EXTRA_ALLERGENS, 'eu_allergens', 'eu_varies_by_brand');
    var id = function (x) { return x.allergen; };
    return {
      definite: fsanz.definite,
      ifYouUse: fsanz.ifYouUse,
      checkLabel: fsanz.checkLabel,
      listed: fsanz.definite.map(id),
      chef: fsanz.chef,
      swaps: fsanz.swaps,
      all: fsanz.filterAll,
      eu: {
        definite: eu.definite,
        ifYouUse: eu.ifYouUse,
        checkLabel: eu.checkLabel,
        chef: eu.chef,
        swaps: eu.swaps
      }
    };
  }

  function isMeatFree(recipe, opts) {
    opts = opts || {};
    var dict = getDictionary(opts);
    var ids = [];
    (recipe.metric_ingredients || []).forEach(function (i) {
      ids.push(i.dict_id);
      if (Array.isArray(i.alt_dict_ids)) ids = ids.concat(i.alt_dict_ids);
      if (opts.swaps && Array.isArray(i.swap_dict_ids)) ids = ids.concat(i.swap_dict_ids);
      if (Array.isArray(i.alcohol_free_dict_ids)) ids = ids.concat(i.alcohol_free_dict_ids);
    });
    serveWithEntries(recipe).forEach(function (s) {
      ids.push(s.dict_id);
      if (Array.isArray(s.alt_dict_ids)) ids = ids.concat(s.alt_dict_ids);
    });
    upgradesOf(recipe).forEach(function (u) {
      if (Array.isArray(u.dict_ids)) ids = ids.concat(u.dict_ids);
    });
    return !ids.some(function (id) { return lookupDict(dict, id).meat === true; });
  }

  function rennetCheeses(recipe, opts) {
    opts = opts || {};
    var dict = getDictionary(opts);
    var out = [];
    function checkEntry(id) {
      var en = lookupDict(dict, id);
      if (en.animal_rennet === true && out.indexOf(en.name) === -1) out.push(en.name);
    }
    (recipe.metric_ingredients || []).forEach(function (i) {
      checkEntry(i.dict_id);
      (i.alt_dict_ids || []).forEach(checkEntry);
      if (opts.swaps) (i.swap_dict_ids || []).forEach(checkEntry);
    });
    serveWithEntries(recipe).forEach(function (s) {
      checkEntry(s.dict_id);
      (s.alt_dict_ids || []).forEach(checkEntry);
    });
    upgradesOf(recipe).forEach(function (u) {
      (u.dict_ids || []).forEach(checkEntry);
    });
    return out;
  }

  var DIETS = [
    { id: 'meatfree', label: 'Meat-free' },
    { id: 'gluten', label: 'No gluten', avoid: ['wheat', 'gluten'] },
    { id: 'dairy', label: 'No dairy', avoid: ['milk'] },
    { id: 'egg', label: 'No egg', avoid: ['egg'] },
    { id: 'nuts', label: 'No nuts', avoid: ['peanut'].concat(TREE_NUT_ALLERGENS) },
    { id: 'soy', label: 'No soy', avoid: ['soy'] },
    { id: 'sesame', label: 'No sesame', avoid: ['sesame'] },
    { id: 'seafood', label: 'No seafood', avoid: ['fish', 'crustacean', 'mollusc'] }
  ];
  function dietAvoids(diet) { return DIETS.filter(function (d) { return d.id === diet; })[0].avoid || []; }

  function matchesDiet(recipe, diet, opts) {
    if (diet === 'meatfree') return isMeatFree(recipe, opts);
    var all = allergenCheck(recipe, opts).all;
    return dietAvoids(diet).every(function (a) { return all.indexOf(a) === -1; });
  }

  // A dish passes a filter only when base, sides AND Chef Mode tips are all clear.
  // Flag swaps or animal rennet clearly on the card.
  function dietWarnings(recipe, diets, opts) {
    opts = opts || {};
    var out = [], a = allergenCheck(recipe, opts);
    var avoid = diets.reduce(function (l, d) { return l.concat(dietAvoids(d)); }, []);
    var swap = a.swaps.filter(function (x) { return avoid.indexOf(x.allergen) !== -1; })
      .map(function (x) { return ALLERGEN_NAMES[x.allergen] + (x.checkLabel ? ' (check the label)' : ''); });
    if (swap.length) out.push('A swap can add ' + swap.join(', '));
    if (diets.indexOf('meatfree') !== -1 && !opts.swaps && isMeatFree(recipe, opts) && !isMeatFree(recipe, { swaps: true, dict: opts.dict })) {
      out.push('A swap can add meat or seafood');
    }
    if (diets.indexOf('meatfree') !== -1 && isMeatFree(recipe, opts) && rennetCheeses(recipe, opts).length) out.push('Cheese may use animal rennet — check the label');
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
        ['Technique', upgradesOf(r).map(function (s) { return s.technique_name; }), 3],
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

  function hasFixedAmount(text) { return /\bat 1x base\b/i.test(text); }

  /* ---------- Food safety (rule-driven from ingredient dictionary & step triggers) ---------- */

  function safetyTriggers(recipe, opts) {
    var dict = getDictionary(opts);
    var triggers = {};
    function mark(list) { (list || []).forEach(function (tr) { triggers[tr] = true; }); }
    function checkId(id) { mark(lookupDict(dict, id).safety_triggers); }
    (recipe.metric_ingredients || []).forEach(function (i) {
      checkId(i.dict_id);
      (i.alt_dict_ids || []).forEach(checkId);
      (i.swap_dict_ids || []).forEach(checkId);
    });
    serveWithEntries(recipe).forEach(function (s) {
      checkId(s.dict_id);
      (s.alt_dict_ids || []).forEach(checkId);
    });
    upgradesOf(recipe).forEach(function (u) {
      (u.dict_ids || []).forEach(checkId);
    });
    var steps = { always: true };
    ((recipe.internal_temps_c && recipe.internal_temps_c.step_triggers) || []).forEach(function (st) { steps[st] = true; });
    return { ingredients: triggers, steps: steps };
  }

  function deriveSafetyRules(recipe, opts) {
    var catalog = getSafetyCatalog(opts), hit = safetyTriggers(recipe, opts), triggers = hit.ingredients, stepTrigs = hit.steps;

    var rules = [];
    Object.keys(catalog).forEach(function (rid) {
      var def = catalog[rid];
      var hitIng = (def.by_ingredient_trigger || []).some(function (x) { return triggers[x]; });
      var hitStep = (def.by_step_trigger || []).some(function (x) { return stepTrigs[x]; });
      if (hitIng || hitStep) rules.push(rid);
    });
    return rules;
  }

  // The notes of one rule that fit this dish, worked out from its ingredients, sides, swaps and steps.
  function ruleNotes(recipe, ruleId, opts) {
    var def = getSafetyCatalog(opts)[ruleId];
    if (!def) return [];
    var hit = safetyTriggers(recipe, opts);
    var on = function (t) { return !!(hit.ingredients[t] || hit.steps[t]); };
    return (def.notes || []).filter(function (n) { return on(n.trigger) && ![].concat(n.unless || []).some(on); });
  }
  function noteText(notes) {
    return notes.map(function (n) { return n.text.charAt(0).toUpperCase() + n.text.slice(1); }).join(' ');
  }
  // Says when the seaweed note applies, if the dish only has kombu or kelp as a choice or a Chef Mode extra.
  function seaweedScope(recipe, opts) {
    var dict = getDictionary(opts);
    var isSeaweed = function (id) { return (lookupDict(dict, id).safety_triggers || []).indexOf('brown_seaweed') !== -1; };
    var ings = recipe.metric_ingredients || [];
    if (ings.some(function (i) { return isSeaweed(i.dict_id); })) return '';
    var alt = [];
    ings.forEach(function (i) { (i.alt_dict_ids || []).concat(i.swap_dict_ids || []).filter(isSeaweed).forEach(function (id) { alt.push(lookupDict(dict, id).name); }); });
    var chef = upgradesOf(recipe).filter(function (u) { return (u.dict_ids || []).some(isSeaweed); });
    if (alt.length) return 'Only if you use ' + alt.join(' or ').replace(/^./, function (c) { return c.toLowerCase(); }) + '. ';
    return chef.length ? 'Only if you add the kombu from Chef Mode. The standard recipe has none. ' : '';
  }
  function alcoholFree(recipe) {
    return (recipe.metric_ingredients || []).filter(function (i) { return i.alcohol_free_swap; })
      .map(function (i) { return { item: i.item, text: i.alcohol_free_swap }; });
  }

  function safety(recipe, opts) {
    var t = recipe.internal_temps_c;
    var ceiling = /at or below/i.test(t.probe_location);
    var cooled = waits(recipe).map(function (w) { return w.label; }).filter(function (l) { return l === 'Cool' || l === 'Chill'; });
    var chilled = t.rest_min >= 60 && cooled.length > 0;
    var meat = ['poultry', 'ground_meat', 'whole_red_meat', 'pork_whole', 'seafood'].indexOf(recipe.protein_type) !== -1;
    var catalog = getSafetyCatalog(opts);
    var derived = Object.keys(catalog).length ? deriveSafetyRules(recipe, opts) : [];
    var rules = derived.length ? derived : (Array.isArray(t.safety_rules) ? t.safety_rules : []);
    var bigPot = rules.indexOf('R-COOLING') !== -1;
    var listeria = ruleNotes(recipe, 'R-LISTERIA', opts), custard = ruleNotes(recipe, 'R-COLD-CUSTARD', opts);
    var seaweed = noteText(ruleNotes(recipe, 'R-SEAWEED', opts));
    var steps = Array.isArray(t.step_triggers) ? t.step_triggers : [];
    var cold = steps.indexOf('served_cold') !== -1;
    // Left out only where this dish's own note already says to skip it or to eat leftovers within a day.
    var oneDay = steps.indexOf('skip_for_higher_risk') === -1 &&
      !listeria.concat(custard).some(function (n) { return n.skip_dish || n.covers_leftovers; });
    var leftoversNote = (bigPot ? 'Divide big pots into shallow containers so food cools from 60 °C to 21 °C within 2 hours, then to 5 °C or below within 4 hours. ' : '') +
      'Refrigerate leftovers at 5 °C or below within 2 hours' + (t.storage_window ? ' (eat within ' + t.storage_window + '). ' : '. ') +
      (cold ? 'Eat it cold, straight from the fridge.' : 'Reheat rapidly until steaming hot throughout (at least 75 °C) and reheat once only.') +
      (oneDay ? ' If you are pregnant, over 65 or have a weakened immune system, eat leftovers within 1 day.' : '');
    return {
      target: t.target_c,
      min: t.min_safe_c,
      ceiling: ceiling,
      probe: t.probe_location,
      rest: t.rest_min,
      restLabel: chilled ? cooled.join(' and ').replace('and Chill', 'and chill') : 'Rest',
      meat: meat,
      egg: rules.indexOf('R-EGG') !== -1,
      honey: rules.indexOf('R-HONEY') !== -1,
      rice: rules.indexOf('R-RICE') !== -1,
      cookedHold: rules.indexOf('R-COOKED-HOLD') !== -1,
      driedBeans: rules.indexOf('R-DRIED-BEANS') !== -1,
      garlicOil: rules.indexOf('R-GARLIC-OIL') !== -1,
      listeria: noteText(listeria),
      custard: noteText(custard),
      alcohol: noteText(ruleNotes(recipe, 'R-ALCOHOL', opts)),
      alcoholFree: alcoholFree(recipe),
      alcoholFromVanilla: (t.step_triggers || []).indexOf('vanilla_alcohol') !== -1,
      seaweed: seaweed && seaweedScope(recipe, opts) + seaweed,
      note: t.safety_note,
      preCook: t.pre_cook_safety || '',
      storageWindow: t.storage_window || '2–3 days at 5°C or below',
      rules: rules,
      leftoversNote: leftoversNote
    };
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

  function tidyName(item) {
    if (/kimchi$/i.test(item)) return item + ', with its brine';
    return item.replace(/\s*\((?:for |cold|minced|slivered|separated|grated|thinly|unshaken|chilled|starch|sweet rice)[^)]*\)/i, '');
  }
  function mergeKey(item, unit) {
    var k = normalise(item).replace(/\([^)]*\)/g, ' ').replace(/\b(fresh|toasted white|toasted)\b/g, function (m) { return m === 'fresh' ? '' : 'toasted'; })
      .replace(/[^a-z0-9]+/g, ' ').trim().replace(/([^s])s$/, '$1');
    return k + '|' + unit;
  }

  function shoppingList(recipes, picks) {
    var byKey = {}, order = [], serve = [];
    recipes.forEach(function (r) {
      if (!Object.prototype.hasOwnProperty.call(picks, r.id)) return;
      var mult = picks[r.id] / r.servings;
      scaleRecipe(r, mult).ingredients.forEach(function (i) {
        if (/^(ice-cold |warm )?water\b|^kimchi brine/i.test(i.item)) return;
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
    FACTORS: FACTORS, MAX_FACTOR: MAX_FACTOR, AU_TSP_ML: AU_TSP_ML, AU_TBSP_ML: AU_TBSP_ML, AU_CUP_ML: AU_CUP_ML,
    TIMES: TIMES, DIETS: DIETS, DIFFICULTY: DIFFICULTY, CATEGORY: CATEGORY, SLOT: SLOT,
    TREE_NUT_ALLERGENS: TREE_NUT_ALLERGENS, ALLERGEN_NAMES: ALLERGEN_NAMES, FSANZ_ALLERGENS: FSANZ_ALLERGENS,
    EU_EXTRA_ALLERGENS: EU_EXTRA_ALLERGENS, ALLERGEN_DISCLAIMER: ALLERGEN_DISCLAIMER, WAITS: WAITS,
    setDictionary: setDictionary, deriveSafetyRules: deriveSafetyRules,
    pyRound: pyRound, scaleRecipe: scaleRecipe, volumeEquiv: volumeEquiv, formatAmount: formatAmount,
    formatServes: formatServes, formatMinutes: formatMinutes, formatClock: formatClock, totalMinutes: totalMinutes,
    waits: waits, timeSummary: timeSummary, serveWithEntries: serveWithEntries, serveWith: serveWith,
    upgradesOf: upgradesOf, allergenCheck: allergenCheck, isMeatFree: isMeatFree, matchesDiet: matchesDiet,
    dietWarnings: dietWarnings, rennetCheeses: rennetCheeses, buildIndex: buildIndex, search: search,
    applyFilters: applyFilters, scalingTips: scalingTips, hasFixedAmount: hasFixedAmount, safety: safety,
    aisleFor: aisleFor, aisleIsConfident: aisleIsConfident, shoppingList: shoppingList, shoppingText: shoppingText
  };
});
