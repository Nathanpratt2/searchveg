// --- SEARCHVEG CLIENT APPLICATION (MODULARIZED & BITMASK-ACCELERATED) ---

// Bitmask constants (must match recipe_classifier.py & taxonomy.json)
const MASK_MEAL = 1;
const MASK_SWEET = 2;
const MASK_PROTEIN = 4;
const MASK_HAS_NUT = 8;
const MASK_HAS_SOY = 16;
const MASK_FRESH = 32;
const MASK_COMFORT = 64;
const MASK_IMPRESS = 128;
const MASK_COZY = 256;

const CUISINE_BITS = {
    "American": 1,
    "Indian": 2,
    "Mexican": 4,
    "Italian": 8,
    "Asian": 16,
    "Middle Eastern": 32,
    "Mediterranean": 64,
    "French": 128,
    "Latin American / Caribbean": 256,
    "African": 512
};

const BLOG_DISPLAY_MAP = {
    "Rainbow Plant Life GF": "Rainbow Plant Life",
    "Vegan Richa GF": "Vegan Richa"
};

const FREE_NEGATION_RE = /\b(?:nut|peanut|almond|cashew|walnut|pecan|hazelnut|pistachio|macadamia|soy|soya|tofu|gluten|dairy|oil|sugar)[-\s]?free\b/g;

// Optional shared taxonomy loaded only on demand if legacy localStorage items lack precomputed bitmasks
let sharedTaxonomy = null;
function computeLegacyMasks(recipe) {
    if (recipe.m !== undefined) return { m: recipe.m, cz: recipe.cz || 0 };
    if (!sharedTaxonomy) {
        // Trigger background load for legacy localStorage saved items and return safe neutral mask
        fetch('/taxonomy.json')
            .then(r => (r.ok ? r.json() : null))
            .then(tax => {
                if (!tax) return;
                sharedTaxonomy = tax;
                if (isSavedView || isRecentView) applyFilters(false);
            })
            .catch(() => {});
        return { m: 0, cz: 0 };
    }
    const t = String(recipe.title || '').toLowerCase();
    const b = String(recipe.blog_name || '').toLowerCase();
    const ingText = Array.isArray(recipe.ing) ? recipe.ing.join(' ').toLowerCase() : '';
    let m = 0;

    const hasMeal = sharedTaxonomy.MEAL_KEYWORDS.some(k => t.includes(k));
    const hasSweet = sharedTaxonomy.SWEET_KEYWORDS.some(k => t.includes(k));
    const isFalseSweet = sharedTaxonomy.FALSE_SWEETS_IN_MEALS.some(k => t.includes(k));
    const isExplicitDessert = sharedTaxonomy.EXPLICIT_DESSERT_KEYWORDS.some(k => t.includes(k)) &&
        !sharedTaxonomy.EXPLICIT_DESSERT_EXCEPTIONS.some(k => t.includes(k));
    const isSide = t.includes('sauce') || t.includes('dressing') || t.includes('side') || t.includes('treats');
    if (hasMeal && (!hasSweet || isFalseSweet) && !isExplicitDessert && !isSide) m |= MASK_MEAL;

    const isFalseMeal = sharedTaxonomy.FALSE_MEALS_IN_SWEETS.some(k => t.includes(k));
    const isStrictSavory = sharedTaxonomy.STRICT_SAVORY.some(k => t.includes(k));
    if (hasSweet && (!hasMeal || isFalseMeal) && !isStrictSavory) m |= MASK_SWEET;

    if (sharedTaxonomy.PROTEIN_KEYWORDS.some(k => t.includes(k) || ingText.includes(k))) m |= MASK_PROTEIN;

    const cleanHay = `${t.replace(FREE_NEGATION_RE, ' ')} ${ingText}`;
    if (sharedTaxonomy.NUT_KEYWORDS.some(k => cleanHay.includes(k))) m |= MASK_HAS_NUT;
    if (sharedTaxonomy.SOY_KEYWORDS.some(k => cleanHay.includes(k))) m |= MASK_HAS_SOY;

    const moods = sharedTaxonomy.MOOD_KEYWORDS;
    if (moods.Fresh.some(k => t.includes(k) || b.includes(k)) && !t.includes('pasta salad') && !t.includes('macaroni')) m |= MASK_FRESH;
    if (moods.Comfort.some(k => t.includes(k) || b.includes(k))) m |= MASK_COMFORT;
    if (moods.Impress.some(k => t.includes(k) || b.includes(k))) m |= MASK_IMPRESS;
    if (moods.Cozy.some(k => t.includes(k) || b.includes(k))) m |= MASK_COZY;

    let cz = 0;
    for (const [cname, bit] of Object.entries(CUISINE_BITS)) {
        const kws = sharedTaxonomy.CUISINE_KEYWORDS[cname] || [];
        if (kws.some(k => t.includes(k))) cz |= bit;
    }
    recipe.m = m;
    recipe.cz = cz;
    return { m, cz };
}

// --- NAVIGATION LOGIC ---
const hamburgerBtn = document.getElementById('hamburgerBtn');
const navLinks = document.getElementById('navLinks');

if (hamburgerBtn && navLinks) {
    hamburgerBtn.addEventListener('click', function() {
        navLinks.classList.toggle('active');
        this.innerText = this.innerText === '☰' ? '✕' : '☰';
    });
}

// --- GLOBAL STATE ---
let allRecipes = [];
let currentContext = [];

const SUPABASE_URL = 'https://nwxnbqtipgygryqinexu.supabase.co';
const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im53eG5icXRpcGd5Z3J5cWluZXh1Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzM5NDI4MzcsImV4cCI6MjA4OTUxODgzN30.X4-KaumMxKBQqziYT7SY4N3EP9ZoHM4VFqj6jVW7Da0';

function trackInteraction(link, action) {
    const storageKey = `tracked_${action}_${link}`;
    if (localStorage.getItem(storageKey)) return;
    try {
        fetch(`${SUPABASE_URL}/rest/v1/recipe_interactions`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'apikey': SUPABASE_ANON_KEY,
                'Authorization': `Bearer ${SUPABASE_ANON_KEY}`
            },
            body: JSON.stringify({ link, action })
        });
        localStorage.setItem(storageKey, 'true');
    } catch {}
}

let renderedCount = 0;
let savedRecipesMap = new Map();
let isSavedView = false;
let isStrictSearch = false;

// --- WHIMSICAL: TYPEWRITER SEARCH PLACEHOLDERS ---
const vibes = [
    "Search: Pancakes, Lasagna, Tofu...",
    "Find your favorite blogger",
    "⬇️ More Recipe Filters",
    "⬇️ Shuffle to mix it up",
    "🎲 Not sure? Roll the dice!",
    "⬆️ Dark Mode: Press & hold logo",
    "💚 your favs for later",
    'Try, "One pot"',
    "Vegan Mac and Cheese 🧀",
    "No-bake treats? 🍰",
    "Taco Night? 🌮",
    "Try a new salad out 🥗",
    "Or something chocolatey? 🍫",
    "OK I'll leave you alone",
    "just kidding. Still here."
];

let vibeIndex = 0;
let charIndex = 0;
let isDeleting = false;
let typeSpeed = 100;

const sInput = document.getElementById('searchInput');
if (sInput) {
    sInput.addEventListener('focus', () => {
        sInput.placeholder = '';
        sInput.classList.remove('placeholder-mode');
    });
}

function typeWriter() {
    const input = document.getElementById('searchInput');
    if (!input) return;

    if (document.activeElement === input || input.value !== '') {
        input.classList.remove('placeholder-mode');
        setTimeout(typeWriter, 1000);
        return;
    }

    input.classList.add('placeholder-mode');
    const currentFullText = vibes[vibeIndex];

    if (isDeleting) {
        input.placeholder = currentFullText.substring(0, charIndex - 1);
        charIndex--;
        typeSpeed = 22;
    } else {
        input.placeholder = currentFullText.substring(0, charIndex + 1);
        charIndex++;
        typeSpeed = 90;
    }

    if (!isDeleting && charIndex === currentFullText.length) {
        isDeleting = true;
        typeSpeed = 3000;
    } else if (isDeleting && charIndex === 0) {
        isDeleting = false;
        vibeIndex = (vibeIndex + 1) % vibes.length;
        typeSpeed = 500;
    }

    setTimeout(typeWriter, typeSpeed);
}
typeWriter();

// Filtering State
let activeType = null;
let activeTags = new Set();
let activeCuisines = new Set();
let activeMoods = new Set();
let activeDiets = new Set();
let activeSubMenu = null;

const BATCH_SIZE = 48;

function showToast(message) {
    let toast = document.getElementById('svToast');
    if (!toast) {
        toast = document.createElement('div');
        toast.id = 'svToast';
        toast.style.cssText = 'position:fixed;bottom:24px;left:50%;transform:translateX(-50%);background:#333;color:#fff;padding:10px 18px;border-radius:20px;font-size:14px;font-weight:600;z-index:2000;box-shadow:0 4px 12px rgba(0,0,0,0.25);opacity:0;transition:opacity 0.2s ease;pointer-events:none;';
        document.body.appendChild(toast);
    }
    toast.textContent = message;
    toast.style.opacity = '1';
    clearTimeout(toast._timer);
    toast._timer = setTimeout(() => { toast.style.opacity = '0'; }, 2400);
}

// --- FAVORITES LOGIC ---
function loadSavedRecipes() {
    try {
        const raw = localStorage.getItem('saved_recipes');
        if (raw) {
            const arr = JSON.parse(raw);
            savedRecipesMap = new Map(arr.map(r => [r.link, r]));
        }
    } catch (e) {
        console.error("Failed to load saved recipes", e);
        savedRecipesMap = new Map();
    }
    updateSavedCount();
}

function saveToStorage() {
    try {
        const arr = Array.from(savedRecipesMap.values());
        localStorage.setItem('saved_recipes', JSON.stringify(arr));
        updateSavedCount();
    } catch (e) {
        console.error("Storage quota exceeded", e);
        showToast("Storage full! Could not save recipe.");
    }
}

function updateSavedCount() {
    const btn = document.getElementById('savedBtn');
    if (!btn) return;
    const count = savedRecipesMap.size;
    btn.innerText = `💚 Saved (${count})`;
    if (count === 0 && !isSavedView) {
        btn.style.opacity = '0.6';
        btn.style.pointerEvents = 'none';
    } else {
        btn.style.opacity = '1';
        btn.style.pointerEvents = 'auto';
    }
}

function toggleSave(e, recipeLink) {
    e.preventDefault();
    e.stopPropagation();

    let recipe = allRecipes.find(r => r.link === recipeLink);
    if (!recipe) recipe = savedRecipesMap.get(recipeLink);
    if (!recipe) return;

    const heartBtn = e.currentTarget;
    const card = heartBtn.closest('.card');

    if (savedRecipesMap.has(recipeLink)) {
        savedRecipesMap.delete(recipeLink);
        heartBtn.classList.remove('active');
        if (isSavedView && card) card.classList.add('dimmed');
    } else {
        savedRecipesMap.set(recipeLink, { ...recipe, savedAt: Date.now() });
        heartBtn.classList.add('active');
        const searchInput = document.getElementById('searchInput');
        const isSearching = searchInput && searchInput.value.trim().length > 0;
        trackInteraction(recipeLink, isSearching ? 'save_search' : 'save');
        if (isSavedView && card) card.classList.remove('dimmed');
    }
    saveToStorage();
}

function toggleSavedView(e) {
    if (e) e.preventDefault();
    const savedBtn = document.getElementById('savedBtn');
    const shareSavedBtn = document.getElementById('shareSavedBtn');
    const recentBtn = document.getElementById('recentBtn');

    if (isSavedView) {
        isSavedView = false;
        savedBtn.classList.remove('active-filter');
        shareSavedBtn.style.display = 'none';
    } else {
        if (savedRecipesMap.size === 0) return;
        isSavedView = true;
        isRecentView = false;
        collectionLinks = null;
        savedBtn.classList.add('active-filter');
        if (recentBtn) recentBtn.classList.remove('active-filter');
        shareSavedBtn.style.display = 'flex';
    }
    applyFilters(true);
}

// --- RECENTLY VIEWED & NEW SINCE LAST VISIT RETENTION ---
let recentRecipesMap = new Map();
let isRecentView = false;
let collectionLinks = null;
let prevVisitTs = 0;

function loadRecentRecipes() {
    try {
        const raw = localStorage.getItem('recent_recipes');
        if (raw) {
            const arr = JSON.parse(raw);
            recentRecipesMap = new Map(arr.map(r => [r.link, r]));
        }
    } catch {
        recentRecipesMap = new Map();
    }
    updateRecentCount();
}

function updateRecentCount() {
    const btn = document.getElementById('recentBtn');
    if (!btn) return;
    const count = recentRecipesMap.size;
    btn.innerText = `🕒 Recent (${count})`;
    btn.style.display = (count > 0 || isRecentView) ? 'inline-flex' : 'none';
}

function recordRecipeView(recipe) {
    if (!recipe || !recipe.link) return;
    if (recentRecipesMap.has(recipe.link)) recentRecipesMap.delete(recipe.link);
    recentRecipesMap.set(recipe.link, { ...recipe, viewedAt: Date.now() });
    while (recentRecipesMap.size > 24) {
        const oldestKey = recentRecipesMap.keys().next().value;
        recentRecipesMap.delete(oldestKey);
    }
    try {
        localStorage.setItem('recent_recipes', JSON.stringify(Array.from(recentRecipesMap.values())));
    } catch {}
    updateRecentCount();
}

function toggleRecentView(e) {
    if (e) e.preventDefault();
    const recentBtn = document.getElementById('recentBtn');
    const savedBtn = document.getElementById('savedBtn');
    const shareSavedBtn = document.getElementById('shareSavedBtn');

    if (isRecentView) {
        isRecentView = false;
        if (recentBtn) recentBtn.classList.remove('active-filter');
    } else {
        if (recentRecipesMap.size === 0) return;
        isRecentView = true;
        isSavedView = false;
        collectionLinks = null;
        if (recentBtn) recentBtn.classList.add('active-filter');
        if (savedBtn) savedBtn.classList.remove('active-filter');
        if (shareSavedBtn) shareSavedBtn.style.display = 'none';
    }
    applyFilters(true);
}

function safeGetStorage(key, defaultVal) {
    try {
        return JSON.parse(localStorage.getItem(key) || defaultVal);
    } catch {
        return JSON.parse(defaultVal);
    }
}

function safeSetStorage(key, value) {
    try {
        localStorage.setItem(key, JSON.stringify(value));
    } catch {}
}

function initVisitTracker() {
    try {
        const now = Date.now();
        const meta = safeGetStorage('sv_visit_meta', '{"currTs":0,"prevTs":0}');
        if (!meta.currTs) {
            safeSetStorage('sv_visit_meta', { currTs: now, prevTs: 0 });
            prevVisitTs = 0;
        } else if ((now - meta.currTs) > (2 * 60 * 60 * 1000)) {
            prevVisitTs = meta.currTs;
            safeSetStorage('sv_visit_meta', { currTs: now, prevTs: meta.currTs });
        } else {
            prevVisitTs = meta.prevTs || 0;
        }
    } catch {
        prevVisitTs = 0;
    }
}

function updateNewSinceLastVisitButton(recipes) {
    const btn = document.getElementById('newSinceBtn');
    if (!btn || !prevVisitTs || !recipes || recipes.length === 0) return;
    const newCount = recipes.filter(r => new Date(r.date).getTime() > prevVisitTs).length;
    if (newCount > 0 && newCount < recipes.length) {
        btn.innerText = `🆕 ${newCount} New`;
        btn.style.display = 'inline-flex';
    } else {
        btn.style.display = 'none';
    }
}

function encodeCollectionLinks(links) {
    try {
        const json = JSON.stringify(links);
        const b64 = btoa(unescape(encodeURIComponent(json)));
        return b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    } catch {
        return '';
    }
}

function decodeCollectionLinks(token) {
    try {
        let b64 = token.replace(/-/g, '+').replace(/_/g, '/');
        while (b64.length % 4) b64 += '=';
        const json = decodeURIComponent(escape(atob(b64)));
        const arr = JSON.parse(json);
        return Array.isArray(arr) ? arr.filter(u => typeof u === 'string' && u.startsWith('http')) : null;
    } catch {
        return null;
    }
}

function saveAllFromCollection() {
    if (!collectionLinks || collectionLinks.length === 0) return;
    const linkSet = new Set(collectionLinks);
    let added = 0;
    for (const r of allRecipes) {
        if (linkSet.has(r.link) && !savedRecipesMap.has(r.link)) {
            savedRecipesMap.set(r.link, { ...r, savedAt: Date.now() });
            added++;
        }
    }
    saveToStorage();
    document.querySelectorAll('.heart-btn').forEach(b => b.classList.add('active'));
    showToast(added > 0 ? `Saved ${added} recipes to your list!` : 'All recipes are already in your Saved list!');
}

loadRecentRecipes();
initVisitTracker();
loadSavedRecipes();

// --- UTILS ---
function debounce(func, wait) {
    let timeout;
    return function(...args) {
        clearTimeout(timeout);
        timeout = setTimeout(() => func.apply(this, args), wait);
    };
}

let searchAppearTimeout;
function logSearchAppearances(firstEightRecipes) {
    clearTimeout(searchAppearTimeout);
    searchAppearTimeout = setTimeout(() => {
        const currentSearch = document.getElementById('searchInput').value.trim();
        if (currentSearch.length > 0) {
            firstEightRecipes.forEach(recipe => trackInteraction(recipe.link, 'search_appear'));
        }
    }, 2000);
}

function levenshteinDistance(a, b) {
    if (a.length === 0) return b.length;
    if (b.length === 0) return a.length;
    const matrix = [];
    for (let i = 0; i <= b.length; i++) matrix[i] = [i];
    for (let j = 0; j <= a.length; j++) matrix[0][j] = j;
    for (let i = 1; i <= b.length; i++) {
        for (let j = 1; j <= a.length; j++) {
            if (b.charAt(i - 1) === a.charAt(j - 1)) {
                matrix[i][j] = matrix[i - 1][j - 1];
            } else {
                matrix[i][j] = Math.min(matrix[i - 1][j - 1] + 1, matrix[i][j - 1] + 1, matrix[i - 1][j] + 1);
            }
        }
    }
    return matrix[b.length][a.length];
}

function isFuzzyMatch(query, text) {
    if (text.includes(query)) return true;
    const queryTokens = query.split(/\s+/).filter(t => t.length > 0);
    const textTokens = text.split(/\s+/).filter(t => t.length > 0);

    return queryTokens.every(qToken =>
        textTokens.some(tToken => {
            if (Math.abs(qToken.length - tToken.length) > 2) return false;
            const dist = levenshteinDistance(qToken, tToken);
            if (qToken.length < 4) return dist === 0;
            if (qToken.length <= 7) return dist <= 1;
            return dist <= 2;
        })
    );
}

// --- VISIT TRACKING FOR SHUFFLE/LUCKY INTRO ANIMATION ---
try {
    const visitKey = 'shuffle_visit_data';
    const now = Date.now();
    const oneHour = 60 * 60 * 1000;
    let visitData = safeGetStorage(visitKey, '{"count": 0, "lastVisit": 0}');
    visitData.count = (now - visitData.lastVisit > oneHour) ? 1 : (visitData.count + 1);
    visitData.lastVisit = now;
    safeSetStorage(visitKey, visitData);

    if (visitData.count > 1) {
        const shuffleBtn = document.getElementById('shuffleIconBtn');
        const luckyBtn = document.getElementById('luckyBtn');
        if (shuffleBtn) shuffleBtn.classList.add('jiggle');
        if (luckyBtn) {
            setTimeout(() => {
                luckyBtn.classList.add('spin-catch');
                setTimeout(() => luckyBtn.classList.remove('spin-catch'), 600);
            }, 1000);
        }
    }
} catch (e) {
    console.error('Storage logic skipped', e);
}

let isFullDataLoaded = false;
let isFullDataLoading = false;
let isShuffled = false;

function ensureMinTrending(recipes) {
    const MIN_TRENDING = 7;
    let trendingCount = recipes.filter(r => r.is_trending).length;
    if (trendingCount < MIN_TRENDING && recipes.length > 0) {
        const fallbackCandidates = recipes
            .filter(r => !r.is_trending)
            .sort((a, b) => (b.trending_score || 0) - (a.trending_score || 0) || new Date(b.date) - new Date(a.date));
        for (const r of fallbackCandidates) {
            if (trendingCount >= MIN_TRENDING) break;
            r.is_trending = true;
            trendingCount++;
        }
    }
    return trendingCount;
}

function hydrateFullData(fullData) {
    allRecipes = fullData;
    const trendingCount = ensureMinTrending(allRecipes);
    updateNewSinceLastVisitButton(allRecipes);
    isFullDataLoaded = true;
    isFullDataLoading = false;

    if (trendingCount > 0) {
        const tBtn = document.getElementById('trendingBtn');
        if (tBtn) tBtn.style.display = '';
    }

    if (isSavedView || isRecentView) {
        const loader = document.getElementById('loader');
        if (loader && renderedCount >= currentContext.length) loader.style.display = 'none';
        return;
    }

    const { filtered } = computeFilteredRecipes();
    updateSEO(filtered);
    if (collectionLinks) {
        const bannerText = document.getElementById('collectionBannerText');
        if (bannerText) bannerText.textContent = `Shared Recipe Collection (${filtered.length} recipes)`;
    }

    if (currentContext.length === 0 || renderedCount === 0) {
        resetView(filtered);
        return;
    }

    const seen = new Set(currentContext.map(r => r.link + '|' + r.blog_name));
    const newItems = filtered.filter(r => !seen.has(r.link + '|' + r.blog_name));

    if (isShuffled) {
        for (let i = newItems.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [newItems[i], newItems[j]] = [newItems[j], newItems[i]];
        }
    }

    if (newItems.length > 0) currentContext.push(...newItems);

    const loader = document.getElementById('loader');
    const currentScrollY = window.scrollY || document.documentElement.scrollTop;
    const scrollHeight = Math.max(document.documentElement.scrollHeight, document.body.scrollHeight);
    const nearBottom = (window.innerHeight + currentScrollY) >= scrollHeight - 1000;

    if ((renderedCount < BATCH_SIZE || nearBottom) && renderedCount < currentContext.length) {
        renderNextBatch();
    } else if (loader) {
        loader.style.display = renderedCount < currentContext.length ? 'block' : 'none';
    }
}

function startBackgroundFullLoad(cacheBust) {
    if (isFullDataLoaded) return;
    isFullDataLoading = true;
    const loader = document.getElementById('loader');
    if (loader && currentContext.length > 0) loader.style.display = 'block';

    fetch('data.json?v=' + cacheBust)
        .then(response => {
            if (!response.ok) throw new Error('Failed to load full data');
            return response.json();
        })
        .then(fullData => hydrateFullData(fullData))
        .catch(err => {
            console.warn('Background full recipe fetch failed:', err);
            isFullDataLoading = false;
            if (loader && renderedCount >= currentContext.length) loader.style.display = 'none';
        });
}

const initialCacheBust = new Date().getTime();
fetch('data-initial.json?v=' + initialCacheBust)
    .then(response => {
        if (!response.ok) throw new Error('Initial payload unavailable');
        return response.json();
    })
    .then(data => {
        allRecipes = data;
        isFullDataLoading = true;
        const trendingCount = ensureMinTrending(allRecipes);
        updateNewSinceLastVisitButton(allRecipes);
        currentContext = allRecipes;

        if (trendingCount === 0) {
            const tBtn = document.getElementById('trendingBtn');
            if (tBtn) tBtn.style.display = 'none';
        }

        setupInfiniteScroll();
        parseURLState();
        setTimeout(() => startBackgroundFullLoad(initialCacheBust), 20);
    })
    .catch(() => {
        isFullDataLoading = true;
        fetch('data.json?v=' + initialCacheBust)
            .then(response => response.json())
            .then(data => {
                allRecipes = data;
                isFullDataLoaded = true;
                isFullDataLoading = false;
                const trendingCount = ensureMinTrending(allRecipes);
                updateNewSinceLastVisitButton(allRecipes);
                currentContext = allRecipes;

                if (trendingCount === 0) {
                    const tBtn = document.getElementById('trendingBtn');
                    if (tBtn) tBtn.style.display = 'none';
                }

                setupInfiniteScroll();
                parseURLState();
            })
            .catch(error => {
                isFullDataLoading = false;
                console.error('Error loading data:', error);
                document.getElementById('gallery').innerHTML = '<p style="text-align:center">Could not load recipes.</p>';
                document.getElementById('gallery').setAttribute('aria-busy', 'false');
                const tBtn = document.getElementById('trendingBtn');
                if (tBtn) tBtn.style.display = 'none';
            });
    });

window.addEventListener('popstate', () => parseURLState());

// --- DARK MODE LOGIC ---
let pressTimer;
let isLongPress = false;
const logoLink = document.querySelector('.logo-link');

function toggleDarkMode() {
    document.body.classList.toggle('dark-mode');
    if ("vibrate" in navigator) navigator.vibrate(50);
    const logoImg = document.getElementById('navLogoImg');
    if (document.body.classList.contains('dark-mode')) {
        localStorage.setItem('theme', 'dark');
        if (logoImg) logoImg.src = 'default_darkmode.png?v=2.1';
    } else {
        localStorage.removeItem('theme');
        if (logoImg) logoImg.src = 'default.png?v=2.1';
    }
}

function startPress() {
    isLongPress = false;
    pressTimer = setTimeout(() => {
        isLongPress = true;
        toggleDarkMode();
    }, 1000);
}

function cancelPress() {
    clearTimeout(pressTimer);
}

if (logoLink) {
    logoLink.addEventListener('mousedown', startPress);
    logoLink.addEventListener('touchstart', startPress);
    logoLink.addEventListener('mouseup', cancelPress);
    logoLink.addEventListener('mouseleave', cancelPress);
    logoLink.addEventListener('touchend', cancelPress);
    logoLink.addEventListener('click', (e) => {
        if (isLongPress) {
            e.preventDefault();
            isLongPress = false;
        }
    });
}

// --- URL & SEO LOGIC ---
function parseURLState() {
    const params = new URLSearchParams(window.location.search);

    activeType = null;
    activeTags.clear();
    activeCuisines.clear();
    activeMoods.clear();
    activeDiets.clear();
    activeSubMenu = null;
    isSavedView = false;
    isRecentView = false;
    collectionLinks = null;
    isStrictSearch = false;

    document.querySelectorAll('.btn').forEach(b => b.classList.remove('active-filter'));
    document.querySelectorAll('.dropdown-arrow').forEach(a => a.classList.remove('open'));
    const banner = document.getElementById('collectionBanner');
    if (banner) banner.style.display = 'none';
    const wrapper = document.getElementById('subControlsWrapper');
    if (wrapper) wrapper.classList.remove('open');
    ['moodChips', 'cuisineChips', 'dietChips'].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.style.display = 'none';
    });
    document.getElementById('searchInput').value = '';

    if (params.has('collection')) {
        const decoded = decodeCollectionLinks(params.get('collection'));
        if (decoded && decoded.length > 0) {
            collectionLinks = decoded;
            if (banner) banner.style.display = 'flex';
            const bannerText = document.getElementById('collectionBannerText');
            if (bannerText) bannerText.textContent = `Shared Recipe Collection (${decoded.length} recipes)`;
        }
    }

    if (params.has('creator')) {
        const creatorRaw = params.get('creator');
        const displayBlogger = BLOG_DISPLAY_MAP[creatorRaw] || creatorRaw;
        document.getElementById('searchInput').value = displayBlogger;
        isStrictSearch = true;
        toggleSearchButtons(true);
    } else if (params.has('q')) {
        document.getElementById('searchInput').value = params.get('q');
        toggleSearchButtons(true);
    } else {
        toggleSearchButtons(false);
    }

    if (params.has('view') && params.get('view') === 'saved') {
        isSavedView = true;
        document.getElementById('savedBtn').classList.add('active-filter');
        document.getElementById('shareSavedBtn').style.display = 'flex';
    } else if (params.has('view') && params.get('view') === 'recent') {
        isRecentView = true;
        const rBtn = document.getElementById('recentBtn');
        if (rBtn) rBtn.classList.add('active-filter');
        document.getElementById('shareSavedBtn').style.display = 'none';
    } else {
        document.getElementById('shareSavedBtn').style.display = 'none';
    }

    if (params.has('type')) {
        const type = params.get('type');
        activeType = type;
        if (type === 'meal') document.getElementById('mealsBtn').classList.add('active-filter');
        if (type === 'sweet') document.getElementById('sweetsBtn').classList.add('active-filter');
        if (type === 'trending') {
            const trendingBtn = document.getElementById('trendingBtn');
            if (trendingBtn) trendingBtn.classList.add('active-filter');
        }
        if (type === 'new_since') {
            const newBtn = document.getElementById('newSinceBtn');
            if (newBtn) newBtn.classList.add('active-filter');
        }
    }

    if (params.has('tag')) {
        params.get('tag').split(',').filter(Boolean).forEach(t => {
            activeTags.add(t);
            const btn = document.getElementById(t.toLowerCase() + 'Btn');
            if (btn) btn.classList.add('active-filter');
        });
    }

    if (params.has('mood')) {
        params.get('mood').split(',').filter(Boolean).forEach(m => {
            activeMoods.add(m);
            const chip = document.querySelector(`.mood-btn[data-mood="${m}"]`);
            if (chip) chip.classList.add('active-filter');
        });
    }

    if (params.has('diet')) {
        params.get('diet').split(',').filter(Boolean).forEach(d => {
            activeDiets.add(d);
            const chip = document.querySelector(`.diet-btn[data-diet="${d}"]`);
            if (chip) chip.classList.add('active-filter');
        });
    }

    if (params.has('cuisine')) {
        params.get('cuisine').split(',').filter(Boolean).forEach(c => {
            activeCuisines.add(c);
            const chip = document.querySelector(`.cuisine-btn[data-cuisine="${c}"]`);
            if (chip) chip.classList.add('active-filter');
        });
        if (activeCuisines.size > 0) toggleSubMenu(null, 'cuisine');
    }
    updateCuisinesButtonState();
    updateParentButtonStates();
    applyFilters(false);
}

function updateURL() {
    const params = new URLSearchParams();
    const searchVal = document.getElementById('searchInput').value;

    if (collectionLinks && collectionLinks.length > 0) {
        const tok = encodeCollectionLinks(collectionLinks);
        if (tok) params.set('collection', tok);
    }
    if (searchVal) {
        if (isStrictSearch) params.set('creator', searchVal);
        else params.set('q', searchVal);
    }
    if (isSavedView) params.set('view', 'saved');
    else if (isRecentView) params.set('view', 'recent');
    if (activeType) params.set('type', activeType);
    if (activeTags.size > 0) params.set('tag', Array.from(activeTags).join(','));
    if (activeCuisines.size > 0) params.set('cuisine', Array.from(activeCuisines).join(','));
    if (activeMoods.size > 0) params.set('mood', Array.from(activeMoods).join(','));
    if (activeDiets.size > 0) params.set('diet', Array.from(activeDiets).join(','));

    let cleanPath = window.location.pathname;
    if (cleanPath === '/' || cleanPath === '/index.html') cleanPath = '';
    const newURL = params.toString() ? `?${params.toString()}` : cleanPath;

    history.replaceState({}, '', newURL || '/');
    const canonical = document.getElementById('canonicalLink');
    if (canonical) {
        canonical.href = newURL.startsWith('?') ? `https://searchveg.com/${newURL}` : `https://searchveg.com/`;
    }
}

function updateNoIndexState(isZeroResults) {
    let meta = document.querySelector('meta[name="robots"]');
    if (isZeroResults) {
        if (!meta) {
            meta = document.createElement('meta');
            meta.name = 'robots';
            document.head.appendChild(meta);
        }
        meta.content = "noindex, follow";
    } else if (meta) {
        meta.content = "index, follow, max-image-preview:large";
    }
}

function updateSEO(currentRecipes = []) {
    let title = "SearchVeg";
    let desc = "Find fresh vegan recipes from top bloggers. Search by ingredients, diet types, or explore new plant-based dishes.";
    let breadcrumbName = "Home";

    const searchVal = document.getElementById('searchInput').value;
    const tagsArr = Array.from(activeTags);

    if (collectionLinks && collectionLinks.length > 0) {
        title = "Shared Vegan Recipe Collection | SearchVeg";
        desc = "Browse this shared collection of plant-based recipes on SearchVeg.";
        breadcrumbName = "Collection";
    } else if (isSavedView) {
        title = "My Saved Recipes | SearchVeg";
        desc = "Your personalized collection of saved vegan recipes.";
        breadcrumbName = "Saved";
    } else if (isRecentView) {
        title = "Recently Viewed Vegan Recipes | SearchVeg";
        desc = "Quickly revisit vegan recipes you opened recently on SearchVeg.";
        breadcrumbName = "Recent";
    } else if (searchVal) {
        const safeSearch = searchVal.replace(/</g, "&lt;").replace(/>/g, "&gt;");
        title = `${safeSearch} - Search | SearchVeg`;
        desc = `Best vegan recipes matching "${safeSearch}".`;
        breadcrumbName = `Search: ${safeSearch}`;
    } else if (activeType === 'new_since') {
        title = "New Vegan Recipes Since Your Last Visit | SearchVeg";
        desc = "Fresh plant-based recipes added since your last SearchVeg session.";
        breadcrumbName = "New Since Last Visit";
    } else if (activeType === 'meal') {
        title = "Vegan Dinner & Meal Ideas | SearchVeg";
        desc = "Discover savory vegan meals, dinners, and lunch ideas from top plant-based blogs.";
        breadcrumbName = "Meals";
    } else if (activeType === 'sweet') {
        title = "Vegan Sweets & Desserts | SearchVeg";
        desc = "Indulge in the best vegan desserts, cookies, cakes, and sweets.";
        breadcrumbName = "Sweets";
    } else if (activeType === 'trending') {
        title = "Trending Vegan Recipes | SearchVeg";
        desc = "The most popular, highly clicked, and saved vegan recipes right now.";
        breadcrumbName = "Trending";
    } else if (activeCuisines.size > 0) {
        const primaryCuisine = Array.from(activeCuisines)[0];
        title = `Vegan ${primaryCuisine} Recipes | SearchVeg`;
        desc = `Explore the best plant-based and vegan ${primaryCuisine} recipes updated daily.`;
        breadcrumbName = `${primaryCuisine} Cuisine`;
    } else if (tagsArr.length > 0) {
        const primaryTag = tagsArr[0];
        title = `${primaryTag} Vegan Recipes | SearchVeg`;
        desc = `Top rated ${primaryTag} vegan recipes updated daily.`;
        breadcrumbName = primaryTag;
    } else if (activeDiets.size > 0) {
        const primaryDiet = Array.from(activeDiets)[0];
        title = `${primaryDiet} Vegan Recipes | SearchVeg`;
        desc = `Explore ${primaryDiet.toLowerCase()} plant-based recipes filtered by title and ingredients.`;
        breadcrumbName = primaryDiet;
    } else if (activeMoods.size > 0) {
        const primaryMood = Array.from(activeMoods)[0];
        title = `${primaryMood} Vegan Recipes | SearchVeg`;
        desc = `Curated ${primaryMood.toLowerCase()} vegan dishes for every craving.`;
        breadcrumbName = primaryMood;
    }

    const pageH1 = document.getElementById('dynamicH1');
    if (pageH1) {
        pageH1.innerText = title === "SearchVeg" ? "Thousands of vegan recipes from 100+ creators" : title.split(" | ")[0];
    }

    document.title = title;
    const metaDesc = document.getElementById('metaDesc');
    if (metaDesc) metaDesc.content = desc;

    const previewImg = (currentRecipes && currentRecipes.length > 0 && currentRecipes[0].image)
        ? currentRecipes[0].image
        : 'https://searchveg.com/default.png';

    const setMeta = (selector, val) => {
        const el = document.querySelector(selector);
        if (el) el.content = val;
    };
    setMeta('meta[property="og:title"]', title);
    setMeta('meta[property="og:description"]', desc);
    setMeta('meta[property="og:image"]', previewImg);
    setMeta('meta[property="og:url"]', window.location.href);
    setMeta('meta[name="twitter:title"]', title);
    setMeta('meta[name="twitter:description"]', desc);
    setMeta('meta[name="twitter:image"]', previewImg);

    updateBreadcrumbSchema(breadcrumbName);
    updateItemListSchema(currentRecipes);
    updateNoIndexState(currentRecipes.length === 0);
}

function updateBreadcrumbSchema(currentItemName) {
    const oldScript = document.getElementById('dynamic-schema');
    if (oldScript) oldScript.remove();
    if (currentItemName === "Home") return;

    const script = document.createElement('script');
    script.id = 'dynamic-schema';
    script.type = 'application/ld+json';
    script.text = JSON.stringify({
        "@context": "https://schema.org",
        "@type": "BreadcrumbList",
        "itemListElement": [
            { "@type": "ListItem", "position": 1, "name": "Home", "item": "https://searchveg.com/" },
            { "@type": "ListItem", "position": 2, "name": currentItemName, "item": window.location.href }
        ]
    });
    document.head.appendChild(script);
}

function updateItemListSchema(recipes) {
    const oldScript = document.getElementById('item-list-schema');
    if (oldScript) oldScript.remove();
    if (!recipes || recipes.length === 0) return;

    const topRecipes = recipes.slice(0, 20);
    const script = document.createElement('script');
    script.id = 'item-list-schema';
    script.type = 'application/ld+json';
    script.text = JSON.stringify({
        "@context": "https://schema.org",
        "@type": "ItemList",
        "itemListElement": topRecipes.map((recipe, index) => ({
            "@type": "ListItem",
            "position": index + 1,
            "url": recipe.link,
            "name": recipe.title,
            "image": recipe.image
        }))
    });
    document.head.appendChild(script);
}

// --- RENDER LOGIC ---
function clearAllFilters() {
    const searchInput = document.getElementById('searchInput');
    if (searchInput) {
        searchInput.value = '';
        isStrictSearch = false;
        toggleSearchButtons(false);
    }

    activeType = null;
    activeTags.clear();
    activeCuisines.clear();
    activeMoods.clear();
    activeDiets.clear();
    isSavedView = false;
    isRecentView = false;
    collectionLinks = null;

    document.querySelectorAll('.btn').forEach(b => b.classList.remove('active-filter'));
    const banner = document.getElementById('collectionBanner');
    if (banner) banner.style.display = 'none';
    const shareSavedBtn = document.getElementById('shareSavedBtn');
    if (shareSavedBtn) shareSavedBtn.style.display = 'none';

    const wrapper = document.getElementById('subControlsWrapper');
    if (wrapper) wrapper.classList.remove('open');
    document.querySelectorAll('.dropdown-arrow').forEach(arrow => arrow.classList.remove('open'));
    activeSubMenu = null;

    applyFilters(true);
}

function renderNextBatch() {
    const gallery = document.getElementById('gallery');
    const loader = document.getElementById('loader');
    gallery.setAttribute('aria-busy', 'false');

    if (currentContext.length === 0) {
        if (isFullDataLoading && !isSavedView && !isRecentView) {
            gallery.innerHTML = '';
            loader.style.display = 'block';
            return;
        }
        gallery.innerHTML = `
            <div class="no-results" style="grid-column: 1 / -1; text-align: center; padding: 40px 20px; width: 100%;">
                <h3 style="margin-bottom: 10px;">No recipes found</h3>
                <p style="margin-bottom: 20px; opacity: 0.8;">Try a different combination of filters or search terms.</p>
                <button class="btn" onclick="clearAllFilters()" style="display: inline-flex; margin: 0 auto; border-color: #769F37; color: #769F37; cursor: pointer;">
                    ✕ Clear All Filters
                </button>
            </div>
        `;
        loader.style.display = 'none';
        return;
    }

    if (renderedCount >= currentContext.length) {
        loader.style.display = (isFullDataLoading && !isSavedView) ? 'block' : 'none';
        return;
    }

    const nextBatch = currentContext.slice(renderedCount, renderedCount + BATCH_SIZE);
    nextBatch.forEach((recipe, index) => {
        const isLcpCandidate = (renderedCount === 0 && index < 4);
        gallery.appendChild(createCard(recipe, isLcpCandidate));
    });

    renderedCount += nextBatch.length;
    loader.style.display = (renderedCount < currentContext.length || (isFullDataLoading && !isSavedView)) ? 'block' : 'none';
}

function createCard(recipe, isLcp = false) {
    const card = document.createElement('article');
    card.className = 'card';

    const isSaved = savedRecipesMap.has(recipe.link);
    if (isSavedView && !isSaved) card.className += ' dimmed';

    const link = document.createElement('a');
    link.className = 'card-link';
    link.href = recipe.link;
    link.target = "_blank";
    link.rel = "noopener noreferrer";

    let cardPressTimer = null;
    let wasSecretTriggered = false;
    let startX = 0;
    let startY = 0;

    const startCardPress = (e) => {
        if (e.button === 2) return;
        wasSecretTriggered = false;
        if (e.type === 'mousedown') {
            startX = e.clientX;
            startY = e.clientY;
        } else if (e.type === 'touchstart') {
            if (e.touches && e.touches.length > 1) return;
            startX = e.touches[0].clientX;
            startY = e.touches[0].clientY;
        }
        card.style.transform = "scale(0.95)";
        card.style.transition = "transform 5s ease-in";
        card.style.webkitTouchCallout = "none";

        cardPressTimer = setTimeout(() => {
            wasSecretTriggered = true;
            if ("vibrate" in navigator) navigator.vibrate([100, 50, 100]);
            window.open("https://www.justtherecipe.com/?url=" + encodeURIComponent(recipe.link), "_blank");
            cancelCardPress();
        }, 5000);
    };

    const cancelCardPress = () => {
        if (cardPressTimer) {
            clearTimeout(cardPressTimer);
            cardPressTimer = null;
        }
        card.style.transform = "";
        card.style.transition = "transform 0.2s";
        card.style.webkitTouchCallout = "";
    };

    const handleMove = (e) => {
        if (!cardPressTimer) return;
        let currentX = 0;
        let currentY = 0;
        if (e.type === 'mousemove') {
            currentX = e.clientX;
            currentY = e.clientY;
        } else if (e.type === 'touchmove') {
            if (e.touches && e.touches.length > 1) {
                cancelCardPress();
                return;
            }
            currentX = e.touches[0].clientX;
            currentY = e.touches[0].clientY;
        }
        if (Math.abs(currentX - startX) > 10 || Math.abs(currentY - startY) > 10) cancelCardPress();
    };

    card.addEventListener('mousedown', startCardPress);
    card.addEventListener('touchstart', startCardPress, { passive: true });
    card.addEventListener('mouseup', cancelCardPress);
    card.addEventListener('mouseleave', cancelCardPress);
    card.addEventListener('touchend', cancelCardPress);
    card.addEventListener('touchcancel', cancelCardPress);
    card.addEventListener('touchmove', handleMove, { passive: true });
    card.addEventListener('mousemove', handleMove);
    card.addEventListener('contextmenu', (e) => { if (cardPressTimer) e.preventDefault(); });

    link.onclick = (e) => {
        if (wasSecretTriggered) {
            e.preventDefault();
            wasSecretTriggered = false;
        } else {
            const searchInput = document.getElementById('searchInput');
            const isSearching = searchInput && searchInput.value.trim().length > 0;
            trackInteraction(recipe.link, isSearching ? 'click_search' : 'click');
            recordRecipeView(recipe);
        }
    };

    const img = document.createElement('img');
    img.src = recipe.image;
    img.width = 400;
    img.height = 250;
    img.alt = `${recipe.title} - Vegan Recipe by ${recipe.blog_name}`;
    img.decoding = "async";
    if (isLcp) {
        img.loading = "eager";
        img.setAttribute("fetchpriority", "high");
    } else {
        img.loading = "lazy";
    }
    img.referrerPolicy = "no-referrer";
    img.onerror = function() {
        this.onerror = null;
        this.src = 'logo.png';
        this.style.objectFit = 'contain';
        this.style.padding = '20px';
        this.style.boxSizing = 'border-box';
    };

    const info = document.createElement('div');
    info.className = 'info';

    const recipeDate = new Date(recipe.date);
    const hoursOld = (new Date() - recipeDate) / (1000 * 3600);

    let badgeHTML = '';
    if (recipe.is_trending) {
        badgeHTML += '<span class="trending-badge">🔥 Trending</span>';
    } else if (hoursOld < 20) {
        badgeHTML += '<span class="fresh-badge">New Today</span>';
    }

    if (Array.isArray(recipe.special_tags)) {
        recipe.special_tags.forEach(tag => {
            if (tag === 'WFPB') badgeHTML += '<span class="wfpb-badge">WFPB</span>';
            else if (tag === 'Easy') badgeHTML += '<span class="easy-badge">Easy</span>';
            else if (tag === 'Budget') badgeHTML += '<span class="budget-badge">Budget</span>';
            else if (tag === 'GF') badgeHTML += '<span class="gf-badge">GF</span>';
        });
    }

    const displayBlogger = BLOG_DISPLAY_MAP[recipe.blog_name] || recipe.blog_name;
    const safeTitle = recipe.title
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#039;");

    info.innerHTML = `
        <div class="meta-row">${badgeHTML}</div>
        <h2 class="title" title="${safeTitle}">${safeTitle}</h2>
    `;

    const bloggerDiv = document.createElement('div');
    bloggerDiv.className = 'blogger';
    bloggerDiv.title = `See all recipes by ${displayBlogger}`;
    bloggerDiv.style.cursor = 'pointer';
    bloggerDiv.style.position = 'relative';
    bloggerDiv.style.zIndex = '2';
    bloggerDiv.innerHTML = `by <span style="text-decoration: underline; text-decoration-color: transparent; transition: text-decoration-color 0.2s;" onmouseover="this.style.textDecorationColor='inherit'" onmouseout="this.style.textDecorationColor='transparent'">${displayBlogger}</span>`;
    bloggerDiv.onclick = (e) => filterByBlogger(e, recipe.blog_name);
    info.appendChild(bloggerDiv);

    const heartBtn = document.createElement('button');
    heartBtn.className = `action-btn heart-btn ${isSaved ? 'active' : ''}`;
    heartBtn.ariaLabel = isSaved ? "Unsave Recipe" : "Save Recipe";
    heartBtn.innerHTML = `<svg viewBox="0 0 24 24"><path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z"/></svg>`;
    heartBtn.onclick = (e) => toggleSave(e, recipe.link);

    const shareBtn = document.createElement('button');
    shareBtn.className = 'action-btn share-btn';
    shareBtn.ariaLabel = "Share Recipe";
    shareBtn.innerHTML = `<svg viewBox="0 0 24 24"><path d="M18 16.08c-.76 0-1.44.3-1.96.77L8.91 12.7c.05-.23.09-.46.09-.7s-.04-.47-.09-.7l7.05-4.11c.54.5 1.25.81 2.04.81 1.66 0 3-1.34 3-3s-1.34-3-3-3-3 1.34-3 3c0 .24.04.47.09.7L8.04 9.81C7.5 9.31 6.79 9 6 9c-1.66 0-3 1.34-3 3s1.34 3 3 3c.79 0 1.5-.31 2.04-.81l7.12 4.16c-.05.21-.08.43-.08.65 0 1.61 1.31 2.92 2.92 2.92 1.61 0 2.92-1.31 2.92-2.92s-1.31-2.92-2.92-2.92z"/></svg>`;
    shareBtn.onclick = (e) => shareRecipe(e, recipe.title, recipe.link);

    link.appendChild(img);
    link.appendChild(info);
    card.appendChild(heartBtn);
    card.appendChild(shareBtn);
    card.appendChild(link);
    return card;
}

function throttle(func, limit) {
    let lastFunc;
    let lastRan;
    return function() {
        const context = this;
        const args = arguments;
        if (!lastRan) {
            func.apply(context, args);
            lastRan = Date.now();
        } else {
            clearTimeout(lastFunc);
            lastFunc = setTimeout(() => {
                if ((Date.now() - lastRan) >= limit) {
                    func.apply(context, args);
                    lastRan = Date.now();
                }
            }, limit - (Date.now() - lastRan));
        }
    };
}

function setupInfiniteScroll() {
    let lastScrollY = window.scrollY || document.documentElement.scrollTop;
    let scrollUpDistance = 0;
    let isBouncing = false;

    const handleScroll = throttle(() => {
        const currentScrollY = window.scrollY || document.documentElement.scrollTop;
        const scrollBtn = document.getElementById("scrollTopBtn");
        const scrolled = currentScrollY > 300;

        if (scrollBtn) {
            scrollBtn.style.display = scrolled ? "flex" : "none";
            if (scrolled && currentScrollY < lastScrollY) {
                scrollUpDistance += (lastScrollY - currentScrollY);
                if (scrollUpDistance > 400 && !isBouncing) {
                    isBouncing = true;
                    scrollBtn.classList.add('btn-bounce');
                    setTimeout(() => {
                        scrollBtn.classList.remove('btn-bounce');
                        isBouncing = false;
                        scrollUpDistance = 0;
                    }, 1000);
                }
            } else {
                scrollUpDistance = 0;
            }
        }
        lastScrollY = currentScrollY;

        const scrollHeight = Math.max(document.documentElement.scrollHeight, document.body.scrollHeight);
        if ((window.innerHeight + currentScrollY) >= scrollHeight - 1000) {
            if (renderedCount < currentContext.length) renderNextBatch();
        }
    }, 150);

    window.addEventListener('scroll', handleScroll);
    document.getElementById("scrollTopBtn").addEventListener('click', () => {
        window.scrollTo({ top: 0, behavior: 'smooth' });
    });
}

function resetView(newContext) {
    currentContext = newContext;
    renderedCount = 0;
    document.getElementById('gallery').innerHTML = '';
    renderNextBatch();
}

function shuffleRecipes() {
    const btn = document.getElementById('shuffleIconBtn');
    if (btn) {
        btn.classList.remove('jiggle');
        void btn.offsetWidth;
        btn.classList.add('jiggle');
    }
    document.activeElement.blur();
    isShuffled = true;
    for (let i = currentContext.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [currentContext[i], currentContext[j]] = [currentContext[j], currentContext[i]];
    }
    renderedCount = 0;
    document.getElementById('gallery').innerHTML = '';
    renderNextBatch();
}

function feelingLucky() {
    const btn = document.getElementById('luckyBtn');
    const pool = (currentContext && currentContext.length > 0) ? currentContext : allRecipes;
    if (pool.length === 0) return;

    const randomRecipe = pool[Math.floor(Math.random() * pool.length)];
    recordRecipeView(randomRecipe);

    if (btn) {
        if (btn.classList.contains('spin-catch')) return;
        btn.classList.add('spin-catch');
        setTimeout(() => {
            btn.classList.remove('spin-catch');
            window.open(randomRecipe.link, '_blank');
        }, 1000);
    } else {
        window.open(randomRecipe.link, '_blank');
    }
}

function toggleType(e, type) {
    if (e) {
        e.preventDefault();
        if (e.currentTarget) e.currentTarget.blur();
    }
    document.activeElement.blur();

    const mealsBtn = document.getElementById('mealsBtn');
    const sweetsBtn = document.getElementById('sweetsBtn');
    const trendingBtn = document.getElementById('trendingBtn');
    const newSinceBtn = document.getElementById('newSinceBtn');

    [mealsBtn, sweetsBtn, trendingBtn, newSinceBtn].forEach(b => b && b.classList.remove('active-filter'));

    if (activeType === type) {
        activeType = null;
    } else {
        activeType = type;
        if (type === 'meal' && mealsBtn) mealsBtn.classList.add('active-filter');
        else if (type === 'sweet' && sweetsBtn) sweetsBtn.classList.add('active-filter');
        else if (type === 'trending' && trendingBtn) trendingBtn.classList.add('active-filter');
        else if (type === 'new_since' && newSinceBtn) newSinceBtn.classList.add('active-filter');
    }
    applyFilters(true);
}

function toggleTag(e, tagName) {
    if (e) e.preventDefault();
    document.activeElement.blur();
    const btn = document.getElementById(tagName.toLowerCase() + 'Btn');
    if (activeTags.has(tagName)) {
        activeTags.delete(tagName);
        if (btn) btn.classList.remove('active-filter');
    } else {
        activeTags.add(tagName);
        if (btn) btn.classList.add('active-filter');
    }
    updateParentButtonStates();
    applyFilters(true);
}

function toggleMood(e, moodName) {
    if (e) e.preventDefault();
    document.activeElement.blur();
    const btn = document.querySelector(`.mood-btn[data-mood="${moodName}"]`);
    if (activeMoods.has(moodName)) {
        activeMoods.delete(moodName);
        if (btn) btn.classList.remove('active-filter');
    } else {
        activeMoods.add(moodName);
        if (btn) btn.classList.add('active-filter');
    }
    updateParentButtonStates();
    applyFilters(true);
}

function toggleDiet(e, dietName) {
    if (e) e.preventDefault();
    document.activeElement.blur();
    const btn = document.querySelector(`.diet-btn[data-diet="${dietName}"]`);
    if (activeDiets.has(dietName)) {
        activeDiets.delete(dietName);
        if (btn) btn.classList.remove('active-filter');
    } else {
        activeDiets.add(dietName);
        if (btn) btn.classList.add('active-filter');
    }
    updateParentButtonStates();
    applyFilters(true);
}

function toggleSubMenu(e, menuName) {
    if (e) {
        e.preventDefault();
        if (e.currentTarget) e.currentTarget.blur();
    }
    const wrapper = document.getElementById('subControlsWrapper');
    const sections = {
        mood: { chips: 'moodChips', btn: 'moodsBtn' },
        cuisine: { chips: 'cuisineChips', btn: 'cuisinesBtn' },
        diet: { chips: 'dietChips', btn: 'dietsBtn' }
    };

    if (activeSubMenu === menuName) {
        wrapper.classList.remove('open');
        const btn = document.getElementById(sections[menuName].btn);
        if (btn) btn.querySelector('.dropdown-arrow').classList.remove('open');
        activeSubMenu = null;
    } else {
        Object.keys(sections).forEach(k => {
            const ch = document.getElementById(sections[k].chips);
            const bt = document.getElementById(sections[k].btn);
            if (ch) ch.style.display = 'none';
            if (bt) bt.querySelector('.dropdown-arrow').classList.remove('open');
        });
        const targetChips = document.getElementById(sections[menuName].chips);
        const targetBtn = document.getElementById(sections[menuName].btn);
        if (targetChips) targetChips.style.display = 'flex';
        if (targetBtn) targetBtn.querySelector('.dropdown-arrow').classList.add('open');
        wrapper.classList.add('open');
        activeSubMenu = menuName;
    }
}

function toggleCuisine(e, cuisineName) {
    if (e) {
        e.preventDefault();
        if (e.currentTarget) e.currentTarget.blur();
    }
    document.activeElement.blur();
    const btn = document.querySelector(`.cuisine-btn[data-cuisine="${cuisineName}"]`);
    if (activeCuisines.has(cuisineName)) {
        activeCuisines.delete(cuisineName);
        if (btn) btn.classList.remove('active-filter');
    } else {
        activeCuisines.add(cuisineName);
        if (btn) btn.classList.add('active-filter');
    }
    updateCuisinesButtonState();
    applyFilters(true);
}

function updateCuisinesButtonState() {
    const cuisinesBtn = document.getElementById('cuisinesBtn');
    if (cuisinesBtn) cuisinesBtn.classList.toggle('active-filter', activeCuisines.size > 0);
}

function updateParentButtonStates() {
    const moodsBtn = document.getElementById('moodsBtn');
    if (moodsBtn) {
        const hasMoodTag = activeTags.has('Easy') || activeTags.has('Budget');
        moodsBtn.classList.toggle('active-filter', hasMoodTag || activeMoods.size > 0);
    }
    const dietsBtn = document.getElementById('dietsBtn');
    if (dietsBtn) {
        const hasDietTag = activeTags.has('Protein') || activeTags.has('GF') || activeTags.has('WFPB');
        dietsBtn.classList.toggle('active-filter', hasDietTag || activeDiets.size > 0);
    }
}

function computeFilteredRecipes() {
    const rawInput = document.getElementById('searchInput').value;
    const excludeTerms = [];
    const cleanedRaw = rawInput.replace(/(?:^|\s)-([a-z0-9]+)/gi, (_, word) => {
        excludeTerms.push(word.toLowerCase());
        return ' ';
    });
    const term = cleanedRaw.toLowerCase().replace(/-/g, ' ').trim().replace(/\s+/g, ' ');
    const excludeRegexes = excludeTerms.map(ex => {
        const stem = ex.length > 3 ? ex.replace(/ies$/, 'y').replace(/(?:es|s)$/, '') : ex;
        return new RegExp(`\\b(?:${ex}|${stem}(?:e?s|ies)?)\\b`);
    });

    // 1. Source selection
    let source;
    if (collectionLinks && collectionLinks.length > 0) {
        const byLink = new Map(allRecipes.map(r => [r.link, r]));
        source = collectionLinks.map(l => byLink.get(l)).filter(Boolean);
    } else if (isSavedView) {
        source = Array.from(savedRecipesMap.values()).sort((a, b) => (b.savedAt || 0) - (a.savedAt || 0));
    } else if (isRecentView) {
        source = Array.from(recentRecipesMap.values()).sort((a, b) => (b.viewedAt || 0) - (a.viewedAt || 0));
    } else {
        source = allRecipes;
    }

    // Build unified bitmasks for instant single-pass filtering
    let cuisineNeedMask = 0;
    activeCuisines.forEach(c => { cuisineNeedMask |= (CUISINE_BITS[c] || 0); });

    let moodNeedMask = 0;
    if (activeMoods.has('Fresh')) moodNeedMask |= MASK_FRESH;
    if (activeMoods.has('Comfort')) moodNeedMask |= MASK_COMFORT;
    if (activeMoods.has('Impress')) moodNeedMask |= MASK_IMPRESS;
    if (activeMoods.has('Cozy')) moodNeedMask |= MASK_COZY;

    const wantProteinTag = activeTags.has('Protein');
    const strictTags = Array.from(activeTags).filter(t => t !== 'Protein');
    const wantNutFree = activeDiets.has('Nut Free');
    const wantSoyFree = activeDiets.has('Soy Free');
    const hasSearch = term.length > 0 || excludeRegexes.length > 0;
    const strictTerm = rawInput.toLowerCase().replace(/-/g, ' ').trim();

    // 2. Single-pass filter over recipes using precomputed masks + text/exclusions
    const filtered = [];
    for (let i = 0; i < source.length; i++) {
        const r = source[i];
        const { m, cz } = (r.m !== undefined) ? { m: r.m, cz: r.cz || 0 } : computeLegacyMasks(r);

        if (activeType === 'meal' && !(m & MASK_MEAL)) continue;
        if (activeType === 'sweet' && !(m & MASK_SWEET)) continue;
        if (activeType === 'trending' && !r.is_trending) continue;
        if (activeType === 'new_since' && (!prevVisitTs || new Date(r.date).getTime() <= prevVisitTs)) continue;

        if (wantProteinTag && !(m & MASK_PROTEIN)) continue;
        if (strictTags.length > 0) {
            const rTags = r.special_tags || [];
            let missingTag = false;
            for (let k = 0; k < strictTags.length; k++) {
                if (!rTags.includes(strictTags[k])) { missingTag = true; break; }
            }
            if (missingTag) continue;
        }

        if (cuisineNeedMask && !(cz & cuisineNeedMask)) continue;
        if (moodNeedMask && !(m & moodNeedMask)) continue;
        if (wantNutFree && (m & MASK_HAS_NUT)) continue;
        if (wantSoyFree && (m & MASK_HAS_SOY)) continue;

        if (hasSearch) {
            if (isStrictSearch) {
                const displayBlogger = (BLOG_DISPLAY_MAP[r.blog_name] || r.blog_name).toLowerCase().replace(/-/g, ' ');
                const rawBlogger = r.blog_name.toLowerCase().replace(/-/g, ' ');
                if (displayBlogger !== strictTerm && rawBlogger !== strictTerm) continue;
            } else {
                const title = r.title.toLowerCase().replace(/-/g, ' ');
                const ingText = Array.isArray(r.ing) ? r.ing.join(' ').toLowerCase() : '';

                if (excludeRegexes.length > 0) {
                    const cleanExclHaystack = `${r.title.toLowerCase().replace(FREE_NEGATION_RE, ' ')} ${ingText}`;
                    if (excludeRegexes.some(re => re.test(cleanExclHaystack))) continue;
                }

                if (term.length > 0) {
                    if (term === 'protein') {
                        if (!(m & MASK_PROTEIN)) continue;
                    } else {
                        const blogger = r.blog_name.toLowerCase().replace(/-/g, ' ');
                        const tags = (r.special_tags || []).join(' ').toLowerCase().replace(/-/g, ' ');
                        if (!isFuzzyMatch(term, `${title} ${blogger} ${tags} ${ingText}`)) continue;
                    }
                }
            }
        }

        filtered.push(r);
    }

    if (activeType === 'trending') {
        filtered.sort((a, b) => (b.trending_score || 0) - (a.trending_score || 0));
    }

    return { filtered, term };
}

function applyFilters(pushState = true) {
    isShuffled = false;
    const { filtered, term } = computeFilteredRecipes();

    if (pushState) updateURL();
    updateSEO(filtered);
    resetView(filtered);

    if (term.length > 0 && filtered.length > 0 && !isStrictSearch) {
        logSearchAppearances(filtered.slice(0, 8));
    } else if (term.length === 0 && typeof searchAppearTimeout !== 'undefined') {
        clearTimeout(searchAppearTimeout);
    }
}

const processSearchChange = debounce(() => applyFilters(true), 300);

const searchInput = document.getElementById('searchInput');
const clearBtn = document.getElementById('clearBtn');
const shareSearchBtn = document.getElementById('shareSearchBtn');

function toggleSearchButtons(hasText) {
    if (clearBtn) clearBtn.style.display = hasText ? 'block' : 'none';
    if (shareSearchBtn) shareSearchBtn.style.display = hasText ? 'block' : 'none';
}

if (searchInput) {
    searchInput.addEventListener('keyup', (e) => {
        isStrictSearch = false;
        toggleSearchButtons(searchInput.value.length > 0);
        if (e.key === 'Enter') searchInput.blur();
        processSearchChange();
    });
}

if (clearBtn) {
    clearBtn.addEventListener('click', () => {
        searchInput.value = '';
        searchInput.focus();
        isStrictSearch = false;
        toggleSearchButtons(false);
        applyFilters(true);
    });
}

function filterByBlogger(e, bloggerName) {
    e.preventDefault();
    e.stopPropagation();

    activeType = null;
    activeTags.clear();
    activeCuisines.clear();
    activeMoods.clear();
    activeDiets.clear();
    activeSubMenu = null;
    isSavedView = false;
    isRecentView = false;
    collectionLinks = null;

    document.querySelectorAll('.btn').forEach(b => b.classList.remove('active-filter'));
    document.querySelectorAll('.dropdown-arrow').forEach(arrow => arrow.classList.remove('open'));
    const shareSavedBtn = document.getElementById('shareSavedBtn');
    if (shareSavedBtn) shareSavedBtn.style.display = 'none';
    const banner = document.getElementById('collectionBanner');
    if (banner) banner.style.display = 'none';

    const wrapper = document.getElementById('subControlsWrapper');
    if (wrapper) wrapper.classList.remove('open');
    ['moodChips', 'cuisineChips', 'dietChips'].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.style.display = 'none';
    });
    updateCuisinesButtonState();
    updateParentButtonStates();

    const displayBlogger = BLOG_DISPLAY_MAP[bloggerName] || bloggerName;
    searchInput.value = displayBlogger;
    toggleSearchButtons(true);
    isStrictSearch = true;

    applyFilters(true);
    window.scrollTo({ top: 0, behavior: 'smooth' });
}

if (shareSearchBtn) {
    shareSearchBtn.addEventListener('click', () => {
        const url = window.location.href;
        if (navigator.share) {
            navigator.share({ title: document.title || 'SearchVeg Recipes', url }).catch(console.error);
        } else if (navigator.clipboard) {
            navigator.clipboard.writeText(url).then(() => showToast("Search URL copied to clipboard!"));
        }
    });
}

// --- PWA INSTALL LOGIC ---
let deferredPrompt;
const installBtn = document.getElementById('installBtn');

window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredPrompt = e;
    try {
        const visitData = JSON.parse(localStorage.getItem('shuffle_visit_data') || '{"count": 0}');
        if (visitData.count > 1 && installBtn) installBtn.style.display = 'flex';
    } catch {}
});

async function installPWA() {
    if (!deferredPrompt) return;
    if (installBtn) installBtn.style.display = 'none';
    deferredPrompt.prompt();
    await deferredPrompt.userChoice;
    deferredPrompt = null;
}

window.addEventListener('appinstalled', () => {
    if (installBtn) installBtn.style.display = 'none';
    deferredPrompt = null;
});

function shareSavedList() {
    if (savedRecipesMap.size === 0) {
        showToast("No saved recipes to share!");
        return;
    }

    const recipes = Array.from(savedRecipesMap.values()).sort((a, b) => (b.savedAt || 0) - (a.savedAt || 0));
    const links = recipes.slice(0, 15).map(r => r.link);
    const token = encodeCollectionLinks(links);
    const collectionUrl = token ? `${window.location.origin}/?collection=${token}` : `${window.location.origin}/`;

    let text = `My Saved Vegan Recipes (${recipes.length}) on SearchVeg:\n${collectionUrl}\n\nIncludes:\n`;
    recipes.slice(0, 5).forEach(r => { text += `• ${r.title}\n`; });

    if (navigator.share) {
        navigator.share({
            title: `My Saved Vegan Recipes (${recipes.length}) | SearchVeg`,
            text: `Check out my saved vegan recipes on SearchVeg:`,
            url: collectionUrl
        }).catch(console.error);
    } else if (navigator.clipboard) {
        navigator.clipboard.writeText(text).then(() => showToast("Shareable collection link copied!"));
    }
}

if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
        navigator.serviceWorker.register('/sw.js').catch(() => {});
    });
}

function shareRecipe(e, title, link) {
    e.preventDefault();
    e.stopPropagation();
    const isSearching = searchInput && searchInput.value.trim().length > 0;
    trackInteraction(link, isSearching ? 'share_search' : 'share');

    if (navigator.share) {
        navigator.share({ title, url: link }).catch(console.error);
    } else if (navigator.clipboard) {
        navigator.clipboard.writeText(link).then(() => showToast("Link copied to clipboard!"));
    }
}

// --- APP INACTIVITY REFRESH LOGIC ---
safeSetStorage('app_last_hidden', Date.now());
document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") {
        safeSetStorage('app_last_hidden', Date.now());
    } else if (document.visibilityState === "visible") {
        const lastHidden = safeGetStorage('app_last_hidden', "0");
        const ONE_HOUR = 60 * 60 * 1000;
        if (lastHidden > 0 && (Date.now() - lastHidden > ONE_HOUR)) {
            const cleanPath = window.location.pathname;
            window.location.href = (cleanPath === '' || cleanPath === '/') ? '/' : cleanPath;
        } else {
            safeSetStorage('app_last_hidden', Date.now());
        }
    }
});
