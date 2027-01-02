---
title: '製品プロファイル'
---

# 製品プロファイル

**プロファイル**は、ビューア設定を名前付きでまとめたものです。ホストは `viewer`、`gis`、`editor` のいずれかを選び、気に入らない項目だけ上書きします。`profile` を省略すると、今日のパッケージ既定値が維持され、既存の組み込みはそのまま動きます。

これは製品レベルのプリセットで、構築オプション、オープン既定、設定既定、simple UI シェル、コマンドセット、キャンバス背景を含みます。CLI の `--open-profile export|viewer` とは**別物**です。後者はオープン時の性能とエクスポート切り替えだけをまとめます。

## 組み込みプロファイル

| | `viewer` | `gis` | `editor` |
| --- | --- | --- | --- |
| オープン モード | `Read` | `Read` | `Write` |
| 文字 / プログレッシブ | バックグラウンド文字、プログレッシブ有効 | viewer と同じ | バックグラウンド文字 |
| コマンド | 閲覧 / 計測 / 画層 / 検索 / 書き出し | viewer と同じ | 全コマンド |
| コマンド ライン / リボン既定 | 非表示 | 非表示 | 表示 |
| モデル / ペーパー背景 | 両方とも黒（`0x000000`） | 明るい参照色（`0xffffff`） | AutoCAD：モデル黒、ペーパー白 |
| クリア alpha | `1`（不透明） | `0`（透明オーバーレイ） | `1` |
| 用紙 | 非表示（`displayPaperBackground: false`） | 非表示（`displayPaperBackground: false`） | 表示 |
| simple-viewer シェル | 縮小ツールバー | ドックを開き、画層中心のツールバー | 今日の simple UI |

`viewer` と `gis` は作図 / 修正 / `QNEW` コマンドを登録しません。`OPEN`、`ZOOM`、計測、画層コマンドは残ります。

どちらも `displayPaperBackground: false` を設定するため、ペーパー空間はモデル空間と同じ全面キャンバス背景になり、灰色の外側と用紙は描きません。ホストは `settings: { displayPaperBackground: true }` で AutoCAD の用紙を再び表示できます。

`gis` は CAD 線画を地図の上に重ねる用途です。RGB は ACI 7 の参照色です（明るい参照では白い図形が黒く描かれます）。クリア alpha が `0` のとき、オープンやレイアウト切り替えの後も WebGL キャンバスは透明のままです。このプロファイルは投影やジオリファレンスを追加しません。

`cad-editor` は常に Vue シェルを維持します（`simpleUi: false`）。`profile="viewer"` または `profile="gis"` を選んでも、オープン モード、設定、コマンド、背景は変わります。

`cad-editor-demo` は `editor` プロファイルから起動し、`MlCadViewer` に `profile="editor"` を渡します。`cad-simple-viewer-demo` は `viewer` プロファイルから起動し、`AcApDocManager.createInstance` に `profile: 'viewer'` を渡します。どちらもホスト固有のシェル、ワーカー、ランディングのオープンオプションは上書きします。

## cad-simple-viewer

```typescript
import {
  AcApDocManager,
  acapGetProfile,
  acapMergeProfile
} from '@mlightcad/cad-simple-viewer'

AcApDocManager.createInstance({
  profile: 'viewer',
  container,
  autoResize: true,
  disableExport: true,
  simpleUi: { toolbar: { placement: 'left' } },
  settings: { isShowCommandLine: true }
})
```

ホストの項目がプロファイルより優先されます。`simpleUi` などの入れ子オブジェクトはマージされ、`simpleUi: false` はプロファイルのシェル全体を置き換えます。`toolbar.items` 配列は連結せず置き換えます。

組み込みプロファイルから独自設定を派生できます。

```typescript
profile: acapMergeProfile(acapGetProfile('gis'), {
  background: { alpha: 1 },
  settings: { isShowEntityInfo: true }
})
```

`AcApDocManager.instance.profile` は解決済みのバンドルです。プロファイル未指定のとき `profileCommandSet` は `'all'` です。

配置用の項目（`container`、サイズ、Worker、`baseUrl`、プラグイン）はホスト呼び出しに残し、組み込みプロファイルには含めません。

## cad-editor

```vue
<MlCadViewer profile="viewer" :url="drawingUrl" />
```

明示した props が優先されます。`<MlCadViewer profile="viewer" :mode="AcEdOpenMode.Write" />` は書き込み可能な状態で開きますが、ホストが `commands` を上書きしない限りコマンドセットはプロファイルに従います。`profile` を省略すると、今日のエディタ既定（`Write`、メインスレッド描画、バックグラウンド文字、白いペーパー）を維持します。

## 設定の層

後の層が勝ちます。

1. 組み込み既定
2. プロファイルの `settings`
3. ホストの `AcApSettingManager.configure({ defaults })`
4. ホストの `createInstance({ settings })`
5. ユーザーの `localStorage`
6. セッション上書き（`persist: false`）

プロファイル適用後も、保存済みのユーザー設定でコマンド ラインの表示を切り替えられます。デモは独自の `storageKey` を使い続けてください。

## ヘッドレスと CLI

CLI、MCP、ヘッドレス書き出しを **`viewer` プロファイル既定にしてはいけません**。ホストが明示しない限り、これらの経路は今日のオープンと書き出し既定を維持します。
