/**
 * Section transitions ("stacked cards" parallax), scrubbed with GSAP ScrollTrigger.
 *
 * For every pair of consecutive sections in <main>, while the next section scrolls
 * from the bottom of the screen to the top:
 * - the previous section's content recedes: it moves up slower than the page
 *   (parallax), scales down a little, softens and gains rounded corners;
 * - the next section rises over it (`fc-stacked`: above in z-order, rounded top
 *   corners via CSS).
 * Elements with `data-parallax="<speed>"` (e.g. 0.15) also drift at their own speed.
 *
 * Enabled by the theme setting (data-section-transitions on <html>); off for
 * prefers-reduced-motion (live, via gsap.matchMedia). Rebuilt on theme-editor section
 * changes. Runs after DOMContentLoaded so the hero's pin already exists and every
 * trigger is measured in page order.
 */
(() => {
  const root = document.documentElement;
  const gsap = window.gsap;

  /** @type {any} */
  let media = null;

  /** The content element of a section wrapper (what visibly recedes). */
  const contentOf = (/** @type {Element} */ section) =>
    section.querySelector(':scope > .full-width') || section.firstElementChild;

  function build() {
    const ScrollTrigger = window.ScrollTrigger;
    if (!gsap || !ScrollTrigger || !root.hasAttribute('data-section-transitions')) return;

    media?.revert();
    media = gsap.matchMedia();
    media.add('(prefers-reduced-motion: no-preference)', () => {
      // Sections in page order; the hero's wrapper may sit inside a ScrollTrigger pin-spacer.
      const sections = /** @type {HTMLElement[]} */ (
        [...document.querySelectorAll('main > .shopify-section, main > .pin-spacer > .shopify-section')]
      ).filter((section) => section.offsetHeight > 0 && !section.querySelector('[data-intro]'));

      for (let i = 1; i < sections.length; i++) {
        const previous = contentOf(sections[i - 1]);
        const next = sections[i];
        if (!(previous instanceof HTMLElement)) continue;

        next.classList.add('fc-stacked');
        gsap.fromTo(
          previous,
          { yPercent: 0, scale: 1, opacity: 1, borderRadius: 0 },
          {
            yPercent: 22,
            scale: 0.92,
            opacity: 0.55,
            borderRadius: 32,
            ease: 'none',
            transformOrigin: '50% 0%',
            scrollTrigger: {
              trigger: next,
              start: 'top bottom',
              end: 'top top',
              scrub: true,
              invalidateOnRefresh: true,
              refreshPriority: -1,
            },
          }
        );
      }

      for (const el of document.querySelectorAll('main [data-parallax]')) {
        const speed = Number(/** @type {HTMLElement} */ (el).dataset.parallax) || 0.15;
        gsap.fromTo(
          el,
          { yPercent: speed * 100 },
          {
            yPercent: -speed * 100,
            ease: 'none',
            scrollTrigger: { trigger: el, start: 'top bottom', end: 'bottom top', scrub: true, refreshPriority: -1 },
          }
        );
      }

      return () => {
        for (const section of document.querySelectorAll('.fc-stacked')) section.classList.remove('fc-stacked');
      };
    });
  }

  if (document.readyState === 'complete') build();
  else document.addEventListener('DOMContentLoaded', build, { once: true });

  // Theme editor: sections are added, removed or re-rendered in place.
  for (const type of ['shopify:section:load', 'shopify:section:unload', 'shopify:section:reorder']) {
    document.addEventListener(type, () => requestAnimationFrame(build));
  }
})();
