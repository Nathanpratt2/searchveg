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
const MASK_SNACK = 512;

const SNACK_ALWAYS_KWS = [
    'dip', 'hummus', 'salsa', 'guacamole', 'dressing', 'smoothie', 'latte',
    'cocktail', 'mocktail', 'crackers', 'popcorn', 'granola',
    'energy ball', 'energy bite', 'bliss ball'
];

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

    const snackKws = sharedTaxonomy.SNACK_SIDE_DRINK_KEYWORDS || [];
    const hasSnackKw = snackKws.some(k => t.includes(k));
    if (
        (hasSnackKw && !(m & MASK_MEAL) && !(m & MASK_SWEET)) ||
        (isSide && !(m & MASK_SWEET)) ||
        SNACK_ALWAYS_KWS.some(k => t.includes(k))
    ) {
        m |= MASK_SNACK;
    }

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
    const closeMobileMenu = () => {
        navLinks.classList.remove('active');
        hamburgerBtn.innerText = '☰';
        hamburgerBtn.setAttribute('aria-expanded', 'false');
    };
    hamburgerBtn.setAttribute('aria-expanded', 'false');
    hamburgerBtn.addEventListener('click', function(e) {
        e.stopPropagation();
        const isOpen = navLinks.classList.toggle('active');
        this.innerText = isOpen ? '✕' : '☰';
        this.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
    });
    document.addEventListener('click', (e) => {
        if (navLinks.classList.contains('active') && !e.target.closest('.main-nav')) {
            closeMobileMenu();
        }
    });
    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && navLinks.classList.contains('active')) {
            closeMobileMenu();
        }
    });
}

// --- GLOBAL STATE ---
let allRecipes = [];
let currentContext = [];

const SV_NATIVE = (typeof window !== 'undefined' && window.SearchVegNative) || null;
const SUPABASE_URL = (SV_NATIVE && SV_NATIVE.SUPABASE_URL) || 'https://nwxnbqtipgygryqinexu.supabase.co';
const SUPABASE_ANON_KEY = (SV_NATIVE && SV_NATIVE.SUPABASE_ANON_KEY) || 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im53eG5icXRpcGd5Z3J5cWluZXh1Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzM5NDI4MzcsImV4cCI6MjA4OTUxODgzN30.X4-KaumMxKBQqziYT7SY4N3EP9ZoHM4VFqj6jVW7Da0';

function svFetch(url, opts, timeoutMs) {
    if (SV_NATIVE && typeof SV_NATIVE.fetchWithTimeout === 'function') {
        return SV_NATIVE.fetchWithTimeout(url, opts, timeoutMs);
    }
    return fetch(url, opts);
}

function svBuildApiUrl(apiPath) {
    if (SV_NATIVE && typeof SV_NATIVE.buildApiUrl === 'function') {
        return SV_NATIVE.buildApiUrl(apiPath);
    }
    return apiPath;
}

function svBuildPublicUrl(pathOrQuery) {
    if (SV_NATIVE && typeof SV_NATIVE.buildPublicUrl === 'function') {
        return SV_NATIVE.buildPublicUrl(pathOrQuery);
    }
    const raw = String(pathOrQuery || '/');
    if (/^https?:\/\//i.test(raw)) return raw;
    return `${window.location.origin}${raw.startsWith('/') ? raw : `/${raw}`}`;
}

function svOpenExternal(url) {
    if (SV_NATIVE && typeof SV_NATIVE.openExternalUrl === 'function') {
        SV_NATIVE.openExternalUrl(url);
        return;
    }
    window.open(url, '_blank', 'noopener,noreferrer');
}

function svShare(opts) {
    if (SV_NATIVE && typeof SV_NATIVE.shareContent === 'function') {
        SV_NATIVE.shareContent(opts);
        return;
    }
    const { title, text, url, clipboardText, onCopied } = opts || {};
    if (navigator.share) {
        const payload = { title: title || 'SearchVeg' };
        if (text) payload.text = text;
        if (url) payload.url = url;
        navigator.share(payload).catch(() => {});
    } else if (navigator.clipboard && (clipboardText || url || text)) {
        navigator.clipboard.writeText(clipboardText || url || text).then(() => {
            if (onCopied) onCopied();
        }).catch(() => {});
    }
}

const TRACKED_EVENTS_KEY = 'sv_tracked_events';
const MAX_TRACKED_EVENTS = 500;
let trackedEventsList = [];
let trackedEventsSet = new Set();

function initTrackedEvents() {
    try {
        const raw = localStorage.getItem(TRACKED_EVENTS_KEY);
        if (raw) {
            const parsed = JSON.parse(raw);
            if (Array.isArray(parsed)) {
                trackedEventsList = parsed.slice(-MAX_TRACKED_EVENTS);
                trackedEventsSet = new Set(trackedEventsList);
            }
        }
        // Purge legacy unbounded tracked_* localStorage keys
        const legacyKeys = [];
        for (let i = 0; i < localStorage.length; i++) {
            const k = localStorage.key(i);
            if (k && k.startsWith('tracked_')) legacyKeys.push(k);
        }
        legacyKeys.forEach(k => localStorage.removeItem(k));
    } catch {}
}
initTrackedEvents();

function normalizeTrendingTrackUrl(rawUrl) {
    try {
        const u = new URL(String(rawUrl || '').trim());
        const host = u.hostname.toLowerCase().replace(/^www\./, '');
        const pathname = u.pathname.replace(/\/+$/, '').toLowerCase();
        return `${host}${pathname}`;
    } catch {
        return String(rawUrl || '').trim().toLowerCase();
    }
}

function getTrendingActionFamily(action) {
    const a = String(action || '');
    if (a === 'click' || a === 'click_search' || a === 'click_similar') return 'click';
    if (a === 'save' || a === 'save_search' || a === 'watch_save') return 'save';
    if (a === 'share' || a === 'share_search' || a === 'watch_share') return 'share';
    if (a.startsWith('watch_complete')) return 'watch_complete';
    return a;
}

function trackInteraction(link, action) {
    if (!link || !action) return;
    const family = getTrendingActionFamily(action);
    const normUrl = normalizeTrendingTrackUrl(link);
    const eventKey = `${family}|${normUrl}`;
    const legacyKey = `${action}|${link}`;
    const legacyFamilyRawKey = `${family}|${link}`;
    if (
        trackedEventsSet.has(eventKey) ||
        trackedEventsSet.has(legacyKey) ||
        trackedEventsSet.has(legacyFamilyRawKey)
    ) {
        return;
    }
    try {
        fetch(`${SUPABASE_URL}/rest/v1/recipe_interactions`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'apikey': SUPABASE_ANON_KEY,
                'Authorization': `Bearer ${SUPABASE_ANON_KEY}`
            },
            body: JSON.stringify({ link, action })
        }).catch(() => {});
        trackedEventsList.push(eventKey);
        if (trackedEventsList.length > MAX_TRACKED_EVENTS) {
            const evicted = trackedEventsList.shift();
            if (evicted) trackedEventsSet.delete(evicted);
        }
        trackedEventsSet.add(eventKey);
        localStorage.setItem(TRACKED_EVENTS_KEY, JSON.stringify(trackedEventsList));
    } catch {}
}

let renderedCount = 0;
let savedRecipesMap = new Map();
let isSavedView = false;
let isStrictSearch = false;
let activeSort = 'relevant';

// --- AUTO-SCHEDULED SEASONAL THEMES (Thanksgiving · Dec Holiday · Veganuary) ---
const SEASONAL_THEMES = {
    thanksgiving: {
        type: 'thanksgiving',
        btnLabel: '🍂 Thanksgiving',
        chipLabel: '🍂 Thanksgiving',
        moteGlyphs: ['🍁', '🍂', '•'],
        themeColor: '#B45309',
        seoTitle: 'Vegan Thanksgiving Recipes | SearchVeg',
        seoDesc: 'Plant-based Thanksgiving roasts, stuffing, gravy, sides, and pies from 100+ creators.',
        breadcrumb: 'Thanksgiving',
        vibes: [
            'Thanksgiving: Roast, Stuffing, Gravy...',
            'Cranberry Sauce & Pecan Pie 🥧',
            'Sweet Potato Casserole & Mashed Potatoes?',
            'Try, "Mushroom gravy" or "Stuffing"'
        ],
        popularSuggestions: ['Stuffing', 'Pumpkin Pie', 'Mushroom Gravy', 'Cranberry Sauce'],
        keywords: [
            'thanksgiving', 'stuffing', 'gravy', 'cranberry', 'green bean casserole',
            'sweet potato casserole', 'mashed potato', 'pumpkin pie', 'pecan pie',
            'apple pie', 'apple crisp', 'roast', 'wellington', 'seitan roast',
            'butternut', 'brussels sprout', 'cornbread', 'biscuit', 'dinner roll', 'autumn'
        ],
        logoSvg: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2L9.5 7.5L5 6.5L7.5 11L3.5 12.5L8 15L7 18.5L12 16.5L17 18.5L16 15L20.5 12.5L16.5 11L19 6.5L14.5 7.5L12 2Z" fill="currentColor" fill-opacity="0.18"/><path d="M12 16.5V22"/></svg>'
    },
    holiday: {
        type: 'holiday',
        btnLabel: '🎄 Holiday',
        chipLabel: '🎄 Holiday',
        moteGlyphs: ['❄', '❅', '•'],
        themeColor: '#2F5D3A',
        seoTitle: 'Vegan Holiday Recipes & Baking | SearchVeg',
        seoDesc: 'Festive plant-based mains, roasts, gingerbread, cookies, and winter holiday recipes.',
        breadcrumb: 'Holiday',
        vibes: [
            'Holiday: Gingerbread, Roasts, Cookies...',
            'Vegan Christmas Cookies 🎄',
            'Cozy Hot Cocoa & Cranberry?',
            'Try, "Sugar cookies" or "Wellington"'
        ],
        popularSuggestions: ['Gingerbread', 'Sugar Cookies', 'Vegan Roast', 'Hot Chocolate'],
        keywords: [
            'christmas', 'holiday', 'gingerbread', 'peppermint', 'eggnog', 'egg nog',
            'cranberry', 'roast', 'wellington', 'sugar cookie', 'shortbread', 'trifle',
            'yule', 'hot chocolate', 'hot cocoa', 'mulled', 'cinnamon roll', 'stollen',
            'fruit cake', 'fruitcake', 'snickerdoodle', 'latke', 'challah', 'cheesecake',
            'brussels sprout', 'gravy', 'stuffing', 'snowball', 'thumbprint', 'pecan pie',
            'candy cane', 'festive'
        ],
        logoSvg: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3L7 10H10.5L6 16H18L13.5 10H17L12 3Z" fill="currentColor" fill-opacity="0.16"/><path d="M12 16V21"/><circle cx="12" cy="8.5" r="1.2" fill="#9E2A2B" stroke="none"/><circle cx="10" cy="13" r="1.1" fill="#9E2A2B" stroke="none"/><circle cx="14.2" cy="13.5" r="1.1" fill="#9E2A2B" stroke="none"/></svg>'
    },
    veganuary: {
        type: 'veganuary',
        btnLabel: '🌱 Veganuary Prep',
        chipLabel: '🌱 Veganuary Prep',
        moteGlyphs: ['✦', '•', '◦'],
        themeColor: '#2E7D5B',
        seoTitle: 'Veganuary & Meal Prep Recipes | SearchVeg',
        seoDesc: 'High-protein meal prep bowls, one-pot dinners, overnight oats, and fresh Veganuary favorites.',
        breadcrumb: 'Veganuary & Meal Prep',
        vibes: [
            'Veganuary: Meal Prep, Bowls, Tofu...',
            'High-Protein Weekly Meal Prep 🥗',
            'Overnight Oats & One-Pot Dinners?',
            '📅 Tap Meal Plan for your weekly list'
        ],
        popularSuggestions: ['Meal Prep', 'Overnight Oats', 'High Protein', 'Buddha Bowl'],
        keywords: [
            'meal prep', 'make ahead', 'make-ahead', 'freezer', 'sheet pan',
            'one pot', 'one-pot', 'one pan', 'overnight oats', 'chia pudding',
            'buddha bowl', 'grain bowl', 'burrito bowl', 'power bowl', 'quinoa',
            'lentil', 'chickpea', 'chili', 'stir fry', 'stir-fry', 'wrap',
            '30-minute', '20-minute', '15-minute', 'weeknight', 'high protein'
        ],
        logoSvg: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 21V11"/><path d="M12 13C12 8.5 8.5 5 4 5C4 9.5 7.5 13 12 13Z" fill="currentColor" fill-opacity="0.18"/><path d="M12 11C12 6.5 15.5 3 20 3C20 7.5 16.5 11 12 11Z" fill="currentColor" fill-opacity="0.18"/></svg>'
    }
};

function detectActiveSeasonalTheme() {
    const params = new URLSearchParams(window.location.search);
    const override = (params.get('theme') || '').toLowerCase();
    if (override === 'none' || override === 'off') return null;
    if (SEASONAL_THEMES[override]) return override;
    const typeParam = (params.get('type') || '').toLowerCase();
    if (SEASONAL_THEMES[typeParam]) return typeParam;
    const month = new Date().getMonth() + 1;
    if (month === 11) return 'thanksgiving';
    if (month === 12) return 'holiday';
    if (month === 1) return 'veganuary';
    return null;
}

const activeSeasonalThemeKey = detectActiveSeasonalTheme();
const activeSeasonalTheme = activeSeasonalThemeKey ? SEASONAL_THEMES[activeSeasonalThemeKey] : null;
const explicitThemeParam = new URLSearchParams(window.location.search).get('theme');

function recipeMatchesSeasonalEvent(recipe, eventType) {
    const cfg = SEASONAL_THEMES[eventType];
    if (!cfg || !recipe) return false;
    const title = String(recipe.title || '').toLowerCase().replace(/-/g, ' ');
    if (cfg.keywords.some(k => title.includes(k))) return true;
    if (eventType === 'veganuary') {
        const m = recipe.m || 0;
        const tags = recipe.special_tags || [];
        if ((m & MASK_PROTEIN) && (m & MASK_MEAL) && (tags.includes('Easy') || tags.includes('WFPB'))) {
            return true;
        }
    }
    return false;
}

function toggleSeasonalEvent(e) {
    if (!activeSeasonalTheme) return;
    toggleType(e, activeSeasonalTheme.type);
}

function initSeasonalThemeUI() {
    if (!activeSeasonalTheme) return;
    document.body.classList.add('theme-' + activeSeasonalThemeKey);

    const tc = document.querySelector('meta[name="theme-color"]');
    if (tc) tc.content = activeSeasonalTheme.themeColor;

    const logoAccent = document.getElementById('seasonalLogoAccent');
    if (logoAccent) {
        logoAccent.innerHTML = activeSeasonalTheme.logoSvg;
    }

    const eventBtn = document.getElementById('seasonalEventBtn');
    if (eventBtn) {
        eventBtn.textContent = activeSeasonalTheme.btnLabel;
        eventBtn.style.display = 'inline-flex';
    }

    const ambientLayer = document.getElementById('seasonalAmbientLayer');
    if (ambientLayer) {
        const positions = [5, 13, 21, 30, 39, 48, 57, 66, 75, 84, 92, 96];
        const glyphs = activeSeasonalTheme.moteGlyphs;
        ambientLayer.innerHTML = positions.map((leftPct, i) => {
            const glyph = glyphs[i % glyphs.length];
            const dur = (11 + (i % 6) * 1.4).toFixed(1);
            const delay = (-((i * 2.1) % 14)).toFixed(1);
            const sway = (i % 2 === 0 ? 1 : -1) * (12 + (i % 4) * 6);
            const size = 10 + (i % 4) * 2;
            return `<span class="seasonal-mote" style="left:${leftPct}%;--dur:${dur}s;--delay:${delay}s;--sway:${sway}px;font-size:${size}px;">${glyph}</span>`;
        }).join('');
    }
}
initSeasonalThemeUI();

// --- WHIMSICAL: TYPEWRITER SEARCH PLACEHOLDERS ---
const baseVibes = [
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
const vibes = activeSeasonalTheme
    ? [...activeSeasonalTheme.vibes, ...baseVibes]
    : baseVibes;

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
let activeFridgeItems = [];
let isFridgePanelOpen = false;
let activeSeasonMonth = null;
let activeSeasonProduce = null;
let isSeasonalPanelOpen = false;
let isMealPlanView = false;
let activeSavedFolder = 'ALL';
let collectionTitle = '';
let pendingSharedPlan = null;
const brokenImageSet = new Set();

const DEFAULT_SEASONAL_CALENDAR = {
    1: { month: 'January', season: 'Winter', emoji: '❄️', tagline: 'Bright winter citrus, hearty roots & cozy greens', items: ['orange', 'kale', 'sweet potato', 'cabbage', 'potato', 'beet', 'squash', 'cauliflower'] },
    2: { month: 'February', season: 'Winter', emoji: '❄️', tagline: 'Crisp crucifers, citrus & comforting root vegetables', items: ['kale', 'orange', 'lemon', 'cabbage', 'beet', 'carrot', 'sweet potato', 'cauliflower'] },
    3: { month: 'March', season: 'Spring', emoji: '🌱', tagline: 'Early spring greens, bright lemon & tender stalks', items: ['spinach', 'broccoli', 'lemon', 'carrot', 'cabbage', 'mushroom', 'leek', 'asparagus'] },
    4: { month: 'April', season: 'Spring', emoji: '🌱', tagline: 'Peak asparagus, artichokes, spinach & early berries', items: ['asparagus', 'spinach', 'lemon', 'broccoli', 'artichoke', 'strawberry', 'carrot', 'leek'] },
    5: { month: 'May', season: 'Spring', emoji: '🌸', tagline: 'Sweet strawberries, fresh basil, asparagus & tender greens', items: ['strawberry', 'asparagus', 'spinach', 'zucchini', 'lemon', 'avocado', 'basil', 'artichoke'] },
    6: { month: 'June', season: 'Summer', emoji: '☀️', tagline: 'Sun-ripened berries, sweet corn, cherries & summer squash', items: ['strawberry', 'blueberry', 'zucchini', 'tomato', 'corn', 'basil', 'cherry', 'peach'] },
    7: { month: 'July', season: 'Summer', emoji: '☀️', tagline: 'Juicy tomatoes, peaches, sweet corn & crisp cucumbers', items: ['tomato', 'zucchini', 'corn', 'peach', 'blueberry', 'raspberry', 'basil', 'cucumber'] },
    8: { month: 'August', season: 'Summer', emoji: '☀️', tagline: 'Peak summer tomatoes, eggplant, mangoes & sweet peppers', items: ['tomato', 'corn', 'eggplant', 'zucchini', 'peach', 'mango', 'basil', 'pepper'] },
    9: { month: 'September', season: 'Fall', emoji: '🍂', tagline: 'Crisp orchard apples, early squash, pears & late tomatoes', items: ['apple', 'pumpkin', 'squash', 'eggplant', 'tomato', 'pear', 'corn', 'sweet potato'] },
    10: { month: 'October', season: 'Fall', emoji: '🍂', tagline: 'Peak pumpkin, roasted squash, apples & Brussels sprouts', items: ['pumpkin', 'apple', 'squash', 'sweet potato', 'brussels sprout', 'cauliflower', 'cranberry', 'pear'] },
    11: { month: 'November', season: 'Fall', emoji: '🍂', tagline: 'Cozy sweet potatoes, cranberries, squash & holiday greens', items: ['pumpkin', 'sweet potato', 'cranberry', 'brussels sprout', 'squash', 'apple', 'kale', 'pecan'] },
    12: { month: 'December', season: 'Winter', emoji: '❄️', tagline: 'Festive cranberries, winter squash, citrus & ruby beets', items: ['cranberry', 'sweet potato', 'brussels sprout', 'squash', 'orange', 'kale', 'beet', 'pomegranate'] }
};

const BATCH_SIZE = 48;
const PLAN_DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const DEFAULT_SAVED_FOLDERS = ['Weeknight Dinners', 'Meal Prep', 'Baking & Treats'];
const FRIDGE_STAPLES = [
    'tofu', 'chickpea', 'lentil', 'broccoli', 'spinach', 'garlic',
    'onion', 'tomato', 'mushroom', 'rice', 'pasta', 'oats',
    'avocado', 'sweet potato', 'cauliflower', 'black bean', 'coconut milk', 'peanut butter'
];
const BASE_POPULAR_SUGGESTIONS = [
    'Tofu', 'Chickpea Curry', 'Pasta', 'Lentil Soup', 'Tacos',
    'Brownies', 'Mac and Cheese', 'Oatmeal', 'Ramen', 'Cookies', 'Salad', 'Stir Fry'
];
const POPULAR_SUGGESTIONS = activeSeasonalTheme
    ? [...activeSeasonalTheme.popularSuggestions, ...BASE_POPULAR_SUGGESTIONS.filter(s => !activeSeasonalTheme.popularSuggestions.includes(s))]
    : BASE_POPULAR_SUGGESTIONS;
const RECENT_SEARCHES_KEY = 'sv_recent_searches';
const SAVED_COLLECTIONS_KEY = 'sv_saved_collections';
const MEAL_PLAN_KEY = 'sv_meal_plan';

let savedCollections = { folders: [...DEFAULT_SAVED_FOLDERS], map: {} };
let mealPlan = { Mon: [], Tue: [], Wed: [], Thu: [], Fri: [], Sat: [], Sun: [] };
let creatorIndex = [];
let suggestionItems = [];
let activeSuggestionIndex = -1;

function showToast(message) {
    let toast = document.getElementById('svToast');
    if (!toast) {
        toast = document.createElement('div');
        toast.id = 'svToast';
        toast.style.cssText = 'position:fixed;bottom:24px;left:50%;transform:translateX(-50%);max-width:calc(100vw - 32px);text-align:center;line-height:1.35;background:#333;color:#fff;padding:10px 18px;border-radius:20px;font-size:14px;font-weight:600;z-index:3000;box-shadow:0 4px 12px rgba(0,0,0,0.25);opacity:0;transition:opacity 0.2s ease;pointer-events:none;';
        document.body.appendChild(toast);
    }
    toast.textContent = message;
    toast.style.opacity = '1';
    clearTimeout(toast._timer);
    toast._timer = setTimeout(() => { toast.style.opacity = '0'; }, 2400);
}

function closeOtherDrawers(keep) {
    if (keep !== 'fridge' && isFridgePanelOpen) {
        isFridgePanelOpen = false;
        syncFridgeUI();
    }
    if (keep !== 'seasonal' && isSeasonalPanelOpen) {
        isSeasonalPanelOpen = false;
        syncSeasonalUI();
    }
    if (keep !== 'plan' && isMealPlanView) {
        isMealPlanView = false;
        renderMealPlanPanel();
        updateURL();
        resetView(currentContext);
    }
    if (keep !== 'submenu' && activeSubMenu) {
        const wrapper = document.getElementById('subControlsWrapper');
        if (wrapper) wrapper.classList.remove('open');
        document.querySelectorAll('.dropdown-arrow').forEach(a => a.classList.remove('open'));
        ['moodChips', 'cuisineChips', 'dietChips'].forEach(id => {
            const el = document.getElementById(id);
            if (el) el.style.display = 'none';
        });
        activeSubMenu = null;
    }
    syncFilterAriaStates();
}

function syncFilterAriaStates() {
    const expandedMap = [
        ['moodsBtn', activeSubMenu === 'mood'],
        ['cuisinesBtn', activeSubMenu === 'cuisine'],
        ['dietsBtn', activeSubMenu === 'diet'],
        ['fridgeBtn', isFridgePanelOpen],
        ['seasonalBtn', isSeasonalPanelOpen],
        ['planBtn', isMealPlanView]
    ];
    expandedMap.forEach(([id, isOpen]) => {
        const el = document.getElementById(id);
        if (el) el.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
    });

    const toggleIds = [
        'mealsBtn', 'sweetsBtn', 'snacksBtn', 'trendingBtn', 'seasonalEventBtn',
        'savedBtn', 'recentBtn', 'easyBtn', 'budgetBtn', 'proteinBtn', 'gfBtn', 'wfpbBtn'
    ];
    toggleIds.forEach(id => {
        const el = document.getElementById(id);
        if (el) el.setAttribute('aria-pressed', el.classList.contains('active-filter') ? 'true' : 'false');
    });
    document.querySelectorAll('.mood-btn, .cuisine-btn, .diet-btn').forEach(el => {
        el.setAttribute('aria-pressed', el.classList.contains('active-filter') ? 'true' : 'false');
    });
}

// --- FAVORITES & COLLECTIONS LOGIC ---
function loadSavedCollections() {
    try {
        const raw = localStorage.getItem(SAVED_COLLECTIONS_KEY);
        if (raw) {
            const parsed = JSON.parse(raw);
            const folders = Array.isArray(parsed.folders) && parsed.folders.length > 0
                ? parsed.folders
                : [...DEFAULT_SAVED_FOLDERS];
            DEFAULT_SAVED_FOLDERS.forEach(f => { if (!folders.includes(f)) folders.push(f); });
            savedCollections = {
                folders,
                map: (parsed.map && typeof parsed.map === 'object') ? parsed.map : {}
            };
        }
    } catch {
        savedCollections = { folders: [...DEFAULT_SAVED_FOLDERS], map: {} };
    }
}

function persistSavedCollections() {
    try {
        localStorage.setItem(SAVED_COLLECTIONS_KEY, JSON.stringify(savedCollections));
    } catch {}
}

function loadSavedRecipes() {
    loadSavedCollections();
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
    const count = savedRecipesMap.size;
    if (btn) {
        btn.innerText = `💚 Saved (${count})`;
        btn.style.opacity = (count === 0 && !isSavedView) ? '0.68' : '1';
        btn.style.pointerEvents = 'auto';
    }
    window.__svIsSavedView = Boolean(isSavedView);
    if (window.svSyncBottomNav) window.svSyncBottomNav();
    window.dispatchEvent(new CustomEvent('sv:saved-changed'));
}

function assignRecipeFolder(recipeLink, folderName) {
    if (!recipeLink) return;
    if (!folderName) {
        delete savedCollections.map[recipeLink];
    } else {
        if (!savedCollections.folders.includes(folderName)) {
            savedCollections.folders.push(folderName);
        }
        savedCollections.map[recipeLink] = folderName;
    }
    persistSavedCollections();
    renderSavedCollectionsBar();
    if (isSavedView && activeSavedFolder !== 'ALL') applyFilters(false);
    showToast(folderName ? `Moved to "${folderName}"` : 'Removed from folder');
}

function createSavedFolder(name) {
    const clean = String(name || '').trim().slice(0, 32);
    if (!clean) return;
    if (!savedCollections.folders.includes(clean)) {
        savedCollections.folders.push(clean);
        persistSavedCollections();
    }
    activeSavedFolder = clean;
    renderSavedCollectionsBar();
    applyFilters(false);
    showToast(`Created list "${clean}"`);
}

function renderSavedCollectionsBar() {
    const bar = document.getElementById('savedCollectionsBar');
    if (!bar) return;
    if (!isSavedView) {
        bar.style.display = 'none';
        bar.innerHTML = '';
        return;
    }

    const totalSaved = savedRecipesMap.size;
    const folderCounts = {};
    savedCollections.folders.forEach(f => { folderCounts[f] = 0; });
    savedRecipesMap.forEach((_, link) => {
        const f = savedCollections.map[link];
        if (f) folderCounts[f] = (folderCounts[f] || 0) + 1;
    });

    const tabsHtml = [
        `<button type="button" class="collection-tab ${activeSavedFolder === 'ALL' ? 'active' : ''}" data-folder="ALL">All Saved (${totalSaved})</button>`,
        ...savedCollections.folders.map(f =>
            `<button type="button" class="collection-tab ${activeSavedFolder === f ? 'active' : ''}" data-folder="${escapeHtmlText(f)}">${escapeHtmlText(f)} (${folderCounts[f] || 0})</button>`
        )
    ].join('');

    bar.innerHTML = `
        <div class="collection-tabs">${tabsHtml}</div>
        <div class="collection-create-row">
            <input type="text" id="newFolderInput" class="collection-create-input" placeholder="+ New list name" maxlength="32">
            <button type="button" class="clear-chips-btn" id="createFolderBtn">+ Add List</button>
        </div>
    `;
    bar.style.display = 'flex';

    bar.querySelectorAll('.collection-tab').forEach(btn => {
        btn.addEventListener('click', () => {
            activeSavedFolder = btn.dataset.folder || 'ALL';
            renderSavedCollectionsBar();
            applyFilters(false);
        });
    });

    const input = bar.querySelector('#newFolderInput');
    const createBtn = bar.querySelector('#createFolderBtn');
    if (createBtn && input) {
        const submit = () => {
            if (input.value.trim()) {
                createSavedFolder(input.value);
                input.value = '';
            }
        };
        createBtn.addEventListener('click', submit);
        input.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') {
                e.preventDefault();
                submit();
            }
        });
    }
}

function toggleSave(e, recipeLink, fallbackItem = null, isWatchVideo = false) {
    e.preventDefault();
    e.stopPropagation();

    let recipe = allRecipes.find(r => r.link === recipeLink);
    if (!recipe) recipe = savedRecipesMap.get(recipeLink);
    if (!recipe && fallbackItem) recipe = fallbackItem;
    if (!recipe) return;

    const heartBtn = e.currentTarget;
    const card = heartBtn.closest('.card');

    if (savedRecipesMap.has(recipeLink)) {
        savedRecipesMap.delete(recipeLink);
        heartBtn.classList.remove('active');
        if (isSavedView && card) card.classList.add('dimmed');
    } else {
        savedRecipesMap.set(recipeLink, { ...recipe, savedAt: Date.now() });
        if (isSavedView && activeSavedFolder !== 'ALL') {
            savedCollections.map[recipeLink] = activeSavedFolder;
            persistSavedCollections();
        }
        heartBtn.classList.add('active');
        const searchInput = document.getElementById('searchInput');
        const isSearching = searchInput && searchInput.value.trim().length > 0;
        const action = isWatchVideo ? 'watch_save' : (isSearching ? 'save_search' : 'save');
        trackInteraction(recipeLink, action);
        if (isSavedView && card) card.classList.remove('dimmed');
    }
    saveToStorage();
    if (isSavedView) renderSavedCollectionsBar();
}

function toggleSavedView(e) {
    if (e) e.preventDefault();
    const savedBtn = document.getElementById('savedBtn');
    const shareSavedBtn = document.getElementById('shareSavedBtn');
    const recentBtn = document.getElementById('recentBtn');

    if (isSavedView) {
        isSavedView = false;
        activeSavedFolder = 'ALL';
        savedBtn.classList.remove('active-filter');
        shareSavedBtn.style.display = 'none';
    } else {
        if (savedRecipesMap.size === 0) {
            showToast("Tap the ♡ on any recipe card to save favorites here!");
            return;
        }
        isSavedView = true;
        isRecentView = false;
        collectionLinks = null;
        collectionTitle = '';
        savedBtn.classList.add('active-filter');
        if (recentBtn) recentBtn.classList.remove('active-filter');
        shareSavedBtn.style.display = 'flex';
    }
    renderSavedCollectionsBar();
    window.__svIsSavedView = Boolean(isSavedView);
    if (window.svSyncBottomNav) window.svSyncBottomNav();
    applyFilters(true);
}

// --- WEEKLY MEAL PLANNER LOGIC ---
function loadMealPlan() {
    try {
        const raw = localStorage.getItem(MEAL_PLAN_KEY);
        if (raw) {
            const parsed = JSON.parse(raw);
            PLAN_DAYS.forEach(d => {
                mealPlan[d] = Array.isArray(parsed[d]) ? parsed[d].slice(0, 4) : [];
            });
        }
    } catch {
        PLAN_DAYS.forEach(d => { mealPlan[d] = []; });
    }
    updatePlanButtonBadge();
}

function persistMealPlan() {
    try {
        localStorage.setItem(MEAL_PLAN_KEY, JSON.stringify(mealPlan));
    } catch {}
    updatePlanButtonBadge();
}

function getMealPlanCount() {
    return PLAN_DAYS.reduce((sum, d) => sum + (mealPlan[d] ? mealPlan[d].length : 0), 0);
}

function updatePlanButtonBadge() {
    const btn = document.getElementById('planBtn');
    if (!btn) return;
    const count = getMealPlanCount();
    btn.innerText = count > 0 ? `📅 Meal Plan (${count})` : '📅 Meal Plan';
    btn.classList.toggle('active-filter', isMealPlanView);
}

function addRecipeToPlan(day, recipe, isAutomated = false) {
    if (!PLAN_DAYS.includes(day) || !recipe || !recipe.link) return;
    const list = mealPlan[day] || [];
    if (list.some(item => item.link === recipe.link)) {
        showToast(`Already planned for ${day}`);
        return;
    }
    list.push({
        title: recipe.title,
        link: recipe.link,
        image: recipe.image,
        blog_name: recipe.blog_name
    });
    mealPlan[day] = list.slice(0, 4);
    persistMealPlan();
    if (!isAutomated) {
        trackInteraction(recipe._trackLink || recipe.link, 'meal_plan');
    }
    if (isMealPlanView) renderMealPlanPanel();
    showToast(`Added to ${day}!`);
}

function removeRecipeFromPlan(day, link) {
    if (!PLAN_DAYS.includes(day)) return;
    mealPlan[day] = (mealPlan[day] || []).filter(item => item.link !== link);
    persistMealPlan();
    renderMealPlanPanel();
}

function surpriseForDay(day) {
    const pool = allRecipes.filter(r => ((r.m !== undefined ? r.m : computeLegacyMasks(r).m) & MASK_MEAL));
    const source = pool.length > 0 ? pool : allRecipes;
    if (source.length === 0) return;
    const usedLinks = new Set(PLAN_DAYS.flatMap(d => (mealPlan[d] || []).map(x => x.link)));
    const fresh = source.filter(r => !usedLinks.has(r.link));
    const pickPool = fresh.length > 0 ? fresh : source;
    const pick = pickPool[Math.floor(Math.random() * Math.min(pickPool.length, 400))];
    if (pick) addRecipeToPlan(day, pick, true);
}

function autoFillMealPlan() {
    const pool = allRecipes.filter(r => ((r.m !== undefined ? r.m : computeLegacyMasks(r).m) & MASK_MEAL));
    const source = pool.length >= 7 ? pool : allRecipes;
    if (source.length === 0) return;

    const usedLinks = new Set(PLAN_DAYS.flatMap(d => (mealPlan[d] || []).map(x => x.link)));
    const usedBlogs = new Set();
    let filled = 0;

    // Shuffle top 600 recent/trending savory meals for variety
    const candidates = source.slice(0, 600).slice();
    for (let i = candidates.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [candidates[i], candidates[j]] = [candidates[j], candidates[i]];
    }

    PLAN_DAYS.forEach(day => {
        if ((mealPlan[day] || []).length > 0) return;
        const pick = candidates.find(r => !usedLinks.has(r.link) && !usedBlogs.has(r.blog_name))
            || candidates.find(r => !usedLinks.has(r.link));
        if (pick) {
            mealPlan[day] = [{ title: pick.title, link: pick.link, image: pick.image, blog_name: pick.blog_name }];
            usedLinks.add(pick.link);
            usedBlogs.add(pick.blog_name);
            filled++;
        }
    });

    persistMealPlan();
    renderMealPlanPanel();
    showToast(filled > 0 ? `Auto-filled ${filled} days with vegan dinners!` : 'All 7 days already have recipes!');
}

function clearMealPlan() {
    PLAN_DAYS.forEach(d => { mealPlan[d] = []; });
    persistMealPlan();
    renderMealPlanPanel();
    showToast('Weekly meal plan cleared');
}

function encodeMealPlanToken() {
    const compact = {};
    PLAN_DAYS.forEach(d => {
        const links = (mealPlan[d] || []).map(item => item.link).slice(0, 2);
        if (links.length > 0) compact[d] = links;
    });
    if (Object.keys(compact).length === 0) return '';
    try {
        const b64 = btoa(unescape(encodeURIComponent(JSON.stringify(compact))));
        return b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    } catch {
        return '';
    }
}

function decodeMealPlanToken(token) {
    try {
        let b64 = token.replace(/-/g, '+').replace(/_/g, '/');
        while (b64.length % 4) b64 += '=';
        const parsed = JSON.parse(decodeURIComponent(escape(atob(b64))));
        if (!parsed || typeof parsed !== 'object') return null;
        return parsed;
    } catch {
        return null;
    }
}

function hydrateSharedPlanIfPending() {
    if (!pendingSharedPlan || allRecipes.length === 0) return;
    const byLink = new Map(allRecipes.map(r => [r.link, r]));
    let matched = 0;
    PLAN_DAYS.forEach(d => {
        const links = Array.isArray(pendingSharedPlan[d]) ? pendingSharedPlan[d] : [];
        const resolved = links.map(l => byLink.get(l)).filter(Boolean).map(r => ({
            title: r.title,
            link: r.link,
            image: r.image,
            blog_name: r.blog_name
        }));
        if (resolved.length > 0) {
            mealPlan[d] = resolved;
            matched += resolved.length;
        }
    });
    if (matched > 0) {
        persistMealPlan();
        if (isFullDataLoaded) pendingSharedPlan = null;
        renderMealPlanPanel();
        if (isFullDataLoaded) showToast(`Loaded shared meal plan (${matched} recipes)`);
    }
}

function shareMealPlan() {
    const token = encodeMealPlanToken();
    if (!token) {
        showToast('Add at least one meal to share your week!');
        return;
    }
    const shareUrl = svBuildPublicUrl(`/?plan=${token}`);
    svShare({
        title: 'My Weekly Vegan Meal Plan | SearchVeg',
        text: 'Check out my Monday–Sunday vegan meal plan on SearchVeg:',
        url: shareUrl,
        clipboardText: shareUrl,
        onCopied: () => showToast('Shareable meal plan link copied!'),
    });
}

// --- WEEKLY GROCERY LIST (AUTO-GENERATED FROM MEAL PLAN) ---
const GROCERY_CHECKED_KEY = 'sv_grocery_checked';
const GROCERY_CUSTOM_KEY = 'sv_grocery_custom';
let isGroceryListOpen = false;

const GROCERY_AISLES = {
    '🥬 Produce': new Set([
        'broccoli', 'spinach', 'kale', 'avocado', 'tomato', 'onion', 'garlic', 'ginger',
        'mushroom', 'sweet potato', 'potato', 'carrot', 'cauliflower', 'zucchini', 'bell pepper',
        'eggplant', 'cabbage', 'corn', 'lemon', 'lime', 'orange', 'apple', 'banana', 'berry',
        'blueberry', 'strawberry', 'raspberry', 'mango', 'pineapple', 'pumpkin', 'squash',
        'butternut', 'celery', 'cucumber', 'lettuce', 'arugula', 'cilantro', 'basil', 'parsley',
        'mint', 'asparagus', 'green bean', 'brussels sprout', 'pea', 'beet', 'radish', 'scallion',
        'shallot', 'leek', 'jalapeno', 'cranberry', 'cherry', 'peach', 'pear', 'fig', 'date'
    ]),
    '🫘 Proteins & Dairy-Free': new Set([
        'tofu', 'tempeh', 'seitan', 'edamame', 'chickpea', 'lentil', 'black bean', 'kidney bean',
        'white bean', 'pinto bean', 'butter bean', 'bean', 'peanut', 'almond', 'cashew', 'walnut',
        'pecan', 'pistachio', 'hazelnut', 'tahini', 'hemp', 'chia', 'flax', 'coconut', 'coconut milk',
        'oat milk', 'almond milk', 'soy milk', 'nutritional yeast', 'jackfruit', 'tvp', 'protein powder',
        'hummus', 'miso', 'yogurt', 'cream cheese', 'cheese'
    ]),
    '🌾 Pantry & Grains': new Set([
        'rice', 'pasta', 'noodle', 'quinoa', 'oat', 'bread', 'tortilla', 'flour', 'couscous',
        'polenta', 'gnocchi', 'ramen', 'udon', 'soba', 'farro', 'barley', 'buckwheat', 'millet',
        'maple', 'maple syrup', 'cocoa', 'chocolate', 'sugar', 'olive oil', 'sesame oil', 'vinegar',
        'soy sauce', 'tamari', 'broth', 'tomato paste', 'marinara', 'salsa', 'peanut butter',
        'almond butter', 'breadcrumbs', 'panko', 'cornstarch', 'molasses', 'agave', 'jam'
    ])
};

function classifyGroceryAisle(ing) {
    const clean = String(ing || '').toLowerCase().trim();
    for (const [aisle, set] of Object.entries(GROCERY_AISLES)) {
        if (set.has(clean)) return aisle;
    }
    return '🌶️ Spices & Extras';
}

function loadGroceryChecked() {
    try {
        const arr = JSON.parse(localStorage.getItem(GROCERY_CHECKED_KEY) || '[]');
        return new Set(Array.isArray(arr) ? arr : []);
    } catch {
        return new Set();
    }
}

function saveGroceryChecked(checkedSet) {
    try {
        localStorage.setItem(GROCERY_CHECKED_KEY, JSON.stringify(Array.from(checkedSet)));
    } catch {}
}

function loadCustomGroceries() {
    try {
        const arr = JSON.parse(localStorage.getItem(GROCERY_CUSTOM_KEY) || '[]');
        return Array.isArray(arr) ? arr.filter(x => typeof x === 'string' && x.trim()) : [];
    } catch {
        return [];
    }
}

function saveCustomGroceries(items) {
    try {
        localStorage.setItem(GROCERY_CUSTOM_KEY, JSON.stringify(items.slice(0, 40)));
    } catch {}
}

function buildWeeklyGroceryData() {
    const byLink = new Map(allRecipes.map(r => [r.link, r]));
    savedRecipesMap.forEach((r, l) => { if (!byLink.has(l)) byLink.set(l, r); });

    const counts = new Map();
    let missingIngMeals = 0;
    const seenPlannedLinks = new Set();

    PLAN_DAYS.forEach(day => {
        (mealPlan[day] || []).forEach(item => {
            if (!item || !item.link || seenPlannedLinks.has(item.link)) return;
            seenPlannedLinks.add(item.link);
            const full = byLink.get(item.link);
            const ings = (full && Array.isArray(full.ing) && full.ing.length > 0) ? full.ing : [];
            if (ings.length === 0) {
                missingIngMeals++;
                return;
            }
            const uniqueForRecipe = new Set(ings.map(x => String(x || '').toLowerCase().trim()).filter(Boolean));
            uniqueForRecipe.forEach(ing => {
                counts.set(ing, (counts.get(ing) || 0) + 1);
            });
        });
    });

    loadCustomGroceries().forEach(custom => {
        const key = custom.toLowerCase().trim();
        if (key && !counts.has(key)) counts.set(key, 0);
    });

    const aisles = {
        '🥬 Produce': [],
        '🫘 Proteins & Dairy-Free': [],
        '🌾 Pantry & Grains': [],
        '🌶️ Spices & Extras': []
    };

    counts.forEach((mealCount, name) => {
        const aisle = classifyGroceryAisle(name);
        aisles[aisle].push({ name, mealCount });
    });

    Object.keys(aisles).forEach(aisle => {
        aisles[aisle].sort((a, b) => (b.mealCount - a.mealCount) || a.name.localeCompare(b.name));
    });

    return { aisles, totalItems: counts.size, missingIngMeals };
}

function copyWeeklyGroceryList() {
    const { aisles, totalItems } = buildWeeklyGroceryData();
    if (totalItems === 0) {
        showToast('Add meals to your week first to build a grocery list!');
        return;
    }
    const checked = loadGroceryChecked();
    const lines = ['🛒 SearchVeg Weekly Grocery List', ''];
    let uncheckedCount = 0;

    Object.entries(aisles).forEach(([aisle, items]) => {
        const remaining = items.filter(it => !checked.has(it.name));
        if (remaining.length === 0) return;
        lines.push(aisle);
        remaining.forEach(it => {
            uncheckedCount++;
            const label = it.name.charAt(0).toUpperCase() + it.name.slice(1);
            const suffix = it.mealCount > 1 ? ` (×${it.mealCount} meals)` : '';
            lines.push(`- [ ] ${label}${suffix}`);
        });
        lines.push('');
    });

    if (uncheckedCount === 0) {
        showToast('All grocery items are already checked off!');
        return;
    }

    const text = lines.join('\n').trim();
    svShare({
        title: 'My Weekly Vegan Grocery List',
        text,
        clipboardText: text,
        onCopied: () => showToast(`Copied ${uncheckedCount} grocery items!`),
    });
}

function renderGroceryDrawerHtml() {
    if (!isGroceryListOpen) return '';
    const { aisles, totalItems, missingIngMeals } = buildWeeklyGroceryData();
    const checked = loadGroceryChecked();
    const checkedCount = Array.from(checked).filter(name =>
        Object.values(aisles).some(list => list.some(it => it.name === name))
    ).length;

    const aisleCardsHtml = Object.entries(aisles)
        .filter(([, items]) => items.length > 0)
        .map(([aisle, items]) => {
            const listHtml = items.map(it => {
                const isChecked = checked.has(it.name);
                const label = it.name.charAt(0).toUpperCase() + it.name.slice(1);
                const countBadge = it.mealCount > 1
                    ? `<span class="grocery-count">×${it.mealCount}</span>`
                    : (it.mealCount === 0 ? `<span class="grocery-count">custom</span>` : '');
                return `
                    <li class="grocery-item ${isChecked ? 'checked' : ''}">
                        <label>
                            <input type="checkbox" class="grocery-checkbox" data-item="${escapeHtmlText(it.name)}" ${isChecked ? 'checked' : ''}>
                            <span>${escapeHtmlText(label)}</span>
                        </label>
                        ${countBadge}
                    </li>
                `;
            }).join('');
            return `
                <div class="grocery-aisle-card">
                    <h4 class="grocery-aisle-title">${aisle} (${items.length})</h4>
                    <ul class="grocery-list-items">${listHtml}</ul>
                </div>
            `;
        }).join('');

    const emptyNotice = totalItems === 0
        ? `<p class="fridge-subtitle">Add recipes to Mon–Sun above (or click <strong>Auto-Fill Week</strong>) to auto-generate your grocery checklist.</p>`
        : `<div class="grocery-aisle-grid">${aisleCardsHtml}</div>`;

    const missingNote = missingIngMeals > 0
        ? `<p class="grocery-note">Note: ${missingIngMeals} planned ${missingIngMeals === 1 ? 'meal does' : 'meals do'} not have full ingredient tags yet—check the source recipe for any extras.</p>`
        : '';

    return `
        <div class="grocery-drawer" id="groceryListDrawer">
            <div class="grocery-header">
                <div>
                    <p class="fridge-title">🛒 Weekly Grocery List (${totalItems - checkedCount} left of ${totalItems})</p>
                    <p class="fridge-subtitle">Auto-grouped by aisle from your Mon–Sun meal plan. Check off what you already have.</p>
                </div>
                <div class="meal-plan-actions">
                    <button type="button" class="clear-chips-btn" id="copyGroceryBtn">📋 Copy Checklist</button>
                    <button type="button" class="clear-chips-btn" id="resetGroceryBtn">Reset Checks</button>
                </div>
            </div>
            ${emptyNotice}
            <div class="grocery-add-row">
                <input type="text" id="customGroceryInput" class="collection-create-input" style="flex:1 1 auto;width:auto;" placeholder="+ Add extra item (e.g. oat milk)" maxlength="40">
                <button type="button" class="clear-chips-btn" id="addCustomGroceryBtn">+ Add</button>
            </div>
            ${missingNote}
        </div>
    `;
}

function renderMealPlanPanel() {
    const panel = document.getElementById('mealPlanPanel');
    if (!panel) return;
    if (!isMealPlanView) {
        panel.style.display = 'none';
        panel.innerHTML = '';
        updatePlanButtonBadge();
        return;
    }

    const totalMeals = getMealPlanCount();
    const colsHtml = PLAN_DAYS.map(day => {
        const items = mealPlan[day] || [];
        const itemsHtml = items.map(item => `
            <div class="plan-day-item">
                <img src="${escapeHtmlText(optimizeCardImageUrl(item.image || 'logo.png', 160))}" alt="${escapeHtmlText(item.title)}" loading="lazy" referrerpolicy="no-referrer" onerror="this.onerror=null;this.src='logo.png';">
                <a href="${escapeHtmlText(item.link)}" target="_blank" rel="noopener noreferrer" title="${escapeHtmlText(item.title)}">${escapeHtmlText(item.title)}</a>
                <button type="button" class="plan-remove-btn" data-day="${day}" data-link="${escapeHtmlText(item.link)}" aria-label="Remove from ${day}">✕</button>
            </div>
        `).join('');
        return `
            <div class="plan-day-col">
                <div class="plan-day-title"><span>${day}</span><span>${items.length}</span></div>
                ${itemsHtml}
                <button type="button" class="plan-day-add" data-surprise-day="${day}">+ Surprise Me</button>
            </div>
        `;
    }).join('');

    panel.innerHTML = `
        <div class="meal-plan-header">
            <div>
                <p class="fridge-title">📅 Weekly Vegan Meal Planner (${totalMeals} ${totalMeals === 1 ? 'meal' : 'meals'})</p>
                <p class="fridge-subtitle">Assign any recipe below to a day, auto-fill your week, build a grocery list, or share your plan—no account needed.</p>
            </div>
            <div class="meal-plan-actions">
                <button type="button" class="clear-chips-btn ${isGroceryListOpen ? 'active-filter' : ''}" id="toggleGroceryBtn">🛒 Grocery List</button>
                <button type="button" class="clear-chips-btn" id="autoFillPlanBtn">🎲 Auto-Fill Week</button>
                <button type="button" class="clear-chips-btn" id="sharePlanBtn">🔗 Share Week</button>
                <button type="button" class="clear-chips-btn" id="clearPlanBtn">Clear</button>
            </div>
        </div>
        ${renderGroceryDrawerHtml()}
        <div class="meal-plan-grid">${colsHtml}</div>
    `;
    panel.style.display = 'block';
    updatePlanButtonBadge();
    syncFilterAriaStates();

    panel.querySelector('#toggleGroceryBtn')?.addEventListener('click', () => {
        isGroceryListOpen = !isGroceryListOpen;
        renderMealPlanPanel();
    });
    panel.querySelector('#autoFillPlanBtn')?.addEventListener('click', autoFillMealPlan);
    panel.querySelector('#sharePlanBtn')?.addEventListener('click', shareMealPlan);
    panel.querySelector('#clearPlanBtn')?.addEventListener('click', clearMealPlan);
    panel.querySelectorAll('.plan-remove-btn').forEach(btn => {
        btn.addEventListener('click', () => removeRecipeFromPlan(btn.dataset.day, btn.dataset.link));
    });
    panel.querySelectorAll('.plan-day-add').forEach(btn => {
        btn.addEventListener('click', () => surpriseForDay(btn.dataset.surpriseDay));
    });

    if (isGroceryListOpen) {
        panel.querySelector('#copyGroceryBtn')?.addEventListener('click', copyWeeklyGroceryList);
        panel.querySelector('#resetGroceryBtn')?.addEventListener('click', () => {
            saveGroceryChecked(new Set());
            saveCustomGroceries([]);
            renderMealPlanPanel();
            showToast('Grocery checks reset');
        });
        panel.querySelectorAll('.grocery-checkbox').forEach(cb => {
            cb.addEventListener('change', () => {
                const checked = loadGroceryChecked();
                if (cb.checked) checked.add(cb.dataset.item);
                else checked.delete(cb.dataset.item);
                saveGroceryChecked(checked);
                renderMealPlanPanel();
            });
        });
        const customInput = panel.querySelector('#customGroceryInput');
        const customBtn = panel.querySelector('#addCustomGroceryBtn');
        const addCustom = () => {
            if (!customInput) return;
            const val = customInput.value.trim();
            if (!val) return;
            const current = loadCustomGroceries();
            if (!current.some(x => x.toLowerCase() === val.toLowerCase())) {
                current.push(val);
                saveCustomGroceries(current);
            }
            customInput.value = '';
            renderMealPlanPanel();
        };
        customBtn?.addEventListener('click', addCustom);
        customInput?.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') {
                e.preventDefault();
                addCustom();
            }
        });
    }
}

function toggleMealPlanView(e) {
    if (e) e.preventDefault();
    const opening = !isMealPlanView;
    if (opening) closeOtherDrawers('plan');
    isMealPlanView = opening;
    renderMealPlanPanel();
    updateURL();
    // Re-render visible cards so "+ Plan" day selectors appear/hide cleanly
    resetView(currentContext);
}

// --- WHAT'S IN MY FRIDGE? PANTRY FINDER ---
function stemIngredient(raw) {
    const clean = String(raw || '').toLowerCase().trim().replace(/[^a-z0-9\s-]/g, '');
    if (!clean) return '';
    if (clean.endsWith('ies') && clean.length > 4) return clean.slice(0, -3) + 'y';
    if (clean.endsWith('es') && clean.length > 4 && !clean.endsWith('ses')) return clean.slice(0, -2);
    if (clean.endsWith('s') && clean.length > 3 && !clean.endsWith('ss')) return clean.slice(0, -1);
    return clean;
}

function recipeMatchesPantryItem(recipe, rawItem) {
    const item = String(rawItem || '').toLowerCase().trim();
    if (!item) return false;
    const stem = stemIngredient(item);
    const title = String(recipe.title || '').toLowerCase().replace(/-/g, ' ');
    const ingList = Array.isArray(recipe.ing) ? recipe.ing : [];
    const ingJoined = ingList.join(' ').toLowerCase();
    const hay = `${title} ${ingJoined}`;
    return hay.includes(item) || (stem.length >= 3 && hay.includes(stem));
}

function parseFridgeText(rawText) {
    const seen = new Set();
    const items = [];
    String(rawText || '').split(',').forEach(part => {
        const clean = part.trim().toLowerCase();
        if (clean.length >= 2 && !seen.has(clean)) {
            seen.add(clean);
            items.push(clean);
        }
    });
    return items.slice(0, 8);
}

function renderFridgeSelectedChips() {
    const row = document.getElementById('fridgeSelectedRow');
    if (!row) return;
    if (activeFridgeItems.length === 0) {
        row.style.display = 'none';
        row.innerHTML = '';
        return;
    }
    row.style.display = 'flex';
    const chipsHtml = activeFridgeItems.map(item =>
        `<button type="button" class="fridge-added-chip" data-item="${escapeHtmlText(item)}" aria-label="Remove ${escapeHtmlText(item)}"><span>${escapeHtmlText(item)}</span><span class="fridge-added-x" aria-hidden="true">✕</span></button>`
    ).join('');
    row.innerHTML = `<span class="fridge-selected-label">Added (${activeFridgeItems.length}):</span>${chipsHtml}`;
    row.querySelectorAll('.fridge-added-chip').forEach(btn => {
        btn.addEventListener('click', () => removeFridgeIngredient(btn.dataset.item));
    });
}

function renderFridgeQuickChips() {
    const container = document.getElementById('fridgeQuickChips');
    if (!container) return;
    const selectedSet = new Set(activeFridgeItems.map(stemIngredient));
    container.innerHTML = FRIDGE_STAPLES.map(staple => {
        const isSelected = selectedSet.has(stemIngredient(staple));
        return `<button type="button" class="fridge-chip ${isSelected ? 'selected' : ''}" data-staple="${escapeHtmlText(staple)}">${isSelected ? '✓ ' : '+ '}${escapeHtmlText(staple)}</button>`;
    }).join('');
    container.querySelectorAll('.fridge-chip').forEach(btn => {
        btn.addEventListener('click', () => toggleFridgeChip(btn.dataset.staple));
    });
}

function updateFridgeAddBtnState() {
    const input = document.getElementById('fridgeInput');
    const addBtn = document.getElementById('fridgeAddBtn');
    if (!addBtn) return;
    const hasText = Boolean(input && input.value.trim().length >= 2);
    addBtn.classList.toggle('is-ready', hasText);
}

function syncFridgeUI() {
    const panel = document.getElementById('fridgePanel');
    const btn = document.getElementById('fridgeBtn');
    if (panel) panel.style.display = isFridgePanelOpen ? 'block' : 'none';
    if (btn) {
        btn.classList.toggle('active-filter', isFridgePanelOpen || activeFridgeItems.length > 0);
        btn.innerText = activeFridgeItems.length > 0 ? `🥕 Fridge (${activeFridgeItems.length})` : '🥕 Fridge';
    }
    renderFridgeSelectedChips();
    renderFridgeQuickChips();
    updateFridgeAddBtnState();
    syncFilterAriaStates();
}

function toggleFridgePanel(e) {
    if (e) e.preventDefault();
    const opening = !isFridgePanelOpen;
    if (opening) closeOtherDrawers('fridge');
    isFridgePanelOpen = opening;
    syncFridgeUI();
    if (isFridgePanelOpen && window.innerWidth > 768) {
        const input = document.getElementById('fridgeInput');
        if (input) setTimeout(() => input.focus(), 50);
    }
}

function addFridgeIngredientFromInput(keepFocus = true) {
    const input = document.getElementById('fridgeInput');
    if (!input) return;
    const parsed = parseFridgeText(input.value);
    if (parsed.length === 0) {
        input.focus();
        return;
    }
    ensureFullDataLoaded();
    let addedCount = 0;
    let reachedCap = false;
    parsed.forEach(item => {
        const stem = stemIngredient(item);
        const alreadyIn = activeFridgeItems.some(existing => stemIngredient(existing) === stem);
        if (alreadyIn) return;
        if (activeFridgeItems.length >= 8) {
            reachedCap = true;
            return;
        }
        activeFridgeItems.push(item);
        addedCount++;
    });

    input.value = '';
    syncFridgeUI();
    if (addedCount > 0) {
        applyFilters(true);
    } else if (reachedCap) {
        showToast('Up to 8 pantry ingredients at once — remove one to add more.');
    }
    if (keepFocus) input.focus();
}

function removeFridgeIngredient(item) {
    const targetStem = stemIngredient(item);
    const idx = activeFridgeItems.findIndex(existing => stemIngredient(existing) === targetStem);
    if (idx >= 0) {
        activeFridgeItems.splice(idx, 1);
        syncFridgeUI();
        applyFilters(true);
    }
}

function toggleFridgeChip(staple) {
    const targetStem = stemIngredient(staple);
    const existsIdx = activeFridgeItems.findIndex(item => stemIngredient(item) === targetStem);
    if (existsIdx >= 0) {
        activeFridgeItems.splice(existsIdx, 1);
    } else if (activeFridgeItems.length >= 8) {
        showToast('Up to 8 pantry ingredients at once — remove one to add more.');
        return;
    } else {
        activeFridgeItems.push(staple.toLowerCase());
    }
    syncFridgeUI();
    applyFilters(true);
}

function clearFridgeIngredients() {
    activeFridgeItems = [];
    const input = document.getElementById('fridgeInput');
    if (input) input.value = '';
    syncFridgeUI();
    applyFilters(true);
}

// --- IN SEASON MONTHLY PRODUCE FILTER ---
function getCurrentMonthNum() {
    return new Date().getMonth() + 1;
}

function getSeasonInfo(monthNum) {
    const m = (monthNum >= 1 && monthNum <= 12) ? monthNum : getCurrentMonthNum();
    const cal = (sharedTaxonomy && sharedTaxonomy.SEASONAL_CALENDAR) || DEFAULT_SEASONAL_CALENDAR;
    const entry = cal[String(m)] || cal[m] || DEFAULT_SEASONAL_CALENDAR[m];
    return { ...entry, monthNum: m };
}

function buildSeasonTermRegex(term) {
    const t = String(term || '').trim().toLowerCase();
    if (!t) return null;
    const esc = t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    if (t.endsWith('y') && t.length > 3) {
        const stem = t.slice(0, -1).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        return new RegExp(`\\b${stem}(?:y|ies)\\b`, 'i');
    }
    return new RegExp(`\\b${esc}(?:e?s)?\\b`, 'i');
}

const _seasonRegexCache = new Map();
function recipeMatchesSeasonItem(recipe, term) {
    const t = String(term || '').trim().toLowerCase();
    if (!t) return false;
    const ingList = Array.isArray(recipe.ing) ? recipe.ing : [];
    for (let i = 0; i < ingList.length; i++) {
        if (String(ingList[i]).toLowerCase() === t) return true;
    }
    let re = _seasonRegexCache.get(t);
    if (!re) {
        re = buildSeasonTermRegex(t);
        _seasonRegexCache.set(t, re);
    }
    if (!re) return false;
    if (re.test(recipe.title || '')) return true;
    if (ingList.length > 0 && re.test(ingList.join(' | '))) return true;
    return false;
}

function formatProduceLabel(term) {
    return String(term || '').replace(/\b\w/g, ch => ch.toUpperCase());
}

function syncSeasonalUI() {
    const panel = document.getElementById('seasonalPanel');
    const btn = document.getElementById('seasonalBtn');
    const curInfo = getSeasonInfo(activeSeasonMonth || getCurrentMonthNum());
    if (btn) {
        btn.classList.toggle('active-filter', isSeasonalPanelOpen || Boolean(activeSeasonMonth));
        if (activeSeasonMonth && activeSeasonProduce) {
            btn.innerText = `${curInfo.emoji} ${formatProduceLabel(activeSeasonProduce)}`;
        } else if (activeSeasonMonth) {
            btn.innerText = `${curInfo.emoji} ${curInfo.month}`;
        } else {
            btn.innerText = `${curInfo.emoji} In Season`;
        }
    }
    if (!panel) return;
    panel.style.display = isSeasonalPanelOpen ? 'block' : 'none';
    if (isSeasonalPanelOpen) {
        renderSeasonalPanel();
    }
    syncFilterAriaStates();
}

function renderSeasonalPanel() {
    const panel = document.getElementById('seasonalPanel');
    if (!panel) return;
    const curMonth = getCurrentMonthNum();
    const displayMonth = activeSeasonMonth || curMonth;
    const info = getSeasonInfo(displayMonth);
    const shortMonths = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

    const monthPillsHtml = shortMonths.map((abbr, idx) => {
        const mNum = idx + 1;
        const isSel = mNum === displayMonth;
        const nowDot = mNum === curMonth ? '• ' : '';
        return `<button type="button" class="seasonal-month-pill${isSel ? ' active' : ''}" onclick="selectSeasonMonth(${mNum})">${nowDot}${abbr}</button>`;
    }).join('');

    const allSelected = Boolean(activeSeasonMonth === displayMonth && !activeSeasonProduce);
    const produceChipsHtml = [
        `<button type="button" class="fridge-chip${allSelected ? ' selected' : ''}" onclick="toggleSeasonalProduce(null)">${info.emoji} All ${escapeHtmlText(info.month)} Produce</button>`,
        ...(info.items || []).map(item => {
            const isSel = activeSeasonMonth === displayMonth && activeSeasonProduce === item;
            return `<button type="button" class="fridge-chip${isSel ? ' selected' : ''}" onclick="toggleSeasonalProduce('${escapeHtmlText(item)}')">${escapeHtmlText(formatProduceLabel(item))}</button>`;
        })
    ].join('');

    panel.innerHTML = `
        <div class="fridge-header">
            <div>
                <p class="fridge-title">${info.emoji} What's In Season — ${escapeHtmlText(info.month)} (${escapeHtmlText(info.season)})</p>
                <p class="fridge-subtitle">${escapeHtmlText(info.tagline)}</p>
            </div>
            <div class="seasonal-header-actions">
                <a href="/vegan/in-season/" class="seasonal-hub-link">Full Guide →</a>
                ${activeSeasonMonth ? `<button type="button" class="clear-chips-btn" onclick="clearSeasonalFilter()">Clear</button>` : ''}
            </div>
        </div>
        <div class="seasonal-month-row" role="tablist" aria-label="Choose month">${monthPillsHtml}</div>
        <div class="fridge-quick-chips">${produceChipsHtml}</div>
    `;
}

function toggleSeasonalPanel(e) {
    if (e) e.preventDefault();
    const opening = !isSeasonalPanelOpen;
    if (opening) closeOtherDrawers('seasonal');
    isSeasonalPanelOpen = opening;
    if (isSeasonalPanelOpen && !activeSeasonMonth) {
        activeSeasonMonth = getCurrentMonthNum();
        activeSeasonProduce = null;
        syncSeasonalUI();
        applyFilters(true);
        return;
    }
    syncSeasonalUI();
}

function selectSeasonMonth(monthNum) {
    activeSeasonMonth = monthNum;
    activeSeasonProduce = null;
    isSeasonalPanelOpen = true;
    syncSeasonalUI();
    applyFilters(true);
}

function toggleSeasonalProduce(produceTerm) {
    const displayMonth = activeSeasonMonth || getCurrentMonthNum();
    activeSeasonMonth = displayMonth;
    if (!produceTerm) {
        activeSeasonProduce = null;
    } else {
        activeSeasonProduce = activeSeasonProduce === produceTerm ? null : produceTerm;
    }
    syncSeasonalUI();
    applyFilters(true);
}

function clearSeasonalFilter() {
    activeSeasonMonth = null;
    activeSeasonProduce = null;
    isSeasonalPanelOpen = false;
    syncSeasonalUI();
    applyFilters(true);
}

// --- SEARCH AUTOCOMPLETE & RECENT SEARCHES ---
function loadRecentSearches() {
    try {
        const parsed = JSON.parse(localStorage.getItem(RECENT_SEARCHES_KEY) || '[]');
        return Array.isArray(parsed) ? parsed.filter(s => typeof s === 'string' && s.trim()).slice(0, 6) : [];
    } catch {
        return [];
    }
}

function recordRecentSearch(term) {
    const clean = String(term || '').trim();
    if (clean.length < 2) return;
    const list = loadRecentSearches().filter(s => s.toLowerCase() !== clean.toLowerCase());
    list.unshift(clean);
    try {
        localStorage.setItem(RECENT_SEARCHES_KEY, JSON.stringify(list.slice(0, 6)));
    } catch {}
}

function rebuildCreatorIndex(recipes) {
    const counts = new Map();
    for (let i = 0; i < recipes.length; i++) {
        const raw = recipes[i].blog_name;
        if (!raw) continue;
        const display = BLOG_DISPLAY_MAP[raw] || raw;
        const existing = counts.get(display);
        if (existing) existing.count++;
        else counts.set(display, { name: display, rawName: raw, count: 1 });
    }
    creatorIndex = Array.from(counts.values()).sort((a, b) => b.count - a.count);
}

function closeSearchSuggestions() {
    const box = document.getElementById('searchSuggestions');
    if (box) box.style.display = 'none';
    activeSuggestionIndex = -1;
}

function applySuggestionItem(item) {
    const input = document.getElementById('searchInput');
    closeSearchSuggestions();
    if (!item || !input) return;
    if (item.kind === 'creator') {
        filterByBlogger({ preventDefault() {}, stopPropagation() {} }, item.rawName);
        return;
    }
    input.value = item.value;
    isStrictSearch = false;
    toggleSearchButtons(true);
    recordRecentSearch(item.value);
    applyFilters(true);
}

function renderSearchSuggestions() {
    const box = document.getElementById('searchSuggestions');
    const input = document.getElementById('searchInput');
    if (!box || !input) return;

    const raw = input.value.trim();
    const q = raw.toLowerCase();
    const groups = [];
    suggestionItems = [];
    activeSuggestionIndex = -1;

    if (!q) {
        const recents = loadRecentSearches();
        if (recents.length > 0) {
            groups.push({
                label: 'Recent Searches',
                items: recents.slice(0, 4).map(r => ({ kind: 'query', label: r, value: r, icon: '🕒', meta: 'Recent' }))
            });
        }
        groups.push({
            label: 'Popular Searches',
            items: POPULAR_SUGGESTIONS.slice(0, 6).map(p => ({ kind: 'query', label: p, value: p, icon: '🔥', meta: 'Popular' }))
        });
    } else {
        const matchingCreators = creatorIndex
            .filter(c => c.name.toLowerCase().includes(q))
            .slice(0, 4)
            .map(c => ({
                kind: 'creator',
                label: c.name,
                rawName: c.rawName,
                value: c.name,
                icon: '👩‍🍳',
                meta: `${c.count} recipes`
            }));
        if (matchingCreators.length > 0) {
            groups.push({ label: 'Creators', items: matchingCreators });
        }

        const matchingPopular = POPULAR_SUGGESTIONS
            .filter(p => p.toLowerCase().includes(q) && p.toLowerCase() !== q)
            .slice(0, 3)
            .map(p => ({ kind: 'query', label: p, value: p, icon: '🔍', meta: 'Topic' }));

        const matchingTitles = [];
        const seenTitle = new Set();
        for (let i = 0; i < allRecipes.length && matchingTitles.length < 4; i++) {
            const t = allRecipes[i].title || '';
            const tl = t.toLowerCase();
            if (tl.includes(q) && !seenTitle.has(tl)) {
                seenTitle.add(tl);
                matchingTitles.push({
                    kind: 'query',
                    label: t,
                    value: t,
                    icon: '🍽️',
                    meta: BLOG_DISPLAY_MAP[allRecipes[i].blog_name] || allRecipes[i].blog_name
                });
            }
        }

        const dishItems = [...matchingPopular, ...matchingTitles].slice(0, 5);
        if (dishItems.length > 0) {
            groups.push({ label: 'Recipes & Ingredients', items: dishItems });
        }
    }

    if (groups.length === 0) {
        closeSearchSuggestions();
        return;
    }

    let html = '';
    groups.forEach(group => {
        html += `<div class="suggestion-group-label">${escapeHtmlText(group.label)}</div>`;
        group.items.forEach(item => {
            const idx = suggestionItems.length;
            suggestionItems.push(item);
            html += `
                <button type="button" class="suggestion-item" role="option" data-idx="${idx}">
                    <span class="suggestion-main">
                        <span aria-hidden="true">${item.icon}</span>
                        <span class="suggestion-title">${escapeHtmlText(item.label)}</span>
                    </span>
                    <span class="suggestion-meta">${escapeHtmlText(item.meta)}</span>
                </button>
            `;
        });
    });

    box.innerHTML = html;
    box.style.display = 'block';

    box.querySelectorAll('.suggestion-item').forEach(btn => {
        btn.addEventListener('mousedown', (e) => {
            e.preventDefault();
            const idx = Number(btn.dataset.idx);
            applySuggestionItem(suggestionItems[idx]);
        });
    });
}

// --- RECENTLY VIEWED & SIMILAR STATE ---
let recentRecipesMap = new Map();
let isRecentView = false;
let collectionLinks = null;
let activeSimilarVideoId = null;
let similarSourceRecipes = null;
let similarLoading = false;

function loadSimilarForVideo(videoId) {
    if (!videoId) return;
    const apiUrl = svBuildApiUrl(`/api/watch/peek?id=${encodeURIComponent(videoId)}&limit=24`);
    if (!apiUrl) {
        similarLoading = false;
        similarSourceRecipes = [];
        applyFilters(false);
        return;
    }
    similarLoading = true;
    svFetch(apiUrl, undefined, 10000)
        .then(r => {
            if (!r.ok) throw new Error(`HTTP ${r.status}`);
            return r.json();
        })
        .then(data => {
            if (activeSimilarVideoId !== videoId) return;
            similarLoading = false;
            const vidTitle = (data && data.video && data.video.title) || '';
            const list = (data && Array.isArray(data.similar)) ? data.similar : [];
            similarSourceRecipes = list;
            collectionTitle = vidTitle ? `Similar to ${vidTitle}` : 'Similar Vegan Recipes';
            const banner = document.getElementById('collectionBanner');
            const bannerText = document.getElementById('collectionBannerText');
            if (banner) banner.style.display = 'flex';
            if (bannerText) {
                bannerText.textContent = `✨ ${collectionTitle} (${list.length} ${list.length === 1 ? 'recipe' : 'recipes'})`;
            }
            applyFilters(false);
        })
        .catch(() => {
            if (activeSimilarVideoId !== videoId) return;
            similarLoading = false;
            similarSourceRecipes = [];
            const bannerText = document.getElementById('collectionBannerText');
            if (bannerText) {
                bannerText.textContent = '✨ Could not load similar recipes right now';
            }
            applyFilters(false);
        });
}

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
    renderSavedCollectionsBar();
    window.__svIsSavedView = Boolean(isSavedView);
    if (window.svSyncBottomNav) window.svSyncBottomNav();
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
    let sourceItems = [];
    if (activeSimilarVideoId && Array.isArray(similarSourceRecipes) && similarSourceRecipes.length > 0) {
        const byLink = new Map(allRecipes.map(r => [r.link, r]));
        sourceItems = similarSourceRecipes.map(r => byLink.get(r.link) || r);
    } else if (collectionLinks && collectionLinks.length > 0) {
        const linkSet = new Set(collectionLinks);
        sourceItems = allRecipes.filter(r => linkSet.has(r.link));
    }
    if (sourceItems.length === 0) return;
    let added = 0;
    for (const r of sourceItems) {
        if (r && r.link && !savedRecipesMap.has(r.link)) {
            savedRecipesMap.set(r.link, { ...r, savedAt: Date.now() });
            added++;
        }
    }
    saveToStorage();
    document.querySelectorAll('.heart-btn').forEach(b => b.classList.add('active'));
    showToast(added > 0 ? `Saved ${added} recipes to your list!` : 'All recipes are already in your Saved list!');
}

loadRecentRecipes();
loadSavedRecipes();
loadMealPlan();
renderFridgeQuickChips();
syncSeasonalUI();

// --- UTILS ---
function debounce(func, wait) {
    let timeout;
    return function(...args) {
        clearTimeout(timeout);
        timeout = setTimeout(() => func.apply(this, args), wait);
    };
}

function escapeHtmlText(str) {
    return String(str || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#039;');
}

function scoreRecipeRelevance(recipe, term, queryTokens) {
    if (!term) return 0;
    const title = String(recipe.title || '').toLowerCase().replace(/-/g, ' ');
    const blogger = (BLOG_DISPLAY_MAP[recipe.blog_name] || recipe.blog_name || '').toLowerCase().replace(/-/g, ' ');
    const ingText = Array.isArray(recipe.ing) ? recipe.ing.join(' ').toLowerCase() : '';
    let score = 0;

    if (title === term) score += 1000;
    else if (title.startsWith(term)) score += 600;
    else if (title.includes(term)) score += 420;

    const titleWords = title.split(/\s+/).filter(Boolean);
    let exactWordHits = 0;
    let partialTitleHits = 0;
    for (let i = 0; i < queryTokens.length; i++) {
        const qt = queryTokens[i];
        if (titleWords.includes(qt)) {
            exactWordHits++;
            score += 90;
        } else if (title.includes(qt)) {
            partialTitleHits++;
            score += 45;
        } else if (ingText && ingText.includes(qt)) {
            score += 25;
        }
    }
    if (queryTokens.length > 0 && exactWordHits === queryTokens.length) score += 220;
    else if (queryTokens.length > 0 && (exactWordHits + partialTitleHits) === queryTokens.length) score += 120;

    if (blogger === term) score += 300;
    else if (blogger.includes(term)) score += 100;

    if (recipe.is_trending) score += 25;
    if (recipe.trending_score) score += Math.min(35, recipe.trending_score * 3);
    return score;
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
let fullDataScheduled = false;
let serverSearchAbort = null;
let isServerSearchLoading = false;
let serverSearchTotal = null;
let serverSearchSig = '';

function getCurrentFilterSignature() {
    const rawInput = (document.getElementById('searchInput')?.value || '').trim();
    return JSON.stringify({
        q: rawInput,
        strict: isStrictSearch,
        type: activeType || '',
        tags: Array.from(activeTags).sort(),
        cuisines: Array.from(activeCuisines).sort(),
        moods: Array.from(activeMoods).sort(),
        diets: Array.from(activeDiets).sort(),
        fridge: activeFridgeItems,
        season: activeSeasonMonth || 0,
        produce: activeSeasonProduce || '',
        sort: activeSort
    });
}

function hasServerSearchableFilters() {
    if (isSavedView || isRecentView || collectionLinks || activeSimilarVideoId) {
        return false;
    }
    const rawInput = (document.getElementById('searchInput')?.value || '').trim();
    return Boolean(
        rawInput ||
        activeType ||
        activeTags.size > 0 ||
        activeCuisines.size > 0 ||
        activeMoods.size > 0 ||
        activeDiets.size > 0 ||
        activeFridgeItems.length > 0 ||
        activeSeasonMonth
    );
}

function buildServerSearchUrl() {
    const params = new URLSearchParams();
    const rawInput = (document.getElementById('searchInput')?.value || '').trim();
    if (rawInput) {
        if (isStrictSearch) params.set('creator', rawInput);
        else params.set('q', rawInput);
    }
    if (activeType) params.set('type', activeType);
    if (activeTags.size > 0) params.set('tag', Array.from(activeTags).join(','));
    if (activeCuisines.size > 0) params.set('cuisine', Array.from(activeCuisines).join(','));
    if (activeMoods.size > 0) params.set('mood', Array.from(activeMoods).join(','));
    if (activeDiets.size > 0) params.set('diet', Array.from(activeDiets).join(','));
    if (activeFridgeItems.length > 0) params.set('fridge', activeFridgeItems.join(','));
    if (activeSeasonMonth) {
        params.set('season', String(activeSeasonMonth));
        if (activeSeasonProduce) params.set('produce', activeSeasonProduce);
    }
    if (activeSort === 'newest') params.set('sort', 'newest');
    params.set('limit', '80');
    return svBuildApiUrl(`/api/search?${params.toString()}`);
}

function fetchServerSearchResults(term) {
    if (isFullDataLoaded || !hasServerSearchableFilters()) return;
    const apiUrl = buildServerSearchUrl();
    if (!apiUrl) {
        ensureFullDataLoaded();
        return;
    }
    const sig = getCurrentFilterSignature();
    if (serverSearchAbort) {
        serverSearchAbort.abort();
    }
    const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    serverSearchAbort = ctrl;
    isServerSearchLoading = true;
    serverSearchTotal = null;
    serverSearchSig = '';

    fetch(apiUrl, ctrl ? { signal: ctrl.signal } : undefined)
        .then(r => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
        .then(payload => {
            if (isFullDataLoaded || sig !== getCurrentFilterSignature()) return;
            isServerSearchLoading = false;
            const list = Array.isArray(payload.recipes) ? payload.recipes : [];
            list.forEach(r => {
                if (Array.isArray(r.fridge_matches) && r._fridgeMatches == null) {
                    r._fridgeMatches = r.fridge_matches.length;
                }
            });
            serverSearchTotal = Number.isFinite(payload.total) ? payload.total : list.length;
            serverSearchSig = sig;
            updateSEO(list);
            renderResultsBar(serverSearchTotal, term);
            resetView(list);
        })
        .catch(err => {
            if (err && err.name === 'AbortError') return;
            if (sig === getCurrentFilterSignature()) {
                isServerSearchLoading = false;
                if (currentContext.length === 0) renderNextBatch();
            }
        });
}

function ensureFullDataLoaded() {
    if (isFullDataLoaded || isFullDataLoading) return;
    startBackgroundFullLoad(initialCacheBust);
}

function scheduleDeferredFullDataLoad() {
    if (fullDataScheduled || isFullDataLoaded || isFullDataLoading) return;
    fullDataScheduled = true;
    const trigger = () => ensureFullDataLoaded();
    if (typeof window.requestIdleCallback === 'function') {
        window.requestIdleCallback(trigger, { timeout: 3500 });
    } else {
        setTimeout(trigger, 2800);
    }
}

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
    rebuildCreatorIndex(allRecipes);
    const trendingCount = ensureMinTrending(allRecipes);
    isFullDataLoaded = true;
    isFullDataLoading = false;
    isServerSearchLoading = false;
    if (serverSearchAbort) {
        serverSearchAbort.abort();
        serverSearchAbort = null;
    }
    hydrateSharedPlanIfPending();

    if (trendingCount > 0) {
        const tBtn = document.getElementById('trendingBtn');
        if (tBtn) tBtn.style.display = '';
    }

    if (isSavedView || isRecentView) {
        const loader = document.getElementById('loader');
        if (loader && renderedCount >= currentContext.length) loader.style.display = 'none';
        return;
    }

    const curSig = getCurrentFilterSignature();
    const { filtered, term } = computeFilteredRecipes();
    updateSEO(filtered);
    renderResultsBar(filtered.length, term);
    if (activeSimilarVideoId) {
        const bannerText = document.getElementById('collectionBannerText');
        if (bannerText && !similarLoading) {
            const label = collectionTitle || 'Similar Vegan Recipes';
            bannerText.textContent = `✨ ${label} (${filtered.length} ${filtered.length === 1 ? 'recipe' : 'recipes'})`;
        }
    } else if (collectionLinks) {
        const bannerText = document.getElementById('collectionBannerText');
        if (bannerText) {
            const label = collectionTitle || 'Shared Recipe Collection';
            bannerText.textContent = `${label} (${filtered.length} recipes)`;
        }
    }

    const alreadyHydratedViaServer = Boolean(serverSearchSig && serverSearchSig === curSig && renderedCount > 0);
    if (!alreadyHydratedViaServer && (currentContext.length === 0 || renderedCount === 0 || activeFridgeItems.length > 0 || activeSeasonMonth || (term.length > 0 && activeSort === 'relevant' && !isStrictSearch && !isShuffled))) {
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
    if (isFullDataLoaded || isFullDataLoading) return;
    isFullDataLoading = true;
    const loader = document.getElementById('loader');
    if (loader && currentContext.length > 0) loader.style.display = 'block';

    svFetch('data.json?v=' + cacheBust, undefined, 25000)
        .then(response => {
            if (!response.ok) throw new Error('Failed to load full data');
            return response.json();
        })
        .then(fullData => {
            // Yield one frame before indexing 6.9MB catalog so mid-range Android WebViews stay fluid
            setTimeout(() => hydrateFullData(fullData), 0);
        })
        .catch(err => {
            isFullDataLoading = false;
            if (err && err.name === 'AbortError') return;
            console.warn('Background full recipe fetch failed:', err);
            if (loader && renderedCount >= currentContext.length) loader.style.display = 'none';
        });
}

let recipeVideoMap = new Map();
let allWatchVideos = [];
let isWatchVideosLoading = false;
let isWatchVideosLoaded = false;
const WATCH_LOCAL_TRENDS_KEY = 'sv_video_trending_local_v1';
const WATCH_TREND_HALF_LIFE_DAYS = 3.0;
const WATCH_TREND_MIN_HOT_SCORE = 2.5;
const WATCH_TREND_BURST_CAP = 13.0;

function normalizeRecipeUrlForVideo(rawUrl) {
    try {
        const u = new URL(String(rawUrl || '').trim());
        const host = u.hostname.toLowerCase().replace(/^www\./, '');
        const pathname = u.pathname.replace(/\/+$/, '').toLowerCase();
        return `${host}${pathname}`;
    } catch {
        return '';
    }
}

function aggregateSingleUserDecayedPoints(decayedList) {
    if (!Array.isArray(decayedList) || decayedList.length === 0) return 0;
    const sorted = decayedList.slice().sort((a, b) => b - a);
    let total = 0;
    for (let i = 0; i < sorted.length; i++) {
        if (i === 0) total += sorted[i];
        else if (i === 1) total += sorted[i] * 0.45;
        else total += sorted[i] * 0.20;
    }
    return Math.min(total, WATCH_TREND_BURST_CAP);
}

function getLocalVideoTrendingBoosts() {
    const byVideoId = new Map();
    const byRecipeNorm = new Map();
    try {
        const raw = localStorage.getItem(WATCH_LOCAL_TRENDS_KEY);
        if (!raw) return { byVideoId, byRecipeNorm };
        const entries = JSON.parse(raw);
        if (!Array.isArray(entries)) return { byVideoId, byRecipeNorm };
        const now = Date.now();
        const videoBuckets = new Map();
        const recipeBuckets = new Map();
        entries.forEach(ev => {
            if (!ev || typeof ev !== 'object') return;
            const pts = Number(ev.pts || 0);
            if (!(pts > 0)) return;
            const ts = Number(ev.ts || now);
            const ageDays = Math.max(0, (now - ts) / 86400000);
            if (ageDays > 14) return;
            const decayed = pts * Math.pow(0.5, ageDays / WATCH_TREND_HALF_LIFE_DAYS);
            if (ev.id) {
                const vid = String(ev.id);
                if (!videoBuckets.has(vid)) videoBuckets.set(vid, []);
                videoBuckets.get(vid).push(decayed);
            }
            const recipeTarget = ev.recipe_url || (ev.link && !/youtube\.com\/shorts\//i.test(ev.link) ? ev.link : '');
            if (recipeTarget) {
                const norm = normalizeRecipeUrlForVideo(recipeTarget);
                if (norm) {
                    if (!recipeBuckets.has(norm)) recipeBuckets.set(norm, []);
                    recipeBuckets.get(norm).push(decayed);
                }
            }
        });
        videoBuckets.forEach((vals, vid) => {
            byVideoId.set(vid, aggregateSingleUserDecayedPoints(vals));
        });
        recipeBuckets.forEach((vals, norm) => {
            byRecipeNorm.set(norm, aggregateSingleUserDecayedPoints(vals));
        });
    } catch {}
    return { byVideoId, byRecipeNorm };
}

function buildWatchTrendingCardItem(video, combinedScore) {
    const vid = String(video.id || '').trim();
    const cats = Array.isArray(video.categories) ? video.categories : [];
    const specialTags = [];
    if (cats.includes('quick')) specialTags.push('Easy');
    if (cats.includes('gf')) specialTags.push('GF');
    if (cats.includes('wfpb')) specialTags.push('WFPB');
    if (cats.includes('budget')) specialTags.push('Budget');

    let mask = 0;
    if (cats.includes('meal')) mask |= MASK_MEAL;
    if (cats.includes('sweet')) mask |= MASK_SWEET;
    if (cats.includes('snack')) mask |= MASK_SNACK;
    if (cats.includes('protein')) mask |= MASK_PROTEIN;

    const trackLink = video.recipe_url || `https://www.youtube.com/shorts/${vid}`;
    return {
        _isWatchVideo: true,
        _videoId: vid,
        _videoSlug: video.slug || vid,
        _creatorSlug: video.creator_slug || '',
        _recipeUrl: video.recipe_url || '',
        _saveKey: trackLink,
        _trackLink: trackLink,
        title: video.title || 'Vegan Recipe Short',
        blog_name: video.creator || 'SearchVeg Creator',
        link: `/watch/?v=${encodeURIComponent(vid)}`,
        image: `https://i.ytimg.com/vi/${vid}/oar2.jpg`,
        _fallbackImage: video.thumb || `https://i.ytimg.com/vi/${vid}/hqdefault.jpg`,
        date: video.published || new Date().toISOString(),
        special_tags: specialTags,
        is_trending: true,
        trending_score: Math.round(combinedScore * 100) / 100,
        _effectiveTrendScore: combinedScore,
        m: mask,
        cz: 0
    };
}

function getWatchVideoForRecipe(recipeLink) {
    if (!recipeLink || recipeVideoMap.size === 0) return null;
    const norm = normalizeRecipeUrlForVideo(recipeLink);
    return norm ? (recipeVideoMap.get(norm) || null) : null;
}

function createWatchCardButton(videoInfo) {
    const watchBtn = document.createElement('a');
    watchBtn.className = 'card-footer-btn watch-btn';
    watchBtn.href = videoInfo.id
        ? `/watch/?v=${encodeURIComponent(videoInfo.id)}`
        : `/watch/?slug=${encodeURIComponent(videoInfo.slug)}`;
    watchBtn.setAttribute('aria-label', 'Watch recipe video');
    watchBtn.title = videoInfo.title ? `Watch recipe video: ${videoInfo.title}` : 'Watch recipe video';
    watchBtn.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9.25"/><polygon points="10,8.4 16.4,12 10,15.6" class="watch-play-tri"/></svg>`;
    watchBtn.onclick = (e) => {
        e.stopPropagation();
    };
    return watchBtn;
}

function hydrateWatchButtonsOnRenderedCards() {
    if (recipeVideoMap.size === 0) return;
    const cards = document.querySelectorAll('#gallery .card[data-recipe-norm]');
    cards.forEach(card => {
        const norm = card.dataset.recipeNorm;
        if (!norm) return;
        const videoInfo = recipeVideoMap.get(norm);
        if (!videoInfo) return;
        const actions = card.querySelector('.card-footer-actions');
        if (!actions || actions.querySelector('.watch-btn')) return;
        actions.insertBefore(createWatchCardButton(videoInfo), actions.firstChild);
    });
}

function populateRecipeVideoMapFromVideosList(videos) {
    const bestPublished = new Map();
    videos.forEach(v => {
        if (!v || !v.recipe_url || !(v.slug || v.id)) return;
        const norm = normalizeRecipeUrlForVideo(v.recipe_url);
        if (!norm) return;
        const pub = String(v.published || '');
        if (!recipeVideoMap.has(norm) || pub > (bestPublished.get(norm) || '')) {
            recipeVideoMap.set(norm, { id: v.id || '', slug: v.slug || v.id, title: v.title || '' });
            bestPublished.set(norm, pub);
        }
    });
    hydrateWatchButtonsOnRenderedCards();
}

function ensureWatchVideosLoaded() {
    if (isWatchVideosLoaded || isWatchVideosLoading) return;
    isWatchVideosLoading = true;
    svFetch('/videos.json', undefined, 12000)
        .then(r => (r.ok ? r.json() : null))
        .then(payload => {
            if (payload && Array.isArray(payload.videos)) {
                allWatchVideos = payload.videos;
                isWatchVideosLoaded = true;
                populateRecipeVideoMapFromVideosList(payload.videos);
                if (activeType === 'trending') {
                    applyFilters(false);
                }
            }
        })
        .catch(() => {})
        .finally(() => {
            isWatchVideosLoading = false;
        });
}

function loadRecipeVideoMap() {
    const fallbackToVideosJson = () => {
        ensureWatchVideosLoaded();
    };
    const apiUrl = svBuildApiUrl('/api/watch/recipe-map');
    if (!apiUrl) {
        fallbackToVideosJson();
        return;
    }
    svFetch(apiUrl, undefined, 8000)
        .then(r => (r.ok ? r.json() : Promise.reject(new Error('recipe-map unavailable'))))
        .then(payload => {
            if (payload && payload.map && typeof payload.map === 'object') {
                Object.entries(payload.map).forEach(([norm, info]) => {
                    if (norm && info && (info.id || info.slug)) {
                        recipeVideoMap.set(norm, { id: info.id || '', slug: info.slug || info.id || '', title: info.title || '' });
                    }
                });
                hydrateWatchButtonsOnRenderedCards();
            }
        })
        .catch(fallbackToVideosJson);
}

const initialCacheBust = new Date().getTime();
loadRecipeVideoMap();
svFetch('data-initial.json?v=' + initialCacheBust, undefined, 12000)
    .then(response => {
        if (!response.ok) throw new Error('Initial payload unavailable');
        return response.json();
    })
    .then(data => {
        allRecipes = data;
        rebuildCreatorIndex(allRecipes);
        isFullDataLoading = false;
        const trendingCount = ensureMinTrending(allRecipes);
        currentContext = allRecipes;

        if (trendingCount === 0) {
            const tBtn = document.getElementById('trendingBtn');
            if (tBtn) tBtn.style.display = 'none';
        }

        setupInfiniteScroll();
        parseURLState();
        hydrateSharedPlanIfPending();
        loadSpotlightStrip();
        scheduleDeferredFullDataLoad();
    })
    .catch(initErr => {
        if (initErr && initErr.name === 'AbortError') return;
        isFullDataLoading = true;
        svFetch('data.json?v=' + initialCacheBust, undefined, 25000)
            .then(response => {
                if (!response.ok) throw new Error('Full payload unavailable');
                return response.json();
            })
            .then(data => {
                allRecipes = data;
                rebuildCreatorIndex(allRecipes);
                isFullDataLoaded = true;
                isFullDataLoading = false;
                const trendingCount = ensureMinTrending(allRecipes);
                currentContext = allRecipes;

                if (trendingCount === 0) {
                    const tBtn = document.getElementById('trendingBtn');
                    if (tBtn) tBtn.style.display = 'none';
                }

                setupInfiniteScroll();
                parseURLState();
                hydrateSharedPlanIfPending();
                loadSpotlightStrip();
            })
            .catch(error => {
                isFullDataLoading = false;
                if (error && error.name === 'AbortError') return;
                console.error('Error loading data:', error);
                const galleryEl = document.getElementById('gallery');
                if (galleryEl) {
                    if (SV_NATIVE && typeof SV_NATIVE.showFatalFallback === 'function') {
                        SV_NATIVE.showFatalFallback(galleryEl, 'Could not load recipes right now.', () => window.location.reload());
                    } else {
                        galleryEl.innerHTML = '<p style="text-align:center">Could not load recipes.</p>';
                    }
                    galleryEl.setAttribute('aria-busy', 'false');
                }
                const tBtn = document.getElementById('trendingBtn');
                if (tBtn) tBtn.style.display = 'none';
            });
    });

window.addEventListener('popstate', () => parseURLState());

// --- DARK MODE LOGIC ---
let pressTimer;
let isLongPress = false;
const logoLink = document.querySelector('.logo-link');
const themeToggleBtn = document.getElementById('themeToggleBtn');

function syncThemeToggleUI() {
    const isDark = document.body.classList.contains('dark-mode');
    if (themeToggleBtn) {
        themeToggleBtn.textContent = isDark ? '☀️' : '🌙';
        themeToggleBtn.setAttribute('aria-label', isDark ? 'Switch to light mode' : 'Switch to dark mode');
        themeToggleBtn.title = isDark ? 'Switch to light mode' : 'Switch to dark mode';
    }
}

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
    syncThemeToggleUI();
}

syncThemeToggleUI();
if (themeToggleBtn) {
    themeToggleBtn.addEventListener('click', toggleDarkMode);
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
    logoLink.addEventListener('touchstart', startPress, { passive: true });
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
    activeFridgeItems = [];
    isFridgePanelOpen = false;
    activeSeasonMonth = null;
    activeSeasonProduce = null;
    isSeasonalPanelOpen = false;
    isSavedView = false;
    isRecentView = false;
    isMealPlanView = false;
    activeSavedFolder = 'ALL';
    collectionLinks = null;
    collectionTitle = '';
    activeSimilarVideoId = null;
    similarSourceRecipes = null;
    similarLoading = false;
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
            collectionTitle = params.get('name') ? params.get('name').slice(0, 48) : '';
            if (banner) banner.style.display = 'flex';
            const bannerText = document.getElementById('collectionBannerText');
            if (bannerText) {
                const label = collectionTitle || 'Shared Recipe Collection';
                bannerText.textContent = `${label} (${decoded.length} recipes)`;
            }
        }
    } else if (params.has('similar')) {
        const simId = (params.get('similar') || '').trim();
        if (simId) {
            activeSimilarVideoId = simId;
            similarSourceRecipes = null;
            similarLoading = true;
            collectionTitle = 'Similar Vegan Recipes';
            if (banner) banner.style.display = 'flex';
            const bannerText = document.getElementById('collectionBannerText');
            if (bannerText) {
                bannerText.textContent = '✨ Finding recipes similar to this Short…';
            }
            loadSimilarForVideo(simId);
        }
    }

    if (params.has('plan')) {
        const decodedPlan = decodeMealPlanToken(params.get('plan'));
        if (decodedPlan) {
            pendingSharedPlan = decodedPlan;
            isMealPlanView = true;
        }
    } else if (params.get('view') === 'plan') {
        isMealPlanView = true;
    }

    if (params.has('fridge')) {
        activeFridgeItems = parseFridgeText(params.get('fridge'));
        isFridgePanelOpen = activeFridgeItems.length > 0;
        const fi = document.getElementById('fridgeInput');
        if (fi) fi.value = '';
    }

    if (params.has('season')) {
        const sm = parseInt(params.get('season'), 10);
        if (sm >= 1 && sm <= 12) {
            activeSeasonMonth = sm;
            isSeasonalPanelOpen = true;
            const prod = (params.get('produce') || '').trim().toLowerCase();
            if (prod) activeSeasonProduce = prod;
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
    window.__svIsSavedView = Boolean(isSavedView);
    if (window.svSyncBottomNav) window.svSyncBottomNav();

    if (params.has('type')) {
        const type = params.get('type');
        if (type !== 'new_since') {
            activeType = type;
            if (type === 'meal') document.getElementById('mealsBtn').classList.add('active-filter');
            if (type === 'sweet') document.getElementById('sweetsBtn').classList.add('active-filter');
            if (type === 'snack') {
                const snacksBtn = document.getElementById('snacksBtn');
                if (snacksBtn) snacksBtn.classList.add('active-filter');
            }
            if (type === 'trending') {
                const trendingBtn = document.getElementById('trendingBtn');
                if (trendingBtn) trendingBtn.classList.add('active-filter');
            }
            if (SEASONAL_THEMES[type]) {
                const seBtn = document.getElementById('seasonalEventBtn');
                if (seBtn) {
                    seBtn.textContent = SEASONAL_THEMES[type].btnLabel;
                    seBtn.style.display = 'inline-flex';
                    seBtn.classList.add('active-filter');
                }
            }
        }
    }
    activeSort = params.get('sort') === 'newest' ? 'newest' : 'relevant';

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
            const chip = findButtonByDataAttr('.mood-btn', 'mood', m);
            if (chip) chip.classList.add('active-filter');
        });
    }

    if (params.has('diet')) {
        params.get('diet').split(',').filter(Boolean).forEach(d => {
            activeDiets.add(d);
            const chip = findButtonByDataAttr('.diet-btn', 'diet', d);
            if (chip) chip.classList.add('active-filter');
        });
    }

    if (params.has('cuisine')) {
        params.get('cuisine').split(',').filter(Boolean).forEach(c => {
            activeCuisines.add(c);
            const chip = findButtonByDataAttr('.cuisine-btn', 'cuisine', c);
            if (chip) chip.classList.add('active-filter');
        });
        if (activeCuisines.size > 0) toggleSubMenu(null, 'cuisine');
    }
    updateCuisinesButtonState();
    updateParentButtonStates();
    syncFridgeUI();
    syncSeasonalUI();
    renderSavedCollectionsBar();
    renderMealPlanPanel();
    syncFilterAriaStates();
    applyFilters(false);
}

function updateURL() {
    const params = new URLSearchParams();
    const searchVal = document.getElementById('searchInput').value;

    if (activeSimilarVideoId) {
        params.set('similar', activeSimilarVideoId);
    } else if (collectionLinks && collectionLinks.length > 0) {
        const tok = encodeCollectionLinks(collectionLinks);
        if (tok) params.set('collection', tok);
        if (collectionTitle) params.set('name', collectionTitle);
    }
    if (searchVal) {
        if (isStrictSearch) params.set('creator', searchVal);
        else {
            params.set('q', searchVal);
            if (activeSort === 'newest') params.set('sort', 'newest');
        }
    }
    if (activeFridgeItems.length > 0) params.set('fridge', activeFridgeItems.join(','));
    if (activeSeasonMonth) {
        params.set('season', String(activeSeasonMonth));
        if (activeSeasonProduce) params.set('produce', activeSeasonProduce);
    }
    if (isSavedView) params.set('view', 'saved');
    else if (isRecentView) params.set('view', 'recent');
    else if (isMealPlanView) params.set('view', 'plan');
    if (activeType) params.set('type', activeType);
    if (activeTags.size > 0) params.set('tag', Array.from(activeTags).join(','));
    if (activeCuisines.size > 0) params.set('cuisine', Array.from(activeCuisines).join(','));
    if (activeMoods.size > 0) params.set('mood', Array.from(activeMoods).join(','));
    if (activeDiets.size > 0) params.set('diet', Array.from(activeDiets).join(','));
    if (explicitThemeParam) params.set('theme', explicitThemeParam);

    let cleanPath = window.location.pathname;
    if (cleanPath === '/' || cleanPath === '/index.html') cleanPath = '';
    const newURL = params.toString() ? `?${params.toString()}` : cleanPath;

    history.replaceState({}, '', newURL || '/');
    const canonical = document.getElementById('canonicalLink');
    if (canonical) {
        canonical.href = newURL.startsWith('?') ? `https://searchveg.com/${newURL}` : `https://searchveg.com/`;
    }
}

function findButtonByDataAttr(selector, dataKey, value) {
    return Array.from(document.querySelectorAll(selector)).find(el => el.dataset[dataKey] === value) || null;
}

function blurActiveElement() {
    if (document.activeElement && typeof document.activeElement.blur === 'function') {
        document.activeElement.blur();
    }
}

function updateNoIndexState(shouldNoIndex) {
    let meta = document.querySelector('meta[name="robots"]');
    if (shouldNoIndex) {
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

    if (activeSimilarVideoId) {
        title = `${collectionTitle || 'Similar Vegan Recipes'} | SearchVeg`;
        desc = "Explore 100% vegan recipes similar to this Watch Short across top plant-based creators.";
        breadcrumbName = collectionTitle || "Similar Recipes";
    } else if (collectionLinks && collectionLinks.length > 0) {
        title = `${collectionTitle || 'Shared Vegan Recipe Collection'} | SearchVeg`;
        desc = "Browse this shared collection of plant-based recipes on SearchVeg.";
        breadcrumbName = collectionTitle || "Collection";
    } else if (isSavedView) {
        title = activeSavedFolder !== 'ALL' ? `${activeSavedFolder} - Saved | SearchVeg` : "My Saved Recipes | SearchVeg";
        desc = "Your personalized collection of saved vegan recipes.";
        breadcrumbName = "Saved";
    } else if (isRecentView) {
        title = "Recently Viewed Vegan Recipes | SearchVeg";
        desc = "Quickly revisit vegan recipes you opened recently on SearchVeg.";
        breadcrumbName = "Recent";
    } else if (activeFridgeItems.length > 0) {
        const listStr = activeFridgeItems.join(', ');
        title = `Recipes with ${listStr} | SearchVeg`;
        desc = `Best vegan recipes matching ingredients in your fridge: ${listStr}.`;
        breadcrumbName = `Fridge: ${listStr}`;
    } else if (activeSeasonMonth) {
        const sInfo = getSeasonInfo(activeSeasonMonth);
        if (activeSeasonProduce) {
            const pLabel = formatProduceLabel(activeSeasonProduce);
            title = `In Season ${sInfo.month}: Vegan ${pLabel} Recipes | SearchVeg`;
            desc = `Peak ${sInfo.month} plant-based ${pLabel.toLowerCase()} recipes across 100+ vegan creators.`;
            breadcrumbName = `${sInfo.month}: ${pLabel}`;
        } else {
            title = `What's In Season: ${sInfo.month} Vegan Recipes | SearchVeg`;
            desc = `${sInfo.tagline}. Fresh peak-season ${sInfo.month} plant-based dishes.`;
            breadcrumbName = `In Season: ${sInfo.month}`;
        }
    } else if (isMealPlanView) {
        title = "Weekly Vegan Meal Plan | SearchVeg";
        desc = "Plan and share your Monday–Sunday plant-based dinners on SearchVeg.";
        breadcrumbName = "Meal Plan";
    } else if (searchVal) {
        const safeSearch = searchVal.replace(/</g, "&lt;").replace(/>/g, "&gt;");
        title = `${safeSearch} - Search | SearchVeg`;
        desc = `Best vegan recipes matching "${safeSearch}".`;
        breadcrumbName = `Search: ${safeSearch}`;
    } else if (activeType === 'meal') {
        title = "Vegan Dinner & Meal Ideas | SearchVeg";
        desc = "Discover savory vegan meals, dinners, and lunch ideas from top plant-based blogs.";
        breadcrumbName = "Meals";
    } else if (activeType === 'sweet') {
        title = "Vegan Sweets & Desserts | SearchVeg";
        desc = "Indulge in the best vegan desserts, cookies, cakes, and sweets.";
        breadcrumbName = "Sweets";
    } else if (activeType === 'snack') {
        title = "Vegan Snacks, Sides & Drinks | SearchVeg";
        desc = "Discover vegan dips, sauces, sides, breads, snacks, and plant-based drinks.";
        breadcrumbName = "Snacks & Sides";
    } else if (activeType === 'trending') {
        title = "Trending Vegan Recipes | SearchVeg";
        desc = "The most popular, highly clicked, and saved vegan recipes right now.";
        breadcrumbName = "Trending";
    } else if (activeType && SEASONAL_THEMES[activeType]) {
        title = SEASONAL_THEMES[activeType].seoTitle;
        desc = SEASONAL_THEMES[activeType].seoDesc;
        breadcrumbName = SEASONAL_THEMES[activeType].breadcrumb;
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
    const shouldNoIndex =
        currentRecipes.length === 0 ||
        Boolean(searchVal && !isStrictSearch) ||
        activeFridgeItems.length > 0 ||
        isSavedView ||
        isRecentView ||
        isMealPlanView ||
        Boolean(activeSimilarVideoId) ||
        Boolean(collectionLinks && collectionLinks.length > 0);
    updateNoIndexState(shouldNoIndex);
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
    const fridgeInput = document.getElementById('fridgeInput');
    if (fridgeInput) fridgeInput.value = '';

    activeType = null;
    activeTags.clear();
    activeCuisines.clear();
    activeMoods.clear();
    activeDiets.clear();
    activeFridgeItems = [];
    isFridgePanelOpen = false;
    activeSeasonMonth = null;
    activeSeasonProduce = null;
    isSeasonalPanelOpen = false;
    isSavedView = false;
    isRecentView = false;
    isMealPlanView = false;
    activeSavedFolder = 'ALL';
    collectionLinks = null;
    collectionTitle = '';
    activeSimilarVideoId = null;
    similarSourceRecipes = null;
    similarLoading = false;
    activeSort = 'relevant';

    document.querySelectorAll('.btn').forEach(b => b.classList.remove('active-filter'));
    const banner = document.getElementById('collectionBanner');
    if (banner) banner.style.display = 'none';
    const shareSavedBtn = document.getElementById('shareSavedBtn');
    if (shareSavedBtn) shareSavedBtn.style.display = 'none';

    const wrapper = document.getElementById('subControlsWrapper');
    if (wrapper) wrapper.classList.remove('open');
    document.querySelectorAll('.dropdown-arrow').forEach(arrow => arrow.classList.remove('open'));
    activeSubMenu = null;

    syncFridgeUI();
    syncSeasonalUI();
    renderSavedCollectionsBar();
    renderMealPlanPanel();
    syncFilterAriaStates();
    applyFilters(true);
}

function computeRelaxationSuggestions() {
    const suggestions = [];
    const rawSearch = (document.getElementById('searchInput')?.value || '').trim();
    const candidates = [];

    if (activeType) candidates.push({ kind: 'type', value: activeType, label: activeType, override: { activeType: null } });
    activeTags.forEach(t => {
        const next = new Set(activeTags); next.delete(t);
        candidates.push({ kind: 'tag', value: t, label: t === 'Protein' ? 'High Protein' : t, override: { activeTags: next } });
    });
    activeCuisines.forEach(c => {
        const next = new Set(activeCuisines); next.delete(c);
        candidates.push({ kind: 'cuisine', value: c, label: c, override: { activeCuisines: next } });
    });
    activeMoods.forEach(md => {
        const next = new Set(activeMoods); next.delete(md);
        candidates.push({ kind: 'mood', value: md, label: md, override: { activeMoods: next } });
    });
    activeDiets.forEach(d => {
        const next = new Set(activeDiets); next.delete(d);
        candidates.push({ kind: 'diet', value: d, label: d, override: { activeDiets: next } });
    });
    if (activeFridgeItems.length > 0) {
        candidates.push({ kind: 'fridge', value: 'fridge', label: 'Fridge filter', override: { activeFridgeItems: [] } });
    }
    if (activeSeasonMonth) {
        candidates.push({ kind: 'season', value: String(activeSeasonMonth), label: 'In Season filter', override: { activeSeasonMonth: null, activeSeasonProduce: null } });
    }
    if (rawSearch) {
        candidates.push({ kind: 'search', value: rawSearch, label: `"${rawSearch}"`, override: { rawInput: '' } });
    }

    for (let i = 0; i < candidates.length; i++) {
        const cand = candidates[i];
        const count = computeFilteredRecipes(cand.override).filtered.length;
        if (count > 0) {
            suggestions.push({ ...cand, count });
        }
    }
    suggestions.sort((a, b) => b.count - a.count);
    return suggestions.slice(0, 4);
}

function renderNextBatch() {
    const gallery = document.getElementById('gallery');
    const loader = document.getElementById('loader');
    gallery.setAttribute('aria-busy', 'false');

    if (currentContext.length === 0) {
        if ((isFullDataLoading || isServerSearchLoading || similarLoading) && !isSavedView && !isRecentView) {
            gallery.innerHTML = '';
            loader.style.display = 'block';
            return;
        }
        const relaxations = computeRelaxationSuggestions();
        const relaxBtnsHtml = relaxations.map(s =>
            `<button type="button" class="btn recovery-btn" data-kind="${escapeHtmlText(s.kind)}" data-value="${escapeHtmlText(s.value)}" style="border-color:#769F37;color:#769F37;">Remove ${escapeHtmlText(s.label)} (${s.count.toLocaleString()})</button>`
        ).join('');

        gallery.innerHTML = `
            <div class="zero-results-box">
                <h3 style="margin:0 0 8px 0;">No exact recipes matched all filters</h3>
                <p style="margin:0 0 12px 0; opacity: 0.8;">Try relaxing one filter below or explore trending picks right now.</p>
                <div class="recovery-actions">
                    ${relaxBtnsHtml}
                    <button type="button" class="btn" id="zeroClearBtn" style="border-color: #769F37; color: #769F37;">✕ Clear All Filters</button>
                </div>
            </div>
        `;

        gallery.querySelectorAll('.recovery-btn').forEach(btn => {
            btn.addEventListener('click', () => removeFilterChip(btn.dataset.kind, btn.dataset.value));
        });
        const zClear = gallery.querySelector('#zeroClearBtn');
        if (zClear) zClear.addEventListener('click', clearAllFilters);

        const fallbackPool = allRecipes
            .filter(r => r.is_trending)
            .sort((a, b) => (b.trending_score || 0) - (a.trending_score || 0))
            .slice(0, 4);
        const picks = fallbackPool.length >= 4 ? fallbackPool : allRecipes.slice(0, 4);
        if (picks.length > 0 && !isSavedView) {
            const heading = document.createElement('h3');
            heading.className = 'fallback-picks-heading';
            heading.textContent = '🔥 Trending right now on SearchVeg';
            gallery.appendChild(heading);
            picks.forEach(r => gallery.appendChild(createCard(r, false)));
        }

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
    const isVideoCard = Boolean(recipe._isWatchVideo);
    const saveKey = (isVideoCard && recipe._saveKey) ? recipe._saveKey : recipe.link;

    const card = document.createElement('article');
    card.className = isVideoCard ? 'card card--video' : 'card';

    const isSaved = savedRecipesMap.has(saveKey);
    if (isSavedView && !isSaved) card.className += ' dimmed';

    const link = document.createElement('a');
    link.className = 'card-link';
    link.href = recipe.link;
    if (!isVideoCard) {
        link.target = "_blank";
        link.rel = "noopener noreferrer";
    }

    let cardHoldFeedbackTimer = null;
    let cardPressTimer = null;
    let wasSecretTriggered = false;
    let startX = 0;
    let startY = 0;

    if (!isVideoCard) {
        const startCardPress = (e) => {
            if (e.button === 2) return;
            if (e.target && e.target.closest('button, select, input, .action-btn, .card-footer, .card-saved-controls')) return;
            wasSecretTriggered = false;
            if (e.type === 'mousedown') {
                startX = e.clientX;
                startY = e.clientY;
            } else if (e.type === 'touchstart') {
                if (e.touches && e.touches.length > 1) return;
                startX = e.touches[0].clientX;
                startY = e.touches[0].clientY;
            }
            card.style.webkitTouchCallout = "none";

            // Only engage visual hold feedback after 350ms so normal taps feel instant
            cardHoldFeedbackTimer = setTimeout(() => {
                card.style.transform = "scale(0.97)";
                card.style.transition = "transform 4.6s ease-in";
            }, 350);

            cardPressTimer = setTimeout(() => {
                wasSecretTriggered = true;
                if ("vibrate" in navigator) navigator.vibrate([100, 50, 100]);
                svOpenExternal("https://www.justtherecipe.com/?url=" + encodeURIComponent(recipe.link));
                cancelCardPress();
            }, 5000);
        };

        const cancelCardPress = () => {
            if (cardHoldFeedbackTimer) {
                clearTimeout(cardHoldFeedbackTimer);
                cardHoldFeedbackTimer = null;
            }
            if (cardPressTimer) {
                clearTimeout(cardPressTimer);
                cardPressTimer = null;
            }
            card.style.transform = "";
            card.style.transition = "";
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
    }

    link.onclick = (e) => {
        if (wasSecretTriggered) {
            e.preventDefault();
            wasSecretTriggered = false;
        } else if (isVideoCard) {
            trackInteraction(recipe._trackLink || recipe.link, 'click');
        } else {
            const searchInput = document.getElementById('searchInput');
            const isSearching = searchInput && searchInput.value.trim().length > 0;
            trackInteraction(recipe.link, isSearching ? 'click_search' : 'click');
            recordRecipeView(recipe);
        }
    };

    const mediaWrap = document.createElement('div');
    mediaWrap.className = 'card-media';

    const img = document.createElement('img');
    const rawImg = recipe.image || 'logo.png';
    const optimizedImg = brokenImageSet.has(rawImg)
        ? (recipe._fallbackImage || 'logo.png')
        : (isVideoCard ? rawImg : optimizeCardImageUrl(rawImg, 600));
    img.src = optimizedImg;
    if (brokenImageSet.has(rawImg) && !recipe._fallbackImage) {
        img.classList.add('is-fallback');
    }
    img.width = 400;
    img.height = 250;
    img.sizes = "(max-width: 600px) 92vw, 380px";
    img.alt = isVideoCard
        ? `${recipe.title} - Vegan Recipe Short by ${recipe.blog_name}`
        : `${recipe.title} - Vegan Recipe by ${recipe.blog_name}`;
    img.decoding = "async";
    if (isLcp) {
        img.loading = "eager";
        img.setAttribute("fetchpriority", "high");
    } else {
        img.loading = "lazy";
    }
    img.referrerPolicy = "no-referrer";
    img.onerror = function() {
        if (recipe._fallbackImage && !this.dataset.triedFallback && this.src !== recipe._fallbackImage) {
            this.dataset.triedFallback = '1';
            this.src = recipe._fallbackImage;
            return;
        }
        if (this.src !== rawImg && !this.dataset.triedRaw && rawImg !== 'logo.png') {
            this.dataset.triedRaw = '1';
            this.src = rawImg;
            return;
        }
        brokenImageSet.add(rawImg);
        this.onerror = null;
        this.src = 'logo.png';
        this.classList.add('is-fallback');
    };
    mediaWrap.appendChild(img);

    if (isVideoCard) {
        const videoBadge = document.createElement('span');
        videoBadge.className = 'card-video-badge';
        videoBadge.setAttribute('aria-hidden', 'true');
        videoBadge.innerHTML = `<svg viewBox="0 0 24 24" width="11" height="11" fill="currentColor" aria-hidden="true"><polygon points="6,4 20,12 6,20"/></svg><span>Short</span>`;
        mediaWrap.appendChild(videoBadge);
    }

    const info = document.createElement('div');
    info.className = 'info';

    const recipeDate = new Date(recipe.date);
    const hoursOld = (new Date() - recipeDate) / (1000 * 3600);

    // Calm, scannable typographic metadata (max 1 highlight + quiet inline tags)
    const metaParts = [];
    if (activeFridgeItems.length > 0 && recipe._fridgeMatches > 0) {
        metaParts.push(`<span class="meta-highlight meta-fridge">✓ ${recipe._fridgeMatches}/${activeFridgeItems.length} match</span>`);
    } else if (recipe.is_trending) {
        metaParts.push('<span class="meta-highlight meta-trending">Trending</span>');
    } else if (hoursOld < 24) {
        metaParts.push('<span class="meta-highlight meta-fresh">New</span>');
    }

    if (isVideoCard) {
        metaParts.push('<span class="meta-tag meta-video-tag">Video Short</span>');
    }

    if (Array.isArray(recipe.special_tags) && recipe.special_tags.length > 0) {
        const tagLabelMap = { WFPB: 'WFPB', Easy: 'Easy', Budget: 'Budget', GF: 'GF' };
        const cleanTags = recipe.special_tags
            .filter(tag => tagLabelMap[tag])
            .slice(0, isVideoCard ? 2 : 3)
            .map(tag => `<span class="meta-tag">${tagLabelMap[tag]}</span>`);
        metaParts.push(...cleanTags);
    }

    const metaHTML = metaParts.length > 0
        ? `<div class="meta-row">${metaParts.join('<span class="meta-sep" aria-hidden="true">·</span>')}</div>`
        : '';

    const displayBlogger = BLOG_DISPLAY_MAP[recipe.blog_name] || recipe.blog_name;
    const safeTitle = recipe.title
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#039;");

    info.innerHTML = `${metaHTML}<h2 class="title" title="${safeTitle}">${safeTitle}</h2>`;

    // Clean footer outside <a> so Creator filter, Similar, and Share are proper interactive controls
    const footer = document.createElement('div');
    footer.className = 'card-footer';

    const bloggerBtn = document.createElement('button');
    bloggerBtn.type = 'button';
    bloggerBtn.className = 'blogger';
    bloggerBtn.title = `See all recipes by ${displayBlogger}`;
    bloggerBtn.textContent = displayBlogger;
    bloggerBtn.onclick = (e) => {
        if (isVideoCard && recipe._creatorSlug) {
            e.preventDefault();
            e.stopPropagation();
            window.location.href = `/creators/${encodeURIComponent(recipe._creatorSlug)}/`;
            return;
        }
        filterByBlogger(e, recipe.blog_name);
    };

    const footerActions = document.createElement('div');
    footerActions.className = 'card-footer-actions';

    const similarBtn = document.createElement('button');
    similarBtn.type = 'button';
    similarBtn.className = 'card-footer-btn similar-btn';
    similarBtn.setAttribute('aria-label', 'Find Similar Recipes');
    similarBtn.title = 'Find similar recipes across creators';
    similarBtn.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9L12 3z"/><path d="M19 15l.9 2.1L22 18l-2.1.9L19 21l-.9-2.1L16 18l2.1-.9L19 15z"/></svg>`;
    similarBtn.onclick = (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (isVideoCard && recipe._videoId) {
            window.location.href = `/?similar=${encodeURIComponent(recipe._videoId)}`;
            return;
        }
        openSimilarSheet(recipe);
    };

    const shareBtn = document.createElement('button');
    shareBtn.type = 'button';
    shareBtn.className = 'card-footer-btn share-btn';
    shareBtn.setAttribute('aria-label', isVideoCard ? 'Share Video Short' : 'Share Recipe');
    shareBtn.title = isVideoCard ? 'Share video short' : 'Share recipe';
    shareBtn.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M18 16.08c-.76 0-1.44.3-1.96.77L8.91 12.7c.05-.23.09-.46.09-.7s-.04-.47-.09-.7l7.05-4.11c.54.5 1.25.81 2.04.81 1.66 0 3-1.34 3-3s-1.34-3-3-3-3 1.34-3 3c0 .24.04.47.09.7L8.04 9.81C7.5 9.31 6.79 9 6 9c-1.66 0-3 1.34-3 3s1.34 3 3 3c.79 0 1.5-.31 2.04-.81l7.12 4.16c-.05.21-.08.43-.08.65 0 1.61 1.31 2.92 2.92 2.92 1.61 0 2.92-1.31 2.92-2.92s-1.31-2.92-2.92-2.92z"/></svg>`;
    shareBtn.onclick = (e) => {
        if (isVideoCard) {
            const shareUrl = svBuildPublicUrl(`/watch/${encodeURIComponent(recipe._videoSlug || recipe._videoId)}/`);
            shareRecipe(e, recipe.title, shareUrl, recipe._trackLink || shareUrl, 'watch_share');
            return;
        }
        shareRecipe(e, recipe.title, recipe.link);
    };

    if (!isVideoCard) {
        const recipeNorm = normalizeRecipeUrlForVideo(recipe.link);
        if (recipeNorm) card.dataset.recipeNorm = recipeNorm;

        const matchedVideo = recipeNorm ? (recipeVideoMap.get(recipeNorm) || null) : null;
        if (matchedVideo) {
            footerActions.appendChild(createWatchCardButton(matchedVideo));
        }
    }
    footerActions.appendChild(similarBtn);
    footerActions.appendChild(shareBtn);
    footer.appendChild(bloggerBtn);
    footer.appendChild(footerActions);

    // Single unobtrusive Save (Heart) button on the photo
    const heartBtn = document.createElement('button');
    heartBtn.type = 'button';
    heartBtn.className = `action-btn heart-btn ${isSaved ? 'active' : ''}`;
    heartBtn.setAttribute('aria-label', isSaved ? "Unsave Recipe" : "Save Recipe");
    heartBtn.title = isSaved ? "Saved — click to remove" : "Save recipe";
    heartBtn.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z"/></svg>`;
    heartBtn.onclick = (e) => {
        if (isVideoCard) {
            const fallbackSaved = {
                title: recipe.title,
                blog_name: recipe.blog_name,
                link: saveKey,
                image: recipe._fallbackImage || recipe.image,
                date: recipe.date,
                special_tags: recipe.special_tags || []
            };
            toggleSave(e, saveKey, fallbackSaved, true);
            return;
        }
        toggleSave(e, recipe.link);
    };

    link.appendChild(mediaWrap);
    link.appendChild(info);
    card.appendChild(heartBtn);
    card.appendChild(link);
    card.appendChild(footer);

    if (isSavedView || isMealPlanView) {
        const controlsRow = document.createElement('div');
        controlsRow.className = 'card-saved-controls';
        controlsRow.onclick = (e) => { e.preventDefault(); e.stopPropagation(); };

        if (isSavedView) {
            const folderSelect = document.createElement('select');
            folderSelect.className = 'card-folder-select';
            folderSelect.setAttribute('aria-label', 'Assign recipe to saved folder');
            const currentFolder = savedCollections.map[recipe.link] || '';
            folderSelect.innerHTML = `<option value="">📁 Folder...</option>` +
                savedCollections.folders.map(f =>
                    `<option value="${escapeHtmlText(f)}" ${currentFolder === f ? 'selected' : ''}>${escapeHtmlText(f)}</option>`
                ).join('');
            folderSelect.onchange = (e) => {
                e.stopPropagation();
                assignRecipeFolder(recipe.link, folderSelect.value);
            };
            controlsRow.appendChild(folderSelect);
        }

        const planSelect = document.createElement('select');
        planSelect.className = 'card-plan-select';
        planSelect.setAttribute('aria-label', 'Add recipe to weekly meal plan');
        planSelect.innerHTML = `<option value="">📅 + Plan...</option>` +
            PLAN_DAYS.map(d => `<option value="${d}">${d}</option>`).join('');
        planSelect.onchange = (e) => {
            e.stopPropagation();
            if (planSelect.value) {
                addRecipeToPlan(planSelect.value, recipe);
                planSelect.value = '';
            }
        };
        controlsRow.appendChild(planSelect);
        card.appendChild(controlsRow);
    }

    return card;
}

// --- RESPONSIVE IMAGE SIZING HINTS (NATIVE HOST RESIZE ONLY, SAFE FALLBACK) ---
function optimizeCardImageUrl(url, width = 600) {
    if (!url || typeof url !== 'string' || !url.startsWith('http')) return url || 'logo.png';
    try {
        const parsed = new URL(url);
        const host = parsed.hostname.toLowerCase();

        // WordPress Jetpack Photon CDN (i0..i3.wp.com)
        if (/^i[0-3]\.wp\.com$/.test(host)) {
            parsed.searchParams.delete('resize');
            parsed.searchParams.set('w', String(width));
            parsed.searchParams.set('ssl', '1');
            return parsed.toString();
        }
        // Blogger / Google User Content
        if (host.endsWith('bp.blogspot.com') || host.endsWith('googleusercontent.com')) {
            if (/\/s\d+(-[a-z0-9-]+)?\//i.test(parsed.pathname)) {
                parsed.pathname = parsed.pathname.replace(/\/s\d+(-[a-z0-9-]+)?\//i, `/s${width}/`);
                return parsed.toString();
            }
            if (/=s\d+$/i.test(url)) {
                return url.replace(/=s\d+$/i, `=w${width}`);
            }
        }
        // Squarespace CDN
        if (host.endsWith('squarespace-cdn.com')) {
            parsed.searchParams.set('format', width <= 500 ? '500w' : '750w');
            return parsed.toString();
        }
        // Cloudinary
        if (host.includes('cloudinary.com') && parsed.pathname.includes('/upload/') && !parsed.pathname.includes('/w_')) {
            parsed.pathname = parsed.pathname.replace('/upload/', `/upload/w_${width},f_auto,q_auto/`);
            return parsed.toString();
        }
        // Imgix
        if (host.endsWith('imgix.net')) {
            parsed.searchParams.set('w', String(width));
            parsed.searchParams.set('auto', 'format,compress');
            return parsed.toString();
        }
        // Reddit preview
        if (host === 'preview.redd.it') {
            parsed.searchParams.set('width', String(Math.max(width, 640)));
            return parsed.toString();
        }
        // Existing WP resize/width query params
        if (parsed.searchParams.has('w')) {
            const cur = parseInt(parsed.searchParams.get('w'), 10);
            if (!Number.isNaN(cur) && cur > width) {
                parsed.searchParams.set('w', String(width));
                return parsed.toString();
            }
        }
    } catch {}
    return url;
}

// --- SIMILAR RECIPES QUICK-SHEET (CROSS-CREATOR DISCOVERY) ---
const SIMILAR_STOPWORDS = new Set([
    'vegan', 'plant', 'based', 'recipe', 'recipes', 'easy', 'best', 'the', 'and', 'with',
    'for', 'from', 'homemade', 'classic', 'simple', 'quick', 'healthy', 'delicious', 'creamy',
    'crispy', 'baked', 'roasted', 'instant', 'pot', 'minute', 'minutes', 'ingredient', 'ingredients',
    'gluten', 'free', 'dairy', 'oil', 'one', 'bowl', 'style', 'how', 'make', 'super', 'ultimate'
]);

const CUISINE_NAMES_BY_BIT = Object.fromEntries(
    Object.entries(CUISINE_BITS).map(([name, bit]) => [bit, name])
);

function extractSignificantWords(title) {
    return String(title || '')
        .toLowerCase()
        .replace(/[^a-z0-9\s]/g, ' ')
        .split(/\s+/)
        .filter(w => w.length >= 3 && !SIMILAR_STOPWORDS.has(w))
        .map(stemIngredient);
}

function findSimilarRecipes(target, limit = 8) {
    if (!target || !allRecipes || allRecipes.length === 0) return [];
    const tMasks = (target.m !== undefined) ? { m: target.m, cz: target.cz || 0 } : computeLegacyMasks(target);
    const tIngs = new Set(Array.isArray(target.ing) ? target.ing.map(x => String(x).toLowerCase()) : []);
    const tWords = new Set(extractSignificantWords(target.title));
    const tPrimaryCourse = tMasks.m & (MASK_MEAL | MASK_SWEET | MASK_SNACK);
    const tDisplayBlog = BLOG_DISPLAY_MAP[target.blog_name] || target.blog_name;

    const scored = [];
    for (let i = 0; i < allRecipes.length; i++) {
        const cand = allRecipes[i];
        if (!cand || cand.link === target.link) continue;
        const cMasks = (cand.m !== undefined) ? { m: cand.m, cz: cand.cz || 0 } : computeLegacyMasks(cand);
        const cPrimaryCourse = cMasks.m & (MASK_MEAL | MASK_SWEET | MASK_SNACK);

        let score = 0;
        const reasons = [];

        // Course match (strong guardrail so dinners recommend dinners, desserts recommend desserts)
        if (tPrimaryCourse && (cPrimaryCourse & tPrimaryCourse)) {
            score += 18;
        } else if (tPrimaryCourse && cPrimaryCourse) {
            score -= 20;
        }

        // Shared ingredients
        if (tIngs.size > 0 && Array.isArray(cand.ing) && cand.ing.length > 0) {
            let sharedIngs = 0;
            for (let k = 0; k < cand.ing.length; k++) {
                const ing = String(cand.ing[k]).toLowerCase();
                if (tIngs.has(ing)) {
                    sharedIngs++;
                    if (reasons.length < 2) reasons.push(ing);
                }
            }
            score += Math.min(sharedIngs, 4) * 18;
        }

        // Shared cuisines
        const sharedCz = tMasks.cz & cMasks.cz;
        if (sharedCz) {
            for (const [bitStr, cname] of Object.entries(CUISINE_NAMES_BY_BIT)) {
                if (sharedCz & Number(bitStr)) {
                    score += 14;
                    if (reasons.length < 3) reasons.push(cname);
                }
            }
        }

        // Shared title keywords
        if (tWords.size > 0) {
            const cWords = extractSignificantWords(cand.title);
            const seenW = new Set();
            let wordHits = 0;
            for (let k = 0; k < cWords.length; k++) {
                const w = cWords[k];
                if (tWords.has(w) && !seenW.has(w)) {
                    seenW.add(w);
                    wordHits++;
                    if (reasons.length < 3 && !reasons.includes(w)) reasons.push(w);
                }
            }
            score += Math.min(wordHits, 3) * 11;
        }

        if (score < 24) continue;

        // Shared dietary/mood signals
        if ((tMasks.m & MASK_PROTEIN) && (cMasks.m & MASK_PROTEIN)) score += 4;
        if ((tMasks.m & MASK_COZY) && (cMasks.m & MASK_COZY)) score += 4;
        if ((tMasks.m & MASK_COMFORT) && (cMasks.m & MASK_COMFORT)) score += 4;
        if ((tMasks.m & MASK_FRESH) && (cMasks.m & MASK_FRESH)) score += 4;

        // Prefer cross-creator discovery
        const cDisplayBlog = BLOG_DISPLAY_MAP[cand.blog_name] || cand.blog_name;
        if (cDisplayBlog !== tDisplayBlog) score += 12;
        if (cand.is_trending) score += 3;

        scored.push({
            recipe: cand,
            score,
            displayBlog: cDisplayBlog,
            reason: reasons.slice(0, 3).join(' · ') || 'Similar style'
        });
    }

    scored.sort((a, b) => b.score - a.score);

    // Diversity cap: max 2 per creator
    const out = [];
    const perCreator = new Map();
    for (let i = 0; i < scored.length && out.length < limit; i++) {
        const item = scored[i];
        const count = perCreator.get(item.displayBlog) || 0;
        if (count >= 2) continue;
        perCreator.set(item.displayBlog, count + 1);
        out.push(item);
    }
    return out;
}

function closeSimilarSheet() {
    const overlay = document.getElementById('similarSheetOverlay');
    if (overlay) overlay.classList.remove('open');
    document.body.style.overflow = '';
}

function openSimilarSheet(recipe) {
    const overlay = document.getElementById('similarSheetOverlay');
    const sheet = document.getElementById('similarSheet');
    if (!overlay || !sheet || !recipe) return;

    ensureFullDataLoaded();
    const displayBlogger = BLOG_DISPLAY_MAP[recipe.blog_name] || recipe.blog_name;
    let matches = findSimilarRecipes(recipe, 8);
    const seedQuery = (Array.isArray(recipe.ing) && recipe.ing.length > 0)
        ? recipe.ing.slice(0, 2).join(' ')
        : extractSignificantWords(recipe.title).slice(0, 2).join(' ');

    const renderCards = (items) => items.map(({ recipe: r, displayBlog, reason }) => {
        const rawImg = r.image || 'logo.png';
        const optImg = brokenImageSet.has(rawImg) ? 'logo.png' : optimizeCardImageUrl(rawImg, 240);
        return `
            <a class="similar-card" href="${escapeHtmlText(r.link)}" target="_blank" rel="noopener noreferrer" data-sim-link="${escapeHtmlText(r.link)}">
                <img src="${escapeHtmlText(optImg)}" alt="${escapeHtmlText(r.title)}" loading="lazy" referrerpolicy="no-referrer" onerror="this.onerror=null;this.src='logo.png';">
                <div class="similar-card-info">
                    <h3 class="similar-card-title">${escapeHtmlText(r.title)}</h3>
                    <div class="similar-card-meta">by ${escapeHtmlText(displayBlog)}</div>
                    <span class="similar-reason">✨ ${escapeHtmlText(reason)}</span>
                </div>
            </a>
        `;
    }).join('');

    const bindSimilarClicks = (items) => {
        sheet.querySelectorAll('.similar-card').forEach(el => {
            el.addEventListener('click', () => {
                const matched = items.find(m => m.recipe.link === el.dataset.simLink);
                if (matched) {
                    trackInteraction(matched.recipe.link, 'click_similar');
                    recordRecipeView(matched.recipe);
                }
            });
        });
    };

    const cardsHtml = matches.length > 0
        ? renderCards(matches)
        : `<p class="fridge-subtitle" style="grid-column:1/-1;">Finding cross-creator matches…</p>`;

    sheet.innerHTML = `
        <div class="similar-sheet-header">
            <div>
                <h2 class="similar-sheet-title" id="similarSheetTitle">✨ Similar to ${escapeHtmlText(recipe.title)}</h2>
                <p class="similar-sheet-sub">Cross-creator matches beyond ${escapeHtmlText(displayBlogger)}</p>
            </div>
            <button type="button" class="similar-sheet-close" id="closeSimilarSheetBtn" aria-label="Close similar recipes">✕</button>
        </div>
        <div class="similar-sheet-body">${cardsHtml}</div>
        <div class="similar-sheet-footer">
            <span class="fridge-subtitle">Matched by shared ingredients, cuisine &amp; dish type</span>
            ${seedQuery ? `<button type="button" class="clear-chips-btn" id="searchMoreSimilarBtn">🔍 Search "${escapeHtmlText(seedQuery)}"</button>` : ''}
        </div>
    `;

    overlay.classList.add('open');
    document.body.style.overflow = 'hidden';

    sheet.querySelector('#closeSimilarSheetBtn')?.addEventListener('click', closeSimilarSheet);
    sheet.querySelector('#searchMoreSimilarBtn')?.addEventListener('click', () => {
        closeSimilarSheet();
        const input = document.getElementById('searchInput');
        if (input && seedQuery) {
            input.value = seedQuery;
            isStrictSearch = false;
            toggleSearchButtons(true);
            applyFilters(true);
            window.scrollTo({ top: 0, behavior: 'smooth' });
        }
    });
    bindSimilarClicks(matches);

    const similarApiUrl = svBuildApiUrl(`/api/similar?link=${encodeURIComponent(recipe.link)}&limit=8`);
    if (!isFullDataLoaded && matches.length < 4 && recipe.link && similarApiUrl) {
        svFetch(similarApiUrl, undefined, 8000)
            .then(r => (r.ok ? r.json() : null))
            .then(payload => {
                if (!payload || !Array.isArray(payload.recipes) || payload.recipes.length === 0) return;
                if (!overlay.classList.contains('open')) return;
                const body = sheet.querySelector('.similar-sheet-body');
                if (!body) return;
                const apiMatches = payload.recipes.map(r => ({
                    recipe: r,
                    displayBlog: BLOG_DISPLAY_MAP[r.blog_name] || r.blog_name,
                    reason: r.similar_reason || 'Similar style'
                }));
                body.innerHTML = renderCards(apiMatches);
                bindSimilarClicks(apiMatches);
            })
            .catch(() => {});
    }
}

const similarOverlayEl = document.getElementById('similarSheetOverlay');
if (similarOverlayEl) {
    similarOverlayEl.addEventListener('click', (e) => {
        if (e.target === similarOverlayEl) closeSimilarSheet();
    });
}
document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeSimilarSheet();
});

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
        if ((window.innerHeight + currentScrollY) >= scrollHeight - 1600) {
            ensureFullDataLoaded();
        }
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
    ensureFullDataLoaded();
    const btn = document.getElementById('shuffleIconBtn');
    if (btn) {
        btn.classList.remove('jiggle');
        void btn.offsetWidth;
        btn.classList.add('jiggle');
    }
    blurActiveElement();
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
    ensureFullDataLoaded();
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
            svOpenExternal(randomRecipe.link);
        }, 1000);
    } else {
        svOpenExternal(randomRecipe.link);
    }
}

function toggleType(e, type) {
    if (e) {
        e.preventDefault();
        if (e.currentTarget) e.currentTarget.blur();
    }
    blurActiveElement();

    const mealsBtn = document.getElementById('mealsBtn');
    const sweetsBtn = document.getElementById('sweetsBtn');
    const snacksBtn = document.getElementById('snacksBtn');
    const trendingBtn = document.getElementById('trendingBtn');
    const seasonalEventBtn = document.getElementById('seasonalEventBtn');

    [mealsBtn, sweetsBtn, snacksBtn, trendingBtn, seasonalEventBtn].forEach(b => b && b.classList.remove('active-filter'));

    if (activeType === type) {
        activeType = null;
    } else {
        activeType = type;
        if (type === 'meal' && mealsBtn) mealsBtn.classList.add('active-filter');
        else if (type === 'sweet' && sweetsBtn) sweetsBtn.classList.add('active-filter');
        else if (type === 'snack' && snacksBtn) snacksBtn.classList.add('active-filter');
        else if (type === 'trending' && trendingBtn) {
            trendingBtn.classList.add('active-filter');
            ensureWatchVideosLoaded();
        }
        else if (SEASONAL_THEMES[type] && seasonalEventBtn) seasonalEventBtn.classList.add('active-filter');
    }
    applyFilters(true);
}

function toggleTag(e, tagName) {
    if (e) e.preventDefault();
    blurActiveElement();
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
    blurActiveElement();
    const btn = findButtonByDataAttr('.mood-btn', 'mood', moodName);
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
    blurActiveElement();
    const btn = findButtonByDataAttr('.diet-btn', 'diet', dietName);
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
        if (e) closeOtherDrawers('submenu');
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
    syncFilterAriaStates();
}

function toggleCuisine(e, cuisineName) {
    if (e) {
        e.preventDefault();
        if (e.currentTarget) e.currentTarget.blur();
    }
    blurActiveElement();
    const btn = findButtonByDataAttr('.cuisine-btn', 'cuisine', cuisineName);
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

function computeFilteredRecipes(overrides = null) {
    const rawInput = (overrides && overrides.rawInput !== undefined)
        ? overrides.rawInput
        : document.getElementById('searchInput').value;
    const effType = (overrides && overrides.activeType !== undefined) ? overrides.activeType : activeType;
    const effTags = (overrides && overrides.activeTags !== undefined) ? overrides.activeTags : activeTags;
    const effCuisines = (overrides && overrides.activeCuisines !== undefined) ? overrides.activeCuisines : activeCuisines;
    const effMoods = (overrides && overrides.activeMoods !== undefined) ? overrides.activeMoods : activeMoods;
    const effDiets = (overrides && overrides.activeDiets !== undefined) ? overrides.activeDiets : activeDiets;
    const effFridge = (overrides && overrides.activeFridgeItems !== undefined) ? overrides.activeFridgeItems : activeFridgeItems;
    const effSeasonMonth = (overrides && overrides.activeSeasonMonth !== undefined) ? overrides.activeSeasonMonth : activeSeasonMonth;
    const effSeasonProduce = (overrides && overrides.activeSeasonProduce !== undefined) ? overrides.activeSeasonProduce : activeSeasonProduce;
    const isPreviewRun = Boolean(overrides);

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
    if (activeSimilarVideoId) {
        const byLink = new Map(allRecipes.map(r => [r.link, r]));
        source = (similarSourceRecipes || []).map(r => byLink.get(r.link) || r);
    } else if (collectionLinks && collectionLinks.length > 0) {
        const byLink = new Map(allRecipes.map(r => [r.link, r]));
        source = collectionLinks.map(l => byLink.get(l)).filter(Boolean);
    } else if (isSavedView) {
        source = Array.from(savedRecipesMap.values()).sort((a, b) => (b.savedAt || 0) - (a.savedAt || 0));
        if (activeSavedFolder !== 'ALL') {
            source = source.filter(r => savedCollections.map[r.link] === activeSavedFolder);
        }
    } else if (isRecentView) {
        source = Array.from(recentRecipesMap.values()).sort((a, b) => (b.viewedAt || 0) - (a.viewedAt || 0));
    } else {
        source = allRecipes;
    }

    // Build unified bitmasks for instant single-pass filtering
    let cuisineNeedMask = 0;
    effCuisines.forEach(c => { cuisineNeedMask |= (CUISINE_BITS[c] || 0); });

    let moodNeedMask = 0;
    if (effMoods.has('Fresh')) moodNeedMask |= MASK_FRESH;
    if (effMoods.has('Comfort')) moodNeedMask |= MASK_COMFORT;
    if (effMoods.has('Impress')) moodNeedMask |= MASK_IMPRESS;
    if (effMoods.has('Cozy')) moodNeedMask |= MASK_COZY;

    const wantProteinTag = effTags.has('Protein');
    const strictTags = Array.from(effTags).filter(t => t !== 'Protein');
    const wantNutFree = effDiets.has('Nut Free');
    const wantSoyFree = effDiets.has('Soy Free');
    const hasSearch = term.length > 0 || excludeRegexes.length > 0;
    const strictTerm = rawInput.toLowerCase().replace(/-/g, ' ').trim();
    const useFridge = effFridge.length > 0;
    const useSeason = Boolean(effSeasonMonth);
    const seasonItems = useSeason
        ? (effSeasonProduce ? [effSeasonProduce] : (getSeasonInfo(effSeasonMonth).items || []))
        : [];

    const isTrendingFeed = effType === 'trending' && !isSavedView && !isRecentView && !activeSimilarVideoId && !(collectionLinks && collectionLinks.length);
    const localWatchBoosts = (isTrendingFeed && !isPreviewRun)
        ? getLocalVideoTrendingBoosts()
        : { byVideoId: new Map(), byRecipeNorm: new Map() };

    // 2. Single-pass filter over recipes using precomputed masks + text/exclusions + fridge
    const filtered = [];
    for (let i = 0; i < source.length; i++) {
        const r = source[i];
        const { m, cz } = (r.m !== undefined) ? { m: r.m, cz: r.cz || 0 } : computeLegacyMasks(r);

        if (effType === 'meal' && !(m & MASK_MEAL)) continue;
        if (effType === 'sweet' && !(m & MASK_SWEET)) continue;
        if (effType === 'snack' && !(m & MASK_SNACK)) continue;
        let recipeLocalWatchBoost = 0;
        if (effType === 'trending') {
            if (!isPreviewRun && localWatchBoosts.byRecipeNorm.size > 0) {
                const rNorm = normalizeRecipeUrlForVideo(r.link);
                recipeLocalWatchBoost = rNorm ? (localWatchBoosts.byRecipeNorm.get(rNorm) || 0) : 0;
            }
            if (!r.is_trending && recipeLocalWatchBoost < WATCH_TREND_MIN_HOT_SCORE) continue;
        }
        if (effType && SEASONAL_THEMES[effType] && !recipeMatchesSeasonalEvent(r, effType)) continue;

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
            if (isStrictSearch && !isPreviewRun) {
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

        if (useFridge) {
            let hits = 0;
            for (let f = 0; f < effFridge.length; f++) {
                if (recipeMatchesPantryItem(r, effFridge[f])) hits++;
            }
            if (hits === 0) continue;
            if (!isPreviewRun) r._fridgeMatches = hits;
        } else if (!isPreviewRun && r._fridgeMatches) {
            delete r._fridgeMatches;
        }

        if (useSeason) {
            let sHits = 0;
            for (let s = 0; s < seasonItems.length; s++) {
                if (recipeMatchesSeasonItem(r, seasonItems[s])) sHits++;
            }
            if (sHits === 0) continue;
            if (!isPreviewRun) r._seasonHits = sHits;
        } else if (!isPreviewRun && r._seasonHits) {
            delete r._seasonHits;
        }

        if (!isPreviewRun && effType === 'trending') {
            r._effectiveTrendScore = (r.trending_score || 0) + recipeLocalWatchBoost;
        }
        filtered.push(r);
    }

    // Blend trending Watch Shorts into the Trending tab (linked videos boost their written recipe; standalone Shorts appear as Video cards)
    if (!isPreviewRun && isTrendingFeed && allWatchVideos.length > 0 && !useFridge && !useSeason) {
        const includedByNorm = new Map();
        for (let i = 0; i < filtered.length; i++) {
            const norm = normalizeRecipeUrlForVideo(filtered[i].link);
            if (norm) includedByNorm.set(norm, filtered[i]);
        }

        const videoMatchesSecondaryFilters = (item) => {
            if (wantProteinTag && !(item.m & MASK_PROTEIN)) return false;
            if (strictTags.length > 0) {
                const tags = item.special_tags || [];
                for (let k = 0; k < strictTags.length; k++) {
                    if (!tags.includes(strictTags[k])) return false;
                }
            }
            if (cuisineNeedMask || moodNeedMask || wantNutFree || wantSoyFree) return false;
            if (hasSearch) {
                if (isStrictSearch) {
                    const b = (item.blog_name || '').toLowerCase().replace(/-/g, ' ');
                    if (b !== strictTerm) return false;
                } else {
                    const hay = `${(item.title || '').toLowerCase().replace(/-/g, ' ')} ${(item.blog_name || '').toLowerCase().replace(/-/g, ' ')} ${(item.special_tags || []).join(' ').toLowerCase()}`;
                    if (excludeRegexes.some(re => re.test(hay))) return false;
                    if (term.length > 0 && !isFuzzyMatch(term, hay)) return false;
                }
            }
            return true;
        };

        const scoredVideoCards = [];
        for (let i = 0; i < allWatchVideos.length; i++) {
            const v = allWatchVideos[i];
            if (!v || !v.id) continue;
            const baseScore = Number(v.trending_score || 0);
            const localIdBoost = localWatchBoosts.byVideoId.get(v.id) || 0;
            const vNorm = v.recipe_url ? normalizeRecipeUrlForVideo(v.recipe_url) : '';
            const localNormBoost = vNorm ? (localWatchBoosts.byRecipeNorm.get(vNorm) || 0) : 0;
            const localBoost = Math.max(localIdBoost, localNormBoost);
            const combinedScore = baseScore + localBoost;

            if (vNorm && includedByNorm.has(vNorm)) {
                if (combinedScore > 0) {
                    const existing = includedByNorm.get(vNorm);
                    existing._effectiveTrendScore = Math.max(
                        existing._effectiveTrendScore || existing.trending_score || 0,
                        (existing.trending_score || 0) + localBoost,
                        combinedScore
                    );
                }
                continue;
            }

            if (v.is_trending || combinedScore >= WATCH_TREND_MIN_HOT_SCORE) {
                const cardItem = buildWatchTrendingCardItem(v, combinedScore);
                if (videoMatchesSecondaryFilters(cardItem)) {
                    scoredVideoCards.push(cardItem);
                }
            }
        }

        scoredVideoCards.sort((a, b) => (b._effectiveTrendScore || 0) - (a._effectiveTrendScore || 0));

        // Cold-start fallback: if no standalone Short has hit trending threshold yet, surface 2 recent Shorts cleanly
        if (
            scoredVideoCards.length === 0 &&
            !hasSearch &&
            !wantProteinTag &&
            strictTags.length === 0 &&
            !cuisineNeedMask &&
            !moodNeedMask &&
            !wantNutFree &&
            !wantSoyFree
        ) {
            const writtenScores = filtered
                .map(r => r._effectiveTrendScore ?? r.trending_score ?? 0)
                .sort((a, b) => b - a);
            const anchorScore = writtenScores.length >= 4
                ? Math.max(WATCH_TREND_MIN_HOT_SCORE, writtenScores[Math.min(3, writtenScores.length - 1)] - 0.05)
                : WATCH_TREND_MIN_HOT_SCORE;
            const seenCreators = new Set();
            const recentPool = allWatchVideos
                .filter(v => v && v.id && !(v.recipe_url && includedByNorm.has(normalizeRecipeUrlForVideo(v.recipe_url))))
                .slice()
                .sort((a, b) => String(b.published || '').localeCompare(String(a.published || '')));
            for (let i = 0; i < recentPool.length && scoredVideoCards.length < 2; i++) {
                const v = recentPool[i];
                if (seenCreators.has(v.creator)) continue;
                seenCreators.add(v.creator);
                scoredVideoCards.push(buildWatchTrendingCardItem(v, Math.max(0.5, anchorScore - scoredVideoCards.length * 0.1)));
            }
        }

        const topVideoCards = [];
        const videoCreatorCounts = new Map();
        for (let i = 0; i < scoredVideoCards.length && topVideoCards.length < 6; i++) {
            const card = scoredVideoCards[i];
            const creatorKey = String(card.blog_name || '').trim().toLowerCase();
            if (creatorKey && (videoCreatorCounts.get(creatorKey) || 0) >= 2) continue;
            topVideoCards.push(card);
            if (creatorKey) videoCreatorCounts.set(creatorKey, (videoCreatorCounts.get(creatorKey) || 0) + 1);
        }
        for (let i = 0; i < topVideoCards.length; i++) {
            filtered.push(topVideoCards[i]);
        }
    }

    if (!isPreviewRun) {
        if (useFridge) {
            filtered.sort((a, b) =>
                ((b._fridgeMatches || 0) - (a._fridgeMatches || 0)) ||
                ((b.trending_score || 0) - (a.trending_score || 0))
            );
        } else if (effType === 'trending') {
            filtered.sort((a, b) =>
                ((b._effectiveTrendScore ?? b.trending_score ?? 0) - (a._effectiveTrendScore ?? a.trending_score ?? 0))
            );
        } else if (term.length > 0 && !isStrictSearch && activeSort === 'relevant') {
            const qTokens = term.split(/\s+/).filter(Boolean);
            const scored = filtered.map((recipe, idx) => ({
                recipe,
                idx,
                score: scoreRecipeRelevance(recipe, term, qTokens)
            }));
            scored.sort((a, b) => (b.score - a.score) || (a.idx - b.idx));
            for (let i = 0; i < scored.length; i++) filtered[i] = scored[i].recipe;
        } else if (useSeason && !effSeasonProduce) {
            filtered.sort((a, b) =>
                ((b._seasonHits || 0) - (a._seasonHits || 0)) ||
                ((b.trending_score || 0) - (a.trending_score || 0))
            );
        }
    }

    return { filtered, term };
}

function toggleSearchSort() {
    activeSort = activeSort === 'relevant' ? 'newest' : 'relevant';
    applyFilters(true);
}

function removeFilterChip(kind, value) {
    if (kind === 'search') {
        const si = document.getElementById('searchInput');
        if (si) si.value = '';
        isStrictSearch = false;
        toggleSearchButtons(false);
        applyFilters(true);
    } else if (kind === 'fridge') {
        clearFridgeIngredients();
    } else if (kind === 'season') {
        clearSeasonalFilter();
    } else if (kind === 'type') {
        toggleType(null, value);
    } else if (kind === 'tag') {
        toggleTag(null, value);
    } else if (kind === 'cuisine') {
        toggleCuisine(null, value);
    } else if (kind === 'mood') {
        toggleMood(null, value);
    } else if (kind === 'diet') {
        toggleDiet(null, value);
    } else if (kind === 'saved') {
        toggleSavedView(null);
    } else if (kind === 'recent') {
        toggleRecentView(null);
    }
}

function renderResultsBar(totalCount, term) {
    const bar = document.getElementById('resultsBar');
    if (!bar) return;

    const rawSearch = (document.getElementById('searchInput')?.value || '').trim();
    const chips = [];

    if (rawSearch) {
        chips.push({ kind: 'search', value: rawSearch, label: isStrictSearch ? `Creator: ${rawSearch}` : `"${rawSearch}"` });
    }
    if (activeFridgeItems.length > 0) {
        chips.push({ kind: 'fridge', value: 'fridge', label: `🥕 Fridge: ${activeFridgeItems.join(', ')}` });
    }
    if (activeSeasonMonth) {
        const sInfo = getSeasonInfo(activeSeasonMonth);
        const sLabel = activeSeasonProduce
            ? `${sInfo.emoji} ${sInfo.month}: ${formatProduceLabel(activeSeasonProduce)}`
            : `${sInfo.emoji} In Season: ${sInfo.month}`;
        chips.push({ kind: 'season', value: String(activeSeasonMonth), label: sLabel });
    }
    if (isSavedView) chips.push({ kind: 'saved', value: 'saved', label: activeSavedFolder === 'ALL' ? 'Saved' : `Saved: ${activeSavedFolder}` });
    if (isRecentView) chips.push({ kind: 'recent', value: 'recent', label: 'Recent' });

    const typeLabels = {
        meal: 'Meals',
        sweet: 'Sweets',
        snack: 'Snacks & Sides',
        trending: 'Trending',
        holiday: '🎄 Holiday',
        thanksgiving: '🍂 Thanksgiving',
        veganuary: '🌱 Veganuary Prep'
    };
    if (activeType) {
        chips.push({ kind: 'type', value: activeType, label: typeLabels[activeType] || activeType });
    }
    activeTags.forEach(t => chips.push({ kind: 'tag', value: t, label: t === 'Protein' ? 'High Protein' : t }));
    activeCuisines.forEach(c => chips.push({ kind: 'cuisine', value: c, label: c }));
    activeMoods.forEach(md => chips.push({ kind: 'mood', value: md, label: md }));
    activeDiets.forEach(d => chips.push({ kind: 'diet', value: d, label: d }));

    if (chips.length === 0) {
        bar.style.display = 'none';
        bar.innerHTML = '';
        return;
    }

    const curSig = getCurrentFilterSignature();
    const hasServerCount = !isFullDataLoaded && serverSearchSig === curSig && serverSearchTotal !== null;
    const displayCount = hasServerCount ? serverSearchTotal : totalCount;
    const countText = (!isFullDataLoaded && !hasServerCount && (isFullDataLoading || isServerSearchLoading) && !isSavedView && !isRecentView)
        ? `Showing ${displayCount.toLocaleString()}+ recipes…`
        : `Showing ${displayCount.toLocaleString()} ${displayCount === 1 ? 'recipe' : 'recipes'}`;

    const chipsHtml = chips.map(ch =>
        `<button type="button" class="filter-chip" data-kind="${escapeHtmlText(ch.kind)}" data-value="${escapeHtmlText(ch.value)}" aria-label="Remove ${escapeHtmlText(ch.label)} filter">${escapeHtmlText(ch.label)} <span aria-hidden="true">✕</span></button>`
    ).join('');

    const showSort = Boolean(term && term.length > 0 && !isStrictSearch && activeType !== 'trending' && activeFridgeItems.length === 0);
    const sortHtml = showSort
        ? `<button type="button" class="sort-toggle-btn" id="sortToggleBtn" title="Toggle search result ordering">Sort: ${activeSort === 'relevant' ? 'Relevant' : 'Newest'}</button>`
        : '';

    bar.innerHTML = `
        <div class="results-bar-left">
            <span class="results-count">${countText}</span>
            <div class="results-chips">${chipsHtml}</div>
        </div>
        <div class="results-bar-right">
            ${sortHtml}
            <button type="button" class="clear-chips-btn" id="clearChipsBtn">Clear all</button>
        </div>
    `;
    bar.style.display = 'flex';

    bar.querySelectorAll('.filter-chip').forEach(btn => {
        btn.addEventListener('click', () => removeFilterChip(btn.dataset.kind, btn.dataset.value));
    });
    const sortBtn = bar.querySelector('#sortToggleBtn');
    if (sortBtn) sortBtn.addEventListener('click', toggleSearchSort);
    const clearChipsBtn = bar.querySelector('#clearChipsBtn');
    if (clearChipsBtn) clearChipsBtn.addEventListener('click', clearAllFilters);
}

function applyFilters(pushState = true) {
    isShuffled = false;
    syncFilterAriaStates();
    if (activeType === 'trending' && !isWatchVideosLoaded) {
        ensureWatchVideosLoaded();
    }
    if (!isFullDataLoaded && hasServerSearchableFilters()) {
        const { filtered, term } = computeFilteredRecipes();
        if (pushState) updateURL();
        fetchServerSearchResults(term);
        updateSEO(filtered);
        renderResultsBar(filtered.length, term);
        resetView(filtered);
        ensureFullDataLoaded();
        return;
    }
    if (serverSearchAbort) {
        serverSearchAbort.abort();
        serverSearchAbort = null;
    }
    isServerSearchLoading = false;
    serverSearchTotal = null;
    serverSearchSig = '';

    const { filtered, term } = computeFilteredRecipes();

    if (pushState) updateURL();
    updateSEO(filtered);
    renderResultsBar(filtered.length, term);
    resetView(filtered);
}

const processSearchChange = debounce(() => applyFilters(true), 240);

const searchInput = document.getElementById('searchInput');
const clearBtn = document.getElementById('clearBtn');
const shareSearchBtn = document.getElementById('shareSearchBtn');
const fridgeInputEl = document.getElementById('fridgeInput');

function toggleSearchButtons(hasText) {
    if (clearBtn) clearBtn.style.display = hasText ? 'block' : 'none';
    if (shareSearchBtn) shareSearchBtn.style.display = hasText ? 'block' : 'none';
}

if (fridgeInputEl) {
    fridgeInputEl.addEventListener('focus', ensureFullDataLoaded);
    fridgeInputEl.addEventListener('input', () => {
        if (fridgeInputEl.value.includes(',')) {
            addFridgeIngredientFromInput(true);
            return;
        }
        updateFridgeAddBtnState();
    });
    fridgeInputEl.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ',') {
            e.preventDefault();
            addFridgeIngredientFromInput(true);
        }
    });
}

if (searchInput) {
    searchInput.addEventListener('focus', () => {
        ensureFullDataLoaded();
        renderSearchSuggestions();
    });
    searchInput.addEventListener('input', () => {
        ensureFullDataLoaded();
        isStrictSearch = false;
        toggleSearchButtons(searchInput.value.length > 0);
        renderSearchSuggestions();
        processSearchChange();
    });
    searchInput.addEventListener('keydown', (e) => {
        const box = document.getElementById('searchSuggestions');
        const isOpen = box && box.style.display === 'block' && suggestionItems.length > 0;
        if (e.key === 'ArrowDown' && isOpen) {
            e.preventDefault();
            activeSuggestionIndex = (activeSuggestionIndex + 1) % suggestionItems.length;
            box.querySelectorAll('.suggestion-item').forEach((el, idx) => el.classList.toggle('active', idx === activeSuggestionIndex));
        } else if (e.key === 'ArrowUp' && isOpen) {
            e.preventDefault();
            activeSuggestionIndex = (activeSuggestionIndex - 1 + suggestionItems.length) % suggestionItems.length;
            box.querySelectorAll('.suggestion-item').forEach((el, idx) => el.classList.toggle('active', idx === activeSuggestionIndex));
        } else if (e.key === 'Escape') {
            closeSearchSuggestions();
        } else if (e.key === 'Enter') {
            if (isOpen && activeSuggestionIndex >= 0 && suggestionItems[activeSuggestionIndex]) {
                e.preventDefault();
                applySuggestionItem(suggestionItems[activeSuggestionIndex]);
            } else {
                recordRecentSearch(searchInput.value);
                closeSearchSuggestions();
                searchInput.blur();
            }
        }
    });
    searchInput.addEventListener('blur', () => {
        setTimeout(closeSearchSuggestions, 150);
    });
}

document.addEventListener('click', (e) => {
    const wrapper = document.querySelector('.search-wrapper');
    if (wrapper && !wrapper.contains(e.target)) closeSearchSuggestions();
});

if (clearBtn) {
    clearBtn.addEventListener('click', () => {
        searchInput.value = '';
        searchInput.focus();
        isStrictSearch = false;
        toggleSearchButtons(false);
        renderSearchSuggestions();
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
    activeFridgeItems = [];
    isFridgePanelOpen = false;
    activeSeasonMonth = null;
    activeSeasonProduce = null;
    isSeasonalPanelOpen = false;
    isSavedView = false;
    isRecentView = false;
    isMealPlanView = false;
    collectionLinks = null;
    collectionTitle = '';
    activeSimilarVideoId = null;
    similarSourceRecipes = null;
    similarLoading = false;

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
    syncFridgeUI();
    syncSeasonalUI();
    renderSavedCollectionsBar();
    renderMealPlanPanel();

    const displayBlogger = BLOG_DISPLAY_MAP[bloggerName] || bloggerName;
    searchInput.value = displayBlogger;
    toggleSearchButtons(true);
    isStrictSearch = true;
    closeSearchSuggestions();

    applyFilters(true);
    window.scrollTo({ top: 0, behavior: 'smooth' });
}

if (shareSearchBtn) {
    shareSearchBtn.addEventListener('click', () => {
        const pathWithQuery = `${window.location.pathname || '/'}${window.location.search || ''}`;
        const url = svBuildPublicUrl(pathWithQuery);
        svShare({
            title: document.title || 'SearchVeg Recipes',
            url,
            clipboardText: url,
            onCopied: () => showToast("Search URL copied to clipboard!"),
        });
    });
}

// --- CREATOR SPOTLIGHT, WATCH SHORTS PREVIEW & WEEKLY DIGEST STRIP ---
function loadSpotlightStrip() {
    const section = document.getElementById('spotlightSection');
    if (!section) return;
    Promise.all([
        fetch('/spotlight.json').then(r => (r.ok ? r.json() : null)).catch(() => null),
        fetch('/videos-initial.json').then(r => (r.ok ? r.json() : null)).catch(() => null),
    ])
        .then(([data, videosPayload]) => {
            const watchVids = (videosPayload && Array.isArray(videosPayload.videos)) ? videosPayload.videos.slice(0, 6) : [];
            const hasSpot = data && (data.creator || (data.top_trending && data.top_trending.length > 0));
            if (!hasSpot && watchVids.length === 0) return;

            let watchHtml = '';
            if (watchVids.length > 0) {
                const cardsHtml = watchVids.map(v => {
                    const slug = v.slug || v.id;
                    const href = v.id
                        ? `/watch/?v=${encodeURIComponent(v.id)}`
                        : `/watch/?slug=${encodeURIComponent(slug)}`;
                    const poster = `https://i.ytimg.com/vi/${encodeURIComponent(v.id)}/oar2.jpg`;
                    const fallback = `https://i.ytimg.com/vi/${encodeURIComponent(v.id)}/hqdefault.jpg`;
                    return `
                        <a href="${href}" class="home-watch-card" aria-label="Watch ${escapeHtmlText(v.title)}">
                            <div class="home-watch-thumb">
                                <img src="${poster}" alt="${escapeHtmlText(v.title)}" loading="lazy" decoding="async" onerror="this.onerror=null;this.src='${fallback}';this.style.transform='scale(1.36)';">
                                <span class="home-watch-play" aria-hidden="true">▶</span>
                            </div>
                            <span class="home-watch-title">${escapeHtmlText(v.title)}</span>
                            <span class="home-watch-creator">${escapeHtmlText(v.creator)}</span>
                        </a>`;
                }).join('');
                watchHtml = `
                    <div class="home-watch-strip" aria-label="Watch 100% Vegan Recipe Shorts">
                        <div class="home-watch-head">
                            <h2>▶ Watch 100% Vegan Recipe Shorts</h2>
                            <div class="home-watch-links">
                                <a href="/watch/?cat=meal">Meals</a>
                                <a href="/watch/?cat=protein">High Protein</a>
                                <a href="/watch/?cat=quick">Quick</a>
                                <a href="/watch/?cat=sweet">Desserts</a>
                                <a href="/watch/">Open Full Feed →</a>
                            </div>
                        </div>
                        <div class="home-watch-row">${cardsHtml}</div>
                    </div>`;
            }

            let spotGridHtml = '';
            if (hasSpot) {
                const c = data.creator;
                const top = Array.isArray(data.top_trending) && data.top_trending.length > 0 ? data.top_trending[0] : null;
                const cImg = (c && c.image && !brokenImageSet.has(c.image)) ? c.image : 'logo.png';
                const dImg = (top && top.image && !brokenImageSet.has(top.image)) ? top.image : 'logo.png';
                const weekBadge = data.week_label ? ` · ${escapeHtmlText(data.week_label)}` : '';
                spotGridHtml = `
                    <div class="spotlight-grid">
                        ${c ? `
                        <article class="spotlight-card">
                            <img src="${escapeHtmlText(cImg)}" alt="${escapeHtmlText(c.name)}" loading="lazy" referrerpolicy="no-referrer" onerror="this.onerror=null;this.src='logo.png';">
                            <div>
                                <div class="spotlight-eyebrow">🌟 Creator of the Week${weekBadge}</div>
                                <h2 class="spotlight-title">${escapeHtmlText(c.name)}</h2>
                                <p class="spotlight-desc">${escapeHtmlText(c.summary || '')}</p>
                                <div class="spotlight-actions">
                                    <a href="/creators/${escapeHtmlText(c.slug)}/" class="clear-chips-btn" style="text-decoration:none;">Explore ${c.count} Recipes →</a>
                                    <a href="/creators/" class="clear-chips-btn" style="text-decoration:none;">All Creators</a>
                                </div>
                            </div>
                        </article>` : ''}
                        <article class="spotlight-card">
                            <img src="${escapeHtmlText(dImg)}" alt="${escapeHtmlText(top ? top.title : 'Weekly Vegan Digest')}" loading="lazy" referrerpolicy="no-referrer" onerror="this.onerror=null;this.src='logo.png';">
                            <div>
                                <div class="spotlight-eyebrow">🗞️ Weekly Top 10 Digest${weekBadge}</div>
                                <h2 class="spotlight-title">This Week's Most-Cooked Dishes</h2>
                                <p class="spotlight-desc">${top ? `Featuring "${escapeHtmlText(top.title)}" plus 9 more trending plant-based recipes.` : 'Browse our top trending vegan recipes updated weekly.'}</p>
                                <div class="spotlight-actions">
                                    <a href="/digest/" class="clear-chips-btn" style="text-decoration:none;">Read Weekly Digest →</a>
                                    <a href="/feed.xml" class="clear-chips-btn" style="text-decoration:none;">RSS Feed</a>
                                </div>
                            </div>
                        </article>
                    </div>`;
            }

            section.innerHTML = `${watchHtml}${spotGridHtml}`;
            section.style.display = 'block';
        })
        .catch(() => {});
}

// --- PWA INSTALL LOGIC ---
let deferredPrompt;
const installBtn = document.getElementById('installBtn');

window.addEventListener('beforeinstallprompt', (e) => {
    if (SV_NATIVE && SV_NATIVE.isNative()) return;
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

    let recipes = Array.from(savedRecipesMap.values()).sort((a, b) => (b.savedAt || 0) - (a.savedAt || 0));
    const listName = (isSavedView && activeSavedFolder !== 'ALL') ? activeSavedFolder : '';
    if (listName) {
        recipes = recipes.filter(r => savedCollections.map[r.link] === listName);
        if (recipes.length === 0) {
            showToast(`No recipes in "${listName}" yet!`);
            return;
        }
    }

    const links = recipes.slice(0, 15).map(r => r.link);
    const token = encodeCollectionLinks(links);
    const nameParam = listName ? `&name=${encodeURIComponent(listName)}` : '';
    const collectionUrl = token ? svBuildPublicUrl(`/?collection=${token}${nameParam}`) : svBuildPublicUrl('/');

    const label = listName ? `My "${listName}" Vegan Recipes` : 'My Saved Vegan Recipes';
    let text = `${label} (${recipes.length}) on SearchVeg:\n${collectionUrl}\n\nIncludes:\n`;
    recipes.slice(0, 5).forEach(r => { text += `• ${r.title}\n`; });

    svShare({
        title: `${label} (${recipes.length}) | SearchVeg`,
        text: `Check out ${label.toLowerCase()} on SearchVeg:`,
        url: collectionUrl,
        clipboardText: text,
        onCopied: () => showToast("Shareable collection link copied!"),
    });
}

if ('serviceWorker' in navigator && !(SV_NATIVE && SV_NATIVE.isNative())) {
    window.addEventListener('load', () => {
        navigator.serviceWorker.register('/sw.js').catch(() => {});
    });
}

function shareRecipe(e, title, link, trackLink = null, trackAction = null) {
    e.preventDefault();
    e.stopPropagation();
    const isSearching = searchInput && searchInput.value.trim().length > 0;
    const action = trackAction || (isSearching ? 'share_search' : 'share');
    trackInteraction(trackLink || link, action);

    svShare({
        title,
        url: link,
        clipboardText: link,
        onCopied: () => showToast("Link copied to clipboard!"),
    });
}

if (SV_NATIVE && typeof SV_NATIVE.registerBackHandler === 'function') {
    SV_NATIVE.registerBackHandler(95, () => {
        const overlay = document.getElementById('similarSheetOverlay');
        if (overlay && overlay.classList.contains('open')) {
            closeSimilarSheet();
            return true;
        }
        return false;
    });
    SV_NATIVE.registerBackHandler(80, () => {
        if (isGroceryListOpen) {
            isGroceryListOpen = false;
            renderMealPlanPanel();
            return true;
        }
        return false;
    });
    SV_NATIVE.registerBackHandler(60, () => {
        const navLinksEl = document.getElementById('navLinks');
        if (navLinksEl && navLinksEl.classList.contains('active')) {
            navLinksEl.classList.remove('active');
            return true;
        }
        if (isSavedView) {
            toggleSavedView(null);
            return true;
        }
        return false;
    });
}

window.svNavActions = {
    openRecipes() {
        if (isSavedView) {
            toggleSavedView(null);
        }
        window.scrollTo({ top: 0, behavior: 'smooth' });
    },
    openSaved() {
        if (!isSavedView) {
            toggleSavedView(null);
        }
        window.scrollTo({ top: 0, behavior: 'smooth' });
    },
};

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
