// GTM signal desk: the engine.
// Raw CRM exports go in, a ranked and routed account list comes out.
// Plain JavaScript with no dependencies. The same file runs in the browser and in Node.
(function (root) {
  'use strict';

  const DAY = 86400000;

  // Dates are handled as whole day numbers, which avoids time zone bugs.
  function toDay(text) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(text || '').trim());
    if (!m) return null;
    const time = Date.UTC(+m[1], m[2] - 1, +m[3]);
    const d = new Date(time);
    return d.getUTCMonth() === m[2] - 1 && d.getUTCDate() === +m[3] ? time / DAY : null;
  }
  const fromDay = (n) => new Date(n * DAY).toISOString().slice(0, 10);
  const sum = (list, pick) => list.reduce((total, x) => total + pick(x), 0);

  // Reads CSV one character at a time, because a quoted cell can hold commas and
  // line breaks. Returns one object per row, keyed by the header names.
  function parseCsv(text) {
    const rows = [];
    let row = [], cell = '', quoted = false;
    const src = String(text).replace(/^\uFEFF/, '');
    for (let i = 0; i < src.length; i++) {
      const c = src[i];
      if (quoted) {
        if (c === '"' && src[i + 1] === '"') { cell += '"'; i++; }
        else if (c === '"') quoted = false;
        else cell += c;
      } else if (c === '"') quoted = true;
      else if (c === ',') { row.push(cell); cell = ''; }
      else if (c === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; }
      else if (c !== '\r') cell += c;
    }
    if (cell || row.length) { row.push(cell); rows.push(row); }
    const head = (rows.shift() || []).map((h) => h.trim());
    return rows
      .filter((r) => r.some((v) => v.trim()))
      .map((r) => Object.fromEntries(head.map((h, i) => [h, (r[i] || '').trim()])));
  }

  // "$1,200" and "1200" are the same number. Returns null when it is not a number.
  function toNumber(text) {
    const t = String(text ?? '').replace(/[$€£₹,\s]/g, '');
    return t === '' || !isFinite(+t) ? null : +t;
  }

  // "https://www.CedarLodge.example/rooms" and "cedarlodge.example" are one company.
  const siteKey = (url) => String(url || '').toLowerCase().trim()
    .replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/[/?#].*$/, '');

  // Step 1: clean. Every change is counted, so the dashboard can show what was fixed.
  function clean(raw, config) {
    const asOf = toDay(config.asOf);
    const report = {
      rows: Object.fromEntries(Object.entries(raw).map(([k, v]) => [k, v.length])),
      duplicates: [], relabelled: 0,
      missing: { rooms: 0, region: 0 },
      dropped: { unknownAccount: 0, badDate: 0, futureDate: 0, badDeal: 0 },
    };

    const relabel = (field, value) => {
      const known = config.aliases[field][String(value).toLowerCase()] || '';
      if (known && known !== value) report.relabelled++;
      // An unknown segment keeps its name and scores 0 for fit. An unknown region gets no rep.
      return known || (field === 'segment' ? value : '');
    };

    const groups = new Map();
    for (const a of raw.accounts) {
      const key = siteKey(a.website) || 'id:' + a.account_id;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(a);
    }

    const idMap = new Map();
    const accounts = [];
    for (const group of groups.values()) {
      group.sort((a, b) => (toDay(a.created_on) ?? Infinity) - (toDay(b.created_on) ?? Infinity));
      const keep = { ...group[0] };
      for (const other of group.slice(1)) {
        for (const field in other) if (!keep[field]) keep[field] = other[field];
        report.duplicates.push({ kept: keep.name, merged: other.name });
      }
      group.forEach((a) => idMap.set(a.account_id, keep.account_id));
      const rooms = toNumber(keep.rooms);
      const region = relabel('region', keep.region);
      if (rooms === null) report.missing.rooms++;
      if (!region) report.missing.region++;
      accounts.push({
        id: keep.account_id, name: keep.name, site: siteKey(keep.website),
        segment: relabel('segment', keep.segment), region, rooms,
        software: keep.software, source: keep.source,
        owner: config.owners[region] || 'Unassigned',
        signals: [], activities: [], deals: [],
      });
    }

    const byId = new Map(accounts.map((a) => [a.id, a]));
    const find = (id) => byId.get(idMap.get(id));

    for (const kind of ['signals', 'activities']) {
      for (const e of raw[kind]) {
        const account = find(e.account_id);
        const day = toDay(e.date);
        if (!account || !config[kind][e.type]) report.dropped.unknownAccount++;
        else if (day === null) report.dropped.badDate++;
        else if (day > asOf) report.dropped.futureDate++;
        else account[kind].push({ day, type: e.type });
      }
    }
    for (const a of accounts) {
      a.signals.sort((x, y) => y.day - x.day);
      a.activities.sort((x, y) => y.day - x.day);
    }

    const deals = [];
    for (const d of raw.deals) {
      const account = find(d.account_id);
      const closedStage = d.stage === 'Won' || d.stage === 'Lost';
      const value = toNumber(d.value);
      if (!account || value === null || toDay(d.opened_on) === null || (closedStage && toDay(d.closed_on) === null)) { report.dropped.badDeal++; continue; }
      const deal = {
        id: d.deal_id, account, stage: d.stage, value, source: d.source, owner: account.owner,
        opened: toDay(d.opened_on), closed: toDay(d.closed_on), expected: toDay(d.expected_close),
        lastActivity: toDay(d.last_activity), nextStep: toDay(d.next_step_on), lostReason: d.lost_reason,
        open: !closedStage,
      };
      account.deals.push(deal);
      deals.push(deal);
    }

    const campaigns = raw.campaigns.map((c) => ({ source: c.source, month: c.month, spend: toNumber(c.spend) || 0, leads: toNumber(c.leads) || 0 }));
    report.kept = { accounts: accounts.length, signals: sum(accounts, (a) => a.signals.length), activities: sum(accounts, (a) => a.activities.length), deals: deals.length };
    return { accounts, deals, campaigns, report };
  }

  // Step 2: score. Three parts from 0 to 100, using only what was known on that day.
  function parts(account, day, config) {
    const f = config.fit;
    const band = account.rooms === null ? null : f.rooms.find((b) => account.rooms >= b.min);
    const fit = (f.segment[account.segment] || 0) + (band ? band.points : 0) + (f.software[account.software] || 0);

    // Events fade: after one half-life an event is worth half its points.
    const decay = (list, rules) => list
      .filter((e) => e.day <= day)
      .map((e) => ({ ...e, worth: rules[e.type].points * Math.pow(0.5, (day - e.day) / rules[e.type].halfLife) }));
    const signals = decay(account.signals, config.signals);
    const activities = decay(account.activities, config.activities);
    return {
      fit: Math.min(100, fit),
      intent: Math.min(100, sum(signals, (s) => s.worth)),
      engagement: Math.min(100, sum(activities, (s) => s.worth)),
      signals: signals.sort((a, b) => b.worth - a.worth),
    };
  }

  // Weighted average of the three parts. Dividing by the total weight keeps the
  // score between 0 and 100 even when the weights do not add up to 100.
  function combine(p, weights) {
    const total = weights.fit + weights.intent + weights.engagement;
    if (!total) return 0;
    return (p.fit * weights.fit + p.intent * weights.intent + p.engagement * weights.engagement) / total;
  }
  // Tier A is shown as "High" priority, B as "Medium" and C as "Low".
  const tierOf = (score, tiers) => (score >= tiers.A ? 'A' : score >= tiers.B ? 'B' : 'C');

  // Step 3: route. Who should act, and is it late?
  function queue(accounts, config, weights, tiers) {
    const asOf = toDay(config.asOf);
    // Leave out accounts that a rep is already selling to, customers, and anyone
    // who said no recently. Contacting them again would look careless.
    return accounts
      .filter((a) => !a.deals.some((d) => d.open || d.stage === 'Won' ||
        (d.stage === 'Lost' && asOf - d.closed < config.lostCooldownDays)))
      .map((a) => {
        const p = parts(a, asOf, config);
        const score = combine(p, weights);
        const tier = tierOf(score, tiers);
        const newest = a.signals.length ? a.signals[0].day : null;
        // A reply from the customer is not us getting in touch, so it does not count.
        const touch = a.activities.find((x) => x.type !== 'email_reply');
        const lastTouch = touch ? touch.day : null;
        // Waiting means they showed interest after the last time we contacted them.
        const waiting = newest !== null && (lastTouch === null || lastTouch < newest);
        const limit = config.responseDays[tier];
        let status = 'Watch';
        if (limit !== undefined) {
          if (!waiting) status = 'Contacted';
          else status = asOf - newest > limit ? 'Late' : 'Due';
        }
        return { account: a, parts: p, score, tier, newest, lastTouch, status, daysWaiting: waiting ? asOf - newest : 0 };
      })
      .sort((x, y) => y.score - x.score);
  }

  // Step 4: check the score against history. Each closed deal is scored on the day
  // it opened, so nothing that happened later can leak in.
  function historyParts(deals, config) {
    return deals.filter((d) => !d.open).map((d) => ({ won: d.stage === 'Won', parts: parts(d.account, d.opened, config) }));
  }
  // Win rate for each tier. A useful score has tier A well above tier B.
  function backtest(history, weights, tiers) {
    const out = { A: { n: 0, won: 0 }, B: { n: 0, won: 0 }, C: { n: 0, won: 0 } };
    for (const h of history) {
      const t = out[tierOf(combine(h.parts, weights), tiers)];
      t.n++;
      if (h.won) t.won++;
    }
    for (const t of Object.values(out)) t.rate = t.n ? t.won / t.n : 0;
    const won = history.filter((h) => h.won).length;
    return { tiers: out, n: history.length, won, rate: history.length ? won / history.length : 0 };
  }

  // Step 5: report. The functions below only count and add up.

  // Plain reasons an open deal may be stuck. An empty list means it looks healthy.
  function risks(deal, config) {
    const asOf = toDay(config.asOf);
    const out = [];
    if (deal.nextStep === null) out.push('No next step');
    else if (deal.nextStep < asOf) out.push('Next step ' + (asOf - deal.nextStep) + ' days late');
    if (deal.lastActivity !== null && asOf - deal.lastActivity > config.quietDays) out.push('Quiet for ' + (asOf - deal.lastActivity) + ' days');
    if (deal.expected !== null && deal.expected < asOf) out.push('Expected close has passed');
    return out;
  }

  // Where the quarter stands, for one rep or for 'All'.
  //   pace          what should be sold by today if sales came in evenly
  //   forecast      won, plus each open deal times the assumed chance for its stage
  //   forecastPast  won, plus all open deals times the win rate we really had
  //   coverage      open deals divided by the target that is left
  // The two forecasts can disagree. The dashboard leads with forecastPast, because
  // it rests on results and not on assumptions.
  function quarter(deals, config, owner) {
    const mine = owner === 'All' ? deals : deals.filter((d) => d.owner === owner);
    const asOf = toDay(config.asOf), start = toDay(config.quarter.start), end = toDay(config.quarter.end);
    const target = owner === 'All' ? sum(Object.values(config.targets), (x) => x) : config.targets[owner] || 0;
    const wins = mine.filter((d) => d.stage === 'Won' && d.closed >= start && d.closed <= asOf).sort((a, b) => a.closed - b.closed);
    const won = sum(wins, (d) => d.value);
    const pace = (target * (asOf - start + 1)) / (end - start + 1);
    const open = mine.filter((d) => d.open);
    const closing = open.filter((d) => d.expected !== null && d.expected <= end);
    const closed = mine.filter((d) => !d.open);
    const wonAll = closed.filter((d) => d.stage === 'Won');
    const winRate = closed.length ? wonAll.length / closed.length : 0;
    const left = Math.max(0, target - won);
    const pipeline = sum(closing, (d) => d.value);
    const series = [];
    let total = 0, i = 0;
    for (let day = start; day <= asOf; day++) {
      while (i < wins.length && wins[i].closed === day) total += wins[i++].value;
      series.push({ day, total });
    }
    return {
      start, end, asOf, target, won, pace, left, series, wins, open, closing, pipeline, winRate,
      closedCount: closed.length, wonCount: wonAll.length,
      openValue: sum(open, (d) => d.value),
      forecast: won + sum(closing, (d) => d.value * (config.stageChance[d.stage] || 0)),
      forecastPast: won + pipeline * winRate,
      coverage: left ? pipeline / left : null,
      coverageNeeded: winRate ? 1 / winRate : null,
    };
  }

  // Each account counts at the furthest step it reached.
  function funnel(accounts, owner) {
    const mine = owner === 'All' ? accounts : accounts.filter((a) => a.owner === owner);
    const has = (a, type) => a.activities.some((x) => x.type === type);
    const step = (a) => {
      if (a.deals.some((d) => d.stage === 'Won')) return 5;
      if (a.deals.length) return 4;
      if (has(a, 'meeting')) return 3;
      if (has(a, 'email_reply')) return 2;
      if (has(a, 'email_sent') || has(a, 'call')) return 1;
      return 0;
    };
    const reached = mine.map(step);
    return ['In the CRM', 'Contacted', 'Replied', 'Met', 'Deal opened', 'Won']
      .map((name, i) => ({ name, count: reached.filter((s) => s >= i).length }));
  }

  // What each lead source costs and what it brings back. Spend is campaign cost
  // only. Ratios are null when there is nothing to divide by, never zero.
  function channels(deals, campaigns) {
    const names = [...new Set([...campaigns, ...deals].map((x) => x.source))].filter(Boolean);
    return names.map((source) => {
      const spend = sum(campaigns.filter((c) => c.source === source), (c) => c.spend);
      const leads = sum(campaigns.filter((c) => c.source === source), (c) => c.leads);
      const mine = deals.filter((d) => d.source === source);
      const won = mine.filter((d) => d.stage === 'Won');
      const lost = mine.filter((d) => d.stage === 'Lost');
      const closed = won.length + lost.length;
      return {
        source, spend, leads, opened: mine.length, won: won.length, lost: lost.length,
        openValue: sum(mine.filter((d) => d.open), (d) => d.value), wonValue: sum(won, (d) => d.value),
        winRate: closed ? won.length / closed : 0,
        costPerWin: won.length ? spend / won.length : null,
        perDollar: spend ? sum(won, (d) => d.value) / spend : null,
      };
    });
  }

  // Win rate for each segment and source. Small groups are kept but counted,
  // so the dashboard can grey them out.
  function winGrid(deals) {
    const closed = deals.filter((d) => !d.open);
    const list = (pick) => [...new Set(closed.map(pick))].filter(Boolean).sort();
    const sources = list((d) => d.source);
    return {
      sources,
      rows: list((d) => d.account.segment).map((segment) => ({
        segment,
        cells: sources.map((source) => {
          const mine = closed.filter((d) => d.source === source && d.account.segment === segment);
          const won = mine.filter((d) => d.stage === 'Won').length;
          return { n: mine.length, won, rate: mine.length ? won / mine.length : 0 };
        }),
      })),
    };
  }

  // Why deals were lost, most common first.
  function lostReasons(deals) {
    const lost = deals.filter((d) => d.stage === 'Lost');
    const count = new Map();
    for (const d of lost) count.set(d.lostReason || 'Not recorded', (count.get(d.lostReason || 'Not recorded') || 0) + 1);
    return [...count].map(([reason, n]) => ({ reason, n })).sort((a, b) => b.n - a.n);
  }

  const api = { toDay, fromDay, toNumber, parseCsv, siteKey, clean, parts, combine, tierOf, queue, historyParts, backtest, risks, quarter, funnel, channels, winGrid, lostReasons };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.GtmEngine = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
