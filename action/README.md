# Vibe Doc Check: GitHub Action

Runs `vibe-doc check` in a workflow. The job fails when a required doc is missing, still has NEEDS INPUT markers, or is stale.

## Before you add it

1. Run `/vibe-doc:scan` and `/vibe-doc:generate` in the project, and fill in the docs.
2. Commit `.vibe-doc/state.json` and `docs/generated/`. The check reads both. It does not scan.

## Usage

```yaml
name: Documentation check
on: [push, pull_request]

jobs:
  doc-check:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
        with:
          fetch-depth: 0
      - uses: estevanhernandez-stack-ed/Vibe-Doc/action@v0.8.3
        with:
          threshold: 20
          path: '.'
```

Keep `fetch-depth: 0`. The check counts the commits made since a doc was generated, so it needs the full history. In a shallow clone it fails and says so.

## Inputs

| Input | Description | Default |
|-------|-------------|---------|
| `threshold` | A doc is stale when this many commits landed after it was generated | `20` |
| `path` | Path to the project root | `.` |

## Result

- **Exit 0:** all required docs exist, are filled in and are current.
- **Exit 1:** at least one is missing, unfilled or stale, or there is no scan state.

The action installs Node.js 20 and `@esthernandez/vibe-doc-cli@0.8.3`.
