# vin-data

NHTSA's vehicle database (vPIC), split into small files so a web page can read a VIN on its own, without asking NHTSA each time. Used by the VIN tool on [willetruck.com](https://willetruck.com).

## What happens every day

1. **Look.** About 3 AM Central, a job checks whether NHTSA has posted a new database. They do about once a month. If there's nothing new, it stops.
2. **Build.** It downloads the database and splits it into one file per manufacturer code (the first three characters of a VIN).
3. **Check.** It reads 20,000 VINs, different ones each time, with our code and with NHTSA's own decoder. If more than 0.5% differ, or manufacturers go missing, nothing is published.
4. **Publish.** The files go to `https://wille-truck-service.github.io/vin-data/v1/`.

If anything fails, the site keeps the last good data and an issue is opened here.

To run it by hand: **Actions → Update from NHTSA → Run workflow**.

## What's in here

| | |
|---|---|
| `src/decode.mjs` | Reads a VIN from the files. The website has its own copy (`wts-vin-decode.js`), so an update here never changes code on the live site, only data. |
| `src/build.mjs` | Makes the files from NHTSA's database |
| `src/sample.mjs`, `src/compare.mjs` | The check against NHTSA |
| `scripts/` | Finds, downloads and questions NHTSA's database |
| `test/vins.txt` | Real VINs that are always checked |
| `reference/` | NHTSA's own decode instructions, which `decode.mjs` follows |

## What NHTSA's data can't tell you

- **Heavier trucks and trailers can be either of two years.** The year letter repeats every 30 years, and only cars, pickups and vans have a second character that settles it. The decoder returns both.
- **Vehicles before model year 1995** are covered less completely. Before 1981 there was no standard VIN.
- **Trailers** come with little detail: usually no weight rating, axle capacity or brakes.
- **Nothing here says which parts fit.**

The data comes from the [National Highway Traffic Safety Administration](https://vpic.nhtsa.dot.gov/) and is reported to them by the manufacturers. NHTSA doesn't endorse this project.
