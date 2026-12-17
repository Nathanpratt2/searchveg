/* =========================================================
   SearchVeg Watch — Vertical Vegan Shorts Engine
   - Progressive Initial Feed + Background Full Hydration
   - Incremental Chunked Slide Rendering (O(1) Slide Map)
   - Pre-Warmed 3-Slot Virtualized YouTube IFrame Window
   - Interactive Scrubbable Progress Bar + ±5s Keyboard Seek
   - In-Player Recipe Peek Drawer (Ingredients, Notes, Meal Plan, Similar)
   - Unified Save & Meal Plan Storage with SearchVeg app.js
   ========================================================= */
(function () {
    'use strict';

    const SAVED_KEY = 'saved_recipes';
    const MEAL_PLAN_KEY = 'sv_meal_plan';
    const UNMUTED_KEY = 'sv_watch_unmuted';
    const SEEN_STORAGE_KEY = 'sv_watch_seen_v2';
    const MAX_SEEN_IDS = 2500;
    const RECENT_CREATORS_KEY = 'sv_watch_recent_creators_v1';
    const MAX_RECENT_CREATORS = 14;
    const TASTE_STORAGE_KEY = 'sv_watch_taste_v1';
    const FAST_SKIP_MS = 2500;
    const TASTE_MAX_CREATORS = 40;
    const PLAN_DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
    const RENDER_BATCH_SIZE = 16;
    const INITIAL_PREHYDRATE_RENDER = 4;
    const RENDER_LOOKAHEAD = 6;
    const CREATOR_COOLDOWN = 4;

    const feedEl = document.getElementById('watchFeed');
    const topbarEl = document.querySelector('.watch-topbar');
    const chipsEl = document.getElementById('watchChips');
    const searchFormEl = document.getElementById('watchSearchForm');
    const searchToggleEl = document.getElementById('watchSearchToggle');
    const searchInputEl = document.getElementById('watchSearchInput');
    const searchClearEl = document.getElementById('watchSearchClear');
    const counterEl = document.getElementById('watchCounter');
    const prevBtn = document.getElementById('prevVideoBtn');
    const nextBtn = document.getElementById('nextVideoBtn');
    const savedCountEl = document.getElementById('watchSavedCount');
    const themeToggleBtn = document.getElementById('themeToggleBtn');
    const toastEl = document.getElementById('watchToast');

    // Recipe Peek Drawer elements
    const peekOverlay = document.getElementById('watchPeekOverlay');
    const peekSheet = document.getElementById('watchPeekSheet');
    const peekCreatorEl = document.getElementById('watchPeekCreator');
    const peekTitleEl = document.getElementById('watchPeekTitle');
    const peekBodyEl = document.getElementById('watchPeekBody');
    const peekCloseBtn = document.getElementById('watchPeekCloseBtn');

    let allVideos = [];
    let filteredVideos = [];
    let renderedCount = 0;
    const slideElements = new Map(); // slideIndex -> HTMLElement
    let activeCategory = 'all';
    let activeTopic = null;
    let activeSearchQuery = '';
    let searchDebounceTimer = null;
    let activeIndex = 0;
    let totalAllHint = 0;

    // Remembered audio state
    let userWantsSound = localStorage.getItem(UNMUTED_KEY) === '1';
    let hasUnlockedAudioThisSession = false;

    // Virtualized YT.Player state ([active - 1, active + 2] window: active playing, +1 silently pre-buffered at 0:00, +2 iframe cued)
    let ytApiReady = false;
    let ytApiLoading = false;
    const mountedPlayers = new Map(); // slideIndex -> { player, ready, primed, mode, videoId }
    let slideObserver = null;
    let progressTimer = null;
    let prewarmTimer = null;
    let cueAheadTimer = null;
    let firstVideoPlayingResolved = false;
    let resolveFirstVideoPlaying = null;
    const firstVideoPlayingPromise = new Promise((res) => {
        resolveFirstVideoPlaying = () => {
            if (!firstVideoPlayingResolved) {
                firstVideoPlayingResolved = true;
                res();
            }
        };
    });
    let programmaticTargetIndex = null;
    let programmaticUnlockTimer = null;
    let toastTimer = null;
    let wheelLockedUntil = 0;
    let isScrubbing = false;

    // Recipe Peek state & cache
    let isPeekOpen = false;
    let peekVideo = null;
    let peekWasPlaying = false;
    const peekCache = new Map(); // videoId -> peek API response

    // Saved recipes, Meal Plan & Local Taste Profile (100% client-side, schema-compatible with SearchVeg app.js)
    let savedMap = new Map();
    let savedAffinityCache = { creators: Object.create(null), cats: Object.create(null) };
    let mealPlan = { Mon: [], Tue: [], Wed: [], Thu: [], Fri: [], Sat: [], Sun: [] };
    const seenIds = loadSeenIds();
    let recentSessionCreators = loadRecentSessionCreators();
    let tasteProfile = loadTasteProfile();
    let activeViewState = null;
    let consecutiveFastSkips = 0;
    const sessionMoodPenalty = {
        creators: Object.create(null),
        cats: Object.create(null),
        dishes: Object.create(null),
    };

    // ---- SVG Icons ----
    const ICON_HEART = `<svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor" aria-hidden="true"><path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z"/></svg>`;
    const ICON_HEART_OUTLINE = `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/></svg>`;
    const ICON_PEEK = `<svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/><line x1="8" y1="7" x2="16" y2="7"/><line x1="8" y1="11" x2="14" y2="11"/></svg>`;
    const ICON_SHARE = `<svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><line x1="8.59" y1="13.51" x2="15.42" y2="17.49"/><line x1="15.41" y1="6.51" x2="8.59" y2="10.49"/></svg>`;
    const ICON_SOUND_ON = `<svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/><path d="M19.07 4.93a10 10 0 0 1 0 14.14"/></svg>`;
    const ICON_SOUND_OFF = `<svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><line x1="23" y1="9" x2="17" y2="15"/><line x1="17" y1="9" x2="23" y2="15"/></svg>`;
    const ICON_PLAY = `<svg viewBox="0 0 24 24" width="30" height="30" fill="currentColor" aria-hidden="true"><polygon points="7 4 20 12 7 20 7 4"/></svg>`;
    const ICON_PAUSE = `<svg viewBox="0 0 24 24" width="28" height="28" fill="currentColor" aria-hidden="true"><rect x="6" y="4" width="4" height="16" rx="1"/><rect x="14" y="4" width="4" height="16" rx="1"/></svg>`;
    const ICON_EXT = `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/></svg>`;

    // ---- Helpers ----
    function esc(s) {
        return String(s || '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#039;');
    }

    function getInitials(name) {
        const parts = String(name || 'SV').replace(/[^a-zA-Z0-9\s]/g, '').trim().split(/\s+/).filter(Boolean);
        if (!parts.length) return 'SV';
        if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
        return (parts[0][0] + parts[1][0]).toUpperCase();
    }

    function formatShortDate(iso) {
        if (!iso) return '';
        const d = new Date(iso);
        if (Number.isNaN(d.getTime())) return '';
        const days = Math.floor((Date.now() - d.getTime()) / 86400000);
        if (days <= 0) return 'Today';
        if (days === 1) return 'Yesterday';
        if (days < 7) return `${days}d ago`;
        if (days < 35) return `${Math.floor(days / 7)}w ago`;
        return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
    }

    function formatTimeSec(sec) {
        const s = Math.max(0, Math.floor(Number(sec) || 0));
        const m = Math.floor(s / 60);
        const rem = s % 60;
        return `${m}:${rem < 10 ? '0' : ''}${rem}`;
    }

    function showToast(msg) {
        if (!toastEl) return;
        toastEl.textContent = msg;
        toastEl.classList.add('show');
        clearTimeout(toastTimer);
        toastTimer = setTimeout(() => {
            toastEl.classList.remove('show');
        }, 2200);
    }

    function loadSeenIds() {
        try {
            const raw = localStorage.getItem(SEEN_STORAGE_KEY) || sessionStorage.getItem('sv_watch_seen');
            return new Set(raw ? JSON.parse(raw) : []);
        } catch {
            return new Set();
        }
    }

    function loadRecentSessionCreators() {
        try {
            const raw = localStorage.getItem(RECENT_CREATORS_KEY);
            const arr = raw ? JSON.parse(raw) : [];
            return Array.isArray(arr) ? arr.filter((c) => typeof c === 'string' && c.trim()).slice(-MAX_RECENT_CREATORS) : [];
        } catch {
            return [];
        }
    }

    function markSeen(id, creator = '') {
        if (id) {
            // Refresh LRU position so most recently watched IDs stay at the end
            if (seenIds.has(id)) seenIds.delete(id);
            seenIds.add(id);
            try {
                localStorage.setItem(SEEN_STORAGE_KEY, JSON.stringify(Array.from(seenIds).slice(-MAX_SEEN_IDS)));
            } catch {}
        }
        const c = String(creator || '').trim();
        if (c) {
            recentSessionCreators = recentSessionCreators.filter((x) => x !== c);
            recentSessionCreators.push(c);
            if (recentSessionCreators.length > MAX_RECENT_CREATORS) {
                recentSessionCreators = recentSessionCreators.slice(-MAX_RECENT_CREATORS);
            }
            try {
                localStorage.setItem(RECENT_CREATORS_KEY, JSON.stringify(recentSessionCreators));
            } catch {}
        }
    }

    function clampScore(val, min, max) {
        return Math.max(min, Math.min(max, val));
    }

    function loadTasteProfile() {
        try {
            const raw = localStorage.getItem(TASTE_STORAGE_KEY);
            if (!raw) return { cats: {}, creators: {} };
            const parsed = JSON.parse(raw);
            return {
                cats: parsed && typeof parsed.cats === 'object' && parsed.cats ? parsed.cats : {},
                creators: parsed && typeof parsed.creators === 'object' && parsed.creators ? parsed.creators : {},
            };
        } catch {
            return { cats: {}, creators: {} };
        }
    }

    function persistTasteProfile() {
        try {
            const creatorEntries = Object.entries(tasteProfile.creators)
                .filter(([, score]) => typeof score === 'number' && Math.abs(score) >= 0.015)
                .sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]))
                .slice(0, TASTE_MAX_CREATORS);
            const trimmedCreators = {};
            for (const [k, v] of creatorEntries) {
                trimmedCreators[k] = Number(v.toFixed(4));
            }
            const trimmedCats = {};
            for (const [k, v] of Object.entries(tasteProfile.cats)) {
                if (typeof v === 'number' && Math.abs(v) >= 0.015) {
                    trimmedCats[k] = Number(v.toFixed(4));
                }
            }
            tasteProfile = { cats: trimmedCats, creators: trimmedCreators };
            localStorage.setItem(TASTE_STORAGE_KEY, JSON.stringify(tasteProfile));
        } catch {}
    }

    function detectDishBucket(video) {
        if (!video) return 'other';
        const title = String(video.title || '').toLowerCase();
        const cats = Array.isArray(video.categories) ? video.categories : [];
        if (/\b(pancake|waffle|oat|oatmeal|overnight oats|smoothie|scramble|chia|granola|breakfast|muffin|french toast|bagel|latte|matcha|coffee)\b/.test(title)) {
            return 'breakfast';
        }
        if (cats.includes('sweet') || /\b(cookie|brownie|cake|cheesecake|tiramisu|pie|tart|chocolate|ice cream|cupcake|cinnamon roll|pudding|fudge|bark|truffle|dessert|crumble|donut|doughnut|caramel|biscoff)\b/.test(title)) {
            return 'sweet';
        }
        if (/\b(soup|stew|chili|chowder|broth|ramen|pho|bisque|gumbo|minestrone)\b/.test(title)) {
            return 'soup';
        }
        if (/\b(pasta|noodle|spaghetti|mac|gnocchi|lasagna|ravioli|alfredo|carbonara|udon|pad thai|bolognese|ziti|shells|orzo)\b/.test(title)) {
            return 'pasta';
        }
        if (/\b(salad|slaw|bowl|wrap|sandwich|panini|pita|taco|burrito|quesadilla|nachos)\b/.test(title)) {
            return 'bowl_wrap';
        }
        if (/\b(burger|nugget|wing|fries|pizza|hot dog|ribs|steak|meatball|sausage|kfc|crispy|sandwich)\b/.test(title)) {
            return 'comfort';
        }
        if (/\b(curry|tikka|masala|dal|daal|stir[- ]?fry|teriyaki|dumpling|kimchi|gochujang|sesame|miso|thai)\b/.test(title)) {
            return 'global';
        }
        if (/\b(tofu|tempeh|seitan|edamame|chickpea|lentil|bean)\b/.test(title)) {
            return 'protein_main';
        }
        if (/\b(bread|loaf|sourdough|focaccia|roll|biscuit|dip|hummus|sauce|gravy|cheese|ricotta|dressing)\b/.test(title)) {
            return 'staple';
        }
        return 'other';
    }

    function buildSavedRecipeAffinity() {
        const creators = Object.create(null);
        const cats = Object.create(null);
        if (!savedMap || !savedMap.size) {
            savedAffinityCache = { creators, cats };
            return;
        }
        for (const item of savedMap.values()) {
            if (!item) continue;
            const blog = String(item.blog_name || '').trim().toLowerCase();
            if (blog) {
                creators[blog] = Math.min(1, (creators[blog] || 0) + 0.35);
            }
            const hay = `${item.title || ''} ${(Array.isArray(item.special_tags) ? item.special_tags.join(' ') : '')}`.toLowerCase();
            if (/\b(protein|tofu|tempeh|seitan|lentil|chickpea|edamame)\b/.test(hay)) {
                cats.protein = Math.min(1, (cats.protein || 0) + 0.25);
            }
            if (/\b(sweet|dessert|cookie|cake|brownie|chocolate|pie|muffin|tiramisu|ice cream)\b/.test(hay)) {
                cats.sweet = Math.min(1, (cats.sweet || 0) + 0.25);
            }
            if (/\b(easy|quick|5[- ]?min|10[- ]?min|15[- ]?min|20[- ]?min|30[- ]?min|one[- ]?pot|lazy)\b/.test(hay)) {
                cats.quick = Math.min(1, (cats.quick || 0) + 0.25);
            }
            if (/\b(dinner|meal|curry|pasta|soup|stew|taco|bowl|stir[- ]?fry|lasagna|burger)\b/.test(hay)) {
                cats.meal = Math.min(1, (cats.meal || 0) + 0.2);
            }
        }
        savedAffinityCache = { creators, cats };
    }

    function getSavedRecipeAffinity(video) {
        if (!video || !savedAffinityCache) return 0;
        const cKey = String(video.creator || '').trim().toLowerCase();
        const creatorWarm = (cKey && savedAffinityCache.creators[cKey]) || 0;
        let catWarm = 0;
        if (Array.isArray(video.categories) && video.categories.length) {
            let sum = 0;
            let count = 0;
            for (const cat of video.categories) {
                if (cat && cat !== 'all') {
                    sum += savedAffinityCache.cats[cat] || 0;
                    count += 1;
                }
            }
            if (count > 0) catWarm = sum / count;
        }
        // Soft warm-start lift [0, +0.16] so existing SearchVeg saved recipes inform Watch immediately
        return clampScore(creatorWarm * 0.11 + catWarm * 0.07, 0, 0.16);
    }

    function getTimeOfDayBoost(video) {
        if (!video || activeCategory !== 'all' || activeTopic || activeSearchQuery) return 0;
        const hour = new Date().getHours();
        const dish = detectDishBucket(video);
        const cats = Array.isArray(video.categories) ? video.categories : [];
        if (hour >= 5 && hour <= 10) {
            // Morning: breakfast, oats, smoothies, coffee & quick starts
            if (dish === 'breakfast') return 0.12;
            if (cats.includes('quick')) return 0.05;
            return 0;
        }
        if (hour >= 11 && hour <= 15) {
            // Midday: bowls, wraps, salads, soups & quick high-protein lunches
            if (dish === 'bowl_wrap' || dish === 'soup') return 0.09;
            if (cats.includes('quick') || cats.includes('protein')) return 0.05;
            return 0;
        }
        if (hour >= 16 && hour <= 20) {
            // Dinner prime: hearty meals & high-protein mains; gently temper pure desserts
            if (cats.includes('meal') && cats.includes('protein')) return 0.11;
            if (cats.includes('meal') || cats.includes('protein')) return 0.07;
            if (dish === 'sweet') return -0.04;
            return 0;
        }
        // Late evening (21:00–4:59): sweet treats & cozy snacks
        if (dish === 'sweet' || cats.includes('sweet')) return 0.11;
        if (dish === 'comfort' || dish === 'staple') return 0.04;
        return 0;
    }

    function getSessionMoodPenalty(video) {
        if (!video) return 0;
        const dish = detectDishBucket(video);
        let penalty = 0;
        if (video.creator && sessionMoodPenalty.creators[video.creator]) {
            penalty += sessionMoodPenalty.creators[video.creator];
        }
        if (dish && sessionMoodPenalty.dishes[dish]) {
            penalty += sessionMoodPenalty.dishes[dish];
        }
        if (Array.isArray(video.categories)) {
            for (const cat of video.categories) {
                if (cat && cat !== 'all' && sessionMoodPenalty.cats[cat]) {
                    penalty += sessionMoodPenalty.cats[cat] * 0.5;
                }
            }
        }
        return clampScore(penalty, -0.22, 0);
    }

    function recordTasteSignal(video, creatorDelta, catDelta, options = {}) {
        if (!video) return;
        // Subtle decay so tastes adapt naturally over time without locking into a filter bubble
        for (const k of Object.keys(tasteProfile.creators)) {
            tasteProfile.creators[k] *= 0.985;
        }
        for (const k of Object.keys(tasteProfile.cats)) {
            tasteProfile.cats[k] *= 0.985;
        }

        if (video.creator && creatorDelta) {
            const prev = Number(tasteProfile.creators[video.creator]) || 0;
            tasteProfile.creators[video.creator] = clampScore(prev + creatorDelta, -1, 1);
        }
        if (Array.isArray(video.categories) && video.categories.length && catDelta) {
            for (const cat of video.categories) {
                if (!cat || cat === 'all') continue;
                const prev = Number(tasteProfile.cats[cat]) || 0;
                tasteProfile.cats[cat] = clampScore(prev + catDelta, -1, 1);
            }
        }
        persistTasteProfile();

        if (options.rerankNow) {
            rerankUpcomingQueue();
        }
    }

    function getTasteBoost(video) {
        if (!video) return 0;
        const creatorScore = (video.creator && Number(tasteProfile.creators[video.creator])) || 0;
        let catAvg = 0;
        if (Array.isArray(video.categories) && video.categories.length) {
            let sum = 0;
            let count = 0;
            for (const cat of video.categories) {
                if (cat && cat !== 'all') {
                    sum += Number(tasteProfile.cats[cat]) || 0;
                    count += 1;
                }
            }
            if (count > 0) catAvg = sum / count;
        }
        const savedWarm = getSavedRecipeAffinity(video);
        const moodPenalty = getSessionMoodPenalty(video);
        // Bounded nudge [-0.28, +0.30] on top of Math.random() [0, 1] to preserve genuine discovery
        return clampScore(creatorScore * 0.16 + catAvg * 0.14 + savedWarm + moodPenalty, -0.28, 0.30);
    }

    function markActiveEngaged(video, creatorDelta, catDelta) {
        if (!video) return;
        consecutiveFastSkips = 0;
        if (activeViewState && activeViewState.video && activeViewState.video.id === video.id) {
            activeViewState.engaged = true;
        }
        recordTasteSignal(video, creatorDelta, catDelta, { rerankNow: true });
    }

    function flushPreviousViewSignal() {
        if (!activeViewState || !activeViewState.video) return;
        if (
            activeViewState.playStartedAt > 0 &&
            !activeViewState.engaged &&
            !activeViewState.completed &&
            Date.now() - activeViewState.playStartedAt < FAST_SKIP_MS
        ) {
            const skipped = activeViewState.video;
            consecutiveFastSkips += 1;
            const dish = detectDishBucket(skipped);
            if (skipped.creator) {
                sessionMoodPenalty.creators[skipped.creator] = clampScore(
                    (sessionMoodPenalty.creators[skipped.creator] || 0) - 0.12,
                    -0.22,
                    0
                );
            }
            if (dish && dish !== 'other') {
                sessionMoodPenalty.dishes[dish] = clampScore(
                    (sessionMoodPenalty.dishes[dish] || 0) - 0.08,
                    -0.16,
                    0
                );
            }
            if (Array.isArray(skipped.categories)) {
                for (const cat of skipped.categories) {
                    if (cat && cat !== 'all') {
                        sessionMoodPenalty.cats[cat] = clampScore(
                            (sessionMoodPenalty.cats[cat] || 0) - 0.06,
                            -0.14,
                            0
                        );
                    }
                }
            }
            recordTasteSignal(skipped, -0.10, -0.05, { rerankNow: consecutiveFastSkips >= 2 });
        } else if (activeViewState.playStartedAt > 0 && Date.now() - activeViewState.playStartedAt >= FAST_SKIP_MS) {
            consecutiveFastSkips = 0;
        }
    }

    function getTitleSignature(video) {
        if (!video || !video.title) return '';
        const words = String(video.title)
            .toLowerCase()
            .replace(/#\w+/g, ' ')
            .replace(/[^a-z0-9\s]/g, ' ')
            .split(/\s+/)
            .filter((w) => w.length > 2 && !/^(the|and|for|with|vegan|easy|best|quick|how|make|recipe|recipes|plant|based|homemade)$/.test(w));
        return words.slice(0, 4).join(' ');
    }

    const SEASONAL_WATCH_RULES = {
        thanksgiving: {
            tier1: /\b(thanksgiving|friendsgiving|stuffing|cranberry|green bean casserole|sweet potato casserole|mashed potato(?:es)?|pumpkin pie|pecan pie|tofurky|seitan roast|lentil loaf|mushroom gravy|vegan gravy)\b/i,
            tier2: /\b(gravy|butternut|acorn squash|delicata|brussels sprout|apple pie|apple crisp|cornbread|dinner roll|biscuit|roast(?:ed)?|pumpkin|autumn|harvest|sage)\b/i,
        },
        holiday: {
            tier1: /\b(christmas|holiday|gingerbread|peppermint|eggnog|egg nog|candy cane|sugar cookie|shortbread|snickerdoodle|wellington|hot cocoa|hot chocolate|yule|stollen|linzer|thumbprint|snowball|festive|mulled|cranberry)\b/i,
            tier2: /\b(nut roast|lentil loaf|mushroom gravy|roast potato(?:es)?|brussels sprout|cinnamon roll|cheesecake|truffle|fudge|chestnut|gratin|pecan pie|cookie tray|cozy)\b/i,
        },
        veganuary: {
            tier1: /\b(meal prep|veganuary|make ahead|make-ahead|batch cook|weekly prep|freezer|overnight oats|buddha bowl|grain bowl|burrito bowl|power bowl|macro)\b/i,
            tier2: /\b(high[- ]?protein|sheet pan|one[- ]?pot|one pan|chia pudding|quinoa|lentil|chickpea|tofu|15[- ]?min|20[- ]?min|weeknight)\b/i,
        },
        spring: {
            tier1: /\b(asparagus|artichoke|spring|rhubarb|strawberry|strawberries|pea|peas|lemon herb|pesto|fresh greens|matcha|salad bowl)\b/i,
            tier2: /\b(salad|greens|fresh|lemon|avocado|herb|sprout|smoothie)\b/i,
        },
        summer: {
            tier1: /\b(summer|grill(?:ed|ing)?|bbq|barbecue|watermelon|peach|corn on the cob|gazpacho|ice cream|popsicle|no[- ]?bake|mango|berry|berries|zucchini)\b/i,
            tier2: /\b(salad|slaw|tomato|ceviche|smoothie|taco|cold noodle|pasta salad)\b/i,
        },
        fall: {
            tier1: /\b(pumpkin|butternut|squash|autumn|fall|apple crisp|apple pie|chili|stew|chai|maple|sweet potato)\b/i,
            tier2: /\b(soup|curry|roast|cinnamon|cozy|sage|comfort)\b/i,
        },
        winter: {
            tier1: /\b(soup|stew|chili|ramen|pho|hot chocolate|hot cocoa|curry|chocolate|cozy)\b/i,
            tier2: /\b(roast|baked|pasta|noodle|comfort|warm)\b/i,
        },
    };

    function getActiveWatchSeason() {
        try {
            const p = new URLSearchParams(window.location.search);
            const ov = (p.get('theme') || '').toLowerCase();
            if (ov === 'none' || ov === 'off') return null;
            if (SEASONAL_WATCH_RULES[ov]) return ov;
        } catch {}
        const month = new Date().getMonth() + 1;
        if (month === 11) return 'thanksgiving';
        if (month === 12) return 'holiday';
        if (month === 1) return 'veganuary';
        if (month >= 3 && month <= 5) return 'spring';
        if (month >= 6 && month <= 8) return 'summer';
        if (month === 9 || month === 10) return 'fall';
        return 'winter';
    }

    function getSeasonalBoost(video) {
        if (!video || activeSearchQuery) return 0;
        const seasonKey = getActiveWatchSeason();
        if (!seasonKey || !SEASONAL_WATCH_RULES[seasonKey]) return 0;
        const rules = SEASONAL_WATCH_RULES[seasonKey];
        const title = String(video.title || '');
        const notes = Array.isArray(video.recipe_notes) ? video.recipe_notes.join(' ') : '';
        const isMajorEvent = seasonKey === 'holiday' || seasonKey === 'thanksgiving' || seasonKey === 'veganuary';

        // Avoid boosting off-season Christmas/Thanksgiving clips during January Veganuary meal prep
        if (seasonKey === 'veganuary' && /\b(christmas|thanksgiving|gingerbread|eggnog|candy cane)\b/i.test(title)) {
            return 0;
        }

        let boost = 0;
        if (rules.tier1.test(title)) {
            boost = seasonKey === 'veganuary' ? 0.09 : (isMajorEvent ? 0.13 : 0.07);
        } else if (notes && rules.tier1.test(notes)) {
            boost = seasonKey === 'veganuary' ? 0.06 : (isMajorEvent ? 0.09 : 0.05);
        } else if (rules.tier2.test(title)) {
            boost = seasonKey === 'veganuary' ? 0.04 : (isMajorEvent ? 0.06 : 0.04);
        } else if (notes && rules.tier2.test(notes)) {
            boost = seasonKey === 'veganuary' ? 0.02 : (isMajorEvent ? 0.04 : 0.02);
        }

        if (!boost) return 0;
        // Scale subtly when user explicitly picked a category/topic chip so seasonal vibe still surfaces without dominating
        const filterScale = (activeCategory !== 'all' || activeTopic) ? 0.65 : 1;
        return boost * filterScale;
    }

    function getCreatorRecencyPenalty(creator, strongerForOpener = false) {
        if (!creator || !recentSessionCreators.length) return 0;
        const idx = recentSessionCreators.lastIndexOf(creator);
        if (idx === -1) return 0;
        const recency = (idx + 1) / recentSessionCreators.length; // closer to 1.0 = watched more recently
        return strongerForOpener ? -0.34 * recency : -0.14 * recency;
    }

    function getPopularityBoost(video, strongerOpener = false) {
        if (!video) return 0;
        const rawPop = Number(video.pop);
        const hasPop = Number.isFinite(rawPop) && rawPop > 0;
        // Neutral midpoint keeps unmeasured fresh uploads competitive while letting hits rise and low-performing clips sink
        const basePop = hasPop ? clampScore(rawPop, 0, 1) : 0.36;
        const ts = Number(video.trending_score) || 0;
        const trendingBonus = video.is_trending
            ? Math.min(0.14, 0.05 + ts * 0.008)
            : (ts > 0 ? Math.min(0.08, ts * 0.008) : 0);
        return strongerOpener
            ? (basePop * 0.62) + (trendingBonus * 1.25)
            : (basePop * 0.48) + trendingBonus;
    }

    // Weighted shuffle: popular, fresh, recipe-rich, time/season-appropriate & locally taste-tuned clips rise while keeping discovery organic
    function weightedRandomOrder(items, strongerOpenerFreshness = false) {
        const now = Date.now();
        return items
            .map((v) => {
                let score = Math.random() * 0.78;
                score += getPopularityBoost(v, strongerOpenerFreshness);
                if (v.recipe_url) {
                    score += v.recipe_match_type === 'description' ? 0.22 : 0.17;
                }
                const noteCount = Array.isArray(v.recipe_notes) ? v.recipe_notes.length : 0;
                if (noteCount >= 2) score += 0.07;
                else if (noteCount === 1) score += 0.03;
                if (v.published) {
                    const ageDays = Math.max(0, (now - new Date(v.published).getTime()) / 86400000);
                    if (!Number.isNaN(ageDays) && ageDays < 45) {
                        score += ((45 - ageDays) / 45) * 0.14;
                    }
                }
                score += getTimeOfDayBoost(v);
                score += getSeasonalBoost(v);
                score += getTasteBoost(v);
                score += getCreatorRecencyPenalty(v.creator, strongerOpenerFreshness);
                return { v, score };
            })
            .sort((a, b) => b.score - a.score)
            .map((x) => x.v);
    }

    // Order fallback seen items oldest-seen-first so recently watched clips sit at the very bottom
    function orderSeenFallback(seenList) {
        if (!seenList.length) return [];
        const seenOrderMap = new Map();
        let pos = 0;
        for (const id of seenIds) {
            seenOrderMap.set(id, pos++);
        }
        const total = Math.max(1, pos);
        return seenList
            .map((v) => {
                const seenPos = seenOrderMap.has(v.id) ? seenOrderMap.get(v.id) : 0;
                // Lower seenPos = seen longest ago -> higher priority; small jitter within older tiers
                const recencyFrac = seenPos / total;
                const score = (1 - recencyFrac) * 1.6 + Math.random() * 0.25 + getPopularityBoost(v) * 0.28 + getTasteBoost(v) * 0.35;
                return { v, score };
            })
            .sort((a, b) => b.score - a.score)
            .map((x) => x.v);
    }

    // Multi-axis diversity pacing: enforces creator cooldown AND prevents back-to-back identical dish/flavor fatigue
    function diversifyQueue(orderedList, recentCreatorsInit = [], recentDishesInit = []) {
        const pool = orderedList.slice();
        const result = [];
        const recentCreators = recentCreatorsInit.slice(-CREATOR_COOLDOWN);
        const recentDishes = recentDishesInit.slice(-2);
        const recentSignatures = [];
        const enforceDishVariety = activeCategory === 'all' && !activeTopic;
        const LOOKAHEAD = 18;

        while (pool.length > 0) {
            let pickIdx = -1;
            const scanLimit = Math.min(pool.length, LOOKAHEAD);

            // Pass 1: Fresh creator, distinct dish bucket, AND distinct title signature
            if (enforceDishVariety) {
                const lastDish = recentDishes[recentDishes.length - 1];
                for (let i = 0; i < scanLimit; i++) {
                    const cand = pool[i];
                    if (recentCreators.includes(cand.creator)) continue;
                    const dish = detectDishBucket(cand);
                    if (dish !== 'other' && dish === lastDish) continue;
                    if (dish === 'sweet' && recentDishes.includes('sweet')) continue;
                    const sig = getTitleSignature(cand);
                    if (sig && recentSignatures.includes(sig)) continue;
                    pickIdx = i;
                    break;
                }
            }

            // Pass 2: Enforce creator cooldown strictly
            if (pickIdx === -1) {
                for (let i = 0; i < pool.length; i++) {
                    if (!recentCreators.includes(pool[i].creator)) {
                        pickIdx = i;
                        break;
                    }
                }
            }

            if (pickIdx === -1) pickIdx = 0;
            const [picked] = pool.splice(pickIdx, 1);
            result.push(picked);
            recentCreators.push(picked.creator);
            if (recentCreators.length > CREATOR_COOLDOWN) recentCreators.shift();
            recentDishes.push(detectDishBucket(picked));
            if (recentDishes.length > 2) recentDishes.shift();
            const pickedSig = getTitleSignature(picked);
            if (pickedSig) {
                recentSignatures.push(pickedSig);
                if (recentSignatures.length > 4) recentSignatures.shift();
            }
        }
        return result;
    }

    function buildRandomizedQueue(list, recentCreatorsInit = [], recentDishesInit = [], promoteStrongOpener = false) {
        if (!list.length) return [];
        const unseen = [];
        const seen = [];
        for (const v of list) {
            if (seenIds.has(v.id)) seen.push(v);
            else unseen.push(v);
        }
        const shuffledUnseen = diversifyQueue(
            weightedRandomOrder(unseen, promoteStrongOpener),
            recentCreatorsInit,
            recentDishesInit
        );

        // Ensure first slide on a fresh open is a popular, high-satisfaction recipe-linked unseen clip from a non-repeated creator
        if (promoteStrongOpener && shuffledUnseen.length > 1) {
            const latestRecentCreators = recentSessionCreators.slice(-3);
            const openerScore = (v) => getPopularityBoost(v, true) + (Array.isArray(v.recipe_notes) && v.recipe_notes.length >= 2 ? 0.08 : 0);
            const openerNeedsUpgrade = !shuffledUnseen[0].recipe_url || latestRecentCreators.includes(shuffledUnseen[0].creator);
            const currentScore = openerScore(shuffledUnseen[0]);
            const candidateWindow = shuffledUnseen.slice(1, 16);
            let bestIdx = -1;
            let bestScore = openerNeedsUpgrade ? -Infinity : currentScore + 0.12;
            for (let i = 0; i < candidateWindow.length; i++) {
                const cand = candidateWindow[i];
                if (!cand.recipe_url || latestRecentCreators.includes(cand.creator) || getTasteBoost(cand) < -0.08) continue;
                const candScore = openerScore(cand);
                if (candScore > bestScore) {
                    bestScore = candScore;
                    bestIdx = i;
                }
            }
            if (bestIdx >= 0) {
                const [opener] = shuffledUnseen.splice(bestIdx + 1, 1);
                shuffledUnseen.unshift(opener);
            }
        }

        const tailCreators = shuffledUnseen.length
            ? shuffledUnseen.slice(-CREATOR_COOLDOWN).map((v) => v.creator)
            : recentCreatorsInit;
        const tailDishes = shuffledUnseen.length
            ? shuffledUnseen.slice(-2).map((v) => detectDishBucket(v))
            : recentDishesInit;
        const orderedSeen = diversifyQueue(orderSeenFallback(seen), tailCreators, tailDishes);
        return [...shuffledUnseen, ...orderedSeen];
    }

    // Live mid-session adaptation: silently re-ranks ONLY unrendered upcoming slides (zero DOM/player jank)
    function rerankUpcomingQueue() {
        const startIdx = Math.max(renderedCount, activeIndex + 3);
        if (startIdx >= filteredVideos.length - 1) return;
        const head = filteredVideos.slice(0, startIdx);
        const tail = filteredVideos.slice(startIdx);
        const recentCreators = head.slice(-CREATOR_COOLDOWN).map((v) => v.creator);
        const recentDishes = head.slice(-2).map((v) => detectDishBucket(v));
        const rerankedTail = buildRandomizedQueue(tail, recentCreators, recentDishes, false);
        filteredVideos.splice(startIdx, tail.length, ...rerankedTail);
    }

    function getVerticalPosterUrl(videoId, video) {
        if (video && video.no_oar2) {
            return video.thumb || `https://i.ytimg.com/vi/${encodeURIComponent(videoId)}/hqdefault.jpg`;
        }
        return `https://i.ytimg.com/vi/${encodeURIComponent(videoId)}/oar2.jpg`;
    }

    // ---- Unified Saved Recipes & Meal Plan Storage (same keys & schemas as app.js) ----
    function getVideoSaveLink(video) {
        return video.recipe_url || `https://www.youtube.com/shorts/${video.id}`;
    }

    // ---- Trending Video Signal Tracking (Supabase recipe_interactions + Instant Local Boost) ----
    const WATCH_TRACKED_KEY = 'sv_tracked_events';
    const WATCH_LOCAL_TRENDS_KEY = 'sv_video_trending_local_v1';
    const WATCH_TRENDING_POINTS = {
        watch_complete_xs: 1.5, // < 15s (lowest points of any real event)
        watch_complete_s: 2,    // 15s - 29s
        watch_complete: 3,      // legacy / unknown duration fallback
        watch_complete_m: 3,    // 30s - 44s
        watch_complete_l: 4,    // 45s - 59s
        watch_recipe_click: 4.5,// Watch -> Full Recipe conversion
        watch_complete_60: 5,   // 60s - 89s (1 min+ full watch)
        watch_complete_90: 5.5, // 90s+ (capped at 5.5; stays below Save/Meal Plan/Share)
        watch_save: 6,          // Bookmark from Watch
        meal_plan: 7,           // Manual Meal Plan add
        watch_share: 7.5,       // Share from Watch
    };

    // Unattended / walked-away phone safeguards:
    // - Pause playback automatically after 2 unattended loops or 3 minutes with no interaction
    // - Refuse watch completion credit when idle or on an untouched muted cold-start autoplay
    const IDLE_WATCH_CREDIT_MS = 180000;
    const IDLE_AUTO_PAUSE_MS = 180000;
    const MAX_UNATTENDED_LOOPS = 2;
    let lastUserActivityAt = Date.now();
    let hasUserInteracted = false;

    function markUserActivity() {
        lastUserActivityAt = Date.now();
        hasUserInteracted = true;
        if (activeViewState) {
            activeViewState.unattendedLoops = 0;
        }
    }

    function isUserActiveForWatchCredit() {
        if (document.hidden) return false;
        if (Date.now() - lastUserActivityAt > IDLE_WATCH_CREDIT_MS) return false;
        if (!hasUserInteracted && !effectiveShouldUnmute()) return false;
        if (activeViewState && (activeViewState.unattendedLoops || 0) >= 1) return false;
        return true;
    }

    function pauseForInactivity(slide) {
        pauseActivePlayer();
        if (slide) {
            slide.classList.add('is-paused');
            const indicator = slide.querySelector('.watch-play-indicator');
            if (indicator) indicator.innerHTML = ICON_PLAY;
        }
        showToast('Paused while away — tap to resume');
    }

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

    function getWatchCompleteAction(durationSec) {
        const d = Number(durationSec) || 0;
        if (d <= 0) return 'watch_complete';
        if (d < 15) return 'watch_complete_xs';
        if (d < 30) return 'watch_complete_s';
        if (d < 45) return 'watch_complete_m';
        if (d < 60) return 'watch_complete_l';
        if (d < 90) return 'watch_complete_60';
        return 'watch_complete_90';
    }

    function getMinRealWatchMs(durationSec) {
        const d = Number(durationSec) || 0;
        if (d <= 0) return 4000;
        // Require >=60% real playback time (with a proportional floor for very short clips, capped at 90s)
        return Math.min(Math.max(Math.min(3000, d * 700), d * 600), 90000);
    }

    function getCompletionTasteDeltas(durationSec) {
        const d = Number(durationSec) || 0;
        if (d > 0 && d < 15) return [0.08, 0.05];
        if (d > 0 && d < 30) return [0.12, 0.08];
        if (d >= 60) return [0.22, 0.14];
        if (d >= 45) return [0.18, 0.11];
        return [0.15, 0.09];
    }

    function trackWatchTrendingInteraction(video, action) {
        if (!video || !video.id || !action) return;
        const pts = WATCH_TRENDING_POINTS[action];
        if (!pts) return;
        const link = getVideoSaveLink(video);
        const family = getTrendingActionFamily(action);
        const normLink = normalizeTrendingTrackUrl(link);
        const eventKey = `${family}|${normLink}`;
        const legacyKey = `${action}|${link}`;
        const legacyFamilyRawKey = `${family}|${link}`;

        try {
            const rawTracked = localStorage.getItem(WATCH_TRACKED_KEY);
            const trackedList = rawTracked ? JSON.parse(rawTracked) : [];
            const safeList = Array.isArray(trackedList) ? trackedList : [];
            if (
                safeList.includes(eventKey) ||
                safeList.includes(legacyKey) ||
                safeList.includes(legacyFamilyRawKey)
            ) {
                return;
            }

            const nativeCfg = window.SearchVegNative || {};
            const sbUrl = nativeCfg.SUPABASE_URL || 'https://nwxnbqtipgygryqinexu.supabase.co';
            const sbKey = nativeCfg.SUPABASE_ANON_KEY ||
                'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im53eG5icXRpcGd5Z3J5cWluZXh1Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzM5NDI4MzcsImV4cCI6MjA4OTUxODgzN30.X4-KaumMxKBQqziYT7SY4N3EP9ZoHM4VFqj6jVW7Da0';

            fetch(`${sbUrl}/rest/v1/recipe_interactions`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    apikey: sbKey,
                    Authorization: `Bearer ${sbKey}`,
                },
                body: JSON.stringify({ link, action }),
            }).catch(() => {});

            safeList.push(eventKey);
            localStorage.setItem(WATCH_TRACKED_KEY, JSON.stringify(safeList.slice(-500)));

            // Record instant local trending signal so Trending tab reflects watched videos immediately
            const rawLocal = localStorage.getItem(WATCH_LOCAL_TRENDS_KEY);
            const localEntries = rawLocal ? JSON.parse(rawLocal) : [];
            const nextLocal = Array.isArray(localEntries) ? localEntries : [];
            nextLocal.push({
                id: video.id,
                link,
                recipe_url: video.recipe_url || '',
                action,
                pts,
                ts: Date.now(),
            });
            localStorage.setItem(WATCH_LOCAL_TRENDS_KEY, JSON.stringify(nextLocal.slice(-80)));
        } catch {}
    }

    function loadSavedMap() {
        try {
            const raw = localStorage.getItem(SAVED_KEY);
            const arr = raw ? JSON.parse(raw) : [];
            savedMap = new Map(arr.filter((r) => r && r.link).map((r) => [r.link, r]));
            // Any Watch video the user explicitly saved has already been viewed
            for (const item of savedMap.values()) {
                if (item && item.video_id && !seenIds.has(item.video_id)) {
                    seenIds.add(item.video_id);
                }
            }
        } catch {
            savedMap = new Map();
        }
        buildSavedRecipeAffinity();
        updateSavedBadge();
    }

    function persistSavedMap() {
        try {
            localStorage.setItem(SAVED_KEY, JSON.stringify(Array.from(savedMap.values())));
        } catch {
            showToast('Storage full — could not save.');
        }
        updateSavedBadge();
    }

    function updateSavedBadge() {
        if (savedCountEl) savedCountEl.textContent = String(savedMap.size);
        window.dispatchEvent(new CustomEvent('sv:saved-changed'));
    }

    function isVideoSaved(video) {
        return savedMap.has(getVideoSaveLink(video));
    }

    function loadMealPlan() {
        try {
            const raw = localStorage.getItem(MEAL_PLAN_KEY);
            const parsed = raw ? JSON.parse(raw) : {};
            PLAN_DAYS.forEach((d) => {
                mealPlan[d] = Array.isArray(parsed[d]) ? parsed[d].slice(0, 4) : [];
            });
        } catch {
            PLAN_DAYS.forEach((d) => {
                mealPlan[d] = [];
            });
        }
    }

    function persistMealPlan() {
        try {
            localStorage.setItem(MEAL_PLAN_KEY, JSON.stringify(mealPlan));
            window.dispatchEvent(new CustomEvent('sv:plan-changed'));
            if (window.svSyncBottomNav) window.svSyncBottomNav();
        } catch {
            showToast('Storage full — could not update meal plan.');
        }
    }

    function isPlannedOnDay(day, link) {
        return (mealPlan[day] || []).some((item) => item && item.link === link);
    }

    function toggleVideoInMealPlan(day, video, matchedRecipe) {
        if (!PLAN_DAYS.includes(day) || !video) return false;
        loadMealPlan();
        const link = (matchedRecipe && matchedRecipe.link) || getVideoSaveLink(video);
        const list = mealPlan[day] || [];
        if (list.some((item) => item && item.link === link)) {
            mealPlan[day] = list.filter((item) => item && item.link !== link);
            persistMealPlan();
            showToast(`Removed from ${day}'s Meal Plan`);
            return false;
        }
        const entry = {
            title: (matchedRecipe && matchedRecipe.title) || video.title,
            link,
            image: (matchedRecipe && matchedRecipe.image) || video.thumb || `https://i.ytimg.com/vi/${video.id}/hqdefault.jpg`,
            blog_name: (matchedRecipe && matchedRecipe.blog_name) || video.creator,
        };
        mealPlan[day] = [...list, entry].slice(0, 4);
        persistMealPlan();
        markActiveEngaged(video, 0.30, 0.18);
        trackWatchTrendingInteraction(video, 'meal_plan');
        showToast(`Added to ${day}'s Meal Plan!`);
        return true;
    }

    function toggleSaveVideo(video, forceSaveOnly = false) {
        if (!video) return false;
        const link = getVideoSaveLink(video);
        const already = savedMap.has(link);
        if (already && forceSaveOnly) {
            return true;
        }
        if (already) {
            savedMap.delete(link);
            persistSavedMap();
            syncSaveButtonsForVideo(video.id, false);
            showToast('Removed from Saved');
            return false;
        }
        const tags = [];
        if (Array.isArray(video.categories)) {
            if (video.categories.includes('protein')) tags.push('Protein');
            if (video.categories.includes('quick')) tags.push('Easy');
        }
        savedMap.set(link, {
            title: video.title,
            link,
            blog_name: video.creator,
            image: video.thumb || `https://i.ytimg.com/vi/${video.id}/hqdefault.jpg`,
            date: video.published || new Date().toISOString(),
            special_tags: tags,
            is_video: true,
            video_id: video.id,
            savedAt: Date.now(),
        });
        persistSavedMap();
        syncSaveButtonsForVideo(video.id, true);
        markActiveEngaged(video, 0.28, 0.18);
        trackWatchTrendingInteraction(video, 'watch_save');
        showToast(video.recipe_url ? 'Recipe saved to your Saved list' : 'Video saved to your Saved list');
        return true;
    }

    function syncSaveButtonsForVideo(videoId, saved) {
        const slide = feedEl.querySelector(`.watch-slide[data-vid="${videoId}"]`);
        if (slide) {
            const btn = slide.querySelector('.js-save-btn');
            if (btn) {
                btn.classList.toggle('is-saved', saved);
                btn.setAttribute('aria-pressed', saved ? 'true' : 'false');
                const circle = btn.querySelector('.watch-action-circle');
                const label = btn.querySelector('.watch-action-label');
                if (circle) circle.innerHTML = saved ? ICON_HEART : ICON_HEART_OUTLINE;
                if (label) label.textContent = saved ? 'Saved' : 'Save';
            }
        }
        if (isPeekOpen && peekVideo && peekVideo.id === videoId && peekBodyEl) {
            const peekSaveBtn = peekBodyEl.querySelector('.js-peek-save-btn');
            if (peekSaveBtn) {
                peekSaveBtn.classList.toggle('is-saved', saved);
                peekSaveBtn.innerHTML = `${saved ? ICON_HEART : ICON_HEART_OUTLINE}<span>${saved ? 'Saved' : 'Save'}</span>`;
            }
        }
    }

    // ---- Theme Toggle (synced with main SearchVeg theme preference) ----
    function initThemeToggle() {
        if (!themeToggleBtn) return;
        const syncIcon = () => {
            const isDark = document.body.classList.contains('dark-mode');
            themeToggleBtn.textContent = isDark ? '☀️' : '🌙';
            themeToggleBtn.setAttribute('aria-label', isDark ? 'Switch site to light mode' : 'Switch site to dark mode');
        };
        syncIcon();
        themeToggleBtn.addEventListener('click', () => {
            const isDark = document.body.classList.toggle('dark-mode');
            localStorage.setItem('theme', isDark ? 'dark' : 'light');
            syncIcon();
            showToast(isDark ? 'Dark mode saved across SearchVeg' : 'Light mode saved across SearchVeg');
        });
    }

    // ---- YouTube IFrame API Loader ----
    function ensureYouTubeApi() {
        if (ytApiReady || ytApiLoading) return;
        if (window.YT && window.YT.Player) {
            ytApiReady = true;
            activateSlide(activeIndex);
            return;
        }
        ytApiLoading = true;
        const prevCb = window.onYouTubeIframeAPIReady;
        window.onYouTubeIframeAPIReady = function () {
            ytApiReady = true;
            ytApiLoading = false;
            if (typeof prevCb === 'function') prevCb();
            activateSlide(activeIndex);
        };
        const tag = document.createElement('script');
        tag.src = 'https://www.youtube.com/iframe_api';
        tag.async = true;
        document.head.appendChild(tag);
    }

    function effectiveShouldUnmute() {
        return userWantsSound && hasUnlockedAudioThisSession;
    }

    function applySoundStateToAllControls() {
        const unmuted = effectiveShouldUnmute();
        for (const slide of slideElements.values()) {
            const btn = slide.querySelector('.js-sound-btn');
            if (btn) {
                btn.classList.toggle('is-active', unmuted);
                btn.classList.toggle('is-muted', !unmuted);
                btn.setAttribute('aria-pressed', unmuted ? 'true' : 'false');
                btn.setAttribute('aria-label', unmuted ? 'Mute video' : 'Unmute video');
                const circle = btn.querySelector('.watch-action-circle');
                const label = btn.querySelector('.watch-action-label');
                if (circle) circle.innerHTML = unmuted ? ICON_SOUND_ON : ICON_SOUND_OFF;
                if (label) label.textContent = unmuted ? 'Sound' : 'Muted';
            }
        }
    }

    function setSoundPreference(wantSound) {
        userWantsSound = Boolean(wantSound);
        if (wantSound) hasUnlockedAudioThisSession = true;
        try {
            localStorage.setItem(UNMUTED_KEY, userWantsSound ? '1' : '0');
        } catch {}
        const entry = mountedPlayers.get(activeIndex);
        if (entry && entry.ready && entry.player) {
            try {
                if (effectiveShouldUnmute()) {
                    entry.player.unMute();
                    entry.player.setVolume(100);
                } else {
                    entry.player.mute();
                }
            } catch {}
        }
        applySoundStateToAllControls();
    }

    // ---- Virtualized Player Lifecycle (Silent Frame-0 Pre-Buffering + Cue-Ahead) ----
    function isDataSaverEnabled() {
        const conn = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
        return Boolean(conn && (conn.saveData || conn.effectiveType === '2g' || conn.effectiveType === 'slow-2g'));
    }

    function destroyPlayerAt(index) {
        const entry = mountedPlayers.get(index);
        if (!entry) return;
        try {
            entry.player.destroy();
        } catch {}
        mountedPlayers.delete(index);
        const slide = slideElements.get(index);
        if (slide) {
            slide.classList.remove('is-playing', 'is-paused');
            const layer = slide.querySelector('.watch-player-layer');
            if (layer) layer.innerHTML = '';
            const bar = slide.querySelector('.watch-progress-fill');
            if (bar) bar.style.width = '0%';
        }
    }

    function destroyAllPlayers() {
        clearTimeout(prewarmTimer);
        clearTimeout(cueAheadTimer);
        clearTimeout(programmaticUnlockTimer);
        programmaticTargetIndex = null;
        for (const idx of Array.from(mountedPlayers.keys())) {
            destroyPlayerAt(idx);
        }
        stopProgressTicker();
    }

    function primeExistingPlayer(index, entry) {
        if (!entry || !entry.ready || !entry.player || entry.primed || index === activeIndex) return;
        if (isDataSaverEnabled()) return;
        entry.mode = 'prime';
        try {
            entry.player.mute();
            entry.player.playVideo();
        } catch {}
    }

    function mountPlayerAt(index, modeOrAutoplay, startSeconds = 0) {
        if (!ytApiReady || index < 0 || index >= filteredVideos.length) return;
        const mode = typeof modeOrAutoplay === 'string'
            ? modeOrAutoplay
            : (modeOrAutoplay ? 'active' : 'prime');
        const shouldAutoplay = mode === 'active';
        const shouldPrime = mode === 'prime' && !isDataSaverEnabled();

        ensureSlidesRenderedThrough(index + 1);
        const video = filteredVideos[index];
        const slide = slideElements.get(index);
        if (!slide || slide.classList.contains('is-error')) return;

        if (mountedPlayers.has(index)) {
            const existing = mountedPlayers.get(index);
            existing.mode = mode;
            if (existing.ready && existing.player) {
                try {
                    if (shouldAutoplay) {
                        if (effectiveShouldUnmute()) {
                            existing.player.unMute();
                            existing.player.setVolume(100);
                        } else {
                            existing.player.mute();
                        }
                        existing.player.playVideo();
                    } else if (shouldPrime && !existing.primed) {
                        existing.player.mute();
                        existing.player.playVideo();
                    } else {
                        existing.player.mute();
                        existing.player.pauseVideo();
                    }
                } catch {}
            }
            return;
        }

        const layer = slide.querySelector('.watch-player-layer');
        if (!layer) return;
        const mountId = `yt-player-${index}-${video.id}`;
        layer.innerHTML = `<div id="${mountId}"></div>`;

        const startMuted = !shouldAutoplay || !effectiveShouldUnmute();
        const entry = { player: null, ready: false, primed: false, mode, videoId: video.id };
        mountedPlayers.set(index, entry);

        try {
            const playerVars = {
                autoplay: shouldAutoplay ? 1 : 0,
                mute: startMuted ? 1 : 0,
                controls: 0,
                playsinline: 1,
                rel: 0,
                modestbranding: 1,
                fs: 0,
                iv_load_policy: 3,
                disablekb: 1,
                start: Math.floor(startSeconds) || 0,
            };
            const curOrigin = window.location && window.location.origin;
            const curHost = (window.location && window.location.hostname) || '';
            if (curOrigin && /^https?:\/\//i.test(curOrigin) && curHost !== 'localhost' && curHost !== '127.0.0.1') {
                playerVars.origin = curOrigin;
            }
            entry.player = new window.YT.Player(mountId, {
                videoId: video.id,
                width: '100%',
                height: '100%',
                playerVars,
                events: {
                    onReady: (ev) => {
                        entry.ready = true;
                        try {
                            const iframe = ev.target && typeof ev.target.getIframe === 'function' ? ev.target.getIframe() : null;
                            if (iframe) iframe.setAttribute('referrerpolicy', 'strict-origin-when-cross-origin');
                        } catch {}
                        if (index === activeIndex && !isPeekOpen) {
                            try {
                                if (effectiveShouldUnmute()) {
                                    ev.target.unMute();
                                    ev.target.setVolume(100);
                                } else {
                                    ev.target.mute();
                                }
                                ev.target.playVideo();
                            } catch {}
                        } else if (index === activeIndex + 1 && entry.mode === 'prime' && !entry.primed && !isDataSaverEnabled()) {
                            // Silently fetch & decode frame 0 offscreen, then immediately pause at 0:00 in onStateChange
                            try {
                                ev.target.mute();
                                ev.target.playVideo();
                            } catch {}
                        } else {
                            try {
                                ev.target.mute();
                                ev.target.pauseVideo();
                            } catch {}
                        }
                    },
                    onStateChange: (ev) => {
                        if (index !== activeIndex) {
                            if (ev.data === window.YT.PlayerState.PLAYING) {
                                try {
                                    ev.target.mute();
                                    ev.target.pauseVideo();
                                    if (!entry.primed) {
                                        entry.primed = true;
                                        ev.target.seekTo(0, true);
                                        if (index === activeIndex + 1) {
                                            scheduleCueAhead(activeIndex + 2);
                                        }
                                    }
                                } catch {}
                            }
                            return;
                        }
                        if (ev.data === window.YT.PlayerState.PLAYING) {
                            entry.primed = true;
                            slide.classList.add('is-playing');
                            slide.classList.remove('is-paused');
                            if (typeof resolveFirstVideoPlaying === 'function') {
                                resolveFirstVideoPlaying();
                            }
                            if (activeViewState && activeViewState.index === index && !activeViewState.playStartedAt) {
                                activeViewState.playStartedAt = Date.now();
                            }
                            startProgressTicker();
                            // Active clip is rolling — immediately start pre-buffering next clip with zero bandwidth contention
                            schedulePrewarmNext(activeIndex + 1, 40);
                        } else if (ev.data === window.YT.PlayerState.PAUSED) {
                            slide.classList.add('is-paused');
                            stopProgressTicker();
                        } else if (ev.data === window.YT.PlayerState.ENDED) {
                            let shouldPauseForIdle = document.hidden || (Date.now() - lastUserActivityAt > IDLE_AUTO_PAUSE_MS);
                            if (activeViewState && activeViewState.index === index) {
                                let endedDur = activeViewState.durationSec || 0;
                                if (!(endedDur > 0)) {
                                    try {
                                        endedDur = ev.target.getDuration() || 0;
                                    } catch {}
                                }
                                if (endedDur > 0) activeViewState.durationSec = endedDur;
                                const userActive = isUserActiveForWatchCredit();
                                if (!activeViewState.completed && userActive) {
                                    activeViewState.completed = true;
                                    consecutiveFastSkips = 0;
                                    const [cDelta, catDelta] = getCompletionTasteDeltas(endedDur);
                                    recordTasteSignal(activeViewState.video, cDelta, catDelta, { rerankNow: true });
                                }
                                const minRealWatchMs = getMinRealWatchMs(endedDur);
                                if (userActive && !activeViewState.trendingCompleted && (activeViewState.watchedMs || 0) >= minRealWatchMs) {
                                    activeViewState.trendingCompleted = true;
                                    trackWatchTrendingInteraction(activeViewState.video, getWatchCompleteAction(endedDur));
                                }
                                activeViewState.unattendedLoops = (activeViewState.unattendedLoops || 0) + 1;
                                if (activeViewState.unattendedLoops >= MAX_UNATTENDED_LOOPS) {
                                    shouldPauseForIdle = true;
                                }
                            }
                            if (shouldPauseForIdle) {
                                pauseForInactivity(slide);
                            } else {
                                try {
                                    ev.target.seekTo(0, true);
                                    ev.target.playVideo();
                                } catch {}
                            }
                        }
                    },
                    onError: () => {
                        slide.classList.add('is-error');
                        slide.classList.remove('is-playing', 'is-paused');
                        if (index === activeIndex && typeof resolveFirstVideoPlaying === 'function') {
                            resolveFirstVideoPlaying();
                        }
                        destroyPlayerAt(index);
                    },
                },
            });
        } catch {
            slide.classList.add('is-error');
            mountedPlayers.delete(index);
        }
    }

    function schedulePrewarmNext(nextIndex, delayMs = 600) {
        clearTimeout(prewarmTimer);
        if (!ytApiReady || nextIndex < 0 || nextIndex >= filteredVideos.length) return;
        prewarmTimer = setTimeout(() => {
            if (nextIndex !== activeIndex + 1) return;
            preloadPoster(activeIndex + 2);
            preloadPoster(activeIndex + 3);
            const existing = mountedPlayers.get(nextIndex);
            if (!existing) {
                mountPlayerAt(nextIndex, isDataSaverEnabled() ? 'cue' : 'prime');
            } else if (!existing.primed && !isDataSaverEnabled()) {
                primeExistingPlayer(nextIndex, existing);
            } else if (existing.primed) {
                scheduleCueAhead(activeIndex + 2);
            }
        }, delayMs);
    }

    function scheduleCueAhead(targetIndex) {
        clearTimeout(cueAheadTimer);
        if (!ytApiReady || isDataSaverEnabled() || targetIndex < 0 || targetIndex >= filteredVideos.length) return;
        cueAheadTimer = setTimeout(() => {
            if (targetIndex !== activeIndex + 2) return;
            if (!mountedPlayers.has(targetIndex)) {
                mountPlayerAt(targetIndex, 'cue');
            }
        }, 160);
    }

    function preloadPoster(index) {
        if (index < 0 || index >= filteredVideos.length) return;
        const v = filteredVideos[index];
        if (!v || !v.id) return;
        const img = new Image();
        img.src = getVerticalPosterUrl(v.id, v);
    }

    function activateSlide(index) {
        if (index < 0 || index >= filteredVideos.length) return;
        const video = filteredVideos[index];
        if (activeViewState && activeViewState.video && activeViewState.video.id !== video.id) {
            flushPreviousViewSignal();
        }
        if (!activeViewState || activeViewState.index !== index || !activeViewState.video || activeViewState.video.id !== video.id) {
            activeViewState = {
                video,
                index,
                playStartedAt: 0,
                watchedMs: 0,
                durationSec: 0,
                lastTickAt: 0,
                unattendedLoops: 0,
                engaged: false,
                completed: false,
                trendingCompleted: false,
            };
        }

        activeIndex = index;
        clearTimeout(cueAheadTimer);

        // Render additional slides lazily before user reaches the rendered frontier
        ensureSlidesRenderedThrough(activeIndex + RENDER_LOOKAHEAD);

        markSeen(video.id, video.creator);
        updateCounterAndSteppers();
        syncUrlForVideo(video);

        // Enforce tight virtualized window [active - 1, active + 2] (max 4 iframes; only 1 active playing)
        for (const [idx, entry] of Array.from(mountedPlayers.entries())) {
            if (idx < activeIndex - 1 || idx > activeIndex + 2) {
                destroyPlayerAt(idx);
            } else if (idx !== activeIndex && entry.ready && entry.player) {
                try {
                    entry.player.pauseVideo();
                    entry.player.mute();
                } catch {}
                const s = slideElements.get(idx);
                if (s) s.classList.remove('is-playing', 'is-paused');
            }
        }

        // Mount & play active slide (near-instant when already silently primed!)
        mountPlayerAt(activeIndex, !isPeekOpen ? 'active' : 'cue');

        // Fallback timer to start pre-buffering next slide (also accelerated to 40ms once active fires PLAYING).
        // Keep Slide 0 uncontested longer on cold 5G start so Slide 1 does not steal first-frame bandwidth.
        const activeEntry = mountedPlayers.get(activeIndex);
        const isColdInitialSlide = activeIndex === 0 && (!activeEntry || !activeEntry.primed);
        schedulePrewarmNext(activeIndex + 1, isColdInitialSlide ? 2400 : 600);

        // Preload immediate next poster; +2 and +3 wait for prewarm after active playback starts
        preloadPoster(activeIndex + 1);
    }

    function startProgressTicker() {
        stopProgressTicker();
        if (activeViewState && activeViewState.index === activeIndex) {
            activeViewState.lastTickAt = Date.now();
        }
        progressTimer = setInterval(() => {
            if (isScrubbing || document.hidden) {
                if (document.hidden && activeViewState && activeViewState.index === activeIndex) {
                    activeViewState.lastTickAt = 0;
                }
                return;
            }
            const now = Date.now();
            if (now - lastUserActivityAt > IDLE_AUTO_PAUSE_MS) {
                pauseForInactivity(slideElements.get(activeIndex));
                return;
            }
            const entry = mountedPlayers.get(activeIndex);
            if (!entry || !entry.ready || !entry.player) return;
            try {
                const dur = entry.player.getDuration();
                const cur = entry.player.getCurrentTime();
                if (activeViewState && activeViewState.index === activeIndex) {
                    if (activeViewState.lastTickAt > 0 && now - lastUserActivityAt <= IDLE_WATCH_CREDIT_MS) {
                        const dt = now - activeViewState.lastTickAt;
                        if (dt > 0 && dt <= 1000) {
                            activeViewState.watchedMs = (activeViewState.watchedMs || 0) + dt;
                        }
                    }
                    activeViewState.lastTickAt = now;
                }
                if (dur > 0) {
                    if (activeViewState && activeViewState.index === activeIndex) {
                        activeViewState.durationSec = dur;
                    }
                    const pct = Math.min(100, Math.max(0, (cur / dur) * 100));
                    const slide = slideElements.get(activeIndex);
                    const bar = slide && slide.querySelector('.watch-progress-fill');
                    if (bar) bar.style.width = `${pct.toFixed(1)}%`;
                    const userActive = isUserActiveForWatchCredit();
                    if (pct >= 75 && userActive && activeViewState && activeViewState.index === activeIndex && !activeViewState.completed) {
                        activeViewState.completed = true;
                        consecutiveFastSkips = 0;
                        const [cDelta, catDelta] = getCompletionTasteDeltas(dur);
                        recordTasteSignal(activeViewState.video, cDelta, catDelta, { rerankNow: true });
                    }
                    // Length-weighted 85% completion + anti-scrub real playback + active presence guard for Trending score
                    const minRealWatchMs = getMinRealWatchMs(dur);
                    if (
                        pct >= 85 &&
                        userActive &&
                        activeViewState &&
                        activeViewState.index === activeIndex &&
                        !activeViewState.trendingCompleted &&
                        (activeViewState.watchedMs || 0) >= minRealWatchMs
                    ) {
                        activeViewState.trendingCompleted = true;
                        trackWatchTrendingInteraction(activeViewState.video, getWatchCompleteAction(dur));
                    }
                }
            } catch {}
        }, 200);
    }

    function stopProgressTicker() {
        if (activeViewState) {
            activeViewState.lastTickAt = 0;
        }
        if (progressTimer) {
            clearInterval(progressTimer);
            progressTimer = null;
        }
    }

    function seekActiveBy(deltaSeconds) {
        const entry = mountedPlayers.get(activeIndex);
        if (!entry || !entry.ready || !entry.player) return;
        try {
            const dur = entry.player.getDuration() || 0;
            const cur = entry.player.getCurrentTime() || 0;
            if (dur <= 0) return;
            const target = Math.max(0, Math.min(dur - 0.25, cur + deltaSeconds));
            entry.player.seekTo(target, true);
            const pct = Math.min(100, Math.max(0, (target / dur) * 100));
            const slide = slideElements.get(activeIndex);
            const bar = slide && slide.querySelector('.watch-progress-fill');
            if (bar) bar.style.width = `${pct.toFixed(1)}%`;
            const sign = deltaSeconds > 0 ? `+${deltaSeconds}s` : `${deltaSeconds}s`;
            showToast(`${sign} · ${formatTimeSec(target)} / ${formatTimeSec(dur)}`);
        } catch {}
    }

    function togglePlayPause(index) {
        const entry = mountedPlayers.get(index);
        const slide = slideElements.get(index);
        if (!slide) return;
        if (!entry || !entry.ready || !entry.player) {
            mountPlayerAt(index, true);
            return;
        }
        try {
            const state = entry.player.getPlayerState();
            const indicator = slide.querySelector('.watch-play-indicator');
            if (state === window.YT.PlayerState.PLAYING) {
                entry.player.pauseVideo();
                slide.classList.add('is-paused');
                if (indicator) indicator.innerHTML = ICON_PLAY;
            } else {
                if (effectiveShouldUnmute()) {
                    entry.player.unMute();
                    entry.player.setVolume(100);
                }
                entry.player.playVideo();
                slide.classList.remove('is-paused');
                if (indicator) {
                    indicator.innerHTML = ICON_PAUSE;
                    indicator.classList.add('flash');
                    setTimeout(() => indicator.classList.remove('flash'), 340);
                }
            }
        } catch {}
    }

    function pauseActivePlayer() {
        const entry = mountedPlayers.get(activeIndex);
        let wasPlaying = false;
        if (entry && entry.ready && entry.player) {
            try {
                wasPlaying = entry.player.getPlayerState() === window.YT.PlayerState.PLAYING;
                entry.player.pauseVideo();
            } catch {}
        }
        stopProgressTicker();
        return wasPlaying;
    }

    function resumeActivePlayer() {
        const entry = mountedPlayers.get(activeIndex);
        if (entry && entry.ready && entry.player) {
            try {
                if (effectiveShouldUnmute()) {
                    entry.player.unMute();
                    entry.player.setVolume(100);
                }
                entry.player.playVideo();
            } catch {}
        }
    }

    const PROMO_NOTE_NOISE_RE = /^(?:\*+|={3,}|-{3,}|★\s*website|✨\s*website|\*camera|\*lens|\*lighting|\*tripod|➡️\s*(?:vedge|vegan\b|organic greens|complement\b|daily greens)|ad-free and early access|bonus recipes and videos|our favorite non-toxic|the best aprons|our \$\d+ |cameras and products|video edited by|p\.?o\.?\s*box\b|portland,\s*or\b|for all business:|📚\s*books|rachel ama’s|rachel ama's|(?:recipes|jasmine|chris)$|@[\w.]+$)/i;
    const RECIPE_UNIT_RE = /\b\d+(?:\.\d+|\/\d+)?\s*(?:cups?|c\.|tbsp|tablespoons?|tsp|teaspoons?|oz|ounces?|lbs?|pounds?|g|grams?|kg|ml|liters?|l|cloves?|cans?|packages?|pkgs?|bricks?|bunches?|stalks?|heads?|sprigs?|pinch(?:es)?|dash(?:es)?|handfuls?|slices?|pieces?|sheets?|drops?|sticks?|bars?)\b/i;
    const RECIPE_HEADER_OR_STEP_RE = /^(?:ingredients?|instructions?|directions?|method|preparation|for\s+the\s+[\w\s]+|\d+[.)]\s+\S+)/i;
    const FRACTION_RE = /(?:^|\s)[½⅓⅔¼¾⅛⅜⅝⅞]\s*[a-zA-Z]/;
    const QUANTITY_ITEM_RE = /^\s*(?:[-•▪️✔️✅]\s*)?(?:\d+(?:\s*-\s*\d+)?|[½⅓⅔¼¾⅛⅜⅝⅞]|one|two|half\s+a|a\s+pinch\s+of|dash\s+of)\s+[a-zA-Z]/i;
    const PREP_STYLE_RE = /,\s*(?:diced|chopped|minced|sliced|peeled|drained|thawed|finely|roughly|to taste)\b|\b(?:to taste|baked at|preheat|simmer|whisk together|divided)\b/i;
    const ING_HEADER_RE = /^(?:ingredients?|method|instructions?|directions?)\s*:?$/i;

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

    function getHostnameDisplay(urlStr) {
        try {
            return new URL(urlStr).hostname.replace(/^www\./i, '');
        } catch {
            return '';
        }
    }

    // ---- In-Player Recipe Peek Drawer ----
    function renderPeekContent(video, data) {
        if (!peekBodyEl || !video) return;
        loadMealPlan();
        const recipe = data && data.recipe;
        const similar = (data && Array.isArray(data.similar)) ? data.similar : [];
        const rawNotes = (data && data.video && Array.isArray(data.video.recipe_notes) && data.video.recipe_notes.length)
            ? data.video.recipe_notes
            : (Array.isArray(video.recipe_notes) ? video.recipe_notes : []);
        const cleanNotes = rawNotes.map((s) => String(s || '').trim()).filter((ln) => ln && !PROMO_NOTE_NOISE_RE.test(ln));
        const notesHasRecipe = Boolean((data && data.video && data.video.notes_has_recipe) || notesContainRecipe(rawNotes));
        const notes = notesHasRecipe ? [] : cleanNotes;
        const ings = (recipe && Array.isArray(recipe.ing)) ? recipe.ing : [];
        const tags = (recipe && Array.isArray(recipe.special_tags)) ? recipe.special_tags : [];

        const creatorWebsite = (data && data.video && data.video.creator_website) || '';
        const primaryUrl = (recipe && recipe.link) || video.recipe_url || creatorWebsite || `https://www.youtube.com/shorts/${video.id}`;
        const hasWrittenRecipe = Boolean((recipe && recipe.link) || video.recipe_url);
        const hasCreatorSite = Boolean(hasWrittenRecipe || creatorWebsite);
        const siteHost = getHostnameDisplay(primaryUrl);
        const saved = isVideoSaved(video);
        const planLink = primaryUrl;

        const dayButtonsHtml = PLAN_DAYS.map((day) => {
            const planned = isPlannedOnDay(day, planLink);
            return `<button type="button" class="watch-peek-day-btn js-peek-day ${planned ? 'is-planned' : ''}" data-day="${day}" aria-pressed="${planned ? 'true' : 'false'}">${planned ? '✓ ' : ''}${day}</button>`;
        }).join('');

        let detailsHtml = '';
        if (ings.length > 0) {
            detailsHtml += `
                <section class="watch-peek-section">
                    <h3 class="watch-peek-label">Key Ingredients (${ings.length})</h3>
                    <div class="watch-peek-ing-grid">
                        ${ings.map((ing) => `<span class="watch-peek-ing-chip">${esc(ing)}</span>`).join('')}
                    </div>
                </section>
            `;
        }
        if (notesHasRecipe) {
            const siteLabel = siteHost || `${video.creator}'s website`;
            detailsHtml += `
                <section class="watch-peek-section">
                    <h3 class="watch-peek-label">Full Recipe on Creator’s Website</h3>
                    <div class="watch-peek-notice">
                        <p>
                            ${hasCreatorSite
                                ? `${esc(video.creator)} shared this recipe in their video notes—please visit their website (${esc(siteLabel)}) to view the full ingredients and instructions.`
                                : `${esc(video.creator)} shared this recipe in their video notes—watch their video on YouTube or visit their channel to view the full ingredients and instructions.`}
                        </p>
                        ${hasCreatorSite
                            ? `<a href="${esc(primaryUrl)}" target="_blank" rel="noopener noreferrer" class="watch-peek-notice-link js-peek-primary-link">Visit ${esc(siteLabel)} ↗</a>`
                            : (video.creator_slug
                                ? `<a href="/creators/${esc(video.creator_slug)}/" class="watch-peek-notice-link">See ${esc(video.creator)} on SearchVeg →</a>`
                                : `<a href="https://www.youtube.com/shorts/${esc(video.id)}" target="_blank" rel="noopener noreferrer" class="watch-peek-notice-link">Watch on YouTube ↗</a>`)}
                    </div>
                </section>
            `;
        } else if (notes.length > 0) {
            detailsHtml += `
                <section class="watch-peek-section">
                    <h3 class="watch-peek-label">Creator Recipe Notes</h3>
                    <ul class="watch-peek-notes">
                        ${notes.map((line) => `<li>${esc(line)}</li>`).join('')}
                    </ul>
                </section>
            `;
        }
        if (!ings.length && !notes.length && !notesHasRecipe) {
            detailsHtml += `
                <section class="watch-peek-section">
                    <h3 class="watch-peek-label">Recipe Details</h3>
                    <p class="watch-peek-empty">
                        ${hasWrittenRecipe
                            ? `Open the full written recipe on ${esc(siteHost || `${video.creator}'s website`)} below for exact measurements and step-by-step instructions.`
                            : (hasCreatorSite
                                ? `Visit ${esc(video.creator)}’s website (${esc(siteHost)}) or explore similar written vegan recipes below.`
                                : 'This Short doesn’t link to a written post—explore similar written vegan recipes below or check the creator’s page.')}
                    </p>
                </section>
            `;
        }

        let similarHtml = '';
        if (similar.length > 0) {
            similarHtml = `
                <section class="watch-peek-section">
                    <div class="watch-peek-section-head">
                        <h3 class="watch-peek-label">Similar Written Vegan Recipes</h3>
                        <a href="/?similar=${encodeURIComponent(video.id)}" class="watch-peek-sublink">See all similar →</a>
                    </div>
                    <div class="watch-peek-similar-list">
                        ${similar.map((r) => `
                            <a href="${esc(r.link)}" target="_blank" rel="noopener noreferrer" class="watch-peek-similar-card">
                                <img src="${esc(r.image || '/default.png')}" alt="${esc(r.title)}" class="watch-peek-similar-img" loading="lazy" decoding="async">
                                <span class="watch-peek-similar-meta">
                                    <span class="watch-peek-similar-title">${esc(r.title)}</span>
                                    <span class="watch-peek-similar-sub">${esc(r.blog_name)}${r.similar_reason ? ' · ' + esc(r.similar_reason) : ''}</span>
                                </span>
                            </a>
                        `).join('')}
                    </div>
                </section>
            `;
        }

        const primaryBtnLabel = hasWrittenRecipe
            ? 'Open Written Recipe'
            : (creatorWebsite ? `Visit ${siteHost || 'Creator Website'}` : 'Watch on YouTube');

        peekBodyEl.innerHTML = `
            <div class="watch-peek-actions">
                <a href="${esc(primaryUrl)}" target="_blank" rel="noopener noreferrer" class="watch-peek-btn primary js-peek-primary-link">
                    <span>${esc(primaryBtnLabel)}</span>
                    ${ICON_EXT}
                </a>
                <button type="button" class="watch-peek-btn js-peek-save-btn ${saved ? 'is-saved' : ''}">
                    ${saved ? ICON_HEART : ICON_HEART_OUTLINE}
                    <span>${saved ? 'Saved' : 'Save'}</span>
                </button>
                ${video.creator_slug ? `<a href="/creators/${esc(video.creator_slug)}/" class="watch-peek-btn">More from this creator →</a>` : ''}
            </div>

            ${tags.length > 0 ? `<div class="watch-peek-tags">${tags.map((t) => `<span class="watch-peek-tag">${esc(t)}</span>`).join('')}</div>` : ''}

            <section class="watch-peek-section">
                <div class="watch-peek-section-head">
                    <h3 class="watch-peek-label">Add to Weekly Meal Plan</h3>
                    <a href="/?view=plan" class="watch-peek-sublink">Open Planner →</a>
                </div>
                <div class="watch-peek-days">${dayButtonsHtml}</div>
            </section>

            ${detailsHtml}
            ${similarHtml}
        `;

        peekBodyEl.querySelectorAll('.js-peek-primary-link').forEach((primaryLink) => {
            primaryLink.addEventListener('click', () => {
                markActiveEngaged(video, 0.22, 0.12);
                trackWatchTrendingInteraction(video, 'watch_recipe_click');
            });
        });

        const saveBtn = peekBodyEl.querySelector('.js-peek-save-btn');
        if (saveBtn) {
            saveBtn.addEventListener('click', () => {
                toggleSaveVideo(video, false);
            });
        }

        peekBodyEl.querySelectorAll('.js-peek-day').forEach((btn) => {
            btn.addEventListener('click', () => {
                const day = btn.dataset.day;
                const planned = toggleVideoInMealPlan(day, video, recipe);
                btn.classList.toggle('is-planned', planned);
                btn.setAttribute('aria-pressed', planned ? 'true' : 'false');
                btn.textContent = `${planned ? '✓ ' : ''}${day}`;
            });
        });
    }

    async function openRecipePeek(video) {
        if (!video || !peekOverlay || !peekBodyEl) return;
        markActiveEngaged(video, 0.16, 0.10);
        peekVideo = video;
        isPeekOpen = true;
        peekWasPlaying = pauseActivePlayer();

        if (peekCreatorEl) peekCreatorEl.textContent = `${video.creator} · Recipe Peek`;
        if (peekTitleEl) peekTitleEl.textContent = video.title;

        peekOverlay.classList.add('open');
        peekOverlay.setAttribute('aria-hidden', 'false');

        if (peekCache.has(video.id)) {
            renderPeekContent(video, peekCache.get(video.id));
            return;
        }

        peekBodyEl.innerHTML = `
            <div class="watch-peek-loading">
                <div class="watch-spinner" aria-hidden="true"></div>
                <span>Loading ingredients &amp; similar vegan recipes…</span>
            </div>
        `;

        try {
            const nativeBridge = window.SearchVegNative;
            const peekApiUrl = nativeBridge && typeof nativeBridge.buildApiUrl === 'function'
                ? nativeBridge.buildApiUrl(`/api/watch/peek?id=${encodeURIComponent(video.id)}&limit=4`)
                : `/api/watch/peek?id=${encodeURIComponent(video.id)}&limit=4`;
            if (!peekApiUrl) {
                const localPayload = { video, recipe: null, similar: [] };
                peekCache.set(video.id, localPayload);
                if (isPeekOpen && peekVideo && peekVideo.id === video.id) {
                    renderPeekContent(video, localPayload);
                }
                return;
            }
            const fetcher = nativeBridge && typeof nativeBridge.fetchWithTimeout === 'function'
                ? (u) => nativeBridge.fetchWithTimeout(u, undefined, 9000)
                : fetch;
            const resp = await fetcher(peekApiUrl);
            if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
            const data = await resp.json();
            peekCache.set(video.id, data);
            if (isPeekOpen && peekVideo && peekVideo.id === video.id) {
                renderPeekContent(video, data);
            }
        } catch {
            if (isPeekOpen && peekVideo && peekVideo.id === video.id) {
                renderPeekContent(video, { video, recipe: null, similar: [] });
            }
        }
    }

    function closeRecipePeek() {
        if (!isPeekOpen || !peekOverlay) return;
        isPeekOpen = false;
        peekOverlay.classList.remove('open');
        peekOverlay.setAttribute('aria-hidden', 'true');
        if (peekWasPlaying) {
            resumeActivePlayer();
        }
        peekWasPlaying = false;
    }

    // ---- URL Deep-Linking & Share (Clean Keyword Slugs + Category Paths) ----
    const WATCH_CAT_TO_PATH = {
        all: '/watch/',
        meal: '/watch/meals/',
        sweet: '/watch/desserts/',
        protein: '/watch/high-protein/',
        quick: '/watch/quick/',
        travel: '/watch/travel/',
    };
    const WATCH_PATH_TO_CAT = {
        meals: 'meal',
        desserts: 'sweet',
        sweets: 'sweet',
        'high-protein': 'protein',
        quick: 'quick',
        travel: 'travel',
    };
    const WATCH_TOPIC_META = {
        tofu: { label: 'Tofu Shorts', keywords: ['tofu'] },
        pasta: { label: 'Pasta & Noodle Shorts', keywords: ['pasta', 'noodle', 'spaghetti', 'mac', 'gnocchi', 'lasagna', 'ravioli'] },
        asian: { label: 'Asian Vegan Shorts', keywords: ['ramen', 'noodle', 'stir fry', 'dumpling', 'kimchi', 'gochujang', 'sesame', 'teriyaki', 'thai', 'miso', 'tofu', 'korean', 'sushi', 'fried rice'] },
        mexican: { label: 'Mexican Vegan Shorts', keywords: ['taco', 'burrito', 'quesadilla', 'salsa', 'guac', 'enchilada', 'chipotle', 'fajita', 'nacho'] },
        soup: { label: 'Soup & Stew Shorts', keywords: ['soup', 'stew', 'chili', 'ramen', 'broth', 'chowder'] },
        salad: { label: 'Salad & Bowl Shorts', keywords: ['salad', 'slaw', 'bowl'] },
        chocolate: { label: 'Chocolate & Baking Shorts', keywords: ['chocolate', 'brownie', 'cocoa', 'fudge', 'truffle', 'tiramisu', 'cookie'] },
        potato: { label: 'Potato Recipe Shorts', keywords: ['potato', 'fries', 'gnocchi', 'hashbrown'] },
        chickpea: { label: 'Chickpea Recipe Shorts', keywords: ['chickpea', 'hummus', 'falafel'] },
        curry: { label: 'Vegan Curry Shorts', keywords: ['curry', 'dal', 'masala', 'tikka', 'korma', 'thai'] },
    };

    function getVideoSlug(video) {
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

    function parseWatchPathRoute() {
        const pathname = window.location.pathname || '/watch/';
        const match = pathname.match(/^\/watch\/([^/?#]+)\/?$/);
        if (!match) return { pathCat: null, pathTopic: null, pathSlug: null };
        const seg = decodeURIComponent(match[1]);
        const low = seg.toLowerCase();
        if (low === 'index.html') return { pathCat: null, pathTopic: null, pathSlug: null };
        if (WATCH_PATH_TO_CAT[low]) return { pathCat: WATCH_PATH_TO_CAT[low], pathTopic: null, pathSlug: null };
        if (WATCH_TOPIC_META[low]) return { pathCat: null, pathTopic: low, pathSlug: null };
        return { pathCat: null, pathTopic: null, pathSlug: seg };
    }

    function resolveVideoIdFromSlug(videos, slug) {
        if (!slug || !Array.isArray(videos)) return null;
        const exact = videos.find((v) => getVideoSlug(v) === slug || v.id === slug);
        if (exact) return exact.id;
        const suffix = videos.find((v) => slug.endsWith(`-${v.id}`));
        return suffix ? suffix.id : null;
    }

    function syncUrlForVideo(video) {
        if (!video) return;
        try {
            const slug = getVideoSlug(video);
            const nextPath = `/watch/${encodeURIComponent(slug)}/`;
            let nextQuery = '';
            if (activeSearchQuery) {
                nextQuery = `?q=${encodeURIComponent(activeSearchQuery)}`;
            } else if (activeTopic) {
                nextQuery = `?topic=${encodeURIComponent(activeTopic)}`;
            } else if (activeCategory !== 'all') {
                nextQuery = `?cat=${encodeURIComponent(activeCategory)}`;
            }
            window.history.replaceState(null, '', nextPath + nextQuery);
        } catch {}
    }

    async function shareVideo(video) {
        if (!video) return;
        markActiveEngaged(video, 0.20, 0.12);
        trackWatchTrendingInteraction(video, 'watch_share');
        const nativeBridge = window.SearchVegNative;
        const sharePath = `/watch/${encodeURIComponent(getVideoSlug(video))}/`;
        const shareUrl = nativeBridge && typeof nativeBridge.buildPublicUrl === 'function'
            ? nativeBridge.buildPublicUrl(sharePath)
            : `${window.location.origin}${sharePath}`;
        const shareText = `${video.title} — by ${video.creator} on SearchVeg`;
        if (nativeBridge && typeof nativeBridge.shareContent === 'function') {
            const outcome = await nativeBridge.shareContent({
                title: video.title,
                text: shareText,
                url: shareUrl,
                clipboardText: shareUrl,
                onCopied: () => showToast('Video link copied to clipboard!'),
            });
            if (outcome !== 'failed') return;
        }
        if (navigator.share) {
            try {
                await navigator.share({ title: video.title, text: shareText, url: shareUrl });
                return;
            } catch (err) {
                if (err && err.name === 'AbortError') return;
            }
        }
        try {
            await navigator.clipboard.writeText(shareUrl);
            showToast('Video link copied to clipboard!');
        } catch {
            showToast('Copy link: ' + shareUrl);
        }
    }

    // ---- Navigation (Steppers, Wheel, Keyboard) ----
    function scrollToIndex(targetIdx) {
        const clamped = Math.max(0, Math.min(filteredVideos.length - 1, targetIdx));
        ensureSlidesRenderedThrough(clamped + 4);
        if (clamped !== activeIndex) {
            // Committed navigation: begin playing target immediately in parallel with smooth scroll
            programmaticTargetIndex = clamped;
            clearTimeout(programmaticUnlockTimer);
            programmaticUnlockTimer = setTimeout(() => {
                programmaticTargetIndex = null;
            }, 520);
            activateSlide(clamped);
        }
        const slide = slideElements.get(clamped);
        if (slide) {
            slide.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
    }

    function updateCounterAndSteppers() {
        const displayTotal = (activeCategory === 'all' && !activeTopic && !activeSearchQuery)
            ? Math.max(filteredVideos.length, totalAllHint)
            : filteredVideos.length;
        if (counterEl) {
            counterEl.textContent = filteredVideos.length
                ? `${activeIndex + 1} / ${displayTotal}`
                : '';
        }
        if (prevBtn) prevBtn.disabled = activeIndex <= 0;
        if (nextBtn) nextBtn.disabled = activeIndex >= filteredVideos.length - 1;
    }

    // ---- Interactive Scrub Bar Binder ----
    function bindScrubber(slide, index) {
        const scrubber = slide.querySelector('.watch-progress-scrubber');
        const fill = slide.querySelector('.watch-progress-fill');
        const timePill = slide.querySelector('.watch-scrub-time');
        if (!scrubber || !fill || !timePill) return;

        let activePointerId = null;

        const computeRatio = (clientX) => {
            const rect = scrubber.getBoundingClientRect();
            if (!rect.width) return 0;
            return Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
        };

        const updatePreview = (ratio, commitSeek) => {
            const entry = mountedPlayers.get(index);
            if (!entry || !entry.ready || !entry.player) return;
            try {
                const dur = entry.player.getDuration() || 0;
                if (dur <= 0) return;
                const target = ratio * dur;
                if (commitSeek || isScrubbing) {
                    fill.style.width = `${(ratio * 100).toFixed(1)}%`;
                }
                timePill.textContent = `${formatTimeSec(target)} / ${formatTimeSec(dur)}`;
                const clampedPct = Math.max(12, Math.min(88, ratio * 100));
                timePill.style.left = `${clampedPct.toFixed(1)}%`;
                if (commitSeek) {
                    entry.player.seekTo(target, true);
                }
            } catch {}
        };

        scrubber.addEventListener('pointerenter', (ev) => {
            scrubber.classList.add('is-hovering');
            updatePreview(computeRatio(ev.clientX), false);
        });

        scrubber.addEventListener('pointerleave', () => {
            if (!isScrubbing) scrubber.classList.remove('is-hovering');
        });

        scrubber.addEventListener('pointerdown', (ev) => {
            ev.stopPropagation();
            if (index !== activeIndex) return;
            activePointerId = ev.pointerId;
            isScrubbing = true;
            scrubber.classList.add('is-scrubbing');
            try {
                scrubber.setPointerCapture(ev.pointerId);
            } catch {}
            updatePreview(computeRatio(ev.clientX), false);
        });

        scrubber.addEventListener('pointermove', (ev) => {
            const ratio = computeRatio(ev.clientX);
            if (isScrubbing && ev.pointerId === activePointerId) {
                ev.stopPropagation();
                updatePreview(ratio, false);
            } else if (scrubber.classList.contains('is-hovering')) {
                updatePreview(ratio, false);
            }
        });

        const finishScrub = (ev) => {
            if (!isScrubbing || ev.pointerId !== activePointerId) return;
            ev.stopPropagation();
            const ratio = computeRatio(ev.clientX);
            updatePreview(ratio, true);
            isScrubbing = false;
            activePointerId = null;
            scrubber.classList.remove('is-scrubbing');
            try {
                scrubber.releasePointerCapture(ev.pointerId);
            } catch {}
        };

        scrubber.addEventListener('pointerup', finishScrub);
        scrubber.addEventListener('pointercancel', finishScrub);
        scrubber.addEventListener('click', (ev) => ev.stopPropagation());
    }

    // ---- Rendering Slides (Incremental Batching) ----
    function buildSlideElement(video, index) {
        const saved = isVideoSaved(video);
        const unmuted = effectiveShouldUnmute();
        const initials = getInitials(video.creator);
        const creatorHref = video.creator_slug
            ? `/creators/${encodeURIComponent(video.creator_slug)}/`
            : (video.channel_url || `https://www.youtube.com/shorts/${video.id}`);
        const creatorExternal = !video.creator_slug;
        const ytUrl = `https://www.youtube.com/shorts/${encodeURIComponent(video.id)}`;
        const relDate = formatShortDate(video.published);

        let ctaHtml = '';
        if (video.recipe_url) {
            ctaHtml = `
                <button type="button" class="watch-recipe-cta js-peek-btn" aria-label="View recipe, ingredients, meal plan, and similar recipes">
                    ${ICON_PEEK}
                    <span>View Recipe</span>
                </button>
            `;
        } else {
            ctaHtml = `
                <button type="button" class="watch-recipe-cta is-secondary js-peek-btn" aria-label="View recipe details, meal plan, and similar recipes">
                    ${ICON_PEEK}
                    <span>Recipe &amp; Notes</span>
                </button>
            `;
        }

        const avatarHtml = video.avatar
            ? `<img src="${esc(video.avatar)}" alt="" class="watch-avatar-img" loading="lazy" decoding="async" referrerpolicy="no-referrer">`
            : esc(initials);
        const verticalPoster = getVerticalPosterUrl(video.id, video);

        const slide = document.createElement('article');
        slide.className = 'watch-slide';
        slide.dataset.index = String(index);
        slide.dataset.vid = video.id;
        slide.setAttribute('aria-label', `${video.title} by ${video.creator}`);

        slide.innerHTML = `
            <div class="watch-cinema-row">
                <div class="watch-stage">
                    <img
                        src="${esc(verticalPoster)}"
                        alt="${esc(video.title)}"
                        class="watch-poster"
                        loading="${index < 3 ? 'eager' : 'lazy'}"
                        fetchpriority="${index === 0 ? 'high' : 'auto'}"
                        decoding="async"
                    >
                    <div class="watch-player-layer" aria-hidden="true"></div>
                    <div class="watch-gesture-shield" role="button" tabindex="-1" aria-label="Tap to play or pause, double-tap to save"></div>

                    <div class="watch-play-indicator" aria-hidden="true">${ICON_PLAY}</div>

                    <div class="watch-fallback-card">
                        <p class="watch-fallback-title">Video unavailable to embed</p>
                        <p class="watch-fallback-sub">${esc(video.creator)} disabled embedded playback for this Short.</p>
                        <div class="watch-fallback-actions">
                            <a href="${esc(ytUrl)}" target="_blank" rel="noopener noreferrer" class="watch-fallback-btn primary">Watch on YouTube ↗</a>
                            <button type="button" class="watch-fallback-btn js-skip-btn">Next ↓</button>
                        </div>
                    </div>

                    <div class="watch-scrim" aria-hidden="true"></div>

                    <div class="watch-info">
                        <div class="watch-creator-bar">
                            <a
                                href="${esc(creatorHref)}"
                                ${creatorExternal ? 'target="_blank" rel="noopener noreferrer"' : ''}
                                class="watch-creator-row"
                            >
                                <span class="watch-avatar" aria-hidden="true">${avatarHtml}</span>
                                <span class="watch-creator-meta">
                                    <span class="watch-creator-name">${esc(video.creator)}</span>
                                    ${relDate ? `<span class="watch-creator-sub">${esc(relDate)}</span>` : ''}
                                </span>
                            </a>
                            <div class="watch-cta-row">${ctaHtml}</div>
                        </div>

                        <h2 class="watch-title">${esc(video.title)}</h2>
                    </div>

                    <div class="watch-progress-scrubber" role="slider" aria-label="Seek video progress" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0" tabindex="-1">
                        <span class="watch-scrub-time" aria-hidden="true">0:00 / 0:00</span>
                        <div class="watch-progress-track">
                            <div class="watch-progress-fill">
                                <span class="watch-progress-thumb" aria-hidden="true"></span>
                            </div>
                        </div>
                    </div>
                </div>

                <div class="watch-rail" aria-label="Video actions">
                    <button type="button" class="watch-action-btn js-save-btn ${saved ? 'is-saved' : ''}" aria-pressed="${saved ? 'true' : 'false'}" aria-label="Save recipe">
                        <span class="watch-action-circle">${saved ? ICON_HEART : ICON_HEART_OUTLINE}</span>
                        <span class="watch-action-label">${saved ? 'Saved' : 'Save'}</span>
                    </button>

                    <button type="button" class="watch-action-btn js-share-btn" aria-label="Share video link">
                        <span class="watch-action-circle">${ICON_SHARE}</span>
                        <span class="watch-action-label">Share</span>
                    </button>

                    <button type="button" class="watch-action-btn js-sound-btn ${unmuted ? 'is-active' : 'is-muted'}" aria-pressed="${unmuted ? 'true' : 'false'}" aria-label="${unmuted ? 'Mute video' : 'Unmute video'}">
                        <span class="watch-action-circle">${unmuted ? ICON_SOUND_ON : ICON_SOUND_OFF}</span>
                        <span class="watch-action-label">${unmuted ? 'Sound' : 'Muted'}</span>
                    </button>
                </div>
            </div>
        `;

        // Crisp vertical poster fallback cascade (oar2.jpg -> sddefault.jpg -> hqdefault.jpg)
        const posterImg = slide.querySelector('.watch-poster');
        if (posterImg) {
            let fallbackStep = 0;
            const advancePosterFallback = () => {
                fallbackStep += 1;
                posterImg.classList.add('is-letterboxed');
                if (fallbackStep === 1) {
                    posterImg.src = `https://i.ytimg.com/vi/${encodeURIComponent(video.id)}/sddefault.jpg`;
                } else if (fallbackStep === 2) {
                    posterImg.src = video.thumb || `https://i.ytimg.com/vi/${encodeURIComponent(video.id)}/hqdefault.jpg`;
                }
            };
            posterImg.addEventListener('error', advancePosterFallback);
            posterImg.addEventListener('load', () => {
                // YouTube returns a 120x90 placeholder image when a resolution isn't available
                if (posterImg.naturalWidth <= 120 && fallbackStep < 2) {
                    advancePosterFallback();
                } else if (posterImg.naturalWidth > posterImg.naturalHeight) {
                    posterImg.classList.add('is-letterboxed');
                } else {
                    posterImg.classList.remove('is-letterboxed');
                }
            });
        }

        // Real creator avatar fallback to initials if image fails
        const avatarImg = slide.querySelector('.watch-avatar-img');
        if (avatarImg) {
            avatarImg.addEventListener('error', () => {
                const parent = avatarImg.parentElement;
                if (parent) parent.textContent = initials;
            });
        }

        // Gesture Shield: single-tap play/pause, double-tap anywhere to save/favorite (Instagram-style)
        const shield = slide.querySelector('.watch-gesture-shield');
        const stage = slide.querySelector('.watch-stage');
        let lastTapTime = 0;
        let singleTapTimer = null;

        shield.addEventListener('click', (ev) => {
            const now = Date.now();
            if (now - lastTapTime < 320) {
                clearTimeout(singleTapTimer);
                lastTapTime = 0;
                toggleSaveVideo(video, true);
                spawnHeartBurst(stage, ev);
                if ('vibrate' in navigator) {
                    try { navigator.vibrate(28); } catch {}
                }
                return;
            }
            lastTapTime = now;
            singleTapTimer = setTimeout(() => {
                togglePlayPause(index);
            }, 280);
        });

        // Interactive progress bar scrubbing
        bindScrubber(slide, index);

        // Recipe Peek CTA & rail action buttons
        slide.querySelectorAll('.js-peek-btn').forEach((btn) => {
            btn.addEventListener('click', (ev) => {
                ev.stopPropagation();
                openRecipePeek(video);
            });
        });

        slide.querySelector('.js-save-btn').addEventListener('click', (ev) => {
            ev.stopPropagation();
            toggleSaveVideo(video, false);
        });

        slide.querySelector('.js-share-btn').addEventListener('click', (ev) => {
            ev.stopPropagation();
            shareVideo(video);
        });

        slide.querySelector('.js-sound-btn').addEventListener('click', (ev) => {
            ev.stopPropagation();
            const nextUnmute = !effectiveShouldUnmute();
            setSoundPreference(nextUnmute);
            showToast(nextUnmute ? 'Sound on' : 'Muted');
        });

        const skipBtn = slide.querySelector('.js-skip-btn');
        if (skipBtn) {
            skipBtn.addEventListener('click', (ev) => {
                ev.stopPropagation();
                scrollToIndex(index + 1);
            });
        }

        // Auto-pause & record positive taste signal when user clicks out to written recipe
        slide.querySelectorAll('.js-recipe-link').forEach((a) => {
            a.addEventListener('click', () => {
                markActiveEngaged(video, 0.25, 0.15);
                pauseActivePlayer();
            });
        });

        return slide;
    }

    function ensureSlidesRenderedThrough(targetIndex) {
        const needed = Math.min(filteredVideos.length, Math.max(renderedCount, targetIndex + 1));
        if (needed <= renderedCount) return;
        const end = Math.min(filteredVideos.length, Math.max(needed, renderedCount + RENDER_BATCH_SIZE));
        const frag = document.createDocumentFragment();
        const newlyAdded = [];
        for (let idx = renderedCount; idx < end; idx++) {
            const slideEl = buildSlideElement(filteredVideos[idx], idx);
            slideElements.set(idx, slideEl);
            frag.appendChild(slideEl);
            newlyAdded.push(slideEl);
        }
        feedEl.appendChild(frag);
        if (slideObserver) {
            newlyAdded.forEach((el) => slideObserver.observe(el));
        }
        renderedCount = end;
    }

    function spawnHeartBurst(stageEl, ev) {
        if (!stageEl) return;
        const rect = stageEl.getBoundingClientRect();
        const x = ev && ev.clientX ? ev.clientX - rect.left : rect.width / 2;
        const y = ev && ev.clientY ? ev.clientY - rect.top : rect.height / 2;
        const burst = document.createElement('div');
        burst.className = 'watch-heart-burst';
        burst.style.left = `${x}px`;
        burst.style.top = `${y}px`;
        burst.innerHTML = `<svg viewBox="0 0 24 24" width="90" height="90" fill="currentColor" aria-hidden="true"><path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z"/></svg>`;
        stageEl.appendChild(burst);
        setTimeout(() => burst.remove(), 760);
    }

    function spawnSeekRipple(stageEl, side, text) {
        if (!stageEl) return;
        const ripple = document.createElement('div');
        ripple.className = `watch-seek-ripple ${side}`;
        ripple.textContent = text;
        stageEl.appendChild(ripple);
        setTimeout(() => ripple.remove(), 650);
    }

    function getSearchTokenVariants(token) {
        const variants = [token];
        if (token.length > 4 && token.endsWith('ies')) {
            variants.push(`${token.slice(0, -3)}y`);
        } else if (token.length > 4 && token.endsWith('es')) {
            variants.push(token.slice(0, -2));
            variants.push(token.slice(0, -1));
        } else if (token.length > 3 && token.endsWith('s')) {
            variants.push(token.slice(0, -1));
        }
        return Array.from(new Set(variants));
    }

    function escapeRegExp(str) {
        return String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    }

    function scoreWatchVideoSearch(video, rawQuery) {
        const normalized = String(rawQuery || '').trim().toLowerCase();
        if (!normalized || !video) return 0;
        const tokens = normalized.split(/\s+/).filter(Boolean);
        if (!tokens.length) return 0;

        const title = String(video.title || '').toLowerCase();
        const creator = String(video.creator || '').toLowerCase();
        const handle = String(video.handle || '').toLowerCase();
        const slug = String(video.slug || '').replace(/-/g, ' ').toLowerCase();
        const cats = (Array.isArray(video.categories) ? video.categories.join(' ') : '').toLowerCase();
        const notes = (Array.isArray(video.recipe_notes)
            ? video.recipe_notes.filter((ln) => !/^https?:\/\//i.test(String(ln || '').trim())).join(' ')
            : '').toLowerCase();

        let score = 0;
        if (title.includes(normalized)) score += 18;
        else if (creator.includes(normalized)) score += 10;

        for (const tok of tokens) {
            const variants = getSearchTokenVariants(tok);
            let matched = false;
            let bestTokenScore = 0;

            for (const v of variants) {
                const wordRe = new RegExp(`\\b${escapeRegExp(v)}`, 'i');
                if (wordRe.test(title)) {
                    bestTokenScore = Math.max(bestTokenScore, 10);
                    matched = true;
                } else if (title.includes(v)) {
                    bestTokenScore = Math.max(bestTokenScore, 6);
                    matched = true;
                }
                if (creator.includes(v) || handle.includes(v)) {
                    bestTokenScore = Math.max(bestTokenScore, 5);
                    matched = true;
                }
                if (slug.includes(v) || cats.includes(v)) {
                    bestTokenScore = Math.max(bestTokenScore, 3);
                    matched = true;
                }
                if (notes.includes(v)) {
                    bestTokenScore = Math.max(bestTokenScore, 1);
                    matched = true;
                }
            }
            if (!matched) return 0;
            score += bestTokenScore;
        }
        return score;
    }

    function filterVideoList(videos, cat, topic = null, searchQuery = '') {
        let base = videos;
        if (!searchQuery) {
            if (topic && WATCH_TOPIC_META[topic]) {
                const kws = WATCH_TOPIC_META[topic].keywords;
                base = videos.filter((v) => {
                    const hay = `${v.title || ''} ${(Array.isArray(v.recipe_notes) ? v.recipe_notes.join(' ') : '')}`.toLowerCase();
                    return kws.some((kw) => hay.includes(kw));
                });
            } else if (cat !== 'all') {
                base = videos.filter((v) => Array.isArray(v.categories) && v.categories.includes(cat));
            } else {
                base = videos.slice();
            }
        }
        const q = String(searchQuery || '').trim();
        if (!q) return base;
        const scored = [];
        for (const v of base) {
            const s = scoreWatchVideoSearch(v, q);
            if (s > 0) {
                const unseenBoost = seenIds.has(v.id) ? 0 : 6;
                scored.push({ v, s: s + unseenBoost + (getPopularityBoost(v) * 3.5) });
            }
        }
        scored.sort((a, b) => b.s - a.s);
        return scored.map((item) => item.v);
    }

    function renderFeed(promoteVideoId = null, options = {}) {
        const isPreHydration = Boolean(options && options.preHydration);
        closeRecipePeek();
        destroyAllPlayers();
        activeViewState = null;
        if (slideObserver) {
            slideObserver.disconnect();
            slideObserver = null;
        }
        slideElements.clear();
        renderedCount = 0;

        let baseList = filterVideoList(allVideos, activeCategory, activeTopic, activeSearchQuery);
        let pinnedVideo = null;

        if (promoteVideoId) {
            const foundIdx = baseList.findIndex((v) => v.id === promoteVideoId);
            if (foundIdx >= 0) {
                [pinnedVideo] = baseList.splice(foundIdx, 1);
            } else {
                const fromAll = allVideos.find((v) => v.id === promoteVideoId);
                if (fromAll) pinnedVideo = fromAll;
            }
        }

        // During temporary pre-hydration boot, never queue already-seen items ahead of full videos.json
        if (isPreHydration && !activeSearchQuery) {
            const unseenOnly = baseList.filter((v) => !seenIds.has(v.id));
            if (unseenOnly.length > 0) {
                baseList = unseenOnly;
            }
        }

        const recentSeed = pinnedVideo
            ? [pinnedVideo.creator]
            : (activeCategory === 'all' && !activeTopic && !activeSearchQuery && baseList.length > 15
                ? recentSessionCreators.slice(-2)
                : []);
        const recentDishSeed = pinnedVideo ? [detectDishBucket(pinnedVideo)] : [];
        let list;
        if (activeSearchQuery) {
            list = baseList.slice();
        } else {
            list = buildRandomizedQueue(baseList, recentSeed, recentDishSeed, !pinnedVideo);
        }
        if (pinnedVideo) {
            list.unshift(pinnedVideo);
        }

        filteredVideos = list;
        activeIndex = 0;
        feedEl.innerHTML = '';

        if (!filteredVideos.length) {
            const emptyMsg = activeSearchQuery
                ? `No vegan Shorts matched “${esc(activeSearchQuery)}”.`
                : 'No videos in this category yet.';
            const resetLabel = activeSearchQuery ? 'Clear Search' : 'Show All Videos';
            feedEl.innerHTML = `
                <div class="watch-loading-slide">
                    <div class="watch-loading-stage">
                        <p>${emptyMsg}</p>
                        <button type="button" class="watch-fallback-btn primary" id="resetCatBtn">${resetLabel}</button>
                    </div>
                </div>
            `;
            const resetBtn = document.getElementById('resetCatBtn');
            if (resetBtn) {
                resetBtn.addEventListener('click', () => {
                    if (activeSearchQuery) {
                        clearWatchSearch();
                    } else {
                        selectCategory('all');
                    }
                });
            }
            updateCounterAndSteppers();
            return;
        }

        // Observe snapped active slide at 0.52 visibility threshold for earlier swipe handoff
        slideObserver = new IntersectionObserver(
            (entries) => {
                for (const entry of entries) {
                    if (entry.isIntersecting && entry.intersectionRatio >= 0.52) {
                        const idx = Number(entry.target.dataset.index);
                        if (Number.isNaN(idx)) continue;
                        if (programmaticTargetIndex !== null) {
                            if (idx === programmaticTargetIndex) {
                                programmaticTargetIndex = null;
                                clearTimeout(programmaticUnlockTimer);
                            } else {
                                continue;
                            }
                        }
                        if (idx !== activeIndex) {
                            activateSlide(idx);
                        }
                    }
                }
            },
            {
                root: feedEl,
                threshold: [0.52, 0.8],
            }
        );

        // Render only a tight upfront batch (4 slides during pre-hydration so full catalog swaps in immediately behind slide 3)
        const initialBatchTarget = isPreHydration
            ? Math.min(RENDER_BATCH_SIZE - 1, INITIAL_PREHYDRATE_RENDER - 1)
            : (RENDER_BATCH_SIZE - 1);
        ensureSlidesRenderedThrough(initialBatchTarget);
        feedEl.scrollTop = 0;

        // Immediately record slide 0 as seen even before the YouTube IFrame API finishes loading
        markSeen(filteredVideos[0].id, filteredVideos[0].creator);
        updateCounterAndSteppers();
        ensureYouTubeApi();
        if (ytApiReady) {
            activateSlide(0);
        } else {
            syncUrlForVideo(filteredVideos[0]);
            preloadPoster(1);
        }
    }

    function appendHydratedVideos(fullList) {
        if (!Array.isArray(fullList) || !fullList.length) return;
        allVideos = fullList;
        totalAllHint = fullList.length;

        if (activeSearchQuery && !filteredVideos.length) {
            renderFeed(null);
            return;
        }

        const existingIds = new Set(filteredVideos.map((v) => v.id));
        const extraMatched = filterVideoList(fullList, activeCategory, activeTopic, activeSearchQuery).filter((v) => !existingIds.has(v.id));

        if (extraMatched.length) {
            // Merge unrendered tail with full hydrated catalog right after rendered frontier so full creator catalog appears immediately
            const startIdx = Math.max(renderedCount, activeIndex + 3);
            const head = filteredVideos.slice(0, startIdx);
            const unrenderedOld = filteredVideos.slice(startIdx);
            if (activeSearchQuery) {
                const combinedTail = [...unrenderedOld, ...extraMatched].sort(
                    (a, b) => scoreWatchVideoSearch(b, activeSearchQuery) - scoreWatchVideoSearch(a, activeSearchQuery)
                );
                filteredVideos = [...head, ...combinedTail];
            } else {
                const tailCreators = head.slice(-CREATOR_COOLDOWN).map((v) => v.creator);
                const tailDishes = head.slice(-2).map((v) => detectDishBucket(v));
                const mergedTail = buildRandomizedQueue([...unrenderedOld, ...extraMatched], tailCreators, tailDishes, false);
                filteredVideos = [...head, ...mergedTail];
            }
            ensureSlidesRenderedThrough(activeIndex + RENDER_LOOKAHEAD);
        }
        updateCounterAndSteppers();
    }

    function syncSearchUiState() {
        const rawVal = searchInputEl ? searchInputEl.value : activeSearchQuery;
        const hasVal = Boolean(String(rawVal || '').trim() || activeSearchQuery);
        if (searchFormEl) {
            searchFormEl.classList.toggle('has-value', hasVal);
        }
        if (searchClearEl) {
            searchClearEl.hidden = !hasVal;
        }
    }

    function openMobileSearch() {
        if (topbarEl) topbarEl.classList.add('is-search-open');
        if (searchToggleEl) searchToggleEl.setAttribute('aria-expanded', 'true');
        if (searchInputEl) {
            searchInputEl.focus();
            try {
                searchInputEl.select();
            } catch {}
        }
    }

    function closeMobileSearch() {
        if (topbarEl) topbarEl.classList.remove('is-search-open');
        if (searchToggleEl) searchToggleEl.setAttribute('aria-expanded', 'false');
    }

    function applyWatchSearch(nextQuery, { updateUrl = true } = {}) {
        const cleaned = String(nextQuery || '').trim();
        if (cleaned === activeSearchQuery) {
            syncSearchUiState();
            return;
        }
        activeSearchQuery = cleaned;
        if (cleaned) {
            activeTopic = null;
            activeCategory = 'all';
        }
        syncSearchUiState();
        syncActiveChips({ scrollIntoView: !cleaned });
        if (updateUrl) {
            try {
                const nextUrl = cleaned ? `/watch/?q=${encodeURIComponent(cleaned)}` : (WATCH_CAT_TO_PATH[activeCategory] || '/watch/');
                window.history.replaceState(null, '', nextUrl);
            } catch {}
        }
        renderFeed(null);
    }

    function clearWatchSearch({ refocus = false } = {}) {
        clearTimeout(searchDebounceTimer);
        if (searchInputEl) searchInputEl.value = '';
        applyWatchSearch('');
        if (refocus && searchInputEl) {
            searchInputEl.focus();
        } else {
            closeMobileSearch();
        }
    }

    function syncActiveChips({ scrollIntoView = false } = {}) {
        if (!chipsEl) return;
        let activeBtn = null;
        chipsEl.querySelectorAll('.watch-chip').forEach((btn) => {
            const isAct = activeSearchQuery
                ? false
                : (activeTopic
                    ? btn.dataset.topic === activeTopic
                    : (!btn.dataset.topic && btn.dataset.cat === activeCategory));
            btn.classList.toggle('active', isAct);
            btn.setAttribute('aria-selected', isAct ? 'true' : 'false');
            if (isAct) activeBtn = btn;
        });
        if (scrollIntoView && activeBtn && typeof activeBtn.scrollIntoView === 'function') {
            activeBtn.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
        }
    }

    function selectCategory(cat) {
        const hadSearch = Boolean(activeSearchQuery);
        if (cat === activeCategory && !activeTopic && !hadSearch) return;
        clearTimeout(searchDebounceTimer);
        activeSearchQuery = '';
        if (searchInputEl) searchInputEl.value = '';
        syncSearchUiState();
        closeMobileSearch();
        activeTopic = null;
        activeCategory = cat;
        syncActiveChips({ scrollIntoView: true });
        try {
            const catPath = WATCH_CAT_TO_PATH[cat] || '/watch/';
            window.history.replaceState(null, '', catPath);
        } catch {}
        renderFeed(null);
    }

    function selectTopic(topic) {
        if (!topic || !WATCH_TOPIC_META[topic]) return;
        const hadSearch = Boolean(activeSearchQuery);
        if (topic === activeTopic && !hadSearch) return;
        clearTimeout(searchDebounceTimer);
        activeSearchQuery = '';
        if (searchInputEl) searchInputEl.value = '';
        syncSearchUiState();
        closeMobileSearch();
        activeTopic = topic;
        activeCategory = 'all';
        syncActiveChips({ scrollIntoView: true });
        try {
            window.history.replaceState(null, '', `/watch/${encodeURIComponent(topic)}/`);
        } catch {}
        renderFeed(null);
    }

    // ---- Touch Swipe-Down Dismissal for Recipe Peek Sheet ----
    function bindPeekSwipeDismiss() {
        if (!peekSheet) return;
        let dragStartY = null;
        let dragDeltaY = 0;

        peekSheet.addEventListener(
            'touchstart',
            (ev) => {
                if (!isPeekOpen || ev.touches.length !== 1) return;
                const inBody = peekBodyEl && peekBodyEl.contains(ev.target);
                if (inBody && peekBodyEl.scrollTop > 2) return;
                dragStartY = ev.touches[0].clientY;
                dragDeltaY = 0;
                peekSheet.classList.add('is-dragging');
            },
            { passive: true }
        );

        peekSheet.addEventListener(
            'touchmove',
            (ev) => {
                if (dragStartY === null || ev.touches.length !== 1) return;
                const dy = ev.touches[0].clientY - dragStartY;
                if (dy > 0) {
                    dragDeltaY = dy;
                    peekSheet.style.transform = `translateY(${Math.min(dy, 360)}px)`;
                } else {
                    dragDeltaY = 0;
                    peekSheet.style.transform = '';
                }
            },
            { passive: true }
        );

        const finishDrag = () => {
            if (dragStartY === null) return;
            peekSheet.classList.remove('is-dragging');
            peekSheet.style.transform = '';
            const shouldClose = dragDeltaY > 90;
            dragStartY = null;
            dragDeltaY = 0;
            if (shouldClose) closeRecipePeek();
        };

        peekSheet.addEventListener('touchend', finishDrag);
        peekSheet.addEventListener('touchcancel', finishDrag);
    }

    // ---- Event Bindings ----
    function bindGlobalControls() {
        if (chipsEl) {
            chipsEl.addEventListener('click', (ev) => {
                const btn = ev.target.closest('.watch-chip');
                if (!btn) return;
                if (btn.dataset.topic) {
                    selectTopic(btn.dataset.topic);
                } else {
                    selectCategory(btn.dataset.cat || 'all');
                }
            });
            chipsEl.addEventListener(
                'wheel',
                (ev) => {
                    if (Math.abs(ev.deltaY) > Math.abs(ev.deltaX) && chipsEl.scrollWidth > chipsEl.clientWidth) {
                        ev.preventDefault();
                        chipsEl.scrollLeft += ev.deltaY;
                    }
                },
                { passive: false }
            );
        }

        // Compact Watch Search Bar (always inline on desktop; expandable pill on mobile)
        if (searchToggleEl && searchInputEl) {
            searchToggleEl.addEventListener('click', (ev) => {
                ev.stopPropagation();
                if (window.innerWidth < 768 && topbarEl && !topbarEl.classList.contains('is-search-open')) {
                    openMobileSearch();
                } else {
                    searchInputEl.focus();
                }
            });
        }
        if (searchInputEl) {
            searchInputEl.addEventListener('focus', () => {
                if (window.innerWidth < 768 && topbarEl) {
                    topbarEl.classList.add('is-search-open');
                    if (searchToggleEl) searchToggleEl.setAttribute('aria-expanded', 'true');
                }
            });
            searchInputEl.addEventListener('input', () => {
                syncSearchUiState();
                clearTimeout(searchDebounceTimer);
                const val = searchInputEl.value;
                searchDebounceTimer = setTimeout(() => {
                    applyWatchSearch(val);
                }, 180);
            });
            searchInputEl.addEventListener('keydown', (ev) => {
                if (ev.key === 'Escape') {
                    ev.preventDefault();
                    if (searchInputEl.value || activeSearchQuery) {
                        clearWatchSearch({ refocus: false });
                    } else {
                        searchInputEl.blur();
                        closeMobileSearch();
                    }
                }
            });
        }
        if (searchFormEl && searchInputEl) {
            searchFormEl.addEventListener('submit', (ev) => {
                ev.preventDefault();
                clearTimeout(searchDebounceTimer);
                applyWatchSearch(searchInputEl.value);
                if (window.innerWidth < 768) {
                    searchInputEl.blur();
                    closeMobileSearch();
                }
            });
        }
        if (searchClearEl) {
            searchClearEl.addEventListener('click', (ev) => {
                ev.stopPropagation();
                clearWatchSearch({ refocus: false });
            });
        }
        document.addEventListener('click', (ev) => {
            if (window.innerWidth < 768 && topbarEl && topbarEl.classList.contains('is-search-open')) {
                if (searchFormEl && !searchFormEl.contains(ev.target)) {
                    closeMobileSearch();
                }
            }
        });

        if (prevBtn) prevBtn.addEventListener('click', () => scrollToIndex(activeIndex - 1));
        if (nextBtn) nextBtn.addEventListener('click', () => scrollToIndex(activeIndex + 1));

        // Recipe Peek Drawer close triggers + swipe-down gesture
        if (peekCloseBtn) {
            peekCloseBtn.addEventListener('click', () => closeRecipePeek());
        }
        if (peekOverlay) {
            peekOverlay.addEventListener('click', (ev) => {
                if (ev.target === peekOverlay) closeRecipePeek();
            });
        }
        if (peekSheet) {
            peekSheet.addEventListener('click', (ev) => ev.stopPropagation());
            bindPeekSwipeDismiss();
        }

        // Desktop debounced wheel navigation (1 flick = 1 clean slide, never overshooting)
        feedEl.addEventListener(
            'wheel',
            (ev) => {
                if (isPeekOpen) return;
                if (window.innerWidth < 768) return;
                if (Math.abs(ev.deltaY) < 18) return;
                ev.preventDefault();
                const now = Date.now();
                if (now < wheelLockedUntil) return;
                wheelLockedUntil = now + 420;
                if (ev.deltaY > 0) scrollToIndex(activeIndex + 1);
                else scrollToIndex(activeIndex - 1);
            },
            { passive: false }
        );

        // Keyboard shortcuts for desktop browsing
        document.addEventListener('keydown', (ev) => {
            if (ev.key === 'Escape' && isPeekOpen) {
                ev.preventDefault();
                closeRecipePeek();
                return;
            }
            if (isPeekOpen) return;
            if (ev.metaKey || ev.ctrlKey || ev.altKey) return;
            const tag = (ev.target && ev.target.tagName) || '';
            if (tag === 'INPUT' || tag === 'TEXTAREA') return;

            const key = ev.key;
            if (key === '/' && searchInputEl) {
                ev.preventDefault();
                searchInputEl.focus();
                try {
                    searchInputEl.select();
                } catch {}
            } else if (key === 'ArrowDown' || key === 'j' || key === 'J') {
                ev.preventDefault();
                scrollToIndex(activeIndex + 1);
            } else if (key === 'ArrowUp' || key === 'k' || key === 'K') {
                ev.preventDefault();
                scrollToIndex(activeIndex - 1);
            } else if (key === 'ArrowRight') {
                ev.preventDefault();
                seekActiveBy(5);
            } else if (key === 'ArrowLeft') {
                ev.preventDefault();
                seekActiveBy(-5);
            } else if (key === ' ') {
                ev.preventDefault();
                togglePlayPause(activeIndex);
            } else if (key === 'm' || key === 'M') {
                ev.preventDefault();
                const nextUnmute = !effectiveShouldUnmute();
                setSoundPreference(nextUnmute);
                showToast(nextUnmute ? 'Sound on' : 'Muted');
            } else if (key === 's' || key === 'S') {
                ev.preventDefault();
                toggleSaveVideo(filteredVideos[activeIndex], false);
            } else if (key === 'p' || key === 'P' || key === 'r' || key === 'R') {
                ev.preventDefault();
                const cur = filteredVideos[activeIndex];
                if (cur) openRecipePeek(cur);
            }
        });

        // Auto-pause when switching tabs
        document.addEventListener('visibilitychange', () => {
            if (document.hidden) {
                pauseActivePlayer();
            }
        });

        // Keep Saved count, Meal Plan & Taste Profile synced across tabs
        window.addEventListener('storage', (ev) => {
            if (ev.key === SAVED_KEY) {
                loadSavedMap();
                const v = filteredVideos[activeIndex];
                if (v) syncSaveButtonsForVideo(v.id, isVideoSaved(v));
            } else if (ev.key === MEAL_PLAN_KEY) {
                loadMealPlan();
            } else if (ev.key === TASTE_STORAGE_KEY) {
                tasteProfile = loadTasteProfile();
            }
        });
    }

    function syncWatchViewportHeight() {
        const vh = (window.visualViewport && window.visualViewport.height) || window.innerHeight;
        if (vh > 0) {
            document.documentElement.style.setProperty('--watch-vh', `${vh}px`);
        }
    }

    // ---- Progressive Bootstrap (11KB initial slice -> background full feed hydration) ----
    async function init() {
        syncWatchViewportHeight();
        window.addEventListener('resize', syncWatchViewportHeight);
        window.addEventListener('orientationchange', syncWatchViewportHeight);
        if (window.visualViewport) {
            window.visualViewport.addEventListener('resize', syncWatchViewportHeight);
            window.visualViewport.addEventListener('scroll', syncWatchViewportHeight);
        }
        loadSavedMap();
        loadMealPlan();
        initThemeToggle();
        bindGlobalControls();

        const params = new URLSearchParams(window.location.search);
        const { pathCat, pathTopic, pathSlug } = parseWatchPathRoute();
        let deepLinkId = params.get('v');
        const initialSlug = (params.get('slug') || '').trim();
        const effectiveSlug = pathSlug || initialSlug;
        const initialQuery = (params.get('q') || '').trim();
        const initialTopic = (pathTopic || params.get('topic') || '').toLowerCase();
        const initialCat = pathCat || params.get('cat');

        if (initialQuery) {
            activeSearchQuery = initialQuery;
            activeTopic = null;
            activeCategory = 'all';
            if (searchInputEl) searchInputEl.value = initialQuery;
            syncSearchUiState();
            syncActiveChips({ scrollIntoView: false });
        } else if (initialTopic && WATCH_TOPIC_META[initialTopic]) {
            activeTopic = initialTopic;
            activeCategory = 'all';
            syncActiveChips({ scrollIntoView: true });
            showToast(`Showing ${WATCH_TOPIC_META[initialTopic].label}`);
        } else if (initialCat && ['all', 'meal', 'sweet', 'protein', 'quick', 'travel'].includes(initialCat)) {
            activeCategory = initialCat;
            syncActiveChips({ scrollIntoView: true });
        }

        try {
            // Start loading YouTube IFrame API immediately in parallel with the initial slice
            ensureYouTubeApi();
            let renderedFromInitial = false;
            let triedInitial = false;
            const preferFullCatalogDirectly = seenIds.size >= 26 && !deepLinkId && !effectiveSlug && !activeSearchQuery;

            const nativeBridge = window.SearchVegNative;
            const safeFetch = nativeBridge && typeof nativeBridge.fetchWithTimeout === 'function'
                ? (u, opts, ms) => nativeBridge.fetchWithTimeout(u, opts, ms)
                : (u, opts) => fetch(u, opts);

            async function fetchFeedJson(url, timeoutMs, retries = 2) {
                let lastErr = null;
                for (let attempt = 0; attempt <= retries; attempt++) {
                    try {
                        const resp = await safeFetch(url, { cache: 'default' }, timeoutMs);
                        if (resp && resp.ok) {
                            return await resp.json();
                        }
                        lastErr = new Error(`HTTP ${resp ? resp.status : 'unknown'}`);
                        if (resp && resp.status >= 400 && resp.status < 500 && resp.status !== 408 && resp.status !== 429) {
                            break;
                        }
                    } catch (err) {
                        lastErr = err;
                        if (err && err.name === 'AbortError' && attempt >= retries) break;
                    }
                    if (attempt < retries) {
                        await new Promise((resolve) => setTimeout(resolve, 450 * (attempt + 1)));
                    }
                }
                throw lastErr || new Error(`Failed to fetch ${url}`);
            }

            async function tryBootstrapInitialSlice({ allowSeenFallback = false } = {}) {
                if (triedInitial) return false;
                triedInitial = true;
                try {
                    const initPayload = await fetchFeedJson('/videos-initial.json', 10000, 1);
                    const initVideos = Array.isArray(initPayload && initPayload.videos) ? initPayload.videos : [];
                    totalAllHint = Number(initPayload && initPayload.total_all) || initVideos.length;
                    if (!deepLinkId && effectiveSlug) {
                        deepLinkId = resolveVideoIdFromSlug(initVideos, effectiveSlug);
                    }
                    const needsFullLookup = Boolean((effectiveSlug && !deepLinkId) || activeSearchQuery);
                    const deepLinkReady = !needsFullLookup && (!deepLinkId || initVideos.some((v) => v.id === deepLinkId));
                    const matchedInit = filterVideoList(initVideos, activeCategory, activeTopic, activeSearchQuery);
                    const unseenInitCount = matchedInit.filter((v) => !seenIds.has(v.id)).length;
                    const hasEnoughInitial = activeTopic
                        ? matchedInit.length >= 4
                        : (matchedInit.length > 0 || activeCategory === 'all');
                    const freshEnoughForReturning = allowSeenFallback || Boolean(deepLinkId) || unseenInitCount >= 3 || seenIds.size === 0;
                    if (initVideos.length > 0 && deepLinkReady && hasEnoughInitial && freshEnoughForReturning) {
                        allVideos = initVideos;
                        renderFeed(deepLinkId, { preHydration: !deepLinkId });
                        return true;
                    }
                } catch {}
                return false;
            }

            if (!preferFullCatalogDirectly) {
                renderedFromInitial = await tryBootstrapInitialSlice();
            }

            // Defer full catalog download until Slide 0 is actively playing (or 1.5s fallback)
            // so initial mobile bandwidth goes 100% to YouTube player + Slide 0 video stream
            if (renderedFromInitial) {
                await Promise.race([
                    firstVideoPlayingPromise,
                    new Promise((resolve) => setTimeout(resolve, 1500)),
                ]);
                try {
                    const fullPayload = await fetchFeedJson('/videos.json', 25000, 2);
                    const fullVideos = Array.isArray(fullPayload && fullPayload.videos) ? fullPayload.videos : [];
                    if (!deepLinkId && effectiveSlug) {
                        deepLinkId = resolveVideoIdFromSlug(fullVideos, effectiveSlug);
                    }
                    if (fullVideos.length > 0) {
                        appendHydratedVideos(fullVideos);
                    }
                } catch {
                    // Keep the already-playing initial slice intact if background full-catalog upgrade fails
                }
                return;
            }

            let fullVideos = [];
            try {
                const fullPayload = await fetchFeedJson('/videos.json', 25000, 2);
                fullVideos = Array.isArray(fullPayload && fullPayload.videos) ? fullPayload.videos : [];
            } catch (fullErr) {
                // Fallback to the lightweight initial slice if /videos.json fails transiently
                const recovered = await tryBootstrapInitialSlice({ allowSeenFallback: true });
                if (recovered) return;
                throw fullErr;
            }

            if (!deepLinkId && effectiveSlug) {
                deepLinkId = resolveVideoIdFromSlug(fullVideos, effectiveSlug);
            }
            allVideos = fullVideos;
            totalAllHint = fullVideos.length;
            renderFeed(deepLinkId);
        } catch (err) {
            if (err && err.name === 'AbortError') return;
            console.error('Failed to load videos feed:', err);
            feedEl.innerHTML = `
                <div class="watch-loading-slide">
                    <div class="watch-loading-stage">
                        <p>Couldn't load the vegan Shorts feed right now.</p>
                        <button type="button" class="watch-fallback-btn primary" onclick="location.reload()">Try Again</button>
                    </div>
                </div>
            `;
        }
    }

    // Track genuine user presence so unattended/left-down phones pause and never inflate Watch credits
    ['pointerdown', 'touchstart', 'wheel', 'keydown'].forEach((evtName) => {
        document.addEventListener(evtName, markUserActivity, { passive: true });
    });

    // Pause YouTube playback cleanly whenever Android backgrounds the app or switches tabs
    window.addEventListener('sv:app-background', () => {
        pauseActivePlayer();
    });
    document.addEventListener('visibilitychange', () => {
        if (document.hidden) {
            stopProgressTicker();
            pauseActivePlayer();
        }
    });

    // Register Android hardware Back button handlers (Recipe Peek -> Mobile Search)
    if (window.SearchVegNative && typeof window.SearchVegNative.registerBackHandler === 'function') {
        window.SearchVegNative.registerBackHandler(95, () => {
            if (isPeekOpen) {
                closeRecipePeek();
                return true;
            }
            return false;
        });
        window.SearchVegNative.registerBackHandler(70, () => {
            if (topbarEl && topbarEl.classList.contains('is-search-open')) {
                closeMobileSearch();
                return true;
            }
            return false;
        });
    }

    init();
})();
