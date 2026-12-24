// Run with: node --test
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const E = require('../engine.js');
const config = require('../config.json');

const account = (id, extra = {}) => ({ account_id: id, name: 'Test ' + id, website: id + '.example', segment: 'Boutique hotel', region: 'Europe', rooms: '40', software: 'Connected partner', source: 'Inbound', created_on: '2026-01-01', ...extra });
const deal = (id, extra = {}) => ({ deal_id: 'D' + id, account_id: id, stage: 'Demo', value: '1000', source: 'Inbound', opened_on: '2026-10-01', closed_on: '', expected_close: '2026-12-01', last_activity: '2026-11-19', next_step_on: '2026-11-25', lost_reason: '', ...extra });
const raw = (x) => ({ accounts: [], signals: [], activities: [], deals: [], campaigns: [], ...x });
const asOf = E.toDay(config.asOf);

test('CSV: commas, quotes, line breaks and Windows endings', () => {
  assert.deepEqual(E.parseCsv('a,b\r\n"x, y","say ""hi"""\r\n"line\nbreak",2\r\n\r\n'), [{ a: 'x, y', b: 'say "hi"' }, { a: 'line\nbreak', b: '2' }]);
});
test('dates: impossible and wrongly written dates are refused', () => {
  assert.equal(E.toDay('2026-13-04'), null);
  assert.equal(E.toDay('2026-02-30'), null);
  assert.equal(E.toDay('04/11/2026'), null);
  assert.equal(E.fromDay(E.toDay('2026-11-20')), '2026-11-20');
});
test('duplicates merge on website, keep the oldest record and fill its blanks', () => {
  const { accounts, report } = E.clean(raw({
    accounts: [account('new', { website: 'https://www.Same.example/rooms', rooms: '55', created_on: '2026-03-01' }), account('old', { website: 'same.example', rooms: '', created_on: '2026-01-01' })],
    signals: [{ account_id: 'new', date: '2026-11-01', type: 'pricing_visit' }],
  }), config);
  assert.equal(accounts.length, 1);
  assert.equal(accounts[0].id, 'old');
  assert.equal(accounts[0].rooms, 55);
  assert.equal(accounts[0].signals.length, 1, 'signals on the duplicate move to the kept record');
  assert.equal(report.duplicates.length, 1);
});
test('accounts with no website are never merged together', () => {
  assert.equal(E.clean(raw({ accounts: [account('a', { website: '' }), account('b', { website: '' })] }), config).accounts.length, 2);
});
test('bad events are dropped and counted', () => {
  const { report } = E.clean(raw({ accounts: [account('a')], signals: [
    { account_id: 'nobody', date: '2026-11-01', type: 'pricing_visit' }, { account_id: 'a', date: 'soon', type: 'pricing_visit' },
    { account_id: 'a', date: '2027-01-01', type: 'pricing_visit' }, { account_id: 'a', date: '2026-11-01', type: 'pricing_visit' }] }), config);
  assert.deepEqual(report.dropped, { unknownAccount: 1, badDate: 1, futureDate: 1, badDeal: 0 });
  assert.equal(report.kept.signals, 1);
});
test('a signal is worth half its points after one half-life', () => {
  const life = config.signals.pricing_visit.halfLife;
  const { accounts } = E.clean(raw({ accounts: [account('a')], signals: [{ account_id: 'a', date: E.fromDay(asOf - life), type: 'pricing_visit' }] }), config);
  assert.ok(Math.abs(E.parts(accounts[0], asOf, config).intent - config.signals.pricing_visit.points / 2) < 1e-9);
});
test('scoring on a past day ignores everything that happened later', () => {
  const { accounts } = E.clean(raw({ accounts: [account('a')], signals: [{ account_id: 'a', date: '2026-11-10', type: 'demo_request' }], activities: [{ account_id: 'a', date: '2026-11-11', type: 'meeting' }] }), config);
  const before = E.parts(accounts[0], E.toDay('2026-11-09'), config);
  assert.equal(before.intent, 0);
  assert.equal(before.engagement, 0);
});
test('scores stay between 0 and 100, and zero weights do not crash', () => {
  assert.equal(E.combine({ fit: 100, intent: 100, engagement: 100 }, config.weights), 100);
  assert.equal(E.combine({ fit: 50, intent: 50, engagement: 50 }, { fit: 0, intent: 0, engagement: 0 }), 0);
});
test('queue: late, contacted, and accounts that should not be there', () => {
  const ids = ['late', 'done', 'open', 'won', 'lostnow', 'lostold'];
  const desk = E.clean(raw({
    accounts: ids.map((id) => account(id, { segment: 'Hotel group', rooms: '200' })),
    signals: ids.flatMap((id) => [{ account_id: id, date: '2026-11-17', type: 'demo_request' }, { account_id: id, date: '2026-11-17', type: 'new_property' }]),
    activities: [{ account_id: 'done', date: '2026-11-18', type: 'call' }],
    deals: [deal('open'), deal('won', { stage: 'Won', closed_on: '2026-11-01' }), deal('lostnow', { stage: 'Lost', closed_on: '2026-11-01' }), deal('lostold', { stage: 'Lost', opened_on: '2026-01-05', closed_on: '2026-02-01' })],
  }), config);
  const status = Object.fromEntries(E.queue(desk.accounts, config, config.weights, config.tiers).map((x) => [x.account.id, x.status]));
  assert.deepEqual(status, { late: 'Late', done: 'Contacted', lostold: 'Late' });
});
test('quarter: only wins inside the quarter count, and coverage uses deals due this quarter', () => {
  const ids = ['a', 'b', 'c', 'd'];
  const { deals } = E.clean(raw({ accounts: ids.map((id) => account(id)), deals: [
    deal('a', { stage: 'Won', value: '5000', closed_on: '2026-10-05' }), deal('b', { stage: 'Won', value: '9000', opened_on: '2026-08-01', closed_on: '2026-09-30' }),
    deal('c', { value: '20000' }), deal('d', { value: '70000', expected_close: '2027-02-01' })] }), config);
  const q = E.quarter(deals, config, 'All');
  assert.equal(q.won, 5000);
  assert.equal(q.pipeline, 20000);
  assert.equal(q.coverage, 20000 / (240000 - 5000));
  assert.equal(q.series.at(-1).total, 5000);
});
test('risks: missing step, late step, quiet deal, passed close date', () => {
  const { deals } = E.clean(raw({ accounts: [account('a'), account('b')], deals: [deal('a', { next_step_on: '', last_activity: '2026-10-20' }), deal('b', { next_step_on: '2026-11-15', expected_close: '2026-11-01' })] }), config);
  assert.deepEqual(E.risks(deals[0], config), ['No next step', 'Quiet for 31 days']);
  assert.deepEqual(E.risks(deals[1], config), ['Next step 5 days late', 'Expected close has passed']);
});

test('real files: money with symbols, a source with no campaign, broken deals', () => {
  const desk = E.clean(raw({ accounts: [account('a', { segment: 'Resort' }), account('b')], deals: [deal('a', { value: '$1,200', source: 'Event' }), deal('b', { value: 'tbc' }), deal('b', { stage: 'Won', closed_on: '' })], campaigns: [{ source: 'Inbound', month: '2026-10', spend: '$2,000', leads: '10' }] }), config);
  assert.equal(desk.deals.length, 1);
  assert.equal(desk.deals[0].value, 1200);
  assert.equal(desk.report.dropped.badDeal, 2);
  assert.equal(desk.accounts[0].segment, 'Resort', 'an unknown segment keeps its name');
  assert.deepEqual(E.channels(desk.deals, desk.campaigns).map((c) => [c.source, c.spend, c.opened]), [['Inbound', 2000, 0], ['Event', 0, 1]]);
});

test('sample data: every total agrees with a separate count of the raw files', () => {
  const load = (n) => E.parseCsv(fs.readFileSync(path.join(__dirname, '../data', n + '.csv'), 'utf8'));
  const files = { accounts: load('accounts'), signals: load('signals'), activities: load('activities'), deals: load('deals'), campaigns: load('campaigns') };
  const desk = E.clean(files, config);
  const q = E.quarter(desk.deals, config, 'All');
  const wonRaw = files.deals.filter((d) => d.stage === 'Won' && d.closed_on >= '2026-10-01' && d.closed_on <= '2026-11-20').reduce((t, d) => t + +d.value, 0);
  assert.equal(q.won, wonRaw);
  assert.equal(E.channels(desk.deals, desk.campaigns).reduce((t, c) => t + c.opened, 0), files.deals.length);
  const steps = E.funnel(desk.accounts, 'All').map((s) => s.count);
  assert.deepEqual(steps, [...steps].sort((a, b) => b - a), 'funnel never grows');
  const b = E.backtest(E.historyParts(desk.deals, config), config.weights, config.tiers);
  assert.equal(b.tiers.A.n + b.tiers.B.n + b.tiers.C.n, files.deals.filter((d) => ['Won', 'Lost'].includes(d.stage)).length);
  const grid = E.winGrid(desk.deals).rows.flatMap((r) => r.cells).reduce((t, c) => t + c.n, 0);
  assert.equal(grid, b.n);
  const owners = ['Asha', 'Lena', 'Marco', 'Unassigned'].reduce((t, o) => t + E.quarter(desk.deals, config, o).won, 0);
  assert.equal(owners, q.won, 'reps plus unassigned add up to the team');
});
