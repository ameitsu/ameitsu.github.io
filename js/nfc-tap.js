/* Cyberpark · 万能打卡器 —— 碰卡落点
 *
 * 地址：/tap/?t=<标签id>&n=<标签名>
 * 只有 n 也行，那就把 n 当 id 用。
 * 每碰一次，往仓库建一个 issue，记下时间和标签名。
 */

(function () {
  'use strict';

  var NFC = window.NFC;
  var cfg = NFC.cfg;
  var app = document.getElementById('app');
  var TOKEN_KEY = 'nfc:token';
  var LAST_KEY = 'nfc:last';

  var q = new URLSearchParams(location.search);
  var name = (q.get('n') || '').trim();
  var id = (q.get('t') || name).trim();

  var declared = NFC.byId[id] || null;
  if (declared && declared.name) name = declared.name;
  if (!name) name = id;

  function readJson(key) {
    try { return JSON.parse(localStorage.getItem(key) || 'null'); } catch (e) { return null; }
  }

  function withJson(headers) {
    headers['Content-Type'] = 'application/json';
    return headers;
  }

  /* ---------------------------------------------------------- 渲染 */

  function receipt(opts) {
    app.innerHTML = [
      '<section class="nfc-receipt ' + opts.tone + '">',
      '<div class="nfc-mark">' + opts.mark + '</div>',
      '<p class="nfc-flag">' + NFC.esc(opts.flag) + '</p>',
      '<h1 class="nfc-rname">' + NFC.esc(opts.name || name) + '</h1>',
      opts.time ? '<p class="nfc-rtime">' + NFC.esc(opts.time) + '</p>' : '',
      opts.note ? '<p class="nfc-rnote">' + NFC.esc(opts.note) + '</p>' : '',
      opts.meta ? '<p class="nfc-rmeta">' + opts.meta + '</p>' : '',
      '<div class="nfc-actions">' + (opts.actions || '') + '</div>',
      '</section>'
    ].join('');
  }

  function busy(text) {
    receipt({ tone: 'dup', mark: '…', flag: '打卡中', note: text });
  }

  function errorPanel(title, detail, actions) {
    receipt({
      tone: 'bad',
      mark: '!',
      flag: '没记上',
      note: title,
      meta: detail ? NFC.esc(detail) : '',
      actions: actions || '<a class="nfc-btn ghost" href="/punch/">去看板</a>'
    });
  }

  /* ---------------------------------------------------------- 前置检查 */

  if (!cfg.repo) {
    errorPanel('还没配置仓库', 'source/_data/nfc.yml 里的 repo 要填上。');
    return;
  }
  if (!id) {
    errorPanel('地址里没有标签', '应当形如 /tap/?t=xxxx&n=喝咖啡');
    return;
  }

  var last = readJson(LAST_KEY);
  if (last && last.id === id && Date.now() - last.at < 60000) {
    receipt({
      tone: 'dup',
      mark: '↺',
      flag: '刚打过',
      time: NFC.clock(last.iso),
      note: '和 ' + NFC.gapText(Date.now() - last.at) + '那次重复，这次没有新建记录。',
      actions: '<a class="nfc-btn" href="/punch/">去看板</a>'
    });
    return;
  }

  busy('正在往 GitHub 写…');

  var token = localStorage.getItem(TOKEN_KEY);
  if (!token) {
    setup();
  } else {
    record(token);
  }

  /* ---------------------------------------------------------- 写入 */

  async function describe(res) {
    if (res.status === 401) return '令牌无效或者过期了，重新生成一个。';
    if (res.status === 403) return '令牌权限不够，需要这个仓库的 Issues 读写权限。';
    if (res.status === 404) return '仓库找不到，检查 nfc.yml 里的 repo。';
    var message = '';
    try {
      var body = await res.json();
      message = body && body.message ? body.message : '';
    } catch (e) { /* ignore */ }
    return 'GitHub 返回 ' + res.status + (message ? '：' + message : '');
  }

  async function postIssue(token, title, bodyText) {
    var payload = JSON.stringify({ title: title, body: bodyText, labels: [cfg.label] });
    var res = await fetch(NFC.issuesUrl(), {
      method: 'POST',
      headers: withJson(NFC.authHeaders(token)),
      body: payload
    });

    if (res.status === 422) {
      // 多半是标签不存在，建一个再重试
      await fetch(NFC.labelUrl(), {
        method: 'POST',
        headers: withJson(NFC.authHeaders(token)),
        body: JSON.stringify({ name: cfg.label, color: '0e8a16', description: 'NFC 打卡记录' })
      });
      res = await fetch(NFC.issuesUrl(), {
        method: 'POST',
        headers: withJson(NFC.authHeaders(token)),
        body: payload
      });
    }

    if (!res.ok) {
      var err = new Error(await describe(res));
      err.status = res.status;
      throw err;
    }
    return res.json();
  }

  async function record(token) {
    var now = new Date();
    var ts = NFC.localIso(now);
    var title = '[nfc] ' + name + ' ' + ts;
    var body = JSON.stringify({
      t: id, n: name, ts: ts, src: 'nfc'
    }, null, 2);

    try {
      var issue = await postIssue(token, title, body);
      localStorage.setItem(LAST_KEY, JSON.stringify({ id: id, at: Date.now(), iso: ts }));
      localStorage.setItem(TOKEN_KEY, token);
      showRecorded(issue, ts, token);
    } catch (err) {
      if (err && err.status === 401) {
        localStorage.removeItem(TOKEN_KEY);
        setup('这个令牌被 GitHub 拒了，换一个新的。');
        return;
      }
      errorPanel(
        err && err.message ? err.message : '写入失败',
        '数据没有写进去。检查网络，或者去 GitHub 手动建一条。',
        '<a class="nfc-btn ghost" href="/punch/">去看板</a>' +
        '<button class="nfc-btn ghost" id="retry">重试</button>'
      );
      var retry = document.getElementById('retry');
      if (retry) retry.addEventListener('click', function () { busy('重试中…'); record(token); });
    }
  }

  function showRecorded(issue, ts, token) {
    receipt({
      tone: 'ok',
      mark: '✓',
      flag: '打卡成功',
      name: name,
      time: ts.slice(11, 19),
      note: '记下了。',
      meta: '已写入 <a href="' + issue.html_url + '" target="_blank" rel="noopener">issue #' +
        issue.number + '</a>',
      actions: [
        '<a class="nfc-btn" href="/punch/">去看板</a>',
        '<button class="nfc-btn ghost" id="undo">撤销这条</button>'
      ].join('')
    });

    if (navigator.vibrate) { try { navigator.vibrate(45); } catch (e) { /* ignore */ } }

    var undo = document.getElementById('undo');
    if (undo) {
      undo.addEventListener('click', async function () {
        undo.disabled = true;
        undo.textContent = '撤销中…';
        try {
          var res = await fetch(NFC.issueByNumberUrl(issue.number), {
            method: 'PATCH',
            headers: withJson(NFC.authHeaders(token)),
            body: JSON.stringify({ state: 'closed' })
          });
          if (!res.ok) throw new Error(await describe(res));
          receipt({
            tone: 'dup',
            mark: '↺',
            flag: '已撤销',
            time: ts.slice(11, 19),
            note: '那条 issue 已经关掉，看板上不会算它。',
            actions: '<a class="nfc-btn" href="/punch/">去看板</a>'
          });
        } catch (err) {
          undo.disabled = false;
          undo.textContent = '撤销这条';
          alert('撤销失败：' + (err && err.message ? err.message : '未知错误'));
        }
      });
    }
  }

  /* ---------------------------------------------------------- 首次设置 */

  function prefillUrl() {
    var ts = NFC.localIso(new Date());
    var title = '[nfc] ' + name + ' ' + ts;
    var body = JSON.stringify({ t: id, n: name, ts: ts, src: 'manual' }, null, 2);
    return 'https://github.com/' + cfg.repo + '/issues/new' +
      '?title=' + encodeURIComponent(title) +
      '&body=' + encodeURIComponent(body) +
      '&labels=' + encodeURIComponent(cfg.label);
  }

  function setup(note) {
    app.innerHTML = [
      '<div class="nfc-setup">',
      note ? '<div class="nfc-note">' + NFC.esc(note) + '</div>' : '',
      '<h2>还差一步：给手机上放个令牌</h2>',
      '<p>这台设备还没存过 GitHub 令牌，所以没法自动记录。' +
        '令牌只存在这台手机的浏览器里，不会发到别处。</p>',
      '<ol>',
      '<li>电脑上打开 <code>github.com/settings/personal-access-tokens</code>，新建一个 Fine-grained token；</li>',
      '<li>仓库只勾 <code>' + NFC.esc(cfg.repo) + '</code>，权限只给 <code>Issues: Read and write</code>；</li>',
      '<li>把生成的那串粘到下面，存一次就行。</li>',
      '</ol>',
      '<div class="nfc-token-row">',
      '<input id="tok" type="password" autocomplete="off" spellcheck="false" placeholder="github_pat_…">',
      '<button class="nfc-btn" id="save">保存并打卡</button>',
      '</div>',
      '<p style="margin-top:14px">暂时不想弄令牌也可以：' +
        '<a class="nfc-mini" href="' + prefillUrl() + '" target="_blank" rel="noopener">打开预填的 issue</a>' +
        '，在 GitHub 上按一下「Submit new issue」也行。</p>',
      '</div>'
    ].join('');

    var input = document.getElementById('tok');
    var save = document.getElementById('save');

    function submit() {
      var value = (input.value || '').trim();
      if (!value) { input.focus(); return; }
      save.disabled = true;
      save.textContent = '打卡中…';
      record(value);
    }

    save.addEventListener('click', submit);
    input.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') submit();
    });
  }
})();
