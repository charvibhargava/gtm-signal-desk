# GTM signal desk

A go-to-market dashboard that turns messy CRM exports into a ranked list of accounts to contact, and shows whether the quarter is on track.

All data here is invented. The pretend company sells a booking tool to independent hotels.

## What it answers

| View | Question |
|---|---|
| Overview | Will we hit the quarter, and what should we do first? |
| Accounts | Who should each rep contact today, and why now? |
| Channels | Which source is worth the money? |
| Scoring | Does the score separate deals we win from deals we lose? |
| Data | What was wrong with the raw files, and what was fixed? |

## Run it

You need Node for the tests (built and tested on version 24) and Python 3 for the local server. There is nothing else to install.

```bash
npm start
```

Then open http://localhost:8080.

```bash
npm test
```

`npm run report` prints the main numbers in the terminal. `npm run data` rebuilds the sample files.

## How it works

1. **Clean.** Merge accounts that share a website, make labels consistent, and drop events with bad dates or unknown accounts. Every change is counted.
2. **Score.** Each account gets three parts from 0 to 100:
   - Fit (40%): segment, number of rooms, booking software.
   - Intent (40%): buying signals such as a demo request or a pricing visit.
   - Engagement (20%): replies, calls and meetings.
3. **Route.** Region decides the rep. Tier A (65 and up) should hear from us within 1 day of a new signal, tier B (45 and up) within 5 days.
4. **Report.** Pace, forecast, coverage, deals at risk, funnel and channel results.

Signals fade. A pricing visit is worth 35 points on the day, half that after 10 days, and a quarter after 20.

## Choices worth explaining

- **Two forecasts.** One uses a chance for each deal stage, the other uses the past win rate. When they disagree, the stage chances need checking.
- **No looking ahead.** To test the score, each closed deal is scored using only what was known on the day it opened.
- **Small groups are faded.** A 100% win rate on one deal means nothing, so cells with fewer than 5 closed deals are greyed out.
- **Merging on website, not name.** Names vary too much. Two companies sharing one website would be merged by mistake.

## Limits

- The sample deals were generated with a link between score and winning. The scoring check shows the method. It is not evidence that the score works on real customers.
- The points, stage chances and response times in `config.json` are starting guesses, not learned from data.
- Spend is campaign cost only, without salaries.
- It reads files. It is not connected to a live CRM.
- "Mark as contacted" is saved in the browser only.

## Files

| File | What it does |
|---|---|
| `engine.js` | All the cleaning, scoring, routing and maths |
| `app.js`, `index.html`, `style.css` | The dashboard |
| `config.json` | Points, tiers, reps, targets, stage chances |
| `data/` | Five sample CSV files |
| `scripts/` | Sample data generator and terminal report |
| `test/` | Tests for the engine |

## Next steps

- Read from a live CRM on a schedule instead of files.
- Send each rep their late accounts every morning.
- Learn the points from real closed deals.
