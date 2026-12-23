/* ============================================================
   YASH ADAKE PORTFOLIO · app.js
   Consolidated, framework-free. Replaces core/effects/motion/
   delights/palette/hero3d/elite-improvements + Bootstrap + AOS.
   ============================================================ */
(function () {
    'use strict';

    const $ = (s, r = document) => r.querySelector(s);
    const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
    const prefersReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const SCRIPT_URL = 'https://yashadake-form.yashadake91.workers.dev/';
    // Site root as an absolute URL, taken from this script's own address, so
    // links built here work from /work/ and /notes/ as well as from the home page.
    const ROOT = new URL('..', (document.currentScript && document.currentScript.src) || location.href).href;
    const IS_HOME = !!document.getElementById('home');
    const store = {
        get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
        set(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* private mode */ } }
    };

    /* ---------- Intro mark -------------------------------------- */
    // The intro dismisses itself with a CSS animation (css/site.css), so it can
    // never trap the page if this script is slow, blocked or fails. Here we only
    // take it out of the way of assistive tech once it has faded.
    (function intro() {
        const el = $('#loading');
        if (!el) return;
        el.addEventListener('animationend', (e) => { if (e.target === el) el.hidden = true; });
    })();

    /* ---------- Year ------------------------------------------- */
    const yearEl = $('#currentYear');
    if (yearEl) yearEl.textContent = new Date().getFullYear();

    /* ---------- Theme ------------------------------------------ */
    (function theme() {
        const btn = $('#themeToggle');
        const use = $('#themeIcon use');
        if (!btn || !use) return;
        const setIcon = (light) => {
            use.setAttribute('href', light ? '#i-moon' : '#i-sun');
            btn.setAttribute('aria-label', light ? 'Switch to dark theme' : 'Switch to light theme');
            btn.setAttribute('aria-pressed', String(light));
        };
        // The saved theme is applied by an inline script at the top of <body>
        // (before first paint); this only keeps the control in step with it.
        const light = store.get('theme') === 'light';
        document.body.classList.toggle('light-mode', light);
        setIcon(light);
        btn.addEventListener('click', () => {
            const isLight = document.body.classList.toggle('light-mode');
            setIcon(isLight);
            store.set('theme', isLight ? 'light' : 'dark');
            const meta = $('meta[name="theme-color"]');
            if (meta) meta.setAttribute('content', isLight ? '#F6F7F9' : '#0B0E14');
            document.dispatchEvent(new CustomEvent('theme:change'));
        });
    })();

    /* ---------- Mobile nav panel ------------------------------- */
    (function navPanel() {
        const toggle = $('#navToggle');
        const panel = $('#navPanel');
        if (!toggle || !panel) return;
        const useEl = $('use', toggle);
        const setOpen = (open) => {
            panel.classList.toggle('open', open);
            toggle.setAttribute('aria-expanded', String(open));
            toggle.setAttribute('aria-label', open ? 'Close menu' : 'Open menu');
            if (useEl) useEl.setAttribute('href', open ? '#i-close' : '#i-menu');
        };
        toggle.addEventListener('click', () => setOpen(!panel.classList.contains('open')));
        panel.addEventListener('click', (e) => { if (e.target.closest('a')) setOpen(false); });
        document.addEventListener('keydown', (e) => { if (e.key === 'Escape') setOpen(false); });
        window.matchMedia('(min-width: 1024px)').addEventListener('change', (m) => { if (m.matches) setOpen(false); });
    })();

    /* ---------- Scroll: progress, nav state, to-top, hint ------ */
    (function scrollChrome() {
        const nav = $('#siteNav');
        const progress = $('#scrollProgress');
        const toTop = $('#scrollToTop');
        const hint = $('.scroll-hint');
        const heroField = $('.hero-field');
        // On a phone the page-view chip sits beside the portrait while the page is
        // at the top (so it covers nothing), then moves to the corner (css/site.css).
        const chip = IS_HOME ? $('#visitorCounter') : null;
        if (chip) chip.classList.toggle('at-top', window.scrollY < 120);
        let docH = 0, ticking = false;
        const measure = () => { docH = document.documentElement.scrollHeight - window.innerHeight; };
        measure();
        window.addEventListener('resize', measure, { passive: true });
        // The page grows as images load and sections are laid out: keep the length current.
        if ('ResizeObserver' in window) new ResizeObserver(measure).observe(document.body);

        function frame() {
            const y = window.scrollY;
            if (nav) nav.classList.toggle('scrolled', y > 12);
            if (toTop) toTop.classList.toggle('visible', y > 600);
            if (chip) chip.classList.toggle('at-top', y < 120);
            if (progress) progress.style.width = (docH > 0 ? (y / docH) * 100 : 0) + '%';
            if (hint) hint.style.opacity = y > 80 ? '0' : '';
            if (heroField && !prefersReduced && y < innerHeight) {
                heroField.style.transform = `translate3d(0, ${(y * 0.08).toFixed(1)}px, 0)`;
            }
            ticking = false;
        }
        window.addEventListener('scroll', () => {
            if (!ticking) { requestAnimationFrame(frame); ticking = true; }
        }, { passive: true });

        toTop && toTop.addEventListener('click', () =>
            window.scrollTo({ top: 0, behavior: prefersReduced ? 'auto' : 'smooth' }));
    })();

    /* ---------- Smooth scrolling, armed after load ------------- */
    // Native smooth scroll + scroll-padding-top handle in-page links (CSS). It is
    // switched on only after the page has loaded, so arriving on /#writing from
    // another page lands at once instead of animating down the whole page.
    // The same moment also ends the first-paint shortcut: sections below the
    // fold skip layout until then (content-visibility, css/site.css). Laying
    // them out while the browser is idle makes every later jump exact.
    (function settle() {
        const root = document.documentElement;
        const idle = window.requestIdleCallback || ((fn) => setTimeout(fn, 200));
        const arm = () => idle(() => {
            // Hold the visitor's place: note where something on screen sits, lay
            // the page out, then put that same thing back where it was.
            const y0 = window.scrollY;
            let anchor = null, before = 0;
            if (y0 > 0) {
                // Something in the page itself, not the nav bar or the intro mark above it.
                anchor = document.elementsFromPoint(window.innerWidth / 2, Math.min(window.innerHeight - 1, 120))
                    .find(el => el.closest('main, footer')) || null;
                if (anchor) before = anchor.getBoundingClientRect().top;
            }
            root.classList.add('laid-out');
            if (anchor && Math.abs(window.scrollY - y0) < 2) {
                const drift = anchor.getBoundingClientRect().top - before;
                if (Math.abs(drift) > 1) window.scrollBy(0, drift); // smooth scrolling is not switched on yet
            }
            setTimeout(() => root.classList.add('smooth-scroll'), 150);
        }, { timeout: 1500 });
        if (document.readyState === 'complete') arm();
        else window.addEventListener('load', arm, { once: true });
    })();

    /* ---------- Active nav link (IntersectionObserver) -------- */
    (function activeNav() {
        const links = $$('.nav-link');
        if (!links.length) return;
        const byId = new Map(links.map(l => [l.getAttribute('href').slice(1), l]));
        const io = new IntersectionObserver((entries) => {
            entries.forEach(e => {
                if (e.isIntersecting) {
                    links.forEach(l => l.classList.remove('active'));
                    byId.get(e.target.id)?.classList.add('active');
                }
            });
        }, { rootMargin: '-40% 0px -55% 0px', threshold: 0 });
        $$('main section[id]').forEach(s => io.observe(s));
    })();

    /* ---------- Scroll reveal (replaces AOS) ------------------ */
    (function reveal() {
        const items = $$('[data-reveal]');
        if (!items.length) return;
        if (prefersReduced || !('IntersectionObserver' in window)) return;
        // Content is visible by default. Only once this script is running do we
        // hide what is still below the fold (html.reveal-on, see css/site.css),
        // so a blocked or failed script can never leave the page blank.
        const vh = window.innerHeight;
        items.forEach(i => { if (i.getBoundingClientRect().top < vh) i.classList.add('is-visible'); });
        document.documentElement.classList.add('reveal-on');
        const io = new IntersectionObserver((entries) => {
            entries.forEach(e => {
                if (!e.isIntersecting) return;
                const el = e.target;
                // Stagger by index among reveal-siblings (capped) so grids cascade in.
                const sibs = el.parentElement
                    ? Array.from(el.parentElement.children).filter(c => c.hasAttribute('data-reveal'))
                    : [el];
                const i = sibs.indexOf(el);
                el.style.setProperty('--reveal-d', (Math.min(i < 0 ? 0 : i, 5) * 70) + 'ms');
                el.style.willChange = 'opacity, transform';
                el.addEventListener('transitionend', () => { el.style.willChange = ''; }, { once: true });
                el.classList.add('is-visible');
                io.unobserve(el);
            });
        }, { rootMargin: '0px 0px -10% 0px', threshold: 0.05 });
        items.forEach(i => io.observe(i));
    })();

    /* ---------- Copy buttons ---------------------------------- */
    $$('.copy-btn[data-copy]').forEach(btn => {
        btn.addEventListener('click', () => {
            const text = btn.dataset.copy;
            const done = () => {
                const orig = btn.textContent;
                btn.textContent = 'Copied';
                setTimeout(() => { btn.textContent = orig; }, 1800);
            };
            navigator.clipboard?.writeText(text).then(done).catch(done);
        });
    });

    /* ---------- Contact form ---------------------------------- */
    (function contactForm() {
        const form = document.forms['submit-to-google-sheet'];
        const msg = $('#msg');
        if (!form) return;
        const rules = {
            name: { ok: v => v.trim().length >= 2, msg: 'Name must be at least 2 characters.' },
            email: { ok: v => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v), msg: 'Enter a valid email (name@example.com).' },
            subject: { ok: v => v.trim().length >= 3, msg: 'Subject must be at least 3 characters.' },
            message: { ok: v => v.trim().length >= 10, msg: 'Message must be at least 10 characters.' }
        };
        const fieldErr = (id) => $('#' + id + 'Error');
        const group = (id) => $('#' + id)?.closest('.form-group');
        function check(id) {
            const f = $('#' + id); if (!f) return true;
            const valid = rules[id].ok(f.value);
            group(id)?.classList.toggle('invalid', !valid);
            if (valid) f.removeAttribute('aria-invalid'); else f.setAttribute('aria-invalid', 'true');
            const e = fieldErr(id); if (e) e.textContent = valid ? '' : rules[id].msg;
            return valid;
        }
        Object.keys(rules).forEach(id => {
            const f = $('#' + id); if (!f) return;
            f.addEventListener('blur', () => check(id));
            f.addEventListener('input', () => { if (group(id)?.classList.contains('invalid')) check(id); });
        });
        form.addEventListener('submit', (e) => {
            e.preventDefault();
            const allValid = Object.keys(rules).map(check).every(Boolean);
            if (!allValid) {
                msg.textContent = 'Please fix the errors above.';
                msg.className = 'message error';
                $('#' + Object.keys(rules).find(id => !rules[id].ok($('#' + id).value)))?.focus();
                return;
            }
            const btn = $('#submitBtn');
            const txt = $('.btn-text', btn);
            const reset = () => { txt.textContent = 'Send message'; btn.disabled = false; };
            txt.textContent = 'Sending…'; btn.disabled = true;
            msg.textContent = ''; msg.className = 'message';
            fetch(SCRIPT_URL, { method: 'POST', body: new FormData(form) })
                .then(r => r.json().catch(() => ({ success: r.ok })))
                .then(data => {
                    if (!data || data.success === false) throw new Error('fail');
                    msg.textContent = 'Thanks for reaching out! I\'ll reply within 1-2 business days.';
                    msg.className = 'message success';
                    txt.textContent = 'Message sent';
                    form.reset();
                    Object.keys(rules).forEach(id => { group(id)?.classList.remove('invalid'); $('#' + id)?.removeAttribute('aria-invalid'); });
                    setTimeout(() => { msg.textContent = ''; msg.className = 'message'; reset(); }, 5000);
                })
                .catch(() => {
                    msg.textContent = 'Something went wrong. Please try again or email me directly.';
                    msg.className = 'message error';
                    reset();
                });
        });
    })();

    /* ---------- Page-view counter (every page) ----------------- */
    // Counts real page views across the whole site: each load of any page adds
    // one on the server. The last known number shows at once from this browser's
    // cache, then rolls up to the fresh total when the server answers. If the
    // service cannot be reached and nothing is cached, the chip hides itself.
    (function views() {
        let box = $('#visitorCounter');
        if (!box) { // case studies and notes carry no chip in their markup
            box = document.createElement('div');
            box.className = 'visitor-counter';
            box.id = 'visitorCounter';
            box.hidden = true;
            box.setAttribute('aria-label', 'Page views across this site');
            box.innerHTML = '<span class="visitor-dot"></span><span id="visitorCount">···</span><span class="visitor-label">views</span>';
            document.body.appendChild(box);
        }
        const el = $('#visitorCount', box);
        if (!el) return;
        const show = (n) => { el.textContent = Math.round(n).toLocaleString('en-US'); };
        const cached = parseInt(store.get('vc_last'), 10) || 0;
        // The chip stays hidden until there is a real number to put in it.
        if (cached) { show(cached); box.hidden = false; }
        const roll = (from, to) => {
            if (prefersReduced || from === to) { show(to); return; }
            const dur = from ? 700 : 1300, t0 = performance.now();
            const tick = (now) => {
                const p = Math.min(1, (now - t0) / dur);
                show(from + (to - from) * (1 - Math.pow(1 - p, 3)));
                if (p < 1) requestAnimationFrame(tick);
            };
            requestAnimationFrame(tick);
        };
        const ctrl = new AbortController();
        const t = setTimeout(() => ctrl.abort(), 8000);
        fetch(`${SCRIPT_URL}?action=count`, { signal: ctrl.signal, cache: 'no-store' })
            .then(r => r.ok ? r.json() : Promise.reject())
            .then(d => {
                if (d && d.success && typeof d.count === 'number') {
                    box.hidden = false;
                    roll(cached && cached <= d.count ? cached : 0, d.count);
                    box.classList.add('is-fresh');
                    store.set('vc_last', String(d.count));
                }
            })
            .catch(() => { /* no number, no chip; a cached number stays on show */ })
            .finally(() => clearTimeout(t));
    })();
    /* ---------- Certificate carousel + lightbox -------------- */
    (function certi() {
        const carousel = $('#certiCarousel');
        const lb = $('#certiLightbox');
        if (!carousel || !lb) return;
        const img = $('#certiLightboxImg'), title = $('#certiLightboxTitle'), issuer = $('#certiLightboxIssuer');
        const closeBtn = $('.certi-lightbox-close', lb), backdrop = $('.certi-lightbox-backdrop', lb);
        let lastFocus = null;
        const step = 240;
        $('.certi-arrow-left')?.addEventListener('click', () => carousel.scrollBy({ left: -step, behavior: 'smooth' }));
        $('.certi-arrow-right')?.addEventListener('click', () => carousel.scrollBy({ left: step, behavior: 'smooth' }));
        function open(card) {
            lastFocus = card;
            img.src = card.dataset.img; img.alt = card.dataset.title;
            title.textContent = card.dataset.title; issuer.textContent = card.dataset.issuer;
            lb.classList.add('open'); document.body.style.overflow = 'hidden'; closeBtn?.focus();
        }
        function close() {
            lb.classList.remove('open'); document.body.style.overflow = '';
            if (lastFocus) { lastFocus.focus(); lastFocus = null; }
        }
        $$('.certi-card', carousel).forEach(card => {
            card.addEventListener('click', () => open(card));
            card.addEventListener('keydown', e => {
                if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(card); }
            });
        });
        closeBtn?.addEventListener('click', close);
        backdrop?.addEventListener('click', close);
        document.addEventListener('keydown', e => {
            if (!lb.classList.contains('open')) return;
            if (e.key === 'Escape') close();
            else if (e.key === 'Tab') { e.preventDefault(); closeBtn?.focus(); }
        });
    })();

    /* ---------- Command palette (⌘K console) ----------------- */
    const palette = (function cmdk() {
        const page = (path) => ROOT + path;
        // On the home page a section is a scroll; anywhere else it is a link home.
        const section = (id) => {
            close();
            if (IS_HOME) $('#' + id)?.scrollIntoView({ behavior: prefersReduced ? 'auto' : 'smooth' });
            else location.href = ROOT + '#' + id;
        };
        const go = (url, blank = true) => { close(); blank ? window.open(url, '_blank', 'noopener') : (location.href = url); };
        const copy = (t) => { navigator.clipboard?.writeText(t); close(); };
        const commands = [
            { g: 'Navigate', t: 'Home', run: () => section('home') },
            { g: 'Navigate', t: 'Products', run: () => section('products') },
            { g: 'Navigate', t: 'Selected work', s: 'ArthaVedh · client sites', run: () => section('work') },
            { g: 'Navigate', t: 'About', run: () => section('about') },
            { g: 'Navigate', t: 'Writing and videos', s: 'TechTalks with Yash', run: () => section('writing') },
            { g: 'Navigate', t: 'Contact', run: () => section('contact') },
            { g: 'Products', t: 'Open OptiResume', s: 'live · optiresume.in', run: () => go('https://optiresume.in') },
            { g: 'Products', t: 'Open MyJSON', s: 'live', run: () => go('https://myjson.yashadake.com') },
            { g: 'Products', t: 'Open AirDraw', s: 'live', run: () => go('https://airdraw.yashadake.com') },
            { g: 'Case studies', t: 'OptiResume case study', s: 'placement platform', run: () => go(page('work/optiresume.html'), false) },
            { g: 'Case studies', t: 'MyJSON case study', s: 'browser-only devtools', run: () => go(page('work/myjson.html'), false) },
            { g: 'Case studies', t: 'AirDraw case study', s: 'in-browser computer vision', run: () => go(page('work/airdraw.html'), false) },
            { g: 'TechTalks with Yash', t: 'Docker in 6 parts', s: 'short videos', run: () => section('videos') },
            { g: 'TechTalks with Yash', t: 'Newsletter on LinkedIn', s: '1,300+ subscribers', run: () => go('https://www.linkedin.com/newsletters/techtalks-with-yash-7329856064940675072/') },
            { g: 'TechTalks with Yash', t: 'Videos on Instagram', s: '@techtalks_with_yash', run: () => go('https://www.instagram.com/techtalks_with_yash/') },
            { g: 'Notes', t: 'Floating dependencies', s: 'an unscheduled deploy by a stranger', run: () => go(page('notes/floating-dependencies.html'), false) },
            { g: 'Notes', t: 'Never gate prod on -latest', s: 'aliases are someone else\'s roadmap', run: () => go(page('notes/latest-aliases.html'), false) },
            { g: 'Notes', t: 'Falsifiable privacy', s: 'privacy as a testable property', run: () => go(page('notes/falsifiable-privacy.html'), false) },
            { g: 'Actions', t: 'Toggle theme', s: 'dark / light', run: () => { close(); $('#themeToggle')?.click(); } },
            { g: 'Actions', t: 'Copy email', s: 'hello@yashadake.com', run: () => copy('hello@yashadake.com') },
            { g: 'Actions', t: 'Download resume', s: 'PDF', run: () => go(page('photos/Yash-Adake_Resume.pdf'), false) },
            { g: 'Links', t: 'LinkedIn', run: () => go('https://www.linkedin.com/in/yash-adake/') },
            { g: 'Links', t: 'GitHub', run: () => go('https://github.com/YashAdake') },
            { g: 'Links', t: 'Twitter / X', run: () => go('https://twitter.com/yash_adake') },
            { g: 'Links', t: 'WhatsApp', run: () => go('https://wa.me/917715982570') }
        ];
        const root = document.createElement('div');
        root.className = 'cmdk';
        root.innerHTML =
            '<div class="cmdk-backdrop" data-close></div>' +
            '<div class="cmdk-panel" role="dialog" aria-modal="true" aria-label="Search this site">' +
            '<input class="cmdk-input" type="text" role="combobox" aria-expanded="true" aria-controls="cmdkList" aria-autocomplete="list" placeholder="Search pages, products, links…" aria-label="Search this site" autocomplete="off" spellcheck="false" enterkeyhint="go">' +
            '<div class="cmdk-list" id="cmdkList" role="listbox" aria-label="Results"></div>' +
            '<div class="cmdk-footer">↑↓ navigate · ↵ select · esc close</div>' +
            '</div>';
        document.body.appendChild(root);
        const input = $('.cmdk-input', root);
        const list = $('.cmdk-list', root);
        let filtered = [], sel = 0, lastFocus = null;

        function render() {
            const q = input.value.trim().toLowerCase();
            filtered = commands.filter(c => !q || (c.t + ' ' + c.g + ' ' + (c.s || '')).toLowerCase().includes(q));
            sel = 0;
            let html = '', lastG = '';
            filtered.forEach((c, i) => {
                if (c.g !== lastG) { html += `<div class="cmdk-group-label">${c.g}</div>`; lastG = c.g; }
                html += `<div class="cmdk-item${i === 0 ? ' selected' : ''}" role="option" id="cmdk-o-${i}" aria-selected="${i === 0}" data-i="${i}">` +
                    `<span>${c.t}</span>${c.s ? `<span class="cmdk-item-sub">${c.s}</span>` : ''}</div>`;
            });
            list.innerHTML = html || '<div class="cmdk-group-label" role="status">Nothing matches that. Try "resume" or "docker".</div>';
            mark();
        }
        // Keep the visual selection and what a screen reader announces in step.
        function mark() {
            $$('.cmdk-item', list).forEach((el, i) => {
                el.classList.toggle('selected', i === sel);
                el.setAttribute('aria-selected', String(i === sel));
            });
            if (filtered.length) input.setAttribute('aria-activedescendant', 'cmdk-o-' + sel);
            else input.removeAttribute('aria-activedescendant');
        }
        function move(d) {
            if (!filtered.length) return;
            sel = (sel + d + filtered.length) % filtered.length;
            mark();
            $$('.cmdk-item', list)[sel]?.scrollIntoView({ block: 'nearest' });
        }
        function open() {
            lastFocus = document.activeElement;
            root.classList.add('open');
            input.value = ''; render();
            input.focus();
            document.dispatchEvent(new CustomEvent('palette:open'));
        }
        function close() {
            root.classList.remove('open');
            if (lastFocus && lastFocus.focus) lastFocus.focus();
        }
        list.addEventListener('click', (e) => {
            const item = e.target.closest('.cmdk-item');
            if (item) filtered[+item.dataset.i]?.run();
        });
        list.addEventListener('mousemove', (e) => {
            const item = e.target.closest('.cmdk-item');
            if (item && sel !== +item.dataset.i) { sel = +item.dataset.i; mark(); }
        });
        input.addEventListener('input', render);
        root.addEventListener('click', (e) => { if (e.target.dataset.close !== undefined) close(); });
        document.addEventListener('keydown', (e) => {
            const cmdK = (e.key === 'k' || e.key === 'K') && (e.metaKey || e.ctrlKey);
            if (cmdK) { e.preventDefault(); root.classList.contains('open') ? close() : open(); return; }
            if (!root.classList.contains('open')) return;
            if (e.key === 'Escape') { e.preventDefault(); close(); }
            else if (e.key === 'ArrowDown') { e.preventDefault(); move(1); }
            else if (e.key === 'ArrowUp') { e.preventDefault(); move(-1); }
            else if (e.key === 'Enter') { e.preventDefault(); filtered[sel]?.run(); }
            else if (e.key === 'Tab') { e.preventDefault(); input.focus(); } // keep focus inside the dialog
        });
        $('#navConsole')?.addEventListener('click', open);
        $('#navSearch')?.addEventListener('click', open);
        // Show the shortcut the visitor's own keyboard has.
        const isMac = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent || '');
        $$('.nav-console kbd').forEach(k => { k.textContent = isMac ? '⌘K' : 'Ctrl K'; });
        return { open, close };
    })();

    /* ---------- Live reachability check (product cards) ------- */
    // The "Live" chips carry data-live-url. When the products come near the
    // viewport we send each product one HEAD request for its favicon: a few
    // hundred bytes, no page render on the product's host. Any answer proves
    // the host is reachable from THIS visitor's browser right now (not full
    // health; the tooltip says so). On failure we change nothing: the visitor
    // may be offline or behind a blocker, so there are no false negatives.
    (function liveCheck() {
        const chips = $$('[data-live-url]');
        const host = $('#products');
        if (!chips.length || !host || !('fetch' in window) || !('IntersectionObserver' in window)) return;
        const ping = (chip) => {
            let url;
            try { url = new URL('/favicon.ico', chip.dataset.liveUrl).href; } catch (e) { return; }
            const ctrl = new AbortController();
            const t = setTimeout(() => ctrl.abort(), 6000);
            fetch(url, { method: 'HEAD', mode: 'no-cors', cache: 'no-store', signal: ctrl.signal })
                .then(() => {
                    chip.classList.add('status-verified');
                    const label = chip.querySelector('.status-text');
                    if (label) label.textContent = 'Live · now';
                    chip.title = 'Reachable from your browser just now';
                })
                .catch(() => { /* keep the static label */ })
                .finally(() => clearTimeout(t));
        };
        const io = new IntersectionObserver((es) => {
            if (!es.some(e => e.isIntersecting)) return;
            io.disconnect();
            chips.forEach(ping);
        }, { rootMargin: '400px 0px' });
        io.observe(host);
    })();
    /* ---------- Custom cursor (desktop, fine pointer) -------- */
    (function cursor() {
        if (prefersReduced || !window.matchMedia('(hover: hover) and (pointer: fine)').matches) return;
        const el = $('#cursor');
        if (!el) return;
        const dot = $('.cursor-dot', el), label = $('#cursorLabel');
        if (!dot || !label) return;
        document.body.classList.add('cursor-on');
        // Resolve a contextual label for the hovered target. Socials/icon links
        // use their own aria-label, so every icon shows its name (not just email).
        function resolveLabel(t) {
            // Product cards are containers with their own action links, so only
            // label them when the pointer is actually over something clickable.
            if (t.closest('.work-card')) return t.closest('a') ? 'View' : null;
            if (t.closest('.certi-card')) return 'View cert';
            if (t.closest('.writing-item')) return 'Read';
            if (t.closest('a[download]')) return 'Resume';
            const soc = t.closest('.hero-socials a, .contact-socials a, .footer-socials a');
            if (soc && soc.getAttribute('aria-label')) return soc.getAttribute('aria-label');
            if (t.closest('a[href^="mailto"]')) return 'Email';
            if (t.closest('a[href*="wa.me"]')) return 'Chat';
            return null;
        }
        let x = innerWidth / 2, y = innerHeight / 2, tx = x, ty = y, raf = 0;
        function loop() {
            x += (tx - x) * 0.25; y += (ty - y) * 0.25;
            el.style.transform = `translate(${x}px, ${y}px)`;
            raf = Math.abs(tx - x) > 0.1 || Math.abs(ty - y) > 0.1 ? requestAnimationFrame(loop) : 0;
        }
        window.addEventListener('pointermove', (e) => {
            tx = e.clientX; ty = e.clientY;
            if (!raf) raf = requestAnimationFrame(loop);
            const lbl = resolveLabel(e.target);
            const clickable = e.target.closest('a, button, [role="button"], input, textarea, label, .certi-card');
            if (lbl) { label.textContent = lbl; el.classList.add('has-label'); }
            else el.classList.remove('has-label');
            dot.style.transform = clickable ? 'translate(-50%,-50%) scale(1.8)' : 'translate(-50%,-50%) scale(1)';
        }, { passive: true });
        document.addEventListener('mouseleave', () => { el.style.opacity = '0'; });
        document.addEventListener('mouseenter', () => { el.style.opacity = '1'; });
    })();

    /* ---------- Hero topology pulses (desktop + motion) ------ */
    (function heroField() {
        const canvas = $('#heroCanvas');
        const hero = $('#home');
        if (!canvas || !hero || prefersReduced) return;

        // Runs on mobile too now (reduced density), so the field feels alive everywhere.
        const isMobile = !window.matchMedia('(min-width: 768px)').matches;
        document.body.classList.add('hero-canvas-on'); // hides static SVG (CSS)
        const ctx = canvas.getContext('2d');
        // Not decoration: this is the real architecture of the three live
        // products. Each node is [x, y, label, labelDx, labelDy, align];
        // labels render on desktop only (too cramped behind mobile text).
        const nodes = [
            /* 0 */[0.53, 0.26, 'yashadake.com', 0, -14, 'center'],
            /* 1 */[0.19, 0.10, 'myjson', 0, -12, 'center'],
            /* 2 */[0.07, 0.24, 'jq 1.8 · wasm', 0, 16, 'center'],
            /* 3 */[0.47, 0.70, 'airdraw', 12, 4, 'left'],
            /* 4 */[0.58, 0.88, 'mediapipe · wasm', 0, 16, 'center'],
            /* 5 */[0.90, 0.20, 'optiresume.in', 0, -12, 'center'],
            /* 6 */[0.94, 0.50, 'fastapi', 12, 4, 'left'],
            /* 7 */[0.80, 0.70, 'ai gateway', 0, 18, 'center'],
            /* 8 */[0.94, 0.88, 'groq · llm', 0, 16, 'center'],
            /* 9 */[0.62, 0.90, 'neon postgres', 0, 16, 'center'],
            /*10 */[0.36, 0.55, 'one-euro · canvas', -10, 4, 'right']
        ];
        // Real dataflow: hub -> products; each product -> what it runs on.
        const edges = [[0, 1], [1, 2], [0, 3], [3, 4], [3, 10], [0, 5], [5, 6], [6, 7], [7, 8], [6, 9]];
        const accent = new Set([0, 1, 3, 5]);
        const dpr = Math.min(devicePixelRatio || 1, isMobile ? 1.5 : 2);
        const minFrame = isMobile ? 33 : 0;          // ~30fps cap on mobile
        const glow = isMobile ? 0 : 10;              // shadowBlur is desktop-only (the costly op)
        let W = 0, H = 0, running = false, raf = 0, lastT = 0;
        const pulses = edges.map((e, i) => ({ e, p: Math.random(), speed: 0.0016 + Math.random() * 0.0018, on: isMobile ? i % 3 === 0 : i % 2 === 0 }));

        // Colours read ONCE (and only re-read on theme change), not per frame.
        let colLine, colAcc, colDim;
        function readColors() {
            const cs = getComputedStyle(document.body);
            colLine = cs.getPropertyValue('--line-strong').trim() || 'rgba(255,255,255,.16)';
            colAcc = cs.getPropertyValue('--accent').trim() || '#7C8CF8';
            colDim = cs.getPropertyValue('--text-mute').trim() || '#7B8698';
        }
        readColors();
        $('#themeToggle')?.addEventListener('click', () => setTimeout(readColors, 0));

        function resize() {
            const r = hero.getBoundingClientRect();
            W = r.width; H = r.height;
            canvas.width = W * dpr; canvas.height = H * dpr;
            ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        }
        const pt = (i) => [nodes[i][0] * W, nodes[i][1] * H];
        function render() {
            ctx.clearRect(0, 0, W, H);
            ctx.lineWidth = 1; ctx.strokeStyle = colLine;
            edges.forEach(([a, b]) => {
                const [ax, ay] = pt(a), [bx, by] = pt(b);
                ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, by); ctx.stroke();
            });
            ctx.shadowColor = colAcc; ctx.shadowBlur = glow; ctx.fillStyle = colAcc;
            pulses.forEach(pl => {
                if (!pl.on) return;
                pl.p += pl.speed; if (pl.p > 1) { pl.p = 0; pl.on = Math.random() > 0.3; }
                const [a, b] = pl.e, [ax, ay] = pt(a), [bx, by] = pt(b);
                const px = ax + (bx - ax) * pl.p, py = ay + (by - ay) * pl.p;
                ctx.globalAlpha = Math.sin(pl.p * Math.PI);
                ctx.beginPath(); ctx.arc(px, py, 3, 0, Math.PI * 2); ctx.fill();
            });
            ctx.globalAlpha = 1;
            nodes.forEach((n, i) => {
                const isA = accent.has(i);
                ctx.fillStyle = isA ? colAcc : colDim;
                ctx.globalAlpha = isA ? 0.95 : 0.5;
                ctx.shadowBlur = isA ? glow : 0;
                ctx.beginPath(); ctx.arc(n[0] * W, n[1] * H, isA ? 3.6 : 2.2, 0, Math.PI * 2); ctx.fill();
            });
            ctx.shadowBlur = 0;
            // System-map labels (desktop only)
            if (!isMobile) {
                ctx.font = '10px "JetBrains Mono", monospace';
                nodes.forEach((n, i) => {
                    const isA = accent.has(i);
                    ctx.fillStyle = isA ? colAcc : colDim;
                    ctx.globalAlpha = isA ? 0.72 : 0.42;
                    ctx.textAlign = n[5];
                    ctx.fillText(n[2], n[0] * W + n[3], n[1] * H + n[4]);
                });
            }
            ctx.globalAlpha = 1;
            if (Math.random() < 0.01) { const k = (Math.random() * pulses.length) | 0; pulses[k].on = true; }
        }
        function loop(now) {
            if (!running) return;
            if (!minFrame || now - lastT >= minFrame) { lastT = now; render(); }
            raf = requestAnimationFrame(loop);
        }
        function start() { if (!running) { running = true; resize(); raf = requestAnimationFrame(loop); } }
        function stop() { running = false; cancelAnimationFrame(raf); }

        let t; window.addEventListener('resize', () => { clearTimeout(t); t = setTimeout(resize, 150); }, { passive: true });
        document.addEventListener('visibilitychange', () => document.hidden ? stop() : start());
        const io = new IntersectionObserver((es) => es[0].isIntersecting ? start() : stop(), { threshold: 0.01 });
        io.observe(hero);
    })();

    /* ---------- Metric count-up ------------------------------- */
    // Rolls each hero figure up to its value once, when it scrolls into view.
    // Handles a prefix or suffix ("2+", "1,300+") and keeps the final text
    // exactly as written in the HTML.
    (function countUp() {
        if (prefersReduced || !('IntersectionObserver' in window)) return;
        const io = new IntersectionObserver((entries, obs) => {
            entries.forEach(e => {
                if (!e.isIntersecting) return;
                const el = e.target, raw = el.textContent.trim();
                obs.unobserve(el);
                const m = raw.match(/^(\D*)(\d[\d,]*)(\D*)$/);
                if (!m) return;
                const target = +m[2].replace(/,/g, '');
                if (!(target > 1)) return;
                const dur = Math.min(1400, 500 + target * 2), t0 = performance.now();
                const tick = (now) => {
                    const p = Math.min(1, (now - t0) / dur);
                    const v = Math.round(target * (1 - Math.pow(1 - p, 3)));
                    el.textContent = p < 1 ? m[1] + v.toLocaleString('en-US') + m[3] : raw;
                    if (p < 1) requestAnimationFrame(tick);
                };
                requestAnimationFrame(tick);
            });
        }, { threshold: 0.6 });
        $$('.metric-value').forEach(el => io.observe(el));
    })();

    /* ---------- Keep the to-top button off the contact form ---- */
    // On a phone the floating button would sit on top of "Send message".
    (function clearOfForm() {
        const form = $('#contactForm'), toTop = $('#scrollToTop');
        if (!form || !toTop || !('IntersectionObserver' in window)) return;
        new IntersectionObserver((es) => {
            toTop.classList.toggle('near-form', es[0].isIntersecting);
        }, { threshold: 0 }).observe(form);
    })();
    /* ---------- Magnetic buttons (desktop, fine pointer) ------ */
    (function magnetic() {
        if (prefersReduced || !window.matchMedia('(hover: hover) and (pointer: fine)').matches) return;
        const clamp = (v) => Math.max(-10, Math.min(10, v));
        $$('.btn').forEach(btn => {
            let mx = 0, my = 0, raf = 0;
            const apply = () => { btn.style.transform = `translate(${mx}px, ${my}px)`; raf = 0; };
            btn.addEventListener('pointermove', (e) => {
                const r = btn.getBoundingClientRect();
                mx = clamp((e.clientX - (r.left + r.width / 2)) * 0.18);
                my = clamp((e.clientY - (r.top + r.height / 2)) * 0.32);
                if (!raf) raf = requestAnimationFrame(apply);
            });
            btn.addEventListener('pointerleave', () => {
                if (raf) { cancelAnimationFrame(raf); raf = 0; }
                btn.style.transform = '';
            });
        });
    })();

    /* ---------- Pause paint-bound infinite animations off-screen */
    (function pauseOffscreen() {
        if (prefersReduced) return;
        const targets = [$('.hero-name em'), $('.inline-link')].filter(Boolean);
        if (!targets.length) return;
        const io = new IntersectionObserver((entries) => {
            entries.forEach(e => { e.target.style.animationPlayState = e.isIntersecting ? 'running' : 'paused'; });
        }, { threshold: 0 });
        targets.forEach(el => io.observe(el));
    })();

    /* ---------- LinkedIn links open the LinkedIn app on phones -- */
    // Android Chrome/Samsung: an intent:// URL targeting the LinkedIn package
    // launches the app and falls back to the original https URL if it is not
    // installed. iOS: a plain same-tab https link lets Safari hand the URL to
    // the app through LinkedIn's universal links; target=_blank blocks that.
    // In-app browsers (Instagram, WhatsApp, etc.) cannot be fixed from here.
    (function linkedinApp() {
        const ua = navigator.userAgent || '';
        const inApp = /FBAN|FBAV|Instagram|LinkedInApp|Line\/|Snapchat|; wv\)|WhatsApp|Twitter/i.test(ua);
        if (inApp) return;
        const isAndroid = /Android/i.test(ua) && /Chrome\/|SamsungBrowser\//.test(ua);
        const isIOS = /iPhone|iPad|iPod/i.test(ua);
        if (!isAndroid && !isIOS) return;
        const LI = /^https:\/\/(www\.)?linkedin\.com\//i;
        $$('a[href]').forEach(a => {
            const href = a.getAttribute('href');
            if (!LI.test(href)) return;
            if (isAndroid) {
                const path = href.replace(/^https:\/\//i, '');
                a.setAttribute('href', 'intent://' + path + '#Intent;scheme=https;package=com.linkedin.android;S.browser_fallback_url=' + encodeURIComponent(href) + ';end');
            }
            a.removeAttribute('target');
        });
    })();

    /* ---------- Console banner -------------------------------- */
    console.log('%cYash Adake · Software Engineer', 'color:#7C8CF8;font:600 14px monospace');
    console.log('linkedin.com/in/yash-adake · github.com/YashAdake · ⌘K to explore');
})();
