/**
 * Box builder (sections/box-builder.liquid).
 *
 * State: the chosen flavor variant ids in the order they were added (one entry per
 * cookie). From that it renders the slots, the counters, the summary, the total and
 * the add buttons.
 *
 * Motion (GSAP, off for reduced motion):
 * - + with a cookie cutout (card `data-cookie`, from a "Flavor cookie" block): the
 *   cookie fades up out of the pack, glides along an arc into the next slot while
 *   turning, and lands at the slot's tilt; the slot settles with a soft bounce.
 * - + without one flies a copy of the product photo along an arc (up, then down),
 *   spinning and shrinking; the slot pops when it lands.
 * - On phones, when the box is off screen, the flight ends in the bottom bar.
 * - − pops the cookie out of its slot.
 * - Per-flavor limit per size (theme settings, Pack of 6 → 2 of each by default, Pack of
 *   12 → no limit): + stops at the smaller of the stock and the limit, a note under
 *   "Pick your flavors" shows it, and the hint warns when stock can't fill the box.
 * - Switching size re-lays the slots and staggers new ones in; going from 12 to 6
 *   drops the most recently added extras (over the size or the per-flavor limit) and
 *   says so.
 * - The box starts closed. Clicking it (one button over the whole box) opens or
 *   closes the lid; the CSS swings the lid back on its hinge (.is-open). Adding or
 *   removing a cookie opens it; once the last cookie lands the lid closes and the
 *   box gives a little hop.
 * - Tapping a flavor's photo adds one; a "×N" badge on the photo pops on change.
 * - The summary under the box lists each flavor and its count, without prices.
 *
 * Pack of 6 mixes: the Pack of 6 bundle setting (Theme settings → Cart & box, 2 + 2 + 2)
 * plus the section's "Pack of 6 mix" blocks (e.g. 3 + 3 of two flavors), each a Shopify
 * Bundles product. When any exist, + only allows counts that can still become one of
 * them (in stock), and "Add box to cart" adds the matching bundle (one line, its own
 * price), so the box price never comes from a discount that loose single cookies could
 * also get. Otherwise:
 * "Add box to cart" sends every flavor in one /cart/add.js request through
 * FC.cart.add, each line tagged with the same hidden `_box` property (e.g. "6-lq3x")
 * so the cart groups them as one box, then the cart drawer opens and the builder
 * resets.
 */
(() => {
  const motion = window.FC?.motion;
  const gsap = window.gsap;
  const animated = () => Boolean(gsap) && !motion?.reduced;
  const money = (/** @type {number} */ cents) => (window.FC?.formatMoney ? window.FC.formatMoney(cents) : String(cents / 100));

  /** @param {HTMLElement} section */
  function init(section) {
    const abort = new AbortController();
    const { signal } = abort;

    /** @type {Record<string, string>} */
    let strings = {};
    try {
      strings = JSON.parse(section.querySelector('[data-box-strings]')?.textContent || '{}');
    } catch {
      /* keep defaults */
    }

    const small = Number(section.dataset.small) || 6;
    const large = Number(section.dataset.large) || 12;
    /** @type {Record<number, number>} */
    const boxPrices = { [small]: Number(section.dataset.smallPrice) || 0, [large]: Number(section.dataset.largePrice) || 0 };

    const cards = /** @type {HTMLElement[]} */ ([...section.querySelectorAll('[data-box-card]')]);
    const slotsEl = /** @type {HTMLElement | null} */ (section.querySelector('[data-box-slots]'));
    const boxEl = section.querySelector('[data-box-visual]');
    const bar = section.querySelector('[data-box-bar]');
    const hint = section.querySelector('[data-box-hint]');
    if (!slotsEl) return undefined;

    /** Flavor variant ids, one per cookie, in the order added. */
    /** @type {string[]} */
    let order = [];
    let capacity = small;
    let wasFull = false;

    // Lid ---------------------------------------------------------------------
    const toggle = section.querySelector('[data-box-toggle]');
    let open = false;
    /** @type {number | undefined} */
    let closeTimer;
    /** Opens or closes the lid (CSS animates it through .is-open). */
    const setOpen = (/** @type {boolean} */ value) => {
      window.clearTimeout(closeTimer);
      open = value;
      boxEl?.classList.toggle('is-open', value);
      toggle?.setAttribute('aria-expanded', String(value));
      const label = value ? strings.closeBox : strings.openBox;
      if (label) toggle?.setAttribute('aria-label', label);
    };
    /** Closes the lid once the last cookie has landed, then the box hops. */
    const closeWhenPacked = () => {
      window.clearTimeout(closeTimer);
      closeTimer = window.setTimeout(
        () => {
          setOpen(false);
          if (animated() && boxEl) {
            gsap.timeline({ delay: 0.7 }).to(boxEl, { y: -10, duration: 0.16, ease: 'power2.out' }).to(boxEl, { y: 0, duration: 0.45, ease: 'bounce.out' });
          }
        },
        animated() ? 1300 : 400
      );
    };

    const cardFor = (/** @type {string} */ id) => cards.find((card) => card.dataset.boxFlavor === id);
    const countOf = (/** @type {string} */ id) => order.filter((entry) => entry === id).length;
    /** Stock limit of a flavor (Infinity when stock isn't tracked). */
    const stockOf = (/** @type {HTMLElement} */ card) => (card.dataset.max === '' || card.dataset.max === undefined ? Infinity : Number(card.dataset.max));
    /** Most cookies of one flavor allowed in the current box size (Pack of 6 → 2 by default; 0 = no limit). */
    const limitFor = (/** @type {number} */ size) => (size === small ? Number(section.dataset.smallLimit) : size === large ? Number(section.dataset.largeLimit) : 0) || Infinity;
    /** How many of this flavor can go in the box now: the smaller of its stock and the per-flavor limit. */
    const maxOf = (/** @type {HTMLElement} */ card) => Math.min(stockOf(card), limitFor(capacity));

    // Pack of 6 mixes ------------------------------------------------------------
    // Each mix is a Shopify Bundles product with fixed contents: the "Pack of 6 bundle"
    // theme setting (the per-flavor limit of every flavor, e.g. 2 + 2 + 2) plus the
    // section's "Pack of 6 mix" blocks (e.g. 3 Choco Chip + 3 Dark Choco Sea Salt). When
    // any exist, a Pack of 6 can only be filled as one of them, and "Add box to cart" adds
    // that bundle (one line at its own price; Shopify deducts the flavors' stock).
    /** @typedef {{ bundle: number, price: number, counts: Record<string, number> }} Mix */
    /** @param {string[]} list */
    const countsOf = (list) => {
      /** @type {Record<string, number>} */
      const counts = {};
      for (const id of list) counts[id] = (counts[id] || 0) + 1;
      return counts;
    };
    /** @type {Mix[]} Every valid mix (contents add up to the Pack of 6, flavors on the page). */
    const allMixes = [];
    const smallBundle = Number(section.dataset.smallBundle) || 0;
    const smallLimit = Number(section.dataset.smallLimit) || 0;
    if (smallBundle && smallLimit > 0 && smallLimit * cards.length === small) {
      allMixes.push({
        bundle: smallBundle,
        price: boxPrices[small],
        counts: Object.fromEntries(cards.map((card) => [card.dataset.boxFlavor || '', smallLimit])),
      });
    }
    try {
      /** @type {{ bundle: number, price: number, quantity: number, flavors: number[] }[]} */
      const raw = JSON.parse(section.querySelector('[data-box-mixes]')?.textContent || '[]');
      for (const mix of raw) {
        const counts = countsOf((mix.flavors || []).flatMap((id) => Array(Number(mix.quantity) || 0).fill(String(id))));
        const total = Object.values(counts).reduce((sum, n) => sum + n, 0);
        if (mix.bundle && total === small && Object.keys(counts).every((id) => cardFor(id))) {
          allMixes.push({ bundle: Number(mix.bundle), price: Number(mix.price) || boxPrices[small], counts });
        }
      }
    } catch {
      /* no mixes */
    }
    /** The mixes that stock can fill right now. */
    const mixes = allMixes.filter((mix) => Object.entries(mix.counts).every(([id, n]) => {
      const card = cardFor(id);
      return card ? n <= stockOf(card) : false;
    }));
    /** Pack of 6 with mixes: only those contents are allowed. */
    const mixMode = (size = capacity) => size === small && allMixes.length > 0;
    /** Can these counts still grow into one of the mixes? */
    const fitsMix = (/** @type {Record<string, number>} */ counts) =>
      mixes.some((mix) => Object.entries(counts).every(([id, n]) => n <= (mix.counts[id] || 0)));
    /** The mix the box holds exactly, if any. */
    const matchedMix = () => {
      const counts = countsOf(order);
      const ids = Object.keys(counts);
      return mixes.find((mix) => Object.keys(mix.counts).length === ids.length && ids.every((id) => mix.counts[id] === counts[id]));
    };
    /** Can one more of this flavor go in the box? */
    const canAdd = (/** @type {HTMLElement} */ card) => {
      const id = card.dataset.boxFlavor || '';
      if (order.length >= capacity) return false;
      // Mixes set the per-flavor amounts themselves (e.g. 3 + 3), so the limit doesn't apply.
      if (!mixMode()) return countOf(id) < maxOf(card);
      const counts = countsOf(order);
      counts[id] = (counts[id] || 0) + 1;
      return countOf(id) < stockOf(card) && fitsMix(counts);
    };
    const slots =() => /** @type {HTMLElement[]} */ ([...slotsEl.querySelectorAll('[data-box-slot]')]);

    /** The flavor's cookie cutout URL (from a "Flavor cookie" block), or ''. */
    const cookieOf = (/** @type {HTMLElement | undefined} */ card) => card?.dataset.cookie || '';
    /** Resting scale of a slot image: cutouts sit whole, product photos are zoomed in. */
    const restScale = (/** @type {Element} */ image) => (image.classList.contains('is-cookie') ? 1 : 1.35);

    /** @param {string} id */
    const imageFor = (id) => {
      const card = cardFor(id);
      const image = document.createElement('img');
      image.alt = '';
      image.decoding = 'async';
      const cookie = cookieOf(card);
      if (cookie) {
        image.src = cookie;
        image.classList.add('is-cookie');
        image.style.setProperty('--tilt', `${Math.round(Math.random() * 50 - 25)}deg`);
      } else {
        const source = /** @type {HTMLImageElement | null} */ (card?.querySelector('[data-box-flavor-image] img'));
        if (source) image.src = source.currentSrc || source.src;
      }
      return image;
    };

    /** Matches the slot count and contents to the state. Returns slots that were just created. */
    const renderSlots = () => {
      slotsEl.style.setProperty('--slots-columns', String(capacity <= 6 ? 3 : 4));
      const created = [];
      let current = slots();
      while (current.length < capacity) {
        const slot = document.createElement('li');
        slot.className = 'box-builder__slot';
        slot.setAttribute('data-box-slot', '');
        slotsEl.append(slot);
        created.push(slot);
        current = slots();
      }
      while (current.length > capacity) current.pop()?.remove();
      current.forEach((slot, index) => {
        const id = order[index] || '';
        if ((slot.dataset.flavor || '') === id) return;
        slot.dataset.flavor = id;
        slot.replaceChildren();
        if (id) slot.append(imageFor(id));
      });
      return created;
    };

    const update = () => {
      const filled = order.length;
      const full = filled === capacity;

      for (const card of cards) {
        const id = card.dataset.boxFlavor || '';
        const count = countOf(id);
        const input = /** @type {HTMLInputElement | null} */ (card.querySelector('[data-box-count]'));
        if (input) input.value = String(count);
        card.querySelector('[data-box-step="-1"]')?.toggleAttribute('disabled', count === 0);
        card.querySelector('[data-box-step="1"]')?.toggleAttribute('disabled', !canAdd(card));
        card.classList.toggle('is-picked', count > 0);

        // "×2" badge on the photo, with a little pop when the number changes.
        const badge = /** @type {HTMLElement | null} */ (card.querySelector('[data-box-badge]'));
        if (badge && badge.textContent !== (count ? `×${count}` : '')) {
          badge.textContent = count ? `×${count}` : '';
          badge.toggleAttribute('hidden', count === 0);
          if (count && animated()) gsap.fromTo(badge, { scale: 0.4 }, { scale: 1, duration: 0.5, ease: 'back.out(3)', clearProps: 'transform' });
        }
      }

      section.querySelectorAll('[data-box-filled]').forEach((el) => (el.textContent = String(filled)));
      section.querySelectorAll('[data-box-capacity]').forEach((el) => (el.textContent = String(capacity)));

      // Summary and total
      const summary = section.querySelector('[data-box-summary]');
      let regular = 0;
      const rows = [];
      for (const card of cards) {
        const id = card.dataset.boxFlavor || '';
        const count = countOf(id);
        if (!count) continue;
        const line = count * (Number(card.dataset.price) || 0);
        regular += line;
        // Only the flavor and how many: no prices under the box.
        const row = document.createElement('li');
        const name = document.createElement('span');
        name.textContent = card.dataset.title || '';
        const qty = document.createElement('span');
        qty.className = 'box-builder__summary-qty';
        qty.textContent = `×${count}`;
        row.append(name, qty);
        rows.push(row);
      }
      summary?.replaceChildren(...rows);

      const boxPrice = boxPrices[capacity];
      // A full box always shows its box price (530 / 1020 from the theme settings).
      // A full mix shows its bundle's own price from Shopify.
      const fullPrice = (mixMode() && matchedMix()?.price) || boxPrice;
      const promised = full && fullPrice > 0;
      section.querySelectorAll('[data-box-total]').forEach((el) => (el.textContent = money(promised ? fullPrice : regular)));

      // Per-flavor note for the chosen size: the mixes ("2 of each, or 3 + 3 of any
      // two"), or the limit ("Up to 2 of each flavor").
      const limitNote = section.querySelector('[data-box-limit]');
      const limit = limitFor(capacity);
      if (limitNote) {
        const limitText = Number.isFinite(limit) ? (strings.limit || '').replace('[count]', String(limit)) : '';
        const text = (mixMode() && strings.mixNote) || limitText;
        limitNote.toggleAttribute('hidden', !text);
        limitNote.textContent = text;
      }

      // Can this size still be filled with what's in stock (and the limit or the mixes)?
      const reachable = mixMode()
        ? mixes.length > 0
          ? capacity
          : 0
        : cards.reduce((sum, card) => sum + Math.min(maxOf(card), Math.max(0, stockOf(card))), 0);
      if (hint) {
        if (full) hint.textContent = strings.hintFull || '';
        else if (reachable < capacity && strings.notEnough) hint.textContent = strings.notEnough;
        else hint.textContent = (strings.hintFill || '').replace('[count]', String(capacity - filled));
      }
      section.querySelectorAll('[data-box-add]').forEach((button) => button.toggleAttribute('disabled', !full));
      section.querySelector('[data-box-clear]')?.toggleAttribute('hidden', filled === 0);
      const fill = /** @type {HTMLElement | null} */ (section.querySelector('[data-box-bar-fill]'));
      if (fill) fill.style.inlineSize = `${(filled / capacity) * 100}%`;

      section.classList.toggle('is-full', full);
      if (full && !wasFull) closeWhenPacked();
      if (!full && wasFull) setOpen(true);
      wasFull = full;
    };

    /**
     * Flavors with a cookie cutout: the cookie fades up out of the pack, glides along
     * an arc into the slot while turning, and lands at the slot's tilt and size, so the
     * slot image can take over in the same spot. Resolves when it lands.
     * @param {HTMLElement} card
     * @param {Element} target the slot, or the phone bar when the box is off screen
     * @param {HTMLImageElement} image the slot image that will show the cookie
     */
    const flyCookie = (card, target, image) => {
      const source = card.querySelector('[data-box-flavor-image]');
      if (!source) return Promise.resolve();
      const from = source.getBoundingClientRect();
      const to = target.getBoundingClientRect();
      const toSlot = target.hasAttribute('data-box-slot');
      const size = Math.min(from.width, from.height) * 0.62;
      const flyer = document.createElement('div');
      flyer.className = 'box-builder__flyer box-builder__flyer--cookie';
      Object.assign(flyer.style, {
        left: `${from.left + from.width / 2 - size / 2}px`,
        top: `${from.top + from.height / 2 - size / 2}px`,
        width: `${size}px`,
        height: `${size}px`,
      });
      const cookie = document.createElement('img');
      cookie.alt = '';
      cookie.src = image.src;
      flyer.append(cookie);
      document.body.append(flyer);

      const dx = to.left + to.width / 2 - (from.left + from.width / 2);
      const dy = to.top + to.height / 2 - (from.top + from.height / 2);
      const lift = -Math.min(160, Math.max(70, Math.abs(dy) * 0.4));
      const endSize = toSlot ? to.width * 0.82 : Math.min(to.height, to.width) * 0.8;
      const tilt = parseFloat(image.style.getPropertyValue('--tilt')) || 0;

      return new Promise((resolve) => {
        gsap
          .timeline({
            onComplete: () => {
              flyer.remove();
              resolve(undefined);
            },
          })
          .fromTo(flyer, { autoAlpha: 0, scale: 0.55, rotation: -35 }, { autoAlpha: 1, scale: 1, rotation: 0, y: -28, duration: 0.35, ease: 'power2.out' }, 0)
          .to(flyer, { x: dx, duration: 0.75, ease: 'power2.inOut' }, 0.3)
          .to(flyer, { y: lift, duration: 0.32, ease: 'power2.out' }, 0.3)
          .to(flyer, { y: dy, duration: 0.43, ease: 'power2.inOut' }, 0.62)
          .to(flyer, { scale: endSize / size, rotation: 360 + tilt, duration: 0.75, ease: 'power2.inOut' }, 0.3)
          .to(flyer, { autoAlpha: toSlot ? 1 : 0, duration: 0.2 }, 0.85);
      });
    };

    /** Flies a copy of the card image to the target; resolves when it lands. */
    const fly = (/** @type {HTMLElement} */ card, /** @type {Element} */ target) => {
      const source = card.querySelector('[data-box-flavor-image] img');
      if (!animated() || !source) return Promise.resolve();
      const from = source.getBoundingClientRect();
      const to = target.getBoundingClientRect();
      const size = Math.min(from.width, from.height) * 0.55;
      const flyer = document.createElement('div');
      flyer.className = 'box-builder__flyer';
      Object.assign(flyer.style, {
        left: `${from.left + from.width / 2 - size / 2}px`,
        top: `${from.top + from.height / 2 - size / 2}px`,
        width: `${size}px`,
        height: `${size}px`,
      });
      const image = document.createElement('img');
      image.alt = '';
      image.src = /** @type {HTMLImageElement} */ (source).currentSrc || /** @type {HTMLImageElement} */ (source).src;
      flyer.append(image);
      document.body.append(flyer);

      const dx = to.left + to.width / 2 - (from.left + from.width / 2);
      const dy = to.top + to.height / 2 - (from.top + from.height / 2);
      const lift = -Math.min(140, Math.max(60, Math.abs(dy) * 0.35));
      const scale = Math.max(0.2, Math.min(to.width, to.height) / size);

      return new Promise((resolve) => {
        gsap
          .timeline({
            onComplete: () => {
              flyer.remove();
              resolve(undefined);
            },
          })
          .to(flyer, { x: dx, duration: 0.75, ease: 'power1.inOut' }, 0)
          .to(flyer, { y: lift, duration: 0.3, ease: 'power2.out' }, 0)
          .to(flyer, { y: dy, duration: 0.45, ease: 'power2.in' }, 0.3)
          .to(flyer, { scale, rotation: 300, duration: 0.75, ease: 'power2.inOut' }, 0);
      });
    };

    /** Is the element visible in the viewport (for choosing the fly target on phones)? */
    const inView = (/** @type {Element} */ el) => {
      const rect = el.getBoundingClientRect();
      return rect.bottom > 0 && rect.top < window.innerHeight && rect.width > 0;
    };

    /** @param {string} id */
    const add = async (id) => {
      const card = cardFor(id);
      if (!card || !canAdd(card)) return;
      if (!open) setOpen(true);
      order.push(id);
      renderSlots();
      const slot = slots()[order.length - 1];
      const image = slot?.querySelector('img');
      update();
      if (!slot || !image || !animated()) return;

      const target = inView(slot) ? slot : bar && inView(bar) ? bar : slot;
      gsap.set(image, { autoAlpha: 0 });

      if (image.classList.contains('is-cookie')) {
        await flyCookie(card, target, image);
        if (target === slot) {
          // The flyer landed exactly where the slot image sits: swap, then settle.
          gsap.set(image, { autoAlpha: 1 });
          gsap.fromTo(slot, { scale: 0.92 }, { scale: 1, duration: 0.7, ease: 'elastic.out(1, 0.55)', clearProps: 'transform' });
        } else {
          gsap.to(image, { autoAlpha: 1, duration: 0.4, ease: 'power1.out' });
        }
        return;
      }

      await fly(card, target);
      gsap.fromTo(image, { autoAlpha: 1, scale: 0.6 }, { scale: 1.35, duration: 0.55, ease: 'back.out(2.6)' });
      gsap.fromTo(slot, { scale: 0.9 }, { scale: 1, duration: 0.5, ease: 'back.out(3)', clearProps: 'transform' });
    };

    /** @param {string} id */
    const remove = async (id) => {
      const index = order.lastIndexOf(id);
      if (index < 0) return;
      if (!open) setOpen(true);
      const slot = slots()[index];
      const image = slot?.querySelector('img');
      order.splice(index, 1);
      update();
      if (image && animated()) await gsap.to(image, { scale: 0, rotation: -90, y: -12, duration: 0.3, ease: 'back.in(2)' });
      renderSlots();
      // Cookies after the removed one move up a slot: give them a small pop.
      if (animated()) {
        const moved = slots()
          .slice(index, order.length)
          .map((s) => s.querySelector('img'))
          .filter(Boolean);
        moved.forEach((image, i) => {
          const rest = restScale(/** @type {Element} */ (image));
          gsap.fromTo(image, { scale: rest * 0.85 }, { scale: rest, duration: 0.35, ease: 'power2.out', delay: i * 0.03 });
        });
      }
    };

    /** @param {number} next */
    const setCapacity = (next) => {
      if (next === capacity) return;
      let dropped = 0;
      if (mixMode(next)) {
        // Pack of 6 with mixes: keep the oldest picks that still fit a mix, drop the rest.
        /** @type {string[]} */
        const kept = [];
        for (const id of order) {
          const counts = countsOf(kept);
          counts[id] = (counts[id] || 0) + 1;
          if (fitsMix(counts)) kept.push(id);
          else dropped += 1;
        }
        order = kept;
      } else {
        // Over the new size's per-flavor limit (e.g. 5 Choco Chip going into a Pack of 6):
        // take out that flavor's most recently added cookies first.
        const limit = limitFor(next);
        for (let i = order.length - 1; i >= 0; i -= 1) {
          if (countOf(order[i]) > limit) {
            order.splice(i, 1);
            dropped += 1;
          }
        }
      }
      while (order.length > next) {
        order.pop();
        dropped += 1;
      }
      capacity = next;
      const created = renderSlots();
      update();
      if (dropped && hint && strings.shrunk) hint.textContent = strings.shrunk;
      if (created.length && animated()) {
        gsap.fromTo(created, { scale: 0, autoAlpha: 0 }, { scale: 1, autoAlpha: 1, duration: 0.5, ease: 'back.out(2.4)', stagger: 0.04, clearProps: 'transform,opacity,visibility' });
      }
    };

    /** Empties the box; `close` shuts the lid too (after adding the box to the cart). */
    const reset = (close = false) => {
      order = [];
      renderSlots();
      update();
      if (close) setOpen(false);
    };

    // Events -------------------------------------------------------------------
    section.addEventListener(
      'click',
      (event) => {
        const target = event.target instanceof Element ? event.target : null;
        const step = target?.closest('[data-box-step]');
        if (step instanceof HTMLButtonElement && !step.disabled) {
          const id = step.closest('[data-box-card]')?.getAttribute('data-box-flavor');
          if (id) (step.dataset.boxStep === '1' ? add : remove)(id);
          return;
        }
        // Tapping a flavor's photo adds one, like its + button.
        const photo = target?.closest('[data-box-flavor-image]');
        if (photo) {
          const card = photo.closest('[data-box-card]');
          const plus = card?.querySelector('[data-box-step="1"]');
          const id = card?.getAttribute('data-box-flavor');
          if (id && plus instanceof HTMLButtonElement && !plus.disabled) add(id);
          return;
        }
        if (target?.closest('[data-box-toggle]')) {
          setOpen(!open);
          return;
        }
        if (target?.closest('[data-box-clear]')) {
          if (animated()) {
            const images = slots()
              .map((s) => s.querySelector('img'))
              .filter(Boolean);
            gsap.to(images, { scale: 0, duration: 0.25, ease: 'back.in(2)', stagger: 0.02, onComplete: () => reset() });
          } else {
            reset();
          }
        }
      },
      { signal }
    );

    for (const radio of section.querySelectorAll('[data-box-size]')) {
      radio.addEventListener('change', () => setCapacity(Number(/** @type {HTMLInputElement} */ (radio).value)), { signal });
    }

    for (const button of section.querySelectorAll('[data-box-add]')) {
      button.addEventListener(
        'click',
        async () => {
          if (order.length !== capacity || !window.FC?.cart) return;
          const boxId = `${capacity}-${Date.now().toString(36)}`;
          const picked = cards
            .map((card) => ({ id: Number(card.dataset.boxFlavor), quantity: countOf(card.dataset.boxFlavor || '') }))
            .filter((item) => item.quantity > 0);
          // Pack of 6 as a Shopify bundle (2 + 2 + 2, or a 3 + 3 mix): add the bundle
          // whose contents match the box, one line at its own price; Shopify deducts the
          // flavors' stock. Never loose cookies for a Pack of 6 with mixes (they'd pay
          // single prices).
          const mix = mixMode() ? matchedMix() : undefined;
          if (mixMode() && !mix) return;
          const items = mix
            ? [{ id: mix.bundle, quantity: 1 }]
            : picked.map((item) => ({ ...item, properties: { _box: boxId } }));
          const buttons = section.querySelectorAll('[data-box-add]');
          buttons.forEach((b) => b.setAttribute('data-cart-busy', ''));
          try {
            await window.FC.cart.add(items);
            setTimeout(() => reset(true), 400);
          } catch (error) {
            window.FC.cart.notify(error instanceof Error ? error.message : String(error));
          } finally {
            buttons.forEach((b) => b.removeAttribute('data-cart-busy'));
          }
        },
        { signal }
      );
    }

    // The size chosen before a reload (browsers restore radio state).
    const checked = /** @type {HTMLInputElement | null} */ (section.querySelector('[data-box-size]:checked'));
    if (checked) capacity = Number(checked.value) || small;
    renderSlots();
    update();

    // Load the cookie cutouts once the page is idle, so the first flight isn't blank.
    const preload = () => cards.forEach((card) => cookieOf(card) && (new Image().src = cookieOf(card)));
    if ('requestIdleCallback' in window) window.requestIdleCallback(preload, { timeout: 2500 });
    else setTimeout(preload, 1200);

    // Entrance -----------------------------------------------------------------
    /** @type {any} */
    let media;
    if (gsap) {
      media = gsap.matchMedia();
      media.add('(prefers-reduced-motion: no-preference)', () => {
        const items = section.querySelectorAll('[data-box-reveal]');
        const tween = gsap.fromTo(items, { y: 36, autoAlpha: 0 }, { y: 0, autoAlpha: 1, duration: 0.9, ease: 'expo.out', stagger: 0.08, clearProps: 'transform,opacity,visibility' });
        const cardTween = gsap.fromTo(cards, { y: 30, autoAlpha: 0 }, { y: 0, autoAlpha: 1, duration: 0.8, ease: 'expo.out', stagger: 0.06, delay: 0.3, clearProps: 'transform,opacity,visibility' });
        return () => {
          tween.kill();
          cardTween.kill();
        };
      });
    }

    return () => {
      abort.abort();
      window.clearTimeout(closeTimer);
      media?.revert();
    };
  }

  if (motion) {
    motion.register('box-builder', { selector: '[data-box-builder]', init });
  } else {
    document.querySelectorAll('[data-box-builder]').forEach((el) => el instanceof HTMLElement && init(el));
  }
})();
