---
name: danger-tabbit-chat
description: "Ask Tabbit AI browser questions via CDP automation. Supports 21 models including Claude-Opus-4.8, GPT-5.5, Gemini-3.5-Flash. Supports image upload, multi-turn conversations, and model switching."
---

# Danger: Tabbit Chat

Ask Tabbit AI browser questions via CDP automation. Uses your Tabbit Pro subscription to access 21 models.

## How It Works

1. Connects to Tabbit browser via CDP (launches Tabbit with `--remote-debugging-port` if not already running)
2. Finds the Tabbit AI webview target (`title === 'Tabbit AI'`)
3. Optionally switches model via the model selector button
4. Optionally uploads image via the @-button attachment dialog
5. Inserts prompt text using `document.execCommand('insertText')` (required for React compatibility)
6. Sends via `KeyboardEvent('keydown', {key:'Enter'})` dispatch
7. Waits for response with stability detection (3 consecutive identical polls at 2s intervals)
8. Extracts and cleans the AI response text

## Script Directory

**Important**: All scripts are located in the `scripts/` subdirectory of this skill.

**Agent Execution Instructions**:
1. Determine this SKILL.md file's directory path as `{baseDir}`
2. Script path = `{baseDir}/scripts/main.ts`
3. Resolve `${BUN_X}` runtime: if `bun` installed -> `bun`; if `npx` available -> `npx -y bun`; else suggest installing bun
4. Replace all `{baseDir}` and `${BUN_X}` in this document with actual values

## Usage

### Basic prompt

```bash
${BUN_X} {baseDir}/scripts/main.ts --prompt "Explain quantum computing in simple terms"
```

### Read prompt from file(s)

```bash
${BUN_X} {baseDir}/scripts/main.ts --promptfiles "prompt.txt"
${BUN_X} {baseDir}/scripts/main.ts --promptfiles "context.txt,question.txt"
```

### Specify model

```bash
${BUN_X} {baseDir}/scripts/main.ts --prompt "Hello" --model "GPT-5.5"
${BUN_X} {baseDir}/scripts/main.ts --prompt "Analyze this" --model "Gemini-3.5-Flash"
```

### Image input (vision)

```bash
${BUN_X} {baseDir}/scripts/main.ts --prompt "Describe this image" --image photo.png
${BUN_X} {baseDir}/scripts/main.ts --prompt "What's in this screenshot?" --image screenshot.png --model "GLM-5V-Turbo"
```

### Multi-turn conversation

```bash
${BUN_X} {baseDir}/scripts/main.ts --prompt "What is Rust?" --session-id "rust-discussion"
${BUN_X} {baseDir}/scripts/main.ts --prompt "Tell me more about ownership" --session-id "rust-discussion"
```

### List available models

```bash
${BUN_X} {baseDir}/scripts/main.ts --list-models
```

### List sessions

```bash
${BUN_X} {baseDir}/scripts/main.ts --list-sessions
```

### JSON output (for Agent consumption)

```bash
${BUN_X} {baseDir}/scripts/main.ts --prompt "Hello" --json
```

### Launch Tabbit only (for login/setup)

```bash
${BUN_X} {baseDir}/scripts/main.ts --login
```

## Options

| Option | Alias | Description | Default |
|---|---|---|---|
| `--prompt` | `-p` | Prompt text to send | (required unless `--promptfiles` or `--login`) |
| `--promptfiles` | | Read prompt from file(s), comma-separated | |
| `--model` | `-m` | Model name to select (see list below) | Current Tabbit selection |
| `--image` | `--ref` | Image file path for vision input | |
| `--session-id` | | Session ID for multi-turn conversation | |
| `--list-models` | | List all available models | |
| `--list-sessions` | | List saved sessions | |
| `--json` | | Output as JSON (for Agent parsing) | `false` |
| `--login` | | Launch Tabbit with CDP, wait for ready, then exit | `false` |
| `--cdp-port` | | CDP port | `9229` |
| `--tabbit-exe` | | Tabbit executable path | (auto-detected) |
| `--user-data-dir` | | Tabbit user data directory | (auto-detected) |

## Available Models

| Model | Provider | Type |
|---|---|---|
| **Claude-Opus-4.8** | Anthropic | Flagship, best for complex reasoning |
| **GPT-5.5** | OpenAI | Latest GPT, strong general purpose |
| **Gemini-3.5-Flash** | Google | Fast, lightweight |
| Claude-Opus-4.7 | Anthropic | Previous Opus |
| Claude-Sonnet-4.6 | Anthropic | Balanced speed/quality |
| Claude-Haiku-4.5 | Anthropic | Fast, lightweight |
| GPT-5.4 | OpenAI | Previous GPT |
| GPT-5.2-Chat | OpenAI | Chat-optimized |
| Gemini-3.1-Pro | Google | Pro-level reasoning |
| DeepSeek-V4-Pro | DeepSeek | Advanced reasoning |
| DeepSeek-V4-Flash | DeepSeek | Fast |
| DeepSeek-V3.2 | DeepSeek | V3 series |
| GLM-5.1 | Zhipu AI | General purpose |
| **GLM-5V-Turbo** | Zhipu AI | Vision model (best for images) |
| Kimi-K2.6 | Moonshot | Latest Kimi |
| Kimi-K2.5 | Moonshot | Previous Kimi |
| MiniMax-M3 | MiniMax | Latest MiniMax |
| MiniMax-M2.7 | MiniMax | Previous MiniMax |
| Qwen3.5-Plus | Alibaba | Qwen series |
| Doubao-Seed-1.8 | ByteDance | Doubao series |
| DefaultFree | Tabbit | Free default model |

> Model availability depends on your Tabbit Pro subscription.

## Recommended Model Selection Guide

| Use Case | Recommended Model | Reason |
|---|---|---|
| Complex reasoning / architecture design | Claude-Opus-4.8 | Best reasoning ability |
| Fast answers / simple questions | Gemini-3.5-Flash | Speed + low cost |
| Code generation | GPT-5.5 | Strong code ability |
| Image analysis | GLM-5V-Turbo | Vision-optimized |
| Chinese language tasks | DeepSeek-V4-Pro | Strong Chinese |
| Budget-friendly | DefaultFree | Free |

## Authentication

Tabbit uses the user's existing browser login session. No cookie extraction or API key is needed. The skill connects to the running Tabbit browser instance via CDP and operates as the logged-in user.

If Tabbit is not running, the skill will launch it with `--remote-debugging-port=9229` using the user's existing profile directory (preserving login state). If not logged in, use `--login` to launch Tabbit and complete login manually.

## Environment Variables

| Variable | Description | Default |
|---|---|---|
| `TABBIT_CDP_PORT` | Override default CDP port | `9229` |
| `TABBIT_EXE` | Override Tabbit executable path | (auto-detected) |
| `TABBIT_USER_DATA_DIR` | Override Tabbit user data dir | (auto-detected) |

## Important Technical Notes

- **Text input**: Must use `document.execCommand('insertText', false, text)` — this is the ONLY method that properly triggers React's synthetic event system in Tabbit's chat input
- **Send message**: Must use `KeyboardEvent('keydown', {key:'Enter', code:'Enter', keyCode:13, which:13, bubbles:true, cancelable:true})` dispatched on the textbox — this is the ONLY method that triggers the send action
- **Model switching**: Click the model name button (with cpu icon) in the toolbar's right section, then select from the dropdown
- **Image upload**: Click the @-button to open attachment dialog, then click "上传本地文件", then use `DOM.setFileInputFiles` CDP command to set the file
- **Response extraction**: Looks for markdown/prose class elements first, then falls back to body text parsing after the prompt text
- **Stability detection**: Waits for response text to remain unchanged for 3 consecutive polls (2s each = 6s stable) before returning
- **UI artifact filtering**: Removes known UI text like "展开", "思考中", model name labels, "复制", "重新生成"

## Session Management

Sessions are stored as JSON files in `~/.tabbit-chat-sessions/`. Each session contains:

- Session ID
- Model name
- Message history (user/assistant pairs)
- Creation and update timestamps

Sessions enable multi-turn conversations by tracking context, though the actual multi-turn continuity depends on Tabbit's own conversation state in the browser.
