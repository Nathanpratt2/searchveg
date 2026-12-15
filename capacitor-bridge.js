/**
 * SearchVeg Capacitor & Mobile Resilience Bridge
 * Zero-dependency runtime layer that works identically on Web, GitHub Pages, Express,
 * and inside a Capacitor Android WebView (with automatic @capacitor/app, @capacitor/browser,
 * and @capacitor/share plugin detection).
 */
(function () {
    'use strict';

    const userConfig = (typeof window !== 'undefined' && window.SEARCHVEG_CONFIG) || {};
    const PUBLIC_WEB_ORIGIN = String(userConfig.PUBLIC_WEB_ORIGIN || 'https://searchveg.com').replace(/\/+$/, '');
    const CONFIGURED_API_BASE = String(userConfig.API_BASE_URL || '').trim().replace(/\/+$/, '');
    const SUPABASE_URL = String(userConfig.SUPABASE_URL || 'https://nwxnbqtipgygryqinexu.supabase.co').replace(/\/+$/, '');
    const SUPABASE_ANON_KEY = String(
        userConfig.SUPABASE_ANON_KEY ||
        'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im53eG5icXRpcGd5Z3J5cWluZXh1Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzM5NDI4MzcsImV4cCI6MjA4OTUxODgzN30.X4-KaumMxKBQqziYT7SY4N3EP9ZoHM4VFqj6jVW7Da0'
    );

    function isNative() {
        try {
            if (window.Capacitor) {
                if (typeof window.Capacitor.isNativePlatform === 'function') {
                    return Boolean(window.Capacitor.isNativePlatform());
                }
                if (typeof window.Capacitor.getPlatform === 'function') {
                    const p = window.Capacitor.getPlatform();
                    return p === 'android' || p === 'ios';
                }
            }
            const proto = window.location && window.location.protocol;
            return proto === 'capacitor:' || proto === 'ionic:';
        } catch {
            return false;
        }
    }

    function getPlugin(name) {
        try {
            return (window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins[name]) || null;
        } catch {
            return null;
        }
    }

    function isLocalWebViewOrigin() {
        try {
            const host = (window.location && window.location.hostname) || '';
            const proto = (window.location && window.location.protocol) || '';
            return (
                isNative() ||
                proto === 'capacitor:' ||
                proto === 'ionic:' ||
                host === 'app.searchveg.com'
            );
        } catch {
            return false;
        }
    }

    function getPublicOrigin() {
        if (isLocalWebViewOrigin()) return PUBLIC_WEB_ORIGIN;
        try {
            const origin = window.location.origin;
            if (!origin || origin === 'null' || origin.startsWith('capacitor://') || origin.startsWith('file://')) {
                return PUBLIC_WEB_ORIGIN;
            }
            return origin;
        } catch {
            return PUBLIC_WEB_ORIGIN;
        }
    }

    function buildPublicUrl(pathOrQuery) {
        const origin = getPublicOrigin();
        const raw = String(pathOrQuery || '/');
        if (/^https?:\/\//i.test(raw)) return raw;
        if (raw.startsWith('?')) return `${origin}/${raw}`;
        if (raw.startsWith('/')) return `${origin}${raw}`;
        return `${origin}/${raw}`;
    }

    /**
     * Resolves an /api/* path:
     * - If SEARCHVEG_CONFIG.API_BASE_URL is configured, always uses `${API_BASE_URL}${path}`.
     * - Inside a static Capacitor WebView without a configured API backend, returns `null`
     *   so callers skip doomed localhost 404 calls and use their fast local JSON fallback immediately.
     * - On web/Express, returns the same-origin `/api/...` path unchanged.
     */
    function buildApiUrl(path) {
        const cleanPath = String(path || '').startsWith('/') ? String(path) : `/${String(path || '')}`;
        if (CONFIGURED_API_BASE) {
            return `${CONFIGURED_API_BASE}${cleanPath}`;
        }
        if (isNative()) {
            return null;
        }
        return cleanPath;
    }

    /**
     * Fetch wrapper with AbortController timeout so requests never hang indefinitely on mobile.
     */
    function fetchWithTimeout(url, options, timeoutMs) {
        const opts = options ? Object.assign({}, options) : {};
        const ms = Number.isFinite(timeoutMs) && timeoutMs > 0 ? timeoutMs : 12000;
        if (typeof AbortController === 'undefined' || opts.signal) {
            return fetch(url, opts);
        }
        const ctrl = new AbortController();
        opts.signal = ctrl.signal;
        const timer = setTimeout(() => {
            try {
                ctrl.abort();
            } catch {}
        }, ms);
        return fetch(url, opts).finally(() => clearTimeout(timer));
    }

    /**
     * Opens external URLs cleanly outside the Android WebView (via @capacitor/browser)
     * so users never get trapped on an external food blog without a way back.
     */
    async function openExternalUrl(rawUrl) {
        const url = String(rawUrl || '').trim();
        if (!url) return false;
        const Browser = getPlugin('Browser');
        if (isNative() && Browser && typeof Browser.open === 'function') {
            try {
                await Browser.open({ url, presentationStyle: 'popover', toolbarColor: '#0C0F0B' });
                return true;
            } catch {}
        }
        try {
            const a = document.createElement('a');
            a.href = url;
            a.target = '_blank';
            a.rel = 'noopener noreferrer';
            a.style.display = 'none';
            document.body.appendChild(a);
            a.click();
            a.remove();
            return true;
        } catch {
            try {
                window.open(url, '_blank', 'noopener,noreferrer');
                return true;
            } catch {
                return false;
            }
        }
    }

    /**
     * Unified Share helper: Capacitor Share plugin -> Web Share API -> Clipboard fallback.
     */
    async function shareContent(opts) {
        const title = (opts && opts.title) || 'SearchVeg';
        const text = (opts && opts.text) || '';
        const url = (opts && opts.url) || '';
        const clipboardText = (opts && opts.clipboardText) || url || text;
        const onCopied = opts && typeof opts.onCopied === 'function' ? opts.onCopied : null;

        const SharePlugin = getPlugin('Share');
        if (isNative() && SharePlugin && typeof SharePlugin.share === 'function') {
            try {
                await SharePlugin.share({
                    title,
                    text: text || undefined,
                    url: url || undefined,
                    dialogTitle: title,
                });
                return 'native';
            } catch (err) {
                if (err && /cancel/i.test(String(err.message || err))) return 'cancelled';
            }
        }

        if (navigator.share) {
            try {
                const payload = { title };
                if (text) payload.text = text;
                if (url) payload.url = url;
                await navigator.share(payload);
                return 'web-share';
            } catch (err) {
                if (err && err.name === 'AbortError') return 'cancelled';
            }
        }

        if (clipboardText && navigator.clipboard && navigator.clipboard.writeText) {
            try {
                await navigator.clipboard.writeText(clipboardText);
                if (onCopied) onCopied();
                return 'clipboard';
            } catch {}
        }
        return 'failed';
    }

    // ---- Android Hardware / Gesture Back Button Registry ----
    const backHandlers = [];
    let lastRootBackTs = 0;

    function registerBackHandler(priority, handler) {
        if (typeof handler !== 'function') return () => {};
        const entry = { priority: Number(priority) || 0, handler };
        backHandlers.push(entry);
        backHandlers.sort((a, b) => b.priority - a.priority);
        return () => {
            const idx = backHandlers.indexOf(entry);
            if (idx >= 0) backHandlers.splice(idx, 1);
        };
    }

    function showNativeToast(message) {
        if (typeof window.showToast === 'function') {
            window.showToast(message);
            return;
        }
        let el = document.getElementById('svBridgeToast');
        if (!el) {
            el = document.createElement('div');
            el.id = 'svBridgeToast';
            el.setAttribute('role', 'status');
            el.setAttribute('aria-live', 'polite');
            el.style.cssText =
                'position:fixed;left:50%;bottom:calc(74px + env(safe-area-inset-bottom,0px));' +
                'transform:translateX(-50%);padding:10px 18px;border-radius:999px;' +
                'background:rgba(16,22,14,0.95);color:#fff;border:1px solid rgba(140,200,75,0.45);' +
                'font-size:0.86rem;font-weight:600;z-index:9999;box-shadow:0 10px 28px rgba(0,0,0,0.45);' +
                'pointer-events:none;transition:opacity 0.2s ease;opacity:0;';
            document.body.appendChild(el);
        }
        el.textContent = message;
        el.style.opacity = '1';
        clearTimeout(el._timer);
        el._timer = setTimeout(() => {
            el.style.opacity = '0';
        }, 2100);
    }

    function handleHardwareBack(event, appPlugin) {
        // 1. Run registered modal/drawer/filter handlers in priority order
        for (let i = 0; i < backHandlers.length; i++) {
            try {
                if (backHandlers[i].handler() === true) {
                    return true;
                }
            } catch {}
        }

        // 2. If on a subpage (e.g. /watch/, /creators/, /about/), navigate back or to Home
        const path = (window.location.pathname || '/').toLowerCase();
        const isRoot = path === '/' || path === '/index.html';
        const canGoBack = Boolean(event && event.canGoBack) || window.history.length > 1;

        if (!isRoot) {
            if (canGoBack) {
                window.history.back();
            } else {
                window.location.href = '/';
            }
            return true;
        }

        // 3. On root screen: double-tap back within 2s to exit cleanly
        const now = Date.now();
        if (now - lastRootBackTs < 2000) {
            if (appPlugin && typeof appPlugin.exitApp === 'function') {
                appPlugin.exitApp();
            }
            return true;
        }
        lastRootBackTs = now;
        showNativeToast('Press back again to exit SearchVeg');
        return true;
    }

    let wiredCapacitorApp = false;
    function wireCapacitorApp(AppPlugin) {
        const plugin = AppPlugin || getPlugin('App');
        if (!plugin || wiredCapacitorApp || typeof plugin.addListener !== 'function') return false;
        wiredCapacitorApp = true;
        try {
            plugin.addListener('backButton', (ev) => {
                handleHardwareBack(ev, plugin);
            });
            plugin.addListener('appStateChange', (state) => {
                const isActive = Boolean(state && state.isActive);
                window.dispatchEvent(
                    new CustomEvent(isActive ? 'sv:app-foreground' : 'sv:app-background', {
                        detail: { isActive },
                    })
                );
            });
        } catch {}
        return true;
    }

    // ---- Global Offline / Reconnected Banner ----
    let offlineBannerEl = null;
    let offlineHideTimer = null;

    function ensureOfflineBanner() {
        if (offlineBannerEl) return offlineBannerEl;
        if (!document.body) return null;
        const el = document.createElement('div');
        el.id = 'svOfflineBanner';
        el.className = 'sv-offline-banner';
        el.setAttribute('role', 'status');
        el.setAttribute('aria-live', 'polite');
        el.hidden = true;
        document.body.appendChild(el);
        offlineBannerEl = el;
        return el;
    }

    function updateOnlineStatus(justReconnected) {
        const el = ensureOfflineBanner();
        if (!el) return;
        clearTimeout(offlineHideTimer);
        if (navigator.onLine === false) {
            el.classList.remove('is-online');
            el.classList.add('is-offline');
            el.textContent = "You're offline — showing saved & cached recipes";
            el.hidden = false;
        } else if (justReconnected) {
            el.classList.remove('is-offline');
            el.classList.add('is-online');
            el.textContent = 'Back online';
            el.hidden = false;
            offlineHideTimer = setTimeout(() => {
                el.hidden = true;
            }, 2200);
        } else {
            el.hidden = true;
        }
    }

    // ---- Render Reusable Retryable Error Fallback ----
    function showFatalFallback(container, message, onRetry) {
        if (!container) return;
        const wrap = document.createElement('div');
        wrap.className = 'sv-error-fallback';
        wrap.setAttribute('role', 'alert');
        const heading = document.createElement('p');
        heading.className = 'sv-error-fallback-title';
        heading.textContent = message || 'Something went wrong loading recipes.';
        const sub = document.createElement('p');
        sub.className = 'sv-error-fallback-sub';
        sub.textContent =
            navigator.onLine === false
                ? 'Check your internet connection and tap Retry when you are back online.'
                : 'Tap Retry to reload or check your Saved recipes.';
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'sv-error-fallback-btn';
        btn.textContent = 'Retry';
        btn.addEventListener('click', () => {
            if (typeof onRetry === 'function') onRetry();
            else window.location.reload();
        });
        wrap.appendChild(heading);
        wrap.appendChild(sub);
        wrap.appendChild(btn);
        container.innerHTML = '';
        container.appendChild(wrap);
    }

    // ---- External Link Interception (Native Only) & Soft-Keyboard Scroll Assist ----
    function initDomBindings() {
        if (isNative()) {
            document.documentElement.classList.add('is-capacitor-native');
        }
        wireCapacitorApp();
        updateOnlineStatus(false);

        window.addEventListener('offline', () => updateOnlineStatus(false));
        window.addEventListener('online', () => updateOnlineStatus(true));

        // Intercept external links inside Capacitor WebView so users open them in Chrome Custom Tabs
        document.addEventListener('click', (ev) => {
            if (!isNative()) return;
            const anchor = ev.target && ev.target.closest ? ev.target.closest('a[href]') : null;
            if (!anchor) return;
            const rawHref = anchor.getAttribute('href') || '';
            if (!rawHref || rawHref.startsWith('#') || rawHref.startsWith('/') || rawHref.startsWith('?')) return;
            if (!/^https?:\/\//i.test(rawHref)) return;
            try {
                const parsed = new URL(rawHref, window.location.href);
                if (parsed.origin !== window.location.origin) {
                    ev.preventDefault();
                    openExternalUrl(parsed.href);
                }
            } catch {}
        });

        // Smoothly scroll focused text inputs into view when the Android soft keyboard opens (native WebView only)
        document.addEventListener('focusin', (ev) => {
            if (!isNative()) return;
            const target = ev.target;
            if (!target || !target.matches || !target.matches('input, textarea, select')) return;
            const type = (target.getAttribute('type') || 'text').toLowerCase();
            if (['checkbox', 'radio', 'button', 'submit', 'reset', 'range', 'file'].includes(type)) return;
            setTimeout(() => {
                try {
                    if (document.activeElement === target && typeof target.scrollIntoView === 'function') {
                        target.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'nearest' });
                    }
                } catch {}
            }, 260);
        });
    }

    // Guard against unhandled promise rejections & uncaught runtime errors crashing WebView UI
    window.addEventListener('unhandledrejection', (ev) => {
        if (ev && ev.reason && ev.reason.name === 'AbortError') {
            ev.preventDefault();
        }
    });

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', initDomBindings, { once: true });
    } else {
        initDomBindings();
    }

    window.SearchVegNative = {
        PUBLIC_WEB_ORIGIN,
        API_BASE_URL: CONFIGURED_API_BASE,
        SUPABASE_URL,
        SUPABASE_ANON_KEY,
        isNative,
        getPublicOrigin,
        buildPublicUrl,
        buildApiUrl,
        fetchWithTimeout,
        openExternalUrl,
        shareContent,
        registerBackHandler,
        handleHardwareBack,
        wireCapacitorApp,
        showFatalFallback,
        showNativeToast,
    };
})();
