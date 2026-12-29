/**
 * Turns a ReportModel into one self-contained, interactive HTML file:
 * embedded JSON data + inline CSS + a small inline script (reportRuntime).
 * No network access, no external files; opens offline in any browser.
 *
 * reportRuntime is serialised with Function.prototype.toString(), so it must
 * not reference anything outside its own body (only browser globals).
 */
import type { ReportModel } from './model'

export function renderReport(model: ReportModel, logoDataUrl: string | null): string {
  // "<" is escaped so no text in the data can close the script element.
  const json = JSON.stringify(model).replace(/</g, '\\u003c')
  const logo = logoDataUrl && /^data:image\/(webp|png|jpeg|svg\+xml);base64,[A-Za-z0-9+/=]+$/.test(logoDataUrl) ? logoDataUrl : ''
  const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(model.title)}</title>
<style>${CSS}</style></head>
<body data-logo="${esc(logo)}">
<noscript><p style="padding:24px">This report needs JavaScript to display. Open it in a web browser.</p></noscript>
<div id="app"></div>
<script type="application/json" id="model">${json}</script>
<script>(${reportRuntime.toString()})()</script>
</body></html>`
}

/* eslint-disable */
function reportRuntime() {
  var M = JSON.parse(document.getElementById('model')!.textContent || '{}')
  var LOGO = document.body.getAttribute('data-logo') || ''
  var state: any = { team: M.initialTeam, sort: {}, q: {}, tm: 0 }
  var app = document.getElementById('app')!

  function esc(s: any) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;')
  }
  function T() {
    return M.teams[state.team]
  }
  function arrow(d: any) {
    return d.dir === 'up' ? '▲' : d.dir === 'down' ? '▼' : '–'
  }
  function deltaHtml(d: any) {
    if (d.text === 'no prior data') return '<div class="dl"><span class="muted">No prior data</span></div>'
    return '<div class="dl"><b class="t-' + d.tone + '">' + arrow(d) + ' ' + esc(d.text) + '</b> <span>' + esc(d.label) + '</span></div>'
  }
  function tile(t: any) {
    var attrs = t.jump ? ' role="link" tabindex="0" data-jump="' + esc(t.jump) + '"' : ''
    return (
      '<div class="tile' +
      (t.jump ? ' go' : '') +
      '"' +
      attrs +
      '>' +
      '<div class="tl">' +
      esc(t.label) +
      (t.explain ? ' <span class="i" title="' + esc(t.explain) + '">i</span>' : '') +
      '</div>' +
      '<div class="tv">' +
      esc(t.value) +
      '</div>' +
      t.deltas.map(deltaHtml).join('') +
      (t.note ? '<div class="tn">' + esc(t.note) + '</div>' : '') +
      '</div>'
    )
  }
  function findingsHtml(list: string[]) {
    if (!list || !list.length) return ''
    return (
      '<ul class="find">' +
      list
        .map(function (f) {
          return '<li>' + esc(f) + '</li>'
        })
        .join('') +
      '</ul>'
    )
  }
  function cell(c: any) {
    var cls = c.c || ''
    var inner = c.href && /^https?:\/\//i.test(c.href) ? '<a href="' + esc(c.href) + '" target="_blank" rel="noopener noreferrer">' + esc(c.t) + '</a>' : esc(c.t)
    if (cls.indexOf('pill-') === 0) inner = '<span class="pill ' + cls + '">' + inner + '</span>'
    return inner
  }
  function rowsFor(tb: any) {
    var q = (state.q[tb.id] || '').toLowerCase().trim()
    var rows = tb.rows.slice()
    if (q)
      rows = rows.filter(function (r: any) {
        return (
          r.cells
            .map(function (c: any) {
              return c.t
            })
            .join(' ')
            .toLowerCase()
            .indexOf(q) >= 0
        )
      })
    var s = state.sort[tb.id]
    if (s) {
      rows.sort(function (a: any, b: any) {
        var x = a.cells[s.col].v,
          y = b.cells[s.col].v
        if (x == null && y == null) return 0
        if (x == null) return 1
        if (y == null) return -1
        return (x > y ? 1 : x < y ? -1 : 0) * s.dir
      })
    }
    return rows
  }
  function tbodyHtml(tb: any) {
    var rows = rowsFor(tb)
    if (!rows.length) return '<tr><td colspan="' + tb.cols.length + '" class="muted empty">' + esc(tb.empty || 'No data in this period.') + '</td></tr>'
    return rows
      .map(function (r: any) {
        return (
          '<tr' +
          (r.agent ? ' class="go" tabindex="0" data-agent="' + esc(r.agent) + '"' : '') +
          '>' +
          r.cells
            .map(function (c: any, i: number) {
              var right = tb.cols[i] && tb.cols[i].right
              return '<td class="' + (right ? 'r ' : '') + esc((c.c || '').indexOf('pill-') === 0 ? '' : c.c || '') + '">' + cell(c) + '</td>'
            })
            .join('') +
          '</tr>'
        )
      })
      .join('')
  }
  function tableHtml(tb: any) {
    var s = state.sort[tb.id]
    var head = tb.cols
      .map(function (c: any, i: number) {
        var mark = s && s.col === i ? (s.dir > 0 ? ' ▲' : ' ▼') : ''
        return '<th class="' + (c.right ? 'r' : '') + '"><button data-sort="' + esc(tb.id) + '" data-col="' + i + '">' + esc(c.label) + '<span class="ar">' + mark + '</span></button></th>'
      })
      .join('')
    var count = tb.rows.length ? '<span class="cnt" id="cnt-' + esc(tb.id) + '">' + rowsFor(tb).length + ' / ' + tb.rows.length + '</span>' : ''
    return (
      '<div class="tbl">' +
      (tb.title || tb.search
        ? '<div class="th"><h3>' +
          esc(tb.title || '') +
          '</h3>' +
          (tb.search ? '<input type="search" class="q" data-q="' + esc(tb.id) + '" placeholder="' + esc(tb.search) + '" value="' + esc(state.q[tb.id] || '') + '">' : '') +
          count +
          '</div>'
        : '') +
      '<div class="tw"><table><thead><tr>' +
      head +
      '</tr></thead><tbody id="tb-' +
      esc(tb.id) +
      '">' +
      tbodyHtml(tb) +
      '</tbody></table></div></div>'
    )
  }
  function chartHtml(ch: any, id: string) {
    var W = 760,
      H = 240,
      L = 52,
      R = 14,
      TP = 16,
      B = 30
    var all: number[] = []
    ch.series.forEach(function (s: any) {
      s.values.forEach(function (v: any) {
        if (v != null) all.push(v)
      })
    })
    if (!all.length) return '<p class="muted">No data in this period.</p>'
    var raw = Math.max.apply(null, all) || 1
    var mag = Math.pow(10, Math.floor(Math.log10(raw / 4)))
    var st =
      [1, 2, 2.5, 5, 10]
        .map(function (m) {
          return m * mag
        })
        .filter(function (s) {
          return s * 4 >= raw
        })[0] || 10 * mag
    var max = st * 4
    var n = ch.labels.length
    var step = (W - L - R) / Math.max(1, n - 1)
    var x = function (i: number) {
      return L + i * step
    }
    var y = function (v: number) {
      return TP + (H - TP - B) * (1 - v / max)
    }
    var fmt = function (v: number) {
      return v >= 1000 ? (v / 1000).toFixed(v % 1000 === 0 ? 0 : 1) + 'K' : String(Math.round(v))
    }
    var g = ''
    for (var k = 0; k <= 4; k++)
      g +=
        '<line x1="' +
        L +
        '" x2="' +
        (W - R) +
        '" y1="' +
        y(st * k) +
        '" y2="' +
        y(st * k) +
        '" class="gl"/><text x="' +
        (L - 8) +
        '" y="' +
        (y(st * k) + 4) +
        '" text-anchor="end" class="ax">' +
        fmt(st * k) +
        '</text>'
    var every = Math.ceil(n / 12)
    for (var i = 0; i < n; i++) if (i % every === 0 || i === n - 1) g += '<text x="' + x(i) + '" y="' + (H - 8) + '" text-anchor="middle" class="ax">' + esc(ch.labels[i]) + '</text>'
    ch.series.forEach(function (s: any) {
      var d = '',
        pen = false
      s.values.forEach(function (v: any, i: number) {
        if (v == null) {
          pen = false
          return
        }
        d += (pen ? 'L' : 'M') + x(i).toFixed(1) + ',' + y(v).toFixed(1)
        pen = true
      })
      g += '<path d="' + d + '" fill="none" stroke="' + esc(s.color) + '" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round"/>'
    })
    g += '<line class="cur" id="cur-' + id + '" x1="0" x2="0" y1="' + TP + '" y2="' + (H - B) + '" style="display:none"/>'
    for (var j = 0; j < n; j++)
      g += '<rect class="hit" data-chart="' + id + '" data-i="' + j + '" x="' + (x(j) - step / 2) + '" y="' + TP + '" width="' + Math.max(step, 6) + '" height="' + (H - TP - B) + '"/>'
    var legend = ch.series
      .map(function (s: any) {
        return '<span><i style="background:' + esc(s.color) + '"></i>' + esc(s.name) + '</span>'
      })
      .join('')
    return (
      '<div class="legend">' +
      legend +
      '<span class="muted">Hover for daily values</span></div><div class="chart" id="ch-' +
      id +
      '"><svg viewBox="0 0 ' +
      W +
      ' ' +
      H +
      '" width="100%">' +
      g +
      '</svg><div class="tip" id="tip-' +
      id +
      '"></div></div>'
    )
  }
  function dur(v: number) {
    var t = Math.round(v)
    return t < 60 ? t + 's' : Math.floor(t / 60) + 'm ' + (t % 60 < 10 ? '0' : '') + (t % 60) + 's'
  }
  // SLA daily trend: one metric at a time (they differ in scale), team average per day, dashed target line.
  function trendHtml(tr: any) {
    var mt = tr.metrics[state.tm] || tr.metrics[0]
    var W = 760,
      H = 240,
      L = 56,
      R = 14,
      TP = 16,
      B = 30
    var vals = mt.values.filter(function (v: any) {
      return v != null
    })
    if (!vals.length) return '<p class="muted">No data in this period.</p>'
    var unit = mt.target >= 300 ? 60 : mt.target >= 120 ? 30 : 15
    var max = Math.ceil((Math.max(mt.target * 1.25, Math.max.apply(null, vals)) * 1.05) / (unit * 4)) * unit * 4
    var n = tr.labels.length
    var step = (W - L - R) / Math.max(1, n - 1)
    var x = function (i: number) {
      return L + i * step
    }
    var y = function (v: number) {
      return TP + (H - TP - B) * (1 - v / max)
    }
    var g = ''
    for (var k = 0; k <= 4; k++)
      g +=
        '<line x1="' +
        L +
        '" x2="' +
        (W - R) +
        '" y1="' +
        y((max * k) / 4) +
        '" y2="' +
        y((max * k) / 4) +
        '" class="gl"/><text x="' +
        (L - 8) +
        '" y="' +
        (y((max * k) / 4) + 4) +
        '" text-anchor="end" class="ax">' +
        dur((max * k) / 4) +
        '</text>'
    var every = Math.ceil(n / 12)
    for (var i = 0; i < n; i++) if (i % every === 0 || i === n - 1) g += '<text x="' + x(i) + '" y="' + (H - 8) + '" text-anchor="middle" class="ax">' + esc(tr.labels[i]) + '</text>'
    g +=
      '<line x1="' +
      L +
      '" x2="' +
      (W - R) +
      '" y1="' +
      y(mt.target) +
      '" y2="' +
      y(mt.target) +
      '" stroke="#15803d" stroke-width="1.4" stroke-dasharray="5 4"/><text x="' +
      (L + 6) +
      '" y="' +
      (y(mt.target) - 5) +
      '" text-anchor="start" font-size="10.5" fill="#15803d" font-weight="600">Target ' +
      dur(mt.target) +
      '</text>'
    var d = '',
      pen = false,
      dots = '',
      over = 0,
      measured = 0
    mt.values.forEach(function (v: any, i: number) {
      if (v == null) {
        pen = false
        return
      }
      d += (pen ? 'L' : 'M') + x(i).toFixed(1) + ',' + y(v).toFixed(1)
      pen = true
      measured++
      var bad = v > mt.target
      if (bad) over++
      dots += '<circle cx="' + x(i).toFixed(1) + '" cy="' + y(v).toFixed(1) + '" r="' + (bad ? 4.5 : 3) + '" fill="' + (bad ? '#c2410c' : esc(mt.color)) + '" stroke="#fff" stroke-width="1.5"/>'
    })
    g += '<path d="' + d + '" fill="none" stroke="' + esc(mt.color) + '" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round"/>' + dots
    g += '<line class="cur" id="cur-trend" x1="0" x2="0" y1="' + TP + '" y2="' + (H - B) + '" style="display:none"/>'
    for (var j = 0; j < n; j++)
      g += '<rect class="hit" data-chart="trend" data-i="' + j + '" x="' + (x(j) - step / 2) + '" y="' + TP + '" width="' + Math.max(step, 6) + '" height="' + (H - TP - B) + '"/>'
    var btns = tr.metrics
      .map(function (m: any, i: number) {
        return '<button data-tm="' + i + '" class="' + (m === mt ? 'on' : '') + '">' + esc(m.name) + '</button>'
      })
      .join('')
    return (
      '<div class="tm">' +
      btns +
      '<span class="muted">Team average per day, weighted by chats · dashed line = target</span></div>' +
      '<div class="legend"><span><i style="background:' +
      esc(mt.color) +
      '"></i>' +
      esc(mt.name) +
      '</span><span><i style="background:#c2410c"></i>Above target: ' +
      over +
      ' of ' +
      measured +
      ' days</span><span class="muted">Hover for daily values</span></div>' +
      '<div class="chart" id="ch-trend"><svg viewBox="0 0 ' +
      W +
      ' ' +
      H +
      '" width="100%">' +
      g +
      '</svg><div class="tip" id="tip-trend"></div></div>'
    )
  }
  function trendFor() {
    var s = T().sections.filter(function (x: any) {
      return x.id === 'sla'
    })[0]
    return s && s.trend
  }
  function sectionHtml(s: any) {
    return (
      '<section id="s-' +
      esc(s.id) +
      '" data-sec="' +
      esc(s.id) +
      '"><h2>' +
      esc(s.title) +
      '</h2><p class="intro">' +
      esc(s.intro) +
      (s.id === 'sla' || s.id === 'qa' ? '<span class="scr"> Click an agent to see ' + (s.id === 'sla' ? 'weekly detail and QA findings' : 'all of their findings') + '.</span>' : '') +
      '</p>' +
      findingsHtml(s.findings) +
      (s.tiles.length ? '<div class="tiles">' + s.tiles.map(tile).join('') + '</div>' : '') +
      (s.chart ? '<h3>' + (M.kind === 'daily' ? 'Last 14 days' : 'Daily conversations') + '</h3>' + chartHtml(s.chart, s.id) : '') +
      (s.trend ? '<h3>Daily trend' + (M.kind === 'daily' ? ' · last 14 days' : '') + '</h3><div id="trend-box">' + trendHtml(s.trend) + '</div>' : '') +
      '<div class="tables' +
      (s.id === 'qa' ? ' qa' : '') +
      '">' +
      s.tables.map(tableHtml).join('') +
      '</div></section>'
    )
  }
  function navHtml() {
    var t = T()
    var items = [['summary', 'Summary']]
      .concat(
        t.sections.map(function (s: any) {
          return [s.id, s.title]
        }),
      )
      .concat([['glossary', 'Definitions']])
    var teams =
      M.teamOrder.length > 1
        ? '<div class="nl">Team</div><div class="seg">' +
          M.teamOrder
            .map(function (k: string) {
              return '<button data-team="' + esc(k) + '" class="' + (k === state.team ? 'on' : '') + '">' + (k === 'all' ? 'All' : esc(k)) + '</button>'
            })
            .join('') +
          '</div><p class="hint">Applies to SLA and QA. Chat volume always covers both teams.</p>'
        : ''
    return (
      '<div class="brand">' +
      (LOGO ? '<img src="' + esc(LOGO) + '" alt="HeyVIP">' : '<b>HeyVIP</b>') +
      '</div>' +
      '<div class="nk">' +
      esc(M.kindLabel) +
      '</div><div class="np">' +
      esc(M.period) +
      '</div>' +
      '<div class="nl">Contents</div><nav>' +
      items
        .map(function (it) {
          return '<a href="#s-' + esc(it[0]) + '" data-nav="' + esc(it[0]) + '">' + esc(it[1]) + '</a>'
        })
        .join('') +
      '</nav>' +
      teams +
      '<div class="actions"><button id="b-print">Print / PDF</button><button id="b-reset">Reset</button></div>'
    )
  }
  function render() {
    var t = T()
    app.innerHTML =
      '<div class="shell"><aside class="side">' +
      navHtml() +
      '</aside><main>' +
      '<header class="hero"><div class="kind">' +
      esc(M.kindLabel) +
      '</div><h1>' +
      esc(M.period) +
      '</h1><div class="sub">' +
      esc(M.subtitle) +
      ' · ' +
      (state.team === 'all' ? 'All teams' : esc(state.team)) +
      '</div></header>' +
      '<section id="s-summary" data-sec="summary"><h2>Summary</h2><p class="intro">The headline numbers for this period.<span class="scr"> Click a card to open its section.</span> Arrows compare with the previous period: green is better, red is worse.</p>' +
      '<div class="tiles">' +
      t.summary.map(tile).join('') +
      '</div><h3>Key findings</h3>' +
      findingsHtml(t.findings) +
      '</section>' +
      t.sections.map(sectionHtml).join('') +
      '<section id="s-glossary" data-sec="glossary"><h2>Definitions</h2><p class="intro">How each figure in this report is calculated.</p><dl class="gl">' +
      M.glossary
        .map(function (g: any) {
          return '<dt>' + esc(g.term) + '</dt><dd>' + esc(g.text) + '</dd>'
        })
        .join('') +
      '</dl></section>' +
      '<footer>Source: INR Google Sheets (chat report, skill report, mistake report)' +
      (M.synced ? ', last synced ' + esc(M.synced) : '') +
      '. Generated ' +
      esc(M.generated) +
      ' · HeyVIP Dashboard</footer>' +
      '</main></div><div class="scrim" id="scrim"></div><aside class="drawer" id="drawer" aria-hidden="true"></aside>'
    spy()
  }
  function refreshTable(id: string) {
    var tb: any = null
    T().sections.forEach(function (s: any) {
      s.tables.forEach(function (x: any) {
        if (x.id === id) tb = x
      })
    })
    if (!tb) return
    document.getElementById('tb-' + id)!.innerHTML = tbodyHtml(tb)
    var c = document.getElementById('cnt-' + id)
    if (c) c.textContent = rowsFor(tb).length + ' / ' + tb.rows.length
  }
  function openAgent(key: string) {
    var a = T().agents[key]
    if (!a) return
    var d = document.getElementById('drawer')!
    var mini = function (tb: any) {
      if (!tb.rows.length) return ''
      var head = tb.cols
        .map(function (c: any) {
          return '<th class="' + (c.right ? 'r' : '') + '"><span class="thx">' + esc(c.label) + '</span></th>'
        })
        .join('')
      var body = tb.rows
        .map(function (r: any) {
          return (
            '<tr>' +
            r.cells
              .map(function (c: any, i: number) {
                return '<td class="' + (tb.cols[i].right ? 'r ' : '') + esc((c.c || '').indexOf('pill-') === 0 ? '' : c.c || '') + '">' + cell(c) + '</td>'
              })
              .join('') +
            '</tr>'
          )
        })
        .join('')
      return '<h3>' + esc(tb.title || '') + '</h3><div class="tw"><table><thead><tr>' + head + '</tr></thead><tbody>' + body + '</tbody></table></div>'
    }
    d.innerHTML =
      '<div class="dh"><div><h2>' +
      esc(a.name) +
      '</h2><div class="sub">' +
      (a.id !== '–' ? 'PSD ID ' + esc(a.id) + ' · ' : '') +
      esc(a.team) +
      (a.status.t ? ' · <span class="pill ' + esc(a.status.c) + '">' + esc(a.status.t) + '</span>' : '') +
      '</div></div><button id="d-close" aria-label="Close">✕</button></div>' +
      '<div class="db"><div class="tiles sm">' +
      a.tiles.map(tile).join('') +
      '</div>' +
      mini(a.weeks) +
      (a.mistakes.rows.length ? mini(a.mistakes) : '<h3>QA findings</h3><p class="muted">No findings in this period.</p>') +
      '</div>'
    d.classList.add('open')
    d.setAttribute('aria-hidden', 'false')
    document.getElementById('scrim')!.classList.add('open')
  }
  function closeAgent() {
    var d = document.getElementById('drawer')
    if (!d) return
    d.classList.remove('open')
    d.setAttribute('aria-hidden', 'true')
    document.getElementById('scrim')!.classList.remove('open')
  }
  var io: any = null
  function spy() {
    if (io) io.disconnect()
    if (!('IntersectionObserver' in window)) return
    io = new IntersectionObserver(
      function (entries: any[]) {
        entries.forEach(function (e) {
          if (!e.isIntersecting) return
          var id = e.target.getAttribute('data-sec')
          document.querySelectorAll('[data-nav]').forEach(function (a: any) {
            a.classList.toggle('on', a.getAttribute('data-nav') === id)
          })
        })
      },
      { rootMargin: '-15% 0px -70% 0px' },
    )
    document.querySelectorAll('[data-sec]').forEach(function (s) {
      io.observe(s)
    })
  }
  function chartFor(id: string) {
    var s = T().sections.filter(function (x: any) {
      return x.id === id
    })[0]
    return s && s.chart
  }

  app.addEventListener('click', function (e: any) {
    var el = e.target.closest('[data-sort],[data-team],[data-jump],[data-nav],[data-agent],[data-tm],#b-print,#b-reset')
    if (!el) {
      if (e.target.closest('#d-close') || e.target.id === 'scrim') closeAgent()
      return
    }
    if (el.hasAttribute('data-tm')) {
      state.tm = +el.getAttribute('data-tm')
      var box = document.getElementById('trend-box'),
        tr = trendFor()
      if (box && tr) box.innerHTML = trendHtml(tr)
      return
    }
    if (el.hasAttribute('data-sort')) {
      var id = el.getAttribute('data-sort'),
        col = +el.getAttribute('data-col')
      var cur = state.sort[id]
      state.sort[id] = cur && cur.col === col ? { col: col, dir: -cur.dir } : { col: col, dir: 1 }
      var th = el.closest('table').querySelectorAll('th .ar')
      th.forEach(function (a: any, i: number) {
        a.textContent = i === col ? (state.sort[id].dir > 0 ? ' ▲' : ' ▼') : ''
      })
      refreshTable(id)
    } else if (el.hasAttribute('data-team')) {
      state.team = el.getAttribute('data-team')
      var y = window.scrollY
      render()
      window.scrollTo(0, y)
    } else if (el.hasAttribute('data-jump') || el.hasAttribute('data-nav')) {
      e.preventDefault()
      var target = document.getElementById('s-' + (el.getAttribute('data-jump') || el.getAttribute('data-nav')))
      if (target) target.scrollIntoView({ behavior: 'smooth', block: 'start' })
    } else if (el.hasAttribute('data-agent')) {
      openAgent(el.getAttribute('data-agent'))
    } else if (el.id === 'b-print') {
      window.print()
    } else if (el.id === 'b-reset') {
      state = { team: M.initialTeam, sort: {}, q: {}, tm: 0 }
      render()
      window.scrollTo(0, 0)
    }
  })
  app.addEventListener('keydown', function (e: any) {
    if (e.key === 'Escape') closeAgent()
    if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('[data-agent],[data-jump]')) {
      e.preventDefault()
      e.target.click()
    }
  })
  app.addEventListener('input', function (e: any) {
    var id = e.target.getAttribute && e.target.getAttribute('data-q')
    if (!id) return
    state.q[id] = e.target.value
    refreshTable(id)
  })
  app.addEventListener('mousemove', function (e: any) {
    var r = e.target.closest && e.target.closest('rect.hit')
    if (!r) return
    var id = r.getAttribute('data-chart'),
      i = +r.getAttribute('data-i')
    if (id === 'trend') {
      var tr = trendFor()
      if (!tr) return
      var mt = tr.metrics[state.tm] || tr.metrics[0],
        v = mt.values[i]
      var ttip = document.getElementById('tip-trend')!,
        tline = document.getElementById('cur-trend')!,
        tbox = document.getElementById('ch-trend')!
      var tcx = +r.getAttribute('x') + +r.getAttribute('width') / 2
      tline.setAttribute('x1', String(tcx))
      tline.setAttribute('x2', String(tcx))
      tline.style.display = ''
      ttip.innerHTML =
        '<b>' +
        esc(tr.long[i]) +
        '</b>' +
        tr.detail[i]
          .map(function (t: string) {
            return '<div>' + esc(t) + '</div>'
          })
          .join('') +
        (v == null ? '' : '<div style="color:' + (v > mt.target ? '#fdba74' : '#86efac') + '">' + esc(mt.name) + ' ' + (v > mt.target ? 'above' : 'within') + ' target</div>')
      var tb = tbox.getBoundingClientRect(),
        tpx = e.clientX - tb.left
      ttip.style.display = 'block'
      ttip.style.left = Math.min(Math.max(8, tpx + 14), tb.width - ttip.offsetWidth - 8) + 'px'
      return
    }
    var ch = chartFor(id)
    if (!ch) return
    var tip = document.getElementById('tip-' + id)!,
      line = document.getElementById('cur-' + id)!,
      box = document.getElementById('ch-' + id)!
    var cx = +r.getAttribute('x') + +r.getAttribute('width') / 2
    line.setAttribute('x1', String(cx))
    line.setAttribute('x2', String(cx))
    line.style.display = ''
    tip.innerHTML =
      '<b>' +
      esc(ch.long[i]) +
      '</b>' +
      ch.series
        .map(function (s: any) {
          var v = s.values[i]
          return '<div><i style="background:' + esc(s.color) + '"></i>' + esc(s.name) + '<span>' + (v == null ? 'N/A' : Number(v).toLocaleString('en-US')) + '</span></div>'
        })
        .join('')
    var bw = box.getBoundingClientRect(),
      px = e.clientX - bw.left
    tip.style.display = 'block'
    tip.style.left = Math.min(Math.max(8, px + 14), bw.width - tip.offsetWidth - 8) + 'px'
  })
  app.addEventListener('mouseout', function (e: any) {
    var r = e.target.closest && e.target.closest('rect.hit')
    if (!r) return
    var id = r.getAttribute('data-chart')
    var tip = document.getElementById('tip-' + id),
      line = document.getElementById('cur-' + id)
    if (tip) tip.style.display = 'none'
    if (line) line.style.display = 'none'
  })
  // The dashboard preview asks the report to print itself.
  window.addEventListener('message', function (e: any) {
    if (e.data === 'heyvip-report:print') window.print()
  })
  render()
}
/* eslint-enable */

const CSS = `
*{box-sizing:border-box}html{scroll-behavior:smooth}
body{margin:0;background:#f3f5f9;color:#111827;font:13px/1.55 -apple-system,BlinkMacSystemFont,"Segoe UI",Inter,Roboto,Arial,sans-serif}
.shell{display:flex;min-height:100vh}
.side{position:sticky;top:0;height:100vh;width:212px;flex:none;overflow:auto;background:#0b1430;color:#cbd3e4;padding:22px 16px}
.brand img{height:34px;width:auto}.brand b{color:#e8b64c;font-size:20px}
.nk{margin-top:18px;font-size:10.5px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:#e8b64c}.np{color:#fff;font-weight:600;font-size:14px}
.nl{margin:22px 0 8px;font-size:10.5px;font-weight:600;letter-spacing:.08em;text-transform:uppercase;color:#7f8aa6}
nav a{display:block;padding:7px 10px;border-radius:8px;color:#cbd3e4;text-decoration:none;font-size:13px}
nav a:hover{background:rgba(255,255,255,.06);color:#fff}nav a.on{background:rgba(255,255,255,.1);color:#fff;font-weight:600}
.seg{display:flex;gap:2px;background:rgba(255,255,255,.07);padding:3px;border-radius:9px}
.seg button{flex:1;border:0;background:transparent;color:#cbd3e4;padding:6px 4px;border-radius:7px;font-family:inherit;font-size:12px;font-weight:600;cursor:pointer}.seg button.on{background:#2563eb;color:#fff}
.hint{margin:6px 2px 0;font-size:11px;color:#7f8aa6}
.actions{margin-top:22px;display:grid;gap:6px}.actions button{border:1px solid rgba(255,255,255,.18);background:transparent;color:#fff;padding:8px;border-radius:8px;font-family:inherit;font-size:12px;font-weight:600;cursor:pointer}.actions button:hover{background:rgba(255,255,255,.08)}
main{flex:1;min-width:0;padding:28px 32px 40px;max-width:1120px}
.hero{background:#fff;border:1px solid #e5e7eb;border-radius:14px;padding:22px 24px;margin-bottom:18px}
.kind{font-size:11px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:#b7791f}
h1{margin:2px 0;font-size:24px}.sub{color:#4b5563;font-size:12.5px}
section{background:#fff;border:1px solid #e5e7eb;border-radius:14px;padding:22px 24px;margin-bottom:18px;scroll-margin-top:16px}
h2{margin:0 0 6px;font-size:17px}h3{margin:18px 0 8px;font-size:13px;color:#374151}
.intro{margin:0 0 12px;color:#4b5563;max-width:760px}
.find{margin:0 0 14px;padding:12px 14px 12px 30px;background:#f6f8fc;border:1px solid #e6ebf5;border-radius:10px}.find li{margin:3px 0}
.tiles{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px;margin:6px 0 4px}
.tiles.sm{grid-template-columns:repeat(3,minmax(0,1fr))}
.tile{border:1px solid #e5e7eb;border-radius:11px;padding:12px 14px;background:#fff}
.tile.go{cursor:pointer;transition:border-color .15s,box-shadow .15s}.tile.go:hover,.tile.go:focus{border-color:#93b4f0;box-shadow:0 2px 10px rgba(37,99,235,.08);outline:0}
.tl{font-size:11.5px;color:#4b5563;font-weight:600}.tv{font-size:22px;font-weight:700;margin:3px 0 4px;font-variant-numeric:tabular-nums}
.dl{font-size:11.5px;color:#6b7280}.tn{font-size:11.5px;color:#6b7280;margin-top:2px}
.t-g{color:#15803d}.t-b{color:#c2410c}.t-n{color:#6b7280}
.i{display:inline-flex;align-items:center;justify-content:center;width:14px;height:14px;border-radius:50%;border:1px solid #9ca3af;color:#6b7280;font:600 9px/1 Georgia,serif;cursor:help}
.legend{display:flex;gap:16px;flex-wrap:wrap;font-size:11.5px;color:#4b5563;margin-bottom:2px}.legend i{display:inline-block;width:8px;height:8px;border-radius:50%;margin-right:5px}.legend .muted{margin-left:auto}
.tm{display:flex;gap:6px;align-items:center;margin:2px 0 8px;font-size:11.5px}.tm button{border:1px solid #d5d9e2;background:#fff;border-radius:7px;padding:3px 12px;font-family:inherit;font-size:12px;font-weight:600;cursor:pointer;color:#374151}.tm button.on{background:#2563eb;border-color:#2563eb;color:#fff}.tm .muted{margin-left:auto}
.chart{position:relative}svg .gl{stroke:#eceff3}svg .ax{font-size:10px;fill:#6b7280}svg .cur{stroke:#9ca3af;stroke-dasharray:3 3}svg .hit{fill:transparent;cursor:crosshair}
.tip{display:none;position:absolute;top:8px;min-width:170px;background:#111827;color:#fff;border-radius:8px;padding:8px 10px;font-size:11.5px;pointer-events:none;box-shadow:0 6px 18px rgba(0,0,0,.2)}
.tip div{display:flex;align-items:center;gap:6px;margin-top:3px}.tip i{width:8px;height:8px;border-radius:50%}.tip span{margin-left:auto;font-weight:700;font-variant-numeric:tabular-nums}
.tables.qa{display:grid;grid-template-columns:1fr 1fr;gap:0 16px}.tables.qa .tbl:last-child{grid-column:1/-1}
.th{display:flex;align-items:center;gap:10px;margin-top:16px}.th h3{margin:0 0 8px;flex:none}
.q{margin:0 0 8px auto;width:240px;max-width:50%;padding:7px 10px;border:1px solid #d5d9e2;border-radius:8px;font:inherit}
.cnt{margin-bottom:8px;font-size:11px;color:#6b7280}.th .q+.cnt{margin-left:0}.th h3+.cnt{margin-left:auto}
.tw{overflow-x:auto;border:1px solid #d5d9e2;border-radius:9px}
table{width:100%;border-collapse:collapse;font-variant-numeric:tabular-nums}
th{background:#f7f8fa;text-align:center;border-bottom:2px solid #d5d9e2;border-right:1px solid #e5e7eb;padding:0;white-space:nowrap}
th button{all:unset;display:block;width:100%;box-sizing:border-box;text-align:center;padding:8px 10px;font-size:10.5px;font-weight:600;letter-spacing:.04em;text-transform:uppercase;color:#4b5563;cursor:pointer}
th.r button,th.r .thx{text-align:center}.thx{display:block;text-align:center;padding:8px 10px;font-size:10.5px;font-weight:600;letter-spacing:.04em;text-transform:uppercase;color:#4b5563}th button:hover{color:#111827}.ar{color:#2563eb}
td{padding:7px 10px;border-bottom:1px solid #eceff3;border-right:1px solid #eceff3;vertical-align:top;white-space:nowrap}
th:last-child,td:last-child{border-right:0}tbody tr:last-child td{border-bottom:0}tbody tr:nth-child(even) td{background:#fafbfc}
.r{text-align:right}.strong{font-weight:600}.mono{color:#1d4ed8;font-variant-numeric:tabular-nums}.muted{color:#6b7280}.good{color:#15803d;font-weight:600}.bad{color:#c2410c;font-weight:600}.wrap{white-space:normal;min-width:240px}.empty{padding:16px 10px}
tr.go{cursor:pointer}tr.go:hover td{background:#eef4ff}tr.go:focus{outline:2px solid #93b4f0;outline-offset:-2px}
.pill{display:inline-block;padding:1px 8px;border-radius:99px;font-size:11px;font-weight:600}.pill-good{background:#e7f6ec;color:#15803d}.pill-bad{background:#fdecea;color:#b42318}.pill-warn{background:#fdf4e3;color:#9a6200}
a{color:#1d63c9}
.gl{display:grid;grid-template-columns:180px 1fr;gap:8px 18px;margin:0}.gl dt{font-weight:600}.gl dd{margin:0;color:#374151}
footer{margin-top:8px;font-size:11.5px;color:#6b7280}
.scrim{position:fixed;inset:0;background:rgba(11,20,48,.35);opacity:0;pointer-events:none;transition:opacity .2s}.scrim.open{opacity:1;pointer-events:auto}
.drawer{position:fixed;top:0;right:0;height:100vh;width:min(620px,94vw);background:#fff;box-shadow:-8px 0 28px rgba(0,0,0,.15);transform:translateX(102%);transition:transform .22s;display:flex;flex-direction:column;z-index:5}
.drawer.open{transform:none}.dh{display:flex;align-items:flex-start;justify-content:space-between;gap:12px;padding:20px 22px;border-bottom:1px solid #e5e7eb}
.dh h2{margin:0}.dh button{border:1px solid #d5d9e2;background:#fff;border-radius:8px;width:32px;height:32px;cursor:pointer}.db{padding:16px 22px;overflow:auto}
@media (max-width:720px){.shell{display:block}.side{position:static;width:auto;height:auto}nav{display:flex;flex-wrap:wrap;gap:4px}main{padding:18px}.tables.qa{grid-template-columns:1fr}.tiles.sm{grid-template-columns:repeat(2,minmax(0,1fr))}.gl{grid-template-columns:1fr}}
@page{size:A4;margin:12mm}
@media print{body{background:#fff}.scr,.side,.q,.drawer,.scrim,.legend .muted,th .ar{display:none!important}main{padding:0;max-width:none}section,.hero{border:0;padding:0 0 14px;margin:0 0 14px;border-bottom:1px solid #e5e7eb;border-radius:0;break-inside:auto}.tile,.tw,svg,.find{break-inside:avoid}tr{break-inside:avoid}*{-webkit-print-color-adjust:exact;print-color-adjust:exact}}
`
