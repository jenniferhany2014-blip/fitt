
/**
 * FitCrumble Intro Loader
 *
 * Cravings sequence:
 * 1. Piping animation and "Fresh crémeux… coming your way"
 *    are handled by intro.liquid.
 * 2. "THE CRAVING IS HERE" and the opened-box image appear.
 * 3. The intro fades away directly to the homepage.
 *
 * The existing animated FitCrumble logo is skipped in cravings mode.
 */

(() => {
  const HARD_CAP_MS = 3000;
  const SEEN_KEY = 'fc-intro-seen';

  const root = document.documentElement;
  const gsap = window.gsap;
  const motion = window.FC?.motion;
  const designMode = root.hasAttribute('data-design-mode');

  const reduceQuery = window.matchMedia(
    '(prefers-reduced-motion: reduce)'
  );

  const controllers = new WeakMap();

  const wait = (ms) =>
    new Promise((resolve) => setTimeout(resolve, ms));

  const fontsReady = () =>
    document.fonts
      ? document.fonts.ready.catch(() => {})
      : Promise.resolve();

  /**
   * Wait until the homepage hero media is ready.
   */
  function heroMediaReady() {
    const media = document.querySelector(
      '[data-hero-media] video, [data-hero-media] img'
    );

    if (!media) return Promise.resolve();

    if (media instanceof HTMLVideoElement) {
      if (media.readyState >= 2) return Promise.resolve();

      return new Promise((resolve) => {
        media.addEventListener('loadeddata', resolve, {
          once: true
        });

        media.addEventListener('error', resolve, {
          once: true
        });
      });
    }

    if (!(media instanceof HTMLImageElement)) {
      return Promise.resolve();
    }

    const loaded = media.complete
      ? Promise.resolve()
      : new Promise((resolve) => {
          media.addEventListener('load', resolve, {
            once: true
          });

          media.addEventListener('error', resolve, {
            once: true
          });
        });

    return loaded
      .then(() => media.decode?.())
      .catch(() => {});
  }

  /**
   * Wait until the intro picture is loaded.
   */
  function introImageReady(introImage) {
    if (!introImage) return Promise.resolve();

    const image = introImage.querySelector('img');

    if (!image) return Promise.resolve();

    const loaded = image.complete
      ? Promise.resolve()
      : new Promise((resolve) => {
          image.addEventListener('load', resolve, {
            once: true
          });

          image.addEventListener('error', resolve, {
            once: true
          });
        });

    return loaded
      .then(() => image.decode?.())
      .catch(() => {});
  }

  /**
   * Keep keyboard and screen-reader focus out of the hidden page.
   */
  function setPageInert(intro, inert) {
    for (const el of document.querySelectorAll(
      '.shopify-section, .skip-link'
    )) {
      if (el instanceof HTMLElement && !el.contains(intro)) {
        el.inert = inert;
      }
    }
  }

  /**
   * Deterministic tilt for each letter.
   */
  const tiltFor = (index) =>
    ((index * 47) % 50) - 25;

  /**
   * Main intro controller.
   */
  function play(intro, { force = false } = {}) {
    const letters = [
      ...intro.querySelectorAll('[data-intro-letter]')
    ];

    const accents = letters.filter((letter) =>
      letter.classList.contains('intro__letter--accent')
    );

    const minMs =
      Math.max(0, Number(intro.dataset.min) || 1.2) * 1000;

    const introImage = intro.querySelector('[data-intro-image]');

    const imageDuration = introImage
      ? Math.max(
          0,
          Number(intro.dataset.imageDuration) || 2
        ) * 1000
      : 0;

    const reduced = reduceQuery.matches;

    const animated =
      Boolean(gsap) && !reduced && letters.length > 0;

    const cravingsMode =
      intro.dataset.introMode === 'cravings';

    const abort = new AbortController();

    let phase = 'entering';
    let ready = false;
    let entranceDone = false;

    let failsafeTimer = 0;
    let wave = null;

    const tweens = [];

    const controller = {
      skip,
      destroy
    };

    if (animated) {
      gsap.killTweensOf([intro, ...letters]);

      gsap.set(intro, {
        opacity: 1
      });

      gsap.set(letters, {
        opacity: 0,
        clearProps: 'transform'
      });
    }

    intro.hidden = false;
    intro.classList.remove('is-fading');
    intro.classList.add('is-controlled');

    root.classList.remove(
      'intro-skip',
      'intro-exiting'
    );

    root.classList.add('intro-active');

    if (motion) {
      motion.introPending = true;
    }

    motion?.lenis?.stop();

    setPageInert(intro, true);

    // Escape key skips the intro.
    document.addEventListener(
      'keydown',
      (event) => {
        if (event.key === 'Escape') {
          skip();
        }
      },
      {
        signal: abort.signal
      }
    );

    // Last-resort exit if something stalls.
    failsafeTimer = window.setTimeout(
      () => exit(true),
      HARD_CAP_MS + 6000 + imageDuration
    );

    // Wait for fonts, homepage media and minimum duration.
    const minimum = reduced
      ? Math.min(minMs, 600)
      : minMs;

    Promise.race([
      Promise.all([
        fontsReady(),
        heroMediaReady(),
        wait(minimum)
      ]),
      wait(HARD_CAP_MS)
    ]).then(() => {
      ready = true;
      maybeExit();
    });

    /**
     * Start the next stage after the box image has been visible.
     */
    function startNextStage() {
      if (phase !== 'entering') return;

      if (cravingsMode) {
        // Do not show the FitCrumble animated logo.
        // Keep the headline and opened box visible until
        // the selected image duration has elapsed.
        entranceDone = true;
        maybeExit();
        return;
      }

      // Standard intro behaviour.
      if (introImage) {
        intro.classList.add('image-finished');
      }

      if (animated) {
        const entrance = buildEntrance();

        entrance.call(
          () => {
            entranceDone = true;

            if (!maybeExit()) {
              startWave();
            }
          },
          undefined,
          Math.max(0, entrance.duration() - 0.3)
        );

        tweens.push(entrance);
      } else {
        entranceDone = true;
        maybeExit();
      }
    }

    /**
     * Keep the opened box visible for the selected duration.
     */
    if (introImage && imageDuration > 0) {
      introImageReady(introImage).then(() => {
        if (phase !== 'entering') return;

        window.setTimeout(
          startNextStage,
          imageDuration
        );
      });
    } else {
      startNextStage();
    }

    /**
     * Build the existing FitCrumble letter animation.
     * This is retained for standard intro mode only.
     */
    function buildEntrance() {
      const timeline = gsap.timeline();

      letters.forEach((letter, index) => {
        const at = index * 0.05;

        timeline
          .fromTo(
            letter,
            {
              opacity: 0,
              yPercent: -140,
              rotation: tiltFor(index),
              scaleX: 0.8,
              scaleY: 1.25
            },
            {
              opacity: 1,
              yPercent: 0,
              rotation: 0,
              scaleX: 1,
              scaleY: 1,
              duration: 0.4,
              ease: 'power2.in'
            },
            at
          )

          .to(
            letter,
            {
              scaleX: 1.18,
              scaleY: 0.78,
              duration: 0.08,
              ease: 'power1.out'
            },
            at + 0.4
          )

          .to(
            letter,
            {
              scaleX: 1,
              scaleY: 1,
              duration: 0.5,
              ease: 'elastic.out(1, 0.35)'
            },
            at + 0.48
          );
      });

      // The inner capital B gets an extra hop.
      if (accents.length) {
        timeline.to(
          accents,
          {
            keyframes: [
              {
                yPercent: -55,
                scaleX: 0.92,
                scaleY: 1.12,
                duration: 0.25,
                ease: 'power2.out'
              },
              {
                yPercent: 0,
                scaleX: 1,
                scaleY: 1,
                duration: 0.25,
                ease: 'power2.in'
              },
              {
                scaleX: 1.15,
                scaleY: 0.82,
                duration: 0.07,
                ease: 'power1.out'
              },
              {
                scaleX: 1,
                scaleY: 1,
                duration: 0.4,
                ease: 'elastic.out(1, 0.4)'
              }
            ]
          },
          '-=0.5'
        );
      }

      return timeline;
    }

    /**
     * Gentle letter wave while the page finishes loading.
     */
    function startWave() {
      if (phase !== 'entering' || !animated) return;

      wave = gsap.to(letters, {
        yPercent: -9,

        rotation: (index) =>
          index % 2 ? 3 : -3,

        duration: 0.5,
        ease: 'sine.inOut',

        stagger: {
          each: 0.07,
          repeat: -1,
          yoyo: true
        }
      });
    }

    /**
     * Check if both the intro stage and homepage are ready.
     */
    function maybeExit() {
      if (
        phase !== 'entering' ||
        !ready ||
        !entranceDone
      ) {
        return false;
      }

      exit();

      return true;
    }

    /**
     * Fade out the intro and reveal the homepage.
     */
    function exit(fast = false) {
      if (phase !== 'entering') return;

      phase = 'exiting';

      window.clearTimeout(failsafeTimer);

      killTweens();

      const overlayDuration = fast ? 0.3 : 0.8;

      root.classList.add('intro-exiting');

      document.dispatchEvent(
        new CustomEvent('fc:intro:exit', {
          detail: {
            duration: overlayDuration
          }
        })
      );

      intro.classList.add('is-fading');

      window.setTimeout(finish, fast ? 350 : 850);
    }

    /**
     * Skip intro.
     */
    function skip() {
      ready = true;
      entranceDone = true;

      exit(true);
    }

    /**
     * Finish and unlock the homepage.
     */
    function finish() {
      if (phase === 'done') return;

      phase = 'done';

      killTweens();

      window.clearTimeout(failsafeTimer);

      abort.abort();

      intro.hidden = true;

      intro.classList.remove('is-fading');

      if (gsap) {
        gsap.set(intro, {
          clearProps: 'opacity,visibility'
        });

        gsap.set(letters, {
          clearProps: 'opacity,transform'
        });
      }

      setPageInert(intro, false);

      root.classList.remove(
        'intro-active',
        'intro-exiting'
      );

      try {
        sessionStorage.setItem(SEEN_KEY, '1');
      } catch (error) {
        // Storage may be unavailable.
      }

      if (motion) {
        motion.introPending = false;
      }

      motion?.lenis?.start();

      document.dispatchEvent(
        new CustomEvent('fc:intro:done')
      );
    }

    /**
     * Stop all animations.
     */
    function killTweens() {
      wave?.kill();

      wave = null;

      for (const tween of tweens.splice(0)) {
        tween.kill();
      }
    }

    /**
     * Theme editor cleanup.
     */
    function destroy() {
      if (phase === 'done') return;

      phase = 'done';

      killTweens();

      window.clearTimeout(failsafeTimer);

      abort.abort();

      setPageInert(intro, false);

      root.classList.remove(
        'intro-active',
        'intro-exiting'
      );

      if (motion) {
        motion.introPending = false;
      }

      motion?.lenis?.start();
    }

    return controller;
  }

  // --------------------------------------------------
  // Mounting
  // --------------------------------------------------

  let booted = false;

  function init(intro) {
    if (designMode && !booted) {
      intro.hidden = true;

      return () =>
        controllers.get(intro)?.destroy();
    }

    if (
      !designMode &&
      root.classList.contains('intro-skip')
    ) {
      intro.hidden = true;

      return undefined;
    }

    const controller = play(intro, {
      force: designMode
    });

    controllers.set(intro, controller);

    return () => controller.destroy();
  }

  if (motion) {
    motion.register('intro', {
      selector: '[data-intro]',
      init
    });
  } else {
    for (const intro of document.querySelectorAll(
      '[data-intro]'
    )) {
      if (intro instanceof HTMLElement) {
        init(intro);
      }
    }
  }

  booted = true;

  // --------------------------------------------------
  // Shopify theme editor support
  // --------------------------------------------------

  if (designMode) {
    const introIn = (event) =>
      event.target instanceof Element
        ? event.target.querySelector('[data-intro]')
        : null;

    document.addEventListener(
      'shopify:section:select',
      (event) => {
        const intro = introIn(event);

        if (!(intro instanceof HTMLElement)) return;

        controllers.get(intro)?.destroy();

        controllers.set(
          intro,
          play(intro, {
            force: true
          })
        );
      }
    );

    document.addEventListener(
      'shopify:section:deselect',
      (event) => {
        const intro = introIn(event);

        if (intro instanceof HTMLElement) {
          controllers.get(intro)?.skip();
        }
      }
    );
  }

  // --------------------------------------------------
  // Back / forward browser cache support
  // --------------------------------------------------

  window.addEventListener('pageshow', (event) => {
    if (!event.persisted) return;

    for (const intro of document.querySelectorAll(
      '[data-intro]'
    )) {
      if (!(intro instanceof HTMLElement)) continue;

      controllers.get(intro)?.destroy();

      intro.hidden = true;
    }

    root.classList.remove(
      'intro-active',
      'intro-exiting'
    );
  });

})();
