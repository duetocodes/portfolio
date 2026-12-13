# duetocodes project guide
This is my personal portfolio site: duetocodes.com

## Business Goals
- This portfolio is intended to rank for:
  - frontend developer
  - vue developer
  - vue.js developer
  - nuxt developer
  - nuxt.js developer
- SEO and discoverability are important.
- Accessibility and performance are important.
- Prefer solutions that improve Core Web Vitals.
- Avoid changes that reduce SSR or crawlability.

## Major Features
- Portfolio project showcase
- Homepage
- Tech Stack page
- Currency Converter
- Treasury Yield Visualiser
- Typing Speed Game
- Know Your Viewport
- Cloudflare Turnstile Demo
- Multi-language support
- Strapi-backed content

## Stack
- Nuxt 4
- Vue 3
- TypeScript
- Tailwind CSS
- i18n locales: en, zh, th, tr
- Deployed on Vercel

## Scope
- These instructions apply to the entire repository.
- This is a Nuxt 4 SSR portfolio application. Keep changes focused and preserve the existing Nuxt auto-import and Vue Composition API patterns.

## Runtime and Setup
- Use Node 22. Run `nvm use` to select the version pinned in `.nvmrc`.
- Install dependencies with `npm ci` when starting from a clean checkout.
- Run the sibling Strapi project at `../duetocodes-strapi` when working with CMS content locally. The local API base is `http://localhost:1337/api`.
- Start local development with `npm run dev`.

## Local Production Build and Deployment
- Build on this machine with Strapi running. Nuxt fetches CMS content during prerendering and includes it in the generated pages and payloads. Vercel serves these pages while the local CMS is offline.
- Clean up generated Nuxt files and caches with `npx nuxt cleanup`.
- Use the linked Vercel project and its local production environment settings to build with `npx vercel build --prod`. This writes the deployment artifacts to `.vercel/output`.
- Publish the local build with `npx vercel deploy --prebuilt --prod`. Strapi content edits go live after a fresh local build and deploy.

## Verification
- Run `npm run lint` after code changes.
- Run `npm run typecheck` after TypeScript or Vue changes. This runs on every commit through Husky.
- Run `npm run test:i18n` when changing locale files or user-facing copy. This also runs on every commit through Husky.
- Run `npm run build` for changes that affect Nuxt config, dependencies, routing, layouts, pages, server routes, or production rendering.
- The production build prerenders routes and may exercise server-side content fetching. If it fails, distinguish code failures from missing environment variables or unavailable external services.

## Project-specific verification

Apply the checklist for each feature the change affects. Report which cases were verified, whether they used live data or fixtures, and any gaps in verification. Add a regression test for a specific failure when existing tests would miss it.

### Treasury Yield Visualiser

- Exercise both Year and Month modes with historical, recent, and cross-year ranges, including the 2023–2024 archive boundary. Confirm the 3-month, 2-year, and 10-year yields and spread view use dates in chronological order, with each published date appearing once.
- Simulate January before Treasury's first release. A range spanning the year boundary shows verified observations through the latest published date, and a January-only range shows **No data**. Confirm **Data through** matches the last plotted observation.
- Select a range with blank yields, such as December 2008. Confirm that blank yields and their affected spreads show gaps, published zeros plot correctly, and the first blank value in each loaded range triggers one localized warning. Check that changing the date range can trigger a new warning and switching between Standard and Spread shares the warning for the current range.
- Simulate an upstream load or parse failure and a chart-render failure. Confirm the chart stays hidden, the app displays the `AppError` panel, and **Try Again** restores the chart after recovery.

### Currency Converter

- Use known rates to check the calculation, the displayed rounding, and the rate shown after swapping source and target. Include a source currency that does not support decimal input.
- Change the amount and switch currency pairs in quick succession. Confirm the result follows the latest inputs even when an earlier request finishes later.
- Simulate failures from both Wise endpoints. Confirm the app surfaces the error, offers a retry, and shows the correct conversion after recovery.

## Architecture
- `app/app.vue` owns the global shell, navigation, locale-aware headings, global metadata, and schema.org person data.
- `app/pages/` contains the public routes. Project demos live under `app/pages/projects/`.
- `app/layouts/project/item.vue` is the shared project-detail layout. Project detail pages set `layout: 'project-item'`, `slugId`, and `slugLabel` with `definePageMeta`.
- `server/api/` contains Nitro API routes. Keep upstream credentials server-side through private runtime config; never expose tokens to client code.
- `schema-types/` contains shared Zod schemas and their inferred TypeScript types. Reuse schema validation at request boundaries instead of adding ad hoc validation.
- `i18n/locales/` contains flat locale JSON files. Treat `i18n/locales/en.json` as the source of truth for keys and placeholders.

## External Services and Environment Variables
- Strapi backs portfolio content through the `/api/about-me`, `/api/projects`, `/api/projects/:slugId`, and `/api/tech-stacks` proxy routes. Configure `NUXT_STRAPI_API_BASE` and `NUXT_STRAPI_READ_ONLY_TOKEN`.
- Cloudinary serves portfolio images and tech stack icons. Configure `NUXT_PUBLIC_CLOUDINARY_CLOUD_NAME`.
- Wise backs the currency converter through `/api/wise-currencies` and `/api/wise-rates`. Configure `NUXT_WISE_SANDBOX_API_BASE` and `NUXT_WISE_SANDBOX_READ_ONLY_TOKEN`.
- OpenAI backs the typing-game passage and coaching feedback routes. Configure `NUXT_OPENAI_API_KEY` for the build and runtime. Prerendering the typing game fetches its starting passage.
- The Treasury Yield Visualiser reads yields from Treasury's archive CSVs and uses Treasury's latest publication date as the cutoff.
- Cloudflare Turnstile uses `NUXT_PUBLIC_TURNSTILE_SITE_KEY` for the widget and `NUXT_TURNSTILE_SECRET_KEY` for server-side verification.

## SEO Rules
- Preserve SSR rendering.
- Prefer semantic HTML.
- Each page should have a unique title and description.
- Use useSeoMeta for page metadata.
- Preserve canonical URLs and hreflang tags.
- Avoid introducing client-only rendering for important content.
- Do not remove prerendered routes without justification.

## Routing Rules
- Preserve existing URL structures.
- Do not rename routes without explanation.
- Locale routes must remain consistent across languages.
- Add new public routes to `basePrerenderRoutes` in `nuxt.config.ts`. In `public/sitemap.xml`, add a `<url>` entry for each locale's canonical URL, with the same complete set of language alternates on each entry.
- Consider SEO impact before introducing dynamic routes.

## i18n Rules
- Supported locales:
  - en
  - zh
  - th
  - tr
- English is the source locale.
- New translation keys must first be added to en.json.
- Do not hardcode user-facing text.
- Prefer existing translation keys before creating new ones.

## Content Ownership
- Portfolio content originates from Strapi unless otherwise specified.
- Do not move CMS-managed content into static files.
- Maintain compatibility between frontend expectations and Strapi response structures.
- Preserve existing API contracts when possible.

## Editing Conventions
- Preserve the repository ESLint style: semicolons are required, and existing single-quote usage should remain consistent.
- Prefer arrow functions for helpers and callbacks where they preserve the required behavior.
- Keep user-facing strings in all locale files rather than hard-coding translated UI copy in components or pages.
- When adding a project detail page, update the page metadata, shared navigation/headings where applicable, Strapi content expectations, and locale keys together.
- Prefer existing Nuxt composables such as `useFetch`, `useSeoMeta`, `useHead`, and runtime config helpers over introducing parallel patterns.
- Do not commit generated output or local-only files such as `.nuxt/`, `.output/`, `.vercel/`, `node_modules/`, or `.env` files.

## Agent Behaviour
Before making changes:
1. Explain the problem.
2. Explain the proposed solution.
3. Identify impacted files.
4. Prefer minimal changes.
5. Avoid large refactors unless requested.
When unsure:
- Ask for clarification.
- Do not guess business requirements.
