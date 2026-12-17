/**
 * Footer (sections/footer.liquid).
 *
 * The big brand name (setting "Animate the big brand name"): when it scrolls into
 * view, its letters bounce up out of the clipped line one after another, each with a
 * small tilt that springs straight. The letters are rendered by Liquid, so nothing
 * is split or hidden before this script runs. Off for reduced motion (live, via
 * gsap.matchMedia). Rebuilt on theme-editor section reloads by the motion registry.
 */
(() => {
  const motion = window.FC?.motion;
  const gsap = window.gsap;

  /** @param {HTMLElement} footer */
  function init(footer) {
    const wordmark = footer.querySelector('[data-footer-wordmark]');
    if (!gsap || !window.ScrollTrigger || !wordmark || !footer.hasAttribute('data-animate-footer')) return undefined;

    const media = gsap.matchMedia();
    media.add('(prefers-reduced-motion: no-preference)', () => {
      const letters = /** @type {HTMLElement[]} */ ([...wordmark.querySelectorAll('.footer__letter')]);
      letters.forEach((letter, index) => {
        gsap.set(letter, { yPercent: 115, rotation: index % 2 ? 14 : -14, transformOrigin: '50% 100%' });
      });
      window.ScrollTrigger.create({
        trigger: wordmark,
        start: 'top 95%',
        once: true,
        onEnter: () =>
          gsap.to(letters, { yPercent: 0, rotation: 0, duration: 1.1, ease: 'back.out(1.8)', stagger: 0.05 }),
      });
    });
    return () => media.revert();
  }

  if (motion) {
    motion.register('footer', { selector: '[data-footer]', init });
  } else {
    for (const footer of document.querySelectorAll('[data-footer]')) {
      if (footer instanceof HTMLElement) init(footer);
    }
  }
})();
