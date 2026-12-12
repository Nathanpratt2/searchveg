import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.dirname(__dirname);

const taxonomy = JSON.parse(fs.readFileSync(path.join(ROOT, 'taxonomy.json'), 'utf-8'));
const data = JSON.parse(fs.readFileSync(path.join(ROOT, 'data.json'), 'utf-8'));
const indexHtml = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf-8');
const swJs = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf-8');
const appJs = fs.readFileSync(path.join(ROOT, 'app.js'), 'utf-8');

// 1. Structural assertions: modularization, unified CSS v3.6, SW cache v10, seasonal themes, and UI polish hooks
assert.ok(indexHtml.includes('<script src="/app.js?v=2.6"></script>'), 'index.html must load /app.js?v=2.6');
assert.ok(indexHtml.includes('/style.css?v=3.6'), 'index.html must load /style.css?v=3.6');
assert.ok(indexHtml.includes('Fraunces') && indexHtml.includes('Plus+Jakarta+Sans'), 'index.html must load Fraunces + Plus Jakarta Sans font pairing');
assert.ok(indexHtml.includes('class="footer-grid"'), 'index.html must render 4-column structured footer');
assert.ok(indexHtml.includes('class="tools-bar"'), 'index.html must split secondary kitchen tools into .tools-bar');
assert.ok(indexHtml.includes('id="resultsBar"'), 'index.html must include #resultsBar');
assert.ok(indexHtml.includes('id="snacksBtn"'), 'index.html must include Snacks & Sides button');
assert.ok(indexHtml.includes('id="fridgeBtn"'), 'index.html must include Fridge button');
assert.ok(indexHtml.includes('id="seasonalBtn"'), 'index.html must include In Season button');
assert.ok(indexHtml.includes('id="seasonalPanel"'), 'index.html must include In Season panel');
assert.ok(indexHtml.includes('id="seasonalEventBtn"'), 'index.html must include auto-scheduled seasonal event filter button');
assert.ok(indexHtml.includes('id="seasonalFxBtn"'), 'index.html must include seasonal ambient effect toggle button');
assert.ok(indexHtml.includes('id="seasonalAmbientLayer"'), 'index.html must include header-bounded seasonal ambient layer');
assert.ok(indexHtml.includes('id="planBtn"'), 'index.html must include Meal Plan button');
assert.ok(indexHtml.includes('id="similarSheetOverlay"'), 'index.html must include Similar Recipes quick-sheet');
assert.ok(indexHtml.includes('id="searchSuggestions"'), 'index.html must include autocomplete container');
assert.ok(indexHtml.includes('id="spotlightSection"'), 'index.html must include spotlight section');
assert.ok(indexHtml.includes('id="themeToggleBtn"'), 'index.html must include visible theme toggle button');
assert.ok(indexHtml.length < 44000, `index.html should stay slim (<44KB), got ${indexHtml.length}`);
assert.ok(swJs.includes("'/app.js?v=2.6'"), 'sw.js must precache /app.js?v=2.6');
assert.ok(swJs.includes("'/style.css?v=3.6'"), 'sw.js must precache /style.css?v=3.6');
assert.ok(swJs.includes("'/vegan/in-season/'"), 'sw.js must precache /vegan/in-season/');
assert.ok(swJs.includes("'/vegan/ingredients/'"), 'sw.js must precache /vegan/ingredients/');
assert.ok(swJs.includes("'/spotlight.json'"), 'sw.js must precache /spotlight.json');
assert.ok(swJs.includes("'/digest/'"), 'sw.js must precache /digest/');
assert.ok(swJs.includes("'/taxonomy.json'"), 'sw.js must precache /taxonomy.json');
assert.ok(swJs.includes("'/blog/'"), 'sw.js must precache /blog/');
assert.ok(!appJs.includes('search_appear'), 'app.js must not fire search_appear noise POSTs');
assert.ok(appJs.includes('card-footer'), 'app.js must render decluttered semantic card-footer');
assert.ok(appJs.includes('sv_tracked_events'), 'app.js must store tracked events in capped sv_tracked_events');
assert.ok(appJs.includes('sv_meal_plan'), 'app.js must include local weekly meal planner persistence');
assert.ok(appJs.includes('sv_grocery_checked'), 'app.js must include weekly grocery list persistence');
assert.ok(appJs.includes('optimizeCardImageUrl'), 'app.js must include responsive card image URL optimizer');
assert.ok(appJs.includes('findSimilarRecipes'), 'app.js must include cross-creator similar recipe matcher');
assert.ok(appJs.includes('DEFAULT_SEASONAL_CALENDAR'), 'app.js must include 12-month seasonal produce calendar');
assert.ok(appJs.includes('SEASONAL_THEMES'), 'app.js must include auto-scheduled seasonal themes config');
assert.ok(appJs.includes('toggleSeasonalPanel'), 'app.js must include interactive In Season filter');
assert.ok(appJs.includes('closeOtherDrawers'), 'app.js must coordinate drawers so only one panel opens at once');
assert.ok(appJs.includes('sv_saved_collections'), 'app.js must include saved collections persistence');

// Verify Cloudflare junk was purged from Watch Learn Eat profile page
const wlePath = path.join(ROOT, 'creators', 'watch-learn-eat', 'index.html');
if (fs.existsSync(wlePath)) {
  const wleHtml = fs.readFileSync(wlePath, 'utf-8');
  assert.ok(!wleHtml.toLowerCase().includes('cloudflare.com'), 'Watch Learn Eat profile must not contain Cloudflare error link');
}

// 2. Verify Python bitmask & JS fallback evaluator match 100% on 500 recipes (including MASK_SNACK)
const MASK_MEAL = 1;
const MASK_SWEET = 2;
const MASK_PROTEIN = 4;
const MASK_HAS_NUT = 8;
const MASK_HAS_SOY = 16;
const MASK_FRESH = 32;
const MASK_COMFORT = 64;
const MASK_IMPRESS = 128;
const MASK_COZY = 256;
const MASK_SNACK = 512;
const SNACK_ALWAYS_KWS = [
  'dip', 'hummus', 'salsa', 'guacamole', 'dressing', 'smoothie', 'latte',
  'cocktail', 'mocktail', 'crackers', 'popcorn', 'granola',
  'energy ball', 'energy bite', 'bliss ball',
];
const FREE_NEGATION_RE = /\b(?:nut|peanut|almond|cashew|walnut|pecan|hazelnut|pistachio|macadamia|soy|soya|tofu|gluten|dairy|oil|sugar)[-\s]?free\b/gi;

function jsComputeMasks(r, tax) {
  const title = (r.title || '').toLowerCase();
  const blog = (r.blog_name || '').toLowerCase();
  const ingText = Array.isArray(r.ing) ? r.ing.join(' ').toLowerCase() : '';
  let m = 0;

  const hasMeal = tax.MEAL_KEYWORDS.some((k) => title.includes(k));
  const hasSweet = tax.SWEET_KEYWORDS.some((k) => title.includes(k));
  const isFalseSweet = tax.FALSE_SWEETS_IN_MEALS.some((k) => title.includes(k));
  const isExplicitDessert =
    tax.EXPLICIT_DESSERT_KEYWORDS.some((k) => title.includes(k)) &&
    !tax.EXPLICIT_DESSERT_EXCEPTIONS.some((k) => title.includes(k));
  const isSide =
    title.includes('sauce') || title.includes('dressing') || title.includes('side') || title.includes('treats');
  if (hasMeal && (!hasSweet || isFalseSweet) && !isExplicitDessert && !isSide) m |= MASK_MEAL;

  const isFalseMeal = tax.FALSE_MEALS_IN_SWEETS.some((k) => title.includes(k));
  const isStrictSavory = tax.STRICT_SAVORY.some((k) => title.includes(k));
  if (hasSweet && (!hasMeal || isFalseMeal) && !isStrictSavory) m |= MASK_SWEET;

  const snackKws = tax.SNACK_SIDE_DRINK_KEYWORDS || [];
  const hasSnackKw = snackKws.some((k) => title.includes(k));
  if (
    (hasSnackKw && !(m & MASK_MEAL) && !(m & MASK_SWEET)) ||
    (isSide && !(m & MASK_SWEET)) ||
    SNACK_ALWAYS_KWS.some((k) => title.includes(k))
  ) {
    m |= MASK_SNACK;
  }

  const proteinHay = `${title} ${ingText}`;
  if (tax.PROTEIN_KEYWORDS.some((k) => proteinHay.includes(k))) m |= MASK_PROTEIN;

  const cleanTitle = title.replace(FREE_NEGATION_RE, ' ');
  const allergenHay = `${cleanTitle} ${ingText}`;
  if (tax.NUT_KEYWORDS.some((k) => allergenHay.includes(k))) m |= MASK_HAS_NUT;
  if (tax.SOY_KEYWORDS.some((k) => allergenHay.includes(k))) m |= MASK_HAS_SOY;

  if (
    tax.MOOD_KEYWORDS.Fresh.some((k) => title.includes(k) || blog.includes(k)) &&
    !title.includes('pasta salad') &&
    !title.includes('macaroni')
  ) {
    m |= MASK_FRESH;
  }
  if (tax.MOOD_KEYWORDS.Comfort.some((k) => title.includes(k) || blog.includes(k))) m |= MASK_COMFORT;
  if (tax.MOOD_KEYWORDS.Impress.some((k) => title.includes(k) || blog.includes(k))) m |= MASK_IMPRESS;
  if (tax.MOOD_KEYWORDS.Cozy.some((k) => title.includes(k) || blog.includes(k))) m |= MASK_COZY;

  let cz = 0;
  for (const [cname, bit] of Object.entries(tax.CUISINE_BITS)) {
    const kws = tax.CUISINE_KEYWORDS[cname] || [];
    if (kws.some((k) => title.includes(k))) cz |= bit;
  }
  return { m, cz };
}

for (const r of data.slice(0, 500)) {
  const jsRes = jsComputeMasks(r, taxonomy);
  assert.equal(jsRes.m, r.m, `m bitmask mismatch on "${r.title}"`);
  assert.equal(jsRes.cz, r.cz || 0, `cz bitmask mismatch on "${r.title}"`);
}
console.log('✓ Bitmask parity verified across 500 recipes (Python == JS, including MASK_SNACK)');

// 3. Verify live Express server endpoints, unified nav/CSS, Combo FAQ hubs, Digest, Spotlight, and Fridge API
const BASE = process.env.SEARCHVEG_BASE_URL || 'http://127.0.0.1:3000';

const pagesToCheck = [
  '/',
  '/creators/',
  '/blog/',
  '/about/',
  '/privacy/',
  '/digest/',
  '/vegan/in-season/',
  '/vegan/ingredients/',
  '/vegan/ingredients/jackfruit/',
  '/vegan/snacks-sides/',
  '/vegan/high-protein-dinners/',
];
for (const route of pagesToCheck) {
  const res = await fetch(`${BASE}${route}`);
  assert.equal(res.status, 200, `Expected 200 for ${route}`);
  const html = await res.text();
  const expectedCss = route === '/' ? '/style.css?v=3.6' : '/style.css?v=3.1';
  assert.ok(html.includes(expectedCss), `${route} must load ${expectedCss}`);
  assert.ok(html.includes('/blog/'), `${route} must include /blog/ in navigation`);
  assert.ok(html.includes('id="themeToggleBtn"'), `${route} must include visible dark-mode toggle`);
  if (route === '/vegan/high-protein-dinners/' || route === '/vegan/ingredients/jackfruit/' || route === '/vegan/in-season/') {
    assert.ok(html.includes('FAQPage'), `${route} must include FAQPage JSON-LD schema`);
    assert.ok(html.includes('seo-faq-item'), `${route} must render visible FAQ accordion items`);
  }
  if (route === '/vegan/ingredients/jackfruit/') {
    assert.ok(html.includes('Popular Fridge Pairings'), 'Ingredient hub must render Fridge pairings');
  }
  if (route === '/vegan/in-season/') {
    assert.ok(html.includes('12-Month Seasonal Vegan Produce Guide'), 'Seasonal hub must render 12-month guide');
  }
}
console.log(`✓ Unified nav, CSS v3.6/v3.1, FAQPage hubs, Ingredients Directory & In-Season verified across ${pagesToCheck.length} routes`);

const spotRes = await fetch(`${BASE}/spotlight.json`);
assert.equal(spotRes.status, 200);
const spotData = await spotRes.json();
assert.ok(spotData.creator && spotData.creator.slug && spotData.creator.summary, 'spotlight.json must include creator spotlight');
assert.ok(Array.isArray(spotData.top_trending) && spotData.top_trending.length >= 3, 'spotlight.json must include top_trending list');

const ogMealRes = await fetch(`${BASE}/?type=meal`);
assert.equal(ogMealRes.status, 200);
assert.ok((await ogMealRes.text()).includes('<title>Vegan Dinner &amp; Meal Ideas | SearchVeg</title>'));

const ogFridgeRes = await fetch(`${BASE}/?fridge=tofu,broccoli`);
assert.equal(ogFridgeRes.status, 200);
assert.ok((await ogFridgeRes.text()).includes('tofu, broccoli'));

const appRes = await fetch(`${BASE}/app.js`);
assert.equal(appRes.status, 200);
const taxRes = await fetch(`${BASE}/taxonomy.json`);
assert.equal(taxRes.status, 200);

const dataRes = await fetch(`${BASE}/data-initial.json`, {
  headers: { 'Accept-Encoding': 'gzip' },
});
assert.equal(dataRes.status, 200);
const initJson = await dataRes.json();
assert.ok(Array.isArray(initJson) && initJson.length >= 200);
assert.equal(typeof initJson[0].m, 'number');

const searchRes = await fetch(`${BASE}/api/search?q=pasta%20-mushroom&type=meal&diet=Nut%20Free&limit=20`);
assert.equal(searchRes.status, 200);
const searchData = await searchRes.json();
assert.ok(searchData.total > 0 && searchData.recipes.length > 0);
for (const r of searchData.recipes) {
  const hay = `${r.title} ${r.blog_name} ${(r.special_tags || []).join(' ')} ${(r.ing || []).join(' ')}`.toLowerCase();
  assert.ok(hay.includes('pasta'), `Expected pasta in "${r.title}"`);
  assert.ok(!hay.includes('mushroom'), `Expected -mushroom exclusion on "${r.title}"`);
  assert.ok((r.m & MASK_MEAL) !== 0, `Expected meal mask on "${r.title}"`);
  assert.equal(r.m & MASK_HAS_NUT, 0, `Expected nut-free on "${r.title}"`);
}

// Fridge multi-ingredient ranking check
const fridgeApiRes = await fetch(`${BASE}/api/search?fridge=tofu,broccoli,garlic&limit=15`);
assert.equal(fridgeApiRes.status, 200);
const fridgeApiData = await fridgeApiRes.json();
assert.ok(fridgeApiData.total > 50 && fridgeApiData.recipes.length === 15);
assert.ok(
  Array.isArray(fridgeApiData.recipes[0].fridge_matches) && fridgeApiData.recipes[0].fridge_matches.length >= 2,
  `Top fridge match should match >=2 pantry items, got ${JSON.stringify(fridgeApiData.recipes[0].fridge_matches)}`
);
for (let i = 1; i < fridgeApiData.recipes.length; i++) {
  assert.ok(
    fridgeApiData.recipes[i - 1].fridge_matches.length >= fridgeApiData.recipes[i].fridge_matches.length,
    'Fridge API results must be sorted by fridge_matches count descending'
  );
}

const snackApiRes = await fetch(`${BASE}/api/search?type=snack&limit=15`);
assert.equal(snackApiRes.status, 200);
const snackApiData = await snackApiRes.json();
assert.ok(snackApiData.total > 1000 && snackApiData.recipes.length === 15);
for (const r of snackApiData.recipes) {
  assert.ok((r.m & MASK_SNACK) !== 0, `Expected snack mask on "${r.title}"`);
}

// Relevance check: searching "garlic dip" should rank an exact title match #1
const relRes = await fetch(`${BASE}/api/search?q=garlic%20dip&limit=5`);
assert.equal(relRes.status, 200);
const relData = await relRes.json();
assert.ok(relData.recipes.length > 0);
assert.ok(
  relData.recipes[0].title.toLowerCase().includes('garlic') && relData.recipes[0].title.toLowerCase().includes('dip'),
  `Expected top relevance match for "garlic dip" to include both words in title, got "${relData.recipes[0].title}"`
);

// Similar recipes cross-creator API check
const sampleWithIng = data.find((r) => Array.isArray(r.ing) && r.ing.length >= 3) || data[0];
const simRes = await fetch(`${BASE}/api/similar?link=${encodeURIComponent(sampleWithIng.link)}&limit=6`);
assert.equal(simRes.status, 200);
const simData = await simRes.json();
assert.ok(Array.isArray(simData.recipes) && simData.recipes.length > 0, 'Similar API must return matching recipes');
for (let i = 0; i < simData.recipes.length; i++) {
  const item = simData.recipes[i];
  assert.notEqual(item.link, sampleWithIng.link, 'Similar results must exclude source recipe');
  assert.ok(typeof item.similar_reason === 'string' && item.similar_reason.length > 0, 'Similar result must include similar_reason');
  if (i > 0) {
    assert.ok(
      simData.recipes[i - 1].similar_score >= item.similar_score,
      'Similar API results must be sorted by similar_score descending'
    );
  }
}

// Seasonal API & OG check
const ogSeasonRes = await fetch(`${BASE}/?season=12&produce=cranberry`);
assert.equal(ogSeasonRes.status, 200);
assert.ok((await ogSeasonRes.text()).includes('In Season December: Vegan Cranberry Recipes'));

const seasonalApiRes = await fetch(`${BASE}/api/seasonal?month=12&limit=6`);
assert.equal(seasonalApiRes.status, 200);
const seasonalApiData = await seasonalApiRes.json();
assert.equal(seasonalApiData.month, 'December');
assert.ok(seasonalApiData.total > 500 && seasonalApiData.recipes.length === 6);

const seasonalSearchRes = await fetch(`${BASE}/api/search?season=7&produce=tomato&limit=8`);
assert.equal(seasonalSearchRes.status, 200);
const seasonalSearchData = await seasonalSearchRes.json();
assert.ok(seasonalSearchData.total > 200 && seasonalSearchData.recipes.length === 8);

// Auto-scheduled seasonal themes OG & search API checks (Holiday, Thanksgiving, Veganuary)
const ogHolidayRes = await fetch(`${BASE}/?type=holiday`);
assert.equal(ogHolidayRes.status, 200);
assert.ok((await ogHolidayRes.text()).includes('Vegan Holiday Recipes'));

const holidayApiRes = await fetch(`${BASE}/api/search?type=holiday&limit=6`);
assert.equal(holidayApiRes.status, 200);
const holidayApiData = await holidayApiRes.json();
assert.ok(holidayApiData.total > 200 && holidayApiData.recipes.length === 6, `Expected >200 holiday recipes, got ${holidayApiData.total}`);

const thanksApiRes = await fetch(`${BASE}/api/search?type=thanksgiving&limit=6`);
assert.equal(thanksApiRes.status, 200);
const thanksApiData = await thanksApiRes.json();
assert.ok(thanksApiData.total > 200 && thanksApiData.recipes.length === 6, `Expected >200 thanksgiving recipes, got ${thanksApiData.total}`);

const veganuaryApiRes = await fetch(`${BASE}/api/search?type=veganuary&limit=6`);
assert.equal(veganuaryApiRes.status, 200);
const veganuaryApiData = await veganuaryApiRes.json();
assert.ok(veganuaryApiData.total > 500 && veganuaryApiData.recipes.length === 6, `Expected >500 veganuary recipes, got ${veganuaryApiData.total}`);

console.log(
  `✓ Live Express endpoints, Fridge API (${fridgeApiData.total}), Snacks API (${snackApiData.total}), Similar API (${simData.recipes.length}), Seasonal API (${seasonalApiData.total}), Event Themes (Holiday ${holidayApiData.total}, Thanksgiving ${thanksApiData.total}, Veganuary ${veganuaryApiData.total}), & search relevance verified`
);
