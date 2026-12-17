(function () {
    'use strict';

    const SAVED_KEY = 'saved_recipes';
    const MEAL_PLAN_KEY = 'sv_meal_plan';

    const ICON_RECIPES_OUTLINE =
        '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.95" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
        '<path d="M3 10.5L12 3l9 7.5"></path>' +
        '<path d="M5.5 9.5V20a1 1 0 0 0 1 1H10v-5.5a2 2 0 0 1 4 0V21h3.5a1 1 0 0 0 1-1V9.5"></path>' +
        '</svg>';
    const ICON_RECIPES_SOLID =
        '<svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor" aria-hidden="true">' +
        '<path d="M12 2.2L2.6 10a1 1 0 0 0 1.28 1.54L5 10.6V20a1.5 1.5 0 0 0 1.5 1.5H10v-5.75a2 2 0 0 1 4 0V21.5h3.5A1.5 1.5 0 0 0 19 20v-9.4l1.12.94A1 1 0 1 0 21.4 10L12 2.2z"></path>' +
        '</svg>';

    const ICON_WATCH_OUTLINE =
        '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.95" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
        '<rect x="3" y="3" width="18" height="18" rx="5"></rect>' +
        '<polygon points="10 8.5 16 12 10 15.5 10 8.5" fill="currentColor" stroke="none"></polygon>' +
        '</svg>';
    const ICON_WATCH_SOLID =
        '<svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor" aria-hidden="true">' +
        '<path d="M8 2.2h8A5.8 5.8 0 0 1 21.8 8v8A5.8 5.8 0 0 1 16 21.8H8A5.8 5.8 0 0 1 2.2 16V8A5.8 5.8 0 0 1 8 2.2zm2 6.2v7.2l6.2-3.6-6.2-3.6z"></path>' +
        '</svg>';

    const ICON_SAVED_OUTLINE =
        '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.95" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
        '<path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"></path>' +
        '</svg>';
    const ICON_SAVED_SOLID =
        '<svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor" aria-hidden="true">' +
        '<path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z"></path>' +
        '</svg>';

    const ICON_PLAN_OUTLINE =
        '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.95" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
        '<rect x="3" y="4.5" width="18" height="16.5" rx="3"></rect>' +
        '<line x1="16" y1="2.5" x2="16" y2="6.5"></line>' +
        '<line x1="8" y1="2.5" x2="8" y2="6.5"></line>' +
        '<line x1="3" y1="10" x2="21" y2="10"></line>' +
        '</svg>';
    const ICON_PLAN_SOLID =
        '<svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor" aria-hidden="true">' +
        '<path d="M7.5 2a1 1 0 0 1 1 1v1h7V3a1 1 0 1 1 2 0v1h.5A3.5 3.5 0 0 1 21.5 7.5v11A3.5 3.5 0 0 1 18 22H6a3.5 3.5 0 0 1-3.5-3.5v-11A3.5 3.5 0 0 1 6 4h.5V3a1 1 0 0 1 1-1zM4.5 10.5v8A1.5 1.5 0 0 0 6 20h12a1.5 1.5 0 0 0 1.5-1.5v-8h-15z"></path>' +
        '</svg>';

    const ICON_MORE =
        '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
        '<rect x="3" y="3" width="7.5" height="7.5" rx="2"></rect>' +
        '<rect x="13.5" y="3" width="7.5" height="7.5" rx="2"></rect>' +
        '<rect x="3" y="13.5" width="7.5" height="7.5" rx="2"></rect>' +
        '<rect x="13.5" y="13.5" width="7.5" height="7.5" rx="2"></rect>' +
        '</svg>';
    const ICON_MORE_SOLID =
        '<svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor" aria-hidden="true">' +
        '<rect x="3" y="3" width="8" height="8" rx="2.2"></rect>' +
        '<rect x="13" y="3" width="8" height="8" rx="2.2"></rect>' +
        '<rect x="3" y="13" width="8" height="8" rx="2.2"></rect>' +
        '<rect x="13" y="13" width="8" height="8" rx="2.2"></rect>' +
        '</svg>';

    const MORE_ITEMS = [
        {
            href: '/match/',
            label: 'Meal Match',
            sub: 'Swipe vegan recipes & match with someone',
            icon: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="13" height="16" rx="2.5"></rect><path d="M16 7h2.5A2.5 2.5 0 0 1 21 9.5v9a2.5 2.5 0 0 1-2.5 2.5H9.5"></path><path d="M9.5 14.2l-2.1-2a1.7 1.7 0 0 1 2.4-2.4l.2.2.2-.2a1.7 1.7 0 0 1 2.4 2.4l-2.1 2a.7.7 0 0 1-1 0z"></path></svg>',
        },
        {
            href: '/creators/',
            label: 'Creators Directory',
            sub: 'Browse 126 plant-based food bloggers',
            icon: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"></path><circle cx="9" cy="7" r="4"></circle><path d="M23 21v-2a4 4 0 0 0-3-3.87"></path><path d="M16 3.13a4 4 0 0 1 0 7.75"></path></svg>',
        },
        {
            href: '/digest/',
            label: 'Weekly Top 10 Digest',
            sub: 'Trending dishes & Creator of the Week',
            icon: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 2c.7 3.2-.6 5.2-2.2 6.8C8.3 10.3 7 12.1 7 14.5A5 5 0 0 0 17 14.5c0-3.3-2.3-5.7-3.6-7.6-.4-.6-.9-1.9-1.4-4.9z"></path></svg>',
        },
        {
            href: '/vegan/in-season/',
            label: 'In-Season Produce',
            sub: 'Peak plant-based picks this month',
            icon: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M11 20A7 7 0 0 1 9.8 6.1C15.5 5 17 4.48 19 2c1 2 2 4.18 2 8 0 5.5-4.78 10-10 10z"></path><path d="M2 21c0-3 1.85-5.36 5.08-6C9.5 14.52 12 13 13 12"></path></svg>',
        },
        {
            href: '/vegan/ingredients/',
            label: 'Ingredients Directory',
            sub: 'Explore recipes by key ingredient',
            icon: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="8" y1="6" x2="21" y2="6"></line><line x1="8" y1="12" x2="21" y2="12"></line><line x1="8" y1="18" x2="21" y2="18"></line><line x1="3" y1="6" x2="3.01" y2="6"></line><line x1="3" y1="12" x2="3.01" y2="12"></line><line x1="3" y1="18" x2="3.01" y2="18"></line></svg>',
        },
        {
            href: '/blog/',
            label: 'Blog',
            sub: 'Cooking guides & kitchen highlights',
            icon: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"></path><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"></path></svg>',
        },
        {
            href: '/about/',
            label: 'About SearchVeg',
            sub: 'How it works & submit a vegan blog',
            icon: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"></circle><line x1="12" y1="16" x2="12" y2="12"></line><line x1="12" y1="8" x2="12.01" y2="8"></line></svg>',
        },
        {
            href: '/privacy/',
            label: 'Privacy Policy',
            sub: 'How SearchVeg handles data & local storage',
            icon: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"></path></svg>',
        },
    ];

    const isAndroidAppShell = (() => {
        try {
            if (typeof document !== 'undefined' && typeof document.referrer === 'string' && document.referrer.indexOf('android-app://') === 0) {
                sessionStorage.setItem('sv_android_shell', '1');
                return true;
            }
            if (sessionStorage.getItem('sv_android_shell') === '1') return true;
        } catch {}
        return Boolean(
            typeof window !== 'undefined' &&
            window.Capacitor &&
            typeof window.Capacitor.isNativePlatform === 'function' &&
            window.Capacitor.isNativePlatform()
        );
    })();

    if (!isAndroidAppShell) {
        MORE_ITEMS.push({
            href: 'https://buymeacoffee.com/natethevegan',
            label: 'Buy Me a Coffee',
            sub: 'Support SearchVeg development',
            external: true,
            icon: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M17 8h1a4 4 0 1 1 0 8h-1"></path><path d="M3 8h14v9a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4Z"></path><line x1="6" y1="2" x2="6" y2="4"></line><line x1="10" y1="2" x2="10" y2="4"></line><line x1="14" y1="2" x2="14" y2="4"></line></svg>',
        });
    }

    function isStandaloneApp() {
        try {
            if (isAndroidAppShell) return true;
            if (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) return true;
            if (window.navigator && window.navigator.standalone === true) return true;
        } catch {}
        return false;
    }

    function isIPadDevice() {
        try {
            const ua = String((window.navigator && window.navigator.userAgent) || '');
            if (/ipad/i.test(ua)) return true;
            if (window.navigator && window.navigator.platform === 'MacIntel' && (window.navigator.maxTouchPoints || 0) > 1) {
                return true;
            }
        } catch {}
        return false;
    }

    function isIOSDevice() {
        try {
            const ua = String((window.navigator && window.navigator.userAgent) || '');
            if (/iphone|ipad|ipod/i.test(ua)) return true;
            if (isIPadDevice()) return true;
        } catch {}
        return false;
    }

    function isIOSInAppBrowser() {
        try {
            const ua = String((window.navigator && window.navigator.userAgent) || '');
            return /fban|fbav|instagram|line\/|tiktok|bytedance|musical_ly|twitter|micromessenger|snapchat|gsa\/|linkedinapp|pinterest|reddit/i.test(ua);
        } catch {}
        return false;
    }

    window.addEventListener('beforeinstallprompt', (ev) => {
        if (isAndroidAppShell) return;
        ev.preventDefault();
        window.__svDeferredInstallPrompt = ev;
        window.dispatchEvent(new CustomEvent('sv:install-state-changed'));
    });

    window.addEventListener('appinstalled', () => {
        window.__svDeferredInstallPrompt = null;
        window.dispatchEvent(new CustomEvent('sv:install-state-changed'));
    });

    try {
        const standaloneMq = window.matchMedia && window.matchMedia('(display-mode: standalone)');
        if (standaloneMq && typeof standaloneMq.addEventListener === 'function') {
            standaloneMq.addEventListener('change', () => {
                window.dispatchEvent(new CustomEvent('sv:install-state-changed'));
            });
        }
    } catch {}

    function getSavedCount() {
        try {
            const raw = localStorage.getItem(SAVED_KEY);
            if (!raw) return 0;
            const parsed = JSON.parse(raw);
            return Array.isArray(parsed) ? parsed.length : 0;
        } catch {
            return 0;
        }
    }

    function getMealPlanCount() {
        try {
            const raw = localStorage.getItem(MEAL_PLAN_KEY);
            if (!raw) return 0;
            const parsed = JSON.parse(raw);
            if (!parsed || typeof parsed !== 'object') return 0;
            return ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].reduce(
                (sum, d) => sum + (Array.isArray(parsed[d]) ? parsed[d].length : 0),
                0
            );
        } catch {
            return 0;
        }
    }

    function detectActiveTab() {
        const path = (window.location.pathname || '/').toLowerCase();
        if (path === '/watch' || path.startsWith('/watch/')) return 'watch';
        if (path === '/meal-plan' || path.startsWith('/meal-plan/')) return 'plan';
        if (
            path === '/match' ||
            path.startsWith('/match/') ||
            path.startsWith('/creators') ||
            path.startsWith('/blog') ||
            path.startsWith('/about') ||
            path.startsWith('/digest') ||
            path.startsWith('/privacy') ||
            /^\/\d{4}\/\d{2}\/\d{2}\//.test(path)
        ) {
            return 'more';
        }
        const isHome = path === '/' || path === '/index.html';
        if (isHome) {
            if (typeof window.__svIsSavedView === 'boolean') {
                return window.__svIsSavedView ? 'saved' : 'recipes';
            }
            try {
                const params = new URLSearchParams(window.location.search);
                if (params.get('view') === 'saved') return 'saved';
            } catch {}
        }
        return 'recipes';
    }

    function ensureBottomNavDom() {
        let nav = document.getElementById('svBottomNav');
        const isWatchPage = (window.location.pathname || '').toLowerCase().startsWith('/watch');
        if (!nav) {
            nav = document.createElement('nav');
            nav.id = 'svBottomNav';
            nav.className = isWatchPage ? 'sv-bottom-nav sv-bottom-nav--watch' : 'sv-bottom-nav';
            nav.setAttribute('aria-label', 'Mobile Navigation');
            nav.innerHTML =
                '<a href="/" class="sv-bottom-tab" data-sv-tab="recipes">' +
                '  <span class="sv-bottom-icon"></span>' +
                '  <span class="sv-bottom-label">Recipes</span>' +
                '</a>' +
                '<a href="/watch/" class="sv-bottom-tab" data-sv-tab="watch">' +
                '  <span class="sv-bottom-icon"></span>' +
                '  <span class="sv-bottom-label">Watch</span>' +
                '</a>' +
                '<a href="/?view=saved" class="sv-bottom-tab" data-sv-tab="saved">' +
                '  <span class="sv-bottom-icon-wrap">' +
                '    <span class="sv-bottom-icon"></span>' +
                '    <span class="sv-bottom-badge" id="svBottomSavedCount" hidden>0</span>' +
                '  </span>' +
                '  <span class="sv-bottom-label">Saved</span>' +
                '</a>' +
                '<a href="/meal-plan/" class="sv-bottom-tab" data-sv-tab="plan">' +
                '  <span class="sv-bottom-icon-wrap">' +
                '    <span class="sv-bottom-icon"></span>' +
                '    <span class="sv-bottom-badge" id="svBottomPlanCount" hidden>0</span>' +
                '  </span>' +
                '  <span class="sv-bottom-label">Plan</span>' +
                '</a>' +
                '<button type="button" class="sv-bottom-tab" data-sv-tab="more" id="svMoreTabBtn" aria-expanded="false" aria-controls="svMoreSheet">' +
                '  <span class="sv-bottom-icon"></span>' +
                '  <span class="sv-bottom-label">More</span>' +
                '</button>';
            document.body.appendChild(nav);
        }

        let overlay = document.getElementById('svMoreSheetOverlay');
        if (!overlay) {
            overlay = document.createElement('div');
            overlay.id = 'svMoreSheetOverlay';
            overlay.className = isWatchPage ? 'sv-more-overlay sv-more-overlay--watch' : 'sv-more-overlay';
            overlay.setAttribute('aria-hidden', 'true');

            const path = (window.location.pathname || '/').toLowerCase();
            const listHtml = MORE_ITEMS.map((item) => {
                const isCurrent = !item.external && (path === item.href || (item.href !== '/' && path.startsWith(item.href)));
                const externalAttrs = item.external ? ' target="_blank" rel="noopener noreferrer"' : '';
                return (
                    '<a href="' + item.href + '"' + externalAttrs + ' class="sv-more-row' + (isCurrent ? ' is-current' : '') + '">' +
                    '  <span class="sv-more-row-icon" aria-hidden="true">' + item.icon + '</span>' +
                    '  <span class="sv-more-row-text">' +
                    '    <span class="sv-more-row-title">' + item.label + '</span>' +
                    '    <span class="sv-more-row-sub">' + item.sub + '</span>' +
                    '  </span>' +
                    '  <svg class="sv-more-row-chevron" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="9 18 15 12 9 6"></polyline></svg>' +
                    '</a>'
                );
            }).join('');

            overlay.innerHTML =
                '<div id="svMoreSheet" class="sv-more-sheet" role="dialog" aria-modal="true" aria-labelledby="svMoreSheetTitle">' +
                '  <div class="sv-more-handle" aria-hidden="true"></div>' +
                '  <div class="sv-more-head">' +
                '    <h2 class="sv-more-title" id="svMoreSheetTitle">Explore SearchVeg</h2>' +
                '    <button type="button" class="sv-more-close" id="svMoreCloseBtn" aria-label="Close menu">' +
                '      <svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>' +
                '    </button>' +
                '  </div>' +
                '  <div class="sv-more-body">' +
                '    <nav class="sv-more-list" aria-label="Explore SearchVeg sections">' +
                listHtml +
                '    </nav>' +
                '    <div class="sv-more-divider"></div>' +
                '    <button type="button" class="sv-more-row sv-more-install-row" id="svMoreInstallBtn" hidden>' +
                '      <span class="sv-more-row-icon" aria-hidden="true">' +
                '        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v11"></path><polyline points="8 10 12 14 16 10"></polyline><path d="M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2"></path></svg>' +
                '      </span>' +
                '      <span class="sv-more-row-text">' +
                '        <span class="sv-more-row-title" id="svMoreInstallTitle">Install SearchVeg App</span>' +
                '        <span class="sv-more-row-sub" id="svMoreInstallSub">Add to your Home Screen for full-screen access</span>' +
                '      </span>' +
                '      <svg class="sv-more-row-chevron" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="9 18 15 12 9 6"></polyline></svg>' +
                '    </button>' +
                '    <button type="button" class="sv-more-row sv-more-theme-row" id="svMoreThemeBtn">' +
                '      <span class="sv-more-row-icon" id="svMoreThemeIcon" aria-hidden="true">🌙</span>' +
                '      <span class="sv-more-row-text">' +
                '        <span class="sv-more-row-title" id="svMoreThemeTitle">Dark Mode</span>' +
                '        <span class="sv-more-row-sub" id="svMoreThemeSub">Switch appearance across SearchVeg</span>' +
                '      </span>' +
                '      <span class="sv-more-theme-state" id="svMoreThemeState">Off</span>' +
                '    </button>' +
                '  </div>' +
                '</div>';

            document.body.appendChild(overlay);
        }

        return { nav, overlay };
    }

    function ensureNavInstallBtnDom() {
        let btn = document.getElementById('installBtn') || document.getElementById('svNavInstallBtn');
        if (btn) return btn;

        const navActions = document.querySelector('.main-nav .nav-actions');
        const watchRight = document.querySelector('.watch-nav .watch-nav-right');
        const target = navActions || watchRight;
        if (!target) return null;

        btn = document.createElement('button');
        btn.type = 'button';
        btn.id = 'svNavInstallBtn';
        btn.className = watchRight ? 'sv-nav-install-btn sv-nav-install-btn--watch' : 'sv-nav-install-btn';
        btn.hidden = true;
        btn.setAttribute('aria-label', 'Install SearchVeg App');
        btn.innerHTML =
            '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
            '  <path d="M12 3v11"></path><polyline points="8 10 12 14 16 10"></polyline><path d="M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2"></path>' +
            '</svg>' +
            '<span>Install<span class="sv-nav-install-suffix"> App</span></span>';
        btn.addEventListener('click', () => {
            triggerInstall(btn);
        });
        target.insertBefore(btn, target.firstChild);
        return btn;
    }

    let lastInstallModalOpener = null;

    function ensureInstallModalDom() {
        let modalOverlay = document.getElementById('svInstallOverlay');
        const isWatchPage = (window.location.pathname || '').toLowerCase().startsWith('/watch');
        if (!modalOverlay) {
            modalOverlay = document.createElement('div');
            modalOverlay.id = 'svInstallOverlay';
            modalOverlay.className = isWatchPage ? 'sv-install-overlay sv-install-overlay--watch' : 'sv-install-overlay';
            modalOverlay.setAttribute('aria-hidden', 'true');

            const inApp = isIOSInAppBrowser();
            const deviceLabel = isIPadDevice() ? 'iPad' : 'iPhone';
            const shareIconSvg =
                '<span class="sv-ios-share-pill" aria-hidden="true">' +
                '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">' +
                '<path d="M12 3v12"></path><polyline points="8 7 12 3 16 7"></polyline><path d="M5 11v8a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-8"></path>' +
                '</svg>' +
                '</span>';

            const inAppNote = inApp
                ? '<div class="sv-install-inapp-note">Opened inside another app? Tap the menu or compass icon to <strong>Open in Safari</strong> first, then follow the steps below.</div>'
                : '';

            modalOverlay.innerHTML =
                '<div id="svInstallDialog" class="sv-install-dialog" role="dialog" aria-modal="true" aria-labelledby="svInstallTitle">' +
                '  <div class="sv-install-head">' +
                '    <div class="sv-install-brand">' +
                '      <img src="/apple-touch-icon.png" alt="SearchVeg app icon" class="sv-install-app-icon" width="44" height="44">' +
                '      <div>' +
                '        <h2 class="sv-install-title" id="svInstallTitle">Install SearchVeg on ' + deviceLabel + '</h2>' +
                '        <p class="sv-install-sub">Full-screen Home Screen app with saved recipes offline</p>' +
                '      </div>' +
                '    </div>' +
                '    <button type="button" class="sv-install-close" id="svInstallCloseBtn" aria-label="Close install guide">' +
                '      <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>' +
                '    </button>' +
                '  </div>' +
                inAppNote +
                '  <ol class="sv-install-steps">' +
                '    <li><span class="sv-install-step-num">1</span><span>Tap the <strong>Share</strong> button ' + shareIconSvg + ' in your browser toolbar (bottom in Safari on iPhone; top right on iPad or Chrome).</span></li>' +
                '    <li><span class="sv-install-step-num">2</span><span>Scroll down and tap <strong>Add to Home Screen</strong>.</span></li>' +
                '    <li><span class="sv-install-step-num">3</span><span>Tap <strong>Add</strong> in the top-right corner to launch SearchVeg from your Home Screen.</span></li>' +
                '  </ol>' +
                '  <button type="button" class="sv-install-done-btn" id="svInstallDoneBtn">Got it</button>' +
                '</div>';

            document.body.appendChild(modalOverlay);

            const closeModal = () => {
                if (!modalOverlay.classList.contains('open')) return;
                modalOverlay.classList.remove('open');
                modalOverlay.setAttribute('aria-hidden', 'true');
                if (lastInstallModalOpener && typeof lastInstallModalOpener.focus === 'function' && document.contains(lastInstallModalOpener)) {
                    try {
                        lastInstallModalOpener.focus();
                    } catch {}
                }
                lastInstallModalOpener = null;
            };

            modalOverlay.addEventListener('click', (ev) => {
                if (ev.target === modalOverlay) closeModal();
            });
            const closeBtn = document.getElementById('svInstallCloseBtn');
            const doneBtn = document.getElementById('svInstallDoneBtn');
            if (closeBtn) closeBtn.addEventListener('click', closeModal);
            if (doneBtn) doneBtn.addEventListener('click', closeModal);

            document.addEventListener('keydown', (ev) => {
                if (ev.key === 'Escape' && modalOverlay.classList.contains('open')) {
                    closeModal();
                }
            });

            if (window.SearchVegNative && typeof window.SearchVegNative.registerBackHandler === 'function') {
                window.SearchVegNative.registerBackHandler(90, () => {
                    if (modalOverlay.classList.contains('open')) {
                        closeModal();
                        return true;
                    }
                    return false;
                });
            }
        }
        return modalOverlay;
    }

    function openIOSInstallGuide(openerEl) {
        lastInstallModalOpener = openerEl || document.activeElement || null;
        const modalOverlay = ensureInstallModalDom();
        modalOverlay.classList.add('open');
        modalOverlay.setAttribute('aria-hidden', 'false');
        const doneBtn = document.getElementById('svInstallDoneBtn');
        if (doneBtn && typeof doneBtn.focus === 'function') {
            setTimeout(() => {
                try {
                    doneBtn.focus();
                } catch {}
            }, 30);
        }
    }

    async function triggerInstall(openerEl) {
        if (isStandaloneApp()) return false;
        const promptEv = window.__svDeferredInstallPrompt;
        if (promptEv && typeof promptEv.prompt === 'function') {
            try {
                await promptEv.prompt();
                await promptEv.userChoice;
            } catch {} finally {
                window.__svDeferredInstallPrompt = null;
                window.dispatchEvent(new CustomEvent('sv:install-state-changed'));
            }
            return true;
        }
        if (isIOSDevice()) {
            openIOSInstallGuide(openerEl);
            return true;
        }
        return false;
    }

    function syncMoreInstallRow() {
        const canInstall = !isStandaloneApp() && (Boolean(window.__svDeferredInstallPrompt) || isIOSDevice());

        const row = document.getElementById('svMoreInstallBtn');
        const sub = document.getElementById('svMoreInstallSub');
        if (row) {
            row.hidden = !canInstall;
            if (sub) {
                sub.textContent = isIOSDevice()
                    ? 'Add to your ' + (isIPadDevice() ? 'iPad' : 'iPhone') + ' Home Screen'
                    : 'Install SearchVeg on your device';
            }
        }

        const navBtn = ensureNavInstallBtnDom();
        if (navBtn) {
            navBtn.hidden = !canInstall;
            const mainNav = navBtn.closest('.main-nav');
            if (mainNav) {
                mainNav.classList.toggle('sv-has-install', canInstall);
            }
        }
    }

    function syncThemeRow() {
        const isDark = document.body.classList.contains('dark-mode');
        const iconEl = document.getElementById('svMoreThemeIcon');
        const titleEl = document.getElementById('svMoreThemeTitle');
        const stateEl = document.getElementById('svMoreThemeState');
        if (iconEl) iconEl.textContent = isDark ? '☀️' : '🌙';
        if (titleEl) titleEl.textContent = isDark ? 'Light Mode' : 'Dark Mode';
        if (stateEl) stateEl.textContent = isDark ? 'Dark' : 'Light';
    }

    function toggleSiteTheme() {
        const existingBtn = document.getElementById('themeToggleBtn');
        if (existingBtn) {
            existingBtn.click();
            syncThemeRow();
            return;
        }
        document.body.classList.toggle('dark-mode');
        const isDark = document.body.classList.contains('dark-mode');
        try {
            if (isDark) localStorage.setItem('theme', 'dark');
            else localStorage.removeItem('theme');
        } catch {}
        const navLogo = document.getElementById('navLogoImg');
        if (navLogo) {
            navLogo.src = isDark ? '/default_darkmode.png?v=2.1' : '/default.png?v=2.1';
        }
        syncThemeRow();
    }

    function syncBottomNav() {
        const nav = document.getElementById('svBottomNav');
        if (!nav) return;

        const overlay = document.getElementById('svMoreSheetOverlay');
        const isMoreOpen = Boolean(overlay && overlay.classList.contains('open'));
        const activeTab = isMoreOpen ? 'more' : detectActiveTab();
        const savedCount = getSavedCount();
        const planCount = getMealPlanCount();

        const tabs = nav.querySelectorAll('.sv-bottom-tab[data-sv-tab]');
        tabs.forEach((tab) => {
            const key = tab.getAttribute('data-sv-tab');
            const isActive = key === activeTab;
            tab.classList.toggle('is-active', isActive);
            if (tab.tagName === 'A') {
                if (isActive) tab.setAttribute('aria-current', 'page');
                else tab.removeAttribute('aria-current');
            }
            const iconSlot = tab.querySelector('.sv-bottom-icon');
            if (iconSlot) {
                if (key === 'recipes') iconSlot.innerHTML = isActive ? ICON_RECIPES_SOLID : ICON_RECIPES_OUTLINE;
                else if (key === 'watch') iconSlot.innerHTML = isActive ? ICON_WATCH_SOLID : ICON_WATCH_OUTLINE;
                else if (key === 'saved') iconSlot.innerHTML = isActive ? ICON_SAVED_SOLID : ICON_SAVED_OUTLINE;
                else if (key === 'plan') iconSlot.innerHTML = isActive ? ICON_PLAN_SOLID : ICON_PLAN_OUTLINE;
                else if (key === 'more') iconSlot.innerHTML = isActive ? ICON_MORE_SOLID : ICON_MORE;
            }
        });

        const badge = document.getElementById('svBottomSavedCount');
        if (badge) {
            if (savedCount > 0) {
                badge.textContent = savedCount > 99 ? '99+' : String(savedCount);
                badge.hidden = false;
            } else {
                badge.textContent = '0';
                badge.hidden = true;
            }
        }

        const planBadge = document.getElementById('svBottomPlanCount');
        if (planBadge) {
            if (planCount > 0) {
                planBadge.textContent = planCount > 99 ? '99+' : String(planCount);
                planBadge.hidden = false;
            } else {
                planBadge.textContent = '0';
                planBadge.hidden = true;
            }
        }
    }

    function initMobileNav() {
        const { nav, overlay } = ensureBottomNavDom();
        const sheet = document.getElementById('svMoreSheet');
        const moreBtn = document.getElementById('svMoreTabBtn');
        const closeBtn = document.getElementById('svMoreCloseBtn');
        const themeRowBtn = document.getElementById('svMoreThemeBtn');
        const installRowBtn = document.getElementById('svMoreInstallBtn');

        function openMoreSheet() {
            syncThemeRow();
            syncMoreInstallRow();
            overlay.classList.add('open');
            overlay.setAttribute('aria-hidden', 'false');
            if (moreBtn) moreBtn.setAttribute('aria-expanded', 'true');
            syncBottomNav();
        }

        function closeMoreSheet() {
            if (!overlay.classList.contains('open')) return;
            overlay.classList.remove('open');
            overlay.setAttribute('aria-hidden', 'true');
            if (moreBtn) moreBtn.setAttribute('aria-expanded', 'false');
            syncBottomNav();
        }

        if (moreBtn) {
            moreBtn.addEventListener('click', () => {
                if (overlay.classList.contains('open')) closeMoreSheet();
                else openMoreSheet();
            });
        }

        if (closeBtn) {
            closeBtn.addEventListener('click', closeMoreSheet);
        }

        overlay.addEventListener('click', (ev) => {
            if (ev.target === overlay) closeMoreSheet();
        });

        if (sheet) {
            sheet.addEventListener('click', (ev) => ev.stopPropagation());
            let dragStartY = null;
            let dragDeltaY = 0;
            sheet.addEventListener(
                'touchstart',
                (ev) => {
                    if (!overlay.classList.contains('open') || ev.touches.length !== 1) return;
                    dragStartY = ev.touches[0].clientY;
                    dragDeltaY = 0;
                    sheet.classList.add('is-dragging');
                },
                { passive: true }
            );
            sheet.addEventListener(
                'touchmove',
                (ev) => {
                    if (dragStartY === null || ev.touches.length !== 1) return;
                    const dy = ev.touches[0].clientY - dragStartY;
                    if (dy > 0) {
                        dragDeltaY = dy;
                        sheet.style.transform = 'translateY(' + Math.min(dy, 320) + 'px)';
                    } else {
                        dragDeltaY = 0;
                        sheet.style.transform = '';
                    }
                },
                { passive: true }
            );
            const finishDrag = () => {
                if (dragStartY === null) return;
                sheet.classList.remove('is-dragging');
                sheet.style.transform = '';
                const shouldClose = dragDeltaY > 84;
                dragStartY = null;
                dragDeltaY = 0;
                if (shouldClose) closeMoreSheet();
            };
            sheet.addEventListener('touchend', finishDrag);
            sheet.addEventListener('touchcancel', finishDrag);
        }

        document.addEventListener('keydown', (ev) => {
            if (ev.key === 'Escape' && overlay.classList.contains('open')) {
                closeMoreSheet();
            }
        });

        if (window.SearchVegNative && typeof window.SearchVegNative.registerBackHandler === 'function') {
            window.SearchVegNative.registerBackHandler(85, () => {
                if (overlay.classList.contains('open')) {
                    closeMoreSheet();
                    return true;
                }
                return false;
            });
        }

        if (themeRowBtn) {
            themeRowBtn.addEventListener('click', toggleSiteTheme);
        }

        if (installRowBtn) {
            installRowBtn.addEventListener('click', () => {
                closeMoreSheet();
                triggerInstall(moreBtn);
            });
        }

        // In-page switching on homepage for instant feel without full page reloads
        nav.addEventListener('click', (ev) => {
            const tab = ev.target.closest('.sv-bottom-tab[data-sv-tab]');
            if (!tab) return;
            const key = tab.getAttribute('data-sv-tab');
            if (key === 'more') return;

            if (overlay.classList.contains('open')) {
                closeMoreSheet();
            }

            const path = (window.location.pathname || '/').toLowerCase();
            const isHome = path === '/' || path === '/index.html';
            if (isHome && window.svNavActions) {
                if (key === 'saved' && typeof window.svNavActions.openSaved === 'function') {
                    ev.preventDefault();
                    window.svNavActions.openSaved();
                    syncBottomNav();
                } else if (key === 'recipes' && typeof window.svNavActions.openRecipes === 'function') {
                    ev.preventDefault();
                    window.svNavActions.openRecipes();
                    syncBottomNav();
                }
            }
        });

        window.addEventListener('sv:saved-changed', syncBottomNav);
        window.addEventListener('sv:plan-changed', syncBottomNav);
        window.addEventListener('sv:install-state-changed', syncMoreInstallRow);
        window.addEventListener('storage', (ev) => {
            if (ev.key === SAVED_KEY || ev.key === MEAL_PLAN_KEY) syncBottomNav();
        });

        syncThemeRow();
        syncMoreInstallRow();
        syncBottomNav();
        wireShortThumbFallbacks();
        checkMatchRoomUpdates();
        document.addEventListener('visibilitychange', () => {
            if (document.visibilityState === 'visible') {
                checkMatchRoomUpdates();
            }
        });
    }

    let lastMatchCheckTs = 0;
    function dismissMatchReadyBanner(roomId, playerCount) {
        const banner = document.getElementById('svMatchReadyBanner');
        if (banner) banner.hidden = true;
        if (!roomId) return;
        try {
            const raw = localStorage.getItem('sv_match_rooms');
            const list = raw ? JSON.parse(raw) : [];
            if (Array.isArray(list)) {
                let changed = false;
                for (const item of list) {
                    if (item && item.id === roomId && Number(item.reviewedCount || 0) < playerCount) {
                        item.reviewedCount = playerCount;
                        changed = true;
                    }
                }
                if (changed) localStorage.setItem('sv_match_rooms', JSON.stringify(list));
            }
        } catch {}
    }

    async function checkMatchRoomUpdates() {
        try {
            const path = (window.location.pathname || '/').toLowerCase();
            if (path.startsWith('/match')) return;
            const now = Date.now();
            if (now - lastMatchCheckTs < 20000) return;

            const raw = localStorage.getItem('sv_match_rooms');
            if (!raw) return;
            const rooms = JSON.parse(raw);
            const cutoff = now - 14 * 24 * 60 * 60 * 1000;
            const active = Array.isArray(rooms)
                ? rooms.filter((r) => r && r.id && (!r.createdAt || r.createdAt >= cutoff)).slice(0, 8)
                : [];
            if (!active.length) return;

            const apiUrl = window.SearchVegNative && typeof window.SearchVegNative.buildApiUrl === 'function'
                ? window.SearchVegNative.buildApiUrl(`/api/match/rooms/status?ids=${encodeURIComponent(active.map((r) => r.id).join(','))}`)
                : `/api/match/rooms/status?ids=${encodeURIComponent(active.map((r) => r.id).join(','))}`;
            if (!apiUrl) return;

            lastMatchCheckTs = now;
            const resp = await fetch(apiUrl, { cache: 'no-store' });
            if (!resp.ok) return;
            const payload = await resp.json();
            const liveList = Array.isArray(payload && payload.rooms) ? payload.rooms : [];

            const readyRoom = liveList.find((live) => {
                const local = active.find((r) => r.id === live.id);
                return local && live.playerCount >= 2 && live.playerCount > Number(local.reviewedCount || 1);
            });
            if (!readyRoom) return;

            let banner = document.getElementById('svMatchReadyBanner');
            if (!banner) {
                banner = document.createElement('div');
                banner.id = 'svMatchReadyBanner';
                banner.className = 'sv-match-ready-banner';
                banner.setAttribute('role', 'status');
                banner.setAttribute('aria-live', 'polite');
                banner.innerHTML =
                    '<div class="sv-match-ready-copy">' +
                    '  <strong id="svMatchReadyTitle"></strong>' +
                    '  <span id="svMatchReadySub"></span>' +
                    '</div>' +
                    '<a id="svMatchReadyCta" class="sv-match-ready-cta" href="/match/">Review Results →</a>' +
                    '<button type="button" id="svMatchReadyClose" class="sv-match-ready-close" aria-label="Dismiss notification">×</button>';
                document.body.appendChild(banner);
            }

            const others = Array.isArray(readyRoom.names) && readyRoom.names.length > 1
                ? readyRoom.names.slice(1).join(' & ')
                : 'Your group';
            const titleEl = document.getElementById('svMatchReadyTitle');
            const subEl = document.getElementById('svMatchReadySub');
            const ctaEl = document.getElementById('svMatchReadyCta');
            const closeBtn = document.getElementById('svMatchReadyClose');

            if (titleEl) titleEl.textContent = `🎉 ${others} finished Meal Match!`;
            if (subEl) {
                subEl.textContent = readyRoom.sharedCount > 0
                    ? `${readyRoom.sharedCount} ${readyRoom.sharedCount === 1 ? 'match' : 'matches'} ready to view`
                    : 'Tap to see everyone’s picks';
            }
            if (ctaEl) {
                ctaEl.href = `/match/?r=${encodeURIComponent(readyRoom.id)}`;
                ctaEl.onclick = () => dismissMatchReadyBanner(readyRoom.id, readyRoom.playerCount);
            }
            if (closeBtn) {
                closeBtn.onclick = () => dismissMatchReadyBanner(readyRoom.id, readyRoom.playerCount);
            }
            banner.hidden = false;
        } catch {}
    }

    function wireShortThumbFallbacks() {
        const recoverImg = (img) => {
            if (!img || img.dataset.svThumbRecovered === '1') return;
            const src = img.getAttribute('src') || '';
            const m = src.match(/\/vi\/([^/]+)\/oar2\.jpg/i);
            if (!m) return;
            img.dataset.svThumbRecovered = '1';
            img.referrerPolicy = 'no-referrer';
            img.style.transform = '';
            img.src = `https://i.ytimg.com/vi/${m[1]}/hqdefault.jpg`;
        };
        document.addEventListener(
            'error',
            (ev) => {
                const t = ev.target;
                if (t && t.tagName === 'IMG' && (t.closest('.creator-short-thumb') || t.closest('.home-watch-thumb'))) {
                    recoverImg(t);
                }
            },
            true
        );
        document.querySelectorAll('.creator-short-thumb img, .home-watch-thumb img').forEach((img) => {
            if (img.getAttribute('loading') === 'lazy') img.removeAttribute('loading');
            if (img.complete && img.naturalWidth <= 1) {
                recoverImg(img);
            }
        });
    }

    window.svSyncBottomNav = syncBottomNav;
    window.svIsIOSDevice = isIOSDevice;
    window.svIsStandaloneApp = isStandaloneApp;
    window.svOpenIOSInstallGuide = openIOSInstallGuide;
    window.svTriggerInstall = triggerInstall;

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', initMobileNav, { once: true });
    } else {
        initMobileNav();
    }
})();
