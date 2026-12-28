# vin-data

NHTSA's data, split into small files a web page can read on its own. Used by [willetruck.com](https://willetruck.com). There are two parts:

- **VIN files.** NHTSA's vehicle database (vPIC), for reading a VIN without asking NHTSA each time.
- **Research files.** NHTSA's recalls, bulletins, owner complaints, investigations and crash ratings, one set per vehicle, for the Research page.

## What happens every day

1. **VIN files.** About 3 AM Central, a job checks whether NHTSA has posted a new vehicle database. They do about once a month. If so, it splits it into one file per manufacturer code (the first three characters of a VIN), then reads 20,000 VINs, different ones each time, with our code and with NHTSA's own decoder. If more than 0.5% differ, or manufacturers go missing, nothing is published. If there's nothing new, the VIN files stay as they are.
2. **Research files.** It downloads NHTSA's recall, bulletin, complaint, investigation and rating files, which change daily, and sorts them by vehicle. If there are fewer records than before, or trucks we know are missing, nothing is published.
3. **Publish.** Both go out together, to `https://wille-truck-service.github.io/vin-data/v1/` and `https://wille-truck-service.github.io/vin-data/research/v1/`.

If anything fails, the site keeps the last good data and an issue is opened here.

To run it by hand: **Actions → Update from NHTSA → Run workflow**.

## What happens every month

On the 22nd, an audit checks the live site from the outside and adds the result to the issue called **Monthly audit log**. It looks at:

- **Current data.** Is the site on NHTSA's newest database, are the research files fresh, and is the daily check still running?
- **The files customers use.** About 1,500 VINs, half of them truck and trailer makers a shop sees, read from the published files and compared with NHTSA's live lookup.
- **Vehicles we know.** Trucks and trailers in `test/known.txt` whose year and make are certain. This catches mistakes NHTSA makes too.
- **NHTSA's rules.** Has NHTSA changed how it decodes since ours was written?
- **The website's copies.** Are the decoder and the vehicle names file on willetruck.com still the ones tested here?

If something needs a look, it opens a separate issue. To run it by hand: **Actions → Monthly audit → Run workflow**.

This repo is public, so never add a customer's VIN to it.

## What's in here

| | |
|---|---|
| `src/decode.mjs` | Reads a VIN from the files. The website has its own copy (`wts-vin-decode.js`), so an update here never changes code on the live site, only data. |
| `src/build.mjs` | Makes the files from NHTSA's database |
| `src/sample.mjs`, `src/check.mjs`, `src/compare.mjs` | The check against NHTSA before publishing |
| `src/audit.mjs` | The monthly audit |
| `src/research/names.mjs` | One name for each vehicle, since NHTSA spells them many ways. The website has its own copy (`wts-research-names.js`). |
| `src/research/symptoms.mjs` | The words that put a complaint or bulletin under a symptom. Plain word matching, nothing else. |
| `src/research/build.mjs`, `src/research/check.mjs` | Makes the research files, and checks them before publishing |
| `scripts/` | Finds, downloads and questions NHTSA's data |
| `test/vins.txt` | Real VINs that are always checked |
| `test/known.txt` | Vehicles whose year and make are certain |
| `test/research.mjs` | Checks for vehicle names and symptom words |
| `CHANGELOG.md` | What changed in how this works |
| `reference/` | NHTSA's own decode instructions, which `decode.mjs` follows |

## What NHTSA's data can't tell you

- **Heavier trucks and trailers can be either of two years.** The year letter repeats every 30 years, and only cars, pickups and vans have a second character that settles it. The decoder returns both.
- **Vehicles before model year 1995** are covered less completely. Before 1981 there was no standard VIN.
- **Trailers** come with little detail: usually no weight rating, axle capacity or brakes.
- **Nothing here says which parts fit.**
- **Recalls are matched by year, make and model.** Whether one truck is part of a recall, and whether it's been fixed, only NHTSA's or the maker's VIN check can say.
- **Complaints are what owners reported.** NHTSA doesn't confirm each one. VINs, phone numbers, emails and cities are left out here, and the newest 1,000 for each model year are kept in full (all are counted).

The data comes from the [National Highway Traffic Safety Administration](https://vpic.nhtsa.dot.gov/) and is reported to them by the manufacturers. NHTSA doesn't endorse this project.
