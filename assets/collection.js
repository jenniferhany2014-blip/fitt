/**
 * Catalog / collection page (sections/collection.liquid).
 *
 * - Sorting: changing the select submits its form (Shopify's `sort_by` parameter).
 * - Entrance (off for reduced motion): the title's words rise out of masks, the
 *   description fades up, and the cards rise in batches as they scroll into view.
 * Nothing is hidden before this script runs.
 */
(() => {
  const motion = window.FC?.motion;
  const gsap = window.gsap;

  /**
   * Wraps each word of the title in a mask + inner span (once per element).
   * @param {HTMLElement} title
   */
  function splitWords(title) {
    if (!title.dataset.split) {
      const words = (title.textContent || '').trim().split(/\s+/);
      title.setAttribute('aria-label', title.textContent?.trim() || '');
      title.replaceChildren(
        ...words.flatMap((word, index) => {
          const mask = document.createElement('span');
          const inner = document.createElement('span');
          mask.className = 'catalog__word-mask';
          mask.setAttribute('aria-hidden', 'true');
          inner.className = 'catalog__word';
          inner.textContent = word;
          mask.append(inner);
          return index ? [document.createTextNode(' '), mask] : [mask];
        })
      );
      title.dataset.split = 'true';
    }
    return [...title.querySelectorAll('.catalog__word')];
  }

  /** @param {HTMLElement} section */
  function init(section) {
    const abort = new AbortController();
    const sort = section.querySelector('[data-catalog-sort]');
    sort?.querySelector('select')?.addEventListener('change', () => /** @type {HTMLFormElement} */ (sort).requestSubmit(), { signal: abort.signal });

    /** @type {any} */
    let media;
    if (gsap && window.ScrollTrigger) {
      media = gsap.matchMedia();
      media.add('(prefers-reduced-motion: no-preference)', () => {
        const title = section.querySelector('[data-catalog-title]');
        const words = title instanceof HTMLElement ? splitWords(title) : [];
        const fades = section.querySelectorAll('[data-catalog-fade]');
        const cards = section.querySelectorAll('[data-catalog-card]');

        gsap.fromTo(words, { yPercent: 110, rotation: 5 }, { yPercent: 0, rotation: 0, duration: 1.1, ease: 'expo.out', stagger: 0.08, delay: 0.1 });
        gsap.fromTo(fades, { y: 20, autoAlpha: 0 }, { y: 0, autoAlpha: 1, duration: 0.9, ease: 'expo.out', delay: 0.35 });

        gsap.set(cards, { autoAlpha: 0, y: 48 });
        window.ScrollTrigger.batch(cards, {
          start: 'top 92%',
          once: true,
          onEnter: (batch) => gsap.to(batch, { autoAlpha: 1, y: 0, duration: 0.9, ease: 'expo.out', stagger: 0.08, overwrite: true }),
        });
        return () => gsap.set(cards, { clearProps: 'opacity,visibility,transform' });
      });
    }

    return () => {
      abort.abort();
      media?.revert();
    };
  }

  if (motion) {
    motion.register('catalog', { selector: '[data-catalog]', init });
  } else {
    document.querySelectorAll('[data-catalog]').forEach((el) => el instanceof HTMLElement && init(el));
  }
})();
