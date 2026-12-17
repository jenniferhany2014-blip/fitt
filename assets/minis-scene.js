/**
 * Cookie Minis scene (snippets/minis-scene.liquid).
 *
 * 1. The pack swings up into place, then shakes as it "bursts".
 * 2. Each mini shoots out of the tear (the mouth) to its spot in the stream, spinning
 *    and growing; x eases out while y eases in, so every mini follows a curved,
 *    gravity-like arc. The farthest minis leave first, so the stream pours.
 * 3. Independently, every mini floats and sways gently forever (on its inner image,
 *    so it never fights the pour).
 *
 * Modes (data-minis-mode): "scroll" scrubs the pour with the scroll (Lenis keeps it
 * smooth); "play" pours once when the scene comes into view, for scenes near the top
 * of a page. Start offsets are function values measured from the layout and
 * re-measured on refresh (invalidateOnRefresh), so resizing keeps the mouth in the
 * right place. Off for reduced motion (live, via gsap.matchMedia), where the scene
 * shows its final state. Rebuilt on theme-editor section reloads by the motion
 * registry.
 */
(() => {
  // Two sections on one page may both load this file.
  if (window.FC?.minisScene) return;
  window.FC = Object.assign(window.FC || {}, { minisScene: true });

  const motion = window.FC.motion;
  const gsap = window.gsap;

  /**
   * Runs inside the caller's gsap.matchMedia context, which reverts all of it.
   * @param {HTMLElement} scene
   */
  function build(scene) {
    const mouth = scene.querySelector('[data-minis-mouth]');
    const pack = scene.querySelector('.minis-scene__pack');
    const minis = /** @type {HTMLElement[]} */ ([...scene.querySelectorAll('[data-minis-piece]')]);
    if (!(mouth instanceof HTMLElement) || !minis.length) return;

    const play = scene.dataset.minisMode === 'play';

    // Offsets from each mini's own spot back to the mouth (both are centred via translate).
    /** @param {HTMLElement} el */
    const dx = (el) => mouth.offsetLeft - el.offsetLeft;
    /** @param {HTMLElement} el */
    const dy = (el) => mouth.offsetTop - el.offsetTop;
    const distance = (/** @type {HTMLElement} */ el) => Math.hypot(dx(el), dy(el));
    const order = [...minis].sort((a, b) => distance(b) - distance(a));

    const timeline = gsap.timeline({
      defaults: { ease: 'none' },
      ...(play
        ? { paused: true }
        : {
            scrollTrigger: {
              trigger: scene,
              start: 'top 88%',
              end: 'bottom 40%',
              scrub: 0.9,
              invalidateOnRefresh: true,
            },
          }),
    });

    if (pack) {
      timeline
        .fromTo(
          pack,
          { yPercent: 28, rotation: -14, autoAlpha: 0, transformOrigin: '50% 100%' },
          { yPercent: 0, rotation: 0, autoAlpha: 1, duration: 0.3, ease: 'power3.out' },
          0
        )
        .to(pack, { keyframes: { rotation: [0, 3.5, -2.5, 1.2, 0] }, duration: 0.22, ease: 'none' }, 0.26);
    }

    order.forEach((mini, index) => {
      const start = 0.28 + index * 0.03;
      const spin = (index % 2 ? 1 : -1) * (160 + (index % 5) * 45);
      timeline
        .fromTo(
          mini,
          { x: () => dx(mini), scale: 0.15, rotation: spin, autoAlpha: 0 },
          { x: 0, scale: 1, rotation: 0, autoAlpha: 1, duration: 0.55, ease: 'power2.out', immediateRender: true },
          start
        )
        .fromTo(mini, { y: () => dy(mini) }, { y: 0, duration: 0.55, ease: 'power1.in', immediateRender: true }, start);
    });

    if (play) {
      // About 2 seconds in all, once the scene is mostly on screen.
      timeline.timeScale(0.8);
      window.ScrollTrigger.create({
        trigger: scene,
        start: 'top 85%',
        once: true,
        onEnter: () => timeline.play(),
      });
    }

    // Gentle idle float, independent of the pour.
    minis.forEach((mini, index) => {
      const image = mini.querySelector('.minis-scene__mini-image');
      if (!image) return;
      gsap.to(image, {
        y: index % 2 ? 7 : -7,
        rotation: index % 3 ? 5 : -5,
        duration: 2.2 + (index % 4) * 0.45,
        ease: 'sine.inOut',
        yoyo: true,
        repeat: -1,
        delay: (index % 6) * 0.25,
      });
    });
  }

  /** @param {HTMLElement} scene */
  function init(scene) {
    if (!gsap || !window.ScrollTrigger) {
      scene.classList.add('is-ready');
      return undefined;
    }
    const media = gsap.matchMedia();
    media.add('(prefers-reduced-motion: no-preference)', () => build(scene));
    // The starting states are set (immediateRender), so the CSS hold can go.
    scene.classList.add('is-ready');
    return () => {
      media.revert();
      scene.classList.remove('is-ready');
    };
  }

  if (motion) {
    motion.register('minis-scene', { selector: '[data-minis-scene]', init });
  } else {
    for (const scene of document.querySelectorAll('[data-minis-scene]')) {
      if (scene instanceof HTMLElement) init(scene);
    }
  }
})();
