/**
 * Featured products (sections/featured-products.liquid): product cards rise in as
 * they scroll into view, in small staggered batches (GSAP ScrollTrigger.batch).
 *
 * - Off for reduced motion (live, via gsap.matchMedia) and when the section's
 *   "Animate cards on scroll" setting is off: cards are simply visible.
 * - Cards only start hidden once this script runs, so without JavaScript nothing
 *   is ever hidden.
 * - Torn down and rebuilt on theme-editor section reloads by the motion registry.
 */
(() => {
  const motion = window.FC?.motion;
  const gsap = window.gsap;

  /** @param {HTMLElement} section */
  function init(section) {
    const ScrollTrigger = window.ScrollTrigger;
    if (!gsap || !ScrollTrigger || !section.hasAttribute('data-animate-cards')) return undefined;

    const cards = /** @type {HTMLElement[]} */ ([...section.querySelectorAll('.featured-products__item')]);
    if (!cards.length) return undefined;

    const media = gsap.matchMedia();
    media.add('(prefers-reduced-motion: no-preference)', () => {
      gsap.set(cards, { autoAlpha: 0, y: 48 });
      ScrollTrigger.batch(cards, {
        start: 'top 88%',
        once: true,
        onEnter: (batch) =>
          gsap.to(batch, {
            autoAlpha: 1,
            y: 0,
            duration: 0.9,
            ease: 'expo.out',
            stagger: 0.08,
            overwrite: true,
          }),
      });
      return () => gsap.set(cards, { clearProps: 'opacity,visibility,transform' });
    });

    return () => media.revert();
  }

  if (motion) {
    motion.register('featured-products', { selector: '[data-featured-products]', init });
  } else {
    for (const section of document.querySelectorAll('[data-featured-products]')) {
      if (section instanceof HTMLElement) init(section);
    }
  }
})();
