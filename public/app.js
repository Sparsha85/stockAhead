const state = {
  query: "",
  market: "ALL",
  selectedTicker: null,
  suggestions: [],
  activeSuggestion: -1,
  loadingSuggestions: false,
  runningForecast: false,
  result: null
};

const elements = {
  input: document.getElementById("tickerInput"),
  clearBtn: document.getElementById("clearBtn"),
  marketFilters: document.getElementById("marketFilters"),
  suggestions: document.getElementById("suggestions"),
  selectedTicker: document.getElementById("selectedTicker"),
  forecastBtn: document.getElementById("forecastBtn"),
  statusBanner: document.getElementById("statusBanner"),
  results: document.getElementById("results"),
  assetName: document.getElementById("assetName"),
  assetMeta: document.getElementById("assetMeta"),
  spotPrice: document.getElementById("spotPrice"),
  spotAsOf: document.getElementById("spotAsOf"),
  predictionGrid: document.getElementById("predictionGrid"),
  adviceBadge: document.getElementById("adviceBadge"),
  adviceText: document.getElementById("adviceText"),
  executionPlan: document.getElementById("executionPlan"),
  factorList: document.getElementById("factorList"),
  newsList: document.getElementById("newsList")
};

let searchTimer = null;

function escapeHtml(input) {
  return String(input)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function formatCurrency(value, currency = "USD") {
  if (!Number.isFinite(value)) return "-";
  try {
    return new Intl.NumberFormat("en-US", {
      style: "currency",
      currency,
      maximumFractionDigits: currency === "JPY" ? 0 : 2
    }).format(value);
  } catch (_error) {
    return `${value.toFixed(2)} ${currency}`;
  }
}

function formatDate(value) {
  if (!value) return "-";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "-";
  return new Intl.DateTimeFormat("en-US", {
    year: "numeric",
    month: "short",
    day: "2-digit"
  }).format(date);
}

function showStatus(message, kind = "loading") {
  elements.statusBanner.textContent = message;
  elements.statusBanner.className = `status-banner ${kind}`;
}

function hideStatus() {
  elements.statusBanner.textContent = "";
  elements.statusBanner.className = "status-banner hidden";
}

function updateForecastButton() {
  elements.forecastBtn.disabled = !state.selectedTicker || state.runningForecast;
}

function clearSelection() {
  state.selectedTicker = null;
  elements.selectedTicker.textContent = "No ticker selected";
  updateForecastButton();
}

function renderSuggestions() {
  if (!state.suggestions.length) {
    elements.suggestions.classList.remove("visible");
    elements.suggestions.innerHTML = "";
    return;
  }

  elements.suggestions.classList.add("visible");
  elements.suggestions.innerHTML = state.suggestions
    .map((item, index) => {
      const activeClass = index === state.activeSuggestion ? "suggestion-item active" : "suggestion-item";
      return `<li class="${activeClass}" data-index="${index}" role="option">
        <span class="suggest-symbol">${escapeHtml(item.symbol)}</span>
        <span class="suggest-meta">${escapeHtml(item.name)} • ${escapeHtml(item.exchange || "N/A")} • ${escapeHtml(item.currency || "USD")} • ${escapeHtml(item.region || "US")}</span>
      </li>`;
    })
    .join("");
}

function setSelection(item) {
  state.selectedTicker = item;
  elements.input.value = `${item.symbol} - ${item.name}`;
  elements.selectedTicker.textContent = `Selected: ${item.symbol} (${item.exchange || "N/A"}, ${item.currency || "USD"})`;
  state.suggestions = [];
  state.activeSuggestion = -1;
  renderSuggestions();
  updateForecastButton();
}

async function fetchSuggestions(query) {
  state.loadingSuggestions = true;
  try {
    const response = await fetch(`/api/search?q=${encodeURIComponent(query)}&market=${encodeURIComponent(state.market)}`);
    if (!response.ok) throw new Error("Search failed");
    const payload = await response.json();
    state.suggestions = Array.isArray(payload.results) ? payload.results : [];
    state.activeSuggestion = state.suggestions.length ? 0 : -1;
    renderSuggestions();
  } catch (_error) {
    state.suggestions = [];
    state.activeSuggestion = -1;
    renderSuggestions();
  } finally {
    state.loadingSuggestions = false;
  }
}

function onInputChange(event) {
  const value = event.target.value.trim();
  state.query = value;

  if (!state.selectedTicker || !value.startsWith(state.selectedTicker.symbol)) {
    clearSelection();
  }

  if (searchTimer) clearTimeout(searchTimer);
  searchTimer = setTimeout(() => {
    fetchSuggestions(value);
  }, 220);
}

function onInputKeyDown(event) {
  if (!state.suggestions.length) {
    if (event.key === "Enter" && state.selectedTicker && !state.runningForecast) {
      runForecast();
    }
    return;
  }

  if (event.key === "ArrowDown") {
    event.preventDefault();
    state.activeSuggestion = Math.min(state.activeSuggestion + 1, state.suggestions.length - 1);
    renderSuggestions();
  } else if (event.key === "ArrowUp") {
    event.preventDefault();
    state.activeSuggestion = Math.max(state.activeSuggestion - 1, 0);
    renderSuggestions();
  } else if (event.key === "Enter") {
    event.preventDefault();
    const selection = state.suggestions[state.activeSuggestion];
    if (selection) setSelection(selection);
  } else if (event.key === "Escape") {
    state.suggestions = [];
    state.activeSuggestion = -1;
    renderSuggestions();
  }
}

function renderPredictions(payload) {
  elements.predictionGrid.innerHTML = payload.predictions
    .map((prediction) => {
      const directionClass = prediction.changePct >= 0 ? "up" : "down";
      const sign = prediction.changePct >= 0 ? "+" : "";
      return `<article class="prediction-card">
        <p class="prediction-horizon">${prediction.months} months</p>
        <p class="prediction-price">${formatCurrency(prediction.price, payload.currency)}</p>
        <p class="prediction-change ${directionClass}">
          ${sign}${prediction.changePct}% • range ${formatCurrency(prediction.low, payload.currency)} - ${formatCurrency(prediction.high, payload.currency)}
        </p>
        <p class="prediction-change">target around ${formatDate(prediction.targetDate)}</p>
      </article>`;
    })
    .join("");
}

function badgeClass(action) {
  const upper = action.toUpperCase();
  if (upper.includes("BUY")) return "buy";
  if (upper.includes("SELL")) return "sell";
  return "hold";
}

function renderExecutionPlan(payload) {
  const rows = [];

  if (payload.advice.buyPlan) {
    rows.push(`
      <div class="plan-item">
        <span class="plan-label">Buy Zone</span>
        <div class="plan-value">${formatCurrency(payload.advice.buyPlan.targetPrice, payload.currency)} by ${formatDate(payload.advice.buyPlan.expectedBy)}</div>
        <div class="factor-detail">${escapeHtml(payload.advice.buyPlan.note)}</div>
      </div>
    `);
  }

  if (payload.advice.sellPlan) {
    rows.push(`
      <div class="plan-item">
        <span class="plan-label">Sell Zone</span>
        <div class="plan-value">${formatCurrency(payload.advice.sellPlan.targetPrice, payload.currency)} by ${formatDate(payload.advice.sellPlan.expectedBy)}</div>
        <div class="factor-detail">${escapeHtml(payload.advice.sellPlan.note)}</div>
      </div>
    `);
  }

  rows.push(`
    <div class="plan-item">
      <span class="plan-label">Hold Guidance</span>
      <div class="plan-value">${payload.advice.holdDurationMonths} months (until ${formatDate(payload.advice.holdUntil)})</div>
      <div class="factor-detail">Confidence ${payload.advice.confidence}%</div>
    </div>
  `);

  elements.executionPlan.innerHTML = rows.join("");
}

function renderFactors(payload) {
  elements.factorList.innerHTML = payload.factors
    .map((factor) => {
      const scorePrefix = factor.score > 0 ? "+" : "";
      return `<article class="factor-item">
        <div class="factor-row">
          <p class="factor-title">${escapeHtml(factor.label)}</p>
          <p class="factor-score">${scorePrefix}${factor.score}</p>
        </div>
        <p class="factor-detail">${escapeHtml(factor.detail)}</p>
      </article>`;
    })
    .join("");
}

function renderNews(payload) {
  if (!payload.news || !payload.news.length) {
    elements.newsList.innerHTML = `<article class="news-item"><p class="news-title">No recent headlines available for this symbol.</p></article>`;
    return;
  }

  elements.newsList.innerHTML = payload.news
    .map((entry) => {
      const publisher = entry.publisher || "Market source";
      const when = entry.publishedAt ? formatDate(entry.publishedAt) : "recent";
      const score = Number.isFinite(entry.score) ? `${entry.score > 0 ? "+" : ""}${entry.score.toFixed(2)} sentiment` : "";
      const title = escapeHtml(entry.title);
      if (entry.link) {
        return `<article class="news-item">
          <p class="news-title"><a href="${encodeURI(entry.link)}" target="_blank" rel="noreferrer">${title}</a></p>
          <p class="news-meta">${escapeHtml(publisher)} • ${escapeHtml(when)} ${score ? `• ${escapeHtml(score)}` : ""}</p>
        </article>`;
      }
      return `<article class="news-item">
        <p class="news-title">${title}</p>
        <p class="news-meta">${escapeHtml(publisher)} • ${escapeHtml(when)} ${score ? `• ${escapeHtml(score)}` : ""}</p>
      </article>`;
    })
    .join("");
}

function renderResult(payload) {
  elements.results.classList.remove("hidden");
  elements.assetName.textContent = `${payload.name} (${payload.symbol})`;
  elements.assetMeta.textContent = `${payload.exchange || "Unknown exchange"} • ${payload.region} • ${payload.currency}`;
  elements.spotPrice.textContent = formatCurrency(payload.currentPrice, payload.currency);
  elements.spotAsOf.textContent = `As of ${formatDate(payload.asOf)}`;

  renderPredictions(payload);

  elements.adviceBadge.textContent = payload.advice.action;
  elements.adviceBadge.className = `advice-badge ${badgeClass(payload.advice.action)}`;
  elements.adviceText.textContent = payload.advice.rationale;

  renderExecutionPlan(payload);
  renderFactors(payload);
  renderNews(payload);
}

async function runForecast() {
  if (!state.selectedTicker || state.runningForecast) return;

  state.runningForecast = true;
  updateForecastButton();
  showStatus("Scanning price history, benchmark indices, and news factors...", "loading");

  try {
    const response = await fetch(`/api/analyze?symbol=${encodeURIComponent(state.selectedTicker.symbol)}&liveOnly=1`);
    if (!response.ok) {
      const errorPayload = await response.json().catch(() => null);
      const message = errorPayload && errorPayload.error ? errorPayload.error : "Failed to run forecast.";
      throw new Error(message);
    }

    const payload = await response.json();
    state.result = payload;
    renderResult(payload);

    if (payload.dataMode === "cached-stale") {
      showStatus(payload.warning || "Showing cached analysis because live feeds are currently unavailable.", "warning");
    } else if (payload.dataMode === "live-degraded") {
      showStatus(payload.warning || "Live chart unavailable, showing degraded estimate.", "warning");
    } else if (payload.dataMode === "live-partial") {
      showStatus(payload.warning || "Forecast completed with partial live inputs.", "warning");
    } else {
      showStatus("Forecast complete using live feed inputs.", "success");
    }
  } catch (error) {
    showStatus(error.message || "Forecast failed.", "error");
  } finally {
    state.runningForecast = false;
    updateForecastButton();
  }
}

function registerEvents() {
  elements.input.addEventListener("input", onInputChange);
  elements.input.addEventListener("keydown", onInputKeyDown);

  elements.clearBtn.addEventListener("click", () => {
    elements.input.value = "";
    state.query = "";
    state.suggestions = [];
    state.activeSuggestion = -1;
    clearSelection();
    renderSuggestions();
    hideStatus();
  });

  elements.suggestions.addEventListener("click", (event) => {
    const listItem = event.target.closest("li[data-index]");
    if (!listItem) return;
    const index = Number(listItem.dataset.index);
    const item = state.suggestions[index];
    if (item) setSelection(item);
  });

  document.addEventListener("click", (event) => {
    if (event.target === elements.input || elements.suggestions.contains(event.target)) return;
    state.suggestions = [];
    state.activeSuggestion = -1;
    renderSuggestions();
  });

  elements.marketFilters.addEventListener("click", (event) => {
    const button = event.target.closest("button[data-market]");
    if (!button) return;
    const nextMarket = button.dataset.market;
    if (!nextMarket || nextMarket === state.market) return;

    state.market = nextMarket;
    for (const chip of elements.marketFilters.querySelectorAll("button[data-market]")) {
      chip.classList.toggle("active", chip.dataset.market === state.market);
    }

    state.suggestions = [];
    state.activeSuggestion = -1;
    renderSuggestions();
    fetchSuggestions(elements.input.value.trim());
  });

  elements.forecastBtn.addEventListener("click", runForecast);
}

async function bootstrap() {
  registerEvents();
  updateForecastButton();
  await fetchSuggestions("");
  hideStatus();
}

bootstrap();
