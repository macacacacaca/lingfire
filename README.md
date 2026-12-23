# 靈火錄 Lingfire

在 Mac 選單列或 Windows 系統匣，隨時看到 Claude Code 用了多少 token、還剩多少額度、等於多少美元。等它工作的時候，還能用這些 token 修仙。

[下載](../../releases/latest) · [安裝](#安裝) · [宣傳片](#宣傳片) · [修仙小遊戲](#修仙小遊戲) · [English](#english)

![左邊是用量面板，中間是修仙畫面，右邊是打 boss 的畫面。](docs/panels.webp)

<sub>圖裡的數字都是示意。</sub>

- **剩多少**：5 小時額度和每週額度各用了多少、剩多少、什麼時候重置。
- **用了多少**：今日、本週、本月、累計。點一下可以看輸入、輸出、快取和各模型的明細。
- **等於多少美元**：照 Claude API 的官方定價換算。這不是你的帳單。
- **修仙小遊戲**：看著 token 變成靈石，斬妖、渡劫、晉升。不會多用 token。
- **雲端同步**：把好幾台電腦的用量加在一起。

這不是 Anthropic 的官方產品，也和 Anthropic 沒有關係。

## 宣傳片

https://github.com/user-attachments/assets/09066020-0652-4451-8dc4-f730e77bf4a3

40 秒，按播放就能看。一開始是靜音，按喇叭圖示就有聲音。畫面裡的數字都是示意，用到的 3D 模型作者列在 [CREDITS.md](CREDITS.md#宣傳片)。

## 安裝

需要先裝好 Claude Code 並登入。看方案用量需要 2.1.273 以上的版本。

到 [Releases](../../releases/latest) 下載適合你電腦的檔案。請只從這裡下載，別的網站上的可能被改過。

| 電腦 | 檔名結尾 |
| --- | --- |
| Mac，Apple 晶片（M1 以後） | `mac-arm64.dmg` |
| Mac，Intel | `mac-x64.dmg` |
| Windows，一般電腦 | `win-x64.exe` |
| Windows，ARM 電腦 | `win-arm64.exe` |

Mac 需要 macOS 14 以上，Windows 需要 Windows 10 以上。

**Mac**：打開 `.dmg`，把 Lingfire 拖進「應用程式」，再從「應用程式」打開它。這個 App 沒有 Apple 的付費簽章，第一次會被擋下來：

1. 畫面說 Apple 無法驗證它時，按「完成」，不要按「丟到垃圾桶」。
2. 到「系統設定 → 隱私權與安全性」，往下捲到「安全性」，按「強制打開」。這個按鈕大約只出現一小時，不見了就再打開一次 App。
3. 照畫面確認，輸入這台 Mac 的登入密碼。

之後就能直接打開。Apple 的說明在[這裡](https://support.apple.com/zh-tw/102445)。

**Windows**：執行 `.exe` 安裝檔。如果出現藍色的 SmartScreen 畫面，按「其他資訊 → 仍要執行」。每次更新版本都可能再出現一次。圖示可能收在工作列右下角的 `^` 裡，可以把它拖出來。如果 Windows 說它被「智慧型應用程式控制」封鎖，而且沒有「仍要執行」可以按，這台電腦就裝不了這個沒有簽章的版本。

Windows 版實際用過的人還不多。遇到問題，請到 [Issues](../../issues) 告訴我。

打開後，面板會出現在選單列或系統匣的圖示旁邊，點別的地方就會收起來。之後左鍵點圖示打開面板，右鍵有選單。如果圖示被瀏海或其他圖示擠掉，再打開一次 App 就會出現面板。

## 隱私

- 靈火錄不使用、也不儲存你的 Claude 密碼和登入憑證。
- 方案名稱和新模型的價格，取自 Claude Code 的設定檔 `~/.claude.json`。這個檔案裡也有帳號資料，靈火錄不使用，也不儲存。
- 它自己不連網。方案用量由 Claude Code 查詢，同步由你的雲端硬碟負責。
- 資料存在 Mac 的 `~/Library/Application Support/Lingfire/data`，或 Windows 的 `%APPDATA%\Lingfire\data`。

## 火焰的顏色、造型和特效

顏色看方案額度還剩多少。有好幾個額度時，看已用比例最高的那一個，只限單一模型的額度不算。

| 已用 | 狀態 | 顏色 |
| --- | --- | --- |
| 不到 25% | 充足 | 藍 |
| 25% | 順手 | 綠 |
| 50% | 過半 | 黃 |
| 75% | 偏低 | 橘 |
| 90% | 快用完 | 紅 |
| 100% | 用完了 | 灰 |

面板裡火盆的造型看今天用了多少 token：一開始用就是銅，1,000 萬升銀，5,000 萬升金，2 億升白金，5 億升鑽石，10 億升大師，30 億升傳說。每天半夜重新開始。

選單列或系統匣的圖示只看額度，剩越少，火焰越矮。今天升到鑽石以上時，旁邊會多出小星星。

每跨過一級會播一次特效，額度用完和重置時也會，首頁還會配上音效。不想要動畫，可以在「設定」關掉「動畫特效」；電腦如果開了「減少動態效果」，也不會播。

## 修仙小遊戲

![九隻守關的 boss，還有真仙境界的心魔。](docs/bosses.webp)

按「今日」旁邊的「修仙」，面板會換成遊戲。Claude Code 每送出一次請求，就有一顆靈石飛進來，化成靈力，再變成一把飛劍斬妖。

模型越高級、effort 越高，靈石越值錢：

| 靈石 | 主要來自 | 倍數 |
| --- | --- | --- |
| 下品 | Haiku | 1–2.5 |
| 中品 | Sonnet | 3–5 |
| 上品 | Opus | 6–10 |
| 極品 | Fable | 12–16 |

靈力就是 token 數乘上倍數。Haiku 算 1、Sonnet 2、Opus 4、Fable 8，再依 effort 從 low 到 max 乘 1 到 2 倍。low 和 medium 的靈石會降一品，最低是下品，所以 Opus 用 low 是中品、4 倍。紀錄裡沒寫 effort 的算 high。按遊戲右上角的靈石，可以看每一品各收了幾顆。

- **修為**：累計的靈力。面板關著的時候也照算，回來會一次補上。
- **攻擊**：每滿 500 萬靈力斬一隻妖，攻擊加 1。點妖獸可以自己出手，一下算 12.5 萬。
- **境界**：背上的光點會隨初期、中期、後期往上點亮。修為圓滿後，打贏守關的 boss 就能築基、結丹、結嬰，一路到渡劫、飛升，每次都換新的地方、衣服和更大的劍陣。
- **boss**：點發光的弱點攻擊。出現「！」時點它，可以擋下並反擊。集滿氣就能放「萬劍齊發」，這時飛進來的靈石會幫忙集氣，越高級越快。也可以只按空白鍵。打輸不會少任何修為，下一次出手還會更重。

<details>
<summary>十個境界各需要多少修為</summary>

| 境界 | 需要的修為 | 境界 | 需要的修為 |
| --- | --- | --- | --- |
| 練氣 | 0 | 煉虛 | 300 億 |
| 築基 | 5,000 萬 | 合體 | 1,000 億 |
| 金丹 | 5 億 | 大乘 | 2,500 億 |
| 元嬰 | 25 億 | 渡劫 | 6,000 億 |
| 化神 | 100 億 | 真仙 | 2 兆 |

</details>

面板平常點到別的視窗就會關。想一邊工作一邊看，按遊戲右上角的圖釘，或按住最上面那一排，把面板拖到想放的地方。拖開的面板會留在那裡，下次也在那裡打開。要放回圖示旁邊，拖回去就好，或按「設定」裡的「移回圖示旁」。

遊戲有音效：下品靈石像木魚，中品像古箏，上品像磬，極品全部一起響，連續飛來就沿著宮商角徵羽往上爬。按右上角的喇叭可以關掉，大小聲在「設定」的「音效」調。面板關著就不會出聲。

**遊戲不會多用 token。** 它只讀已經寫好的用量紀錄，不呼叫 AI，不連網，也不會多查方案額度。面板一關就完全停下來。

境界和 boss 的進度存在這台電腦，不會同步。修為是從用量算出來的，所以開了雲端同步，其他電腦的用量也會算進來，停止同步就會扣掉。

## 數字怎麼來的

| 內容 | 來源 |
| --- | --- |
| 方案用量 | 由你電腦上的 Claude Code 執行 `/usage` 查詢。這不會送出對話，也不消耗額度（實測 0 token、US$0）。 |
| Token 消耗 | 讀 Claude Code 和 Cowork 存在電腦上的對話紀錄，只取時間、模型、effort、token 數、計價需要的標記和避免重複計算的代碼，不取對話內容。 |
| 等值 API 價 | token 數乘上 [Claude API 官方定價](https://platform.claude.com/docs/en/about-claude/pricing)，再加上網頁搜尋的費用。這是換算，不是你的帳單。 |

- 方案用量查太多次會被暫時擋下，所以查得很省：用 Claude Code 時每 15 分鐘一次，沒在用時 30 分鐘一次。打開面板或按重新整理時也會查，但和上一次至少隔 10 分鐘。額度重置後會再查一次。被擋下就等 15 分鐘再試，再被擋就等更久，最久 4 小時，這段期間顯示上次查到的數字。
- 同一則回應如果存了好幾份，只算一次。
- 「今日」「本週」「本月」照這台電腦的時區計算，每週從星期一開始，可以改成星期日。
- Claude Code 預設會刪掉 30 天前的對話紀錄。靈火錄讀過的用量會自己存一份，所以累計不會變少，但安裝前就刪掉的紀錄補不回來。

算不到的部分：

- claude.ai 網頁、手機 App 和電腦版 Claude App 裡的一般對話，還有在雲端執行的 Claude Code。
- Windows 上在 WSL 裡執行的 Claude Code。
- 用 `CLAUDE_CONFIG_DIR` 改過資料夾的 Claude Code，除非這個變數是設在整個系統，而不只是終端機。
- Claude Code 自動壓縮長對話時用掉的 token，因為對話紀錄裡沒有留下這筆用量。

這些仍然會用掉方案額度，所以「方案用量」和「Token 消耗」不會完全對得上。

## 雲端同步

到「設定 → 雲端同步」選一個放在 iCloud、Google Drive、OneDrive 或 Dropbox 裡的資料夾，每台電腦都選同一個。請用你自己的資料夾，不要用很多人都能改的共用資料夾。

- 每台電腦大約每 10 分鐘寫入一次，再讀其他電腦的資料。實際多快看到，要看雲端硬碟的同步速度。
- 同步的內容只有兩種。用量紀錄：每次請求的時間、模型名稱、effort、token 數、計價需要的標記（快速模式、美國區域、網頁搜尋次數）和避免重複計算的代碼。電腦資料：名稱、作業系統、隨機的電腦代號和更新時間。沒有對話內容、檔名或專案名稱。
- 停止同步後只計算這台電腦，雲端資料夾裡的檔案會保留。

## 開發

需要 Node.js 24。

```bash
npm install
npm start        # 執行
npm test         # 測試計算、同步等邏輯
npm run test:app # 實際打開 App 測一輪
npm run dist     # 打包到 dist/
```

`src/core` 負責計算和同步，`src/main` 是選單列和視窗，`src/ui` 是畫面，`src/ui/game` 是遊戲。

火盆、場景、人物、妖獸、boss 和靈石，是用公開素材庫的 3D 模型在 Blender 裡算成圖片的。作者、來源和授權都列在 [CREDITS.md](CREDITS.md)，App 的設定頁也看得到。音效在 `src/ui/sounds`，是用公開的樂器錄音和程式合成做的。

## 授權

- **程式碼**：[MIT](LICENSE)。可以自由使用、修改和散布，只要保留授權聲明。
- **圖片和音效**（`src/ui/fire`、`src/ui/game/art`、`src/ui/game/stones`、`src/ui/sounds`、`assets`、`build` 和 `docs` 裡的檔案）：[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/deed.zh-hant)。圖裡用到的 3D 模型和材質屬於原作者，再使用這些圖片時，請連同 [CREDITS.md](CREDITS.md) 裡的作者一起標示，那裡有現成的寫法。

## English

Lingfire (靈火錄, "record of the spirit fire") sits in the Mac menu bar or the Windows system tray and shows how much Claude Code you have used. The app itself is in Traditional Chinese.

- **What is left:** how much of the 5-hour and weekly limits is used, what is left and when they reset.
- **What you used:** tokens today, this week, this month and in total.
- **What it is worth:** the same tokens at Claude API prices. This is a conversion, not your bill.
- **A small xiuxian (cultivation) game:** your tokens become spirit stones, you slay demons and rise through ten realms while Claude Code works. It uses no extra tokens.
- **Sync:** adds up several computers through a cloud folder you choose.

There is also a [40-second film](#宣傳片). It starts muted, so click the speaker to hear it.

Lingfire makes no network connections itself, and it never uses or stores your Claude sign-in details. The plan name and the prices of newer models come from Claude Code's settings file (`~/.claude.json`); the account details in that file are neither used nor stored. Claude Code looks up the plan limits.

**You need** Claude Code, installed and signed in (2.1.273 or later for the plan limits), and macOS 14 or Windows 10 or later. [Download the latest version](../../releases/latest).

**Mac:** open the `.dmg`, drag Lingfire to Applications and open it from there. The app has no paid Apple signature, so the first launch is blocked. Click **Done** (not **Move to Trash**), go to System Settings > Privacy & Security, scroll down, click **Open Anyway** and confirm with your Mac password. The button is there for only about an hour; if it is gone, open the app again.

**Windows:** run the `.exe`. If SmartScreen appears, choose **More info > Run anyway**. If Smart App Control blocks it, this unsigned version cannot be installed on that computer. The Windows version has been used less than the Mac version so far, so please report problems in [Issues](../../issues).

The panel opens next to the icon in the menu bar or system tray and closes when you click elsewhere. Left-click the icon to open it again, right-click for a menu. Drag its top row to put it anywhere on the screen; there it stays open and opens again the next time.

The game has sounds. The speaker at its top right turns them off, and the settings have three levels of loudness. A closed panel is always silent.

**License:** the code is [MIT](LICENSE). The pictures and sounds are [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/); the pictures were made with models and materials by the authors in [CREDITS.md](CREDITS.md), so please credit them too.

This is not an official Anthropic product and has no connection with Anthropic.
