# GTM signal desk

A sales dashboard that tells a team who to contact today and why, which deals are stuck, and whether the quarter is on track. It is made to be read by managers who are not technical.

It starts from messy CRM files and does the cleaning, scoring and forecasting itself.

**[Open the live dashboard](https://charvibhargava.github.io/gtm-signal-desk/)**

[![The Overview page, with four key numbers, sales against plan and a list of what to do first](docs/overview.jpg)](https://charvibhargava.github.io/gtm-signal-desk/)

All data here is invented. The pretend company sells a booking tool to independent hotels.

## What each page answers

| Page | Question |
|---|---|
| Overview | Will we hit the target, and what should we do first? |
| Accounts | Who should each rep contact today, and why now? |
| Lead sources | Which source is worth the money, and where do we lose deals? |
| How it works | How is the score built, does it work, and what was fixed in the data? |

## How it works

1. **Clean.** Merge accounts that share a website, make labels consistent, and drop events with bad dates or unknown accounts. Every change is counted.
2. **Score.** Each account gets three parts from 0 to 100:
   - Good match for us (40%): type of hotel, number of rooms, booking software.
   - Interest shown (40%): signs such as a demo request or a visit to the pricing page.
   - Talking with us (20%): replies, calls and meetings.
3. **Route.** The region decides the rep. High priority accounts (65 and up) should hear from us within 1 day of a new sign of interest, medium ones (45 and up) within 5 days.
4. **Check.** Score every finished deal as it looked on the day it opened, then compare win rates.
5. **Report.** Sales against plan, expected finish, stalled deals and lead sources.

Interest fades. A pricing visit is worth 35 points on the day, half that after 10 days, and a quarter after 20.

## Choices worth explaining

- **Two forecasts.** One uses an assumed chance for each deal stage. The other uses the win rate the team really had. The dashboard leads with the second and shows the first beside it.
- **No looking ahead.** The score check only uses what was known on the day each deal opened.
- **Small groups are grey.** A 100% win rate on one deal means nothing, so groups with fewer than 5 finished deals are greyed out.
- **Merging on website, not name.** Names vary too much. The weak spot is two companies that share one website, which would be merged by mistake.
- **Plain words.** The screen says "accounts to contact" and "stalled deals" where a CRM might say "tier A" and "pipeline at risk".

## Limits

- The sample deals were made with a link between score and winning. The score check shows the method. It is not evidence that the score works on real customers.
- The points, stage chances and response times in `config.json` are starting guesses, not learned from data.
- Spend is campaign cost only, without salaries.
- It reads files. It is not connected to a live CRM.
- "Mark as contacted" is saved in your browser only.

## Try it

Open **https://charvibhargava.github.io/gtm-signal-desk/**. There is nothing to install.

## Work on the code

You need Python 3 for the local preview and Node for the tests (built and tested on version 24). There is nothing else to install.

| Command | What it does |
|---|---|
| `npm start` | Previews the dashboard on your computer, on port 8080 |
| `npm test` | Runs the tests |
| `npm run report` | Prints the main numbers in the terminal |
| `npm run data` | Rebuilds the sample files |

## Files

| File | What it does |
|---|---|
| `engine.js` | All the cleaning, scoring, routing and maths |
| `app.js`, `index.html`, `style.css` | What you see on the screen |
| `config.json` | Points, priorities, reps, targets, stage chances |
| `data/` | Five sample CSV files |
| `scripts/` | Sample data generator and terminal report |
| `test/` | Tests for the engine |

## Next steps

- Read from a live CRM on a schedule instead of files.
- Send each rep their overdue accounts every morning.
- Learn the points from real finished deals.
