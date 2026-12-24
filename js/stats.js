(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.FreeCellStats = factory();
  }
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const STORAGE_KEY = "freecell-pwa-stats-v1";
  const SETTINGS_KEY = "freecell-pwa-settings-v1";
  const GAME_KEY = "freecell-pwa-current-game-v1";

  function defaultStats() {
    return {
      gamesPlayed: 0,
      gamesWon: 0,
      fewestMoves: null,
      bestScore: null,
      dealBests: {},
    };
  }

  function defaultSettings() {
    return {
      autoFoundation: true,
    };
  }

  function memoryStorage() {
    const map = new Map();
    return {
      getItem: function (key) {
        return map.has(key) ? map.get(key) : null;
      },
      setItem: function (key, value) {
        map.set(String(key), String(value));
      },
      removeItem: function (key) {
        map.delete(key);
      },
    };
  }

  function readJson(storage, key, fallback) {
    try {
      const raw = storage.getItem(key);
      if (!raw) return fallback();
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === "object" ? parsed : fallback();
    } catch (err) {
      return fallback();
    }
  }

  function writeJson(storage, key, value) {
    storage.setItem(key, JSON.stringify(value));
  }

  function normalizeStats(raw) {
    const stats = defaultStats();
    if (!raw || typeof raw !== "object") return stats;
    stats.gamesPlayed = Math.max(0, raw.gamesPlayed | 0);
    stats.gamesWon = Math.max(0, raw.gamesWon | 0);
    stats.fewestMoves = raw.fewestMoves == null ? null : Math.max(0, raw.fewestMoves | 0);
    stats.bestScore = raw.bestScore == null ? null : Math.max(0, raw.bestScore | 0);
    stats.dealBests = {};
    if (raw.dealBests && typeof raw.dealBests === "object") {
      Object.keys(raw.dealBests).forEach(function (key) {
        const entry = raw.dealBests[key];
        if (!entry || typeof entry !== "object") return;
        stats.dealBests[key] = {
          moves: Math.max(0, entry.moves | 0),
          score: Math.max(0, entry.score | 0),
        };
      });
    }
    return stats;
  }

  function createStore(storage) {
    const store = storage || memoryStorage();

    function loadStats() {
      return normalizeStats(readJson(store, STORAGE_KEY, defaultStats));
    }

    function saveStats(stats) {
      writeJson(store, STORAGE_KEY, normalizeStats(stats));
      return loadStats();
    }

    function loadSettings() {
      const raw = readJson(store, SETTINGS_KEY, defaultSettings);
      return {
        autoFoundation: raw.autoFoundation !== false,
      };
    }

    function saveSettings(settings) {
      const next = {
        autoFoundation: !settings || settings.autoFoundation !== false,
      };
      writeJson(store, SETTINGS_KEY, next);
      return next;
    }

    function recordGameStarted() {
      const stats = loadStats();
      stats.gamesPlayed += 1;
      return saveStats(stats);
    }

    function dealKey(game) {
      if (game && game.dealKind === "microsoft" && game.dealNumber != null) {
        return String(game.dealNumber);
      }
      return null;
    }

    function recordWin(game, score) {
      const stats = loadStats();
      const moves = game.moves | 0;
      const finalScore = score == null ? 0 : score | 0;
      let newPersonalBest = false;

      stats.gamesWon += 1;

      if (stats.fewestMoves == null || moves < stats.fewestMoves) {
        stats.fewestMoves = moves;
        newPersonalBest = true;
      }
      if (stats.bestScore == null || finalScore > stats.bestScore) {
        stats.bestScore = finalScore;
        newPersonalBest = true;
      }

      const key = dealKey(game);
      if (key) {
        const prev = stats.dealBests[key];
        if (!prev || moves < prev.moves || (moves === prev.moves && finalScore > prev.score)) {
          stats.dealBests[key] = { moves: moves, score: finalScore };
          newPersonalBest = true;
        }
      }

      saveStats(stats);
      return {
        stats: loadStats(),
        newPersonalBest: newPersonalBest,
      };
    }

    function saveCurrentGame(payload) {
      if (!payload) {
        store.removeItem(GAME_KEY);
        return;
      }
      writeJson(store, GAME_KEY, payload);
    }

    function loadCurrentGame() {
      return readJson(store, GAME_KEY, function () {
        return null;
      });
    }

    function clearCurrentGame() {
      store.removeItem(GAME_KEY);
    }

    return {
      STORAGE_KEY: STORAGE_KEY,
      SETTINGS_KEY: SETTINGS_KEY,
      GAME_KEY: GAME_KEY,
      loadStats: loadStats,
      saveStats: saveStats,
      loadSettings: loadSettings,
      saveSettings: saveSettings,
      recordGameStarted: recordGameStarted,
      recordWin: recordWin,
      saveCurrentGame: saveCurrentGame,
      loadCurrentGame: loadCurrentGame,
      clearCurrentGame: clearCurrentGame,
      defaultStats: defaultStats,
    };
  }

  return {
    STORAGE_KEY: STORAGE_KEY,
    createStore: createStore,
    memoryStorage: memoryStorage,
    defaultStats: defaultStats,
  };
});
