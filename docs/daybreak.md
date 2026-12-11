# Daybreak access program (attribute selection)

Daybreak is an optional per-conversation attribute, not a separate model alias. Use the normal Codex model picker, then open **Daybreak** next to speed and verbosity. The menu appears when the signed-in account's model catalog advertises a Daybreak program, or when an existing explicit setting needs to be cleared.

- **Follow default:** inherit the profile's Daybreak setting. The profile's default (no override) omits the Cyber attribute and preserves the server's automatic selection.
- **Off (standard):** send `access_programs.cyber = "standard"` if advertised.
- **On (Blue/Red):** send the corresponding advertised `daybreak_blue` or `daybreak_red` program. The selected model ID is unchanged.
- A saved explicit program that is no longer available for the chosen model or OAuth account fails before inference. Choose an available option or Default to clear it; refresh models after changing accounts.

This does not confer access to any program. OpenAI's account/model authorization remains authoritative. The plugin does not synthesize a grant, an unavailable program or a replacement model ID. Explicit selections use SSE rather than WebSocket continuation. Compaction checkpoints are scoped to the explicit program, and approval review/auxiliary requests do not inherit the foreground request attribute.

Remote Control exposes advertised programs in `model/list.availableAccessPrograms` using the app-server enum and accepts an authorized `turn/start.cyberAccessProgram` as a temporary override for that turn. It is not persisted as a new session preference.

## Headless and profile defaults

Install the same Git build in the Headless profile. Use the normal DSH model selection, or choose a Codex model for one invocation with the packaged `dsh-codex-headless` launcher.

```sh
DSH_CODEX_DAYBREAK=blue dsh-codex-headless -m gpt-5.6-sol "Review this repository for security issues"
dsh-codex-headless --model gpt-6-luna --json "Summarize the repository"
DSH_CODEX_MODEL=gpt-6-sol dsh-codex-headless "Review the code"
```

The launcher consumes its leading `-m` / `--model` (or `--model=...`) flag, or uses `DSH_CODEX_MODEL` when no flag is present. Accepts a model ID or `openai-codex/<model-id>`. Remaining Headless options, including `--json`, `--session-id` and `-` for stdin, are passed unchanged. If needed, put additional `--patch <file>` options before the task options; the launcher applies its model overlay last. It uses DSH's own `agent-default-model` and `--patch` contract, not a provider payload rewrite, and does not save a profile default. A resumed session follows the host version's model-selection/resume behavior. Model availability and entitlement are still checked by the existing Codex adapter and server.

DSH profile installations keep package executables inside the profile rather than necessarily placing them on PATH. If the command is not on PATH, invoke the installed entry directly (replace the profile directory if DSH_HOME is customized):

```sh
node "${DSH_HOME:-$HOME/.dsh}/profiles/headless/node_modules/dsh-codex-subscription/bin/dsh-codex-headless.mjs" -m gpt-5.6-sol "Review the code"
```

PowerShell (using the default DSH home):

```powershell
$env:DSH_CODEX_DAYBREAK = "blue"
node "$HOME/.dsh/profiles/headless/node_modules/dsh-codex-subscription/bin/dsh-codex-headless.mjs" -m gpt-5.6-sol "Review the code"
Remove-Item Env:DSH_CODEX_DAYBREAK
```

The wrapper expects `dsh` on PATH. For a nonstandard DSH CLI installation, set `DSH_CODEX_DSH_ENTRY` to the absolute executable or the official `@deepseek-ai/dsh/lib/bin.js` path. On Windows it resolves the actual executable or JavaScript entry instead of interpolating prompts into a shell command.

The launcher does not change credential-store or permission settings. DSH versions that disable saved authentication in the Headless template need the documented [Headless credentials overlay](https://github.com/deepseek-ai/deepseek-harness/blob/main/packages/bundle/headless/README.md#credentials) to use an existing OAuth sign-in; pass that file using a leading `--patch` option or configure it in the profile. The launcher does not request or grant new credentials.

The original invocation without a model override remains supported:

```sh
dsh plugin --profile headless add git+https://github.com/kq5y/dsh-codex-subscription.git#main
DSH_CODEX_DAYBREAK=blue dsh --profile headless "Review this repository for security issues"
```

PowerShell:

```powershell
$env:DSH_CODEX_DAYBREAK = "blue"
dsh --profile headless "Review this repository for security issues"
Remove-Item Env:DSH_CODEX_DAYBREAK
```

Use `default` to explicitly omit the attribute for this process, `off` for standard, `blue` or `red` for the corresponding program. The canonical wire values are also accepted. Invalid values fail with a clear configuration error.

The plugin's profile Config also exposes `cyberAccessProgram` (values: `default`, `standard`, `daybreak_blue`, `daybreak_red`). Set it in the Codex settings page or the Headless profile's plugin configuration. Use `dsh --profile headless --dump-config` to find the actual plugin row for your installation before editing. The effective priority is environment override > explicit session/phone turn choice > profile default. Environment overrides are process-wide, never persisted, and do not change authorization. Auxiliary/review calls still omit this attribute.

The composer displays a colored sunrise glyph only when an explicit Blue/Red selection is effective and advertised for the selected model. Its accessible label names the program; it is not a proof that an individual inference request succeeded. Environment overrides lock the Daybreak controls in that process. If the model/account no longer advertises the selection, no active glyph is shown and inference rejects the unsupported selection.

## 日本語

通常のモデルを選び、モデル選択メニューの **Daybreak** から、既定（指定なし）・オフ（標準）・オン（Blue/Red）のうち、公式のモデルカタログで許可された項目を選択してください。モデルIDは変えずにリクエスト属性を追加します。アカウント・モデルの変更後に保存済みの指定が利用できなくなった場合は、別の対応項目または「既定」を選択してください。利用権限はOpenAI側で判定されます。

Official protocol: [model access programs](https://github.com/openai/codex/blob/main/codex-rs/protocol/src/openai_models/access_programs.rs), [Responses request](https://github.com/openai/codex/blob/main/codex-rs/codex-api/src/common.rs), [app-server turn](https://github.com/openai/codex/blob/main/codex-rs/app-server-protocol/src/protocol/v2/turn.rs).
