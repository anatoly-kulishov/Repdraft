# Web hosting

**Прод:** [https://www.repdraft.xyz](https://www.repdraft.xyz) на Vercel (`@sveltejs/adapter-vercel`).

| | |
|---|---|
| Deploy | Git integration on `main` |
| Canonical | `https://www.repdraft.xyz` (apex HTML → www; apex favicon = 200, без 308) |
| E2E | `E2E=1` → `adapter-node` + `node build` (`scripts/e2e-server.mjs`) |
| Legacy | `repdraft.ru` / `www.repdraft.ru` → 308 на xyz до ~15.12.2026 |

## Env (Vercel)

Public: `PUBLIC_SITE_URL=https://www.repdraft.xyz`, `PUBLIC_SUPABASE_*`, `PUBLIC_PRIVACY_*`, verification meta.

Private (см. `.env.example`): `SUPABASE_SERVICE_ROLE_KEY` (durable AI quota на serverless), billing, AI, SMTP/feedback.

```bash
PUBLIC_SITE_URL=https://www.repdraft.xyz npm run build
```

## Cloudflare proxy

Зона `.xyz` проксируется Cloudflare (оранжевое облако). Vercel в Domains пишет
«Proxy Detected» - это ожидаемо, не ошибка: WAF/DDoS-митигацию Vercel отдаём
Cloudflare. Оставляем прокси включённым.

Обязательные настройки, иначе сайт ломается:

- SSL/TLS = **Full (strict)**; Flexible даёт редирект-loop.
- **Rocket Loader выключен** - ломает гидрацию SvelteKit.
- Auto Minify не включать (функция устарела).
- Cache rules: не кешировать HTML, `/api/*`, `/auth*` и ответы с `Set-Cookie`;
  `/_app/immutable/*` и картинки кешировать можно.
- `clientIp()` (`src/lib/server/clientIp.ts`) читает первый `X-Forwarded-For`;
  Cloudflare кладёт туда реальный IP клиента, поэтому квоты AI и лимиты по IP
  продолжают работать.

После правок в Cloudflare: `npm run check:rf` (gzip главной в бюджете) и вход
через Turnstile.

## RF без VPS (бесплатная митигация)

Из РФ ответы через зарубежный edge иногда обрезаются (~16 КБ на ответ). Платного RF-зеркала нет.

- Первый HTML ужат: iOS splash и boot-скрипты в `static/boot/*` (не inline в `src/app.html`).
- Цель: gzip главной стабильно меньше 12 КБ (`npm run check:rf` проверяет бюджет).
- Follow-on: `catalog`/`workouts`/`fx` CSS в nested layouts; `modulepreload` chunks режутся в `hooks.server.ts`; Inter только latin+cyrillic; SW не precache thumbs; Phosphor в отдельном chunk.
- При битой загрузке: баннер «Обновить» из `/boot/load-guard.js` (~4 с).
- Проба из текущей сети: `npm run check:rf`.
- Следующий платный шаг при необходимости: RF VPS / geo-DNS зеркало.

## Cutover до 15.12.2026

1. Domains `www.repdraft.xyz` + `repdraft.xyz` на Vercel; DNS `.xyz` по кабинету
2. На apex в Vercel Domains **не** ставить Redirect to www (ломает favicon для Яндекса). HTML-редирект: CF Page Rules + `vercel.json`
3. Env на Vercel (список выше), включая AI/`GIGACHAT_*`
4. Supabase Auth: Site URL + redirects на `.xyz`
5. Platega callback: `https://www.repdraft.xyz/api/billing/webhook/platega`
6. GSC / Яндекс: [seo.md](seo.md); после смены домена - переобход главной ради favicon
7. EAS: `EXPO_PUBLIC_WEB_ORIGIN=https://www.repdraft.xyz`
8. После 15.12: убрать `LEGACY_HOSTS` из `src/hooks.server.ts`

SEO: [seo.md](seo.md). Роли клиентов: [delivery.md](delivery.md).
