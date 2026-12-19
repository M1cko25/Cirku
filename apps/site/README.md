# @cirku/site

Landing page (downloads per OS) and docs site, as static source (Phase 7.7, ADR-076). **Not deployed.**

- `npm run dev -w @cirku/site` → http://127.0.0.1:4322
- `npm run build -w @cirku/site` → `apps/site/dist/` (upload to any static host: GitHub Pages, Cloudflare Pages, ...)
- Download cards point at the GitHub Releases `latest` page (`src/downloads.ts`).
- `docs/own-supabase.html` is the Phase 10 guide stub.
- No pricing: there is no hosted cloud (ADR-048).
