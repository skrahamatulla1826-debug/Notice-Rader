import {
  analyzeNotices,
  buildDigest,
  buildICS,
  countNotices,
  sortNotices,
} from "./engine.js";

const STORAGE_KEY = "noticeradar:v1";

const TESSERACT_CDN =
  "https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js";
const OCR_MAX_PHOTOS = 10;
const OCR_MAX_EDGE = 2000;
const OCR_MIN_EDGE = 1100;
const OCR_MIN_CHARACTERS = 10;
const OCR_HINT_DEFAULT =
  "Photos stay on this device. The OCR engine downloads once from a CDN.";

const OCR_STATUS_LABELS = {
  "loading tesseract core": "Loading OCR engine…",
  "initializing tesseract": "Starting OCR engine…",
  "loading language traineddata": "Loading English OCR model…",
  "initializing api": "Preparing the recognizer…",
  "recognizing text": "Scanning notice paper…",
};

const state = {
  raw: "",
  result: null,
  lastAnalyzedRaw: "",
  filter: "all",
  sort: "smart",
  expanded: new Set(),
  scanning: false,
  ocrBusy: false,
};

let scanTimer = null;
let toastTimer = null;
let tesseractLoader = null;
let ocrWorkerPromise = null;
let ocrWorker = null;
let ocrEngineReady = false;
let ocrBatch = null;

const els = {
  input: document.getElementById("noticeInput"),
  noticeEstimate: document.getElementById("noticeEstimate"),
  charCount: document.getElementById("charCount"),
  inputStatus: document.getElementById("inputStatus"),
  scanButton: document.getElementById("scanButton"),
  scanLabel: document.querySelector("#scanButton .scan-button-label"),
  uploadButton: document.getElementById("uploadButton"),
  photoInput: document.getElementById("photoInput"),
  sampleButton: document.getElementById("sampleButton"),
  clearButton: document.getElementById("clearButton"),
  ocrPanel: document.getElementById("ocrPanel"),
  ocrStatusText: document.getElementById("ocrStatusText"),
  ocrPercent: document.getElementById("ocrPercent"),
  ocrTrack: document.querySelector(".ocr-track"),
  ocrProgressBar: document.getElementById("ocrProgressBar"),
  ocrProgressFill: document.getElementById("ocrProgressFill"),
  ocrHint: document.getElementById("ocrHint"),
  resultsBody: document.getElementById("resultsBody"),
  scanAnnouncement: document.getElementById("scanAnnouncement"),
  digestButton: document.getElementById("digestButton"),
  icsButton: document.getElementById("icsButton"),
  rulebookDialog: document.getElementById("rulebookDialog"),
  closeRulebook: document.getElementById("closeRulebook"),
  toast: document.getElementById("toast"),
};

const COPY_ICON = `
  <svg viewBox="0 0 16 16" fill="none" aria-hidden="true">
    <rect x="5.25" y="5.25" width="7.5" height="8.5" rx="1.4" stroke="currentColor" />
    <path d="M10.25 5V3.75A1.25 1.25 0 0 0 9 2.5H4.25A1.25 1.25 0 0 0 3 3.75v7.5A1.25 1.25 0 0 0 4.25 12.5H5.25" stroke="currentColor" />
  </svg>`;

function init() {
  restoreState();

  els.input.value = state.raw;
  updateInputMeta();
  bindEvents();
  updateActions();
  syncToolButtons();

  const demoRequested = new URLSearchParams(window.location.search).get("demo") === "1";
  if (!state.raw.trim() && demoRequested) {
    state.raw = createSampleNotices();
    els.input.value = state.raw;
    updateInputMeta();
    runAnalysis({ instant: true, scroll: false });
    return;
  }

  if (state.raw.trim()) {
    runAnalysis({ instant: true, scroll: false });
  } else {
    renderEmptyState();
  }
}

function bindEvents() {
  els.input.addEventListener("input", () => {
    updateInputMeta();
  });

  els.scanButton.addEventListener("click", () => runScan({ source: "button" }));
  els.uploadButton.addEventListener("click", choosePhotos);
  els.photoInput.addEventListener("change", handlePhotoSelection);
  els.sampleButton.addEventListener("click", useSample);
  els.clearButton.addEventListener("click", clearAll);

  document.addEventListener("keydown", (event) => {
    if ((event.ctrlKey || event.metaKey) && event.key === "Enter") {
      event.preventDefault();
      runScan({ source: "keyboard" });
    }
  });

  els.resultsBody.addEventListener("click", handleResultsClick);
  document.addEventListener("change", (event) => {
    if (event.target instanceof HTMLSelectElement && event.target.id === "sortSelect") {
      state.sort = event.target.value === "deadline" ? "deadline" : "smart";
      saveState();
      renderNoticeList();
    }
  });

  els.digestButton.addEventListener("click", copyDigest);
  els.icsButton.addEventListener("click", exportCalendar);

  document.querySelectorAll("[data-open-rulebook]").forEach((button) => {
    button.addEventListener("click", openRulebook);
  });
  els.closeRulebook.addEventListener("click", () => els.rulebookDialog.close());
  els.rulebookDialog.addEventListener("click", (event) => {
    const rect = els.rulebookDialog.getBoundingClientRect();
    const outside =
      event.clientX < rect.left ||
      event.clientX > rect.right ||
      event.clientY < rect.top ||
      event.clientY > rect.bottom;
    if (outside) els.rulebookDialog.close();
  });
}

function runScan({ source = "button" } = {}) {
  if (state.scanning || state.ocrBusy) return;

  const raw = els.input.value.trim();
  if (!raw) {
    showToast("Paste a few notices first — or try the sample.", "error");
    els.input.focus();
    return;
  }

  if (scanTimer) clearTimeout(scanTimer);

  state.raw = raw;
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  if (reduceMotion) {
    runAnalysis({ instant: true, scroll: source !== "restore" });
    return;
  }

  state.scanning = true;
  syncToolButtons();
  els.scanButton.disabled = true;
  els.scanButton.classList.add("is-scanning");
  els.scanButton.setAttribute("aria-busy", "true");
  els.scanLabel.textContent = "Scanning rules…";
  els.inputStatus.textContent = "Filtering and ranking…";
  els.inputStatus.classList.remove("is-stale");

  scanTimer = window.setTimeout(() => {
    state.scanning = false;
    runAnalysis({ instant: false, scroll: source !== "restore" });
  }, 420);
}

function runAnalysis({ instant = false, scroll = true } = {}) {
  try {
    const result = analyzeNotices(state.raw, { now: new Date() });

    state.result = result;
    state.lastAnalyzedRaw = state.raw;
    state.filter = "all";
    state.expanded.clear();

    state.scanning = false;
    els.scanButton.disabled = false;
    els.scanButton.classList.remove("is-scanning");
    els.scanButton.removeAttribute("aria-busy");
    syncToolButtons();

    saveState();
    renderResults();
    updateActions();
    updateInputMeta();

    const count = result.notices.length;
    const duplicates = result.stats.duplicateCount;
    els.scanAnnouncement.textContent = count
      ? `Scan complete. ${count} unique notice${count === 1 ? "" : "s"} ranked. ${
          duplicates ? `${duplicates} duplicate forward${duplicates === 1 ? "" : "s"} removed.` : ""
        }`
      : "Scan complete. No readable notices were found.";

    if (scroll && window.innerWidth <= 980) {
      window.setTimeout(() => {
        document.querySelector(".results-panel")?.scrollIntoView({
          behavior: instant ? "auto" : "smooth",
          block: "start",
        });
      }, 50);
    }
  } catch (error) {
    console.error(error);
    state.scanning = false;
    els.scanButton.disabled = false;
    els.scanButton.classList.remove("is-scanning");
    els.scanButton.removeAttribute("aria-busy");
    syncToolButtons();
    updateInputMeta();
    showToast("Something blocked the scan. Try simplifying the pasted text.", "error");
  }
}

function updateInputMeta() {
  const raw = els.input.value;
  const count = countNotices(raw);
  const characterLabel = `${raw.length.toLocaleString("en-GB")} character${raw.length === 1 ? "" : "s"}`;

  els.charCount.textContent = characterLabel;
  els.noticeEstimate.textContent = `${count} notice${count === 1 ? "" : "s"}`;
  els.inputStatus.classList.remove("is-stale");

  if (state.ocrBusy) {
    els.inputStatus.textContent = "Reading photo…";
  } else if (state.scanning) {
    els.inputStatus.textContent = "Filtering and ranking…";
  } else if (!raw.trim()) {
    els.inputStatus.textContent = "Ready to scan";
  } else if (state.result && raw.trim() === state.lastAnalyzedRaw) {
    els.inputStatus.textContent = "Up to date";
  } else if (state.result) {
    els.inputStatus.textContent = "Changes not scanned";
    els.inputStatus.classList.add("is-stale");
  } else {
    els.inputStatus.textContent = "Ready to scan";
  }

  if (state.ocrBusy) {
    els.scanLabel.textContent = "Reading photo…";
  } else if (!state.scanning) {
    els.scanLabel.textContent = state.result ? "Rescan notices" : "Scan notices";
  }
}

function renderEmptyState() {
  els.resultsBody.innerHTML = `
    <div class="empty-state">
      <div class="empty-radar" aria-hidden="true">
        <span class="empty-sweep"></span>
        <span class="empty-blip empty-blip-1"></span>
        <span class="empty-blip empty-blip-2"></span>
        <span class="empty-blip empty-blip-3"></span>
      </div>
      <p class="eyebrow">No signal yet</p>
      <h3>Your priority queue starts here.</h3>
      <p>
        Paste a messy pile of notices on the left. We’ll find the exams, fees,
        placements, schedule changes and actual last dates.
      </p>
      <button class="button button-ink" type="button" data-action="sample">
        Try a sample scan
        <svg viewBox="0 0 20 20" fill="none" aria-hidden="true">
          <path d="M4 10h11M11 5.5 15.5 10 11 14.5" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" />
        </svg>
      </button>
      <div class="empty-steps" aria-hidden="true">
        <span>Paste</span>
        <i></i>
        <span>Rank</span>
        <i></i>
        <span>Act</span>
      </div>
    </div>`;
}

function renderResults() {
  const result = state.result;
  if (!result) {
    renderEmptyState();
    return;
  }

  if (!result.notices.length) {
    els.resultsBody.innerHTML = `
      <div class="no-notices">
        <p class="eyebrow">No readable notices</p>
        <h3>That dump came back empty.</h3>
        <p>Separate notices with blank lines, or paste a little more text and scan again.</p>
        <button class="button button-ink" type="button" data-action="sample">Try a sample scan</button>
      </div>`;
    return;
  }

  const stats = result.stats;
  const scannedTime = new Intl.DateTimeFormat("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(result.scannedAt));
  const deadlineWord = stats.deadlineCount === 1 ? "date" : "dates";
  const duplicateCopy = stats.duplicateCount
    ? `${stats.duplicateCount} duplicate forward${stats.duplicateCount === 1 ? "" : "s"} removed`
    : "no duplicate forwards found";

  els.resultsBody.innerHTML = `
    <div class="scan-summary">
      <div>
        <p class="eyebrow">Scan complete <span class="mono">· ${escapeHTML(scannedTime)}</span></p>
        <h3><span class="summary-count">${stats.uniqueCount}</span> notice${stats.uniqueCount === 1 ? "" : "s"} ranked.</h3>
        <p class="scan-meta">
          Screened ${stats.inputCount} ${stats.inputCount === 1 ? "entry" : "entries"} ·
          ${duplicateCopy} · ${stats.deadlineCount} ${deadlineWord} found
        </p>
      </div>
      ${renderNextDeadline(stats.nextDeadline)}
    </div>

    <div class="stats-grid">
      ${statCard(stats.inputCount, "Entries scanned")}
      ${statCard(stats.duplicateCount, "Forwards hidden")}
      ${statCard(stats.deadlineCount, "Dates found")}
      ${statCard(stats.urgentCount, "Urgent notices")}
    </div>

    <div class="queue-toolbar">
      <div class="filter-chips" role="group" aria-label="Filter notices by category">
        ${renderFilterChips(stats.counts)}
      </div>
      <label class="sort-control" for="sortSelect">
        Sort
        <span class="select-wrap">
          <select id="sortSelect">
            <option value="smart"${state.sort === "smart" ? " selected" : ""}>Smart priority</option>
            <option value="deadline"${state.sort === "deadline" ? " selected" : ""}>Closest date</option>
          </select>
        </span>
      </label>
    </div>

    <div class="queue-meta">
      <span id="visibleCount">Showing ${stats.uniqueCount} of ${stats.uniqueCount}</span>
      <span class="rules-note">Keyword + date rules</span>
    </div>

    <div class="notice-list" id="noticeList"></div>
  `;

  renderNoticeList();
}

function statCard(value, label) {
  return `
    <div class="stat">
      <span class="stat-value">${value}</span>
      <span class="stat-label">${escapeHTML(label)}</span>
    </div>`;
}

function renderNextDeadline(deadline) {
  if (!deadline) {
    return `
      <div class="next-deadline-card is-empty">
        <span class="next-label">No upcoming date</span>
        <strong>Nothing on the radar</strong>
        <span class="next-meta">Undated notices still appear below.</span>
      </div>`;
  }

  return `
    <div class="next-deadline-card">
      <span class="next-label">${deadline.kind === "deadline" ? "Next deadline" : "Next tracked date"}</span>
      <strong>${escapeHTML(deadline.displayDate)}</strong>
      <span class="next-meta">
        <span class="pill">${escapeHTML(deadline.label)}</span>
        ${escapeHTML(deadline.countdownLabel)}
      </span>
    </div>`;
}

function renderFilterChips(counts) {
  const filters = [
    { id: "all", label: "All", count: counts.all, color: "var(--ink-soft)" },
    { id: "urgent", label: "Urgent", count: counts.urgent, color: "var(--urgent)" },
    { id: "placement", label: "Placements", count: counts.placement, color: "var(--placement)" },
    { id: "changes", label: "Holidays & changes", count: counts.changes, color: "var(--changes)" },
    { id: "general", label: "General", count: counts.general, color: "var(--general)" },
  ];

  return filters
    .map(
      (filter) => `
        <button
          class="filter-chip${state.filter === filter.id ? " is-active" : ""}"
          type="button"
          data-filter="${filter.id}"
          style="--chip-color: ${filter.color}"
          aria-pressed="${state.filter === filter.id}"
        >
          <span class="chip-dot" aria-hidden="true"></span>
          ${escapeHTML(filter.label)}
          <span class="chip-count">${filter.count}</span>
        </button>`,
    )
    .join("");
}

function renderNoticeList() {
  const list = document.getElementById("noticeList");
  if (!list || !state.result) return;

  const result = state.result;
  const sorted =
    state.sort === "deadline" ? sortNotices(result.notices, "deadline") : result.notices;
  const visible =
    state.filter === "all" ? sorted : sorted.filter((notice) => notice.category === state.filter);

  document.querySelectorAll(".filter-chip").forEach((chip) => {
    const active = chip.dataset.filter === state.filter;
    chip.classList.toggle("is-active", active);
    chip.setAttribute("aria-pressed", String(active));
  });

  const visibleCount = document.getElementById("visibleCount");
  if (visibleCount) {
    visibleCount.textContent =
      state.filter === "all"
        ? `Showing all ${visible.length}`
        : `Showing ${visible.length} of ${result.notices.length}`;
  }

  if (!visible.length) {
    list.innerHTML = `
      <div class="queue-empty">
        <strong>No notices in this lane.</strong>
        <p>Try another category or show the full queue.</p>
        <button class="text-link" type="button" data-filter="all" style="margin-top:12px">Show all notices</button>
      </div>`;
    return;
  }

  list.innerHTML = visible
    .map((notice, index) => renderNoticeCard(notice, index))
    .join("");
}

function renderNoticeCard(notice, index) {
  const body = getCardBody(notice);
  const expandable = body.length > 220;
  const expanded = state.expanded.has(notice.id);
  const bodyId = `notice-body-${notice.id}`;
  const priorityClass = `priority-${notice.priorityLevel.toLowerCase()}`;

  return `
    <article
      class="notice-card category-${notice.category}"
      data-notice-id="${escapeHTML(notice.id)}"
      style="--i: ${Math.min(index, 8)}"
    >
      <div class="queue-index" aria-hidden="true">${String(index + 1).padStart(2, "0")}</div>
      <div class="notice-main">
        <div class="notice-topline">
          <span class="category-pill">
            <span class="category-dot" aria-hidden="true"></span>
            ${escapeHTML(notice.categoryLabel)}
            <span class="pill-detail">${escapeHTML(notice.categoryDetail)}</span>
          </span>
          <span class="priority-level ${priorityClass}">
            <span class="priority-bars" aria-hidden="true"><i></i><i></i><i></i></span>
            ${escapeHTML(notice.priorityLevel)} priority
          </span>
        </div>

        <h3 class="notice-title">${escapeHTML(notice.title)}</h3>

        ${
          body
            ? `<div class="notice-body-wrap">
                <p class="notice-body${expanded ? " is-expanded" : ""}" id="${escapeHTML(bodyId)}">${escapeHTML(body)}</p>
                ${
                  expandable
                    ? `<button
                        class="expand-button"
                        type="button"
                        data-action="expand"
                        data-id="${escapeHTML(notice.id)}"
                        aria-expanded="${expanded}"
                        aria-controls="${escapeHTML(bodyId)}"
                      >${expanded ? "Show less" : "Read full notice"}</button>`
                    : ""
                }
              </div>`
            : ""
        }

        <div class="notice-footer">
          ${
            notice.signals.length
              ? `<div class="signals">
                  <span class="signals-label">Matched</span>
                  ${notice.signals
                    .map((signal) => `<span class="signal-tag">${escapeHTML(signal)}</span>`)
                    .join("")}
                </div>`
              : `<div class="signals"><span class="signals-label">No strong keyword signals</span></div>`
          }
          <button
            class="copy-card-button"
            type="button"
            data-action="copy-notice"
            data-id="${escapeHTML(notice.id)}"
            aria-label="Copy this notice"
          >
            ${COPY_ICON}
            Copy
          </button>
        </div>
      </div>

      ${renderDeadline(notice.deadline)}
    </article>`;
}

function renderDeadline(deadline) {
  if (!deadline) {
    return `
      <aside class="deadline-box is-empty" aria-label="No date detected">
        <span class="deadline-label">Date</span>
        <span class="no-date-title">Not found</span>
        <span class="no-date-hint">Verify manually</span>
      </aside>`;
  }

  const ariaLabel = `${deadline.label}: ${deadline.longDate}. ${deadline.countdownLabel}.`;

  return `
    <aside class="deadline-box" data-tone="${deadline.tone}" aria-label="${escapeHTML(ariaLabel)}">
      <span class="deadline-label">${escapeHTML(deadline.label)}</span>
      <span class="deadline-date">
        <strong>${escapeHTML(deadline.dateBox.day)}</strong>
        <span>${escapeHTML(deadline.dateBox.month)}</span>
      </span>
      <span class="deadline-weekday">${escapeHTML(deadline.dateBox.weekday)}</span>
      <span class="countdown-pill">${escapeHTML(deadline.countdownLabel)}</span>
    </aside>`;
}

function getCardBody(notice) {
  let body = (notice.content || "").replace(/\s+/g, " ").trim();

  // For a single-line notice the title can be a prefix of the content.
  if (notice.content === notice.text && notice.title) {
    const stem = notice.title.replace(/…$/, "").trim();
    if (body.toLowerCase().startsWith(stem.toLowerCase())) {
      body = body.slice(stem.length).replace(/^[\s:–—-]+/, "").trim();
    }
  }

  if (body === notice.title) return "";
  return body;
}

function handleResultsClick(event) {
  const target = event.target.closest("button");
  if (!target) return;

  if (target.dataset.action === "sample") {
    useSample();
    return;
  }

  if (target.dataset.filter) {
    state.filter = target.dataset.filter;
    saveState();
    renderNoticeList();
    return;
  }

  if (target.dataset.action === "expand") {
    const id = target.dataset.id;
    if (!id) return;
    const body = document.getElementById(`notice-body-${id}`);
    if (!body) return;
    const nowExpanded = !state.expanded.has(id);
    if (nowExpanded) state.expanded.add(id);
    else state.expanded.delete(id);
    body.classList.toggle("is-expanded", nowExpanded);
    target.setAttribute("aria-expanded", String(nowExpanded));
    target.textContent = nowExpanded ? "Show less" : "Read full notice";
    return;
  }

  if (target.dataset.action === "copy-notice") {
    copySingleNotice(target.dataset.id);
  }
}

async function copySingleNotice(id) {
  const notice = state.result?.notices.find((item) => item.id === id);
  if (!notice) return;

  const lines = [notice.title];
  if (notice.deadline) {
    const prefix = notice.deadline.kind === "deadline" ? "Due" : "Date";
    lines.push(`${prefix}: ${notice.deadline.longDate} (${notice.deadline.countdownLabel})`);
  }
  lines.push("", notice.text);

  const copied = await copyToClipboard(lines.join("\n"));
  showToast(
    copied ? "Notice copied to clipboard." : "Clipboard access was blocked by the browser.",
    copied ? "success" : "error",
  );
}

async function copyDigest() {
  if (!state.result?.notices.length) return;

  try {
    const digest = buildDigest(state.result, new Date());
    const important = state.result.notices.filter((notice) => notice.isImportant);
    const count = important.length || Math.min(5, state.result.notices.length);
    const copied = await copyToClipboard(digest);
    showToast(
      copied
        ? `Clean digest copied — ${count} important notice${count === 1 ? "" : "s"}.`
        : "Clipboard access was blocked by the browser.",
      copied ? "success" : "error",
    );
  } catch (error) {
    console.error(error);
    showToast("The digest could not be generated. Try rescanning.", "error");
  }
}

function exportCalendar() {
  if (!state.result?.stats.upcomingCount) {
    showToast("There are no upcoming dates to export.", "error");
    return;
  }

  try {
    const ics = buildICS(state.result.notices, new Date());
    const now = new Date();
    const filename = `noticeradar-deadlines-${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(
      now.getDate(),
    )}.ics`;
    const blob = new Blob([ics], { type: "text/calendar;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1200);

    const count = state.result.stats.upcomingCount;
    showToast(`Calendar exported — ${count} upcoming date${count === 1 ? "" : "s"}.`);
  } catch (error) {
    console.error(error);
    showToast("The calendar could not be exported. Try rescanning.", "error");
  }
}

function updateActions() {
  const hasNotices = Boolean(state.result?.notices.length);
  const upcoming = state.result?.stats.upcomingCount || 0;

  els.digestButton.disabled = !hasNotices;
  els.icsButton.disabled = !hasNotices || upcoming === 0;

  els.digestButton.title = hasNotices
    ? "Copy a clean digest of urgent and dated notices"
    : "Scan some notices first";
  els.icsButton.title = upcoming
    ? `Export ${upcoming} upcoming date${upcoming === 1 ? "" : "s"} as an .ics calendar`
    : "No upcoming dates to export";
}

function useSample() {
  if (state.scanning || state.ocrBusy) return;
  state.raw = createSampleNotices();
  els.input.value = state.raw;
  state.result = null;
  state.expanded.clear();
  hideOcrPanel();
  updateInputMeta();
  els.input.focus({ preventScroll: true });
  saveState();
  runScan({ source: "sample" });
}

function clearAll() {
  if (state.ocrBusy) return;
  if (scanTimer) clearTimeout(scanTimer);
  scanTimer = null;
  state.scanning = false;
  state.result = null;
  state.lastAnalyzedRaw = "";
  state.raw = "";
  state.filter = "all";
  state.expanded.clear();

  els.input.value = "";
  els.scanButton.disabled = false;
  els.scanButton.classList.remove("is-scanning");
  els.scanButton.removeAttribute("aria-busy");
  els.scanAnnouncement.textContent = "";
  hideOcrPanel();
  updateInputMeta();
  renderEmptyState();
  updateActions();
  syncToolButtons();
  removeState();
  els.input.focus();

  showToast("Notice dump cleared.");
}

/* =========================================================
   Photo OCR — Tesseract.js, fully client-side
   ========================================================= */

function choosePhotos() {
  if (state.ocrBusy || state.scanning) return;

  // A real user gesture must reach input.click() directly. The input is
  // visually hidden (not display:none) so mobile browsers still open the
  // camera/gallery sheet and desktop browsers open the file picker.
  const input = els.photoInput;
  if (!input) {
    showToast("The photo picker is unavailable in this browser.", "error");
    return;
  }

  try {
    input.click();
  } catch (error) {
    console.error(error);
    showToast("The photo picker could not open. Try tapping Upload photo again.", "error");
  }
}

async function handlePhotoSelection(event) {
  const input = event.currentTarget;
  const files = Array.from(input.files || []);
  input.value = "";

  if (!files.length || state.ocrBusy) return;

  const images = files.filter(isLikelyImage);
  if (!images.length) {
    showToast("Choose a JPG, PNG or WEBP photo of the notice.", "error");
    return;
  }

  const selected = images.slice(0, OCR_MAX_PHOTOS);
  if (images.length > selected.length) {
    showToast(
      `Only the first ${OCR_MAX_PHOTOS} photos are scanned at a time.`,
      "error",
    );
  }

  await scanPhotoNotices(selected);
}

function isLikelyImage(file) {
  if (file.type && file.type.startsWith("image/")) return true;
  return /\.(?:jpe?g|png|webp|bmp|gif|tiff?)$/i.test(file.name || "");
}

async function scanPhotoNotices(files) {
  if (!files.length || state.ocrBusy) return;

  state.ocrBusy = true;
  ocrBatch = { total: files.length, index: 0 };
  ocrEngineReady = false;
  showOcrPanel();
  setOcrProgress("Preparing photo…", null, OCR_HINT_DEFAULT);
  updateInputMeta();
  syncToolButtons();

  const texts = [];
  let fatal = null;

  try {
    const worker = await getOcrWorker();
    ocrEngineReady = true;

    for (let index = 0; index < files.length; index += 1) {
      ocrBatch.index = index;
      setOcrProgress(
        `Preparing photo ${index + 1} of ${files.length}…`,
        null,
        "Keep the whole notice in frame. Sharp, straight-on photos read best.",
      );

      let canvas;
      try {
        canvas = await prepareNoticeImage(files[index]);
      } catch (error) {
        console.warn("Notice photo could not be decoded:", files[index].name, error);
        continue;
      }

      try {
        const result = await worker.recognize(canvas);
        const text = cleanOcrText(result?.data?.text || "");
        if (countOcrCharacters(text) >= OCR_MIN_CHARACTERS) {
          texts.push(text);
        }
      } catch (error) {
        console.error("OCR recognition failed:", error);
        fatal = error;
        break;
      }
    }
  } catch (error) {
    console.error("OCR engine could not start:", error);
    fatal = error;
  } finally {
    state.ocrBusy = false;
    ocrBatch = null;
    updateInputMeta();
    syncToolButtons();
  }

  if (fatal) {
    await resetOcrWorker();
  }

  if (!texts.length) {
    if (fatal) {
      showOcrError(
        "The OCR engine couldn’t start.",
        "Check your internet connection and try again. The first scan downloads the OCR engine from a CDN.",
      );
      showToast("The OCR engine couldn’t load. Check your connection and retry.", "error");
    } else {
      showOcrError(
        "No readable text found.",
        "Fill the frame with the notice and avoid glare. JPG, PNG and WEBP photos work best.",
      );
      showToast("No text could be read. Try a sharper, straighter photo.", "error");
    }
    updateInputMeta();
    return;
  }

  appendPhotoText(texts);

  const failed = files.length - texts.length;
  showOcrSuccess(texts.length, files.length, Boolean(fatal));
  state.raw = els.input.value.trim();
  runAnalysis({ instant: true, scroll: true });

  showToast(
    failed
      ? `Added text from ${texts.length} of ${files.length} photos and ranked it.`
      : `Added text from ${texts.length} notice photo${texts.length === 1 ? "" : "s"} and ranked it.`,
  );
}

function showOcrPanel() {
  els.ocrPanel.hidden = false;
  els.ocrPanel.classList.remove("is-success", "is-error");
  els.ocrPanel.setAttribute("aria-busy", "true");
  els.ocrProgressBar.setAttribute("aria-valuenow", "0");
  els.ocrProgressFill.style.width = "0%";
  els.ocrPercent.textContent = "0%";
  els.ocrHint.textContent = OCR_HINT_DEFAULT;
}

function hideOcrPanel() {
  if (state.ocrBusy) return;
  els.ocrPanel.hidden = true;
  els.ocrPanel.classList.remove("is-success", "is-error");
  els.ocrPanel.removeAttribute("aria-busy");
  els.ocrTrack?.classList.remove("is-indeterminate");
  els.ocrProgressBar.setAttribute("aria-valuenow", "0");
  els.ocrProgressFill.style.width = "0%";
  els.ocrPercent.textContent = "0%";
  els.ocrHint.textContent = OCR_HINT_DEFAULT;
}

function setOcrProgress(label, percent, hint) {
  if (label && els.ocrStatusText.textContent !== label) {
    els.ocrStatusText.textContent = label;
  }

  if (percent == null) {
    els.ocrPercent.textContent = "…";
    els.ocrTrack.classList.add("is-indeterminate");
    els.ocrProgressBar.removeAttribute("aria-valuenow");
  } else {
    const value = Math.max(0, Math.min(100, Math.round(percent)));
    els.ocrTrack.classList.remove("is-indeterminate");
    els.ocrPercent.textContent = `${value}%`;
    els.ocrProgressFill.style.width = `${value}%`;
    els.ocrProgressBar.setAttribute("aria-valuenow", String(value));
  }

  if (hint && els.ocrHint.textContent !== hint) {
    els.ocrHint.textContent = hint;
  }
}

function showOcrSuccess(count, total, engineFailed) {
  els.ocrPanel.hidden = false;
  els.ocrPanel.classList.remove("is-error");
  els.ocrPanel.classList.add("is-success");
  els.ocrPanel.setAttribute("aria-busy", "false");
  els.ocrTrack.classList.remove("is-indeterminate");
  els.ocrProgressFill.style.width = "100%";
  els.ocrPercent.textContent = "100%";
  els.ocrProgressBar.setAttribute("aria-valuenow", "100");

  els.ocrStatusText.textContent =
    count === total
      ? `Text extracted from ${count} notice photo${count === 1 ? "" : "s"}.`
      : `Read ${count} of ${total} notice photos.`;

  if (engineFailed) {
    els.ocrHint.textContent =
      "The OCR engine stopped early. Text from the readable photos was added and ranked.";
  } else if (count < total) {
    els.ocrHint.textContent =
      "Text from the readable photos was added and ranked. OCR can misread small print — check dates.";
  } else {
    els.ocrHint.textContent =
      "Added to the notice box and ranked. OCR can misread small print — double-check dates.";
  }
}

function showOcrError(title, hint) {
  els.ocrPanel.hidden = false;
  els.ocrPanel.classList.remove("is-success");
  els.ocrPanel.classList.add("is-error");
  els.ocrPanel.setAttribute("aria-busy", "false");
  els.ocrTrack.classList.remove("is-indeterminate");
  els.ocrProgressFill.style.width = "100%";
  els.ocrPercent.textContent = "!";
  els.ocrProgressBar.setAttribute("aria-valuenow", "0");
  els.ocrStatusText.textContent = title;
  els.ocrHint.textContent = hint;
}

function handleOcrLog(message) {
  if (!state.ocrBusy || !ocrBatch) return;

  const status = message?.status || "";
  const progress = Number.isFinite(message?.progress) ? message.progress : 0;

  if (status === "recognizing text") {
    ocrEngineReady = true;
    const overall = ((ocrBatch.index + Math.min(1, Math.max(0, progress))) / ocrBatch.total) * 100;
    setOcrProgress(
      `Scanning notice paper ${ocrBatch.index + 1} of ${ocrBatch.total}…`,
      Math.min(99, overall),
      null,
    );
    return;
  }

  if (!ocrEngineReady) {
    setOcrProgress(OCR_STATUS_LABELS[status] || "Preparing OCR engine…", null, null);
  }
}

function loadTesseract() {
  if (window.Tesseract?.createWorker) {
    return Promise.resolve(window.Tesseract);
  }

  if (!tesseractLoader) {
    tesseractLoader = new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = TESSERACT_CDN;
      script.async = true;

      const timer = window.setTimeout(() => {
        reject(new Error("Tesseract.js timed out while loading."));
      }, 45000);

      script.addEventListener(
        "load",
        () => {
          window.clearTimeout(timer);
          if (window.Tesseract?.createWorker) resolve(window.Tesseract);
          else reject(new Error("Tesseract.js loaded without createWorker()."));
        },
        { once: true },
      );

      script.addEventListener(
        "error",
        () => {
          window.clearTimeout(timer);
          reject(new Error("Tesseract.js could not be loaded from the CDN."));
        },
        { once: true },
      );

      document.head.appendChild(script);
    }).catch((error) => {
      tesseractLoader = null;
      throw error;
    });
  }

  return tesseractLoader;
}

async function getOcrWorker() {
  if (!ocrWorkerPromise) {
    ocrWorkerPromise = (async () => {
      const Tesseract = await loadTesseract();
      const worker = await Tesseract.createWorker("eng", 1, {
        logger: handleOcrLog,
        errorHandler: (error) => console.error("Tesseract worker error:", error),
      });
      ocrWorker = worker;
      return worker;
    })().catch((error) => {
      ocrWorkerPromise = null;
      ocrWorker = null;
      throw error;
    });
  }

  return ocrWorkerPromise;
}

async function resetOcrWorker() {
  const worker = ocrWorker;
  ocrWorker = null;
  ocrWorkerPromise = null;
  ocrEngineReady = false;
  if (!worker) return;

  try {
    await worker.terminate();
  } catch (error) {
    console.warn("OCR worker termination failed:", error);
  }
}

async function prepareNoticeImage(file) {
  if (file.size > 30 * 1024 * 1024) {
    throw new Error("Photo is larger than 30 MB.");
  }

  const decoded = await decodeNoticeImage(file);
  try {
    const width = decoded.source.width || decoded.source.naturalWidth || 0;
    const height = decoded.source.height || decoded.source.naturalHeight || 0;

    if (width < 80 || height < 80) {
      throw new Error("Photo is too small to read.");
    }

    const longest = Math.max(width, height);
    let scale = 1;
    if (longest > OCR_MAX_EDGE) scale = OCR_MAX_EDGE / longest;
    else if (longest < OCR_MIN_EDGE) scale = Math.min(2.2, OCR_MIN_EDGE / longest);

    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(width * scale));
    canvas.height = Math.max(1, Math.round(height * scale));

    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) throw new Error("Canvas is unavailable.");

    // Flatten transparency onto white so OCR never sees a black page.
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = "high";
    context.drawImage(decoded.source, 0, 0, canvas.width, canvas.height);

    enhanceNoticeCanvas(context, canvas.width, canvas.height);
    return canvas;
  } finally {
    decoded.release();
  }
}

async function decodeNoticeImage(file) {
  if (typeof window.createImageBitmap === "function") {
    try {
      const bitmap = await window.createImageBitmap(file, { imageOrientation: "from-image" });
      return { source: bitmap, release: () => bitmap.close?.() };
    } catch {
      try {
        const bitmap = await window.createImageBitmap(file);
        return { source: bitmap, release: () => bitmap.close?.() };
      } catch {
        // Fall through to the <img> decoder for older browsers.
      }
    }
  }

  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.decoding = "async";
    image.src = url;

    if (typeof image.decode === "function") {
      await image.decode();
    } else {
      await new Promise((resolve, reject) => {
        image.addEventListener("load", resolve, { once: true });
        image.addEventListener("error", () => reject(new Error("Image decode failed.")), {
          once: true,
        });
      });
    }

    return { source: image, release: () => URL.revokeObjectURL(url) };
  } catch (error) {
    URL.revokeObjectURL(url);
    throw error;
  }
}

function enhanceNoticeCanvas(context, width, height) {
  let image;
  try {
    image = context.getImageData(0, 0, width, height);
  } catch {
    return;
  }

  const data = image.data;
  const histogram = new Uint32Array(256);

  for (let index = 0; index < data.length; index += 4) {
    const gray = Math.round(data[index] * 0.299 + data[index + 1] * 0.587 + data[index + 2] * 0.114);
    histogram[gray] += 1;
    data[index] = gray;
    data[index + 1] = gray;
    data[index + 2] = gray;
  }

  const pixels = width * height;
  const tail = Math.max(1, Math.floor(pixels * 0.015));

  let cumulative = 0;
  let low = 0;
  for (let value = 0; value < 256; value += 1) {
    cumulative += histogram[value];
    if (cumulative >= tail) {
      low = value;
      break;
    }
  }

  cumulative = 0;
  let high = 255;
  for (let value = 255; value >= 0; value -= 1) {
    cumulative += histogram[value];
    if (cumulative >= tail) {
      high = value;
      break;
    }
  }

  if (high - low < 20) {
    context.putImageData(image, 0, 0);
    return;
  }

  const range = high - low;
  const lookup = new Uint8ClampedArray(256);
  for (let value = 0; value < 256; value += 1) {
    lookup[value] = ((value - low) * 255) / range;
  }

  for (let index = 0; index < data.length; index += 4) {
    const value = lookup[data[index]];
    data[index] = value;
    data[index + 1] = value;
    data[index + 2] = value;
  }

  context.putImageData(image, 0, 0);
}

function cleanOcrText(raw) {
  if (!raw) return "";

  const lines = String(raw)
    .replace(/\r\n?/g, "\n")
    .replace(/\u00a0/g, " ")
    .split("\n")
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter((line) => /[\p{L}\p{N}]/u.test(line))
    .filter((line) => !/^page\s*\d+(?:\s*(?:of|\/)\s*\d+)?$/i.test(line));

  if (!lines.length) return "";

  return lines
    .join(" ")
    .replace(/\s+([,.;:!?])/g, "$1")
    .replace(/\s{2,}/g, " ")
    .trim();
}

function countOcrCharacters(text) {
  return (String(text).match(/[\p{L}\p{N}]/gu) || []).length;
}

function appendPhotoText(texts) {
  const unique = [];
  const seen = new Set();

  for (const text of texts) {
    const key = text.toLowerCase().replace(/\s+/g, " ");
    if (!key || seen.has(key)) continue;
    seen.add(key);
    unique.push(text);
  }

  const existing = els.input.value.replace(/\s+$/, "");
  const addition = unique.join("\n\n");
  els.input.value = existing ? `${existing}\n\n${addition}` : addition;
}

function syncToolButtons() {
  const busy = state.ocrBusy || state.scanning;
  els.uploadButton.disabled = busy;
  els.sampleButton.disabled = busy;
  els.clearButton.disabled = state.ocrBusy;
  els.scanButton.disabled = busy;

  if (state.ocrBusy) {
    els.uploadButton.setAttribute("aria-busy", "true");
  } else {
    els.uploadButton.removeAttribute("aria-busy");
  }
}

function openRulebook() {
  if (typeof els.rulebookDialog.showModal === "function") {
    els.rulebookDialog.showModal();
  } else {
    els.rulebookDialog.setAttribute("open", "");
  }
}

function restoreState() {
  try {
    const stored = JSON.parse(localStorage.getItem(STORAGE_KEY) || "null");
    if (!stored || typeof stored !== "object") return;

    if (typeof stored.raw === "string") state.raw = stored.raw;
    if (["all", "urgent", "placement", "changes", "general"].includes(stored.filter)) {
      state.filter = stored.filter;
    }
    if (["smart", "deadline"].includes(stored.sort)) {
      state.sort = stored.sort;
    }
  } catch {
    // A blocked localStorage should never stop the scanner.
  }
}

function saveState() {
  try {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        raw: state.raw || els.input.value,
        filter: state.filter,
        sort: state.sort,
      }),
    );
  } catch {
    // Private browsing and file:// policies may block storage.
  }
}

function removeState() {
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Ignore storage restrictions.
  }
}

async function copyToClipboard(text) {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall through to the legacy copy path.
  }

  try {
    const area = document.createElement("textarea");
    area.value = text;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.top = "-9999px";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.select();
    const copied = document.execCommand("copy");
    area.remove();
    return copied;
  } catch {
    return false;
  }
}

function showToast(message, type = "success") {
  if (toastTimer) clearTimeout(toastTimer);
  els.toast.textContent = message;
  els.toast.classList.toggle("is-error", type === "error");
  els.toast.classList.add("is-visible");
  toastTimer = window.setTimeout(() => {
    els.toast.classList.remove("is-visible");
  }, 3600);
}

function createSampleNotices() {
  const today = new Date();
  const d = (offset) => addDays(today, offset);
  const numeric = (date) =>
    `${pad(date.getDate())}/${pad(date.getMonth() + 1)}/${date.getFullYear()}`;
  const worded = (date) =>
    new Intl.DateTimeFormat("en-GB", {
      day: "numeric",
      month: "long",
      year: "numeric",
    }).format(date);

  const feeDate = d(3);
  const ticketDate = d(2);
  const examDate = d(6);
  const placementDate = d(8);
  const scheduleDate = d(1);
  const holidayDate = d(5);
  const workshopDate = d(10);

  return [
    `[Forwarded many times]
Semester 5 exam fee — last date ${numeric(feeDate)}
All students must pay ₹2,500 through the fee portal before 5:00 PM. A late fee of ₹200 will apply after the deadline. Hall tickets will be withheld for unpaid candidates.`,

    `[Forwarded many times]
Semester 5 exam fee — last date ${numeric(feeDate)}
All students must pay ₹2,500 through the fee portal before 5:00 PM. A late fee of ₹200 will apply after the deadline. Hall tickets will be withheld for unpaid candidates. Please share with all Semester 5 students.`,

    `Hall ticket download — on or before ${worded(ticketDate)}
Hall tickets for the semester examinations can be downloaded from the student portal. The first theory exam will be held on ${numeric(examDate)}. Students with pending fees will not be permitted to download the hall ticket.`,

    `TCS Digital campus placement drive
Eligible final-year students must register through the placement cell. Last date to register: ${worded(placementDate)}. Pre-placement talk on ${numeric(d(7))}, interviews on ${numeric(d(8))}. Bring three copies of your resume.`,

    `Revised Semester 5 timetable
The revised class timetable will be effective from ${numeric(scheduleDate)}. The 9:00 AM Data Structures class has been shifted to Room B-204. Check the department notice board for the full schedule.`,

    `College holiday — ${worded(holidayDate)}
College will remain closed on ${worded(holidayDate)} on account of the local festival. Hostel mess will function as usual. Regular classes will resume on the next working day.`,

    `Library workshop — research databases
The central library will conduct a workshop on research databases on ${numeric(workshopDate)} at 2:00 PM. Interested students can register at the library help desk.`,

    `New evening snack menu at the canteen
The canteen has introduced a new evening snack menu this week. Feedback can be shared with the student council.`,
  ].join("\n\n");
}

function addDays(date, days) {
  const result = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  result.setDate(result.getDate() + days);
  return result;
}

function pad(value) {
  return String(value).padStart(2, "0");
}

function escapeHTML(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

init();
