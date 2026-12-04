# Repdraft Pro (billing + recognize)

All model calls are one access class: program recognition (photo / Excel → plan draft) and the text AI (plan draft, smart tune, builder tune). Sacred loop, CSV history import, coach and manual planning never call a model, so they stay free regardless of the policy below.

**Access policy (`AI_ACCESS_POLICY`).** Current production stance **without ИП / YooKassa**: `auth` - any signed-in account gets AI with free daily caps; Pro entitlement only raises caps (manual grant). Guests still 401. When checkout is live: switch to `pro` (paywall for free accounts). `open` is self-host / local Ollama (Pro caps, no identity).

**Manual Pro (ops):** upsert `public.entitlements` for `user_id` (`status=active`, `plan=monthly|yearly`, `provider=yookassa` or `stripe`, `current_period_end` in the future) and/or set Auth `app_metadata`: `pro=true`, `pro_until`, `pro_status=active`, `pro_plan`. User must refresh session. Profile shows Pro badge; AI tier becomes Pro limits.

Free accounts are capped harder than Pro on every AI path (per account, per UTC day):

| Path | Free | Pro | Env |
|---|---|---|---|
| Text: plan + smart tune + builder tune (one shared bucket) | 3 | 10 | `AI_FREE_PLAN_DAILY_LIMIT` / `AI_PLAN_DAILY_LIMIT` |
| Photo recognition (vision, ~10x a text call) | 1 | 4 | `AI_FREE_RECOGNIZE_DAILY_LIMIT` / `AI_RECOGNIZE_DAILY_LIMIT` |
| Excel/CSV import | unlimited (parsed locally) | unlimited | - |

A free 429 carries `proUpgrade: true` and the free-specific copy (`aiDraft.rateLimitFree`, `recognize.quotaFree`) so the wall points at Pro instead of a dead end. Switching to `AI_ACCESS_POLICY=pro` restores the paywall with no code change; `open` is the self-host / local Ollama mode (Pro caps, no identity).

## Clients

| Surface | Behavior |
|---------|----------|
| Web `/auth` | Pro card for signed-in users only; month/year checkout |
| RN Profile | Status + «Оформить на сайте» (`WebBrowser` → `/auth?billing=1#pro`) |
| Web `/ai`, RN `/ai` | Text draft form for a signed-in account; guest → sign-in card. Under `access=pro` a free user sees the Pro card instead. RN sends the session token, so the gate sees the account, not the IP |
| Web plan preview, builder | AI tune entry hidden by `aiLocked()` (provider + identity + policy) instead of failing with 401/403 |
| Recognize entry (web `/ai`, empty workouts, RN `/ai`) | Sheet probes `/api/ai/recognize-plan` → `allowed` (identity under `auth`, entitlement under `pro`); paywall only when refused |

No native IAP in v1 (App Store / Play Billing deferred).

## Server

| Path | Role |
|------|------|
| `POST /api/billing/checkout` | YooKassa payment or Stripe Checkout Session |
| `POST /api/billing/webhook/yookassa` | Re-fetches payment via API; checks `paid` + amount; upserts entitlement |
| `POST /api/billing/webhook/stripe` | Signed Stripe events → entitlement |
| `GET/POST /api/billing/status`, `portal` | Status + manage/cancel |
| `POST /api/ai/plan`, `/api/ai/tune`, `/api/ai/tune-plan`, `/api/ai/coach` | `requireAi` (policy gate + tier) → tiered `aiDailyQuota` → model (coach = 1 text spend / turn) |
| `POST /api/ai/recognize-plan` | Auth (always, quota is per user) + `aiUserAccess`; photo → vision + tiered `aiRecognizeQuota` (429 `rate_limit`), Excel/CSV → exceljs, no quota |

Domain: [`src/lib/domain/entitlement.ts`](../../src/lib/domain/entitlement.ts), [`aiAccess.ts`](../../src/lib/domain/aiAccess.ts), [`recognizeProgram.ts`](../../src/lib/domain/recognizeProgram.ts). Gates: [`userHasPro`](../../src/lib/server/billing/requirePro.ts), [`requireAi`](../../src/lib/server/ai/requireAi.ts).

## Ops checklist

1. Apply SQL: `~/.repdraft-sql/billing-entitlements.sql` (not in public git).
2. Env **local** `.env` and RF VPS `/opt/repdraft/.env` (same names, see `.env.example`):
   - `YOOKASSA_SHOP_ID`, `YOOKASSA_SECRET_KEY` (+ amounts/currency)
   - and/or `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `STRIPE_PRICE_MONTHLY`, `STRIPE_PRICE_YEARLY`
   - `BILLING_DEFAULT_PROVIDER=yookassa|stripe`
   - `SUPABASE_SERVICE_ROLE_KEY` (webhooks write entitlements + app_metadata)
   - `AI_VISION_MODEL=GigaChat-2-Max` (GigaChat-2 has no vision)
   - optional `AI_PLAN_DAILY_LIMIT=10` (text: plan / tune / tune-plan, one shared bucket)
   - optional `AI_RECOGNIZE_DAILY_LIMIT=4` (Pro photo recognition)
3. Put shop keys in local + VPS `.env` (values never in git):
   ```bash
   YOOKASSA_SHOP_ID=… YOOKASSA_SECRET_KEY=… npm run billing:apply -- --vps --pro
   ```
   Then on VPS: `cd /opt/repdraft && docker compose up -d app`.
4. Probe without dumping secrets: `npm run check:billing` (expect overall OK + `AI_ACCESS_POLICY: pro`).
5. YooKassa cabinet → HTTP notifications → `https://www.repdraft.ru/api/billing/webhook/yookassa` (events: `payment.succeeded`)
6. Stripe → webhook → `/api/billing/webhook/stripe` (`checkout.session.completed`, subscription + invoice events)
7. Smoke: `GET /api/billing/checkout` must return `"available":true` on prod; Profile → Pro shows month/year CTAs (not «Оплата временно недоступна»).
8. Manual ops grant: Auth `app_metadata` (`pro`, `pro_until`, `pro_status`, `pro_plan`) and/or entitlements row; user must refresh session. Metadata-only grants are **not** cancelable in UI.

## Лимиты GigaChat и стоимость вызова

Провайдер: `GIGACHAT_SCOPE=GIGACHAT_API_PERS` (физлицо), модель `GigaChat-2`, vision `GigaChat-2-Max`.
Условия Сбера меняются, цифры ниже сверены 2026-11-20 с [тарифами](https://developers.sber.ru/docs/ru/gigachat/api/tariffs) (обновлены 7 октября 2026) и [квотами и ограничениями](https://developers.sber.ru/docs/ru/gigachat/limitations) (19 ноября 2025).

| Что | PERS (сейчас) | Юрлицо / ИП |
|---|---|---|
| Параллельные потоки | **1** | 10 по умолчанию, больше — по заявке на gigachat@sberbank.ru |
| Freemium | 365 млн токенов на 12 мес: 250M Lite, 40M Pro, 25M Max, 50M Ultra | нет |
| Пакеты | 20M Lite 1 300 ₽, 3M Pro 1 500 ₽, 3M Max 1 950 ₽ (месяц) | 300M Lite 19 500 ₽, 50M Pro 25 000 ₽, 30M Max 19 500 ₽ (12 мес) |
| Pay-as-you-go | нет | Lite 0,065 ₽, Pro 0,5 ₽, Max 0,65 ₽ за 1k токенов, async вдвое дешевле, минимальный чек 600 ₽/мес |
| Коммерческое использование | **запрещено** без платного пакета | разрешено |
| Новые клиенты с 1 сентября 2026 | покупка моделей через cloud.ru | то же |

Расход на один вызов (оценка по промптам `tunePlan` / `visionProgram`):

- подстройка плана — ~2–2,5k токенов (система ~1,1k, каталог 40 строк ~0,9k, план и ответ ~0,4k) → ~0,15 ₽ на Lite, ~1,5 ₽ на Max;
- распознавание фото — картинка + промпт + JSON ~3k токенов на Max → ~2 ₽;
- Excel/CSV — 0 ₽ (локальный парсинг, exceljs).

Отсюда капы: 10 текстовых вызовов/сутки и 4 фото/сутки на пользователя. С v0.32.9 счётчики в Supabase (`ai_daily_quota` + RPC `ai_quota_*`, SQL `~/.repdraft-sql/ai-daily-quota.sql`) при наличии service role; иначе fallback на process `Map`. Без SQL на multi-replica лимит снова умножается.

**Чек-лист перехода на юрлицо (перед продажами Pro):**

1. Оформить доступ ИП/юрлица, сменить `GIGACHAT_SCOPE` на корпоративный (`GIGACHAT_API_B2B` / `CORP`) и выпустить новый ключ.
2. Купить пакет или включить pay-as-you-go (минимальный чек 600 ₽/мес), выставить лимит расходов в кабинете.
3. Проверить, что 429 от провайдера больше не приходит на двух одновременных запросах (10 потоков), и что `AI_PLAN_DAILY_LIMIT` / `AI_RECOGNIZE_DAILY_LIMIT` всё ещё соответствуют цене подписки.
4. Пересчитать экономику Pro: 149 ₽/мес ≈ 70 фото на Max или ~900 подстроек на Lite.

**Риски, которые помним:**

- PERS = 1 поток, у нас один ретрай через 800 мс на 429 (`chat.ts`): два одновременных пользователя могут получить 502 и потерять списанный вызов.
- Freemium нельзя использовать в коммерческом продукте: это условие Сбера, а не наша настройка.
- Фото без капа — самый дорогой путь, поэтому кап стоит на vision, а не на Excel.

## Known product rules

- Policy lives in `domain/aiAccess` (`open` / `auth` / `pro`), resolved by `server/ai/requireAi`. Default `auth`: any signed-in account passes, guests get 401 `code: 'auth'` before the quota is spent. Under `pro` a signed-in free user gets 403 `code: 'pro'`.
- Recognition always needs a session (its quota is keyed by user id); under `auth` the entitlement is only used to pick the tier, under `pro` it also gates. `GET /api/ai/recognize-plan` returns `pro` (billing truth), `allowed` (what the sheets gate on) and `tier`.
- Quota tiers are separate in-memory buckets: a free call never consumes the Pro allowance of the same account. `requireAi` resolves the tier once per request (`userHasPro`), so a paid row immediately lifts every AI path.
- Flipping `AI_ACCESS_POLICY=pro` is the whole migration back to paid AI; there is no schema or client change.
- Photo recognition is capped per account (`AI_RECOGNIZE_DAILY_LIMIT`, default 4). 429 → `recognize.quota` in the sheet, which points the athlete to Excel/CSV. A failed recognition still spends the call (the model ran), except `unavailable`, which is refunded.
- YooKassa is one-shot: cancel marks `canceled`, access until `current_period_end`. Renew stacks onto an open period; same `payment.id` is idempotent.
- RN opens web checkout (`/auth/pro`); no native IAP in v1.

## Follow-ups (later minors)

- ~~Durable AI quota~~ - done v0.32.9 (`ai-daily-quota.sql` + Map fallback)
- Queue or shed 429s from the provider (PERS has a single thread)
- YooKassa 54-FZ receipt if shop requires it
- Recognize UX polish (match quality, HEIC, errors)
- Native IAP only if App Store review requires it
