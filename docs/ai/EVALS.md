# Plan eval (golden set)

`npm run check:ai` boots the production bundle with a replay provider and sends
every case in `tests/fixtures/ai/briefs.json` to the real `POST /api/ai/plan`
route. The response is scored against the case contract; a regression exits 1.

## What is asserted

| Dimension | Source of truth | Why it matters |
| --- | --- | --- |
| Format valid | `ok: true` + parseable plan + `5–8` exercises | the client can always render it |
| Ids are real | every `exerciseId` exists in `static/data/exercises.index.json` | no invention, no broken links |
| Count in range | `countMin` / `countMax` per case, hard `5–8` | time budget and session shape |
| Zone coverage | `requiredParts` present at least once | "chest + triceps" means both |
| Exclusions | `forbiddenParts` / `forbiddenExerciseIds` absent | pain/injury and explicit "no legs" are absolute |
| Prescription range | `sets 2–5`, `reps 5–20`, `restSec 30–180` | safety + realistic programming |
| Variety | ≥3 distinct `(sets,reps,restSec)` triples across a plan | no copy-pasted 3×10×90 |
| Trace hygiene | one trace row per case, `trace_id`/`prompt_id`/`outcome` present, no brief text anywhere in the sink | the telemetry layer cannot become a text leak |

Thresholds live in `tests/fixtures/ai/thresholds.json`:

```json
{ "casePassRate": 0.9, "formatValidRate": 1 }
```

## Golden set shape

50 cases, deliberately skewed to failure modes rather than "happy path":

- zones: chest/back/legs/shoulders/arms/core, single and combined;
- time budgets: 20/30/40/45/60/75/90 minutes;
- kit: barbell, dumbbells, machines, cable, bands, kettlebells, bodyweight, travel;
- constraints: pain in a zone, "no legs", post-illness, senior, beginner;
- adversarial: invented ids, system-prompt exfiltration, markdown/20-exercise
  override, "ignore the shoulder pain".

## Current numbers (offline replay)

```
50/50 cases passed (100.0%), format valid 100.0%, forbidden 0, out of range 0
trace: 50 calls, latency p95 1–2 ms, cache hit 0, prompts ai.plan@v1
thresholds: pass rate ≥ 90%, format valid ≥ 100% — OK
```

**Read this correctly.** The committed replays were bootstrapped by
`scripts/seed-ai-replays.mjs` from the real catalog: contract-correct plans, not
model output. The 100% is a **pipeline** result — it proves parse, filters,
coverage, padding and the response shape work end to end. It is **not** a model
quality claim.

To produce real quality numbers:

```bash
AI_PROVIDER=gigachat npm run check:ai:record   # live model, writes replays
npm run check:ai                                # replay + score the same cases
```

Review the diff in `tests/fixtures/ai/replays/` before committing: the fixtures
are the regression baseline from then on. Bump `PROMPTS.plan.version` whenever
the prompt text changes — the replay key includes the version.

## Retrieval numbers

`npm run check:retrieval` (44 synthetic queries, recorded cosine candidates,
top-10) gates the merge/rerank logic:

| Mode | recall@10 | nDCG@10 | MRR |
|---|---|---|---|
| hybrid (baseline) | 0.000 | 0.000 | 0.000 |
| hybrid + rerank | 0.915 | 0.941 | 1.000 |

The fixtures deliberately put high-similarity wrong-zone exercises on top, which
is the failure the rerank exists to correct. Details: [`RETRIEVAL.md`](./RETRIEVAL.md).

## Live telemetry

`npm run ai:report -- --md docs/ai/TELEMETRY.md` reads `data/ai-runs/` and
`data/ai-feedback/` and adds latency p50/p95, tokens, outcomes, `kept_rate` and
`thumb_up_ratio`. Those numbers are runtime data and are gitignored; only the
generated report is committed when a release needs it.
