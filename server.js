import express from 'express';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import zlib from 'zlib';
import sharp from 'sharp';
import * as webpush from 'web-push';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);

const CSP_HEADER = [
  "default-src 'self'",
  "base-uri 'self'",
  "object-src 'none'",
  "script-src 'self' 'unsafe-inline' https://cdnjs.buymeacoffee.com https://www.youtube.com https://s.ytimg.com",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' https://fonts.gstatic.com data:",
  "img-src 'self' https: data: blob:",
  "connect-src 'self' https://nwxnbqtipgygryqinexu.supabase.co https://api.buymeacoffee.com https://cdnjs.buymeacoffee.com https://www.youtube.com",
  "frame-src 'self' https://www.youtube.com https://www.youtube-nocookie.com https://buymeacoffee.com https://www.buymeacoffee.com",
  "media-src 'self' https: blob:",
].join('; ');

app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  res.setHeader('Content-Security-Policy', CSP_HEADER);
  next();
});

app.use(express.json({ limit: '16kb' }));
const PORT = Number(process.env.PORT) || 3000;
const HOST = '0.0.0.0';

function parseFrontmatter(raw) {
  const match = raw.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n([\s\S]*)$/);
  if (!match) return { data: {}, content: raw };
  const data = {};
  for (const line of match[1].split(/\r?\n/)) {
    const idx = line.indexOf(':');
    if (idx === -1) continue;
    const key = line.slice(0, idx).trim();
    let val = line.slice(idx + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    data[key] = val;
  }
  return { data, content: match[2] };
}

function inlineMarkdown(text) {
  let out = text
    .replace(/!\[([^\]]*)\]\(([^)]+)\)/g, '<img src="$2" alt="$1" />')
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, (_, label, href) => {
      const cleanHref = href.replace(/^https?:\/\/searchveg\.com\//, '/');
      return `<a href="${cleanHref}">${label}</a>`;
    })
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/\*([^*]+)\*/g, '<em>$1</em>');
  return out;
}

function markdownToHtml(md) {
  const lines = md.split(/\r?\n/);
  const blocks = [];
  let para = [];

  const flushPara = () => {
    if (para.length > 0) {
      blocks.push(`<p>${inlineMarkdown(para.join('<br>\n'))}</p>`);
      para = [];
    }
  };

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) {
      flushPara();
      continue;
    }
    if (/^---+$/.test(trimmed)) {
      flushPara();
      blocks.push('<hr>');
      continue;
    }
    const h3 = trimmed.match(/^###\s+(.+)$/);
    if (h3) {
      flushPara();
      blocks.push(`<h3>${inlineMarkdown(h3[1])}</h3>`);
      continue;
    }
    const h2 = trimmed.match(/^##\s+(.+)$/);
    if (h2) {
      flushPara();
      blocks.push(`<h2>${inlineMarkdown(h2[1])}</h2>`);
      continue;
    }
    const h1 = trimmed.match(/^#\s+(.+)$/);
    if (h1) {
      flushPara();
      blocks.push(`<h1>${inlineMarkdown(h1[1])}</h1>`);
      continue;
    }
    if (/^!\[[^\]]*\]\([^)]+\)$/.test(trimmed)) {
      flushPara();
      blocks.push(`<p>${inlineMarkdown(trimmed)}</p>`);
      continue;
    }
    para.push(trimmed);
  }
  flushPara();
  return blocks.join('\n');
}

function formatDate(dateStr) {
  if (!dateStr) return '';
  const d = new Date(dateStr + 'T12:00:00Z');
  if (Number.isNaN(d.getTime())) return dateStr;
  return d.toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    timeZone: 'UTC',
  });
}

function loadPosts() {
  const postsDir = path.join(__dirname, '_posts');
  if (!fs.existsSync(postsDir)) return [];
  const files = fs.readdirSync(postsDir).filter((f) => f.endsWith('.md'));
  const posts = files.map((file) => {
    const raw = fs.readFileSync(path.join(postsDir, file), 'utf-8');
    const { data, content } = parseFrontmatter(raw);
    const nameMatch = file.match(/^(\d{4})-(\d{2})-(\d{2})-(.+)\.md$/);
    const year = nameMatch ? nameMatch[1] : '2026';
    const month = nameMatch ? nameMatch[2] : '01';
    const day = nameMatch ? nameMatch[3] : '01';
    const slug = nameMatch ? nameMatch[4] : file.replace(/\.md$/, '');
    const dateStr = data.date || `${year}-${month}-${day}`;
    const html = markdownToHtml(content);
    const plainText = html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    const words = plainText.split(' ').slice(0, 35).join(' ');
    return {
      title: data.title || slug,
      author: data.author || 'SearchVeg',
      date: dateStr,
      formattedDate: formatDate(dateStr),
      url: `/${year}/${month}/${day}/${slug}.html`,
      slug,
      year,
      month,
      day,
      html,
      excerpt: words,
    };
  });
  return posts.sort((a, b) => (b.date > a.date ? 1 : -1));
}

function renderWithLayout({ title, author, formattedDate, content, showMeta }) {
  const layoutPath = path.join(__dirname, '_layouts', 'blog_layout.html');
  let layout = fs.readFileSync(layoutPath, 'utf-8');
  layout = layout.replace(/https:\/\/searchveg\.com\//g, '/');
  layout = layout.replace(/\{\{\s*site\.time\s*\|\s*date:\s*'%s'\s*\}\}/g, String(Date.now()));
  layout = layout.replace(/\{\{\s*page\.title\s*\}\}/g, () => String(title ?? ''));

  if (showMeta && formattedDate) {
    layout = layout.replace(
      /\{%\s*if page\.date\s*%\}([\s\S]*?)\{%\s*endif\s*%\}/g,
      (_, inner) =>
        inner
          .replace(/\{\{\s*page\.author\s*\|\s*default:\s*"SearchVeg"\s*\}\}/g, () => String(author || 'SearchVeg'))
          .replace(/\{\{\s*page\.date\s*\|\s*date:\s*"%B %d, %Y"\s*\}\}/g, () => String(formattedDate))
    );
  } else {
    layout = layout.replace(/\{%\s*if page\.date\s*%\}[\s\S]*?\{%\s*endif\s*%\}/g, '');
  }

  layout = layout.replace(/\{\{\s*content\s*\}\}/g, () => String(content ?? ''));
  return layout;
}

// Render Jekyll blog index
app.get(['/blog', '/blog/', '/blog/index.html'], (req, res, next) => {
  try {
    const blogIndexPath = path.join(__dirname, 'blog', 'index.html');
    const raw = fs.readFileSync(blogIndexPath, 'utf-8');
    const { data, content } = parseFrontmatter(raw);
    const posts = loadPosts();

    const renderedBody = content.replace(
      /\{%\s*for post in site\.posts\s*%\}([\s\S]*?)\{%\s*endfor\s*%\}/,
      (_, itemTpl) =>
        posts
          .map((post) =>
            itemTpl
              .replace(/\{\{\s*post\.url\s*\}\}/g, () => String(post.url ?? ''))
              .replace(/\{\{\s*post\.title\s*\}\}/g, () => String(post.title ?? ''))
              .replace(/\{\{\s*post\.date\s*\|\s*date:\s*"%B %d, %Y"\s*\}\}/g, () => String(post.formattedDate ?? ''))
              .replace(/\{\{\s*post\.excerpt[^}]*\}\}/g, () => String(post.excerpt ?? ''))
          )
          .join('\n')
    );

    const html = renderWithLayout({
      title: data.title || 'The SearchVeg Blog',
      content: renderedBody,
      showMeta: false,
    });
    res.type('html').send(html);
  } catch (err) {
    next(err);
  }
});

// Render Jekyll blog posts (default Jekyll permalink /:year/:month/:day/:slug.html)
app.get('/:year(\\d{4})/:month(\\d{2})/:day(\\d{2})/:slug', (req, res, next) => {
  try {
    const slug = req.params.slug.replace(/\.html$/, '');
    const posts = loadPosts();
    const post = posts.find(
      (p) =>
        p.year === req.params.year &&
        p.month === req.params.month &&
        p.day === req.params.day &&
        p.slug === slug
    );
    if (!post) return next();

    const html = renderWithLayout({
      title: post.title,
      author: post.author,
      formattedDate: post.formattedDate,
      content: post.html,
      showMeta: true,
    });
    res.type('html').send(html);
  } catch (err) {
    next(err);
  }
});

let cachedRecipes = { mtime: 0, list: [] };
let cachedIndexHtml = { mtime: 0, html: '' };
let cachedVideos = { mtime: 0, list: [] };
let cachedWatchHtml = { mtime: 0, html: '' };
let cachedTaxonomy = { mtime: 0, data: null };
const gzipAssetCache = new Map();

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

function getTaxonomy() {
  const taxPath = path.join(__dirname, 'taxonomy.json');
  const stat = fs.statSync(taxPath);
  if (stat.mtimeMs !== cachedTaxonomy.mtime || !cachedTaxonomy.data) {
    cachedTaxonomy = {
      mtime: stat.mtimeMs,
      data: JSON.parse(fs.readFileSync(taxPath, 'utf-8')),
    };
  }
  return cachedTaxonomy.data;
}

function computeMasksForServer(recipe, tax) {
  if (typeof recipe.m === 'number') {
    return { m: recipe.m, cz: recipe.cz || 0 };
  }
  const title = (recipe.title || '').toLowerCase();
  const blog = (recipe.blog_name || '').toLowerCase();
  const ingText = Array.isArray(recipe.ing) ? recipe.ing.join(' ').toLowerCase() : '';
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

function getRecipesForMeta() {
  try {
    const fullPath = path.join(__dirname, 'data.json');
    const initPath = path.join(__dirname, 'data-initial.json');
    const targetPath = fs.existsSync(fullPath) ? fullPath : initPath;
    if (!fs.existsSync(targetPath)) return [];
    const stat = fs.statSync(targetPath);
    if (stat.mtimeMs !== cachedRecipes.mtime) {
      cachedRecipes = {
        mtime: stat.mtimeMs,
        list: JSON.parse(fs.readFileSync(targetPath, 'utf-8')),
      };
    }
    return cachedRecipes.list;
  } catch {
    return [];
  }
}

function getIndexHtmlTemplate() {
  const indexPath = path.join(__dirname, 'index.html');
  const stat = fs.statSync(indexPath);
  if (stat.mtimeMs !== cachedIndexHtml.mtime) {
    cachedIndexHtml = {
      mtime: stat.mtimeMs,
      html: fs.readFileSync(indexPath, 'utf-8'),
    };
  }
  return cachedIndexHtml.html;
}

function getVideosForMeta() {
  try {
    const vidPath = path.join(__dirname, 'videos.json');
    if (!fs.existsSync(vidPath)) return [];
    const stat = fs.statSync(vidPath);
    if (stat.mtimeMs !== cachedVideos.mtime) {
      const payload = JSON.parse(fs.readFileSync(vidPath, 'utf-8'));
      cachedVideos = {
        mtime: stat.mtimeMs,
        list: Array.isArray(payload.videos) ? payload.videos : [],
      };
    }
    return cachedVideos.list;
  } catch {
    return [];
  }
}

let cachedCreatorWebsites = { mtime: 0, byName: new Map() };

function getCreatorWebsite(creatorName) {
  try {
    const chPath = path.join(__dirname, 'shorts_channels.json');
    if (!fs.existsSync(chPath)) return '';
    const stat = fs.statSync(chPath);
    if (stat.mtimeMs !== cachedCreatorWebsites.mtime) {
      const list = JSON.parse(fs.readFileSync(chPath, 'utf-8'));
      const byName = new Map();
      if (Array.isArray(list)) {
        for (const ch of list) {
          const dom = String((ch && ch.domain) || '').trim().replace(/^https?:\/\//i, '').replace(/\/+$/, '');
          if (!dom) continue;
          const siteUrl = `https://${dom}/`;
          if (ch.name) byName.set(String(ch.name).trim().toLowerCase(), siteUrl);
          if (ch.blog_name) byName.set(String(ch.blog_name).trim().toLowerCase(), siteUrl);
        }
      }
      cachedCreatorWebsites = { mtime: stat.mtimeMs, byName };
    }
    return cachedCreatorWebsites.byName.get(String(creatorName || '').trim().toLowerCase()) || '';
  } catch {
    return '';
  }
}

const PROMO_NOTE_NOISE_RE = /^(?:\*{3,}|={3,}|-{3,}|★\s*website|✨\s*website|\*camera|\*lens|\*lighting|\*tripod|➡️\s*(?:vedge|vegan\b|organic greens|complement\b|daily greens)|ad-free and early access|bonus recipes and videos|our favorite non-toxic|the best aprons|our \$\d+ |cameras and products|video edited by|p\.?o\.?\s*box\b|portland,\s*or\b|for all business:|📚\s*books|rachel ama’s|rachel ama's|(?:recipes|jasmine|chris)$|@[\w.]+$)/i;
const RECIPE_UNIT_RE = /\b\d+(?:\.\d+|\/\d+)?\s*(?:cups?|c\.|tbsp|tablespoons?|tsp|teaspoons?|oz|ounces?|lbs?|pounds?|g|grams?|kg|ml|liters?|l|cloves?|cans?|packages?|pkgs?|bricks?|bunches?|stalks?|heads?|sprigs?|pinch(?:es)?|dash(?:es)?|handfuls?|slices?|pieces?|sheets?|drops?|sticks?|bars?)\b/i;
const RECIPE_HEADER_OR_STEP_RE = /^(?:ingredients?|instructions?|directions?|method|preparation|for\s+the\s+[\w\s]+|\d+[.)]\s+\S+)/i;
const FRACTION_RE = /(?:^|\s)[½⅓⅔¼¾⅛⅜⅝⅞]\s*[a-zA-Z]/;
const QUANTITY_ITEM_RE = /^\s*(?:[-•▪️✔️✅]\s*)?(?:\d+(?:\s*-\s*\d+)?|[½⅓⅔¼¾⅛⅜⅝⅞]|one|two|half\s+a|a\s+pinch\s+of|dash\s+of)\s+[a-zA-Z]/i;
const PREP_STYLE_RE = /,\s*(?:diced|chopped|minced|sliced|peeled|drained|thawed|finely|roughly|to taste)\b|\b(?:to taste|baked at|preheat|simmer|whisk together|divided)\b/i;
const ING_HEADER_RE = /^(?:ingredients?|method|instructions?|directions?)\s*:?$/i;

function filterCleanNotes(notes) {
  if (!Array.isArray(notes)) return [];
  return notes.map((s) => String(s || '').trim()).filter((ln) => ln && !PROMO_NOTE_NOISE_RE.test(ln));
}

function notesContainRecipe(notes) {
  if (!Array.isArray(notes) || notes.length === 0) return false;
  const lines = notes.map((s) => String(s || '').trim()).filter(Boolean);
  let strongHits = 0;
  let softHits = 0;
  let hasIngHeader = false;
  for (const ln of lines) {
    if (PROMO_NOTE_NOISE_RE.test(ln)) continue;
    if (ING_HEADER_RE.test(ln)) {
      hasIngHeader = true;
      strongHits += 1;
      continue;
    }
    if (/^ingredients?\s*:/i.test(ln)) {
      strongHits += 2;
    } else if (RECIPE_UNIT_RE.test(ln) || FRACTION_RE.test(ln) || RECIPE_HEADER_OR_STEP_RE.test(ln)) {
      strongHits += 1;
    } else if (QUANTITY_ITEM_RE.test(ln) || PREP_STYLE_RE.test(ln) || /^[▪️•✔️✅]/.test(ln)) {
      softHits += 1;
    }
  }
  const cleanLines = lines.filter((ln) => !PROMO_NOTE_NOISE_RE.test(ln));
  if (strongHits >= 2) return true;
  if (hasIngHeader && cleanLines.length >= 3) return true;
  if (strongHits >= 1 && softHits >= 1) return true;
  if (softHits >= 2) return true;
  const shortClean = cleanLines.filter((ln) => ln.length <= 45 && !/[!?]$/.test(ln));
  if (
    shortClean.length >= 4 &&
    cleanLines.some((ln) => /tofu|flour|sugar|chocolate|oil|milk|garlic|salt|pepper|sauce|butter|vanilla/i.test(ln))
  ) {
    return true;
  }
  return false;
}

function getWatchHtmlTemplate() {
  const watchPath = path.join(__dirname, 'watch', 'index.html');
  const stat = fs.statSync(watchPath);
  if (stat.mtimeMs !== cachedWatchHtml.mtime) {
    cachedWatchHtml = {
      mtime: stat.mtimeMs,
      html: fs.readFileSync(watchPath, 'utf-8'),
    };
  }
  return cachedWatchHtml.html;
}

function escHtmlAttr(s) {
  return String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

function splitCsv(val) {
  return String(val || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

function stemIngredient(ing) {
  const s = String(ing || '').toLowerCase().trim();
  if (s.length <= 3) return s;
  return s.replace(/ies$/, 'y').replace(/(?:es|s)$/, '');
}

function recipeMatchesPantryItem(recipe, item) {
  const raw = item.toLowerCase().trim();
  if (!raw) return false;
  const stem = stemIngredient(raw);
  const title = (recipe.title || '').toLowerCase();
  const ingList = Array.isArray(recipe.ing) ? recipe.ing : [];
  if (ingList.some((x) => x === raw || x.includes(raw) || (stem.length >= 3 && x.includes(stem)))) {
    return true;
  }
  return title.includes(raw) || (stem.length >= 3 && title.includes(stem));
}

const _serverSeasonRegexCache = new Map();
function recipeMatchesSeasonItem(recipe, term) {
  const t = String(term || '').trim().toLowerCase();
  if (!t) return false;
  const ingList = Array.isArray(recipe.ing) ? recipe.ing : [];
  if (ingList.some((x) => String(x).toLowerCase() === t)) return true;
  let re = _serverSeasonRegexCache.get(t);
  if (!re) {
    const esc = t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    if (t.endsWith('y') && t.length > 3) {
      const stem = t.slice(0, -1).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      re = new RegExp(`\\b${stem}(?:y|ies)\\b`, 'i');
    } else {
      re = new RegExp(`\\b${esc}(?:e?s)?\\b`, 'i');
    }
    _serverSeasonRegexCache.set(t, re);
  }
  if (re.test(recipe.title || '')) return true;
  return ingList.length > 0 && re.test(ingList.join(' | '));
}

function getSeasonEntry(tax, monthRaw) {
  const cal = (tax && tax.SEASONAL_CALENDAR) || {};
  const mNum = Number.parseInt(String(monthRaw || ''), 10);
  const effective = mNum >= 1 && mNum <= 12 ? mNum : new Date().getUTCMonth() + 1;
  const entry = cal[String(effective)];
  return entry ? { ...entry, monthNum: effective } : null;
}

function filterRecipesFromQuery(recipes, query) {
  if (!recipes.length) return [];
  const tax = getTaxonomy();
  const blogDisplay = tax.BLOG_DISPLAY_MAP || {};
  const { type, tag, cuisine, mood, diet, creator, q, fridge, season, produce } = query;

  const tags = splitCsv(tag);
  const cuisines = splitCsv(cuisine);
  const moods = splitCsv(mood);
  const diets = splitCsv(diet);
  const fridgeItems = splitCsv(fridge).map((s) => s.toLowerCase()).filter(Boolean);
  const creatorClean = (creator || '').toLowerCase().trim();
  const seasonEntry = season ? getSeasonEntry(tax, season) : null;
  const produceClean = String(produce || '').trim().toLowerCase();
  const seasonTargets = seasonEntry
    ? (produceClean ? [produceClean] : (seasonEntry.items || []))
    : [];

  const rawTokens = String(q || '').toLowerCase().trim().split(/\s+/).filter(Boolean);
  const positiveTerms = rawTokens.filter((t) => !t.startsWith('-') && t.length > 0);
  const negativeTerms = rawTokens.filter((t) => t.startsWith('-') && t.length > 1).map((t) => t.slice(1));

  const cuisineBitMask = cuisines.reduce((acc, c) => acc | (tax.CUISINE_BITS[c] || 0), 0);

  const SEASONAL_EVENT_KEYWORDS = {
    thanksgiving: [
      'thanksgiving', 'stuffing', 'gravy', 'cranberry', 'green bean casserole',
      'sweet potato casserole', 'mashed potato', 'pumpkin pie', 'pecan pie',
      'apple pie', 'apple crisp', 'roast', 'wellington', 'seitan roast',
      'butternut', 'brussels sprout', 'cornbread', 'biscuit', 'dinner roll', 'autumn',
    ],
    holiday: [
      'christmas', 'holiday', 'gingerbread', 'peppermint', 'eggnog', 'egg nog',
      'cranberry', 'roast', 'wellington', 'sugar cookie', 'shortbread', 'trifle',
      'yule', 'hot chocolate', 'hot cocoa', 'mulled', 'cinnamon roll', 'stollen',
      'fruit cake', 'fruitcake', 'snickerdoodle', 'latke', 'challah', 'cheesecake',
      'brussels sprout', 'gravy', 'stuffing', 'snowball', 'thumbprint', 'pecan pie',
      'candy cane', 'festive',
    ],
    veganuary: [
      'meal prep', 'make ahead', 'make-ahead', 'freezer', 'sheet pan',
      'one pot', 'one-pot', 'one pan', 'overnight oats', 'chia pudding',
      'buddha bowl', 'grain bowl', 'burrito bowl', 'power bowl', 'quinoa',
      'lentil', 'chickpea', 'chili', 'stir fry', 'stir-fry', 'wrap',
      '30-minute', '20-minute', '15-minute', 'weeknight', 'high protein',
    ],
  };

  let results = recipes.filter((r) => {
    const { m, cz } = computeMasksForServer(r, tax);
    if (type === 'trending' && !r.is_trending) return false;
    if (type === 'meal' && !(m & MASK_MEAL)) return false;
    if (type === 'sweet' && !(m & MASK_SWEET)) return false;
    if (type === 'snack' && !(m & MASK_SNACK)) return false;
    if (type === 'travel' && !(m & MASK_TRAVEL)) return false;
    if (type && SEASONAL_EVENT_KEYWORDS[type]) {
      const tLow = (r.title || '').toLowerCase().replace(/-/g, ' ');
      const kws = SEASONAL_EVENT_KEYWORDS[type];
      let matchedEvent = kws.some((k) => tLow.includes(k));
      if (!matchedEvent && type === 'veganuary') {
        const rTags = r.special_tags || [];
        if ((m & MASK_PROTEIN) && (m & MASK_MEAL) && (rTags.includes('Easy') || rTags.includes('WFPB'))) {
          matchedEvent = true;
        }
      }
      if (!matchedEvent) return false;
    }

    if (tags.length > 0) {
      const rTags = r.special_tags || [];
      const matchesAllTags = tags.every((t) => {
        if (t === 'Protein') return Boolean(m & MASK_PROTEIN);
        if (t === 'Travel') return Boolean(m & MASK_TRAVEL);
        return rTags.includes(t);
      });
      if (!matchesAllTags) return false;
    }

    if (diets.length > 0) {
      const matchesAllDiets = diets.every((d) => {
        if (d === 'Nut Free') return !(m & MASK_HAS_NUT);
        if (d === 'Soy Free') return !(m & MASK_HAS_SOY);
        return true;
      });
      if (!matchesAllDiets) return false;
    }

    if (cuisineBitMask && !(cz & cuisineBitMask)) return false;

    if (moods.length > 0) {
      const matchesMood = moods.some((md) => {
        if (md === 'Fresh') return Boolean(m & MASK_FRESH);
        if (md === 'Comfort') return Boolean(m & MASK_COMFORT);
        if (md === 'Impress') return Boolean(m & MASK_IMPRESS);
        if (md === 'Cozy') return Boolean(m & MASK_COZY);
        if (md === 'Travel') return Boolean(m & MASK_TRAVEL);
        return false;
      });
      if (!matchesMood) return false;
    }

    if (creatorClean) {
      const rawBlog = (r.blog_name || '').toLowerCase();
      const dispBlog = (blogDisplay[r.blog_name] || r.blog_name || '').toLowerCase();
      if (rawBlog !== creatorClean && dispBlog !== creatorClean && !rawBlog.includes(creatorClean)) {
        return false;
      }
    }

    if (positiveTerms.length > 0 || negativeTerms.length > 0) {
      const dispBlog = blogDisplay[r.blog_name] || r.blog_name || '';
      const haystack = `${r.title || ''} ${r.blog_name || ''} ${dispBlog} ${(r.special_tags || []).join(' ')} ${(r.ing || []).join(' ')}`.toLowerCase();
      if (negativeTerms.some((term) => haystack.includes(term))) return false;
      if (!positiveTerms.every((term) => haystack.includes(term))) return false;
    }

    if (seasonTargets.length > 0) {
      if (!seasonTargets.some((it) => recipeMatchesSeasonItem(r, it))) return false;
    }

    return true;
  });

  if (fridgeItems.length > 0) {
    const withMatches = [];
    for (let i = 0; i < results.length; i++) {
      const r = results[i];
      const matchedIngs = fridgeItems.filter((item) => recipeMatchesPantryItem(r, item));
      if (matchedIngs.length > 0) {
        withMatches.push({ r, idx: i, count: matchedIngs.length, matchedIngs });
      }
    }
    withMatches.sort((a, b) => b.count - a.count || (b.r.trending_score || 0) - (a.r.trending_score || 0) || a.idx - b.idx);
    return withMatches.map((x) => ({ ...x.r, fridge_matches: x.matchedIngs }));
  }

  if (seasonTargets.length > 0 && !produceClean && positiveTerms.length === 0 && type !== 'trending') {
    const scoredSeason = results.map((r, idx) => {
      const hits = seasonTargets.filter((it) => recipeMatchesSeasonItem(r, it));
      return { r, idx, count: hits.length };
    });
    scoredSeason.sort((a, b) => b.count - a.count || (b.r.trending_score || 0) - (a.r.trending_score || 0) || a.idx - b.idx);
    results = scoredSeason.map((x) => x.r);
  }

  if (type === 'trending') {
    results = [...results]
      .sort((a, b) => (b.trending_score || 0) - (a.trending_score || 0) || String(b.date || '').localeCompare(String(a.date || '')))
      .slice(0, 7);
  } else if (positiveTerms.length > 0 && query.sort !== 'newest') {
    const phrase = positiveTerms.join(' ');
    const scored = results.map((r, idx) => {
      const title = (r.title || '').toLowerCase().replace(/-/g, ' ');
      const dispBlog = (blogDisplay[r.blog_name] || r.blog_name || '').toLowerCase().replace(/-/g, ' ');
      const ingText = Array.isArray(r.ing) ? r.ing.join(' ').toLowerCase() : '';
      let score = 0;
      if (title === phrase) score += 1000;
      else if (title.startsWith(phrase)) score += 600;
      else if (title.includes(phrase)) score += 420;
      const titleWords = title.split(/\s+/).filter(Boolean);
      let exactWordHits = 0;
      let partialHits = 0;
      for (const qt of positiveTerms) {
        if (titleWords.includes(qt)) {
          exactWordHits++;
          score += 90;
        } else if (title.includes(qt)) {
          partialHits++;
          score += 45;
        } else if (ingText && ingText.includes(qt)) {
          score += 25;
        }
      }
      if (exactWordHits === positiveTerms.length) score += 220;
      else if (exactWordHits + partialHits === positiveTerms.length) score += 120;
      if (dispBlog === phrase) score += 300;
      else if (dispBlog.includes(phrase)) score += 100;
      if (r.is_trending) score += 25;
      if (r.trending_score) score += Math.min(35, r.trending_score * 3);
      return { r, idx, score };
    });
    scored.sort((a, b) => b.score - a.score || a.idx - b.idx);
    results = scored.map((x) => x.r);
  }
  return results;
}

function pickPreviewRecipe(query) {
  const recipes = getRecipesForMeta();
  if (!recipes.length) return null;
  if (query && query.similar) {
    const simId = String(query.similar).trim();
    const simVid = getVideosForMeta().find((v) => v.id === simId);
    if (simVid) {
      const matchedRec = findMatchedRecipeForVideo(simVid);
      const simTarget = matchedRec || {
        title: simVid.title,
        blog_name: simVid.creator,
        link: simVid.recipe_url || '',
        ing: [],
      };
      const simResults = findSimilarRecipesForServer(
        simTarget,
        recipes,
        getTaxonomy(),
        6,
        matchedRec ? 24 : 18
      );
      const simImg = simResults.find((r) => r.image && r.image.startsWith('http'));
      if (simImg) return simImg;
    }
  }
  const matched = filterRecipesFromQuery(recipes, query);
  return (
    matched.find((r) => r.image && r.image.startsWith('http')) ||
    recipes.find((r) => r.image && r.image.startsWith('http')) ||
    null
  );
}

let cachedSpotlight = { mtime: 0, creator: null };
function getSpotlightCreatorForMeta() {
  try {
    const spPath = path.join(__dirname, 'spotlight.json');
    if (!fs.existsSync(spPath)) return null;
    const stat = fs.statSync(spPath);
    if (stat.mtimeMs !== cachedSpotlight.mtime) {
      const payload = JSON.parse(fs.readFileSync(spPath, 'utf-8'));
      cachedSpotlight = {
        mtime: stat.mtimeMs,
        creator: payload && payload.creator && payload.creator.slug && payload.creator.name ? payload.creator : null,
      };
    }
    return cachedSpotlight.creator;
  } catch {
    return null;
  }
}

// Serve homepage with dynamic OpenGraph / Twitter preview tags when filtered or shared
app.get(['/', '/index.html'], (req, res, next) => {
  try {
    const { type, tag, cuisine, mood, diet, creator, q, collection, fridge, plan, view, season, produce, similar } = req.query;
    if (plan || view === 'plan') {
      const target = plan ? `/meal-plan/?plan=${encodeURIComponent(String(plan))}` : '/meal-plan/';
      return res.redirect(302, target);
    }
    let html = getIndexHtmlTemplate();
    const spotCreator = getSpotlightCreatorForMeta();
    if (spotCreator) {
      html = html
        .replace(
          /(<a\s+href=")[^"]*("\s+id="creatorSpotlightCue")/,
          (_, pre, post) => `${pre}/creators/${encodeURIComponent(spotCreator.slug)}/${post}`
        )
        .replace(
          /(<span[^>]*\sid="creatorSpotlightCueName"[^>]*>)[^<]*(<\/span>)/,
          (_, pre, post) => `${pre}${escHtmlAttr(spotCreator.name)}${post}`
        );
    }
    const hasFilter = Boolean(type || tag || cuisine || mood || diet || creator || q || collection || fridge || season || similar);

    if (hasFilter) {
      let title = 'SearchVeg: Find the Best Vegan Recipes';
      let desc = 'Search thousands of fresh vegan recipes from top plant-based bloggers.';

      if (similar) {
        const simId = String(similar).trim();
        const simVid = getVideosForMeta().find((v) => v.id === simId);
        if (simVid) {
          title = `Recipes Similar to ${simVid.title} | SearchVeg`;
          desc = `Explore 100% vegan recipes similar to "${simVid.title}" by ${simVid.creator} across 100+ plant-based creators.`;
        } else {
          title = 'Similar Vegan Recipes | SearchVeg';
          desc = 'Discover cross-creator plant-based recipes matched by ingredients, cuisine, and dish type on SearchVeg.';
        }
      } else if (collection) {
        title = 'Shared Vegan Recipe Collection | SearchVeg';
        desc = 'Open this curated collection of vegan recipes on SearchVeg and save your favorites.';
      } else if (plan || view === 'plan') {
        title = 'Weekly Vegan Meal Plan | SearchVeg';
        desc = 'Open this shared Monday–Sunday plant-based meal plan on SearchVeg.';
      } else if (fridge) {
        const prettyFridge = String(fridge).split(',').map((s) => s.trim()).filter(Boolean).join(', ');
        title = `Vegan Recipes with ${prettyFridge} | SearchVeg`;
        desc = `Discover plant-based recipes ranked by your fridge ingredients: ${prettyFridge}.`;
      } else if (season) {
        const sEntry = getSeasonEntry(getTaxonomy(), season);
        const mLabel = sEntry ? sEntry.month : 'Seasonal';
        const prodClean = String(produce || '').trim();
        const prodPretty = prodClean.replace(/\b\w/g, (ch) => ch.toUpperCase());
        title = prodPretty
          ? `In Season ${mLabel}: Vegan ${prodPretty} Recipes | SearchVeg`
          : `What's In Season: ${mLabel} Vegan Recipes | SearchVeg`;
        desc = sEntry
          ? `${sEntry.tagline}. Explore peak ${mLabel} seasonal vegan recipes on SearchVeg.`
          : `Explore fresh seasonal vegan recipes on SearchVeg.`;
      } else if (creator) {
        const cleanCreator = String(creator).replace(/ GF$/, '');
        title = `${cleanCreator} Vegan Recipes | SearchVeg`;
        desc = `Browse all indexed plant-based recipes by ${cleanCreator} on SearchVeg.`;
      } else if (q) {
        title = `${q} - Vegan Recipes | SearchVeg`;
        desc = `Discover vegan recipes matching "${q}" across 100+ plant-based creators.`;
      } else if (type === 'trending') {
        title = 'Trending Vegan Recipes | SearchVeg';
        desc = 'The most clicked and saved plant-based recipes on SearchVeg right now.';
      } else if (type === 'meal') {
        title = 'Vegan Dinner & Meal Ideas | SearchVeg';
        desc = 'Savory vegan meals, dinners, and lunch ideas from top plant-based blogs.';
      } else if (type === 'sweet') {
        title = 'Vegan Sweets & Desserts | SearchVeg';
        desc = 'Indulge in dairy-free vegan desserts, cookies, cakes, and treats.';
      } else if (type === 'snack') {
        title = 'Vegan Snacks, Sides & Drinks | SearchVeg';
        desc = 'Discover vegan dips, sauces, sides, breads, snacks, and plant-based drinks.';
      } else if (type === 'travel') {
        title = 'Travel-Friendly Vegan Recipes | SearchVeg';
        desc = 'Portable, packable vegan meals, wraps, sandwiches, bars, and snacks that are easy to eat while travelling.';
      } else if (type === 'holiday') {
        title = 'Vegan Holiday Recipes & Baking | SearchVeg';
        desc = 'Festive plant-based mains, roasts, gingerbread, cookies, and winter holiday recipes.';
      } else if (type === 'thanksgiving') {
        title = 'Vegan Thanksgiving Recipes | SearchVeg';
        desc = 'Plant-based Thanksgiving roasts, stuffing, gravy, sides, and pies from 100+ creators.';
      } else if (type === 'veganuary') {
        title = 'Veganuary & Meal Prep Recipes | SearchVeg';
        desc = 'High-protein meal prep bowls, one-pot dinners, overnight oats, and fresh Veganuary favorites.';
      } else if (cuisine) {
        const primary = String(cuisine).split(',')[0];
        title = `Vegan ${primary} Recipes | SearchVeg`;
        desc = `Explore the best plant-based ${primary} recipes updated daily.`;
      } else if (tag) {
        const primary = String(tag).split(',')[0];
        if (primary === 'Travel') {
          title = 'Travel-Friendly Vegan Recipes | SearchVeg';
          desc = 'Portable, packable vegan meals, wraps, sandwiches, bars, and snacks that are easy to eat while travelling.';
        } else {
          title = `${primary} Vegan Recipes | SearchVeg`;
          desc = `Top ${primary} vegan recipes curated daily across 100+ creators.`;
        }
      } else if (diet) {
        const primary = String(diet).split(',')[0];
        title = `${primary} Vegan Recipes | SearchVeg`;
        desc = `Discover ${primary.toLowerCase()} plant-based recipes indexed by title and ingredients.`;
      } else if (mood) {
        const primary = String(mood).split(',')[0];
        title = `${primary} Vegan Recipes | SearchVeg`;
        desc = `Curated ${primary.toLowerCase()} vegan dishes for every craving.`;
      }

      let canonicalPath = '';
      let shouldNoIndex = false;
      if (similar || collection || plan || view === 'plan' || view === 'saved' || view === 'recent' || fridge || q) {
        shouldNoIndex = true;
      } else if (creator) {
        canonicalPath = `?creator=${encodeURIComponent(String(creator))}`;
      } else if (type) {
        canonicalPath = `?type=${encodeURIComponent(String(type))}`;
      } else if (cuisine) {
        canonicalPath = `?cuisine=${encodeURIComponent(String(cuisine).split(',')[0])}`;
      } else if (tag) {
        canonicalPath = `?tag=${encodeURIComponent(String(tag).split(',')[0])}`;
      } else if (diet) {
        canonicalPath = `?diet=${encodeURIComponent(String(diet).split(',')[0])}`;
      } else if (mood) {
        canonicalPath = `?mood=${encodeURIComponent(String(mood).split(',')[0])}`;
      } else if (season) {
        const prodClean = String(produce || '').trim();
        canonicalPath = `?season=${encodeURIComponent(String(season))}${prodClean ? `&produce=${encodeURIComponent(prodClean)}` : ''}`;
      }

      const preview = pickPreviewRecipe(req.query);
      const previewImg = preview ? preview.image : 'https://searchveg.com/default.png';
      const reqPath = req.originalUrl && req.originalUrl !== '/index.html' ? req.originalUrl : '/';
      const shareUrl = `https://searchveg.com${reqPath}`;
      const canonicalUrl = `https://searchveg.com/${canonicalPath}`;
      const robotsContent = shouldNoIndex ? 'noindex, follow' : 'index, follow, max-image-preview:large';

      html = html
        .replace(/<title>[\s\S]*?<\/title>/, () => `<title>${escHtmlAttr(title)}</title>`)
        .replace(
          /(<meta[^>]*id="metaDesc"[^>]*content=")[^"]*("[^>]*>)/,
          (_, pre, post) => `${pre}${escHtmlAttr(desc)}${post}`
        )
        .replace(
          /(<meta[^>]*id="metaRobots"[^>]*content=")[^"]*("[^>]*>)/,
          (_, pre, post) => `${pre}${escHtmlAttr(robotsContent)}${post}`
        )
        .replace(
          /(<link[^>]*id="canonicalLink"[^>]*href=")[^"]*("[^>]*>)/,
          (_, pre, post) => `${pre}${escHtmlAttr(canonicalUrl)}${post}`
        )
        .replace(
          /(<meta[^>]*property="og:title"[^>]*content=")[^"]*("[^>]*>)/,
          (_, pre, post) => `${pre}${escHtmlAttr(title)}${post}`
        )
        .replace(
          /(<meta[^>]*property="og:description"[^>]*content=")[^"]*("[^>]*>)/,
          (_, pre, post) => `${pre}${escHtmlAttr(desc)}${post}`
        )
        .replace(
          /(<meta[^>]*property="og:image"[^>]*content=")[^"]*("[^>]*>)/,
          (_, pre, post) => `${pre}${escHtmlAttr(previewImg)}${post}`
        )
        .replace(
          /(<meta[^>]*property="og:url"[^>]*content=")[^"]*("[^>]*>)/,
          (_, pre, post) => `${pre}${escHtmlAttr(shareUrl)}${post}`
        )
        .replace(
          /(<meta[^>]*name="twitter:title"[^>]*content=")[^"]*("[^>]*>)/,
          (_, pre, post) => `${pre}${escHtmlAttr(title)}${post}`
        )
        .replace(
          /(<meta[^>]*name="twitter:description"[^>]*content=")[^"]*("[^>]*>)/,
          (_, pre, post) => `${pre}${escHtmlAttr(desc)}${post}`
        )
        .replace(
          /(<meta[^>]*name="twitter:image"[^>]*content=")[^"]*("[^>]*>)/,
          (_, pre, post) => `${pre}${escHtmlAttr(previewImg)}${post}`
        );
    }

    res.type('html').send(html);
  } catch (err) {
    next(err);
  }
});

// Deterministic 8-char recipe URL hash (matches /match/match.js identically)
function normalizeLinkForMatchHash(link) {
  try {
    const u = new URL(String(link || ''));
    const host = u.hostname.replace(/^www\./i, '').toLowerCase();
    const p = u.pathname.replace(/\/+$/, '').toLowerCase();
    return host + p;
  } catch {
    return String(link || '').trim().toLowerCase().replace(/^https?:\/\/(www\.)?/, '').replace(/\/+$/, '');
  }
}

function hashRecipeLinkForMatch(link) {
  const str = normalizeLinkForMatchHash(link);
  let h1 = 0x811c9dc5;
  let h2 = 5381;
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193) >>> 0;
    h2 = ((h2 << 5) + h2 + ch) >>> 0;
  }
  const p1 = h1.toString(36).padStart(7, '0').slice(-4);
  const p2 = h2.toString(36).padStart(7, '0').slice(-4);
  return p1 + p2;
}

function parseMatchMaskBigInt(raw) {
  if (typeof raw === 'bigint') return raw >= 0n ? raw : 0n;
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    return BigInt(raw >>> 0);
  }
  const str = String(raw || '').trim().toLowerCase();
  if (!str || !/^[0-9a-z]+$/.test(str) || str.length > 20) return 0n;
  let acc = 0n;
  for (let i = 0; i < str.length; i++) {
    acc = acc * 36n + BigInt(parseInt(str[i], 36));
  }
  return acc;
}

function decodeDinnerMatchToken(token) {
  try {
    if (!token || typeof token !== 'string' || token.length > 4000) return null;
    const norm = token.replace(/-/g, '+').replace(/_/g, '/');
    const pad = norm.length % 4 === 0 ? '' : '='.repeat(4 - (norm.length % 4));
    const json = Buffer.from(norm + pad, 'base64').toString('utf-8');
    const obj = JSON.parse(json);
    if (!obj || obj.v !== 1 || !Array.isArray(obj.d) || !obj.d.length || obj.d.length > 80) return null;
    if (!Array.isArray(obj.p) || !obj.p.length) return null;
    const names = Array.isArray(obj.n) ? obj.n.map((x) => String(x || '').trim().slice(0, 24)) : [];
    const masks = obj.p.map((x) => parseMatchMaskBigInt(x));
    return {
      v: 1,
      n: names,
      f: String(obj.f || '').trim().slice(0, 60),
      d: obj.d.map((h) => String(h || '').trim().slice(0, 12)),
      p: masks,
    };
  } catch {
    return null;
  }
}

function countMatchBits(mask, len) {
  const m = typeof mask === 'bigint' ? mask : parseMatchMaskBigInt(mask);
  let c = 0;
  for (let i = 0; i < len; i++) {
    if ((m & (1n << BigInt(i))) !== 0n) c++;
  }
  return c;
}

function replacePageOgTags(html, { title, desc, image, url, robots }) {
  let out = html
    .replace(/<title>[\s\S]*?<\/title>/, () => `<title>${escHtmlAttr(title)}</title>`)
    .replace(/(<meta[^>]*id="metaDesc"[^>]*content=")[^"]*("[^>]*>)/, (_, pre, post) => `${pre}${escHtmlAttr(desc)}${post}`)
    .replace(/(<meta[^>]*property="og:title"[^>]*content=")[^"]*("[^>]*>)/, (_, pre, post) => `${pre}${escHtmlAttr(title)}${post}`)
    .replace(/(<meta[^>]*property="og:description"[^>]*content=")[^"]*("[^>]*>)/, (_, pre, post) => `${pre}${escHtmlAttr(desc)}${post}`)
    .replace(/(<meta[^>]*property="og:image"[^>]*content=")[^"]*("[^>]*>)/, (_, pre, post) => `${pre}${escHtmlAttr(image)}${post}`)
    .replace(/(<meta[^>]*property="og:url"[^>]*content=")[^"]*("[^>]*>)/, (_, pre, post) => `${pre}${escHtmlAttr(url)}${post}`)
    .replace(/(<meta[^>]*name="twitter:title"[^>]*content=")[^"]*("[^>]*>)/, (_, pre, post) => `${pre}${escHtmlAttr(title)}${post}`)
    .replace(/(<meta[^>]*name="twitter:description"[^>]*content=")[^"]*("[^>]*>)/, (_, pre, post) => `${pre}${escHtmlAttr(desc)}${post}`)
    .replace(/(<meta[^>]*name="twitter:image"[^>]*content=")[^"]*("[^>]*>)/, (_, pre, post) => `${pre}${escHtmlAttr(image)}${post}`);
  if (robots) {
    out = out.replace(/(<meta[^>]*id="metaRobots"[^>]*content=")[^"]*("[^>]*>)/, (_, pre, post) => `${pre}${escHtmlAttr(robots)}${post}`);
  }
  return out;
}

// ==========================================================================
// Meal Match Live Rooms & Web Push Notifications
// ==========================================================================
const MATCH_ROOMS_FILE = path.join(__dirname, '.match_rooms.json');
const MATCH_VAPID_FILE = path.join(__dirname, '.match_vapid.json');
const MATCH_ROOM_TTL_MS = 14 * 24 * 60 * 60 * 1000;
const MATCH_MAX_ROOMS = 1000;
const matchRoomRateMap = new Map();
let matchRoomsCache = null;

function initMatchVapidKeys() {
  const subject = String(process.env.VAPID_SUBJECT || 'mailto:hello@searchveg.com').trim();
  const envPub = String(process.env.VAPID_PUBLIC_KEY || '').trim();
  const envPriv = String(process.env.VAPID_PRIVATE_KEY || '').trim();
  let keys = null;

  if (envPub && envPriv) {
    keys = { publicKey: envPub, privateKey: envPriv };
  } else {
    try {
      if (fs.existsSync(MATCH_VAPID_FILE)) {
        const parsed = JSON.parse(fs.readFileSync(MATCH_VAPID_FILE, 'utf-8'));
        if (parsed && typeof parsed.publicKey === 'string' && typeof parsed.privateKey === 'string') {
          keys = { publicKey: parsed.publicKey, privateKey: parsed.privateKey };
        }
      }
    } catch {}
    if (!keys) {
      keys = webpush.generateVAPIDKeys();
      try {
        fs.writeFileSync(MATCH_VAPID_FILE, JSON.stringify(keys), { mode: 0o600 });
      } catch {}
    }
  }
  try {
    webpush.setVapidDetails(subject, keys.publicKey, keys.privateKey);
  } catch (err) {
    console.warn('Web Push VAPID init warning:', err && err.message ? err.message : err);
  }
  return keys;
}

const MATCH_VAPID_KEYS = initMatchVapidKeys();

function checkMatchRateLimit(req, bucket, limitPerMin) {
  const now = Date.now();
  const ip = String(req.ip || req.socket?.remoteAddress || 'unknown');
  const key = `${bucket}:${ip}`;
  const recent = (matchRoomRateMap.get(key) || []).filter((ts) => now - ts < 60 * 1000);
  if (recent.length >= limitPerMin) return false;
  recent.push(now);
  matchRoomRateMap.set(key, recent);
  if (matchRoomRateMap.size > 2000) {
    for (const [k, arr] of matchRoomRateMap.entries()) {
      const kept = arr.filter((ts) => now - ts < 60 * 1000);
      if (kept.length) matchRoomRateMap.set(k, kept);
      else matchRoomRateMap.delete(k);
    }
  }
  return true;
}

function loadMatchRoomsMap() {
  if (matchRoomsCache) return matchRoomsCache;
  const map = new Map();
  const now = Date.now();
  try {
    if (fs.existsSync(MATCH_ROOMS_FILE)) {
      const raw = JSON.parse(fs.readFileSync(MATCH_ROOMS_FILE, 'utf-8'));
      const list = Array.isArray(raw) ? raw : [];
      for (const room of list) {
        if (!room || typeof room.id !== 'string' || !/^[A-Za-z0-9_-]{6,24}$/.test(room.id)) continue;
        if (now - Number(room.updatedAt || room.createdAt || 0) > MATCH_ROOM_TTL_MS) continue;
        map.set(room.id, room);
      }
    }
  } catch {}
  matchRoomsCache = map;
  return map;
}

function persistMatchRoomsMap() {
  const map = loadMatchRoomsMap();
  const now = Date.now();
  const entries = [];
  for (const [id, room] of map.entries()) {
    if (now - Number(room.updatedAt || room.createdAt || 0) > MATCH_ROOM_TTL_MS) {
      map.delete(id);
      continue;
    }
    entries.push(room);
  }
  entries.sort((a, b) => Number(b.updatedAt || 0) - Number(a.updatedAt || 0));
  if (entries.length > MATCH_MAX_ROOMS) {
    for (const drop of entries.slice(MATCH_MAX_ROOMS)) {
      map.delete(drop.id);
    }
  }
  try {
    fs.writeFileSync(MATCH_ROOMS_FILE, JSON.stringify(entries.slice(0, MATCH_MAX_ROOMS)), { mode: 0o600 });
  } catch {}
}

function getPublicMatchRoomView(room) {
  return {
    id: room.id,
    filterLabel: room.filterLabel,
    hashes: room.hashes,
    players: room.players.map((p) => ({ name: p.name, mask: p.mask })),
    updatedAt: room.updatedAt,
  };
}

function computeRoomSharedCount(room) {
  const total = Array.isArray(room.hashes) ? room.hashes.length : 0;
  if (!total || !Array.isArray(room.players) || room.players.length < 2) return 0;
  const fullMask = (1n << BigInt(total)) - 1n;
  const sharedMask = room.players.reduce((acc, p) => acc & parseMatchMaskBigInt(p.mask), fullMask);
  return countMatchBits(sharedMask, total);
}

function isValidPushSubscription(sub) {
  if (!sub || typeof sub !== 'object') return false;
  const endpoint = typeof sub.endpoint === 'string' ? sub.endpoint.trim() : '';
  if (!endpoint || endpoint.length > 2048) return false;
  try {
    const u = new URL(endpoint);
    if (u.protocol !== 'https:') return false;
    const h = u.hostname.toLowerCase();
    if (
      h === 'localhost' ||
      h === '127.0.0.1' ||
      h === '::1' ||
      h === '169.254.169.254' ||
      /^10\./.test(h) ||
      /^192\.168\./.test(h) ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(h)
    ) {
      return false;
    }
  } catch {
    return false;
  }
  const keys = sub.keys && typeof sub.keys === 'object' ? sub.keys : null;
  if (!keys) return false;
  const p256dh = typeof keys.p256dh === 'string' ? keys.p256dh.trim() : '';
  const auth = typeof keys.auth === 'string' ? keys.auth.trim() : '';
  return p256dh.length >= 16 && p256dh.length <= 256 && auth.length >= 8 && auth.length <= 128;
}

app.get('/api/match/push-key', (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.json({ publicKey: MATCH_VAPID_KEYS.publicKey });
});

app.post('/api/match/rooms', (req, res) => {
  if (!checkMatchRateLimit(req, 'create', 20)) {
    return res.status(429).json({ error: 'Too many rooms created recently. Please wait a moment.' });
  }
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const rawHashes = Array.isArray(body.hashes) ? body.hashes : [];
  if (!rawHashes.length || rawHashes.length > 80) {
    return res.status(400).json({ error: 'Deck hashes must have between 1 and 80 recipes.' });
  }
  const hashes = [];
  for (const h of rawHashes) {
    const clean = String(h || '').trim().toLowerCase();
    if (!/^[0-9a-z]{4,12}$/.test(clean)) {
      return res.status(400).json({ error: 'Invalid recipe hash in deck.' });
    }
    hashes.push(clean);
  }
  const playerName = String(body.playerName || 'Player 1').trim().slice(0, 24) || 'Player 1';
  const rawMask = String(body.mask || '0').trim().toLowerCase();
  if (!/^[0-9a-z]{1,20}$/.test(rawMask)) {
    return res.status(400).json({ error: 'Invalid vote mask.' });
  }
  const mask = parseMatchMaskBigInt(rawMask).toString(36);
  const filterLabel = String(body.filterLabel || 'All Vegan').trim().slice(0, 60) || 'All Vegan';

  const map = loadMatchRoomsMap();
  let roomId = '';
  for (let i = 0; i < 6; i++) {
    const candidate = crypto.randomBytes(6).toString('base64url');
    if (!map.has(candidate)) {
      roomId = candidate;
      break;
    }
  }
  if (!roomId) return res.status(500).json({ error: 'Unable to allocate room ID.' });

  const hostSecret = crypto.randomBytes(16).toString('base64url');
  const hostSecretHash = crypto.createHash('sha256').update(hostSecret).digest('hex');
  const now = Date.now();
  const room = {
    id: roomId,
    hostSecretHash,
    filterLabel,
    hashes,
    players: [{ name: playerName, mask }],
    subscriptions: [],
    createdAt: now,
    updatedAt: now,
  };
  map.set(roomId, room);
  persistMatchRoomsMap();

  res.setHeader('Cache-Control', 'no-store');
  return res.status(201).json({
    ...getPublicMatchRoomView(room),
    hostSecret,
  });
});

app.get('/api/match/rooms/status', (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const rawIds = String(req.query && req.query.ids ? req.query.ids : '')
    .split(',')
    .map((s) => s.trim())
    .filter((s) => /^[A-Za-z0-9_-]{6,24}$/.test(s))
    .slice(0, 10);
  const map = loadMatchRoomsMap();
  const out = [];
  for (const id of rawIds) {
    const room = map.get(id);
    if (!room) continue;
    out.push({
      id: room.id,
      playerCount: room.players.length,
      names: room.players.map((p) => p.name),
      sharedCount: computeRoomSharedCount(room),
      updatedAt: room.updatedAt,
    });
  }
  return res.json({ rooms: out });
});

app.get('/api/match/rooms/:id', (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const id = String(req.params.id || '').trim();
  if (!/^[A-Za-z0-9_-]{6,24}$/.test(id)) {
    return res.status(400).json({ error: 'Invalid room ID.' });
  }
  const map = loadMatchRoomsMap();
  const room = map.get(id);
  if (!room) {
    return res.status(404).json({ error: 'Meal Match room not found or expired.' });
  }
  return res.json(getPublicMatchRoomView(room));
});

app.post('/api/match/rooms/:id/subscribe', (req, res) => {
  if (!checkMatchRateLimit(req, 'sub', 40)) {
    return res.status(429).json({ error: 'Too many requests.' });
  }
  const id = String(req.params.id || '').trim();
  if (!/^[A-Za-z0-9_-]{6,24}$/.test(id)) {
    return res.status(400).json({ error: 'Invalid room ID.' });
  }
  const map = loadMatchRoomsMap();
  const room = map.get(id);
  if (!room) {
    return res.status(404).json({ error: 'Meal Match room not found.' });
  }
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const hostSecret = typeof body.hostSecret === 'string' ? body.hostSecret.trim() : '';
  if (!hostSecret) {
    return res.status(403).json({ error: 'Missing host verification.' });
  }
  const providedBuf = Buffer.from(crypto.createHash('sha256').update(hostSecret).digest('hex'), 'utf-8');
  const expectedBuf = Buffer.from(String(room.hostSecretHash || ''), 'utf-8');
  if (providedBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(providedBuf, expectedBuf)) {
    return res.status(403).json({ error: 'Invalid host verification.' });
  }
  const sub = body.subscription;
  if (!isValidPushSubscription(sub)) {
    return res.status(400).json({ error: 'Invalid push subscription.' });
  }
  const cleanSub = {
    endpoint: sub.endpoint.trim(),
    expirationTime: sub.expirationTime ?? null,
    keys: {
      p256dh: sub.keys.p256dh.trim(),
      auth: sub.keys.auth.trim(),
    },
  };
  room.subscriptions = (Array.isArray(room.subscriptions) ? room.subscriptions : [])
    .filter((s) => s && s.endpoint !== cleanSub.endpoint)
    .slice(0, 4);
  room.subscriptions.push(cleanSub);
  room.updatedAt = Date.now();
  persistMatchRoomsMap();
  return res.json({ ok: true });
});

app.post('/api/match/rooms/:id/votes', async (req, res) => {
  if (!checkMatchRateLimit(req, 'votes', 40)) {
    return res.status(429).json({ error: 'Too many requests.' });
  }
  const id = String(req.params.id || '').trim();
  if (!/^[A-Za-z0-9_-]{6,24}$/.test(id)) {
    return res.status(400).json({ error: 'Invalid room ID.' });
  }
  const map = loadMatchRoomsMap();
  const room = map.get(id);
  if (!room) {
    return res.status(404).json({ error: 'Meal Match room not found.' });
  }
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const playerName = String(body.playerName || `Player ${room.players.length + 1}`).trim().slice(0, 24) || `Player ${room.players.length + 1}`;
  const rawMask = String(body.mask || '0').trim().toLowerCase();
  if (!/^[0-9a-z]{1,20}$/.test(rawMask)) {
    return res.status(400).json({ error: 'Invalid vote mask.' });
  }
  const mask = parseMatchMaskBigInt(rawMask).toString(36);

  const already = room.players.some(
    (p) => p.name.toLowerCase() === playerName.toLowerCase() && p.mask === mask
  );
  let added = false;
  if (!already && room.players.length < 25) {
    room.players.push({ name: playerName, mask });
    room.updatedAt = Date.now();
    added = true;
    persistMatchRoomsMap();
  }

  const sharedCount = computeRoomSharedCount(room);

  if (added && room.players.length >= 2 && Array.isArray(room.subscriptions) && room.subscriptions.length > 0) {
    const pushPayload = JSON.stringify({
      title: '🍽️ Meal Match ready!',
      body:
        sharedCount > 0
          ? `${playerName} finished swiping — ${sharedCount} ${sharedCount === 1 ? 'match' : 'matches'} ready! Tap to review.`
          : `${playerName} finished swiping Meal Match! Tap to review picks.`,
      url: `/match/?r=${encodeURIComponent(room.id)}`,
      roomId: room.id,
    });
    const deadEndpoints = new Set();
    await Promise.allSettled(
      room.subscriptions.map(async (sub) => {
        try {
          await webpush.sendNotification(sub, pushPayload, { TTL: 86400 });
        } catch (err) {
          if (err && (err.statusCode === 404 || err.statusCode === 410)) {
            deadEndpoints.add(sub.endpoint);
          }
        }
      })
    );
    if (deadEndpoints.size > 0) {
      room.subscriptions = room.subscriptions.filter((s) => s && !deadEndpoints.has(s.endpoint));
      persistMatchRoomsMap();
    }
  }

  res.setHeader('Cache-Control', 'no-store');
  return res.json({
    ...getPublicMatchRoomView(room),
    added,
    sharedCount,
  });
});

// Serve Meal Match with rich dynamic OpenGraph preview cards when ?g=<token> or ?r=<roomId> is shared
app.get(['/match', '/match/', '/match/index.html'], (req, res, next) => {
  try {
    const filePath = path.join(__dirname, 'match', 'index.html');
    if (!fs.existsSync(filePath)) return next();
    let html = fs.readFileSync(filePath, 'utf-8');
    const token = req.query && req.query.g ? String(req.query.g) : '';
    const roomId = req.query && req.query.r ? String(req.query.r).trim() : '';
    const room = /^[A-Za-z0-9_-]{6,24}$/.test(roomId) ? loadMatchRoomsMap().get(roomId) : null;
    let decoded = token ? decodeDinnerMatchToken(token) : null;
    if (room && (!decoded || room.players.length > decoded.p.length)) {
      decoded = {
        v: 1,
        n: room.players.map((p) => p.name),
        f: room.filterLabel,
        d: room.hashes,
        p: room.players.map((p) => parseMatchMaskBigInt(p.mask)),
      };
    }
    if (decoded) {
      const total = decoded.d.length;
      const rawFilterParts = String(decoded.f || '')
        .split('·')
        .map((s) => s.trim())
        .filter((s) => s && s.toLowerCase() !== 'videos' && !/^\+\d+$/.test(s));
      let courseNoun = total === 1 ? 'vegan recipe' : 'vegan recipes';
      let restParts = rawFilterParts;
      if (rawFilterParts.length > 0) {
        const first = rawFilterParts[0].toLowerCase();
        if (first === 'dinners' || first === 'dinner') {
          courseNoun = total === 1 ? 'vegan dinner' : 'vegan dinners';
          restParts = rawFilterParts.slice(1);
        } else if (first === 'sweets' || first === 'sweet') {
          courseNoun = total === 1 ? 'vegan sweet' : 'vegan sweets';
          restParts = rawFilterParts.slice(1);
        } else if (first === 'snacks' || first === 'snack') {
          courseNoun = total === 1 ? 'vegan snack' : 'vegan snacks';
          restParts = rawFilterParts.slice(1);
        } else if (first === 'all vegan' || first === 'vegan recipes' || first === 'everything') {
          courseNoun = total === 1 ? 'vegan recipe' : 'vegan recipes';
          restParts = rawFilterParts.slice(1);
        }
      }
      const cuisineSet = new Set(['italian', 'mexican', 'asian', 'indian', 'mediterranean', 'middle eastern', 'american']);
      const modMap = {
        easy: 'easy',
        'high protein': 'high-protein',
        protein: 'high-protein',
        budget: 'budget',
        gf: 'gluten-free',
        wfpb: 'WFPB',
        'nut free': 'nut-free',
        'soy free': 'soy-free',
        comfort: 'comfort',
        cozy: 'cozy',
        fresh: 'fresh',
        travel: 'travel-friendly',
        'travel-friendly': 'travel-friendly',
      };
      const adjs = [];
      const cuis = [];
      for (const item of restParts) {
        const cleaned = item.replace(/\s*\+\d+$/, '').trim();
        if (!cleaned) continue;
        const low = cleaned.toLowerCase();
        if (cuisineSet.has(low)) cuis.push(cleaned);
        else if (modMap[low]) adjs.push(modMap[low]);
        else adjs.push(cleaned.toLowerCase());
      }
      const mods = [...adjs, ...cuis].slice(0, 2);
      const deckPhrase = `${total} ${mods.length ? `${mods.join(' ')} ` : ''}${courseNoun}`;

      let title = 'Play Meal Match | SearchVeg';
      let desc = `Swipe left or right on ${deckPhrase} to see what you match on!`;
      if (decoded.p.length === 1) {
        const host = decoded.n[0] || 'Someone';
        const yesCount = countMatchBits(decoded.p[0], total);
        title = `${host} invited you to Play Meal Match (${yesCount}/${total} YES) | SearchVeg`;
        desc = `Play Meal Match on SearchVeg! ${host} swiped ${deckPhrase} and said YES to ${yesCount}. Swipe left or right to see what you match on.`;
      } else {
        const names = decoded.p.map((_, idx) => decoded.n[idx] || `Player ${idx + 1}`).join(' & ');
        const fullMask = (1n << BigInt(total)) - 1n;
        const sharedMask = decoded.p.reduce((acc, m) => acc & m, fullMask);
        const sharedCount = countMatchBits(sharedMask, total);
        title = `Meal Match: ${names} (${sharedCount} ${sharedCount === 1 ? 'Match' : 'Matches'}) | SearchVeg`;
        desc = `${names} swiped ${deckPhrase} — ${sharedCount} ${sharedCount === 1 ? 'match' : 'matches'}! Open to view results, add to your Meal Plan, or swipe to add your vote.`;
      }
      let previewImg = 'https://searchveg.com/default.png';
      const firstHash = decoded.d[0];
      if (firstHash) {
        const matchedRec = getRecipesForMeta().find(
          (r) => r && r.link && r.image && r.image.startsWith('http') && hashRecipeLinkForMatch(r.link) === firstHash
        );
        if (matchedRec) {
          previewImg = matchedRec.image;
        } else {
          const matchedVid = getVideosForMeta().find(
            (v) => v && v.id && hashRecipeLinkForMatch(`https://searchveg.com/watch/${String(v.id).trim()}`) === firstHash
          );
          if (matchedVid) {
            previewImg = matchedVid.thumb || `https://i.ytimg.com/vi/${String(matchedVid.id).trim()}/hqdefault.jpg`;
          }
        }
      }
      const shareMetaUrl = token
        ? `https://searchveg.com/match/?g=${encodeURIComponent(token)}${room ? `&r=${encodeURIComponent(room.id)}` : ''}`
        : `https://searchveg.com/match/?r=${encodeURIComponent(room.id)}`;
      html = replacePageOgTags(html, {
        title,
        desc,
        image: previewImg,
        url: shareMetaUrl,
        robots: 'noindex, follow',
      });
    }
    res.type('html').send(html);
  } catch (err) {
    next(err);
  }
});

// Serve dedicated Meal Planner with dynamic OpenGraph preview when ?plan=<token> is shared
app.get(['/meal-plan', '/meal-plan/', '/meal-plan/index.html'], (req, res, next) => {
  try {
    const filePath = path.join(__dirname, 'meal-plan', 'index.html');
    if (!fs.existsSync(filePath)) return next();
    let html = fs.readFileSync(filePath, 'utf-8');
    const token = req.query && req.query.plan ? String(req.query.plan) : '';
    if (token) {
      let title = 'Shared Weekly Vegan Meal Plan | SearchVeg';
      let desc = 'Open this Monday–Sunday plant-based meal plan and auto-grouped grocery checklist on SearchVeg.';
      let previewImg = 'https://searchveg.com/default.png';
      try {
        const norm = token.replace(/-/g, '+').replace(/_/g, '/');
        const pad = norm.length % 4 === 0 ? '' : '='.repeat(4 - (norm.length % 4));
        const parsed = JSON.parse(Buffer.from(norm + pad, 'base64').toString('utf-8'));
        if (parsed && typeof parsed === 'object') {
          const allLinks = Object.values(parsed).flat().filter((x) => typeof x === 'string');
          if (allLinks.length > 0) {
            title = `Shared Weekly Vegan Meal Plan (${allLinks.length} ${allLinks.length === 1 ? 'meal' : 'meals'}) | SearchVeg`;
            desc = `View this ${allLinks.length}-meal Monday–Sunday vegan menu and aisle-grouped grocery list on SearchVeg.`;
            const firstRec = getRecipesForMeta().find((r) => r && r.link === allLinks[0] && r.image && r.image.startsWith('http'));
            if (firstRec) previewImg = firstRec.image;
          }
        }
      } catch {}
      html = replacePageOgTags(html, {
        title,
        desc,
        image: previewImg,
        url: `https://searchveg.com/meal-plan/?plan=${encodeURIComponent(token)}`,
        robots: 'noindex, follow',
      });
    }
    res.type('html').send(html);
  } catch (err) {
    next(err);
  }
});

function safeJsonLd(obj) {
  return JSON.stringify(obj).replace(/</g, '\\u003c');
}

function makeVideoSlug(video) {
  if (!video) return '';
  if (video.slug) return video.slug;
  const cleaned = String(video.title || '')
    .replace(/#\w+/g, '')
    .replace(/[^a-zA-Z0-9\s-]/g, ' ')
    .toLowerCase();
  const words = cleaned.split(/[\s-]+/).filter(Boolean);
  let base = words.join('-');
  if (base.length > 56) {
    const cut = base.slice(0, 56);
    const lastDash = cut.lastIndexOf('-');
    base = (lastDash > 16 ? cut.slice(0, lastDash) : cut).replace(/-+$/, '');
  }
  if (!base) base = 'vegan-recipe-short';
  return `${base}-${video.id}`;
}

const WATCH_CAT_SLUG_MAP = {
  meals: 'meal',
  desserts: 'sweet',
  sweets: 'sweet',
  'high-protein': 'protein',
  quick: 'quick',
  travel: 'travel',
};

const WATCH_TOPIC_META = {
  tofu: {
    key: 'tofu',
    path: '/watch/tofu/',
    label: 'Tofu Shorts',
    heading: 'Vegan Tofu Recipe Shorts',
    title: 'Vegan Tofu Recipe Shorts — Crispy & Quick Ideas | SearchVeg Watch',
    desc: 'Watch crispy tofu bowls, stir-fries, scrambles, and high-protein vegan tofu recipe Shorts paired with written recipes on SearchVeg.',
    keywords: ['tofu'],
  },
  pasta: {
    key: 'pasta',
    path: '/watch/pasta/',
    label: 'Pasta & Noodles',
    heading: 'Vegan Pasta & Noodle Recipe Shorts',
    title: 'Vegan Pasta & Noodle Recipe Shorts | SearchVeg Watch',
    desc: 'Swipe through creamy vegan pastas, garlic noodles, gnocchi, and 15-minute plant-based noodle Shorts with written recipes.',
    keywords: ['pasta', 'noodle', 'spaghetti', 'mac', 'gnocchi', 'lasagna', 'ravioli'],
  },
  asian: {
    key: 'asian',
    path: '/watch/asian/',
    label: 'Asian Vegan',
    heading: 'Asian Vegan Recipe Shorts',
    title: 'Asian Vegan Recipe Shorts — Noodles, Tofu & Ramen | SearchVeg Watch',
    desc: 'Watch plant-based ramen, dumplings, kimchi, gochujang tofu, Thai curries, and Asian vegan cooking Shorts on SearchVeg.',
    keywords: ['ramen', 'noodle', 'stir fry', 'dumpling', 'kimchi', 'gochujang', 'sesame', 'teriyaki', 'thai', 'miso', 'tofu', 'korean', 'sushi', 'fried rice'],
  },
  mexican: {
    key: 'mexican',
    path: '/watch/mexican/',
    label: 'Mexican Vegan',
    heading: 'Mexican Vegan Recipe Shorts',
    title: 'Mexican Vegan Recipe Shorts — Tacos, Salsa & Bowls | SearchVeg Watch',
    desc: 'Discover 100% plant-based vegan tacos, burritos, quesadillas, chipotle bowls, and salsas in quick vertical cooking Shorts.',
    keywords: ['taco', 'burrito', 'quesadilla', 'salsa', 'guac', 'enchilada', 'chipotle', 'fajita', 'nacho'],
  },
  soup: {
    key: 'soup',
    path: '/watch/soup/',
    label: 'Soups & Stews',
    heading: 'Vegan Soup & Stew Recipe Shorts',
    title: 'Vegan Soup & Stew Recipe Shorts — Cozy Bowls | SearchVeg Watch',
    desc: 'Warm up with cozy vegan soups, ramen broths, lentil stews, and hearty plant-based chili Shorts with direct written recipes.',
    keywords: ['soup', 'stew', 'chili', 'ramen', 'broth', 'chowder'],
  },
  salad: {
    key: 'salad',
    path: '/watch/salad/',
    label: 'Salads & Bowls',
    heading: 'Vegan Salad & Bowl Recipe Shorts',
    title: 'Vegan Salad & Bowl Recipe Shorts — Fresh Meals | SearchVeg Watch',
    desc: 'Swipe through crunchy vegan salads, dense bean bowls, slaws, and vibrant dressings in 60-second plant-based recipe Shorts.',
    keywords: ['salad', 'slaw', 'bowl'],
  },
  chocolate: {
    key: 'chocolate',
    path: '/watch/chocolate/',
    label: 'Chocolate & Baking',
    heading: 'Vegan Chocolate & Dessert Shorts',
    title: 'Vegan Chocolate & Baking Recipe Shorts | SearchVeg Watch',
    desc: 'Watch fudgy vegan brownies, cookies, no-bake truffles, and dairy-free chocolate dessert Shorts with full written recipes.',
    keywords: ['chocolate', 'brownie', 'cocoa', 'fudge', 'truffle', 'tiramisu', 'cookie'],
  },
  potato: {
    key: 'potato',
    path: '/watch/potato/',
    label: 'Potato Recipes',
    heading: 'Vegan Potato Recipe Shorts',
    title: 'Vegan Potato Recipe Shorts — Crispy & Roasted | SearchVeg Watch',
    desc: 'Watch crispy smashed potatoes, fries, gnocchi, sweet potato bowls, and cozy vegan potato recipe Shorts on SearchVeg.',
    keywords: ['potato', 'fries', 'gnocchi', 'hashbrown'],
  },
  chickpea: {
    key: 'chickpea',
    path: '/watch/chickpea/',
    label: 'Chickpea Recipes',
    heading: 'Vegan Chickpea Recipe Shorts',
    title: 'Vegan Chickpea Recipe Shorts — Hummus, Curries & More | SearchVeg Watch',
    desc: 'Explore high-protein vegan chickpea curries, crispy roasted chickpeas, hummus, and falafel Shorts paired with written recipes.',
    keywords: ['chickpea', 'hummus', 'falafel'],
  },
  curry: {
    key: 'curry',
    path: '/watch/curry/',
    label: 'Vegan Curries',
    heading: 'Vegan Curry Recipe Shorts',
    title: 'Vegan Curry Recipe Shorts — Coconut, Lentil & Tofu | SearchVeg Watch',
    desc: 'Watch creamy coconut curries, lentil dal, chickpea tikka, and Thai vegan curry Shorts with written recipes on SearchVeg.',
    keywords: ['curry', 'dal', 'masala', 'tikka', 'korma', 'thai'],
  },
};

function filterVideosByTopic(videos, topicKey) {
  const topic = WATCH_TOPIC_META[topicKey];
  if (!topic) return [];
  return videos.filter((v) => {
    const hay = `${v.title || ''} ${(v.recipe_notes || []).join(' ')}`.toLowerCase();
    return topic.keywords.some((kw) => hay.includes(kw));
  });
}

const WATCH_CAT_META = {
  all: {
    key: 'all',
    path: '/watch/',
    label: 'All Shorts',
    heading: 'Watch 100% Vegan Recipe Shorts',
    title: 'Watch Vegan Recipe Shorts — Plant-Based Video Feed | SearchVeg',
    desc: 'Swipe through 400+ 100% vegan recipe Shorts from top plant-based creators—vertical cooking videos paired with instant written recipes and ingredients.',
  },
  meal: {
    key: 'meal',
    path: '/watch/meals/',
    label: 'Meals & Dinners',
    heading: 'Vegan Meal & Dinner Recipe Shorts',
    title: 'Vegan Meal & Dinner Recipe Shorts | SearchVeg Watch',
    desc: 'Swipe through 100% vegan lunch and dinner recipe Shorts with direct written recipes and ingredients on SearchVeg.',
  },
  sweet: {
    key: 'sweet',
    path: '/watch/desserts/',
    label: 'Desserts & Sweets',
    heading: 'Vegan Dessert & Sweet Recipe Shorts',
    title: 'Vegan Dessert & Sweet Recipe Shorts | SearchVeg Watch',
    desc: 'Watch quick plant-based baking, cookies, cakes, and vegan dessert Shorts with direct written recipe links.',
  },
  protein: {
    key: 'protein',
    path: '/watch/high-protein/',
    label: 'High Protein',
    heading: 'High-Protein Vegan Recipe Shorts',
    title: 'High-Protein Vegan Recipe Shorts | SearchVeg Watch',
    desc: 'Discover high-protein tofu, tempeh, seitan, lentil, and chickpea vegan recipe Shorts on SearchVeg.',
  },
  quick: {
    key: 'quick',
    path: '/watch/quick/',
    label: 'Quick & Easy',
    heading: 'Quick & Easy Vegan Recipe Shorts',
    title: 'Quick & Easy Vegan Recipe Shorts | SearchVeg Watch',
    desc: 'Bite-sized 15-minute and 5-ingredient vegan cooking Shorts from top plant-based creators on SearchVeg.',
  },
  travel: {
    key: 'travel',
    path: '/watch/travel/',
    label: 'Travel & On-the-Go',
    heading: 'Travel-Friendly Vegan Recipe Shorts',
    title: 'Travel & On-the-Go Vegan Recipe Shorts | SearchVeg Watch',
    desc: 'Watch portable vegan wraps, sandwiches, bars, snacks, and packable recipes easy to eat while travelling on SearchVeg.',
  },
};

function findMatchedRecipeForVideo(video) {
  if (!video || !video.recipe_url) return null;
  const targetNorm = normalizeUrlForLookup(video.recipe_url);
  if (!targetNorm) return null;
  return getRecipesForMeta().find((r) => normalizeUrlForLookup(r.link) === targetNorm) || null;
}

function buildWatchTopicNavHtml() {
  const topicLinks = Object.values(WATCH_TOPIC_META)
    .map((t) => `<a href="${escHtmlAttr(t.path)}">${escHtmlAttr(t.label)}</a>`)
    .join('\n                    ');
  return `
                <nav aria-label="Watch categories and topics">
                    <a href="/watch/">All Vegan Shorts</a>
                    <a href="/watch/meals/">Vegan Meals Shorts</a>
                    <a href="/watch/desserts/">Vegan Desserts Shorts</a>
                    <a href="/watch/high-protein/">High-Protein Vegan Shorts</a>
                    <a href="/watch/quick/">Quick Vegan Shorts</a>
                    <a href="/watch/travel/">Travel Vegan Shorts</a>
                    ${topicLinks}
                </nav>`;
}

function buildWatchSsrVideoBlock(video, relatedVideos, matchedRecipe) {
  const creatorHref = video.creator_slug
    ? `/creators/${encodeURIComponent(video.creator_slug)}/`
    : (video.channel_url || '/watch/');
  const poster = `https://i.ytimg.com/vi/${encodeURIComponent(video.id)}/oar2.jpg`;
  const ings = matchedRecipe && Array.isArray(matchedRecipe.ing) ? matchedRecipe.ing.slice(0, 14) : [];
  const rawNotes = Array.isArray(video.recipe_notes) ? video.recipe_notes : [];
  const notesHasRecipe = notesContainRecipe(rawNotes);
  const notes = notesHasRecipe ? [] : filterCleanNotes(rawNotes).slice(0, 6);
  const creatorWebsite = video.recipe_url || getCreatorWebsite(video.creator);
  const relatedLinks = relatedVideos
    .slice(0, 10)
    .map((rv) => `<li><a href="/watch/${escHtmlAttr(makeVideoSlug(rv))}/">${escHtmlAttr(rv.title)} — ${escHtmlAttr(rv.creator)}</a></li>`)
    .join('');

  return `
        <div class="watch-loading-slide" id="watchLoadingSlide">
            <div class="watch-loading-stage">
                <div class="watch-spinner" aria-hidden="true"></div>
                <p>Loading ${escHtmlAttr(video.title)}…</p>
            </div>
            <article class="sr-only" aria-label="Video recipe details">
                <h1>${escHtmlAttr(video.title)}</h1>
                <p>100% vegan recipe Short by <a href="${escHtmlAttr(creatorHref)}">${escHtmlAttr(video.creator)}</a> on SearchVeg Watch.</p>
                <img src="${escHtmlAttr(poster)}" alt="${escHtmlAttr(video.title)}">
                ${creatorWebsite ? `<p><a href="${escHtmlAttr(creatorWebsite)}" rel="noopener noreferrer">Visit ${escHtmlAttr(video.creator)}'s website for the full written vegan recipe</a></p>` : ''}
                ${ings.length ? `<h2>Key Ingredients</h2><ul>${ings.map((i) => `<li>${escHtmlAttr(i)}</li>`).join('')}</ul>` : ''}
                ${notesHasRecipe ? `<p>${escHtmlAttr(video.creator)} shared the full recipe in their video notes—visit their website for the exact ingredients and instructions.</p>` : (notes.length ? `<h2>Creator Recipe Notes</h2><ul>${notes.map((n) => `<li>${escHtmlAttr(n)}</li>`).join('')}</ul>` : '')}
                ${buildWatchTopicNavHtml()}
                ${relatedLinks ? `<h2>More Vegan Recipe Shorts</h2><ul>${relatedLinks}</ul>` : ''}
            </article>
        </div>`;
}

function buildWatchSsrFeedBlock(meta, feedVideos) {
  const linksHtml = feedVideos
    .slice(0, 18)
    .map((v) => `<li><a href="/watch/${escHtmlAttr(makeVideoSlug(v))}/">${escHtmlAttr(v.title)} by ${escHtmlAttr(v.creator)}</a></li>`)
    .join('');
  return `
        <div class="watch-loading-slide" id="watchLoadingSlide">
            <div class="watch-loading-stage">
                <div class="watch-spinner" aria-hidden="true"></div>
                <p>Loading fresh vegan Shorts…</p>
            </div>
            <article class="sr-only" aria-label="Vegan recipe Shorts feed overview">
                <h1>${escHtmlAttr(meta.heading)}</h1>
                <p>${escHtmlAttr(meta.desc)}</p>
                ${buildWatchTopicNavHtml()}
                <h2>Featured Vegan Cooking Shorts</h2>
                <ul>${linksHtml}</ul>
            </article>
        </div>`;
}

function replaceWatchLoadingSlot(html, replacementBlock) {
  return html.replace(
    /<div class="watch-loading-slide" id="watchLoadingSlide">[\s\S]*?<\/div>\s*<\/div>/,
    () => replacementBlock
  );
}

function renderWatchPage({ res, next, vidId = '', catKey = '', topicKey = '', slugParam = '' }) {
  try {
    let html = getWatchHtmlTemplate();
    const videos = getVideosForMeta();
    let video = null;

    if (vidId) {
      video = videos.find((v) => v.id === vidId) || null;
    } else if (slugParam) {
      video =
        videos.find((v) => makeVideoSlug(v) === slugParam) ||
        videos.find((v) => slugParam.endsWith(`-${v.id}`)) ||
        videos.find((v) => v.id === slugParam) ||
        null;
      if (!video) return next();
    }

    if (video) {
      const videoSlug = makeVideoSlug(video);
      const title = `${video.title} — ${video.creator} | SearchVeg Watch`;
      const desc = video.recipe_url
        ? `Watch ${video.creator} make ${video.title} and grab the written 100% vegan recipe on SearchVeg.`
        : `Watch ${video.creator} make ${video.title} — 100% vegan recipe Short on SearchVeg.`;
      const verticalThumb = `https://i.ytimg.com/vi/${video.id}/oar2.jpg`;
      const hqThumb = video.thumb || `https://i.ytimg.com/vi/${video.id}/hqdefault.jpg`;
      const ogCardUrl = `https://searchveg.com/api/watch/og?v=${encodeURIComponent(video.id)}`;
      const canonicalUrl = `https://searchveg.com/watch/${encodeURIComponent(videoSlug)}/`;
      const creatorUrl = video.creator_slug
        ? `https://searchveg.com/creators/${encodeURIComponent(video.creator_slug)}/`
        : (video.channel_url || 'https://searchveg.com/watch/');
      const primaryCatKey = Array.isArray(video.categories) && WATCH_CAT_META[video.categories[0]]
        ? video.categories[0]
        : 'meal';
      const primaryCatMeta = WATCH_CAT_META[primaryCatKey];
      const matchedRecipe = findMatchedRecipeForVideo(video);

      const videoObj = {
        '@type': 'VideoObject',
        name: video.title,
        description: desc,
        thumbnailUrl: [ogCardUrl, hqThumb, verticalThumb],
        uploadDate: video.published || undefined,
        contentUrl: `https://www.youtube.com/shorts/${video.id}`,
        embedUrl: `https://www.youtube.com/embed/${video.id}`,
        mainEntityOfPage: canonicalUrl,
        keywords: ['vegan recipe', 'vegan shorts', 'plant-based cooking', ...(video.categories || [])].join(', '),
        author: {
          '@type': 'Person',
          name: video.creator,
          url: creatorUrl,
        },
        publisher: {
          '@type': 'Organization',
          name: 'SearchVeg',
          url: 'https://searchveg.com',
          logo: {
            '@type': 'ImageObject',
            url: 'https://searchveg.com/logo.png',
          },
        },
        isFamilyFriendly: true,
      };
      if (video.recipe_url) videoObj.citation = video.recipe_url;

      const graphSchema = {
        '@context': 'https://schema.org',
        '@graph': [
          videoObj,
          {
            '@type': 'BreadcrumbList',
            itemListElement: [
              { '@type': 'ListItem', position: 1, name: 'Home', item: 'https://searchveg.com/' },
              { '@type': 'ListItem', position: 2, name: 'Watch', item: 'https://searchveg.com/watch/' },
              {
                '@type': 'ListItem',
                position: 3,
                name: primaryCatMeta.label,
                item: `https://searchveg.com${primaryCatMeta.path}`,
              },
              { '@type': 'ListItem', position: 4, name: video.title, item: canonicalUrl },
            ],
          },
        ],
      };

      const related = videos
        .filter((v) => v.id !== video.id && Array.isArray(v.categories) && v.categories.includes(primaryCatKey))
        .slice(0, 10);

      html = html
        .replace(/<title>[\s\S]*?<\/title>/, () => `<title>${escHtmlAttr(title)}</title>`)
        .replace(/(<link[^>]*rel="canonical"[^>]*href=")[^"]*("[^>]*>)/, (_, pre, post) => `${pre}${escHtmlAttr(canonicalUrl)}${post}`)
        .replace(/(<meta[^>]*id="metaDesc"[^>]*content=")[^"]*("[^>]*>)/, (_, pre, post) => `${pre}${escHtmlAttr(desc)}${post}`)
        .replace(/(<meta[^>]*property="og:type"[^>]*content=")[^"]*("[^>]*>)/, (_, pre, post) => `${pre}video.other${post}`)
        .replace(/(<meta[^>]*property="og:title"[^>]*content=")[^"]*("[^>]*>)/, (_, pre, post) => `${pre}${escHtmlAttr(title)}${post}`)
        .replace(/(<meta[^>]*property="og:description"[^>]*content=")[^"]*("[^>]*>)/, (_, pre, post) => `${pre}${escHtmlAttr(desc)}${post}`)
        .replace(/(<meta[^>]*property="og:image"[^>]*content=")[^"]*("[^>]*>)/, (_, pre, post) => `${pre}${escHtmlAttr(ogCardUrl)}${post}`)
        .replace(/(<meta[^>]*property="og:url"[^>]*content=")[^"]*("[^>]*>)/, (_, pre, post) => `${pre}${escHtmlAttr(canonicalUrl)}${post}`)
        .replace(/(<meta[^>]*name="twitter:title"[^>]*content=")[^"]*("[^>]*>)/, (_, pre, post) => `${pre}${escHtmlAttr(title)}${post}`)
        .replace(/(<meta[^>]*name="twitter:description"[^>]*content=")[^"]*("[^>]*>)/, (_, pre, post) => `${pre}${escHtmlAttr(desc)}${post}`)
        .replace(/(<meta[^>]*name="twitter:image"[^>]*content=")[^"]*("[^>]*>)/, (_, pre, post) => `${pre}${escHtmlAttr(ogCardUrl)}${post}`)
        .replace('</head>', () => `    <script type="application/ld+json">${safeJsonLd(graphSchema)}</script>\n</head>`);
      html = replaceWatchLoadingSlot(html, buildWatchSsrVideoBlock(video, related, matchedRecipe));
      return res.type('html').send(html);
    }

    const isTopic = Boolean(topicKey && WATCH_TOPIC_META[topicKey]);
    const resolvedCatKey = !isTopic && WATCH_CAT_META[catKey] ? catKey : 'all';
    const meta = isTopic ? WATCH_TOPIC_META[topicKey] : WATCH_CAT_META[resolvedCatKey];
    const canonicalUrl = `https://searchveg.com${meta.path}`;
    const ogCardUrl = isTopic
      ? `https://searchveg.com/api/watch/og?topic=${encodeURIComponent(topicKey)}`
      : (resolvedCatKey !== 'all'
        ? `https://searchveg.com/api/watch/og?cat=${encodeURIComponent(resolvedCatKey)}`
        : 'https://searchveg.com/api/watch/og');
    const feedVideos = isTopic
      ? filterVideosByTopic(videos, topicKey)
      : (resolvedCatKey === 'all'
        ? videos
        : videos.filter((v) => Array.isArray(v.categories) && v.categories.includes(resolvedCatKey)));

    const itemListElements = feedVideos.slice(0, 12).map((v, idx) => ({
      '@type': 'ListItem',
      position: idx + 1,
      url: `https://searchveg.com/watch/${encodeURIComponent(makeVideoSlug(v))}/`,
      name: v.title,
      item: {
        '@type': 'VideoObject',
        name: v.title,
        description: `100% vegan recipe Short by ${v.creator} on SearchVeg Watch.`,
        thumbnailUrl: [`https://searchveg.com/api/watch/og?v=${encodeURIComponent(v.id)}`, v.thumb || `https://i.ytimg.com/vi/${v.id}/hqdefault.jpg`],
        uploadDate: v.published || undefined,
        embedUrl: `https://www.youtube.com/embed/${v.id}`,
        contentUrl: `https://www.youtube.com/shorts/${v.id}`,
      },
    }));

    const breadcrumbItems = [
      { '@type': 'ListItem', position: 1, name: 'Home', item: 'https://searchveg.com/' },
      { '@type': 'ListItem', position: 2, name: 'Watch', item: 'https://searchveg.com/watch/' },
    ];
    if (isTopic || resolvedCatKey !== 'all') {
      breadcrumbItems.push({ '@type': 'ListItem', position: 3, name: meta.label, item: canonicalUrl });
    }

    const graphNodes = [
      {
        '@type': 'CollectionPage',
        name: meta.heading,
        description: meta.desc,
        url: canonicalUrl,
        isPartOf: { '@type': 'WebSite', name: 'SearchVeg', url: 'https://searchveg.com/' },
        mainEntity: {
          '@type': 'ItemList',
          numberOfItems: feedVideos.length,
          itemListElement: itemListElements,
        },
      },
      {
        '@type': 'BreadcrumbList',
        itemListElement: breadcrumbItems,
      },
      {
        '@type': 'FAQPage',
        mainEntity: [
          {
            '@type': 'Question',
            name: 'What is SearchVeg Watch?',
            acceptedAnswer: {
              '@type': 'Answer',
              text: 'SearchVeg Watch is a vertical, swipeable 100% vegan recipe video feed—like TikTok or YouTube Shorts dedicated exclusively to plant-based cooking from verified vegan creators.',
            },
          },
          {
            '@type': 'Question',
            name: 'Do SearchVeg Watch videos include written vegan recipes and ingredients?',
            acceptedAnswer: {
              '@type': 'Answer',
              text: 'Yes. SearchVeg automatically matches Shorts to their full written recipes, lets you peek at key ingredients and creator notes inside the player, and lets you save dishes or add them straight to your weekly meal plan.',
            },
          },
          {
            '@type': 'Question',
            name: 'Are all cooking Shorts on SearchVeg Watch 100% vegan?',
            acceptedAnswer: {
              '@type': 'Answer',
              text: 'Yes. Every channel in SearchVeg Watch is a curated 100% plant-based creator, refreshed daily and organized into Meals, Desserts, High-Protein, Quick, and topic feeds.',
            },
          },
        ],
      },
    ];

    if (!isTopic && resolvedCatKey === 'all') {
      graphNodes.unshift({
        '@type': 'WebApplication',
        name: 'SearchVeg Watch',
        url: 'https://searchveg.com/watch/',
        applicationCategory: 'LifestyleApplication',
        operatingSystem: 'All',
        description: meta.desc,
        offers: {
          '@type': 'Offer',
          price: '0',
          priceCurrency: 'USD',
        },
      });
    }

    const collectionSchema = {
      '@context': 'https://schema.org',
      '@graph': graphNodes,
    };

    html = html
      .replace(/<title>[\s\S]*?<\/title>/, () => `<title>${escHtmlAttr(meta.title)}</title>`)
      .replace(/(<link[^>]*rel="canonical"[^>]*href=")[^"]*("[^>]*>)/, (_, pre, post) => `${pre}${escHtmlAttr(canonicalUrl)}${post}`)
      .replace(/(<meta[^>]*id="metaDesc"[^>]*content=")[^"]*("[^>]*>)/, (_, pre, post) => `${pre}${escHtmlAttr(meta.desc)}${post}`)
      .replace(/(<meta[^>]*property="og:title"[^>]*content=")[^"]*("[^>]*>)/, (_, pre, post) => `${pre}${escHtmlAttr(meta.title)}${post}`)
      .replace(/(<meta[^>]*property="og:description"[^>]*content=")[^"]*("[^>]*>)/, (_, pre, post) => `${pre}${escHtmlAttr(meta.desc)}${post}`)
      .replace(/(<meta[^>]*property="og:image"[^>]*content=")[^"]*("[^>]*>)/, (_, pre, post) => `${pre}${escHtmlAttr(ogCardUrl)}${post}`)
      .replace(/(<meta[^>]*property="og:url"[^>]*content=")[^"]*("[^>]*>)/, (_, pre, post) => `${pre}${escHtmlAttr(canonicalUrl)}${post}`)
      .replace(/(<meta[^>]*name="twitter:title"[^>]*content=")[^"]*("[^>]*>)/, (_, pre, post) => `${pre}${escHtmlAttr(meta.title)}${post}`)
      .replace(/(<meta[^>]*name="twitter:description"[^>]*content=")[^"]*("[^>]*>)/, (_, pre, post) => `${pre}${escHtmlAttr(meta.desc)}${post}`)
      .replace(/(<meta[^>]*name="twitter:image"[^>]*content=")[^"]*("[^>]*>)/, (_, pre, post) => `${pre}${escHtmlAttr(ogCardUrl)}${post}`)
      .replace('</head>', () => `    <script type="application/ld+json">${safeJsonLd(collectionSchema)}</script>\n</head>`);
    html = replaceWatchLoadingSlot(html, buildWatchSsrFeedBlock(meta, feedVideos));
    return res.type('html').send(html);
  } catch (err) {
    return next(err);
  }
}

// Serve /watch/ (and legacy ?v= / ?cat= deep-links) with full SSR SEO metadata & JSON-LD
app.get(['/watch', '/watch/', '/watch/index.html'], (req, res, next) => {
  const vidId = String(req.query.v || '').trim();
  const catKey = String(req.query.cat || '').trim().toLowerCase();
  const topicKey = String(req.query.topic || '').trim().toLowerCase();
  return renderWatchPage({ res, next, vidId, catKey, topicKey });
});

// Serve clean category feeds (/watch/meals/, /watch/desserts/, /watch/high-protein/, /watch/quick/), topic hubs (/watch/tofu/, /watch/pasta/, etc.), and keyword-rich video slugs (/watch/<slug>-<id>/)
app.get(['/watch/:segment', '/watch/:segment/'], (req, res, next) => {
  const segment = String(req.params.segment || '').trim();
  if (!segment || segment.includes('.')) return next();
  const low = segment.toLowerCase();
  if (WATCH_CAT_SLUG_MAP[low]) {
    return renderWatchPage({ res, next, catKey: WATCH_CAT_SLUG_MAP[low] });
  }
  if (WATCH_TOPIC_META[low]) {
    return renderWatchPage({ res, next, topicKey: low });
  }
  return renderWatchPage({ res, next, slugParam: segment });
});

// ---- Dynamic Branded 1200x630 PNG Social Share Cards (/api/watch/og) ----
const ogImageCache = new Map();
const OG_CACHE_MAX = 160;

function wrapSvgLines(text, maxCharsPerLine, maxLines) {
  const words = String(text || '').replace(/\s+/g, ' ').trim().split(' ').filter(Boolean);
  const lines = [];
  let cur = '';
  for (const w of words) {
    const next = cur ? `${cur} ${w}` : w;
    if (next.length <= maxCharsPerLine) {
      cur = next;
    } else {
      if (cur) lines.push(cur);
      cur = w.length > maxCharsPerLine ? `${w.slice(0, maxCharsPerLine - 1)}…` : w;
      if (lines.length === maxLines - 1) break;
    }
  }
  if (cur && lines.length < maxLines) lines.push(cur);
  if (lines.length === maxLines && words.join(' ').length > lines.join(' ').length + 2) {
    lines[maxLines - 1] = `${lines[maxLines - 1].replace(/[.,!?;:\s]+$/, '').slice(0, maxCharsPerLine - 1)}…`;
  }
  return lines;
}

function escSvgText(s) {
  return String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

async function fetchVerticalThumbBuffer(videoId, width, height) {
  const urls = [
    `https://i.ytimg.com/vi/${encodeURIComponent(videoId)}/oar2.jpg`,
    `https://i.ytimg.com/vi/${encodeURIComponent(videoId)}/hqdefault.jpg`,
  ];
  for (const url of urls) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 2400);
    try {
      const resp = await fetch(url, { signal: ctrl.signal });
      clearTimeout(timer);
      if (!resp.ok) continue;
      const buf = Buffer.from(await resp.arrayBuffer());
      const meta = await sharp(buf).metadata();
      if (!meta.width || meta.width <= 120) continue;
      // Crop out black letterbox bars if hqdefault (4:3) fallback was returned
      let pipe = sharp(buf);
      if (meta.width > meta.height && meta.height >= 240) {
        const cropW = Math.max(120, Math.floor(meta.height * (9 / 16)));
        const left = Math.max(0, Math.floor((meta.width - cropW) / 2));
        pipe = pipe.extract({ left, top: 0, width: Math.min(cropW, meta.width - left), height: meta.height });
      }
      const roundedMask = Buffer.from(
        `<svg width="${width}" height="${height}"><rect x="0" y="0" width="${width}" height="${height}" rx="24" ry="24" fill="#fff"/></svg>`
      );
      return await pipe
        .resize(width, height, { fit: 'cover', position: 'centre' })
        .composite([{ input: roundedMask, blend: 'dest-in' }])
        .png()
        .toBuffer();
    } catch {
      clearTimeout(timer);
    }
  }
  return null;
}

async function renderWatchOgPng({ video, meta, collageVideos }) {
  const isSingle = Boolean(video);
  const kicker = isSingle
    ? 'SEARCHVEG WATCH · 100% VEGAN SHORT'
    : 'SEARCHVEG WATCH · VERTICAL VEGAN COOKING FEED';
  const headline = isSingle ? video.title : meta.heading;
  const lines = wrapSvgLines(headline, isSingle ? 22 : 20, 3);
  const subline = isSingle
    ? `by ${video.creator}${video.recipe_url ? ' · Written Recipe Inside' : ''}`
    : `${collageVideos.length}+ 100% Vegan Shorts · Ingredients & Meal Plan`;

  const headlineTspans = lines
    .map((ln, idx) => `<tspan x="72" y="${224 + idx * 66}">${escSvgText(ln)}</tspan>`)
    .join('');

  const frameSvg = isSingle
    ? `<rect x="786" y="31" width="346" height="568" rx="28" fill="#131912" stroke="rgba(110,194,88,0.42)" stroke-width="3"/>`
    : `<rect x="738" y="88" width="184" height="328" rx="24" fill="#131912" stroke="rgba(255,255,255,0.16)" stroke-width="2"/>
       <rect x="944" y="60" width="194" height="346" rx="24" fill="#131912" stroke="rgba(110,194,88,0.45)" stroke-width="3"/>
       <rect x="838" y="218" width="184" height="328" rx="24" fill="#131912" stroke="rgba(255,255,255,0.2)" stroke-width="2"/>`;

  const baseSvg = Buffer.from(`
    <svg width="1200" height="630" viewBox="0 0 1200 630" xmlns="http://www.w3.org/2000/svg">
      <defs>
        <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stop-color="#0B0F0A"/>
          <stop offset="60%" stop-color="#131D11"/>
          <stop offset="100%" stop-color="#182B15"/>
        </linearGradient>
        <radialGradient id="glow" cx="0.78" cy="0.45" r="0.55">
          <stop offset="0%" stop-color="#6EC258" stop-opacity="0.26"/>
          <stop offset="100%" stop-color="#6EC258" stop-opacity="0"/>
        </radialGradient>
      </defs>
      <rect width="1200" height="630" fill="url(#bg)"/>
      <rect width="1200" height="630" fill="url(#glow)"/>
      <rect x="72" y="76" width="440" height="40" rx="20" fill="rgba(110,194,88,0.16)" stroke="rgba(110,194,88,0.5)" stroke-width="1.5"/>
      <text x="94" y="102" font-family="DejaVu Sans, Arial, sans-serif" font-size="16" font-weight="700" letter-spacing="1.4" fill="#93DF7F">${escSvgText(kicker)}</text>
      <text font-family="DejaVu Sans, Arial, sans-serif" font-size="52" font-weight="800" fill="#FFFFFF">${headlineTspans}</text>
      <text x="72" y="${248 + lines.length * 66}" font-family="DejaVu Sans, Arial, sans-serif" font-size="25" font-weight="600" fill="#D5DFD0">${escSvgText(subline.slice(0, 58))}</text>
      <rect x="72" y="518" width="290" height="52" rx="26" fill="#6EC258"/>
      <text x="108" y="551" font-family="DejaVu Sans, Arial, sans-serif" font-size="21" font-weight="800" fill="#0E150A">▶ Watch on SearchVeg</text>
      <text x="386" y="551" font-family="DejaVu Sans, Arial, sans-serif" font-size="20" font-weight="600" fill="#9EB097">searchveg.com/watch</text>
      ${frameSvg}
    </svg>
  `);

  const overlays = [];
  if (isSingle) {
    const thumbPng = await fetchVerticalThumbBuffer(video.id, 336, 558);
    if (thumbPng) {
      overlays.push({ input: thumbPng, left: 791, top: 36 });
    }
  } else {
    const picks = (collageVideos || []).slice(0, 3);
    const slots = [
      { left: 742, top: 92, w: 176, h: 320 },
      { left: 948, top: 64, w: 186, h: 338 },
      { left: 842, top: 222, w: 176, h: 320 },
    ];
    const bufs = await Promise.all(picks.map((v, i) => fetchVerticalThumbBuffer(v.id, slots[i].w, slots[i].h)));
    bufs.forEach((b, i) => {
      if (b) overlays.push({ input: b, left: slots[i].left, top: slots[i].top });
    });
  }

  return sharp(baseSvg).composite(overlays).png({ compressionLevel: 8 }).toBuffer();
}

app.get('/api/watch/og', async (req, res, next) => {
  try {
    const vidId = String(req.query.v || '').trim();
    const catKey = String(req.query.cat || '').trim().toLowerCase();
    const topicKey = String(req.query.topic || '').trim().toLowerCase();
    const cacheKey = vidId ? `v:${vidId}` : (topicKey ? `t:${topicKey}` : `c:${catKey || 'all'}`);

    if (ogImageCache.has(cacheKey)) {
      res.setHeader('Content-Type', 'image/png');
      res.setHeader('Cache-Control', 'public, max-age=86400');
      return res.send(ogImageCache.get(cacheKey));
    }

    const videos = getVideosForMeta();
    let pngBuf;
    if (vidId) {
      const video = videos.find((v) => v.id === vidId) || null;
      if (video) {
        pngBuf = await renderWatchOgPng({ video, meta: null, collageVideos: [] });
      }
    }
    if (!pngBuf) {
      const isTopic = Boolean(topicKey && WATCH_TOPIC_META[topicKey]);
      const resolvedCat = !isTopic && WATCH_CAT_META[catKey] ? catKey : 'all';
      const meta = isTopic ? WATCH_TOPIC_META[topicKey] : WATCH_CAT_META[resolvedCat];
      const pool = isTopic
        ? filterVideosByTopic(videos, topicKey)
        : (resolvedCat === 'all' ? videos : videos.filter((v) => Array.isArray(v.categories) && v.categories.includes(resolvedCat)));
      pngBuf = await renderWatchOgPng({ video: null, meta, collageVideos: pool.length ? pool : videos });
    }

    if (ogImageCache.size >= OG_CACHE_MAX) {
      const oldestKey = ogImageCache.keys().next().value;
      ogImageCache.delete(oldestKey);
    }
    ogImageCache.set(cacheKey, pngBuf);
    res.setHeader('Content-Type', 'image/png');
    res.setHeader('Cache-Control', 'public, max-age=86400');
    return res.send(pngBuf);
  } catch (err) {
    return next(err);
  }
});

function buildShortsStripHtml({ heading, ctaHref, ctaLabel, shorts, ariaLabel }) {
  if (!Array.isArray(shorts) || shorts.length === 0) return '';
  const cardsHtml = shorts
    .slice(0, 12)
    .map((v) => {
      const href = `/watch/?v=${encodeURIComponent(v.id)}`;
      const fallback = v.thumb || `https://i.ytimg.com/vi/${encodeURIComponent(v.id)}/hqdefault.jpg`;
      const poster = v.no_oar2 ? fallback : `https://i.ytimg.com/vi/${encodeURIComponent(v.id)}/oar2.jpg`;
      return `
            <a href="${href}" class="creator-short-card" aria-label="Watch ${escHtmlAttr(v.title)}">
                <div class="creator-short-thumb">
                    <img src="${poster}" alt="${escHtmlAttr(v.title)}" decoding="async" referrerpolicy="no-referrer" onerror="this.onerror=null;this.src='${fallback}';">
                    <span class="creator-short-play" aria-hidden="true">▶</span>
                </div>
                <span class="creator-short-title">${escHtmlAttr(v.title)}</span>
                <span class="creator-short-creator">${escHtmlAttr(v.creator)}</span>
            </a>`;
    })
    .join('');

  return `
<section class="creator-shorts-strip" aria-label="${escHtmlAttr(ariaLabel || heading)}">
    <div class="creator-shorts-head">
        <h2>${escHtmlAttr(heading)}</h2>
        <a href="${escHtmlAttr(ctaHref)}">${escHtmlAttr(ctaLabel)}</a>
    </div>
    <div class="creator-shorts-row">${cardsHtml}</div>
</section>`;
}

// Enrich /creators/:slug/ profile pages with a live "Recent Recipe Shorts" strip & Watch CTA (when not already baked into static HTML)
app.get(['/creators/:slug', '/creators/:slug/', '/creators/:slug/index.html'], (req, res, next) => {
  try {
    const slug = String(req.params.slug || '').trim().toLowerCase();
    if (!/^[a-z0-9-]+$/.test(slug)) return next();
    const pagePath = path.join(__dirname, 'creators', slug, 'index.html');
    if (!fs.existsSync(pagePath)) return next();

    let html = fs.readFileSync(pagePath, 'utf-8');
    const allVideos = getVideosForMeta();
    if (!html.includes('class="creator-shorts-strip"')) {
      const creatorShorts = allVideos
        .filter((v) => v.creator_slug === slug)
        .sort((a, b) => String(b.published || '').localeCompare(String(a.published || '')));

      if (creatorShorts.length > 0) {
        const firstHref = `/watch/?v=${encodeURIComponent(creatorShorts[0].id)}`;
        const watchBtn = `<a href="${firstHref}" class="btn" style="display:inline-flex;align-items:center;gap:6px;text-decoration:none;padding:10px 20px;">▶ Watch Shorts (${creatorShorts.length})</a>`;
        html = html.replace(
          /(<a href="\/creators\/" class="btn"[^>]*>← All Creators<\/a>)/,
          (_, anchor) => `${watchBtn}\n        ${anchor}`
        );
        const strip = buildShortsStripHtml({
          heading: '▶ Recent Recipe Shorts',
          ctaHref: firstHref,
          ctaLabel: 'Open in Watch →',
          shorts: creatorShorts,
          ariaLabel: 'Recent Recipe Shorts',
        });
        html = html.replace('<main class="gallery">', () => `${strip}\n<div class="creator-written-head"><h2>Written Recipes</h2></div>\n<main class="gallery">`);
      }
    } else {
      const noOarIds = new Set(allVideos.filter((v) => v.no_oar2 && v.id).map((v) => String(v.id)));
      html = html.replace(
        /<div class="creator-short-thumb">\s*<img\s+([^>]*?)src="https:\/\/i\.ytimg\.com\/vi\/([^/]+)\/oar2\.jpg"([^>]*)>/g,
        (full, pre, vid, post) => {
          const nextSrc = noOarIds.has(vid)
            ? `https://i.ytimg.com/vi/${vid}/hqdefault.jpg`
            : `https://i.ytimg.com/vi/${vid}/oar2.jpg`;
          const attrs = `${pre}src="${nextSrc}"${post}`.replace(/\sloading="lazy"/gi, '');
          return `<div class="creator-short-thumb">\n                    <img ${attrs}>`;
        }
      );
    }

    res.type('html').send(injectMobileNavScript(html));
  } catch (err) {
    next(err);
  }
});

// Enrich /vegan/ingredients/:slug/ SEO hubs with contextual matching Recipe Shorts (linking to topic hubs when available)
const INGREDIENT_TO_WATCH_TOPIC = {
  tofu: '/watch/tofu/',
  chickpea: '/watch/chickpea/',
  'sweet-potato': '/watch/potato/',
  potato: '/watch/potato/',
  chocolate: '/watch/chocolate/',
};

app.get(['/vegan/ingredients/:slug', '/vegan/ingredients/:slug/', '/vegan/ingredients/:slug/index.html'], (req, res, next) => {
  try {
    const slug = String(req.params.slug || '').trim().toLowerCase();
    if (!/^[a-z0-9-]+$/.test(slug)) return next();
    const pagePath = path.join(__dirname, 'vegan', 'ingredients', slug, 'index.html');
    if (!fs.existsSync(pagePath)) return next();

    let html = fs.readFileSync(pagePath, 'utf-8');
    const phrase = slug.replace(/-/g, ' ');
    const prettyName = phrase.replace(/\b\w/g, (c) => c.toUpperCase());
    const needleStem = phrase.endsWith('s') && phrase.length > 4 ? phrase.slice(0, -1) : phrase;
    const matchedShorts = getVideosForMeta().filter((v) => {
      const hay = `${v.title || ''} ${(v.recipe_notes || []).join(' ')}`.toLowerCase();
      return hay.includes(phrase) || (needleStem.length >= 4 && hay.includes(needleStem));
    });

    if (matchedShorts.length >= 2) {
      const strip = buildShortsStripHtml({
        heading: `▶ Watch Quick Vegan ${prettyName} Shorts`,
        ctaHref: INGREDIENT_TO_WATCH_TOPIC[slug] || `/watch/${encodeURIComponent(makeVideoSlug(matchedShorts[0]))}/`,
        ctaLabel: `Watch ${prettyName} Shorts →`,
        shorts: matchedShorts,
        ariaLabel: `Watch Vegan ${prettyName} Recipe Shorts`,
      });
      html = html.replace('<main class="gallery">', () => `${strip}\n<main class="gallery">`);
    }

    res.type('html').send(injectMobileNavScript(html));
  } catch (err) {
    next(err);
  }
});

// Enrich /vegan/:slug/ category & combo SEO hubs with contextual Watch Shorts strips
const HUB_TO_WATCH_RULE = {
  'high-protein': { cat: 'protein', path: '/watch/high-protein/', label: 'Watch High-Protein Shorts →', heading: '▶ Watch High-Protein Vegan Shorts' },
  'high-protein-dinners': { cat: 'protein', path: '/watch/high-protein/', label: 'Watch High-Protein Shorts →', heading: '▶ Watch High-Protein Vegan Shorts' },
  'sweets': { cat: 'sweet', path: '/watch/desserts/', label: 'Watch Dessert Shorts →', heading: '▶ Watch Vegan Dessert Shorts' },
  'gluten-free-desserts': { cat: 'sweet', path: '/watch/desserts/', label: 'Watch Dessert Shorts →', heading: '▶ Watch Vegan Dessert Shorts' },
  'holiday-baking': { cat: 'sweet', path: '/watch/chocolate/', label: 'Watch Chocolate & Baking Shorts →', heading: '▶ Watch Vegan Baking Shorts' },
  'quick-30-minute': { cat: 'quick', path: '/watch/quick/', label: 'Watch Quick Shorts →', heading: '▶ Watch Quick & Easy Vegan Shorts' },
  'easy': { cat: 'quick', path: '/watch/quick/', label: 'Watch Quick Shorts →', heading: '▶ Watch Quick & Easy Vegan Shorts' },
  'easy-weeknight-dinners': { cat: 'quick', path: '/watch/quick/', label: 'Watch Quick Shorts →', heading: '▶ Watch Quick Weeknight Vegan Shorts' },
  'meals': { cat: 'meal', path: '/watch/meals/', label: 'Watch Meal Shorts →', heading: '▶ Watch Vegan Dinner & Meal Shorts' },
  'meal-prep': { cat: 'meal', path: '/watch/meals/', label: 'Watch Meal Shorts →', heading: '▶ Watch Vegan Meal Prep Shorts' },
  'budget': { cat: 'meal', path: '/watch/meals/', label: 'Watch Meal Shorts →', heading: '▶ Watch Budget-Friendly Vegan Shorts' },
  'budget-meals': { cat: 'meal', path: '/watch/meals/', label: 'Watch Meal Shorts →', heading: '▶ Watch Budget Vegan Meal Shorts' },
  'cozy-soups-stews': { keywords: ['soup', 'stew', 'chili', 'curry', 'ramen', 'broth'], path: '/watch/soup/', label: 'Watch Soup & Stew Shorts →', heading: '▶ Watch Cozy Vegan Soup & Stew Shorts' },
  'asian': { keywords: ['tofu', 'ramen', 'noodle', 'stir fry', 'dumpling', 'kimchi', 'gochujang', 'sesame', 'teriyaki', 'thai', 'miso'], path: '/watch/asian/', label: 'Watch Asian Shorts →', heading: '▶ Watch Asian Vegan Recipe Shorts' },
  'mexican': { keywords: ['taco', 'burrito', 'quesadilla', 'salsa', 'guac', 'enchilada', 'chipotle', 'fajita', 'bean'], path: '/watch/mexican/', label: 'Watch Mexican Shorts →', heading: '▶ Watch Mexican Vegan Recipe Shorts' },
  'italian': { keywords: ['pasta', 'gnocchi', 'lasagna', 'pizza', 'pesto', 'risotto', 'focaccia', 'tiramisu', 'alfredo', 'bolognese'], path: '/watch/pasta/', label: 'Watch Pasta Shorts →', heading: '▶ Watch Italian & Pasta Vegan Shorts' },
  'indian': { keywords: ['curry', 'dal', 'masala', 'chickpea', 'naan', 'samosa', 'paneer', 'tofu', 'tikka', 'lentil'], path: '/watch/curry/', label: 'Watch Curry Shorts →', heading: '▶ Watch Indian & Curry Vegan Shorts' },
  'summer-salads-grilling': { keywords: ['salad', 'slaw', 'bowl'], path: '/watch/salad/', label: 'Watch Salad Shorts →', heading: '▶ Watch Fresh Vegan Salad Shorts' },
  'trending': { cat: 'all', path: '/watch/', label: 'Open Watch Feed →', heading: '▶ Watch Trending Vegan Recipe Shorts' },
  'in-season': { cat: 'all', path: '/watch/', label: 'Open Watch Feed →', heading: '▶ Watch Fresh Vegan Recipe Shorts' },
  'travel': { cat: 'travel', path: '/watch/travel/', label: 'Watch Travel Shorts →', heading: '▶ Watch Travel-Friendly Vegan Shorts' },
};

app.get(['/vegan/:slug', '/vegan/:slug/', '/vegan/:slug/index.html'], (req, res, next) => {
  try {
    const slug = String(req.params.slug || '').trim().toLowerCase();
    if (!/^[a-z0-9-]+$/.test(slug) || slug === 'ingredients') return next();
    const pagePath = path.join(__dirname, 'vegan', slug, 'index.html');
    if (!fs.existsSync(pagePath)) return next();

    let html = fs.readFileSync(pagePath, 'utf-8');
    const rule = HUB_TO_WATCH_RULE[slug];
    if (rule) {
      const allVids = getVideosForMeta();
      let matched = [];
      if (rule.keywords) {
        matched = allVids.filter((v) => {
          const hay = `${v.title || ''} ${(v.recipe_notes || []).join(' ')}`.toLowerCase();
          return rule.keywords.some((kw) => hay.includes(kw));
        });
      } else if (rule.cat === 'all') {
        matched = allVids.slice(0, 6);
      } else {
        matched = allVids.filter((v) => Array.isArray(v.categories) && v.categories.includes(rule.cat));
      }

      if (matched.length >= 2) {
        const strip = buildShortsStripHtml({
          heading: rule.heading,
          ctaHref: rule.path,
          ctaLabel: rule.label,
          shorts: matched,
          ariaLabel: rule.heading,
        });
        html = html.replace('<main class="gallery">', () => `${strip}\n<main class="gallery">`);
      }
    }

    res.type('html').send(injectMobileNavScript(html));
  } catch (err) {
    next(err);
  }
});

const summaryRateWindow = new Map();
const SUMMARY_RATE_LIMIT = 10;
const SUMMARY_RATE_WINDOW_MS = 60 * 1000;

function verifyAdminBearer(req) {
  const expected = String(process.env.SUMMARY_ADMIN_TOKEN || '').trim();
  if (!expected) return { ok: false, status: 503, error: 'Creator summary endpoint is disabled (SUMMARY_ADMIN_TOKEN not configured).' };
  const authHeader = String(req.headers.authorization || '');
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  const provided = match ? match[1].trim() : '';
  if (!provided) return { ok: false, status: 401, error: 'Authentication required.' };
  const a = Buffer.from(provided, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return { ok: false, status: 403, error: 'Invalid credentials.' };
  }
  return { ok: true };
}

function checkSummaryRateLimit(ip) {
  const now = Date.now();
  const key = String(ip || 'unknown');
  if (summaryRateWindow.size > 500) summaryRateWindow.clear();
  const recent = (summaryRateWindow.get(key) || []).filter((ts) => now - ts < SUMMARY_RATE_WINDOW_MS);
  if (recent.length >= SUMMARY_RATE_LIMIT) {
    summaryRateWindow.set(key, recent);
    return false;
  }
  recent.push(now);
  summaryRateWindow.set(key, recent);
  return true;
}

// Server-side Gemini creator summary generator (admin-authenticated & rate-limited)
app.post('/api/creator-summary', async (req, res) => {
  try {
    const authCheck = verifyAdminBearer(req);
    if (!authCheck.ok) {
      return res.status(authCheck.status).json({ error: authCheck.error });
    }
    if (!checkSummaryRateLimit(req.ip)) {
      return res.status(429).json({ error: 'Rate limit exceeded. Try again shortly.' });
    }
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      return res.status(503).json({ error: 'GEMINI_API_KEY is not configured on the server.' });
    }
    const creatorName = String(req.body?.creator || '').trim();
    if (!creatorName || creatorName.length > 100) {
      return res.status(400).json({ error: 'Invalid creator name.' });
    }

    const blogDisplay = getTaxonomy().BLOG_DISPLAY_MAP || {};
    const recipes = getRecipesForMeta();
    const matching = recipes.filter((r) => (blogDisplay[r.blog_name] || r.blog_name) === creatorName);
    if (!matching.length) {
      return res.status(404).json({ error: 'Creator not found in indexed recipes.' });
    }

    const sampleTitles = matching.slice(0, 20).map((r) => r.title).filter(Boolean);
    const tagCounts = {};
    for (const r of matching) {
      for (const t of r.special_tags || []) {
        tagCounts[t] = (tagCounts[t] || 0) + 1;
      }
    }

    const { GoogleGenAI } = await import('@google/genai');
    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });

    const prompt = `Write one crisp, enticing 1-sentence summary (10-14 words max) describing the kind of vegan recipes "${creatorName}" makes so readers know whether to explore their blog. Be specific about cuisines, signature dishes, or dietary style—no hype clichés or quotes.\n\nTop tags: ${JSON.stringify(tagCounts)}\nRecent recipe titles: ${sampleTitles.join(' | ')}`;

    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: prompt,
    });

    const summary = (response.text || '').trim().replace(/^["']|["']$/g, '');
    if (!summary) {
      return res.status(502).json({ error: 'Empty response from Gemini.' });
    }

    const cachePath = path.join(__dirname, 'creator_summaries.json');
    let cache = {};
    if (fs.existsSync(cachePath)) {
      cache = JSON.parse(fs.readFileSync(cachePath, 'utf-8'));
    }
    cache[creatorName] = summary;
    const tmpPath = `${cachePath}.${process.pid}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(cache, null, 2) + '\n', 'utf-8');
    fs.renameSync(tmpPath, cachePath);

    return res.json({ creator: creatorName, summary });
  } catch (err) {
    console.error('Error generating creator summary:', err);
    const status = Number(err?.status) || 500;
    return res.status(status >= 400 && status < 600 ? status : 500).json({
      error: err?.message || 'Failed to generate creator summary.',
    });
  }
});

// Server-side filtered recipe search endpoint (shared taxonomy + bitmasks)
app.get('/api/search', (req, res) => {
  try {
    const recipes = getRecipesForMeta();
    const matched = filterRecipesFromQuery(recipes, req.query);
    const offset = Math.max(0, Number.parseInt(String(req.query.offset || '0'), 10) || 0);
    const limit = Math.min(200, Math.max(1, Number.parseInt(String(req.query.limit || '50'), 10) || 50));
    const slice = matched.slice(offset, offset + limit);
    const payload = Buffer.from(
      JSON.stringify({
        total: matched.length,
        offset,
        limit,
        recipes: slice,
      }),
      'utf-8'
    );
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=120');
    res.setHeader('Vary', 'Accept-Encoding');
    const acceptEnc = String(req.headers['accept-encoding'] || '');
    if (acceptEnc.includes('gzip') && payload.length > 512) {
      res.setHeader('Content-Encoding', 'gzip');
      return res.send(zlib.gzipSync(payload, { level: 6 }));
    }
    return res.send(payload);
  } catch (err) {
    console.error('Search API error:', err);
    return res.status(500).json({ error: 'Failed to search recipes.' });
  }
});

// Monthly seasonal produce endpoint
app.get('/api/seasonal', (req, res) => {
  try {
    const tax = getTaxonomy();
    const sEntry = getSeasonEntry(tax, req.query.month);
    if (!sEntry) return res.status(404).json({ error: 'Seasonal calendar unavailable.' });
    const recipes = getRecipesForMeta();
    const matched = filterRecipesFromQuery(recipes, {
      season: String(sEntry.monthNum),
      produce: req.query.produce || '',
    });
    const limit = Math.min(100, Math.max(1, Number.parseInt(String(req.query.limit || '24'), 10) || 24));
    return res.json({
      month_num: sEntry.monthNum,
      month: sEntry.month,
      season: sEntry.season,
      emoji: sEntry.emoji,
      tagline: sEntry.tagline,
      items: sEntry.items,
      total: matched.length,
      recipes: matched.slice(0, limit),
    });
  } catch (err) {
    console.error('Seasonal API error:', err);
    return res.status(500).json({ error: 'Failed to load seasonal recipes.' });
  }
});

// Cross-creator similar recipe discovery endpoint
const SIMILAR_STOPWORDS = new Set([
  'vegan', 'plant', 'based', 'recipe', 'recipes', 'easy', 'best', 'the', 'and', 'with',
  'for', 'from', 'homemade', 'classic', 'simple', 'quick', 'healthy', 'delicious', 'creamy',
  'crispy', 'baked', 'roasted', 'instant', 'pot', 'minute', 'minutes', 'ingredient', 'ingredients',
  'gluten', 'free', 'dairy', 'oil', 'one', 'bowl', 'style', 'how', 'make', 'super', 'ultimate',
]);

function normalizeUrlForLookup(rawUrl) {
  try {
    const u = new URL(String(rawUrl || '').trim());
    const host = u.hostname.toLowerCase().replace(/^www\./, '');
    const pathname = u.pathname.replace(/\/+$/, '').toLowerCase();
    return `${host}${pathname}`;
  } catch {
    return '';
  }
}

function findSimilarRecipesForServer(target, recipes, tax, limit = 8, minScore = 24) {
  const blogDisplay = tax.BLOG_DISPLAY_MAP || {};
  const cuisineNamesByBit = Object.fromEntries(
    Object.entries(tax.CUISINE_BITS || {}).map(([name, bit]) => [bit, name])
  );

  const tMasks = computeMasksForServer(target, tax);
  const tIngs = new Set(Array.isArray(target.ing) ? target.ing.map((x) => String(x).toLowerCase()) : []);
  const extractWords = (title) =>
    String(title || '')
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, ' ')
      .split(/\s+/)
      .filter((w) => w.length >= 3 && !SIMILAR_STOPWORDS.has(w))
      .map(stemIngredient);
  const tWords = new Set(extractWords(target.title));
  const tCourse = tMasks.m & (MASK_MEAL | MASK_SWEET | MASK_SNACK);
  const tBlog = blogDisplay[target.blog_name] || target.blog_name;
  const targetNormUrl = target.link ? normalizeUrlForLookup(target.link) : '';

  const scored = [];
  for (let i = 0; i < recipes.length; i++) {
    const cand = recipes[i];
    if (!cand) continue;
    if (target.link && cand.link === target.link) continue;
    if (targetNormUrl && normalizeUrlForLookup(cand.link) === targetNormUrl) continue;

    const cMasks = computeMasksForServer(cand, tax);
    const cCourse = cMasks.m & (MASK_MEAL | MASK_SWEET | MASK_SNACK);

    let score = 0;
    const reasons = [];
    if (tCourse && (cCourse & tCourse)) score += 18;
    else if (tCourse && cCourse) score -= 20;

    if (tIngs.size > 0 && Array.isArray(cand.ing)) {
      let shared = 0;
      for (const ingRaw of cand.ing) {
        const ing = String(ingRaw).toLowerCase();
        if (tIngs.has(ing)) {
          shared++;
          if (reasons.length < 2) reasons.push(ing);
        }
      }
      score += Math.min(shared, 4) * 18;
    }

    const sharedCz = tMasks.cz & cMasks.cz;
    if (sharedCz) {
      for (const [bitStr, cname] of Object.entries(cuisineNamesByBit)) {
        if (sharedCz & Number(bitStr)) {
          score += 14;
          if (reasons.length < 3) reasons.push(cname);
        }
      }
    }

    if (tWords.size > 0) {
      const seenW = new Set();
      let wordHits = 0;
      for (const w of extractWords(cand.title)) {
        if (tWords.has(w) && !seenW.has(w)) {
          seenW.add(w);
          wordHits++;
          if (reasons.length < 3 && !reasons.includes(w)) reasons.push(w);
        }
      }
      score += Math.min(wordHits, 3) * 11;
    }

    if (score < minScore) continue;
    if ((tMasks.m & MASK_PROTEIN) && (cMasks.m & MASK_PROTEIN)) score += 4;
    if ((tMasks.m & MASK_COZY) && (cMasks.m & MASK_COZY)) score += 4;
    if ((tMasks.m & MASK_COMFORT) && (cMasks.m & MASK_COMFORT)) score += 4;
    if ((tMasks.m & MASK_FRESH) && (cMasks.m & MASK_FRESH)) score += 4;
    if ((tMasks.m & MASK_TRAVEL) && (cMasks.m & MASK_TRAVEL)) score += 4;

    const cBlog = blogDisplay[cand.blog_name] || cand.blog_name;
    if (cBlog !== tBlog) score += 12;
    if (cand.is_trending) score += 3;

    scored.push({ cand, score, cBlog, reason: reasons.slice(0, 3).join(' · ') || 'Similar style' });
  }

  scored.sort((a, b) => b.score - a.score);
  const out = [];
  const perCreator = new Map();
  for (const item of scored) {
    if (out.length >= limit) break;
    const cnt = perCreator.get(item.cBlog) || 0;
    if (cnt >= 2) continue;
    perCreator.set(item.cBlog, cnt + 1);
    out.push({ ...item.cand, similar_reason: item.reason, similar_score: item.score });
  }
  return out;
}

app.get('/api/similar', (req, res) => {
  try {
    const link = String(req.query.link || '').trim();
    const limit = Math.min(24, Math.max(1, Number.parseInt(String(req.query.limit || '8'), 10) || 8));
    if (!link) return res.status(400).json({ error: 'Missing required query param: link' });

    const recipes = getRecipesForMeta();
    const tax = getTaxonomy();
    const blogDisplay = tax.BLOG_DISPLAY_MAP || {};

    const target = recipes.find((r) => r.link === link);
    if (!target) return res.status(404).json({ error: 'Recipe not found.' });

    const tBlog = blogDisplay[target.blog_name] || target.blog_name;
    const out = findSimilarRecipesForServer(target, recipes, tax, limit, 24);

    return res.json({
      source: { title: target.title, blog_name: tBlog, link: target.link },
      total: out.length,
      recipes: out,
    });
  } catch (err) {
    console.error('Similar API error:', err);
    return res.status(500).json({ error: 'Failed to compute similar recipes.' });
  }
});

let cachedRecipeVideoMap = { mtime: 0, json: null, gz: null };

function getRecipeVideoMapPayload() {
  const videos = getVideosForMeta();
  const mtime = cachedVideos.mtime || 1;
  if (cachedRecipeVideoMap.mtime === mtime && cachedRecipeVideoMap.json) {
    return cachedRecipeVideoMap;
  }
  const map = {};
  const bestPublished = {};
  for (const v of videos) {
    if (!v || !v.recipe_url || !v.id) continue;
    const norm = normalizeUrlForLookup(v.recipe_url);
    if (!norm) continue;
    const pub = String(v.published || '');
    if (!map[norm] || pub > (bestPublished[norm] || '')) {
      map[norm] = {
        id: v.id,
        slug: makeVideoSlug(v),
        title: v.title || '',
      };
      bestPublished[norm] = pub;
    }
  }
  const jsonBuf = Buffer.from(JSON.stringify({ map }), 'utf-8');
  cachedRecipeVideoMap = {
    mtime,
    json: jsonBuf,
    gz: zlib.gzipSync(jsonBuf),
  };
  return cachedRecipeVideoMap;
}

// Lightweight lookup mapping recipe URLs to associated Watch Shorts
app.get('/api/watch/recipe-map', (req, res) => {
  try {
    const payload = getRecipeVideoMapPayload();
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=300');
    res.setHeader('Vary', 'Accept-Encoding');
    const acceptEnc = String(req.headers['accept-encoding'] || '');
    if (acceptEnc.includes('gzip') && payload.gz) {
      res.setHeader('Content-Encoding', 'gzip');
      return res.send(payload.gz);
    }
    return res.send(payload.json);
  } catch (err) {
    console.error('/api/watch/recipe-map error:', err);
    return res.status(500).json({ error: 'Recipe video map unavailable.' });
  }
});

// Watch Recipe Peek API: returns matched indexed recipe metadata (ingredients, tags) + similar vegan recipes
app.get('/api/watch/peek', (req, res) => {
  try {
    const vidId = String(req.query.id || '').trim();
    const limit = Math.min(24, Math.max(1, Number.parseInt(String(req.query.limit || '4'), 10) || 4));
    if (!vidId) return res.status(400).json({ error: 'Missing required query param: id' });

    const videos = getVideosForMeta();
    const video = videos.find((v) => v.id === vidId);
    if (!video) return res.status(404).json({ error: 'Video not found.' });

    const recipes = getRecipesForMeta();
    const tax = getTaxonomy();
    const blogDisplay = tax.BLOG_DISPLAY_MAP || {};

    let matchedRecipe = null;
    if (video.recipe_url) {
      const targetNorm = normalizeUrlForLookup(video.recipe_url);
      matchedRecipe =
        recipes.find((r) => r.link === video.recipe_url) ||
        (targetNorm ? recipes.find((r) => normalizeUrlForLookup(r.link) === targetNorm) : null) ||
        null;
    }

    const simTarget = matchedRecipe || {
      title: video.title,
      blog_name: video.creator,
      link: video.recipe_url || '',
      ing: [],
    };
    const similar = findSimilarRecipesForServer(
      simTarget,
      recipes,
      tax,
      limit,
      matchedRecipe ? 24 : 18
    ).map((r) => ({
      title: r.title,
      link: r.link,
      blog_name: blogDisplay[r.blog_name] || r.blog_name,
      image: r.image,
      special_tags: Array.isArray(r.special_tags) ? r.special_tags.slice(0, 3) : [],
      similar_reason: r.similar_reason,
      date: r.date || '',
      m: r.m,
      cz: r.cz || 0,
    }));

    const rawNotes = Array.isArray(video.recipe_notes) ? video.recipe_notes : [];
    const notesHasRecipe = notesContainRecipe(rawNotes);
    const safeNotes = notesHasRecipe ? [] : filterCleanNotes(rawNotes);
    const creatorWebsite = getCreatorWebsite(video.creator) || null;

    res.setHeader('Cache-Control', 'public, max-age=300');
    return res.json({
      video: {
        id: video.id,
        title: video.title,
        creator: video.creator,
        creator_slug: video.creator_slug || null,
        creator_website: creatorWebsite,
        recipe_url: video.recipe_url || null,
        notes_has_recipe: notesHasRecipe,
        recipe_notes: safeNotes,
        categories: Array.isArray(video.categories) ? video.categories : [],
      },
      recipe: matchedRecipe
        ? {
            title: matchedRecipe.title,
            link: matchedRecipe.link,
            blog_name: blogDisplay[matchedRecipe.blog_name] || matchedRecipe.blog_name,
            image: matchedRecipe.image,
            ing: Array.isArray(matchedRecipe.ing) ? matchedRecipe.ing : [],
            special_tags: Array.isArray(matchedRecipe.special_tags) ? matchedRecipe.special_tags : [],
            date: matchedRecipe.date || '',
          }
        : null,
      similar,
    });
  } catch (err) {
    console.error('Watch Peek API error:', err);
    return res.status(500).json({ error: 'Failed to load recipe peek.' });
  }
});

// Cached gzip static responder for large data & runtime assets
function serveCompressedAsset(fileName, contentType) {
  return (req, res, next) => {
    try {
      const fullPath = path.join(__dirname, fileName);
      if (!fs.existsSync(fullPath)) return next();
      const stat = fs.statSync(fullPath);
      let entry = gzipAssetCache.get(fileName);
      if (!entry || entry.mtime !== stat.mtimeMs) {
        const raw = fs.readFileSync(fullPath);
        entry = {
          mtime: stat.mtimeMs,
          raw,
          gz: zlib.gzipSync(raw, { level: 6 }),
        };
        gzipAssetCache.set(fileName, entry);
      }
      res.setHeader('Content-Type', contentType);
      res.setHeader('Vary', 'Accept-Encoding');
      res.setHeader(
        'Cache-Control',
        fileName.endsWith('.json') ? 'public, max-age=300' : 'public, max-age=0, must-revalidate'
      );
      const acceptEnc = String(req.headers['accept-encoding'] || '');
      if (acceptEnc.includes('gzip')) {
        res.setHeader('Content-Encoding', 'gzip');
        return res.send(entry.gz);
      }
      return res.send(entry.raw);
    } catch (err) {
      return next(err);
    }
  };
}

app.get('/sw.js', (req, res, next) => {
  const swPath = path.join(__dirname, 'sw.js');
  if (!fs.existsSync(swPath)) return next();
  res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
  return res.sendFile(swPath);
});

app.get('/data.json', serveCompressedAsset('data.json', 'application/json; charset=utf-8'));
app.get('/data-initial.json', serveCompressedAsset('data-initial.json', 'application/json; charset=utf-8'));
app.get('/taxonomy.json', serveCompressedAsset('taxonomy.json', 'application/json; charset=utf-8'));
app.get('/spotlight.json', serveCompressedAsset('spotlight.json', 'application/json; charset=utf-8'));
app.get('/videos.json', serveCompressedAsset('videos.json', 'application/json; charset=utf-8'));
app.get('/videos-initial.json', serveCompressedAsset('videos-initial.json', 'application/json; charset=utf-8'));
app.get('/video-sitemap.xml', serveCompressedAsset('video-sitemap.xml', 'application/xml; charset=utf-8'));
app.get('/watch/feed.xml', serveCompressedAsset('watch/feed.xml', 'application/rss+xml; charset=utf-8'));
app.get('/indexnow-key.txt', (req, res) => {
  const envKey = String(process.env.INDEXNOW_KEY || '').trim();
  if (envKey) {
    return res.type('text/plain; charset=utf-8').send(`${envKey}\n`);
  }
  const keyPath = path.join(__dirname, 'indexnow-key.txt');
  if (!fs.existsSync(keyPath)) return res.status(404).end();
  return res.type('text/plain; charset=utf-8').send(fs.readFileSync(keyPath, 'utf-8'));
});
function injectMobileNavScript(html) {
  if (!html || html.includes('/mobile-nav.js')) return html;
  return html.replace('</body>', () => '<script src="/mobile-nav.js?v=1.3" defer></script>\n</body>');
}

app.get('/style.css', serveCompressedAsset('style.css', 'text/css; charset=utf-8'));
app.get('/app.js', serveCompressedAsset('app.js', 'application/javascript; charset=utf-8'));
app.get('/capacitor-bridge.js', serveCompressedAsset('capacitor-bridge.js', 'application/javascript; charset=utf-8'));
app.get('/mobile-nav.js', serveCompressedAsset('mobile-nav.js', 'application/javascript; charset=utf-8'));
app.get('/watch/watch.js', serveCompressedAsset('watch/watch.js', 'application/javascript; charset=utf-8'));
app.get('/watch/watch.css', serveCompressedAsset('watch/watch.css', 'text/css; charset=utf-8'));
app.get('/meal-plan/meal-plan.js', serveCompressedAsset('meal-plan/meal-plan.js', 'application/javascript; charset=utf-8'));
app.get('/meal-plan/meal-plan.css', serveCompressedAsset('meal-plan/meal-plan.css', 'text/css; charset=utf-8'));
app.get('/match/match.js', serveCompressedAsset('match/match.js', 'application/javascript; charset=utf-8'));
app.get('/match/match.css', serveCompressedAsset('match/match.css', 'text/css; charset=utf-8'));
app.get('/.well-known/assetlinks.json', (req, res) => {
  const filePath = path.join(__dirname, '.well-known', 'assetlinks.json');
  if (!fs.existsSync(filePath)) return res.status(404).end();
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'public, max-age=3600');
  return res.sendFile(filePath);
});

// Block public access to server source code, scripts, tests, dotfiles, and internal config/data files
const BLOCKED_STATIC_DIRS = new Set([
  '_posts',
  '_layouts',
  'tests',
  '__pycache__',
  'node_modules',
]);
const BLOCKED_STATIC_FILES = new Set([
  '/server.js',
  '/package.json',
  '/package-lock.json',
  '/requirements.txt',
  '/cname',
  '/creator_summaries.json',
  '/feed_alerts.json',
  '/indexnow_queue.json',
  '/shorts_channels.json',
]);
const BLOCKED_STATIC_EXT_RE = /\.(py|pyc|md|yml|yaml|lock|mjs|ts|sh)$/i;

app.use((req, res, next) => {
  let decodedPath = req.path || '/';
  try {
    decodedPath = decodeURIComponent(decodedPath);
  } catch {
    return res.status(400).end();
  }
  const normalized = decodedPath.replace(/\\/g, '/').replace(/\/+/g, '/');
  const trimmed = normalized.length > 1 ? normalized.replace(/\/+$/, '') : normalized;
  const lower = trimmed.toLowerCase();
  const segments = lower.split('/').filter(Boolean);

  if (
    segments.some((seg) => seg.startsWith('.')) ||
    (segments.length > 0 && BLOCKED_STATIC_DIRS.has(segments[0])) ||
    BLOCKED_STATIC_FILES.has(lower) ||
    BLOCKED_STATIC_EXT_RE.test(lower)
  ) {
    return res.status(404).end();
  }
  return next();
});

// Inject shared mobile bottom navigation script on static HTML pages (/creators/, /about/, /digest/, /vegan/*, etc.)
app.use((req, res, next) => {
  if (req.method !== 'GET') return next();
  try {
    const decodedPath = decodeURIComponent(req.path || '/');
    const rel = decodedPath.replace(/^\/+/, '');
    const rootWithSep = __dirname.endsWith(path.sep) ? __dirname : __dirname + path.sep;
    const baseCandidate = path.resolve(__dirname, rel);
    if (baseCandidate !== __dirname && !baseCandidate.startsWith(rootWithSep)) {
      return next();
    }
    const candidates = rel.endsWith('.html')
      ? [baseCandidate]
      : [path.join(baseCandidate, 'index.html'), `${baseCandidate}.html`];
    for (const filePath of candidates) {
      if (fs.existsSync(filePath) && fs.statSync(filePath).isFile()) {
        const html = fs.readFileSync(filePath, 'utf-8');
        return res.type('html').send(injectMobileNavScript(html));
      }
    }
  } catch {
    return next();
  }
  return next();
});

// Serve static site files
app.use(express.static(__dirname, { extensions: ['html'] }));

app.use((err, req, res, _next) => {
  console.error('Server error:', err);
  if (!res.headersSent) {
    res.status(500).json({ error: 'Internal server error' });
  }
});

app.listen(PORT, HOST, () => {
  console.log(`SearchVeg running at http://${HOST}:${PORT}`);
});
