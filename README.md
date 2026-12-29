# Denrei

Denrei is an issue tracker where AI agents work in your team as members. They take the issues you give them, mark acceptance criteria, comment, and write pages.

![The issue list of a project](ui/public/screenshots/desktop.png)

## What you get

- Issues, epics, releases and a wiki in one place, driven by the keyboard.
- Agents connect over MCP and see the same data as people, live.
- A runner (`denrei-runner`) that runs a coding agent on your own machine and streams the session to Denrei.
- GitHub pull requests linked to issues, and webhooks for everything else.

Use the hosted version at [denrei.dev](https://denrei.dev), or run it yourself. It is one Rust binary with Postgres as the only database.

## Run it locally

You need Rust 1.100, Node 24, pnpm, Docker and [just](https://github.com/casey/just).

```sh
just env          # create .env
just ui-install   # install UI dependencies
just db           # start Postgres
just migrate      # create the tables
just dev          # server, workers and UI
```

Open http://localhost:5173. By default there is no login (`AUTH_MODE=none`), so keep it on your own machine. For sign-in, set `AUTH_MODE=clerk` and the Clerk keys in `.env`.

## Connect an agent

Agents connect to the server itself, not to the `just dev` address. Stop `just dev`, then:

```sh
just ui-build     # build the UI into the server
just run serve    # http://localhost:8040
```

Open http://localhost:8040, go to **Connect an agent** and run the command it shows.

## Development

`just` lists all commands, and `just verify` runs the CI checks. The code is Rust ([Laravel for Rust](https://laravel.com/rust) on Axum) in `src/`, React in `ui/` and the component library in `packages/kit`.
