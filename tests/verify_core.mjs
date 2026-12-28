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
assert.ok(indexHtml.includes('<script src="/capacitor-bridge.js?v=1.0"></script>') && indexHtml.includes('<script src="/app.js?v=4.0"></script>'), 'index.html must load /capacitor-bridge.js?v=1.0 and /app.js?v=4.0');
assert.ok(indexHtml.includes('/style.css?v=4.2'), 'index.html must load /style.css?v=4.2');
assert.ok(indexHtml.includes('viewport-fit=cover'), 'index.html must include viewport-fit=cover for Android safe areas');
assert.ok(indexHtml.includes('Fraunces') && indexHtml.includes('Plus+Jakarta+Sans'), 'index.html must load Fraunces + Plus Jakarta Sans font pairing');
assert.ok(indexHtml.includes('class="footer-grid"'), 'index.html must render 4-column structured footer');
assert.ok(indexHtml.includes('class="tools-bar"'), 'index.html must split secondary kitchen tools into .tools-bar');
assert.ok(!indexHtml.includes('id="luckyBtn"') && indexHtml.indexOf('id="savedBtn"') < indexHtml.indexOf('id="shuffleIconBtn"') && indexHtml.includes('🔀 Shuffle'), 'index.html must omit luckyBtn and place spelled-out Shuffle after Saved in .tools-bar');
assert.ok(indexHtml.includes('id="resultsBar"'), 'index.html must include #resultsBar');
assert.ok(indexHtml.includes('id="snacksBtn"') && indexHtml.includes('id="travelBtn"'), 'index.html must include Snacks & Sides and Travel buttons');
assert.ok(indexHtml.includes('id="fridgeBtn"') && indexHtml.includes('id="fridgeAddBtn"') && indexHtml.includes('id="fridgeSelectedRow"') && indexHtml.includes("Enter a few ingredients you already have. We'll rank recipes by best pantry match."), 'index.html must include Fridge button, + Add button, selected chips row, and updated subtitle');
assert.ok(indexHtml.includes('id="seasonalBtn"'), 'index.html must include In Season button');
assert.ok(indexHtml.includes('id="seasonalPanel"'), 'index.html must include In Season panel');
assert.ok(indexHtml.includes('id="seasonalEventBtn"'), 'index.html must include auto-scheduled seasonal event filter button');
assert.ok(!indexHtml.includes('id="newSinceBtn"'), 'index.html must not include redundant New filter button');
assert.ok(!indexHtml.includes('id="seasonalFxBtn"'), 'index.html must not include seasonal ambient effect off toggle button');
assert.ok(indexHtml.includes('id="seasonalAmbientLayer"'), 'index.html must include header-bounded seasonal ambient layer');
assert.ok(!indexHtml.includes('id="planBtn"') && !indexHtml.includes('id="mealPlanPanel"'), 'index.html must remove inline Meal Plan button and panel now that /meal-plan/ has its own page');
assert.ok(indexHtml.includes('<a href="/match/">Match</a>') && indexHtml.includes('<a href="/meal-plan/">Meal Plan</a>'), 'index.html PC nav must include Match and Meal Plan links');
assert.ok(indexHtml.indexOf('href="/watch/"') < indexHtml.indexOf('href="/match/"') && indexHtml.indexOf('href="/match/"') < indexHtml.indexOf('href="/meal-plan/"'), 'PC nav order must place Match right after Watch, followed by Meal Plan');
assert.ok(indexHtml.includes('id="similarSheetOverlay"'), 'index.html must include Similar Recipes quick-sheet');
assert.ok(indexHtml.includes('id="searchSuggestions"'), 'index.html must include autocomplete container');
assert.ok(indexHtml.includes('id="spotlightSection"'), 'index.html must include spotlight section');
assert.ok(indexHtml.includes('id="themeToggleBtn"'), 'index.html must include visible theme toggle button');
assert.ok(
  indexHtml.includes('id="creatorSpotlightCue"') &&
    indexHtml.includes('Creator of the Week') &&
    indexHtml.includes('href="/creators/') &&
    appJs.includes('creatorSpotlightCue') &&
    !indexHtml.includes('class="mobile-watch-link"'),
  'index.html must replace the header Watch cue with the Creator of the Week link synced by app.js'
);
const styleCssSrc = fs.readFileSync(path.join(ROOT, 'style.css'), 'utf-8');
assert.ok(styleCssSrc.includes('header.site-header > .search-row'), 'style.css must elevate .search-row stacking context above filter chips');
assert.ok(styleCssSrc.includes('.watch-subtle-cue:visited') && !styleCssSrc.includes('.mobile-watch-link'), 'style.css must style visited Watch cue and omit dead mobile-watch-link rules');
assert.ok(styleCssSrc.includes('grid-template-columns: repeat(5, minmax(0, 1fr))'), 'style.css mobile bottom nav must use 5 columns');
assert.ok(styleCssSrc.includes('--accent-color: #3A6630;') && indexHtml.includes('content="#3A6630"'), 'Primary site green must match logo green #3A6630');
assert.ok(!styleCssSrc.includes('jiggle') && !appJs.includes('jiggle'), 'Shuffle button wiggle/jiggle animation must be removed');
assert.ok(indexHtml.length < 44000, `index.html should stay slim (<44KB), got ${indexHtml.length}`);
assert.ok(swJs.includes("'/app.js?v=4.0'"), 'sw.js must precache /app.js?v=4.0');
assert.ok(swJs.includes("'/style.css?v=4.2'"), 'sw.js must precache /style.css?v=4.2');
assert.ok(swJs.includes("'/capacitor-bridge.js?v=1.0'"), 'sw.js must precache /capacitor-bridge.js?v=1.0');
assert.ok(swJs.includes("'/vegan/in-season/'"), 'sw.js must precache /vegan/in-season/');
assert.ok(swJs.includes("'/vegan/ingredients/'"), 'sw.js must precache /vegan/ingredients/');
assert.ok(swJs.includes("'/spotlight.json'"), 'sw.js must precache /spotlight.json');
assert.ok(swJs.includes("'/digest/'"), 'sw.js must precache /digest/');
assert.ok(swJs.includes("'/taxonomy.json'"), 'sw.js must precache /taxonomy.json');
assert.ok(swJs.includes("'/watch/'"), 'sw.js must precache /watch/');
assert.ok(swJs.includes("'/meal-plan/'") && swJs.includes("'/match/'"), 'sw.js must precache /meal-plan/ and /match/');
assert.ok(swJs.includes("'/blog/'"), 'sw.js must precache /blog/');
assert.ok(!appJs.includes('search_appear'), 'app.js must not fire search_appear noise POSTs');
assert.ok(appJs.includes('card-footer'), 'app.js must render decluttered semantic card-footer');
assert.ok(appJs.includes('sv_tracked_events'), 'app.js must store tracked events in capped sv_tracked_events');
assert.ok(appJs.includes('sv_meal_plan'), 'app.js must keep local weekly meal planner persistence for card calendar & Saved adds');
assert.ok(appJs.includes('card-footer-btn plan-btn') && appJs.includes('openCardPlanPopover'), 'app.js must render calendar meal-plan button & day picker popover on recipe cards');
assert.ok(styleCssSrc.includes('.card-footer-btn.plan-btn') && styleCssSrc.includes('.sv-plan-popover'), 'style.css must style card calendar button and day picker popover');
const mealPlanJsSrc = fs.readFileSync(path.join(ROOT, 'meal-plan', 'meal-plan.js'), 'utf-8');
const matchJsSrc = fs.readFileSync(path.join(ROOT, 'match', 'match.js'), 'utf-8');
const mobileNavJsSrc = fs.readFileSync(path.join(ROOT, 'mobile-nav.js'), 'utf-8');
assert.ok(mealPlanJsSrc.includes('sv_meal_plan') && mealPlanJsSrc.includes('sv_grocery_checked'), 'meal-plan.js must include local weekly meal planner and grocery list persistence');
const matchCssSrc = fs.readFileSync(path.join(ROOT, 'match', 'match.css'), 'utf-8');
assert.ok(!matchCssSrc.includes('--accent-green') && matchCssSrc.includes('--accent-color') && matchCssSrc.includes('.dm-slider-fill') && matchCssSrc.includes('.dm-collapse-panel[hidden]') && matchCssSrc.includes('.dm-pool-status[hidden]'), 'match.css must use defined --accent-color tokens, style .dm-slider-fill, and hide collapsed panels & pool status');
assert.ok(
  matchJsSrc.includes('sv_meal_plan') &&
    matchJsSrc.includes('sv_match_my_decks') &&
    matchJsSrc.includes('sv_match_rooms') &&
    matchJsSrc.includes('encodeGameToken') &&
    matchJsSrc.includes('parseMaskBigInt') &&
    matchJsSrc.includes('renderResultsScreen') &&
    matchJsSrc.includes('mergeLinkIntoCurrentGame') &&
    matchJsSrc.includes('dmInviteNextBtn') &&
    matchJsSrc.includes('normalizeWatchVideo') &&
    matchJsSrc.includes('includeVideos') &&
    matchJsSrc.includes('mountActiveCardVideo') &&
    matchJsSrc.includes('teardownActiveCardVideo') &&
    matchJsSrc.includes('blurActiveTextInput') &&
    matchJsSrc.includes('syncSetupDisclosureSummaries') &&
    matchJsSrc.includes('createLiveMatchRoom') &&
    matchJsSrc.includes('submitVotesToLiveRoom') &&
    matchJsSrc.includes('enableHostPushNotifications') &&
    matchJsSrc.includes('startHostRoomPolling') &&
    !matchJsSrc.includes('swiped through ${total} vegan recipes') &&
    matchJsSrc.includes('dmPassModal') &&
    matchJsSrc.includes('see what you match on') &&
    !matchJsSrc.includes('see what we match on') &&
    !matchJsSrc.includes('playTone') &&
    !matchJsSrc.includes('dm-share-preview') &&
    !/partner/i.test(matchJsSrc) &&
    !/tonight/i.test(matchJsSrc),
  'match.js must include BigInt 50-card tokens, live rooms, push notifications, host polling, local deck tracking, results rendering, link merging, blurActiveTextInput, syncSetupDisclosureSummaries, pass-the-phone, meal plan sync, no redundant invite lead sentence, "you match on" share text, family wording, no sound effects, no "tonight", and no share preview box'
);
assert.ok(
  mobileNavJsSrc.includes('data-sv-tab="plan"') &&
    mobileNavJsSrc.indexOf('data-sv-tab="saved"') < mobileNavJsSrc.indexOf('data-sv-tab="plan"') &&
    mobileNavJsSrc.indexOf('data-sv-tab="plan"') < mobileNavJsSrc.indexOf('data-sv-tab="more"') &&
    mobileNavJsSrc.includes("href: '/match/'") &&
    mobileNavJsSrc.includes('checkMatchRoomUpdates') &&
    mobileNavJsSrc.includes('svMatchReadyBanner') &&
    mobileNavJsSrc.includes('/api/match/rooms/status'),
  'mobile-nav.js must place Plan tab between Saved and More, include Meal Match in More sheet, and poll match rooms for cross-site prompt banner'
);
assert.ok(styleCssSrc.includes('.sv-match-ready-banner'), 'style.css must style cross-site .sv-match-ready-banner');
assert.ok(swJs.includes("addEventListener('push'") && swJs.includes("addEventListener('notificationclick'"), 'sw.js must handle Web Push and notificationclick events');
assert.ok(appJs.includes('optimizeCardImageUrl'), 'app.js must include responsive card image URL optimizer');
assert.ok(appJs.includes('findSimilarRecipes'), 'app.js must include cross-creator similar recipe matcher');
assert.ok(appJs.includes('DEFAULT_SEASONAL_CALENDAR'), 'app.js must include 12-month seasonal produce calendar');
assert.ok(appJs.includes('SEASONAL_THEMES'), 'app.js must include auto-scheduled seasonal themes config');
assert.ok(appJs.includes('toggleSeasonalPanel'), 'app.js must include interactive In Season filter');
assert.ok(appJs.includes('closeOtherDrawers'), 'app.js must coordinate drawers so only one panel opens at once');
assert.ok(swJs.includes("url.pathname.startsWith('/api/')"), 'sw.js must bypass caching for /api/ routes');
assert.ok(swJs.includes("if (req.mode === 'navigate') return url.pathname.startsWith('/watch') ? caches.match('/watch/') : caches.match('/')"), 'sw.js must restrict HTML fallback to navigation requests');
assert.ok(appJs.includes('findButtonByDataAttr') && appJs.includes('blurActiveElement'), 'app.js must use safe dataset lookup and guarded blur helper');
assert.ok(appJs.includes('loadRecipeVideoMap') && appJs.includes('createWatchCardButton') && appJs.includes('card-footer-btn watch-btn'), 'app.js must render conditional Watch button on matched recipe cards');
assert.ok(appJs.includes('/watch/?v=') && appJs.includes('/watch/?cat=meal'), 'app.js Watch cards and strip links must use direct /watch/?v= and /watch/?cat= URLs for static hosting compatibility');
assert.ok(styleCssSrc.includes('.card-footer-btn.watch-btn'), 'style.css must style .card-footer-btn.watch-btn');
assert.ok(styleCssSrc.includes('.card-video-badge') && styleCssSrc.includes('.card--video'), 'style.css must style Trending video short cards');
assert.ok(appJs.includes('sv_video_trending_local_v1') && appJs.includes('buildWatchTrendingCardItem') && appJs.includes('ensureWatchVideosLoaded'), 'app.js must blend watch-completed & trending Shorts into homepage Trending tab');
assert.ok(appJs.includes('sv_saved_collections'), 'app.js must include saved collections persistence');
const manifestJson = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf-8'));
assert.ok(
  manifestJson.id === '/' &&
    manifestJson.start_url === '/' &&
    manifestJson.display === 'standalone' &&
    manifestJson.short_name.length <= 12 &&
    manifestJson.icons.some((ic) => ic.sizes === '192x192' && ic.purpose === 'any' && ic.src === '/pwa-192x192.png') &&
    manifestJson.icons.some((ic) => ic.sizes === '512x512' && ic.purpose === 'any' && ic.src === '/pwa-512x512.png') &&
    manifestJson.icons.some((ic) => ic.sizes === '512x512' && ic.purpose === 'maskable' && ic.src === '/pwa-maskable-512x512.png'),
  'manifest.json must configure standalone metadata and separate any/maskable PNG icons'
);
for (const iconName of ['apple-touch-icon.png', 'pwa-192x192.png', 'pwa-512x512.png', 'pwa-maskable-512x512.png']) {
  assert.ok(fs.existsSync(path.join(ROOT, iconName)), `Missing PWA icon ${iconName}`);
}
assert.ok(
  indexHtml.includes('name="apple-mobile-web-app-capable" content="yes"') &&
    indexHtml.includes('href="/apple-touch-icon.png"'),
  'index.html must include iOS standalone meta tags and PNG apple-touch-icon'
);
assert.ok(
  mobileNavJsSrc.includes('svOpenIOSInstallGuide') &&
    mobileNavJsSrc.includes('Add to Home Screen') &&
    mobileNavJsSrc.includes('ensureNavInstallBtnDom') &&
    appJs.includes('svOpenIOSInstallGuide') &&
    appJs.includes('isIOSInstallBrowser') &&
    !appJs.includes('visitData.count > 1') &&
    styleCssSrc.includes('.sv-more-row[hidden]') &&
    styleCssSrc.includes('.sv-nav-install-btn[hidden]'),
  'mobile-nav.js, app.js, and style.css must provide synchronized top-nav & iOS Add to Home Screen install UI without [hidden] overrides'
);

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
const MASK_TRAVEL = 1024;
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

  const travelKws = tax.TRAVEL_KEYWORDS || [];
  const travelExcludes = tax.TRAVEL_EXCLUDE_KEYWORDS || [];
  if (travelKws.some((k) => title.includes(k)) && !travelExcludes.some((ex) => title.includes(ex))) {
    m |= MASK_TRAVEL;
  }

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
  assert.ok(html.includes('/style.css?v=4.2'), `${route} must load /style.css?v=4.2`);
  assert.ok(html.includes('/mobile-nav.js?v=1.3'), `${route} must load /mobile-nav.js?v=1.3`);
  assert.ok(html.includes('Fraunces') && html.includes('Plus+Jakarta+Sans'), `${route} must load Fraunces + Plus Jakarta Sans font pairing`);
  assert.ok(html.includes('seasonalLogoAccent') && html.includes('theme-'), `${route} must match homepage seasonal theme hooks`);
  assert.ok(html.includes('class="site-footer"'), `${route} must render unified site footer`);
  assert.ok(html.includes('/watch/'), `${route} must include /watch/ in navigation`);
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
  if (route === '/about/') {
    assert.equal((html.match(/class="about-feature-icon"/g) || []).length, 6, '/about/ must render an emoji icon before all 6 Why use SearchVeg items');
  }
}
console.log(`✓ Unified nav, CSS v4.2, Fraunces + seasonal hooks, FAQPage hubs, Ingredients Directory & In-Season verified across ${pagesToCheck.length} routes`);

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

const travelApiRes = await fetch(`${BASE}/api/search?tag=Travel&limit=6`);
assert.equal(travelApiRes.status, 200);
const travelApiData = await travelApiRes.json();
assert.ok(travelApiData.total > 1000 && travelApiData.recipes.length === 6, `Expected >1000 travel recipes, got ${travelApiData.total}`);

// Watch (YouTube Shorts) page, feed, dynamic SEO/JSON-LD, Topic Hubs, 1200x630 OG Cards, Video RSS, IndexNow & Peek API checks
const watchRes = await fetch(`${BASE}/watch/`);
assert.equal(watchRes.status, 200, 'Expected 200 for /watch/');
const watchHtml = await watchRes.text();
assert.ok(watchHtml.includes('/watch/watch.css?v=2.4') && watchHtml.includes('/watch/watch.js?v=3.6') && watchHtml.includes('/capacitor-bridge.js?v=1.0'), '/watch/ must load watch.css?v=2.4, watch.js?v=3.6, and capacitor-bridge.js?v=1.0');
const notFoundHtml = fs.readFileSync(path.join(ROOT, '404.html'), 'utf-8');
assert.ok(notFoundHtml.includes('/watch/?') && notFoundHtml.includes("params.set('slug', seg)"), '404.html must redirect static /watch/<slug>/ paths cleanly');
assert.ok(watchHtml.includes('is-android') && watchHtml.includes('--watch-vh'), '/watch/ must detect Android and sync --watch-vh early');
const watchCssSrc = fs.readFileSync(path.join(ROOT, 'watch', 'watch.css'), 'utf-8');
assert.ok(watchCssSrc.includes('html.is-android') && watchCssSrc.includes('--watch-bottom-clear'), 'watch.css must clear Android bottom navigation bars');
assert.ok(watchCssSrc.includes('.watch-search') && watchCssSrc.includes('.watch-topbar.is-search-open'), 'watch.css must style compact desktop and expandable mobile Watch search bar');
assert.ok(
  watchHtml.includes('id="watchFeed"') &&
    watchHtml.includes('id="watchChips"') &&
    watchHtml.includes('data-cat="travel"') &&
    watchHtml.includes('id="watchSearchInput"') &&
    watchHtml.includes('id="watchPeekOverlay"') &&
    watchHtml.includes('data-topic="tofu"') &&
    watchHtml.includes('data-topic="asian"') &&
    !watchHtml.includes('id="shuffleFeedBtn"'),
  '/watch/ must render watchFeed, Travel category chip, compact search bar, expanded topic chips, Recipe Peek drawer, and no Shuffle button'
);

const watchTravelRes = await fetch(`${BASE}/watch/travel/`);
assert.equal(watchTravelRes.status, 200, 'Expected 200 for /watch/travel/');
assert.ok(
  watchHtml.includes('"@type":"CollectionPage"') &&
    watchHtml.includes('"@type":"WebApplication"') &&
    watchHtml.includes('"@type":"FAQPage"') &&
    watchHtml.includes('<h1>Watch 100% Vegan Recipe Shorts</h1>'),
  '/watch/ must server-render CollectionPage, WebApplication, FAQPage JSON-LD, and crawlable H1'
);
assert.ok(
  watchHtml.includes('og:image:width" content="1200"') &&
    watchHtml.includes('https://searchveg.com/api/watch/og') &&
    watchHtml.includes('/watch/feed.xml'),
  '/watch/ must include 1200x630 OG card meta and /watch/feed.xml RSS alternate link'
);
assert.ok(watchHtml.indexOf('/watch/') < watchHtml.indexOf('/creators/'), 'Watch must appear before Creators in Watch top navigation');
assert.ok(indexHtml.indexOf('href="/watch/"') < indexHtml.indexOf('href="/creators/"'), 'Watch must appear before Creators in Home top navigation');
assert.ok(indexHtml.includes('/watch/feed.xml'), 'index.html must include /watch/feed.xml RSS alternate link');

const watchJsSrc = fs.readFileSync(path.join(ROOT, 'watch', 'watch.js'), 'utf-8');
assert.ok(watchJsSrc.includes('sv_watch_taste_v1') && watchJsSrc.includes('recordTasteSignal') && watchJsSrc.includes('getTasteBoost'), 'watch.js must include local taste tuning hooks');
assert.ok(
  watchJsSrc.includes('SEASONAL_WATCH_RULES') &&
    watchJsSrc.includes('getSeasonalBoost') &&
    watchJsSrc.includes('thanksgiving') &&
    watchJsSrc.includes('holiday') &&
    watchJsSrc.includes('veganuary'),
  'watch.js must layer seasonal boosts (Thanksgiving/Nov, Holiday/Dec, Meal Prep/Jan) into feed ranking'
);
assert.ok(
  watchJsSrc.includes('diversifyQueue') &&
    watchJsSrc.includes('rerankUpcomingQueue') &&
    watchJsSrc.includes('getTimeOfDayBoost') &&
    watchJsSrc.includes('getPopularityBoost') &&
    watchJsSrc.includes('getSavedRecipeAffinity'),
  'watch.js must include multi-axis diversity pacing, live mid-session reranking, time-of-day boost, backend popularity ranking, and saved-recipe warm start'
);
assert.ok(watchJsSrc.includes('primeExistingPlayer') && watchJsSrc.includes('scheduleCueAhead') && watchJsSrc.includes('isDataSaverEnabled'), 'watch.js must include silent frame-0 pre-buffering and cue-ahead hooks');
assert.ok(watchJsSrc.includes('parseWatchPathRoute') && watchJsSrc.includes('getVideoSlug') && watchJsSrc.includes('WATCH_TOPIC_META'), 'watch.js must support clean slug, category, and topic hub path routing');
assert.ok(watchJsSrc.includes('scoreWatchVideoSearch') && watchJsSrc.includes('applyWatchSearch'), 'watch.js must support Watch keyword search filtering');
assert.ok(!watchJsSrc.includes('js-cc-btn') && !watchJsSrc.includes('Open on YouTube'), 'watch.js must not render CC or YouTube buttons in the action rail');
assert.ok(!watchJsSrc.includes('100% Vegan') && !watchJsSrc.includes('playlist: video.id'), 'watch.js must not show 100% Vegan under creator name or enable YouTube playlist prev/next buttons');
assert.ok(watchJsSrc.includes('More from this creator →') && !watchJsSrc.includes('Creator Hub →'), 'watch.js Recipe Peek must label creator button "More from this creator →"');
assert.ok(!watchJsSrc.includes('Tap for sound') && watchJsSrc.includes("'is-muted'") && watchCssSrc.includes('.watch-action-btn.is-muted .watch-action-circle'), 'watch page must remove top Tap for sound pill and style muted sound button noticeably red');
assert.ok(!watchJsSrc.includes('watch-hub-chip') && !watchJsSrc.includes('More Recipes') && watchJsSrc.includes('/?similar='), 'watch.js must not render Similar Recipes button on the slide overlay while keeping /?similar= in Recipe Peek');
assert.ok(
  watchJsSrc.includes('MAX_SEEN_IDS = 2500') &&
    watchJsSrc.includes('orderSeenFallback') &&
    watchJsSrc.includes('getCreatorRecencyPenalty') &&
    watchJsSrc.includes('preferFullCatalogDirectly'),
  'watch.js must retain up to 2500 seen IDs, sort seen fallback oldest-first, cool down recent session creators, and skip starter slice for returning users'
);
assert.ok(
  watchJsSrc.includes('trackWatchTrendingInteraction') &&
    watchJsSrc.includes('getWatchCompleteAction') &&
    watchJsSrc.includes('getMinRealWatchMs') &&
    watchJsSrc.includes('getTrendingActionFamily') &&
    watchJsSrc.includes('watch_complete_xs') &&
    watchJsSrc.includes('watch_complete_60') &&
    watchJsSrc.includes('watch_complete_90: 5.5') &&
    watchJsSrc.includes('MAX_UNATTENDED_LOOPS') &&
    watchJsSrc.includes('isUserActiveForWatchCredit') &&
    watchJsSrc.includes('pauseForInactivity') &&
    watchJsSrc.includes("meal_plan") &&
    watchJsSrc.includes('isScrubbing || document.hidden') &&
    watchJsSrc.includes('sv_video_trending_local_v1'),
  'watch.js must cap watch completions at 5.5, track meal_plan adds, dedup by action family, and guard against background tabs and unattended/walked-away playback'
);
assert.ok(
  appJs.includes('getTrendingActionFamily') &&
    appJs.includes('aggregateSingleUserDecayedPoints') &&
    appJs.includes('WATCH_TREND_MIN_HOT_SCORE = 2.5') &&
    appJs.includes('WATCH_TREND_BURST_CAP = 13.0') &&
    appJs.includes('TRENDING_MAX_RESULTS = 7') &&
    appJs.includes('if (ageDays > 7) return;') &&
    appJs.includes("'meal_plan'"),
  'app.js must normalize action-family dedup, track manual meal_plan adds, raise hot floor to 2.5, cap local lookback at 7d, cap unified Trending at 7, and cap single-user local boosts'
);
assert.equal(data.filter((r) => r.is_trending).length, 7, 'data.json must tag exactly 7 trending recipes');
const trendingApiRes = await fetch(`${BASE}/api/search?type=trending&limit=20`);
assert.equal(trendingApiRes.status, 200, 'Expected 200 for /api/search?type=trending');
const trendingApiData = await trendingApiRes.json();
assert.equal(trendingApiData.recipes.length, 7, '/api/search?type=trending must return exactly 7 recipes');
assert.ok(appJs.includes('activeSimilarVideoId') && appJs.includes('loadSimilarForVideo'), 'app.js must support /?similar=<videoId> similar recipes view');

const videoSitemapRes = await fetch(`${BASE}/video-sitemap.xml`, { headers: { 'Accept-Encoding': 'gzip' } });
assert.equal(videoSitemapRes.status, 200, 'Expected 200 for /video-sitemap.xml');
const videoSitemapXml = await videoSitemapRes.text();
assert.ok(
  videoSitemapXml.includes('http://www.google.com/schemas/sitemap-video/1.1') &&
    videoSitemapXml.includes('<video:video>') &&
    videoSitemapXml.includes('<video:player_loc>') &&
    !videoSitemapXml.includes('/watch/?v='),
  '/video-sitemap.xml must emit valid Google Video Sitemap tags using clean /watch/<slug>/ URLs'
);
const videoSitemapCount = (videoSitemapXml.match(/<video:video>/g) || []).length;
assert.ok(videoSitemapCount >= 100, `Expected >=100 entries in /video-sitemap.xml, got ${videoSitemapCount}`);

const mainSitemapRes = await fetch(`${BASE}/sitemap.xml`);
assert.equal(mainSitemapRes.status, 200, 'Expected 200 for /sitemap.xml');
const mainSitemapXml = await mainSitemapRes.text();
assert.ok(
  mainSitemapXml.includes('https://searchveg.com/watch/') &&
    mainSitemapXml.includes('https://searchveg.com/watch/high-protein/') &&
    mainSitemapXml.includes('https://searchveg.com/watch/tofu/') &&
    mainSitemapXml.includes('https://searchveg.com/watch/asian/') &&
    mainSitemapXml.includes('https://searchveg.com/2026/12/13/vegan-recipe-shorts-tiktok-alternative.html'),
  '/sitemap.xml must include /watch/, category feeds, topic hubs, and Watch blog guide'
);

const watchRssRes = await fetch(`${BASE}/watch/feed.xml`, { headers: { 'Accept-Encoding': 'gzip' } });
assert.equal(watchRssRes.status, 200, 'Expected 200 for /watch/feed.xml');
const watchRssXml = await watchRssRes.text();
assert.ok(watchRssXml.includes('<rss') && watchRssXml.includes('<media:content'), '/watch/feed.xml must emit valid RSS 2.0 + MRSS tags');
const watchRssItems = (watchRssXml.match(/<item>/g) || []).length;
assert.ok(watchRssItems >= 20, `Expected >=20 items in /watch/feed.xml, got ${watchRssItems}`);

const indexNowKeyRes = await fetch(`${BASE}/indexnow-key.txt`);
assert.equal(indexNowKeyRes.status, 200, 'Expected 200 for /indexnow-key.txt');
const indexNowKeyTxt = (await indexNowKeyRes.text()).trim();
assert.ok(/^[a-f0-9]{16,64}$/i.test(indexNowKeyTxt), `Expected valid hex key at /indexnow-key.txt, got "${indexNowKeyTxt}"`);

const robotsRes = await fetch(`${BASE}/robots.txt`);
assert.equal(robotsRes.status, 200, 'Expected 200 for /robots.txt');
const robotsTxt = await robotsRes.text();
assert.ok(robotsTxt.includes('https://searchveg.com/video-sitemap.xml'), '/robots.txt must declare video-sitemap.xml');

const videosInitRes = await fetch(`${BASE}/videos-initial.json`, { headers: { 'Accept-Encoding': 'gzip' } });
assert.equal(videosInitRes.status, 200, 'Expected 200 for /videos-initial.json');
const videosInitPayload = await videosInitRes.json();
assert.ok(Array.isArray(videosInitPayload.videos) && videosInitPayload.videos.length >= 10 && videosInitPayload.videos.length <= 30, 'videos-initial.json must return lightweight initial batch');

const shortsChannels = JSON.parse(fs.readFileSync(path.join(ROOT, 'shorts_channels.json'), 'utf-8'));
const isHighCarbHannahVideo = (v) =>
  /high\s*carb\s*hannah|high-carb-hannah|highcarbhannah/i.test(
    `${v?.creator || ''} ${v?.handle || ''} ${v?.creator_slug || ''} ${v?.channel_id || ''} ${v?.name || ''}`
  );
assert.equal(shortsChannels.some(isHighCarbHannahVideo), false, 'shorts_channels.json must exclude High Carb Hannah');
assert.equal(
  shortsChannels.some((c) => c.channel_id === 'UC9r-fg3avcDk_mBBARz1QEA' && c.name === 'Jen Eats Plants'),
  true,
  'shorts_channels.json must include Jen Eats Plants (@jeneatsplants)'
);
assert.equal(videosInitPayload.videos.some(isHighCarbHannahVideo), false, 'videos-initial.json must exclude High Carb Hannah');
assert.ok(
  fs.readFileSync(path.join(ROOT, 'fetch_shorts.py'), 'utf-8').includes('UCs1uwp7bB1J_3r5xN2ioL_w'),
  'fetch_shorts.py must permanently blocklist High Carb Hannah channel ID'
);
assert.ok(data.some((r) => /high carb hannah/i.test(r.blog_name || '')), 'Written High Carb Hannah recipes must remain in data.json');

const videosRes = await fetch(`${BASE}/videos.json`, { headers: { 'Accept-Encoding': 'gzip' } });
assert.equal(videosRes.status, 200, 'Expected 200 for /videos.json');
const videosPayload = await videosRes.json();
assert.equal(videosPayload.videos.some(isHighCarbHannahVideo), false, 'videos.json must exclude High Carb Hannah');
assert.ok(
  videosPayload.videos.some((v) => v.creator === 'Jen Eats Plants' && v.handle === '@jeneatsplants'),
  'videos.json must include Jen Eats Plants Shorts'
);
assert.ok(Array.isArray(videosPayload.videos) && videosPayload.videos.length >= 900, `Expected >=900 Shorts in videos.json, got ${videosPayload.videos?.length}`);
assert.ok(Number(videosPayload.channels_active) >= 70, `Expected >=70 active verified vegan channels, got ${videosPayload.channels_active}`);
const sampleVideo = videosPayload.videos.find((v) => v.recipe_url && v.avatar && v.slug) || videosPayload.videos[0];
assert.ok(sampleVideo && sampleVideo.id && sampleVideo.slug && sampleVideo.creator && sampleVideo.title && sampleVideo.avatar, 'videos.json items must include id, slug, creator, title, and real avatar');
const popScoredCount = videosPayload.videos.filter((v) => typeof v.pop === 'number' && v.pop >= 0 && v.pop <= 1).length;
assert.ok(popScoredCount / videosPayload.videos.length >= 0.85, `Expected >=85% of videos.json to carry normalized backend pop score, got ${popScoredCount}/${videosPayload.videos.length}`);
assert.ok(videosInitPayload.videos.every((v) => typeof v.pop === 'number' && v.pop >= 0 && v.pop <= 1), 'videos-initial.json items must carry normalized backend pop score');
assert.ok(mobileNavJsSrc.includes('wireShortThumbFallbacks') && styleCssSrc.includes('position: absolute;\n    inset: 0;'), 'mobile-nav.js must include wireShortThumbFallbacks and style.css must lock Short thumb imgs absolutely inside aspect-ratio boxes');
assert.ok(!watchJsSrc.includes('v.views') && !watchHtml.includes('watch-view-count'), 'Watch UI must keep popularity signals strictly backend-only');
assert.ok(watchJsSrc.includes('fetchFeedJson') && watchJsSrc.includes('tryBootstrapInitialSlice') && watchJsSrc.includes('allowSeenFallback'), 'Watch feed loader must include retry backoff and initial-slice fallback resilience');

const rhianCreatorRes = await fetch(`${BASE}/creators/rhian-s-recipes/`);
assert.equal(rhianCreatorRes.status, 200, 'Expected 200 for /creators/rhian-s-recipes/');
const rhianCreatorHtml = await rhianCreatorRes.text();
assert.ok(
  rhianCreatorHtml.includes('https://i.ytimg.com/vi/WtPcCegUZFI/hqdefault.jpg') &&
    !rhianCreatorHtml.includes('src="https://i.ytimg.com/vi/WtPcCegUZFI/oar2.jpg"'),
  '/creators/rhian-s-recipes/ must serve verified hqdefault.jpg directly when oar2.jpg is unavailable'
);

const expectedCanonicalSlugUrl = `https://searchveg.com/watch/${sampleVideo.slug}/`;
const watchOgRes = await fetch(`${BASE}/watch/?v=${encodeURIComponent(sampleVideo.id)}`);
assert.equal(watchOgRes.status, 200, 'Expected 200 for /watch/?v=<id>');
const watchOgHtml = await watchOgRes.text();
assert.ok(watchOgHtml.includes(sampleVideo.creator) && watchOgHtml.includes(`"@type":"VideoObject"`), '/watch/?v=<id> must inject VideoObject JSON-LD');
assert.ok(watchOgHtml.includes(`rel="canonical" href="${expectedCanonicalSlugUrl}"`), '/watch/?v=<id> must canonicalize to clean /watch/<slug>/ URL');

const watchSlugRes = await fetch(`${BASE}/watch/${encodeURIComponent(sampleVideo.slug)}/`);
assert.equal(watchSlugRes.status, 200, 'Expected 200 for /watch/<slug>/');
const watchSlugHtml = await watchSlugRes.text();
assert.ok(
  watchSlugHtml.includes(`rel="canonical" href="${expectedCanonicalSlugUrl}"`) &&
    watchSlugHtml.includes('"@type":"VideoObject"') &&
    watchSlugHtml.includes('"@type":"BreadcrumbList"') &&
    watchSlugHtml.includes(`https://searchveg.com/api/watch/og?v=${encodeURIComponent(sampleVideo.id)}`) &&
    watchSlugHtml.includes('<h1>'),
  '/watch/<slug>/ must server-render canonical, VideoObject, BreadcrumbList, branded OG card URL, and crawlable H1'
);

const watchCatRes = await fetch(`${BASE}/watch/desserts/`);
assert.equal(watchCatRes.status, 200, 'Expected 200 for /watch/desserts/');
const watchCatHtml = await watchCatRes.text();
assert.ok(
  watchCatHtml.includes('Vegan Dessert &amp; Sweet Recipe Shorts') &&
    watchCatHtml.includes('rel="canonical" href="https://searchveg.com/watch/desserts/"') &&
    watchCatHtml.includes('"@type":"ItemList"'),
  '/watch/desserts/ must inject category title, canonical, and ItemList JSON-LD'
);

const watchTopicRes = await fetch(`${BASE}/watch/tofu/`);
assert.equal(watchTopicRes.status, 200, 'Expected 200 for /watch/tofu/');
const watchTopicHtml = await watchTopicRes.text();
assert.ok(
  watchTopicHtml.includes('Vegan Tofu Recipe Shorts') &&
    watchTopicHtml.includes('rel="canonical" href="https://searchveg.com/watch/tofu/"') &&
    watchTopicHtml.includes('https://searchveg.com/api/watch/og?topic=tofu') &&
    watchTopicHtml.includes('"@type":"ItemList"'),
  '/watch/tofu/ must inject topic title, canonical, branded OG card URL, and ItemList JSON-LD'
);

// Dynamic 1200x630 Branded Social Share Cards (/api/watch/og)
for (const ogPath of ['/api/watch/og', '/api/watch/og?topic=tofu', `/api/watch/og?v=${encodeURIComponent(sampleVideo.id)}`]) {
  const ogImgRes = await fetch(`${BASE}${ogPath}`);
  assert.equal(ogImgRes.status, 200, `Expected 200 for ${ogPath}`);
  assert.ok((ogImgRes.headers.get('content-type') || '').includes('image/png'), `${ogPath} must return image/png`);
  const pngBuf = Buffer.from(await ogImgRes.arrayBuffer());
  assert.ok(pngBuf.length > 5000, `${ogPath} PNG should be >5KB, got ${pngBuf.length}`);
  assert.equal(pngBuf[0], 0x89, `${ogPath} must start with PNG magic byte 0x89`);
  assert.equal(pngBuf[1], 0x50, `${ogPath} must have PNG header 'P'`);
  assert.equal(pngBuf[2], 0x4e, `${ogPath} must have PNG header 'N'`);
  assert.equal(pngBuf[3], 0x47, `${ogPath} must have PNG header 'G'`);
  // IHDR width/height at bytes 16..23
  const width = pngBuf.readUInt32BE(16);
  const height = pngBuf.readUInt32BE(20);
  assert.equal(width, 1200, `${ogPath} PNG width must be 1200, got ${width}`);
  assert.equal(height, 630, `${ogPath} PNG height must be 630, got ${height}`);
}

const watchLegacyCatRes = await fetch(`${BASE}/watch/?cat=sweet`);
assert.equal(watchLegacyCatRes.status, 200, 'Expected 200 for legacy /watch/?cat=sweet');
const watchLegacyCatHtml = await watchLegacyCatRes.text();
assert.ok(watchLegacyCatHtml.includes('rel="canonical" href="https://searchveg.com/watch/desserts/"'), 'Legacy /watch/?cat=sweet must canonicalize to /watch/desserts/');

const peekRes = await fetch(`${BASE}/api/watch/peek?id=${encodeURIComponent(sampleVideo.id)}&limit=12`);
assert.equal(peekRes.status, 200, 'Expected 200 for /api/watch/peek');
const peekData = await peekRes.json();
assert.ok(peekData.video && peekData.video.id === sampleVideo.id, '/api/watch/peek must return video payload');
assert.ok(Array.isArray(peekData.similar) && peekData.similar.length > 0, '/api/watch/peek must include similar recipes array');

const ogSimilarRes = await fetch(`${BASE}/?similar=${encodeURIComponent(sampleVideo.id)}`);
assert.equal(ogSimilarRes.status, 200, 'Expected 200 for /?similar=<id>');
assert.ok((await ogSimilarRes.text()).includes('Recipes Similar to '), '/?similar=<id> must inject Similar Recipes SEO title');

const notesRecipeVideo = videosPayload.videos.find(
  (v) => Array.isArray(v.recipe_notes) && v.recipe_notes.some((ln) => /\b\d+\s*(?:tbsp|tsp|cup|cups|g|oz)\b/i.test(ln))
);
if (notesRecipeVideo) {
  const peekNotesRes = await fetch(`${BASE}/api/watch/peek?id=${encodeURIComponent(notesRecipeVideo.id)}`);
  assert.equal(peekNotesRes.status, 200);
  const peekNotesData = await peekNotesRes.json();
  assert.equal(peekNotesData.video.notes_has_recipe, true, 'Peek API must detect recipe in creator notes');
  assert.equal(peekNotesData.video.recipe_notes.length, 0, 'Peek API must withhold copied recipe lines when notes contain a recipe');
  assert.ok(peekNotesData.video.creator_website, 'Peek API must include creator_website for attribution');

  const ssrNotesRes = await fetch(`${BASE}/watch/${encodeURIComponent(notesRecipeVideo.slug)}/`);
  assert.equal(ssrNotesRes.status, 200);
  const ssrNotesHtml = await ssrNotesRes.text();
  assert.ok(!ssrNotesHtml.includes('<h2>Creator Recipe Notes</h2>'), 'Watch SSR page must not embed copied creator recipe notes');
}

const creatorHubRes = await fetch(`${BASE}/creators/rainbow-plant-life/`);
assert.equal(creatorHubRes.status, 200, 'Expected 200 for /creators/rainbow-plant-life/');
const creatorHubHtml = await creatorHubRes.text();
assert.ok(creatorHubHtml.includes('Recent Recipe Shorts') && creatorHubHtml.includes('Watch Shorts'), 'Creator hub with Shorts must render Recent Recipe Shorts strip & Watch CTA');
const staticRplHtml = fs.readFileSync(path.join(ROOT, 'creators', 'rainbow-plant-life', 'index.html'), 'utf-8');
assert.ok(
  staticRplHtml.includes('class="creator-shorts-strip"') &&
    staticRplHtml.includes('Recent Recipe Shorts') &&
    staticRplHtml.includes('/watch/?v='),
  'Static creator HTML must bake in Recent Recipe Shorts with direct /watch/?v= links for GitHub Pages'
);

const tofuHubRes = await fetch(`${BASE}/vegan/ingredients/tofu/`);
assert.equal(tofuHubRes.status, 200, 'Expected 200 for /vegan/ingredients/tofu/');
const tofuHubHtml = await tofuHubRes.text();
assert.ok(tofuHubHtml.includes('Watch Quick Vegan Tofu Shorts') && tofuHubHtml.includes('/watch/tofu/'), 'Tofu ingredient hub must render contextual Watch Shorts strip linking to /watch/tofu/');

const hpHubRes = await fetch(`${BASE}/vegan/high-protein-dinners/`);
assert.equal(hpHubRes.status, 200, 'Expected 200 for /vegan/high-protein-dinners/');
const hpHubHtml = await hpHubRes.text();
assert.ok(hpHubHtml.includes('Watch High-Protein Vegan Shorts') && hpHubHtml.includes('/watch/high-protein/'), 'Combo hub must render contextual Watch Shorts strip');

const watchBlogRes = await fetch(`${BASE}/2026/12/13/vegan-recipe-shorts-tiktok-alternative.html`);
assert.equal(watchBlogRes.status, 200, 'Expected 200 for Watch SEO blog article');
const watchBlogHtml = await watchBlogRes.text();
assert.ok(watchBlogHtml.includes('SearchVeg Watch') && watchBlogHtml.includes('/watch/high-protein/'), 'Watch SEO blog article must render cleanly with Watch links');

// Regression checks: $1/$& replacement safety & internal file exposure blocking
const dollarSearchRes = await fetch(`${BASE}/?q=%241%20ramen`);
assert.equal(dollarSearchRes.status, 200, 'Expected 200 for /?q=$1 ramen');
const dollarSearchHtml = await dollarSearchRes.text();
assert.ok(
  dollarSearchHtml.includes('<meta property="og:title" content="$1 ramen - Vegan Recipes | SearchVeg">'),
  'Homepage OG title must preserve literal $1 without backreference corruption'
);

const dollarVideo = videosPayload.videos.find((v) => typeof v.title === 'string' && /\$\d/.test(v.title) && v.slug);
if (dollarVideo) {
  const dollarWatchRes = await fetch(`${BASE}/watch/${encodeURIComponent(dollarVideo.slug)}/`);
  assert.equal(dollarWatchRes.status, 200, `Expected 200 for /watch/${dollarVideo.slug}/`);
  const dollarWatchHtml = await dollarWatchRes.text();
  assert.ok(
    !dollarWatchHtml.includes('content="The <meta') && dollarWatchHtml.includes(dollarVideo.title.replace(/&/g, '&amp;').replace(/"/g, '&quot;')),
    `Watch SSR page for "${dollarVideo.title}" must not corrupt $ backreferences in meta tags`
  );
}

const recipeMapRes = await fetch(`${BASE}/api/watch/recipe-map`, { headers: { 'Accept-Encoding': 'gzip' } });
assert.equal(recipeMapRes.status, 200, 'Expected 200 for /api/watch/recipe-map');
const recipeMapPayload = await recipeMapRes.json();
const recipeMapEntries = Object.entries(recipeMapPayload.map || {});
assert.ok(recipeMapEntries.length >= 200, `Expected >=200 mapped recipe URLs in /api/watch/recipe-map, got ${recipeMapEntries.length}`);
const [, sampleMappedVideo] = recipeMapEntries[0];
assert.ok(sampleMappedVideo && sampleMappedVideo.slug, 'Mapped recipe video entry must include slug');
const mappedWatchRes = await fetch(`${BASE}/watch/${encodeURIComponent(sampleMappedVideo.slug)}/`);
assert.equal(mappedWatchRes.status, 200, `Expected 200 for mapped /watch/${sampleMappedVideo.slug}/`);

// Dedicated Meal Plan & Dinner Match live routes, redirects, and dynamic OG share cards
const mealPlanRes = await fetch(`${BASE}/meal-plan/`);
assert.equal(mealPlanRes.status, 200, 'Expected 200 for /meal-plan/');
const mealPlanHtml = await mealPlanRes.text();
assert.ok(
  mealPlanHtml.includes('id="mpDaysGrid"') &&
    mealPlanHtml.includes('id="mpGroceryBody"') &&
    mealPlanHtml.includes('id="mpPickerResults"') &&
    mealPlanHtml.includes('/meal-plan/meal-plan.js?v=1.1'),
  '/meal-plan/ must render weekly board, aisle grocery list, recipe picker, and meal-plan.js'
);

const legacyPlanRedir = await fetch(`${BASE}/?view=plan`, { redirect: 'manual' });
assert.equal(legacyPlanRedir.status, 302, 'Expected 302 redirect for legacy /?view=plan');
assert.equal(legacyPlanRedir.headers.get('location'), '/meal-plan/', 'Legacy /?view=plan must redirect to /meal-plan/');

const matchRes = await fetch(`${BASE}/match/`);
assert.equal(matchRes.status, 200, 'Expected 200 for /match/');
const matchHtml = await matchRes.text();
assert.ok(
  matchHtml.includes('id="dmSetupScreen"') &&
    matchHtml.includes('id="dmPlayScreen"') &&
    matchHtml.includes('id="dmInviteScreen"') &&
    matchHtml.includes('id="dmViewResultsBtn"') &&
    matchHtml.includes('id="dmMergeModal"') &&
    matchHtml.includes('id="dmCountSlider"') &&
    matchHtml.includes('id="dmSliderFill"') &&
    matchHtml.includes('min="5" max="50" step="1" value="20"') &&
    matchHtml.includes('to see what everyone agrees on.') &&
    matchHtml.includes('id="dmIncludeVideosToggle" role="switch" aria-checked="true" checked') &&
    matchHtml.includes('id="dmVideosToggle" aria-expanded="false" aria-controls="dmVideosPanel"') &&
    matchHtml.includes('id="dmVideosPanel" hidden') &&
    matchHtml.includes('id="dmPoolStatus" role="status" aria-live="polite" hidden') &&
    !matchHtml.includes('Loading 20,000+ vegan recipes') &&
    matchHtml.includes('id="dmCuisineToggle" aria-expanded="false" aria-controls="dmCuisinePanel"') &&
    matchHtml.includes('id="dmCuisinePanel" hidden') &&
    matchHtml.includes('id="dmTagToggle" aria-expanded="false" aria-controls="dmTagPanel"') &&
    matchHtml.includes('id="dmTagPanel" hidden') &&
    matchHtml.includes('/match/match.css?v=2.0') &&
    matchHtml.includes('/match/match.js?v=2.6') &&
    matchHtml.includes('id="dmMoreCardsModal"') &&
    matchHtml.includes('Meal Match') &&
    !matchHtml.includes('Dinner Match') &&
    !matchHtml.includes('dm-slider-ticks') &&
    !matchHtml.includes('id="dmSourceGroup"') &&
    !matchHtml.includes('id="dmSoundBtn"') &&
    !/partner/i.test(matchHtml) &&
    !/tonight/i.test(matchHtml),
  '/match/ must render Meal Match with updated subtitle, collapsed Watch Videos, Cuisines & Diet/Vibe filters, hidden pool status, 5–50 slider (default 20), View Results & Combine Link controls, family wording, no "tonight", v2.0/v2.6 assets, and omit Deck Source & sound toggle'
);

// Dynamic OG preview for shared Dinner Match link (?g=<token>) — including 40-card BigInt/base36 mask (>32 bits!)
const fortyHashes = Array.from({ length: 40 }, (_, i) => `r${String(i).padStart(7, '0')}`);
const mask40 = (1n << 0n) | (1n << 3n) | (1n << 35n) | (1n << 39n); // 4 YES votes including bits > 31
const sampleMatchPayload = { v: 1, n: ['Alex'], f: 'Dinners · Easy', d: fortyHashes, p: [mask40.toString(36)] };
const sampleMatchToken = Buffer.from(JSON.stringify(sampleMatchPayload), 'utf-8')
  .toString('base64')
  .replace(/\+/g, '-')
  .replace(/\//g, '_')
  .replace(/=+$/, '');
const matchShareRes = await fetch(`${BASE}/match/?g=${sampleMatchToken}`);
assert.equal(matchShareRes.status, 200, 'Expected 200 for /match/?g=<token>');
const matchShareHtml = await matchShareRes.text();
assert.ok(
  matchShareHtml.includes('Alex invited you to Play Meal Match (4/40 YES)') &&
    matchShareHtml.includes('Play Meal Match on SearchVeg! Alex swiped 40 easy vegan dinners and said YES to 4') &&
    matchShareHtml.includes('Swipe left or right to see what you match on'),
  '/match/?g=<token> must decode 40-card BigInt base-36 masks accurately and use Play Meal Match + seamless deck phrasing'
);

// 2-player returned/consolidated link OG preview check
const mask40P2 = (1n << 0n) | (1n << 35n) | (1n << 12n); // 2 shared matches with mask40 (bits 0 and 35)
const sampleTwoPlayerPayload = {
  v: 1,
  n: ['Alex', 'Sam'],
  f: 'Dinners · Easy',
  d: fortyHashes,
  p: [mask40.toString(36), mask40P2.toString(36)],
};
const sampleTwoPlayerToken = Buffer.from(JSON.stringify(sampleTwoPlayerPayload), 'utf-8')
  .toString('base64')
  .replace(/\+/g, '-')
  .replace(/\//g, '_')
  .replace(/=+$/, '');
const matchTwoShareRes = await fetch(`${BASE}/match/?g=${sampleTwoPlayerToken}`);
assert.equal(matchTwoShareRes.status, 200, 'Expected 200 for 2-player /match/?g=<token>');
const matchTwoShareHtml = await matchTwoShareRes.text();
assert.ok(
  matchTwoShareHtml.includes('Meal Match: Alex &amp; Sam (2 Matches) | SearchVeg') &&
    matchTwoShareHtml.includes('Open to view results, add to your Meal Plan, or swipe to add your vote.'),
  '2-player /match/?g=<token> must render consolidated Meal Match OG title and Meal Plan description'
);

// Live Meal Match Room API, Web Push VAPID key, authorization checks, and ?r= dynamic OG preview
const pushKeyRes = await fetch(`${BASE}/api/match/push-key`);
assert.equal(pushKeyRes.status, 200, 'Expected 200 for GET /api/match/push-key');
const pushKeyData = await pushKeyRes.json();
assert.ok(typeof pushKeyData.publicKey === 'string' && pushKeyData.publicKey.length > 20, 'GET /api/match/push-key must return a VAPID publicKey');

const createRoomRes = await fetch(`${BASE}/api/match/rooms`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({
    playerName: 'Alex',
    filterLabel: 'Dinners · Easy',
    hashes: fortyHashes,
    mask: mask40.toString(36),
  }),
});
assert.equal(createRoomRes.status, 201, 'Expected 201 for POST /api/match/rooms');
const createdRoom = await createRoomRes.json();
assert.ok(createdRoom.id && createdRoom.hostSecret && createdRoom.players.length === 1, 'POST /api/match/rooms must return room id, hostSecret, and 1 player');

const badAuthSubRes = await fetch(`${BASE}/api/match/rooms/${encodeURIComponent(createdRoom.id)}/subscribe`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({
    hostSecret: 'wrong-secret',
    subscription: {
      endpoint: 'https://fcm.googleapis.com/fcm/send/test-endpoint',
      keys: { p256dh: 'B'.repeat(40), auth: 'A'.repeat(20) },
    },
  }),
});
assert.equal(badAuthSubRes.status, 403, 'Subscribe endpoint must reject invalid hostSecret with 403');

const badEndpointSubRes = await fetch(`${BASE}/api/match/rooms/${encodeURIComponent(createdRoom.id)}/subscribe`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({
    hostSecret: createdRoom.hostSecret,
    subscription: {
      endpoint: 'http://127.0.0.1:8080/internal-hook',
      keys: { p256dh: 'B'.repeat(40), auth: 'A'.repeat(20) },
    },
  }),
});
assert.equal(badEndpointSubRes.status, 400, 'Subscribe endpoint must reject non-HTTPS / loopback push endpoints with 400');

const addVoteRes = await fetch(`${BASE}/api/match/rooms/${encodeURIComponent(createdRoom.id)}/votes`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({
    playerName: 'Sam',
    mask: mask40P2.toString(36),
  }),
});
assert.equal(addVoteRes.status, 200, 'Expected 200 for POST /api/match/rooms/:id/votes');
const addedVoteData = await addVoteRes.json();
assert.equal(addedVoteData.players.length, 2, 'Live room must update to 2 players after recipient votes');
assert.equal(addedVoteData.sharedCount, 2, 'Live room must compute 2 shared matches');

const statusRes = await fetch(`${BASE}/api/match/rooms/status?ids=${encodeURIComponent(createdRoom.id)}`);
assert.equal(statusRes.status, 200, 'Expected 200 for GET /api/match/rooms/status');
const statusData = await statusRes.json();
assert.ok(
  Array.isArray(statusData.rooms) && statusData.rooms.length === 1 && statusData.rooms[0].playerCount === 2 && statusData.rooms[0].sharedCount === 2,
  'Live room status endpoint must report playerCount=2 and sharedCount=2'
);

const roomOgRes = await fetch(`${BASE}/match/?r=${encodeURIComponent(createdRoom.id)}`);
assert.equal(roomOgRes.status, 200, 'Expected 200 for /match/?r=<roomId>');
const roomOgHtml = await roomOgRes.text();
assert.ok(
  roomOgHtml.includes('Meal Match: Alex &amp; Sam (2 Matches) | SearchVeg'),
  '/match/?r=<roomId> must render dynamic OG title from live room state'
);

for (const blockedPath of ['/server.js', '/package.json', '/fetch_shorts.py', '/shorts_channels.json', '/tests/verify_core.mjs', '/.env.example', '/.match_rooms.json', '/.match_vapid.json', '/.vegan_audit.json', '/_layouts/blog_layout.html']) {
  const blockedRes = await fetch(`${BASE}${blockedPath}`);
  assert.equal(blockedRes.status, 404, `Expected 404 for internal path ${blockedPath}, got ${blockedRes.status}`);
}

console.log(
  `✓ Live Express endpoints, Meal Plan (/meal-plan/), Meal Match (/match/, live rooms, Web Push API, ?g= & ?r= OG cards), Watch Shorts (${videosPayload.videos.length} videos across ${videosPayload.channels_active} channels, initial slice ${videosInitPayload.videos.length}, Clean Slug URLs, 10 Topic Hubs, 1200x630 OG PNG Cards, WebApplication Schema, Watch Video RSS ${watchRssItems} items, IndexNow key, Video Sitemap ${videoSitemapCount}, Contextual Hub Strips, Watch Blog Guide, Local Taste Tuning, Pre-Buffering, Avatars, Shuffle, & Peek API), Fridge API (${fridgeApiData.total}), Snacks API (${snackApiData.total}), Similar API (${simData.recipes.length}), Seasonal API (${seasonalApiData.total}), Event Themes (Holiday ${holidayApiData.total}, Thanksgiving ${thanksApiData.total}, Veganuary ${veganuaryApiData.total}), & search relevance verified`
);
