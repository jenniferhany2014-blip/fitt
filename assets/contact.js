/**
 * Contact section (sections/contact.liquid).
 *
 * - Scroll reveal (setting "Animate on scroll"): when the section is 70% up the
 *   screen, the eyebrow fades up, each heading word rises out of its own mask, the
 *   Old Rose underline draws under the italic word, the detail rows slide in with
 *   their icons popping, and the form card lifts in with its fields following.
 * - The Cookie Minis scene is animated by assets/minis-scene.js.
 * - Nothing is hidden before this script runs, and everything is off for reduced
 *   motion (live, via gsap.matchMedia). Rebuilt on theme-editor section reloads by
 *   the motion registry.
 */
(() => {
  const motion = window.FC?.motion;
  const gsap = window.gsap;

  /** @param {HTMLElement} section */
  function init(section) {
    const ScrollTrigger = window.ScrollTrigger;
    if (!gsap || !ScrollTrigger) return undefined;

    const media = gsap.matchMedia();
    media.add('(prefers-reduced-motion: no-preference)', () => {
      if (!section.hasAttribute('data-animate-contact')) return undefined;

      /** @param {string} selector */
      const all = (selector) => /** @type {HTMLElement[]} */ ([...section.querySelectorAll(selector)]);
      const heading = section.querySelector('[data-contact-heading]');
      const words = heading instanceof HTMLElement && motion ? motion.splitWords(heading) : [];
      const fades = all('[data-contact-fade]');
      const rows = all('[data-contact-item]');
      const icons = all('[data-contact-item] .contact__icon, [data-contact-pop]');
      const card = section.querySelector('[data-contact-card]');
      const fields = all('[data-contact-card] [data-contact-field]');

      section.classList.add('is-armed');
      gsap.set(fades, { autoAlpha: 0, y: 24 });
      gsap.set(words, { yPercent: 110, rotation: 6, transformOrigin: '0% 100%' });
      gsap.set(rows, { autoAlpha: 0, x: -36 });
      gsap.set(icons, { scale: 0.4, rotation: -90 });
      if (card) gsap.set(card, { autoAlpha: 0, y: 90, rotation: 2.5, transformOrigin: '50% 100%' });
      gsap.set(fields, { autoAlpha: 0, y: 28 });

      const timeline = gsap.timeline({
        paused: true,
        defaults: { ease: 'expo.out' },
        onComplete: () => section.classList.add('is-revealed'),
      });

      timeline
        .to(fades.slice(0, 1), { autoAlpha: 1, y: 0, duration: 0.8 }, 0)
        .to(words, { yPercent: 0, rotation: 0, duration: 1.1, stagger: 0.07 }, 0.1)
        .add(() => section.classList.add('is-revealed'), 0.75)
        .to(fades.slice(1), { autoAlpha: 1, y: 0, duration: 0.9, stagger: 0.12 }, 0.45)
        .to(rows, { autoAlpha: 1, x: 0, duration: 0.9, stagger: 0.09 }, 0.55)
        .to(icons, { scale: 1, rotation: 0, duration: 0.9, ease: 'back.out(2.2)', stagger: 0.07 }, 0.6);

      if (card) {
        timeline
          .to(card, { autoAlpha: 1, y: 0, rotation: 0, duration: 1.3 }, 0.3)
          .to(fields, { autoAlpha: 1, y: 0, duration: 0.8, stagger: 0.07 }, 0.6);
      }

      ScrollTrigger.create({
        trigger: section,
        start: 'top 70%',
        once: true,
        onEnter: () => timeline.play(),
      });

      return () => {
        timeline.kill();
        section.classList.remove('is-armed', 'is-revealed');
      };
    });

    return () => media.revert();
  }

  if (motion) {
    motion.register('contact', { selector: '[data-contact]', init });
  } else {
    for (const section of document.querySelectorAll('[data-contact]')) {
      if (section instanceof HTMLElement) init(section);
    }
  }
})();
