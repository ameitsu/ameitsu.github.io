/**
 * 首页背景轮播 v4 —— 随机选图 + 交叉淡化 + 图片注解
 *
 * 新特性：
 *   · 每张图可以带标题和解释
 *   · 文字显示在左下角
 *   · 切换图片时文字同步淡入淡出
 *   · 没有注解的图不显示文字
 *
 * 依赖：
 *   window.__bannerImages    [{url, title, caption}, ...]
 *   window.__bannerInterval  切换间隔（ms）
 *   window.__bannerFade      淡入淡出时长（ms）
 */

(function () {
  'use strict';

  /* ============================================================
     只在首页执行
     ============================================================
     双重保险：
       1. 注入器只在 index.html 里写这段脚本
       2. 这里再检查一次有没有 banner 容器
     任何一个条件不满足就直接退出，不创建任何 DOM。
     ============================================================ */

  if (!window.__bannerImages || !Array.isArray(window.__bannerImages)) {
    return;
  }

  if (!document.querySelector('.home-banner-background')) {
    return;
  }

  var IMAGES = window.__bannerImages || [];
  var INTERVAL = window.__bannerInterval || 5000;
  var FADE = window.__bannerFade || 800;

  if (!Array.isArray(IMAGES) || IMAGES.length < 2) {
    return;
  }

  // 兼容旧格式（纯字符串），并统一成 { url, title, year, caption }
  IMAGES = IMAGES.map(function (it) {
    if (typeof it === 'string') {
      return { url: it, title: '', year: '', caption: '' };
    }
    return {
      url: it.url || '',
      title: it.title || '',
      year: it.year || '',
      caption: it.caption || ''
    };
  }).filter(function (it) { return it.url; });

  if (IMAGES.length < 2) {
    return;
  }

  var START_DELAY = 2500;
  var timerId = null;
  var failed = {};        // 加载失败的 URL
  var used = [];          // 已经轮过的
  var current = null;     // 当前显示的 URL
  var busy = false;

  var CONTAINER_SEL = '.home-banner-background';

  // ------------------------------------------------------------
  //  文字层
  // ------------------------------------------------------------
  var captionEl = null;
  var titleEl = null;
  var yearEl = null;
  var descEl = null;

  function ensureCaptionBox() {
    if (captionEl) return captionEl;

    /* 没有 banner 容器就不建 caption */
    if (!getContainer()) return null;

    var box = document.createElement('div');
    box.className = 'banner-caption-box cp-banner-caption';
    box.setAttribute('aria-live', 'polite');

    var t = document.createElement('div');
    t.className = 'banner-caption-title';

    var y = document.createElement('div');
    y.className = 'banner-caption-year';

    var d = document.createElement('div');
    d.className = 'banner-caption-desc';

    box.appendChild(t);
    box.appendChild(y);
    box.appendChild(d);

    // 样式内联，不依赖外部 CSS
    box.style.position = 'fixed';
    box.style.left = 'clamp(20px, 4vw, 64px)';
    box.style.bottom = 'clamp(96px, 14vh, 140px)';
    box.style.zIndex = '20';
    box.style.maxWidth = 'min(520px, 60vw)';
    box.style.pointerEvents = 'none';
    box.style.opacity = '0';
    box.style.transition = 'opacity ' + FADE + 'ms ease';
    box.style.textShadow = '0 1px 3px rgba(0,0,0,.65), 0 0 24px rgba(0,0,0,.45)';
    box.style.color = '#fff';

    t.style.fontSize = 'clamp(17px, 1.9vw, 26px)';
    t.style.fontWeight = '700';
    t.style.letterSpacing = '.02em';
    t.style.lineHeight = '1.25';

    // 年份：斜体，不加粗，比标题小一档，比简介略大一点
    y.style.marginTop = '3px';
    y.style.fontSize = 'clamp(12px, 1.15vw, 15px)';
    y.style.fontWeight = '400';
    y.style.fontStyle = 'italic';
    y.style.letterSpacing = '.06em';
    y.style.opacity = '0.78';
    y.style.lineHeight = '1.3';

    d.style.marginTop = '6px';
    d.style.fontSize = 'clamp(12px, 1.05vw, 15px)';
    d.style.fontWeight = '400';
    d.style.lineHeight = '1.5';
    d.style.opacity = '0.9';

    document.body.appendChild(box);

    // ------------------------------------------------------------
    //  CSS 兜底：页面里没有 banner 容器时，强制隐藏 caption
    //  用 body:not(:has(...)) 在不支持的浏览器上无效，所以用 JS 定时检查
    // ------------------------------------------------------------

    captionEl = box;
    titleEl = t;
    yearEl = y;
    descEl = d;
    return box;
  }

  function showCaption(item) {
    var box = ensureCaptionBox();
    if (!box) return;

    var title = (item && item.title) || '';
    var year = (item && item.year) || '';
    var caption = (item && item.caption) || '';

    if (!title && !year && !caption) {
      // 什么都没有：隐藏并清空
      box.style.opacity = '0';
      setTimeout(function () {
        if (box.style.opacity === '0') {
          titleEl.textContent = '';
          yearEl.textContent = '';
          descEl.textContent = '';
        }
      }, FADE + 80);
      return;
    }

    titleEl.textContent = title;
    yearEl.textContent = year;
    descEl.textContent = caption;

    // 空的就隐藏那一行
    titleEl.style.display = title ? '' : 'none';
    yearEl.style.display = year ? '' : 'none';
    descEl.style.display = caption ? '' : 'none';

    // 下一帧淡入
    requestAnimationFrame(function () {
      requestAnimationFrame(function () {
        box.style.opacity = '1';
      });
    });
  }

  function hideCaption() {
    if (!captionEl || !captionEl.parentNode) return;
    captionEl.style.opacity = '0';
    // 淡出结束后清空文字，避免 DOM 里残留旧内容
    setTimeout(function () {
      if (captionEl && captionEl.style.opacity === '0') {
        if (titleEl) titleEl.textContent = '';
        if (yearEl) yearEl.textContent = '';
        if (descEl) descEl.textContent = '';
      }
    }, FADE + 80);
  }

  // ------------------------------------------------------------
  //  随机选一张
  // ------------------------------------------------------------
  function pickRandom() {
    var pool = [];
    for (var i = 0; i < IMAGES.length; i++) {
      var it = IMAGES[i];
      if (failed[it.url]) continue;
      if (it.url === current) continue;
      pool.push(it);
    }

    if (!pool.length) return null;

    var fresh = [];
    for (var j = 0; j < pool.length; j++) {
      if (used.indexOf(pool[j].url) < 0) fresh.push(pool[j]);
    }

    var source = fresh.length ? fresh : pool;
    return source[Math.floor(Math.random() * source.length)];
  }

  // ------------------------------------------------------------
  //  容器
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
  function preload(url) {
    return new Promise(function (resolve) {
      var im = new Image();
      im.onload = function () { resolve(true); };
      im.onerror = function () { resolve(false); };
      im.src = url;
    });
  }

  // ------------------------------------------------------------
  //  交叉淡化 + 文字同步
  // ------------------------------------------------------------
  function switchTo(item) {
    var box = getContainer();
    if (!box) return Promise.resolve(false);

    var src = item.url;

    var overlay = document.createElement('img');
    overlay.className = 'banner-slide-overlay';
    overlay.alt = item.title || '';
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
      var started = false;

      /* 真正的交叉淡化。
         只有在图片确实可用之后才启动，
         避免「图还没到就开始计时」导致的中途跳变。 */
      function beginCrossfade() {
        if (started) return;
        started = true;

        requestAnimationFrame(function () {
          requestAnimationFrame(function () {
            // 1. 新图从透明淡入
            overlay.style.opacity = '1';
            // 2. 旧文字先淡出
            hideCaption();
          });
        });

        // 3. 淡入结束后，把底图也换掉，再移除 overlay
        setTimeout(function () {
          var base = getBaseImgs();
          for (var i = 0; i < base.length; i++) {
            base[i].src = src;
            base[i].style.opacity = '1';
          }

          overlay.style.transition = 'opacity 120ms linear';
          overlay.style.opacity = '0';

          setTimeout(function () {
            if (overlay.parentNode) {
              overlay.parentNode.removeChild(overlay);
            }
            // 4. 图片彻底换好之后，再显示新文字
            showCaption(item);
            resolve(true);
          }, 140);
        }, FADE + 60);
      }

      if (overlay.complete && overlay.naturalWidth > 0) {
        beginCrossfade();
      } else {
        overlay.onload = beginCrossfade;
        overlay.onerror = function () {
          if (overlay.parentNode) overlay.parentNode.removeChild(overlay);
          resolve(false);
        };
        // 兜底：3 秒还没加载完就放弃，避免卡死
        setTimeout(function () {
          if (!started) {
            if (overlay.parentNode) overlay.parentNode.removeChild(overlay);
            resolve(false);
          }
        }, 3000);
      }
    });
  }

  // ------------------------------------------------------------
  //  下一张
  // ------------------------------------------------------------
  /* 下一次切换的调度器。
     关键点：不是固定间隔触发，而是在「上一张完全显示好之后」
     才延迟 INTERVAL 毫秒。这样每张图的停留时间都一致。 */
  /* 一次交叉淡化从开始到完全结束要花的毫秒数。
     FADE（淡入）+ 60（换底图）+ 140（移除 overlay） */
  var TRANSITION_COST = FADE + 200;

  function scheduleNext(delay) {
    if (timerId) clearTimeout(timerId);

    /* INTERVAL 表示「上一张完全显示好」到「下一张开始变化」之间的净停留。
       setTimeout 是从切换结束那刻算起的，所以不用再扣。
       只有首屏调用时传入精确延迟。 */
    var d = (delay === undefined) ? INTERVAL : delay;

    timerId = setTimeout(function () {
      timerId = null;
      next();
    }, d);
  }

  /* 预先选好下一张，并提前开始下载。
     这样真正切换时图已经在浏览器缓存里，不用等。 */
  var nextPick = null;

  function schedulePrep() {
    if (nextPick) return nextPick;
    nextPick = pickRandom();
    if (nextPick) {
      preload(nextPick.url).then(function (ok) {
        if (!ok && nextPick) failed[nextPick.url] = true;
      });
    }
    return nextPick;
  }

  function next() {
    if (busy) return;
    busy = true;

    // 优先用预选好的那张
    var pick = nextPick;
    nextPick = null;

    if (!pick) {
      pick = pickRandom();
    }

    if (!pick) {
      busy = false;
      scheduleNext(200);
      return;
    }

    preload(pick.url).then(function (ok) {
      if (!ok) {
        failed[pick.url] = true;
        busy = false;
        // 加载失败：稍等再试下一张
        scheduleNext(200);
        return;
      }

      switchTo(pick).then(function (done) {
        if (done) {
          current = pick.url;
          used.push(pick.url);
          if (used.length > IMAGES.length) {
            used = used.slice(-IMAGES.length);
          }
        }
        busy = false;

        // 这张显示好了，立刻开始预加载下一张
        schedulePrep();

        // 然后才开始算这张的停留时间
        scheduleNext();
      });
    });
  }

  // ------------------------------------------------------------
  //  启动
  // ------------------------------------------------------------
  function startTimer(delay) {
    scheduleNext(delay);
  }

  function start() {
    var base = getBaseImgs();
    for (var i = 0; i < base.length; i++) {
      base[i].style.transition = 'opacity ' + FADE + 'ms ease';
    }

    // 首图随机
    var first = pickRandom();
    if (first) {
      current = first.url;
      used.push(first.url);

      for (var k = 0; k < base.length; k++) {
        base[k].src = first.url;
      }

      // 首图文字：延迟一点，等页面稳定
      setTimeout(function () {
        showCaption(first);
      }, 600);

      var nxt = pickRandom();
      if (nxt) {
        preload(nxt.url).then(function (ok) {
          if (!ok) failed[nxt.url] = true;
        });
      }
    }

    // 首图显示后立刻预加载下一张
    schedulePrep();

    // 延迟 INTERVAL 开始第一次切换
    scheduleNext(INTERVAL);
  }

  // 后台暂停
  document.addEventListener('visibilitychange', function () {
    if (document.hidden) {
      if (timerId) { clearTimeout(timerId); timerId = null; }
    } else {
      if (!timerId && !busy) startTimer(600);
    }
  });

  // ------------------------------------------------------------
  //  Swup 兼容：离开首页时移除自己
  // ------------------------------------------------------------
  // 主题用 Swup 做无刷新跳转，脚本不会重新执行。
  // 所以要在页面切换时主动清理 caption 和定时器。

  function teardown() {
    if (timerId) {
      clearTimeout(timerId);
      timerId = null;
    }
    if (captionEl && captionEl.parentNode) {
      captionEl.parentNode.removeChild(captionEl);
    }
    captionEl = null;
    titleEl = null;
    descEl = null;
  }

  function hookSwup() {
    if (typeof window.swup === 'undefined') return false;

    try {
      // Swup v3+ 用 hooks，v2 用 on
      if (window.swup.hooks && typeof window.swup.hooks.on === 'function') {
        window.swup.hooks.on('visit:start', function () {
          teardown();
        });
        window.swup.hooks.on('page:view', function () {
          // 如果又回到首页，重新启动
          if (document.querySelector(CONTAINER_SEL)) {
            setTimeout(boot, 120);
          }
        });
        return true;
      }

      if (typeof window.swup.on === 'function') {
        window.swup.on('contentReplaced', function () {
          teardown();
          if (document.querySelector(CONTAINER_SEL)) {
            setTimeout(boot, 120);
          }
        });
        return true;
      }
    } catch (e) {
      // 忽略
    }

    return false;
  }

  // 尽可能早地挂上 Swup 钩子
  if (!hookSwup()) {
    // Swup 可能还没初始化，等一会儿再试
    var swupTries = 0;
    var swupTimer = setInterval(function () {
      swupTries++;
      if (hookSwup() || swupTries > 40) {
        clearInterval(swupTimer);
      }
    }, 100);
  }

  // ------------------------------------------------------------
  //  兜底：每隔一小段时间检查，如果 banner 不见了就清理自己
  //  这能覆盖 Swup 无刷新跳转、浏览器前进后退等所有情况
  // ------------------------------------------------------------
  function guard() {
    if (!captionEl) return;
    if (!document.querySelector(CONTAINER_SEL)) {
      teardown();
    }
  }
  setInterval(guard, 250);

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
