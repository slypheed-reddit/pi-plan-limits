# pi-plan-limits

[![npm](https://img.shields.io/npm/v/pi-plan-limits?color=c6a0f6&label=npm)](https://www.npmjs.com/package/pi-plan-limits)
[![downloads](https://img.shields.io/npm/dw/pi-plan-limits?color=a6da95&label=downloads)](https://www.npmjs.com/package/pi-plan-limits)
[![CI](https://github.com/bishalr0y/pi-plan-limits/actions/workflows/ci.yml/badge.svg)](https://github.com/bishalr0y/pi-plan-limits/actions/workflows/ci.yml)
[![license](https://img.shields.io/npm/l/pi-plan-limits?color=8aadf4)](LICENSE)

A [pi](https://pi.dev) extension that shows how much of each AI subscription plan you have used, when each limit resets, and how many tokens you spend across pi sessions.

![pi-plan-limits: /plan-limits report, footer and limit warning in pi](https://raw.githubusercontent.com/bishalr0y/pi-plan-limits/main/assets/hero.png)

- **Footer** shows the active provider and follows `/model` switches. Percentages are green, turning yellow at 70% and red at 90%. Colours follow your pi theme. Too bright? See [Footer style](#footer-style).
- **Warnings**: a one-time notice when a window reaches 90%, and another if it reaches 100%, with the time until it resets.
- **`/plan-limits`** lists every provider you are logged in to, with plan name, all windows and absolute reset times. `/plan-limits refresh` skips the cache; `/plan-limits all` also lists providers you are not logged in to, with the reason.

It asks each provider's own usage endpoint, so the numbers are account-wide. Usage from the vendor's app, CLI or another machine counts too.

### Token usage

- **Footer** also shows today's tokens and estimated cost across all pi sessions: `today 1.24M tok · $9.80`. It updates after each reply and picks up other pi windows within a minute.
- **`/usage`** shows tokens, estimated cost, cache hit rate and number of calls for `today`, `7d` (default), `30d` or `90d`, with a chart by hour, day or week and a breakdown by model.

![pi-plan-limits: /usage report, 30-day chart and today's total in the footer](https://raw.githubusercontent.com/bishalr0y/pi-plan-limits/main/assets/usage-hero.png)

These numbers come from pi's session files (`~/.pi/agent/sessions`, `PI_CODING_AGENT_SESSION_DIR` or your `sessionDir` setting). Nothing is sent anywhere. Only pi sessions count: usage in the Claude, Codex or Cursor apps does not appear. Costs are the API prices pi recorded for each reply, not your subscription bill. Models pi has no price for show `—`. Sessions you have deleted no longer count.

## Footer style

If the footer is distracting, make it quieter. The setting applies to every pi window and is saved in `~/.pi/agent/pi-plan-limits/settings.json`.

| Command | Footer |
|---|---|
| `/plan-limits style color` | Theme colours, bold percentages (default) |
| `/plan-limits style subtle` | All dim, no bold. A limit turns yellow at 70% and red at 90% |
| `/plan-limits style plain` | No colour or bold at all |
| `/plan-limits bars off` | No mini bars (`bars on` brings them back) |

`/plan-limits style` and `/plan-limits bars` without a value show the current setting. The environment variables `PI_PLAN_LIMITS_STYLE` and `PI_PLAN_LIMITS_BARS` override the file, e.g. from your dotfiles. The `/plan-limits` and `/usage` reports keep their colours, and so do the 90% and 100% warnings.

## Install

From [npm](https://www.npmjs.com/package/pi-plan-limits):

```bash
pi install npm:pi-plan-limits
```

Or from GitHub:

```bash
pi install git:github.com/bishalr0y/pi-plan-limits
```

## Providers

| Adapter | pi providers | Windows | Credentials (read-only, in order) |
|---|---|---|---|
| Claude | `pi-claude-cli`, `anthropic`, `claude-code` | 5h, 7d, per-model weekly | `pi-claude-cli` message diagnostics (no request); Claude Code login (macOS Keychain, `~/.claude/.credentials.json`); pi `anthropic` OAuth (`/login anthropic`, e.g. with [pi-anthropic-auth](https://github.com/gotgenes/pi-anthropic-auth)) |
| Codex | `openai-codex` | 5h, weekly | pi `openai-codex` login (`/login`) |
| Cursor | `cursor` (from [pi-cursor-sdk](https://www.npmjs.com/package/pi-cursor-sdk)) | included usage per period (weekly/monthly) | `CURSOR_API_KEY`; cursor-agent login; Cursor app; pi `cursor` key |
| Copilot | `github-copilot` | monthly AI credits, with counts in `/plan-limits` (Free plan: chat, completions) | GitHub token from pi `github-copilot` login (`/login`, incl. Enterprise); `COPILOT_GITHUB_TOKEN`; copilot.vim / Copilot CLI `~/.config/github-copilot/apps.json` |
| Z.AI | `zai` | 5h, weekly on newer plans; MCP tool calls in `/plan-limits` | pi `zai` key (`ZAI_API_KEY`) |
| Z.AI (China) | `zai-coding-cn` | 5h, weekly on newer plans; MCP tool calls in `/plan-limits` | pi `zai-coding-cn` key (`ZAI_CODING_CN_API_KEY`) |

An adapter turns on only when pi has one of its providers registered. A provider without credentials is hidden from the footer and shown with the reason in `/plan-limits`.

Claude works with Claude Code's login or pi's own `/login anthropic`, so [pi-anthropic-auth](https://github.com/gotgenes/pi-anthropic-auth) users need nothing else. An expired login is skipped for the next source; with a pi login the plan name (Pro, Max) is not known.

Copilot's footer shows the share of monthly AI credits used. `/plan-limits` adds the count, e.g. `2,084 / 8,000 credits`, matching GitHub's billing page. Chat and completions are unlimited on paid plans, so they are left out. A seat on usage-based billing with no allowance has no metered quota, so it shows only its plan name. Only tokens shaped like GitHub's (`gho_`, `ghu_`, `ghp_`, `github_pat_`) are sent, and never through a redirect.

All usage endpoints are undocumented and may change. Parsers are tolerant, and a failed fetch keeps the last good numbers marked `(stale)`.

## Safety

- **Credentials are only read.** Claude Code's OAuth token is never refreshed: refreshing rotates the refresh token and logs the `claude` CLI out. When it has expired, the footer goes stale until the CLI renews it.
- Each credential is sent only to its own provider's usage endpoint. Tokens are never logged, stored or put in error messages. Cursor access tokens minted from an API key are cached in memory only.

## Requests

Only the provider of the model you are using is checked in the background. Every other provider is asked only when you run `/plan-limits`.

- **At most one request per provider every 5 minutes for all pi windows together**, every 20 minutes after 10 minutes without input. pi windows share their numbers through small files in `~/.pi/agent/pi-plan-limits/`, holding usage numbers and a short hash of the account, never a token. Only one window asks at a time; the others reuse its answer.
- **Idle windows stop.** After an hour without input and with no agent running, a window makes no requests until you type again.
- **Headless runs never poll.** `pi --print` and other runs without a UI make no background requests; `/plan-limits` still works there when you run it.
- **Windows opened together don't burst.** The first check after start waits up to 10 seconds, and uses numbers other windows already have.
- **Errors back off everywhere.** After an error every window waits (2 min, doubling, up to 1 h); after HTTP 429 at least 10 min or `Retry-After`.
- With `pi-claude-cli`, Claude numbers come free with each response, and other windows reuse them.

To see every usage request, set `PI_PLAN_LIMITS_DEBUG=/path/to/log`: each one appends a line with the time, process and provider.

## Adding a provider

Add one file to `src/adapters/` that exports a `PlanLimitsAdapter` (see `src/core/types.ts`). It is discovered automatically. `src/core` and `src/adapters` do not import pi, so the fetch layer can be reused outside pi.

```ts
export const myAdapter: PlanLimitsAdapter = {
  id: "my",
  displayName: "My Provider",
  piProviders: ["my-provider"],
  async hasCredentials(env) { /* { ok: true, source } | { ok: false, reason } */ },
  async fetch(signal, env) { /* PlanSnapshot */ },
  async account(env) { /* optional: token or account ID the next fetch uses */ },
  fromAssistantMessage(message) { /* optional: free data from responses */ },
};
```

`account(env)` keeps different accounts apart in the cache shared by pi windows. Its value is only hashed, never stored. Without it, all logins of the adapter share one cache entry.

`env.getPiApiKey(provider)` returns the key pi sends with requests. `env.readPiCredential(provider)` returns the stored login (read-only), for providers whose usage endpoint needs a different token than requests do, like Copilot.

## Development

```bash
npm install
npm run check                                    # typecheck + tests (node --test, no deps)
pi -e . -p "/plan-limits"                        # one-off run without installing
pi install /path/to/pi-plan-limits               # local dev install, then /reload after edits
```

Parser tests run against recorded responses in `test/fixtures/` with tokens removed. The Codex fixture and `copilot-user.json` (an older premium-request plan) are synthetic, based on CodexBar, until real responses are recorded. The Z.AI fixtures are synthetic too, based on CodexBar's fixtures and one legacy-plan response shape. `copilot-user-free.json` is a real Copilot Free response. `copilot-user-paid.json` is a paid, usage-billed response from #1, with synthetic numbers.

## Releasing

1. Bump `version` in `package.json` and add a `## [x.y.z]` entry to `CHANGELOG.md`.
2. Commit, then tag and push: `git tag -a vX.Y.Z -m vX.Y.Z && git push origin main vX.Y.Z`.
3. The `Publish` workflow checks that the tag matches `package.json`, runs the tests and publishes to npm with trusted publishing. Approve the release on npmjs.com if staged publishing is on. It then creates the GitHub release, with that version's `CHANGELOG.md` section as the notes.
