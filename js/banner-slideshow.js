/**
 * 首页背景轮播 v3 —— 随机选图 + 交叉淡化
 *
 * 改进：
 *   · 随机挑下一张（不再是顺序循环）
 *   · 不会连续两次选中同一张
 *   · 刷新页面时，起始图也是随机的
 *
 * 依赖 window.__bannerImages / __bannerInterval / __bannerFade
 */

(function () {
  'use strict';

  var IMAGES = window.__bannerImages || [];
  var INTERVAL = window.__bannerInterval || 5000;
  var FADE = window.__bannerFade || 800;

  if (!Array.isArray(IMAGES) || IMAGES.length < 2) {
    return;
  }

  var START_DELAY = 2500;
  var timerId = null;
  var failed = {};        // 加载失败的图
  var used = [];          // 已经轮过的（用于尽量不重复）
  var current = null;     // 当前显示的图
  var busy = false;

  var CONTAINER_SEL = '.home-banner-background';

  // ------------------------------------------------------------
  //  随机选一张
  // ------------------------------------------------------------
  function pickRandom() {
    // 可用的候选：排除失败的 + 排除当前显示的
    var pool = [];
    for (var i = 0; i < IMAGES.length; i++) {
      var u = IMAGES[i];
      if (failed[u]) continue;
      if (u === current) continue;
      pool.push(u);
    }

    if (!pool.length) {
      // 全部失败或只有当前一张
      return null;
    }

    // 优先选还没轮过的，让所有图都能露脸
    var fresh = [];
    for (var j = 0; j < pool.length; j++) {
      if (used.indexOf(pool[j]) < 0) {
        fresh.push(pool[j]);
      }
    }

    var source = fresh.length ? fresh : pool;
    var pick = source[Math.floor(Math.random() * source.length)];

    used.push(pick);
    if (used.length > IMAGES.length) {
      used = used.slice(-IMAGES.length);
    }

    return pick;
  }

  // ------------------------------------------------------------
  //  等容器出现
  // ------------------------------------------------------------
  function getContainer() {
    return document.querySelector(CONTAINER_SEL);
  }

  function getBaseImgs() {
    var box = getContainer();
    if (!box) return [];
    return box.querySelectorAll(':scope > img');
  }

  // ------------------------------------------------------------
  //  预加载
  // ------------------------------------------------------------
  function preload(src) {
    return new Promise(function (resolve) {
      var im = new Image();
      im.onload = function () { resolve(true); };
      im.onerror = function () { resolve(false); };
      im.src = src;
    });
  }

  // ------------------------------------------------------------
  //  交叉淡化切换
  // ------------------------------------------------------------
  function switchTo(src) {
    var box = getContainer();
    if (!box) return Promise.resolve(false);

    var overlay = document.createElement('img');
    overlay.className = 'banner-slide-overlay';
    overlay.alt = '';
    overlay.style.position = 'absolute';
    overlay.style.inset = '0';
    overlay.style.width = '100%';
    overlay.style.height = '100%';
    overlay.style.objectFit = 'cover';
    overlay.style.opacity = '0';
    overlay.style.transition = 'opacity ' + FADE + 'ms ease';
    overlay.style.pointerEvents = 'none';
    overlay.style.zIndex = '1';
    overlay.src = src;

    var cs = window.getComputedStyle(box);
    if (cs.position === 'static') {
      box.style.position = 'relative';
    }

    box.appendChild(overlay);

    return new Promise(function (resolve) {
      function fadeIn() {
        requestAnimationFrame(function () {
          requestAnimationFrame(function () {
            overlay.style.opacity = '1';
          });
        });
      }

      if (overlay.complete && overlay.naturalWidth > 0) {
        fadeIn();
      } else {
        overlay.onload = fadeIn;
        overlay.onerror = function () {
          if (overlay.parentNode) overlay.parentNode.removeChild(overlay);
          resolve(false);
        };
      }

      setTimeout(function () {
        // overlay 已经完全盖住底层，此时换底层图
        var base = getBaseImgs();
        for (var i = 0; i < base.length; i++) {
          base[i].src = src;
          base[i].style.opacity = '1';
        }

        // overlay 淡出，露出同一张图
        overlay.style.transition = 'opacity 120ms linear';
        overlay.style.opacity = '0';

        setTimeout(function () {
          if (overlay.parentNode) {
            overlay.parentNode.removeChild(overlay);
          }
          resolve(true);
        }, 130);
      }, FADE + 50);
    });
  }

  // ------------------------------------------------------------
  //  切到下一张（随机）
  // ------------------------------------------------------------
  function next() {
    if (busy) return;
    busy = true;

    var pick = pickRandom();
    if (!pick) {
      busy = false;
      return;
    }

    preload(pick).then(function (ok) {
      if (!ok) {
        failed[pick] = true;
        busy = false;
        setTimeout(next, 100);
        return;
      }
      switchTo(pick).then(function (done) {
        if (done) {
          current = pick;
        }
        busy = false;
      });
    });
  }

  // ------------------------------------------------------------
  //  启动
  // ------------------------------------------------------------
  function startTimer() {
    if (timerId) clearInterval(timerId);
    timerId = setInterval(next, INTERVAL);
  }

  function start() {
    var base = getBaseImgs();
    for (var i = 0; i < base.length; i++) {
      base[i].style.transition = 'opacity ' + FADE + 'ms ease';
    }

    // 首图也随机：立刻换成随机挑的一张
    var first = pickRandom();
    if (first) {
      current = first;
      // 直接替换，不做动画（页面刚加载，用户看不出来）
      for (var k = 0; k < base.length; k++) {
        base[k].src = first;
      }
      // 预加载下一张
      var nxt = pickRandom();
      if (nxt) {
        preload(nxt).then(function (ok) {
          if (!ok) failed[nxt] = true;
        });
      }
    }

    setTimeout(startTimer, START_DELAY);
  }

  // 后台标签页暂停
  document.addEventListener('visibilitychange', function () {
    if (document.hidden) {
      if (timerId) { clearInterval(timerId); timerId = null; }
    } else {
      if (!timerId) startTimer();
    }
  });

  // 等待容器渲染
  function boot() {
    var tries = 0;
    var wait = setInterval(function () {
      tries++;
      if (getBaseImgs().length) {
        clearInterval(wait);
        start();
      } else if (tries > 50) {
        clearInterval(wait);
      }
    }, 100);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
