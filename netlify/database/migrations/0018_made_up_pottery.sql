-- A made-up seller's year at a fixed address, so a visitor can see a second year in one click.
-- It is the year first made through the upload flow from public/sample/made-up-pottery-export.csv
-- (every buyer in that file is invented), copied under the slug made-up-pottery with a plain shop name
-- and without one order line the sample file had twice. The story and picture are written afresh.

INSERT INTO years (slug, shop_name, shop_url, home_town, home_region, home_country, home_lat, home_lng)
SELECT 'made-up-pottery', 'Moorside Pottery, a made-up shop', '', home_town, home_region, home_country, home_lat, home_lng
FROM years
WHERE slug = '57tv-hebden-bridge'
ON CONFLICT (slug) DO NOTHING;

INSERT INTO parcels (year_id, sale_date, town, region, country, item, variation, quantity, lat, lng, miles, parcel, kind, placed_by)
SELECT DISTINCT ON (p.parcel, p.item, p.variation, p.quantity, p.sale_date)
       n.id, p.sale_date, p.town, p.region, p.country, p.item, p.variation, p.quantity, p.lat, p.lng, p.miles, p.parcel, p.kind, p.placed_by
FROM parcels AS p
JOIN years AS o ON o.id = p.year_id AND o.slug = '57tv-hebden-bridge'
JOIN years AS n ON n.slug = 'made-up-pottery'
WHERE NOT EXISTS (SELECT 1 FROM parcels AS q WHERE q.year_id = n.id)
ORDER BY p.parcel, p.item, p.variation, p.quantity, p.sale_date, p.id;
