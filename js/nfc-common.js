/* Cyberpark · 万能打卡器 —— 公共部分（配置、时间、状态） */

(function () {
  'use strict';

  var cfg = window.NFC_CONFIG || {};
  var tags = (cfg.tags || []).slice();
  var byId = {};
  tags.forEach(function (t) { byId[t.id] = t; });

  var API = 'https://api.github.com';

  function pad(n) { return n < 10 ? '0' + n : '' + n; }

  /* 带时区偏移的本地 ISO：2026-12-07T07:41:03+08:00 */
  function localIso(d) {
    var off = -d.getTimezoneOffset();
    var sign = off >= 0 ? '+' : '-';
    var abs = Math.abs(off);
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) +
      'T' + pad(d.getHours()) + ':' + pad(d.getMinutes()) + ':' + pad(d.getSeconds()) +
      sign + pad(Math.floor(abs / 60)) + ':' + pad(abs % 60);
  }

  function parseIso(s) {
    var d = new Date(s);
    return isNaN(d.getTime()) ? null : d;
  }

  function clock(s) {
    var d = parseIso(s);
    return d ? pad(d.getHours()) + ':' + pad(d.getMinutes()) : '--:--';
  }

  function dayText(s) {
    var d = parseIso(s);
    return d ? (d.getMonth() + 1) + '-' + pad(d.getDate()) + ' ' + clock(s) : '--';
  }

  function gapText(ms) {
    var sec = Math.max(0, Math.floor(ms / 1000));
    if (sec < 60) return '刚刚';
    if (sec < 3600) return Math.floor(sec / 60) + ' 分钟前';
    if (sec < 86400) return Math.floor(sec / 3600) + ' 小时前';
    return Math.floor(sec / 86400) + ' 天前';
  }

  function isoDow(d) { return d.getDay() === 0 ? 7 : d.getDay(); }

  function dayStart(d) { return new Date(d.getFullYear(), d.getMonth(), d.getDate()); }

  function atHm(now, hm) {
    var parts = String(hm || '00:00').split(':');
    var x = new Date(now);
    x.setHours(parseInt(parts[0], 10) || 0, parseInt(parts[1], 10) || 0, 0, 0);
    return x;
  }

  function esc(s) {
    return String(s === undefined || s === null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  /* 名字 → 稳定的短 id，同一张卡每次都一样 */
  function slugId(name) {
    var h = 2166136261;
    for (var i = 0; i < name.length; i++) {
      h ^= name.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return 't' + (h >>> 0).toString(36).slice(0, 5);
  }

  /**
   * 一个标签的当前状态。
   * records: [{id, name, ts, voided}]
   */
  function statusOf(tag, records, now) {
    var mine = records.filter(function (r) {
      return r.id === tag.id && !r.voided;
    }).sort(function (a, b) {
      return parseIso(b.ts) - parseIso(a.ts);
    });

    var last = mine[0] || null;
    var midnight = dayStart(now);
    var info = {
      id: tag.id,
      name: tag.name || tag.id,
      icon: tag.icon || '',
      expect: tag.expect || null,
      level: 'idle',
      headline: '',
      detail: '',
      window: '',
      last: last,
      today: mine.filter(function (r) { return parseIso(r.ts) >= midnight; }).length,
      total: mine.length
    };

    var expect = tag.expect;

    if (!expect) {
      if (!last) {
        info.headline = '还没打过';
        info.detail = '碰一下就记一条';
        return info;
      }
      var lastDate = parseIso(last.ts);
      if (lastDate >= midnight) {
        info.level = 'ok';
        info.headline = '今天已打卡';
        info.detail = clock(last.ts) + ' · ' + gapText(now - lastDate);
      } else {
        info.headline = '今天还没打卡';
        info.detail = '上次 ' + dayText(last.ts) + ' · ' + gapText(now - lastDate);
      }
      return info;
    }

    var days = expect.days && expect.days.length ? expect.days : [1, 2, 3, 4, 5, 6, 7];
    var start = atHm(now, expect.from || '00:00');
    var end = atHm(now, expect.to || '23:59');
    info.window = (expect.from || '00:00') + '–' + (expect.to || '23:59');

    if (days.indexOf(isoDow(now)) === -1) {
      info.headline = '今天不用打卡';
      info.detail = last ? '上次 ' + dayText(last.ts) : '还没打过';
      return info;
    }

    var confirmed = null;
    for (var i = 0; i < mine.length; i++) {
      if (parseIso(mine[i].ts) >= start) { confirmed = mine[i]; break; }
    }

    if (now < start) {
      info.headline = '还没到时间';
      info.detail = (expect.from || '00:00') + ' 开始 · ' +
        (last ? '上次 ' + dayText(last.ts) : '还没打过');
    } else if (now <= end) {
      if (confirmed) {
        info.level = 'ok';
        info.headline = '今天已打卡';
        info.detail = clock(confirmed.ts) + ' · ' + gapText(now - parseIso(confirmed.ts));
      } else {
        info.level = 'warn';
        info.headline = '还没打卡';
        info.detail = '窗口 ' + info.window + ' · 今天 ' + info.today + ' 次';
      }
    } else if (confirmed) {
      info.level = 'ok';
      info.headline = '今天已打卡';
      info.detail = clock(confirmed.ts) + ' · 今天 ' + info.today + ' 次';
    } else {
      info.level = 'bad';
      info.headline = '今天漏了';
      info.detail = info.window + ' 内没有记录';
    }
    return info;
  }

  /* ---------------------------------------------------------- 解析 */

  function parseIssue(issue) {
    if (issue.pull_request) return null;

    var body = null;
    try { body = JSON.parse(issue.body || ''); } catch (e) { body = null; }

    var match = /^\[nfc\]\s+(.+?)\s+(\S+)$/.exec(issue.title || '');
    var ts = (body && body.ts) || (match && match[2]);
    if (!ts || !parseIso(ts)) return null;

    var name = (body && (body.n || body.name)) || (match && match[1]) || '';
    var id = (body && (body.t || body.id)) || name;
    if (!id) return null;

    return {
      id: id,
      name: name || id,
      ts: ts,
      voided: issue.state === 'closed',
      number: issue.number,
      url: issue.html_url
    };
  }

  function parseAll(issues) {
    var records = [];
    (issues || []).forEach(function (issue) {
      var rec = parseIssue(issue);
      if (rec) records.push(rec);
    });
    records.sort(function (a, b) {
      return (parseIso(b.ts) || 0) - (parseIso(a.ts) || 0);
    });
    return records;
  }

  /* 预设标签在前，其余按最近打卡时间排 */
  function buildTags(records) {
    var list = tags.map(function (t) {
      return { id: t.id, name: t.name || t.id, icon: t.icon || '', expect: t.expect || null };
    });
    var known = {};
    list.forEach(function (t) { known[t.id] = t; });

    var latest = {};
    records.forEach(function (r) {
      if (!latest[r.id]) latest[r.id] = r;
    });

    Object.keys(latest).forEach(function (id) {
      if (known[id]) return;
      list.push({
        id: id,
        name: latest[id].name || id,
        icon: '',
        expect: null,
        _seen: latest[id].ts
      });
    });

    var head = list.slice(0, tags.length);
    var tail = list.slice(tags.length).sort(function (a, b) {
      return (parseIso(b._seen) || 0) - (parseIso(a._seen) || 0);
    });
    return head.concat(tail);
  }

  function issuesUrl(params) {
    var q = params || 'state=all&per_page=100&sort=created&direction=desc';
    return API + '/repos/' + cfg.repo + '/issues?' + q;
  }

  function labelUrl() {
    return API + '/repos/' + cfg.repo + '/labels';
  }

  function issueByNumberUrl(n) {
    return API + '/repos/' + cfg.repo + '/issues/' + n;
  }

  function authHeaders(token) {
    var h = {
      'Accept': 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28'
    };
    if (token) h['Authorization'] = 'Bearer ' + token;
    return h;
  }

  window.NFC = {
    cfg: cfg,
    tags: tags,
    byId: byId,
    API: API,
    pad: pad,
    localIso: localIso,
    parseIso: parseIso,
    clock: clock,
    dayText: dayText,
    gapText: gapText,
    isoDow: isoDow,
    dayStart: dayStart,
    esc: esc,
    slugId: slugId,
    statusOf: statusOf,
    parseIssue: parseIssue,
    parseAll: parseAll,
    buildTags: buildTags,
    issuesUrl: issuesUrl,
    labelUrl: labelUrl,
    issueByNumberUrl: issueByNumberUrl,
    authHeaders: authHeaders
  };
})();
