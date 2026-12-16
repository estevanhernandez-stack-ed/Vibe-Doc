# Vibe Doc

**Find the technical docs your project is missing, and write them from what the code already says.**

Vibe Doc is a Claude Code plugin with a command line engine. The engine scans a project, works out what kind of project it is, and lists which docs it needs: required, recommended or optional. Then it writes a scaffold for the ones you pick. In Claude Code, the agent reads your source to fill the scaffold and asks you only for what the code cannot say.

A scaffold states only what was read. Anything else stays as a `NEEDS INPUT` comment, with a note of what was seen. A scaffold that still has those comments does not count as documentation, in the scan or in the check.

## Commands in Claude Code

| Command | What it does |
| --- | --- |
| `/vibe-doc:scan` | Scan and classify the project, then show the gap report |
| `/vibe-doc:generate` | Write the docs you pick, fill them from the code, and ask you about the rest |
| `/vibe-doc:check` | Pass or fail on the required docs |
| `/vibe-doc:status` | Last scan, project type and coverage |
| `/vibe-doc:evolve-doc` | Read your past vibe-doc sessions and propose changes to the plugin. Applies nothing on its own |

## Install

As a Claude Code plugin:

```text
/plugin marketplace add estevanhernandez-stack-ed/vibe-plugins
/plugin install vibe-doc@vibe-plugins
```

As a command line tool for a terminal or CI:

```bash
npm install -g @esthernandez/vibe-doc-cli
```

The npm package installs the `vibe-doc` command. It does not add the slash commands. The plugin runs the same engine through `npx`, so it needs Node 18 or later and access to npm on first use.

## Command line

```bash
vibe-doc scan                    # scan this project, write .vibe-doc/state.json
vibe-doc report                  # print the gap report
vibe-doc templates list          # list the doc types
vibe-doc generate runbook        # write docs/generated/runbook.md and .docx
vibe-doc check --threshold 20    # exit 1 if a required doc is missing, unfilled or stale
```

The engine makes no AI calls. `generate` writes the scaffold with what it read from `package.json`, `CLAUDE.md`, the `Dockerfile` and your workflow files. Filling the rest is the plugin's job, or yours.

`check` looks at `docs/generated/` only. A doc is stale when 20 or more commits landed after it was generated. In CI, commit `.vibe-doc/state.json` and fetch the full git history (`fetch-depth: 0` for `actions/checkout`).

## Doc types

README, install guide, architecture decision record, runbook, threat model, API specification, deployment procedure, test plan, data model, skill and command reference, changelog and contributing guide.

Which ones are required depends on the project type (web application, API, data pipeline, infrastructure, mobile app, AI system, integration, Claude Code plugin) and on its context, such as regulated or customer-facing. Rules decide the type. When their confidence is low, the scan says so and the plugin asks you to confirm.

## What it writes, and where

- In your project: `.vibe-doc/` (scan state and your interview answers) and `docs/generated/` (the docs, with older versions in `.history/`). It never edits your source or the docs in your repo root.
- In your home folder: session and friction notes under `~/.claude/plugins/data/vibe-doc/`, and the `plugins.vibe-doc` block of `~/.claude/profiles/builder.json` when that file exists.

No telemetry. The engine asks the npm registry once a day whether a newer version exists. Set `NO_UPDATE_NOTIFIER=1` to turn that off. Details are in the [privacy page](https://github.com/estevanhernandez-stack-ed/Vibe-Doc/blob/main/PRIVACY.md).

## More

- [Repository README](https://github.com/estevanhernandez-stack-ed/Vibe-Doc#readme)
- [GitHub Action](https://github.com/estevanhernandez-stack-ed/Vibe-Doc/tree/main/action)
- [CHANGELOG](https://github.com/estevanhernandez-stack-ed/Vibe-Doc/blob/main/CHANGELOG.md)
- [Vibe Plugins marketplace](https://github.com/estevanhernandez-stack-ed/vibe-plugins)

Built by [626Labs LLC](https://626labs.dev), Fort Worth, TX. MIT license.
