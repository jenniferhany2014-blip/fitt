/**
 * FAQ (sections/faq.liquid).
 *
 * - Scroll reveal (setting "Animate on scroll"): the heading parts rise in, then the
 *   questions rise in batches. Nothing is hidden before this script runs; off for
 *   reduced motion (live, via gsap.matchMedia).
 * - Opening or closing an answer changes the page height, so scroll-driven effects
 *   further down (section transitions, pins) are re-measured once it settles.
 * - Theme editor: selecting a question block opens it.
 */
(() => {
  const motion = window.FC?.motion;
  const gsap = window.gsap;

  /** @param {HTMLElement} section */
  function init(section) {
    const items = /** @type {HTMLDetailsElement[]} */ ([...section.querySelectorAll('[data-faq-item]')]);

    /** @type {number | undefined} */
    let refreshTimer;
    const onToggle = () => {
      window.clearTimeout(refreshTimer);
      // After the open/close transition (--duration-base).
      refreshTimer = window.setTimeout(() => window.ScrollTrigger?.refresh(), 450);
    };
    items.forEach((item) => item.addEventListener('toggle', onToggle));

    /** @param {Event} event */
    const onBlockSelect = (event) => {
      if (event.target instanceof HTMLDetailsElement) event.target.open = true;
    };
    section.addEventListener('shopify:block:select', onBlockSelect);

    /** @type {{ revert: () => void } | undefined} */
    let media;
    if (gsap && window.ScrollTrigger && section.hasAttribute('data-animate-faq')) {
      media = gsap.matchMedia();
      media.add('(prefers-reduced-motion: no-preference)', () => {
        const reveals = section.querySelectorAll('[data-faq-reveal]');
        gsap.set(reveals, { autoAlpha: 0, y: 28 });
        gsap.set(items, { autoAlpha: 0, y: 36 });

        window.ScrollTrigger.create({
          trigger: section,
          start: 'top 75%',
          once: true,
          onEnter: () =>
            gsap.to(reveals, { autoAlpha: 1, y: 0, duration: 0.9, ease: 'expo.out', stagger: 0.1 }),
        });
        window.ScrollTrigger.batch(items, {
          start: 'top 92%',
          once: true,
          onEnter: (batch) =>
            gsap.to(batch, { autoAlpha: 1, y: 0, duration: 0.8, ease: 'expo.out', stagger: 0.08, delay: 0.15, overwrite: true }),
        });
      });
    }

    return () => {
      window.clearTimeout(refreshTimer);
      items.forEach((item) => item.removeEventListener('toggle', onToggle));
      section.removeEventListener('shopify:block:select', onBlockSelect);
      media?.revert();
    };
  }

  if (motion) {
    motion.register('faq', { selector: '[data-faq]', init });
  } else {
    for (const section of document.querySelectorAll('[data-faq]')) {
      if (section instanceof HTMLElement) init(section);
    }
  }
})();
