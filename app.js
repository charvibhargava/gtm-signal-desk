// GTM signal desk: the screen.
//
// This file only shows things. Every number comes from engine.js, so the maths
// can be tested without a browser. The order below is:
//   1. Small helpers      5. The four pages
//   2. State              6. The sales chart
//   3. The numbers        7. Clicks and typing
//   4. Shared pieces      8. Loading the files
{
  // ---------------------------------------------------------------- 1. Helpers
  const E = window.GtmEngine;
  const $ = (id) => document.getElementById(id);

  // Names come from CSV files, so they are escaped before they reach the page.
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const money = (n) => '$' + (n >= 1e6 ? (n / 1e6).toFixed(1) + 'M' : n >= 1e4 ? +(n / 1e3).toFixed(1) + 'K' : Math.round(n).toLocaleString('en-US'));
  const pct = (n) => Math.round(n * 100) + '%';
  const plural = (n, one, many = one + 's') => n.toLocaleString('en-US') + ' ' + (n === 1 ? one : many);
  const date = (d) => new Date(d * 86400000).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
  const ago = (n) => (n === 0 ? 'today' : n === 1 ? 'yesterday' : n + ' days ago');
  const repName = (o) => (o === 'Unassigned' ? 'No rep yet' : o);
  const share = (part, whole) => (whole ? Math.min(100, (part / whole) * 100) : 0).toFixed(1);

  // The columns each CSV file needs. Used to check files that people upload.
  const FILES = {
    accounts: ['account_id', 'name', 'website', 'segment', 'region', 'rooms', 'software', 'source', 'created_on'],
    signals: ['account_id', 'date', 'type'],
    activities: ['account_id', 'date', 'type'],
    deals: ['deal_id', 'account_id', 'stage', 'value', 'source', 'opened_on', 'closed_on', 'expected_close', 'last_activity', 'next_step_on', 'lost_reason'],
    campaigns: ['source', 'month', 'spend', 'leads'],
  };

  // Plain words for the engine's own terms.
  const PAGES = { overview: 'Overview', accounts: 'Accounts', sources: 'Lead sources', how: 'How it works' };
  const PRIORITY = { A: 'High', B: 'Medium', C: 'Low' };
  const PARTS = { fit: ['Good match for us', 'Type of hotel, size and booking software'], intent: ['Interest shown', 'Recent signs of buying, fading with time'], engagement: ['Talking with us', 'Replies, calls and meetings'] };
  const CONTACT = { meeting: 'Meeting', email_reply: 'They replied', call: 'Call', email_sent: 'Email sent' };
  const NEXT_STEP = [
    [/^No next step/, 'Agree a date for the next call.'],
    [/^Next step/, 'Do the planned next step, or set a new date.'],
    [/^Quiet/, 'Call them. Another email is easy to miss.'],
    [/^Expected/, 'Ask if their timing has changed, then update the close date.'],
  ];

  // ------------------------------------------------------------------ 2. State
  const KEY = 'gtm-signal-desk-2';
  let config, desk, history, sample;
  let own = false; // true while someone is looking at their own files
  let state = { rep: 'All', q: '', show: 'todo', shown: 12, metric: 'share', chart: 'plan', allDeals: '', done: {}, weights: null, tiers: null };

  // Remember what was marked done and the score settings, in this browser only.
  function save() {
    if (own) return;
    try { localStorage.setItem(KEY, JSON.stringify({ done: state.done, weights: state.weights, tiers: state.tiers })); } catch { /* private browsing */ }
  }
  const changedScore = () => JSON.stringify([state.weights, state.tiers]) !== JSON.stringify([config.weights, config.tiers]);

  // ------------------------------------------------------------ 3. The numbers
  let now; // the latest result of model(), used by the clicks below
  function model() {
    const asOf = E.toDay(config.asOf);
    const quarter = E.quarter(desk.deals, config, state.rep);
    const accounts = E.queue(desk.accounts, config, state.weights, state.tiers)
      .filter((x) => state.rep === 'All' || x.account.owner === state.rep)
      .map((x) => {
        const waiting = x.status === 'Late' || x.status === 'Due';
        const done = waiting && !!state.done[x.account.id];
        return { ...x, id: x.account.id, due: waiting && !done, done, over: x.status === 'Late' ? x.daysWaiting - config.responseDays[x.tier] : 0 };
      });
    const risky = quarter.open.map((d) => ({ d, id: d.id, why: E.risks(d, config) })).filter((x) => x.why.length);
    const stalled = risky.filter((x) => !state.done[x.id]).sort((a, b) => b.d.value - a.d.value);
    const todo = accounts.filter((x) => x.due);
    return {
      asOf, q: quarter, accounts, todo, stalled,
      late: todo.filter((x) => x.over).length,
      handled: risky.length - stalled.length,
      stalledValue: stalled.reduce((t, x) => t + x.d.value, 0),
    };
  }

  // Groups an account's signals by type, strongest first, so three pricing
  // visits read as one line instead of three.
  const REPEATS = ['pricing_visit', 'guide_download', 'demo_request'];
  function groups(x) {
    const by = new Map();
    for (const s of x.parts.signals) {
      const r = by.get(s.type) || { type: s.type, label: config.signals[s.type].label, n: 0, last: 0, worth: 0 };
      r.n++; r.last = Math.max(r.last, s.day); r.worth += s.worth;
      by.set(s.type, r);
    }
    return [...by.values()].sort((a, b) => b.worth - a.worth);
  }
  const reasons = (x, asOf) => groups(x).map((r) => `${r.label}${r.n > 1 && REPEATS.includes(r.type) ? ` ${r.n} times, most recently` : ','} ${ago(asOf - r.last)}`);

  function sourceRows() {
    const rows = E.channels(desk.deals, desk.campaigns).sort((a, b) => b.spend - a.spend);
    const spend = rows.reduce((t, r) => t + r.spend, 0) || 1, sales = rows.reduce((t, r) => t + r.wonValue, 0) || 1;
    return rows.map((r) => ({ ...r, spendShare: r.spend / spend, salesShare: r.wonValue / sales }));
  }

  // ---------------------------------------------------------- 4. Shared pieces
  const card = (html, attrs = '') => `<section class="card"${attrs}>${html}</section>`;
  const track = (part, whole, mark, cls = '') => `<span class="track ${cls}"><i style="width:${share(part, whole)}%"></i>${mark === undefined ? '' : `<em style="left:${share(mark, whole)}%"></em>`}</span>`;
  const bars = (rows) => `<div class="bars">${rows.map(([name, part, whole, text, mark]) => `<div><span>${name}</span>${track(part, whole, mark)}<span class="val">${text}</span></div>`).join('')}</div>`;
  const choices = (key, options) => `<div class="seg" role="group">${Object.entries(options).map(([v, text]) => `<button type="button" data-set="${key}:${v}" aria-pressed="${state[key] === v}">${text}</button>`).join('')}</div>`;
  const status = (x) => (x.due && x.over ? `<span class="chip bad">Overdue by ${plural(x.over, 'day')}</span>` : x.due ? '<span class="chip warn">Contact now</span>' : x.status === 'Watch' ? '<span class="chip">Watching</span>' : '<span class="chip good">Contacted</span>');

  function stalledTable(m) {
    const more = m.stalled.length > 5 ? `<button type="button" class="btn" data-set="allDeals:${state.allDeals ? '' : 1}">${state.allDeals ? 'Show fewer' : `Show all ${m.stalled.length}`}</button>` : '';
    const back = m.handled ? `<button type="button" class="btn" data-back>Bring back ${plural(m.handled, 'handled deal')}</button>` : '';
    const rows = m.stalled.slice(0, state.allDeals ? undefined : 5).map((x) => `<tr>
      <td><button type="button" class="name" data-deal="${esc(x.id)}">${esc(x.d.account.name)}</button><small>${esc(x.d.stage)}</small></td>
      <td>${esc(repName(x.d.owner))}</td><td class="num">${money(x.d.value)}</td><td>${esc(x.why.join('. '))}</td>
      <td class="act"><button type="button" class="btn small" data-deal="${esc(x.id)}">See next step</button></td></tr>`).join('');
    return `${rows ? `<table class="stack"><thead><tr><th>Deal</th><th>Rep</th><th class="num">Value</th><th>What is wrong</th><th></th></tr></thead><tbody>${rows}</tbody></table>` : '<p>No stalled deals right now.</p>'}<div class="acts">${more}${back}</div>`;
  }

  // The side panel for one account: why, what to say, and where the score comes from.
  function accountPanel(x, m) {
    const a = x.account, top = groups(x)[0], last = a.activities[0];
    const line = top && x.tier !== 'C' ? config.signals[top.type].opener.replaceAll('{name}', a.name) : '';
    const strength = (v) => (v >= 70 ? 'Strong' : v >= 40 ? 'Fair' : 'Weak');
    return `<h2 id="p-name">${esc(a.name)}</h2>
      <p class="soft">${esc([a.segment, a.rooms === null ? '' : a.rooms + ' rooms', a.region].filter(Boolean).join(', '))}. Rep: ${esc(repName(a.owner))}</p><p>${status(x)}</p>
      <h3>Why contact them</h3><ul>${reasons(x, m.asOf).slice(0, 4).map((r) => `<li>${esc(r)}</li>`).join('') || '<li>No interest shown yet</li>'}</ul>
      <p class="soft">Last contact: ${last ? `${CONTACT[last.type]}, ${ago(m.asOf - last.day)}` : 'none yet'}</p>
      ${line ? `<h3>Suggested first message</h3><blockquote id="p-line">${esc(line)}</blockquote>` : ''}
      <div class="acts">${x.due ? `<button type="button" class="btn main" data-done="${esc(x.id)}">Mark as contacted</button>` : ''}${line ? '<button type="button" class="btn" data-copy>Copy message</button>' : ''}${x.done ? `<button type="button" class="btn" data-undo="${esc(x.id)}">Undo contacted</button>` : ''}</div>
      <h3>${PRIORITY[x.tier]} priority, ${Math.round(x.score)} out of 100</h3>${bars(Object.keys(PARTS).map((k) => [PARTS[k][0], x.parts[k], 100, strength(x.parts[k])]))}`;
  }
  function dealPanel(x, m) {
    const steps = [...new Set(x.why.map((w) => NEXT_STEP.find(([rule]) => rule.test(w))?.[1]).filter(Boolean))];
    return `<h2 id="p-name">${esc(x.d.account.name)}</h2><p class="soft">${money(x.d.value)} deal, ${esc(x.d.stage.toLowerCase())} stage. Rep: ${esc(repName(x.d.owner))}</p>
      <h3>What is wrong</h3><ul>${x.why.map((w) => `<li>${esc(w)}</li>`).join('')}</ul>
      <h3>Suggested next step</h3><ul>${steps.map((s) => `<li>${s}</li>`).join('')}</ul>
      <p class="soft">Opened ${date(x.d.opened)}.${x.d.lastActivity === null ? '' : ` Last activity ${ago(m.asOf - x.d.lastActivity)}.`}${x.d.expected === null ? '' : ` Expected to close ${date(x.d.expected)}.`}</p>
      <div class="acts"><button type="button" class="btn main" data-done="${esc(x.id)}">Mark as handled</button></div>`;
  }

  // -------------------------------------------------------------- 5. The pages
  function overview(m) {
    const { q } = m, short = q.target - q.forecastPast;
    const kpi = (name, value, text, extra, go) => `<${go ? `button type="button" data-go="${go}"` : 'div'} class="card kpi"><span>${name}</span><b>${value}</b><span class="soft">${text}</span>${extra}</${go ? 'button' : 'div'}>`;
    const first = [
      ...m.todo.slice(0, 2).map((x) => [`Contact ${esc(x.account.name)}`, reasons(x, m.asOf)[0], `data-account="${esc(x.id)}"`]),
      ...m.stalled.slice(0, 2).map((x) => [`Restart the ${esc(x.d.account.name)} deal`, `${money(x.d.value)}. ${x.why[0]}`, `data-deal="${esc(x.id)}"`]),
    ];
    const reps = Object.keys(config.targets).map((name) => {
      const r = E.quarter(desk.deals, config, name), gap = r.won - r.pace;
      return `<div><span><b>${esc(name)}</b> ${money(r.won)} of ${money(r.target)}</span>${track(r.won, r.target, r.pace)}<span class="soft">${money(Math.abs(gap))} ${gap < 0 ? 'behind' : 'ahead of'} plan</span></div>`;
    }).join('');
    const chart = '<svg id="plan" tabindex="0" role="img" aria-label="Sales so far against the plan. Use the left and right arrow keys to read each day."></svg>'
      + `<p class="soft">If every deal closed as often as its stage suggests, we would finish near ${money(q.forecast)}. Those odds are assumptions, so check them before promising that number.</p>`;
    return `<div class="kpis">
        ${kpi('Sold so far', money(q.won), `of ${money(q.target)} target`, track(q.won, q.target, q.pace))}
        ${kpi('Expected finish', money(q.forecastPast), `At the usual win rate, ${pct(q.winRate)}`, `<span class="chip ${short > 0 ? 'bad' : 'good'}">${short > 0 ? `${money(short)} short of target` : 'On course for target'}</span>`)}
        ${kpi('Accounts to contact', m.todo.length, 'They showed interest recently', `<span class="chip ${m.late ? 'bad' : 'good'}">${m.late} overdue</span>`, 'accounts')}
        ${kpi('Stalled deals', m.stalled.length, 'Open deals that need a push', `<span class="chip ${m.stalled.length ? 'warn' : 'good'}">${money(m.stalledValue)} at stake</span>`, 'stalled')}
      </div>
      <div class="two wide">${card(`<div class="head"><h2>${state.chart === 'plan' ? 'Sales against plan' : 'Sales by rep'}</h2>${choices('chart', { plan: 'Over time', reps: 'By rep' })}</div>${state.chart === 'plan' ? chart : `<div class="reps">${reps}<p class="soft">The small line marks where each rep should be today.</p></div>`}`)}
        ${card(`<h2>Do these first</h2><ul class="first">${first.map(([a, b, attr]) => `<li><button type="button" ${attr}><b>${a}</b><span>${esc(b)}</span></button></li>`).join('') || '<li>Nothing is waiting.</li>'}</ul>`)}</div>
      ${card(`<h2>Stalled deals</h2><p class="soft">Open deals with no next step, a late one, or a long silence. Largest first.</p>${stalledTable(m)}`, ' id="stalled"')}`;
  }

  function accounts(m) {
    const lists = { todo: m.todo, done: m.accounts.filter((x) => !x.due && x.status !== 'Watch'), all: m.accounts };
    const words = state.q.toLowerCase().trim();
    const found = lists[state.show].filter((x) => !words || [x.account.name, x.account.segment, x.account.region].join(' ').toLowerCase().includes(words));
    const rows = found.slice(0, state.shown).map((x) => `<tr>
      <td><button type="button" class="name" data-account="${esc(x.id)}">${esc(x.account.name)}</button><small>${esc([x.account.segment, x.account.region].filter(Boolean).join(', '))}</small></td>
      <td>${PRIORITY[x.tier]}<small>${Math.round(x.score)} out of 100</small></td><td>${esc(reasons(x, m.asOf)[0] || 'No interest shown yet')}</td>
      <td>${esc(repName(x.account.owner))}</td><td>${status(x)}</td></tr>`).join('');
    return card(`<div class="tools"><label class="search"><span class="hide">Search accounts</span><input id="q" type="search" placeholder="Search by name, type or region" value="${esc(state.q)}" autocomplete="off"></label>
      ${choices('show', { todo: `To contact (${lists.todo.length})`, done: `Contacted (${lists.done.length})`, all: `All (${lists.all.length})` })}</div>
      ${changedScore() ? '<p class="soft">Priorities use the score settings you changed. <button type="button" class="link" data-reset>Go back to the defaults</button></p>' : ''}
      <table class="stack"><thead><tr><th>Account</th><th>Priority</th><th>Why now</th><th>Rep</th><th>Status</th></tr></thead><tbody>${rows || '<tr><td colspan="5">Nothing here. Try another search or list.</td></tr>'}</tbody></table>
      ${found.length > state.shown ? `<button type="button" class="btn" data-more>Show more (${found.length - state.shown} left)</button>` : ''}
      <p class="soft">Most promising first. Accounts with an open deal, a win or a recent loss are left out.</p>`);
  }

  function sources() {
    const rows = sourceRows();
    if (!rows.length) return card('<p>There is no campaign or deal data yet.</p>');
    const max = (k) => Math.max(...rows.map((r) => r[k] || 0));
    const top = Math.max(max('spendShare'), max('salesShare')), first = rows[0];
    const line = (part, whole, text, cls) => track(part, whole, undefined, cls) + `<span class="val">${text}</span>`;
    const draw = {
      share: (r) => line(r.spendShare, top, `${pct(r.spendShare)} of spend`, 'mute') + line(r.salesShare, top, `${pct(r.salesShare)} of sales`),
      rate: (r) => line(r.winRate, max('winRate'), `${pct(r.winRate)} (${r.won} of ${r.won + r.lost})`),
      cost: (r) => line(r.costPerWin || 0, max('costPerWin'), r.costPerWin === null ? 'No customers yet' : money(r.costPerWin)),
    }[state.metric];
    const about = { share: 'What we pay for each source, next to the sales it brings.', rate: 'Out of the deals that finished, how many we won.', cost: 'Campaign spend divided by customers won. Shorter is better.' }[state.metric];
    const paid = rows.filter((r) => r.perDollar !== null).sort((a, b) => b.perDollar - a.perDollar), best = paid[0], worst = paid[paid.length - 1];
    const steps = E.funnel(desk.accounts, 'All'), lost = E.lostReasons(desk.deals), lostTotal = lost.reduce((t, r) => t + r.n, 0);
    const grid = E.winGrid(desk.deals), high = Math.max(0.01, ...grid.rows.flatMap((r) => r.cells.filter((c) => c.n >= 5).map((c) => c.rate)));
    return card(`<h2 class="big">${esc(first.source)} takes ${pct(first.spendShare)} of spend ${first.salesShare < first.spendShare ? 'but' : 'and'} brings ${pct(first.salesShare)} of sales</h2>
        ${choices('metric', { share: 'Spend and sales', rate: 'Win rate', cost: 'Cost per customer' })}<p class="soft">${about}</p>
        <div class="sources">${rows.map((r) => `<div><b>${esc(r.source)}</b><div class="pair">${draw(r)}</div></div>`).join('')}</div>
        ${paid.length > 1 ? `<p class="take"><b>In short:</b> each $1 spent on ${esc(best.source.toLowerCase())} brought in $${best.perDollar.toFixed(2)}. On ${esc(worst.source.toLowerCase())} it brought in $${worst.perDollar.toFixed(2)}.</p>` : ''}
        <p class="soft">For the whole team. Spend is campaign cost only, without salaries.</p>`)
      + `<div class="two">${card(`<h2>Where accounts drop out</h2><p class="soft">How many accounts reached each step</p>${bars(steps.map((s, i) => [s.name, s.count, steps[0].count, `${s.count}${i ? ` (${pct(steps[i - 1].count ? s.count / steps[i - 1].count : 0)})` : ''}`]))}<p class="soft">In brackets: the share that came from the step before.</p>`)}
        ${card(`<h2>Why deals are lost</h2><p class="soft">${plural(lostTotal, 'lost deal')}, by the reason the rep gave</p>${lost.length ? bars(lost.map((r) => [esc(r.reason), r.n, lost[0].n, `${r.n} (${pct(r.n / lostTotal)})`])) : '<p>No lost deals.</p>'}`)}</div>`
      + card(`<h2>Where we win</h2><p class="soft">Win rate by type of hotel and source. The number of finished deals is in brackets. Fewer than 5 is too few to judge, so those are grey.</p>
        <div class="scroll"><table class="heat"><thead><tr><th></th>${grid.sources.map((s) => `<th scope="col">${esc(s)}</th>`).join('')}</tr></thead><tbody>${grid.rows.map((r) => `<tr><th scope="row">${esc(r.segment)}</th>${r.cells.map((c) => (c.n >= 5 ? `<td style="--p:${((c.rate / high) * 45).toFixed(0)}%">${pct(c.rate)} (${c.n})</td>` : `<td class="few">${c.n ? `${pct(c.rate)} (${c.n})` : 'None'}</td>`)).join('')}</tr>`).join('')}</tbody></table></div>`);
  }

  // Tests the score on deals that already finished. Redrawn when a slider moves.
  function scoreCheck() {
    const b = E.backtest(history, state.weights, state.tiers), t = b.tiers;
    const list = (w, tiers) => E.queue(desk.accounts, config, w, tiers);
    const today = list(state.weights, state.tiers), count = (k) => today.filter((x) => x.tier === k).length;
    const high = (rows) => new Set(rows.filter((x) => x.tier === 'A').map((x) => x.account.id));
    const a = high(today), before = high(list(config.weights, config.tiers));
    const joined = [...a].filter((id) => !before.has(id)).length, left = [...before].filter((id) => !a.has(id)).length;
    const title = !t.A.n || !t.B.n ? 'Too few deals to judge these settings'
      : t.B.rate === 0 ? `High priority wins ${pct(t.A.rate)} of deals, medium wins none`
        : t.A.rate > t.B.rate ? `High priority wins ${(t.A.rate / t.B.rate).toFixed(1)} times as often as medium`
          : 'These settings do not separate good deals from bad ones';
    const top = Math.max(t.A.rate, t.B.rate, t.C.rate, b.rate, 0.01) * 1.05;
    return `<h2>${title}</h2><p class="soft">We scored ${plural(b.n, 'finished deal')} using only what was known on the day each one opened. The small line is the average win rate, ${pct(b.rate)}.</p>
      ${bars(['A', 'B', 'C'].map((k) => [PRIORITY[k], t[k].rate, top, t[k].n ? `${pct(t[k].rate)} (${t[k].won} of ${t[k].n})` : 'No deals', b.rate]))}
      <p>Today these settings give ${count('A')} high, ${count('B')} medium and ${count('C')} low priority accounts.${joined || left ? ` Compared with the defaults, ${joined} joined the high group and ${left} left it.` : ''}</p>
      <p class="take"><b>Before trusting this:</b> the sample deals were made so that higher scores win more often. It shows how to test a score. It does not prove this one works on real customers.</p>`;
  }

  function how(m) {
    const r = desk.report, rows = Object.values(r.rows).reduce((t, n) => t + n, 0);
    const all = E.queue(desk.accounts, config, state.weights, state.tiers), noRep = all.filter((x) => x.account.owner === 'Unassigned').length;
    const waiting = all.filter((x) => x.status === 'Late' || x.status === 'Due').length;
    const events = r.kept.signals + r.kept.activities, bad = r.rows.signals + r.rows.activities - events;
    const seen = {};
    for (const a of desk.accounts) for (const s of a.signals) seen[s.type] = (seen[s.type] || 0) + 1;
    const slider = (id, name, hint, value, min, max, step) => `<label>${name}<output id="o-${id}">${value}</output><input type="range" id="${id}" min="${min}" max="${max}" step="${step}" value="${value}">${hint ? `<small>${hint}</small>` : ''}</label>`;
    const flow = [
      [rows, 'Rows read', `${Object.keys(r.rows).length} files, like a CRM export`],
      [r.duplicates.length, 'Duplicates merged', `${r.rows.accounts} account rows became ${r.kept.accounts}`],
      [events, 'Events kept', `${plural(bad, 'bad row')} dropped`],
      [all.length, 'Accounts scored', noRep ? `${noRep} have no rep, because the region is missing` : 'All have a rep'],
      [waiting, 'To contact', 'Interested, and not contacted since'],
    ];
    const checks = [
      ['Labels made consistent', r.relabelled, '“boutique” becomes “Boutique hotel”'], ['Accounts with no room count', r.missing.rooms, 'They get no points for size'],
      ['Accounts with no region', r.missing.region, 'They get no rep'], ['Events for an unknown account', r.dropped.unknownAccount, 'Dropped'],
      ['Events with an unreadable date', r.dropped.badDate, 'Dropped'], ['Events dated in the future', r.dropped.futureDate, 'Dropped'], ['Deals missing an account, value or date', r.dropped.badDeal, 'Dropped'],
    ];
    return card(`<h2>From messy files to a contact list</h2><p class="soft">Counted from the files each time the page loads, for the whole team</p><ol class="flow">${flow.map(([n, a, b]) => `<li><b>${n.toLocaleString('en-US')}</b><strong>${a}</strong><span class="soft">${b}</span></li>`).join('')}</ol>`)
      + `<div class="two">${card(`<h2>What makes an account a priority</h2><p class="soft">Move a slider to change how much each part counts. The test beside it runs again, and so does the Accounts page.</p>
          <form id="model" onsubmit="return false">${Object.keys(PARTS).map((k) => slider('w-' + k, ...PARTS[k], state.weights[k], 0, 100, 5)).join('')}${slider('t-A', 'High priority starts at', '', state.tiers.A, 30, 90, 1)}${slider('t-B', 'Medium priority starts at', '', state.tiers.B, 10, 85, 1)}</form>
          <button type="button" class="btn" data-reset>Go back to the defaults</button>`)}${card(`<div id="check">${scoreCheck()}</div>`)}</div>`
      + card(`<h2>Signs of interest</h2><p class="soft">Each sign adds points, then fades. After the number of days shown, it counts for half.</p>
        <table class="stack"><thead><tr><th>Sign</th><th class="num">Points at first</th><th class="num">Counts for half after</th><th class="num">Times seen</th></tr></thead><tbody>${Object.entries(config.signals).sort((a, b) => b[1].points - a[1].points).map(([k, s]) => `<tr><td>${esc(s.label)}</td><td class="num">${s.points}</td><td class="num">${s.halfLife} days</td><td class="num">${seen[k] || 0}</td></tr>`).join('')}</tbody></table>`)
      + `<div class="two">${card(`<h2>What was fixed in the data</h2><table><tbody>${checks.map(([a, n, b]) => `<tr><td>${a}<small>${b}</small></td><td class="num">${n}</td></tr>`).join('')}</tbody></table>`)}
        ${card(`<h2>Duplicates merged</h2><p class="soft">Accounts that share a website are the same company</p><div class="tall"><table><thead><tr><th>Kept</th><th>Merged in</th></tr></thead><tbody>${r.duplicates.map((d) => `<tr><td>${esc(d.kept)}</td><td>${esc(d.merged)}</td></tr>`).join('') || '<tr><td colspan="2">None found</td></tr>'}</tbody></table></div>`)}</div>`
      + card(`<h2>Try it with your own files</h2><p>Choose all five CSV files at once. They are read in this browser and sent nowhere. Reps, targets and points come from <code>config.json</code>.</p>
        <table class="stack"><thead><tr><th>File</th><th>Columns it needs</th></tr></thead><tbody>${Object.entries(FILES).map(([f, c]) => `<tr><td><code>${f}.csv</code></td><td>${c.join(', ')}</td></tr>`).join('')}</tbody></table>
        <div class="acts"><label class="file">Choose CSV files <input type="file" id="files" accept=".csv,text/csv" multiple></label>${own ? '<button type="button" class="btn" data-sample>Back to the sample data</button>' : ''}</div><p id="filemsg" role="status"></p>`);
  }

  // ---------------------------------------------------------- 6. The sales chart
  let geo; // scales from the last drawing, so the pointer can be turned into a day
  function drawPlan() {
    const svg = $('plan');
    if (!svg || !svg.clientWidth) return;
    const { q } = now, w = svg.clientWidth, h = svg.clientHeight, tight = w < 560;
    const pad = { l: 48, r: tight ? 92 : 150, t: 14, b: 28 };
    const top = Math.max(q.target, q.forecastPast, q.won, 1) * 1.08;
    const x = (d) => pad.l + ((d - q.start) / (q.end - q.start)) * (w - pad.l - pad.r), y = (v) => h - pad.b - (v / top) * (h - pad.t - pad.b);
    geo = { x, y, w, h, pad };

    // Pick a round step (1, 2, 2.5 or 5 times a power of ten) for the grid.
    const raw = top / 4, mag = 10 ** Math.floor(Math.log10(raw)), step = [1, 2, 2.5, 5, 10].map((k) => k * mag).find((k) => k >= raw);
    let s = '';
    for (let v = 0; v <= top; v += step) s += `<line x1="${pad.l}" x2="${w - pad.r}" y1="${y(v)}" y2="${y(v)}" class="grid"/><text x="${pad.l - 8}" y="${y(v) + 4}" text-anchor="end">${money(v)}</text>`;
    for (let d = q.start; d <= q.end; d++) if (E.fromDay(d).endsWith('-01')) s += `<text x="${x(d)}" y="${h - 6}">${date(d).split(' ')[1]}</text>`;

    let line = `M${x(q.start)} ${y(0)}`;
    for (const r of q.series) line += `H${x(r.day).toFixed(1)}V${y(r.total).toFixed(1)}`;
    const today = x(q.asOf), end = x(q.end);
    s += `<path d="${line}V${y(0)}Z" class="area"/><line x1="${x(q.start)}" y1="${y(0)}" x2="${end}" y2="${y(q.target)}" class="target"/><line x1="${today}" y1="${y(q.won)}" x2="${end}" y2="${y(q.forecastPast)}" class="next"/>`
      + `<path d="${line}" class="line"/><circle cx="${today}" cy="${y(q.won)}" r="5" class="dot"/><circle cx="${end}" cy="${y(q.forecastPast)}" r="4" class="dot"/>`;

    // Name both lines at their ends, and push the lower label down if they collide.
    let last = -99;
    for (const [v, text] of [[q.target, 'target'], [q.forecastPast, 'expected']].sort((a, b) => b[0] - a[0])) {
      const ly = Math.max(y(v), last + (tight ? 34 : 20));
      last = ly;
      s += `<text x="${end + 12}" y="${ly + 4}"><tspan class="strong">${money(v)}</tspan>${tight ? `<tspan x="${end + 12}" dy="16">${text}</tspan>` : ' ' + text}</text>`;
    }
    svg.innerHTML = s + '<g id="cross"></g>';
  }
  let readAt = null;
  const hideTip = () => { $('tip').hidden = true; readAt = null; const c = $('cross'); if (c) c.innerHTML = ''; };
  function readDay(day) {
    const { q } = now, box = $('plan').getBoundingClientRect(), tip = $('tip');
    readAt = Math.min(q.asOf, Math.max(q.start, day));
    const sold = q.series[readAt - q.start].total, planned = (q.target * (readAt - q.start + 1)) / (q.end - q.start + 1);
    $('cross').innerHTML = `<line x1="${geo.x(readAt)}" x2="${geo.x(readAt)}" y1="${geo.pad.t}" y2="${geo.h - geo.pad.b}" class="mark"/><circle cx="${geo.x(readAt)}" cy="${geo.y(sold)}" r="5" class="dot"/>`;
    tip.innerHTML = `<b>${date(readAt)}</b>${money(sold)} sold<br>${money(planned)} planned`;
    tip.hidden = false;
    tip.style.left = Math.min(innerWidth - tip.offsetWidth - 8, box.left + geo.x(readAt) + 12) + 'px';
    tip.style.top = Math.max(8, box.top + geo.y(sold) - tip.offsetHeight - 10) + 'px';
  }
  const chartSize = new ResizeObserver(drawPlan);

  // ------------------------------------------------------- 7. Clicks and typing
  const page = () => (location.hash.slice(1) in PAGES ? location.hash.slice(1) : 'overview');
  function render() {
    hideTip();
    now = model();
    const p = page();
    $('title').textContent = PAGES[p];
    for (const a of document.querySelectorAll('nav a')) a.hash === '#' + p ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current');
    $('repwrap').hidden = p === 'sources' || p === 'how'; // those two pages cover the whole team
    $('page').innerHTML = { overview, accounts, sources, how }[p](now);
    // On phones each table row becomes a small list, so every cell needs its label.
    for (const t of document.querySelectorAll('table.stack')) { const heads = [...t.tHead.rows[0].cells].map((c) => c.textContent); for (const r of t.tBodies[0].rows) [...r.cells].forEach((c, i) => { c.dataset.l = heads[i]; }); }
    chartSize.disconnect();
    if ($('plan')) { chartSize.observe($('plan')); drawPlan(); }
  }
  const refocus = (selector) => document.querySelector(selector)?.focus({ preventScroll: true });
  function openPanel(html) { $('p-body').innerHTML = html; if (!$('panel').open) $('panel').showModal(); }
  let timer;
  function toast(text, id) {
    $('toast').innerHTML = `${esc(text)} <button type="button" data-undo="${esc(id)}">Undo</button>`;
    $('toast').hidden = false;
    clearTimeout(timer);
    timer = setTimeout(() => { $('toast').hidden = true; }, 6000);
  }

  document.addEventListener('click', async (e) => {
    if (e.target === $('panel')) return $('panel').close(); // a click outside the panel
    const b = e.target.closest('button');
    if (!b) return;
    const s = b.dataset;
    if (s.go === 'stalled') $('stalled').scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion:reduce)').matches ? 'auto' : 'smooth' });
    else if (s.go) { state.show = 'todo'; location.hash = s.go; }
    else if (s.set) { const [k, v] = s.set.split(':'); state[k] = v; if (k === 'show') state.shown = 12; render(); refocus(`[data-set="${s.set}"]`); }
    else if ('more' in s) { state.shown += 12; render(); refocus('[data-more]'); }
    else if (s.account) openPanel(accountPanel(now.accounts.find((x) => x.id === s.account), now));
    else if (s.deal) openPanel(dealPanel(now.stalled.find((x) => x.id === s.deal), now));
    else if (s.done) {
      const account = now.accounts.find((x) => x.id === s.done);
      const name = account ? account.account.name : now.stalled.find((x) => x.id === s.done).d.account.name;
      state.done[s.done] = 1; save(); $('panel').close(); render();
      toast(`${name} marked as ${account ? 'contacted' : 'handled'}.`, s.done);
    } else if (s.undo) { delete state.done[s.undo]; save(); $('toast').hidden = true; $('panel').close(); render(); }
    else if ('back' in s) { for (const d of desk.deals) delete state.done[d.id]; save(); render(); }
    else if ('reset' in s) { state.weights = { ...config.weights }; state.tiers = { ...config.tiers }; save(); render(); refocus('[data-reset]'); }
    else if ('sample' in s) { own = false; load(sample.config, sample.raw); $('filemsg').textContent = 'Showing the sample data again.'; }
    else if ('copy' in s) { try { await navigator.clipboard.writeText($('p-line').textContent); b.textContent = 'Copied'; } catch { b.textContent = 'Select the text to copy'; } }
  });
  document.addEventListener('change', (e) => {
    if (e.target.id === 'rep') { state.rep = e.target.value; state.shown = 12; render(); }
    if (e.target.id === 'files') readFiles(e.target);
  });
  document.addEventListener('input', (e) => {
    const { id, value } = e.target;
    if (id === 'q') { const at = e.target.selectionStart; state.q = value; state.shown = 12; render(); refocus('#q'); $('q').setSelectionRange(at, at); return; }
    if (!e.target.closest('#model')) return;
    const [kind, k] = id.split('-');
    if (kind === 'w') state.weights = { ...state.weights, [k]: +value };
    else {
      state.tiers = { ...state.tiers, [k]: +value };
      // Medium must always start below high, so the other slider is pushed along.
      if (state.tiers.B >= state.tiers.A) state.tiers = k === 'A' ? { A: +value, B: +value - 1 } : { A: +value + 1, B: +value };
    }
    for (const t of ['A', 'B']) { $('t-' + t).value = state.tiers[t]; $('o-t-' + t).textContent = state.tiers[t]; }
    for (const w of Object.keys(PARTS)) $('o-w-' + w).textContent = state.weights[w];
    save();
    $('check').innerHTML = scoreCheck();
  });
  document.addEventListener('pointermove', (e) => {
    if (!e.target.closest?.('#plan')) { if (readAt !== null && document.activeElement?.id !== 'plan') hideTip(); return; }
    const { q } = now, box = $('plan').getBoundingClientRect();
    readDay(Math.round(q.start + ((e.clientX - box.left - geo.pad.l) / (geo.w - geo.pad.l - geo.pad.r)) * (q.end - q.start)));
  });
  document.addEventListener('keydown', (e) => { const d = { ArrowLeft: -1, ArrowRight: 1 }[e.key]; if (d && e.target.id === 'plan') { e.preventDefault(); readDay((readAt ?? now.q.asOf + 1) + d); } });
  document.addEventListener('focusout', (e) => { if (e.target.id === 'plan') hideTip(); });
  // The browser's Back button can change the page while the side panel is open.
  addEventListener('hashchange', () => { if (desk) { $('panel').close(); render(); scrollTo(0, 0); } });

  // ------------------------------------------------------- 8. Loading the files
  function load(cfg, raw) {
    config = cfg;
    desk = E.clean(raw, config);
    history = E.historyParts(desk.deals, config);
    state.rep = 'All';
    $('rep').innerHTML = ['All', ...Object.keys(config.targets)].map((o) => `<option value="${esc(o)}">${o === 'All' ? 'Whole team' : esc(o)}</option>`).join('');
    $('note').textContent = `${own ? 'Your files, read in this browser only.' : 'Sample data, all invented.'} ${config.quarter.name}, up to ${date(E.toDay(config.asOf))}.`;
    render();
  }

  async function readFiles(input) {
    const raw = {}, problems = [];
    for (const file of input.files) {
      const name = Object.keys(FILES).find((n) => file.name.toLowerCase().includes(n));
      if (!name) { problems.push(`${file.name} does not match any of the five file names.`); continue; }
      raw[name] = E.parseCsv(await file.text());
      const missing = FILES[name].filter((c) => !raw[name].length || !(c in raw[name][0]));
      if (missing.length) problems.push(`${file.name} is missing: ${missing.join(', ')}.`);
    }
    const absent = Object.keys(FILES).filter((n) => !raw[n]);
    if (absent.length) problems.push(`Still needed: ${absent.map((n) => n + '.csv').join(', ')}.`);
    input.value = '';
    if (problems.length) { $('filemsg').textContent = problems.join(' '); return; }

    // The sample data stops on a fixed day. Real files are read as of today.
    const t = new Date(), n = Math.floor(t.getMonth() / 3), iso = (y, m, d) => E.fromDay(Date.UTC(y, m, d) / 86400000);
    own = true;
    state.done = {};
    load({ ...sample.config, asOf: iso(t.getFullYear(), t.getMonth(), t.getDate()), quarter: { name: `Q${n + 1} ${t.getFullYear()}`, start: iso(t.getFullYear(), n * 3, 1), end: iso(t.getFullYear(), n * 3 + 3, 0) } }, raw);
    $('filemsg').textContent = `Loaded ${plural(desk.accounts.length, 'account')}. Open the Overview to see them.`;
  }

  (async () => {
    try {
      const get = async (path) => { const r = await fetch(path); if (!r.ok) throw new Error(path + ' did not load'); return r.text(); };
      const names = Object.keys(FILES);
      const [cfg, ...csv] = await Promise.all([get('config.json'), ...names.map((n) => get(`data/${n}.csv`))]);
      sample = { config: JSON.parse(cfg), raw: Object.fromEntries(names.map((n, i) => [n, E.parseCsv(csv[i])])) };
      let old = {};
      try { old = JSON.parse(localStorage.getItem(KEY)) || {}; } catch { /* nothing saved */ }
      state.done = old.done || {};
      state.weights = { ...sample.config.weights, ...old.weights };
      state.tiers = { ...sample.config.tiers, ...old.tiers };
      load(sample.config, sample.raw);
    } catch (err) {
      $('note').textContent = `The data did not load (${err.message}). Reload the page to try again. If you opened index.html from a folder, use https://charvibhargava.github.io/gtm-signal-desk/ instead.`;
    }
  })();
}
