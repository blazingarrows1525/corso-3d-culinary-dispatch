# CORSO

Dinner delivery that shows how hot your food is, all the way to the door. Order from five sample kitchens, follow the ride across a 3D Lower Manhattan, and check the signed record afterwards.

**Live:** https://corso-3d-culinary-dispatch.vercel.app

It is a demonstration. The kitchens, riders and orders are made up and nothing is charged. The photographs, buildings, streets, weather and the delivery data behind the predictions are real.

Built with Next.js 16.5, React 19, TypeScript, Tailwind CSS 4, three.js, and Postgres in production or SQLite on your machine.

## Run it

```bash
npm ci
cp .env.example .env.local   # then set the two secrets, 32 characters or more each
npm run db:seed
npm run dev
```

Leave `DATABASE_URL` out to use a local SQLite file. On a host with several servers, such as Vercel, set it to a Postgres URL. Without it every server keeps its own temporary database, so orders and sign-ins can disappear.

`npm run db:connect` puts the Postgres address from `.env.local` on Vercel, prepares the tables and redeploys.

`npm run db:seed` is safe to repeat. It fills an empty database and refreshes the menu text, and never touches prices, people or orders.

## What is real, modelled or made up

| Part | Where it comes from |
|---|---|
| Food, kitchens, riders | Real photographs. Relief, moving light and steam are drawn on top of them. |
| Heat view | Modelled from the photograph and the serving temperature. Not a thermal camera. |
| City | 20,482 real buildings and the real street network, with New York's sun and weather right now. |
| Ingredients on the counter | Photogrammetry scans, ray traced in the browser on capable graphics cards. |
| Ride time and chance of being late | Learned from real deliveries. |
| Temperature at the door | A cooling law, with rates based on published measurements and one stated assumption. |
| Rough handling | Learned from simulated sensor readings. |
| Kitchens, orders, reviews | Made up. |

Sources and licences: [CREDITS.md](./CREDITS.md) and the `/credits` page.

## Predictions

Results on real rides the model never saw while learning:

| | Average error | Straight line | Distance ÷ speed | Inside the 90% range | Late AUC |
|---|---|---|---|---|---|
| Later days (119,180 rides) | 4.86 min | 5.57 | 11.83 | 90.0% | 0.801 |
| New areas (80,295 rides) | 3.80 min | 5.14 | 8.56 | 88.8% | 0.844 |

The riders worked in one Chinese city over eight days, so New York will differ. The `/ml-gates` page shows the same figures, seven checks and a form to try your own ride. The reasoning is in [ADR 006](./docs/adr/006-predictions-from-real-deliveries.md).

**The ride model is for non-commercial use only**, because the [Meituan data](https://github.com/meituan/Meituan-INFORMS-TSL-Research-Challenge) it learned from is licensed CC BY-NC 4.0. This research was supported by data provided by Meituan. To retrain, download the data yourself and run [`ml/train_ride_time.py`](./ml/train_ride_time.py).

## Security

- Staff passwords come from environment variables, or are random when unset. Visitors can only get their own throwaway customer or rider account.
- Kitchens, riders, customers and support can each make only their own changes to an order. Handing over needs the customer's six-digit code, and five wrong tries lock it.
- Every delivery step is signed together with the one before it, so changing or removing one breaks the record.
- Sign-ins can be ended from any device at once, limits on repeated attempts are shared between servers, and pages run under a strict content security policy.

More in [ADR 003](./docs/adr/003-auth-sandbox-csp-security.md).

## Checks

```bash
npm run lint && npx tsc --noEmit
npm test                                   # orders, roles, codes, signed records, assistant
npx tsx --test tests/ml-parity.test.ts     # the site's predictions against the Python originals
npm run ml:check                           # retrain the handling detector, then a million predictions
npm run build
npm run test:browser                       # journeys, 3D rules and known attacks in a real browser
npx -y @lhci/cli autorun                   # speed and accessibility on a throttled phone
```

`npm run test:browser` needs a build first and a real graphics card for the 3D part. It starts its own servers with empty databases. Add `e2e`, `3d` or `attacks` to run one part.

`npx tsx tests/multi-instance-verify.mjs` starts two servers on the Postgres in `.env.local` and checks that a sign-out, an order update and the login limit on one reach the other. It leaves a test account behind, so point it at a development database.

## Decisions

| | |
|---|---|
| [001](./docs/adr/001-database-neon-postgres.md) | Postgres in production, SQLite locally |
| [002](./docs/adr/002-realtime-postgres-listen-notify.md) | Live updates between servers |
| [003](./docs/adr/003-auth-sandbox-csp-security.md) | Accounts, demo sandboxes and security headers |
| [005](./docs/adr/005-photographs-scans-and-a-real-city.md) | Photographs, scans and a real city in place of modelled dishes |
| [006](./docs/adr/006-predictions-from-real-deliveries.md) | Predictions from real deliveries |
