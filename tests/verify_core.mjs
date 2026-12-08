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

// 1. Structural assertions: modularization & SW cache consistency
assert.ok(indexHtml.includes('<script src="/app.js?v=1.0"></script>'), 'index.html must load /app.js?v=1.0');
assert.ok(indexHtml.length < 35000, `index.html should be slim (<35KB, down from 125KB), got ${indexHtml.length}`);
assert.ok(swJs.includes("'/app.js?v=1.0'"), 'sw.js must precache /app.js?v=1.0');
assert.ok(swJs.includes("'/taxonomy.json'"), 'sw.js must precache /taxonomy.json');

// 2. Verify Python bitmask & JS fallback evaluator match 100% on 500 recipes
const MASK_MEAL = 1;
const MASK_SWEET = 2;
const MASK_PROTEIN = 4;
const MASK_HAS_NUT = 8;
const MASK_HAS_SOY = 16;
const MASK_FRESH = 32;
const MASK_COMFORT = 64;
const MASK_IMPRESS = 128;
const MASK_COZY = 256;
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
console.log('✓ Bitmask parity verified across 500 recipes (Python == JS)');

// 3. Verify live Express server endpoints if server is running
const BASE = process.env.SEARCHVEG_BASE_URL || 'http://127.0.0.1:3000';
const homeRes = await fetch(`${BASE}/`);
assert.equal(homeRes.status, 200);
const homeHtml = await homeRes.text();
assert.ok(homeHtml.includes('/app.js?v=1.0'));

const ogRes = await fetch(`${BASE}/?type=meal`);
assert.equal(ogRes.status, 200);
const ogHtml = await ogRes.text();
assert.ok(ogHtml.includes('<title>Vegan Dinner &amp; Meal Ideas | SearchVeg</title>'));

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
console.log(`✓ Live Express endpoints & /api/search verified (${searchData.total} matching recipes)`);
