# Model Sync

自動把 OpenAI 相容 endpoint 的 `/v1/models` 模型清單，同步到 VS Code Chat 的 `chatLanguageModels.json`。endpoint 上新增或下架模型時，不用再手動改 JSON。

- 新增遠端有、本機沒有的模型；移除遠端已經沒有的模型
- 遠端有提供 metadata 時（`context_length`、`max_completion_tokens`、`capabilities.vision`／`tools`），用它更新 `contextWindow`、`maxOutputTokens`、`vision` 和 `toolCalling`
- 沿用每一組 provider 原本的 `url` 和 `requestHeaders`（API key），extension 不會另外保存金鑰
- 寫入前會先把原檔備份成 `chatLanguageModels.json.model-sync.bak`；某一組連不上時，那一組保持原樣

## 安裝

1. 到 [Releases](../../releases) 下載最新的 `model-sync-x.y.z.vsix`
2. 安裝：
   ```bash
   code --install-extension model-sync-0.1.0.vsix
   ```
   或在 VS Code 的 Extensions 面板，點右上角 `⋯` → **Install from VSIX…**
3. 執行 `Cmd+Shift+P` → `Developer: Reload Window`

## 準備 chatLanguageModels.json

extension 只會同步**已經存在**的 provider 組，並從該組的第一個模型讀取 `url` 和 `requestHeaders`。所以每組至少要先手動建立一個模型（在 VS Code Chat 的模型選單 → **Manage Models** 裡新增 OpenAI Compatible／Custom Endpoint 也可以）。

macOS 上的檔案位置：`~/Library/Application Support/Code/User/chatLanguageModels.json`

```json
[
  {
    "name": "my-router",
    "vendor": "customendpoint",
    "apiType": "chat-completions",
    "models": [
      {
        "id": "any-model-id",
        "name": "any-model-id",
        "url": "https://your-router.example.com/v1/chat/completions",
        "toolCalling": true,
        "vision": false,
        "contextWindow": 128000,
        "maxOutputTokens": 16384,
        "requestHeaders": { "Authorization": "Bearer <your-api-key>" }
      }
    ]
  }
]
```

接著把這組的 `name` 加進設定 `modelSync.providers`（例如 `["my-router"]`）。

## 使用

- **自動**：VS Code 啟動時同步一次，之後每 `modelSync.intervalMinutes` 分鐘同步一次（預設 60）
- **手動**：`Cmd+Shift+P` → `Model Sync: Sync Models Now`
- 有變更時會跳通知，點 **Reload Window** 讓 Chat 的模型選單更新；點 **Details** 看新增和移除了哪些模型（Output 面板的 `Model Sync` 頻道）
- `Model Sync: Open chatLanguageModels.json` 可以直接打開設定檔

## 設定

| 設定 | 預設 | 說明 |
|---|---|---|
| `modelSync.providers` | `["9router", "magpie"]` | 要同步的 provider 組（`chatLanguageModels.json` 裡的 `name`） |
| `modelSync.intervalMinutes` | `60` | 自動同步間隔（分鐘）；`0` 表示只在啟動時和手動執行時同步 |
| `modelSync.filePath` | `""` | `chatLanguageModels.json` 路徑；空白表示用目前 VS Code 的 User 資料夾 |
| `modelSync.exclude` | `[]` | regex 清單，id 符合的模型不會加入，例如 `["-free$"]` |
| `modelSync.defaults` | `{ "toolCalling": true, "vision": false, "contextWindow": 128000, "maxOutputTokens": 16384 }` | endpoint 沒給 metadata 時新模型用的預設值 |

## 還原

```bash
cd ~/Library/Application\ Support/Code/User
cp chatLanguageModels.json.model-sync.bak chatLanguageModels.json
```

## 終端機用法

不開 VS Code 也能同步（需要 Node 18 以上）：

```bash
node sync.js --dry-run            # 只顯示會改什麼，不寫入
node sync.js                      # 同步所有 provider 組
node sync.js my-router            # 只同步指定的組
node sync.js --file <path>        # 指定 chatLanguageModels.json 路徑
```

## 自己打包

```bash
npx @vscode/vsce package --allow-missing-repository --skip-license
```
