# Daybreak access program (attribute selection)

Daybreak is an optional per-conversation attribute, not a separate model alias. Use the normal Codex model picker, then open **Daybreak** next to speed and verbosity. The menu appears when the signed-in account's model catalog advertises a Daybreak program, or when an existing explicit setting needs to be cleared.

- **Default (no override):** do not add a Cyber program; keep the server's automatic selection. Existing conversations retain this behavior.
- **Off (standard):** send `access_programs.cyber = "standard"` if advertised.
- **On (Blue/Red):** send the corresponding advertised `daybreak_blue` or `daybreak_red` program. The selected model ID is unchanged.
- A saved explicit program that is no longer available for the chosen model or OAuth account fails before inference. Choose an available option or Default to clear it; refresh models after changing accounts.

This does not confer access to any program. OpenAI's account/model authorization remains authoritative. The plugin does not synthesize a grant, an unavailable program or a replacement model ID. Explicit selections use SSE rather than WebSocket continuation. Compaction checkpoints are scoped to the explicit program, and approval review/auxiliary requests do not inherit the foreground request attribute.

Remote Control exposes advertised programs in `model/list.availableAccessPrograms` using the app-server enum and accepts an authorized `turn/start.cyberAccessProgram` as a temporary override for that turn. It is not persisted as a new session preference.

## 日本語

通常のモデルを選び、モデル選択メニューの **Daybreak** から、既定（指定なし）・オフ（標準）・オン（Blue/Red）のうち、公式のモデルカタログで許可された項目を選択してください。モデルIDは変えずにリクエスト属性を追加します。アカウント・モデルの変更後に保存済みの指定が利用できなくなった場合は、別の対応項目または「既定」を選択してください。利用権限はOpenAI側で判定されます。

Official protocol: [model access programs](https://github.com/openai/codex/blob/main/codex-rs/protocol/src/openai_models/access_programs.rs), [Responses request](https://github.com/openai/codex/blob/main/codex-rs/codex-api/src/common.rs), [app-server turn](https://github.com/openai/codex/blob/main/codex-rs/app-server-protocol/src/protocol/v2/turn.rs).
