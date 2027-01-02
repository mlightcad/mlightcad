---
title: '产品 Profile'
---

# 产品 Profile

**Profile** 是一组预命名的查看器配置。宿主选择 `viewer`、`gis` 或 `editor`，再覆盖不满意的字段。省略 `profile` 时保持今天的包默认值，现有集成无需改动。

这是产品级预设，覆盖构造选项、开图默认、设置默认、simple UI 壳、命令集和画布背景。它**不是** CLI 的 `--open-profile export|viewer`：后者只打包开图性能和导出开关。

## 内置 Profile

| | `viewer` | `gis` | `editor` |
| --- | --- | --- | --- |
| 打开模式 | `Read` | `Read` | `Write` |
| 文字 / 渐进 | 后台加载文字，开启渐进渲染 | 与 viewer 相同 | 后台加载文字 |
| 命令 | 看图 / 测量 / 图层 / 查找 / 导出 | 与 viewer 相同 | 全部命令 |
| 命令行 / Ribbon 默认 | 隐藏 | 隐藏 | 显示 |
| 模型 / 图纸背景 | 均为黑色（`0x000000`） | 浅色参考（`0xffffff`） | AutoCAD：模型黑、图纸白 |
| Clear alpha | `1`（不透明） | `0`（透明叠加） | `1` |
| 图纸页 | 隐藏（`displayPaperBackground: false`） | 隐藏（`displayPaperBackground: false`） | 显示 |
| simple-viewer 壳 | 精简工具栏 | 默认打开停靠面板，侧重图层 | 今天的 simple UI |

`viewer` 与 `gis` 不注册绘图 / 修改 / `QNEW`。`OPEN`、`ZOOM`、测量和图层命令仍可用。

两者还会设置 `displayPaperBackground: false`，因此图纸空间与模型空间使用同一整幅画布背景，不再绘制灰色外围和图纸页。宿主可用 `settings: { displayPaperBackground: true }` 重新打开 AutoCAD 图纸页。

`gis` 用于把 CAD 线划叠在地图上。RGB 是 ACI 7 的参考色（浅色参考会把白色实体画成黑色）。Clear alpha 为 `0` 时，开图和切换布局后 WebGL 画布仍保持透明。该 profile 不提供投影或地理配准。

`cad-editor` 始终保留 Vue 壳（`simpleUi: false`）。选择 `profile="viewer"` 或 `profile="gis"` 仍会改变打开模式、设置、命令和背景。

`cad-editor-demo` 从 `editor` profile 启动，向 `MlCadViewer` 传入 `profile="editor"`。`cad-simple-viewer-demo` 从 `viewer` profile 启动，向 `AcApDocManager.createInstance` 传入 `profile: 'viewer'`。两者仍会覆盖宿主专用的壳、worker 和落地页开图选项。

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

宿主字段优先于 profile。`simpleUi` 等嵌套对象会合并；`simpleUi: false` 会整值替换 profile 壳。`toolbar.items` 数组整表替换，不做拼接。

从内置 profile 派生自定义配置：

```typescript
profile: acapMergeProfile(acapGetProfile('gis'), {
  background: { alpha: 1 },
  settings: { isShowEntityInfo: true }
})
```

`AcApDocManager.instance.profile` 是解析后的配置包。未选择 profile 时 `profileCommandSet` 为 `'all'`。

部署相关字段（`container`、尺寸、worker、`baseUrl`、插件）留在宿主调用上，不进入内置 profile。

## cad-editor

```vue
<MlCadViewer profile="viewer" :url="drawingUrl" />
```

显式 props 仍然优先。`<MlCadViewer profile="viewer" :mode="AcEdOpenMode.Write" />` 会以可写权限打开，但命令集仍跟随 profile，除非宿主覆盖 `commands`。省略 `profile` 时保持今天的编辑器默认（`Write`、主线程绘制、后台加载文字、白图纸）。

## 设置层级

后层覆盖前层：

1. 内置默认
2. Profile 的 `settings`
3. 宿主 `AcApSettingManager.configure({ defaults })`
4. 宿主 `createInstance({ settings })`
5. 用户 `localStorage`
6. 会话覆盖（`persist: false`）

应用 profile 之后，已保存的用户偏好仍可显示或隐藏命令行。演示应用应继续使用各自的 `storageKey`。

## 无界面与 CLI

**不要**让 CLI、MCP 或无界面导出默认套用 `viewer` profile。除非宿主显式指定，这些路径保持今天的开图和导出默认。
