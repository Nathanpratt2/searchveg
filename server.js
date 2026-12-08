import express from 'express';
import fs from 'fs';
import path from 'path';
import zlib from 'zlib';
import { fileURLToPath } from 'url';

import { GoogleGenAI } from '@google/genai';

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

function filterRecipesFromQuery(recipes, query) {
  if (!recipes.length) return [];
  const tax = getTaxonomy();
  const blogDisplay = tax.BLOG_DISPLAY_MAP || {};
  const { type, tag, cuisine, mood, diet, creator, q } = query;

  const tags = splitCsv(tag);
  const cuisines = splitCsv(cuisine);
  const moods = splitCsv(mood);
  const diets = splitCsv(diet);
  const creatorClean = (creator || '').toLowerCase().trim();

  const rawTokens = String(q || '').toLowerCase().trim().split(/\s+/).filter(Boolean);
  const positiveTerms = rawTokens.filter((t) => !t.startsWith('-') && t.length > 0);
  const negativeTerms = rawTokens.filter((t) => t.startsWith('-') && t.length > 1).map((t) => t.slice(1));

  const cuisineBitMask = cuisines.reduce((acc, c) => acc | (tax.CUISINE_BITS[c] || 0), 0);

  let results = recipes.filter((r) => {
    const { m, cz } = computeMasksForServer(r, tax);
    if (type === 'trending' && !r.is_trending) return false;
    if (type === 'meal' && !(m & MASK_MEAL)) return false;
    if (type === 'sweet' && !(m & MASK_SWEET)) return false;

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

    return true;
  });

  if (type === 'trending') {
    results = [...results].sort((a, b) => (b.trending_score || 0) - (a.trending_score || 0));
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
    const { type, tag, cuisine, mood, diet, creator, q, collection } = req.query;
    const hasFilter = Boolean(type || tag || cuisine || mood || diet || creator || q || collection);

    if (hasFilter) {
      let title = 'SearchVeg: Find the Best Vegan Recipes';
      let desc = 'Search thousands of fresh vegan recipes from top plant-based bloggers.';

      if (collection) {
        title = 'Shared Vegan Recipe Collection | SearchVeg';
        desc = 'Open this curated collection of vegan recipes on SearchVeg and save your favorites.';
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
app.get('/app.js', serveCompressedAsset('app.js', 'application/javascript; charset=utf-8'));

// Serve static site files
app.use(express.static(__dirname, { extensions: ['html'] }));

app.listen(PORT, HOST, () => {
  console.log(`SearchVeg running at http://${HOST}:${PORT}`);
});
