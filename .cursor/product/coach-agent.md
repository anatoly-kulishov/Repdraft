# Тренерский агент (механика)

Статус: каркас v1. Роль - тренерский чат поверх домена (эволюция `/ai`), не FAQ по навигации.

Метафора: «шесть вещей механика» (голова, инструкция, инструменты, журнал, распорядок, старший мастер).

## Слои

| Механик | Слой | Код |
|---|---|---|
| Голова | Оркестратор + specialist router | `src/lib/server/ai/agent/` + `config.ts` |
| Должностная инструкция | System prompt + `prompt_id`/`version` | `agent/prompts.ts`, `prompts/registry.ts` → `coach` |
| Инструменты на стене | Tool defs → domain / существующие AI helpers | `agent/tools/` |
| Журнал заказ-нарядов | Thread + снимок контекста атлета | тело запроса `messages` + `context` |
| Распорядок | Agent loop (`maxSteps`) | `agent/loop.ts` |
| Старший мастер | Лимиты, валидация, HITL | `requireAi`, `agent/validate.ts`, UI «В редактор» |

## Модели (гибрид)

- **Оркестратор (прод):** GigaChat (`resolveAiConfig`), как у plan/tune.
- **Узкие головы:** Ollama при `AI_SPECIALISTS=ollama`. Intent v1 идёт через **System One / Jev** (`POST /v1/systemone`, модели `tev1:0.8b` / `nimble`). Если System One недоступен - fallback на chat JSON, затем skip: оркестратор работает сам.
- Специалисты **не** едят дневную текстовую квоту.
- Заготовка triage поддержки: `agent/decisions/supportTriage.ts` + фикстуры (без UI бота пока).

Env (см. `.env.example`):

- `AI_AGENT_MAX_STEPS` (default `4`)
- `AI_SPECIALISTS=ollama|off` (default `off`)
- `OLLAMA_DECISION_MODEL` (default `tev1:0.8b`)
- `AI_DECISION_MIN_CONFIDENCE` (default `0.35`)
- `OLLAMA_SPECIALIST_MODEL` - chat fallback
- `OLLAMA_BASE_URL` - общий с embeddings

## Контракт `POST /api/ai/coach`

Один turn. Квота: 1 текстовый расход на turn (`consumeAiDailyQuota`), как plan/tune.

### Request

```json
{
  "messages": [{ "role": "user"|"assistant", "content": "..." }],
  "context": {
    "plan": { "name": "...", "exercises": [{ "exerciseId", "sets", "reps", "restSec" }] },
    "recentSessions": []
  }
}
```

`messages` обязателен; последнее сообщение - `user`. `context` опционален (клиент шлёт план/сессии с устройства).

### Response (ok)

```json
{
  "ok": true,
  "reply": "текст тренера",
  "intent": "tune"|"plan"|"advise"|"search"|null,
  "proposal": {
    "kind": "plan"|"tune",
    "name": "...",
    "summary": "...",
    "exercises": [{ "exerciseId", "sets", "reps", "restSec" }]
  },
  "provider": "gigachat",
  "model": "...",
  "steps": 2,
  "remaining": 7,
  "limit": 10,
  "traceId": "..."
}
```

`proposal` только когда tool предложил план/подстройку. Сохранение и старт сессии - только после подтверждения человека в UI.

### Errors

Те же коды gate/quota, что у `/api/ai/plan`: `auth`, `pro`, `rate_limit`, `unavailable`, плюс `invalid_input` / `upstream`.

## Tools v1

| Tool | Действие |
|---|---|
| `get_athlete_context` | Снимок плана + последние сессии + `nextWeightHint` по ключевым id |
| `search_exercises` | `retrieve(query)` → id/name/body_part (без выдуманных id) |
| `propose_plan` | Обёртка `generateWorkoutPlan(brief)` |
| `propose_tune` | Обёртка `tuneWorkoutPlan(plan, brief)` - нужен план в context |

Мутации в storage **нет**. Только proposal в ответе.

## Specialist → модель

| Role | Когда | Модель / API |
|---|---|---|
| `intent` | Перед оркестратором, если `AI_SPECIALISTS=ollama` | System One: `OLLAMA_DECISION_MODEL`; fallback chat `OLLAMA_SPECIALIST_MODEL` |
| `support triage` | Фикстуры / будущий support-бот | System One choice type+urgency |
| (будущее) `extract_zones` / `paraphrase` | Узкие JSON-задачи | chat specialist |

## Цикл

```text
gate → load messages+context → optional intent specialist
  → orchestrator (content | tool_call)
  → validate tool result → append → repeat until reply or maxSteps
  → structural log (без текста брифа / ПДн)
```

## Non-goals

- FAQ-агент по экранам приложения
- On-device LLM у пользователя
- Автоотправка клиентам тренера
- Автосохранение плана
- Замена sacred loop чатом

## Проверки

- `npm run check:ai-agent` - offline harness на фикстурах loop/validate (без сети)
- `npm run check:ai-decisions` - offline parse recorded System One answers (intent + support)
- `npm run check:ai-decisions:live` - те же intent-кейсы против локального Ollama
- Live coach: `requireAi` + trace route `coach`

## Связь с roadmap

Не отменяет [ai-next-steps.md](./ai-next-steps.md). Каркас агента параллелен; live-промпты без structural log запрещены. Eval golden set для coach turns - после базового `check:ai` для plan.
