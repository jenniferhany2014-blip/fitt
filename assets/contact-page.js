/**
 * Contact page (sections/contact-page.liquid).
 *
 * Entrance (setting "Animate the page"):
 * - on load, the eyebrow fades up, each heading word rises out of its own mask, the
 *   Old Rose underline draws under the italic word, and the intro text follows;
 * - the contact cards pop in with a small tilt that springs straight, their icons
 *   spinning in;
 * - as they scroll into view, the form card lifts in with its fields following, and
 *   the info cards slide in.
 *
 * The section's CSS holds these parts hidden until this script marks it ready, with a
 * 2.5 s failsafe; when the script arrives after that (a slow first load), it leaves
 * the page as it is. Off for reduced motion (live, via gsap.matchMedia). Rebuilt on
 * theme-editor section reloads by the motion registry.
 */
(() => {
  const motion = window.FC?.motion;
  const gsap = window.gsap;
  // On the first load only: past the CSS failsafe, the content is already visible.
  let firstRun = true;
  const lateStart = performance.now() > 2300;

  /** @param {HTMLElement} section */
  function init(section) {
    const ScrollTrigger = window.ScrollTrigger;
    const tooLate = firstRun && lateStart;
    firstRun = false;

    if (!gsap || !ScrollTrigger || !motion || tooLate || !section.hasAttribute('data-animate-page')) {
      section.classList.add('is-ready');
      return undefined;
    }

    const media = gsap.matchMedia();
    media.add('(prefers-reduced-motion: no-preference)', () => {
      /** @param {string} selector */
      const all = (selector) => /** @type {HTMLElement[]} */ ([...section.querySelectorAll(selector)]);
      const heading = section.querySelector('[data-cpage-heading]');
      const words = heading instanceof HTMLElement ? motion.splitWords(heading) : [];
      const fades = all('[data-cpage-fade]');
      const channels = all('[data-cpage-channel]');
      const icons = all('[data-cpage-channel] .cpage__icon');
      const card = section.querySelector('[data-cpage-card]');
      const fields = all('[data-cpage-card] [data-contact-field]');
      const infos = all('[data-cpage-info]');

      section.classList.add('is-armed');
      gsap.set(fades, { autoAlpha: 0, y: 24 });
      gsap.set(words, { yPercent: 110, rotation: 6, transformOrigin: '0% 100%' });
      channels.forEach((channel, index) => {
        gsap.set(channel, { autoAlpha: 0, y: 48, scale: 0.94, rotation: index % 2 ? 3 : -3 });
      });
      gsap.set(icons, { scale: 0.4, rotation: -90 });
      if (card) gsap.set(card, { autoAlpha: 0, y: 90, rotation: 2.5, transformOrigin: '50% 100%' });
      gsap.set(fields, { autoAlpha: 0, y: 28 });
      gsap.set(infos, { autoAlpha: 0, x: 40 });

      // Starting states are set, so the CSS hold can go without a flash.
      section.classList.add('is-ready');

      const head = gsap.timeline({
        defaults: { ease: 'expo.out' },
        delay: 0.05,
        onComplete: () => section.classList.add('is-revealed'),
      });
      head
        .to(fades.slice(0, 1), { autoAlpha: 1, y: 0, duration: 0.8 }, 0)
        .to(words, { yPercent: 0, rotation: 0, duration: 1.1, stagger: 0.07 }, 0.1)
        .add(() => section.classList.add('is-revealed'), 0.7)
        .to(fades.slice(1), { autoAlpha: 1, y: 0, duration: 0.9, stagger: 0.12 }, 0.4);

      // Cards already on screen wait for the heading a little; later ones don't.
      let firstBatch = true;
      ScrollTrigger.batch(channels, {
        start: 'top 95%',
        once: true,
        onEnter: (batch) => {
          const delay = firstBatch ? 0.35 : 0;
          firstBatch = false;
          gsap.to(batch, {
            autoAlpha: 1,
            y: 0,
            scale: 1,
            rotation: 0,
            duration: 1,
            ease: 'back.out(1.5)',
            stagger: 0.08,
            delay,
            overwrite: true,
          });
          const batchIcons = batch.map((channel) => channel.querySelector('.cpage__icon')).filter(Boolean);
          gsap.to(batchIcons, {
            scale: 1,
            rotation: 0,
            duration: 0.9,
            ease: 'back.out(2.2)',
            stagger: 0.08,
            delay: delay + 0.15,
          });
        },
      });

      if (card) {
        const lift = gsap.timeline({ paused: true, defaults: { ease: 'expo.out' } });
        lift
          .to(card, { autoAlpha: 1, y: 0, rotation: 0, duration: 1.3 }, 0)
          .to(fields, { autoAlpha: 1, y: 0, duration: 0.8, stagger: 0.07 }, 0.3);
        ScrollTrigger.create({ trigger: card, start: 'top 88%', once: true, onEnter: () => lift.play() });
      }

      ScrollTrigger.batch(infos, {
        start: 'top 92%',
        once: true,
        onEnter: (batch) =>
          gsap.to(batch, { autoAlpha: 1, x: 0, duration: 0.9, ease: 'expo.out', stagger: 0.1, delay: 0.2, overwrite: true }),
      });

      return () => section.classList.remove('is-armed', 'is-revealed');
    });

    // Reduced motion: nothing animates, so show everything now.
    section.classList.add('is-ready');

    return () => {
      media.revert();
      section.classList.remove('is-ready');
    };
  }

  if (motion) {
    motion.register('contact-page', { selector: '[data-contact-page]', init });
  } else {
    for (const section of document.querySelectorAll('[data-contact-page]')) {
      if (section instanceof HTMLElement) section.classList.add('is-ready');
    }
  }
})();
