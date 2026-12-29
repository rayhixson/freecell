"use strict";

const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const Engine = require("../js/engine.js");
const StatsApi = require("../js/stats.js");

function firstLegalMove(game) {
  const moves = Engine.listLegalMoves(game);
  assert.ok(moves.length > 0, "expected at least one legal move");
  return moves[0];
}

describe("undo history persistence", function () {
  it("serializes history and restores undo across save/load", function () {
    const game = Engine.createGame({ dealNumber: 1, autoFoundation: false });
    const opening = Engine.cloneBoard(game);

    const move1 = firstLegalMove(game);
    assert.equal(Engine.applyMove(game, move1.from, move1.to, { skipAuto: true }).ok, true);
    const afterFirst = Engine.cloneBoard(game);

    const move2 = firstLegalMove(game);
    assert.equal(Engine.applyMove(game, move2.from, move2.to, { skipAuto: true }).ok, true);
    assert.equal(game.moves, 2);
    assert.equal(Engine.canUndo(game), true);

    const saved = Engine.serializeGame(game);
    assert.equal(Array.isArray(saved.history), true);
    assert.equal(saved.history.length, 2);

    const restored = Engine.restoreGame(saved);
    assert.ok(restored);
    assert.equal(restored.moves, 2);
    assert.equal(Engine.canUndo(restored), true);
    assert.equal(restored.history.length, 2);

    assert.equal(Engine.undo(restored).ok, true);
    assert.equal(restored.moves, 1);
    assert.deepEqual(
      restored.cascades.map(function (pile) {
        return pile.map(function (card) {
          return card.id;
        });
      }),
      afterFirst.cascades.map(function (pile) {
        return pile.map(function (card) {
          return card.id;
        });
      })
    );

    assert.equal(Engine.undo(restored).ok, true);
    assert.equal(restored.moves, 0);
    assert.equal(Engine.canUndo(restored), false);
    assert.deepEqual(
      restored.cascades.map(function (pile) {
        return pile.map(function (card) {
          return card.id;
        });
      }),
      opening.cascades.map(function (pile) {
        return pile.map(function (card) {
          return card.id;
        });
      })
    );
  });

  it("loads old saved games that have no history", function () {
    const game = Engine.createGame({ dealNumber: 1, autoFoundation: false });
    const move = firstLegalMove(game);
    Engine.applyMove(game, move.from, move.to, { skipAuto: true });

    const saved = Engine.serializeGame(game);
    delete saved.history;
    delete saved.autoMovesLastTurn;

    const restored = Engine.restoreGame(saved);
    assert.ok(restored);
    assert.equal(restored.moves, 1);
    assert.equal(Engine.canUndo(restored), false);
    assert.deepEqual(restored.history, []);
  });

  it("round-trips the current game payload through the stats store", function () {
    const store = StatsApi.createStore(StatsApi.memoryStorage());
    const game = Engine.createGame({ autoFoundation: false });
    const move = firstLegalMove(game);
    Engine.applyMove(game, move.from, move.to, { skipAuto: true });

    store.saveCurrentGame({
      game: Engine.serializeGame(game),
      timerMs: 1200,
      winRecorded: false,
    });

    const loaded = store.loadCurrentGame();
    const restored = Engine.restoreGame(loaded.game);
    assert.equal(Engine.canUndo(restored), true);
    assert.equal(Engine.undo(restored).ok, true);
    assert.equal(restored.moves, 0);
  });
});
