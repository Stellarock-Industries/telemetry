'use strict';
/**
 * PYAM Executive Hangar (Star Citizen Pyro) status & light cycle calculator.
 * Synchronized to the global 185-minute (+279ms drift) server cycle.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.ExecHangar = factory();
  }
}(typeof self !== 'undefined' ? self : this, function () {
  var CYCLE_DRIFT_MS = 279;
  var DESIGN_ONLINE_MIN = 65;
  var DESIGN_OFFLINE_MIN = 120;
  var DESIGN_CYCLE_MIN = DESIGN_ONLINE_MIN + DESIGN_OFFLINE_MIN;
  var DESIGN_ONLINE_MS = DESIGN_ONLINE_MIN * 60 * 1000;
  var DESIGN_CYCLE_MS = DESIGN_CYCLE_MIN * 60 * 1000;

  var CYCLE_DURATION = DESIGN_CYCLE_MS + CYCLE_DRIFT_MS;
  var OPEN_DURATION = Math.round(CYCLE_DURATION * DESIGN_ONLINE_MS / DESIGN_CYCLE_MS);
  var CLOSE_DURATION = CYCLE_DURATION - OPEN_DURATION;

  var INITIAL_OPEN_TIME_MS = Date.parse('2026-11-12T15:01:40.977-04:00');

  var ONLINE_THRESHOLDS = [
    { until: 12 / 65, colors: ['green', 'green', 'green', 'green', 'green'] },
    { until: 24 / 65, colors: ['green', 'green', 'green', 'green', 'empty'] },
    { until: 36 / 65, colors: ['green', 'green', 'green', 'empty', 'empty'] },
    { until: 48 / 65, colors: ['green', 'green', 'empty', 'empty', 'empty'] },
    { until: 60 / 65, colors: ['green', 'empty', 'empty', 'empty', 'empty'] },
    { until: 1,       colors: ['empty', 'empty', 'empty', 'empty', 'empty'] },
  ];

  var OFFLINE_THRESHOLDS = [
    { until: 1 / 5, colors: ['red',   'red',   'red',   'red',   'red'] },
    { until: 2 / 5, colors: ['green', 'red',   'red',   'red',   'red'] },
    { until: 3 / 5, colors: ['green', 'green', 'red',   'red',   'red'] },
    { until: 4 / 5, colors: ['green', 'green', 'green', 'red',   'red'] },
    { until: 1,     colors: ['green', 'green', 'green', 'green', 'red'] },
  ];

  function compute(nowMs) {
    var t = typeof nowMs === 'number' && isFinite(nowMs) ? nowMs : Date.now();
    var elapsed = t - INITIAL_OPEN_TIME_MS;
    var timeInCycle = ((elapsed % CYCLE_DURATION) + CYCLE_DURATION) % CYCLE_DURATION;
    var isOpen = timeInCycle < OPEN_DURATION;
    var colors, remainingMs, nextLightMs;

    if (isOpen) {
      remainingMs = OPEN_DURATION - timeInCycle;
      var openFrac = timeInCycle / OPEN_DURATION;
      colors = ONLINE_THRESHOLDS[ONLINE_THRESHOLDS.length - 1].colors;
      nextLightMs = remainingMs;
      for (var i = 0; i < ONLINE_THRESHOLDS.length; i++) {
        if (openFrac < ONLINE_THRESHOLDS[i].until) {
          colors = ONLINE_THRESHOLDS[i].colors;
          nextLightMs = Math.max(0, ONLINE_THRESHOLDS[i].until * OPEN_DURATION - timeInCycle);
          break;
        }
      }
    } else {
      var offlineElapsed = timeInCycle - OPEN_DURATION;
      remainingMs = CLOSE_DURATION - offlineElapsed;
      var closeFrac = offlineElapsed / CLOSE_DURATION;
      colors = OFFLINE_THRESHOLDS[OFFLINE_THRESHOLDS.length - 1].colors;
      nextLightMs = remainingMs;
      for (var j = 0; j < OFFLINE_THRESHOLDS.length; j++) {
        if (closeFrac < OFFLINE_THRESHOLDS[j].until) {
          colors = OFFLINE_THRESHOLDS[j].colors;
          nextLightMs = Math.max(0, OFFLINE_THRESHOLDS[j].until * CLOSE_DURATION - offlineElapsed);
          break;
        }
      }
    }

    var greenCount = 0;
    for (var k = 0; k < colors.length; k++) {
      if (colors[k] === 'green') greenCount++;
    }

    return {
      status: isOpen ? 'ONLINE' : 'OFFLINE',
      isOpen: isOpen,
      colors: colors.slice(),
      greenCount: greenCount,
      totalLights: 5,
      remainingMs: Math.max(0, remainingMs),
      nextLightMs: Math.max(0, nextLightMs),
    };
  }

  function formatDuration(ms) {
    var totalSec = Math.max(0, Math.ceil(ms / 1000));
    var h = Math.floor(totalSec / 3600);
    var m = Math.floor((totalSec % 3600) / 60);
    var s = totalSec % 60;
    var mm = (m < 10 ? '0' : '') + m;
    var ss = (s < 10 ? '0' : '') + s;
    return h > 0 ? (h + ':' + mm + ':' + ss) : (mm + ':' + ss);
  }

  return {
    CYCLE_DURATION: CYCLE_DURATION,
    OPEN_DURATION: OPEN_DURATION,
    CLOSE_DURATION: CLOSE_DURATION,
    INITIAL_OPEN_TIME_MS: INITIAL_OPEN_TIME_MS,
    compute: compute,
    formatDuration: formatDuration,
  };
}));
