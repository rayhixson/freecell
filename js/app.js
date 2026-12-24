(function () {
  "use strict";

  const Engine = window.FreeCellEngine;
  const StatsApi = window.FreeCellStats;
  const storage = window.localStorage;
  const statsStore = StatsApi.createStore(storage);

  const els = {
    app: document.getElementById("app"),
    dealLabel: document.getElementById("deal-label"),
    movesValue: document.getElementById("moves-value"),
    scoreValue: document.getElementById("score-value"),
    parValue: document.getElementById("par-value"),
    timerValue: document.getElementById("timer-value"),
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
  };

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
    els.timerValue.textContent = formatTime(state.timerMs);
  }

  function resetTimer() {
    stopTimer();
    state.timerMs = 0;
    els.timerValue.textContent = "00:00";
  }

  function tickTimer() {
    els.timerValue.textContent = formatTime(currentTimerMs());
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
    els.timerValue.textContent = formatTime(state.timerMs);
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

  function afterSuccessfulMove(result) {
    state.selected = null;
    clearHint();
    maybeStartTimer();
    persistGame();
    render();
    if (result && result.won) onWin();
  }

  function tryMove(from, to) {
    if (!state.game || state.autoPlaying) return false;
    const result = Engine.applyMove(state.game, from, to);
    if (!result.ok) {
      showToast(result.error || "Illegal move");
      return false;
    }
    afterSuccessfulMove(result);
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
    els.winOverlay.hidden = false;
    els.winOverlay.classList.toggle("celebrate", !!animate);
  }

  function hideWin() {
    els.winOverlay.hidden = true;
    els.winOverlay.classList.remove("celebrate");
  }

  function undoMove() {
    if (!state.game) return;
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
  }

  function showHint() {
    if (!state.game || state.game.won) return;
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

  async function runAutoComplete() {
    if (!state.game || state.autoPlaying) return;
    if (!Engine.canAutoComplete(state.game)) {
      showToast("Cascades are not fully ordered yet");
      return;
    }
    state.autoPlaying = true;
    startTimer();
    while (state.game && !state.game.won && Engine.canAutoComplete(state.game)) {
      const step = Engine.autoCompleteStep(state.game);
      if (!step.ok) break;
      persistGame();
      render();
      await wait(90);
    }
    state.autoPlaying = false;
    if (state.game.won) onWin();
    else render();
  }

  function wait(ms) {
    return new Promise(function (resolve) {
      setTimeout(resolve, ms);
    });
  }

  function cardElement(card, loc, extraClass) {
    const el = document.createElement("button");
    el.type = "button";
    el.className = "card " + card.color + (extraClass ? " " + extraClass : "");
    el.dataset.cardId = String(card.id);
    el.dataset.locType = loc.type;
    el.dataset.locIndex = String(loc.index);
    if (loc.cardIndex != null) el.dataset.cardIndex = String(loc.cardIndex);
    el.setAttribute("aria-label", card.rankLabel + " of " + suitName(card.suit));
    el.innerHTML =
      '<span class="card-corner top"><span class="rank">' +
      card.rankLabel +
      '</span><span class="suit">' +
      card.suitSymbol +
      '</span></span><span class="card-pip">' +
      card.suitSymbol +
      '</span><span class="card-corner bottom"><span class="rank">' +
      card.rankLabel +
      '</span><span class="suit">' +
      card.suitSymbol +
      "</span></span>";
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
    els.movesValue.textContent = String(game.moves);
    els.scoreValue.textContent = String(Engine.scoreForMoves(game.moves));
    const par = Engine.parStatus(game.moves);
    els.parValue.textContent = Engine.parLabel(game.moves);
    els.parValue.dataset.par = par;
    els.undoBtn.disabled = !Engine.canUndo(game) || state.autoPlaying;
    els.hintBtn.disabled = game.won || state.autoPlaying;
    const canAuto = Engine.canAutoComplete(game) && !state.autoPlaying;
    els.autoBtn.disabled = !canAuto;
  }

  function render() {
    if (!state.game) return;
    renderHud();
    renderFreeCells();
    renderFoundations();
    renderCascades();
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
    const marks = ["♣", "♦", "♥", "♠"];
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
        ghost.textContent = marks[i];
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
    const selected = state.selected;

    if (selected) {
      if (sameLoc(selected, loc) && (loc.type !== "cascade" || loc.cardIndex == null || loc.cardIndex >= selected.cardIndex)) {
        smartMove(selected);
        return;
      }
      const dest = { type: loc.type, index: loc.index };
      if (Engine.validateMove(state.game, selected, dest).ok) {
        tryMove(selected, dest);
        return;
      }
    }

    const source = sourceFromTap(loc);
    if (source) {
      setSelected(source);
      return;
    }

    if (selected) {
      showToast("That destination is not legal");
    } else {
      state.selected = null;
      render();
    }
  }

  function pointerPosition(ev) {
    return { x: ev.clientX, y: ev.clientY };
  }

  function onPointerDown(ev) {
    if (!state.game || state.game.won || state.autoPlaying) return;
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
    if (drag.ghost) drag.ghost.remove();
    document.querySelectorAll(".dragging-source").forEach(function (el) {
      el.classList.remove("dragging-source");
    });

    const dx = ev.clientX - drag.startX;
    const dy = ev.clientY - drag.startY;
    const moved = Math.hypot(dx, dy) > 10;

    if (drag.dragging && moved) {
      const dest = dropTargetFromPoint(ev.clientX, ev.clientY);
      if (dest && Engine.validateMove(state.game, drag.source, dest).ok) {
        tryMove(drag.source, dest);
      } else {
        state.selected = drag.source;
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

  function openModal(modal) {
    modal.hidden = false;
  }

  function closeModal(modal) {
    modal.hidden = true;
  }

  function renderStatsModal() {
    const stats = statsStore.loadStats();
    $("stat-played").textContent = String(stats.gamesPlayed);
    $("stat-won").textContent = String(stats.gamesWon);
    const rate = stats.gamesPlayed ? Math.round((stats.gamesWon / stats.gamesPlayed) * 100) : 0;
    $("stat-rate").textContent = rate + "%";
    $("stat-fewest").textContent = stats.fewestMoves == null ? "—" : String(stats.fewestMoves);
    $("stat-best-score").textContent = stats.bestScore == null ? "—" : String(stats.bestScore);
    const dealBestEl = $("stat-deal-best");
    if (state.game && state.game.dealKind === "microsoft" && state.game.dealNumber != null) {
      const best = stats.dealBests[String(state.game.dealNumber)];
      dealBestEl.textContent = best ? best.moves + " moves · " + best.score : "No win yet";
    } else {
      dealBestEl.textContent = "Random deals are not numbered";
    }
  }

  function syncMenu() {
    $("toggle-auto-foundation").checked = !!state.settings.autoFoundation;
    $("deal-input").value = state.game && state.game.dealNumber ? String(state.game.dealNumber) : "1";
  }

  function bindUi() {
    els.app.addEventListener("pointerdown", onPointerDown);
    els.app.addEventListener("pointermove", onPointerMove);
    els.app.addEventListener("pointerup", onPointerUp);
    els.app.addEventListener("pointercancel", onPointerUp);

    els.undoBtn.addEventListener("click", undoMove);
    els.hintBtn.addEventListener("click", showHint);
    els.autoBtn.addEventListener("click", function () {
      runAutoComplete();
    });
    els.newBtn.addEventListener("click", function () {
      syncMenu();
      openModal(els.menuModal);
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

    $("btn-play-deal").addEventListener("click", function () {
      const n = Number($("deal-input").value);
      if (!Number.isInteger(n) || n < 1) {
        showToast("Enter a deal number of 1 or higher");
        return;
      }
      closeModal(els.menuModal);
      startDeal({ dealNumber: n });
    });
    $("btn-random-deal").addEventListener("click", function () {
      closeModal(els.menuModal);
      startDeal({});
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
      hideWin();
      syncMenu();
      openModal(els.menuModal);
    });
    $("win-replay").addEventListener("click", function () {
      restartDeal();
    });
    $("win-undo").addEventListener("click", function () {
      undoMove();
    });

    document.addEventListener("keydown", function (ev) {
      if (ev.key === "Escape") {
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
    window.addEventListener("load", function () {
      navigator.serviceWorker.register("./sw.js").catch(function () {
        /* offline install is best-effort during first load */
      });
    });
  }

  function boot() {
    bindUi();
    registerServiceWorker();
    if (!restoreSavedGame()) {
      startDeal({ dealNumber: 1, silent: false });
    } else {
      render();
    }
  }

  boot();
})();
