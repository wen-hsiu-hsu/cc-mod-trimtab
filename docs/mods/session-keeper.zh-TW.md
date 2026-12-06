# session-keeper

[English](session-keeper.md) | 繁體中文 · [所有 mod](../../README.zh-TW.md#mods)

讓 prompt cache 不害你付兩次錢：在 desktop 顯示快取狀態，離開時讓 1h 快取保持溫熱，context 變貴時提議交接到新 session。

| 用模型 | CLI | Desktop | 雲端 |
| --- | --- | --- | --- |
| 保持快取與交接時 fork 主對話模型。預設關 | cache 狀態列以外都有（那行只在 desktop） | 是 | 否 |

## 指令

| 指令 | 做什麼 |
| --- | --- |
| `/session-keeper handoff [目標]` | 立刻交接到新 session |
| `/session-keeper on <功能> [時長]`、`off [功能]` | 臨時開啟用模型的功能，或在這個 session 關閉（見[設定](../settings.zh-TW.md#用模型的功能)） |
| `/session-keeper status`、`set`、`unset` | 查看與修改設定 |

## 費用

保持快取與交接預設關，cache 狀態不花 token。

| 功能 | 模型 | 何時呼叫 | 每次的量 | 送出的內容 |
| --- | --- | --- | --- | --- |
| `keep_warm` 保持快取 | 主對話模型（fork） | 1h 快取、context 超過 30k，閒置 `idle_minutes`（55）分鐘後；常開時每段閒置最多 `max_keeps`（3）次；臨時開啟（`/session-keeper on keep_warm 5h`）時持續到時段結束 | 讀一次整段快取（≈ context 大小）＋約 1 個輸出 token | 主對話上一次請求的原樣前綴（整段對話） |
| `away_handoff` 快取過期提議交接 | 主對話模型（fork） | 1h 快取時保持快取的最後一次改寫交接摘要；你選交接時若沒有預先寫好的摘要再寫一次 | 讀一次整段快取＋摘要約 1–2k 輸出 token；快取已過期時是整段重寫 | 同上 |

`/session-keeper handoff` 是你自己下的指令，不受開關限制，費用和交接摘要相同。

- **怎麼估**：fork 的費用 ≈ context token 數 × 快取讀取價（輸入價的 0.1 倍）＋輸出；快取已過期時改成 × 快取寫入價（1h 是輸入價的 2 倍）。例如 150k context 保持一次 ≈ 15k 輸入 token 的價錢。
- **送去哪**：都經由 Claude Code 的 `$.model` 送到主對話使用的同一個 API 供應商，不送到其他地方。
- **訂閱制**：Pro／Max 不依 token 計費，但會算進用量額度。上面的換算都是依 API 價格估算。
- **開啟**：`/session-keeper on <keep_warm|away_handoff> [時長]`，或用 `/config` 常開。

## cache 狀態

不用 icon，各段以版面間距隔開（desktop 是比例字型，` · ` 會擠在一起）。status line 可以讀 Claude Code 算好的 `prompt_cache`，mod 拿不到，只能從每次請求的 usage 自己算。

| 欄位 | 計算方式 |
| ---- | -------- |
| `warm 1h [16:44] 23m left` | 最後一次回應的時間 + TTL。TTL 從 transcript 最近一筆 `ephemeral_5m/1h_input_tokens` 判斷，每 10 分鐘重讀一次；判斷出來之前只顯示 `warm` |
| `cold, next +184.3k` | 已過期；下一次要重寫的量 = 上一次請求的輸入 + 輸出 |
| `hit 91%` | 主對話所有請求的 cache 讀取量 ÷ 全部輸入（不含 subagent） |
| `miss 2 +150.2k (ttl? +1)` | 這次讀到的 cache 比上一次送出的少了 20% 以上（且超過 2048 token）就算一次失效；`/compact` 之後的重建不算 |

失效原因都是推測，所以帶 `?`：`model?`（model 換了）、`tools?`（工具清單變了，例如 MCP 連上或斷開）、`ttl?`（閒置超過 TTL），都不符合時顯示 `unknown`。改 CLAUDE.md 等 system prompt 造成的失效會落在 `unknown`。

顏色：warm 為灰色，剩不到 5 分鐘（5m TTL 為剩不到 1 分鐘）變黃，cold 為紅色，有失效時 `miss` 為黃色。

只在 `desktop` 畫，CLI 不顯示（終端機已有 status line），但 usage 仍會照常記錄。

## 保持快取

1h 快取在最後一次被讀寫後 1 小時過期，過期後下一則 prompt 要把整個 context 重寫一次（1h 快取的寫入價是輸入價的 2 倍）；讀一次快取只要 0.1 倍，並讓到期時間重新起算。所以閒置時用 `$.model.fork({ prompt: 'Reply with OK only' })` 對主對話送一個不帶工具的請求，讀一次快取。

- **何時送**：主對話最後一次請求（或上一次保持）之後經過 `idle_minutes`（預設 55）分鐘。常開（設定檔）時每段閒置最多 `max_keeps`（預設 3）次，用完後照常過期。臨時開啟（`/session-keeper on keep_warm 5h`）時 `max_keeps` 不適用：每隔 `idle_minutes` 保持一次，直到時段結束，到結束時間或之後不再送；時段裡的最後一次是「再下一次會落在結束時間或之後」的那一次。主對話有新的請求就重新計算。
- **不送的情況**：TTL 不是 1h（5m 快取在 55 分鐘時早已過期；TTL 還沒從 transcript 判斷出來也不送）、上一次請求的輸入少於 30k、已經過期、`/clear` 後換了對話。
- **結果**：成功後把快取到期時間改成送出的時間，desktop 的 cache 行顯示 `kept 1/3`（臨時開啟時沒有上限，顯示 `kept 1`）；成功、失敗與不送的原因都只寫進 debug log（`keep warm …`），不打擾畫面。fork 的 usage 不計入 `hit`。
- **熱重載**：計時器會被清掉，`session.start` 依 `$.state` 裡的最後請求時間重新排程；已經過了預定時間但還沒過期的，立刻送。
- **設定**：`keep_warm` 開關、`idle_minutes`（5–59）、`max_keeps`（1–10，只在常開時適用）。最後一次保持在 context 超過交接門檻時改成產生交接摘要，見下方「交接」。

fork 是主對話最後一次請求加上一則訊息，所以 model、system prompt、工具都相同，讀的就是主對話的快取（型別檔：「the API serves that prefix from its cache」）；換了 model（`/model`）之後的 fork 會整段重寫。fork 讀快取是否也把 1h 的到期時間重新起算，型別檔沒有寫明，這裡依快取的一般行為（每次命中都重新計時）推定；debug log 的 `read` 量若在下一次保持時接近 0，代表沒有續上。

## 交接

context 大的時候，快取過期後繼續，成本是開新 session 的數倍。交接只建議、不自動清空：在輸入框上方提議，由你選。

- **何時提議**：門檻是 `CLAUDE_CTX_GUARD_TOKENS`（預設 150000，和 status line 的 ctx 變黃相同），context 用主對話最後一次請求的輸入量。
  - `away_handoff`：快取 TTL 已過、context 超過門檻時，攔下 prompt，提議交接或「仍在這裡做」（照原樣送出）；直接再打一則也算留下，兩則一起送出。附件帶不過去，有附件的 prompt 不攔。
- **交接做什麼**：fork 主對話寫交接摘要（目標、已驗證、未驗證、失敗過的做法、沒收尾的東西、決定與限制、相關檔案與確認指令、一個下一步、待回答的問題，以及不拘格式的「其他」；已在 spec、commit 等處的內容只寫路徑，不寫密鑰）→ 寫進 `.claude/progress.md`（加進 `.git/info/exclude`）→ `/clear` → 放進新 session 的輸入框當草稿，你看過、可修改後才送出。
  - 快取過期、`/session-keeper handoff [目標]`：草稿是摘要加上你的 prompt。
  - 交接期間打的訊息先攔下（同樣內容只記一次），一起放進草稿。摘要沒產生（3 分鐘逾時或失敗）就留在原 session，被攔下的 prompt 放回輸入框。
- **預先產生摘要**：快取過期後才 fork，等於先付一次整份重寫。所以 1h TTL 時，保持快取的最後一次改成產生交接摘要（同樣讀熱快取，只多了輸出）；回來時快取已過期、主對話這段期間沒有新請求，就直接用它，不再 fork。

## 設定

| key | 預設 | 範圍 | repo 檔案 | 意思 |
| --- | --- | --- | --- | --- |
| `keep_warm` | 關 | | 只能關閉 | 閒置時讓 1h 快取保持溫熱 |
| `idle_minutes` | 55 | 5–59 | 只能調高 | 閒置幾分鐘後送出保持快取 |
| `max_keeps` | 3 | 1–10 | 只能調低 | 同一段閒置最多保持幾次；臨時開啟 keep_warm 時不適用 |
| `away_handoff` | 關 | | 只能關閉 | 快取過期時提議交接 |

交接門檻由環境變數 `CLAUDE_CTX_GUARD_TOKENS`（預設 150000）設定。分層與 `/session-keeper on`／`off` 見[設定](../settings.zh-TW.md)。

## 已知限制

- 交接靠 `/clear` 後把草稿放進輸入框；放不進去（例如有對話框擋著）時 toast 提示，摘要仍在 `.claude/progress.md`。
