// Token Radar — the dashboard. It reads window.RADAR (written beside dashboard/ by main.ts) and
// renders three things: the ranked board, a per-protocol detail view with the model's own inputs and
// the peer evidence behind them, and the method. No network: every byte it shows is in data.js.
(function () {
  'use strict';

  var DATA = window.RADAR;
  var app = document.getElementById('board');
  if (!DATA) {
    app.textContent = 'No data: data.js was not written beside dashboard/. Run main.ts first.';
    app.setAttribute('aria-busy', 'false');
    return;
  }

  var state = {
    q: '',
    category: 'all',
    tab: 'board',
    sort: 'implied',
    dir: -1,
    selected: null,
    page: false,
  };

  // ---------------------------------------------------------------- format

  function fmtUsd(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    var a = Math.abs(n);
    if (a >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (a >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (a >= 1e3) return '$' + Math.round(n / 1e3) + 'K';
    return '$' + Math.round(n);
  }

  function fmtPct(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    return (n > 0 ? '+' : '') + n.toFixed(2) + '%';
  }

  function fmtAge(days) {
    if (days === null || days === undefined) return 'unknown';
    if (days >= 730) return (days / 365).toFixed(1) + 'y';
    if (days >= 365) return '1.0y';
    return Math.max(0, Math.round(days)) + 'd';
  }

  function fmtOdds(o) {
    return (o * 100).toFixed(0) + '%';
  }

  // ---------------------------------------------------------------- dom

  function el(tag, attrs) {
    var node = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        var v = attrs[k];
        if (v === null || v === undefined) return;
        if (k === 'class') node.className = v;
        else if (k === 'text') node.textContent = v;
        else if (k === 'html') node.innerHTML = v;
        else if (k.slice(0, 2) === 'on') node.addEventListener(k.slice(2), v);
        else node.setAttribute(k, v);
      });
    }
    for (var i = 2; i < arguments.length; i++) {
      var child = arguments[i];
      if (child === null || child === undefined || child === false) continue;
      if (Array.isArray(child)) {
        child.forEach(function (c) { if (c) node.appendChild(c); });
      } else if (typeof child === 'string' || typeof child === 'number') {
        node.appendChild(document.createTextNode(String(child)));
      } else {
        node.appendChild(child);
      }
    }
    return node;
  }

  function bar(ratio, cls) {
    var pct = Math.max(0, Math.min(1, isFinite(ratio) ? ratio : 0)) * 100;
    var span = el('span');
    span.style.width = pct.toFixed(1) + '%';
    return el('div', { class: 'bar ' + (cls || '') }, span);
  }

  // ---------------------------------------------------------------- farm plan (mirrors lib/model.ts)

  function chainOf(p) { return p.chains && p.chains.length > 0 ? p.chains[0] : 'its main chain'; }

  function capitalFor(p) {
    if (p.tvl_usd >= 5e9) return 250;
    if (p.tvl_usd >= 1e9) return 150;
    if (p.tvl_usd >= 1e8) return 100;
    return 50;
  }

  function holdDaysFor(age) {
    if (age === null || age === undefined) return 30;
    if (age < 180) return 60;
    if (age < 365) return 45;
    return 30;
  }

  function actionFor(p, capital, chain) {
    var c = (p.category || '').toLowerCase();
    var name = p.name;
    if (c.indexOf('curator') >= 0 || c.indexOf('allocator') >= 0 || c.indexOf('yield aggregator') >= 0) return 'Deposit $' + capital + ' of USDC into a ' + name + ' vault on ' + chain + ' and keep the shares.';
    if (c.indexOf('lend') >= 0 || c.indexOf('cdp') >= 0 || c.indexOf('collateral') >= 0) return 'Supply $' + capital + ' of USDC to ' + name + ' on ' + chain + ' and keep the position open.';
    if (c.indexOf('dex') >= 0 || c.indexOf('yield') >= 0 || c.indexOf('leveraged farm') >= 0) return "Provide $" + capital + " of liquidity to " + name + "'s main pool on " + chain + ' and keep the position open.';
    if (c.indexOf('bridge') >= 0) return 'Bridge $' + capital + ' of USDC to ' + chain + ' through ' + name + ' and use the bridged funds in its app.';
    if (c.indexOf('staking') >= 0 || c.indexOf('restak') >= 0) return "Stake $" + capital + " of the chain's staking asset through " + name + ' and keep the receipt.';
    if (c.indexOf('perpetual') >= 0 || c.indexOf('derivative') >= 0) return 'Deposit $' + capital + ' of USDC as margin on ' + name + ' and open one small hedge.';
    if (c.indexOf('prediction') >= 0) return 'Fund $' + capital + ' and place one market position on ' + name + '.';
    if (c.indexOf('stable') >= 0) return 'Mint or deposit $' + capital + ' of the stable asset through ' + name + ' on ' + chain + '.';
    if (c.indexOf('rwa') >= 0) return "Mint $" + capital + " of the protocol's yield asset on " + chain + ' and hold it.';
    if (c.indexOf('insurance') >= 0) return 'Buy $' + capital + ' of cover from ' + name + ' on ' + chain + ' and keep the policy.';
    if (c.indexOf('basis') >= 0) return "Deposit $" + capital + " into " + name + "'s basis or delta-neutral vault on " + chain + ' and keep the position.';
    if (c.indexOf('chain') >= 0) return 'Bridge $' + capital + ' onto ' + name + ' and use one of its native apps.';
    return 'Deposit $' + capital + ' of USDC into ' + name + ' on ' + chain + ' and keep the position open.';
  }

  function farmSteps(p) {
    var chain = chainOf(p);
    var capital = capitalFor(p);
    var hold = holdDaysFor(p.age_days);
    var gas = capital >= 150 ? 8 : 4;
    return [
      { text: 'Use a fresh wallet that holds only the funds you plan to farm, and keep its seed phrase offline.', cost: 'under $3 of gas for the first transaction', time: '5 minutes' },
      { text: actionFor(p, capital, chain), cost: '$' + capital + ' of capital and about $' + gas + ' of gas', time: '15 minutes to set up' },
      { text: 'Make one qualifying action each week, such as a deposit, a borrow, a swap or a vote.', cost: 'about $2 of gas a week', time: '10 minutes a week' },
      { text: 'Hold the position for at least ' + hold + ' days so the activity is counted in more than one snapshot.', cost: 'the $' + capital + ' stays in the position', time: hold + ' days' },
      { text: "Before you withdraw, open the protocol's own points or rewards page and claim only from the link it publishes.", cost: 'no fee to check, and never pay to claim', time: '10 minutes' },
      { text: 'Write the wallet, the dates and every transaction in a farm log so you can repeat the position or unwind it.', cost: 'nothing but the log', time: '5 minutes' }
    ];
  }

  // ---------------------------------------------------------------- selection

  function compsOf(category) {
    for (var i = 0; i < DATA.comps.length; i++) {
      if (DATA.comps[i].category === (category || '')) return DATA.comps[i];
    }
    return null;
  }

  function maxImplied() {
    var m = 0;
    for (var i = 0; i < DATA.rows.length; i++) if (DATA.rows[i].implied_value_usd > m) m = DATA.rows[i].implied_value_usd;
    return m || 1;
  }

  var MAX_IMPLIED = maxImplied();

  function categories() {
    var seen = {};
    var out = [];
    DATA.rows.forEach(function (r) {
      var c = r.category || 'Other';
      if (!seen[c]) { seen[c] = 0; out.push(c); }
      seen[c]++;
    });
    out.sort(function (a, b) { return seen[b] - seen[a] || (a < b ? -1 : 1); });
    return out.map(function (c) { return { name: c, count: seen[c] }; });
  }

  function rows() {
    var q = state.q.trim().toLowerCase();
    return DATA.rows.filter(function (r) {
      if (state.category !== 'all' && (r.category || 'Other') !== state.category) return false;
      if (!q) return true;
      var hay = [r.name, r.slug, r.category, (r.chains || []).join(' ')].join(' ').toLowerCase();
      return hay.indexOf(q) >= 0;
    });
  }

  function sortedRows(list) {
    var key = state.sort;
    return list.slice().sort(function (a, b) {
      var av, bv;
      if (key === 'name') { av = a.name.toLowerCase(); bv = b.name.toLowerCase(); }
      else if (key === 'tvl') { av = a.tvl_usd; bv = b.tvl_usd; }
      else if (key === 'fdv') { av = a.fdv_if_launched_usd; bv = b.fdv_if_launched_usd; }
      else if (key === 'odds') { av = a.launch_odds; bv = b.launch_odds; }
      else if (key === 'growth') { av = a.change_7d === null ? -Infinity : a.change_7d; bv = b.change_7d === null ? -Infinity : b.change_7d; }
      else { av = a.implied_value_usd; bv = b.implied_value_usd; }
      if (av < bv) return -state.dir;
      if (av > bv) return state.dir;
      return a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0;
    });
  }

  // ---------------------------------------------------------------- hash

  function readHash() {
    var hash = window.location.hash.replace(/^#/, '');
    if (!hash) return;
    var params = new URLSearchParams(hash);
    if (params.get('q')) state.q = params.get('q');
    if (params.get('p')) state.selected = params.get('p');
    if (params.get('category')) state.category = params.get('category');
    if (params.get('tab')) state.tab = params.get('tab');
    if (params.get('sort')) state.sort = params.get('sort');
    if (params.get('page') === '1') state.page = true;
  }

  function writeHash() {
    var params = new URLSearchParams();
    if (state.q) params.set('q', state.q);
    if (state.category !== 'all') params.set('category', state.category);
    if (state.tab !== 'board') params.set('tab', state.tab);
    if (state.sort !== 'implied') params.set('sort', state.sort);
    if (state.selected) params.set('p', state.selected);
    if (state.page) params.set('page', '1');
    var next = params.toString();
    if (next) window.history.replaceState(null, '', '#' + next);
    else window.history.replaceState(null, '', window.location.pathname + window.location.search);
  }

  // ---------------------------------------------------------------- header + hero

  function header() {
    return el('header', { class: 'top' },
      el('div', { class: 'brand' }, el('span', { class: 'mark' }), el('span', { class: 'brand-name', text: 'Token Radar' })),
      el('div', { class: 'top-meta' },
        el('span', { text: 'Snapshot ' + DATA.as_of }),
        el('span', { class: 'sep' }),
        el('span', { text: 'DefiLlama protocol index' }),
        el('span', { class: 'sep' }),
        el('span', { class: 'mono', text: DATA.model_version })
      )
    );
  }

  function hero() {
    return el('section', { class: 'hero' },
      el('div', null,
        el('div', { class: 'eyebrow', text: 'Pre-token watchlist' }),
        el('h1', { text: DATA.board_size + ' protocols with no token, ranked by what their launch would be worth' }),
        el('p', { class: 'lede' },
          'Each row is a protocol that records no token, is not a wrapped, staked or bridged product of one that trades, and clears ',
          el('b', { text: fmtUsd(DATA.floor_usd) }),
          ' of TVL. The rank is an ',
          el('b', { text: 'expected value' }),
          ': what the launch would be worth if it happened, multiplied by the odds it happens at all. It is a model, not a promise.'
        )
      ),
      el('dl', { class: 'figures' },
        el('div', { class: 'figure' }, el('dt', { text: 'Watchlist covered' }), el('dd', null, String(DATA.watchlist_size), el('small', { text: ' / ' + DATA.watchlist_size }))),
        el('div', { class: 'figure' }, el('dt', { text: 'Rows scored' }), el('dd', { text: String(DATA.board_size) })),
        el('div', { class: 'figure' }, el('dt', { text: 'Below the floor' }), el('dd', { text: String(DATA.early_size) })),
        el('div', { class: 'figure' }, el('dt', { text: 'Live tokens set aside' }), el('dd', { text: String(DATA.live_size) }))
      )
    );
  }

  function methodStrip() {
    var m = DATA.model;
    return el('section', { class: 'method' },
      el('div', { class: 'method-step', 'data-n': '01' },
        el('h4', { text: 'Worth if launched' }),
        el('p', null, 'TVL times the median market-cap-to-TVL ratio of the protocols in the same category that ', el('b', { text: 'already trade a token' }), '. A category with fewer than ' + m.min_peers + ' tokenized peers is too thin for its own median, so the whole snapshot\u2019s stands in.')
      ),
      el('div', { class: 'method-step', 'data-n': '02' },
        el('h4', { text: 'Launch odds' }),
        el('p', null, 'The category\u2019s own tokenization rate, smoothed, then moved by age, seven-day growth and whether the protocol is already an issued asset. A category where three in four protocols tokenize outranks one where one in eight does.')
      ),
      el('div', { class: 'method-step', 'data-n': '03' },
        el('h4', { text: 'Implied value' }),
        el('p', null, 'The two multiplied. ', el('code', { text: 'implied = TVL \u00d7 peer multiple \u00d7 launch odds' }), '. No protocol name is special-cased and no row is hand-picked: one function scores every row.')
      )
    );
  }

  // ---------------------------------------------------------------- controls

  function controls() {
    var cats = categories();
    var select = el('select', { 'aria-label': 'Filter by category', onchange: function (e) { state.category = e.target.value; writeHash(); render(); } });
    select.appendChild(el('option', { value: 'all', text: 'All categories (' + DATA.rows.length + ')' }));
    cats.forEach(function (c) {
      var opt = el('option', { value: c.name, text: c.name + ' (' + c.count + ')' });
      if (state.category === c.name) opt.selected = true;
      select.appendChild(opt);
    });

    var search = el('input', {
      type: 'search', placeholder: 'Search protocol, category or chain', value: state.q,
      'aria-label': 'Search protocols',
      oninput: function (e) { state.q = e.target.value; writeHash(); renderBoardOnly(); }
    });

    function tab(key, label) {
      return el('button', {
        class: 'tab', type: 'button', role: 'tab',
        'aria-selected': state.tab === key ? 'true' : 'false',
        text: label,
        onclick: function () { state.tab = key; writeHash(); render(); }
      });
    }

    return el('section', { class: 'controls' },
      el('div', { class: 'tabs', role: 'tablist' },
        tab('board', 'Pre-token board'),
        tab('live', 'Live tokens'),
        tab('method', 'Method')
      ),
      state.tab === 'board' ? el('div', { class: 'field' }, el('label', { for: 'q', text: 'Search' }), search) : null,
      state.tab === 'board' ? el('div', { class: 'field' }, el('label', { for: 'cat', text: 'Category' }), select) : null,
      el('div', { class: 'count', id: 'count' })
    );
  }

  // ---------------------------------------------------------------- board

  function sortHeader(key, label, right) {
    var active = state.sort === key;
    return el('th', { scope: 'col', class: right ? 'r' : null },
      el('button', {
        type: 'button',
        'data-active': active ? 'true' : 'false',
        onclick: function () {
          if (state.sort === key) state.dir = -state.dir;
          else { state.sort = key; state.dir = key === 'name' ? 1 : -1; }
          writeHash(); render();
        }
      }, label, el('span', { class: 'arrow', text: active ? (state.dir === -1 ? '\u2193' : '\u2191') : '\u2195' }))
    );
  }

  function rowNode(r) {
    var cat = r.category || 'Other';
    var comps = compsOf(cat);
    var sub = [el('span', { class: 'chip cat', title: cat, text: cat })];
    if (comps) {
      sub.push(el('span', { class: 'chip' + (r.peer_source === 'snapshot' ? ' warn' : ''), title: r.peer_source === 'snapshot' ? 'Too few peers in this category: the snapshot median is used' : 'Median market-cap-to-TVL of this category\u2019s tokenized peers', text: r.peer_multiple.toFixed(2) + '\u00d7' }));
    }
    if (r.chains && r.chains.length) sub.push(el('span', { class: 'chain', text: r.chains.slice(0, 2).join(' \u00b7 ') }));

    return el('tr', {
      tabindex: '0',
      onclick: function () { openDetail(r.slug); },
      onkeydown: function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openDetail(r.slug); } }
    },
      el('td', { class: 'rank' + (r.rank <= 3 ? ' top' : ''), text: String(r.rank) }),
      el('td', { class: 'proto' },
        el('div', { class: 'name', text: r.name }),
        el('div', { class: 'sub' }, sub)
      ),
      el('td', { class: 'r num' }, fmtUsd(r.tvl_usd),
        el('div', { class: 'sub-value ' + (r.change_7d === null ? '' : r.change_7d >= 0 ? 'pos' : 'neg'), text: fmtPct(r.change_7d) })),
      el('td', { class: 'r' },
        el('div', { class: 'value', text: fmtUsd(r.fdv_if_launched_usd) }),
        el('div', { class: 'sub-value', text: 'if it launched' })
      ),
      el('td', { class: 'r' },
        el('div', { class: 'bar-cell' },
          el('span', { class: 'cap', text: fmtOdds(r.launch_odds) }),
          bar(r.launch_odds, 'odds')
        )
      ),
      el('td', { class: 'r' },
        el('div', { class: 'bar-cell' },
          el('span', { class: 'value big', text: fmtUsd(r.implied_value_usd) }),
          bar(r.implied_value_usd / MAX_IMPLIED)
        )
      )
    );
  }

  function boardTable() {
    var list = sortedRows(rows());
    var tbody = el('tbody');
    list.forEach(function (r) { tbody.appendChild(rowNode(r)); });

    return el('div', { class: 'board-wrap' },
      el('table', { class: 'board' },
        el('colgroup', null,
          el('col', { class: 'c-rank' }),
          el('col', { class: 'c-proto' }),
          el('col', { class: 'c-tvl' }),
          el('col', { class: 'c-worth' }),
          el('col', { class: 'c-odds' }),
          el('col', { class: 'c-implied' })
        ),
        el('caption', null,
          'Pre-token protocols, strongest expected launch value first. ',
          'Click any row for its decomposition, the peer evidence behind it and a farm plan.'
        ),
        el('thead', null, el('tr', null,
          sortHeader('implied', 'Rank'),
          sortHeader('name', 'Protocol'),
          sortHeader('tvl', 'TVL', true),
          sortHeader('fdv', 'Worth if launched', true),
          sortHeader('odds', 'Launch odds', true),
          sortHeader('implied', 'Implied value', true)
        )),
        tbody
      )
    );
  }

  function liveTable() {
    var tbody = el('tbody');
    DATA.live.forEach(function (r) {
      tbody.appendChild(el('tr', null,
        el('td', { class: 'rank', text: 'live' }),
        el('td', { class: 'proto' },
          el('div', { class: 'name', text: r.name }),
          el('div', { class: 'sub' },
            el('span', { class: 'chip cat', title: r.category || 'Other', text: r.category || 'Other' }),
            el('span', { class: 'chain', text: (r.chains && r.chains.length ? r.chains.slice(0, 2).join(' \u00b7 ') : 'an unnamed chain') })
          )
        ),
        el('td', { class: 'r num' }, fmtUsd(r.tvl_usd),
          el('div', { class: 'sub-value ' + (r.change_7d === null ? '' : r.change_7d >= 0 ? 'pos' : 'neg'), text: fmtPct(r.change_7d) })),
        el('td', { class: 'r' }, el('div', { class: 'value', text: fmtUsd(r.mcap_usd) }), el('div', { class: 'sub-value', text: 'market cap' })),
        el('td', { class: 'r' }, el('span', { class: 'chip', text: 'already trades' })),
        el('td', { class: 'r' }, el('span', { class: 'chip', text: r.mcap_usd && r.tvl_usd ? (r.mcap_usd / r.tvl_usd).toFixed(2) + '\u00d7 TVL' : 'n/a' }))
      ));
    });
    return el('div', { class: 'board-wrap' },
      el('table', { class: 'board' },
        el('caption', { text: 'Token live: these protocols already trade, so their market cap is a fact, not a model. They are set aside from the pre-token ranking, and they are where the peer multiples come from.' }),
        el('thead', null, el('tr', null,
          el('th', { scope: 'col', text: 'Status' }),
          el('th', { scope: 'col', text: 'Protocol' }),
          el('th', { scope: 'col', class: 'r', text: 'TVL' }),
          el('th', { scope: 'col', class: 'r', text: 'Market cap' }),
          el('th', { scope: 'col', class: 'r', text: 'Token' }),
          el('th', { scope: 'col', class: 'r', text: 'Multiple' })
        )),
        tbody
      )
    );
  }

  // ---------------------------------------------------------------- method page

  function methodPage() {
    var m = DATA.model;
    var table = el('table', { class: 'peers' },
      el('thead', null, el('tr', null,
        el('th', { text: 'Category' }),
        el('th', { class: 'r', text: 'Protocols' }),
        el('th', { class: 'r', text: 'Tokenized' }),
        el('th', { class: 'r', text: 'Rate' }),
        el('th', { class: 'r', text: 'Peers' }),
        el('th', { class: 'r', text: 'Multiple' }),
        el('th', { text: 'Source' })
      ))
    );
    var tbody = el('tbody');
    DATA.comps.forEach(function (c) {
      tbody.appendChild(el('tr', null,
        el('td', { text: c.category || 'Other' }),
        el('td', { class: 'r mono', text: String(c.total) }),
        el('td', { class: 'r mono', text: String(c.tokenized) }),
        el('td', { class: 'r mono', text: (c.tokenized / c.total * 100).toFixed(0) + '%' }),
        el('td', { class: 'r mono', text: String(c.peers) }),
        el('td', { class: 'r mono', text: c.multiple.toFixed(3) + '\u00d7' }),
        el('td', null, el('span', { class: 'chip' + (c.source === 'snapshot' ? ' warn' : ''), text: c.source === 'category' ? 'own median' : 'snapshot median' }))
      ));
    });
    table.appendChild(tbody);

    return el('section', { class: 'method-page' },
      el('h2', { text: 'The model, stated in full' }),
      el('p', null, 'Every row is scored by one function of the snapshot\u2019s own figures. Nothing is hand-picked and no protocol name is special-cased, so a reader can recompute any row from the numbers the page shows.'),
      el('div', { class: 'formula', text:
        'peer multiple  = median( mcap_usd / tvl_usd )  over tokenized peers in the category\n' +
        '                 (fewer than ' + m.min_peers + ' peers: the whole snapshot\u2019s median)\n' +
        'worth if launched = tvl_usd \u00d7 peer multiple\n' +
        'base rate      = (tokenized + ' + m.smoothing + ') / (total + ' + (2 * m.smoothing) + ')\n' +
        'age factor     = ' + m.age_fresh_factor + ' under ' + m.age_fresh_days + 'd, ' + m.age_stale_factor + ' over ' + m.age_stale_days + 'd, else 1\n' +
        'growth factor  = ' + m.growth_fast_factor + ' above ' + m.growth_fast_pct + '%, ' + m.growth_slow_factor + ' below ' + m.growth_slow_pct + '%, else 1\n' +
        'asset factor   = ' + m.asset_factor + ' when the protocol is already an issued asset, else 1\n' +
        'launch odds    = clamp(base rate \u00d7 age \u00d7 growth \u00d7 asset, ' + m.odds_floor + ', ' + m.odds_ceiling + ')\n' +
        'implied value  = worth if launched \u00d7 launch odds'
      }),
      el('h2', { text: 'Why peers rather than a flat multiple' }),
      el('p', null, 'A flat TVL multiple says every protocol is worth the same fraction of its TVL. The snapshot itself says otherwise: in it, tokenized lending protocols trade at a median of about 0.13\u00d7 TVL while tokenized basis-trading protocols trade near 0.65\u00d7. Using each category\u2019s own observed multiple keeps the model honest to what the market actually pays for that kind of business, and naming the peer count keeps it honest about how thin the evidence is.'),
      el('h2', { text: 'Why odds, not just size' }),
      el('p', null, 'Ranking by TVL alone puts the largest protocols first, which is backwards for a farmer deciding where to spend time: the largest protocols are usually the ones that have deliberately stayed tokenless. The snapshot carries the base rate for free \u2014 of the 39 risk curators in it, 5 trade a token; of the 99 DEXs, 73 do \u2014 so the model uses that rate and lets a smaller protocol in a category that almost always tokenizes outrank a giant that probably never will.'),
      el('h2', { text: 'What is deliberately excluded' }),
      el('p', null, 'Bridges, canonical bridges, liquid staking and restaking receipts, restaked BTC and centralized exchanges are left out: each is a claim on an asset that already trades, not a protocol waiting on a launch of its own. So is any protocol whose name carries a wrapped or staked product, or ends in a version marker. A stablecoin is already a token, so a stablecoin category, or a CDP named as a bare ticker, has its odds cut to a tenth rather than being ranked as a launch.'),
      el('h2', { text: 'Every category\u2019s evidence' }),
      el('p', { class: 'dim', text: 'The table the model reads. Peers are tokenized protocols with a market cap in the snapshot; a category under ' + m.min_peers + ' peers falls back to the snapshot median and is marked so.' }),
      table,
      el('div', { class: 'note' },
        el('b', { text: 'This is an estimate, not a price. ' }),
        'The snapshot is one frozen DefiLlama fetch dated ' + DATA.as_of + '. It carries no ranking, no implied value and no farm plan: those are this entry\u2019s work, derived only from the fields it does carry. A real launch price depends on supply, float, market conditions and decisions no snapshot records.'
      )
    );
  }

  // ---------------------------------------------------------------- detail

  function detailNode(row) {
    var cat = row.category || 'Other';
    var comps = compsOf(cat);
    var steps = farmSteps(row);
    var m = DATA.model;

    var wf = el('div', { class: 'waterfall' },
      el('div', { class: 'wf-row' },
        el('div', { class: 'k' }, 'TVL today, from the snapshot'),
        el('div', { class: 'v', text: fmtUsd(row.tvl_usd) }),
        el('div', { class: 'f', text: fmtPct(row.change_7d) })
      ),
      el('div', { class: 'wf-row factor' },
        el('div', { class: 'k' }, 'Peer multiple: ', el('b', { text: cat }), row.peer_source === 'category' ? ' \u2014 this category\u2019s own median' : ' \u2014 the snapshot median, too few peers here'),
        el('div', { class: 'v', text: row.peer_multiple.toFixed(3) + '\u00d7' }),
        el('div', { class: 'f', text: row.peer_count + (row.peer_count === 1 ? ' peer' : ' peers') })
      ),
      el('div', { class: 'wf-row' },
        el('div', { class: 'k' }, 'Worth if it launched'),
        el('div', { class: 'v', text: fmtUsd(row.fdv_if_launched_usd) }),
        el('div', { class: 'f', text: '' })
      ),
      el('div', { class: 'wf-row factor' },
        el('div', { class: 'k' }, 'Launch odds, from the category\u2019s tokenization rate and this protocol\u2019s age, growth and asset status'),
        el('div', { class: 'v', text: fmtOdds(row.launch_odds) }),
        el('div', { class: 'f', text: '' })
      ),
      el('div', { class: 'wf-row total' },
        el('div', { class: 'k' }, el('b', { text: 'Implied value' })),
        el('div', { class: 'v', text: fmtUsd(row.implied_value_usd) }),
        el('div', { class: 'f', text: 'rank ' + row.rank })
      )
    );

    var peerTable = null;
    if (comps) {
      peerTable = el('div', null,
        el('p', { class: 'muted', style: 'margin-bottom:12px;font-size:13.5px' },
          comps.tokenized + ' of the ' + comps.total + ' protocols in ' + (comps.category || 'this category') + ' trade a token (' + (comps.tokenized / comps.total * 100).toFixed(0) + '%). ' +
          (comps.source === 'category'
            ? 'Their median market cap is ' + comps.multiple.toFixed(3) + '\u00d7 TVL, and that is the multiple this row uses.'
            : 'Only ' + comps.peers + (comps.peers === 1 ? ' carries' : ' carry') + ' a market cap, under the ' + m.min_peers + ' this model needs for its own median, so the snapshot median of ' + comps.multiple.toFixed(3) + '\u00d7 stands in.')
        )
      );
    }

    return el('div', { class: 'detail-body' },
      el('div', { class: 'detail-head' },
        el('div', null,
          el('div', { class: 'kicker', text: 'RANK ' + row.rank + ' OF ' + DATA.board_size }),
          el('h2', { id: 'detail-title', text: row.name }),
          el('p', { class: 'sub' }, cat + ' \u00b7 ' + (row.chains && row.chains.length ? (row.chains.length > 3 ? row.chains.slice(0, 3).join(', ') + ' +' + (row.chains.length - 3) + ' more' : row.chains.join(', ')) : 'an unnamed chain') + ' \u00b7 listed ' + (row.listed_at || 'unknown') + ' \u00b7 ' + fmtAge(row.age_days) + ' with no token')
        ),
        el('button', { class: 'close', type: 'button', 'aria-label': 'Close details', text: 'Close', onclick: function () { closeDetail(); } })
      ),
      el('div', { class: 'headline-value' },
        el('div', { class: 'big', text: fmtUsd(row.implied_value_usd) }),
        el('div', { class: 'label', text: 'expected value of this protocol\u2019s launch: what it would be worth if it launched, times the odds it does' })
      ),
      el('section', { class: 'section' },
        el('h3', { text: 'How this number was made' }),
        wf
      ),
      el('section', { class: 'section' },
        el('h3', { text: 'The peer evidence' }),
        peerTable,
        el('p', { class: 'note' },
          el('b', { text: 'Read the odds before the value. ' }),
          row.asset_factor < 1
            ? 'This protocol looks like an already-issued asset rather than a pending launch, so its odds are cut to a tenth of its category\u2019s rate. '
            : '',
          row.launch_odds < 0.25
            ? 'Few of its peers ever tokenized, so a large worth-if-launched figure is still a long shot.'
            : 'Its category tokenizes often enough that the launch is a real possibility, not a lottery ticket.'
        )
      ),
      el('section', { class: 'section' },
        el('h3', { text: 'Farm plan' }),
        el('ol', { class: 'steps' }, steps.map(function (s) {
          return el('li', null, s.text, el('span', { class: 'cost', text: 'Cost: ' + s.cost + ' \u00b7 Time: ' + s.time }));
        }))
      ),
      el('section', { class: 'section' },
        el('h3', { text: 'What would change this rank' }),
        el('p', { class: 'muted', style: 'font-size:13.5px' },
          'The rank moves with the snapshot, not with opinion. A ' + (row.change_7d !== null && row.change_7d >= 0 ? 'fall' : 'rise') + ' in TVL of about ' +
          Math.round(100 / Math.max(row.launch_odds, 0.02)) + '% would move the implied value by the same share. A peer in this category launching at a different multiple resets the multiple for every row here. And if this protocol launches, it leaves the board entirely and joins the live-token set, where its market cap becomes a fact rather than a model.'
        )
      )
    );
  }

  var dialog = el('dialog', { class: 'detail', id: 'detail', 'aria-labelledby': 'detail-title' });
  dialog.addEventListener('close', function () { state.selected = null; state.page = false; writeHash(); });

  function openDetail(slug) {
    var row = findRow(slug);
    if (!row) return;
    state.selected = slug;
    writeHash();
    dialog.textContent = '';
    dialog.appendChild(el('div', { class: 'detail-scroll' }, detailNode(row)));
    if (typeof dialog.showModal === 'function') {
      if (!dialog.open) dialog.showModal();
    } else {
      dialog.setAttribute('open', '');
    }
  }

  function closeDetail() {
    state.selected = null;
    state.page = false;
    writeHash();
    if (dialog.open) dialog.close();
    else render();
  }

  function findRow(slug) {
    for (var i = 0; i < DATA.rows.length; i++) if (DATA.rows[i].slug === slug) return DATA.rows[i];
    return null;
  }

  function detailPage(row) {
    return el('section', { class: 'detail-page' },
      el('a', { class: 'back', href: '#', text: '\u2190 Back to the board', onclick: function (e) { e.preventDefault(); closeDetail(); } }),
      detailNode(row)
    );
  }

  // ---------------------------------------------------------------- render

  var countNode = null;

  function setCount() {
    var node = document.getElementById('count');
    if (!node) return;
    if (state.tab !== 'board') { node.textContent = ''; return; }
    var list = rows();
    node.textContent = list.length + ' of ' + DATA.rows.length + ' rows';
  }

  function renderBoardOnly() {
    var wrap = document.getElementById('board-table');
    if (!wrap) { render(); return; }
    wrap.textContent = '';
    wrap.appendChild(boardTable());
    setCount();
  }

  function render() {
    app.textContent = '';
    var shell = el('div', { class: 'shell' });
    shell.appendChild(header());

    if (state.selected && state.page) {
      var row = findRow(state.selected);
      if (row) shell.appendChild(detailPage(row));
    } else {
      shell.appendChild(hero());
      shell.appendChild(controls());
      if (state.tab === 'board') {
        shell.appendChild(el('div', { id: 'board-table' }, boardTable()));
        shell.appendChild(methodStrip());
      } else if (state.tab === 'live') {
        shell.appendChild(liveTable());
      } else {
        shell.appendChild(methodPage());
      }
      shell.appendChild(el('footer', { class: 'foot' },
        el('span', { text: 'Snapshot ' + DATA.as_of + ' \u00b7 ' + DATA.source.split(':')[0] }),
        el('span', { text: DATA.model_version + ' \u00b7 ' + DATA.board_size + ' rows \u00b7 expected value, not a price' })
      ));
    }

    app.appendChild(shell);
    app.setAttribute('aria-busy', 'false');
    setCount();

    if (!dialog.isConnected) document.body.appendChild(dialog);
    if (state.selected && !state.page) openDetail(state.selected);
  }

  readHash();
  render();

  window.addEventListener('hashchange', function () {
    readHash();
    render();
  });
  window.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && dialog.open) dialog.close();
  });
})();
