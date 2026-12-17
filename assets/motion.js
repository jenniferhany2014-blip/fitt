/**
 * Fit CrumBle motion core.
 *
 * Exposes `window.FC.motion`:
 * - flags: `reduced` (live), `designMode`, `gsap` (library loaded)
 * - `lenis`: the smooth-scroll instance, or null (off in the editor, with reduced
 *   motion, when the setting is off, or while the library is missing)
 * - `register(name, { selector, init })`: mounts a module on every matching
 *   element now and on theme-editor `shopify:section:load`; `init(el)` may return a
 *   cleanup function, which runs on `shopify:section:unload`
 * - `scrollTo(target)`: Lenis-aware scrolling
 * - `splitWords(el)`: wraps a heading's words in masks for rise-in reveals
 * - `introPending`: true while the intro loader covers the page; cleared on
 *   `fc:intro:done`
 *
 * Load order (all `defer`): vendor-gsap → vendor-scrolltrigger → vendor-lenis → motion.js →
 * section scripts. ScrollTrigger is registered here and kept in sync with Lenis.
 */
(() => {
  const root = document.documentElement;
  const reduceQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
  const hasGsap = typeof window.gsap !== 'undefined';

  if (!hasGsap) root.classList.add('motion-off');

  if (hasGsap && window.ScrollTrigger) {
    window.gsap.registerPlugin(window.ScrollTrigger);
    // Mobile browser bars resizing the viewport should not re-calculate pins mid-scroll.
    window.ScrollTrigger.config({ ignoreMobileResize: true });
  }
  const refreshScrollTriggers = () => window.ScrollTrigger?.refresh();

  /** @type {Map<string, { selector: string, init: (el: HTMLElement) => (void | (() => void)) }>} */
  const modules = new Map();
  /** @type {WeakMap<Element, () => void>} */
  const mounted = new WeakMap();

  const motion = {
    get reduced() {
      return reduceQuery.matches;
    },
    designMode: root.hasAttribute('data-design-mode'),
    gsap: hasGsap,
    lenis: null,
    introPending: root.classList.contains('intro-active'),

    /**
     * @param {string} name
     * @param {{ selector: string, init: (el: HTMLElement) => (void | (() => void)) }} module
     */
    register(name, module) {
      modules.set(name, module);
      for (const el of document.querySelectorAll(module.selector)) mount(el, module.init);
    },

    /**
     * Wraps each word of `element` in `.fc-word-mask > .fc-word` (critical.css), so a
     * timeline can raise every word out of its own mask. Inline elements such as <em>
     * stay whole. Runs once per element, so it is safe across theme-editor re-inits.
     * @param {HTMLElement} element
     * @returns {HTMLElement[]} the inner word spans
     */
    splitWords(element) {
      if (!element.dataset.split) {
        /** @param {Node} content */
        const wrap = (content) => {
          const mask = document.createElement('span');
          const word = document.createElement('span');
          mask.className = 'fc-word-mask';
          word.className = 'fc-word';
          word.append(content);
          mask.append(word);
          return mask;
        };

        for (const node of [...element.childNodes]) {
          if (node.nodeType === Node.TEXT_NODE) {
            const fragment = document.createDocumentFragment();
            for (const part of (node.textContent || '').split(/(\s+)/)) {
              if (!part) continue;
              fragment.append(/^\s+$/.test(part) ? document.createTextNode(part) : wrap(document.createTextNode(part)));
            }
            node.replaceWith(fragment);
          } else if (node.nodeType === Node.ELEMENT_NODE && node.nodeName !== 'BR') {
            const placeholder = document.createComment('');
            node.replaceWith(placeholder);
            placeholder.replaceWith(wrap(node));
          }
        }
        element.dataset.split = 'true';
      }
      return /** @type {HTMLElement[]} */ ([...element.querySelectorAll('.fc-word')]);
    },

    /**
     * @param {Element | number} target
     * @param {{ offset?: number }} [options]
     */
    scrollTo(target, options = {}) {
      if (motion.lenis) {
        motion.lenis.scrollTo(target, { offset: options.offset ?? 0 });
        return;
      }
      if (typeof target === 'number') {
        window.scrollTo({ top: target, behavior: motion.reduced ? 'auto' : 'smooth' });
      } else {
        target.scrollIntoView({ behavior: motion.reduced ? 'auto' : 'smooth', block: 'start' });
      }
    },
  };

  /**
   * @param {Element} el
   * @param {(el: HTMLElement) => (void | (() => void))} init
   */
  function mount(el, init) {
    if (mounted.has(el)) return;
    try {
      const cleanup = init(/** @type {HTMLElement} */ (el));
      mounted.set(el, typeof cleanup === 'function' ? cleanup : () => {});
    } catch (error) {
      console.error('[FC motion] init failed', error);
    }
  }

  /** @param {Element} el */
  function unmount(el) {
    const cleanup = mounted.get(el);
    if (!cleanup) return;
    mounted.delete(el);
    try {
      cleanup();
    } catch (error) {
      console.error('[FC motion] cleanup failed', error);
    }
  }

  /**
   * @param {Element} container
   * @param {(el: Element, init: (el: HTMLElement) => (void | (() => void))) => void} callback
   */
  function eachModuleElement(container, callback) {
    for (const { selector, init } of modules.values()) {
      if (container.matches(selector)) callback(container, init);
      for (const el of container.querySelectorAll(selector)) callback(el, init);
    }
  }

  // Theme editor: sections are re-rendered in place when settings change.
  document.addEventListener('shopify:section:load', (event) => {
    if (event.target instanceof Element) eachModuleElement(event.target, (el, init) => mount(el, init));
    requestAnimationFrame(refreshScrollTriggers);
  });
  document.addEventListener('shopify:section:unload', (event) => {
    if (event.target instanceof Element) eachModuleElement(event.target, (el) => unmount(el));
  });

  // Smooth scroll ------------------------------------------------------------
  /** @param {number} time */
  const lenisRaf = (time) => motion.lenis?.raf(time * 1000);

  function startLenis() {
    const allowed =
      hasGsap && typeof window.Lenis === 'function' && root.hasAttribute('data-smooth-scroll') && !motion.designMode;
    if (!allowed || motion.reduced || motion.lenis) return;

    motion.lenis = new window.Lenis({ autoRaf: false, anchors: true });
    window.gsap.ticker.add(lenisRaf);
    window.gsap.ticker.lagSmoothing(0);
    if (window.ScrollTrigger) motion.lenis.on('scroll', window.ScrollTrigger.update);
    if (motion.introPending) motion.lenis.stop();
  }

  function stopLenis() {
    if (!motion.lenis) return;
    window.gsap.ticker.remove(lenisRaf);
    motion.lenis.destroy();
    motion.lenis = null;
  }

  reduceQuery.addEventListener('change', () => (motion.reduced ? stopLenis() : startLenis()));

  document.addEventListener('fc:intro:done', () => {
    motion.introPending = false;
    motion.lenis?.start();
    refreshScrollTriggers();
  });

  // Web fonts change text size and therefore pin positions.
  document.fonts?.ready.then(refreshScrollTriggers).catch(() => {});

  startLenis();

  window.FC = Object.assign(window.FC || {}, { motion });
})();
