# Draw order 设计（草案，待评审）

状态：第 1、2、3 期已实现。实时查看器、HTML 离线查看器与 PDF 均按图纸空间 `VIEWPORT` 的 SORTENTSTABLE 交错叠放视口内容。

- 第 1 期：实时查看器用 `drawOrderKey` 做视轴深度偏移，几何保持真实坐标；PDF 修复了含填充 INSERT 沉底，以及模型页与视口绘制顺序不一致。与第 5.1 节草案的差异：深度是在投影后把顶点沿相机方向平移 `key`，不是把 `gl_Position.z` 改写成 key 的线性映射。
- 第 2 期：ACEX 快照升级到 v7，线/网格批次携带逐顶点 `drawOrderKeys`（全零时省略），线批次标志改为 u16，解码器仍读 v6；离线查看器用 `acexHtmlApplyBatchDrawOrderKeys` 挂键并打补丁，2D 深度范围按 z+key 计算，倾斜相机按键范围扩展 near/far；`actrReserveEntityDrawOrderZ` 按遍历顺序预留区段，修复异步实体晚提交导致的顺序错乱。与第 6 节草案的差异：
  - 宽线（Line2）也存逐顶点键（每段 2 个），由查看器取每段首顶点生成实例属性，没有单独的逐段格式；
  - 没有"统一键"标志，也没有 `meta.drawOrderKeyRanges`，查看器加载批次时自行累计键范围；
  - 区段预留同时用于 `cad-html-exporter` 与实时 `AcTrView2d`。

适用范围：实时查看器（`three-renderer`、`cad-simple-viewer`）、HTML 导出全链路（`cad-html-core`、`cad-html-plugin`、`cad-html-exporter`）、PDF 导出全链路（`pdf-renderer`、`cad-pdf-core`、`cad-pdf-plugin`、`cad-pdf-exporter`），以及第 3 期涉及的 `libredwg-web` 和 `realdwg-web`（`data-model`）。

## 1. 背景

用 cad-editor 打开 `gradient.dwg`，俯视图正常；点击 ViewCube 切到斜视后，渐变填充与其外框明显分离，外框之间也上下错开。

图纸数据本身没有问题：所有 HATCH 与 LWPOLYLINE 的 elevation 都是 0，法向 `(0,0,1)`。错位来自渲染器对 draw order 的模拟方式：

- `AcTrRenderer.allocateDrawOrderZ()` 每个实体把 Z 抬高 `DRAW_ORDER_Z_STEP = 1` 个图形单位。
- `AcTrBatchedGroup.drawOrderZ()` 对填充层（`traits.drawOrder < 0`）再叠加 `ACTR_HATCH_TIER_Z = -50`。
- 这个偏移被直接写进批次的顶点坐标（`worldOffset.z` → `rebaseGeometryInPlace`）、共享几何实例矩阵、字形 InstancedMesh 矩阵和非批次对象的 `matrix.elements[14]`。

俯视时 Z 偏移只影响深度排序；一旦视线倾斜，偏移就投影到屏幕上，图元离开了真实位置。该机制来自 #694（wipeout 遮挡），早于 #990（ViewCube 3D 导航）。导出为带 3D 导航的 HTML（`enable3DNavigation: true`）后在离线查看器里旋转 ViewCube，也会复现同样的错位。

## 2. AutoCAD 的机制

1. **Draw order 是 2D 线框与打印输出下的绘制顺序（画家算法）。** 2D Wireframe 和 Plot / PDF 输出都按顺序绘制，后画的覆盖先画的，与图元真实 Z 无关：Z 更高（更靠近观察者）的对象，被 DRAWORDER 置后后照样被遮住。斜视图同样如此；拖动 ViewCube / 3DORBIT 的过程中 AutoCAD 临时用 3D Wireframe（深度缓冲），停下后回到 2D Wireframe 并恢复按顺序显示。
   - [Maintaining Draw Order in 3D rotation](https://forums.autodesk.com/t5/autocad-forum/maintaining-draw-order-in-3d-rotation/td-p/8060511)
   - [About the Draw Order of Overlapping Objects](https://help.autodesk.com/cloudhelp/2027/ENG/AutoCAD-Core/files/GUID-8203C80A-3D51-49F0-B756-56FDF5D96697.htm)：明确 draw order 同时控制显示顺序与打印（Plot / PDF）顺序。
2. **3D 视觉样式不认 draw order。** Wireframe、Hidden、Shaded、Realistic 等走深度缓冲。
   - [About Using Visual Styles](https://help.autodesk.com/cloudhelp/2026/ENU/AutoCAD-Core/files/GUID-F9113233-6798-4F5C-9A9F-7BA41CFA2533.htm)：Wireframe 下 “Draw order settings ... are not displayed”。
3. **顺序来源。** 默认是块表记录的追加顺序（句柄升序）。DRAWORDER 等命令在模型空间 / 图纸空间 / 块定义的扩展字典中写入 `ACAD_SORTENTS` → `SORTENTSTABLE`，内容是“实体 → 排序句柄”对；绘制和打印时按排序句柄重排，没有登记的实体保持原顺序。顺序只在同一空间内比较；块内容按块定义自己的表排序，INSERT 作为整体占据它在所属空间中的位置。图纸空间中，`VIEWPORT` 本身也是图纸空间块记录里的实体，参与图纸空间的 draw order。
   - [DrawOrderTable](https://help.autodesk.com/cloudhelp/2026/ENU/OARX-ManagedRefGuide/files/OARX-ManagedRefGuide-Autodesk_AutoCAD_DatabaseServices_DrawOrderTable.html)
   - [SORTENTSTABLE (DXF)](https://help.autodesk.com/cloudhelp/2027/ENU/AutoCAD-DXF/files/GUID-462F4378-F850-4E89-90F2-3C1880F55779.htm)
4. **填充没有自动的“底层”。** 填充在顺序中的位置由创建时的 HPDRAWORDER 决定（默认 3：置于边界之后），结果写入 SORTENTSTABLE。HATCHTOBACK / TEXTTOFRONT 可批量调整。
   - [HPDRAWORDER](https://help.autodesk.com/cloudhelp/2027/ENU/AutoCAD-Core/files/GUID-50DE5CC8-9857-46F1-9374-9F1DA3760DC3.htm)
5. **编辑行为。** DRAWORDERCTL（默认 3）：编辑后对象保持原有顺序，BREAK / TRIM / OFFSET / EXPLODE / HATCH 等生成的新对象继承源对象顺序。
   - [DRAWORDERCTL](https://help.autodesk.com/cloudhelp/2027/ENU/AutoCAD-Core/files/GUID-85D5C950-1323-4A62-BC35-2CDA7F1C6A50.htm)

## 3. 现状与差距（查看器、HTML 导出、PDF 导出）

| 方面 | AutoCAD（2D Wireframe / Plot） | 实时查看器 | HTML 导出（plugin / exporter） | PDF 导出（plugin / exporter） |
|---|---|---|---|---|
| 实现方式 | 绘制顺序，坐标不变 | 每个实体 Z +1，坐标被修改 | 继承批次里的 Z 偏移（快照顶点带偏移） | PDF 内容流天然按写入顺序遮挡，无 Z 偏移 |
| 斜视 / 3D 导航 | 真实位置 + 按顺序遮挡 | 图元偏离真实位置 | `enable3DNavigation` 下同样偏离真实位置 | 不适用（2D 页面） |
| 异步转换顺序 | 严格按块内顺序 | 延迟文字 / 整块 INSERT 晚于直通图元入批时可能拿到更晚的 Z | **存在错序**：`cad-html-exporter` 先同步提交所有 direct 图元（拿到前段 Z），再在 `settlePendingDraws` 提交所有非 direct 图元（MTEXT / INSERT / 图案填充拿到后段 Z） | `walkBlockDrawables` 同步按迭代器顺序收集，无异步错序 |
| 填充层级 | 按 SORTENTSTABLE 中的位置 | 统一 `-50` 经验带 | 继承 `-50` Z 偏移 + `renderOrder = -1` | `AcPdfDocumentWriter` 按 `entity.drawOrder` 排序，所有顶层 HATCH（`-1`）被强制排到**整页所有线条**（`0`）下面，甚至压到更早的 WIPEOUT 下面 |
| 含填充的 INSERT | INSERT 整体占一个空间位置，内部按块内顺序 | 外壳 / 实例整体加实体 Z，填充叶子减 50（破坏块作为整体的遮挡） | 同左 | **存在错序**：`AcPdfGroup` 取子节点最小 `drawOrder`，只要块内含一个 HATCH（`-1`），**整个 INSERT（含块内文字和线）**都被排到顶层线条前面（压在底下） |
| 模型页 vs 布局视口 | 同一模型空间顺序一致 | 视口复用同一场景，一致 | 视口裁剪渲染同一模型批次，一致 | **不一致**：模型页经 `AcPdfDocumentWriter` 按 `drawOrder` 排序，而图纸空间 `AcPdfViewportContent.paint` 直接按数组原序绘制 `_sharedRoots`，未做同样的排序 |
| 图纸空间视口顺序 | `VIEWPORT` 参与图纸空间 SORTENTSTABLE | 视口先画、图纸空间图元后画 | 同左 | `[...viewportContents, ...paperRoots]` 固定把所有视口放在所有图纸空间图元底下 |
| SORTENTSTABLE | 生效 | 未读取 | 未读取 | 未读取 |
| 编辑后的顺序 | 保持（DRAWORDERCTL=3） | 重入批拿到新 Z，跑到最上面 | 导出时继承编辑后的错序 | 按数据库当前迭代器顺序重走 |

`gradient.dwg` 的模型空间带有 `ACAD_SORTENTS`：按句柄顺序，前三个填充排在外框之后，正是这张表把填充放到外框后面。实时查看器和 HTML 现在显示正确靠的是 `-50` 经验带；PDF 现在显示正确靠的是 `drawOrder = -1` 整页前置。

## 4. 目标与非目标

目标：

- 图元始终位于真实坐标，实时查看器和 HTML 离线查看器（含 3D 导航）任何视角下都不因 draw order 偏移。
- 实时查看器、`cad-html-plugin`、`cad-html-exporter`、`cad-pdf-plugin`、`cad-pdf-exporter`（以及调用 `cad-pdf-core` / `cad-html-core` 的 `cad-script-core`）遵循**同一套**绘制顺序规则，插件路径与无头 CLI 路径结果一致。
- 修复 `cad-html-exporter` 直通图元与异步图元的顺序反转、修复 PDF 中含填充 INSERT 整块沉底与模型页 / 布局视口不一致的问题。
- 第 1、2 期在未接入 SORTENTSTABLE 前，保留顶层填充的兼容兜底，不破坏现有图纸回归基线；第 3 期接入 SORTENTSTABLE 后统一移除经验兜底。

非目标（本设计不含）：

- 3D 视觉样式（只预留开关）。
- DRAWORDER / HATCHTOBACK / TEXTTOFRONT 交互命令本身（第 3 期之后的后续工作）。

## 5. 实时查看器方案（`three-renderer` + `cad-simple-viewer`）

### 5.1 深度来自顺序键，而不是几何 Z

每个可绘制叶子带一个 **draw-order key**（浮点数，越大越靠上）。顶点着色器在投影之后覆盖深度：

```glsl
// 在 #include <clipping_planes_vertex> 之前注入
#ifdef ACTR_DRAW_ORDER_DEPTH
  gl_Position.z = acTrDrawOrderDepth(drawOrderKey) * gl_Position.w;
#endif
```

`acTrDrawOrderDepth(key)` 把 key 线性映射到 NDC `(-1, 1)`：key 越大，深度越小（离相机越近）。映射用两个全局共享 uniform（`u_acTrDrawOrderKeyMin`、`u_acTrDrawOrderKeyScale`）。key 只增不减，超出当前范围时把范围加倍并更新 uniform，不需要重写已上传的顶点缓冲。

效果：

- 屏幕位置完全由真实 3D 坐标决定（只改 z，不改 x/y/w），斜视不再错位，底视图不再反转。
- 遮挡只由 key 决定：同平面的填充与外框不会 z-fighting，不同 Z 的对象也按顺序遮挡，与 2D Wireframe 一致。
- XCLIP 裁剪平面基于视空间位置（`vClipPosition`），不受 `gl_Position.z` 改写影响。

### 5.2 key 的编码与遍历期预分配

```
key = entityRank * LEAF_SLOTS + leafIndex
```

- **遍历期预分配 `entityRank`**：在遍历块表记录的循环里（决定走 `directMeta` 直通路径还是 `asyncDraw` 异步路径**之前**），按实体顺序为每个 `objectId` 预分配并登记 `entityRank`。这样无论直通图元先入批还是延迟文字 / 图像 / 复杂块后入批，拿到的都是它在块表记录中的真实序号；编辑已有实体时复用原登记的 `entityRank`（对齐 DRAWORDERCTL=3），新建实体追加在末尾。
- `leafIndex`：同一实体内部叶子的先后（MTEXT 背景遮罩在字形下面、块内前序子图元在后序子图元下面等），替代现在的 `ACTR_ENTITY_LEAF_Z_MICRO = 1e-5`。
  - 对普通实体，`LEAF_SLOTS` 足够容纳内部叶子；对大块定义（INSERT），把块内子序列归一化到 `[0, 1)` 的小数偏移（`entityRank + childIndex / (childCount + 1)`），使**整个 INSERT 严格落在它自己的单槽位 `(entityRank, entityRank + 1)` 内**，既保持块内先后，又不会穿透前后的其它顶层实体。
- 填充兼容兜底（仅第 1、2 期）：仅对**顶层填充实体**（非 INSERT 子图元）保留 `entityRank - 50` 偏移；块内填充只排在同块线条之前，不再把整个块拉到 `-50`。第 3 期接入 SORTENTSTABLE 后彻底删除该偏移。

精度：float32 尾数 24 位与默认 24 位深度缓冲匹配；范围加倍下约可精确区分数百万级叶子（见第 9 节开放问题）。

### 5.3 key 的传递与着色器补丁

统一使用属性名 `drawOrderKey`，同一份着色器片段覆盖所有几何路径：

| 路径 | 现在写 Z 的位置 | 改为 |
|---|---|---|
| 线 / 带索引线 / 点 / 网格批次 | `applyDrawOrderZ(worldOffset)` → 顶点 | 每顶点 `float drawOrderKey` 属性，随 `AcTrBatchedMixin` 通用属性拷贝、扩容、压缩、隐藏恢复一起维护 |
| 宽线批次（`AcTrBatchedLine2`） | `applyDrawOrderZ(worldOffset)` → 段端点 | 每段 `InstancedBufferAttribute`（`drawOrderKey`，itemSize 1），与 `slotId` 同构维护 |
| 共享几何批次（`AcTrSharedGeometryBatch`） | 实例矩阵平移 z | 每实例 `InstancedBufferAttribute`（`drawOrderKey`） |
| 字形 InstancedMesh（`AcTrMeshGlyphWorldBatch`） | 实例矩阵 `elements[14]` | 每实例 `InstancedBufferAttribute`（`drawOrderKey`） |
| 非批次克隆（XCLIP 外壳、OLE / 图像等） | `matrix.elements[14] += z` | 几何上的常量 `drawOrderKey` 属性 |

材质补丁：

- 内置材质（`LineBasicMaterial`、`MeshBasicMaterial`、`PointsMaterial`、`LineMaterial`）与字形材质通过 `onBeforeCompile` 注入，并拼入 `customProgramCacheKey`（与 `AcTrBatchHighlightShaders` 同一机制）。
- 本仓库自定义 `ShaderMaterial`（`AcTrGradientHatchShaders`、`AcTrHatchPatternShaders`、`AcTrLinePatternShaders`）在 `clipping_planes_vertex` 前接入同一 GLSL 片段。
- 临时 / 叠加对象（jig 预览、高亮叠加层、抓点、UCS 图标）使用未开启 `ACTR_DRAW_ORDER_DEPTH` 的独立材质或关闭深度测试的叠加层，不会被误压到底层。
- 相机裁剪：`AcTrCamera.fitDepthRange` 和 `AcTrBaseView.fitOrientedDepthFromClipBox` 去掉为 Z 偏移预留的 `DEPTH_MARGIN` 余量注释与依赖。

## 6. HTML 导出方案（`cad-html-core`、`cad-html-plugin`、`cad-html-exporter`）

HTML 导出的浏览器插件路径与 Node 无头路径共享 `cad-html-core`，按项目规范两边同步支持：

### 6.1 `cad-html-core`（共享核心）

1. **快照数据结构（`AcExHtmlSnapshotTypes.ts`）**：
   - `ACEX_SNAPSHOT_VERSION` 从 `6` 升至 `7`。
   - `AcExHtmlLineBatch` 与 `AcExHtmlMeshBatch` 新增可选字段 `drawOrderKeys?: Float32Array`：
     - 普通线 / 网格 / 点：每顶点 1 个 float（长度 `positions.length / 3`）。
     - 宽线（`lineWidth > 0`）：每段 1 个 float（长度 `positions.length / 6`）。
   - `AcExHtmlSnapshot.meta` 新增可选字段 `drawOrderKeyRanges?: Record<string, [number, number]>`（按布局 BTR id 记录 `[minKey, maxKey]`），供分块流式加载（ACEC）在首帧前一次性确定深度映射范围，流式追加块时无需重算已画块的深度。
2. **二进制编解码与向后兼容（`AcExHtmlBatchBinaryCodec.ts`、`AcExHtmlSnapshotBinaryCodec.ts`、`AcExHtmlChunkBinaryCodec.ts`）**：
   - 现状注意点：线批次特征位 `F_LINE_*` 目前用 `u8`（1..128 共 8 位已全部占满），网格批次 `F_MESH_*` 在 v5 已扩为 `u16`（已用到 1024）。
   - 在 v7 中将线批次 flags 从 `u8` 扩为 `u16`（与网格批次一致），新增 `F_LINE_DRAW_ORDER_KEYS = 256`、`F_MESH_DRAW_ORDER_KEYS = 2048`，写入 length-prefixed `Float32Array`（gzip 对同批次连续相同 key 的压缩率极高）。
   - 解码器同时接受 `version === 6` 和 `version === 7`：读 v6 快照时线批次仍读 `u8` flags，没有 `drawOrderKeys` 时自动回退到几何深度（v6 顶点里本来就烤入了旧 Z 偏移，显示保持不变）。
3. **场景收集器（`AcExHtmlSceneBatchCollector.ts`）**：
   - `exportBatchedLine`、`exportBatchedLine2`、`exportBatchedMesh`、`exportBatchedPoint`：按导出的活跃槽位 / 压缩后的索引切片同步导出 `drawOrderKeys`（与 `exportBatchedVertexColorsForSlice` 同构）。
   - `expandInstancedGeometry` / `pushInstancedLine` / `pushInstancedMesh`：展开共享几何实例时，把每个实例对应的 `drawOrderKey` 写入展开后的顶点。
   - 非批次普通可绘制对象：拷贝其几何上的 `drawOrderKey` 属性切片。
   - 顶点坐标 `positions` 和 `offset` 现在全部是纯净的真实 WCS 坐标，所以混合捕捉（`AcExHtmlOsnapPrimitiveBuilder`）、测量（`AcExMeasurement`）和包围盒聚类（`AcExHtmlLayerExtents`）在 3D 视角下也全部是真实 Z。
4. **分块切分器（`AcExHtmlGeometryBatchSplit.ts`）**：
   - `acexHtmlSplitLineBatch`（含带索引、顺序段、宽线段）和 `acexHtmlSplitMeshBatch`（含带索引、无索引、点）在切分超大批次时同步切分 `drawOrderKeys`，并在 `acexHtmlEstimateLineBatchBytes` / `acexHtmlEstimateMeshBatchBytes` 中计入其字节数。
5. **查看器材质工厂（`AcExHtmlPatternSnapshot.ts`）与相机深度（`AcExHtmlCameraDepth.ts`）**：
   - `acexHtmlCreateViewerLineMaterial`、`acexHtmlCreateViewerPointsMaterial`、`acexHtmlCreateViewerMeshMaterial` 在 `batch.drawOrderKeys` 存在时启用与 `three-renderer` 相同的 `drawOrderKey` 顶点深度补丁（注意 `cad-html-core` 可复用着色器片段，不引入重依赖）。
   - 异步贴图（IMAGE / OLE）：贴图解码前保持 `opacity = 0, depthWrite = false`；解码完成后 `depthWrite = true`，按该图像的 `drawOrderKey` 写入深度，既压住前序线条，又被后序 WIPEOUT / 标注遮盖。
   - `AcExHtmlCameraDepth.ts`：保留真实几何 Z 拟合（供等高线等高程图纸及 v6 旧快照使用），去掉对 draw-order Z 偏移的依赖说明。

### 6.2 `cad-html-plugin`（浏览器导出插件 + 离线查看器运行时）

- **导出侧（`AcApHtmlConvertor` → `AcApHtmlSnapshotBuilder`）**：直接读取实时查看器的 `AcTrScene`（第 1 期后已包含真实坐标与 `drawOrderKey`），经 `cad-html-core` 打包为 v7 快照 / HTML 包；调用 `cad-agent-core` 的 `cad.file.saveHtml` 同样自动继承。
- **离线查看器运行时（`AcExHtmlViewerRuntime.ts`）**：
  - `createLineObject`：宽线在 `LineSegmentsGeometry` 上挂载 `InstancedBufferAttribute(batch.drawOrderKeys, 1)`，普通线在 `BufferGeometry` 上挂载 `BufferAttribute(batch.drawOrderKeys, 1)`。
  - `createMeshObject` / `createPointObject`：挂载 `BufferAttribute(batch.drawOrderKeys, 1)`。
  - 布局切换与纸空间视口（`AcExPaperViewport.ts`）：模型空间裁剪渲染与图纸空间渲染之间本来就执行 `clearDepth()`，各自绑定本布局的 `drawOrderKeyRanges` uniform，天然满足 AutoCAD“draw order 仅在同一空间内比较”的规则。
  - 3D 导航（`enable3DNavigation` + `AcExHtmlOrbitCamera.ts`）：ViewCube 斜视与自由旋转下，填充和外框保持同一平面且遮挡正确。
  - 测量、批注（`AcExMarkup`）、捕捉标记、选框继续走独立材质 / 叠加层，不受影响。
  - 内存释放（`AcExViewerMemory`）：GPU 上传完成后，`batch.drawOrderKeys` 与颜色缓冲一样可释放 CPU 引用（不参与混合 OSNAP）。

### 6.3 `cad-html-exporter`（无头 Node 导出器）

- **`convertDatabase.ts` 修复与对齐**：
  - 将现在的 `actrSetDrawOrderZAllocator(() => renderer.allocateDrawOrderZ())` 替换为新的 `entityRank` 分配器，且**每个布局（`btrId`）独立从 0 开始计数**。
  - **修复现有直通 / 异步错序 bug**：在 `for (const entity of block.newIterator())`（第 3 期改为 `block.newDrawOrderIterator()`）循环开头先为 `entity.objectId` 预登记 `entityRank`，然后再分支走 `appendDirectEntity` 或 `pendingDraws`。这样 `settlePendingDraws` 晚提交的 `MTEXT` / `INSERT` / 图案填充仍使用它原本在块表记录里的 `entityRank`，不再压到后序直通图元之上，与浏览器端 `cad-html-plugin` 导出结果严格一致。

## 7. PDF 导出方案（`pdf-renderer`、`cad-pdf-core`、`cad-pdf-plugin`、`cad-pdf-exporter`）

### 7.1 共享链路

`cad-pdf-plugin`（`AcApPdfConvertor`）、`cad-pdf-exporter`（`convertDatabaseToPdf`）和 `cad-script-core`（`cad.file.savePdf`）全部通过 `cad-pdf-core` 的 `acexPdfExportDatabase` 调用 `pdf-renderer` 的 `exportDatabaseToPdf`。PDF 内容流本身就是画家算法（后写入的 PDF 操作符覆盖先写入的操作符，包括矢量填充、描边、栅格图像和纸色 WIPEOUT），因此把排序逻辑收口在 `pdf-renderer`（配合第 3 期 `data-model` 的排序迭代器）即可同时让 `cad-pdf-plugin` 和 `cad-pdf-exporter` 100% 一致，无需在两个上层包各写一套逻辑。

### 7.2 第 1 期在 `pdf-renderer` 中先修的两个排序缺陷

在未接入 `SORTENTSTABLE` 之前，先消除 `pdf-renderer` 内部以及它与实时查看器之间的不一致：

1. **修复含填充的 INSERT 整块沉底（`AcPdfGroup.ts`）**：
   - 现状：`AcPdfGroup` 构造时令 `this.drawOrder = min(children.drawOrder)`。只要块定义里含有一个 `HATCH`（`drawOrder = -1`），整个 `INSERT`（包括块里的文字、图框线、遮罩）的 `drawOrder` 都变成 `-1`，在 `AcPdfDocumentWriter` 里被排到所有顶层线条（`0`）底下。
   - 修复：`AcPdfGroup` 内部绘制子节点时按子节点顺序（第 1 期块内填充排在同块非填充前；第 3 期直接按块定义 `SORTENTSTABLE` 顺序），但 `INSERT` 根节点的外部 `drawOrder` 保持 `0`（普通实体层），使整个块留在它所属空间的真实创建 / 排序位置上。
2. **统一模型页与图纸空间视口（`AcPdfDocumentWriter.ts` vs `AcPdfViewportContent.ts`）**：
   - 现状：模型页通过 `AcPdfDocumentWriter` 对根实体按 `(entity.drawOrder, index)` 稳定排序，而图纸空间视口 `AcPdfViewportContent.paint` 直接遍历未排序的 `_sharedRoots`，导致同一张图在 Model 页和 Layout 视口里的遮挡关系可能不同。
   - 修复：在 `collectModelSpaceRoots` / `collectBlockRoots` 产出根列表时统一完成稳定排序，使模型页与所有复用 `_sharedRoots` 的 `AcPdfViewportContent` 绘制顺序完全一致。

### 7.3 第 3 期在 `pdf-renderer` 中实现完整 AutoCAD Plot 顺序

接入 `SORTENTSTABLE` 后：

1. **块与空间遍历（`AcPdfPaperSpaceExport.ts` 的 `walkBlockDrawables` 及 `AcDbBlockReference.subWorldDraw`）**：
   - 模型空间、图纸空间、块定义统一改用 `block.newDrawOrderIterator()`（按 `ACAD_SORTENTS` 重排后的实体序列；无表时等价于句柄升序）。
2. **移除顶层填充的 `drawOrder = -1` 全局前置**：
   - `AcDbHatch` 不再把顶层填充硬性压到整页所有实体之前；`AcPdfDocumentWriter` 不再把顶层 `HATCH` 排到更早创建的 `WIPEOUT` / 底图之下，完全按 `SORTENTSTABLE` 顺序输出（单个实体内部的子图元顺序——如带背景遮罩的 MTEXT 先画遮罩再画字——仍保留）。
3. **图纸空间中 `VIEWPORT` 与图纸空间图元的交错顺序（`AcPdfExport.ts`）**：
   - 现状：`return [...viewportContents, ...paperRoots]` 把所有视口内容固定放在所有图纸空间图元底下。若用户在图纸空间放了一块底色填充并“置于视口之后”，现有实现会让底色盖住视口。
   - 修复：按图纸空间块记录的 `newDrawOrderIterator()` 顺序收集，遇到可见的非默认 `AcDbViewport` 时，在它所在的槽位插入对应的 `AcPdfViewportContent`（视口边框紧随其视口内容绘制，若 `plotViewportBorders` 开启），使图纸空间底图、视口内容、视口上方的图框 / 签章 / WIPEOUT 严格按图纸空间的 draw order 叠放。

### 7.4 `cad-pdf-plugin` 与 `cad-pdf-exporter` 核对项

- `cad-pdf-plugin`（`AcApPdfConvertor`）与 `cad-pdf-exporter`（`convertDatabaseToPdf`）：参数透传保持不变；新增集成测试验证同一份带 `SORTENTSTABLE` / WIPEOUT / HATCH / INSERT 的图纸，经两条入口生成的 PDF 内容流绘制顺序一致。
- 顺带核对 `cad-pdf-plugin` 的 **PDF 导入**（`pdfImportAppend.ts` / #953）：确认导入生成的 CAD 实体在移除 `-50` 填充带后，要么本身按 PDF 内容流先后顺序追加（天然满足后来居上），要么在需要时写入 `SORTENTSTABLE`，不产生回归。

## 8. 第 3 期：`SORTENTSTABLE` 数据链路（跨仓库，已完成）

1. **`libredwg-web`**：JS 转换层导出 `SORTENTSTABLE` 对象（`ownerHandle` 指向所属扩展字典，`blockOwnerHandle` 指向所属块表记录，成对导出 `entityHandle` 与 `sortHandle`），同时导出表记录的 `extensionDictionary` 与头变量 `$SORTENTS`。
   - **关键实现细节**：AutoCAD 在重排绘制顺序（如 `HPDRAWORDER = 3`）时，会从 `$HANDSEED` 分配**不对应任何真实 `Dwg_Object` 的全新 `sortHandle`**，因此 LibreDWG 中 `sort_ents[i]->obj` 可能为 `NULL`。转换器必须使用 `dwg_ptr_to_object_ref_ptr_array` 读取 `sort_ents[i]` 的 `absolute_ref`（而不能使用解引用 `obj` 的 `dwg_ptr_to_object_ref_array`），仅对 `ents[i]` 校验目标实体非空以过滤悬空引用。
2. **`realdwg-web`（`data-model` & `libredwg-converter`）**：
   - `AcDbSortentsTable` 完整保存 `(entityId, sortHandle)` 对，补齐 DXF 组码 `330`（所属 BTR）、`331`（实体句柄）与 `5`（排序句柄）的读写，支持 `moveToBottom`、`moveToTop`、`moveBelow`、`moveAbove`、`swapOrder` 等最小扰动重排 API，并在 `libredwg-converter` 中转换 DWG 的 `SORTENTSTABLE` 及按排序结果分批派发渐进式 `entityAppended`。
   - 新增 `$SORTENTS`（数据库级，默认 `127`）与 `HPDRAWORDER`（会话级，默认 `3`）系统变量。
   - 与块表记录扩展字典 `ACAD_SORTENTS` 绑定，在 `AcDbBlockTableRecord` 上提供 `getSortentsTable()` 与 `newDrawOrderIterator()`（当 `db.sortents === 0` 时回退到自然创建顺序）。
   - `AcDbRenderingCache`、`AcDbTable`、`AcDbRegenerator` 改用 `newDrawOrderIterator()`；移除 `AcDbHatch.subWorldDraw` 中硬编码的 `traits.drawOrder = -1`。
3. **`cad-viewer`（移除经验填充带并全面接入 `SORTENTSTABLE`）**：
   - 删除 `three-renderer` 的 `ACTR_HATCH_TIER_Z = -50`，补充块/字形子图元叶内偏移（`actrComputeEntityLeafDrawOrderZ`、`actrLookupEntityGlyphDrawOrderZ`）以确保 MTEXT 背景遮罩既盖住前序图元又位于自身字形之下，并修复 `AcTrFillMaterialManager` 对 `drawOrder = 0` 渐变填充的前景反转保护。
   - 新增 `AcTrBatchedGroup.setEntityDrawOrderKey` 与 `AcEdBaseView.syncBlockDrawOrder`，支持在不重建几何的前提下原地刷新 GPU `drawOrderKey` 缓冲。
   - `AcTrView2d`、`AcTrEntityDisplayController`、`cad-html-exporter`、`cad-html-core`、`cad-svg-plugin`、`pdf-renderer` 全部切换至 `newDrawOrderIterator()`；`pdf-renderer` 支持图纸空间 `VIEWPORT` 与图纸空间图元按 `SORTENTSTABLE` 交错叠放。
   - `AcApHatchCmd` 按 `HPDRAWORDER`（0~4，默认 3：置于边界对象之后，兼顾选对象与拾取内部点两种模式）更新 `AcDbSortentsTable` 并同步实时视图；`AcApPdfHatchCmd`（`pdfhatch`）在删除原笔划前将恢复出的 `AcDbHatch` 锚定在原笔划所在的绘制顺序槽位。

## 9. 测试计划

单元测试（Jest）：

- `three-renderer`：
  - 入批后顶点 Z 与源几何完全一致（不再含偏移）；`drawOrderKey` 按预分配 `entityRank` 递增；同 `objectId` 重入批与编辑后复用原 rank；第 1 期顶层填充减 50、块内填充不外溢。
  - 线、Line2、点、网格、共享几何、字形实例、非批次克隆在扩容、删除、压缩、隐藏恢复后 `drawOrderKey` 正确。
  - 内置材质、本仓库 `ShaderMaterial`、`LineMaterial` 的着色器注入与 `customProgramCacheKey` 正确。
  - 更新 `AcTrDrawOrderZ.spec.ts`、`AcTrBatchedGroupDirectAppend.spec.ts`、`AcTrView2dRegenCamera.spec.ts` 中断言 Z 偏移的用例为断言 `drawOrderKey` 与真实 Z。
- `cad-html-core` / `cad-html-plugin` / `cad-html-exporter`：
  - v7 快照与 ACEC 分块的 `drawOrderKeys` 编解码往返测试，以及 v6 旧快照向后兼容解码测试。
  - `AcExHtmlGeometryBatchSplit` 切分超大线 / 宽线 / 网格 / 点批次后 `drawOrderKeys` 与顶点 / 段一一对齐。
  - `cad-html-exporter` 测试：前序 `MTEXT` / `INSERT`（异步）+ 后序直通 `HATCH` / `WIPEOUT`（同步）转换后，`drawOrderKeys` 严格反映数据库顺序，不再因异步延后而颠倒；与 `AcApHtmlSnapshotBuilder` 产出的快照对比一致。
- `pdf-renderer` / `cad-pdf-core` / `cad-pdf-plugin` / `cad-pdf-exporter`：
  - 含 `HATCH` 的 `INSERT` 不再整块沉到早先顶层线条之下；块内填充仍在同块线条之下。
  - 同一模型空间在 Model 页与图纸空间 `AcPdfViewportContent` 中的绘制顺序一致。
  - 第 3 期：`SORTENTSTABLE` 重排后的 HATCH / WIPEOUT / LINE / TEXT / INSERT 及图纸空间 `VIEWPORT` 前后遮挡顺序在 `cad-pdf-exporter` 与 `cad-pdf-plugin` 中完全一致。

E2E（Playwright，`cad-editor-demo`）：

- 最小测试图纸（外框 + 同平面渐变/实体填充 + WIPEOUT 压文字）：
  - 实时查看器俯视、ViewCube 斜视、底视下，填充四角与外框四角屏幕坐标重合，遮挡关系不变。
  - 通过 `cad-html-plugin` 导出 HTML（开启 `enable3DNavigation`）并在浏览器打开，俯视与斜视下同样无错位、遮挡正确。

回归：

- `mlightcad-regression-harness` 全量对比 PNG（查看器）、PDF（`cad-pdf-exporter`）、HTML（`cad-html-exporter`）基线。

## 10. 风险与开放问题

1. **深度精度上限（查看器与 HTML）**：24 位深度缓冲约支持数百万级叶子区分。超大图纸是否需要分段或浮点深度缓冲？PDF 不受此限制（纯流式顺序）。
2. **orbit 拖动过程（查看器与 HTML）**：是否模仿 AutoCAD 在拖动旋转过程中临时切回几何深度？建议默认不切，始终保持绘制顺序，交互不会闪烁。
3. **真实 3D 图元（查看器与 HTML）**：3DFACE、网格、多面网格在 2D Wireframe 语义下也按顺序遮挡（与 AutoCAD 2D Wireframe 一致，但与依赖几何 Z 的观感不同），请确认这是期望行为。
4. **HTML 快照体积**：每顶点（宽线每段）增加 4 字节未压缩 float32；同一实体 / 连续槽位在 gzip 后体积增幅很小。若实测个别超大图包体积明显增长，可在 v7 中增加“整批常量单值 `drawOrderKey`”标志位（`F_LINE_UNIFORM_DRAW_ORDER_KEY` / `F_MESH_UNIFORM_DRAW_ORDER_KEY`），把单实体批次（如每个独立图案/渐变填充、图像）的开销降为 4 字节。建议直接在 v7 一起加上该单值标志位，简单且收益明确。

## 11. 分期

| 期 | 内容 | 涉及模块 / 仓库 |
|---|---|---|
| 1 | 顺序键 + 着色器深度，移除坐标 Z 偏移，遍历期预分配 `entityRank`；同步修复 `pdf-renderer` 含填充 INSERT 沉底与模型页/视口顺序不一致 | `three-renderer`、`cad-simple-viewer`、`pdf-renderer` |
| 2 | HTML v7 快照与分块携带 `drawOrderKey`（含常量单值优化与 v6 兼容），离线查看器启用深度补丁，修复 `cad-html-exporter` 直通/异步错序；补齐 HTML / PDF 双端一致性测试 | `cad-html-core`、`cad-html-plugin`、`cad-html-exporter`、`cad-pdf-core`、`cad-pdf-plugin`、`cad-pdf-exporter` |
| 3 | `SORTENTSTABLE` 完整读写与 `newDrawOrderIterator()`，移除查看器/HTML 的 `-50` 填充带与 PDF 的 `drawOrder = -1` 全局前置，支持图纸空间 `VIEWPORT` 交错顺序，`HATCH` 遵循 `HPDRAWORDER` | `libredwg-web`、`realdwg-web`（`data-model`、`libredwg-converter`）、`three-renderer`、`cad-simple-viewer`、`cad-html-*`、`pdf-renderer`、`cad-pdf-*` |
| 后续 | `DRAWORDER` / `HATCHTOBACK` / `TEXTTOFRONT` 命令、`DRAWORDERCTL` 编辑继承 | `cad-simple-viewer`、`cad-editor` |

第 1、2 期在 `cad-viewer` 内合为同一次发版（配 changeset），确保实时查看器、HTML 插件/无头导出、PDF 插件/无头导出同步交付。
