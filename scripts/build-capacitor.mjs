#!/usr/bin/env node
/**
 * Builds a clean, self-contained static web bundle in `dist/` for Capacitor (`npx cap sync android`).
 * - Copies only production web assets (HTML, CSS, JS, JSON datasets, icons, static hubs)
 * - Excludes server.js, node_modules, Python scripts, tests, .git, .github, and dev screenshots in public/
 * - Optionally injects SEARCHVEG_API_BASE_URL from env into dist/capacitor-config.js (never private secrets)
 * - Verifies zero hardcoded localhost URLs exist in dist/ JS bundles
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const DIST = path.join(ROOT, 'dist');

const ROOT_FILES = [
  'index.html',
  '404.html',
  'manifest.json',
  'app.js',
  'mobile-nav.js',
  'capacitor-bridge.js',
  'style.css',
  'sw.js',
  'logo.png',
  'default.png',
  'default_darkmode.png',
  'data-initial.json',
  'data.json',
  'videos-initial.json',
  'videos.json',
  'taxonomy.json',
  'spotlight.json',
  'creator_summaries.json',
];

const ROOT_DIRS = [
  'watch',
  'about',
  'privacy',
  'digest',
  'blog',
  'creators',
  'vegan',
  'assets',
];

function copyRecursive(src, dest) {
  const stat = fs.statSync(src);
  if (stat.isDirectory()) {
    fs.mkdirSync(dest, { recursive: true });
    for (const entry of fs.readdirSync(src)) {
      if (entry.startsWith('.') || entry === '__pycache__') continue;
      copyRecursive(path.join(src, entry), path.join(dest, entry));
    }
  } else {
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.copyFileSync(src, dest);
  }
}

function getDirSize(dirPath) {
  let total = 0;
  for (const entry of fs.readdirSync(dirPath)) {
    const full = path.join(dirPath, entry);
    const st = fs.statSync(full);
    total += st.isDirectory() ? getDirSize(full) : st.size;
  }
  return total;
}

fs.rmSync(DIST, { recursive: true, force: true });
fs.mkdirSync(DIST, { recursive: true });

for (const file of ROOT_FILES) {
  const src = path.join(ROOT, file);
  if (fs.existsSync(src)) {
    fs.copyFileSync(src, path.join(DIST, file));
  }
}

for (const dir of ROOT_DIRS) {
  const src = path.join(ROOT, dir);
  if (fs.existsSync(src)) {
    copyRecursive(src, path.join(DIST, dir));
  }
}

// Optional public runtime config injected from environment (no secrets)
const apiBaseUrl = String(process.env.SEARCHVEG_API_BASE_URL || process.env.VITE_API_BASE_URL || '').trim().replace(/\/+$/, '');
const publicOrigin = String(process.env.SEARCHVEG_PUBLIC_ORIGIN || 'https://searchveg.com').trim().replace(/\/+$/, '');
const runtimeConfigJs =
  `window.SEARCHVEG_CONFIG = Object.assign({}, window.SEARCHVEG_CONFIG, ${JSON.stringify({
    PUBLIC_WEB_ORIGIN: publicOrigin,
    API_BASE_URL: apiBaseUrl,
  })});\n`;
fs.writeFileSync(path.join(DIST, 'capacitor-config.js'), runtimeConfigJs, 'utf-8');

// Inject capacitor-config.js before capacitor-bridge.js in dist HTML entry points when API_BASE_URL is configured
if (apiBaseUrl) {
  const injectInHtml = (dirPath) => {
    for (const entry of fs.readdirSync(dirPath)) {
      const full = path.join(dirPath, entry);
      const st = fs.statSync(full);
      if (st.isDirectory()) {
        injectInHtml(full);
      } else if (entry.endsWith('.html')) {
        const html = fs.readFileSync(full, 'utf-8');
        if (html.includes('/capacitor-bridge.js') && !html.includes('/capacitor-config.js')) {
          const updated = html.replace(
            '<script src="/capacitor-bridge.js',
            '<script src="/capacitor-config.js"></script>\n<script src="/capacitor-bridge.js'
          );
          fs.writeFileSync(full, updated, 'utf-8');
        }
      }
    }
  };
  injectInHtml(DIST);
}

// Sanity check: verify no hardcoded localhost API/HTTP URLs in shipped client JS
const jsToAudit = ['app.js', 'mobile-nav.js', 'capacitor-bridge.js', path.join('watch', 'watch.js')];
for (const rel of jsToAudit) {
  const full = path.join(DIST, rel);
  if (!fs.existsSync(full)) continue;
  const content = fs.readFileSync(full, 'utf-8');
  if (/https?:\/\/localhost[:/]/i.test(content)) {
    console.error(`ERROR: Hardcoded localhost URL found in dist/${rel}`);
    process.exit(1);
  }
}

const totalMB = (getDirSize(DIST) / (1024 * 1024)).toFixed(2);
console.log(`✓ Capacitor static bundle built in dist/ (${totalMB} MB)${apiBaseUrl ? ` with API_BASE_URL=${apiBaseUrl}` : ' (offline-first local JSON mode)'}`);
