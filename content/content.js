(() => {
  if (globalThis.__docSaver?.version) return;

  const VERSION = "1.0.8";

  const SCAN_PROFILES = {
    fast: { step: 1, delay: 10, stable: 1200, timeout: 90000, retry: 800 },
    normal: { step: 0.25, delay: 45, stable: 2200, timeout: 150000, retry: 2200 },
    slow: { step: 0.1, delay: 140, stable: 3500, timeout: 480000, retry: 5000 }
  };

  const state = {
    phase: "idle",
    message: "Sẵn sàng",
    pageCount: 0,
    hydrated: 0,
    pagesWithText: 0,
    prepared: false
  };

  let reader = null;
  let scanJob = null;
  let originalTitle = null;

  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const nextFrame = () => new Promise((resolve) => requestAnimationFrame(() => resolve()));

  function clampSpeed(speed) {
    return Object.hasOwn(SCAN_PROFILES, speed) ? speed : "normal";
  }

  function currentSpeed() {
    return reader?.speed || "normal";
  }

  function post(payload) {
    try {
      const result = chrome.runtime.sendMessage(payload);
      if (result && typeof result.catch === "function") result.catch(() => {});
    } catch (_) {}
  }

  function setState(phase, message, extra) {
    Object.assign(state, { phase, message }, extra || {});
    if (reader?.statusEl) reader.statusEl.textContent = message;
    post({ type: "docsave/progress", phase: state.phase, message: state.message, pageCount: state.pageCount });
  }

  function siteKind() {
    const host = location.hostname;
    if (/(^|\.)scribd\.com$/i.test(host)) return "scribd";
    if (/(^|\.)slideshare\.net$/i.test(host)) return "slideshare";
    if (/(^|\.)(studocu\.(com|vn|id)|studeersnel\.nl)$/i.test(host)) return "studocu";
    return "other";
  }

  const PAGE_SELECTORS = {
    studocu: [".page-content", ".pf", "[data-page-index]"],
    scribd: [
      ".outer_page_container .outer_page",
      ".outer_page[id^='outer_page_']",
      ".outer_page",
      ".document_page"
    ],
    slideshare: [
      "[data-testid='slide-container']",
      ".slide-container",
      "section.slide",
      "div.slide",
      ".slide"
    ],
    other: [".page-content", ".outer_page", "[data-page-index]", ".page"]
  };

  function docTitle() {
    const heading = document.querySelector("h1");
    const meta = document.querySelector(
      'meta[property="og:title"], meta[name="twitter:title"], meta[name="title"]'
    );
    let title = (heading?.textContent || meta?.content || document.title || "")
      .replace(/\s+/g, " ")
      .trim();
    title = title.replace(/\s*[|\u2013-]\s*(Studocu|Studeersnel|Scribd|SlideShare).*$/i, "").trim();
    return title || "document";
  }

  function siteName() {
    const host = location.hostname.replace(/^www\./i, "");
    const match = host.match(
      /(studocu\.(?:com|vn|id)|studeersnel\.nl|scribd\.com|slideshare\.net)$/i
    );
    return match ? match[1].toLowerCase() : host;
  }

  function safeName(text) {
    return text
      .replace(/[\\/:*?"<>|\u0000-\u001f]+/g, "-")
      .replace(/\s+/g, " ")
      .replace(/^[ .]+|[ .]+$/g, "")
      .slice(0, 140);
  }

  function docFilename() {
    return safeName(`[${siteName()}] - ${docTitle()}`) + ".pdf";
  }

  function status() {
    let detected = 0;
    let textPages = 0;
    try {
      const found = collectPages().pages;
      detected = found.length;
      textPages = found.filter((page) => page.textContent.trim()).length;
    } catch (_) {}
    return {
      ok: true,
      version: VERSION,
      phase: state.phase,
      message: state.message,
      pageCount: state.pageCount || detected,
      detected,
      textPages: state.pagesWithText || textPages,
      hydrated: state.hydrated,
      prepared: state.prepared,
      reader: Boolean(reader),
      title: docTitle(),
      filename: docFilename(),
      url: location.href
    };
  }

  function hasText(element) {
    return Boolean(element?.textContent?.trim());
  }

  function pageRich(page) {
    return (
      hasText(page) ||
      Boolean(page.querySelector(".pc img, .pc canvas, .pc table, .pc figure"))
    );
  }

  function materialized(element) {
    if (hasText(element)) return true;
    return Boolean(
      element.querySelector("img, canvas, svg path, svg text, video, iframe, object, embed")
    );
  }

  function collectPages() {
    const selectors = PAGE_SELECTORS[siteKind()] || PAGE_SELECTORS.other;
    const merged = selectors.join(", ");
    const outermost = (list) =>
      Array.prototype.filter.call(
        list,
        (element) => !element.parentElement?.closest(merged)
      );

    let nodes = [];
    for (const selector of selectors) {
      nodes = outermost(document.querySelectorAll(selector));
      if (nodes.length) break;
    }

    const map = new Map();
    nodes.forEach((element, position) => {
      const holder = element.hasAttribute("data-page-index")
        ? element
        : element.closest("[data-page-index]") || element.querySelector("[data-page-index]");
      const raw = holder?.getAttribute("data-page-index");
      const index =
        raw != null && raw !== "" && !Number.isNaN(Number(raw)) ? Number(raw) : position;
      const previous = map.get(index);
      if (!previous || (!hasText(previous) && hasText(element))) map.set(index, element);
    });

    const indexes = [...map.keys()].sort((a, b) => a - b);
    const pages = indexes.map((index) => map.get(index));
    const missing = [];
    for (let i = indexes[0] ?? 0; i <= (indexes.at(-1) ?? -1); i += 1) {
      if (!map.has(i)) missing.push(i);
    }
    return { pages, indexes, missing };
  }

  function hydrationStats() {
    const { pages } = collectPages();
    return {
      total: pages.length,
      hydrated: pages.filter(materialized).length
    };
  }

  async function forceEagerImages(pages) {
    const images = [...new Set(pages.flatMap((page) => [...page.querySelectorAll("img")]))];
    const loadable = images.filter(
      (image) =>
        image.currentSrc ||
        ["src", "srcset", "data-src", "data-srcset", "data-original", "data-lazy-src"].some(
          (attribute) => image.getAttribute(attribute)
        )
    );

    setState("scanning", `Đang tải ${loadable.length} ảnh…`);

    const queue = loadable.slice();
    const worker = async () => {
      while (queue.length) {
        const image = queue.shift();
        const lazySource = image.getAttribute("data-src") || image.getAttribute("data-original") || image.getAttribute("data-lazy-src");
        const lazySet = image.getAttribute("data-srcset");
        if (lazySource && (!image.getAttribute("src") || image.getAttribute("src").startsWith("data:"))) {
          image.setAttribute("src", lazySource);
        }
        if (lazySet && !image.getAttribute("srcset")) image.setAttribute("srcset", lazySet);
        image.setAttribute("loading", "eager");
        if (image.complete) continue;
        await new Promise((resolve) => {
          let settled = false;
          const finish = () => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            image.removeEventListener("load", finish);
            image.removeEventListener("error", finish);
            resolve();
          };
          const timer = setTimeout(finish, 15000);
          image.addEventListener("load", finish);
          image.addEventListener("error", finish);
        });
      }
    };

    await Promise.all(Array.from({ length: Math.min(6, loadable.length) }, worker));
    return {
      total: loadable.length,
      loaded: loadable.filter((image) => image.complete && image.naturalWidth > 0).length
    };
  }

  async function hydrateAll(config) {
    const rootScroller = document.scrollingElement || document.documentElement;
    const firstPage = collectPages().pages[0];
    let scroller = rootScroller;

    for (let element = firstPage?.parentElement; element && element !== document.body; element = element.parentElement) {
      const style = getComputedStyle(element);
      if (/(auto|scroll)/.test(style.overflowY) && element.scrollHeight > element.clientHeight + 1) {
        scroller = element;
        break;
      }
    }

    const nested = scroller !== rootScroller;
    const getY = () => (nested ? scroller.scrollTop : window.scrollY);
    const viewport = () => (nested ? scroller.clientHeight : window.innerHeight);
    const scrollTo = (y) => (nested ? scroller : window).scrollTo({ left: 0, top: y, behavior: "instant" });
    const saved = { x: window.scrollX, y: window.scrollY };

    const oldBehavior = scroller.style.getPropertyValue("scroll-behavior");
    const oldPriority = scroller.style.getPropertyPriority("scroll-behavior");
    scroller.style.setProperty("scroll-behavior", "auto", "important");

    const startedAt = performance.now();
    let signature = "";
    let stableSince = performance.now();

    try {
      scrollTo(0);
      await sleep(config.delay);
      while (performance.now() - startedAt < config.timeout) {
        const maxY = Math.max(0, scroller.scrollHeight - viewport());
        scrollTo(Math.min(getY() + viewport() * config.step, maxY));
        await sleep(config.delay);

        const stats = hydrationStats();
        setState("scanning", `Đang nạp nội dung… ${stats.hydrated}/${stats.total}`, {
          pageCount: stats.total,
          hydrated: stats.hydrated
        });

        const current = `${stats.hydrated}/${stats.total}/${scroller.scrollHeight}`;
        if (current !== signature) {
          signature = current;
          stableSince = performance.now();
        }

        if (getY() >= maxY - 10 && performance.now() - stableSince >= config.stable) break;
      }

      const pending = collectPages().pages.filter((page) => !materialized(page));
      for (const page of pending) {
        page.scrollIntoView({ block: "center", behavior: "instant" });
        const deadline = performance.now() + config.retry;
        while (!materialized(page) && performance.now() < deadline) await sleep(100);
      }

      return { ...hydrationStats(), timedOut: performance.now() - startedAt >= config.timeout };
    } finally {
      if (oldBehavior) scroller.style.setProperty("scroll-behavior", oldBehavior, oldPriority);
      else scroller.style.removeProperty("scroll-behavior");
      window.__docSaverScroll = saved;
    }
  }

  async function scan(speed) {
    if (scanJob) return scanJob;

    scanJob = (async () => {
      const config = SCAN_PROFILES[clampSpeed(speed)];
      const initial = collectPages();
      if (!initial.pages.length) {
        throw new Error(
          "Không tìm thấy trang tài liệu (.page-content). Hãy mở một tài liệu Studocu rồi thử lại."
        );
      }

      setState("scanning", "Bắt đầu quét tài liệu…", {
        pageCount: initial.pages.length,
        hydrated: 0
      });

      const hydration = await hydrateAll(config);
      const refreshed = collectPages();
      if (!refreshed.pages.length) throw new Error("Mất danh sách trang trong khi quét.");

      const images = await forceEagerImages(refreshed.pages);
      const empty = refreshed.pages.filter((page) => !materialized(page)).length;
      const textPages = refreshed.pages.filter(hasText).length;

      state.pageCount = refreshed.pages.length;
      state.hydrated = hydration.hydrated;
      state.pagesWithText = textPages;

      const notes = [];
      if (empty) notes.push(`${empty} trang chưa có nội dung`);
      if (images.total && images.loaded < images.total) {
        notes.push(`${images.total - images.loaded}/${images.total} ảnh lỗi`);
      }
      if (hydration.timedOut) notes.push("hết thời gian chờ");

      setState(
        "ready",
        `Đã nạp ${refreshed.pages.length} trang${notes.length ? " • " + notes.join(" • ") : ""}`,
        { pageCount: refreshed.pages.length, hydrated: hydration.hydrated }
      );

      return status();
    })().finally(() => {
      scanJob = null;
    });

    return scanJob;
  }

  function measurePaper(pages) {
    let width = 0;
    let height = 0;

    for (const page of pages) {
      const content = page.querySelector(".pc");
      let layoutWidth = 0;
      let layoutHeight = 0;
      if (content) {
        const style = getComputedStyle(content);
        layoutWidth = parseFloat(style.width) || 0;
        layoutHeight = parseFloat(style.height) || 0;
      }
      const rect = page.getBoundingClientRect();
      const widthCandidates = [page.offsetWidth || 0, page.scrollWidth || 0, Math.ceil(rect.width)];
      const heightCandidates = [page.offsetHeight || 0, page.scrollHeight || 0, Math.ceil(rect.height)];
      if (layoutWidth > 200) widthCandidates.push(Math.ceil(layoutWidth));
      if (layoutHeight > 200) heightCandidates.push(Math.ceil(layoutHeight));
      width = Math.max(width, ...widthCandidates);
      height = Math.max(height, ...heightCandidates);
    }

    if (!(width > 0 && height > 0)) throw new Error("Không đo được kích thước trang tài liệu.");
    return { w: width, h: height };
  }

  const UPSELL_TEXT =
    /(this is a preview|go premium|become premium|out of focus|premium document|unlock (?:all|the full) (?:\d+ )?(?:pages?|document)|unlock all \d+ pages|get unlimited downloads|read without ads|n[aâ]ng c[aấ]p premium|m[oở] kh[oó]a to[aà]n b[oộ])/i;

  function unblurReader() {
    if (!reader) return;
    const targets = new Set();
    for (const page of reader.pages) {
      for (const element of [page, ...page.querySelectorAll("*")]) {
        const className = String(element.className || "");
        if (/blur/i.test(className)) targets.add(element);
        const style = getComputedStyle(element);
        if (/blur/i.test(style.filter || "")) targets.add(element);
        if (/blur/i.test(style.webkitFilter || "")) targets.add(element);
        if (/blur/i.test(style.backdropFilter || "")) targets.add(element);
        if (/url\(/.test(style.maskImage || "") || /url\(/.test(style.webkitMaskImage || "")) {
          targets.add(element);
        }
      }
    }
    for (const element of targets) {
      element.style.setProperty("filter", "none", "important");
      element.style.setProperty("-webkit-filter", "none", "important");
      element.style.setProperty("backdrop-filter", "none", "important");
      element.style.setProperty("mask-image", "none", "important");
      element.style.setProperty("-webkit-mask-image", "none", "important");
    }
  }

  function stripUpsell() {
    const candidates = document.querySelectorAll(
      'div, section, aside, header, footer, [role="dialog"], [role="banner"]'
    );
    const matches = [];
    for (const element of candidates) {
      if (element.closest("#ds-toolbar")) continue;
      const text = (element.textContent || "").replace(/\s+/g, " ").trim();
      if (!text || text.length > 420 || !UPSELL_TEXT.test(text)) continue;
      matches.push(element);
    }
    const leaves = matches.filter(
      (element) => !matches.some((other) => other !== element && element.contains(other))
    );
    for (const leaf of leaves) {
      if (leaf.hasAttribute("data-ds-upsell")) continue;
      let target = leaf;
      for (let depth = 0; depth < 4; depth += 1) {
        const parent = target.parentElement;
        if (!parent || parent === document.body || parent === document.documentElement) break;
        if (parent.id === "ds-toolbar") break;
        const parentText = (parent.textContent || "").replace(/\s+/g, " ").trim();
        if (!parentText || parentText.length > 800) break;
        if (!UPSELL_TEXT.test(parentText)) break;
        target = parent;
      }
      target.classList.add("ds-hidden", "ds-upsell");
      target.style.setProperty("display", "none", "important");
      target.setAttribute("data-ds-upsell", "1");
    }
  }

  function buildToolbar() {
    const bar = document.createElement("div");
    bar.id = "ds-toolbar";
    bar.innerHTML = [
      '<div class="ds-doc">',
      '<div class="ds-title"></div>',
      '<div class="ds-status">Sẵn sàng</div>',
      "</div>",
      '<button class="ds-btn primary" data-act="download">Tải PDF</button>',
      '<button class="ds-btn" data-act="print">In</button>',
      '<button class="ds-btn ghost" data-act="close">Đóng</button>'
    ].join("");
    bar.querySelector(".ds-title").textContent = docTitle();
    bar.addEventListener("click", (event) => {
      const action = event.target?.closest("button")?.dataset?.act;
      if (!action) return;
      if (action === "close") destroyReader();
      else if (action === "print") void prepareAndPrint();
      else if (action === "download") void downloadFromPage();
    });
    return bar;
  }

  function toggleToolbarButtons(disabled) {
    if (!reader?.toolbar) return;
    reader.toolbar.querySelectorAll("button").forEach((button) => {
      if (button.dataset.act === "close") return;
      button.disabled = disabled;
    });
  }

  function buildReader(pages, speed) {
    const kept = new Set();
    for (const page of pages) {
      for (let element = page.parentElement; element && element !== document.documentElement; element = element.parentElement) {
        kept.add(element);
      }
    }
    kept.forEach((element) => element.classList.add("ds-keep"));

    const pageSet = new Set(pages);
    const hidden = new Map();
    const toolbar = buildToolbar();
    document.body.appendChild(toolbar);

    const hideOutside = () => {
      for (const scope of [...kept, document.documentElement]) {
        for (const child of scope.children) {
          if (child === document.head || child === toolbar || kept.has(child) || pageSet.has(child)) continue;
          if (child.closest(".page-content, .pf, [data-page-index], .ds-sheet")) continue;
          if (Array.from(pageSet).some((page) => page.contains(child))) continue;
          if (!hidden.has(child)) {
            hidden.set(child, {
              value: child.style.getPropertyValue("display"),
              priority: child.style.getPropertyPriority("display")
            });
          }
          child.classList.add("ds-hidden");
          child.style.setProperty("display", "none", "important");
        }
      }
    };

    const printStyle = document.createElement("style");
    printStyle.id = "ds-print-style";
    document.head.appendChild(printStyle);

    reader = {
      pages,
      speed: clampSpeed(speed),
      url: location.href,
      kept,
      hidden,
      toolbar,
      statusEl: toolbar.querySelector(".ds-status"),
      titleEl: toolbar.querySelector(".ds-title"),
      printStyle,
      observer: null,
      cleanupTimer: null,
      beforePrint: null,
      auto: false,
      prepared: false,
      busy: false,
      savedScroll: { x: window.scrollX, y: window.scrollY }
    };

    document.documentElement.classList.add("ds-reader");
    hideOutside();

    const scheduleCleanup = () => {
      if (!reader || reader.cleanupTimer) return;
      reader.cleanupTimer = setTimeout(() => {
        if (reader) reader.cleanupTimer = null;
        if (!reader) return;
        stripUpsell();
        unblurReader();
      }, 350);
    };

    const observer = new MutationObserver(() => {
      hideOutside();
      scheduleCleanup();
    });
    for (const scope of [...kept, document.documentElement]) {
      observer.observe(scope, { childList: true });
    }
    reader.observer = observer;

    const beforePrint = hideOutside;
    window.addEventListener("beforeprint", beforePrint);
    reader.beforePrint = beforePrint;

    const first = pages[0];
    requestAnimationFrame(() => {
      first?.scrollIntoView({ block: "start", behavior: "instant" });
    });
  }

  function destroyReader() {
    if (!reader) return;
    const snapshot = reader;
    reader = null;

    snapshot.observer?.disconnect();
    if (snapshot.cleanupTimer) clearTimeout(snapshot.cleanupTimer);
    if (snapshot.beforePrint) window.removeEventListener("beforeprint", snapshot.beforePrint);

    snapshot.hidden.forEach((backup, element) => {
      element.classList.remove("ds-hidden");
      if (backup.value) element.style.setProperty("display", backup.value, backup.priority);
      else element.style.removeProperty("display");
    });
    snapshot.kept.forEach((element) => element.classList.remove("ds-keep"));
    snapshot.pages.forEach((page) => {
      page.classList.remove("ds-sheet", "ds-sheet-last");
      page.style.removeProperty("width");
      page.style.removeProperty("height");
    });

    snapshot.printStyle?.remove();
    snapshot.toolbar?.remove();
    document.documentElement.classList.remove("ds-reader");

    if (originalTitle != null) {
      document.title = originalTitle;
      originalTitle = null;
    }

    state.prepared = false;
    if (snapshot.savedScroll) {
      const { x, y } = snapshot.savedScroll;
      requestAnimationFrame(() => window.scrollTo({ left: x, top: y, behavior: "instant" }));
    }
    setState("idle", "Đã khôi phục trang");
  }

  async function ensureReader(speed, auto) {
    if (reader) {
      const rich = reader.pages.filter(pageRich).length;
      if (rich) {
        reader.speed = clampSpeed(speed);
        return status();
      }
      destroyReader();
    }
    await scan(speed);
    const fresh = collectPages();
    if (!fresh.pages.length) throw new Error("Không tìm thấy trang tài liệu.");
    if (!fresh.pages.some(pageRich)) {
      throw new Error(
        "Trang tài liệu chưa tải nội dung (toàn bộ đang rỗng). Bấm “Xóa cookie Studocu & tải lại” rồi thử lại."
      );
    }
    buildReader(fresh.pages, speed);
    stripUpsell();
    unblurReader();
    reader.auto = Boolean(auto);
    setState("preview", "Đang xem trước • bấm Tải PDF để lưu", {
      pageCount: fresh.pages.length
    });
    return status();
  }

  async function ensurePrepared() {
    if (!reader) await ensureReader(currentSpeed(), false);
    stripUpsell();
    unblurReader();
    const fresh = collectPages();
    const pages = fresh.pages.length ? fresh.pages : reader.pages;
    reader.pages = pages;

    const rich = pages.filter(pageRich).length;
    if (!rich) {
      throw new Error(
        "Trang tài liệu chưa tải nội dung (toàn bộ đang rỗng). Bấm “Xóa cookie Studocu & tải lại” rồi thử lại."
      );
    }

    pages.forEach((page) => {
      page.classList.add("ds-sheet");
      page.style.setProperty("display", "block", "important");
      const content = page.querySelector(".pc");
      if (content) content.style.setProperty("display", "block", "important");
    });

    await nextFrame();
    await nextFrame();
    if (document.fonts?.ready) {
      try {
        await document.fonts.ready;
      } catch (_) {}
    }

    const paper = measurePaper(pages);
    reader.paper = paper;

    pages.forEach((page, index) => {
      page.classList.add("ds-sheet");
      page.classList.toggle("ds-sheet-last", index === pages.length - 1);
      page.style.setProperty("width", `${paper.w}px`, "important");
      page.style.setProperty("height", `${paper.h}px`, "important");
    });

    reader.printStyle.textContent = [
      `@media print { @page { size: ${paper.w + 4}px ${paper.h + 4}px; margin: 0; } }`,
      "@media print { .ds-sheet .pc { transform: none !important; -webkit-transform: none !important; } }",
      "@media print { .ds-keep { overflow: visible !important; max-height: none !important; } }",
      "@media print { .ds-sheet { position: relative !important; transform: none !important; float: none !important; top: auto !important; left: auto !important; margin: 0 auto !important; } }"
    ].join("\n");

    reader.prepared = true;
    state.prepared = true;

    return {
      ok: true,
      paper,
      pageCount: pages.length,
      filename: docFilename(),
      title: docTitle()
    };
  }

  function titleForPrint() {
    if (originalTitle == null) originalTitle = document.title;
    document.title = docFilename().replace(/\.pdf$/i, "");
  }

  function restoreTitle() {
    if (originalTitle != null) {
      document.title = originalTitle;
      originalTitle = null;
    }
  }

  async function downloadFromPage() {
    if (!reader || reader.busy) return;
    reader.busy = true;
    toggleToolbarButtons(true);
    try {
      setState("printing", "Đang tạo PDF…");
      const response = await chrome.runtime.sendMessage({
        type: "docsave/download",
        speed: reader.speed
      });
      if (response?.ok) {
        setState("done", `Đã tải: ${response.filename}`);
      } else {
        setState("error", response?.error || "Không tạo được PDF");
      }
    } catch (error) {
      setState("error", String(error?.message || error));
    } finally {
      if (reader) {
        reader.busy = false;
        toggleToolbarButtons(false);
      }
    }
  }

  async function prepareAndPrint() {
    try {
      if (!reader) await ensureReader(currentSpeed(), false);
      setState("printing", "Đang chuẩn bị bản in…");
      await ensurePrepared();
      titleForPrint();
      setTimeout(() => window.print(), 250);
    } catch (error) {
      setState("error", String(error?.message || error));
    }
  }

  async function handle(message) {
    if (reader && reader.url !== location.href) destroyReader();
    switch (message.cmd) {
      case "ping":
      case "status":
        return status();
      case "scan":
        return scan(message.speed);
      case "preview":
        return ensureReader(message.speed, false);
      case "prepare-print": {
        await ensureReader(message.speed, true);
        setState("printing", "Đang chuẩn bị PDF…");
        const prepared = await ensurePrepared();
        titleForPrint();
        return { ...status(), ...prepared };
      }
      case "after-print":
        restoreTitle();
        if (reader?.auto) {
          destroyReader();
        } else if (reader) {
          setState("preview", "Đang xem trước • bấm Tải PDF để lưu");
        }
        return status();
      case "print":
        await ensureReader(message.speed, false);
        await prepareAndPrint();
        return status();
      case "open-print":
        if (!reader) await ensureReader(message.speed, false);
        await ensurePrepared();
        titleForPrint();
        setTimeout(() => window.print(), 350);
        return { ok: true, filename: docFilename(), pageCount: reader.pages.length };
      case "restore":
        destroyReader();
        return status();
      default:
        return { ok: false, error: "Lệnh không hỗ trợ: " + String(message.cmd) };
    }
  }

  chrome.runtime.onMessage.addListener((message, _sender, respond) => {
    if (message?.target !== "docsave-page") return false;
    handle(message)
      .then(respond)
      .catch((error) => {
        setState("error", String(error?.message || error));
        respond({ ok: false, error: String(error?.message || error) });
      });
    return true;
  });

  globalThis.__docSaver = {
    version: VERSION,
    getStatus: status,
    scan,
    preview: () => ensureReader("normal", false),
    restore: destroyReader
  };
})();
