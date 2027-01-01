(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.FreeCellEngine = factory();
  }
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const SUIT_CODES = ["C", "D", "H", "S"];
  const SUIT_SYMBOLS = ["♣", "♦", "♥", "♠"];
  const RANK_LABELS = ["A", "2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K"];
  const PAR_MOVES = 90;
  const SCORE_START = 1000;
  const SCORE_GRACE_MOVES = 52;
  const SCORE_PENALTY = 8;
  const SCORE_FLOOR = 0;

  function createCard(id) {
    const rank = (id >> 2) + 1;
    const suit = id & 3;
    return {
      id: id,
      rank: rank,
      suit: suit,
      color: suit === 1 || suit === 2 ? "red" : "black",
      rankLabel: RANK_LABELS[rank - 1],
      suitCode: SUIT_CODES[suit],
      suitSymbol: SUIT_SYMBOLS[suit],
      label: RANK_LABELS[rank - 1] + SUIT_CODES[suit],
    };
  }

  function cloneCard(card) {
    return card ? createCard(card.id) : null;
  }

  function clonePile(pile) {
    return pile.map(cloneCard);
  }

  function cloneBoard(state) {
    return {
      cascades: state.cascades.map(clonePile),
      freeCells: state.freeCells.map(cloneCard),
      foundations: state.foundations.map(clonePile),
      moves: state.moves,
      won: state.won,
    };
  }

  function microsoftRandom(seed) {
    let state = seed >>> 0;
    return function rand() {
      state = (Math.imul(state, 214013) + 2531011) >>> 0;
      return (state >>> 16) & 0x7fff;
    };
  }

  function dealMicrosoft(gameNumber) {
    const n = Number(gameNumber);
    if (!Number.isInteger(n) || n < 1) {
      throw new Error("Deal number must be an integer >= 1");
    }
    const rand = microsoftRandom(n);
    const deck = [];
    for (let i = 0; i < 52; i++) deck.push(i);
    const dealt = [];
    while (deck.length) {
      const j = rand() % deck.length;
      dealt.push(deck[j]);
      deck[j] = deck[deck.length - 1];
      deck.pop();
    }
    return layoutDealtCards(dealt);
  }

  function layoutDealtCards(dealtIds) {
    const cascades = [[], [], [], [], [], [], [], []];
    for (let i = 0; i < dealtIds.length; i++) {
      cascades[i % 8].push(createCard(dealtIds[i]));
    }
    return cascades;
  }

  function shuffleIds(randomFn) {
    const ids = [];
    for (let i = 0; i < 52; i++) ids.push(i);
    for (let i = ids.length - 1; i > 0; i--) {
      const j = Math.floor(randomFn() * (i + 1));
      const tmp = ids[i];
      ids[i] = ids[j];
      ids[j] = tmp;
    }
    return ids;
  }

  function dealRandom(randomFn) {
    const rng = randomFn || Math.random;
    const ids = shuffleIds(rng);
    const dealt = [];
    // Deal in the same left-to-right order as Microsoft deals.
    const remaining = ids.slice();
    while (remaining.length) {
      dealt.push(remaining.shift());
    }
    return layoutDealtCards(dealt);
  }

  function emptyFreeCellCount(state) {
    let n = 0;
    for (let i = 0; i < state.freeCells.length; i++) {
      if (state.freeCells[i] == null) n++;
    }
    return n;
  }

  function emptyCascadeCount(state) {
    let n = 0;
    for (let i = 0; i < state.cascades.length; i++) {
      if (state.cascades[i].length === 0) n++;
    }
    return n;
  }

  function maxSupermove(emptyFreeCells, emptyCascades, destIsEmptyCascade) {
    const free = Math.max(0, emptyFreeCells | 0);
    let empties = Math.max(0, emptyCascades | 0);
    if (destIsEmptyCascade) empties = Math.max(0, empties - 1);
    return (1 + free) * Math.pow(2, empties);
  }

  function isOppositeColor(a, b) {
    return a && b && a.color !== b.color;
  }

  function isValidDescendingRun(cards) {
    if (!cards || cards.length === 0) return false;
    for (let i = 1; i < cards.length; i++) {
      const prev = cards[i - 1];
      const next = cards[i];
      if (!isOppositeColor(prev, next) || next.rank !== prev.rank - 1) return false;
    }
    return true;
  }

  function cascadeAccepts(cascade, card) {
    if (!card) return false;
    if (cascade.length === 0) return true;
    const top = cascade[cascade.length - 1];
    return isOppositeColor(top, card) && card.rank === top.rank - 1;
  }

  function foundationAccepts(foundation, card) {
    if (!card) return false;
    if (foundation.length === 0) return card.rank === 1;
    const top = foundation[foundation.length - 1];
    return top.suit === card.suit && card.rank === top.rank + 1;
  }

  function getCascadeRun(cascade, cardIndex) {
    if (cardIndex < 0 || cardIndex >= cascade.length) return null;
    const run = cascade.slice(cardIndex);
    return isValidDescendingRun(run) ? run : null;
  }

  function topCard(pile) {
    return pile.length ? pile[pile.length - 1] : null;
  }

  function scoreForMoves(moves) {
    const m = Math.max(0, moves | 0);
    if (m <= SCORE_GRACE_MOVES) return SCORE_START;
    return Math.max(SCORE_FLOOR, SCORE_START - SCORE_PENALTY * (m - SCORE_GRACE_MOVES));
  }

  function parStatus(moves) {
    const m = Math.max(0, moves | 0);
    if (m < PAR_MOVES) return "under";
    if (m === PAR_MOVES) return "par";
    return "over";
  }

  function parLabel(moves) {
    const status = parStatus(moves);
    if (status === "under") return "Under Par";
    if (status === "par") return "Par";
    return "Over Par";
  }

  function ratingForMoves(moves) {
    const m = Math.max(0, moves | 0);
    if (m <= 70) return { grade: "S", title: "Master" };
    if (m <= 80) return { grade: "A", title: "Excellent" };
    if (m < PAR_MOVES) return { grade: "B", title: "Under Par" };
    if (m === PAR_MOVES) return { grade: "B", title: "Par" };
    if (m <= 110) return { grade: "C", title: "Solid" };
    if (m <= 140) return { grade: "D", title: "Over Par" };
    return { grade: "F", title: "Keep Trying" };
  }

  function isWon(state) {
    if (!state || !state.foundations) return false;
    let total = 0;
    for (let s = 0; s < 4; s++) {
      const pile = state.foundations[s];
      if (!pile || pile.length !== 13) return false;
      if (pile[0].rank !== 1 || pile[12].rank !== 13) return false;
      for (let i = 0; i < 13; i++) {
        if (pile[i].suit !== s || pile[i].rank !== i + 1) return false;
      }
      total += pile.length;
    }
    return total === 52;
  }

  function isSafeFoundationCard(state, card) {
    if (!card) return false;
    if (!foundationAccepts(state.foundations[card.suit], card)) return false;
    if (card.rank <= 2) return true;
    const opposite = card.color === "red" ? [0, 3] : [1, 2];
    for (let i = 0; i < opposite.length; i++) {
      if (state.foundations[opposite[i]].length < card.rank - 1) return false;
    }
    return true;
  }

  function createGame(options) {
    const opts = options || {};
    let cascades;
    let dealNumber = null;
    let dealKind = "random";
    if (opts.cascades) {
      cascades = opts.cascades.map(clonePile);
      dealNumber = opts.dealNumber == null ? null : opts.dealNumber;
      dealKind = opts.dealKind || (dealNumber != null ? "microsoft" : "random");
    } else if (opts.dealNumber != null) {
      dealNumber = Number(opts.dealNumber);
      cascades = dealMicrosoft(dealNumber);
      dealKind = "microsoft";
    } else {
      cascades = dealRandom(opts.randomFn);
      dealKind = "random";
    }
    return {
      cascades: cascades,
      freeCells: [null, null, null, null],
      foundations: [[], [], [], []],
      moves: 0,
      history: [],
      autoFoundation: opts.autoFoundation !== false,
      dealNumber: dealNumber,
      dealKind: dealKind,
      won: false,
      initialCascades: cascades.map(clonePile),
      autoMovesLastTurn: [],
    };
  }

  function restartGame(game) {
    game.cascades = game.initialCascades.map(clonePile);
    game.freeCells = [null, null, null, null];
    game.foundations = [[], [], [], []];
    game.moves = 0;
    game.history = [];
    game.won = false;
    game.autoMovesLastTurn = [];
    return game;
  }

  function snapshot(game) {
    return {
      board: cloneBoard(game),
      autoMovesLastTurn: (game.autoMovesLastTurn || []).slice(),
    };
  }

  function restoreSnapshot(game, snap) {
    game.cascades = snap.board.cascades.map(clonePile);
    game.freeCells = snap.board.freeCells.map(cloneCard);
    game.foundations = snap.board.foundations.map(clonePile);
    game.moves = snap.board.moves;
    game.won = snap.board.won;
    game.autoMovesLastTurn = (snap.autoMovesLastTurn || []).slice();
  }

  function resolveSource(game, from) {
    if (!from || from.index == null) return { ok: false, error: "Missing source" };
    if (from.type === "cascade") {
      const cascade = game.cascades[from.index];
      if (!cascade) return { ok: false, error: "Invalid cascade" };
      const cardIndex = from.cardIndex == null ? cascade.length - 1 : from.cardIndex;
      const run = getCascadeRun(cascade, cardIndex);
      if (!run) return { ok: false, error: "Selected cards are not a movable sequence" };
      return { ok: true, cards: run, cardIndex: cardIndex, pile: cascade };
    }
    if (from.type === "freecell") {
      const card = game.freeCells[from.index];
      if (!card) return { ok: false, error: "Free cell is empty" };
      return { ok: true, cards: [card], cardIndex: 0, pile: null };
    }
    if (from.type === "foundation") {
      const pile = game.foundations[from.index];
      if (!pile || !pile.length) return { ok: false, error: "Foundation is empty" };
      return { ok: true, cards: [topCard(pile)], cardIndex: pile.length - 1, pile: pile };
    }
    return { ok: false, error: "Unknown source" };
  }

  function validateMove(game, from, to) {
    const source = resolveSource(game, from);
    if (!source.ok) return source;
    const cards = source.cards;
    if (!to || to.index == null) return { ok: false, error: "Missing destination" };
    if (from.type === to.type && from.index === to.index) {
      return { ok: false, error: "Source and destination are the same" };
    }

    if (to.type === "freecell") {
      if (cards.length !== 1) return { ok: false, error: "Only one card can move to a free cell" };
      if (game.freeCells[to.index] != null) return { ok: false, error: "Free cell is occupied" };
      return { ok: true, cards: cards, count: 1 };
    }

    if (to.type === "foundation") {
      if (cards.length !== 1) return { ok: false, error: "Only one card can move to a foundation" };
      if (cards[0].suit !== to.index) return { ok: false, error: "Wrong foundation suit" };
      if (!foundationAccepts(game.foundations[to.index], cards[0])) {
        return { ok: false, error: "Card cannot move to that foundation" };
      }
      return { ok: true, cards: cards, count: 1 };
    }

    if (to.type === "cascade") {
      const dest = game.cascades[to.index];
      if (!dest) return { ok: false, error: "Invalid cascade" };
      if (!cascadeAccepts(dest, cards[0])) {
        return { ok: false, error: "Sequence cannot be placed on that cascade" };
      }
      const destEmpty = dest.length === 0;
      const limit = maxSupermove(emptyFreeCellCount(game), emptyCascadeCount(game), destEmpty);
      if (cards.length > limit) {
        return {
          ok: false,
          error: "Not enough free cells or empty cascades to move that sequence",
          limit: limit,
        };
      }
      return { ok: true, cards: cards, count: cards.length, limit: limit };
    }

    return { ok: false, error: "Unknown destination" };
  }

  function removeSourceCards(game, from, count) {
    if (from.type === "cascade") {
      return game.cascades[from.index].splice(game.cascades[from.index].length - count, count);
    }
    if (from.type === "freecell") {
      const card = game.freeCells[from.index];
      game.freeCells[from.index] = null;
      return [card];
    }
    if (from.type === "foundation") {
      return [game.foundations[from.index].pop()];
    }
    return [];
  }

  function placeCards(game, to, cards) {
    if (to.type === "cascade") {
      for (let i = 0; i < cards.length; i++) game.cascades[to.index].push(cards[i]);
      return;
    }
    if (to.type === "freecell") {
      game.freeCells[to.index] = cards[0];
      return;
    }
    if (to.type === "foundation") {
      game.foundations[to.index].push(cards[0]);
    }
  }

  function executeMove(game, from, to) {
    const check = validateMove(game, from, to);
    if (!check.ok) return check;
    const moved = removeSourceCards(game, from, check.count);
    placeCards(game, to, moved);
    return { ok: true, cards: moved, count: check.count };
  }

  function findSafeAutoMove(game) {
    const candidates = [];
    for (let i = 0; i < 4; i++) {
      const card = game.freeCells[i];
      if (card && isSafeFoundationCard(game, card)) {
        candidates.push({
          from: { type: "freecell", index: i },
          to: { type: "foundation", index: card.suit },
          card: card,
        });
      }
    }
    for (let i = 0; i < 8; i++) {
      const card = topCard(game.cascades[i]);
      if (card && isSafeFoundationCard(game, card)) {
        candidates.push({
          from: { type: "cascade", index: i, cardIndex: game.cascades[i].length - 1 },
          to: { type: "foundation", index: card.suit },
          card: card,
        });
      }
    }
    if (!candidates.length) return null;
    candidates.sort(function (a, b) {
      if (a.card.rank !== b.card.rank) return a.card.rank - b.card.rank;
      return a.card.suit - b.card.suit;
    });
    return candidates[0];
  }

  function runAutoFoundation(game) {
    const applied = [];
    if (!game.autoFoundation) {
      game.autoMovesLastTurn = applied;
      return applied;
    }
    let guard = 0;
    while (guard++ < 52) {
      const next = findSafeAutoMove(game);
      if (!next) break;
      const result = executeMove(game, next.from, next.to);
      if (!result.ok) break;
      applied.push({ from: next.from, to: next.to, card: next.card.label });
    }
    game.autoMovesLastTurn = applied;
    game.won = isWon(game);
    return applied;
  }

  function applyMove(game, from, to, options) {
    const opts = options || {};
    if (game.won && !opts.allowAfterWin) {
      return { ok: false, error: "Game is already won" };
    }
    const check = validateMove(game, from, to);
    if (!check.ok) return check;
    game.history.push(snapshot(game));
    const result = executeMove(game, from, to);
    if (!result.ok) {
      game.history.pop();
      return result;
    }
    const increment = opts.moveCost == null ? 1 : opts.moveCost;
    game.moves += increment;
    let autoMoves = [];
    if (opts.skipAuto !== true) {
      autoMoves = runAutoFoundation(game);
    } else {
      game.autoMovesLastTurn = [];
      game.won = isWon(game);
    }
    return {
      ok: true,
      cards: result.cards,
      count: result.count,
      autoMoves: autoMoves,
      moves: game.moves,
      won: game.won,
    };
  }

  function undo(game) {
    if (!game.history.length) return { ok: false, error: "Nothing to undo" };
    const snap = game.history.pop();
    restoreSnapshot(game, snap);
    return { ok: true, moves: game.moves, won: game.won };
  }

  function canUndo(game) {
    return game.history.length > 0;
  }

  function cascadeIsOrdered(cascade) {
    if (cascade.length <= 1) return true;
    return isValidDescendingRun(cascade);
  }

  function canAutoComplete(game) {
    if (game.won) return false;
    for (let i = 0; i < 8; i++) {
      if (!cascadeIsOrdered(game.cascades[i])) return false;
    }
    return remainingCardCount(game) > 0;
  }

  function isGameInProgress(game) {
    return !!(game && !game.won && !isWon(game) && (game.moves | 0) > 0);
  }

  function cloneForSimulation(game) {
    return {
      cascades: game.cascades.map(clonePile),
      freeCells: game.freeCells.map(cloneCard),
      foundations: game.foundations.map(clonePile),
      moves: game.moves,
      history: [],
      autoFoundation: game.autoFoundation !== false,
      dealNumber: game.dealNumber,
      dealKind: game.dealKind,
      won: !!game.won,
      initialCascades: (game.initialCascades || game.cascades).map(clonePile),
      autoMovesLastTurn: [],
    };
  }

  function canFinishAutomatically(game) {
    if (!game || game.won) return false;
    if (remainingCardCount(game) <= 0) return false;
    const sim = cloneForSimulation(game);
    let guard = 0;
    while (!sim.won && sim.autoFoundation && guard++ < 52) {
      const step = applySafeAutoMove(sim);
      if (!step.ok) break;
    }
    if (sim.won) return true;
    if (!canAutoComplete(sim)) return false;
    return autoCompleteAll(sim).ok;
  }

  function remainingCardCount(game) {
    let n = 0;
    for (let i = 0; i < 8; i++) n += game.cascades[i].length;
    for (let i = 0; i < 4; i++) if (game.freeCells[i]) n++;
    return n;
  }

  function findNextFoundationMove(game) {
    const candidates = [];
    for (let i = 0; i < 4; i++) {
      const card = game.freeCells[i];
      if (card && foundationAccepts(game.foundations[card.suit], card)) {
        candidates.push({
          from: { type: "freecell", index: i },
          to: { type: "foundation", index: card.suit },
          card: card,
        });
      }
    }
    for (let i = 0; i < 8; i++) {
      const card = topCard(game.cascades[i]);
      if (card && foundationAccepts(game.foundations[card.suit], card)) {
        candidates.push({
          from: { type: "cascade", index: i, cardIndex: game.cascades[i].length - 1 },
          to: { type: "foundation", index: card.suit },
          card: card,
        });
      }
    }
    if (!candidates.length) return null;
    candidates.sort(function (a, b) {
      if (a.card.rank !== b.card.rank) return a.card.rank - b.card.rank;
      return a.card.suit - b.card.suit;
    });
    return candidates[0];
  }

  function autoCompleteStep(game) {
    if (!canAutoComplete(game) && !game.won) {
      // Allow continuing an already-started auto-complete even if a free cell
      // card is the only remaining piece, as long as cascades stay ordered.
      if (!game.cascades.every(cascadeIsOrdered)) {
        return { ok: false, error: "Cascades are not ordered" };
      }
    }
    const next = findNextFoundationMove(game);
    if (!next) return { ok: false, error: "No auto-complete move available" };
    return applyMove(game, next.from, next.to, { skipAuto: true, moveCost: 1 });
  }

  function autoCompleteAll(game) {
    const steps = [];
    let guard = 0;
    while (!game.won && guard++ < 60) {
      if (!game.cascades.every(cascadeIsOrdered)) break;
      const step = autoCompleteStep(game);
      if (!step.ok) break;
      steps.push(step);
    }
    return { ok: game.won, steps: steps, moves: game.moves };
  }

  function firstEmptyFreeCell(game) {
    for (let i = 0; i < 4; i++) if (game.freeCells[i] == null) return i;
    return -1;
  }

  function listLegalMoves(game, options) {
    const opts = options || {};
    const includeFoundations = opts.includeFoundations === true;
    const moves = [];
    const sources = [];

    for (let c = 0; c < 8; c++) {
      const cascade = game.cascades[c];
      for (let i = 0; i < cascade.length; i++) {
        const run = getCascadeRun(cascade, i);
        if (run) {
          sources.push({
            from: { type: "cascade", index: c, cardIndex: i },
            cards: run,
          });
        }
      }
    }
    for (let i = 0; i < 4; i++) {
      if (game.freeCells[i]) {
        sources.push({
          from: { type: "freecell", index: i },
          cards: [game.freeCells[i]],
        });
      }
    }
    if (includeFoundations) {
      for (let i = 0; i < 4; i++) {
        if (game.foundations[i].length) {
          sources.push({
            from: { type: "foundation", index: i },
            cards: [topCard(game.foundations[i])],
          });
        }
      }
    }

    for (let s = 0; s < sources.length; s++) {
      const source = sources[s];
      if (source.cards.length === 1) {
        const card = source.cards[0];
        const foundationTo = { type: "foundation", index: card.suit };
        if (validateMove(game, source.from, foundationTo).ok) {
          moves.push({ from: source.from, to: foundationTo, cards: source.cards });
        }
      }
      for (let d = 0; d < 8; d++) {
        const to = { type: "cascade", index: d };
        if (validateMove(game, source.from, to).ok) {
          moves.push({ from: source.from, to: to, cards: source.cards });
        }
      }
      if (source.cards.length === 1) {
        for (let f = 0; f < 4; f++) {
          const to = { type: "freecell", index: f };
          if (validateMove(game, source.from, to).ok) {
            moves.push({ from: source.from, to: to, cards: source.cards });
          }
        }
      }
    }
    return moves;
  }

  function revealedCard(game, move) {
    if (move.from.type !== "cascade") return null;
    const cascade = game.cascades[move.from.index];
    const cardIndex = move.from.cardIndex == null ? cascade.length - 1 : move.from.cardIndex;
    if (cardIndex <= 0) return null;
    return cascade[cardIndex - 1];
  }

  function scoreHintMove(game, move) {
    const card = move.cards[0];
    let score = 0;
    if (move.to.type === "foundation") {
      score += isSafeFoundationCard(game, card) ? 1200 : 900;
      score += 20 - card.rank;
      return score;
    }

    const revealed = revealedCard(game, move);
    if (revealed && foundationAccepts(game.foundations[revealed.suit], revealed)) {
      score += 400;
    }
    if (revealed && isSafeFoundationCard(game, revealed)) score += 80;

    if (move.to.type === "cascade") {
      const dest = game.cascades[move.to.index];
      if (dest.length > 0) {
        score += 220;
        score += move.cards.length * 8;
        const destTop = topCard(dest);
        if (destTop && destTop.rank === card.rank + 1) score += 30;
      } else {
        score += 70;
        if (move.from.type === "cascade") {
          const src = game.cascades[move.from.index];
          const cardIndex = move.from.cardIndex == null ? src.length - 1 : move.from.cardIndex;
          if (cardIndex === 0) score -= 90;
        }
      }
    }

    if (move.to.type === "freecell") {
      score += 25;
      if (move.from.type === "freecell") score -= 40;
    }

    if (foundationAccepts(game.foundations[card.suit], card) && move.to.type !== "foundation") {
      score -= 150;
    }

    // Prefer not to bury a useful low card.
    if (move.to.type === "cascade" && card.rank <= 2) score -= 10;
    return score;
  }

  function findHint(game) {
    if (game.won) return null;
    const moves = listLegalMoves(game);
    if (!moves.length) return null;
    let best = moves[0];
    let bestScore = scoreHintMove(game, best);
    for (let i = 1; i < moves.length; i++) {
      const score = scoreHintMove(game, moves[i]);
      if (score > bestScore) {
        best = moves[i];
        bestScore = score;
      }
    }
    return {
      from: best.from,
      to: best.to,
      cards: best.cards.map(function (card) {
        return card.label;
      }),
      score: bestScore,
    };
  }

  function smartDestination(game, from) {
    const source = resolveSource(game, from);
    if (!source.ok) return null;
    const cards = source.cards;

    if (cards.length === 1) {
      const foundationTo = { type: "foundation", index: cards[0].suit };
      if (validateMove(game, from, foundationTo).ok) return foundationTo;
    }

    let bestCascade = null;
    let bestScore = -Infinity;
    for (let i = 0; i < 8; i++) {
      const to = { type: "cascade", index: i };
      if (!validateMove(game, from, to).ok) continue;
      const dest = game.cascades[i];
      let score = dest.length ? 50 + cards.length : 10;
      if (dest.length) {
        const destTop = topCard(dest);
        if (destTop && destTop.rank === cards[0].rank + 1) score += 20;
      }
      if (from.type === "cascade" && from.index === i) continue;
      if (score > bestScore) {
        bestScore = score;
        bestCascade = to;
      }
    }
    if (bestCascade) return bestCascade;

    if (cards.length === 1) {
      const empty = firstEmptyFreeCell(game);
      if (empty >= 0) {
        const to = { type: "freecell", index: empty };
        if (validateMove(game, from, to).ok) return to;
      }
    }
    return null;
  }

  function serializePile(pile) {
    return pile.map(function (card) {
      return card.id;
    });
  }

  function serializeBoard(board) {
    return {
      cascades: board.cascades.map(serializePile),
      freeCells: board.freeCells.map(function (card) {
        return card ? card.id : null;
      }),
      foundations: board.foundations.map(serializePile),
      moves: board.moves,
      won: !!board.won,
    };
  }

  function serializeSnapshot(snap) {
    return {
      board: serializeBoard(snap.board),
      autoMovesLastTurn: (snap.autoMovesLastTurn || []).slice(),
    };
  }

  function restorePile(ids) {
    if (!Array.isArray(ids)) return [];
    return ids.map(function (id) {
      return createCard(id);
    });
  }

  function restoreBoard(data) {
    if (!data || !Array.isArray(data.cascades) || !Array.isArray(data.foundations)) return null;
    const freeCells = Array.isArray(data.freeCells) ? data.freeCells : [null, null, null, null];
    return {
      cascades: data.cascades.map(restorePile),
      freeCells: freeCells.map(function (id) {
        return id == null ? null : createCard(id);
      }),
      foundations: data.foundations.map(restorePile),
      moves: data.moves || 0,
      won: !!data.won,
    };
  }

  function restoreSnapshotData(data) {
    if (!data || typeof data !== "object") return null;
    const board = restoreBoard(data.board || data);
    if (!board) return null;
    return {
      board: board,
      autoMovesLastTurn: Array.isArray(data.autoMovesLastTurn) ? data.autoMovesLastTurn.slice() : [],
    };
  }

  function restoreHistory(raw) {
    if (!Array.isArray(raw)) return [];
    const history = [];
    for (let i = 0; i < raw.length; i++) {
      const snap = restoreSnapshotData(raw[i]);
      if (snap) history.push(snap);
    }
    return history;
  }

  function serializeGame(game) {
    return {
      cascades: game.cascades.map(serializePile),
      freeCells: game.freeCells.map(function (card) {
        return card ? card.id : null;
      }),
      foundations: game.foundations.map(serializePile),
      moves: game.moves,
      autoFoundation: game.autoFoundation,
      dealNumber: game.dealNumber,
      dealKind: game.dealKind,
      won: game.won,
      initialCascades: game.initialCascades.map(serializePile),
      history: (game.history || []).map(serializeSnapshot),
      autoMovesLastTurn: (game.autoMovesLastTurn || []).slice(),
    };
  }

  function restoreGame(data) {
    if (!data || !data.cascades) return null;
    const game = createGame({
      cascades: data.initialCascades
        ? data.initialCascades.map(function (pile) {
            return pile.map(createCard);
          })
        : data.cascades.map(function (pile) {
            return pile.map(createCard);
          }),
      dealNumber: data.dealNumber,
      dealKind: data.dealKind,
      autoFoundation: data.autoFoundation,
    });
    game.cascades = data.cascades.map(function (pile) {
      return pile.map(createCard);
    });
    game.freeCells = data.freeCells.map(function (id) {
      return id == null ? null : createCard(id);
    });
    game.foundations = data.foundations.map(function (pile) {
      return pile.map(createCard);
    });
    game.moves = data.moves || 0;
    game.won = !!data.won;
    game.history = restoreHistory(data.history);
    game.autoMovesLastTurn = Array.isArray(data.autoMovesLastTurn) ? data.autoMovesLastTurn.slice() : [];
    return game;
  }

  function applySafeAutoMove(game) {
    if (!game || game.won || !game.autoFoundation) {
      return { ok: false, error: "No safe auto-foundation move" };
    }
    const next = findSafeAutoMove(game);
    if (!next) return { ok: false, error: "No safe auto-foundation move" };
    const result = executeMove(game, next.from, next.to);
    if (!result.ok) return result;
    game.autoMovesLastTurn = (game.autoMovesLastTurn || []).concat([
      { from: next.from, to: next.to, card: next.card.label },
    ]);
    game.won = isWon(game);
    return {
      ok: true,
      from: next.from,
      to: next.to,
      card: next.card,
      cards: result.cards,
      won: game.won,
    };
  }

  function describeDeal(game) {
    if (game.dealKind === "microsoft" && game.dealNumber != null) {
      return "Deal #" + game.dealNumber;
    }
    return "Random Deal";
  }

  function formatCards(cascades) {
    const rows = [];
    const max = Math.max.apply(
      null,
      cascades.map(function (c) {
        return c.length;
      })
    );
    for (let r = 0; r < max; r++) {
      const row = [];
      for (let c = 0; c < 8; c++) {
        row.push(cascades[c][r] ? cascades[c][r].label : "");
      }
      rows.push(row);
    }
    return rows;
  }

  return {
    SUIT_CODES: SUIT_CODES,
    SUIT_SYMBOLS: SUIT_SYMBOLS,
    RANK_LABELS: RANK_LABELS,
    PAR_MOVES: PAR_MOVES,
    SCORE_START: SCORE_START,
    SCORE_GRACE_MOVES: SCORE_GRACE_MOVES,
    SCORE_PENALTY: SCORE_PENALTY,
    SCORE_FLOOR: SCORE_FLOOR,
    createCard: createCard,
    dealMicrosoft: dealMicrosoft,
    dealRandom: dealRandom,
    microsoftRandom: microsoftRandom,
    createGame: createGame,
    restartGame: restartGame,
    emptyFreeCellCount: emptyFreeCellCount,
    emptyCascadeCount: emptyCascadeCount,
    maxSupermove: maxSupermove,
    isValidDescendingRun: isValidDescendingRun,
    cascadeAccepts: cascadeAccepts,
    foundationAccepts: foundationAccepts,
    getCascadeRun: getCascadeRun,
    validateMove: validateMove,
    applyMove: applyMove,
    undo: undo,
    canUndo: canUndo,
    isSafeFoundationCard: isSafeFoundationCard,
    runAutoFoundation: runAutoFoundation,
    applySafeAutoMove: applySafeAutoMove,
    canAutoComplete: canAutoComplete,
    canFinishAutomatically: canFinishAutomatically,
    isGameInProgress: isGameInProgress,
    autoCompleteStep: autoCompleteStep,
    autoCompleteAll: autoCompleteAll,
    findHint: findHint,
    smartDestination: smartDestination,
    listLegalMoves: listLegalMoves,
    isWon: isWon,
    scoreForMoves: scoreForMoves,
    parStatus: parStatus,
    parLabel: parLabel,
    ratingForMoves: ratingForMoves,
    serializeGame: serializeGame,
    restoreGame: restoreGame,
    describeDeal: describeDeal,
    formatCards: formatCards,
    cloneBoard: cloneBoard,
    remainingCardCount: remainingCardCount,
  };
});
