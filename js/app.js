(function () {
  "use strict";

  const Engine = window.FreeCellEngine;
  const StatsApi = window.FreeCellStats;
  const storage = window.localStorage;
  const statsStore = StatsApi.createStore(storage);

  const els = {
    app: document.getElementById("app"),
    table: document.getElementById("table"),
    flyLayer: document.getElementById("fly-layer"),
    dealLabel: document.getElementById("deal-label"),
    freeCells: document.getElementById("free-cells"),
    foundations: document.getElementById("foundations"),
    cascades: document.getElementById("cascades"),
    undoBtn: document.getElementById("btn-undo"),
    hintBtn: document.getElementById("btn-hint"),
    autoBtn: document.getElementById("btn-auto"),
    newBtn: document.getElementById("btn-new"),
    statsBtn: document.getElementById("btn-stats"),
    menuBtn: document.getElementById("btn-menu"),
    statsModal: document.getElementById("stats-modal"),
    menuModal: document.getElementById("menu-modal"),
    confirmModal: document.getElementById("confirm-modal"),
    winOverlay: document.getElementById("win-overlay"),
    hintBanner: document.getElementById("hint-banner"),
    toast: document.getElementById("toast"),
  };

  const state = {
    game: null,
    settings: statsStore.loadSettings(),
    selected: null,
    hint: null,
    timerMs: 0,
    timerRunning: false,
    timerStartedAt: 0,
    timerBase: 0,
    timerHandle: 0,
    winRecorded: false,
    lastWin: null,
    drag: null,
    toastTimer: 0,
    autoPlaying: false,
    session: 0,
    animating: false,
    animToken: 0,
    animTimer: 0,
    animResolve: null,
  };

  const MOVE_MS = 320;
  const FAST_FINISH_BUDGET_MS = 1850;

  function $(id) {
    return document.getElementById(id);
  }

  function formatTime(ms) {
    const total = Math.max(0, Math.floor(ms / 1000));
    const m = Math.floor(total / 60);
    const s = total % 60;
    return String(m).padStart(2, "0") + ":" + String(s).padStart(2, "0");
  }

  function currentTimerMs() {
    if (!state.timerRunning) return state.timerMs;
    return state.timerBase + (Date.now() - state.timerStartedAt);
  }

  function startTimer() {
    if (state.timerRunning || (state.game && state.game.won)) return;
    state.timerRunning = true;
    state.timerStartedAt = Date.now();
    state.timerBase = state.timerMs;
    tickTimer();
  }

  function stopTimer() {
    if (state.timerRunning) {
      state.timerMs = currentTimerMs();
      state.timerRunning = false;
    }
    if (state.timerHandle) {
      cancelAnimationFrame(state.timerHandle);
      state.timerHandle = 0;
    }
  }

  function resetTimer() {
    stopTimer();
    state.timerMs = 0;
  }

  function tickTimer() {
    if (state.timerRunning) {
      state.timerHandle = requestAnimationFrame(tickTimer);
    }
  }

  function showToast(message) {
    els.toast.textContent = message;
    els.toast.hidden = false;
    clearTimeout(state.toastTimer);
    state.toastTimer = setTimeout(function () {
      els.toast.hidden = true;
    }, 1800);
  }

  function persistGame() {
    if (!state.game) return;
    statsStore.saveCurrentGame({
      game: Engine.serializeGame(state.game),
      timerMs: currentTimerMs(),
      winRecorded: state.winRecorded,
    });
  }

  function startDeal(options) {
    const opts = options || {};
    const game = Engine.createGame({
      dealNumber: opts.dealNumber,
      cascades: opts.cascades,
      dealKind: opts.dealKind,
      autoFoundation: state.settings.autoFoundation,
    });
    state.game = game;
    state.selected = null;
    state.hint = null;
    state.winRecorded = false;
    state.lastWin = null;
    state.autoPlaying = false;
    state.session += 1;
    cancelAnimations();
    resetTimer();
    if (!opts.silent) statsStore.recordGameStarted();
    hideWin();
    persistGame();
    render();
  }

  function restartDeal() {
    if (!state.game) return;
    Engine.restartGame(state.game);
    state.game.autoFoundation = state.settings.autoFoundation;
    state.selected = null;
    state.hint = null;
    state.winRecorded = false;
    state.lastWin = null;
    state.autoPlaying = false;
    state.session += 1;
    cancelAnimations();
    resetTimer();
    statsStore.recordGameStarted();
    hideWin();
    persistGame();
    render();
  }

  function restoreSavedGame() {
    const saved = statsStore.loadCurrentGame();
    if (!saved || !saved.game) return false;
    const game = Engine.restoreGame(saved.game);
    if (!game) return false;
    state.game = game;
    state.game.autoFoundation = state.settings.autoFoundation;
    state.timerMs = saved.timerMs || 0;
    state.winRecorded = !!saved.winRecorded;
    if (game.won) {
      showWin(false);
    }
    return true;
  }

  function locKey(loc) {
    if (!loc) return "";
    return loc.type + ":" + loc.index + ":" + (loc.cardIndex == null ? "" : loc.cardIndex);
  }

  function sameLoc(a, b) {
    return a && b && a.type === b.type && a.index === b.index;
  }

  function clearHint() {
    state.hint = null;
    els.hintBanner.hidden = true;
  }

  function setSelected(loc) {
    state.selected = loc;
    clearHint();
    render();
  }

  function maybeStartTimer() {
    if (state.game && state.game.moves > 0) startTimer();
  }

  async function afterSuccessfulMove(result, fromRects, underlayCards) {
    const session = state.session;
    state.selected = null;
    clearHint();
    maybeStartTimer();
    persistGame();
    render();
    await animateCardMoves(fromRects, { underlayCards: underlayCards });
    if (session !== state.session) return;
    render();
    if (Engine.canFinishAutomatically(state.game)) {
      await maybeFinishAutomatically();
    } else {
      await playSafeAutoMoves();
    }
    if (session !== state.session) return;
    if (state.game && state.game.won) onWin();
    else render();
  }

  function tryMove(from, to, options) {
    if (!state.game || state.autoPlaying) return false;
    cancelAnimations();
    const boardSnap = captureBoardSnapshot();
    const fromRects = boardSnap.rects;
    if (options && options.dropRects) {
      Object.keys(options.dropRects).forEach(function (id) {
        fromRects[id] = options.dropRects[id];
      });
    }
    const result = Engine.applyMove(state.game, from, to, { skipAuto: true });
    if (!result.ok) {
      showToast(result.error || "Illegal move");
      return false;
    }
    afterSuccessfulMove(result, fromRects, boardSnap.cards);
    return true;
  }

  function smartMove(from) {
    const dest = Engine.smartDestination(state.game, from);
    if (!dest) {
      showToast("No automatic destination");
      return false;
    }
    return tryMove(from, dest);
  }

  function onWin() {
    stopTimer();
    if (!state.winRecorded) {
      const score = Engine.scoreForMoves(state.game.moves);
      const recorded = statsStore.recordWin(state.game, score);
      state.winRecorded = true;
      state.lastWin = {
        moves: state.game.moves,
        score: score,
        rating: Engine.ratingForMoves(state.game.moves),
        par: Engine.parLabel(state.game.moves),
        newPersonalBest: recorded.newPersonalBest,
        time: formatTime(state.timerMs),
      };
    } else if (!state.lastWin) {
      state.lastWin = {
        moves: state.game.moves,
        score: Engine.scoreForMoves(state.game.moves),
        rating: Engine.ratingForMoves(state.game.moves),
        par: Engine.parLabel(state.game.moves),
        newPersonalBest: false,
        time: formatTime(state.timerMs),
      };
    }
    persistGame();
    showWin(true);
  }

  function showWin(animate) {
    const win = state.lastWin || {
      moves: state.game.moves,
      score: Engine.scoreForMoves(state.game.moves),
      rating: Engine.ratingForMoves(state.game.moves),
      par: Engine.parLabel(state.game.moves),
      newPersonalBest: false,
      time: formatTime(currentTimerMs()),
    };
    $("win-deal").textContent = Engine.describeDeal(state.game);
    $("win-moves").textContent = String(win.moves);
    $("win-score").textContent = String(win.score);
    $("win-rating").textContent = win.rating.grade + " · " + win.rating.title;
    $("win-par").textContent = win.par;
    $("win-time").textContent = win.time;
    $("win-best").hidden = !win.newPersonalBest;
    fillAllTimeStats({
      won: $("win-won"),
      rate: $("win-rate"),
      fewest: $("win-fewest"),
      bestScore: $("win-best-score"),
    });
    els.winOverlay.hidden = false;
    els.winOverlay.classList.toggle("celebrate", !!animate);
  }

  function hideWin() {
    els.winOverlay.hidden = true;
    els.winOverlay.classList.remove("celebrate");
  }

  function undoMove() {
    if (!state.game || state.autoPlaying) return;
    cancelAnimations();
    const boardSnap = captureBoardSnapshot();
    const wasWon = state.game.won;
    const result = Engine.undo(state.game);
    if (!result.ok) {
      showToast("Nothing to undo");
      return;
    }
    state.selected = null;
    clearHint();
    if (wasWon) {
      hideWin();
      if (state.game.moves > 0) startTimer();
    }
    if (state.game.moves === 0) resetTimer();
    persistGame();
    render();
    animateCardMoves(boardSnap.rects, { underlayCards: boardSnap.cards }).then(function () {
      render();
    });
  }

  function showHint() {
    if (!state.game || state.game.won) return;
    cancelAnimations();
    const hint = Engine.findHint(state.game);
    if (!hint) {
      showToast("No hint available");
      return;
    }
    state.selected = null;
    state.hint = hint;
    els.hintBanner.hidden = false;
    els.hintBanner.textContent = "Hint: move " + hint.cards.join(" ") + " to " + describeTarget(hint.to);
    render();
  }

  function describeTarget(to) {
    if (to.type === "foundation") return "foundation";
    if (to.type === "freecell") return "free cell " + (to.index + 1);
    return "column " + (to.index + 1);
  }

  function waitMs(ms) {
    return new Promise(function (resolve) {
      setTimeout(resolve, Math.max(0, ms | 0));
    });
  }

  function fastFinishTiming(cardCount) {
    const n = Math.max(1, cardCount | 0);
    const durationMs = prefersReducedMotion() ? 1 : 140;
    const staggerMs =
      n <= 1 ? 0 : Math.max(16, Math.min(46, Math.floor((FAST_FINISH_BUDGET_MS - durationMs) / (n - 1))));
    return { durationMs: durationMs, staggerMs: staggerMs };
  }

  function addAnimationUnderlays(underlayCards) {
    const presentIds = {};
    document.querySelectorAll("#table .card[data-card-id]").forEach(function (el) {
      presentIds[el.dataset.cardId] = true;
    });
    (underlayCards || []).forEach(function (info) {
      if (!info || presentIds[info.id] || !info.rect) return;
      if (els.flyLayer.querySelector('.anim-underlay[data-card-id="' + info.id + '"]')) return;
      const underlay = cardElement(Engine.createCard(Number(info.id)), {
        type: info.locType || "foundation",
        index: Number(info.locIndex) || 0,
      });
      underlay.classList.add("anim-underlay", "exposed");
      underlay.classList.remove("buried", "selected", "hint-source");
      underlay.setAttribute("tabindex", "-1");
      underlay.style.width = info.rect.width + "px";
      underlay.style.height = info.rect.height + "px";
      underlay.style.transform = "translate3d(" + info.rect.left + "px," + info.rect.top + "px,0)";
      els.flyLayer.appendChild(underlay);
    });
  }

  function hideFlyingTableCards(flyingIds) {
    Object.keys(flyingIds).forEach(function (id) {
      const el = document.querySelector('#table .card[data-card-id="' + id + '"]');
      if (el) el.classList.add("anim-hidden");
    });
  }

  function launchCardFlights(fromRects, durationMs, flyingIds) {
    const flights = [];
    document.querySelectorAll("#table .card[data-card-id]").forEach(function (el) {
      const id = el.dataset.cardId;
      const from = fromRects[id];
      if (!from) return;
      const to = rectFromElement(el);
      if (Math.hypot(to.left - from.left, to.top - from.top) < 1.2) return;
      const clone = el.cloneNode(true);
      clone.classList.remove("selected", "hint-source", "dragging-source", "anim-hidden");
      clone.classList.add("fly-card");
      clone.setAttribute("tabindex", "-1");
      clone.style.width = from.width + "px";
      clone.style.height = from.height + "px";
      clone.style.transform = "translate3d(" + from.left + "px," + from.top + "px,0)";
      clone.style.zIndex = String(40 + Object.keys(flyingIds).length + flights.length);
      clone.style.transitionDuration = durationMs + "ms";
      el.classList.add("anim-hidden");
      els.flyLayer.appendChild(clone);
      flyingIds[id] = true;
      flights.push({ clone: clone, to: to });
    });
    if (!flights.length) return;
    requestAnimationFrame(function () {
      flights.forEach(function (flight) {
        flight.clone.style.transform =
          "translate3d(" + flight.to.left + "px," + flight.to.top + "px,0)";
      });
    });
  }

  async function runFastFinishLoop(nextStep) {
    const session = state.session;
    const timing = fastFinishTiming(Engine.remainingCardCount(state.game));
    const flyingIds = {};
    cancelAnimations();
    state.animating = true;
    try {
      while (state.game && !state.game.won && session === state.session) {
        const boardSnap = captureBoardSnapshot();
        const step = nextStep();
        if (!step.ok) break;
        persistGame();
        render();
        addAnimationUnderlays(boardSnap.cards);
        launchCardFlights(boardSnap.rects, timing.durationMs, flyingIds);
        hideFlyingTableCards(flyingIds);
        keepCoveredDestinationsVisible();
        if (!state.game.won) await waitMs(timing.staggerMs);
      }
      await waitMs(timing.durationMs + 24);
    } finally {
      if (session === state.session) finishAnimation();
    }
  }

  function nextAutomaticFinishStep() {
    if (state.game.autoFoundation) {
      const safe = Engine.applySafeAutoMove(state.game);
      if (safe.ok) return safe;
    }
    if (Engine.canAutoComplete(state.game)) {
      return Engine.autoCompleteStep(state.game);
    }
    return { ok: false };
  }

  async function runAutoComplete() {
    if (!state.game || state.autoPlaying) return;
    if (!Engine.canAutoComplete(state.game)) {
      showToast("Cascades are not fully ordered yet");
      return;
    }
    const session = state.session;
    state.autoPlaying = true;
    startTimer();
    try {
      await runFastFinishLoop(function () {
        if (!Engine.canAutoComplete(state.game)) return { ok: false };
        return Engine.autoCompleteStep(state.game);
      });
    } finally {
      if (session === state.session) state.autoPlaying = false;
    }
    if (session !== state.session) return;
    if (state.game && state.game.won) onWin();
    else render();
  }

  async function maybeFinishAutomatically() {
    if (!state.game || state.game.won || state.autoPlaying) return;
    if (!Engine.canFinishAutomatically(state.game)) return;
    const session = state.session;
    state.autoPlaying = true;
    startTimer();
    try {
      await runFastFinishLoop(nextAutomaticFinishStep);
    } finally {
      if (session === state.session) state.autoPlaying = false;
    }
    if (session !== state.session) return;
    if (state.game && state.game.won) onWin();
    else render();
  }

  async function playSafeAutoMoves() {
    if (!state.game || !state.game.autoFoundation || state.game.won) return;
    if (Engine.canFinishAutomatically(state.game)) return;
    const session = state.session;
    state.autoPlaying = true;
    renderHud();
    try {
      while (state.game && !state.game.won && session === state.session) {
        const boardSnap = captureBoardSnapshot();
        const step = Engine.applySafeAutoMove(state.game);
        if (!step.ok) break;
        persistGame();
        render();
        await animateCardMoves(boardSnap.rects, { underlayCards: boardSnap.cards });
        if (session !== state.session) return;
        render();
      }
    } finally {
      if (session === state.session) state.autoPlaying = false;
    }
  }

  function courtMarkup(card) {
    const ink = card.color === "red" ? "#b01028" : "#1b2430";
    const gold = "#e0b423";
    const robe = card.color === "red" ? "#c81e3a" : "#1d4f9c";
    const trim = card.color === "red" ? "#f3d27a" : "#d7e6ff";
    if (card.rank === 11) {
      return (
        '<svg viewBox="0 0 40 56" aria-hidden="true">' +
        '<rect x="1" y="1" width="38" height="54" rx="2" fill="#fffdf8" stroke="' + ink + '" stroke-width="1.2"/>' +
        '<path d="M8 24h24v26H8z" fill="' + robe + '"/>' +
        '<path d="M12 28h16v18H12z" fill="' + trim + '"/>' +
        '<circle cx="20" cy="18" r="7.2" fill="#f4d3b4"/>' +
        '<path d="M11 16c1.5-8 16.5-8 18 0l-2 3H13z" fill="' + gold + '"/>' +
        '<rect x="12" y="15" width="16" height="2.2" fill="#8a6410"/>' +
        '<circle cx="17.2" cy="18.2" r="0.9" fill="' + ink + '"/>' +
        '<circle cx="22.8" cy="18.2" r="0.9" fill="' + ink + '"/>' +
        '<path d="M17 21.4c1.4 1.2 4.6 1.2 6 0" fill="none" stroke="' + ink + '" stroke-width="0.8"/>' +
        '<rect x="18.4" y="33" width="3.2" height="10" fill="' + gold + '"/>' +
        "</svg>"
      );
    }
    if (card.rank === 12) {
      return (
        '<svg viewBox="0 0 40 56" aria-hidden="true">' +
        '<rect x="1" y="1" width="38" height="54" rx="2" fill="#fffdf8" stroke="' + ink + '" stroke-width="1.2"/>' +
        '<path d="M9 25c0 0 2 25 11 25s11-25 11-25z" fill="' + robe + '"/>' +
        '<path d="M13 29h14v16H13z" fill="#f8e8f4"/>' +
        '<circle cx="20" cy="18.5" r="7" fill="#f4d3b4"/>' +
        '<path d="M10 15l3.2 3.4L20 9.5l6.8 8.9L30 15l-1.6 6.2H11.6z" fill="' + gold + '"/>' +
        '<circle cx="17.3" cy="18.6" r="0.9" fill="' + ink + '"/>' +
        '<circle cx="22.7" cy="18.6" r="0.9" fill="' + ink + '"/>' +
        '<path d="M17.2 21.6c1.3 1.1 4.3 1.1 5.6 0" fill="none" stroke="' + ink + '" stroke-width="0.8"/>' +
        '<circle cx="20" cy="36" r="2.1" fill="' + gold + '"/>' +
        "</svg>"
      );
    }
    return (
      '<svg viewBox="0 0 40 56" aria-hidden="true">' +
      '<rect x="1" y="1" width="38" height="54" rx="2" fill="#fffdf8" stroke="' + ink + '" stroke-width="1.2"/>' +
      '<path d="M8 26h24v24H8z" fill="' + robe + '"/>' +
      '<path d="M12 30h16v16H12z" fill="' + trim + '"/>' +
      '<circle cx="20" cy="19" r="7.1" fill="#f4d3b4"/>' +
      '<path d="M9 14h22l-2.4 5.4H11.4z" fill="' + gold + '"/>' +
      '<rect x="11" y="9.5" width="3.4" height="5.2" fill="' + gold + '"/>' +
      '<rect x="18.3" y="7.6" width="3.4" height="7" fill="' + gold + '"/>' +
      '<rect x="25.6" y="9.5" width="3.4" height="5.2" fill="' + gold + '"/>' +
      '<circle cx="17.3" cy="18.8" r="0.9" fill="' + ink + '"/>' +
      '<circle cx="22.7" cy="18.8" r="0.9" fill="' + ink + '"/>' +
      '<path d="M14.5 22.2c1.8 4.4 9.2 4.4 11 0v3.4c-2.2 2.4-8.8 2.4-11 0z" fill="#6a4324"/>' +
      '<rect x="18.5" y="34" width="3" height="9" fill="' + gold + '"/>' +
      "</svg>"
    );
  }

  function suitSvg(suit) {
    const paths = [
      // clubs
      '<path d="M12 3.1c-2.05 0-3.7 1.62-3.7 3.62 0 .78.25 1.5.67 2.08A3.62 3.62 0 0 0 4.3 12.3c0 2.02 1.64 3.66 3.66 3.66.86 0 1.65-.3 2.27-.8L9.2 20.9h5.6l-1.03-5.74c.62.5 1.41.8 2.27.8 2.02 0 3.66-1.64 3.66-3.66a3.62 3.62 0 0 0-4.67-3.49c.42-.58.67-1.3.67-2.08 0-2-1.65-3.62-3.7-3.62z"/>',
      // diamonds
      '<path d="M12 2.2 21.3 12 12 21.8 2.7 12z"/>',
      // hearts
      '<path d="M12 20.6S3.4 14.7 3.4 8.85C3.4 6.1 5.5 4.1 8.05 4.1c1.62 0 3.05.86 3.95 2.16C12.9 4.96 14.33 4.1 15.95 4.1c2.55 0 4.65 2 4.65 4.75 0 5.85-8.6 11.75-8.6 11.75z"/>',
      // spades
      '<path d="M12 3.2S3.6 9.7 3.6 14.15c0 2.45 1.9 4.2 4.2 4.2 1.28 0 2.4-.58 3.12-1.5L9.3 20.9h5.4l-1.62-4.05c.72.92 1.84 1.5 3.12 1.5 2.3 0 4.2-1.75 4.2-4.2C20.4 9.7 12 3.2 12 3.2z"/>',
    ];
    return (
      '<svg class="suit-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">' +
      paths[suit] +
      "</svg>"
    );
  }

  function cardElement(card, loc, extraClass) {
    const el = document.createElement("button");
    el.type = "button";
    el.className =
      "card " +
      card.color +
      (card.rankLabel === "10" ? " rank-10" : "") +
      (extraClass ? " " + extraClass : "");
    el.dataset.cardId = String(card.id);
    el.dataset.locType = loc.type;
    el.dataset.locIndex = String(loc.index);
    el.dataset.rank = card.rankLabel;
    if (loc.cardIndex != null) el.dataset.cardIndex = String(loc.cardIndex);
    el.setAttribute("aria-label", card.rankLabel + " of " + suitName(card.suit));
    const pip = suitSvg(card.suit);
    const face =
      card.rank >= 11
        ? '<span class="card-face">' + courtMarkup(card) + "</span>"
        : '<span class="card-pip">' + pip + "</span>";
    el.innerHTML =
      '<span class="card-header"><span class="rank">' +
      card.rankLabel +
      '</span><span class="suit">' +
      pip +
      "</span></span>" +
      face;
    return el;
  }

  function suitName(suit) {
    return ["clubs", "diamonds", "hearts", "spades"][suit];
  }

  function slotElement(type, index, label) {
    const el = document.createElement("div");
    el.className = "slot " + type;
    el.dataset.locType = type;
    el.dataset.locIndex = String(index);
    el.setAttribute("aria-label", label);
    return el;
  }

  function isSelectedCard(type, index, cardIndex) {
    const sel = state.selected;
    if (!sel || sel.type !== type || sel.index !== index) return false;
    if (type !== "cascade") return true;
    return cardIndex >= sel.cardIndex;
  }

  function isHintSource(type, index, cardIndex) {
    const hint = state.hint;
    if (!hint) return false;
    if (hint.from.type !== type || hint.from.index !== index) return false;
    if (type !== "cascade") return true;
    const start = hint.from.cardIndex == null ? cardIndex : hint.from.cardIndex;
    return cardIndex >= start;
  }

  function isHintDest(type, index) {
    return state.hint && state.hint.to.type === type && state.hint.to.index === index;
  }

  function renderHud() {
    const game = state.game;
    els.dealLabel.textContent = Engine.describeDeal(game);
    els.undoBtn.disabled = !Engine.canUndo(game) || state.autoPlaying;
    els.hintBtn.disabled = game.won || state.autoPlaying;
    const canAuto = Engine.canAutoComplete(game) && !state.autoPlaying;
    els.autoBtn.disabled = !canAuto;
  }

  function prefersReducedMotion() {
    return window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  }

  function rectFromElement(el) {
    const box = el.getBoundingClientRect();
    return { left: box.left, top: box.top, width: box.width, height: box.height };
  }

  function captureBoardSnapshot() {
    const rects = {};
    const cards = [];
    document.querySelectorAll("#table .card[data-card-id]").forEach(function (el) {
      const rect = rectFromElement(el);
      rects[el.dataset.cardId] = rect;
      cards.push({
        id: el.dataset.cardId,
        locType: el.dataset.locType,
        locIndex: el.dataset.locIndex,
        rect: rect,
      });
    });
    return { rects: rects, cards: cards };
  }

  function captureGhostRects(ghost) {
    const rects = {};
    if (!ghost) return rects;
    ghost.querySelectorAll(".card[data-card-id]").forEach(function (el) {
      rects[el.dataset.cardId] = rectFromElement(el);
    });
    return rects;
  }

  function finishAnimation() {
    if (els.flyLayer) els.flyLayer.innerHTML = "";
    document.querySelectorAll(".card.anim-hidden").forEach(function (el) {
      el.classList.remove("anim-hidden");
    });
    if (state.animTimer) {
      clearTimeout(state.animTimer);
      state.animTimer = 0;
    }
    state.animating = false;
    const resolve = state.animResolve;
    state.animResolve = null;
    if (resolve) resolve();
  }

  function cancelAnimations() {
    state.animToken += 1;
    finishAnimation();
  }

  function keepCoveredDestinationsVisible() {
    document.querySelectorAll("#cascades .card.buried").forEach(function (el) {
      let next = el.nextElementSibling;
      while (next && next.classList && next.classList.contains("card")) {
        if (next.classList.contains("anim-hidden")) {
          el.classList.remove("buried");
          el.classList.add("exposed");
          return;
        }
        next = next.nextElementSibling;
      }
    });
  }

  function animateCardMoves(fromRects, options) {
    const opts = options || {};
    cancelAnimations();
    const token = state.animToken;
    const durationMs = opts.durationMs == null ? MOVE_MS : Math.max(1, opts.durationMs | 0);
    const settleMs = opts.settleMs == null ? 40 : Math.max(0, opts.settleMs | 0);
    if (!fromRects || prefersReducedMotion()) {
      return Promise.resolve();
    }

    const presentIds = {};
    document.querySelectorAll("#table .card[data-card-id]").forEach(function (el) {
      presentIds[el.dataset.cardId] = true;
    });
    (opts.underlayCards || []).forEach(function (info) {
      if (!info || presentIds[info.id] || !info.rect) return;
      const underlay = cardElement(Engine.createCard(Number(info.id)), {
        type: info.locType || "foundation",
        index: Number(info.locIndex) || 0,
      });
      underlay.classList.add("anim-underlay", "exposed");
      underlay.classList.remove("buried", "selected", "hint-source");
      underlay.setAttribute("tabindex", "-1");
      underlay.style.width = info.rect.width + "px";
      underlay.style.height = info.rect.height + "px";
      underlay.style.transform = "translate3d(" + info.rect.left + "px," + info.rect.top + "px,0)";
      els.flyLayer.appendChild(underlay);
    });

    const flights = [];
    document.querySelectorAll("#table .card[data-card-id]").forEach(function (el) {
      const id = el.dataset.cardId;
      const from = fromRects[id];
      if (!from) return;
      const to = rectFromElement(el);
      if (Math.hypot(to.left - from.left, to.top - from.top) < 1.2) return;
      const clone = el.cloneNode(true);
      clone.classList.remove("selected", "hint-source", "dragging-source", "anim-hidden");
      clone.classList.add("fly-card");
      clone.setAttribute("tabindex", "-1");
      clone.style.width = from.width + "px";
      clone.style.height = from.height + "px";
      clone.style.transform = "translate3d(" + from.left + "px," + from.top + "px,0)";
      clone.style.zIndex = String(40 + flights.length);
      clone.style.transitionDuration = durationMs + "ms";
      el.classList.add("anim-hidden");
      els.flyLayer.appendChild(clone);
      flights.push({ clone: clone, to: to });
    });

    keepCoveredDestinationsVisible();

    if (!flights.length) {
      finishAnimation();
      return Promise.resolve();
    }

    state.animating = true;
    return new Promise(function (resolve) {
      state.animResolve = resolve;
      requestAnimationFrame(function () {
        requestAnimationFrame(function () {
          if (token !== state.animToken) return;
          flights.forEach(function (flight) {
            flight.clone.style.transform =
              "translate3d(" + flight.to.left + "px," + flight.to.top + "px,0)";
          });
          state.animTimer = setTimeout(function () {
            if (token !== state.animToken) return;
            finishAnimation();
          }, durationMs + settleMs);
        });
      });
    });
  }

  function render() {
    if (!state.game) return;
    renderHud();
    renderFoundations();
    renderFreeCells();
    renderCascades();
    layoutBoard();
  }

  function cssPx(name) {
    return parseFloat(getComputedStyle(document.documentElement).getPropertyValue(name)) || 0;
  }

  function layoutBoard() {
    if (!state.game || !els.cascades) return;
    const sample =
      els.cascades.querySelector(".card, .cascade-empty") ||
      document.querySelector(".slot");
    const cardH = sample ? sample.offsetHeight : cssPx("--card-h");
    const headerH = Math.max(18, Math.round(cardH * (0.52 / 1.46)));
    const maxLen = state.game.cascades.reduce(function (max, pile) {
      return Math.max(max, pile.length);
    }, 1);
    const available = Math.max(cardH, els.cascades.clientHeight - 2);
    const preferred = headerH + 5;
    const minOverlap = Math.max(18, headerH + 1);
    let overlap = preferred;
    if (maxLen > 1) {
      const fit = (available - cardH) / (maxLen - 1);
      overlap = Math.max(minOverlap, Math.min(preferred, fit));
    }
    document.documentElement.style.setProperty("--overlap", overlap + "px");
    document.documentElement.style.setProperty("--header-h", headerH + "px");
    Array.prototype.forEach.call(els.cascades.children, function (col, index) {
      const len = Math.max(1, state.game.cascades[index].length);
      col.style.height = cardH + Math.max(0, len - 1) * overlap + "px";
    });
  }

  function renderFreeCells() {
    els.freeCells.innerHTML = "";
    for (let i = 0; i < 4; i++) {
      const slot = slotElement("freecell", i, "Free cell " + (i + 1));
      if (isHintDest("freecell", i)) slot.classList.add("hint-dest");
      const card = state.game.freeCells[i];
      if (card) {
        const cardEl = cardElement(card, { type: "freecell", index: i });
        if (isSelectedCard("freecell", i)) cardEl.classList.add("selected");
        if (isHintSource("freecell", i)) cardEl.classList.add("hint-source");
        slot.appendChild(cardEl);
      }
      els.freeCells.appendChild(slot);
    }
  }

  function renderFoundations() {
    els.foundations.innerHTML = "";
    const marks = ["clubs", "diamonds", "hearts", "spades"];
    for (let i = 0; i < 4; i++) {
      const slot = slotElement("foundation", i, "Foundation " + marks[i]);
      slot.dataset.suit = String(i);
      if (isHintDest("foundation", i)) slot.classList.add("hint-dest");
      const pile = state.game.foundations[i];
      if (pile.length) {
        const card = pile[pile.length - 1];
        const cardEl = cardElement(card, { type: "foundation", index: i });
        slot.appendChild(cardEl);
      } else {
        const ghost = document.createElement("span");
        ghost.className = "slot-mark " + (i === 1 || i === 2 ? "red" : "black");
        ghost.innerHTML = suitSvg(i);
        slot.appendChild(ghost);
      }
      els.foundations.appendChild(slot);
    }
  }

  function renderCascades() {
    els.cascades.innerHTML = "";
    for (let c = 0; c < 8; c++) {
      const col = document.createElement("div");
      col.className = "cascade";
      col.dataset.locType = "cascade";
      col.dataset.locIndex = String(c);
      if (isHintDest("cascade", c)) col.classList.add("hint-dest");
      const pile = state.game.cascades[c];
      if (!pile.length) {
        const empty = document.createElement("div");
        empty.className = "cascade-empty";
        col.appendChild(empty);
      }
      for (let i = 0; i < pile.length; i++) {
        const cardEl = cardElement(pile[i], { type: "cascade", index: c, cardIndex: i });
        cardEl.style.setProperty("--stack", String(i));
        cardEl.classList.add(i === pile.length - 1 ? "exposed" : "buried");
        if (isSelectedCard("cascade", c, i)) cardEl.classList.add("selected");
        if (isHintSource("cascade", c, i)) cardEl.classList.add("hint-source");
        col.appendChild(cardEl);
      }
      els.cascades.appendChild(col);
    }
  }

  function eventLocFromElement(target) {
    const card = target.closest(".card");
    if (card) {
      return {
        type: card.dataset.locType,
        index: Number(card.dataset.locIndex),
        cardIndex: card.dataset.cardIndex == null ? undefined : Number(card.dataset.cardIndex),
        fromCard: true,
      };
    }
    const slot = target.closest("[data-loc-type]");
    if (!slot) return null;
    return {
      type: slot.dataset.locType,
      index: Number(slot.dataset.locIndex),
      fromCard: false,
    };
  }

  function sourceFromTap(loc) {
    if (!loc) return null;
    if (loc.type === "cascade") {
      const pile = state.game.cascades[loc.index];
      if (!pile.length) return null;
      const cardIndex = loc.cardIndex == null ? pile.length - 1 : loc.cardIndex;
      const run = Engine.getCascadeRun(pile, cardIndex);
      if (!run) return null;
      return { type: "cascade", index: loc.index, cardIndex: cardIndex };
    }
    if (loc.type === "freecell" && state.game.freeCells[loc.index]) {
      return { type: "freecell", index: loc.index };
    }
    if (loc.type === "foundation" && state.game.foundations[loc.index].length) {
      return { type: "foundation", index: loc.index };
    }
    return null;
  }

  function handleTap(loc) {
    if (!state.game || state.game.won || state.autoPlaying || !loc) return;
    const source = sourceFromTap(loc);
    if (source) {
      smartMove(source);
      return;
    }
    state.selected = null;
  }

  function pointerPosition(ev) {
    return { x: ev.clientX, y: ev.clientY };
  }

  function onPointerDown(ev) {
    if (!state.game || state.game.won || state.autoPlaying) return;
    cancelAnimations();
    if (ev.button != null && ev.button !== 0) return;
    if (!ev.target.closest("#table")) return;
    const loc = eventLocFromElement(ev.target);
    const source = sourceFromTap(loc);
    if (!source) {
      state.drag = {
        pendingTap: loc,
        startX: ev.clientX,
        startY: ev.clientY,
        pointerId: ev.pointerId,
      };
      return;
    }
    const cards = source.type === "cascade"
      ? state.game.cascades[source.index].slice(source.cardIndex)
      : source.type === "freecell"
        ? [state.game.freeCells[source.index]]
        : [state.game.foundations[source.index][state.game.foundations[source.index].length - 1]];
    state.drag = {
      source: source,
      cards: cards,
      startX: ev.clientX,
      startY: ev.clientY,
      pointerId: ev.pointerId,
      dragging: false,
      ghost: null,
    };
    try {
      els.app.setPointerCapture(ev.pointerId);
    } catch (err) {
      /* ignore */
    }
  }

  function beginDrag(drag, ev) {
    drag.dragging = true;
    state.selected = drag.source;
    clearHint();
    const ghost = document.createElement("div");
    ghost.className = "drag-ghost";
    drag.cards.forEach(function (card, i) {
      const el = cardElement(card, drag.source);
      el.style.setProperty("--stack", String(i));
      ghost.appendChild(el);
    });
    document.body.appendChild(ghost);
    drag.ghost = ghost;
    moveGhost(drag, ev);
    render();
    document.querySelectorAll(".card.selected").forEach(function (el) {
      el.classList.add("dragging-source");
    });
  }

  function moveGhost(drag, ev) {
    if (!drag.ghost) return;
    const w = drag.ghost.offsetWidth || 44;
    drag.ghost.style.transform = "translate(" + (ev.clientX - w / 2) + "px," + (ev.clientY - 18) + "px)";
  }

  function dropTargetFromPoint(x, y) {
    const ghost = state.drag && state.drag.ghost;
    if (ghost) ghost.style.visibility = "hidden";
    const el = document.elementFromPoint(x, y);
    if (ghost) ghost.style.visibility = "visible";
    if (!el) return null;
    const loc = eventLocFromElement(el);
    if (!loc) return null;
    return { type: loc.type, index: loc.index };
  }

  function endDrag(ev) {
    const drag = state.drag;
    state.drag = null;
    if (!drag) return;
    const dropRects = drag.dragging ? captureGhostRects(drag.ghost) : null;
    if (drag.ghost) drag.ghost.remove();
    document.querySelectorAll(".dragging-source").forEach(function (el) {
      el.classList.remove("dragging-source");
    });

    if (drag.dragging) {
      const dest = dropTargetFromPoint(ev.clientX, ev.clientY);
      if (dest && Engine.validateMove(state.game, drag.source, dest).ok) {
        tryMove(drag.source, dest, { dropRects: dropRects });
      } else {
        state.selected = null;
        render();
        if (dest) showToast("That destination is not legal");
      }
      return;
    }

    if (drag.pendingTap) {
      handleTap(drag.pendingTap);
      return;
    }
    if (!drag.source) return;
    handleTap({
      type: drag.source.type,
      index: drag.source.index,
      cardIndex: drag.source.cardIndex,
      fromCard: true,
    });
  }

  function onPointerMove(ev) {
    const drag = state.drag;
    if (!drag || drag.pointerId !== ev.pointerId) return;
    if (!drag.source) return;
    const dist = Math.hypot(ev.clientX - drag.startX, ev.clientY - drag.startY);
    if (!drag.dragging && dist > 10) beginDrag(drag, ev);
    if (drag.dragging) {
      ev.preventDefault();
      moveGhost(drag, ev);
    }
  }

  function onPointerUp(ev) {
    const drag = state.drag;
    if (!drag || (drag.pointerId != null && drag.pointerId !== ev.pointerId)) return;
    endDrag(ev);
  }

  function onPointerCancel(ev) {
    const drag = state.drag;
    if (!drag || (drag.pointerId != null && drag.pointerId !== ev.pointerId)) return;
    state.drag = null;
    if (drag.ghost) drag.ghost.remove();
    document.querySelectorAll(".dragging-source").forEach(function (el) {
      el.classList.remove("dragging-source");
    });
    state.selected = null;
    render();
  }

  function openModal(modal) {
    modal.hidden = false;
  }

  function closeModal(modal) {
    modal.hidden = true;
  }

  function isConfirmOpen() {
    return els.confirmModal && !els.confirmModal.hidden;
  }

  function closeConfirmNew() {
    if (els.confirmModal) closeModal(els.confirmModal);
  }

  function openConfirmNew() {
    closeModal(els.menuModal);
    closeModal(els.statsModal);
    openModal(els.confirmModal);
    const cancelBtn = $("confirm-cancel");
    if (cancelBtn) cancelBtn.focus();
  }

  function requestNewGame() {
    if (Engine.isGameInProgress(state.game)) {
      openConfirmNew();
      return;
    }
    closeConfirmNew();
    hideWin();
    startDeal({});
  }

  function confirmNewGame() {
    closeConfirmNew();
    hideWin();
    startDeal({});
  }

  function fillAllTimeStats(targets) {
    const stats = statsStore.loadStats();
    const rate = stats.gamesPlayed ? Math.round((stats.gamesWon / stats.gamesPlayed) * 100) : 0;
    if (targets.played) targets.played.textContent = String(stats.gamesPlayed);
    if (targets.won) targets.won.textContent = String(stats.gamesWon);
    if (targets.rate) targets.rate.textContent = rate + "%";
    if (targets.fewest) targets.fewest.textContent = stats.fewestMoves == null ? "—" : String(stats.fewestMoves);
    if (targets.bestScore) targets.bestScore.textContent = stats.bestScore == null ? "—" : String(stats.bestScore);
    return stats;
  }

  function renderStatsModal() {
    if (state.game) {
      $("stat-moves").textContent = String(state.game.moves);
      $("stat-score").textContent = String(Engine.scoreForMoves(state.game.moves));
      $("stat-par").textContent = Engine.parLabel(state.game.moves);
      $("stat-time").textContent = formatTime(currentTimerMs());
    }
    fillAllTimeStats({
      played: $("stat-played"),
      won: $("stat-won"),
      rate: $("stat-rate"),
      fewest: $("stat-fewest"),
      bestScore: $("stat-best-score"),
    });
  }

  function syncMenu() {
    $("toggle-auto-foundation").checked = !!state.settings.autoFoundation;
  }

  function bindUi() {
    els.app.addEventListener("pointerdown", onPointerDown);
    els.app.addEventListener("pointermove", onPointerMove);
    els.app.addEventListener("pointerup", onPointerUp);
    els.app.addEventListener("pointercancel", onPointerCancel);

    els.undoBtn.addEventListener("click", undoMove);
    els.hintBtn.addEventListener("click", showHint);
    els.autoBtn.addEventListener("click", function () {
      runAutoComplete();
    });
    els.newBtn.addEventListener("click", function () {
      requestNewGame();
    });
    els.menuBtn.addEventListener("click", function () {
      clearHint();
      render();
      syncMenu();
      openModal(els.menuModal);
    });
    els.statsBtn.addEventListener("click", function () {
      clearHint();
      render();
      renderStatsModal();
      openModal(els.statsModal);
    });

    document.querySelectorAll("[data-close]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        closeModal($(btn.getAttribute("data-close")));
      });
    });

    $("btn-menu-new").addEventListener("click", function () {
      closeModal(els.menuModal);
      requestNewGame();
    });
    $("btn-restart-deal").addEventListener("click", function () {
      closeModal(els.menuModal);
      restartDeal();
    });
    $("toggle-auto-foundation").addEventListener("change", function (ev) {
      state.settings.autoFoundation = !!ev.target.checked;
      statsStore.saveSettings(state.settings);
      if (state.game) {
        state.game.autoFoundation = state.settings.autoFoundation;
        persistGame();
      }
    });

    $("win-new").addEventListener("click", function () {
      requestNewGame();
    });

    $("confirm-cancel").addEventListener("click", function () {
      closeConfirmNew();
    });
    $("confirm-new").addEventListener("click", function () {
      confirmNewGame();
    });
    els.confirmModal.addEventListener("click", function (ev) {
      if (ev.target === els.confirmModal) closeConfirmNew();
    });
    $("win-replay").addEventListener("click", function () {
      restartDeal();
    });
    $("win-undo").addEventListener("click", function () {
      undoMove();
    });

    window.addEventListener("resize", function () {
      cancelAnimations();
      layoutBoard();
    });

    window.addEventListener("pagehide", persistGame);
    document.addEventListener("visibilitychange", function () {
      if (document.visibilityState === "hidden") persistGame();
    });

    document.addEventListener("keydown", function (ev) {
      if (ev.key === "Escape") {
        if (isConfirmOpen()) {
          closeConfirmNew();
          return;
        }
        state.selected = null;
        clearHint();
        closeModal(els.menuModal);
        closeModal(els.statsModal);
        render();
      }
      if ((ev.key === "z" || ev.key === "Z") && (ev.metaKey || ev.ctrlKey)) {
        ev.preventDefault();
        undoMove();
      }
    });
  }

  function registerServiceWorker() {
    if (!("serviceWorker" in navigator)) return;

    let refreshing = false;
    const hadController = !!navigator.serviceWorker.controller;
    navigator.serviceWorker.addEventListener("controllerchange", function () {
      if (!hadController || refreshing) return;
      refreshing = true;
      window.location.reload();
    });

    function watchRegistration(registration) {
      if (!registration) return;
      registration.update().catch(function () {});
      if (registration.waiting) {
        registration.waiting.postMessage({ type: "SKIP_WAITING" });
      }
      registration.addEventListener("updatefound", function () {
        const worker = registration.installing;
        if (!worker) return;
        worker.addEventListener("statechange", function () {
          if (worker.state === "installed" && navigator.serviceWorker.controller) {
            worker.postMessage({ type: "SKIP_WAITING" });
          }
        });
      });
    }

    function checkForUpdates() {
      navigator.serviceWorker.getRegistration().then(watchRegistration).catch(function () {});
    }

    window.addEventListener("load", function () {
      navigator.serviceWorker
        .register("./sw.js", { updateViaCache: "none" })
        .then(watchRegistration)
        .catch(function () {
          /* offline install is best-effort during first load */
        });
    });

    document.addEventListener("visibilitychange", function () {
      if (document.visibilityState === "visible") checkForUpdates();
    });
    window.addEventListener("pageshow", checkForUpdates);
    window.addEventListener("focus", checkForUpdates);
  }

  function boot() {
    bindUi();
    registerServiceWorker();
    if (!restoreSavedGame()) {
      startDeal({ silent: false });
    } else {
      render();
      if (Engine.canFinishAutomatically(state.game)) {
        maybeFinishAutomatically();
      }
    }
  }

  boot();
})();
