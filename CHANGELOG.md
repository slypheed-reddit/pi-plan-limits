# Changelog

## [Unreleased]

### Added

- Z.AI (GLM Coding Plan): the footer shows the 5-hour window, and newer plans also the weekly one. `/plan-limits` adds the monthly MCP tool-call allowance with its count, e.g. `0 / 100 calls`. Both the global (`zai`, `ZAI_API_KEY`) and China (`zai-coding-cn`, `ZAI_CODING_CN_API_KEY`) hosts are supported; pi's existing key is all it needs.

## [0.5.0] - 2026-12-14

### Added

- Footer style for a quieter footer: `/plan-limits style subtle` shows everything dim until a limit reaches 70% (yellow) or 90% (red); `/plan-limits style plain` uses no colour or bold; `/plan-limits bars off` hides the mini bars. Saved for every pi window in `~/.pi/agent/pi-plan-limits/settings.json`; `PI_PLAN_LIMITS_STYLE` and `PI_PLAN_LIMITS_BARS` override it. Reports and limit warnings keep their colours.

### Fixed

- Shared-cache cleanup only removes its own files from `~/.pi/agent/pi-plan-limits/`, so other files there, like `settings.json`, are kept.

## [0.4.1] - 2026-12-14

### Changed

- README documents the optional `account()` adapter method, which keeps accounts apart in the cache shared by pi windows. No code changes.

## [0.4.0] - 2026-12-14

Far fewer usage requests, especially with many pi windows or `pi --print`. Thanks to u/slypheed for the report and [analysis](https://gist.github.com/slypheed-reddit/0dabc8c8f9e46af5deea55f33a4af59e) ([#3](https://github.com/bishalr0y/pi-plan-limits/issues/3)).

### Changed

- All pi windows share one cache per provider and account, in `~/.pi/agent/pi-plan-limits/`. Only one window asks at a time, the others reuse its numbers, and a rate limit or error backs off every window. The files hold usage numbers and a short account hash, never tokens.
- Runs without a UI (`pi --print`, RPC) make no background requests and skip the session-file scan. `/plan-limits` and `/usage` still work there.
- A window idle for an hour with no agent running stops checking until the next input.
- The first check after start waits up to 10 seconds and starts from numbers other windows already have, so windows opened together don't fire at once.
- Free Claude numbers from `pi-claude-cli` are shared with other windows.

### Added

- `PI_PLAN_LIMITS_DEBUG=<file>` logs every usage request.
- README section on when and how often requests happen.

## [0.3.2] - 2026-12-13

### Fixed

- Claude: an expired Claude Code login no longer hides pi's own `/login anthropic` login, e.g. with [pi-anthropic-auth](https://github.com/gotgenes/pi-anthropic-auth). The adapter skips expired tokens and uses the next login that works; it reports "expired" only when every login it finds has expired.

### Changed

- Claude: with no login, the message also suggests `/login anthropic`.

## [0.3.1] - 2026-12-12

### Added

- Copilot: `/plan-limits` shows AI credits used out of the monthly total, e.g. `2,084 / 8,000 credits`. The footer stays a short percentage. ([#2](https://github.com/bishalr0y/pi-plan-limits/issues/2), from [#1](https://github.com/bishalr0y/pi-plan-limits/pull/1) by @cltec)

### Changed

- Copilot: the footer label is `credits` instead of `premium`, GitHub's name for them since June 2026. On paid plans the percentage comes from the credits used, so it matches GitHub's billing page.
- Copilot: only tokens shaped like GitHub's are sent, and the request never follows a redirect. A stored credential of any other shape is skipped, and `/plan-limits all` says why.

## [0.3.0] - 2026-12-12

### Added

- GitHub Copilot: monthly premium requests (chat and completions on the Free plan) and plan name, for pi's `github-copilot` provider. Uses the GitHub token from pi's Copilot login, `COPILOT_GITHUB_TOKEN`, or copilot.vim's config. GitHub Enterprise logins use their own host.

## [0.2.1] - 2026-12-06

### Changed

- README intro mentions token usage, and the Token usage section shows an image of `/usage` instead of a text sample. No code changes.

## [0.2.0] - 2026-12-06

### Added

- `/usage [today|7d|30d|90d]`: tokens, estimated API cost, cache hit rate and calls from pi session files, with a chart by hour, day or week and a breakdown by model.
- Footer shows today's tokens and estimated cost next to the plan limits.

### Fixed

- No more crash when a background refresh finishes after pi has reloaded or shut down the session.

## [0.1.4] - 2026-12-05

### Changed

- New README and gallery image, plus npm, CI and licence badges and a link to the npm page. No code changes.

## [0.1.3] - 2026-12-05

### Added

- One-time warning when a footer window reaches 90%, and another if it reaches 100%, with the time until it resets. Each window warns once per reset period.
- Screenshot for the pi.dev package gallery and the README.

### Changed

- Cursor tries the cursor-agent login and the Cursor app before pi's `cursor` key, and remembers which login worked. `/plan-limits` shows which one it used.

## [0.1.2] - 2026-12-05

### Changed

- `/plan-limits` hides providers you are not logged in to and says how many it hid. `/plan-limits all` lists them with the reason. The active provider always shows.
- Background refreshes slow to every 20 minutes after 10 minutes without activity, to stay clear of provider rate limits. Refreshes after each run and on model change are unchanged.

## [0.1.1] - 2026-12-05

### Changed

- Footer leads with the provider name, adds a small usage bar per window, and shows bold percentages in green, yellow (70%) or red (90%) from your pi theme.
- `/plan-limits` report drops the solid background, adds a title, usage bars, an active-provider marker and "resets in …" times, with a blank line between providers.

## [0.1.0] - 2026-12-05

### Added

- Footer status for the active provider, e.g. `5h 34% ↻2h10m · 7d 61% ↻Sat`, coloured at 70% and 90%. Updates on session start, on model change, after each agent run, and once a minute for countdowns.
- `/plan-limits [refresh]` lists every configured provider: plan, every window, absolute reset times, and why a provider is unavailable.
- Claude adapter: free usage data from `pi-claude-cli` rate-limit diagnostics, with `api.anthropic.com/api/oauth/usage` as the fallback. Reads Claude Code's token and never refreshes it.
- Codex adapter: `chatgpt.com/backend-api/wham/usage` with pi's `openai-codex` login.
- Cursor adapter: Cursor's dashboard RPC with `CURSOR_API_KEY`, pi's `cursor` key, the cursor-agent login or the Cursor app token.
- Per-provider cache with a 5-minute TTL. On failure it keeps the last good numbers marked stale, and backs off after errors and HTTP 429.
