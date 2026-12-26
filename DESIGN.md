# StrikeSignal Matchday

The site is a Counter-Strike 2 calendar, results archive and tournament viewer.
Start with the editorial cover on the home page. Keep recurring decisions, scores
and tournament evidence in compact lists with consistent card edges.

[Interface contract](web/DESIGN.md) · [Component gallery](https://cs2-predictor-ebon.vercel.app/#/system) · [Artwork credits](docs/assets/home/SOURCES.md)

React, TypeScript, Vite, Tailwind and shadcn/Base UI are the product stack.
Use the components in `web/components` and the semantic tokens in `web/styles.css`.
Extend the case matrix and the rendered gallery before adding a layout exception.
Run `npm run check` and `npm run test:product` before publishing.
