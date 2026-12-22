/**
 * Hero (sections/hero.liquid). Two independent effects:
 *
 * 1. Crumble loop: italic heading words (e.g. "crumble") drop and tilt like crumbs,
 *    then spring back, every few seconds. Starts after the intro, pauses off-screen.
 *    Screen readers get the plain word; the split letters are aria-hidden.
 * 2. Cookie roll-in: ScrollTrigger pins the hero and scrubs the decorative cookie
 *    from the hero's bottom-left corner (centred on it, a quarter visible, rotated
 *    -360°) into its final CSS position. An optional second cookie starts on the
 *    bottom-right corner (+360°); they cross paths and end side by side (cookie 2 to
 *    the left of cookie 1) with a gap, not touching. Offsets come from
 *    offsetLeft/offsetTop as function values, recalculated on every refresh
 *    (invalidateOnRefresh).
 *    A brand stage (logo text + tagline, centred) lifts away as the roll begins.
 *    Kinetic text (optional) rides the same scrubbed timeline: the heading and text
 *    start hidden and are revealed word by word (spin, scale, blur → crisp) while the
 *    cookie rolls in; button blocks ("Build your box") switch on instantly, without
 *    animation, once the brand stage has lifted away.
 *
 * Both respect prefers-reduced-motion (live, via gsap.matchMedia for the cookie) and
 * are torn down / rebuilt on theme-editor section reloads by the motion registry.
 */
(() => {
  const motion = window.FC?.motion;
  const gsap = window.gsap;

  /**
   * Splits an <em> into letter spans once and returns the letters.
   * @param {HTMLElement} em
   */
  function split(em) {
    if (!em.dataset.split) {
      const text = em.textContent || '';
      const label = document.createElement('span');
      label.className = 'visually-hidden';
      label.textContent = text;
      const visual = document.createElement('span');
      visual.setAttribute('aria-hidden', 'true');
      // Letters are grouped per word (kept on one line); spaces between words can still wrap.
      text.split(/(\s+)/).forEach((part) => {
        if (!part) return;
        if (!part.trim()) {
          visual.append(document.createTextNode(part));
          return;
        }
        const word = document.createElement('span');
        word.className = 'hero__word';
        for (const char of part) {
          const letter = document.createElement('span');
          letter.className = 'hero__letter';
          letter.textContent = char;
          word.append(letter);
        }
        visual.append(word);
      });
      em.replaceChildren(label, visual);
      em.dataset.split = 'true';
    }
    return /** @type {HTMLElement[]} */ ([...em.querySelectorAll('.hero__letter')]);
  }

  /** @param {HTMLElement} em */
  function unsplit(em) {
    if (!em.dataset.split) return;
    em.textContent = em.querySelector('.visually-hidden')?.textContent ?? em.textContent;
    delete em.dataset.split;
  }

  /** @param {HTMLElement} hero */
  function setupCrumble(hero) {
    if (!gsap || !hero.hasAttribute('data-animate-emphasis')) return undefined;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return undefined;

    const words = /** @type {HTMLElement[]} */ ([...hero.querySelectorAll('.heading em')]);
    if (!words.length) return undefined;

    const letters = words.flatMap(split);
    const abort = new AbortController();
    let started = false;
    let visible = true;

    // Deterministic tilt per letter (−12° … 12°); the order letters fall in is random.
    const tilt = (/** @type {number} */ index) => ((index * 37) % 24) - 12;

    const timeline = gsap.timeline({ paused: true, repeat: -1, repeatDelay: 2.4 });
    timeline
      .to(letters, {
        yPercent: 22,
        rotation: tilt,
        duration: 0.28,
        ease: 'power2.in',
        stagger: { each: 0.05, from: 'random' },
      })
      .to(
        letters,
        {
          yPercent: 0,
          rotation: 0,
          duration: 0.9,
          ease: 'elastic.out(1, 0.35)',
          stagger: { each: 0.05, from: 'random' },
        },
        '>-0.05'
      );

    /** @type {any} */
    let delayed = null;
    // True once the start delay has elapsed. (A delayedCall still waiting reports
    // isActive() === false, so it can't be used to tell "waiting" from "finished".)
    let ready = false;
    /** @param {number} delay seconds to wait so the hero's entrance has finished first */
    const start = (delay) => {
      if (started) return;
      started = true;
      delayed = gsap.delayedCall(delay, () => {
        ready = true;
        if (visible) timeline.play();
      });
    };

    // Pause while the hero is off-screen; resume when it's back (only after the start delay).
    const observer = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      if (!ready) return;
      if (visible) timeline.play();
      else timeline.pause();
    });
    observer.observe(hero);

    if (motion?.introPending) {
      // The entrance starts under the intro's fade-out and finishes ~1.2s after "done".
      document.addEventListener('fc:intro:done', () => start(1.8), { once: true, signal: abort.signal });
    } else {
      // No intro (e.g. second visit this session): the entrance starts now and takes ~1.6s.
      start(2);
    }

    return () => {
      abort.abort();
      observer.disconnect();
      delayed?.kill();
      timeline.kill();
      gsap.set(letters, { clearProps: 'transform' });
      words.forEach(unsplit);
    };
  }

  /** @param {HTMLElement} hero */
  function setupCookieScroll(hero) {
    const cookies = /** @type {HTMLElement[]} */ ([...hero.querySelectorAll('[data-hero-cookie]')]);
    const cookie = cookies[0];
    const ScrollTrigger = window.ScrollTrigger;
    if (!cookie || !gsap || !ScrollTrigger || !hero.hasAttribute('data-cookie-scroll')) {
      return undefined;
    }

    const pinTarget = hero.closest('.shopify-section') || hero;
    const kinetic = hero.hasAttribute('data-kinetic-text');
    const media = gsap.matchMedia();

    // Rebuilt when crossing the layout breakpoint, so word positions stay accurate.
    media.add(
      {
        motionOk: '(prefers-reduced-motion: no-preference)',
        wide: '(min-width: 1100px)',
      },
      (context) => {
        if (!context.conditions?.motionOk) return undefined;

        const abort = new AbortController();
        const textEls = kinetic
          ? /** @type {HTMLElement[]} */ ([...hero.querySelectorAll('.hero__content .heading, .hero__content .text')])
          : [];
        const originals = textEls.map((el) => /** @type {[HTMLElement, string]} */ ([el, el.innerHTML]));

        const timeline = gsap.timeline({
          defaults: { ease: 'none' },
          scrollTrigger: {
            // Pin the section wrapper: pinning the hero itself would wrap it in a
            // pin-spacer and break its full-width placement in the section grid.
            trigger: pinTarget,
            start: 'top top',
            end: '+=100%',
            pin: pinTarget,
            scrub: true,
            invalidateOnRefresh: true,
            anticipatePin: 1,
          },
        });

        // Keep total timeline length at 1.0 so 0.7 → 1.0 acts as a settled hold zone.
        timeline.to({}, { duration: 1 }, 0);

        // Each cookie starts centred on its corner (a quarter visible): the left one
        // spins -360° → 0°, the right one +360° → 0°, so they roll toward each other
        // and cross paths into their final side-by-side spots. Finishes at 0.7 so there
        // is a clean hold (0.7 → 1.0) where both cookies sit separated alongside the
        // headline and buttons before the next section scrolls up.
        for (const item of cookies) {
          const fromRight = item.dataset.fromCorner === 'right';
          timeline.fromTo(
            item,
            {
              x: () =>
                fromRight
                  ? hero.offsetWidth - (item.offsetLeft + item.offsetWidth / 2)
                  : -(item.offsetLeft + item.offsetWidth / 2),
              y: () => hero.offsetHeight - (item.offsetTop + item.offsetHeight / 2),
              rotation: fromRight ? 360 : -360,
            },
            { x: 0, y: 0, rotation: 0, duration: 0.7 },
            0
          );
        }

        // Cravings heading, piping bag and opened box lift and fade away during the first part of the roll
        // (matching the zip theme's brand-stage exit). Scrolling back up smoothly brings them back.
        const cravings = /** @type {HTMLElement | null} */ (hero.querySelector('.hero__cravings'));
        if (cravings) {
          timeline.to(
            cravings,
            { autoAlpha: 0, yPercent: -18, scale: 0.92, filter: 'blur(6px)', duration: 0.25, ease: 'power1.in' },
            0
          );
          cravings.classList.add('is-animated');
          hero.classList.add('is-stage-ready');
        }

        // Reveal the kinetic text once the cravings showcase has mostly faded away.
        if (textEls.length) addKineticText(hero, cookie, timeline, textEls, cravings ? 0.22 : 0.06);

        // Reveal both buttons smoothly right as the cravings showcase clears, well before
        // the next section rises over the hero.
        const buttons = kinetic ? /** @type {HTMLElement[]} */ ([...hero.querySelectorAll('.hero__content .button')]) : [];
        if (buttons.length) {
          timeline.fromTo(
            buttons,
            { autoAlpha: 0, y: 12 },
            { autoAlpha: 1, y: 0, duration: 0.16, ease: 'power2.out', stagger: 0.04 },
            cravings ? 0.34 : 0.05
          );
          hero.classList.add('is-kinetic-ready');
        }

        // Refresh measurements if hero images finish decoding after initial mount.
        for (const img of hero.querySelectorAll('.hero__opened-box, .hero__cookie-image')) {
          if (img instanceof HTMLImageElement && !img.complete) {
            img.addEventListener('load', () => ScrollTrigger.refresh(), { once: true, signal: abort.signal });
          }
        }

        for (const item of cookies) item.classList.add('is-animated');
        return () => {
          abort.abort();
          cravings?.classList.remove('is-animated');
          for (const item of cookies) item.classList.remove('is-animated');
          hero.classList.remove('is-kinetic-ready', 'is-stage-ready');
          gsap.set([cravings, ...cookies, ...buttons].filter(Boolean), {
            clearProps: 'transform,opacity,visibility,filter',
          });
          for (const [el, html] of originals) el.innerHTML = html;
        };
      }
    );

    return () => media.revert();
  }

  /**
   * Wraps each word of an element in an inline-block span (spaces stay as text, so
   * wrapping and screen-reader text are unchanged). An <em> (e.g. the crumbling
   * "crumble") moves as one word.
   * @param {HTMLElement} el
   */
  function splitWords(el) {
    /** @type {HTMLElement[]} */
    const words = [];
    /** @param {Node} node */
    const walk = (node) => {
      for (const child of [...node.childNodes]) {
        if (child.nodeType === Node.TEXT_NODE) {
          const fragment = document.createDocumentFragment();
          for (const part of (child.textContent || '').split(/(\s+)/)) {
            if (!part) continue;
            if (!part.trim()) {
              fragment.append(part);
              continue;
            }
            const word = document.createElement('span');
            word.className = 'hero__kword';
            word.textContent = part;
            fragment.append(word);
            words.push(word);
          }
          child.replaceWith(fragment);
        } else if (child instanceof HTMLElement) {
          if (child.matches('em')) {
            child.classList.add('hero__kword');
            words.push(child);
          } else {
            walk(child);
          }
        }
      }
    };
    walk(el);
    return words;
  }

  /**
   * Kinetic text reveal: the heading and text start hidden and appear word by word,
   * in reading order, while the cookie rolls in (scroll progress `first` → 0.9). Each
   * word flies up from below, spinning, scaling up and un-blurring, with a springy
   * finish; heading words move more boldly than text words. Scrolling back up
   * reverses it. `is-kinetic-ready` lifts the CSS pre-hide once the words exist.
   * @param {HTMLElement} hero
   * @param {HTMLElement} cookie
   * @param {any} timeline the scroll-scrubbed timeline (0 → 1 = cookie start → final spot)
   * @param {HTMLElement[]} textEls
   * @param {number} [first] timeline position where the first word starts
   */
  function addKineticText(hero, cookie, timeline, textEls, first = 0.06) {
    /** @type {{ word: HTMLElement, isHeading: boolean }[]} */
    const words = [];
    textEls.forEach((el) => {
      const isHeading = el.classList.contains('heading');
      for (const word of splitWords(el)) words.push({ word, isHeading });
    });
    if (!words.length) return;

    const last = 0.68;
    const duration = 0.14;
    const step = words.length > 1 ? (last - duration - first) / (words.length - 1) : 0;

    words.forEach(({ word, isHeading }, index) => {
      const direction = index % 2 ? 1 : -1;
      timeline.fromTo(
        word,
        {
          autoAlpha: 0,
          yPercent: isHeading ? 140 : 110,
          rotation: direction * (isHeading ? 22 : 10),
          scale: isHeading ? 0.4 : 0.7,
          filter: `blur(${isHeading ? 10 : 6}px)`,
        },
        {
          autoAlpha: 1,
          yPercent: 0,
          rotation: 0,
          scale: 1,
          filter: 'blur(0px)',
          duration,
          ease: 'back.out(2.2)',
        },
        first + index * step
      );
    });

    hero.classList.add('is-kinetic-ready');
  }

  /** @param {HTMLElement} hero */
  function init(hero) {
    const cleanups = [setupCrumble(hero), setupCookieScroll(hero)].filter(Boolean);
    return () => {
      // Reverse order: the word split (cookie scroll) is undone before the letter split.
      for (const cleanup of cleanups.reverse()) cleanup?.();
    };
  }

  if (motion) {
    motion.register('hero', { selector: '[data-hero]', init });
  } else {
    for (const hero of document.querySelectorAll('[data-hero]')) {
      if (hero instanceof HTMLElement) init(hero);
    }
  }
})();