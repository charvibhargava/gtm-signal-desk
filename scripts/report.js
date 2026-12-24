// Prints the dashboard's main numbers in the terminal: node scripts/report.js
const fs = require('fs');
const path = require('path');
const E = require('../engine.js');
const config = require('../config.json');
const raw = Object.fromEntries(['accounts', 'signals', 'activities', 'deals', 'campaigns'].map((n) => [n, E.parseCsv(fs.readFileSync(path.join(__dirname, '../data', n + '.csv'), 'utf8'))]));
const desk = E.clean(raw, config);
const q = E.quarter(desk.deals, config, 'All');
const list = E.queue(desk.accounts, config, config.weights, config.tiers);
const count = (f) => list.filter(f).length;
console.log('Cleaning', JSON.stringify({ ...desk.report, duplicates: desk.report.duplicates.length }));
console.log('Quarter', { won: q.won, target: q.target, pace: Math.round(q.pace), forecast: Math.round(q.forecast), pipeline: q.pipeline, coverage: q.coverage?.toFixed(2), needed: q.coverageNeeded?.toFixed(2), winRate: q.winRate.toFixed(3), closed: q.closedCount, open: q.open.length, closing: q.closing.length });
for (const o of ['Asha', 'Lena', 'Marco', 'Unassigned']) { const r = E.quarter(desk.deals, config, o); console.log(' ', o, { won: r.won, target: r.target, pace: Math.round(r.pace), forecast: Math.round(r.forecast) }); }
console.log('Queue', { total: list.length, A: count((x) => x.tier === 'A'), B: count((x) => x.tier === 'B'), C: count((x) => x.tier === 'C'), late: count((x) => x.status === 'Late'), lateA: count((x) => x.status === 'Late' && x.tier === 'A'), due: count((x) => x.status === 'Due') });
console.log('At risk', q.open.filter((d) => E.risks(d, config).length).length);
console.log('Funnel', E.funnel(desk.accounts, 'All').map((s) => s.name + ' ' + s.count).join(', '));
console.table(E.channels(desk.deals, desk.campaigns).map((c) => ({ ...c, winRate: c.winRate.toFixed(2), costPerWin: Math.round(c.costPerWin), perDollar: c.perDollar?.toFixed(2) })));
console.log('Backtest', JSON.stringify(E.backtest(E.historyParts(desk.deals, config), config.weights, config.tiers)));
