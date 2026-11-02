/**
 * Shared scroll choreography for the marketing pages. Everything here is
 * observer-driven (or rAF-throttled) so scrolling never runs unbounded work.
 */

const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Rise-and-fade each [data-reveal] block once, staggering siblings in a [data-reveal-group]. */
function initReveals() {
  const groups = document.querySelectorAll<HTMLElement>("[data-reveal-group]");
  for (const group of groups) {
    Array.from(group.children).forEach((child, index) => {
      if (!(child instanceof HTMLElement)) return;
      child.dataset.reveal = "";
      child.style.setProperty("--reveal-delay", `${Math.min(index, 5) * 80}ms`);
    });
  }

  const targets = document.querySelectorAll<HTMLElement>("[data-reveal]");
  if (reduceMotion || !("IntersectionObserver" in window)) {
    targets.forEach((el) => el.classList.add("is-revealed"));
    return;
  }
  const observer = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        entry.target.classList.add("is-revealed");
        observer.unobserve(entry.target);
      }
    },
    { rootMargin: "0px 0px -12% 0px", threshold: 0.08 },
  );
  targets.forEach((el) => observer.observe(el));
}

/** Split the tagline into words that light up one by one as they cross the trigger line. */
function initTagline() {
  const lines = document.querySelectorAll<HTMLElement>("[data-tagline]");
  for (const line of lines) {
    const words = (line.textContent ?? "").trim().split(/\s+/);
    // Chinese has no spaces, so split per character there to keep the per-word feel.
    const parts = words.length > 3 ? words : Array.from(words.join(""));
    line.textContent = "";
    for (const part of parts) {
      const span = document.createElement("span");
      span.className = "tagline-word";
      span.textContent = part;
      line.appendChild(span);
      if (parts === words) line.appendChild(document.createTextNode(" "));
    }
    line.classList.add("is-split");
  }

  const spans = document.querySelectorAll<HTMLElement>(".tagline-word");
  if (reduceMotion || !("IntersectionObserver" in window)) {
    spans.forEach((el) => el.classList.add("is-on"));
    return;
  }
  // The trigger line sits 35% up from the bottom; words above it stay lit.
  const observer = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        entry.target.classList.toggle(
          "is-on",
          entry.isIntersecting || entry.boundingClientRect.top < 0,
        );
      }
    },
    { rootMargin: "0px 0px -35% 0px", threshold: 0 },
  );
  spans.forEach((el) => observer.observe(el));
}

/** Thin progress bar along the top edge; one rAF-batched passive listener. */
function initProgress() {
  const bar = document.querySelector<HTMLElement>("[data-scroll-progress]");
  if (!bar) return;
  let queued = false;
  const update = () => {
    queued = false;
    const max = document.documentElement.scrollHeight - window.innerHeight;
    bar.style.transform = `scaleX(${max > 0 ? Math.min(window.scrollY / max, 1) : 0})`;
  };
  window.addEventListener(
    "scroll",
    () => {
      if (queued) return;
      queued = true;
      requestAnimationFrame(update);
    },
    { passive: true },
  );
  update();
}

/** Header gains a surface once the page leaves the top; sentinel avoids a scroll listener. */
function initHeaderState() {
  const header = document.querySelector<HTMLElement>("[data-site-header]");
  const sentinel = document.querySelector("[data-header-sentinel]");
  if (!header || !sentinel || !("IntersectionObserver" in window)) return;
  new IntersectionObserver(([entry]) => {
    header.toggleAttribute("data-scrolled", !entry.isIntersecting);
  }).observe(sentinel);
}

/** Mark the nav link whose in-page section is currently in the middle band of the viewport. */
function initSectionSpy() {
  const links = Array.from(
    document.querySelectorAll<HTMLAnchorElement>("[data-site-header] .nav-desktop a[href*='#']"),
  );
  const byId = new Map<string, HTMLAnchorElement>();
  for (const link of links) {
    const id = link.hash.slice(1);
    if (id && document.getElementById(id)) byId.set(id, link);
  }
  if (byId.size === 0 || !("IntersectionObserver" in window)) return;
  const observer = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        for (const [id, link] of byId) {
          if (id === entry.target.id) link.setAttribute("aria-current", "location");
          else link.removeAttribute("aria-current");
        }
      }
    },
    { rootMargin: "-45% 0px -50% 0px", threshold: 0 },
  );
  for (const id of byId.keys()) observer.observe(document.getElementById(id)!);
}

initReveals();
initTagline();
initProgress();
initHeaderState();
initSectionSpy();
