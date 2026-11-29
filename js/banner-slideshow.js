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

  var IMAGES = window.__bannerImages || [];
  var INTERVAL = window.__bannerInterval || 5000;
  var FADE = window.__bannerFade || 800;

  if (!Array.isArray(IMAGES) || IMAGES.length < 2) {
    return;
  }

  // 兼容旧格式（纯字符串）
  IMAGES = IMAGES.map(function (it) {
    if (typeof it === 'string') {
      return { url: it, title: '', caption: '' };
    }
    return {
      url: it.url || '',
      title: it.title || '',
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
  var descEl = null;

  function ensureCaptionBox() {
    if (captionEl) return captionEl;

    var box = document.createElement('div');
    box.className = 'banner-caption-box';
    box.setAttribute('aria-live', 'polite');

    var t = document.createElement('div');
    t.className = 'banner-caption-title';

    var d = document.createElement('div');
    d.className = 'banner-caption-desc';

    box.appendChild(t);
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

    d.style.marginTop = '6px';
    d.style.fontSize = 'clamp(12px, 1.05vw, 15px)';
    d.style.fontWeight = '400';
    d.style.lineHeight = '1.5';
    d.style.opacity = '0.9';

    document.body.appendChild(box);

    captionEl = box;
    titleEl = t;
    descEl = d;
    return box;
  }

  function showCaption(item) {
    var box = ensureCaptionBox();

    var title = (item && item.title) || '';
    var caption = (item && item.caption) || '';

    if (!title && !caption) {
      // 没有注解：隐藏并清空
      box.style.opacity = '0';
      setTimeout(function () {
        if (box.style.opacity === '0') {
          titleEl.textContent = '';
          descEl.textContent = '';
        }
      }, FADE + 80);
      return;
    }

    titleEl.textContent = title;
    descEl.textContent = caption;

    // 没标题时隐藏标题行
    titleEl.style.display = title ? '' : 'none';
    descEl.style.display = caption ? '' : 'none';

    // 下一帧淡入
    requestAnimationFrame(function () {
      requestAnimationFrame(function () {
        box.style.opacity = '1';
      });
    });
  }

  function hideCaption() {
    if (!captionEl) return;
    captionEl.style.opacity = '0';
    // 淡出结束后清空文字，避免 DOM 里残留旧内容
    setTimeout(function () {
      if (captionEl && captionEl.style.opacity === '0') {
        if (titleEl) titleEl.textContent = '';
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
      function fadeIn() {
        requestAnimationFrame(function () {
          requestAnimationFrame(function () {
            overlay.style.opacity = '1';
            // 先只隐藏旧文字，新文字等图片切换完成后再显示
            hideCaption();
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
          // 图片彻底换好之后，再显示新文字
          showCaption(item);
          resolve(true);
        }, 130);
      }, FADE + 50);
    });
  }

  // ------------------------------------------------------------
  //  下一张
  // ------------------------------------------------------------
  function next() {
    if (busy) return;
    busy = true;

    var pick = pickRandom();
    if (!pick) {
      busy = false;
      return;
    }

    preload(pick.url).then(function (ok) {
      if (!ok) {
        failed[pick.url] = true;
        busy = false;
        setTimeout(next, 100);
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

    setTimeout(startTimer, START_DELAY);
  }

  // 后台暂停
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
