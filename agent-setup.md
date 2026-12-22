# Memoket setup for AI agents

Connect the user's Memoket account to this agent. Memoket holds their recordings, transcripts and summaries. Do the steps in order. Write to the user in their language and keep each message short.

## Rules

- Stay read-only. Do not create, change or delete anything in Memoket. Never run `memoket token` or `memoket webhook` commands.
- Never show recording content (titles, names, transcripts, summaries) during setup.
- Never print, log or save an API key or token.
- Never ask the user to paste an API key into the chat. If a key is needed, the user sets `MEMOKET_API_TOKEN` themselves, in their own terminal or in this agent's settings. If they paste a key anyway, do not repeat or store it, and suggest they delete that key in Memoket for desktop and create a new one. The same goes for the address of a sign-in page: it stays in the user's terminal and browser.
- Install only `@memoket-ai/cli` from npm. Add only `https://mcp.memoket.ai/mcp`. Change no other settings.
- Do not fetch memoket.ai. It may show a bot check. You may give the user https://memoket.ai/pages/connector, the guide for people.
- If a step fails, tell the user what failed in one sentence. Do not retry sign-in in a loop.

## Step 0: Check for an existing connection

- If you already have Memoket tools, call `list_conversations` with `count` set to 1.
- Otherwise, if the `memoket` command exists, run `memoket call list_conversations count=1 > /dev/null` (PowerShell: `> $null`). It succeeds if the exit code is 0.

Do not show the result. If it succeeds, go to Finish. If not, continue.

## Step 1: Choose a path

- Path A, MCP: you are Claude Code, Codex (CLI, IDE extension or app) or Gemini CLI.
- Path B, CLI: you are another agent that can run shell commands, such as OpenClaw, Hermes Agent, OpenCode, Grok or Google Antigravity.
- Path C, app store: you cannot run shell commands, such as ChatGPT, Claude.ai or Copilot chat.

## Path A: MCP server

Run the add command for your agent, then tell the user how to sign in. If `memoket` is already set up in your agent, keep that entry, skip the add command and go to sign-in.

If the `claude` or `codex` command is not found, do not install it. Ask the user to add the server in the app instead: name `memoket`, type HTTP, URL `https://mcp.memoket.ai/mcp`.

- Claude Code in VS Code: type `/mcp`, then Add server.
- Codex app or IDE extension: open the settings, then MCP servers, then Add server.
- Claude desktop app: use the Claude link in Path C.

Claude Code:

```
claude mcp add --transport http --scope user memoket https://mcp.memoket.ai/mcp
```

If the command says `memoket` already exists, go to sign-in. Tell the user: run `/mcp`, select memoket and sign in in the browser. If memoket is not in the list, restart Claude Code first.

With no browser on this computer (for example over SSH), ask the user to run `claude mcp login memoket --no-browser` in their own terminal, follow the No browser steps below, then restart Claude Code.

Codex. This command overwrites an existing entry, so run `codex mcp get memoket` first and skip the add command if it finds one:

```
codex mcp add memoket --url https://mcp.memoket.ai/mcp
```

This may open a browser to sign in right away, so warn the user first and allow it up to 5 minutes. If your sandbox blocks writing the Codex config, ask the user to approve it or to run the command themselves. Tell the user: if sign-in did not finish, run `codex mcp login memoket` in a terminal. Then restart Codex: start a new CLI session, restart the IDE extension, or restart the app.

With no browser on this computer, stop the add command once it prints `Added global MCP server 'memoket'`. Then ask the user to run `codex mcp login memoket --no-browser` in their own terminal and follow the No browser steps below.

Gemini CLI. This command overwrites an existing entry, so first check for `memoket` under `mcpServers` in `~/.gemini/settings.json`, without printing the file. Skip the add command if it is there:

```
gemini mcp add --transport http --scope user memoket https://mcp.memoket.ai/mcp
```

Tell the user: restart Gemini CLI in a trusted folder, run `/mcp auth memoket` and sign in in the browser. This needs a browser on the same computer. If there is none, use Path B with an API key.

No browser steps, for the user: open the printed link in a browser on any computer and sign in. The last page may fail to load. Paste its full address back into that terminal, never into the chat.

Last, tell the user to send the setup prompt again after signing in, so you can check the connection in Step 0.

## Path B: Memoket CLI

1. Run `node --version`. If Node is missing or older than 18, stop and ask the user to install Node 18 or newer.
2. Run `npm install -g @memoket-ai/cli`. If it fails on permissions, ask the user before using sudo. Without sudo, run `npm install -g --prefix ~/.local @memoket-ai/cli` and use `~/.local/bin/memoket` in place of `memoket`. If PowerShell says that running scripts is disabled, use `npm.cmd` and `memoket.cmd`. Do not change the execution policy.
3. Sign in with one of these.
   - Browser. Only if you run on the user's own computer and a browser can open on their screen. Tell the user: "A browser window will open. Sign in to Memoket and allow access." Then run `memoket login`. It opens the browser itself, prints no sign-in link (the URL it shows is only the server address), and waits up to 5 minutes, so run it in the background or with a timeout over 5 minutes. Success prints "Logged in". If it times out or fails, do not run it again. Use an API key.
   - API key. Use this if you run remotely, over SSH, in a container or cloud sandbox, or on Linux with no `DISPLAY` or `WAYLAND_DISPLAY`. If unsure, ask the user.

     First check whether you can already see a key, without printing it: `test -n "$MEMOKET_API_TOKEN" && echo set` (PowerShell: `if ($env:MEMOKET_API_TOKEN) { "set" }`). If it prints `set`, go to step 4. If it prints nothing but the user says they already set a key, do not ask for a new one. Tell them this agent cannot see it, and ask them to put it in this agent's environment settings.

     Otherwise stop and tell the user to:
     1. Open Memoket for desktop on Mac or Windows, click Connect Apps at the bottom of the sidebar, open the API Key tab and create a key. The download link is on https://memoket.ai/pages/connector.
     2. Set it as `MEMOKET_API_TOKEN` in this agent's environment settings. If the agent runs in a container or as a background service, use only this. If it runs in the user's own terminal, they can instead add `export MEMOKET_API_TOKEN=<your key>` to `~/.zshrc` or `~/.bashrc`, or use `setx MEMOKET_API_TOKEN <your key>` on Windows.
     3. Open a new terminal, restart this agent and send the setup prompt again. Do not paste the key into the chat.
4. Verify:

   ```
   memoket call list_conversations count=1 > /dev/null
   ```

   In PowerShell, use `> $null`. It passes if the exit code is 0, even when the user has no recordings. Do not rely on `memoket doctor` here: it checks only the browser sign-in, so it reports "not logged in" with an API key.

   If it fails with "not logged in", "session expired or invalid" or 401, the sign-in or key is missing or wrong. When `MEMOKET_API_TOKEN` is set, the CLI always uses it, even after a browser sign-in, so ask the user to replace or remove a wrong key first. Go back to step 3 once. If it fails again, stop and tell the user.
5. For later use: `memoket tools` lists tools, `memoket describe <tool>` shows parameters, and `memoket call <tool> key=value` runs one. If you keep notes or memory, ask the user before saving these commands.

## Path C: App store

Tell the user to install Memoket from their app's directory and sign in there. Give only the link for their app:

- Claude: https://claude.ai/directory/memoket
- ChatGPT: https://chatgpt.com/plugins?plugins_landing=1&q=memoket
- Microsoft 365 Copilot: https://marketplace.microsoft.com/en-us/product/WA200011934

Then ask them to start a new chat and send the setup prompt again. If their app is not listed, say so and give them https://memoket.ai/pages/connector.

## Finish

When Step 0 or Path B step 4 passes, show the user this message, translated into their language. Replace {agent} with your name. Add no recording content.

```
Memoket is connected to {agent}. I can read your Memoket recordings, transcripts and summaries. I will only read them and will not change anything.

Try asking:
- What did we decide in my last meeting?
- Summarize this week's recordings and list my action items.
```
