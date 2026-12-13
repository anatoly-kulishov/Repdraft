# SEO

Каноникал: `https://www.repdraft.xyz`. Хостинг: [hosting.md](hosting.md).

## Проверка

```bash
curl -sI https://www.repdraft.xyz/robots.txt
curl -s https://www.repdraft.xyz/sitemap.xml | head
```

Ожидание: `Sitemap: https://www.repdraft.xyz/sitemap.xml`, в sitemap только `.xyz` loc.

Пока жив DNS `.ru` (~до 15.12.2026): `repdraft.ru` / `www.repdraft.ru` → 308 на www.xyz.

## Webmaster

**Яндекс:** добавить `https://www.repdraft.xyz`, sitemap, главное зеркало = www (не apex). Подтверждение: HTML в `static/` или `PUBLIC_YANDEX_VERIFICATION`. Со старого `.ru`: «Переезд сайта».

**Google Search Console:** URL prefix `https://www.repdraft.xyz` (или Domain `repdraft.xyz` + DNS TXT). Meta: `PUBLIC_GOOGLE_SITE_VERIFICATION` на Vercel. Sitemap + Change of address со `.ru`.

После подтверждения: URL Inspection / переобход главной. После отключения `.ru` - убрать `LEGACY_HOSTS` в hooks.

Verification env (build-time):

```env
PUBLIC_GOOGLE_SITE_VERIFICATION=
PUBLIC_YANDEX_VERIFICATION=
```

## Иконка и логотип в поиске

| Что | Откуда | Кеш |
|---|---|---|
| favicon | `<link rel="icon">` + `/favicon.ico` | при переобходе |
| site logo | первый `og:image` (квадрат) + `Organization.logo` | недели |

Первый `og:image` - квадратный `/og-square.jpg?v=…`; широкий `/og-image.jpg` вторым и в `twitter:image`.

```bash
curl -sI https://www.repdraft.xyz/favicon.ico | rg -i 'HTTP/|content-type'
curl -sI https://repdraft.xyz/favicon.ico | rg -i 'HTTP/|content-type|location'
```

Apex для обычных путей → 308 на www; favicon/SEO paths на apex - passthrough (`APEX_PASSTHROUGH` в hooks). `/favicon.ico` отдаёт `+server.ts` с `Content-Type: image/x-icon`.

Не ломать:

- PNG-иконки кратные 48 (48 / 96 / 144 / 192); 16/32 для вкладок; 120 для Safari
- не ставить `sizes="any"` на ICO
- `Organization.logo` - `ImageObject` 512×512 (`buildOrganizationJsonLd`)
- `LOGO_IMAGE_PATH` и `FAVICON_CACHE_BUST` синхронно; после смены арта: `npm run icons:pwa`

## Мультиязычные зеркала `/en/*`

Канонический язык - русский (голые пути). EN под `/en/...` с self-canonical.

1. RU-роут + `SeoHead` + `alternates={ruEnAlternates(ruPath)}` (`ru` / `en` / `x-default` = RU)
2. EN-зеркало `src/routes/en/<path>/` - обёртка с `localeOverride` / `pathOverride`
3. Оба пути в `src/lib/seo/sitemap.ts`
4. Внутри зеркала ссылки остаются в `/en/...`; ссылки в приложение (`/builder`, `/live`) - без префикса

`resolvedLocale`: на `/en/*` UI всегда EN. Сейчас зеркала: `/tools/*`, `/programs/*`, `/exercise/:id`. Обзор: [public-tools.md](public-tools.md).
