// The dashboard. It only draws: every number comes from engine.js.
{
  const E = window.GtmEngine;
  const $ = (id) => document.getElementById(id);
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const money = (n) => (n < 0 ? '-' : '') + '$' + (Math.abs(n) >= 1e6 ? (Math.abs(n) / 1e6).toFixed(1) + 'M' : Math.abs(n) >= 1e4 ? +(Math.abs(n) / 1e3).toFixed(1) + 'K' : Math.round(Math.abs(n)).toLocaleString('en-US'));
  const pct = (n) => Math.round(n * 100) + '%';
  const plural = (n, one, many = one + 's') => n + ' ' + (n === 1 ? one : many);
  const date = (day, year) => new Date(day * 86400000).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: year ? 'numeric' : undefined, timeZone: 'UTC' });
  const ago = (days) => (days === 0 ? 'today' : days === 1 ? 'yesterday' : days + ' days ago');

  const FILES = {
    accounts: ['account_id', 'name', 'website', 'segment', 'region', 'rooms', 'software', 'source', 'created_on'],
    signals: ['account_id', 'date', 'type'],
    activities: ['account_id', 'date', 'type'],
    deals: ['deal_id', 'account_id', 'stage', 'value', 'source', 'opened_on', 'closed_on', 'expected_close', 'last_activity', 'next_step_on', 'lost_reason'],
    campaigns: ['source', 'month', 'spend', 'leads'],
  };
  const VIEWS = ['overview', 'accounts', 'channels', 'scoring', 'data'];
  const KEY = 'gtm-desk-1';

  let config, sample, desk, history, own = false;
  let state = { rep: 'All', q: '', tier: '', status: '', shown: 25, allRisks: false, weights: null, tiers: null, contacted: {} };
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify({ weights: state.weights, tiers: state.tiers, contacted: state.contacted, rep: state.rep })); } catch { /* private mode */ } };

  function list(weights = state.weights, tiers = state.tiers) {
    return E.queue(desk.accounts, config, weights, tiers).map((x) => (state.contacted[x.account.id] && (x.status === 'Late' || x.status === 'Due') ? { ...x, status: 'Contacted', marked: true } : x));
  }
  const forRep = (rows, owner) => (state.rep === 'All' ? rows : rows.filter((r) => owner(r) === state.rep));
  const bar = (label, share, value, extra = '') => `<div class="r"><span>${label}</span><span class="t">${share ? `<i style="width:${(share * 100).toFixed(1)}%"></i>` : ''}${extra}</span><span class="v">${value}</span></div>`;
  const labelCells = () => document.querySelectorAll('.stack').forEach((t) => { const heads = [...t.tHead.rows[0].cells].map((c) => c.textContent); for (const r of t.tBodies[0].rows) [...r.cells].forEach((c, i) => { c.dataset.l = heads[i] || ''; }); });

  // Overview
  let q;
  function overview() {
    q = E.quarter(desk.deals, config, state.rep);
    const gap = q.won - q.pace;
    const none = !q.target;
    $('o-title').textContent = none ? `${money(q.won)} won by accounts with no rep` : `Won ${money(q.won)} of ${money(q.target)}, ${money(Math.abs(gap))} ${gap < 0 ? 'behind' : 'ahead of'} pace`;
    $('o-sub').textContent = none ? 'These accounts have no region in the CRM, so the routing step could not assign them. Fill in the region to fix it.'
      : q.forecast > q.forecastPast * 1.1 && q.forecast >= q.target && q.forecastPast < q.target ? `Going by deal stage, the quarter ends at ${money(q.forecast)} and beats the target. Going by the past win rate of ${pct(q.winRate)}, it ends at ${money(q.forecastPast)} and misses. The stage odds are assumptions, so check them before promising the higher number.`
        : `Going by deal stage, the quarter ends at ${money(q.forecast)}. Going by the past win rate of ${pct(q.winRate)}, it ends at ${money(q.forecastPast)}.`;
    drawPace();

    const rows = forRep(list(), (r) => r.account.owner);
    const late = rows.filter((r) => r.status === 'Late');
    const risky = q.open.map((d) => ({ d, why: E.risks(d, config) })).filter((x) => x.why.length).sort((a, b) => b.d.value - a.d.value);
    const riskValue = risky.reduce((t, x) => t + x.d.value, 0);
    const fig = (name, value, detail) => `<div><dt>${name}</dt><dd><b>${value}</b><span>${detail}</span></dd></div>`;
    $('figures').innerHTML =
      fig('Pipeline coverage', q.coverage === null || none ? '–' : q.coverage.toFixed(1) + 'x', none ? 'No target set' : q.coverage === null ? 'Target already met' : q.coverageNeeded ? `Needs ${q.coverageNeeded.toFixed(1)}x at this win rate` : 'No wins to compare with') +
      fig('Win rate', pct(q.winRate), `${q.wonCount} of ${q.closedCount} closed deals`) +
      fig('Open deals', q.open.length, `${money(q.openValue)} in total`) +
      fig('Deals at risk', risky.length, `${money(riskValue)}, ${pct(q.openValue ? riskValue / q.openValue : 0)} of open value`) +
      fig('Late follow-ups', late.length, 'No contact since their newest signal');

    const todo = [];
    if (late.length) todo.push([`Contact ${plural(late.length, 'account')} with a new signal and no contact since`, `Start with <a href="#accounts">${esc(late[0].account.name)}</a>, tier ${late[0].tier}. Its newest signal came ${ago(late[0].daysWaiting)}.`]);
    if (risky.length) todo.push([`Rescue the ${esc(risky[0].d.account.name)} deal, worth ${money(risky[0].d.value)}`, `${esc(risky[0].why.join('. '))}. It is the largest of ${plural(risky.length, 'deal')} at risk.`]);
    const chans = E.channels(desk.deals, desk.campaigns).filter((c) => c.won + c.lost >= 10).sort((a, b) => a.winRate - b.winRate);
    const totalSpend = desk.campaigns.reduce((t, c) => t + c.spend, 0);
    if (state.rep === 'All' && chans.length > 1) todo.push([`Question the ${esc(chans[0].source.toLowerCase())} budget`, `It takes ${pct(chans[0].spend / totalSpend)} of spend and wins ${pct(chans[0].winRate)} of its deals. <a href="#channels">Compare channels</a>.`]);
    const orphans = desk.accounts.filter((a) => a.owner === 'Unassigned');
    if (state.rep === 'All' && orphans.length) todo.push([`Give ${plural(orphans.length, 'account')} a region`, `No region means no rep. <a href="#data">See what else the data is missing</a>.`]);
    $('todo').innerHTML = todo.map(([a, b]) => `<li><b>${a}</b><span>${b}</span></li>`).join('') || '<li>Nothing is late or at risk.</li>';

    const steps = E.funnel(desk.accounts, state.rep);
    $('funnel').innerHTML = steps.map((s, i) => bar(s.name, steps[0].count ? s.count / steps[0].count : 0, `${s.count} ${i ? `<small>${pct(steps[i - 1].count ? s.count / steps[i - 1].count : 0)}</small>` : ''}`)).join('');

    $('risk-title').textContent = risky.length ? `${plural(risky.length, 'deal')} worth ${money(riskValue)} ${risky.length === 1 ? 'needs' : 'need'} attention` : 'No deals at risk';
    $('risks').innerHTML = risky.slice(0, state.allRisks ? 999 : 6).map(({ d, why }) => `<tr><td><b>${esc(d.account.name)}</b></td><td>${esc(d.owner)}</td><td>${esc(d.stage)}</td><td class="num">${money(d.value)}</td><td>${esc(why.join('. '))}</td></tr>`).join('');
    $('risk-more').hidden = risky.length <= 6;
    $('risk-more').textContent = state.allRisks ? 'Show fewer' : `Show all ${risky.length}`;
  }

  // The pace chart
  let geo;
  function drawPace() {
    const svg = $('pace');
    const w = svg.clientWidth, h = svg.clientHeight;
    if (!w || !q) return;
    const small = w < 620;
    const m = { l: 46, r: small ? 116 : 190, t: 22, b: 28 };
    const top = Math.max(q.target, q.forecast, q.forecastPast, q.won, 1) * 1.04;
    const x = (day) => m.l + ((day - q.start) / (q.end - q.start)) * (w - m.l - m.r);
    const y = (v) => h - m.b - (v / top) * (h - m.t - m.b);
    geo = { x, y, w, h, m };
    const raw = top / 4, mag = Math.pow(10, Math.floor(Math.log10(raw)));
    const step = [1, 2, 2.5, 5, 10].map((k) => k * mag).find((k) => k >= raw);
    let out = '';
    for (let v = 0; v <= top; v += step) out += `<line x1="${m.l}" x2="${w - m.r}" y1="${y(v)}" y2="${y(v)}" stroke="var(--ink)" stroke-opacity=".16"/><text x="${m.l - 8}" y="${y(v) + 4}" text-anchor="end">${money(v)}</text>`;
    for (let day = q.start; day <= q.end; day++) { const iso = E.fromDay(day); if (iso.endsWith('-01')) out += `<text x="${x(day)}" y="${h - 6}">${date(day).split(' ')[1]}</text>`; }
    let path = `M${x(q.start)} ${y(0)}`;
    for (const p of q.series) path += `H${x(p.day).toFixed(1)}V${y(p.total).toFixed(1)}`;
    const now = x(q.asOf), wonY = y(q.won);
    out += `<path d="${path}V${y(0)}Z" fill="var(--ink)" fill-opacity=".1"/>`;
    if (q.target) out += `<line x1="${x(q.start)}" y1="${y(0)}" x2="${x(q.end)}" y2="${y(q.target)}" stroke="var(--ink)" stroke-width="1.5" stroke-dasharray="6 4"/>`;
    out += `<line x1="${now}" x2="${now}" y1="${m.t - 6}" y2="${h - m.b}" stroke="var(--ink)" stroke-opacity=".4"/><text x="${now - 6}" y="${m.t + 4}" text-anchor="end">${date(q.asOf)}</text>`;
    const ends = [{ v: q.forecastPast, t: small ? 'win rate' : 'at past win rate' }, { v: q.forecast, t: small ? 'stage' : 'by deal stage' }];
    for (const e of ends) out += `<line x1="${now}" y1="${wonY}" x2="${x(q.end)}" y2="${y(e.v)}" stroke="var(--ink)" stroke-width="2" stroke-opacity=".55"/><circle cx="${x(q.end)}" cy="${y(e.v)}" r="5" fill="var(--ink)" stroke="var(--band)" stroke-width="2"/>`;
    out += `<path d="${path}" fill="none" stroke="var(--ink)" stroke-width="3" stroke-linejoin="round"/><circle cx="${now}" cy="${wonY}" r="6" fill="var(--ink)" stroke="var(--band)" stroke-width="2"/>`;
    if (q.target) ends.push({ v: q.target, t: 'target' });
    ends.sort((a, b) => b.v - a.v);
    let last = -99;
    for (const e of ends) { const ly = Math.max(y(e.v) + 4, last + 18); last = ly; out += `<text x="${x(q.end) + 12}" y="${ly}"><tspan font-weight="600">${money(e.v)}</tspan> ${e.t}</text>`; }
    out += `<g id="cross"></g>`;
    svg.innerHTML = out;
  }
  const tip = $('tip');
  let at = null;
  function readDay(day, px, py) {
    at = Math.min(q.asOf, Math.max(q.start, day));
    const p = q.series[at - q.start];
    const pace = (q.target * (at - q.start + 1)) / (q.end - q.start + 1);
    $('cross').innerHTML = `<line x1="${geo.x(at)}" x2="${geo.x(at)}" y1="${geo.m.t}" y2="${geo.h - geo.m.b}" stroke="var(--ink)"/><circle cx="${geo.x(at)}" cy="${geo.y(p.total)}" r="5" fill="var(--ink)" stroke="var(--band)" stroke-width="2"/>`;
    tip.innerHTML = `<b>${money(p.total)} won</b>${q.target ? money(pace) + ' needed by then<br>' : ''}${date(at, true)}`;
    tip.hidden = false;
    const box = $('pace').getBoundingClientRect();
    const left = px ?? box.left + geo.x(at), topY = py ?? box.top + geo.y(p.total);
    tip.style.left = Math.min(innerWidth - tip.offsetWidth - 8, left + 14) + 'px';
    tip.style.top = Math.max(8, topY - tip.offsetHeight - 12) + 'px';
  }
  const hideTip = () => { tip.hidden = true; at = null; const c = $('cross'); if (c) c.innerHTML = ''; };
  $('pace').addEventListener('pointermove', (e) => { const bx = $('pace').getBoundingClientRect(); const span = geo.w - geo.m.l - geo.m.r; readDay(Math.round(q.start + ((e.clientX - bx.left - geo.m.l) / span) * (q.end - q.start)), e.clientX, e.clientY); });
  $('pace').addEventListener('pointerleave', hideTip);
  $('pace').addEventListener('blur', hideTip);
  $('pace').addEventListener('keydown', (e) => { const d = { ArrowLeft: -1, ArrowRight: 1 }[e.key]; if (d) { e.preventDefault(); readDay((at ?? q.asOf + 1) + d); } });
  const paceSize = new ResizeObserver(drawPace);
  paceSize.observe($('pace'));

  // Accounts
  const why = (x) => { const s = x.parts.signals[0], asOf = E.toDay(config.asOf); return s ? { text: config.signals[s.type].label, when: ago(asOf - s.day) + (x.newest > s.day ? `, newest signal ${ago(asOf - x.newest)}` : '') } : null; };
  function accounts() {
    const all = forRep(list(), (r) => r.account.owner);
    const lateA = all.filter((x) => x.status === 'Late').length, due = all.filter((x) => x.status === 'Due').length;
    $('a-title').textContent = lateA || due ? `${plural(lateA + due, 'account')} to contact, ${lateA} already late` : 'Everyone worth contacting has been contacted';
    const words = state.q.toLowerCase().trim();
    const rows = all.filter((x) => (!state.tier || x.tier === state.tier) && (!state.status || x.status === state.status) &&
      (!words || [x.account.name, x.account.segment, x.account.region, ...x.parts.signals.map((s) => config.signals[s.type].label)].join(' ').toLowerCase().includes(words)));
    $('queue').innerHTML = rows.slice(0, state.shown).map((x) => {
      const w = why(x);
      return `<tr><td><button class="link" type="button" data-id="${esc(x.account.id)}">${esc(x.account.name)}</button><small>${esc([x.account.segment, x.account.region || 'No region'].filter(Boolean).join(', '))}</small></td>
        <td><span class="score"><span>${Math.round(x.score)}</span><span class="tier ${x.tier}">${x.tier}</span><i style="--w:${x.score.toFixed(0)}%"></i></span></td>
        <td>${w ? `${esc(w.text)}<small>${w.when}</small>` : 'No signals yet'}</td><td>${esc(x.account.owner)}</td><td><span class="st ${x.status}">${x.status}${x.status === 'Late' ? `, waiting ${plural(x.daysWaiting, 'day')}` : ''}</span></td></tr>`;
    }).join('') || '<tr><td colspan="5">No accounts match. Clear a filter to see more.</td></tr>';
    $('more').hidden = rows.length <= state.shown;
  }
  let openId = null;
  function card(id) {
    const x = list().find((r) => r.account.id === id);
    if (!x) return;
    openId = id;
    const a = x.account, w = why(x), top = x.parts.signals[0], asOf = E.toDay(config.asOf);
    const next = { A: 'Call or message today', B: 'Send an email within 5 days', C: 'Leave it on the watch list' }[x.tier];
    const opener = top ? config.signals[top.type].opener.replaceAll('{name}', a.name) : '';
    const weights = state.weights, total = weights.fit + weights.intent + weights.engagement || 1;
    $('k-body').innerHTML = `<h2 id="k-name">${esc(a.name)}</h2><p class="sub">${esc([a.segment, a.rooms === null ? 'room count missing' : a.rooms + ' rooms', a.region || 'region missing', a.software].join(', '))}</p>
      <p><span class="tier ${x.tier}">${x.tier}</span> <b>Score ${Math.round(x.score)}.</b> ${next}${a.owner === 'Unassigned' ? '. No rep yet, because the region is missing' : `. Rep: ${esc(a.owner)}`}.</p>
      <h3>Where the score comes from</h3><div class="bars">${['fit', 'intent', 'engagement'].map((k) => bar(k[0].toUpperCase() + k.slice(1), x.parts[k] / 100, `${Math.round(x.parts[k])} <small>+${((x.parts[k] * weights[k]) / total).toFixed(0)}</small>`)).join('')}</div>
      <h3>Signals</h3>${x.parts.signals.length ? `<ul>${x.parts.signals.slice(0, 6).map((s) => `<li><span>${esc(config.signals[s.type].label)}, ${ago(asOf - s.day)}</span><span>${s.worth.toFixed(0)} of ${config.signals[s.type].points} points</span></li>`).join('')}</ul>` : '<p>None yet.</p>'}
      ${opener && x.tier !== 'C' ? `<h3>First line to send</h3><blockquote id="k-line">${esc(opener)}</blockquote>` : ''}
      <div class="acts">${opener && x.tier !== 'C' ? '<button class="quiet" type="button" id="k-copy">Copy the line</button>' : ''}${x.status === 'Late' || x.status === 'Due' ? '<button class="go" type="button" id="k-done">Mark as contacted</button>' : x.marked ? '<button class="quiet" type="button" id="k-undo">Undo contacted</button>' : ''}</div>`;
    if (!$('card').open) $('card').showModal();
  }
  $('queue').addEventListener('click', (e) => { const b = e.target.closest('[data-id]'); if (b) card(b.dataset.id); });
  $('card').addEventListener('click', async (e) => {
    if (e.target === $('card')) return $('card').close();
    if (e.target.id === 'k-copy') { try { await navigator.clipboard.writeText($('k-line').textContent); e.target.textContent = 'Copied'; } catch { e.target.textContent = 'Select the text to copy it'; } }
    if (e.target.id === 'k-done') { state.contacted[openId] = 1; save(); render(); card(openId); }
    if (e.target.id === 'k-undo') { delete state.contacted[openId]; save(); render(); card(openId); }
  });

  // Channels
  function channels() {
    const rows = E.channels(desk.deals, desk.campaigns).sort((a, b) => b.spend - a.spend);
    const spend = rows.reduce((t, c) => t + c.spend, 0) || 1;
    const max = (k) => Math.max(...rows.map((c) => c[k] || 0), 1e-9);
    const top = rows[0], rest = rows.slice(1);
    const restClosed = rest.reduce((t, c) => t + c.won + c.lost, 0), restRate = restClosed ? rest.reduce((t, c) => t + c.won, 0) / restClosed : 0;
    $('c-title').textContent = top ? `${top.source} takes ${pct(top.spend / spend)} of spend and wins ${pct(top.winRate)} of its deals` : 'No campaign data';
    $('c-sub').textContent = top ? `Every other source together wins ${pct(restRate)}. This covers every closed deal in the files, for the whole team. Spend is campaign cost only, without salaries.` : '';
    const cell = (v, share) => `<td><span class="r">${v}<i style="width:${(share * 100).toFixed(1)}%"></i></span></td>`;
    $('chan').innerHTML = rows.map((c) => `<tr><td class="name">${esc(c.source)}</td>${cell(money(c.spend), c.spend / max('spend'))}${cell(`${pct(c.winRate)} (${c.won} of ${c.won + c.lost})`, c.winRate / max('winRate'))}${c.costPerWin === null ? '<td>No wins yet</td>' : cell(money(c.costPerWin), c.costPerWin / max('costPerWin'))}${cell(c.perDollar === null ? 'No spend' : '$' + c.perDollar.toFixed(2), (c.perDollar || 0) / max('perDollar'))}</tr>`).join('');
    const g = E.winGrid(desk.deals), best = Math.max(...g.rows.flatMap((r) => r.cells.filter((c) => c.n >= 5).map((c) => c.rate)), 0.01);
    $('heat').innerHTML = `<thead><tr><th></th>${g.sources.map((s) => `<th scope="col">${esc(s)}</th>`).join('')}</tr></thead><tbody>${g.rows.map((r) => `<tr><th scope="row">${esc(r.segment)}</th>${r.cells.map((c) => (c.n ? `<td class="${c.n < 5 ? 'few' : ''}" style="--p:${((c.rate / best) * 100).toFixed(0)}">${pct(c.rate)} (${c.n})</td>` : '<td class="few">–</td>')).join('')}</tr>`).join('')}</tbody>`;
    const lost = E.lostReasons(desk.deals), n = lost.reduce((t, r) => t + r.n, 0);
    $('lost-sub').textContent = `${n} lost deals, by the reason the rep recorded`;
    $('lost').innerHTML = lost.map((r) => bar(esc(r.reason), r.n / lost[0].n, `${r.n} <small>${pct(r.n / n)}</small>`)).join('');
  }

  // Scoring
  function scoring() {
    const b = E.backtest(history, state.weights, state.tiers), t = b.tiers;
    $('s-title').textContent = !t.A.n || !t.B.n ? 'Not enough deals in tier A or B to judge this setting' : t.B.rate === 0 ? `Tier A wins ${pct(t.A.rate)} of deals, tier B wins none` : t.A.rate > t.B.rate ? `Tier A wins ${(t.A.rate / t.B.rate).toFixed(1)} times as often as tier B` : 'This setting does not separate good deals from bad ones';
    $('bt-sub').textContent = `${b.n} closed deals. The dashed line is the overall win rate, ${pct(b.rate)}. Tiers with fewer than 10 deals prove little.`;
    const max = Math.max(t.A.rate, t.B.rate, t.C.rate, b.rate, 0.01) * 1.05;
    $('bt').innerHTML = ['A', 'B', 'C'].map((k) => bar(`<span class="tier ${k}">${k}</span>`, t[k].rate / max, t[k].n ? `${pct(t[k].rate)} <small>${t[k].won} of ${t[k].n}</small>` : 'No deals', `<em style="left:${((b.rate / max) * 100).toFixed(1)}%"></em>`)).join('');
    const now = list(), base = list(config.weights, config.tiers);
    const inA = (rows) => new Set(rows.filter((x) => x.tier === 'A').map((x) => x.account.id));
    const a = inA(now), a0 = inA(base);
    const joined = [...a].filter((id) => !a0.has(id)).length, left = [...a0].filter((id) => !a.has(id)).length;
    const n = (k) => now.filter((x) => x.tier === k).length;
    $('s-effect').textContent = `${n('A')} in tier A, ${n('B')} in tier B, ${n('C')} in tier C. ${joined || left ? `Compared with the defaults, ${joined} joined tier A and ${left} left it.` : 'Tier A is the same as with the defaults.'}`;
    for (const k of ['fit', 'intent', 'engagement']) { $('w-' + k).value = state.weights[k]; $('o-' + k).textContent = state.weights[k]; }
    for (const k of ['A', 'B']) { $('t-' + k).value = state.tiers[k]; $('o-' + k).textContent = state.tiers[k]; }
    const seen = {};
    for (const x of desk.accounts) for (const s of x.signals) seen[s.type] = (seen[s.type] || 0) + 1;
    $('sig').innerHTML = Object.entries(config.signals).sort((x, y) => y[1].points - x[1].points).map(([k, s]) => `<tr><td>${esc(s.label)}</td><td class="num">${s.points}</td><td class="num">${s.halfLife} days</td><td class="num">${seen[k] || 0}</td></tr>`).join('');
  }
  $('model').addEventListener('input', (e) => {
    const [kind, k] = e.target.id.split('-');
    const v = +e.target.value;
    if (kind === 'w') state.weights = { ...state.weights, [k]: v };
    if (kind === 't') {
      state.tiers = { ...state.tiers, [k]: v };
      if (state.tiers.B >= state.tiers.A) state.tiers = k === 'A' ? { A: v, B: v - 1 } : { A: v + 1, B: v };
    }
    save(); scoring();
  });
  $('reset').addEventListener('click', () => { state.weights = { ...config.weights }; state.tiers = { ...config.tiers }; save(); scoring(); });

  // Data
  function data() {
    const r = desk.report, rows = Object.values(r.rows).reduce((t, n) => t + n, 0), queue = list();
    const dropped = r.rows.signals + r.rows.activities - r.kept.signals - r.kept.activities;
    $('d-title').textContent = `${rows.toLocaleString('en-US')} messy rows in, ${queue.filter((x) => x.status === 'Late' || x.status === 'Due').length} accounts to contact out`;
    $('flow').innerHTML = [
      [rows.toLocaleString('en-US'), 'Rows read', `${Object.keys(r.rows).length} CSV files, like a CRM export`],
      [r.duplicates.length, 'Duplicates merged', `${r.rows.accounts} account rows became ${r.kept.accounts}`],
      [(r.kept.signals + r.kept.activities).toLocaleString('en-US'), 'Events kept', `Signals and rep activity. ${dropped} bad rows dropped`],
      [queue.length, 'Accounts scored', 'Those with no open deal, win or recent loss'],
      [queue.filter((x) => x.account.owner !== 'Unassigned').length, 'Assigned to a rep', `${queue.filter((x) => x.account.owner === 'Unassigned').length} left without one`],
    ].map(([n, a, b]) => `<li><b>${n}</b><strong>${a}</strong><span>${b}</span></li>`).join('');
    $('checks').innerHTML = [
      ['Labels made consistent', r.relabelled, '“boutique” becomes “Boutique hotel”'],
      ['Accounts with no room count', r.missing.rooms, 'They score 0 for size until it is filled in'],
      ['Accounts with no region', r.missing.region, 'They get no rep until it is filled in'],
      ['Events for an unknown account', r.dropped.unknownAccount, 'Dropped'],
      ['Events with an unreadable date', r.dropped.badDate, 'Dropped'],
      ['Events dated in the future', r.dropped.futureDate, 'Dropped'],
      ['Deals with no account, value or date', r.dropped.badDeal, 'Dropped'],
    ].map(([a, n, b]) => `<tr><td>${a}<small>${b}</small></td><td class="num">${n}</td></tr>`).join('');
    $('dupes').innerHTML = r.duplicates.map((d) => `<tr><td>${esc(d.kept)}</td><td>${esc(d.merged)}</td></tr>`).join('') || '<tr><td colspan="2">None found</td></tr>';
    $('cols').innerHTML = Object.entries(FILES).map(([f, c]) => `<tr><td><code>${f}.csv</code></td><td>${c.join(', ')}</td></tr>`).join('');
    $('sample').hidden = !own;
  }
  $('files').addEventListener('change', async (e) => {
    const raw = {}, problems = [];
    for (const file of e.target.files) {
      const name = Object.keys(FILES).find((n) => file.name.toLowerCase().includes(n));
      if (!name) { problems.push(`${file.name} does not match any of the five file names.`); continue; }
      raw[name] = E.parseCsv(await file.text());
      const missing = FILES[name].filter((c) => !raw[name].length || !(c in raw[name][0]));
      if (missing.length) problems.push(`${file.name} is missing: ${missing.join(', ')}.`);
    }
    const absent = Object.keys(FILES).filter((n) => !raw[n]);
    if (absent.length) problems.push(`Still needed: ${absent.map((n) => n + '.csv').join(', ')}.`);
    e.target.value = '';
    if (problems.length) { $('filemsg').textContent = problems.join(' '); return; }
    const t = new Date(), quarter = Math.floor(t.getMonth() / 3), iso = (y, m, d) => E.fromDay(Date.UTC(y, m, d) / 86400000);
    config = { ...sample.config, asOf: iso(t.getFullYear(), t.getMonth(), t.getDate()), quarter: { name: `Q${quarter + 1} ${t.getFullYear()}`, start: iso(t.getFullYear(), quarter * 3, 1), end: iso(t.getFullYear(), quarter * 3 + 3, 0) } };
    own = true; load(raw);
    $('filemsg').textContent = `Loaded. ${desk.accounts.length} accounts are ready.`;
  });
  $('sample').addEventListener('click', () => { own = false; config = sample.config; load(sample.raw); $('filemsg').textContent = 'Showing the sample data again.'; });

  // Shared controls and routing
  const draw = { overview, accounts, channels, scoring, data };
  const view = () => (VIEWS.includes(location.hash.slice(1)) ? location.hash.slice(1) : 'overview');
  function render() {
    const v = view();
    for (const name of VIEWS) $('v-' + name).hidden = name !== v;
    document.querySelectorAll('nav a').forEach((a) => (a.hash === '#' + v ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current')));
    $('repwrap').hidden = v !== 'overview' && v !== 'accounts';
    draw[v]();
    labelCells();
  }
  addEventListener('hashchange', () => { if (!desk) return; hideTip(); render(); scrollTo(0, 0); });
  $('rep').addEventListener('change', (e) => { state.rep = e.target.value; state.shown = 25; save(); render(); });
  $('q').addEventListener('input', (e) => { state.q = e.target.value; state.shown = 25; render(); });
  $('tier').addEventListener('change', (e) => { state.tier = e.target.value; state.shown = 25; render(); });
  $('status').addEventListener('change', (e) => { state.status = e.target.value; state.shown = 25; render(); });
  $('more').addEventListener('click', () => { state.shown += 25; render(); });
  $('risk-more').addEventListener('click', () => { state.allRisks = !state.allRisks; render(); });

  function load(raw) {
    desk = E.clean(raw, config);
    history = E.historyParts(desk.deals, config);
    const owners = [...new Set(Object.values(config.owners))];
    if (desk.accounts.some((a) => a.owner === 'Unassigned')) owners.push('Unassigned');
    if (!owners.includes(state.rep)) state.rep = 'All';
    $('rep').innerHTML = ['All', ...owners].map((o) => `<option value="${esc(o)}">${o === 'All' ? 'Whole team' : o === 'Unassigned' ? 'No rep' : esc(o)}</option>`).join('');
    $('rep').value = state.rep;
    $('note').textContent = own ? `Your files, read in this browser only. ${config.quarter.name}, up to ${date(E.toDay(config.asOf), true)}.` : `Sample data: every company, person and number is invented. The product is a booking tool for independent hotels. ${config.quarter.name}, up to ${date(E.toDay(config.asOf), true)}.`;
    $('main').hidden = false;
    render();
  }

  async function start(kept) {
    try {
      const get = async (path) => { const r = await fetch(path); if (!r.ok) throw new Error(path + ' did not load'); return r.text(); };
      const names = Object.keys(FILES);
      const [cfg, ...texts] = await Promise.all([get('config.json'), ...names.map((n) => get(`data/${n}.csv`))]);
      config = JSON.parse(cfg);
      sample = { config, raw: Object.fromEntries(names.map((n, i) => [n, E.parseCsv(texts[i])])) };
      let old = {};
      try { old = JSON.parse(localStorage.getItem(KEY)) || {}; } catch { /* nothing saved */ }
      state = { ...state, ...old, ...(kept || {}) };
      state.weights = { ...config.weights, ...(state.weights || {}) };
      state.tiers = { ...config.tiers, ...(state.tiers || {}) };
      state.contacted = state.contacted || {};
      $('q').value = state.q; $('tier').value = state.tier; $('status').value = state.status;
      load(sample.raw);
    } catch (err) {
      $('note').textContent = `The sample files did not load (${err.message}). If you opened index.html directly, run "npm start" in this folder and open http://localhost:8080.`;
    }
  }
  const hot = window.claude?.hot;
  hot?.snapshot?.(() => state);
  if (hot?.ready) hot.ready(start); else start(hot?.data);
}
