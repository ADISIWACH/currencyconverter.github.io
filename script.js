// Keyless rate services. A fallback keeps the converter working if one is busy.
const RATE_SOURCES = [
  (from) => `https://latest.currency-api.pages.dev/v1/currencies/${from}.json`,
  (from) => `https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@latest/v1/currencies/${from}.json`,
];

const AUTO_REFRESH_MS = 60_000;
const CACHE_MS = 5 * 60_000;
const REQUEST_TIMEOUT_MS = 8_000;

// The old selector was ".amount input", but no such element exists in the HTML.
// That threw an error at page load and stopped all conversions.
const amountInput = document.querySelector(".field__input");
const fromSelect = document.querySelector(".from select");
const toSelect = document.querySelector(".to select");
const swapBtn = document.querySelector(".swap-btn");
const form = document.querySelector(".board__form");
const resultEl = document.querySelector(".result-amount");
const equationEl = document.querySelector(".result-equation");
const rateLineEl = document.querySelector(".rate-line");
const statusEl = document.querySelector(".status");
const card = document.querySelector(".board");

let state = { rate: null, from: null, to: null };
const rateTables = new Map();
let requestSeq = 0;

function populateSelect(select, defaultCode) {
  select.replaceChildren();
  for (const code of Object.keys(countryList).sort()) {
    const option = new Option(code, code, false, code === defaultCode);
    select.add(option);
  }
}

function updateFlag(select) {
  const code = select.value;
  const countryCode = countryList[code];
  const img = select.closest(".select-container").querySelector("img");
  img.src = `https://flagsapi.com/${countryCode}/flat/64.png`;
  img.alt = `${code} flag`;
}

function setStatus(text, isError = false) {
  statusEl.textContent = text;
  statusEl.classList.toggle("status--error", isError);
}

function currentAmount() {
  const amount = Number.parseFloat(amountInput.value);
  return Number.isFinite(amount) && amount >= 0 ? amount : 0;
}

function formatNumber(number, maxDecimals = 2) {
  return number.toLocaleString(undefined, {
    maximumFractionDigits: maxDecimals,
    minimumFractionDigits: Math.min(2, maxDecimals),
  });
}

function render() {
  if (state.rate == null) return;
  const result = currentAmount() * state.rate;
  equationEl.textContent = `${fromSelect.value} → ${toSelect.value}`;
  resultEl.textContent = formatNumber(result);
  rateLineEl.textContent = `1 ${fromSelect.value} = ${formatNumber(state.rate, 6)} ${toSelect.value}`;
  resultEl.classList.remove("flash");
  void resultEl.offsetWidth;
  resultEl.classList.add("flash");
}

async function fetchTable(from) {
  const cached = rateTables.get(from);
  if (cached && Date.now() - cached.fetchedAt < CACHE_MS) return cached.table;

  let lastError;
  for (const buildUrl of RATE_SOURCES) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    try {
      const response = await fetch(buildUrl(from), {
        signal: controller.signal,
        cache: "force-cache",
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const data = await response.json();
      const table = data[from];
      if (!table || typeof table !== "object") throw new Error("Invalid rate data");
      rateTables.set(from, { table, fetchedAt: Date.now() });
      return table;
    } catch (error) {
      lastError = error;
    } finally {
      clearTimeout(timer);
    }
  }
  throw lastError || new Error("All rate services failed");
}

async function refreshRate({ silent = false } = {}) {
  const seq = ++requestSeq;
  const from = fromSelect.value.toLowerCase();
  const to = toSelect.value.toLowerCase();
  card.classList.add("board--loading");
  if (!silent) setStatus("Getting the live rate…");

  try {
    // Each base-currency table is cached, so switching targets is instant.
    const table = await fetchTable(from);
    const rate = table[to];
    if (typeof rate !== "number" || !Number.isFinite(rate)) throw new Error("Currency not found");
    if (seq !== requestSeq) return;

    state = { rate, from, to };
    render();
    setStatus(`Live rate · updated ${new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`);
  } catch (error) {
    if (seq !== requestSeq) return;
    setStatus("Couldn’t reach the rate service. Check your connection and try again.", true);
  } finally {
    if (seq === requestSeq) card.classList.remove("board--loading");
  }
}

populateSelect(fromSelect, "USD");
populateSelect(toSelect, "INR");
updateFlag(fromSelect);
updateFlag(toSelect);

amountInput.addEventListener("input", render);
[fromSelect, toSelect].forEach((select) => {
  select.addEventListener("change", () => {
    updateFlag(select);
    refreshRate();
  });
});

swapBtn.addEventListener("click", () => {
  [fromSelect.value, toSelect.value] = [toSelect.value, fromSelect.value];
  updateFlag(fromSelect);
  updateFlag(toSelect);
  swapBtn.classList.add("spin");
  setTimeout(() => swapBtn.classList.remove("spin"), 400);

  if (state.rate && state.from === toSelect.value.toLowerCase() && state.to === fromSelect.value.toLowerCase()) {
    state = { rate: 1 / state.rate, from: fromSelect.value.toLowerCase(), to: toSelect.value.toLowerCase() };
    render();
  }
  refreshRate({ silent: true });
});

form.addEventListener("submit", (event) => {
  event.preventDefault();
  refreshRate();
});

window.addEventListener("load", () => refreshRate());
setInterval(() => {
  if (document.visibilityState === "visible") refreshRate({ silent: true });
}, AUTO_REFRESH_MS);
