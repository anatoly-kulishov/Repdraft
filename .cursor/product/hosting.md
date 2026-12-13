# Web hosting

**Прод:** [https://www.repdraft.xyz](https://www.repdraft.xyz) на Vercel (`@sveltejs/adapter-vercel`).

| | |
|---|---|
| Deploy | Git integration on `main` |
| Canonical | `https://www.repdraft.xyz` (apex `repdraft.xyz` → www) |
| E2E | `E2E=1` → `adapter-node` + `node build` (`scripts/e2e-server.mjs`) |
| Legacy | `repdraft.ru` / `www.repdraft.ru` → 308 на xyz до ~15.12.2026 |

## Env (Vercel)

Public: `PUBLIC_SITE_URL=https://www.repdraft.xyz`, `PUBLIC_SUPABASE_*`, `PUBLIC_PRIVACY_*`, verification meta.

Private (см. `.env.example`): `SUPABASE_SERVICE_ROLE_KEY` (durable AI quota на serverless), billing, AI, SMTP/feedback.

```bash
PUBLIC_SITE_URL=https://www.repdraft.xyz npm run build
```

Из РФ ответы через зарубежный edge иногда обрезаются (~16 КБ). Проба: `npm run check:rf`.

## Cutover до 15.12.2026

1. Domains `www.repdraft.xyz` + `repdraft.xyz` на Vercel; DNS `.xyz` по кабинету
2. Env на Vercel (список выше)
3. Supabase Auth: Site URL + redirects на `.xyz`
4. YooKassa webhook: `https://www.repdraft.xyz/api/billing/webhook/yookassa`
5. GSC / Яндекс: [seo.md](seo.md)
6. EAS: `EXPO_PUBLIC_WEB_ORIGIN=https://www.repdraft.xyz`
7. После 15.12: убрать `LEGACY_HOSTS` из `src/hooks.server.ts`

SEO: [seo.md](seo.md). Роли клиентов: [delivery.md](delivery.md).
