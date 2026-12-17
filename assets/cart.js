/**
 * Fit CrumBle cart (sections/cart-drawer.liquid, sections/cart.liquid).
 *
 * Exposes `window.FC.cart`:
 * - `open()` / `close()`: the cart drawer (<dialog>); GSAP slides the whole panel
 *   in from the right at once (no staggered contents) and back out
 * - `add(items, { open })`: opens the drawer at once with a loading bar, POSTs
 *   /cart/add.js (several items at once for the box builder), then re-renders and
 *   slides the new content in
 * - `change(key, quantity)`, `refresh()`
 *
 * Every request asks Shopify for fresh section HTML (Section Rendering API): the
 * drawer, plus the cart page section when it's on the page. The markup, prices and
 * translations therefore always come from Shopify.
 *
 * Hooks into the page without per-element setup (event delegation):
 * - any form posting to /cart/add (product cards, product page) adds via Ajax
 * - [data-cart-trigger] (header cart icon, menu Cart link) opens the drawer, except
 *   on the cart page itself
 * - [data-cart-close], quantity steppers, remove links, "Remove box", order note
 *
 * Without JavaScript none of this runs: the forms post to /cart/add and the cart
 * icon links to /cart.
 */
(() => {
  const FC = (window.FC = window.FC || {});
  const routes = FC.routes || { cart: '/cart', cartAdd: '/cart/add', cartChange: '/cart/change', cartUpdate: '/cart/update', root: '/' };
  const root = document.documentElement;
  const gsap = () => window.gsap;
  const motion = () => FC.motion;
  const animated = () => Boolean(gsap()) && !motion()?.reduced;

  /**
   * Formats cents with the shop's money format (e.g. "LE {{amount}}"). Shared with
   * the product page and the box builder as `FC.formatMoney`.
   * @param {number} cents
   */
  function formatMoney(cents) {
    const format = FC.moneyFormat || '{{amount}}';
    const group = (value, decimals, thousands, decimal) => {
      const [whole, fraction] = (value / 100).toFixed(decimals).split('.');
      const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, thousands);
      return fraction ? `${grouped}${decimal}${fraction}` : grouped;
    };
    return format.replace(/\{\{\s*(\w+)\s*\}\}/, (_, key) => {
      switch (key) {
        case 'amount_no_decimals':
          return group(cents, 0, ',', '.');
        case 'amount_with_comma_separator':
          return group(cents, 2, '.', ',');
        case 'amount_no_decimals_with_comma_separator':
          return group(cents, 0, '.', ',');
        case 'amount_with_apostrophe_separator':
          return group(cents, 2, "'", '.');
        default:
          return group(cents, 2, ',', '.');
      }
    });
  }

  const drawer = () => /** @type {HTMLDialogElement | null} */ (document.querySelector('[data-cart-drawer]'));
  const cartPage = () => /** @type {HTMLElement | null} */ (document.querySelector('[data-cart-page]'));
  const onCartPage = () => Boolean(cartPage());

  /** @type {Element | null} */
  let opener = null;
  let closing = false;

  // Requests -------------------------------------------------------------------

  const sectionIds = () => {
    const ids = ['cart-drawer'];
    const page = cartPage();
    if (page?.dataset.sectionId) ids.push(page.dataset.sectionId);
    return ids.join(',');
  };

  /**
   * @param {string} url - a cart route without `.js`
   * @param {Record<string, unknown>} body
   * @param {{ sections?: boolean }} [options]
   */
  async function post(url, body, { sections = true } = {}) {
    const payload = sections ? { ...body, sections: sectionIds(), sections_url: window.location.pathname } : body;
    const response = await fetch(`${url}.js`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      const message = data.description || data.message || drawer()?.dataset.errorText || 'Error';
      throw new Error(message);
    }
    return data;
  }

  // Rendering ------------------------------------------------------------------

  /** Remembers which control had focus, to restore it after the HTML is replaced. */
  function rememberFocus() {
    const active = document.activeElement;
    if (!(active instanceof HTMLElement)) return null;
    const line = active.closest('[data-cart-line]');
    if (!line) return active.matches('[data-cart-close]') ? { selector: '[data-cart-close]' } : null;
    const key = line.getAttribute('data-cart-line');
    const step = active.getAttribute('data-cart-qty-step');
    const control = step ? `[data-cart-qty-step="${step}"]` : active.matches('[data-cart-qty-input]') ? '[data-cart-qty-input]' : null;
    return { key, control };
  }

  /** @param {ReturnType<typeof rememberFocus>} memory */
  function restoreFocus(memory) {
    if (!memory) return;
    const scope = drawer()?.open ? drawer() : document;
    let target = null;
    if ('selector' in memory && memory.selector) target = scope?.querySelector(memory.selector);
    if ('key' in memory && memory.key) {
      const line = [...(scope?.querySelectorAll('[data-cart-line]') || [])].find((el) => el.getAttribute('data-cart-line') === memory.key);
      target = (memory.control && line?.querySelector(memory.control)) || line?.querySelector('a, button, input');
    }
    if (!target && drawer()?.open) target = drawer()?.querySelector('[data-cart-close]');
    /** @type {HTMLElement | null | undefined} */ (target)?.focus({ preventScroll: true });
  }

  /** Progress bars animate from their previous width to the new one. */
  function carryProgress(oldScope, newScope) {
    for (const bar of newScope.querySelectorAll('[data-cart-progress]')) {
      const kind = bar.getAttribute('data-cart-progress');
      const previous = oldScope?.querySelector(`[data-cart-progress="${kind}"]`);
      if (!(bar instanceof HTMLElement) || !(previous instanceof HTMLElement)) continue;
      const target = bar.style.getPropertyValue('--progress');
      bar.style.setProperty('--progress', previous.style.getPropertyValue('--progress'));
      requestAnimationFrame(() => requestAnimationFrame(() => bar.style.setProperty('--progress', target)));
    }
  }

  /** @param {Record<string, string> | undefined} sections */
  function render(sections) {
    if (!sections) return;
    const memory = rememberFocus();
    const parse = (html) => new DOMParser().parseFromString(html, 'text/html');
    // Checkout was locked by the minimum order before this update?
    const wasLocked = [...document.querySelectorAll('[data-cart-checkout]')].some((b) => /** @type {HTMLButtonElement} */ (b).disabled);

    const drawerHtml = sections['cart-drawer'];
    if (drawerHtml) {
      const next = parse(drawerHtml).querySelector('[data-cart-drawer-content]');
      const current = document.querySelector('[data-cart-drawer-content]');
      if (next && current) {
        current.replaceWith(next);
        carryProgress(current, next);
        updateBadges(/** @type {HTMLElement} */ (next));
      }
    }

    const page = cartPage();
    const pageHtml = page?.dataset.sectionId ? sections[page.dataset.sectionId] : undefined;
    if (page && pageHtml) {
      const next = parse(pageHtml).querySelector('[data-cart-page]');
      if (next) {
        const previous = page.cloneNode(true);
        page.replaceChildren(...next.childNodes);
        carryProgress(/** @type {Element} */ (previous), page);
      }
    }

    // The minimum order was just reached: the Checkout button unlocks with a little bounce.
    if (wasLocked && animated()) {
      const unlocked = [...document.querySelectorAll('[data-cart-checkout]')].filter((b) => !(/** @type {HTMLButtonElement} */ (b).disabled));
      if (unlocked.length) gsap().fromTo(unlocked, { scale: 0.92 }, { scale: 1, duration: 0.7, ease: 'elastic.out(1, 0.5)', clearProps: 'transform' });
    }

    restoreFocus(memory);
    document.dispatchEvent(new CustomEvent('fc:cart:updated'));
  }

  /** Copies the item count from the drawer into the header and menu badges. */
  function updateBadges(content) {
    const count = Number(content.dataset.cartCount || 0);
    const label = content.dataset.cartCountLabel || '';
    for (const badge of document.querySelectorAll('[data-cart-bubble]')) {
      const previous = Number(badge.textContent || 0);
      badge.textContent = count > 99 ? '99+' : String(count);
      badge.toggleAttribute('hidden', count === 0);
      if (count > previous && animated()) {
        gsap().fromTo(badge, { scale: 0.3 }, { scale: 1, duration: 0.6, ease: 'back.out(3)', clearProps: 'transform' });
      }
    }
    for (const el of document.querySelectorAll('[data-cart-label]')) el.textContent = label;
  }

  /** @param {string} message */
  function notify(message) {
    document.querySelector('.cart-toast')?.remove();
    const toast = document.createElement('p');
    toast.className = 'cart-toast';
    toast.setAttribute('role', 'alert');
    toast.textContent = message;
    (drawer()?.open ? drawer() : document.body)?.append(toast);
    setTimeout(() => toast.remove(), 4500);
  }

  // Drawer ---------------------------------------------------------------------

  /** @type {any} */
  /*
   * The slide uses the Web Animations API (transform + opacity only), which the
   * browser runs on the compositor: it stays smooth on phones even while the main
   * thread is busy opening the dialog. (A GSAP tween with lag smoothing off would
   * stall on that first heavy frame and then jump.)
   */
  const canSlide = () => !motion()?.reduced && typeof Element.prototype.animate === 'function';
  /** Phones and tablets (no hover / coarse pointer). */
  const touchScreen = () => window.matchMedia('(hover: none), (pointer: coarse)').matches;
  /** Resolves when the drawer's slide-in has finished (at once if it isn't sliding). */
  const slideDone = () =>
    Promise.all(
      (drawer()?.querySelector('[data-cart-panel]')?.getAnimations() || []).map((animation) => animation.finished.catch(() => {}))
    );
  const EASE_OUT = 'cubic-bezier(0.16, 1, 0.3, 1)'; // expo.out
  const EASE_IN = 'cubic-bezier(0.7, 0, 0.84, 0)'; // expo.in
  /** @type {Animation[]} */
  let closeAnimations = [];

  /** @param {HTMLDialogElement} dialog */
  const parts = (dialog) => ({
    panel: /** @type {HTMLElement | null} */ (dialog.querySelector('[data-cart-panel]')),
    backdrop: /** @type {HTMLElement | null} */ (dialog.querySelector('[data-cart-backdrop]')),
  });

  /** Cancels any running slide on the panel and backdrop. */
  const cancelSlides = (/** @type {HTMLDialogElement} */ dialog) => {
    const { panel, backdrop } = parts(dialog);
    for (const el of [panel, backdrop]) el?.getAnimations().forEach((animation) => animation.cancel());
  };

  /** Slides the whole panel (contents included) in from the right edge, with no delay. */
  function slideIn(dialog) {
    if (!canSlide()) return;
    const { panel, backdrop } = parts(dialog);
    cancelSlides(dialog);
    panel?.animate([{ transform: 'translate3d(100%, 0, 0)' }, { transform: 'translate3d(0, 0, 0)' }], { duration: 600, easing: EASE_OUT });
    backdrop?.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 350, easing: 'ease-out' });
  }

  function open() {
    const dialog = drawer();
    if (!dialog) return;
    // Opened again while it was sliding out: turn it around from where it is.
    if (dialog.open && closing) {
      closing = false;
      closeAnimations.forEach((animation) => animation.reverse());
      return;
    }
    if (dialog.open) return;
    opener = document.activeElement;
    closing = false;
    // show(), not showModal(): the modal version makes the browser mark the whole page
    // inert on every open, which delayed the slide on iPhone Safari. The drawer sits on
    // top by z-index, its backdrop catches clicks, and keyDown() below keeps focus in it
    // and closes it on Escape.
    dialog.show();
    /** @type {HTMLElement | null} */ (dialog.querySelector('[data-cart-close]'))?.focus({ preventScroll: true });
    // `cart-open` only locks the page's overflow on mouse/trackpad screens (see the
    // drawer CSS). On touchscreens, changing the page's overflow (our lock or Lenis's
    // `lenis-stopped`) makes the browser bar show/hide, which resizes the viewport and
    // reflows the drawer mid-slide; there the drawer blocks touch-scrolling itself.
    root.classList.add('cart-open');
    if (!touchScreen()) motion()?.lenis?.stop();
    slideIn(dialog);
  }

  function close() {
    const dialog = drawer();
    if (!dialog?.open || closing) return;
    const { panel, backdrop } = parts(dialog);
    const finish = () => {
      closing = false;
      dialog.close();
      cancelSlides(dialog);
    };
    if (!canSlide() || !panel) return finish();
    closing = true;
    cancelSlides(dialog);
    const slide = panel.animate([{ transform: 'translate3d(0, 0, 0)' }, { transform: 'translate3d(100%, 0, 0)' }], {
      duration: 450,
      easing: EASE_IN,
      fill: 'forwards',
    });
    const fade = backdrop?.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 300, delay: 150, easing: 'ease-in', fill: 'forwards' });
    closeAnimations = [slide, fade].filter(Boolean);
    slide.finished
      .then(() => {
        // Still closing (not turned around by open()): hide the dialog now.
        if (closing) finish();
        // Turned around: the reversed slide ended back in place; drop the fill.
        else cancelSlides(dialog);
      })
      .catch(() => {
        /* cancelled by a newer slide */
      });
  }

  /**
   * While the drawer is open: Escape closes it, and Tab / Shift+Tab cycle through its
   * controls only (what showModal() did for free).
   * @param {KeyboardEvent} event
   */
  function keyDown(event) {
    const dialog = drawer();
    if (!dialog?.open) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      close();
      return;
    }
    if (event.key !== 'Tab') return;
    const focusables = /** @type {HTMLElement[]} */ ([
      ...dialog.querySelectorAll('a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), textarea:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])'),
    ]).filter((el) => el.getClientRects().length > 0);
    if (!focusables.length) return;
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    const active = document.activeElement;
    if (!dialog.contains(active)) {
      event.preventDefault();
      first.focus();
    } else if (event.shiftKey && active === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && active === last) {
      event.preventDefault();
      first.focus();
    }
  }
  document.addEventListener('keydown', keyDown);

  function bindDialog() {
    const dialog = drawer();
    if (!dialog || dialog.dataset.bound) return;
    dialog.dataset.bound = 'true';
    dialog.addEventListener('cancel', (event) => {
      event.preventDefault();
      close();
    });
    dialog.addEventListener('close', () => {
      root.classList.remove('cart-open');
      document.querySelector('.cart-toast')?.remove();
      if (!motion()?.introPending) motion()?.lenis?.start();
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus({ preventScroll: true });
    });
  }

  // Cart actions ---------------------------------------------------------------

  /**
   * @param {Array<{ id: number | string, quantity: number, properties?: Record<string, string> }>} items
   * @param {{ open?: boolean }} [options]
   */
  async function add(items, { open: openAfter = true } = {}) {
    // Open at once instead of after Shopify answers (the request can take a second):
    // the drawer shows a loading bar, then the new content slides in.
    const early = openAfter && !onCartPage() && Boolean(drawer());
    if (early) {
      open();
      setLoading(true);
    }
    try {
      const data = await post(routes.cartAdd, { items });
      // Swap the content only once the panel has stopped moving, so nothing reflows
      // mid-slide (on phones Shopify often answers while the drawer is still sliding).
      if (early) await slideDone();
      render(data.sections);
      if (early) revealContent();
      return data;
    } finally {
      if (early) setLoading(false);
    }
  }

  /** @param {boolean} on */
  function setLoading(on) {
    const dialog = drawer();
    dialog?.toggleAttribute('data-loading', on);
    dialog?.querySelector('[data-cart-panel]')?.setAttribute('aria-busy', String(on));
  }

  /** A quick fade for the fresh lines once Shopify answers (after an early open). */
  function revealContent() {
    if (!animated()) return;
    gsap().fromTo(
      drawer()?.querySelectorAll('.cart-lines > [data-cart-animate], .cart-drawer__empty') || [],
      { y: 8, autoAlpha: 0 },
      { y: 0, autoAlpha: 1, duration: 0.3, ease: 'power2.out', stagger: 0.03, clearProps: 'transform,opacity,visibility' }
    );
  }

  /** Collapses an element (line or box) before it's removed. */
  function collapse(el) {
    if (!animated() || !(el instanceof HTMLElement)) return Promise.resolve();
    el.style.overflow = 'hidden';
    return gsap().to(el, {
      height: 0,
      opacity: 0,
      x: 40,
      paddingBlock: 0,
      marginBlock: 0,
      borderWidth: 0,
      duration: 0.4,
      ease: 'power2.in',
    });
  }

  /**
   * @param {string} key - line item key
   * @param {number} quantity
   */
  async function change(key, quantity) {
    const line = [...document.querySelectorAll('[data-cart-line]')].find((el) => el.getAttribute('data-cart-line') === key);
    line?.classList.add('is-updating');
    try {
      if (quantity === 0 && line) await collapse(line);
      const data = await post(routes.cartChange, { id: key, quantity });
      render(data.sections);
    } catch (error) {
      notify(error instanceof Error ? error.message : String(error));
      await refresh();
    }
  }

  /** @param {string} boxId */
  async function removeBox(boxId) {
    const box = [...document.querySelectorAll('[data-cart-box]')].find((el) => el.getAttribute('data-cart-box') === boxId);
    const keys = [...document.querySelectorAll('[data-box-line]')]
      .filter((el) => el.getAttribute('data-box-line') === boxId)
      .map((el) => el.getAttribute('data-cart-line'));
    const updates = Object.fromEntries([...new Set(keys)].map((key) => [key, 0]));
    box?.classList.add('is-updating');
    try {
      if (box) await collapse(box);
      const data = await post(routes.cartUpdate, { updates });
      render(data.sections);
    } catch (error) {
      notify(error instanceof Error ? error.message : String(error));
      await refresh();
    }
  }

  /** Re-renders from the current cart (for example after going back to a cached page). */
  async function refresh() {
    try {
      const url = new URL(window.location.pathname, window.location.origin);
      url.searchParams.set('sections', sectionIds());
      const response = await fetch(url, { headers: { Accept: 'application/json' } });
      if (response.ok) render(await response.json());
    } catch {
      /* the page keeps its current markup */
    }
  }

  // Event wiring ---------------------------------------------------------------

  /** Builds /cart/add.js items from a product form (id, quantity, properties[...]). */
  function itemFromForm(form) {
    const data = new FormData(form);
    /** @type {{ id: string, quantity: number, properties?: Record<string, string>, selling_plan?: string }} */
    const item = { id: String(data.get('id')), quantity: Number(data.get('quantity') || 1) };
    for (const [name, value] of data.entries()) {
      const match = name.match(/^properties\[(.+)\]$/);
      if (match && typeof value === 'string' && value !== '') {
        item.properties = item.properties || {};
        item.properties[match[1]] = value;
      }
    }
    const plan = data.get('selling_plan');
    if (plan) item.selling_plan = String(plan);
    return item;
  }

  document.addEventListener('submit', async (event) => {
    const form = event.target;
    if (!(form instanceof HTMLFormElement) || form.dataset.cartAjax === 'false') return;
    let path = '';
    try {
      path = new URL(form.action, window.location.origin).pathname;
    } catch {
      return;
    }
    if (path !== routes.cartAdd || !drawer()) return;
    event.preventDefault();

    const button = /** @type {HTMLElement | null} */ (event.submitter || form.querySelector('[type="submit"]'));
    if (button?.hasAttribute('data-cart-busy')) return;
    button?.setAttribute('data-cart-busy', '');
    button?.setAttribute('aria-busy', 'true');
    form.dispatchEvent(new CustomEvent('fc:cart:adding', { bubbles: true }));
    try {
      await add([itemFromForm(form)]);
      form.dispatchEvent(new CustomEvent('fc:cart:added', { bubbles: true }));
    } catch (error) {
      notify(error instanceof Error ? error.message : String(error));
      form.dispatchEvent(new CustomEvent('fc:cart:error', { bubbles: true }));
    } finally {
      button?.removeAttribute('data-cart-busy');
      button?.removeAttribute('aria-busy');
    }
  });

  document.addEventListener('click', (event) => {
    const target = event.target instanceof Element ? event.target : null;
    if (!target) return;

    const trigger = target.closest('[data-cart-trigger]');
    if (trigger && drawer() && !onCartPage()) {
      event.preventDefault();
      open();
      return;
    }

    if (target.closest('[data-cart-close]')) {
      event.preventDefault();
      close();
      return;
    }

    const step = target.closest('[data-cart-qty-step]');
    if (step instanceof HTMLButtonElement && !step.disabled) {
      const line = step.closest('[data-cart-line]');
      const input = line?.querySelector('[data-cart-qty-input]');
      if (line && input instanceof HTMLInputElement) {
        const next = Math.max(0, Number(input.value || 0) + Number(step.dataset.cartQtyStep));
        input.value = String(next);
        change(String(line.getAttribute('data-cart-line')), next);
      }
      return;
    }

    const remove = target.closest('[data-cart-remove]');
    if (remove) {
      const line = remove.closest('[data-cart-line]');
      if (line) {
        event.preventDefault();
        change(String(line.getAttribute('data-cart-line')), 0);
      }
      return;
    }

    const removeBoxButton = target.closest('[data-cart-remove-box]');
    if (removeBoxButton) {
      event.preventDefault();
      removeBox(String(removeBoxButton.getAttribute('data-cart-remove-box')));
    }
  });

  document.addEventListener('change', (event) => {
    const input = event.target;
    if (!(input instanceof HTMLInputElement) || !input.matches('[data-cart-qty-input]')) return;
    const line = input.closest('[data-cart-line]');
    if (line) change(String(line.getAttribute('data-cart-line')), Math.max(0, Number(input.value || 0)));
  });

  // Enter in a quantity field updates that line instead of submitting the page form.
  document.addEventListener('keydown', (event) => {
    const input = event.target;
    if (event.key !== 'Enter' || !(input instanceof HTMLInputElement) || !input.matches('[data-cart-qty-input]')) return;
    event.preventDefault();
    input.dispatchEvent(new Event('change', { bubbles: true }));
  });

  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let noteTimer;
  document.addEventListener('input', (event) => {
    const note = event.target;
    if (!(note instanceof HTMLTextAreaElement) || !note.matches('[data-cart-note]')) return;
    clearTimeout(noteTimer);
    noteTimer = setTimeout(() => post(routes.cartUpdate, { note: note.value }, { sections: false }).catch(() => {}), 500);
  });

  // Back/forward cache can show an old cart: refresh it.
  window.addEventListener('pageshow', (event) => {
    if (event.persisted) refresh();
  });

  // Theme editor: show the drawer while its section is selected.
  document.addEventListener('shopify:section:select', (event) => {
    if (/** @type {CustomEvent} */ (event).detail?.sectionId === 'cart-drawer') open();
  });
  document.addEventListener('shopify:section:deselect', (event) => {
    if (/** @type {CustomEvent} */ (event).detail?.sectionId === 'cart-drawer') close();
  });
  document.addEventListener('shopify:section:load', bindDialog);

  bindDialog();
  FC.formatMoney = formatMoney;
  FC.cart = { open, close, add, change, refresh, notify };
})();
