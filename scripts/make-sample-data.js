// Writes the sample CSVs. Seeded, so it gives the same files every run.
// The files are messy on purpose: duplicates, blanks, odd labels, bad dates.
//
// Read this before quoting results: the chance of winning a deal is built here
// FROM the account's score. So the "does the score work?" chart shows how to run
// the check. It is not evidence that the score works on real customers.
const fs = require('fs');
const path = require('path');
const E = require('../engine.js');
const config = require('../config.json');

let seed = 77;
const rnd = () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const int = (a, b) => a + Math.floor(rnd() * (b - a + 1));
const pick = (list) => list[Math.floor(rnd() * list.length)];
const weighted = (pairs) => { let r = rnd() * pairs.reduce((s, p) => s + p[1], 0); for (const [v, w] of pairs) if ((r -= w) <= 0) return v; return pairs[0][0]; };

const asOf = E.toDay(config.asOf);
const FIRST = 'Cedar Harbour Maple Willow Amber Juniper Saffron Coral Birch Lantern Meadow Pebble Orchard Falcon Indigo Marble Clover Tamarind Driftwood Copper Hazel Monsoon Quartz Thistle Velvet Bramble Sandstone Lotus Alder Kestrel Fennel Granite Heron Ivory Jasmine Larkspur Mango Nutmeg Opal Poppy Rosewood Sparrow Teak Umber Verbena Walnut Zephyr Acacia Basalt Cinder'.split(' ');
const LAST = { 'Hotel group': ['Hotels', 'Collection', 'Hospitality'], 'Boutique hotel': ['House', 'Lodge', 'Inn', 'Courtyard'], 'Serviced apartments': ['Residences', 'Suites', 'Quarters'], Homestay: ['Homestay', 'Cottage', 'Retreat'] };
const ROOMS = { 'Hotel group': [70, 420], 'Boutique hotel': [14, 90], 'Serviced apartments': [18, 120], Homestay: [3, 14] };
const VALUE = { 'Hotel group': [16000, 38000], 'Boutique hotel': [5000, 12000], 'Serviced apartments': [6000, 14000], Homestay: [1800, 4200] };
const SOURCE_EFFECT = { Inbound: 0.35, Outbound: -0.75, Partner: 0.5, Referral: 0.7 };

const accounts = [], signals = [], activities = [], deals = [];
const used = new Set();
let dealNo = 1;

for (let i = 1; i <= 320; i++) {
  const segment = weighted([['Hotel group', 14], ['Boutique hotel', 38], ['Serviced apartments', 24], ['Homestay', 24]]);
  let name;
  let tries = 0;
  do {
    if (++tries > 5000) throw new Error('Out of unique names for ' + segment + '. Add more to FIRST or LAST.');
    name = pick(FIRST) + ' ' + pick(LAST[segment]);
  } while (used.has(name));
  used.add(name);
  const id = 'A' + String(i).padStart(4, '0');
  const created = asOf - int(20, 420);
  const row = {
    account_id: id, name, website: name.toLowerCase().replace(/ /g, '') + '.example', segment,
    region: weighted([['Asia', 34], ['Europe', 38], ['Americas', 28]]), rooms: int(...ROOMS[segment]),
    software: weighted([['Connected partner', 36], ['Other system', 38], ['Spreadsheets', 26]]),
    source: weighted([['Inbound', 34], ['Outbound', 38], ['Partner', 14], ['Referral', 14]]), created_on: E.fromDay(created),
  };
  accounts.push(row);

  // Interest comes in bursts: a few signals close together, then quiet.
  const mine = { signals: [], activities: [] };
  const add = (kind, day, type) => { if (day <= asOf) mine[kind].push({ day, type }); };
  const bursts = weighted([[0, 14], [1, 46], [2, 40]]);
  const starts = [];
  for (let b = 0; b < bursts; b++) {
    const start = int(created, asOf - 1);
    starts.push(start);
    for (let s = 0, n = int(1, 4); s < n; s++) {
      add('signals', start + int(0, 12), weighted([['guide_download', 30], ['pricing_visit', 28], ['new_property', 13], ['revenue_hire', 11], ['software_change', 10], ['demo_request', row.source === 'Inbound' ? 16 : 6]]));
    }
  }
  starts.sort((a, b) => a - b);

  const contacted = rnd() < 0.86;
  if (contacted) for (const s of starts.length ? starts : [created + 5]) {
    if (rnd() < 0.2) continue;
    const first = s + int(0, 9);
    add('activities', first, 'email_sent');
    if (rnd() < 0.6) add('activities', first + int(2, 5), 'email_sent');
    if (rnd() < 0.35) add('activities', first + int(2, 8), 'call');
    if (rnd() < 0.36) add('activities', first + int(1, 9), 'email_reply');
  }

  if (starts.length && contacted && rnd() < 0.66) {
    const met = starts[0] + int(5, 16);
    const opened = met + int(0, 6);
    if (opened < asOf - 2) {
      add('activities', met - int(2, 4), 'email_reply');
      add('activities', met, 'meeting');
      const ghost = { segment, rooms: row.rooms, software: row.software, signals: mine.signals, activities: mine.activities };
      const score = E.combine(E.parts(ghost, opened, config), config.weights);
      const chance = 1 / (1 + Math.exp(-(-6.0 + 0.076 * score + SOURCE_EFFECT[row.source])));
      const length = int(24, segment === 'Hotel group' ? 110 : 72);
      const closed = opened + length;
      const deal = { deal_id: 'D' + String(dealNo++).padStart(4, '0'), account_id: id, stage: '', value: Math.round(int(...VALUE[segment]) / 100) * 100, source: row.source, opened_on: E.fromDay(opened), closed_on: '', expected_close: '', last_activity: '', next_step_on: '', lost_reason: '' };
      if (closed <= asOf) {
        const won = rnd() < chance;
        deal.stage = won ? 'Won' : 'Lost';
        deal.closed_on = deal.last_activity = deal.expected_close = E.fromDay(closed);
        if (!won) deal.lost_reason = weighted([['No reply', 34], ['Price', 24], ['Chose competitor', 24], ['Missing feature', 18]]);
      } else {
        const done = (asOf - opened) / length;
        deal.stage = done < 0.25 ? 'Discovery' : done < 0.5 ? 'Demo' : done < 0.78 ? 'Proposal' : 'Negotiation';
        deal.expected_close = E.fromDay(closed + int(-14, 10));
        deal.last_activity = E.fromDay(Math.max(opened, asOf - (rnd() < 0.8 ? int(0, 9) : int(15, 34))));
        const r = rnd();
        deal.next_step_on = r < 0.09 ? '' : E.fromDay(r < 0.22 ? asOf - int(2, 15) : asOf + int(1, 12));
      }
      deals.push(deal);
    }
  }
  for (const s of mine.signals) signals.push({ account_id: id, date: E.fromDay(s.day), type: s.type });
  for (const s of mine.activities) activities.push({ account_id: id, date: E.fromDay(s.day), type: s.type });
}

// Some meetings never turn into a deal.
const withDeal = new Set(deals.map((d) => d.account_id));
for (const r of activities.filter((a) => a.type === 'email_reply' && !withDeal.has(a.account_id))) {
  const day = E.toDay(r.date) + int(2, 7);
  if (rnd() < 0.5 && day <= asOf) activities.push({ account_id: r.account_id, date: E.fromDay(day), type: 'meeting' });
}

// Now the mess that real exports have.
for (let i = 0; i < 16; i++) {
  const original = accounts[int(0, 319)];
  const id = 'A9' + String(i).padStart(3, '0');
  accounts.push({ ...original, account_id: id, name: pick([original.name.toUpperCase(), original.name + ' Ltd', original.name.toLowerCase()]), website: pick(['https://www.' + original.website + '/', 'http://' + original.website + '/rooms', 'WWW.' + original.website]), rooms: '', region: '', created_on: E.fromDay(E.toDay(original.created_on) + int(5, 60)) });
  const own = signals.filter((s) => s.account_id === original.account_id);
  if (own.length) own[own.length - 1].account_id = id;
}
for (const a of accounts.slice(0, 320)) {
  if (rnd() < 0.07) a.rooms = '';
  if (rnd() < 0.03) a.region = '';
  if (rnd() < 0.12) a.segment = { 'Hotel group': 'group', 'Boutique hotel': 'boutique', 'Serviced apartments': 'Serviced Apts', Homestay: 'home stay' }[a.segment];
  if (rnd() < 0.12) a.region = { Asia: 'APAC', Europe: 'EU', Americas: 'US', '': '' }[a.region];
}
signals.push({ account_id: 'A7001', date: '2026-10-02', type: 'pricing_visit' }, { account_id: 'A7002', date: '2026-09-14', type: 'guide_download' }, { account_id: 'A0011', date: '2026-13-04', type: 'pricing_visit' }, { account_id: 'A0042', date: '', type: 'demo_request' }, { account_id: 'A0077', date: '04/11/2026', type: 'pricing_visit' }, { account_id: 'A0100', date: '2027-01-03', type: 'demo_request' });

const SPEND = { Inbound: [2100, 2900, 34], Outbound: [3000, 3900, 26], Partner: [700, 1200, 9], Referral: [250, 500, 6] };
const campaigns = [];
for (let m = 0; m < 14; m++) {
  const month = new Date(Date.UTC(2025, 9 + m, 1)).toISOString().slice(0, 7);
  for (const source in SPEND) campaigns.push({ source, month, spend: int(SPEND[source][0], SPEND[source][1]), leads: Math.max(1, SPEND[source][2] + int(-5, 6)) });
}

const quote = (v) => (/[",\n]/.test(String(v)) ? '"' + String(v).replace(/"/g, '""') + '"' : v);
const write = (name, rows) => fs.writeFileSync(path.join(__dirname, '../data', name + '.csv'), [Object.keys(rows[0]).join(','), ...rows.map((r) => Object.values(r).map(quote).join(','))].join('\n') + '\n');
write('accounts', accounts.sort((a, b) => a.created_on.localeCompare(b.created_on)));
write('signals', signals.sort((a, b) => a.date.localeCompare(b.date)));
write('activities', activities.sort((a, b) => a.date.localeCompare(b.date)));
write('deals', deals);
write('campaigns', campaigns);
console.log({ accounts: accounts.length, signals: signals.length, activities: activities.length, deals: deals.length });
