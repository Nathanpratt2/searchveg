(function () {
    'use strict';

    const SAVED_KEY = 'saved_recipes';
    const MEAL_PLAN_KEY = 'sv_meal_plan';
    const NAME_KEY = 'sv_match_name';
    const MY_DECKS_KEY = 'sv_match_my_decks';
    const ACTIVE_ROOMS_KEY = 'sv_match_rooms';
    const PLAN_DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
    const MIN_CARDS = 5;
    const MAX_CARDS = 50;
    const MAX_DECK_CARDS = 80;
    const DEFAULT_CARDS = 20;
    const MIN_RECOMMENDED_YES = 3;
    const BONUS_BATCH_SIZE = 5;

    const SUPABASE_URL = 'https://nwxnbqtipgygryqinexu.supabase.co';
    const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im53eG5icXRpcGd5Z3J5cWluZXh1Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzQ1NDYxNzgsImV4cCI6MjA5MDEyMjE3OH0.13-m2G65h8_o2t1J64e-83q832_W8Q39V8093xN2h3Y';

    const MASK_MEAL = 1;
    const MASK_SWEET = 2;
    const MASK_PROTEIN = 4;
    const MASK_HAS_NUT = 8;
    const MASK_HAS_SOY = 16;
    const MASK_FRESH = 32;
    const MASK_COMFORT = 64;
    const MASK_COZY = 256;
    const MASK_SNACK = 512;
    const MASK_TRAVEL = 1024;

    const CUISINE_BITS = {
        Italian: 1,
        Mexican: 2,
        Asian: 4,
        Indian: 8,
        Mediterranean: 16,
        'Middle Eastern': 32,
        American: 64,
    };

    const BLOG_DISPLAY_MAP = {
        'Vegan Richa GF': 'Vegan Richa',
        'Minimalist Baker GF': 'Minimalist Baker',
        'Elavegan GF': 'Elavegan',
        'Power Hungry GF': 'Power Hungry',
        'Strength and Sunshine GF': 'Strength and Sunshine',
        'Rhian Recipes GF': 'Rhian Recipes',
        'Delightful Adventures GF': 'Delightful Adventures',
        'Healthy Little Vittles GF': 'Healthy Little Vittles',
        'The Pretty Bee GF': 'The Pretty Bee',
        'The Loopy Whisk GF': 'The Loopy Whisk',
    };

    let allRecipes = [];
    let allVideos = [];
    let recipeByHash = new Map();
    let isLoaded = false;
    const preloadedImages = new Set();

    // Setup state (always draws from all recipes, optionally mixing Watch videos)
    const setupState = {
        count: DEFAULT_CARDS,
        course: 'meal',
        cuisines: new Set(),
        tags: new Set(),
        diets: new Set(),
        moods: new Set(),
        includeVideos: true,
    };

    // Active game session state
    const game = {
        deck: [],          // Array of full recipe objects (length 1..50)
        hashes: [],        // Parallel array of 8-char deterministic URL hashes
        filterLabel: '',   // Short human summary like "Dinners · Easy · Asian"
        players: [],       // Completed players: [{ name: string, mask: BigInt }]
        viewerIndex: -1,   // Index in game.players representing the viewer ("You"), or -1 if spectator
        currentPlayer: '', // Name of whoever is swiping now
        currentIdx: 0,
        currentVotes: [],  // Array of boolean (true=YES, false=PASS) for currentIdx
        canExtendDeck: false, // True only for OG player creating a new deck
        bonusRounds: 0,       // Count of extra batches dealt to reach 3+ YES picks
        goalCelebrated: false,
        roomId: '',           // Server room ID for automatic sync & host notifications
        hostSecret: '',       // Local host secret for Web Push opt-in (never put in URL)
        pushSubscribed: false,
        autoSentToRoom: false,
    };

    // Live Tinder-style DOM stack references (zero innerHTML swaps on swipe)
    const deckUi = {
        topEl: null,
        nextEl: null,
        finishTimer: null,
        videoMountTimer: null,
        videoRevealTimer: null,
        videoIndicatorTimer: null,
        activeVideoEl: null,
        activeVideoCard: null,
        activeVideoMuted: true,
        activeVideoPaused: false,
        videoPlayerSeq: 0,
    };

    function getDisplayBlog(name) {
        return BLOG_DISPLAY_MAP[name] || String(name || '').replace(/ GF$/, '');
    }

    function escapeHtml(str) {
        return String(str || '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#039;');
    }

    function safeExternalUrl(url) {
        const raw = String(url || '').trim();
        if (raw.startsWith('/watch/') || raw.startsWith('/meal-plan/')) return raw;
        try {
            const u = new URL(raw);
            if (u.protocol === 'https:' || u.protocol === 'http:') return u.href;
        } catch {}
        return '#';
    }

    function isMobileHandheld() {
        try {
            const coarse = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
            const narrow = window.innerWidth <= 900;
            const mobileUa = /Android|iPhone|iPod|Mobile/i.test(navigator.userAgent || '');
            return Boolean((coarse && narrow) || mobileUa);
        } catch {
            return false;
        }
    }

    function getSameDeviceLabel() {
        return isMobileHandheld() ? 'Pass the Phone' : 'Next Player Here';
    }

    // Shared deterministic 8-char recipe hash (MUST match server.js identically)
    function normalizeLinkForHash(link) {
        try {
            const u = new URL(String(link || ''));
            const host = u.hostname.replace(/^www\./i, '').toLowerCase();
            const p = u.pathname.replace(/\/+$/, '').toLowerCase();
            return host + p;
        } catch {
            return String(link || '').trim().toLowerCase().replace(/^https?:\/\/(www\.)?/, '').replace(/\/+$/, '');
        }
    }

    function hashRecipeLink(link) {
        const str = normalizeLinkForHash(link);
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

    // BigInt bitmask helpers (supports up to 50+ cards cleanly without 32-bit overflow)
    function parseMaskBigInt(raw) {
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

    function encodeMaskBigInt(mask) {
        const m = typeof mask === 'bigint' ? mask : parseMaskBigInt(mask);
        return m.toString(36);
    }

    function hasVoteBit(mask, idx) {
        return (mask & (1n << BigInt(idx))) !== 0n;
    }

    function countBits(mask, len) {
        const m = typeof mask === 'bigint' ? mask : parseMaskBigInt(mask);
        let c = 0;
        for (let i = 0; i < len; i++) {
            if ((m & (1n << BigInt(i))) !== 0n) c++;
        }
        return c;
    }

    // Compact UTF-8 safe base64url token helpers
    function encodeGameToken(payload) {
        try {
            const json = JSON.stringify(payload);
            const bytes = new TextEncoder().encode(json);
            let bin = '';
            for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
            return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
        } catch {
            return '';
        }
    }

    function decodeGameToken(token) {
        try {
            if (!token || typeof token !== 'string' || token.length > 4000) return null;
            const norm = token.replace(/-/g, '+').replace(/_/g, '/');
            const pad = norm.length % 4 === 0 ? '' : '='.repeat(4 - (norm.length % 4));
            const bin = atob(norm + pad);
            const bytes = new Uint8Array(bin.length);
            for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
            const obj = JSON.parse(new TextDecoder().decode(bytes));
            if (!obj || obj.v !== 1 || !Array.isArray(obj.d) || !obj.d.length || obj.d.length > MAX_DECK_CARDS) return null;
            if (!Array.isArray(obj.p) || !obj.p.length) return null;
            const names = Array.isArray(obj.n) ? obj.n.map((x) => String(x || '').trim().slice(0, 24)) : [];
            const masks = obj.p.map((x) => parseMaskBigInt(x));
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

    function getDeckSignature(hashes) {
        if (!Array.isArray(hashes) || !hashes.length) return '';
        return `${hashes.slice(0, 6).join(',')}:${hashes.length}`;
    }

    function markDeckSwipedLocally(hashes, playerName, playerMask) {
        const sig = getDeckSignature(hashes);
        if (!sig) return;
        try {
            const raw = localStorage.getItem(MY_DECKS_KEY);
            const list = raw ? JSON.parse(raw) : [];
            const next = Array.isArray(list)
                ? list.filter((x) => (typeof x === 'string' ? x : x && x.sig) !== sig)
                : [];
            next.unshift({
                sig,
                name: String(playerName || '').trim().slice(0, 24),
                mask: playerMask !== undefined ? encodeMaskBigInt(playerMask) : '',
            });
            localStorage.setItem(MY_DECKS_KEY, JSON.stringify(next.slice(0, 25)));
        } catch {}
    }

    function getLocalDeckRecord(hashes) {
        const sig = getDeckSignature(hashes);
        if (!sig) return null;
        try {
            const raw = localStorage.getItem(MY_DECKS_KEY);
            const list = raw ? JSON.parse(raw) : [];
            if (!Array.isArray(list)) return null;
            for (const item of list) {
                if (typeof item === 'string' && item === sig) {
                    return { sig, name: '', mask: '' };
                }
                if (item && typeof item === 'object' && item.sig === sig) {
                    return {
                        sig,
                        name: String(item.name || '').trim(),
                        mask: String(item.mask || '').trim(),
                    };
                }
            }
        } catch {}
        return null;
    }

    function hasSwipedDeckLocally(hashes) {
        return Boolean(getLocalDeckRecord(hashes));
    }

    function resolveViewerIndex() {
        if (!game.players.length) return -1;
        if (game.viewerIndex >= 0 && game.viewerIndex < game.players.length) {
            return game.viewerIndex;
        }
        const localRec = getLocalDeckRecord(game.hashes);
        if (localRec) {
            if (localRec.name && localRec.mask) {
                const exact = game.players.findIndex(
                    (p) =>
                        p.name.toLowerCase() === localRec.name.toLowerCase() &&
                        encodeMaskBigInt(p.mask) === localRec.mask
                );
                if (exact >= 0) return exact;
            }
            if (localRec.mask) {
                const byMask = game.players.findIndex((p) => encodeMaskBigInt(p.mask) === localRec.mask);
                if (byMask >= 0) return byMask;
            }
            if (localRec.name) {
                const byName = game.players.findIndex((p) => p.name.toLowerCase() === localRec.name.toLowerCase());
                if (byName >= 0) return byName;
            }
        }
        try {
            const savedName = (localStorage.getItem(NAME_KEY) || '').trim().toLowerCase();
            if (savedName) {
                const matches = game.players
                    .map((p, idx) => ({ p, idx }))
                    .filter((x) => x.p.name.toLowerCase() === savedName);
                if (matches.length === 1) return matches[0].idx;
            }
        } catch {}
        return -1;
    }

    // Toast feedback
    let toastTimer = null;
    function showToast(msg) {
        let el = document.getElementById('dmToast');
        if (!el) {
            el = document.createElement('div');
            el.id = 'dmToast';
            el.className = 'dm-toast';
            el.setAttribute('role', 'status');
            el.setAttribute('aria-live', 'polite');
            document.body.appendChild(el);
        }
        el.textContent = msg;
        el.classList.add('is-visible');
        clearTimeout(toastTimer);
        toastTimer = setTimeout(() => el.classList.remove('is-visible'), 2800);
    }

    // Saved & Meal Plan storage helpers (shared with homepage, watch, meal-plan)
    function loadSavedRecipes() {
        try {
            const raw = localStorage.getItem(SAVED_KEY);
            const parsed = raw ? JSON.parse(raw) : [];
            return Array.isArray(parsed) ? parsed : [];
        } catch {
            return [];
        }
    }

    function isRecipeSaved(link) {
        return loadSavedRecipes().some((r) => r && r.link === link);
    }

    function toggleSaveRecipe(recipe) {
        if (!recipe || !recipe.link) return false;
        const list = loadSavedRecipes();
        const idx = list.findIndex((r) => r && r.link === recipe.link);
        let nowSaved = false;
        if (idx >= 0) {
            list.splice(idx, 1);
            nowSaved = false;
        } else {
            list.unshift({
                title: recipe.title,
                link: recipe.link,
                image: recipe.image,
                blog_name: recipe.blog_name,
            });
            nowSaved = true;
            trackInteraction(recipe._trackLink || recipe.link, 'save');
        }
        try {
            localStorage.setItem(SAVED_KEY, JSON.stringify(list));
            window.dispatchEvent(new Event('sv:saved-changed'));
            if (window.svSyncBottomNav) window.svSyncBottomNav();
        } catch {}
        return nowSaved;
    }

    function addRecipeToMealPlan(day, recipe) {
        if (!PLAN_DAYS.includes(day) || !recipe || !recipe.link) return false;
        let plan = { Mon: [], Tue: [], Wed: [], Thu: [], Fri: [], Sat: [], Sun: [] };
        try {
            const raw = localStorage.getItem(MEAL_PLAN_KEY);
            if (raw) {
                const parsed = JSON.parse(raw);
                PLAN_DAYS.forEach((d) => {
                    if (Array.isArray(parsed[d])) plan[d] = parsed[d];
                });
            }
        } catch {}
        if (plan[day].some((r) => r.link === recipe.link)) {
            showToast(`Already planned for ${day}`);
            return true;
        }
        if (plan[day].length >= 4) {
            showToast(`${day} already has 4 meals — try another day`);
            return false;
        }
        plan[day].push({
            title: recipe.title,
            link: recipe.link,
            image: recipe.image,
            blog_name: recipe.blog_name,
        });
        try {
            localStorage.setItem(MEAL_PLAN_KEY, JSON.stringify(plan));
            window.dispatchEvent(new Event('sv:plan-changed'));
            if (window.svSyncBottomNav) window.svSyncBottomNav();
        } catch {}
        trackInteraction(recipe._trackLink || recipe.link, 'meal_plan');
        showToast(`Added to ${day}’s Meal Plan!`);
        return true;
    }

    function trackInteraction(link, action) {
        try {
            if (!link || !action) return;
            const key = `${action}:${link}`;
            const raw = localStorage.getItem('sv_tracked_events');
            const tracked = raw ? JSON.parse(raw) : {};
            if (tracked[key]) return;
            tracked[key] = Date.now();
            localStorage.setItem('sv_tracked_events', JSON.stringify(tracked));
            fetch(`${SUPABASE_URL}/rest/v1/recipe_interactions`, {
                method: 'POST',
                headers: {
                    apikey: SUPABASE_ANON_KEY,
                    Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
                    'Content-Type': 'application/json',
                    Prefer: 'return=minimal',
                },
                body: JSON.stringify({ link, action }),
                keepalive: true,
            }).catch(() => {});
        } catch {}
    }

    // Theme + Mobile Menu
    function initThemeAndNav() {
        const themeBtn = document.getElementById('themeToggleBtn');
        const navLogo = document.getElementById('navLogoImg');
        const syncThemeUi = () => {
            const dark = document.body.classList.contains('dark-mode');
            if (themeBtn) {
                themeBtn.textContent = dark ? '☀️' : '🌙';
                themeBtn.setAttribute('aria-label', dark ? 'Switch to light mode' : 'Switch to dark mode');
                themeBtn.title = dark ? 'Switch to light mode' : 'Switch to dark mode';
            }
            if (navLogo) navLogo.src = dark ? '/default_darkmode.png?v=2.1' : '/default.png?v=2.1';
        };
        syncThemeUi();
        if (themeBtn) {
            themeBtn.addEventListener('click', () => {
                document.body.classList.toggle('dark-mode');
                const dark = document.body.classList.contains('dark-mode');
                try {
                    if (dark) localStorage.setItem('theme', 'dark');
                    else localStorage.removeItem('theme');
                } catch {}
                syncThemeUi();
            });
        }
        const ham = document.getElementById('hamburgerBtn');
        const links = document.getElementById('navLinks');
        if (ham && links) {
            ham.addEventListener('click', () => links.classList.toggle('active'));
        }
    }

    function normalizeWatchVideo(v) {
        if (!v || !v.id || !v.title) return null;
        const vid = String(v.id).trim();
        if (!vid) return null;

        const cats = Array.isArray(v.categories) ? v.categories : [];
        const notes = Array.isArray(v.recipe_notes) ? v.recipe_notes : [];
        const haystack = `${v.title} ${notes.join(' ')}`.toLowerCase();

        let m = 0;
        if (cats.includes('meal')) m |= MASK_MEAL;
        if (cats.includes('sweet')) m |= MASK_SWEET;
        if (cats.includes('snack')) m |= MASK_SNACK;
        if (cats.includes('protein')) m |= MASK_PROTEIN;
        if (cats.includes('travel')) m |= MASK_TRAVEL;
        if (/\b(almond|cashew|walnut|pecan|peanut|pistachio|hazelnut|macadamia|pine nut|nut butter)\b/.test(haystack)) {
            m |= MASK_HAS_NUT;
        }
        if (/\b(tofu|tempeh|edamame|soy sauce|tamari|miso|soymilk|soy milk|tvp)\b/.test(haystack)) {
            m |= MASK_HAS_SOY;
        }
        if (/\b(salad|fresh|lemon|lime|herb|cucumber|avocado|bowl|summer|spring|crispy|crunch)\b/.test(haystack)) {
            m |= MASK_FRESH;
        }
        if (/\b(pasta|burger|pizza|mac|cheese|cheesy|creamy|lasagna|fried|crispy|noodle|taco|loaded|comfort)\b/.test(haystack)) {
            m |= MASK_COMFORT;
        }
        if (/\b(soup|stew|curry|chili|broth|brothy|ragu|bake|baked|roasted|warm|cozy|winter|autumn|pot)\b/.test(haystack)) {
            m |= MASK_COZY;
        }

        let cz = 0;
        if (/\b(pasta|lasagna|gnocchi|risotto|pesto|marinara|arancini|ziti|italian|parmesan|alfredo|bolognese|focaccia|tiramisu|ravioli)\b/.test(haystack)) cz |= CUISINE_BITS.Italian;
        if (/\b(taco|enchilada|burrito|quesadilla|salsa|guacamole|fajita|mexican|chipotle|poblano|tortilla|nachos|elote)\b/.test(haystack)) cz |= CUISINE_BITS.Mexican;
        if (/\b(ramen|udon|soba|pad thai|stir fry|dumpling|gyoza|bulgogi|kimchi|teriyaki|gochujang|miso|sesame|fried rice|mantou|bao|bibimbap|dan dan|katsu|sushi|korean|japanese|chinese|thai|vietnamese)\b/.test(haystack)) cz |= CUISINE_BITS.Asian;
        if (/\b(curry|masala|tikka|dal|daal|chana|paneer|biryani|naan|samosa|palak|tandoori|korma|indian|pakora|chutney)\b/.test(haystack)) cz |= CUISINE_BITS.Indian;
        if (/\b(mediterranean|greek|falafel|tzatziki|olive|orzo|gyro|spanakopita|baba ganoush|tabbouleh)\b/.test(haystack)) cz |= CUISINE_BITS.Mediterranean;
        if (/\b(harissa|shawarma|za'?atar|shakshuka|tahini|hummus|muhammara|fattoush|middle eastern|kofta|baklava)\b/.test(haystack)) cz |= CUISINE_BITS['Middle Eastern'];
        if (/\b(burger|mac and cheese|cornbread|bbq|barbecue|sloppy joe|buffalo|chili|pancake|waffle|biscuit|grilled cheese|meatball|wings)\b/.test(haystack)) cz |= CUISINE_BITS.American;

        const specialTags = [];
        if (cats.includes('quick') || /\b(quick|easy|10 min|15 min|20 min|5 ingredient|4 ingredient)\b/.test(haystack)) specialTags.push('Easy');
        if (/\b(gluten[- ]?free|\bgf\b)\b/.test(haystack)) specialTags.push('GF');
        if (/\b(budget|cheap|affordable)\b/.test(haystack)) specialTags.push('Budget');
        if (/\b(wfpb|oil[- ]?free|whole food)\b/.test(haystack)) specialTags.push('WFPB');

        const cleanNotes = notes
            .map((line) => String(line || '').replace(/^[\s•‣*\-–—]+/, '').trim())
            .filter((line) => line.length >= 3 && line.length <= 68 && !/(http|@|subscribe|code|discount|camera|lens|cookbook|follow|link in|screenshot|affiliate|blog|amazon)/i.test(line))
            .slice(0, 4);

        const watchPath = `/watch/?v=${encodeURIComponent(vid)}`;
        const trackLink = v.recipe_url || `https://www.youtube.com/shorts/${vid}`;

        return {
            _isWatchVideo: true,
            _videoId: vid,
            _hashKey: `https://searchveg.com/watch/${vid}`,
            _recipeUrl: v.recipe_url || '',
            _trackLink: trackLink,
            title: String(v.title).trim(),
            blog_name: v.creator || 'SearchVeg Watch',
            link: watchPath,
            image: v.no_oar2 ? (v.thumb || `https://i.ytimg.com/vi/${vid}/hqdefault.jpg`) : `https://i.ytimg.com/vi/${vid}/oar2.jpg`,
            _fallbackImage: v.thumb || `https://i.ytimg.com/vi/${vid}/hqdefault.jpg`,
            ing: cleanNotes,
            special_tags: specialTags,
            m,
            cz,
        };
    }

    // Load recipe index + Watch Shorts index in parallel
    async function loadRecipes() {
        const loadRecipesTask = (async () => {
            try {
                const resp = await fetch('/data.json');
                if (!resp.ok) throw new Error('data.json unavailable');
                const list = await resp.json();
                if (Array.isArray(list) && list.length) {
                    allRecipes = list.filter((r) => r && r.link && r.title && r.image && r.image.startsWith('http'));
                }
            } catch {
                try {
                    const resp2 = await fetch('/data-initial.json');
                    const list2 = await resp2.json();
                    if (Array.isArray(list2)) {
                        allRecipes = list2.filter((r) => r && r.link && r.title && r.image && r.image.startsWith('http'));
                    }
                } catch {}
            }
        })();

        const loadVideosTask = (async () => {
            try {
                const resp = await fetch('/videos.json');
                if (!resp.ok) throw new Error('videos.json unavailable');
                const payload = await resp.json();
                const list = Array.isArray(payload?.videos) ? payload.videos : [];
                allVideos = list.map(normalizeWatchVideo).filter(Boolean);
            } catch {
                try {
                    const resp2 = await fetch('/videos-initial.json');
                    const payload2 = await resp2.json();
                    const list2 = Array.isArray(payload2?.videos) ? payload2.videos : [];
                    allVideos = list2.map(normalizeWatchVideo).filter(Boolean);
                } catch {
                    allVideos = [];
                }
            }
        })();

        await Promise.all([loadRecipesTask, loadVideosTask]);

        recipeByHash = new Map();
        for (let i = 0; i < allRecipes.length; i++) {
            const h = hashRecipeLink(allRecipes[i].link);
            if (!recipeByHash.has(h)) recipeByHash.set(h, allRecipes[i]);
        }
        for (let i = 0; i < allVideos.length; i++) {
            const h = hashRecipeLink(allVideos[i]._hashKey);
            if (!recipeByHash.has(h)) recipeByHash.set(h, allVideos[i]);
        }
        isLoaded = true;
    }

    function matchesSetupFilters(r, cuisineMask) {
        const m = typeof r.m === 'number' ? r.m : 0;
        const cz = typeof r.cz === 'number' ? r.cz : 0;
        const rTags = Array.isArray(r.special_tags) ? r.special_tags : [];

        if (setupState.course === 'meal' && !(m & MASK_MEAL)) return false;
        if (setupState.course === 'sweet' && !(m & MASK_SWEET)) return false;
        if (setupState.course === 'snack' && !(m & MASK_SNACK)) return false;

        if (cuisineMask && !(cz & cuisineMask)) return false;

        for (const t of setupState.tags) {
            if (t === 'Protein') {
                if (!(m & MASK_PROTEIN)) return false;
            } else if (t === 'Travel') {
                if (!(m & MASK_TRAVEL)) return false;
            } else if (!rTags.includes(t)) {
                return false;
            }
        }

        for (const d of setupState.diets) {
            if (d === 'Nut Free' && (m & MASK_HAS_NUT)) return false;
            if (d === 'Soy Free' && (m & MASK_HAS_SOY)) return false;
        }

        if (setupState.moods.size > 0) {
            let moodOk = false;
            if (setupState.moods.has('Fresh') && (m & MASK_FRESH)) moodOk = true;
            if (setupState.moods.has('Comfort') && (m & MASK_COMFORT)) moodOk = true;
            if (setupState.moods.has('Cozy') && (m & MASK_COZY)) moodOk = true;
            if (!moodOk) return false;
        }
        return true;
    }

    // Filter matching pool from setupState (recipes + optional Watch videos)
    function getFilteredPools() {
        const cuisineMask = Array.from(setupState.cuisines).reduce((acc, c) => acc | (CUISINE_BITS[c] || 0), 0);
        const recipes = allRecipes.filter((r) => matchesSetupFilters(r, cuisineMask));
        const videos = setupState.includeVideos ? allVideos.filter((v) => matchesSetupFilters(v, cuisineMask)) : [];
        return { recipes, videos };
    }

    function buildFilterSummaryLabel() {
        const parts = [];
        if (setupState.course === 'meal') parts.push('Dinners');
        else if (setupState.course === 'sweet') parts.push('Sweets');
        else if (setupState.course === 'snack') parts.push('Snacks');
        else parts.push('All Vegan');

        const cuisines = Array.from(setupState.cuisines);
        if (cuisines.length === 1) parts.push(cuisines[0]);
        else if (cuisines.length > 1) parts.push(`${cuisines[0]} +${cuisines.length - 1}`);

        const extras = [...setupState.tags, ...setupState.diets, ...setupState.moods];
        extras.slice(0, 2).forEach((x) => parts.push(x === 'Protein' ? 'High Protein' : (x === 'Travel' ? 'Travel-Friendly' : x)));
        if (extras.length > 2) parts.push(`+${extras.length - 2}`);

        return parts.join(' · ').slice(0, 58);
    }

    function formatDeckPhrase(total, filterLabel) {
        const rawParts = String(filterLabel || '')
            .split('·')
            .map((s) => s.trim())
            .filter((s) => s && s.toLowerCase() !== 'videos' && !/^\+\d+$/.test(s));

        let courseNoun = total === 1 ? 'vegan recipe' : 'vegan recipes';
        let rest = rawParts;
        if (rawParts.length > 0) {
            const first = rawParts[0].toLowerCase();
            if (first === 'dinners' || first === 'dinner') {
                courseNoun = total === 1 ? 'vegan dinner' : 'vegan dinners';
                rest = rawParts.slice(1);
            } else if (first === 'sweets' || first === 'sweet') {
                courseNoun = total === 1 ? 'vegan sweet' : 'vegan sweets';
                rest = rawParts.slice(1);
            } else if (first === 'snacks' || first === 'snack') {
                courseNoun = total === 1 ? 'vegan snack' : 'vegan snacks';
                rest = rawParts.slice(1);
            } else if (first === 'all vegan' || first === 'vegan recipes' || first === 'everything') {
                courseNoun = total === 1 ? 'vegan recipe' : 'vegan recipes';
                rest = rawParts.slice(1);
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
        };

        const adjectives = [];
        const cuisines = [];
        for (const item of rest) {
            const cleaned = item.replace(/\s*\+\d+$/, '').trim();
            if (!cleaned) continue;
            const low = cleaned.toLowerCase();
            if (cuisineSet.has(low)) cuisines.push(cleaned);
            else if (modMap[low]) adjectives.push(modMap[low]);
            else adjectives.push(cleaned.toLowerCase());
        }

        const mods = [...adjectives, ...cuisines].slice(0, 2);
        const modPrefix = mods.length ? `${mods.join(' ')} ` : '';
        return `${total} ${modPrefix}${courseNoun}`;
    }

    function shuffleArray(arr) {
        const copy = arr.slice();
        for (let i = copy.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            const tmp = copy[i];
            copy[i] = copy[j];
            copy[j] = tmp;
        }
        return copy;
    }

    function pickFromPoolWithVariety(pool, count, creatorCounts) {
        if (!count || !pool.length) return [];
        const shuffled = shuffleArray(pool);
        const picked = [];
        const overflow = [];
        const maxPerCreator = count > 24 ? 3 : 2;
        for (const r of shuffled) {
            if (picked.length >= count) break;
            const c = getDisplayBlog(r.blog_name);
            const seen = creatorCounts.get(c) || 0;
            if (seen < maxPerCreator) {
                picked.push(r);
                creatorCounts.set(c, seen + 1);
            } else {
                overflow.push(r);
            }
        }
        for (const r of overflow) {
            if (picked.length >= count) break;
            picked.push(r);
        }
        return picked;
    }

    function pickDiverseDeck(recipePool, videoPool, count) {
        const creatorCounts = new Map();
        if (!setupState.includeVideos || !videoPool.length) {
            return pickFromPoolWithVariety(recipePool, count, creatorCounts);
        }

        // Mix ~35% Watch videos into the deck so toggling Videos ON feels noticeable & fun
        const desiredVideos = Math.min(videoPool.length, Math.max(1, Math.round(count * 0.35)));
        const desiredRecipes = Math.min(recipePool.length, Math.max(0, count - desiredVideos));
        const extraVideos = Math.min(videoPool.length - desiredVideos, Math.max(0, count - desiredVideos - desiredRecipes));
        const totalVideos = desiredVideos + extraVideos;
        const totalRecipes = Math.min(recipePool.length, count - totalVideos);

        const pickedVideos = pickFromPoolWithVariety(videoPool, totalVideos, creatorCounts);
        const pickedRecipes = pickFromPoolWithVariety(recipePool, totalRecipes, creatorCounts);
        return shuffleArray([...pickedRecipes, ...pickedVideos]);
    }

    function getUnseenBonusPools() {
        const seenHashes = new Set(game.hashes);
        const isUnseen = (item) => {
            const h = hashRecipeLink(item._hashKey || item.link);
            return !seenHashes.has(h);
        };

        const { recipes: filtRecipes, videos: filtVideos } = getFilteredPools();
        const unseenFilteredRecipes = filtRecipes.filter(isUnseen);
        const unseenFilteredVideos = filtVideos.filter(isUnseen);

        const filteredHashSet = new Set([
            ...unseenFilteredRecipes.map((r) => hashRecipeLink(r._hashKey || r.link)),
            ...unseenFilteredVideos.map((v) => hashRecipeLink(v._hashKey || v.link)),
        ]);

        const matchesCourseOnly = (item) => {
            const m = typeof item.m === 'number' ? item.m : 0;
            if (setupState.course === 'meal' && !(m & MASK_MEAL)) return false;
            if (setupState.course === 'sweet' && !(m & MASK_SWEET)) return false;
            if (setupState.course === 'snack' && !(m & MASK_SNACK)) return false;
            return true;
        };

        const isFallbackCandidate = (item) => {
            const h = hashRecipeLink(item._hashKey || item.link);
            return !seenHashes.has(h) && !filteredHashSet.has(h);
        };

        let fallbackRecipes = allRecipes.filter((r) => isFallbackCandidate(r) && matchesCourseOnly(r));
        let fallbackVideos = setupState.includeVideos
            ? allVideos.filter((v) => isFallbackCandidate(v) && matchesCourseOnly(v))
            : [];

        if (fallbackRecipes.length + fallbackVideos.length < BONUS_BATCH_SIZE) {
            fallbackRecipes = allRecipes.filter(isFallbackCandidate);
            fallbackVideos = setupState.includeVideos ? allVideos.filter(isFallbackCandidate) : [];
        }

        return {
            filteredRecipes: unseenFilteredRecipes,
            filteredVideos: unseenFilteredVideos,
            fallbackRecipes,
            fallbackVideos,
        };
    }

    function getBonusBatchPlan(desiredCount) {
        const wanted = Math.max(1, desiredCount || BONUS_BATCH_SIZE);
        const remainingCap = Math.max(0, MAX_DECK_CARDS - game.deck.length);
        if (remainingCap <= 0) {
            return { count: 0, broadened: false };
        }
        const pools = getUnseenBonusPools();
        const filteredTotal = pools.filteredRecipes.length + pools.filteredVideos.length;
        const fallbackTotal = pools.fallbackRecipes.length + pools.fallbackVideos.length;
        const count = Math.min(wanted, remainingCap, filteredTotal + fallbackTotal);
        return {
            count,
            broadened: filteredTotal < count && fallbackTotal > 0,
            ...pools,
        };
    }

    function pickBonusBatchCards(desiredCount) {
        const plan = getBonusBatchPlan(desiredCount || BONUS_BATCH_SIZE);
        if (!plan.count) return { cards: [], hashes: [], broadened: false };

        const filteredCount = Math.min(plan.count, plan.filteredRecipes.length + plan.filteredVideos.length);
        const primary = filteredCount > 0
            ? pickDiverseDeck(plan.filteredRecipes, plan.filteredVideos, filteredCount)
            : [];

        const needFallback = plan.count - primary.length;
        const secondary = needFallback > 0
            ? pickDiverseDeck(plan.fallbackRecipes, plan.fallbackVideos, needFallback)
            : [];

        const existing = new Set(game.hashes);
        const cards = [];
        const hashes = [];
        for (const item of [...primary, ...secondary]) {
            const h = hashRecipeLink(item._hashKey || item.link);
            if (existing.has(h)) continue;
            existing.add(h);
            cards.push(item);
            hashes.push(h);
            if (cards.length >= plan.count) break;
        }
        return { cards, hashes, broadened: secondary.length > 0 };
    }

    function canOfferMoreCardsForOg() {
        return Boolean(
            game.canExtendDeck &&
            game.deck.length < MAX_DECK_CARDS &&
            getBonusBatchPlan(1).count > 0
        );
    }

    function appendBonusBatchAndResume() {
        const batch = pickBonusBatchCards(BONUS_BATCH_SIZE);
        const moreModal = document.getElementById('dmMoreCardsModal');
        if (moreModal) moreModal.hidden = true;

        if (!batch.cards.length) {
            showToast('No more recipes available to add right now.');
            finishCurrentPlayerTurn({ forceFinish: true });
            return false;
        }

        game.deck.push(...batch.cards);
        game.hashes.push(...batch.hashes);
        game.bonusRounds += 1;

        if (window.location.search) {
            window.history.replaceState({}, '', '/match/');
        }
        showScreen('PLAYING', { skipScroll: true });
        mountCardStack(null);

        const yesSoFar = game.currentVotes.filter(Boolean).length;
        const needed = Math.max(1, MIN_RECOMMENDED_YES - yesSoFar);
        showToast(
            `${batch.cards.length} more recipes dealt — say YES to ${needed} more to hit ${MIN_RECOMMENDED_YES}+!`
        );
        return true;
    }

    function resumeOgSwipeWithMoreCards() {
        if (game.players.length !== 1 || !canOfferMoreCardsForOg()) return;
        const p1 = game.players[0];
        const restoredVotes = [];
        for (let i = 0; i < game.deck.length; i++) {
            restoredVotes.push(hasVoteBit(p1.mask, i));
        }
        game.currentPlayer = p1.name;
        game.currentVotes = restoredVotes;
        game.currentIdx = game.deck.length;
        game.players = [];
        game.viewerIndex = -1;
        game.roomId = '';
        game.hostSecret = '';
        game.pushSubscribed = false;
        game.autoSentToRoom = false;
        game.goalCelebrated = restoredVotes.filter(Boolean).length >= MIN_RECOMMENDED_YES;
        appendBonusBatchAndResume();
    }

    function openMoreCardsModal(yesCount, plan) {
        const modal = document.getElementById('dmMoreCardsModal');
        const meterEl = document.getElementById('dmMoreCardsMeter');
        const titleEl = document.getElementById('dmMoreCardsTitle');
        const descEl = document.getElementById('dmMoreCardsDesc');
        const confirmBtn = document.getElementById('dmMoreCardsConfirmBtn');
        const skipBtn = document.getElementById('dmMoreCardsSkipBtn');
        if (!modal) {
            finishCurrentPlayerTurn({ forceFinish: true });
            return;
        }

        const batchCount = plan.count;
        const totalSwiped = game.deck.length;
        const heartsHtml = Array.from({ length: MIN_RECOMMENDED_YES }, (_, i) =>
            `<span class="dm-goal-heart${i < yesCount ? ' is-filled' : ''}" aria-hidden="true">${i < yesCount ? '♥' : '♡'}</span>`
        ).join('');
        if (meterEl) {
            meterEl.innerHTML =
                `<span class="dm-goal-hearts">${heartsHtml}</span>` +
                `<span>${yesCount} of ${MIN_RECOMMENDED_YES}+ YES picks</span>`;
        }

        const isFollowUpRound = game.bonusRounds > 0;
        if (titleEl) {
            if (yesCount === 0) {
                titleEl.textContent = isFollowUpRound
                    ? `Still no YES picks — swipe ${batchCount} more?`
                    : `No YES picks yet — swipe ${batchCount} more?`;
            } else if (yesCount === 1) {
                titleEl.textContent = isFollowUpRound
                    ? `Still at 1 YES pick — swipe ${batchCount} more?`
                    : `Only 1 YES pick — swipe ${batchCount} more?`;
            } else {
                titleEl.textContent = isFollowUpRound
                    ? `Just 1 more for 3+ — swipe ${batchCount} more?`
                    : `Almost at 3+ — swipe ${batchCount} more?`;
            }
        }

        if (descEl) {
            const broadenNote = plan.broadened
                ? ' We’ll mix in a few fresh vegan picks beyond your filters.'
                : '';
            if (yesCount === 0) {
                descEl.textContent =
                    `You passed on all ${totalSwiped} recipes so far. Swipe ${batchCount} more to pick at least ${MIN_RECOMMENDED_YES} favorites so you have great odds of matching!${broadenNote}`;
            } else if (yesCount === 1) {
                descEl.textContent =
                    `With just 1 YES pick out of ${totalSwiped}, matching is tough! Swipe ${batchCount} more recipes to aim for ${MIN_RECOMMENDED_YES}+ and boost your odds of a match.${broadenNote}`;
            } else {
                descEl.textContent =
                    `You said YES to 2 recipes so far. Swipe ${batchCount} more to reach ${MIN_RECOMMENDED_YES}+ YES picks for much better odds of matching!${broadenNote}`;
            }
        }

        if (confirmBtn) {
            confirmBtn.textContent = `Swipe ${batchCount} More ${batchCount === 1 ? 'Recipe' : 'Recipes'} →`;
        }
        if (skipBtn) {
            skipBtn.textContent = yesCount > 0
                ? `Continue with ${yesCount} ${yesCount === 1 ? 'Pick' : 'Picks'}`
                : 'Change Filters / New Deck';
        }

        modal.hidden = false;
        setTimeout(() => confirmBtn && confirmBtn.focus(), 40);
    }

    // Screen switcher
    let activeScreen = 'SETUP';
    function showScreen(name, opts) {
        const changed = activeScreen !== name;
        activeScreen = name;
        if (name !== 'PLAYING') {
            teardownActiveCardVideo();
        }
        if (name !== 'RESULTS') {
            stopHostRoomPolling();
        }
        document.getElementById('dmSetupScreen').hidden = name !== 'SETUP';
        document.getElementById('dmInviteScreen').hidden = name !== 'INVITE';
        document.getElementById('dmPlayScreen').hidden = name !== 'PLAYING';
        document.getElementById('dmResultsScreen').hidden = name !== 'RESULTS';
        if (changed && !(opts && opts.skipScroll)) {
            window.scrollTo({ top: 0, behavior: 'smooth' });
        }
    }

    function blurActiveTextInput() {
        const active = document.activeElement;
        if (
            active &&
            typeof active.blur === 'function' &&
            (active.tagName === 'TEXTAREA' ||
                (active.tagName === 'INPUT' &&
                    !['range', 'checkbox', 'radio', 'button', 'submit', 'reset'].includes(
                        (active.type || 'text').toLowerCase()
                    )))
        ) {
            try { active.blur(); } catch {}
        }
    }

    function syncSliderFill(slider, val) {
        if (!slider) return;
        const pct = ((val - MIN_CARDS) / (MAX_CARDS - MIN_CARDS)) * 100;
        const fill = document.getElementById('dmSliderFill');
        if (fill) {
            const thumbOffsetPx = 13 - (pct / 100) * 26;
            fill.style.width = `calc(${pct.toFixed(2)}% + ${thumbOffsetPx.toFixed(2)}px)`;
        }
        const readout = document.getElementById('dmCountValue');
        if (readout) readout.textContent = String(val);
    }

    function formatSetupFilterSummary(items, fallback) {
        if (!items.length) return fallback;
        if (items.length <= 2) return items.join(', ');
        return `${items.slice(0, 2).join(', ')} +${items.length - 2}`;
    }

    function syncSetupDisclosureSummaries() {
        const cuisineBox = document.getElementById('dmCuisineBox');
        const cuisineSummary = document.getElementById('dmCuisineSummary');
        const cuisineList = Array.from(setupState.cuisines);
        if (cuisineBox) cuisineBox.classList.toggle('has-active', cuisineList.length > 0);
        if (cuisineSummary) cuisineSummary.textContent = formatSetupFilterSummary(cuisineList, 'Any cuisine');

        const tagLabelMap = {
            Easy: 'Quick & Easy',
            Protein: 'High Protein',
            GF: 'Gluten Free',
            Travel: 'Travel-Friendly',
        };
        const tagBox = document.getElementById('dmTagBox');
        const tagSummary = document.getElementById('dmTagSummary');
        const tagList = [...setupState.tags, ...setupState.diets, ...setupState.moods]
            .map((val) => tagLabelMap[val] || val);
        if (tagBox) tagBox.classList.toggle('has-active', tagList.length > 0);
        if (tagSummary) tagSummary.textContent = formatSetupFilterSummary(tagList, 'Optional');

        const videosBox = document.getElementById('dmVideosBox');
        const videosSummary = document.getElementById('dmVideosSummary');
        if (videosBox) videosBox.classList.toggle('has-active', !setupState.includeVideos);
        if (videosSummary) videosSummary.textContent = setupState.includeVideos ? 'On' : 'Off';
    }

    function setSetupDisclosureOpen(toggleId, panelId, isOpen) {
        const toggle = document.getElementById(toggleId);
        const panel = document.getElementById(panelId);
        if (!toggle || !panel) return;
        toggle.setAttribute('aria-expanded', String(Boolean(isOpen)));
        panel.hidden = !isOpen;
    }

    function updateSetupPoolUi() {
        const statusEl = document.getElementById('dmPoolStatus');
        const startBtn = document.getElementById('dmStartBtn');
        const resetBtn = document.getElementById('dmResetFiltersBtn');
        syncSetupDisclosureSummaries();
        if (!statusEl || !startBtn) return;

        const hasCustom =
            setupState.course !== 'meal' ||
            setupState.cuisines.size > 0 ||
            setupState.tags.size > 0 ||
            setupState.diets.size > 0 ||
            setupState.moods.size > 0 ||
            !setupState.includeVideos;
        if (resetBtn) resetBtn.hidden = !hasCustom;

        if (!isLoaded) {
            statusEl.textContent = '';
            statusEl.hidden = true;
            statusEl.classList.remove('is-warn');
            startBtn.disabled = true;
            return;
        }

        const { recipes, videos } = getFilteredPools();
        const totalMatching = recipes.length + videos.length;
        const actualCount = Math.min(setupState.count, totalMatching);
        if (totalMatching === 0) {
            statusEl.textContent = 'No recipes match that combo — try removing a filter.';
            statusEl.classList.add('is-warn');
            statusEl.hidden = false;
            startBtn.disabled = true;
            startBtn.textContent = 'Deal the Cards →';
        } else {
            statusEl.textContent = '';
            statusEl.classList.remove('is-warn');
            statusEl.hidden = true;
            startBtn.disabled = false;
            startBtn.textContent = `Deal ${actualCount} Cards →`;
        }
    }

    function wireSetupControls() {
        const nameInput = document.getElementById('dmPlayerName');
        try {
            const savedName = localStorage.getItem(NAME_KEY);
            if (savedName && nameInput) nameInput.value = savedName;
        } catch {}

        if (nameInput) {
            nameInput.addEventListener('keydown', (ev) => {
                if (ev.key === 'Enter') {
                    ev.preventDefault();
                    nameInput.blur();
                }
            });
        }

        // Dismiss text-input focus/keyboard cleanly on mobile when moving to the slider, chips, toggle, or other setup controls
        const setupScreen = document.getElementById('dmSetupScreen');
        if (setupScreen) {
            const dismissOnOtherControl = (ev) => {
                const t = ev.target;
                if (!t || !t.closest) return;
                if (t.closest('input:not([type="range"]):not([type="checkbox"]), textarea, label[for="dmPlayerName"]')) return;
                blurActiveTextInput();
            };
            setupScreen.addEventListener('pointerdown', dismissOnOtherControl, { passive: true });
            setupScreen.addEventListener('touchstart', dismissOnOtherControl, { passive: true });
        }

        // Collapsible optional filters (Cuisines, Diet & Vibe, Include Watch Videos)
        [
            ['dmCuisineToggle', 'dmCuisinePanel'],
            ['dmTagToggle', 'dmTagPanel'],
            ['dmVideosToggle', 'dmVideosPanel'],
        ].forEach(([toggleId, panelId]) => {
            const toggle = document.getElementById(toggleId);
            const panel = document.getElementById(panelId);
            if (!toggle || !panel) return;
            toggle.addEventListener('click', (ev) => {
                blurActiveTextInput();
                const isOpen = toggle.getAttribute('aria-expanded') === 'true';
                setSetupDisclosureOpen(toggleId, panelId, !isOpen);
                if (ev.detail > 0) toggle.blur();
            });
        });

        // Count slider (5–50, default 20)
        const slider = document.getElementById('dmCountSlider');
        const sliderWrap = slider ? slider.closest('.dm-slider-wrap') : null;
        if (slider) {
            slider.value = String(setupState.count);
            syncSliderFill(slider, setupState.count);
            const handleSliderUpdate = () => {
                blurActiveTextInput();
                const raw = parseInt(slider.value, 10);
                setupState.count = Math.max(MIN_CARDS, Math.min(MAX_CARDS, Number.isFinite(raw) ? raw : DEFAULT_CARDS));
                syncSliderFill(slider, setupState.count);
                updateSetupPoolUi();
            };
            slider.addEventListener('pointerdown', blurActiveTextInput, { passive: true });
            slider.addEventListener('touchstart', blurActiveTextInput, { passive: true });
            if (sliderWrap) {
                sliderWrap.addEventListener('pointerdown', blurActiveTextInput, { passive: true });
                sliderWrap.addEventListener('touchstart', blurActiveTextInput, { passive: true });
            }
            slider.addEventListener('input', handleSliderUpdate);
            slider.addEventListener('change', handleSliderUpdate);
        }

        // Course buttons (single-select)
        document.querySelectorAll('#dmCourseGroup .dm-chip').forEach((btn) => {
            btn.addEventListener('click', (ev) => {
                setupState.course = btn.dataset.course || 'meal';
                document.querySelectorAll('#dmCourseGroup .dm-chip').forEach((b) => {
                    const sel = b === btn;
                    b.classList.toggle('is-selected', sel);
                    b.setAttribute('aria-pressed', String(sel));
                });
                if (ev.detail > 0) btn.blur();
                updateSetupPoolUi();
            });
        });

        // Cuisine buttons (multi-select)
        document.querySelectorAll('#dmCuisineGroup .dm-chip').forEach((btn) => {
            btn.addEventListener('click', (ev) => {
                const c = btn.dataset.cuisine;
                if (setupState.cuisines.has(c)) setupState.cuisines.delete(c);
                else setupState.cuisines.add(c);
                const sel = setupState.cuisines.has(c);
                btn.classList.toggle('is-selected', sel);
                btn.setAttribute('aria-pressed', String(sel));
                if (ev.detail > 0) btn.blur();
                updateSetupPoolUi();
            });
        });

        // Tag / Diet / Mood buttons (multi-select)
        document.querySelectorAll('#dmTagGroup .dm-chip').forEach((btn) => {
            btn.addEventListener('click', (ev) => {
                const kind = btn.dataset.filterType;
                const val = btn.dataset.val;
                const targetSet = kind === 'diet' ? setupState.diets : (kind === 'mood' ? setupState.moods : setupState.tags);
                if (targetSet.has(val)) targetSet.delete(val);
                else targetSet.add(val);
                const sel = targetSet.has(val);
                btn.classList.toggle('is-selected', sel);
                btn.setAttribute('aria-pressed', String(sel));
                if (ev.detail > 0) btn.blur();
                updateSetupPoolUi();
            });
        });

        // Include Watch Videos toggle
        const videosToggle = document.getElementById('dmIncludeVideosToggle');
        if (videosToggle) {
            videosToggle.checked = Boolean(setupState.includeVideos);
            videosToggle.setAttribute('aria-checked', String(setupState.includeVideos));
            videosToggle.addEventListener('change', () => {
                blurActiveTextInput();
                setupState.includeVideos = Boolean(videosToggle.checked);
                videosToggle.setAttribute('aria-checked', String(setupState.includeVideos));
                updateSetupPoolUi();
            });
        }

        // Reset filters
        document.getElementById('dmResetFiltersBtn')?.addEventListener('click', () => {
            setupState.course = 'meal';
            setupState.cuisines.clear();
            setupState.tags.clear();
            setupState.diets.clear();
            setupState.moods.clear();
            setupState.includeVideos = true;
            if (videosToggle) {
                videosToggle.checked = true;
                videosToggle.setAttribute('aria-checked', 'true');
            }
            document.querySelectorAll('#dmCourseGroup .dm-chip').forEach((b) => {
                const sel = b.dataset.course === 'meal';
                b.classList.toggle('is-selected', sel);
                b.setAttribute('aria-pressed', String(sel));
            });
            document.querySelectorAll('#dmCuisineGroup .dm-chip, #dmTagGroup .dm-chip').forEach((b) => {
                b.classList.remove('is-selected');
                b.setAttribute('aria-pressed', 'false');
            });
            setSetupDisclosureOpen('dmCuisineToggle', 'dmCuisinePanel', false);
            setSetupDisclosureOpen('dmTagToggle', 'dmTagPanel', false);
            setSetupDisclosureOpen('dmVideosToggle', 'dmVideosPanel', false);
            updateSetupPoolUi();
        });

        // Start game
        document.getElementById('dmStartBtn')?.addEventListener('click', () => {
            const { recipes, videos } = getFilteredPools();
            const totalPool = recipes.length + videos.length;
            if (!totalPool) return;
            const picked = pickDiverseDeck(recipes, videos, Math.min(setupState.count, totalPool));
            const rawName = (document.getElementById('dmPlayerName')?.value || '').trim().slice(0, 24);
            if (rawName) {
                try { localStorage.setItem(NAME_KEY, rawName); } catch {}
            }
            game.deck = picked;
            game.hashes = picked.map((r) => hashRecipeLink(r._hashKey || r.link));
            game.filterLabel = buildFilterSummaryLabel();
            game.players = [];
            game.viewerIndex = -1;
            game.currentPlayer = rawName || 'Player 1';
            game.currentIdx = 0;
            game.currentVotes = [];
            game.canExtendDeck = true;
            game.bonusRounds = 0;
            game.goalCelebrated = false;
            game.roomId = '';
            game.hostSecret = '';
            game.pushSubscribed = false;
            game.autoSentToRoom = false;

            if (window.location.search) {
                window.history.replaceState({}, '', '/match/');
            }
            startSwipeSession();
        });
    }

    // ==========================================================================
    // Invitation Landing (when ?g=<token> is opened)
    // ==========================================================================
    function openInviteScreen(decoded) {
        const resolvedDeck = [];
        const resolvedHashes = [];
        const validBitIndices = [];

        decoded.d.forEach((h, idx) => {
            const rec = recipeByHash.get(h);
            if (rec) {
                resolvedDeck.push(rec);
                resolvedHashes.push(h);
                validBitIndices.push(idx);
            }
        });

        if (resolvedDeck.length === 0) {
            showToast('That Meal Match link expired — deal a fresh round!');
            showScreen('SETUP');
            return;
        }

        // Remap BigInt bitmasks in case any recipe was dropped from index
        const players = decoded.p.map((origMask, pIdx) => {
            let newMask = 0n;
            validBitIndices.forEach((oldBit, newBit) => {
                if (hasVoteBit(origMask, oldBit)) newMask |= (1n << BigInt(newBit));
            });
            return {
                name: decoded.n[pIdx] || `Player ${pIdx + 1}`,
                mask: newMask,
            };
        });

        game.deck = resolvedDeck;
        game.hashes = resolvedHashes;
        game.filterLabel = decoded.f || 'Vegan Recipes';
        game.players = players;
        game.viewerIndex = -1;
        game.canExtendDeck = false;
        game.bonusRounds = 0;
        game.goalCelebrated = false;

        // If this device already swiped this deck and 2+ players are in the link
        // (e.g. Player 2 or 3 sent results back to Player 1), jump straight to Results!
        if (players.length >= 2 && hasSwipedDeckLocally(resolvedHashes)) {
            renderResultsScreen({ celebrate: true });
            return;
        }

        const titleEl = document.getElementById('dmInviteTitle');
        const leadEl = document.getElementById('dmInviteLead');
        const summaryEl = document.getElementById('dmInviteSummary');
        const joinNameInput = document.getElementById('dmJoinPlayerName');
        const viewResultsBtn = document.getElementById('dmViewResultsBtn');

        try {
            const savedName = localStorage.getItem(NAME_KEY);
            if (savedName && joinNameInput && !players.some((p) => p.name.toLowerCase() === savedName.toLowerCase())) {
                joinNameInput.value = savedName;
            }
        } catch {}

        const host = players[0];
        const hostYes = countBits(host.mask, resolvedDeck.length);
        const total = resolvedDeck.length;
        const estMin = total <= 15 ? '~1 min' : (total <= 30 ? '~2 min' : '~3 min');

        if (players.length === 1) {
            if (viewResultsBtn) viewResultsBtn.hidden = true;
            titleEl.textContent = `${host.name} invited you to Meal Match!`;
            if (leadEl) {
                leadEl.textContent = '';
                leadEl.hidden = true;
            }
            summaryEl.innerHTML =
                `<div class="dm-stat-box"><span class="dm-stat-val">${total}</span><span class="dm-stat-lbl">Recipes to Swipe</span></div>` +
                `<div class="dm-stat-box"><span class="dm-stat-val">${hostYes}</span><span class="dm-stat-lbl">${escapeHtml(host.name)}’s YES Picks</span></div>` +
                `<div class="dm-stat-box"><span class="dm-stat-val">${estMin}</span><span class="dm-stat-lbl">Quick Round</span></div>`;
        } else {
            const namesJoined = players.map((p) => p.name).join(' & ');
            const fullMask = (1n << BigInt(total)) - 1n;
            const sharedMask = players.reduce((acc, p) => acc & p.mask, fullMask);
            const sharedCount = countBits(sharedMask, total);
            if (viewResultsBtn) {
                viewResultsBtn.hidden = false;
                viewResultsBtn.textContent = `View Matches & Results (${sharedCount}) →`;
            }
            titleEl.textContent = `Join ${namesJoined}’s Meal Match!`;
            if (leadEl) {
                leadEl.textContent = 'Add your votes, or view the matches so far!';
                leadEl.hidden = false;
            }
            summaryEl.innerHTML =
                `<div class="dm-stat-box"><span class="dm-stat-val">${total}</span><span class="dm-stat-lbl">Recipes in Deck</span></div>` +
                `<div class="dm-stat-box"><span class="dm-stat-val">${players.length}</span><span class="dm-stat-lbl">Players So Far</span></div>` +
                `<div class="dm-stat-box"><span class="dm-stat-val">${sharedCount}</span><span class="dm-stat-lbl">Current Matches</span></div>`;
        }

        showScreen('INVITE');
    }

    // ==========================================================================
    // Tinder-Grade Swipe Arena (Real DOM Card Promotion, Drag-Linked Lift)
    // ==========================================================================
    function preloadUpcomingImages(fromIdx) {
        for (let offset = 1; offset <= 4; offset++) {
            const rec = game.deck[fromIdx + offset];
            if (rec && rec.image && !preloadedImages.has(rec.image)) {
                preloadedImages.add(rec.image);
                const img = new Image();
                img.decoding = 'async';
                img.src = rec.image;
            }
        }
    }

    const ICON_MUTED =
        '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
        '<polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"></polygon>' +
        '<line x1="23" y1="9" x2="17" y2="15"></line>' +
        '<line x1="17" y1="9" x2="23" y2="15"></line>' +
        '</svg>';
    const ICON_UNMUTED =
        '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
        '<polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"></polygon>' +
        '<path d="M15.54 8.46a5 5 0 0 1 0 7.07"></path>' +
        '<path d="M19.07 4.93a10 10 0 0 1 0 14.14"></path>' +
        '</svg>';
    const ICON_PLAY_BIG =
        '<svg viewBox="0 0 24 24" width="28" height="28" fill="currentColor" aria-hidden="true"><polygon points="8 5 20 12 8 19 8 5"></polygon></svg>';
    const ICON_PAUSE_BIG =
        '<svg viewBox="0 0 24 24" width="26" height="26" fill="currentColor" aria-hidden="true"><rect x="6" y="4" width="4" height="16" rx="1"></rect><rect x="14" y="4" width="4" height="16" rx="1"></rect></svg>';

    function sendYouTubeCommand(iframe, func, args) {
        if (!iframe || !iframe.contentWindow) return;
        try {
            iframe.contentWindow.postMessage(
                JSON.stringify({ event: 'command', func, args: Array.isArray(args) ? args : [] }),
                'https://www.youtube.com'
            );
        } catch {}
    }

    function teardownActiveCardVideo() {
        clearTimeout(deckUi.videoMountTimer);
        clearTimeout(deckUi.videoRevealTimer);
        clearTimeout(deckUi.videoIndicatorTimer);
        deckUi.videoMountTimer = null;
        deckUi.videoRevealTimer = null;
        deckUi.videoIndicatorTimer = null;

        if (deckUi.activeVideoEl) {
            sendYouTubeCommand(deckUi.activeVideoEl, 'pauseVideo');
            sendYouTubeCommand(deckUi.activeVideoEl, 'mute');
            try {
                deckUi.activeVideoEl.src = 'about:blank';
                deckUi.activeVideoEl.remove();
            } catch {}
            deckUi.activeVideoEl = null;
        }
        if (deckUi.activeVideoCard) {
            const wrap = deckUi.activeVideoCard.querySelector('.dm-card-video-wrap');
            if (wrap) {
                wrap.classList.remove('is-playing');
                wrap.innerHTML = '';
            }
            const ind = deckUi.activeVideoCard.querySelector('.dm-card-play-indicator');
            if (ind) ind.classList.remove('is-visible');
            deckUi.activeVideoCard = null;
        }
        deckUi.activeVideoMuted = true;
        deckUi.activeVideoPaused = false;
    }

    function flashVideoIndicator(cardEl, paused) {
        const ind = cardEl ? cardEl.querySelector('.dm-card-play-indicator') : null;
        if (!ind) return;
        ind.innerHTML = paused ? ICON_PLAY_BIG : ICON_PAUSE_BIG;
        ind.classList.add('is-visible');
        clearTimeout(deckUi.videoIndicatorTimer);
        if (!paused) {
            deckUi.videoIndicatorTimer = setTimeout(() => {
                ind.classList.remove('is-visible');
            }, 620);
        }
    }

    function toggleActiveCardVideoPause(cardEl) {
        if (!cardEl || cardEl !== deckUi.activeVideoCard || !deckUi.activeVideoEl) return;
        deckUi.activeVideoPaused = !deckUi.activeVideoPaused;
        sendYouTubeCommand(deckUi.activeVideoEl, deckUi.activeVideoPaused ? 'pauseVideo' : 'playVideo');
        flashVideoIndicator(cardEl, deckUi.activeVideoPaused);
    }

    function mountActiveCardVideo(cardEl, recipe, immediate) {
        teardownActiveCardVideo();
        if (!cardEl || !recipe || !recipe._isWatchVideo || !recipe._videoId) return;

        const vid = String(recipe._videoId).trim();
        const doMount = (startUnmuted) => {
            if (cardEl !== deckUi.topEl || activeScreen !== 'PLAYING') return;
            const wrap = cardEl.querySelector('.dm-card-video-wrap');
            if (!wrap) return;

            const playerId = ++deckUi.videoPlayerSeq;
            const origin = window.location.origin && window.location.origin !== 'null'
                ? `&origin=${encodeURIComponent(window.location.origin)}`
                : '';
            const iframe = document.createElement('iframe');
            iframe.className = 'dm-card-video-iframe';
            iframe.setAttribute('allow', 'autoplay; encrypted-media; picture-in-picture');
            iframe.setAttribute('tabindex', '-1');
            iframe.setAttribute('aria-hidden', 'true');
            iframe.setAttribute('referrerpolicy', 'strict-origin-when-cross-origin');
            iframe.src =
                `https://www.youtube.com/embed/${encodeURIComponent(vid)}` +
                `?autoplay=1&mute=1&playsinline=1&controls=0&rel=0&modestbranding=1&iv_load_policy=3&fs=0&disablekb=1` +
                `&loop=1&playlist=${encodeURIComponent(vid)}&enablejsapi=1${origin}`;

            iframe.addEventListener('load', () => {
                if (deckUi.activeVideoEl !== iframe) return;
                try {
                    iframe.contentWindow.postMessage(
                        JSON.stringify({ event: 'listening', id: playerId }),
                        'https://www.youtube.com'
                    );
                } catch {}
                if (startUnmuted || !deckUi.activeVideoMuted) {
                    sendYouTubeCommand(iframe, 'unMute');
                    sendYouTubeCommand(iframe, 'setVolume', [100]);
                    sendYouTubeCommand(iframe, 'playVideo');
                }
                // Fallback reveal in case postMessage playerState events are blocked
                clearTimeout(deckUi.videoRevealTimer);
                deckUi.videoRevealTimer = setTimeout(() => {
                    if (deckUi.activeVideoEl === iframe && wrap.isConnected) {
                        wrap.classList.add('is-playing');
                    }
                }, 1050);
            });

            wrap.innerHTML = '';
            wrap.appendChild(iframe);
            deckUi.activeVideoEl = iframe;
            deckUi.activeVideoCard = cardEl;
            deckUi.activeVideoPaused = false;
        };

        // Wire in-card Sound toggle button immediately so tapping it works even during the 180ms settle window
        const muteBtn = cardEl.querySelector('.dm-card-mute-btn');
        if (muteBtn && !muteBtn.dataset.wired) {
            muteBtn.dataset.wired = '1';
            muteBtn.addEventListener('click', (ev) => {
                ev.stopPropagation();
                if (cardEl !== deckUi.topEl) return;
                const nextMuted = !deckUi.activeVideoMuted;
                deckUi.activeVideoMuted = nextMuted;
                muteBtn.classList.toggle('is-unmuted', !nextMuted);
                muteBtn.innerHTML = nextMuted ? ICON_MUTED : ICON_UNMUTED;
                muteBtn.setAttribute('aria-label', nextMuted ? 'Unmute video' : 'Mute video');
                muteBtn.title = nextMuted ? 'Unmute video' : 'Mute video';

                if (!deckUi.activeVideoEl) {
                    clearTimeout(deckUi.videoMountTimer);
                    deckUi.videoMountTimer = null;
                    doMount(!nextMuted);
                    return;
                }
                if (nextMuted) {
                    sendYouTubeCommand(deckUi.activeVideoEl, 'mute');
                } else {
                    sendYouTubeCommand(deckUi.activeVideoEl, 'unMute');
                    sendYouTubeCommand(deckUi.activeVideoEl, 'setVolume', [100]);
                    if (!deckUi.activeVideoPaused) {
                        sendYouTubeCommand(deckUi.activeVideoEl, 'playVideo');
                    }
                }
            });
        }

        if (immediate) {
            doMount(false);
        } else {
            deckUi.videoMountTimer = setTimeout(() => {
                deckUi.videoMountTimer = null;
                doMount(false);
            }, 180);
        }
    }

    // Listen for YouTube playerState === 1 (playing) to crossfade video smoothly over poster (zero black flash)
    window.addEventListener('message', (ev) => {
        if (!deckUi.activeVideoCard || !deckUi.activeVideoEl) return;
        if (ev.origin !== 'https://www.youtube.com' && ev.origin !== 'https://www.youtube-nocookie.com') return;
        let data = ev.data;
        if (typeof data === 'string') {
            try { data = JSON.parse(data); } catch { return; }
        }
        if (!data || typeof data !== 'object') return;
        const state = data.event === 'onStateChange'
            ? data.info
            : (data.event === 'infoDelivery' && data.info && typeof data.info.playerState === 'number' ? data.info.playerState : null);
        if (state === 1) {
            clearTimeout(deckUi.videoRevealTimer);
            const wrap = deckUi.activeVideoCard.querySelector('.dm-card-video-wrap');
            if (wrap) wrap.classList.add('is-playing');
        }
    });

    function createCardNode(recipe, role) {
        const card = document.createElement('article');
        card.className = role === 'active' ? 'dm-card dm-card--active' : 'dm-card dm-card--next';
        card.setAttribute('aria-hidden', role === 'active' ? 'false' : 'true');

        const isVideo = Boolean(recipe._isWatchVideo);
        const creator = getDisplayBlog(recipe.blog_name);
        const ings = Array.isArray(recipe.ing) && recipe.ing.length
            ? recipe.ing.slice(0, 5).join(' · ')
            : (isVideo
                ? 'Tap card to pause · Tap sound to unmute'
                : (Array.isArray(recipe.special_tags) && recipe.special_tags.length ? recipe.special_tags.join(' · ') : '100% plant-based recipe'));

        const fallbackAttr = recipe._fallbackImage ? ` data-fallback="${escapeHtml(recipe._fallbackImage)}"` : '';
        const peekTitle = isVideo ? 'Open full Watch video & recipe notes' : 'Peek recipe';
        const peekAria = isVideo ? 'Open Watch video in new tab' : 'Peek full recipe in new tab';
        const peekIcon = `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"></path><polyline points="15 3 21 3 21 9"></polyline><line x1="10" y1="14" x2="21" y2="3"></line></svg>`;

        card.innerHTML =
            `<img class="dm-card-photo" src="${escapeHtml(recipe.image)}"${fallbackAttr} alt="${escapeHtml(recipe.title)}" decoding="async"${role === 'active' ? ' fetchpriority="high"' : ''} onerror="if(this.dataset.fallback&&this.src!==this.dataset.fallback){this.src=this.dataset.fallback;}else{this.onerror=null;this.src='/default.png';}">` +
            (isVideo ? `<div class="dm-card-video-wrap" aria-hidden="true"></div><div class="dm-card-play-indicator" aria-hidden="true"></div>` : '') +
            `<div class="dm-card-scrim"></div>` +
            `<div class="dm-stamp dm-stamp--yum">YUM!</div>` +
            `<div class="dm-stamp dm-stamp--pass">PASS</div>` +
            `<div class="dm-card-top-bar">` +
            `  <div class="dm-card-top-left">` +
            (isVideo ? `    <span class="dm-card-video-badge">▶ Watch</span>` : '') +
            `    <span class="dm-card-creator-tag">${escapeHtml(creator)}</span>` +
            `  </div>` +
            `  <div class="dm-card-top-right">` +
            (isVideo ? `    <button type="button" class="dm-card-mute-btn" aria-label="Unmute video" title="Unmute video">${ICON_MUTED}</button>` : '') +
            `    <a href="${escapeHtml(safeExternalUrl(recipe.link))}" target="_blank" rel="noopener noreferrer" class="dm-card-peek-link" aria-label="${peekAria}" title="${peekTitle}">` +
            `      ${peekIcon}` +
            `    </a>` +
            `  </div>` +
            `</div>` +
            `<div class="dm-card-info">` +
            `  <h2 class="dm-card-title">${escapeHtml(recipe.title)}</h2>` +
            `  <p class="dm-card-meta">${escapeHtml(ings)}</p>` +
            `</div>`;

        return card;
    }

    function updateSwipeHud() {
        const total = game.deck.length;
        const idx = game.currentIdx;
        const yesCount = game.currentVotes.filter(Boolean).length;
        document.getElementById('dmHudPlayer').textContent = `${game.currentPlayer}’s turn`;
        document.getElementById('dmHudCounter').textContent = `${Math.min(idx + 1, total)} / ${total}`;
        const yesEl = document.getElementById('dmHudYesCount');
        if (yesEl) {
            const showGoal = game.players.length === 0 && game.canExtendDeck && game.bonusRounds > 0;
            yesEl.textContent = showGoal ? `♥ ${yesCount} / ${MIN_RECOMMENDED_YES}+` : `♥ ${yesCount}`;
            yesEl.classList.toggle('is-goal-met', showGoal && yesCount >= MIN_RECOMMENDED_YES);
        }
        const pct = total > 0 ? Math.round((idx / total) * 100) : 0;
        document.getElementById('dmProgressFill').style.width = `${pct}%`;
        document.getElementById('dmUndoBtn').disabled = idx === 0;
    }

    function attachDragToCard(cardEl) {
        let startX = 0;
        let startY = 0;
        let dx = 0;
        let dy = 0;
        let lastX = 0;
        let lastTime = 0;
        let vx = 0;
        let dragging = false;
        let pointerId = null;

        const yumStamp = cardEl.querySelector('.dm-stamp--yum');
        const passStamp = cardEl.querySelector('.dm-stamp--pass');

        const applyCardFeedback = (curDx) => {
            const stampRatio = Math.min(1, Math.max(0, (Math.abs(curDx) - 14) / 80));
            if (yumStamp) yumStamp.style.opacity = curDx > 14 ? stampRatio.toFixed(3) : '0';
            if (passStamp) passStamp.style.opacity = curDx < -14 ? stampRatio.toFixed(3) : '0';

            if (curDx > 18) {
                cardEl.style.borderColor = `rgba(134, 239, 172, ${(0.28 + 0.62 * stampRatio).toFixed(2)})`;
                cardEl.style.boxShadow = `0 18px 40px rgba(58, 102, 48, ${(0.18 + 0.24 * stampRatio).toFixed(2)})`;
            } else if (curDx < -18) {
                cardEl.style.borderColor = `rgba(251, 113, 133, ${(0.28 + 0.62 * stampRatio).toFixed(2)})`;
                cardEl.style.boxShadow = `0 18px 40px rgba(225, 29, 72, ${(0.16 + 0.22 * stampRatio).toFixed(2)})`;
            } else {
                cardEl.style.borderColor = '';
                cardEl.style.boxShadow = '';
            }

            // Drag-linked smooth lift on the card waiting underneath (classic Tinder feel)
            if (deckUi.nextEl) {
                const lift = Math.min(1, Math.abs(curDx) / 145);
                const nextScale = 0.96 + 0.04 * lift;
                const nextTy = 10 * (1 - lift);
                const nextOp = 0.92 + 0.08 * lift;
                deckUi.nextEl.classList.remove('is-springing', 'is-settling');
                deckUi.nextEl.style.transform = `translate3d(0, ${nextTy.toFixed(2)}px, 0) scale(${nextScale.toFixed(4)})`;
                deckUi.nextEl.style.opacity = nextOp.toFixed(3);
            }
        };

        cardEl.addEventListener('pointerdown', (ev) => {
            if (cardEl !== deckUi.topEl) return;
            if (ev.target.closest('a, button')) return;
            dragging = true;
            pointerId = ev.pointerId;
            startX = ev.clientX;
            startY = ev.clientY;
            lastX = ev.clientX;
            lastTime = performance.now();
            dx = 0;
            dy = 0;
            vx = 0;
            cardEl.classList.remove('is-springing', 'is-settling');
            cardEl.classList.add('is-dragging');
            try { cardEl.setPointerCapture(pointerId); } catch {}
        });

        cardEl.addEventListener('pointermove', (ev) => {
            if (!dragging || ev.pointerId !== pointerId || cardEl !== deckUi.topEl) return;
            const now = performance.now();
            const dt = Math.max(1, now - lastTime);
            const instantVx = (ev.clientX - lastX) / dt;
            vx = vx * 0.45 + instantVx * 0.55;
            lastX = ev.clientX;
            lastTime = now;

            dx = ev.clientX - startX;
            dy = ev.clientY - startY;
            const rot = Math.max(-20, Math.min(20, dx * 0.055));
            cardEl.style.transform = `translate3d(${dx}px, ${dy * 0.24}px, 0) rotate(${rot}deg)`;
            applyCardFeedback(dx);
        });

        const endDrag = (ev) => {
            if (!dragging || (pointerId !== null && ev.pointerId !== pointerId)) return;
            dragging = false;
            try { cardEl.releasePointerCapture(pointerId); } catch {}
            pointerId = null;
            cardEl.classList.remove('is-dragging');

            if (cardEl !== deckUi.topEl) return;

            const committedRight = dx > 88 || (vx > 0.55 && dx > 28);
            const committedLeft = dx < -88 || (vx < -0.55 && dx < -28);

            if (committedRight) {
                commitSwipe(true, { dx, dy, vx });
            } else if (committedLeft) {
                commitSwipe(false, { dx, dy, vx });
            } else {
                // Short tap on an active Watch video card toggles Play / Pause
                if (ev.type === 'pointerup' && Math.abs(dx) < 8 && Math.abs(dy) < 8 && cardEl === deckUi.activeVideoCard) {
                    toggleActiveCardVideoPause(cardEl);
                }

                // Smooth rubber-band springback
                cardEl.classList.add('is-springing');
                cardEl.style.transform = 'translate3d(0, 0, 0) scale(1)';
                cardEl.style.borderColor = '';
                cardEl.style.boxShadow = '';
                if (yumStamp) yumStamp.style.opacity = '0';
                if (passStamp) passStamp.style.opacity = '0';

                if (deckUi.nextEl) {
                    deckUi.nextEl.classList.add('is-settling');
                    deckUi.nextEl.style.transform = 'translate3d(0, 10px, 0) scale(0.96)';
                    deckUi.nextEl.style.opacity = '0.92';
                }
            }
        };

        cardEl.addEventListener('pointerup', endDrag);
        cardEl.addEventListener('pointercancel', endDrag);
    }

    function mountCardStack(undoFromDir) {
        const stage = document.getElementById('dmDeckStage');
        if (!stage) return;
        teardownActiveCardVideo();
        clearTimeout(deckUi.finishTimer);
        deckUi.finishTimer = null;
        stage.innerHTML = '';
        deckUi.topEl = null;
        deckUi.nextEl = null;

        const current = game.deck[game.currentIdx];
        const next = game.deck[game.currentIdx + 1];

        if (next) {
            const nextEl = createCardNode(next, 'next');
            stage.appendChild(nextEl);
            deckUi.nextEl = nextEl;
        }

        if (current) {
            const topEl = createCardNode(current, 'active');
            if (undoFromDir) {
                const dir = undoFromDir === 'right' ? 1 : -1;
                topEl.style.transform = `translate3d(${dir * 65}%, -14px, 0) rotate(${dir * 12}deg)`;
                topEl.style.opacity = '0.35';
            }
            stage.appendChild(topEl);
            deckUi.topEl = topEl;
            attachDragToCard(topEl);
            mountActiveCardVideo(topEl, current, false);

            if (undoFromDir) {
                requestAnimationFrame(() => {
                    if (deckUi.topEl !== topEl) return;
                    topEl.classList.add('is-settling');
                    topEl.style.transform = 'translate3d(0, 0, 0) scale(1)';
                    topEl.style.opacity = '1';
                });
            }
        }

        preloadUpcomingImages(game.currentIdx);
        updateSwipeHud();
    }

    function startSwipeSession() {
        if (document.activeElement && typeof document.activeElement.blur === 'function') {
            try { document.activeElement.blur(); } catch {}
        }
        game.currentIdx = 0;
        game.currentVotes = [];
        showScreen('PLAYING');
        mountCardStack(null);
    }

    function commitSwipe(isYes, dragSnapshot) {
        if (game.currentIdx >= game.deck.length || !deckUi.topEl) return;

        // Immediately stop & remove any embedded video on the outgoing card so audio never lingers
        teardownActiveCardVideo();

        const stage = document.getElementById('dmDeckStage');
        const outgoing = deckUi.topEl;
        const promoted = deckUi.nextEl;

        game.currentVotes.push(Boolean(isYes));
        game.currentIdx += 1;

        if (
            isYes &&
            game.players.length === 0 &&
            game.canExtendDeck &&
            game.bonusRounds > 0 &&
            !game.goalCelebrated &&
            game.currentVotes.filter(Boolean).length >= MIN_RECOMMENDED_YES
        ) {
            game.goalCelebrated = true;
            showToast(`Nice! ${MIN_RECOMMENDED_YES} YES picks reached — much better odds of matching!`);
        }

        // Subtle silent haptic tap on mobile devices
        if (navigator.vibrate) {
            try { navigator.vibrate(10); } catch {}
        }

        // Fly outgoing card cleanly off-screen from its current position
        const yumStamp = outgoing.querySelector('.dm-stamp--yum');
        const passStamp = outgoing.querySelector('.dm-stamp--pass');
        if (yumStamp) yumStamp.style.opacity = isYes ? '1' : '0';
        if (passStamp) passStamp.style.opacity = isYes ? '0' : '1';

        outgoing.classList.remove('is-dragging', 'is-springing', 'is-settling');
        outgoing.classList.add('is-exiting');
        outgoing.setAttribute('aria-hidden', 'true');
        if (!dragSnapshot) {
            // Ensure button/keyboard swipes always interpolate smoothly from resting transform
            void outgoing.offsetWidth;
        }
        const dir = isYes ? 1 : -1;
        const exitY = dragSnapshot ? Math.max(-90, Math.min(90, dragSnapshot.dy * 0.45 - 16)) : -22;
        outgoing.style.transform = `translate3d(${dir * 138}%, ${exitY}px, 0) rotate(${dir * 22}deg)`;
        outgoing.style.opacity = '0';

        setTimeout(() => {
            if (outgoing.parentNode) outgoing.parentNode.removeChild(outgoing);
        }, 310);

        // Immediately promote the already-rendered card underneath in-place (zero flash, zero shuffle!)
        if (promoted) {
            promoted.classList.remove('dm-card--next', 'is-springing');
            promoted.classList.add('dm-card--active', 'is-settling');
            promoted.setAttribute('aria-hidden', 'false');
            promoted.style.transform = 'translate3d(0, 0, 0) scale(1)';
            promoted.style.opacity = '1';
            deckUi.topEl = promoted;
            attachDragToCard(promoted);
            mountActiveCardVideo(promoted, game.deck[game.currentIdx], false);

            // Quietly slide the new underlying card behind the promoted card
            const upcoming = game.deck[game.currentIdx + 1];
            if (upcoming && stage) {
                const newNext = createCardNode(upcoming, 'next');
                stage.insertBefore(newNext, promoted);
                deckUi.nextEl = newNext;
            } else {
                deckUi.nextEl = null;
            }

            preloadUpcomingImages(game.currentIdx);
            updateSwipeHud();
        } else {
            deckUi.topEl = null;
            deckUi.nextEl = null;
            updateSwipeHud();
            deckUi.finishTimer = setTimeout(() => {
                finishCurrentPlayerTurn();
            }, 260);
        }
    }

    function undoLastSwipe() {
        if (game.currentIdx <= 0) return;
        const lastVote = game.currentVotes.pop();
        game.currentIdx -= 1;
        mountCardStack(lastVote ? 'right' : 'left');
    }

    function wireSwipeControls() {
        document.getElementById('dmPassBtn')?.addEventListener('click', () => commitSwipe(false, null));
        document.getElementById('dmYumBtn')?.addEventListener('click', () => commitSwipe(true, null));
        document.getElementById('dmUndoBtn')?.addEventListener('click', undoLastSwipe);

        // Restart button
        document.getElementById('dmExitPlayBtn')?.addEventListener('click', () => {
            clearTimeout(deckUi.finishTimer);
            if (window.location.search) window.history.replaceState({}, '', '/match/');
            showScreen('SETUP');
            updateSetupPoolUi();
        });

        // Keyboard controls during play
        document.addEventListener('keydown', (ev) => {
            const playScreen = document.getElementById('dmPlayScreen');
            const moreModal = document.getElementById('dmMoreCardsModal');
            if (!playScreen || playScreen.hidden) return;
            if (moreModal && !moreModal.hidden) return;
            if (ev.target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(ev.target.tagName)) return;
            if (ev.key === 'ArrowRight') {
                ev.preventDefault();
                commitSwipe(true, null);
            } else if (ev.key === 'ArrowLeft') {
                ev.preventDefault();
                commitSwipe(false, null);
            } else if (ev.key === 'z' || ev.key === 'Z' || ev.key === 'Backspace') {
                ev.preventDefault();
                undoLastSwipe();
            }
        });
    }

    // ==========================================================================
    // Live Rooms & Automatic Review Notifications
    // ==========================================================================
    let roomPollTimer = null;
    let roomVisibilityHandler = null;

    function stopHostRoomPolling() {
        clearInterval(roomPollTimer);
        roomPollTimer = null;
        if (roomVisibilityHandler) {
            document.removeEventListener('visibilitychange', roomVisibilityHandler);
            window.removeEventListener('focus', roomVisibilityHandler);
            roomVisibilityHandler = null;
        }
    }

    function matchApiUrl(apiPath) {
        if (window.SearchVegNative && typeof window.SearchVegNative.buildApiUrl === 'function') {
            return window.SearchVegNative.buildApiUrl(apiPath);
        }
        return apiPath;
    }

    function loadSavedRooms() {
        try {
            const raw = localStorage.getItem(ACTIVE_ROOMS_KEY);
            const list = raw ? JSON.parse(raw) : [];
            const cutoff = Date.now() - 14 * 24 * 60 * 60 * 1000;
            return Array.isArray(list)
                ? list.filter((x) => x && x.id && (!x.createdAt || x.createdAt >= cutoff))
                : [];
        } catch {
            return [];
        }
    }

    function upsertSavedRoom(entry) {
        if (!entry || !entry.id) return;
        try {
            const list = loadSavedRooms().filter((r) => r.id !== entry.id);
            list.unshift(entry);
            localStorage.setItem(ACTIVE_ROOMS_KEY, JSON.stringify(list.slice(0, 15)));
        } catch {}
    }

    function findSavedRoom(roomId) {
        if (!roomId) return null;
        return loadSavedRooms().find((r) => r.id === roomId) || null;
    }

    function markRoomReviewedLocally(roomId, playerCount) {
        if (!roomId) return;
        try {
            const list = loadSavedRooms();
            let changed = false;
            for (const item of list) {
                if (item.id === roomId && Number(item.reviewedCount || 0) < playerCount) {
                    item.reviewedCount = playerCount;
                    item.playerCount = Math.max(Number(item.playerCount || 0), playerCount);
                    changed = true;
                }
            }
            if (changed) {
                localStorage.setItem(ACTIVE_ROOMS_KEY, JSON.stringify(list));
            }
        } catch {}
    }

    function urlBase64ToUint8Array(base64String) {
        const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
        const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
        const rawData = atob(base64);
        const outputArray = new Uint8Array(rawData.length);
        for (let i = 0; i < rawData.length; i++) {
            outputArray[i] = rawData.charCodeAt(i);
        }
        return outputArray;
    }

    function supportsWebPush() {
        return (
            typeof window !== 'undefined' &&
            'Notification' in window &&
            'serviceWorker' in navigator &&
            'PushManager' in window
        );
    }

    async function createLiveMatchRoom() {
        if (!game.hashes.length || game.players.length !== 1) return false;
        const url = matchApiUrl('/api/match/rooms');
        if (!url) return false;
        try {
            const p1 = game.players[0];
            const fetchFn =
                window.SearchVegNative && typeof window.SearchVegNative.fetchWithTimeout === 'function'
                    ? (u, o) => window.SearchVegNative.fetchWithTimeout(u, o, 4500)
                    : fetch;
            const resp = await fetchFn(url, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    hashes: game.hashes,
                    filterLabel: game.filterLabel,
                    playerName: p1.name,
                    mask: encodeMaskBigInt(p1.mask),
                }),
            });
            if (!resp.ok) return false;
            const data = await resp.json();
            if (!data || !data.id || !data.hostSecret) return false;
            game.roomId = data.id;
            game.hostSecret = data.hostSecret;
            game.pushSubscribed = false;
            upsertSavedRoom({
                id: data.id,
                hostSecret: data.hostSecret,
                filterLabel: game.filterLabel,
                hostName: p1.name,
                total: game.hashes.length,
                playerCount: 1,
                reviewedCount: 1,
                pushSubscribed: false,
                createdAt: Date.now(),
            });
            return true;
        } catch {
            return false;
        }
    }

    async function fetchLiveMatchRoom(roomId) {
        const clean = String(roomId || '').trim();
        if (!/^[A-Za-z0-9_-]{6,24}$/.test(clean)) return null;
        const url = matchApiUrl(`/api/match/rooms/${encodeURIComponent(clean)}`);
        if (!url) return null;
        try {
            const fetchFn =
                window.SearchVegNative && typeof window.SearchVegNative.fetchWithTimeout === 'function'
                    ? (u, o) => window.SearchVegNative.fetchWithTimeout(u, o, 4500)
                    : fetch;
            const resp = await fetchFn(url, { cache: 'no-store' });
            if (!resp.ok) return null;
            const data = await resp.json();
            if (!data || !Array.isArray(data.hashes) || !Array.isArray(data.players)) return null;
            return {
                id: data.id || clean,
                filterLabel: String(data.filterLabel || 'Vegan Recipes'),
                hashes: data.hashes,
                players: data.players.map((p) => ({
                    name: String(p.name || 'Player'),
                    mask: parseMaskBigInt(p.mask),
                })),
            };
        } catch {
            return null;
        }
    }

    async function submitVotesToLiveRoom(playerName, mask) {
        if (!game.roomId) return false;
        const url = matchApiUrl(`/api/match/rooms/${encodeURIComponent(game.roomId)}/votes`);
        if (!url) return false;
        try {
            const fetchFn =
                window.SearchVegNative && typeof window.SearchVegNative.fetchWithTimeout === 'function'
                    ? (u, o) => window.SearchVegNative.fetchWithTimeout(u, o, 4500)
                    : fetch;
            const resp = await fetchFn(url, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    playerName,
                    mask: encodeMaskBigInt(mask),
                }),
            });
            if (!resp.ok) return false;
            const data = await resp.json();
            if (data && Array.isArray(data.players) && data.players.length >= game.players.length) {
                game.players = data.players.map((p) => ({
                    name: String(p.name || 'Player'),
                    mask: parseMaskBigInt(p.mask),
                }));
                game.viewerIndex = resolveViewerIndex();
            }
            game.autoSentToRoom = Boolean(data && data.added);
            return true;
        } catch {
            return false;
        }
    }

    async function enableHostPushNotifications() {
        if (!game.roomId || !game.hostSecret) {
            showToast('Unable to enable alerts for this round.');
            return false;
        }
        const ios = typeof window.svIsIOSDevice === 'function' && window.svIsIOSDevice();
        const standalone = typeof window.svIsStandaloneApp === 'function' && window.svIsStandaloneApp();
        if (ios && !standalone && typeof window.svOpenIOSInstallGuide === 'function') {
            window.svOpenIOSInstallGuide();
            showToast('Add SearchVeg to your Home Screen to enable iPhone push alerts!');
            return false;
        }
        if (!supportsWebPush()) {
            showToast('Push alerts aren’t supported in this browser — leave this tab open for live updates.');
            return false;
        }

        const keyUrl = matchApiUrl('/api/match/push-key');
        const subUrl = matchApiUrl(`/api/match/rooms/${encodeURIComponent(game.roomId)}/subscribe`);
        if (!keyUrl || !subUrl) return false;

        try {
            const perm = await Notification.requestPermission();
            if (perm !== 'granted') {
                showToast('Notifications blocked in browser settings. Leave this tab open for automatic updates.');
                return false;
            }
            const keyRes = await fetch(keyUrl, { cache: 'no-store' });
            if (!keyRes.ok) throw new Error('push key unavailable');
            const keyData = await keyRes.json();
            if (!keyData || !keyData.publicKey) throw new Error('missing key');

            const reg = await navigator.serviceWorker.ready;
            let subscription = await reg.pushManager.getSubscription();
            if (!subscription) {
                subscription = await reg.pushManager.subscribe({
                    userVisibleOnly: true,
                    applicationServerKey: urlBase64ToUint8Array(keyData.publicKey),
                });
            }
            const subRes = await fetch(subUrl, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    hostSecret: game.hostSecret,
                    subscription: subscription.toJSON ? subscription.toJSON() : subscription,
                }),
            });
            if (!subRes.ok) throw new Error('subscribe rejected');

            game.pushSubscribed = true;
            const saved = findSavedRoom(game.roomId);
            if (saved) {
                saved.pushSubscribed = true;
                upsertSavedRoom(saved);
            }
            showToast('Alerts on! We’ll notify you right when they finish swiping.');
            return true;
        } catch {
            showToast('Couldn’t turn on push alerts right now — live auto-sync is still active here.');
            return false;
        }
    }

    function startHostRoomPolling() {
        stopHostRoomPolling();
        if (!game.roomId || activeScreen !== 'RESULTS' || game.players.length !== 1) return;

        const pollOnce = async () => {
            if (activeScreen !== 'RESULTS' || game.players.length !== 1 || !game.roomId) {
                stopHostRoomPolling();
                return;
            }
            if (document.visibilityState === 'hidden') return;
            const room = await fetchLiveMatchRoom(game.roomId);
            if (!room || room.players.length <= game.players.length) return;

            const existingSigs = new Set(game.players.map((p) => `${p.name.toLowerCase()}:${encodeMaskBigInt(p.mask)}`));
            const newNames = [];
            const nextPlayers = [];
            room.players.forEach((p) => {
                const sig = `${p.name.toLowerCase()}:${encodeMaskBigInt(p.mask)}`;
                nextPlayers.push(p);
                if (!existingSigs.has(sig)) newNames.push(p.name);
            });
            if (newNames.length > 0 && nextPlayers.length > game.players.length) {
                stopHostRoomPolling();
                game.players = nextPlayers;
                markRoomReviewedLocally(game.roomId, game.players.length);
                showToast(`🎉 ${newNames.join(' & ')} finished swiping — matches ready!`);
                renderResultsScreen({ celebrate: true });
            }
        };

        roomVisibilityHandler = () => {
            if (document.visibilityState !== 'hidden') {
                pollOnce();
            }
        };
        document.addEventListener('visibilitychange', roomVisibilityHandler);
        window.addEventListener('focus', roomVisibilityHandler);
        roomPollTimer = setInterval(pollOnce, 5000);
    }

    // ==========================================================================
    // Results, Share Text & Multi-Person Match Reveal
    // ==========================================================================
    function buildSharePayloadAndCopy() {
        const token = encodeGameToken({
            v: 1,
            n: game.players.map((p) => p.name),
            f: game.filterLabel,
            d: game.hashes,
            p: game.players.map((p) => encodeMaskBigInt(p.mask)),
        });
        const roomParam = game.roomId ? `&r=${encodeURIComponent(game.roomId)}` : '';
        const shareUrl = `${window.location.origin}/match/?g=${token}${roomParam}`;
        const total = game.deck.length;
        const deckPhrase = formatDeckPhrase(total, game.filterLabel);

        let message = '';
        if (game.players.length === 1) {
            const p1 = game.players[0];
            const yesCount = countBits(p1.mask, total);
            message =
                `🥗 Play Meal Match on SearchVeg! ${p1.name} swiped ${deckPhrase} and said YES to ${yesCount}. ` +
                `Swipe left or right to see what you match on:`;
        } else {
            const names = game.players.map((p) => p.name).join(' & ');
            const fullMask = (1n << BigInt(total)) - 1n;
            const sharedMask = game.players.reduce((acc, p) => acc & p.mask, fullMask);
            const sharedCount = countBits(sharedMask, total);
            message =
                `🥗 Play Meal Match on SearchVeg! ${names} swiped ${deckPhrase} — ${sharedCount} ${sharedCount === 1 ? 'match' : 'matches'}! ` +
                `Open to view the matches, add to your Meal Plan, or swipe to add your vote:`;
        }

        return { token, shareUrl, message };
    }

    function launchConfetti() {
        if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
        const layer = document.getElementById('dmConfettiLayer');
        if (!layer) return;
        layer.innerHTML = '';
        const colors = ['#3A6630', '#6EC258', '#f59e0b', '#fb7185', '#34d399', '#fbbf24'];
        for (let i = 0; i < 42; i++) {
            const piece = document.createElement('span');
            piece.className = 'dm-confetti-piece';
            piece.style.left = `${Math.random() * 100}%`;
            piece.style.backgroundColor = colors[i % colors.length];
            piece.style.animationDelay = `${(Math.random() * 0.45).toFixed(2)}s`;
            piece.style.setProperty('--drift-x', `${Math.round((Math.random() - 0.5) * 160)}px`);
            piece.style.setProperty('--spin-deg', `${Math.round((Math.random() - 0.5) * 900)}deg`);
            layer.appendChild(piece);
        }
        setTimeout(() => {
            layer.innerHTML = '';
        }, 3000);
    }

    function renderRecipeResultCardHtml(recipe, idx, voteBadge, isWinner) {
        const isVideo = Boolean(recipe._isWatchVideo);
        const saved = isRecipeSaved(recipe.link);
        const creator = getDisplayBlog(recipe.blog_name);
        const dayOptions = PLAN_DAYS.map((d) => `<option value="${d}">${d}</option>`).join('');
        const fallbackAttr = recipe._fallbackImage ? ` data-fallback="${escapeHtml(recipe._fallbackImage)}"` : '';
        return (
            `<article class="dm-result-card${isWinner ? ' dm-result-card--winner' : ''}">` +
            `  <div class="dm-result-img-wrap">` +
            `    <a href="${escapeHtml(safeExternalUrl(recipe.link))}" target="_blank" rel="noopener noreferrer">` +
            `      <img src="${escapeHtml(recipe.image)}"${fallbackAttr} alt="${escapeHtml(recipe.title)}" loading="lazy" decoding="async" onerror="if(this.dataset.fallback&&this.src!==this.dataset.fallback){this.src=this.dataset.fallback;}else{this.onerror=null;this.src='/default.png';}">` +
            `    </a>` +
            (isVideo ? `<span class="dm-result-video-tag">▶ Watch</span>` : '') +
            (voteBadge ? `<span class="dm-result-votes-tag">${escapeHtml(voteBadge)}</span>` : '') +
            `  </div>` +
            `  <div class="dm-result-body">` +
            `    <span class="dm-result-creator">${escapeHtml(creator)}</span>` +
            `    <h3 class="dm-result-title"><a href="${escapeHtml(safeExternalUrl(recipe.link))}" target="_blank" rel="noopener noreferrer">${escapeHtml(recipe.title)}</a></h3>` +
            `    <div class="dm-result-actions">` +
            `      <a href="${escapeHtml(safeExternalUrl(recipe.link))}" target="_blank" rel="noopener noreferrer" class="dm-mini-btn dm-mini-btn--primary">${isVideo ? '▶ Watch ↗' : 'Cook ↗'}</a>` +
            `      <button type="button" class="dm-mini-btn dm-save-btn${saved ? ' is-saved' : ''}" data-deck-idx="${idx}">${saved ? '💚 Saved' : '🤍 Save'}</button>` +
            `      <select class="dm-plan-select" data-deck-idx="${idx}" aria-label="Add ${escapeHtml(recipe.title)} to meal plan">` +
            `        <option value="">📅 + Plan</option>${dayOptions}` +
            `      </select>` +
            `    </div>` +
            `  </div>` +
            `</article>`
        );
    }

    function mergeLinkIntoCurrentGame(rawInput) {
        const text = String(rawInput || '').trim();
        if (!text) return { ok: false, error: 'Paste a returned Meal Match link first.' };

        let token = '';
        const queryMatch = text.match(/[?&]g=([A-Za-z0-9_-]+)/);
        if (queryMatch) {
            token = queryMatch[1];
        } else if (/^[A-Za-z0-9_-]{12,}$/.test(text)) {
            token = text;
        }
        if (!token) {
            return { ok: false, error: 'Couldn’t find a Meal Match link in what you pasted.' };
        }

        const decoded = decodeGameToken(token);
        if (!decoded) {
            return { ok: false, error: 'That link looks incomplete or invalid.' };
        }

        // Build lookup from incoming deck hash -> incoming bit index
        const incomingIndexByHash = new Map();
        decoded.d.forEach((h, i) => {
            if (!incomingIndexByHash.has(h)) incomingIndexByHash.set(h, i);
        });

        let overlapCount = 0;
        game.hashes.forEach((h) => {
            if (incomingIndexByHash.has(h)) overlapCount++;
        });
        if (overlapCount === 0 || overlapCount < Math.ceil(game.hashes.length * 0.5)) {
            return { ok: false, error: 'That link is from a different deck of recipes.' };
        }

        const addedNames = [];
        decoded.p.forEach((origMask, pIdx) => {
            const name = decoded.n[pIdx] || `Player ${game.players.length + 1}`;
            let remappedMask = 0n;
            game.hashes.forEach((h, localIdx) => {
                const incomingBit = incomingIndexByHash.get(h);
                if (incomingBit !== undefined && hasVoteBit(origMask, incomingBit)) {
                    remappedMask |= (1n << BigInt(localIdx));
                }
            });

            // Deduplicate identical players (e.g. Player 1 appears in both returned links)
            const alreadyPresent = game.players.some(
                (existing) => existing.name.toLowerCase() === name.toLowerCase() && existing.mask === remappedMask
            );
            if (!alreadyPresent) {
                game.players.push({ name, mask: remappedMask });
                addedNames.push(name);
            }
        });

        if (addedNames.length === 0) {
            return { ok: false, error: 'Those votes are already included in these results.' };
        }

        return { ok: true, addedNames };
    }

    function openMergeModal() {
        const modal = document.getElementById('dmMergeModal');
        const input = document.getElementById('dmMergeInput');
        const err = document.getElementById('dmMergeError');
        if (input) input.value = '';
        if (err) {
            err.textContent = '';
            err.hidden = true;
        }
        if (modal) {
            modal.hidden = false;
            setTimeout(() => input && input.focus(), 40);
        }
    }

    function renderResultsScreen(opts) {
        const celebrate = !opts || opts.celebrate !== false;
        stopHostRoomPolling();
        const { token, shareUrl, message } = buildSharePayloadAndCopy();
        const roomParam = game.roomId ? `&r=${encodeURIComponent(game.roomId)}` : '';
        window.history.replaceState({}, '', `/match/?g=${token}${roomParam}`);

        const total = game.deck.length;
        const body = document.getElementById('dmResultsBody');

        if (game.players.length === 1) {
            const p1 = game.players[0];
            const yesIndices = [];
            for (let i = 0; i < total; i++) {
                if (hasVoteBit(p1.mask, i)) yesIndices.push(i);
            }

            const heroEmoji = yesIndices.length > 0 ? '💌' : '😅';
            const heroTitle =
                yesIndices.length > 0
                    ? `Nice picks, ${escapeHtml(p1.name)}!`
                    : `Tough crowd, ${escapeHtml(p1.name)}!`;
            const heroSub =
                yesIndices.length > 0
                    ? `You said YES to <strong>${yesIndices.length} of ${total}</strong> vegan recipes. Send your link to family or friends—when they finish swiping, results update automatically here.`
                    : `You passed on all ${total} recipes! Try tweaking your filters or deal a fresh deck.`;

            const picksGridHtml = yesIndices.length
                ? `<div class="dm-section-block">` +
                  `  <div class="dm-section-header-row">` +
                  `    <h2 class="dm-section-heading">Your YES Picks (${yesIndices.length})</h2>` +
                  `    <a href="/meal-plan/" class="dm-planner-jump-link">Open Meal Plan →</a>` +
                  `  </div>` +
                  `  <p class="dm-section-desc">Your family or friends won’t see these until after they finish swiping.</p>` +
                  `  <div class="dm-matches-grid">` +
                  yesIndices.map((i) => renderRecipeResultCardHtml(game.deck[i], i, 'Your YES ♥', false)).join('') +
                  `  </div>` +
                  `</div>`
                : '';

            const showLowYesBoost = yesIndices.length < MIN_RECOMMENDED_YES && canOfferMoreCardsForOg();
            const boostPlan = showLowYesBoost ? getBonusBatchPlan(BONUS_BATCH_SIZE) : null;
            const boostCount = boostPlan ? boostPlan.count : 0;
            const lowYesBannerHtml =
                showLowYesBoost && yesIndices.length > 0 && boostCount > 0
                    ? `<div class="dm-low-yes-banner">` +
                      `  <div class="dm-low-yes-copy">` +
                      `    <strong>Tip for better match odds:</strong> Decks with ${MIN_RECOMMENDED_YES}+ YES picks match way more often. Add ${boostCount} more recipes before sharing?` +
                      `  </div>` +
                      `  <button type="button" class="dm-btn dm-btn--primary dm-btn--sm" id="dmSwipeMoreFromResultsBtn">+ Swipe ${boostCount} More</button>` +
                      `</div>`
                    : '';

            const canNotify = Boolean(game.roomId && game.hostSecret && yesIndices.length > 0);
            const isSubscribed = Boolean(game.pushSubscribed);
            const iosBrowserOnly =
                typeof window.svIsIOSDevice === 'function' &&
                window.svIsIOSDevice() &&
                !(typeof window.svIsStandaloneApp === 'function' && window.svIsStandaloneApp());
            const notifyTitleText = isSubscribed
                ? '🔔 Alerts on for this round'
                : 'Get alerted when they finish';
            const notifyNoteText = isSubscribed
                ? 'We’ll ping your device as soon as someone completes your link.'
                : iosBrowserOnly
                    ? 'On iPhone, add SearchVeg to your Home Screen for lock-screen alerts—or keep this tab open.'
                    : 'Get a browser notification the moment someone finishes your deck.';
            const notifyBtnLabel = isSubscribed ? '✓ Alerts Enabled' : (iosBrowserOnly ? '🔔 Set Up iPhone Alerts' : '🔔 Notify Me');
            const notifyPanelHtml = canNotify
                ? `<div class="dm-notify-panel${isSubscribed ? ' is-subscribed' : ''}" id="dmNotifyPanel">` +
                  `  <div class="dm-notify-copy">` +
                  `    <span class="dm-notify-title" id="dmNotifyTitle">${notifyTitleText}</span>` +
                  `    <span class="dm-notify-note" id="dmNotifyNote">${notifyNoteText}</span>` +
                  `  </div>` +
                  `  <button type="button" class="dm-btn dm-btn--sm${isSubscribed ? '' : ' dm-btn--primary'}" id="dmNotifyHostBtn"${isSubscribed ? ' disabled' : ''}>${notifyBtnLabel}</button>` +
                  `</div>`
                : '';

            body.innerHTML =
                `<div class="dm-results-hero">` +
                `  <div class="dm-results-emoji" aria-hidden="true">${heroEmoji}</div>` +
                `  <h1 class="dm-results-title">${heroTitle}</h1>` +
                `  <p class="dm-results-sub">${heroSub}</p>` +
                lowYesBannerHtml +
                (yesIndices.length > 0
                    ? `<div class="dm-results-cta-row">` +
                      `  <button type="button" class="dm-btn dm-btn--primary dm-btn--lg" id="dmShareLinkBtn">Share Match Link</button>` +
                      `  <button type="button" class="dm-btn" id="dmPassPhoneBtn">${getSameDeviceLabel()}</button>` +
                      `  <button type="button" class="dm-btn" id="dmMergeLinkBtn">Combine Returned Link</button>` +
                      `  <button type="button" class="dm-btn dm-btn--ghost" id="dmPlayAgainBtn">New Deck</button>` +
                      `</div>` +
                      notifyPanelHtml
                    : `<div class="dm-results-cta-row">` +
                      (showLowYesBoost && boostCount > 0
                          ? `  <button type="button" class="dm-btn dm-btn--primary dm-btn--lg" id="dmSwipeMoreFromResultsBtn">Swipe ${boostCount} More Recipes →</button>` +
                            `  <button type="button" class="dm-btn dm-btn--ghost" id="dmPlayAgainBtn">Change Filters / New Deck</button>`
                          : `  <button type="button" class="dm-btn dm-btn--primary dm-btn--lg" id="dmPlayAgainBtn">Deal a Fresh Deck →</button>`) +
                      `</div>`) +
                `</div>` +
                picksGridHtml;
        } else {
            // 2+ Players Match Reveal!
            if (game.roomId) {
                markRoomReviewedLocally(game.roomId, game.players.length);
            }
            const numPlayers = game.players.length;
            const viewerIdx = resolveViewerIndex();
            game.viewerIndex = viewerIdx;

            const unanimousIndices = [];
            const closeCallIndices = [];
            const soloIndicesByPlayer = game.players.map(() => []);
            const voterIdxByCard = [];

            for (let i = 0; i < total; i++) {
                const voterIndices = [];
                game.players.forEach((p, pIdx) => {
                    if (hasVoteBit(p.mask, i)) voterIndices.push(pIdx);
                });
                voterIdxByCard[i] = voterIndices;
                if (voterIndices.length === numPlayers) {
                    unanimousIndices.push(i);
                } else if (voterIndices.length >= 2) {
                    closeCallIndices.push(i);
                } else if (voterIndices.length === 1) {
                    soloIndicesByPlayer[voterIndices[0]].push(i);
                }
            }
            closeCallIndices.sort((a, b) => voterIdxByCard[b].length - voterIdxByCard[a].length);

            const hasMatch = unanimousIndices.length > 0;
            if (hasMatch && celebrate) {
                launchConfetti();
            }

            const playersStripHtml =
                `<div class="dm-players-strip">` +
                game.players
                    .map((p, pIdx) => {
                        const youTag = pIdx === viewerIdx && p.name.toLowerCase() !== 'you' ? ' (You)' : '';
                        return `<span class="dm-player-stat">${escapeHtml(p.name)}${youTag}: ${countBits(p.mask, total)}/${total} YES</span>`;
                    })
                    .join('') +
                `</div>`;

            const namesList = game.players.map((p) => p.name).join(' & ');
            const heroEmoji = hasMatch ? '🎉' : '🤔';
            const heroTitle = hasMatch
                ? (unanimousIndices.length === 1 ? 'It’s a Meal Match!' : `${unanimousIndices.length} Meal Matches!`)
                : 'No Unanimous Match Yet!';
            const heroSub = hasMatch
                ? `${escapeHtml(namesList)} all said YES to ${unanimousIndices.length === 1 ? 'this vegan recipe' : `these ${unanimousIndices.length} vegan recipes`}. Pick one to cook, add to your Meal Plan, or send results back to the group!`
                : `You didn’t overlap on any of the ${total} recipes this round—check out everyone’s picks below, combine another link, or deal a fresh deck!`;

            let plannerLinkPlaced = false;
            const takePlannerLinkHtml = () => {
                if (plannerLinkPlaced) return '';
                plannerLinkPlaced = true;
                return `    <a href="/meal-plan/" class="dm-planner-jump-link">Open Meal Plan →</a>`;
            };

            const sectionsHtml = [];

            if (hasMatch) {
                sectionsHtml.push(
                    `<div class="dm-section-block">` +
                    `  <div class="dm-section-header-row">` +
                    `    <h2 class="dm-section-heading">Everyone Said YES (${unanimousIndices.length})</h2>` +
                    takePlannerLinkHtml() +
                    `  </div>` +
                    `  <p class="dm-section-desc">Your winning meal options—save them or drop one right into your weekly Meal Plan.</p>` +
                    `  <div class="dm-matches-grid">` +
                    unanimousIndices
                        .map((i) => renderRecipeResultCardHtml(game.deck[i], i, `♥ ${numPlayers}/${numPlayers} Match!`, true))
                        .join('') +
                    `  </div>` +
                    `</div>`
                );
            }

            if (closeCallIndices.length > 0) {
                sectionsHtml.push(
                    `<div class="dm-section-block">` +
                    `  <div class="dm-section-header-row">` +
                    `    <h2 class="dm-section-heading">Close Calls (${closeCallIndices.length})</h2>` +
                    takePlannerLinkHtml() +
                    `  </div>` +
                    `  <p class="dm-section-desc">Liked by multiple people—just shy of a unanimous match.</p>` +
                    `  <div class="dm-matches-grid">` +
                    closeCallIndices
                        .map((i) => {
                            const vIndices = voterIdxByCard[i];
                            const voterLabels = vIndices.map((pIdx) => (pIdx === viewerIdx ? 'You' : game.players[pIdx].name));
                            const badge = `${vIndices.length}/${numPlayers}: ${voterLabels.join(', ')}`;
                            return renderRecipeResultCardHtml(game.deck[i], i, badge, false);
                        })
                        .join('') +
                    `  </div>` +
                    `</div>`
                );
            }

            // Separate individual picks into one section per player:
            // Show other player(s)' picks first ("What X Picked That You Didn't"), then your picks ("What You Picked That X Didn't")
            const playerOrder = [];
            game.players.forEach((_, pIdx) => {
                if (pIdx !== viewerIdx) playerOrder.push(pIdx);
            });
            if (viewerIdx >= 0) playerOrder.push(viewerIdx);

            playerOrder.forEach((pIdx) => {
                const indices = soloIndicesByPlayer[pIdx];
                if (!indices.length) return;

                const player = game.players[pIdx];
                const isViewer = pIdx === viewerIdx;
                let heading = '';
                let desc = '';
                let badge = '';

                if (numPlayers === 2) {
                    const other = game.players[1 - pIdx];
                    if (viewerIdx >= 0) {
                        if (isViewer) {
                            heading = `What You Picked That ${escapeHtml(other.name)} Didn’t (${indices.length})`;
                            desc = `Recipes you said YES to that ${escapeHtml(other.name)} passed on.`;
                            badge = 'You liked';
                        } else {
                            heading = `What ${escapeHtml(player.name)} Picked That You Didn’t (${indices.length})`;
                            desc = `${escapeHtml(player.name)} said YES to ${indices.length === 1 ? 'this recipe' : 'these recipes'}—worth a second look?`;
                            badge = `${player.name} liked`;
                        }
                    } else {
                        heading = `What ${escapeHtml(player.name)} Picked That ${escapeHtml(other.name)} Didn’t (${indices.length})`;
                        desc = `${escapeHtml(player.name)} said YES, while ${escapeHtml(other.name)} passed.`;
                        badge = `${player.name} liked`;
                    }
                } else {
                    if (isViewer) {
                        heading = `What You Picked That Others Didn’t (${indices.length})`;
                        desc = `Only you said YES to ${indices.length === 1 ? 'this recipe' : 'these recipes'}.`;
                        badge = 'Only you';
                    } else {
                        heading = `What ${escapeHtml(player.name)} Picked That Others Didn’t (${indices.length})`;
                        desc = `Only ${escapeHtml(player.name)} said YES to ${indices.length === 1 ? 'this recipe' : 'these recipes'}.`;
                        badge = `Only ${player.name}`;
                    }
                }

                sectionsHtml.push(
                    `<div class="dm-section-block">` +
                    `  <div class="dm-section-header-row">` +
                    `    <h2 class="dm-section-heading">${heading}</h2>` +
                    takePlannerLinkHtml() +
                    `  </div>` +
                    `  <p class="dm-section-desc">${desc}</p>` +
                    `  <div class="dm-matches-grid">` +
                    indices.map((i) => renderRecipeResultCardHtml(game.deck[i], i, badge, false)).join('') +
                    `  </div>` +
                    `</div>`
                );
            });

            const autoSentNoteHtml = game.autoSentToRoom && game.players[0]
                ? `<p class="dm-auto-sent-note">✓ Saved to ${escapeHtml(game.players[0].name)}’s live Meal Match — or share results below anytime.</p>`
                : '';

            body.innerHTML =
                `<div class="dm-results-hero${hasMatch ? ' dm-results-hero--match' : ''}">` +
                `  <div class="dm-results-emoji" aria-hidden="true">${heroEmoji}</div>` +
                `  <h1 class="dm-results-title">${heroTitle}</h1>` +
                `  <p class="dm-results-sub">${heroSub}</p>` +
                playersStripHtml +
                `  <div class="dm-results-cta-row">` +
                `    <button type="button" class="dm-btn dm-btn--primary" id="dmShareLinkBtn">Share Results</button>` +
                `    <button type="button" class="dm-btn" id="dmInviteNextBtn">Invite Next</button>` +
                `    <button type="button" class="dm-btn" id="dmMergeLinkBtn">Combine Another Link</button>` +
                `    <button type="button" class="dm-btn" id="dmPassPhoneBtn">${getSameDeviceLabel()}</button>` +
                `    <button type="button" class="dm-btn dm-btn--ghost" id="dmPlayAgainBtn">New Deck</button>` +
                `  </div>` +
                autoSentNoteHtml +
                `</div>` +
                sectionsHtml.join('');
        }

        // Bind result buttons
        document.getElementById('dmNotifyHostBtn')?.addEventListener('click', async () => {
            const btn = document.getElementById('dmNotifyHostBtn');
            const panel = document.getElementById('dmNotifyPanel');
            const titleEl = document.getElementById('dmNotifyTitle');
            const noteEl = document.getElementById('dmNotifyNote');
            if (btn) btn.disabled = true;
            const ok = await enableHostPushNotifications();
            if (ok) {
                if (panel) panel.classList.add('is-subscribed');
                if (titleEl) titleEl.textContent = '🔔 Alerts on for this round';
                if (noteEl) noteEl.textContent = 'We’ll ping your device as soon as someone completes your link.';
                if (btn) btn.textContent = '✓ Alerts Enabled';
            } else if (btn) {
                btn.disabled = false;
            }
        });
        const handleShareLink = async () => {
            const fullShareText = `${message}\n\n${shareUrl}`;
            if (navigator.share) {
                try {
                    await navigator.share({
                        title: 'Play Meal Match on SearchVeg',
                        text: fullShareText,
                    });
                    return;
                } catch (err) {
                    if (err && err.name === 'AbortError') return;
                }
            }
            try {
                await navigator.clipboard.writeText(fullShareText);
                showToast('Results link copied! Paste it in your group chat or text.');
            } catch {
                showToast('Share link ready in your address bar!');
            }
        };
        document.getElementById('dmShareLinkBtn')?.addEventListener('click', handleShareLink);
        document.getElementById('dmInviteNextBtn')?.addEventListener('click', handleShareLink);

        document.getElementById('dmMergeLinkBtn')?.addEventListener('click', openMergeModal);

        document.getElementById('dmPassPhoneBtn')?.addEventListener('click', () => {
            const modal = document.getElementById('dmPassModal');
            const input = document.getElementById('dmPassNextName');
            const title = document.getElementById('dmPassModalTitle');
            const desc = document.getElementById('dmPassModalDesc');
            const mobile = isMobileHandheld();
            if (input) input.value = '';
            if (title) {
                title.textContent = mobile ? 'Pass the Phone!' : 'Next Player’s Turn!';
            }
            if (desc) {
                desc.textContent = mobile
                    ? `Hand your phone to Player ${game.players.length + 1} so they can swipe the exact same ${game.deck.length} vegan recipes without peeking!`
                    : `Let Player ${game.players.length + 1} take over here to swipe the exact same ${game.deck.length} vegan recipes without peeking!`;
            }
            if (modal) {
                modal.hidden = false;
                setTimeout(() => input && input.focus(), 40);
            }
        });

        document.getElementById('dmSwipeMoreFromResultsBtn')?.addEventListener('click', resumeOgSwipeWithMoreCards);

        document.getElementById('dmPlayAgainBtn')?.addEventListener('click', () => {
            window.history.replaceState({}, '', '/match/');
            showScreen('SETUP');
            updateSetupPoolUi();
        });

        body.querySelectorAll('.dm-save-btn').forEach((btn) => {
            btn.addEventListener('click', () => {
                const idx = Number(btn.dataset.deckIdx);
                const rec = game.deck[idx];
                if (!rec) return;
                const nowSaved = toggleSaveRecipe(rec);
                btn.classList.toggle('is-saved', nowSaved);
                btn.textContent = nowSaved ? '💚 Saved' : '🤍 Save';
                showToast(nowSaved ? 'Saved to your favorites!' : 'Removed from Saved');
            });
        });

        body.querySelectorAll('.dm-plan-select').forEach((sel) => {
            sel.addEventListener('change', () => {
                const day = sel.value;
                if (!day) return;
                const idx = Number(sel.dataset.deckIdx);
                const rec = game.deck[idx];
                if (rec) addRecipeToMealPlan(day, rec);
                sel.value = '';
            });
        });

        showScreen('RESULTS');
        if (game.players.length === 1 && game.roomId) {
            startHostRoomPolling();
        }
    }

    async function finishCurrentPlayerTurn(opts) {
        const moreModal = document.getElementById('dmMoreCardsModal');
        if (moreModal) moreModal.hidden = true;

        const yesCount = game.currentVotes.filter(Boolean).length;
        const isOgPlayer = game.players.length === 0 && game.canExtendDeck;
        if (isOgPlayer && yesCount < MIN_RECOMMENDED_YES && !(opts && opts.forceFinish)) {
            const plan = getBonusBatchPlan(BONUS_BATCH_SIZE);
            if (plan.count > 0) {
                openMoreCardsModal(yesCount, plan);
                return;
            }
        }

        let mask = 0n;
        game.currentVotes.forEach((yes, i) => {
            if (yes) mask |= (1n << BigInt(i));
        });
        const playerName = game.currentPlayer || `Player ${game.players.length + 1}`;
        game.players.push({
            name: playerName,
            mask,
        });
        game.viewerIndex = game.players.length - 1;
        markDeckSwipedLocally(game.hashes, playerName, mask);

        if (game.players.length === 1 && yesCount > 0 && !game.roomId) {
            await createLiveMatchRoom();
        } else if (game.roomId && game.players.length >= 2) {
            await submitVotesToLiveRoom(playerName, mask);
        }

        renderResultsScreen({ celebrate: true });
    }

    function wireModalsAndInvite() {
        const joinBtn = document.getElementById('dmJoinStartBtn');
        const joinInput = document.getElementById('dmJoinPlayerName');
        const startJoinedTurn = () => {
            const rawName = (joinInput?.value || '').trim().slice(0, 24);
            if (rawName) {
                try { localStorage.setItem(NAME_KEY, rawName); } catch {}
            }
            game.currentPlayer = rawName || `Player ${game.players.length + 1}`;
            startSwipeSession();
        };
        joinBtn?.addEventListener('click', startJoinedTurn);
        joinInput?.addEventListener('keydown', (ev) => {
            if (ev.key === 'Enter') {
                ev.preventDefault();
                startJoinedTurn();
            }
        });

        document.getElementById('dmViewResultsBtn')?.addEventListener('click', () => {
            if (game.players.length >= 2) {
                renderResultsScreen({ celebrate: true });
            }
        });

        document.getElementById('dmStartFreshFromInviteBtn')?.addEventListener('click', () => {
            window.history.replaceState({}, '', '/match/');
            showScreen('SETUP');
            updateSetupPoolUi();
        });

        const passModal = document.getElementById('dmPassModal');
        const passInput = document.getElementById('dmPassNextName');
        const confirmPass = () => {
            const rawName = (passInput?.value || '').trim().slice(0, 24);
            game.currentPlayer = rawName || `Player ${game.players.length + 1}`;
            game.canExtendDeck = false;
            if (passModal) passModal.hidden = true;
            startSwipeSession();
        };
        document.getElementById('dmPassCancelBtn')?.addEventListener('click', () => {
            if (passModal) passModal.hidden = true;
        });
        passModal?.addEventListener('click', (ev) => {
            if (ev.target === passModal) passModal.hidden = true;
        });
        document.getElementById('dmPassConfirmBtn')?.addEventListener('click', confirmPass);
        passInput?.addEventListener('keydown', (ev) => {
            if (ev.key === 'Enter') {
                ev.preventDefault();
                confirmPass();
            }
        });

        // Combine Another Link modal
        const mergeModal = document.getElementById('dmMergeModal');
        const mergeInput = document.getElementById('dmMergeInput');
        const mergeErr = document.getElementById('dmMergeError');
        const confirmMerge = () => {
            const res = mergeLinkIntoCurrentGame(mergeInput?.value || '');
            if (!res.ok) {
                if (mergeErr) {
                    mergeErr.textContent = res.error;
                    mergeErr.hidden = false;
                }
                return;
            }
            if (mergeModal) mergeModal.hidden = true;
            renderResultsScreen({ celebrate: true });
            showToast(`Added ${res.addedNames.join(' & ')} — ${game.players.length} players combined!`);
        };
        document.getElementById('dmMergeCancelBtn')?.addEventListener('click', () => {
            if (mergeModal) mergeModal.hidden = true;
        });
        mergeModal?.addEventListener('click', (ev) => {
            if (ev.target === mergeModal) mergeModal.hidden = true;
        });
        document.getElementById('dmMergeConfirmBtn')?.addEventListener('click', confirmMerge);
        mergeInput?.addEventListener('keydown', (ev) => {
            if (ev.key === 'Enter') {
                ev.preventDefault();
                confirmMerge();
            }
        });
        document.getElementById('dmMergePasteBtn')?.addEventListener('click', async () => {
            try {
                const clip = await navigator.clipboard.readText();
                if (clip && mergeInput) {
                    mergeInput.value = clip.trim();
                    if (mergeErr) mergeErr.hidden = true;
                }
            } catch {
                showToast('Long-press or Ctrl+V to paste the link');
                mergeInput?.focus();
            }
        });

        // Bonus round modal (OG player with <= 2 YES picks)
        const moreCardsModal = document.getElementById('dmMoreCardsModal');
        document.getElementById('dmMoreCardsConfirmBtn')?.addEventListener('click', appendBonusBatchAndResume);
        document.getElementById('dmMoreCardsSkipBtn')?.addEventListener('click', () => {
            if (moreCardsModal) moreCardsModal.hidden = true;
            const yesCount = game.currentVotes.filter(Boolean).length;
            if (yesCount > 0) {
                finishCurrentPlayerTurn({ forceFinish: true });
            } else {
                if (window.location.search) window.history.replaceState({}, '', '/match/');
                showScreen('SETUP');
                updateSetupPoolUi();
            }
        });

        document.addEventListener('keydown', (ev) => {
            if (ev.key === 'Escape') {
                if (passModal && !passModal.hidden) passModal.hidden = true;
                if (mergeModal && !mergeModal.hidden) mergeModal.hidden = true;
                if (moreCardsModal && !moreCardsModal.hidden) {
                    const yesCount = game.currentVotes.filter(Boolean).length;
                    if (yesCount > 0) {
                        moreCardsModal.hidden = true;
                        finishCurrentPlayerTurn({ forceFinish: true });
                    }
                }
            }
        });
    }

    async function init() {
        initThemeAndNav();
        wireSetupControls();
        wireSwipeControls();
        wireModalsAndInvite();

        await loadRecipes();
        updateSetupPoolUi();

        const params = new URLSearchParams(window.location.search);
        const token = params.get('g');
        const roomIdParam = (params.get('r') || '').trim();
        let decoded = token ? decodeGameToken(token) : null;

        if (roomIdParam) {
            const liveRoom = await fetchLiveMatchRoom(roomIdParam);
            if (liveRoom) {
                game.roomId = liveRoom.id;
                const savedHost = findSavedRoom(liveRoom.id);
                if (savedHost) {
                    game.hostSecret = savedHost.hostSecret || '';
                    game.pushSubscribed = Boolean(savedHost.pushSubscribed);
                }
                if (!decoded || liveRoom.players.length >= decoded.p.length) {
                    decoded = {
                        v: 1,
                        n: liveRoom.players.map((p) => p.name),
                        f: liveRoom.filterLabel,
                        d: liveRoom.hashes,
                        p: liveRoom.players.map((p) => p.mask),
                    };
                }
            }
        }

        if (decoded) {
            openInviteScreen(decoded);
            return;
        }
        showScreen('SETUP', { skipScroll: true });
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init, { once: true });
    } else {
        init();
    }
})();
