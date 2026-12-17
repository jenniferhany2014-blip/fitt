/**
 * How to pay & delivery (sections/how-to-pay.liquid).
 *
 * Entrance (off for reduced motion): the intro rises in, the QR card pops in with a
 * slight tilt that settles, and the steps and areas rise in batches as they scroll
 * into view. Nothing is hidden before this script runs.
 */
(() => {
  const motion = window.FC?.motion;
  const gsap = window.gsap;

  /** @param {HTMLElement} section */
  function init(section) {
    if (!gsap || !window.ScrollTrigger) return undefined;
    const media = gsap.matchMedia();
    media.add('(prefers-reduced-motion: no-preference)', () => {
      const reveals = section.querySelectorAll('[data-pay-reveal]');
      const card = section.querySelector('[data-pay-card]');
      const items = section.querySelectorAll('[data-pay-item]');

      gsap.fromTo(reveals, { y: 28, autoAlpha: 0 }, { y: 0, autoAlpha: 1, duration: 0.9, ease: 'expo.out', stagger: 0.08, delay: 0.1 });
      if (card) {
        gsap.fromTo(
          card,
          { y: 40, scale: 0.94, rotation: -3, autoAlpha: 0 },
          { y: 0, scale: 1, rotation: 0, autoAlpha: 1, duration: 1.1, ease: 'elastic.out(1, 0.7)', delay: 0.25 }
        );
      }

      gsap.set(items, { autoAlpha: 0, y: 30 });
      window.ScrollTrigger.batch(items, {
        start: 'top 92%',
        once: true,
        onEnter: (batch) => gsap.to(batch, { autoAlpha: 1, y: 0, duration: 0.8, ease: 'expo.out', stagger: 0.07, overwrite: true }),
      });
      return () => gsap.set([...reveals, ...items, card].filter(Boolean), { clearProps: 'opacity,visibility,transform' });
    });
    return () => media.revert();
  }

  if (motion) {
    motion.register('how-to-pay', { selector: '[data-pay]', init });
  } else {
    document.querySelectorAll('[data-pay]').forEach((el) => el instanceof HTMLElement && init(el));
  }
})();
