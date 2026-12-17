/**
 * Product page (sections/product.liquid) and recommendations
 * (sections/product-recommendations.liquid).
 *
 * Product:
 * - Variant pills: finds the variant for the chosen options and updates the hidden
 *   variant id, price (no compare-at / sale prices are shown), Add to cart / Sold out, the
 *   quantity limit, the URL (?variant=) and the gallery image. The price ticks in.
 * - Gallery: scroll-snap slides; thumbnails (desktop) and dots (phones) follow the
 *   visible slide; thumbnails and variant changes scroll to their slide.
 * - Quantity stepper within 1 and the variant's stock.
 * - Sticky add-to-cart bar on phones once the main button scrolls out of view.
 * - Add to cart feedback: the button flips to "Added ✓" (assets/cart.js opens the
 *   cart drawer).
 * - Entrance: the gallery unveils and the details rise in, off for reduced motion.
 *
 * Recommendations: loads Shopify's related products for this product with the
 * Section Rendering API and reveals the cards.
 *
 * Both are registered with the motion registry, so the theme editor re-runs them.
 */
(() => {
  const motion = window.FC?.motion;
  const gsap = window.gsap;
  const animated = () => Boolean(gsap) && !motion?.reduced;

  /** Shop money format, from assets/cart.js (loaded in the layout before this file). */
  const formatMoney = (/** @type {number} */ cents) => (window.FC?.formatMoney ? window.FC.formatMoney(cents) : String(cents / 100));

  /** @param {HTMLElement} section */
  function initProduct(section) {
    const abort = new AbortController();
    const { signal } = abort;
    const cleanups = [() => abort.abort()];

    /** @type {{ featuredMedia: number, strings: Record<string, string>, variants: Array<{ id: number, options: string[], price: number, available: boolean, media: number, max: number | null }> }} */
    let data;
    try {
      data = JSON.parse(section.querySelector('[data-product-json]')?.textContent || '');
    } catch {
      return undefined;
    }

    const form = section.querySelector('form.product__form');
    const idInput = section.querySelector('[data-variant-id]');
    const fieldsets = /** @type {HTMLFieldSetElement[]} */ ([...section.querySelectorAll('[data-option-index]')]);
    const qtyInput = /** @type {HTMLInputElement | null} */ (section.querySelector('[data-qty-input]'));
    const track = /** @type {HTMLElement | null} */ (section.querySelector('[data-gallery-track]'));
    const slides = /** @type {HTMLElement[]} */ ([...section.querySelectorAll('[data-media-id]')]);
    const thumbs = [...section.querySelectorAll('[data-gallery-thumb]')];
    const dots = [...section.querySelectorAll('[data-gallery-dot]')];

    // Gallery ------------------------------------------------------------------
    /** @param {number} index */
    const setActive = (index) => {
      thumbs.forEach((thumb, i) => thumb.setAttribute('aria-current', String(i === index)));
      dots.forEach((dot, i) => dot.classList.toggle('is-active', i === index));
    };

    /** @param {number} index @param {boolean} [smooth] */
    const goTo = (index, smooth = true) => {
      const slide = slides[index];
      if (!track || !slide) return;
      track.scrollTo({ left: slide.offsetLeft, behavior: smooth && !motion?.reduced ? 'smooth' : 'auto' });
      setActive(index);
    };

    if (track && slides.length > 1) {
      const observer = new IntersectionObserver(
        (entries) => {
          for (const entry of entries) {
            if (entry.isIntersecting) setActive(slides.indexOf(/** @type {HTMLElement} */ (entry.target)));
          }
        },
        { root: track, threshold: 0.6 }
      );
      slides.forEach((slide) => observer.observe(slide));
      cleanups.push(() => observer.disconnect());

      for (const thumb of thumbs) {
        thumb.addEventListener('click', () => goTo(Number(thumb.getAttribute('data-gallery-thumb'))), { signal });
      }

      track.addEventListener(
        'keydown',
        (event) => {
          if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return;
          event.preventDefault();
          const current = thumbs.findIndex((t) => t.getAttribute('aria-current') === 'true');
          const next = Math.min(slides.length - 1, Math.max(0, (current < 0 ? 0 : current) + (event.key === 'ArrowRight' ? 1 : -1)));
          goTo(next);
        },
        { signal }
      );
    }

    // Variants -----------------------------------------------------------------
    const selectedOptions = () => fieldsets.map((fieldset) => /** @type {HTMLInputElement | null} */ (fieldset.querySelector('input:checked'))?.value);
    /** @param {(string | undefined)[]} options */
    const findVariant = (options) => data.variants.find((variant) => variant.options.every((value, i) => value === options[i]));

    /** @param {HTMLElement} el */
    const tick = (el) => {
      if (animated()) gsap.fromTo(el, { yPercent: 70, autoAlpha: 0 }, { yPercent: 0, autoAlpha: 1, duration: 0.55, ease: 'expo.out' });
    };

    /** Strikes through option values whose variant is sold out (given the other choices). */
    const markAvailability = () => {
      const current = selectedOptions();
      fieldsets.forEach((fieldset, index) => {
        for (const input of fieldset.querySelectorAll('input')) {
          const options = [...current];
          options[index] = /** @type {HTMLInputElement} */ (input).value;
          const variant = findVariant(options);
          input.classList.toggle('is-unavailable', !variant || !variant.available);
        }
      });
    };

    /** @param {(typeof data.variants)[number] | undefined} variant */
    const applyVariant = (variant) => {
      const buttons = section.querySelectorAll('[data-add-button]');
      const labels = section.querySelectorAll('[data-add-label]');
      if (!variant) {
        buttons.forEach((b) => b.setAttribute('disabled', ''));
        labels.forEach((l) => (l.textContent = data.strings.unavailable));
        return;
      }

      if (idInput instanceof HTMLInputElement) idInput.value = String(variant.id);
      for (const price of section.querySelectorAll('[data-product-price]')) {
        price.textContent = formatMoney(variant.price);
        tick(/** @type {HTMLElement} */ (price));
      }

      buttons.forEach((b) => b.toggleAttribute('disabled', !variant.available));
      labels.forEach((l) => (l.textContent = variant.available ? data.strings.addToCart : data.strings.soldOut));

      if (qtyInput) {
        if (variant.max !== null && variant.max > 0) qtyInput.max = String(variant.max);
        else qtyInput.removeAttribute('max');
        clampQuantity();
      }

      for (const fieldset of fieldsets) {
        const checked = /** @type {HTMLInputElement | null} */ (fieldset.querySelector('input:checked'));
        const current = fieldset.querySelector('[data-option-current]');
        if (checked && current) current.textContent = checked.value;
      }

      const url = new URL(window.location.href);
      url.searchParams.set('variant', String(variant.id));
      window.history.replaceState(window.history.state, '', url);

      if (variant.media) {
        const index = slides.findIndex((slide) => Number(slide.dataset.mediaId) === variant.media);
        if (index >= 0) goTo(index);
      }
      markAvailability();
    };

    for (const fieldset of fieldsets) {
      fieldset.addEventListener('change', () => applyVariant(findVariant(selectedOptions())), { signal });
    }
    if (fieldsets.length) {
      const initial = findVariant(selectedOptions());
      markAvailability();
      if (qtyInput && initial?.max) qtyInput.max = String(initial.max);
    } else if (qtyInput && data.variants[0]?.max) {
      qtyInput.max = String(data.variants[0].max);
    }

    // Quantity -----------------------------------------------------------------
    function clampQuantity() {
      if (!qtyInput) return;
      const max = qtyInput.max ? Number(qtyInput.max) : Infinity;
      const value = Math.min(max, Math.max(1, Math.round(Number(qtyInput.value) || 1)));
      qtyInput.value = String(value);
      section.querySelector('[data-qty-step="-1"]')?.toggleAttribute('disabled', value <= 1);
      section.querySelector('[data-qty-step="1"]')?.toggleAttribute('disabled', value >= max);
    }

    for (const step of section.querySelectorAll('[data-qty-step]')) {
      step.addEventListener(
        'click',
        () => {
          if (!qtyInput) return;
          qtyInput.value = String(Number(qtyInput.value || 1) + Number(step.getAttribute('data-qty-step')));
          clampQuantity();
        },
        { signal }
      );
    }
    qtyInput?.addEventListener('change', clampQuantity, { signal });
    clampQuantity();

    // Add to cart feedback -----------------------------------------------------
    if (form) {
      form.addEventListener(
        'fc:cart:added',
        () => {
          const button = section.querySelector('.product__add');
          button?.classList.add('is-added');
          setTimeout(() => button?.classList.remove('is-added'), 1800);
        },
        { signal }
      );
    }

    // Sticky bar (phones) -------------------------------------------------------
    const sticky = section.querySelector('[data-product-sticky]');
    const mainButton = section.querySelector('.product__add');
    if (sticky && mainButton) {
      const observer = new IntersectionObserver(([entry]) => {
        const show = !entry.isIntersecting && entry.boundingClientRect.top < 0;
        sticky.classList.toggle('is-visible', show);
        sticky.setAttribute('aria-hidden', String(!show));
        sticky.querySelector('button')?.setAttribute('tabindex', show ? '0' : '-1');
      });
      observer.observe(mainButton);
      cleanups.push(() => observer.disconnect());
    }

    // Entrance -----------------------------------------------------------------
    if (gsap) {
      const media = gsap.matchMedia();
      media.add('(prefers-reduced-motion: no-preference)', () => {
        const stage = section.querySelector('[data-product-reveal-media]');
        const items = section.querySelectorAll('[data-product-reveal]');
        const timeline = gsap.timeline({ defaults: { ease: 'expo.out' } });
        if (stage) {
          timeline.fromTo(
            stage,
            { clipPath: 'inset(6% 6% 6% 6% round 2.5rem)', scale: 1.04 },
            { clipPath: 'inset(0% 0% 0% 0% round 0rem)', scale: 1, duration: 1.3, clearProps: 'clipPath,transform' },
            0
          );
        }
        timeline.fromTo(items, { y: 32, autoAlpha: 0 }, { y: 0, autoAlpha: 1, duration: 0.9, stagger: 0.07, clearProps: 'transform,opacity,visibility' }, 0.15);
        return () => timeline.kill();
      });
      cleanups.push(() => media.revert());
    }

    return () => cleanups.reverse().forEach((cleanup) => cleanup());
  }

  /** @param {HTMLElement} section */
  function initRecommendations(section) {
    const url = section.dataset.url;
    if (!url || section.dataset.loaded) return undefined;
    let cancelled = false;
    fetch(url)
      .then((response) => response.text())
      .then((html) => {
        if (cancelled) return;
        const next = new DOMParser().parseFromString(html, 'text/html').querySelector('[data-recommendations]');
        if (!next || !next.innerHTML.trim()) return;
        section.innerHTML = next.innerHTML;
        section.dataset.loaded = 'true';
        const cards = section.querySelectorAll('.recommendations__item');
        if (animated() && cards.length && window.ScrollTrigger) {
          gsap.set(cards, { autoAlpha: 0, y: 40 });
          window.ScrollTrigger.batch(cards, {
            start: 'top 90%',
            once: true,
            onEnter: (batch) => gsap.to(batch, { autoAlpha: 1, y: 0, duration: 0.9, ease: 'expo.out', stagger: 0.08 }),
          });
          window.ScrollTrigger.refresh();
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }

  if (motion) {
    motion.register('product', { selector: '[data-product]', init: initProduct });
    motion.register('recommendations', { selector: '[data-recommendations]', init: initRecommendations });
  } else {
    document.querySelectorAll('[data-product]').forEach((el) => el instanceof HTMLElement && initProduct(el));
    document.querySelectorAll('[data-recommendations]').forEach((el) => el instanceof HTMLElement && initRecommendations(el));
  }
})();
