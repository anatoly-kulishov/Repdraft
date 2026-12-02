# AI engineering in Repdraft

This directory documents the **measurement and safety layer** around the two
model-backed features Repdraft already ships:

- `POST /api/ai/plan` — generated workout plan (text brief → exercise ids + sets/reps/rest);
- `POST /api/ai/tune-plan`, `/api/ai/tune`, `/api/ai/recognize-plan` — plan tune, single-exercise prescription, photo recognition.

The north star did not change: the model is not the product. It is a shortcut
into the **sacred loop** (phone → completed set). Everything here exists to
answer three questions with numbers instead of vibes:

1. Did the plan contract hold? (`check:ai`, `docs/ai/EVALS.md`)
2. Did retrieval put the right exercises in front of the model? (`check:retrieval`, `docs/ai/RETRIEVAL.md`)
3. Do athletes keep what the model wrote? (`ai:report` post-hoc, `kept_rate` / `thumb_up_ratio`)

## What is in the box

| Piece | Where | What it does |
| --- | --- | --- |
| Tracing | `src/lib/server/ai/trace.ts` | One JSONL/Supabase record per model call: route, prompt@version, latency, tokens, cache hit, quota, retrieval mode, dropped ids, `padded`, `repaired`, outcome. Never brief text — only `brief_chars` + a hash. |
| Prompt registry | `src/lib/server/ai/prompts/registry.ts` | Stable `id` + `version` per prompt. Bump the version when the text changes; replays and traces are keyed by it. |
| Prompt modules | `src/lib/server/ai/prompts/*` | The actual text + tool schemas (`plan`, `tune`, `prescription`, `vision`). Services import builders; no prompt lives in a route. |
| JSON repair | `src/lib/domain/aiJson.ts` | Repairs fences, prose around the object, trailing commas, smart quotes. Reports `repaired` so the prompt gets fixed instead of silently patched. |
| Record/replay | `src/lib/server/ai/replay.ts` | Records live responses into `tests/fixtures/ai/replays/<prompt>/<key>.json` and replays them in CI with no credentials. Key = `prompt@version` + last user turn. |
| Plan eval | `scripts/check-ai.mjs`, `src/lib/domain/aiEval.ts` | Boots the production bundle, POSTs 50 golden briefs to the real route, scores the contract, fails on regression. |
| Retrieval eval | `scripts/check-retrieval.mjs`, `src/lib/domain/aiRanking.ts` | recall@10 / nDCG@10 / MRR for hybrid merge and hybrid + rerank, offline and deterministic, plus a baseline snapshot. |
| Feedback | `src/lib/domain/aiFeedback.ts`, `/api/ai/feedback` | 👍/👎 + `kept` per trace id. Local mirror on web and RN, server sink JSONL/Supabase. |
| Report | `scripts/ai-report.mjs` | Reads the trace + feedback sinks and prints latency/tokens/outcomes plus `kept_rate` and `thumb_up_ratio`. |

## Commands

```bash
npm run check:ai            # replay eval, offline, CI-safe (builds the bundle)
npm run check:ai:record     # live provider, rewrites the replay fixtures
npm run check:ai:live       # live provider, numbers only, no fixtures
npm run check:retrieval     # retrieval metrics + baseline snapshot gate
npm run ai:report -- --md docs/ai/TELEMETRY.md
npm run check:domain        # pure-domain self-checks (eval scorer, ranking, json, feedback)
```

`check:ai` uses a **replay provider** (`AI_PROVIDER=replay`) and blanks
Supabase/billing, so it runs on a laptop and in GitHub Actions with no secrets.
Live runs are explicit (`--live` / `--record`) and never run in CI.

## The honest caveat about the committed replays

The replay fixtures in `tests/fixtures/ai/replays/` were bootstrapped by
`scripts/seed-ai-replays.mjs` — a deterministic script that writes a
**contract-correct, catalog-correct plan** for each brief. They prove the whole
pipeline (parse → filters → coverage → response) and they make the eval
runnable offline. **They are not model output**, so the 100% pass rate is a
pipeline check, not a quality claim.

Before quoting quality numbers for a real release:

```bash
AI_PROVIDER=gigachat npm run check:ai:record
git diff --stat tests/fixtures/ai/replays   # review the new recordings
npm run check:ai                            # replay them
```

If the live model scores worse than the thresholds, the eval did its job: fix
the prompt/retrieval, bump `PROMPTS.*.version`, record again.

## Env

| Variable | Purpose |
| --- | --- |
| `AI_TRACE_SINK` | `off` \| `jsonl` \| `supabase` (default off; a set `AI_TRACE_DIR` opts into JSONL). |
| `AI_TRACE_DIR` / `AI_TRACE_FILE` | JSONL destination (default `data/ai-runs/<date>.jsonl`). |
| `AI_FEEDBACK_SINK` | Same values; falls back to `AI_TRACE_SINK`. |
| `AI_FEEDBACK_DIR` | Feedback JSONL destination (default `data/ai-feedback`). |
| `AI_RERANK` | `1` enables the zone/equipment rerank after the hybrid merge. |
| `AI_REPLAY_DIR` | Replay fixture root. |
| `AI_REPLAY_RECORD` | `1` saves live responses into `AI_REPLAY_DIR`. |
| `ALLOW_AI_REPLAY` | Required to use replay in `NODE_ENV=production` (eval only; never set in prod). |

`data/ai-runs/` and `data/ai-feedback/` are gitignored: runtime data, not source.
Supabase tables (`ai_runs`, `ai_feedback`) are created from SQL kept outside this
public repo — same rule as billing/coach RPCs.

## Design notes

- **Record/replay at the model boundary**, not at the service boundary. The eval
  exercises the real route, filters, quota and response shaping; only the HTTP
  call to the provider is replaced.
- **Replay key excludes the system prompt.** The system prompt embeds the catalog
  and retrieved candidates, which change with catalog edits. Keying on the last
  user turn + `prompt@version` keeps fixtures stable while still forcing a version
  bump when the wording changes.
- **No new dependencies.** Validators, metrics and storage are hand-rolled — the
  repo already ships without zod and the bundle budget is a product constraint.
- **Feedback is not gated by the paywall.** Anyone allowed to generate a plan must
  be able to say it was useless.
- **Feedback carries a trace id, never text.** `kept_rate` and `thumb_up_ratio`
  join to traces by `trace_id`; no brief leaves the device.
