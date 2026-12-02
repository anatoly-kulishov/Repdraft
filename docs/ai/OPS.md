# AI ops: tracing, replays, evals

Everything here is server-side and optional. Without any of these env vars the
product works exactly as before: no traces, no replays.

## Tracing

| Env | Values | Meaning |
|---|---|---|
| `AI_TRACE_SINK` | `off` (default), `jsonl`, `supabase` | Where one record per model call goes |
| `AI_TRACE_DIR` | path | JSONL directory, default `data/ai-runs` |
| `AI_TRACE_FILE` | path | Exact JSONL file, overrides the daily file |
| `AI_TRACE_ENABLED` | `1` | Shorthand for `jsonl` when no dir/file is set |

A record has route, prompt id/version, provider/model, latency, tokens, cache
hit, quota, retrieval mode, dropped ids, outcome. It has **no brief text** — only
`brief_chars` and `brief_hash` (first 12 hex chars of SHA-256).

Read the numbers:

```bash
AI_TRACE_SINK=jsonl npm run dev
# make a few requests, then
npm run ai:report
npm run ai:report -- --since 2026-12-01 --md docs/ai/TELEMETRY.md
npm run ai:report -- --json
```

### Supabase sink

Table `ai_runs` mirrors `AiTraceEntry` in `src/lib/server/ai/trace.ts`. DDL lives
outside this public repo in `~/.repdraft-sql/ai-runs.sql`; the service-role key
is the same one the RAG index uses.

Ops notes:

- retention: 30 days (`delete from ai_runs where ts < now() - interval '30 days'`);
- no user id and no brief text in the table, so it can be kept without PII;
- the insert is fire-and-forget: a tracing failure never fails a request.

## Replays (offline eval)

| Env | Values | Meaning |
|---|---|---|
| `AI_PROVIDER` | `replay` | Answer model calls from recordings |
| `AI_REPLAY_DIR` | path | Recording root, e.g. `tests/fixtures/ai/replays` |
| `AI_REPLAY_RECORD` | `1` | On the live path, save each response as a recording |
| `ALLOW_AI_REPLAY` | `1` | Required to replay while `NODE_ENV=production` (CI) |

Replay keys are `prompt id + version + hash(last user turn)`. The catalog is not
part of the key (it changes on data rebuilds); the prompt version is, so a prompt
edit invalidates the fixtures on purpose — bump `PROMPTS.*.version`, re-record,
then review the fixture diff.

```bash
# once, with real provider credentials:
AI_PROVIDER=gigachat AI_REPLAY_DIR=tests/fixtures/ai/replays \
  AI_REPLAY_RECORD=1 npm run check:ai:record

# in CI and locally, no credentials:
npm run check:ai
```

> The committed replays are a deterministic bootstrap so the harness runs
> without secrets. Re-record them with a real provider before quoting quality
> numbers; the harness guards the pipeline contract either way.

## Feedback

| Env | Values | Meaning |
|---|---|---|
| `AI_FEEDBACK_SINK` | `off` (default), `jsonl`, `supabase` | Where a verdict goes; falls back to `AI_TRACE_SINK` |
| `AI_FEEDBACK_DIR` | path | JSONL directory, default `data/ai-feedback` |

An event is `{ traceId, promptId, verdict, kept, createdAt }`. `verdict` is
`up`, `down` or `null` (applied without rating); `kept` says the plan was sent
to the builder. The brief never leaves the device. Every event carries a
`trace_id`, so it can be joined to `ai_runs`; the report reads both sinks and
prints `thumb_up_ratio` and `kept_rate` (latest event per trace wins).

Table `ai_feedback` mirrors the event; DDL lives outside this repo next to
`ai-runs.sql`.

## CI

`.github/workflows/ai-eval.yml` runs on every PR to `main`:

1. `npm run check:ai` — boot the built server with replays, score 50 briefs;
2. `npm run check:retrieval` — recall/nDCG/MRR + baseline snapshot;
3. `npm run check:domain` — pure-domain self-checks.

## Never

- Put briefs, photos or user ids into traces.
- Commit `supabase/*.sql`, service-role keys or `data/ai-runs/`.
- Run `AI_PROVIDER=replay` in production without `ALLOW_AI_REPLAY=1`.
