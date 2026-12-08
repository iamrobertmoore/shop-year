# Shop Year (working title)

Drop in your orders. See how far your work travelled this year.

A small online seller drops in the year's orders export and sees every parcel on a map, with the miles it travelled, the best seller, the busiest day and a card to share with customers.

## Privacy

The orders file is read in your browser. Only town or region, country, item, quantity and date are kept. Buyer names, streets, postcodes and order numbers never leave your computer.

## Built with

- Netlify Database: every parcel is a row; miles, rankings and streaks are worked out in SQL.
- Netlify AI Gateway: narrates the year from the item titles.

## Develop

```bash
pnpm install
pnpm test
pnpm dev
```

## Credits

Place data from [GeoNames](https://www.geonames.org/), licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).

## Licence

MIT
