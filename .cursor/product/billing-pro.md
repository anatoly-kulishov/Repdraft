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
| Web `/auth` | Pro card for signed-in users only; month/year checkout |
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

Legacy YooKassa/Stripe webhook routes remain for old rows only; new checkouts always use Platega.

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

## Лимиты GigaChat и стоимость вызова

Провайдер: `GIGACHAT_SCOPE=GIGACHAT_API_PERS` (физлицо), модель `GigaChat-2`, vision `GigaChat-2-Max`.
Условия Сбера меняются; сверяй актуальные тарифы в кабинете GigaChat.

## Связанное

- Hosting: [hosting.md](hosting.md)
- Legal copy: `privacy` / `terms` in [`messages.ts`](../../src/lib/i18n/messages.ts) (Platega named as payment processor)
