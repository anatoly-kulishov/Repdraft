# Agent context (single home)

Всё, что нужно агентам и Cursor в этом репо, лежит здесь: **`.cursor/`**.

Корневые файлы для людей и внешних инструментов (не дублировать содержимое сюда):

| File | Role |
|------|------|
| [`AGENTS.md`](../AGENTS.md) | Короткий вход: команды + указатель сюда |
| [`.cursorrules`](../.cursorrules) | Always-on coding/UX rules (Cursor root) |
| [`NOTICE.md`](../NOTICE.md) | Media attribution |

## Layout

```text
.cursor/
  INDEX.md          ← this map
  mcp.json          ← MCP servers
  product/          ← rewrite strategy, delivery
  rules/            ← project rules (.mdc)
  skills/           ← repeatable workflows + repdraft skill
  agents/           ← verifier / debugger / auditor
```

### product/

| File | When |
|------|------|
| `native-rewrite-plan.md` | Native-first rewrite, phases, north star (фаза F: тренер ↔ клиент) |
| `delivery.md` | RN + web roles, prod URL, deploy pointer |
| `rf-access.md` | RF VPS stack, GitHub Actions autodeploy, manual `deploy:vps` |
| `seo-cutover-ru.md` | Canonical `.ru`, Yandex/Google Webmaster, sitemap |
| `billing-pro.md` | Pro: YooKassa/Stripe, entitlements, `AI_ACCESS_POLICY` (`open`/`auth`/`pro`), tiered free/Pro AI quota |
| `ai-next-steps.md` | План развития ИИ после v0.32.2: `check:ai`, tracing, retrieval eval, статусы клиента, MCP |
| `coach-agent.md` | Тренерский агент («механика»): loop, tools, specialists Ollama, HITL, `/api/ai/coach` |
| `exercise-rag.md` | `/ai` catalog RAG: pgvector SQL + `npm run build:embeddings` |
| `plan-tune.md` | «Подстроить под сегодня»: `/api/ai/tune-plan`, diff, prescription lock |
| `session-rating.md` | Оценка сессии 1-5: локальное хранение, где видна, идея отдавать её ИИ как сигнал самочувствия |
| `coach-insights.md` | `/coach`: подходы за неделю и глубокие карточки (прогресс, разгрузка, скачок объёма, пропуски, перекос жимы/тяга) |
| `coach-queue.md` | `/clients`: утренняя очередь «сигнал → черновик → отправляет тренер», без авто-рассылки |
| `periodization.md` | Волновой цикл: 3-недельные волны, goal deltas, прогресс недели |
| `builder-quick-pick.md` | `/builder/equipment`: оборудование -> мышцы -> упражнения в черновик |
| `public-tools.md` | `/tools/*`: калькуляторы 1ПМ/калории/ИМТ/пульс, EN-зеркала, как добавить пятый |
| `feedback.md` | `/feedback`: SMTP Яндекс 360, honeypot + Origin + лимит, приватность и проверки |
| `testing.md` | Playwright E2E: прод-сборка, изоляция, что покрыто, CI на PR |
| `live-picker.md` | Замена упражнения в live: select зоны, `replacementCandidates` (умный подбор), высота шита |
| `exercise-timing.md` | Время вместо повторов: `measure` (секунды/минуты), каталожный дефолт (планка → сек, дорожка → мин), переключатель в билдере, секундомер в live |
| `marketing-kit.md` | `npm run ads`: скриншоты 1080×2400, посты 4:5, сторис 9:16, баннеры 1600×1000 — из живого приложения на демо-данных |
| `summary-load.md` | Итоги: подходы за день и за неделю к цели 10+, почему не доля объёма за 30 дней |
| `watch-session-ownership.md` | Watch companion spike: session lease / finish race |
| `rn-visual-backlog.md` | Mobile theme + visual QA findings |
| `parity-audit.md` | Постраничный паритет web ↔ RN: инвентарь, статус, открытые пункты |
| `fx-kit.md` | Web CSS/Svelte cousins of libraries.dev (Beam/Orbs/Gooey/Metal/Image) |

### rules/

| File | When |
|------|------|
| `mvp.mdc` | Scope (always) |
| `dual-client-parity.mdc` | RN + web/PWA parity (always) |
| `architecture.mdc` | Layers (always) |
| `release-branches.mdc` | Semver / branches |
| `svelte-ts.mdc` | Svelte/TS in `src/**` |
| `supabase-auth.mdc` | Auth checklist |
| `ru-gym-names.mdc` | Catalog `name_ru` |

### skills/

| Skill | Trigger |
|-------|---------|
| `repdraft/` | Any work in this repo (stack context) |
| `release-gate/` | `release gate` / перед релизом |
| `grinding-until-pass/` | Fix until check green |
| `responsive-testing/` | UI / viewport QA |
| `ru-gym-names/` | Awkward RU exercise titles |
| `suggesting-cursor-rules/` | Same mistake twice → new rule |

### agents/

| Agent | Role |
|-------|------|
| `verifier.md` | After “done”: `check` + `check:mobile` |
| `debugger.md` | Typecheck / runtime failures |
| `auditor.md` | Security + perf before PR |

## Как читать агентам

Читай файлы **отсюда** (`.cursor/`) и корневые `AGENTS.md` / `.cursorrules`. Отдельного RAG-зеркала нет.
