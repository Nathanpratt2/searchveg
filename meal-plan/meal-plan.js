(function () {
    'use strict';

    const MEAL_PLAN_KEY = 'sv_meal_plan';
    const SAVED_KEY = 'saved_recipes';
    const GROCERY_CHECKED_KEY = 'sv_grocery_checked';
    const GROCERY_CUSTOM_KEY = 'sv_grocery_custom';
    const TRACKED_EVENTS_KEY = 'sv_tracked_events';
    const PLAN_DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
    const DAY_FULL = {
        Mon: 'Monday',
        Tue: 'Tuesday',
        Wed: 'Wednesday',
        Thu: 'Thursday',
        Fri: 'Friday',
        Sat: 'Saturday',
        Sun: 'Sunday',
    };

    const MASK_MEAL = 1;
    const MASK_PROTEIN = 4;
    const MASK_COMFORT = 64;
    const MASK_COZY = 256;
    const MASK_TRAVEL = 1024;

    const nativeCfg = window.SearchVegNative || {};
    const SUPABASE_URL = nativeCfg.SUPABASE_URL || 'https://nwxnbqtipgygryqinexu.supabase.co';
    const SUPABASE_ANON_KEY = nativeCfg.SUPABASE_ANON_KEY ||
        'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im53eG5icXRpcGd5Z3J5cWluZXh1Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzM5NDI4MzcsImV4cCI6MjA4OTUxODgzN30.X4-KaumMxKBQqziYT7SY4N3EP9ZoHM4VFqj6jVW7Da0';

    const GROCERY_AISLES = {
        'Produce': new Set([
            'broccoli', 'spinach', 'kale', 'avocado', 'tomato', 'onion', 'garlic', 'ginger',
            'mushroom', 'sweet potato', 'potato', 'carrot', 'cauliflower', 'zucchini', 'bell pepper',
            'eggplant', 'cabbage', 'corn', 'lemon', 'lime', 'orange', 'apple', 'banana', 'berry',
            'blueberry', 'strawberry', 'raspberry', 'mango', 'pineapple', 'pumpkin', 'squash',
            'butternut', 'celery', 'cucumber', 'lettuce', 'arugula', 'cilantro', 'basil', 'parsley',
            'mint', 'asparagus', 'green bean', 'brussels sprout', 'pea', 'beet', 'radish', 'scallion',
            'shallot', 'leek', 'jalapeno', 'cranberry', 'cherry', 'peach', 'pear', 'fig', 'date',
        ]),
        'Proteins & Dairy-Free': new Set([
            'tofu', 'tempeh', 'seitan', 'edamame', 'chickpea', 'lentil', 'black bean', 'kidney bean',
            'white bean', 'pinto bean', 'butter bean', 'bean', 'peanut', 'almond', 'cashew', 'walnut',
            'pecan', 'pistachio', 'hazelnut', 'tahini', 'hemp', 'chia', 'flax', 'coconut', 'coconut milk',
            'oat milk', 'almond milk', 'soy milk', 'nutritional yeast', 'jackfruit', 'tvp', 'protein powder',
            'hummus', 'miso', 'yogurt', 'cream cheese', 'cheese',
        ]),
        'Pantry & Grains': new Set([
            'rice', 'pasta', 'noodle', 'quinoa', 'oat', 'bread', 'tortilla', 'flour', 'couscous',
            'polenta', 'gnocchi', 'ramen', 'udon', 'soba', 'farro', 'barley', 'buckwheat', 'millet',
            'maple', 'maple syrup', 'cocoa', 'chocolate', 'sugar', 'olive oil', 'sesame oil', 'vinegar',
            'soy sauce', 'tamari', 'broth', 'tomato paste', 'marinara', 'salsa', 'peanut butter',
            'almond butter', 'breadcrumbs', 'panko', 'cornstarch', 'molasses', 'agave', 'jam',
        ]),
    };

    let mealPlan = { Mon: [], Tue: [], Wed: [], Thu: [], Fri: [], Sat: [], Sun: [] };
    let allRecipes = [];
    let isFullLoaded = false;
    let savedRecipes = [];
    let activePickerSource = 'search';
    let targetDay = 'Mon';
    let pendingSharedPlan = null;

    function escapeHtml(str) {
        return String(str || '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#039;');
    }

    function normalizeTrackUrl(rawUrl) {
        try {
            const u = new URL(String(rawUrl || '').trim());
            return `${u.hostname.toLowerCase().replace(/^www\./, '')}${u.pathname.replace(/\/+$/, '').toLowerCase()}`;
        } catch {
            return String(rawUrl || '').trim().toLowerCase();
        }
    }

    function trackMealPlanInteraction(link) {
        if (!link) return;
        const norm = normalizeTrackUrl(link);
        const eventKey = `meal_plan|${norm}`;
        const legacyKey = `meal_plan|${link}`;
        try {
            const raw = localStorage.getItem(TRACKED_EVENTS_KEY);
            const list = raw ? JSON.parse(raw) : [];
            const safeList = Array.isArray(list) ? list : [];
            if (safeList.includes(eventKey) || safeList.includes(legacyKey)) return;
            fetch(`${SUPABASE_URL}/rest/v1/recipe_interactions`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    apikey: SUPABASE_ANON_KEY,
                    Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
                },
                body: JSON.stringify({ link, action: 'meal_plan' }),
            }).catch(() => {});
            safeList.push(eventKey);
            localStorage.setItem(TRACKED_EVENTS_KEY, JSON.stringify(safeList.slice(-500)));
        } catch {}
    }

    function showToast(msg) {
        let toast = document.getElementById('svToast');
        if (!toast) {
            toast = document.createElement('div');
            toast.id = 'svToast';
            toast.setAttribute('role', 'status');
            toast.setAttribute('aria-live', 'polite');
            toast.style.cssText =
                'position:fixed;bottom:24px;left:50%;transform:translateX(-50%);background:#2c3e1c;color:#fff;padding:10px 18px;border-radius:100px;font-size:0.9rem;font-weight:600;box-shadow:0 6px 20px rgba(0,0,0,0.22);z-index:9999;opacity:0;transition:opacity 0.2s;pointer-events:none;';
            document.body.appendChild(toast);
        }
        toast.textContent = msg;
        toast.style.opacity = '1';
        clearTimeout(toast._t);
        toast._t = setTimeout(() => {
            toast.style.opacity = '0';
        }, 2300);
    }

    function buildPublicUrl(pathAndQuery) {
        const clean = String(pathAndQuery || '').startsWith('/') ? pathAndQuery : `/${pathAndQuery}`;
        if (window.SearchVegNative && typeof window.SearchVegNative.buildPublicUrl === 'function') {
            return window.SearchVegNative.buildPublicUrl(clean);
        }
        return `${window.location.origin}${clean}`;
    }

    function shareContent({ title, text, url, clipboardText, onCopied }) {
        if (window.SearchVegNative && typeof window.SearchVegNative.share === 'function') {
            window.SearchVegNative.share({ title, text, url, clipboardText, onCopied });
            return;
        }
        if (navigator.share) {
            navigator.share({ title, text, url }).catch(() => {});
            return;
        }
        const toCopy = clipboardText || url || text || '';
        if (navigator.clipboard && toCopy) {
            navigator.clipboard.writeText(toCopy).then(() => {
                if (typeof onCopied === 'function') onCopied();
            }).catch(() => {});
        }
    }

    function loadMealPlan() {
        try {
            const raw = localStorage.getItem(MEAL_PLAN_KEY);
            if (raw) {
                const parsed = JSON.parse(raw);
                PLAN_DAYS.forEach((d) => {
                    mealPlan[d] = Array.isArray(parsed[d]) ? parsed[d].slice(0, 4) : [];
                });
            }
        } catch {
            PLAN_DAYS.forEach((d) => {
                mealPlan[d] = [];
            });
        }
    }

    function persistMealPlan() {
        try {
            localStorage.setItem(MEAL_PLAN_KEY, JSON.stringify(mealPlan));
        } catch {
            showToast('Storage full — could not save meal plan.');
        }
        window.dispatchEvent(new Event('sv:plan-changed'));
        if (window.svSyncBottomNav) window.svSyncBottomNav();
    }

    function loadSavedRecipes() {
        try {
            const raw = localStorage.getItem(SAVED_KEY);
            const arr = raw ? JSON.parse(raw) : [];
            savedRecipes = Array.isArray(arr) ? arr.filter((r) => r && r.link && r.title) : [];
        } catch {
            savedRecipes = [];
        }
        const countEl = document.getElementById('mpSavedSourceCount');
        if (countEl) countEl.textContent = String(savedRecipes.length);
    }

    function getMealPlanCount() {
        return PLAN_DAYS.reduce((sum, d) => sum + (mealPlan[d] ? mealPlan[d].length : 0), 0);
    }

    function getPlannedDaysCount() {
        return PLAN_DAYS.filter((d) => mealPlan[d] && mealPlan[d].length > 0).length;
    }

    function loadGroceryChecked() {
        try {
            const arr = JSON.parse(localStorage.getItem(GROCERY_CHECKED_KEY) || '[]');
            return new Set(Array.isArray(arr) ? arr : []);
        } catch {
            return new Set();
        }
    }

    function saveGroceryChecked(set) {
        try {
            localStorage.setItem(GROCERY_CHECKED_KEY, JSON.stringify(Array.from(set)));
        } catch {}
    }

    function loadCustomGroceries() {
        try {
            const arr = JSON.parse(localStorage.getItem(GROCERY_CUSTOM_KEY) || '[]');
            return Array.isArray(arr) ? arr.filter((x) => typeof x === 'string' && x.trim()) : [];
        } catch {
            return [];
        }
    }

    function saveCustomGroceries(items) {
        try {
            localStorage.setItem(GROCERY_CUSTOM_KEY, JSON.stringify(items.slice(0, 50)));
        } catch {}
    }

    function classifyGroceryAisle(ing) {
        const clean = String(ing || '').toLowerCase().trim();
        for (const [aisle, set] of Object.entries(GROCERY_AISLES)) {
            if (set.has(clean)) return aisle;
        }
        return 'Spices & Extras';
    }

    function buildWeeklyGroceryData() {
        const byLink = new Map(allRecipes.map((r) => [r.link, r]));
        savedRecipes.forEach((r) => {
            if (!byLink.has(r.link)) byLink.set(r.link, r);
        });

        const counts = new Map();
        let missingIngMeals = 0;
        const seenLinks = new Set();

        PLAN_DAYS.forEach((day) => {
            (mealPlan[day] || []).forEach((item) => {
                if (!item || !item.link || seenLinks.has(item.link)) return;
                seenLinks.add(item.link);
                const full = byLink.get(item.link);
                const ings = full && Array.isArray(full.ing) && full.ing.length > 0 ? full.ing : [];
                if (ings.length === 0) {
                    missingIngMeals += 1;
                    return;
                }
                const uniq = new Set(ings.map((x) => String(x || '').toLowerCase().trim()).filter(Boolean));
                uniq.forEach((ing) => {
                    counts.set(ing, (counts.get(ing) || 0) + 1);
                });
            });
        });

        const customList = loadCustomGroceries();
        const customLowerSet = new Set();
        customList.forEach((c) => {
            const key = c.toLowerCase().trim();
            if (key) {
                customLowerSet.add(key);
                if (!counts.has(key)) counts.set(key, 0);
            }
        });

        const aisles = {
            'Produce': [],
            'Proteins & Dairy-Free': [],
            'Pantry & Grains': [],
            'Spices & Extras': [],
        };

        counts.forEach((mealCount, name) => {
            const aisle = classifyGroceryAisle(name);
            aisles[aisle].push({ name, mealCount, isCustom: mealCount === 0 && customLowerSet.has(name) });
        });

        Object.keys(aisles).forEach((aisle) => {
            aisles[aisle].sort((a, b) => (b.mealCount - a.mealCount) || a.name.localeCompare(b.name));
        });

        return { aisles, totalItems: counts.size, missingIngMeals };
    }

    function addRecipeToDay(day, recipe, isAutomated = false) {
        if (!PLAN_DAYS.includes(day) || !recipe || !recipe.link) return false;
        const list = mealPlan[day] || [];
        if (list.some((item) => item && item.link === recipe.link)) {
            showToast(`Already planned for ${DAY_FULL[day]}`);
            return false;
        }
        if (list.length >= 4) {
            showToast(`${DAY_FULL[day]} already has 4 recipes`);
            return false;
        }
        mealPlan[day] = [
            ...list,
            {
                title: recipe.title,
                link: recipe.link,
                image: recipe.image || '/logo.png',
                blog_name: recipe.blog_name || '',
            },
        ];
        persistMealPlan();
        if (!isAutomated) {
            trackMealPlanInteraction(recipe.link);
        }
        renderAll();
        showToast(`Added to ${DAY_FULL[day]}`);
        return true;
    }

    function removeRecipeFromDay(day, link) {
        if (!PLAN_DAYS.includes(day)) return;
        mealPlan[day] = (mealPlan[day] || []).filter((item) => item && item.link !== link);
        persistMealPlan();
        renderAll();
    }

    function moveRecipeBetweenDays(fromDay, toDay, link) {
        if (!PLAN_DAYS.includes(fromDay) || !PLAN_DAYS.includes(toDay) || fromDay === toDay) return;
        const item = (mealPlan[fromDay] || []).find((x) => x && x.link === link);
        if (!item) return;
        const dest = mealPlan[toDay] || [];
        if (dest.some((x) => x && x.link === link)) {
            showToast(`Already on ${DAY_FULL[toDay]}`);
            renderBoard();
            return;
        }
        if (dest.length >= 4) {
            showToast(`${DAY_FULL[toDay]} already has 4 recipes`);
            renderBoard();
            return;
        }
        mealPlan[fromDay] = (mealPlan[fromDay] || []).filter((x) => x && x.link !== link);
        mealPlan[toDay] = [...dest, item];
        persistMealPlan();
        renderAll();
        showToast(`Moved to ${DAY_FULL[toDay]}`);
    }

    function getAutoFillPool(style) {
        const meals = allRecipes.filter((r) => (r.m || 0) & MASK_MEAL);
        const base = meals.length >= 14 ? meals : allRecipes;
        if (!style || style === 'all') return base;
        let narrowed = [];
        if (style === 'Protein') {
            narrowed = base.filter((r) => (r.m || 0) & MASK_PROTEIN);
        } else if (style === 'Cozy') {
            narrowed = base.filter((r) => ((r.m || 0) & MASK_COZY) || ((r.m || 0) & MASK_COMFORT));
        } else if (style === 'Travel') {
            narrowed = base.filter((r) => (r.m || 0) & MASK_TRAVEL);
        } else {
            narrowed = base.filter((r) => Array.isArray(r.special_tags) && r.special_tags.includes(style));
        }
        return narrowed.length >= 7 ? narrowed : base;
    }

    function surpriseForDay(day) {
        const styleEl = document.getElementById('mpAutoFillStyle');
        const pool = getAutoFillPool(styleEl ? styleEl.value : 'all');
        if (pool.length === 0) return;
        const usedLinks = new Set(PLAN_DAYS.flatMap((d) => (mealPlan[d] || []).map((x) => x.link)));
        const fresh = pool.filter((r) => !usedLinks.has(r.link));
        const pickPool = fresh.length > 0 ? fresh : pool;
        const pick = pickPool[Math.floor(Math.random() * Math.min(pickPool.length, 450))];
        if (pick) addRecipeToDay(day, pick, true);
    }

    function autoFillWeek() {
        const styleEl = document.getElementById('mpAutoFillStyle');
        const style = styleEl ? styleEl.value : 'all';
        const pool = getAutoFillPool(style);
        if (pool.length === 0) return;

        const usedLinks = new Set(PLAN_DAYS.flatMap((d) => (mealPlan[d] || []).map((x) => x.link)));
        const usedBlogs = new Set();
        const candidates = pool.slice(0, 650).slice();
        for (let i = candidates.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [candidates[i], candidates[j]] = [candidates[j], candidates[i]];
        }

        let filled = 0;
        PLAN_DAYS.forEach((day) => {
            if ((mealPlan[day] || []).length > 0) return;
            const pick = candidates.find((r) => !usedLinks.has(r.link) && !usedBlogs.has(r.blog_name))
                || candidates.find((r) => !usedLinks.has(r.link));
            if (pick) {
                mealPlan[day] = [{
                    title: pick.title,
                    link: pick.link,
                    image: pick.image || '/logo.png',
                    blog_name: pick.blog_name || '',
                }];
                usedLinks.add(pick.link);
                usedBlogs.add(pick.blog_name);
                filled += 1;
            }
        });

        persistMealPlan();
        renderAll();
        showToast(filled > 0 ? `Auto-filled ${filled} open ${filled === 1 ? 'day' : 'days'}!` : 'All 7 days already have recipes');
    }

    function clearMealPlan() {
        if (getMealPlanCount() === 0) {
            showToast('Your week is already empty');
            return;
        }
        PLAN_DAYS.forEach((d) => {
            mealPlan[d] = [];
        });
        persistMealPlan();
        renderAll();
        showToast('Weekly meal plan cleared');
    }

    function encodeMealPlanToken() {
        const compact = {};
        PLAN_DAYS.forEach((d) => {
            const links = (mealPlan[d] || []).map((item) => item.link).slice(0, 2);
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
            let b64 = String(token || '').replace(/-/g, '+').replace(/_/g, '/');
            while (b64.length % 4) b64 += '=';
            const parsed = JSON.parse(decodeURIComponent(escape(atob(b64))));
            return parsed && typeof parsed === 'object' ? parsed : null;
        } catch {
            return null;
        }
    }

    function hydrateSharedPlanIfPending() {
        if (!pendingSharedPlan || allRecipes.length === 0) return;
        const byLink = new Map(allRecipes.map((r) => [r.link, r]));
        let matched = 0;
        PLAN_DAYS.forEach((d) => {
            const links = Array.isArray(pendingSharedPlan[d]) ? pendingSharedPlan[d] : [];
            const resolved = links
                .map((l) => byLink.get(l))
                .filter(Boolean)
                .map((r) => ({
                    title: r.title,
                    link: r.link,
                    image: r.image || '/logo.png',
                    blog_name: r.blog_name || '',
                }));
            if (resolved.length > 0) {
                mealPlan[d] = resolved;
                matched += resolved.length;
            }
        });
        if (matched > 0) {
            persistMealPlan();
            if (isFullLoaded) pendingSharedPlan = null;
            renderAll();
            if (isFullLoaded) showToast(`Loaded shared meal plan (${matched} recipes)`);
        }
    }

    function shareWeek() {
        const token = encodeMealPlanToken();
        if (!token) {
            showToast('Add at least one meal to share your week');
            return;
        }
        const count = getMealPlanCount();
        const url = buildPublicUrl(`/meal-plan/?plan=${token}`);
        shareContent({
            title: 'My Weekly Vegan Meal Plan | SearchVeg',
            text: `Check out my weekly vegan meal plan (${count} ${count === 1 ? 'recipe' : 'recipes'}) on SearchVeg:`,
            url,
            clipboardText: url,
            onCopied: () => showToast('Shareable meal plan link copied!'),
        });
    }

    function copyGroceryList() {
        const { aisles, totalItems } = buildWeeklyGroceryData();
        if (totalItems === 0) {
            showToast('Add meals to your week first to build a grocery list');
            return;
        }
        const checked = loadGroceryChecked();
        const lines = ['SearchVeg Weekly Grocery List', ''];
        let unchecked = 0;

        Object.entries(aisles).forEach(([aisle, items]) => {
            const remaining = items.filter((it) => !checked.has(it.name));
            if (remaining.length === 0) return;
            lines.push(aisle);
            remaining.forEach((it) => {
                unchecked += 1;
                const label = it.name.charAt(0).toUpperCase() + it.name.slice(1);
                const suffix = it.mealCount > 1 ? ` (x${it.mealCount} meals)` : '';
                lines.push(`- [ ] ${label}${suffix}`);
            });
            lines.push('');
        });

        if (unchecked === 0) {
            showToast('All grocery items are already checked off');
            return;
        }
        const text = lines.join('\n').trim();
        shareContent({
            title: 'My Weekly Vegan Grocery List',
            text,
            clipboardText: text,
            onCopied: () => showToast(`Copied ${unchecked} grocery items!`),
        });
    }

    function setTargetDay(day) {
        if (!PLAN_DAYS.includes(day)) return;
        targetDay = day;
        const sel = document.getElementById('mpTargetDay');
        if (sel) sel.value = day;
        renderBoard();
        renderPickerResults();
    }

    function setActiveMobileView(view) {
        const ws = document.getElementById('mpWorkspace');
        if (ws) ws.dataset.activeView = view;
        document.querySelectorAll('.mp-tab[data-mp-view]').forEach((btn) => {
            const active = btn.dataset.mpView === view;
            btn.classList.toggle('is-active', active);
            btn.setAttribute('aria-selected', active ? 'true' : 'false');
        });
    }

    function renderBoard() {
        const grid = document.getElementById('mpDaysGrid');
        if (!grid) return;

        const totalMeals = getMealPlanCount();
        const plannedDays = getPlannedDaysCount();
        const boardMeta = document.getElementById('mpBoardMeta');
        if (boardMeta) {
            boardMeta.textContent = `${totalMeals} ${totalMeals === 1 ? 'meal' : 'meals'} across ${plannedDays} of 7 days · saved automatically on this device`;
        }
        const tabMealCount = document.getElementById('mpTabMealCount');
        if (tabMealCount) tabMealCount.textContent = String(totalMeals);

        grid.innerHTML = PLAN_DAYS.map((day) => {
            const items = mealPlan[day] || [];
            const isTarget = day === targetDay;
            const itemsHtml = items.length === 0
                ? `<p class="mp-day-empty">No meals planned yet</p>`
                : items.map((item) => {
                    const moveOpts = PLAN_DAYS.map((d) =>
                        `<option value="${d}" ${d === day ? 'selected' : ''}>${d}</option>`
                    ).join('');
                    return `
                        <div class="mp-meal-row">
                            <img class="mp-meal-thumb" src="${escapeHtml(item.image || '/logo.png')}" alt="${escapeHtml(item.title)}" loading="lazy" referrerpolicy="no-referrer" onerror="this.onerror=null;this.src='/logo.png';">
                            <div class="mp-meal-info">
                                <a class="mp-meal-title" href="${escapeHtml(item.link)}" target="_blank" rel="noopener noreferrer" title="${escapeHtml(item.title)}">${escapeHtml(item.title)}</a>
                                ${item.blog_name ? `<span class="mp-meal-creator">${escapeHtml(item.blog_name)}</span>` : ''}
                            </div>
                            <div class="mp-meal-controls">
                                <select class="mp-move-select" data-from="${day}" data-link="${escapeHtml(item.link)}" aria-label="Move recipe to another day">${moveOpts}</select>
                                <button type="button" class="mp-remove-btn" data-day="${day}" data-link="${escapeHtml(item.link)}" aria-label="Remove from ${DAY_FULL[day]}">✕</button>
                            </div>
                        </div>
                    `;
                }).join('');

            return `
                <article class="mp-day-card ${isTarget ? 'is-target' : ''}" data-day="${day}">
                    <div class="mp-day-head">
                        <span class="mp-day-name">
                            ${DAY_FULL[day]}
                            <span class="mp-day-count">${items.length}/4</span>
                        </span>
                        <div class="mp-day-head-actions">
                            <button type="button" class="mp-day-mini-btn" data-pick-day="${day}">+ Pick</button>
                            <button type="button" class="mp-day-mini-btn" data-surprise-day="${day}">Surprise</button>
                        </div>
                    </div>
                    <div class="mp-day-items">${itemsHtml}</div>
                </article>
            `;
        }).join('');

        grid.querySelectorAll('.mp-remove-btn').forEach((btn) => {
            btn.addEventListener('click', () => removeRecipeFromDay(btn.dataset.day, btn.dataset.link));
        });
        grid.querySelectorAll('.mp-move-select').forEach((sel) => {
            sel.addEventListener('change', () => moveRecipeBetweenDays(sel.dataset.from, sel.value, sel.dataset.link));
        });
        grid.querySelectorAll('[data-surprise-day]').forEach((btn) => {
            btn.addEventListener('click', () => surpriseForDay(btn.dataset.surpriseDay));
        });
        grid.querySelectorAll('[data-pick-day]').forEach((btn) => {
            btn.addEventListener('click', () => {
                setTargetDay(btn.dataset.pickDay);
                if (window.innerWidth <= 1024) {
                    setActiveMobileView('picker');
                }
                const searchInput = document.getElementById('mpRecipeSearch');
                if (searchInput) searchInput.focus();
            });
        });
    }

    function renderGrocery() {
        const body = document.getElementById('mpGroceryBody');
        if (!body) return;
        const { aisles, totalItems, missingIngMeals } = buildWeeklyGroceryData();
        const checked = loadGroceryChecked();
        const checkedCount = Array.from(checked).filter((name) =>
            Object.values(aisles).some((list) => list.some((it) => it.name === name))
        ).length;
        const remaining = Math.max(0, totalItems - checkedCount);

        const metaEl = document.getElementById('mpGroceryMeta');
        if (metaEl) {
            metaEl.textContent = totalItems > 0
                ? `${remaining} left of ${totalItems} ${totalItems === 1 ? 'item' : 'items'} · check off what you already have`
                : 'Auto-grouped by aisle as soon as you add meals above';
        }
        const tabCount = document.getElementById('mpTabGroceryCount');
        if (tabCount) tabCount.textContent = String(remaining);

        const statsLine = document.getElementById('mpStatsLine');
        if (statsLine) {
            const meals = getMealPlanCount();
            statsLine.textContent = meals > 0
                ? `${meals} planned ${meals === 1 ? 'meal' : 'meals'} · ${totalItems} grocery ${totalItems === 1 ? 'item' : 'items'} (${remaining} left to grab)`
                : 'Plan your Monday–Sunday menu, pick from 20,000+ recipes, and shop from an aisle-grouped grocery list.';
        }

        if (totalItems === 0) {
            body.innerHTML = `<div class="mp-grocery-empty">Add recipes to Monday–Sunday or click <strong>Auto-Fill Week</strong> to generate your aisle-grouped shopping list automatically.</div>`;
            return;
        }

        const cardsHtml = Object.entries(aisles)
            .filter(([, items]) => items.length > 0)
            .map(([aisle, items]) => {
                const rowsHtml = items.map((it) => {
                    const isChecked = checked.has(it.name);
                    const label = it.name.charAt(0).toUpperCase() + it.name.slice(1);
                    const meta = it.mealCount > 1
                        ? `<span class="mp-grocery-meta">×${it.mealCount}</span>`
                        : (it.isCustom
                            ? `<button type="button" class="mp-grocery-del" data-del-custom="${escapeHtml(it.name)}" aria-label="Remove ${escapeHtml(label)}">✕</button>`
                            : '');
                    return `
                        <li class="mp-grocery-row ${isChecked ? 'is-checked' : ''}">
                            <label class="mp-grocery-label">
                                <input type="checkbox" class="mp-grocery-cb" data-item="${escapeHtml(it.name)}" ${isChecked ? 'checked' : ''}>
                                <span>${escapeHtml(label)}</span>
                            </label>
                            ${meta}
                        </li>
                    `;
                }).join('');
                return `
                    <div class="mp-aisle-card">
                        <h3 class="mp-aisle-title"><span>${escapeHtml(aisle)}</span><span class="mp-grocery-meta">${items.length}</span></h3>
                        <ul class="mp-aisle-list">${rowsHtml}</ul>
                    </div>
                `;
            })
            .join('');

        const missingHtml = missingIngMeals > 0
            ? `<p class="mp-grocery-note">${missingIngMeals} planned ${missingIngMeals === 1 ? 'meal does' : 'meals do'} not include full ingredient tags yet—check the original recipe link for any extra items.</p>`
            : '';

        body.innerHTML = `<div class="mp-aisle-grid">${cardsHtml}</div>${missingHtml}`;

        body.querySelectorAll('.mp-grocery-cb').forEach((cb) => {
            cb.addEventListener('change', () => {
                const next = loadGroceryChecked();
                if (cb.checked) next.add(cb.dataset.item);
                else next.delete(cb.dataset.item);
                saveGroceryChecked(next);
                renderGrocery();
            });
        });

        body.querySelectorAll('[data-del-custom]').forEach((btn) => {
            btn.addEventListener('click', () => {
                const target = btn.dataset.delCustom;
                const nextCustom = loadCustomGroceries().filter((x) => x.toLowerCase().trim() !== target);
                saveCustomGroceries(nextCustom);
                renderGrocery();
            });
        });
    }

    function renderPickerResults() {
        const box = document.getElementById('mpPickerResults');
        if (!box) return;
        const qInput = document.getElementById('mpRecipeSearch');
        const query = (qInput ? qInput.value : '').trim().toLowerCase();

        let sourceList = [];
        if (activePickerSource === 'saved') {
            sourceList = savedRecipes;
        } else if (activePickerSource === 'trending') {
            sourceList = allRecipes
                .filter((r) => r.is_trending || (r.trending_score || 0) > 0)
                .sort((a, b) => (b.trending_score || 0) - (a.trending_score || 0));
            if (sourceList.length < 10) sourceList = allRecipes.slice(0, 40);
        } else if (activePickerSource === 'quick') {
            sourceList = allRecipes.filter((r) => ((r.m || 0) & MASK_MEAL) && Array.isArray(r.special_tags) && r.special_tags.includes('Easy'));
        } else {
            sourceList = allRecipes;
        }

        let matches = sourceList;
        if (query) {
            const tokens = query.split(/\s+/).filter(Boolean);
            matches = sourceList.filter((r) => {
                const hay = `${r.title || ''} ${r.blog_name || ''} ${(r.ing || []).join(' ')} ${(r.special_tags || []).join(' ')}`.toLowerCase();
                return tokens.every((t) => hay.includes(t));
            });
        }

        const slice = matches.slice(0, 30);
        if (slice.length === 0) {
            box.innerHTML = activePickerSource === 'saved' && savedRecipes.length === 0
                ? `<p class="mp-picker-empty">No saved recipes yet. Heart any recipe on SearchVeg or Watch and it will appear here.</p>`
                : `<p class="mp-picker-empty">No matching recipes found. Try another keyword.</p>`;
            return;
        }

        const targetLinks = new Set((mealPlan[targetDay] || []).map((x) => x.link));
        box.innerHTML = slice.map((r, idx) => {
            const added = targetLinks.has(r.link);
            return `
                <div class="mp-pick-item">
                    <img class="mp-pick-thumb" src="${escapeHtml(r.image || '/logo.png')}" alt="${escapeHtml(r.title)}" loading="lazy" referrerpolicy="no-referrer" onerror="this.onerror=null;this.src='/logo.png';">
                    <div class="mp-pick-info">
                        <a class="mp-pick-title" href="${escapeHtml(r.link)}" target="_blank" rel="noopener noreferrer">${escapeHtml(r.title)}</a>
                        <span class="mp-pick-sub">${escapeHtml(r.blog_name || 'Vegan Recipe')}</span>
                    </div>
                    <button type="button" class="mp-pick-add-btn ${added ? 'is-added' : ''}" data-pick-idx="${idx}">
                        ${added ? `On ${targetDay}` : `+ ${targetDay}`}
                    </button>
                </div>
            `;
        }).join('');

        box.querySelectorAll('.mp-pick-add-btn').forEach((btn) => {
            btn.addEventListener('click', () => {
                const rec = slice[Number(btn.dataset.pickIdx)];
                if (rec) addRecipeToDay(targetDay, rec, false);
            });
        });
    }

    function renderAll() {
        renderBoard();
        renderGrocery();
        renderPickerResults();
    }

    function bindNavAndTheme() {
        const themeBtn = document.getElementById('themeToggleBtn');
        const navLogo = document.getElementById('navLogoImg');
        const syncThemeUi = () => {
            const dark = document.body.classList.contains('dark-mode');
            if (themeBtn) {
                themeBtn.textContent = dark ? '☀️' : '🌙';
                themeBtn.setAttribute('aria-label', dark ? 'Switch to light mode' : 'Switch to dark mode');
            }
            if (navLogo) {
                navLogo.src = dark ? '/default_darkmode.png?v=2.1' : '/default.png?v=2.1';
            }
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

    async function loadRecipes() {
        try {
            const initRes = await fetch('/data-initial.json');
            if (initRes.ok) {
                const initData = await initRes.json();
                if (Array.isArray(initData)) {
                    allRecipes = initData;
                    hydrateSharedPlanIfPending();
                    renderAll();
                }
            }
        } catch {}
        try {
            const fullRes = await fetch('/data.json');
            if (fullRes.ok) {
                const fullData = await fullRes.json();
                if (Array.isArray(fullData)) {
                    allRecipes = fullData;
                    isFullLoaded = true;
                    hydrateSharedPlanIfPending();
                    renderAll();
                }
            }
        } catch {}
    }

    function init() {
        bindNavAndTheme();
        loadMealPlan();
        loadSavedRecipes();

        const params = new URLSearchParams(window.location.search);
        if (params.has('plan')) {
            pendingSharedPlan = decodeMealPlanToken(params.get('plan'));
        }
        if (params.get('tab') === 'grocery') {
            setActiveMobileView('grocery');
        }

        document.getElementById('mpAutoFillBtn')?.addEventListener('click', autoFillWeek);
        document.getElementById('mpShareBtn')?.addEventListener('click', shareWeek);
        document.getElementById('mpClearBtn')?.addEventListener('click', clearMealPlan);
        document.getElementById('mpCopyGroceryBtn')?.addEventListener('click', copyGroceryList);
        document.getElementById('mpPrintGroceryBtn')?.addEventListener('click', () => window.print());
        document.getElementById('mpResetGroceryBtn')?.addEventListener('click', () => {
            saveGroceryChecked(new Set());
            saveCustomGroceries([]);
            renderGrocery();
            showToast('Grocery checks reset');
        });

        const addCustom = () => {
            const input = document.getElementById('mpCustomGroceryInput');
            if (!input) return;
            const val = input.value.trim();
            if (!val) return;
            const current = loadCustomGroceries();
            if (!current.some((x) => x.toLowerCase() === val.toLowerCase())) {
                current.push(val);
                saveCustomGroceries(current);
            }
            input.value = '';
            renderGrocery();
            showToast(`Added "${val}"`);
        };
        document.getElementById('mpAddCustomGroceryBtn')?.addEventListener('click', addCustom);
        document.getElementById('mpCustomGroceryInput')?.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') {
                e.preventDefault();
                addCustom();
            }
        });

        document.getElementById('mpTargetDay')?.addEventListener('change', (e) => {
            setTargetDay(e.target.value);
        });

        document.querySelectorAll('.mp-source-btn[data-source]').forEach((btn) => {
            btn.addEventListener('click', () => {
                activePickerSource = btn.dataset.source;
                document.querySelectorAll('.mp-source-btn[data-source]').forEach((b) => {
                    const active = b === btn;
                    b.classList.toggle('is-active', active);
                    b.setAttribute('aria-selected', active ? 'true' : 'false');
                });
                renderPickerResults();
            });
        });

        let searchTimer = null;
        document.getElementById('mpRecipeSearch')?.addEventListener('input', () => {
            clearTimeout(searchTimer);
            searchTimer = setTimeout(renderPickerResults, 120);
        });

        document.querySelectorAll('.mp-tab[data-mp-view]').forEach((tab) => {
            tab.addEventListener('click', () => setActiveMobileView(tab.dataset.mpView));
        });

        window.addEventListener('storage', (ev) => {
            if (ev.key === MEAL_PLAN_KEY) {
                loadMealPlan();
                renderAll();
            } else if (ev.key === SAVED_KEY) {
                loadSavedRecipes();
                renderPickerResults();
            } else if (ev.key === GROCERY_CHECKED_KEY || ev.key === GROCERY_CUSTOM_KEY) {
                renderGrocery();
            }
        });

        renderAll();
        loadRecipes();
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init, { once: true });
    } else {
        init();
    }
})();
