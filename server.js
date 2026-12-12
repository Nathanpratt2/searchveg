import express from 'express';
import fs from 'fs';
import path from 'path';
import zlib from 'zlib';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
app.use(express.json());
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
  layout = layout.replace(/\{\{\s*page\.title\s*\}\}/g, title);

  if (showMeta && formattedDate) {
    layout = layout.replace(
      /\{%\s*if page\.date\s*%\}([\s\S]*?)\{%\s*endif\s*%\}/,
      (_, inner) =>
        inner
          .replace(/\{\{\s*page\.author\s*\|\s*default:\s*"SearchVeg"\s*\}\}/g, author || 'SearchVeg')
          .replace(/\{\{\s*page\.date\s*\|\s*date:\s*"%B %d, %Y"\s*\}\}/g, formattedDate)
    );
  } else {
    layout = layout.replace(/\{%\s*if page\.date\s*%\}[\s\S]*?\{%\s*endif\s*%\}/, '');
  }

  layout = layout.replace(/\{\{\s*content\s*\}\}/g, content);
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
              .replace(/\{\{\s*post\.url\s*\}\}/g, post.url)
              .replace(/\{\{\s*post\.title\s*\}\}/g, post.title)
              .replace(/\{\{\s*post\.date\s*\|\s*date:\s*"%B %d, %Y"\s*\}\}/g, post.formattedDate)
              .replace(/\{\{\s*post\.excerpt[^}]*\}\}/g, post.excerpt)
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
      const matchesAllTags = tags.every((t) => (t === 'Protein' ? Boolean(m & MASK_PROTEIN) : rTags.includes(t)));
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
    results = [...results].sort((a, b) => (b.trending_score || 0) - (a.trending_score || 0));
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
  const matched = filterRecipesFromQuery(recipes, query);
  return (
    matched.find((r) => r.image && r.image.startsWith('http')) ||
    recipes.find((r) => r.image && r.image.startsWith('http')) ||
    null
  );
}

// Serve homepage with dynamic OpenGraph / Twitter preview tags when filtered or shared
app.get(['/', '/index.html'], (req, res, next) => {
  try {
    let html = getIndexHtmlTemplate();
    const { type, tag, cuisine, mood, diet, creator, q, collection, fridge, plan, view, season, produce } = req.query;
    const hasFilter = Boolean(type || tag || cuisine || mood || diet || creator || q || collection || fridge || plan || view === 'plan' || season);

    if (hasFilter) {
      let title = 'SearchVeg: Find the Best Vegan Recipes';
      let desc = 'Search thousands of fresh vegan recipes from top plant-based bloggers.';

      if (collection) {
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
        title = `${primary} Vegan Recipes | SearchVeg`;
        desc = `Top ${primary} vegan recipes curated daily across 100+ creators.`;
      } else if (diet) {
        const primary = String(diet).split(',')[0];
        title = `${primary} Vegan Recipes | SearchVeg`;
        desc = `Discover ${primary.toLowerCase()} plant-based recipes indexed by title and ingredients.`;
      } else if (mood) {
        const primary = String(mood).split(',')[0];
        title = `${primary} Vegan Recipes | SearchVeg`;
        desc = `Curated ${primary.toLowerCase()} vegan dishes for every craving.`;
      }

      const preview = pickPreviewRecipe(req.query);
      const previewImg = preview ? preview.image : 'https://searchveg.com/default.png';
      const reqPath = req.originalUrl && req.originalUrl !== '/index.html' ? req.originalUrl : '/';
      const shareUrl = `https://searchveg.com${reqPath}`;

      html = html
        .replace(/<title>[\s\S]*?<\/title>/, `<title>${escHtmlAttr(title)}</title>`)
        .replace(
          /(<meta[^>]*id="metaDesc"[^>]*content=")[^"]*("[^>]*>)/,
          `$1${escHtmlAttr(desc)}$2`
        )
        .replace(
          /(<meta[^>]*property="og:title"[^>]*content=")[^"]*("[^>]*>)/,
          `$1${escHtmlAttr(title)}$2`
        )
        .replace(
          /(<meta[^>]*property="og:description"[^>]*content=")[^"]*("[^>]*>)/,
          `$1${escHtmlAttr(desc)}$2`
        )
        .replace(
          /(<meta[^>]*property="og:image"[^>]*content=")[^"]*("[^>]*>)/,
          `$1${escHtmlAttr(previewImg)}$2`
        )
        .replace(
          /(<meta[^>]*property="og:url"[^>]*content=")[^"]*("[^>]*>)/,
          `$1${escHtmlAttr(shareUrl)}$2`
        )
        .replace(
          /(<meta[^>]*name="twitter:title"[^>]*content=")[^"]*("[^>]*>)/,
          `$1${escHtmlAttr(title)}$2`
        )
        .replace(
          /(<meta[^>]*name="twitter:description"[^>]*content=")[^"]*("[^>]*>)/,
          `$1${escHtmlAttr(desc)}$2`
        )
        .replace(
          /(<meta[^>]*name="twitter:image"[^>]*content=")[^"]*("[^>]*>)/,
          `$1${escHtmlAttr(previewImg)}$2`
        );
    }

    res.type('html').send(html);
  } catch (err) {
    next(err);
  }
});

// Server-side Gemini creator summary generator (on-demand refresh for new creators)
app.post('/api/creator-summary', async (req, res) => {
  try {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      return res.status(503).json({ error: 'GEMINI_API_KEY is not configured on the server.' });
    }
    const creatorName = String(req.body?.creator || '').trim();
    if (!creatorName) {
      return res.status(400).json({ error: 'Missing creator name.' });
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
    fs.writeFileSync(cachePath, JSON.stringify(cache, null, 2) + '\n', 'utf-8');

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
    return res.json({
      total: matched.length,
      offset,
      limit,
      recipes: slice,
    });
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

app.get('/api/similar', (req, res) => {
  try {
    const link = String(req.query.link || '').trim();
    const limit = Math.min(24, Math.max(1, Number.parseInt(String(req.query.limit || '8'), 10) || 8));
    if (!link) return res.status(400).json({ error: 'Missing required query param: link' });

    const recipes = getRecipesForMeta();
    const tax = getTaxonomy();
    const blogDisplay = tax.BLOG_DISPLAY_MAP || {};
    const cuisineNamesByBit = Object.fromEntries(
      Object.entries(tax.CUISINE_BITS || {}).map(([name, bit]) => [bit, name])
    );

    const target = recipes.find((r) => r.link === link);
    if (!target) return res.status(404).json({ error: 'Recipe not found.' });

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

    const scored = [];
    for (let i = 0; i < recipes.length; i++) {
      const cand = recipes[i];
      if (!cand || cand.link === target.link) continue;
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

      if (score < 24) continue;
      if ((tMasks.m & MASK_PROTEIN) && (cMasks.m & MASK_PROTEIN)) score += 4;
      if ((tMasks.m & MASK_COZY) && (cMasks.m & MASK_COZY)) score += 4;
      if ((tMasks.m & MASK_COMFORT) && (cMasks.m & MASK_COMFORT)) score += 4;
      if ((tMasks.m & MASK_FRESH) && (cMasks.m & MASK_FRESH)) score += 4;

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
      res.setHeader('Cache-Control', fileName.endsWith('.json') ? 'public, max-age=300' : 'public, max-age=3600');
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

app.get('/data.json', serveCompressedAsset('data.json', 'application/json; charset=utf-8'));
app.get('/data-initial.json', serveCompressedAsset('data-initial.json', 'application/json; charset=utf-8'));
app.get('/taxonomy.json', serveCompressedAsset('taxonomy.json', 'application/json; charset=utf-8'));
app.get('/spotlight.json', serveCompressedAsset('spotlight.json', 'application/json; charset=utf-8'));
app.get('/app.js', serveCompressedAsset('app.js', 'application/javascript; charset=utf-8'));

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
