# KAGEN — browser fighting game core

キャラクターとステージを追加できる、オリジナルのブラウザ格闘ゲーム本体です。軽量なCanvas 2Dの本体に、GLB用の3D描画モジュールを組み合わせます。必要なランタイムは同梱し、遊ぶためのインストールやビルド処理は不要です。

## 起動

配布ファイルを展開し、ゲームの `index.html` をブラウザで開いてください。ソース一式の構成では `dist/index.html` がゲーム本体です。公開版も同じ静的ファイルを使用します。

ローカルファイルでもゲームは動作します。追加データを保存できるかはブラウザ設定や開いた場所に依存します。制作したデータはJSONのバックアップとして手元にも残してください。開き直した際に保存場所が変わる場合は、同じURLで利用する公開版またはローカルWebサーバーを使用してください。

## 基本機能

- 初期オリジナルファイター：REN（レン）、SHION（シオン）
- 初期ステージ：GRID ZERO（トレーニングステージ）
- CPU対戦、トレーニング、同じ端末のローカル2人対戦
- 移動、ジャンプ、しゃがみ、ガード、弱攻撃、強攻撃、必殺技、超必殺技
- キャラクター・ステージの専用JSONパッケージ読み込み
- キャラクターはGLBモデル、ステージはPNG画像から簡単に追加
- 名前と数値を書く「超簡単プログラミング」で能力や技を設定
- GLBの高さ・向きの調整、埋め込みモーションの割り当て、簡易人型の自動骨格・動作補助
- エネルギー・炎・雷・斬撃のエフェクト、透明PNG・WebP・スプライトシートの導入
- 詳細なJSON編集による1枚画像・スプライトシートの2Dファイター
- 追加データのブラウザ保存、バックアップ、削除

詳しい操作・制作ガイドは `dist/guide.html`（配布版では `guide.html`）を開いてください。

## いちばん簡単な追加方法

キャラクター追加画面でGLBを選び、名前と能力値を設定します。プレビューでサイズ・向き・動きを確認して保存すると、そのキャラクターを選べます。ステージはPNG画像を1枚選び、名前を付けて保存します。

超簡単プログラミングの例：

```json
{
  "name": "MY FIGHTER",
  "health": 1000,
  "speed": 310,
  "jump": 850,
  "power": 1,
  "specialName": "波動撃",
  "specialDamage": 76,
  "effect": "flame",
  "effectColor": "#ff8844",
  "rotation": 0
}
```

これは設定用JSONです。JavaScriptを実行する機能ではありません。

## キー操作

| 操作 | 1P | 2P・ローカル対戦 |
| --- | --- | --- |
| 移動 | A / D | 左右カーソル |
| ジャンプ | W | 上カーソル |
| しゃがむ | S | 下カーソル |
| 弱攻撃 | J | テンキー1 |
| 強攻撃 | K | テンキー2 |
| 必殺技 | L | テンキー3 |
| 超必殺技 | I | テンキー5 |
| ガード | H | テンキー0 |

超必殺技はパワーゲージが満タンのときに発動します。攻撃ボタンは一度離してから押すと次の技が出ます。スマートフォン・タブレットは画面上の操作ボタンを使用します。2人対戦ではテンキー付きキーボードを推奨します。

## 追加パッケージ

拡張子は `.kagen.json` です。UTF-8で保存します。画像を外部URLで参照せず、PNG・JPEG・WebPのbase64 data URLとして埋め込む自己完結型のデータ形式です。

最小のキャラクター例：

```json
{
  "format": "kagen",
  "version": 1,
  "type": "character",
  "character": {
    "id": "my-fighter",
    "name": "MY FIGHTER",
    "label": "マイファイター",
    "style": "striker"
  }
}
```

最小のステージ例：

```json
{
  "format": "kagen",
  "version": 1,
  "type": "stage",
  "stage": {
    "id": "my-stage",
    "name": "MY STAGE",
    "colors": {
      "background": "#131b31",
      "grid": "#414f80",
      "floor": "#1c2541",
      "accent": "#a4acff"
    }
  }
}
```

サンプルは `dist/examples/azure.kagen.json` と `dist/examples/midnight.kagen.json` にあります。同じidを読み込むと、その追加データを更新します。初期データのid `ren`、`shion`、`training-grid` は保護されています。

### キャラクターの仕様

- `colors`: `primary`、`secondary`、`accent`、`skin`。6桁の16進カラー。
- `stats`: `health`、`speed`、`jump`、`power`、`defense`。
- `moves`: `light`、`heavy`、`special`、`super`。各技は `name`、`damage`、`startup`、`active`、`recovery`、`reach`、`knockback`。時間は秒。
- `visual`: 単一画像の `image`、ゲーム内表示幅 `width`、表示高 `height`。
- `sprites`: `image`、`frameWidth`、`frameHeight`、`scale`、`animations`。
- `model`: GLBのdata URL `data`、高さ `height`（120〜360、標準220）、倍率 `scale`（0.4〜2）、回転角 `rotation`（−180〜180度）、`autoRig`・`autoMotion`（boolean、標準true）、モーション割り当て `motions`。
- `effects`: `special`、`super`、`hit`。各エフェクトに `preset`（energy/flame/electric/slash）、`color`、任意の `image`（PNG/WebP）、`columns`・`rows`（1〜16）、`fps`（1〜60）、`scale`（0.25〜3）。

スプライトのコマ番号は左上を0とした行優先です。対応アニメーションは `idle`、`walk`、`jump`、`crouch`、`light`、`heavy`、`special`、`super`、`hurt`、`guard`、`ko`。各アニメーションは `{ "frames": [0, 1], "fps": 8, "loop": true }` の形式です。`idle` は必須。右向きの姿勢で、足元を各コマの下端中央に合わせます。

数値を省略すると標準設定を使用します。1枚画像やスプライトシートを導入すると、表示と共通の戦闘ロジックを組み合わせたキャラクターになります。画像の輪郭から攻撃判定を生成する機能や任意のスクリプトを読み込む機能はありません。

### GLBモデルと自動補助

GLB v2、25MiB以下、テクスチャとバッファをすべて埋め込んだファイルに対応します。外部URI、Draco・Meshopt・KTX2圧縮は使用できません。元の形状と材質を読み込み、元のGLBデータを保持します。

`model.motions` は状態名から埋め込みクリップ名への対応です。例えば `{ "idle": "Idle", "walk": "Walk", "light": "Punch" }`。検証後の `model.clips` に実際のクリップ名一覧が入ります。未指定の動作は自動補助の設定を使用します。

自動骨格はTポーズ・Aポーズの標準的な人型向けの簡易機能です。手足が曖昧な形状、非人型、特殊なポーズや大きな装飾では正しく変形できない場合があり、全体の移動・傾きへ切り替わる場合があります。プレビューで確認し、必要に応じて自動補助を切るか、骨格・モーションを含むGLBへ差し替えてください。あらゆるモデルへ精密な骨格を自動生成する機能ではありません。

### 技エフェクト

プリセット選択と色指定だけで技の見た目を変更できます。独自の透明PNG・WebPを使用する場合は `image` にdata URLを指定します。スプライトシートは左上から行優先で再生します。画像の幅を列数、高さを行数で割り切れる必要があります。1枚画像は列数・行数を1にします。エフェクトの見た目と技のダメージ・攻撃判定は別々です。

### ステージの仕様

- `colors`: `background`、`grid`、`floor`、`accent`。
- `visual.theme`: `training` または `image`。
- `visual.image`: 背景画像のdata URL。指定すると画像ステージになります。

ゲーム座標は1280×720、床の足元座標はy=576です。追加ステージは背景と色を変更し、共通の床と境界を使います。

### 制限と互換性

通常パッケージは40MiB以下、GLB本体は25MiB以下、画像は1枚8MiB以下。画像の各辺は8192px以下、合計33554432画素以下。キャラクターとステージはそれぞれ100件まで追加でき、バックアップと追加データ全体は100MiB以内です。この合計制限により、書き出したバックアップを同じバージョンへ復元できます。

詳細な追加データにはKAGEN専用形式を使用します。MUGENの `.def` / `.sff` / `.cns` は直接読み込めません。ネットワーク対戦は実装範囲に含まれていません。

## 著作権表記

© 2026 KASAI SOLUTIONS

## 保存

追加データはIndexedDB `kagen-content-v1` の `packages` ストアに保存します。IndexedDBが使えない場合はlocalStorageの `kagen:content:v1` を使用します。保存が拒否された場合や容量不足ではエラーを返し、成功したようには扱いません。

同時の書き込みは直列化し、パッケージは全項目の検証後にまとめて保存します。書き込み失敗時は直前のデータを保持します。初期データは削除できません。追加データの名前などは表示時に `textContent` を使ってください。

バックアップは `{ "format": "kagen", "version": 1, "type": "bundle", "characters": [], "stages": [] }` 形式です。復元は既存データへ追加・同一idの更新を行います。別端末へ自動同期しません。

## ファイル構成

| ファイル | 役割 |
| --- | --- |
| `dist/index.html` | ゲーム画面 |
| `dist/js/engine.js` | 対戦シミュレーション、CPU、ラウンド管理 |
| `dist/js/content.js` | 初期データ、パッケージ検証、追加データ保存 |
| `dist/guide.html` | 操作・追加形式の日本語ガイド |
| `dist/examples/` | 導入できるサンプルパッケージ |
| `tests/` | 対戦ロジックと追加データの自動検証 |
| `scripts/package.py` | ダウンロード用のポータブルZIPを生成 |
| `.github/workflows/pages.yml` | main更新時の検証・ZIP生成・GitHub Pages公開 |

描画や画面の制御ファイルは `dist/js/` にあります。静的Webサーバーへ配置する場合は `dist/` の内容をそのまま公開します。

## 追加データAPI

ブラウザの `Kagen.Content` を使用します。

| API | 戻り値・動作 |
| --- | --- |
| `await init()` | 保存済みデータを読み込む。状態オブジェクトを返す。 |
| `getCharacters()` / `getStages()` | 初期データと追加データを含む配列。 |
| `validateCharacter(obj)` / `validateStage(obj)` | 検証済みの新しいオブジェクト。不正な値はError。 |
| `validateModel(obj)` | ヘッダー・内蔵参照・容量を検証し、GLB設定とclips一覧を返す。 |
| `await saveCharacter(obj)` / `saveStage(obj)` | 保存したオブジェクト。 |
| `await importFile(file)` | `{ type, items, characters, stages }`。itemsは追加したtype/id/name。 |
| `await importBackup(file)` | importFileと同じ。 |
| `exportBackup()` | 追加データを含むJSONオブジェクト。Blobではない。 |
| `characterTemplate()` / `stageTemplate()` | 導入可能なテンプレートJSONオブジェクト。 |
| `await remove(type, id)` | 削除の有無をbooleanで返す。typeはcharacterまたはstage。 |
| `storageStatus` | `{ kind, persistent, error, warning }`。保存状態とエラー。 |

## 検証

ソース一式でNode.js 24とPython 3を使い、以下を実行します。通常の検証とゲーム実行にnpm依存のインストールは不要です。GLB描画モジュールを変更して再生成する場合は、`npm install` の後に `npm run build:models` を実行します（Three.js 0.180.0 / esbuild 0.25.11）。

```sh
npm run check
npm test
python3 scripts/package.py
```

追加データの検証では、保存・再読み込み・バックアップ、異常値の拒否、不正画像形式の拒否、初期データ保護、同時書き込み、保存失敗時の整合性を確認します。ブラウザの描画・操作は公開前に別途確認する必要があります。

ZIPは `dist/downloads/KAGEN-v1.0.0.zip` に生成されます。`package.json` のversionを変更するとファイル名も変わります。ゲーム内のダウンロードリンクも同じ名前へ更新してください。ZIPを展開した直下に `index.html` があり、ランタイム・ガイド・サンプル・ライセンスを含みます。隠しファイル、ホスティング設定、認証情報、ZIP自身は含めません。

## GitHub Pagesへの自動公開

対象リポジトリは [uni-tadayasu/kagen](https://github.com/uni-tadayasu/kagen)、公開対象は `main` ブランチの `dist/` です。標準の公開先は [https://uni-tadayasu.github.io/kagen/](https://uni-tadayasu.github.io/kagen/) です。実際の公開完了はActionsの `Deploy to GitHub Pages` 成功後に確認してください。

`main` へpushすると、`Publish KAGEN` ワークフローが構文チェック・自動テスト・ZIP生成を行い、成果物をGitHub Pagesへ公開します。Actions画面の `Run workflow` から手動で再実行することもできます。

Pagesが有効で、リポジトリのActionsが許可され、`github-pages` 環境の保護ルールが実行を許可する必要があります。`Settings > Pages > Build and deployment > Source` は **GitHub Actions** を推奨します。既存の **main / root** からの公開が残っている場合も、以下の待ち合わせで本体の公開順を調整します。

ワークフローには `contents: read`、`actions: read`、`pages: write`、`id-token: write` を設定しています。[公式deploy-pagesの要件](https://github.com/actions/deploy-pages#security-considerations)に従い、アップロードした `dist/` の成果物を専用のデプロイジョブから公開します。

### 従来のPages公開との待ち合わせ

main / root公開が残っていると、GitHub標準の `pages build and deployment` も同じpushで起動します。こちらが後から完了すると、ゲームの公開内容がリポジトリ直下のREADME表示で上書きされるため、KAGENのデプロイ直前に同じコミットの標準Pages処理を確認します。

標準Pages処理が見つかった場合は、すべての処理が完了してから `dist/` のゲームを最後に公開します。見つからない場合は検出のため10秒以上待ち、通常のActions公開へ進みます。3秒間隔で最大6分待ち、未完了やAPI確認エラーの場合は公開を停止します。標準処理の完了後にワークフローを再実行できます。この確認に `actions: read` を使用し、追加の秘密情報や管理者トークンは使用しません。

未設定のPagesを `configure-pages` の `enablement: true` で自動的に初回有効化するには、通常の `GITHUB_TOKEN` 以外の権限付きトークンが必要です。このリポジトリのワークフローは追加の秘密情報を要求せず、Pagesが有効になっている状態で動作します。権限条件は[公式configure-pagesのaction.yml](https://github.com/actions/configure-pages/blob/main/action.yml)を参照してください。ワークフローファイルの追加だけで、まだ無効なPagesが有効になったとは判断しないでください。

ワークフローのActionsバージョンは2026年12月7日に公式リポジトリのリリースを確認し、checkout 7.0.1、setup-node 7.2.0、configure-pages 6.0.0、upload-pages-artifact 5.0.0、deploy-pages 5.0.1を指定しています。
