import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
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

// Serve static site files
app.use(express.static(__dirname, { extensions: ['html'] }));

app.listen(PORT, HOST, () => {
  console.log(`SearchVeg running at http://${HOST}:${PORT}`);
});
