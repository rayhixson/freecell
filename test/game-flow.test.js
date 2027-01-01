"use strict";

const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const Engine = require("../js/engine.js");

function firstLegalMove(game) {
  const moves = Engine.listLegalMoves(game);
  assert.ok(moves.length > 0, "expected at least one legal move");
  return moves[0];
}

function pileFromLabels(labels) {
  return labels.map(function (label) {
    const suitCode = label.slice(-1);
    const rankLabel = label.slice(0, -1);
    const suit = Engine.SUIT_CODES.indexOf(suitCode);
    const rank = Engine.RANK_LABELS.indexOf(rankLabel) + 1;
    return Engine.createCard(((rank - 1) << 2) | suit);
  });
}

function foundationsThrough(rank) {
  const foundations = [[], [], [], []];
  for (let suit = 0; suit < 4; suit++) {
    for (let r = 1; r <= rank; r++) {
      foundations[suit].push(Engine.createCard(((r - 1) << 2) | suit));
    }
  }
  return foundations;
}

describe("in-progress game check", function () {
  it("is true for a fresh deal even with no moves", function () {
    const game = Engine.createGame({ dealNumber: 1, autoFoundation: false });
    assert.equal(game.moves, 0);
    assert.equal(Engine.isGameInProgress(game), true);
  });

  it("is true after at least one move while the game is unfinished", function () {
    const game = Engine.createGame({ dealNumber: 1, autoFoundation: false });
    const move = firstLegalMove(game);
    assert.equal(Engine.applyMove(game, move.from, move.to, { skipAuto: true }).ok, true);
    assert.equal(game.moves, 1);
    assert.equal(game.won, false);
    assert.equal(Engine.isGameInProgress(game), true);
  });

  it("stays true after restoring an unfinished saved game", function () {
    const fresh = Engine.createGame({ dealNumber: 1, autoFoundation: false });
    const restoredFresh = Engine.restoreGame(Engine.serializeGame(fresh));
    assert.ok(restoredFresh);
    assert.equal(restoredFresh.moves, 0);
    assert.equal(Engine.isGameInProgress(restoredFresh), true);

    const played = Engine.createGame({ dealNumber: 1, autoFoundation: false });
    const move = firstLegalMove(played);
    Engine.applyMove(played, move.from, move.to, { skipAuto: true });
    const restoredPlayed = Engine.restoreGame(Engine.serializeGame(played));
    assert.ok(restoredPlayed);
    assert.equal(restoredPlayed.moves, 1);
    assert.equal(Engine.isGameInProgress(restoredPlayed), true);
  });

  it("is false after the game is won", function () {
    const game = Engine.createGame({
      cascades: [[], [], [], [], [], [], [], []],
      autoFoundation: false,
    });
    game.foundations = foundationsThrough(12);
    game.cascades[0] = pileFromLabels(["KC"]);
    game.cascades[1] = pileFromLabels(["KD"]);
    game.cascades[2] = pileFromLabels(["KH"]);
    game.cascades[3] = pileFromLabels(["KS"]);
    game.moves = 48;
    assert.equal(Engine.applyMove(game, { type: "cascade", index: 0 }, { type: "foundation", index: 0 }, { skipAuto: true }).ok, true);
    assert.equal(Engine.applyMove(game, { type: "cascade", index: 1 }, { type: "foundation", index: 1 }, { skipAuto: true }).ok, true);
    assert.equal(Engine.applyMove(game, { type: "cascade", index: 2 }, { type: "foundation", index: 2 }, { skipAuto: true }).ok, true);
    assert.equal(Engine.applyMove(game, { type: "cascade", index: 3 }, { type: "foundation", index: 3 }, { skipAuto: true }).ok, true);
    assert.equal(game.won, true);
    assert.equal(Engine.isGameInProgress(game), false);
  });
});

describe("auto-finish detection", function () {
  it("is false for a normal opening deal", function () {
    const game = Engine.createGame({ dealNumber: 1, autoFoundation: true });
    assert.equal(Engine.canFinishAutomatically(game), false);
  });

  it("is true when every cascade is ordered and remaining cards can go home", function () {
    const game = Engine.createGame({
      cascades: [
        pileFromLabels(["KC", "QH", "JS"]),
        pileFromLabels(["KD", "QS", "JH"]),
        pileFromLabels(["KH", "QC", "JD"]),
        pileFromLabels(["KS", "QD", "JC"]),
        [],
        [],
        [],
        [],
      ],
      autoFoundation: true,
    });
    game.foundations = foundationsThrough(10);
    game.moves = 40;
    assert.equal(Engine.canAutoComplete(game), true);
    assert.equal(Engine.canFinishAutomatically(game), true);
    assert.equal(Engine.autoCompleteAll(Engine.restoreGame(Engine.serializeGame(game))).ok, true);
  });

  it("is true when safe auto-foundation moves alone will finish the game", function () {
    const game = Engine.createGame({
      cascades: [
        pileFromLabels(["KC"]),
        pileFromLabels(["KD"]),
        pileFromLabels(["KH"]),
        pileFromLabels(["KS"]),
        [],
        [],
        [],
        [],
      ],
      autoFoundation: true,
    });
    game.foundations = foundationsThrough(12);
    game.moves = 48;
    assert.equal(Engine.canFinishAutomatically(game), true);
  });

  it("is false when a cascade is blocked and auto play cannot finish", function () {
    const game = Engine.createGame({
      cascades: [
        pileFromLabels(["JC", "QC"]),
        pileFromLabels(["KC"]),
        [],
        [],
        [],
        [],
        [],
        [],
      ],
      autoFoundation: true,
    });
    game.foundations = foundationsThrough(13);
    game.foundations[0] = foundationsThrough(10)[0];
    game.moves = 47;
    assert.equal(Engine.canAutoComplete(game), false);
    assert.equal(Engine.canFinishAutomatically(game), false);
  });
});
