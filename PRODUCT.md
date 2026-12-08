# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Small online sellers, usually one person making things by hand and shipping them from home. At the end of the year they want to see where their work went and have something true and good-looking to post to their customers. The first user is the maker behind this project: a one-person shop selling wooden curtain poles and holdbacks, made and shipped from Whitstable, Kent, since 2020.

Second audience: hackathon judges (Netlify's CEO and SVP Product) who open the live site cold, with no input, and decide in seconds whether it is original, delightful and fits the "year in review" theme.

## Product Purpose

"Drop in your orders. See how far your work travelled this year."

A seller drops in the year's orders export and gets their shop's year: every parcel on a map with the total miles travelled, the best seller, the busiest day, the furthest customer, and one card worth sharing with customers. Success: a maker leaves with a card they can post and a true picture of their year.

## Positioning

It is made from a real seller's real year, not a demo dataset. The site opens on the maker's own 2026 (every parcel, real towns, real items) before a visitor does anything. The parcels are rows in a database and the numbers are worked out from them; the AI reads the item titles and tells the year in the seller's terms (what was made and where it went), which a script could not.

## Operating Context

- The visitor lands with no input: the map plays the year in date order from Whitstable, and the big number counts up.
- "Try your own shop" is the second step: the seller drops in their marketplace's orders export. The file is read in the browser.
- Each shop's year gets a share link backed by the database.
- Sellers find it through sellers' groups on social media; most will open it on a phone.

## Capabilities and Constraints

- Customer data never leaves the browser in identifiable form: only town or region, country, item, variation, quantity and date. No buyer name, street, postcode or order number is ever stored or shown. The page says so in one plain line.
- Places are matched with a bundled open dataset (GeoNames, CC BY 4.0, credited on the page), never by sending addresses to a third party.
- Netlify Database stores every parcel; miles, rankings, busiest day and streaks come from SQL. A small "how this was worked out" panel shows it.
- Netlify AI Gateway narrates the year and draws the shareable card. Image generation is capped per day; the maker's own card is drawn once and cached.
- Runs on Netlify's Free credit plan, shared with another project: the landing page must cost nothing to serve (the maker's year is precomputed and static).
- Must stay live and free until 31 December 2026.
- Neutral name: no marketplace name, logo or "Wrapped" in the name, tagline or art. Help text refers to "your marketplace's orders export". Working title "Shop Year"; final name undecided.

## Brand Commitments

- Voice: first person, the maker speaking about their own year ("my poles went to seven countries").
- The maker's real shop name appears on the page with a link to the shop (name and URL to be supplied).
- No em dashes in any copy.

## Evidence on Hand

- The maker's real 2026 orders (kept private, outside the repo): 77 orders, 145 items, 8 Jan to 4 Dec 2026, 7 countries (UK, US, Italy, the Netherlands, Ireland, Switzerland, Germany). Products: reclaimed-wood-style curtain poles (lengths 120 to 360 cm, diameters 28, 35 and 50 mm) and holdbacks (small and large).
- Real photos of the products, workshop or town: coming from the maker. None yet; do not invent or stock-substitute them.
- No testimonials or other sellers' years yet. Do not fabricate any.

## Product Principles

1. Real before demo: every number on the landing page is true and comes from a real year.
2. The year plays itself: no click is needed to see the point.
3. Privacy is visible: the seller can see what leaves their computer and what does not.
4. The platform does the work in plain sight: the database and the AI each power something a visitor can see.
5. Made for makers: the voice and the card are things a maker would be proud to post.

## Accessibility & Inclusion

- Works on a phone first. Animation respects reduced-motion preferences (the year is shown complete, without playback). The map's numbers are also available as text.
