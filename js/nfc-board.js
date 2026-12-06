/* Cyberpark · 万能打卡器 —— 看板
 *
 * 直接读仓库里的 issues，不需要重新构建、不需要重新部署。
 * issue 标题：[nfc] <标签名> <ISO 时间>
 * issue 正文：{"t":"<id>","n":"<名字>","ts":"...","src":"nfc"}
 * 关掉的 issue 视为撤销。
 */

(function () {
  'use strict';

  var NFC = window.NFC;
  var cfg = NFC.cfg;
  var app = document.getElementById('app');
  var CACHE_KEY = 'nfc:cache';

  var loading = false;

  function readCache() {
    try { return JSON.parse(localStorage.getItem(CACHE_KEY) || 'null'); } catch (e) { return null; }
  }

  function writeCache(records) {
    try {
      localStorage.setItem(CACHE_KEY, JSON.stringify({ at: Date.now(), records: records }));
    } catch (e) { /* 配额满了就算了 */ }
  }

  /* ---------------------------------------------------------- 渲染 */

  function render(records, opts) {
    var now = new Date();
    var tags = NFC.buildTags(records);
    var statuses = tags.map(function (t) { return NFC.statusOf(t, records, now); });

    var counts = { ok: 0, warn: 0, bad: 0, idle: 0 };
    statuses.forEach(function (s) { counts[s.level] = (counts[s.level] || 0) + 1; });

    var cards = statuses.map(function (s) {
      var bits = [];
      bits.push(s.last ? NFC.esc(NFC.dayText(s.last.ts)) : '还没打过');
      bits.push('今天 ' + s.today + ' 次');
      bits.push('共 ' + s.total + ' 次');
      if (s.window) bits.push('窗口 ' + s.window);
      return [
        '<article class="nfc-card ' + s.level + '">',
        '<div class="nfc-card-top">',
        '<span class="nfc-dot"></span>',
        s.icon ? '<span>' + NFC.esc(s.icon) + '</span>' : '',
        '<span class="nfc-name">' + NFC.esc(s.name) + '</span>',
        '<span class="nfc-badge">' + NFC.esc(s.headline) + '</span>',
        '</div>',
        '<p class="nfc-detail">' + NFC.esc(s.detail) + '</p>',
        '<p class="nfc-meta-line">' + bits.join(' · ') + '</p>',
        '</article>'
      ].join('');
    }).join('');

    var recent = records.slice(0, 20).map(function (r) {
      return [
        '<tr class="' + (r.voided ? 'voided' : '') + '">',
        '<td class="t">' + NFC.esc(NFC.dayText(r.ts)) + '</td>',
        '<td>' + NFC.esc(r.name) + '</td>',
        '<td><a class="nfc-mini" href="' + r.url + '" target="_blank" rel="noopener">#' +
          r.number + '</a></td>',
        '</tr>'
      ].join('');
    }).join('');

    if (!recent) {
      recent = '<tr><td colspan="3" class="nfc-empty">还没有记录，碰一张卡试试。</td></tr>';
    }

    app.innerHTML = [
      '<h1 class="nfc-title">' + NFC.esc(cfg.title) + '</h1>',
      opts.warning ? '<div class="nfc-note">' + opts.warning + '</div>' : '',
      '<div class="nfc-stats">',
      '<span class="nfc-stat ok">' + counts.ok + ' 今天已打卡</span>',
      '<span class="nfc-stat warn">' + counts.warn + ' 待打卡</span>',
      '<span class="nfc-stat bad">' + counts.bad + ' 漏了</span>',
      '<span class="nfc-stat">共 ' + records.filter(function (r) { return !r.voided; }).length +
        ' 条记录</span>',
      '</div>',
      '<div class="nfc-cards">' + cards + '</div>',
      maker(),
      writeSection(),
      '<h2 class="nfc-section-h">最近记录</h2>',
      '<table class="nfc-table"><thead><tr>',
      '<th>时间</th><th>标签</th><th></th>',
      '</tr></thead><tbody>' + recent + '</tbody></table>',
      '<p style="text-align:center;margin-top:22px">',
      '<button class="nfc-mini" id="refresh">重新读取</button>',
      '<span class="nfc-muted" style="font-size:12px;margin-left:8px">更新于 ' +
        NFC.clock(NFC.localIso(new Date())) + '</span></p>'
    ].join('');

    var refresh = document.getElementById('refresh');
    if (refresh) refresh.addEventListener('click', function () { load(true); });

    bindMaker();
  }

  /* 做一张新卡：输入名字 → 生成地址 */
  function maker() {
    return [
      '<div class="nfc-maker">',
      '<h2>做一张新卡</h2>',
      '<p>输入这张卡的含义，生成一条地址，用 NFC Tools 写进标签。' +
        '以后每碰一次，就记一条「名字 + 时间」。</p>',
      '<div class="nfc-token-row">',
      '<input id="tag-name" type="text" autocomplete="off" placeholder="比如：喝咖啡 / 到实验室 / 练琴">',
      '<button class="nfc-btn" id="make">生成</button>',
      '</div>',
      '<div id="made"></div>',
      '</div>'
    ].join('');
  }

  function bindMaker() {
    var input = document.getElementById('tag-name');
    var btn = document.getElementById('make');
    var out = document.getElementById('made');
    if (!input || !btn || !out) return;

    function make() {
      var name = (input.value || '').trim();
      if (!name) { input.focus(); return; }

      // 名字跟预设标签撞上了，就沿用预设的 id，别造出两张同名的卡
      var preset = NFC.tags.filter(function (t) { return t.name === name; })[0];
      var id = preset ? preset.id : NFC.slugId(name);
      var url = location.origin + '/tap/?t=' + encodeURIComponent(id) +
        '&n=' + encodeURIComponent(name);
      var bytes = (new TextEncoder().encode(url)).length;

      var hint = bytes <= 144
        ? '约 ' + bytes + ' 字节，NTAG213（144 字节）放得下'
        : (bytes <= 504
          ? '约 ' + bytes + ' 字节，要用 NTAG215（504 字节）'
          : '约 ' + bytes + ' 字节，太长了，换个短一点的名字');

      out.innerHTML = [
        '<p class="nfc-muted" style="font-size:12px;margin:12px 0 6px">标签 id：<code>' +
          NFC.esc(id) + '</code> · ' + NFC.esc(hint) + '</p>',
        '<div class="nfc-url-row">',
        '<span class="nfc-url">' + NFC.esc(url) + '</span>',
        '<button class="nfc-mini" data-copy="' + NFC.esc(url) + '">复制</button>',
        '<a class="nfc-mini" href="' + NFC.esc(url) + '">试一下</a>',
        '</div>'
      ].join('');
    }

    btn.addEventListener('click', make);
    input.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') make();
    });
  }

  function writeSection() {
    if (!NFC.tags.length) return '';
    var blocks = NFC.tags.map(function (t) {
      var url = location.origin + '/tap/?t=' + encodeURIComponent(t.id) +
        '&n=' + encodeURIComponent(t.name || t.id);
      return [
        '<div class="nfc-url-row" style="margin:6px 0">',
        '<span class="nfc-url">' + NFC.esc(url) + '</span>',
        '<button class="nfc-mini" data-copy="' + NFC.esc(url) + '">复制</button>',
        '</div>'
      ].join('');
    }).join('');

    return [
      '<details class="nfc-write">',
      '<summary>已经配置好的标签地址</summary>',
      blocks,
      '</details>'
    ].join('');
  }

  function errorPanel(message, detail) {
    app.innerHTML = [
      '<div class="nfc-note"><b>读不到记录。</b> ' + NFC.esc(message) + '</div>',
      detail ? '<p class="nfc-muted">' + NFC.esc(detail) + '</p>' : '',
      '<p style="text-align:center;margin-top:20px">',
      '<button class="nfc-mini" id="refresh">再试一次</button></p>'
    ].join('');
    var refresh = document.getElementById('refresh');
    if (refresh) refresh.addEventListener('click', function () { load(true); });
  }

  /* ---------------------------------------------------------- 读取 */

  async function load(manual) {
    if (loading) return;
    loading = true;

    var cache = readCache();
    if (!manual && cache && cache.records) {
      render(cache.records, { warning: '下面可能是缓存，正在刷新…' });
    }

    try {
      var res = await fetch(
        NFC.issuesUrl('state=all&per_page=100&sort=created&direction=desc&labels=' +
          encodeURIComponent(cfg.label)),
        { headers: { 'Accept': 'application/vnd.github+json' } }
      );

      if (res.status === 403) {
        throw new Error('GitHub 限流了（未登录每小时 60 次），过一会儿再来。');
      }
      if (!res.ok) throw new Error('GitHub 返回 ' + res.status);

      var records = NFC.parseAll(await res.json());

      if (!records.length) {
        // 标签可能还没建，退回去扫最近 100 条 issue 的标题
        var all = await fetch(NFC.issuesUrl(), {
          headers: { 'Accept': 'application/vnd.github+json' }
        });
        if (all.ok) records = NFC.parseAll(await all.json());
      }

      writeCache(records);
      render(records, {});
    } catch (err) {
      var fallback = readCache();
      if (fallback && fallback.records && fallback.records.length) {
        render(fallback.records, {
          warning: '读取失败：' + NFC.esc(err.message || '未知错误') +
            '。下面是 ' + NFC.gapText(Date.now() - fallback.at) + '的数据。'
        });
      } else {
        errorPanel(err.message || '未知错误',
          '确认 ' + cfg.repo + ' 是公开仓库，并且 Issues 已经打开。');
      }
    } finally {
      loading = false;
    }
  }

  if (!cfg.repo) {
    errorPanel('还没配置仓库', 'source/_data/nfc.yml 里的 repo 要填上。');
    return;
  }

  load(false);
  setInterval(function () { load(false); }, 5 * 60 * 1000);
  document.addEventListener('visibilitychange', function () {
    if (!document.hidden) load(false);
  });

  /* ---------------------------------------------------------- 复制 */

  document.addEventListener('click', function (e) {
    var btn = e.target.closest ? e.target.closest('[data-copy]') : null;
    if (!btn) return;
    var text = btn.getAttribute('data-copy');
    var done = function () {
      var old = btn.textContent;
      btn.textContent = '已复制';
      setTimeout(function () { btn.textContent = old; }, 1200);
    };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(done).catch(done);
    } else {
      done();
    }
  });
})();
