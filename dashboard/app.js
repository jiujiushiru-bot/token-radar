// Token Radar's dashboard. It reads window.RADAR (written beside dashboard/ by main.ts) and renders
// the ranked board, a filterable table, a per-protocol detail view with the model's own arithmetic and
// the protocol's farm plan, the live-token set, and the model itself. No network: every byte it shows
// is in data.js. Hash routes: #/board, #/detail/<slug>, #/live, #/model; the board takes
// ?category=, ?chain=, ?scope=watchlist|early|all and ?q=.
(function () {
  'use strict';

  var DATA = window.RADAR;
  var app = document.getElementById('board');
  if (!DATA || !app) return;
  app.setAttribute('aria-busy', 'false');

  var state = { q: '', category: 'all', chain: 'all', scope: 'all', sort: 'implied', dir: -1 };

  function fmtUsd(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    if (Math.abs(n) >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (Math.abs(n) >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (Math.abs(n) >= 1e3) return '$' + Math.round(n / 1e3) + 'K';
    return '$' + Math.round(n);
  }
  function fmtUsdFull(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    return '$' + Math.round(n).toLocaleString('en-US');
  }
  function fmtPct(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    return (n > 0 ? '+' : '') + n.toFixed(2) + '%';
  }
  function fmtAge(days) {
    if (days === null || days === undefined) return 'unknown';
    if (days >= 365) return (days / 365).toFixed(1) + 'y';
    return Math.max(0, Math.round(days)) + 'd';
  }
  function fmtMult(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    return 'x' + n.toFixed(2);
  }
  function esc(s) { return String(s); }

  function el(tag, attrs) {
    var node = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        if (k === 'class') node.className = attrs[k];
        else if (k === 'text') node.textContent = attrs[k];
        else if (k === 'html') node.innerHTML = attrs[k];
        else if (k.slice(0, 2) === 'on') node.addEventListener(k.slice(2), attrs[k]);
        else if (attrs[k] !== null && attrs[k] !== undefined) node.setAttribute(k, attrs[k]);
      });
    }
    for (var i = 2; i < arguments.length; i++) {
      var child = arguments[i];
      if (child === null || child === undefined) continue;
      if (Array.isArray(child)) child.forEach(function (c) { if (c) node.appendChild(c); });
      else if (typeof child === 'string') node.appendChild(document.createTextNode(child));
      else node.appendChild(child);
    }
    return node;
  }

  function parseHash() {
    var raw = (location.hash || '#/').slice(1);
    var parts = raw.split('?');
    var path = parts[0] || '/';
    var query = {};
    if (parts[1]) {
      parts[1].split('&').forEach(function (kv) {
        var eq = kv.split('=');
        if (eq[0]) query[decodeURIComponent(eq[0])] = decodeURIComponent(eq[1] || '');
      });
    }
    return { path: path, query: query };
  }
  function go(hash) {
    if (location.hash !== hash) location.hash = hash;
    else render();
  }

  function tabs(active) {
    var nav = el('nav', { class: 'tabs' });
    [['#/board', 'Pre-token board', 'board'], ['#/live', 'Live tokens', 'live'], ['#/model', 'How it ranks', 'model']].forEach(function (t) {
      nav.appendChild(el('a', { href: t[0], class: active === t[2] ? 'on' : null, text: t[1] }));
    });
    return nav;
  }

  function hero() {
    var header = el('header', { class: 'hero' });
    header.appendChild(el('div', { class: 'eyebrow', text: 'DefiLlama snapshot · ' + DATA.as_of }));
    header.appendChild(el('h1', { text: 'Token Radar' }));
    header.appendChild(el('p', { class: 'lede', text: 'Every protocol in the snapshot that still records no token, ranked by what its launch would be worth. Implied value comes from the snapshot’s own figures — TVL, category, 7-day change, age and chains — never from a hand-kept list.' }));
    var stats = el('div', { class: 'stats' });
    var top = DATA.rows[0];
    [
      [String(DATA.board_size), 'protocols ranked'],
      [String(DATA.watchlist_size), 'on the $50M watchlist'],
      [String(DATA.early_size), 'early finds below the floor'],
      [top ? fmtUsd(top.implied_value_usd) : 'n/a', 'top implied value' + (top ? ' · ' + top.name : '')],
      [String(DATA.live_size), 'live tokens set aside'],
    ].forEach(function (s) {
      var d = el('div', { class: 'stat' });
      d.appendChild(el('b', { text: s[0] }));
      d.appendChild(el('span', { text: s[1] }));
      stats.appendChild(d);
    });
    header.appendChild(stats);
    return header;
  }

  function footer() {
    var f = el('footer');
    f.appendChild(el('p', { text: 'Source: ' + DATA.source + '. Snapshot date ' + DATA.as_of + '. Model ' + DATA.model_version + '.' }));
    f.appendChild(el('p', { text: 'A research ranking, not investment advice. Nothing here promises a token, an airdrop or a price: the snapshot records no token for these protocols, and a launch may never happen. Farm steps are a plan for positioning, not a guarantee of any reward.' }));
    return f;
  }

  function categories() {
    var seen = {};
    DATA.rows.forEach(function (r) { if (r.category) seen[r.category] = true; });
    return Object.keys(seen).sort();
  }
  function chains() {
    var seen = {};
    DATA.rows.forEach(function (r) { r.chains.forEach(function (c) { seen[c] = true; }); });
    return Object.keys(seen).sort();
  }

  function filteredRows() {
    var q = state.q.trim().toLowerCase();
    var rows = DATA.rows.filter(function (r) {
      if (state.scope !== 'all' && r.scope !== state.scope) return false;
      if (state.category !== 'all' && r.category !== state.category) return false;
      if (state.chain !== 'all' && r.chains.indexOf(state.chain) < 0) return false;
      if (q && (r.name.toLowerCase().indexOf(q) < 0 && r.slug.toLowerCase().indexOf(q) < 0)) return false;
      return true;
    });
    var key = state.sort;
    rows.sort(function (a, b) {
      var d = 0;
      if (key === 'implied') d = a.implied_value_usd - b.implied_value_usd;
      else if (key === 'tvl') d = a.tvl_usd - b.tvl_usd;
      else if (key === 'change') d = (a.change_7d === null ? 0 : a.change_7d) - (b.change_7d === null ? 0 : b.change_7d);
      else if (key === 'age') d = (a.age_days === null ? -1 : a.age_days) - (b.age_days === null ? -1 : b.age_days);
      return d * state.dir || (a.rank - b.rank);
    });
    return rows;
  }

  function renderBoard() {
    var wrap = el('div', { class: 'wrap' });
    wrap.appendChild(hero());
    wrap.appendChild(tabs('board'));

    var controls = el('div', { class: 'controls' });
    var search = el('input', { type: 'search', placeholder: 'Search name or slug…', value: state.q, 'aria-label': 'Search protocols' });
    search.addEventListener('input', function () { state.q = search.value; render(); });
    controls.appendChild(search);

    var cat = el('select', { 'aria-label': 'Category' });
    cat.appendChild(el('option', { value: 'all', text: 'All categories' }));
    categories().forEach(function (c) {
      var o = el('option', { value: c, text: c });
      if (state.category === c) o.selected = true;
      cat.appendChild(o);
    });
    cat.addEventListener('change', function () { state.category = cat.value; render(); });
    controls.appendChild(cat);

    var ch = el('select', { 'aria-label': 'Chain' });
    ch.appendChild(el('option', { value: 'all', text: 'All chains' }));
    chains().forEach(function (c) {
      var o = el('option', { value: c, text: c });
      if (state.chain === c) o.selected = true;
      ch.appendChild(o);
    });
    ch.addEventListener('change', function () { state.chain = ch.value; render(); });
    controls.appendChild(ch);

    var seg = el('div', { class: 'seg' });
    [['all', 'All'], ['watchlist', 'Watchlist'], ['early', 'Early']].forEach(function (s) {
      var b = el('button', { type: 'button', class: state.scope === s[0] ? 'on' : null, text: s[1] });
      b.addEventListener('click', function () { state.scope = s[0]; render(); });
      seg.appendChild(b);
    });
    controls.appendChild(seg);

    var sort = el('select', { 'aria-label': 'Sort by' });
    [['implied', 'Implied value'], ['tvl', 'TVL'], ['change', '7-day change'], ['age', 'Age']].forEach(function (s) {
      var o = el('option', { value: s[0], text: 'Sort: ' + s[1] });
      if (state.sort === s[0]) o.selected = true;
      sort.appendChild(o);
    });
    sort.addEventListener('change', function () { state.sort = sort.value; render(); });
    controls.appendChild(sort);
    wrap.appendChild(controls);

    var rows = filteredRows();
    var maxImplied = DATA.rows.length ? DATA.rows[0].implied_value_usd : 1;
    var count = el('div', { class: 'count', text: rows.length + ' of ' + DATA.rows.length + ' protocols' });
    wrap.appendChild(count);

    var tablewrap = el('div', { class: 'tablewrap' });
    if (rows.length === 0) {
      tablewrap.appendChild(el('div', { class: 'empty', text: 'Nothing matches these filters.' }));
    } else {
      var table = el('table');
      var thead = el('thead');
      var hr = el('tr');
      [['#', ''], ['Protocol', ''], ['Category', ''], ['Chains', ''], ['TVL', 'num'], ['7d', 'num'], ['Age', 'num'], ['Implied value', 'num']].forEach(function (h) {
        hr.appendChild(el('th', { class: h[1] || null, text: h[0] }));
      });
      thead.appendChild(hr);
      table.appendChild(thead);
      var tbody = el('tbody');
      rows.forEach(function (r) {
        var tr = el('tr', { class: 'rowlink', tabindex: '0' });
        tr.addEventListener('click', function () { go('#/detail/' + r.slug); });
        tr.addEventListener('keydown', function (e) { if (e.key === 'Enter') go('#/detail/' + r.slug); });
        tr.appendChild(el('td', { class: 'num', text: String(r.rank) }));
        var nameTd = el('td', { class: 'name' });
        nameTd.appendChild(el('b', { text: r.name }));
        nameTd.appendChild(el('span', { class: 'badge ' + (r.scope === 'watchlist' ? 'w' : 'e'), text: r.scope === 'watchlist' ? 'W' : 'E' }));
        nameTd.appendChild(el('span', { class: 'slug', text: r.slug }));
        tr.appendChild(nameTd);
        tr.appendChild(el('td', { text: r.category || '—' }));
        var chainsTd = el('td');
        r.chains.slice(0, 3).forEach(function (c) { chainsTd.appendChild(el('span', { class: 'chain', text: c })); });
        if (r.chains.length > 3) chainsTd.appendChild(el('span', { class: 'chain', text: '+' + (r.chains.length - 3) }));
        tr.appendChild(chainsTd);
        tr.appendChild(el('td', { class: 'num', text: fmtUsd(r.tvl_usd) }));
        var chg = el('td', { class: 'num ' + (r.change_7d !== null && r.change_7d > 0 ? 'pos' : r.change_7d !== null && r.change_7d < 0 ? 'neg' : ''), text: fmtPct(r.change_7d) });
        tr.appendChild(chg);
        tr.appendChild(el('td', { class: 'num', text: fmtAge(r.age_days) }));
        var imp = el('td', { class: 'num' });
        imp.appendChild(el('span', { class: 'implied', text: fmtUsd(r.implied_value_usd) }));
        var bar = el('div', { class: 'bar' });
        bar.appendChild(el('i', {}));
        bar.firstChild.style.width = Math.max(2, Math.round((r.implied_value_usd / maxImplied) * 100)) + '%';
        imp.appendChild(bar);
        tr.appendChild(imp);
        tbody.appendChild(tr);
      });
      table.appendChild(tbody);
      tablewrap.appendChild(table);
    }
    wrap.appendChild(tablewrap);
    wrap.appendChild(el('p', { class: 'note', text: 'W = on the $50M watchlist. E = early find below the floor. Click any row for the model breakdown and the farm plan.' }));
    wrap.appendChild(footer());
    return wrap;
  }

  function splitStep(s) {
    var costAt = s.indexOf(' Cost: ');
    var timeAt = s.indexOf(' Time: ');
    if (costAt < 0 || timeAt < costAt) return { text: s, cost: null, time: null };
    return {
      text: s.slice(0, costAt),
      cost: s.slice(costAt + 7, timeAt),
      time: s.slice(timeAt + 7).replace(/\.$/, ''),
    };
  }

  function whySentence(r) {
    var parts = [];
    var tvlRank = DATA.rows.slice().sort(function (a, b) { return b.tvl_usd - a.tvl_usd; }).findIndex(function (x) { return x.slug === r.slug; }) + 1;
    if (tvlRank === 1) parts.push('the largest TVL on the board');
    else if (tvlRank <= 10) parts.push('the #' + tvlRank + ' TVL on the board');
    if (r.category_multiple >= 0.3) parts.push('a top-tier category multiple of ' + fmtMult(r.category_multiple));
    if (r.growth_multiplier >= 1.2) parts.push('strong 7-day growth (' + fmtPct(r.change_7d) + ')');
    if (r.maturity_multiplier >= 0.95) parts.push('a long track record (' + fmtAge(r.age_days) + ')');
    if (r.chain_multiplier > 1.04) parts.push('live on ' + r.chains.length + ' chains');
    if (parts.length === 0) parts.push('solid TVL with a steady profile');
    return 'It ranks here on ' + parts.join(', ') + '.';
  }

  function renderDetail(slug) {
    var r = null;
    DATA.rows.forEach(function (x) { if (x.slug === slug) r = x; });
    var wrap = el('div', { class: 'wrap' });
    wrap.appendChild(hero());
    wrap.appendChild(tabs('board'));
    if (!r) {
      wrap.appendChild(el('p', { text: 'No protocol with that slug is on the board.' }));
      wrap.appendChild(el('a', { class: 'back', href: '#/board', text: '← Back to the board' }));
      wrap.appendChild(footer());
      return wrap;
    }
    wrap.appendChild(el('a', { class: 'back', href: '#/board', text: '← Back to the board' }));
    var head = el('div', { class: 'detail-head' });
    head.appendChild(el('span', { class: 'rank', text: '#' + r.rank + ' · ' + (r.scope === 'watchlist' ? 'Watchlist' : 'Early find') }));
    head.appendChild(el('h2', { text: r.name }));
    head.appendChild(el('span', { class: 'cat', text: (r.category || 'Uncategorized') + ' · ' + r.chains.join(', ') }));
    wrap.appendChild(head);
    wrap.appendChild(el('p', { class: 'note', text: r.slug + ' · tracked since ' + (r.listed_at || 'unknown') + ' · snapshot ' + DATA.as_of }));

    var grid = el('div', { class: 'grid' });
    [
      [fmtUsdFull(r.tvl_usd), 'Total value locked'],
      [fmtPct(r.change_7d), 'TVL change, 7 days'],
      [fmtAge(r.age_days), 'Age on DefiLlama'],
      [fmtUsdFull(r.implied_value_usd), 'Implied launch value'],
    ].forEach(function (c) {
      var d = el('div', { class: 'card' });
      d.appendChild(el('b', { text: c[0] }));
      d.appendChild(el('span', { text: c[1] }));
      grid.appendChild(d);
    });
    wrap.appendChild(grid);

    var why = el('p', { class: 'why' });
    why.appendChild(el('b', { text: 'Why it ranks here. ' }));
    why.appendChild(document.createTextNode(whySentence(r)));
    wrap.appendChild(why);

    wrap.appendChild(el('h3', { text: 'How the implied value is built' }));
    var math = el('table', { class: 'math' });
    var mhead = el('tr');
    mhead.appendChild(el('th', { text: 'Factor' }));
    mhead.appendChild(el('th', { text: 'Input' }));
    mhead.appendChild(el('th', { class: 'num', text: 'Value' }));
    math.appendChild(mhead);
    var base = Math.round(r.tvl_usd * r.category_multiple);
    var rows = [
      ['Base', 'TVL ' + fmtUsdFull(r.tvl_usd) + ' × category multiple ' + fmtMult(r.category_multiple), fmtUsdFull(base)],
      ['Growth', '7-day change ' + fmtPct(r.change_7d) + ' → ×' + r.growth_multiplier.toFixed(2), '×' + r.growth_multiplier.toFixed(2)],
      ['Maturity', 'Age ' + fmtAge(r.age_days) + ' → ×' + r.maturity_multiplier.toFixed(2), '×' + r.maturity_multiplier.toFixed(2)],
      ['Chain spread', r.chains.length + ' chain' + (r.chains.length === 1 ? '' : 's') + ' → ×' + r.chain_multiplier.toFixed(2), '×' + r.chain_multiplier.toFixed(2)],
    ];
    rows.forEach(function (row) {
      var tr = el('tr');
      tr.appendChild(el('td', { text: row[0] }));
      tr.appendChild(el('td', { text: row[1] }));
      tr.appendChild(el('td', { class: 'num', text: row[2] }));
      math.appendChild(tr);
    });
    var total = el('tr', { class: 'total' });
    total.appendChild(el('td', { text: 'Implied launch value' }));
    total.appendChild(el('td', { text: 'Base × growth × maturity × chain spread' }));
    total.appendChild(el('td', { class: 'num', text: fmtUsdFull(r.implied_value_usd) }));
    math.appendChild(total);
    wrap.appendChild(math);
    wrap.appendChild(el('p', { class: 'note', text: 'The category multiple is the median market-cap-to-TVL of live-token protocols in this category (global median ' + fmtMult(DATA.global_multiple) + ' where a category has too few live tokens). The page recomputes the number from the row’s own figures; it matches board.json.' }));

    wrap.appendChild(el('h3', { text: 'Farm plan — ' + r.farm_steps.length + ' steps' }));
    var ol = el('ol', { class: 'steps' });
    r.farm_steps.forEach(function (s) {
      var p = splitStep(s);
      var li = el('li');
      li.appendChild(document.createTextNode(p.text));
      if (p.cost || p.time) {
        var meta = el('div', { class: 'meta' });
        if (p.cost) { meta.appendChild(el('b', { text: 'Cost: ' })); meta.appendChild(document.createTextNode(p.cost + '. ')); }
        if (p.time) { meta.appendChild(el('b', { text: 'Time: ' })); meta.appendChild(document.createTextNode(p.time + '.')); }
        li.appendChild(meta);
      }
      ol.appendChild(li);
    });
    wrap.appendChild(ol);

    var pager = el('div', { class: 'pager' });
    var prev = DATA.rows[r.rank - 2];
    var next = DATA.rows[r.rank];
    if (prev) pager.appendChild(el('a', { href: '#/detail/' + prev.slug, text: '← #' + prev.rank + ' ' + prev.name }));
    else pager.appendChild(el('span'));
    if (next) pager.appendChild(el('a', { href: '#/detail/' + next.slug, text: '#' + next.rank + ' ' + next.name + ' →' }));
    else pager.appendChild(el('span'));
    wrap.appendChild(pager);
    wrap.appendChild(footer());
    return wrap;
  }

  function renderLive() {
    var wrap = el('div', { class: 'wrap' });
    wrap.appendChild(hero());
    wrap.appendChild(tabs('live'));
    wrap.appendChild(el('p', { class: 'lede', text: 'The market’s own values, set aside from the ranking. These protocols already trade, so there is nothing left to launch — they are here so the board’s implied values can be read against real ones.' }));
    var tablewrap = el('div', { class: 'tablewrap' });
    var table = el('table');
    var thead = el('thead');
    var hr = el('tr');
    [['Protocol', ''], ['Category', ''], ['Chains', ''], ['TVL', 'num'], ['Market cap', 'num'], ['Mcap / TVL', 'num'], ['7d', 'num']].forEach(function (h) {
      hr.appendChild(el('th', { class: h[1] || null, text: h[0] }));
    });
    thead.appendChild(hr);
    table.appendChild(thead);
    var tbody = el('tbody');
    DATA.live.forEach(function (p) {
      var tr = el('tr');
      var nameTd = el('td', { class: 'name' });
      nameTd.appendChild(el('b', { text: p.name }));
      nameTd.appendChild(el('span', { class: 'slug', text: p.slug }));
      tr.appendChild(nameTd);
      tr.appendChild(el('td', { text: p.category || '—' }));
      var chainsTd = el('td');
      p.chains.slice(0, 3).forEach(function (c) { chainsTd.appendChild(el('span', { class: 'chain', text: c })); });
      if (p.chains.length > 3) chainsTd.appendChild(el('span', { class: 'chain', text: '+' + (p.chains.length - 3) }));
      tr.appendChild(chainsTd);
      tr.appendChild(el('td', { class: 'num', text: fmtUsd(p.tvl_usd) }));
      tr.appendChild(el('td', { class: 'num', text: fmtUsd(p.mcap_usd) }));
      var ratio = (p.mcap_usd !== null && p.tvl_usd > 0) ? p.mcap_usd / p.tvl_usd : null;
      tr.appendChild(el('td', { class: 'num', text: ratio === null ? 'n/a' : fmtMult(ratio) }));
      tr.appendChild(el('td', { class: 'num ' + (p.change_7d !== null && p.change_7d > 0 ? 'pos' : p.change_7d !== null && p.change_7d < 0 ? 'neg' : ''), text: fmtPct(p.change_7d) }));
      tbody.appendChild(tr);
    });
    table.appendChild(tbody);
    tablewrap.appendChild(table);
    wrap.appendChild(tablewrap);
    wrap.appendChild(el('p', { class: 'note', text: 'Top ' + DATA.live.length + ' live-token protocols by market cap, excluding exchanges and bridged products. Their median market-cap-to-TVL is what prices each category on the pre-token board.' }));
    wrap.appendChild(footer());
    return wrap;
  }

  function renderModel() {
    var wrap = el('div', { class: 'wrap' });
    wrap.appendChild(hero());
    wrap.appendChild(tabs('model'));
    wrap.appendChild(el('h3', { text: 'The model — ' + DATA.model_version }));
    var m = DATA.model;
    wrap.appendChild(el('div', { class: 'formula', text: 'implied = TVL × category multiple\n        × (1 + clamp(7d change, ' + m.growth_floor + '%, ' + m.growth_cap + '%) / 100 × ' + m.growth_weight + ')\n        × (' + m.maturity_floor + ' + min(age, ' + m.maturity_days + 'd) / ' + m.maturity_days + 'd × ' + m.maturity_range + ')\n        × (1 + min(chains − 1, ' + m.chain_max_steps + ') × ' + m.chain_step + ')' }));
    var kv = el('div', { class: 'kv' });
    [
      ['Growth weight', String(m.growth_weight)],
      ['Growth clamp', m.growth_floor + '% to +' + m.growth_cap + '%'],
      ['Maturity window', m.maturity_days + ' days'],
      ['Unknown age counts as', m.unknown_age_days + ' days'],
      ['Multiple clamp', fmtMult(m.multiple_floor) + ' – ' + fmtMult(m.multiple_cap)],
      ['Global multiple', fmtMult(DATA.global_multiple)],
    ].forEach(function (c) {
      var d = el('div', { class: 'card' });
      d.appendChild(el('b', { text: c[1] }));
      d.appendChild(el('span', { text: c[0] }));
      kv.appendChild(d);
    });
    wrap.appendChild(kv);
    wrap.appendChild(el('h3', { text: 'Category multiples — the market’s own price per category' }));
    wrap.appendChild(el('p', { class: 'note', text: 'Each multiple is the median market-cap-to-TVL of the live-token protocols in that category, computed from this snapshot at run time. A category with fewer than ' + m.min_live_for_category + ' live protocols takes the global median. Clamped to ' + fmtMult(m.multiple_floor) + '–' + fmtMult(m.multiple_cap) + ' so a two-protocol sample cannot dominate.' }));
    var cats = Object.keys(DATA.category_multiples).sort(function (a, b) { return DATA.category_multiples[b] - DATA.category_multiples[a]; });
    var tablewrap = el('div', { class: 'tablewrap' });
    var table = el('table');
    var thead = el('thead');
    var hr = el('tr');
    hr.appendChild(el('th', { text: 'Category' }));
    hr.appendChild(el('th', { class: 'num', text: 'Multiple' }));
    thead.appendChild(hr);
    table.appendChild(thead);
    var tbody = el('tbody');
    cats.forEach(function (c) {
      var tr = el('tr');
      tr.appendChild(el('td', { text: c }));
      tr.appendChild(el('td', { class: 'num', text: fmtMult(DATA.category_multiples[c]) }));
      tbody.appendChild(tr);
    });
    table.appendChild(tbody);
    tablewrap.appendChild(table);
    wrap.appendChild(tablewrap);
    wrap.appendChild(el('h3', { text: 'Who gets on the board' }));
    var ul = el('ul', { class: 'note' });
    [
      'Pre-token only: the record carries no market cap, no CoinGecko id and no symbol.',
      'The $50M watchlist is the floor, never a ceiling: every watchlist protocol is ranked, and pre-token protocols below the floor are added as early finds.',
      'Left out: exchanges (CEX), bridges and canonical bridges, liquid staking and restaking products, restaked BTC — and any name that is a wrapped or staked product, starts with an exchange’s name, or ends in a version marker such as V2.',
      'No name is ever special-cased. The same function scores every row, and the snapshot’s own figures are its only inputs.',
      'Farm steps are derived from each protocol’s category, chains, TVL and age — never from a hand-written list of names.',
    ].forEach(function (t) { ul.appendChild(el('li', { text: t })); });
    wrap.appendChild(ul);
    wrap.appendChild(footer());
    return wrap;
  }

  function render() {
    var h = parseHash();
    var q = h.query || {};
    if (h.path === '/live') {
      app.replaceChildren(renderLive());
      return;
    }
    if (h.path === '/model') {
      app.replaceChildren(renderModel());
      return;
    }
    if (h.path.indexOf('/detail/') === 0) {
      app.replaceChildren(renderDetail(decodeURIComponent(h.path.slice(8))));
      return;
    }
    // Board (default). Query params preset the filters.
    if (q.category !== undefined) state.category = q.category;
    if (q.chain !== undefined) state.chain = q.chain;
    if (q.scope !== undefined) state.scope = q.scope;
    if (q.q !== undefined) state.q = q.q;
    if (q.sort !== undefined) state.sort = q.sort;
    app.replaceChildren(renderBoard());
  }

  window.addEventListener('hashchange', render);
  render();
})();
