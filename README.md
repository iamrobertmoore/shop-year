# Shop Year

[![Every parcel of my 2026 shop year on a sea chart, arcing out from Whitstable: 43,131 miles.](public/og.png)](https://shop-year.netlify.app)

**Drop in your orders. See how far your work travelled this year.**

[Live site](https://shop-year.netlify.app) · [A made-up pottery's year](https://shop-year.netlify.app/y/made-up-pottery) · [A made-up US candle maker's year](https://shop-year.netlify.app/y/made-up-candles) · [The sample file](public/sample/made-up-pottery-export.csv)

I make wooden curtain poles and holdbacks in Whitstable and sell them online as [creationsfromrob](https://www.etsy.com/uk/shop/creationsfromrob). Every one goes out as a parcel from my house, and all the marketplace gives me at the end of the year is a spreadsheet of where they went.

Shop Year puts that spreadsheet on a sea chart. It opens on my own 2026: 77 parcels, 145 pieces, seven countries, 43,131 miles as the crow flies. The year plays out in date order on a sea chart, then a language model tells it from the rows in my voice, and there's a card I can post to the people who bought from me.

Any small seller can do the same with their own orders export. The file is read in the browser and only town, county, country, item, quantity and date are sent. Buyer names, streets, postcodes and order numbers never leave their computer.

| Try this | Watch what happens |
| --- | --- |
| Open [the live site](https://shop-year.netlify.app) | My year plays out parcel by parcel, then the numbered notes (the furthest parcel, the first abroad, the biggest, a town that ordered again) land on the chart |
| Press + on the chart, or pinch it, then point at any port | The chart closes in and names every town in view; each port opens to show its parcels, dates and what was in them |
| Open "How these were worked out" under the notes | Every figure in the ledger, with the SQL that worked it out and the rows it returned |
| [Ask the year "How many parcels went abroad?"](https://shop-year.netlify.app/?ask=How%20many%20parcels%20went%20abroad%3F) or type your own question under the card | A model picks the query, the database answers it, the parcels it's about light up on the chart with the answer on the cartouche, and "See the query" shows the SQL and the rows |
| Press "a potter in Yorkshire" or "a candle maker in North Carolina" under the headline | Two more shops' years, made from sample files through the same upload, each with its own story and picture. The US one is drawn from its own side of the world |
| Press "pottery shop's file" at the bottom | 80 order lines become a new share link with its own chart, a story written from the item titles and a card with a drawn picture |

## How it uses Netlify

| # | What | What it does | Where |
| --- | --- | --- | --- |
| 1 | **Netlify Database** holds every parcel as a row | A shop's year is a share link at `/y/<slug>`, read back from Postgres | [netlify/lib/years.ts](netlify/lib/years.ts), [0001_parcels.sql](netlify/database/migrations/0001_parcels.sql) |
| 2 | **Places are found in SQL** | 281,186 places from GeoNames live in the database. Each town is matched exactly, then allowing one slip of spelling, then by region, so "West Yirkshire" still lands in West Yorkshire. No address goes to a third-party geocoder | [netlify/lib/geocode.ts](netlify/lib/geocode.ts), [0002_places.sql](netlify/database/migrations/0002_places.sql) |
| 3 | **The figures are SQL** | Miles, best seller, towns reached, the town with most parcels, the biggest parcel, busiest day and longest run (with ties counted, so two towns level on 7 are both named), countries and months are thirteen queries. The page shows each query and its rows | [statQueries in years.ts](netlify/lib/years.ts#L65) |
| 4 | **Questions answered in SQL** | A visitor types a question about the year. A fast text model on AI Gateway (`gpt-6-luna`) fills in a fixed query shape (group by town, month or item, filter by place, kind, months or miles) and never writes SQL or states a number. The SQL is built from whitelisted pieces with every value bound as a parameter and the year as `$1`, so a question can only read that shop's parcels. The answer is worded from the rows, the parcels it's about light up on the chart, and the page shows the query | [netlify/lib/ask.ts](netlify/lib/ask.ts), [ask.mts](netlify/functions/ask.mts) |
| 5 | **One query across every shop** | Once three real shops have made a year, a line under the upload adds them all up in one query (the made-up samples are left out) | [totals.mts](netlify/functions/totals.mts) |
| 6 | **AI Gateway writes the story** | Claude (`claude-opus-5-5`, through AI Gateway's Anthropic endpoint) reads the item titles, the towns and the SQL figures and writes the year in the maker's voice. It also gives each listing a plain name, so "Gorgeous reclaimed wood style rustic curtain rod rail poles in various sizes..." becomes "curtain pole" on the chart and the card. Before it's stored the reply is cleaned (dashes and exclamation marks taken out) and checked for length and marketing words, with one retry that spells out what failed. If the gateway can't reach that model, a faster OpenAI model (`gpt-6-luna`) writes it instead | [netlify/lib/ai.ts](netlify/lib/ai.ts), [story.mts](netlify/functions/story.mts) |
| 7 | **AI Gateway draws the card's picture** | An image model draws the goods as parcels on the quay of the maker's own town, as an engraving like the ones on old sea charts. The picture is kept in Netlify Blobs and set into a 1080 by 1350 card with the chart and the figures | [card.mts](netlify/functions/card.mts), [src/card.ts](src/card.ts) |

A shared year's page gets its own title, miles and picture in the HTML from an edge function ([year-meta.ts](netlify/edge-functions/year-meta.ts)), so a link posted to customers previews as that shop's year. Each year's API response is cached at the edge with a cache tag, and purged when its story or picture is written, so the landing page doesn't wake the database for every visitor. Story, picture and question calls have daily caps, a question asked before is answered without the model (only a hash of it is kept), and uploads are rate-limited per visitor.

## Privacy

The orders export holds buyers' names and addresses. [src/lib/parse.ts](src/lib/parse.ts) reads it in the browser and keeps six fields. Order numbers are replaced by a running parcel count. The page shows the first rows of exactly what will be sent before anything goes.

## Things that broke and how I fixed them

- **A typo put a parcel in the wrong county.** "West Yirkshire" didn't match any region. The geocoder now falls back to trigram similarity on region names in SQL ([geocode.ts](netlify/lib/geocode.ts)).
- **The story treated one product as two.** My holdbacks are listed twice, small and large, and the first story said they "accounted for 71 and one sold item". The prompt now adds listings of the same kind together, and a one-off migration cleared the stored story so it was written again ([0017](netlify/database/migrations/0017_retell_robert_story.sql)).
- **The card lost its picture.** The plain card and the one with the picture were drawn at the same time, and sometimes the plain one finished last. Only the latest draw lands now ([src/main.ts](src/main.ts)).
- **Courses over the pole.** A parcel to the far north of the map drew a great circle that looped off the top of the chart. Courses that pass above 72° north are drawn as a bowed line instead ([src/chart.ts](src/chart.ts)).

## Develop

```bash
pnpm install
pnpm test
netlify dev
```

`netlify dev` runs the site with a local database. Apply the migrations with `netlify database migrations apply`. The AI calls only run on a deployed site.

## Credits

Place data from [GeoNames](https://www.geonames.org/), licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Coastlines from [Natural Earth](https://www.naturalearthdata.com/). Type is Spectral.

## Licence

MIT
