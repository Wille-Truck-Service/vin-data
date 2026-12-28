# Change log

What changed in how this works, newest first. New data from NHTSA isn't listed here. Each update is a run under [Actions](https://github.com/Wille-Truck-Service/vin-data/actions/workflows/update.yml), and `about.json` on the site says which month is live.

| Date | What changed | Why | Pull request |
|---|---|---|---|
| Dec 27, 2026 | The monthly audit also compares the website's copy of the vehicle names file | Only the decoder's copy was compared, and a names file that differs would show the wrong truck's recalls | [#7](https://github.com/Wille-Truck-Service/vin-data/pull/7) |
| Dec 27, 2026 | Recalls, bulletins, owner complaints, investigations and crash ratings for each vehicle, refreshed daily | The Research page on willetruck.com | [#6](https://github.com/Wille-Truck-Service/vin-data/pull/6) |
| Dec 24, 2026 | Monthly audit of the published data | Catch mistakes the daily check can't | [#3](https://github.com/Wille-Truck-Service/vin-data/pull/3) |
| Dec 24, 2026 | Ties and gliders read the way NHTSA reads them; 20,000 VINs checked on each run | Match NHTSA more closely | [#2](https://github.com/Wille-Truck-Service/vin-data/pull/2) |
| Dec 24, 2026 | First version: NHTSA's database, refreshed daily | Read a VIN without asking NHTSA each time | [#1](https://github.com/Wille-Truck-Service/vin-data/pull/1) |

## Housekeeping
Dec 26, 2026: finished branches that can be deleted. `build` (666fecb), `exact-match` (7b1e42f) and `monthly-audit` (d67cc55) are already in `main`. `trial` (03fa428) held a test build.
