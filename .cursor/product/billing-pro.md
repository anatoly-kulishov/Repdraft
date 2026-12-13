# Repdraft Pro (billing + recognize)

All model calls are one access class: program recognition (photo / Excel → plan draft) and the text AI (plan draft, smart tune, builder tune). Sacred loop, CSV history import, coach and manual planning never call a model, so they stay free regardless of the policy below.

**Access policy (`AI_ACCESS_POLICY`).** Current production stance until checkout keys are live: `auth` - any signed-in account gets AI with free daily caps; Pro entitlement only raises caps (manual grant). Guests still 401. When checkout is live: switch to `pro` (paywall for free accounts). `open` is self-host / local Ollama (Pro caps, no identity).

**Manual Pro (ops):** upsert `public.entitlements` for `user_id` (`status=active`, `plan=monthly|yearly`, `provider=platega`, `current_period_end` in the future) and/or set Auth `app_metadata`: `pro=true`, `pro_until`, `pro_status=active`, `pro_plan`. User must refresh session. Profile shows Pro badge; AI tier becomes Pro limits.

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
| Web `/auth/pro` | Tariff + price + Pay for guests and signed-in users; guest tap → sign-in; without merchant keys → stub toast |
| Web `/auth` | Link/hub into Pro; checkout runs on `/auth/pro` |
| RN Profile | Status + «Оформить на сайте» (`WebBrowser` → `/auth?billing=1#pro`) |
| Web `/ai`, RN `/ai` | Text draft form for a signed-in account; guest → sign-in card. Under `access=pro` a free user sees the Pro card instead. RN sends the session token, so the gate sees the account, not the IP |
| Web plan preview, builder | AI tune entry hidden by `aiLocked()` (provider + identity + policy) instead of failing with 401/403 |
| Recognize entry (web `/ai`, empty workouts, RN `/ai`) | Sheet probes `/api/ai/recognize-plan` → `allowed` (identity under `auth`, entitlement under `pro`); paywall only when refused |

No native IAP in v1 (App Store / Play Billing deferred).

## Server

| Path | Role |
|------|------|
| `POST /api/billing/checkout` | Platega hosted payment link (method picker) |
| `POST /api/billing/webhook/platega` | Auth via `X-MerchantId` / `X-Secret`; re-fetches transaction; amount + payload check; upserts entitlement |
| `GET/POST /api/billing/status`, `portal` | Status + cancel-at-period-end for one-shot Platega |
| `POST /api/ai/plan`, `/api/ai/tune`, `/api/ai/tune-plan`, `/api/ai/coach` | `requireAi` (policy gate + tier) → tiered `aiDailyQuota` → model (coach = 1 text spend / turn) |
| `POST /api/ai/recognize-plan` | Auth (always, quota is per user) + `aiUserAccess`; photo → vision + tiered `aiRecognizeQuota` (429 `rate_limit`), Excel/CSV → exceljs, no quota |

Domain: [`src/lib/domain/entitlement.ts`](../../src/lib/domain/entitlement.ts), [`aiAccess.ts`](../../src/lib/domain/aiAccess.ts), [`recognizeProgram.ts`](../../src/lib/domain/recognizeProgram.ts). Gates: [`userHasPro`](../../src/lib/server/billing/requirePro.ts), [`requireAi`](../../src/lib/server/ai/requireAi.ts). Client: [`platega.ts`](../../src/lib/server/billing/platega.ts).

YooKassa integration removed. Stripe webhook remains only for old Stripe rows; new checkouts always use Platega.

## Ops checklist

1. Apply SQL: `~/.repdraft-sql/billing-entitlements.sql` (not in public git). Ensure `provider` accepts `platega` (text/check).
2. Env **local** `.env` and Vercel project env (same names, see `.env.example`):
   - `PLATEGA_MERCHANT_ID`, `PLATEGA_SECRET`
   - optional `PLATEGA_API_BASE` (default `https://api.payplatform.cc`; EU: `https://api.eu.payplatform.cc`)
   - `PLATEGA_AMOUNT_MONTHLY` / `PLATEGA_AMOUNT_YEARLY` / `PLATEGA_CURRENCY` (defaults 149 / 1490 RUB)
   - `BILLING_DEFAULT_PROVIDER=platega`
   - `SUPABASE_SERVICE_ROLE_KEY` (webhooks write entitlements + app_metadata)
   - `AI_VISION_MODEL=GigaChat-2-Max` (GigaChat-2 has no vision)
   - optional `AI_PLAN_DAILY_LIMIT=10` (text: plan / tune / tune-plan, one shared bucket)
   - optional `AI_RECOGNIZE_DAILY_LIMIT=4` (Pro photo recognition)
3. Put merchant keys in local `.env` and the same names in Vercel project env (values never in git). Optional helper:
   ```bash
   PLATEGA_MERCHANT_ID=… PLATEGA_SECRET=… npm run billing:apply -- --pro
   ```
4. Probe without dumping secrets: `npm run check:billing` (expect overall OK + `AI_ACCESS_POLICY: pro` when paywall is on).
5. Platega cabinet → Settings → Callback URLs → `https://www.repdraft.xyz/api/billing/webhook/platega`
6. Smoke: `GET /api/billing/checkout` must return `"available":true` on prod; Profile → Pro shows month/year CTAs (not «Оплата временно недоступна»).
7. Manual ops grant: Auth `app_metadata` (`pro`, `pro_until`, `pro_status`, `pro_plan`) and/or entitlements row; user must refresh session. Metadata-only grants are **not** cancelable in UI.

## Модерация банка (Platega)

Canonical onboarding for bank / merchant review. Templates (copy text; only name, date, contacts, and terms §2.1 may change):

- Privacy: https://telegra.ph/Politika-konfidencialnosti-08-01-83
- Terms: https://telegra.ph/Polzovatelskoe-soglashenie-08-01-39
- API: https://docs.platega.io/
- Ownership code (temporary): `Agetalp` via `PLATEGA_OWNERSHIP_CODE` in [`privacyOperator.ts`](../../src/lib/legal/privacyOperator.ts) - end of `/privacy` + legal footer

### Order

```text
Site docs + Pay path → Agetalp visible → Reply to manager → Bank review
  → Vercel keys + callback → Live checkout → Remove Agetalp
```

### Done on site (code / main, ~v0.32.18-0.32.20)

| Item | Where |
|------|--------|
| Privacy + terms (templates + §2.1 Pro, no balance top-up) | `/privacy`, `/terms` |
| Support contacts (not a chat group) | email + `/feedback` |
| Ownership code `Agetalp` | end of `/privacy`, legal footer |
| Purchase path: tariff, price, Pay | `/auth/pro` (guests see it; stub if keys missing) |
| Buyer contact in payment metadata | real account email only (`billing.needEmail` if missing) |
| Platega as sole checkout | Stripe webhook only for leftover Stripe rows |

URLs to send the manager:

- https://www.repdraft.xyz/privacy
- https://www.repdraft.xyz/terms
- https://www.repdraft.xyz/feedback
- https://www.repdraft.xyz/auth/pro

If HTML truncates from RF networks, also send screenshots of those pages.

### Blocked on ops (not in git)

| Item | Action |
|------|--------|
| Merchant keys | Set `PLATEGA_MERCHANT_ID`, `PLATEGA_SECRET` on Vercel (+ local `.env`) |
| Support inbox | Set `PUBLIC_PRIVACY_CONTACT_EMAIL` to a monitored mailbox (domain mailbox later: Yandex 360 + Cloudflare MX) |
| Feedback SMTP | `FEEDBACK_SMTP_*` / `FEEDBACK_EMAIL_TO` so `/feedback` delivers |
| Legal requisites | `PUBLIC_PRIVACY_OPERATOR_NAME` / `INN` / `OGRN` / `ADDRESS` |
| Callback | Platega cabinet → `https://www.repdraft.xyz/api/billing/webhook/platega` |
| Paywall policy | After live Pay: set `AI_ACCESS_POLICY=pro` when ready |

### After bank approval / live Pay

1. Keys + callback live; `npm run check:billing`; `GET /api/billing/checkout` → `"available":true`.
2. Smoke paid checkout with a real account email.
3. Remove ownership mark: delete `PLATEGA_OWNERSHIP_CODE` usage from `/privacy` and `LegalFooter` (patch release).
4. Confirm Platega remains the primary cashier in replies to the provider.

### Manager reply template

```text
Сделали. Документы в постоянном доступе:
https://www.repdraft.xyz/privacy
https://www.repdraft.xyz/terms

Контакты поддержки: {PUBLIC_PRIVACY_CONTACT_EMAIL} и форма https://www.repdraft.xyz/feedback

Кодовое слово Agetalp: в конце политики конфиденциальности и в футере сайта.

В §2.1: доступ к подписке Repdraft Pro на оплаченный период (расширенные лимиты AI и распознавания программ по фото + Pro-функции в веб и приложении). Пополнения баланса нет.

Путь оплаты: https://www.repdraft.xyz/auth/pro — тариф, цена, кнопка «Оплатить». Пока ключи мерчанта не в проде, кнопка кликабельна и показывает заглушку. В платеже пишем email покупателя для споров/возвратов.

Platega планируем как основную кассу.
```

## Лимиты GigaChat и стоимость вызова

Провайдер: `GIGACHAT_SCOPE=GIGACHAT_API_PERS` (физлицо), модель `GigaChat-2`, vision `GigaChat-2-Max`.
Условия Сбера меняются; сверяй актуальные тарифы в кабинете GigaChat.

## Связанное

- Hosting: [hosting.md](hosting.md)
- Legal copy: `privacy` / `terms` in [`messages.ts`](../../src/lib/i18n/messages.ts); bank templates and ownership mark - section above
- Feedback form: [feedback.md](feedback.md)
