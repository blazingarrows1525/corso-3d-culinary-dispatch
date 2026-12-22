# ADR 006: Predictions learned from real deliveries

- **Status:** Accepted, December 2026.
- **Files:** [`ml/train_ride_time.py`](../../ml/train_ride_time.py), [`ml/train_custody.py`](../../ml/train_custody.py), [`src/lib/ml/engine.ts`](../../src/lib/ml/engine.ts), [`src/lib/thermal.ts`](../../src/lib/thermal.ts)

## Context
The first models scored almost perfectly because they were marking their own homework:

- Lateness was learned from labels that a formula had produced, so its 0.98 AUC measured how well a forest recovers a formula.
- The strongest input of the temperature model, the cooling slope, was computed from the answer.
- The handling detector scored 1.0 because normal and abnormal readings came from ranges that never overlap.
- Ride time was distance divided by speed, about a third of what real rides take.

## Decision
1. **Ride time and lateness: real data.** Trained on 292,900 deliveries from the [Meituan and INFORMS TSL challenge](https://github.com/meituan/Meituan-INFORMS-TSL-Research-Challenge). Tested on 119,180 rides from later days and 80,295 rides in four areas the model never saw.
2. **Temperature: physics.** Newton's law of cooling fed by the predicted ride. The rate for a bag sits between two published measurements; the box is assumed to be two and a half times better. One function serves the whole site.
3. **Rough handling: simulated, and says so.** Nobody publishes recordings of dropped dinners.
4. **Seven checks before a model ships**, run by the training script. They include beating a straight line on both test sets, and honest ranges and odds.

| On rides it had never seen | Average error | Straight line | Distance ÷ speed | Inside the 90% range | Late AUC |
|---|---|---|---|---|---|
| Later days (119,180) | 4.86 min | 5.57 | 11.83 | 90.0% | 0.801 |
| New areas (80,295) | 3.80 min | 5.14 | 8.56 | 88.8% | 0.844 |

## Consequences
- **The ride model may not be used commercially.** The data is licensed CC BY-NC 4.0. A business would have to retrain on its own deliveries with the same script. The raw data is never committed.
- The riders were in one Chinese city over eight days. New York will differ, and the Predictions page says so.
- LaDe-D (4.5 million parcel deliveries) was tried on one city and left out: parcel rounds are nothing like a hot dinner going to one door.
- Python and TypeScript agree to within 1e-9 on 2,000 rides ([`tests/ml-parity.test.ts`](../../tests/ml-parity.test.ts)), and a million random rides produce no impossible answer ([`tests/ml-scale.mjs`](../../tests/ml-scale.mjs)).
