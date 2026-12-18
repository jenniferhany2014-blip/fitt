/**
 * Header behaviour (sections/header.liquid). The menus are <details> elements, so
 * they already open and close without JavaScript; this module adds:
 * - `.is-scrolled` once the page scrolls (the home header turns from transparent to solid)
 * - `.is-compact` further down (setting "compact_on_scroll"): the links slide away and the
 *   menu toggle pops in as a round button on every screen size (CSS in header.liquid)
 * - desktop dropdowns: one open at a time, close on outside click and Escape
 * - mobile drawer: smooth-scroll pause, background made inert, focus moves into the
 *   menu and back to the toggle (the logo stays usable as a way home), Escape closes, closes on link click and when the
 *   screen grows to desktop width, GSAP stagger for the links
 */
(() => {
  const DESKTOP_QUERY = '(min-width: 990px)';
  const motion = window.FC?.motion;
  const gsap = window.gsap;

  /** @param {HTMLElement} header */
  function init(header) {
    const abort = new AbortController();
    const { signal } = abort;
    const drawer = header.querySelector('[data-header-drawer]');
    const dropdowns = /** @type {HTMLDetailsElement[]} */ ([...header.querySelectorAll('[data-header-dropdown]')]);

    // Scrolled and compact states -------------------------------------------
    // `.is-compact` (only on `.header--compactable`) hides the links and shows the
    // round menu button. Two thresholds stop it flickering around one scroll point.
    const compactable = header.classList.contains('header--compactable');
    const isOverlay = header.classList.contains('header--overlay');
    const COMPACT_AT = 160;
    const EXPAND_AT = 80;
    const updateHeaderTop = () => {
      if (!isOverlay) return;
      const marquee = document.querySelector('.hero__marquee');
      const marqueeBottom = marquee ? Math.max(0, Math.round(marquee.getBoundingClientRect().bottom)) : 0;
      header.style.setProperty('--header-top', `${marqueeBottom}px`);
    };
    const updateScrolled = () => {
      const y = window.scrollY;
      updateHeaderTop();
      header.classList.toggle('is-scrolled', y > 8);
      if (!compactable) return;
      const compact = header.classList.contains('is-compact');
      if (!compact && y > COMPACT_AT) {
        header.classList.add('is-compact');
        for (const dropdown of dropdowns) dropdown.open = false;
      } else if (compact && y < EXPAND_AT && !(drawer instanceof HTMLDetailsElement && drawer.open)) {
        header.classList.remove('is-compact');
      }
    };
    updateScrolled();
    window.addEventListener('scroll', updateScrolled, { passive: true, signal });
    if (isOverlay) window.addEventListener('resize', updateHeaderTop, { passive: true, signal });

    // Desktop dropdowns --------------------------------------------------------
    for (const dropdown of dropdowns) {
      dropdown.addEventListener(
        'toggle',
        () => {
          if (!dropdown.open) return;
          for (const other of dropdowns) if (other !== dropdown) other.open = false;
        },
        { signal }
      );
    }

    document.addEventListener(
      'click',
      (event) => {
        for (const dropdown of dropdowns) {
          if (dropdown.open && event.target instanceof Node && !dropdown.contains(event.target)) dropdown.open = false;
        }
      },
      { signal }
    );

    // Mobile drawer ------------------------------------------------------------
    /** @type {HTMLElement[]} */
    let inertTargets = [];

    /** @param {boolean} inert */
    function setBackgroundInert(inert) {
      if (inert) {
        inertTargets = /** @type {HTMLElement[]} */ ([
          ...document.querySelectorAll('.shopify-section, .skip-link'),
          ...header.querySelectorAll('.header__nav, .header__actions > :not([data-header-drawer])'),
        ]).filter((el) => !el.contains(header) && !el.inert);
      }
      for (const el of inertTargets) el.inert = inert;
      if (!inert) inertTargets = [];
    }

    if (drawer instanceof HTMLDetailsElement) {
      const toggle = drawer.querySelector('summary');
      const panel = drawer.querySelector('[data-header-drawer-panel]');
      const sheet = drawer.querySelector('.header__drawer-sheet');
      const links = drawer.querySelectorAll('[data-drawer-link]');
      const animated = () => Boolean(gsap) && !motion?.reduced;
      let closing = false;

      /**
       * Closes the menu. With motion, the links slip out to the right, the sheet slides
       * back off the side of the screen and the backdrop fades, then <details> closes.
       * @param {{ focusToggle?: boolean }} [options]
       */
      const closeDrawer = ({ focusToggle = false } = {}) => {
        if (!drawer.open || closing) return;
        const finish = () => {
          closing = false;
          drawer.open = false;
          if (gsap) gsap.set([panel, sheet, ...links], { clearProps: 'opacity,transform' });
          if (focusToggle) toggle?.focus();
        };
        if (!animated() || !sheet) return finish();
        closing = true;
        gsap
          .timeline({ onComplete: finish })
          .to(links, { x: 32, opacity: 0, duration: 0.22, ease: 'power2.in', stagger: { each: 0.025, from: 'end' } })
          .to(sheet, { xPercent: 100, duration: 0.5, ease: 'expo.in' }, '-=0.12')
          .to(panel, { opacity: 0, duration: 0.3, ease: 'power1.in' }, '-=0.3');
      };

      drawer.addEventListener(
        'toggle',
        () => {
          if (drawer.open) {
            motion?.lenis?.stop();
            setBackgroundInert(true);
            // The sheet slides in with CSS; the links follow it in from the right.
            if (animated() && links.length) {
              gsap.fromTo(
                links,
                { x: 48, opacity: 0 },
                { x: 0, opacity: 1, duration: 0.7, ease: 'expo.out', stagger: 0.05, delay: 0.18, overwrite: true }
              );
            }
            /** @type {HTMLElement | null} */ (links[0])?.focus({ preventScroll: true });
          } else {
            setBackgroundInert(false);
            // The menu's Cart link opens the cart drawer while the menu closes: keep
            // scrolling paused while the cart is open.
            const cartOpen = document.documentElement.classList.contains('cart-open');
            if (!motion?.introPending && !cartOpen) motion?.lenis?.start();
          }
        },
        { signal }
      );

      // The toggle closes with the animation instead of snapping shut.
      toggle?.addEventListener(
        'click',
        (event) => {
          if (!drawer.open) return;
          event.preventDefault();
          closeDrawer();
        },
        { signal }
      );

      // A link (navigation continues) or the backdrop outside the sheet closes it.
      panel?.addEventListener(
        'click',
        (event) => {
          if (!(event.target instanceof Element)) return;
          if (event.target.closest('a') || event.target === panel) closeDrawer();
        },
        { signal }
      );

      const desktop = window.matchMedia(DESKTOP_QUERY);
      desktop.addEventListener(
        'change',
        () => {
          if (desktop.matches && !header.classList.contains('is-compact')) drawer.open = false;
        },
        { signal }
      );

      document.addEventListener(
        'keydown',
        (event) => {
          if (event.key !== 'Escape' || !drawer.open) return;
          closeDrawer({ focusToggle: true });
        },
        { signal }
      );
    }

    document.addEventListener(
      'keydown',
      (event) => {
        if (event.key !== 'Escape') return;
        for (const dropdown of dropdowns) {
          if (!dropdown.open) continue;
          dropdown.open = false;
          dropdown.querySelector('summary')?.focus();
        }
      },
      { signal }
    );

    return () => {
      abort.abort();
      setBackgroundInert(false);
      if (drawer instanceof HTMLDetailsElement && drawer.open && !motion?.introPending) motion?.lenis?.start();
    };
  }

  if (motion) {
    motion.register('header', { selector: '[data-header]', init });
  } else {
    for (const header of document.querySelectorAll('[data-header]')) {
      if (header instanceof HTMLElement) init(header);
    }
  }
})();
