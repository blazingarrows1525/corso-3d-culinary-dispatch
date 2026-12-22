# Credits

The full list, with a link to every photograph, scan and dataset, is published at `/credits` and kept in [`src/app/credits/page.tsx`](./src/app/credits/page.tsx). Add a line there whenever you add an asset.

| What | Source | Licence |
|---|---|---|
| Most photographs | Unsplash | [Unsplash licence](https://unsplash.com/license) |
| Four dish photographs | jules:stonesoup, simpleprovisions, sarahstierch on Flickr | CC BY 2.0 (three), CC0 (one) |
| Ingredient scans and café light | Poly Haven | CC0 |
| Buildings, shoreline, parks | NYC Open Data | Open data |
| Streets | © OpenStreetMap contributors | ODbL |
| Live weather | Open-Meteo | CC BY 4.0 |
| Ride times and lateness | [Meituan and INFORMS TSL Research Challenge](https://github.com/meituan/Meituan-INFORMS-TSL-Research-Challenge) | **CC BY-NC 4.0** |
| Archivo typeface, cut down, in `src/app/fonts` | The Archivo Project Authors | [SIL OFL 1.1](./src/app/fonts/Archivo-OFL.txt) |
| Ambient occlusion pass, in `src/vendor` | three.js authors | MIT |

This research was supported by data provided by Meituan.

**Non-commercial only:** [`src/lib/ml/ride-model.json`](./src/lib/ml/ride-model.json) was learned from the Meituan data. Retrain it on your own deliveries with [`ml/train_ride_time.py`](./ml/train_ride_time.py) before using this project in a business.
