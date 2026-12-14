# Changelog

## v0.1.0 (14 December 2026, submitted to Netlify Unwrapped Track 2)

- The numbered notes on the chart are now the year's moments, worked out from the rows rather than written by the model: the furthest parcel, the first parcel abroad, the biggest parcel, and a town that ordered again months later. They show even while the story is being written.
- A far course that ended under the title box (Costa Mesa, the furthest parcel of my year) now lifts the chart until it shows. A home-waters inset at the top of the chart sits below the zoom buttons, and a year that cannot be found hides them.
- Each section says its own thing: the ledger no longer lists the furthest and the biggest parcel a second time, since they are numbered notes on the chart. The story is no longer told how the goods are made.
- Once the year has played, a small line by the zoom buttons says the ports open; it goes once a port has been opened. The customer card is drawn a few seconds after the year plays even if nobody scrolls to it, the photos load with the page, and the gaps between sections are smaller.
- A chart that spans the world no longer shrinks until the world shows twice. When a question's answer is a parcel under the title box (Melbourne, from the candle maker's North Carolina), the chart glides to bring it into open water.
- The story opens on one moment from the year (it may retell one of the chart's notes, in its own words), gives none of the ledger's totals and uses at most three dates. It is told from the orders, and its heading now says so. The model is no longer asked for notes, so the year's data carries none.
- The title box says the figures are queries on Netlify Database, with a link to the SQL, and says which files the upload takes. The totals across shops wait until there are three. "Most made" is now "Most sent".
- On phones, town names in the home-waters inset stay inside it, the degree labels along the top are thinned and keep clear of the zoom buttons, and there is room below the title box for Netlify's badge once the page is scrolled.
- The story is told as a small arc through the year, in date order: an early parcel, the furthest, a town that came back, the last parcel. Quiet spells come in only when nothing else is left.
- "Where did the parcels abroad go?" is answered as places: "The 16 parcels abroad went to United States (7), Italy (3), ...".
- "How these were worked out" says what it holds before it is opened: the number of SQL queries and their rows.
- On phones, the bar offers "Map your orders" until the page's own button shows whole, not half behind the bar.
- "Where did the parcels abroad go?" names every country and lights every parcel abroad. Before, it named only the country with the most and lit only its parcels. Other ranked answers now name the next few rows too.
- The first screen says who it is for ("Your shop's year, from one orders export"), names the SQL that finds each town among 281,186 places, and makes "Ask a question" a button beside "Try your own orders".
- The chart never zooms out so far that the world shows twice, and the cartouche is tighter on short laptop screens.
- On phones, the bar at the foot of the screen offers "Map your orders" whenever the page's own button is off the screen, so it is on the first screen too.
- The README drops the cross-shop total from its list, since it only shows once three real shops have made a year.
- The story is written by a stronger model, Claude (`claude-opus-5-5`) through AI Gateway's Anthropic endpoint, held to the story's JSON schema. Questions stay on the faster `gpt-6-luna`, which also writes the story if the gateway can't reach Claude. The story may now say plainly, at most twice, what a fact meant to the maker (a town that ordered again means someone came back).
- On phones, a bar in the chart's paper runs along the foot of the screen under Netlify's badge, so nothing on the page scrolls behind the badge. Once "Try your own orders" has scrolled away, the bar offers "Map your orders" on its left.
- "The query that answered it" now shows both steps: the shape the language model filled in through AI Gateway (fixed options, no SQL, no numbers), then the SQL the database ran.

- The chart zooms: + and − in its corner, a double-click, a trackpad or two-finger pinch, and a drag to move about once zoomed in. A plain scroll still scrolls the page, and one finger on a phone still scrolls until the chart is zoomed. Zoomed in, every town in view is named.
- Point at a port of call (tap it on a phone, or tap its name) to see the town, how far it is, and each parcel's date and what was in it.

- The year opens on home: the chart sits close on the seller's town, marks it with two spreading rings and "where every parcel starts", then pulls back as the first parcels leave. The month is lettered large in the corner as the year plays, and at the close a ripple runs out from home to every place a parcel reached.
- A made-up candle maker in Asheville, North Carolina, with its own sample file, so a year that starts outside Britain is one click away. Every chart is now drawn from its seller's side of the world, so courses across the Pacific are drawn whole instead of split at the date line.
- "The nearest parcel" leaves out parcels with no town (they have no distance), a parcel with no town is called that instead of a blank, and a parcel posted in the home town is "under a mile away".
- The chart keeps courses clear of the title box by measuring where the box really sits.

- The year plays smoothly and in about nine seconds: the coast is projected once and redrawn through a canvas transform, the still parts of the chart are kept between frames, and the land test for lettering is a lookup. Each parcel now flies out along its course and lands with a spreading ring. The share card is drawn only when you scroll near it.
- A question goes up on the chart's title box the moment it is asked, and the answer fades in over the year. A shared question link shows the whole year at once instead of playing it first. "Ask it a question" sits beside "Play the year again".
- Answers are fetched with GET and kept at Netlify's edge, purged with the year, so an example or a shared question comes back quickly.

- An answer lights up on the chart: its parcels drawn strong and named, the rest faded, the answer on the cartouche, the query one click away. The question box sits below the card.
- The story is built from the year's moments (first parcel abroad, a town that came back, the longest quiet spell) and leaves the ledger's figures to the ledger.
- The town with most parcels names every town level with it.
- The line that adds up every shop says it counts real shops and leaves the sample out.
- Ask the year a question. A text model through AI Gateway turns the question into one of a fixed set of query shapes (never SQL, never a number); the database runs it with every value bound as a parameter, scoped to that one year, and the page shows the answer, the SQL and its rows. A question asked before skips the model; only a hash of it is kept. A link can carry a question (`?ask=`).
- The first card on the home page carries the drawn picture straight away.
- Stronger figures, all in SQL: towns reached, the town with most parcels, the biggest parcel, and ties counted for the busiest day and longest run. Small peaks are no longer headline figures.
- The story is given those figures, leaves out small peaks and unplaced parcels, and its map notes don't repeat it.
- A made-up pottery's year at /y/made-up-pottery, one click from the headline.
- Years that span the globe fill the chart's width instead of shrinking to a strip.
- The drawn picture shown large beside the card, and bigger on the card.
- Shared links preview with their own title, miles and picture (edge function).
- One query across every shop's year, shown under the upload.
- Upload help names the Etsy and Shopify order exports; a file that can't be read lists its columns.

- Card shows the drawn picture every time: an older draw can no longer land on top of a newer one.
- The inset map on wide screens sits clear of the host's corner badge.
- The story adds listings of the same kind together; the maker's own story is written again under that rule.
- The home page writes its story if the database has none yet.
- Share image (og.png) of the landing chart, with absolute share tags.
- Even photo heights; upload preview shortens long item names at a word break.
- Page with the story, SQL workings, share card, workshop photos and an upload flow with a made-up sample file.
- Years in Netlify Database: GeoNames gazetteer, geocoding and stats in SQL.
- AI story and drawn card through Netlify AI Gateway, cards kept in Netlify Blobs.

- Order export parser that keeps only town, region, country, item, quantity and date.
- Database schema for a shop's year and its parcels.
- Private health check for Netlify Database and AI Gateway.
- Tests and CI.
