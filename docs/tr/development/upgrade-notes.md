---
title: 'Sürüme Göre Yükseltme Değişiklikleri'
---

# Sürüme Göre Yükseltme Değişiklikleri

Bu sayfa `@mlightcad/cad-simple-viewer`, `@mlightcad/cad-editor` ve ilgili paketlerin genel API ve modül yükseltme değişikliklerini sürümlere göre kaydeder. Paket grubunun tamamını hedef sürüme yükseltme adımları için [Senkron Yükseltme Kılavuzu](./upgrade-guide) sayfasına bakın.

## Latest

::: info HTML dışa aktarma çizgi kalınlığı
HTML dışa aktarma **`lineWeight`** kazanır: `'show'`, `'hide'` veya `'follow'`
(varsayılan). `'follow'` bugünkü davranışı korur ve çizimin geçerli `LWDISPLAY`
değerini kullanır. `AcApHtmlExportOptions` / HTML dışa aktarıcı, `chtml`
iletişim kutusunun Görünüm sekmesi veya 3B gezinmeden sonraki yeni `-chtml`
istemiyle ayarlayın. `-chtml` istemlerine yanıt veren `.scr` betiklerini
güncelleyin (3B gezinme yanıtından sonra `Follow`, `Show` veya `Hide` ekleyin) —
paketlenen CLI örnekleri zaten `Follow` içerir. Seçeneği atlamak HTML’yi
LWDISPLAY’e göre dışa aktarmaya devam eder.
:::

::: info Ürün profilleri
`AcApDocManager.createInstance` ve `MlCadViewer`, isteğe bağlı
`profile` değeri olarak `'viewer' | 'gis' | 'editor'` (veya özel bir `AcApProfile`) kabul eder.
Konak beğenmediği alanları geçersiz kılabilir. `profile` verilmezse bugünkü varsayılanlar korunur; geçiş gerekmez.

`viewer` salt okunur açılır, model ve kağıt arka planlarını siyah yapar, komut kümesini sadeleştirir ve kağıt sayfasını gizler (`displayPaperBackground: false`).
`gis` açık referans arka planı ve clear alpha `0` kullanır, aynı şekilde kağıt sayfasını gizleyerek CAD çizgilerinin harita üzerine binmesine izin verir.
`editor` bugünkü düzenleme varsayılanlarıyla eşleşir.

Ayarlar yerleşik → profil → `configure` varsayılanları → `createInstance({ settings })` → `localStorage` → oturum sırasıyla çözülür.
Bkz. [Ürün Profilleri](./profiles). CLI `--open-profile` bayrağıyla ilgisi yoktur.
:::

::: info Işıklı SHADEMODE / görsel stiller
`SHADEMODE` ve `VSCURRENT`, `2Dwireframe`, `3Dwireframe` ve `Gouraud` seçeneklerini
korur; AutoCAD ışıklı stilleri `Realistic`, `Conceptual`, `Shaded`,
`ShadedWithEdges` ve `Gray` (`Shades of Gray`) ekler. Gölgeli stiller artık ışıksız
dolgu yerine bakış noktasını izleyen iki varsayılan ışıkla aydınlatılır. `Gouraud`
düzgün ışıklı gölgelemedir; `Realistic` daha güçlü speküler vurgular kullanır.
İzdüşüm gölgeleri (`VSSHADOWS`) kapalı kalır.

`@mlightcad/data-model` paketine `acdbResolveMeshDisplay` eklenir.
`@mlightcad/three-renderer` üçgen ağları köşe normalleri ve Phong / Gooch / gri
malzemeler kullanır. HTML dışa aktarma ACEX anlık görüntülerini v9’a
(`ACEX_SNAPSHOT_VERSION = 9`) yükseltir; ağlar isteğe bağlı `normals`,
`shadeLighting` ve `shadeSpecular` taşıyabilir. Paketlenmiş geometri aralıklarını
kaynak varlık kimliklerine bağlayan isteğe bağlı `entitySlots` da eklenmiştir.
Varlık yuvaları varsayılan olarak dışa aktarılmaz; önbellek/görüntü listesi
tüketicileri bu özelliği açabilir. ACEX / ACEC’yi çevrimdışı çözen ana
bilgisayarlar sürüm 9’u kabul etmelidir. Eski HTML dosyaları önceki ışıksız
çalışma zamanıyla kendi kendine yeterlidir. PDF ve SVG dışa aktarma hâlâ
`triangleMesh` dolgularını içermez.
:::

::: info XCLIP geometriyi doğrudan keser
XCLIP artık malzemelere kırpma düzlemleri koymak yerine INSERT'in çizilmiş
geometrisini sınırına göre (tek-çift kuralı) keser. `AcTrGroup` nesnesini kendisi
çizen uygulamalar `worldDraw` çağrısından sonra `AcTrGroup.applySpatialClip()`
çağırmalıdır; görüntüleyici ve HTML dışa aktarma bunu zaten yapar.
`renderer.localClippingEnabled` artık açılmaz.

`@mlightcad/three-renderer` paketinden `actrApplyAllSpatialClipsInWorldSpace`,
`actrEntityHasSpatialClip`, `actrIntersectBox3WithSpatialClip` ve
`actrSpatialClipWorldAabb` kaldırıldı. `applySpatialClip()` sonrasında
`group.wcsBbox` ve `group.wcsChildBoxes` yalnızca görünen kısmı kapsar.
:::

## 1.9.1

::: info Çizim sırası SORTENTSTABLE değerini izler
Taramalar artık sabit `-50` / `drawOrder = -1` katmanında durmaz ve
`ACTR_HATCH_TIER_Z` kaldırıldı. Model alanı, kağıt alanı ve blok tanımları
`AcDbBlockTableRecord.newDrawOrderIterator()` üzerinden `SORTENTSTABLE`
(`$SORTENTS`) sırasını izler; bunun için `@mlightcad/data-model` 1.17.0 gerekir.
`HATCH`, `HPDRAWORDER` (varsayılan `3`, sınırın arkasına gönder) değerini uygular ve
sahne anahtarlarını `AcEdBaseView.syncBlockDrawOrder` ile yerinde günceller;
`pdfhatch` özgün çizgilerin çizim konumunu korur.

Canlı görüntüleyici, HTML dışa aktarma ve PDF dışa aktarma, kağıt alanı `VIEWPORT`
içeriğini kağıt nesneleriyle çizim sırasına göre iç içe yerleştirir. ACEX görünüm
penceresi tanımlayıcıları isteğe bağlı `drawOrderKey` taşıyabilir; anahtar yoksa
çevrimdışı görüntüleyici pencereleri yine tüm kağıt nesnelerinin üstüne çizer.

`@mlightcad/three-renderer` paketine `actrSetEntityDrawOrderZ`,
`actrLookupEntityGlyphDrawOrderZ` ve `actrComputeEntityLeafDrawOrderZ` eklendi.
:::

::: info Kağıt arka planını görüntüle (yerleşim öğeleri)
`AcApSettingManager` artık `displayPaperBackground` (varsayılan `true`) ve
`paperExteriorBackground` (varsayılan AutoCAD grisi `0x8a8a8a`) ayarlarını içerir. Kağıt alanında açıkken WebGL temizleme rengi dış alan tercihini, sayfa dolgusu ise `PAPERBKCOLOR` değerini kullanır; kapalıyken tüm tuval `PAPERBKCOLOR` olur. Görüntüleyici Seçenekler → Yerleşim Öğeleri ve cad-editor-demo açılış Seçenekler sayfası onay kutusunu ve her iki rengi sunar. Eski tek renk görünümü korumak için
`displayPaperBackground: false` ayarlayın.
`cad-simple-viewer-cli`, açmadan önce kalıcı olmayan oturum düzeyinde bir geçersiz kılma olarak
`--display-paper-background <true|false>` (ve eşleşen `displayPaperBackground` çalıştırma
seçeneğini) kabul eder.
:::

::: info Kağıt alanı PDF sayfaları yerleşim sayfasını izler
Sayfa düzeninde kağıt boyutu bulunan her kağıt alanı PDF sayfası, çizdirme alanı ne
olursa olsun artık yerleşim sayfasına göre çerçevelenir. Kapsam, Görüntü, Pencere ve
benzeri alanları kullanan yerleşimler önceden nesne kapsamına göre çerçeveleniyordu;
bu nedenle sayfa boyutları değişir ve sayfanın dışında kalan geometri kırpılır.

PDF dışa aktarma ve ekrandaki kağıt arka planı artık `@mlightcad/data-model` içindeki `acdbResolveLayoutSheet` işlevini
kullanır ve 1.17.0'dan sonraki sürümü gerektirir. Ana uygulama kodunda değişiklik
gerekmez.
:::

::: info PDF dışa aktarma: kağıt alanı bölgesi ve çizim yönü
PDF dışa aktarma seçeneklerine `paperSpaceArea` (varsayılan `'layout'`; `'extents'` çizdirilen tüm kağıt alanı
nesnelerini sayfa düzenindeki kağıda sığdırır) ve `orientation` (`'default'`, `'landscape'` veya `'portrait'`) eklendi.
Varsayılanlar mevcut çıktıyı korur. İkisi de `cpdf` iletişim kutusunda, `-cpdf` komutunda,
`@mlightcad/cad-pdf-exporter` paketinde ve `cad.file.savePdf` çağrısında kullanılabilir.

Belirtilen yön, uymayan sayfaları döndürür. Kağıt alanı içeriği 1:1 ölçekte sayfayla birlikte döner ve yan görünebilir;
model alanı içeriği dik kalır ve yeniden sığdırılır.

**`-cpdf` betikleri güncellenmelidir:** sona iki istem eklendi: kağıt alanı bölgesi (`Layout` / `Extents`) ve yön
(`Default` / `Landscape` / `Portrait`). Renk modundan sonra iki yanıt veya iki boş satır ekleyin; aksi halde sonraki
komut (örneğin `quit`) yanıt olarak okunur.
:::

::: info Seçenekler iletişim kutusunda PLOTOFFSET
`PLOTOFFSET`, komut satırında ve Seçenekler iletişim kutusunun yeni Çizdir ve Yayımla
sekmesinde kullanılabilir. `0` (varsayılan) çizim ofsetini yazdırılabilir alandan,
`1` kağıt kenarından ölçer. Değeri değiştirmek mevcut yerleşimleri veya PDF
sayfalarını taşımaz: kayıtlı çizim orijinleri yazdırılabilir alana göre kalır ve
sayfa yerleşimi bu değişkeni okumaz.
:::

::: info Çizgi tipi ölçeği artık CELTSCALE ile çarpılmıyor
Ekranda ve PDF, SVG, HTML dışa aktarımında çizgi parçası uzunlukları artık `LTSCALE` ×
nesnenin kendi çizgi tipi ölçeğidir. Çizimin `CELTSCALE` değeri artık ikinci kez
uygulanmaz: yalnızca yeni nesnelerin çizgi tipi ölçeği için başlangıç değeridir.
`CELTSCALE` değeri 1 olmayan çizimlerde çizgi parçası uzunlukları değişir (artık
doğrudur).

`@mlightcad/pdf-renderer` içindeki `exportDatabaseToPdf` işlevinin `celtscale`
seçeneğinin varsayılanı, veritabanının `celtscale` değeri yerine artık `1`'dir; eski
çıktıyı korumak için seçeneği açıkça verin. `AcTrView2d`, `AcTrRenderer` ve
`AcSvgRenderer` içindeki `celtscale` ayarlayıcıları değişmedi ve hâlâ her nesneyi
çarpar. Arayüzsüz HTML dışa aktarımı (`@mlightcad/cad-html-exporter`) artık `LTSCALE`
değerini de uygular.
:::

## 1.9.0: çizim sırası anahtarları ve ACEX anlık görüntüleri v6–v7

::: info Yazdırılamayan katman varsayılanları: açılış/HTML göster, PDF gizle
`AcApDocManager` ve `MlCadViewer` çizim açılırken `drawNoPlotLayers` değerini
`true` yapar (masaüstü AutoCAD ekran davranışı). Başsız HTML dışa aktarma
(`cad-html-exporter`) da yazdırılamayan katmanları varsayılan olarak gösterir.
PDF dışa aktarma (`acexPdfExportDatabase` / `cad-pdf-exporter` / `cpdf`)
varsayılan olarak atlar (AutoCAD çizdirme). Açılış/HTML için
`drawNoPlotLayers: false`, PDF için `true` ile geçersiz kılınabilir.
:::

::: info HTML ana bilgisayar köprüsü `readiness.idle`
`AcExHtmlHostState.readiness` alanına eklemeli `idle` bayrağı gelir. Yalnızca
geometry ve OSNAP hazırken, düzen değişimi yokken ve durum çubuğu boşken
`true` olur — ekran görüntüsü veya yükleme/dizinleme durum çubuğunu
yakalamaması gereken ana bilgisayar beklemeleri için kullanın. `geometry` /
`osnap` anlamı değişmez; mevcut ana bilgisayarlar çalışmaya devam eder.
[HTML görüntüleyici ana bilgisayar köprüsü](./html-viewer-host-bridge#4-komut-katalogu)
bölümüne bakın.
:::

::: info Kağıt alanı görünüm penceresi kenarları AutoCAD görüntü ve çizim kurallarını izler
VPCLIP uygulanmış görünüm pencereleri özgün dikdörtgeni çizmez; kırpma nesnesi
çerçeve olur ve model içeriği bu sınıra göre kırpılır. Yerleşim görüntüsü ve
HTML dışa aktarma `PlotViewportBorders` değerini yok sayar. PDF çizimi, yerleşim
bayrağı false olduğunda dikdörtgen kenarları basmaz ve kırpılmış görünüm
penceresine dikdörtgen eklemez. `AcGiViewport` artık `clipBoundary` ve
`viewportOff` taşır.
:::

::: info Çizim sırası artık geometriyi kaydırmaz
Çizim sırası anahtarları `drawOrderKey` özniteliğiyle (toplu olmayan
yapraklarda nesne anahtarıyla) taşınır. Köşeler gerçek koordinatlarında kalır;
eğik görünümde aynı düzlemdeki taramalar sınırlarından ayrılmaz. Görünümler
ortografik near/far düzlemlerini anahtar aralığı kadar genişletmeye devam eder.
Yaklaşık 1e83 düzeyindeki bozuk köşeler bu sığdırmayı engellemez ve ZOOM
Extents değerini şişirmez.

`@mlightcad/three-renderer` şu dışa aktarımları sunar:
`ACTR_DRAW_ORDER_KEY_ATTRIBUTE`, `actrGetObjectDrawOrderKey`,
`actrInjectDrawOrderKeyVertex`, `actrPatchMaterialForDrawOrderKey`,
`actrGetDrawOrderKeyExtent` ve `actrReserveEntityDrawOrderZ`. Paketlenmiş köşe Z
değerini çizim sırası olarak okuyan ana bilgisayarlar anahtarı okumalıdır. Bazı
nesneleri eşzamansız çizimden sonra işleyen dönüştürücüler, doğrudan ekleme ile
eşzamansız yol arasında seçim yapmadan önce, dolaşma sırasıyla
`actrReserveEntityDrawOrderZ(objectId)` çağırmalıdır.

ACEX anlık görüntüleri v7'ye geçer (`ACEX_SNAPSHOT_VERSION = 7`). Çizgi ve ağ
toplu işleri köşe başına isteğe bağlı `drawOrderKeys` taşır; konumlar gerçek Z
değerini korur. v7'den itibaren çizgi toplu iş bayrakları u16 olduğundan
`acexHtmlReadLineBatch(reader, version)` veri sürümünü alır. Kod çözücüler v6'yı
okumaya devam eder (`acexHtmlIsReadableSnapshotVersion`,
`ACEX_MIN_SNAPSHOT_VERSION`). Özel HTML görüntüleyicileri
`acexHtmlApplyBatchDrawOrderKeys(object, batch.drawOrderKeys)` çağırmalı ve eğik
kameraların near/far düzlemlerini `acexHtmlExpandDrawOrderKeyExtentFromBatches`
ile genişletmelidir.
:::

::: info Ana bilgisayar denetimli kamera yakınlaştırma sınırları
HTML ana bilgisayar köprüsüne 2B ve yörünge modları için
`set-camera-zoom-limits` eklenir. Sınırlar tekerlek, trackpad, dokunma, yerleşik
kontroller ve ana bilgisayar komutlarının kamera değişikliklerini kenetler
(host max zoom sıkıysa fit/extents görünümü dolduramayabilir). `null`, o host
geçersiz kılmasını temizleyip görüntüleyicinin varsayılan sınırına döner.
Yörünge raporları çizim birimlerinde `position`, `target` ve `distance` içerir.
Yörüngeden çıkış, yörünge sırasında 2B host sınırları sıkılaştırılsa bile önceki
2B merkez, zoom ve gezinme modunu tam olarak geri yükler. Köprü sürüm 1'de kalır.
Ayrıntılar için
[HTML görüntüleyici ana bilgisayar köprüsü](./html-viewer-host-bridge#4-komut-kataloğu) bölümüne bakın.
:::

::: info Yapılandırılabilir sürükleyerek yakınlaştırma fare düğmeleri
`AcApMouseBindings2d` / `3d` isteğe bağlı bir `zoom` düğmesi kazanır.
Varsayılanlar değişmez (sürükleyerek yakınlaştırma yok). Yakınlaştırma pan
ile aynı düğmeyi paylaşabilir; değiştirici yokken yakınlaştırma öne geçer ve
pan düğmesindeki Shift/Ctrl/Cmd yine geçici 3B yörünge başlatır. Ana bilgisayar
`set-mouse-bindings` de `zoom` atayabilir veya temizleyebilir. `zoom: null`
atamayı temizler; `zoom` atlamak geçerli değeri korur. select veya orbit ile
paylaşım çakışma olarak reddedilir. Ayrıntılar için
[HTML görüntüleyici ana bilgisayar köprüsü](./html-viewer-host-bridge#4-komut-katalogu)
bölümüne bakın.
:::

::: info three-renderer `actr` işlev önekleri
`@mlightcad/three-renderer` üç dışa aktarılan yardımcıyı `actr` önekiyle
yeniden adlandırır: `actrSetDrawOrderZAllocator`,
`actrClearDrawOrderZAllocator` ve `actrTryBuildDirectEntityMeta`
(eski adlar: `setAcTrDrawOrderZAllocator`, `clearAcTrDrawOrderZAllocator`
ve `tryBuildDirectEntityMeta`). `cad-simple-viewer` içindeki
`AcTrDirectBatch` yeniden dışa aktarımı yeni adı kullanır.
:::

::: info ACEX anlık görüntü şeması v6
`ACEX_SNAPSHOT_VERSION` artık `6`. Mesh yığınları isteğe bağlı `opacity` (`F_MESH_OPACITY`) taşıyabilir; böylece yarı saydam SOLID / tarama dolguları çevrimdışı HTML görüntüleyicide alfayı korur. Tamamen saydam IMAGE çerçeve dolguları (raster pikseller yokken seçilebilir yer tutucular) opak beyaz karelere dönüşmek yerine dışa aktarımdan çıkarılır. Gömülü HTML her zaman eşleşen görüntüleyici çalışma zamanını taşır; ACEX / ACEC’yi çevrimdışı çözen ana bilgisayarlar sürüm 6’yı kabul etmelidir. Eski HTML dosyaları gömülü önceki çalışma zamanıyla kendi kendine yeterlidir.
:::

## 1.8.x: ACEX anlık görüntü v5 köşe renkleri

::: info ACEX anlık görüntü şeması v5
`ACEX_SNAPSHOT_VERSION` artık `5`. Çizgi ve mesh yığınları isteğe bağlı `colors` Float32Array (köşe başına RGB 0–1) taşıyabilir; böylece tek beyaz köşe-renk malzemesini paylaşan çizimler (çok sayıda true-color solid) her RGB için ayrı HTML yığınına bölünmeden dışa aktarılır. Mesh özellik bayrakları `F_MESH_COLORS` için `u16` olur. Gömülü HTML her zaman eşleşen görüntüleyici çalışma zamanını taşır; ACEX / ACEC’yi çevrimdışı çözen ana bilgisayarlar sürüm 5’i kabul etmelidir. Eski HTML dosyaları gömülü v4 çalışma zamanıyla kendi kendine yeterlidir.
:::

::: info HTML dışa aktarma mürekkep yeniden eşlemesi true-color gölgelemeyi atlar
Tuval arka planı yeniden eşlemesi yalnızca ACI-7 / ön plan yığınlarını çevirir (eski ACEX dosyalarında yalnızca gri tonlamalı köşe rengi tamponları). True-color gölge mesh’leri mutlak RGB’yi korur; böylece renk çarkının koyu kenarları beyaz halkaya dönüşmez ve çevrimdışı arka plan geçişi yine tuvali temizleyip ön plan çizgi/metnini yeniden eşler. Paketlenmiş `color` özniteliği olmayan köşe rengi malzemeli SHX / MText glif yığınları beyaz ton yerine açık kâğıtta siyah ön plan mürekkebi olarak dışa aktarılır; siyah tuval yeniden eşlemesinden sonra metin kalır. Çizgi/mesh yığınları `isForeground` / `F_LINE_FOREGROUND` / `F_MESH_FOREGROUND` taşıyabilir.
:::

::: info HTML ana bilgisayar fare düğmeleri
HTML ana bilgisayar köprüsüne `mouse-settings` ve `set-mouse-bindings` eklenir;
`AcExHtmlHostState.settings` içinde `mouseBindings` bulunur. Kısmi güncellemeler
hemen uygulanır ve belirtilmeyen eylemler korunur. Ortaya çıkan tam eşleme sonraki
oturumlara yalnızca `persist: true` iken kaydedilir (varsayılan `false`).
`zoom: null` sürükleyerek yakınlaştırmayı temizler; `zoom` atlamak mevcut atamayı
korur. select / orbit ile çakışmıyorsa yakınlaştırma düğmesi kabul edilir (pan ile
paylaşılabilir). `mouse-settings` `awaiting-user` döndürür; iletişim kutusu açıkken
yeniden açmak veya `set-mouse-bindings` çağırmak `busy` döndürür. Ayrıntılar için
[HTML görüntüleyici ana bilgisayar köprüsü](./html-viewer-host-bridge#4-komut-katalogu) bölümüne bakın.
:::

::: info Yapılandırılabilir 3B dokunmatik gezinme
`AcApSettings.touchNavigation3d`, serbest yörünge (3B) açıkken tek ve iki parmak jestlerini yapılandırır. Varsayılan `{ oneFinger: 'rotate', twoFinger: 'dolly-pan' }` olarak kalır (önceki sabit eşleme). 2B / yörünge dışı dokunma değişmez (`ONE=PAN`, `TWO=DOLLY_PAN`). Tam bir `AcApSettings` nesnesi oluşturan kod `touchNavigation3d` eklemelidir (ör. `touchNavigation3d: acapDefaultTouchNavigation3d()`); `Partial<AcApSettings>` kullananlar değişmez. HTML ana bilgisayar köprüsüne `set-touch-navigation-3d` ve `settings.touchNavigation3d` eklenir (yalnızca çalışma zamanı; 3B gezinme dışa aktarılmadıysa `unsupported`). Ayrıntılar için [HTML görüntüleyici ana bilgisayar köprüsü](./html-viewer-host-bridge#4-komut-katalogu) ve [İşlemler](../guide/operations#3d-orbit-touch) bölümlerine bakın.
:::

## 1.8.8: HTML ana bilgisayar 3B yörünge kamera denetimi

::: info HTML ana bilgisayar 3B yörünge kamera denetimi
Ana bilgisayar köprüsüne yörünge modunda `{ position, target, zoom }` kullanan
`set-camera` eklenir ve yörünge kamera raporlarına 16 elemanlı sütun öncelikli
`worldToClip` görünüm-projeksiyon matrisi dahil edilir. Bu, köprü sürüm 1 ile
uyumlu eklemedir. `pan` ve `fit-bounds` 2B ile sınırlı kalır.
[HTML görüntüleyici ana bilgisayar köprüsü](./html-viewer-host-bridge#camera-reporting) bölümüne bakın.
:::

## 1.8.7: HTML ana bilgisayar 2B kamera denetimleri

::: info HTML ana bilgisayar 2B kamera denetimleri
Ana bilgisayar köprüsüne `set-camera`, `pan`, `fit-bounds` komutları ve `AcExHtmlHostState` içinde `features` alanı eklenir. Kamera merkezleri etkin yerleşim çizim birimlerini kullanır; `zoom` birim başına piksel değil görünüm ölçeğidir. `pan` farkları CSS pikselidir; pozitif değerler çizim içeriğini sağa / aşağı taşır. `fit-bounds.margin` varsayılanı `0.9`, aralığı `0.1–1` olur. Komutlar geometrinin hazır olmasını gerektirir ve yörüngede `unsupported` döndürür. Köprü sürümü 1 olarak kalır. [HTML görüntüleyici ana bilgisayar köprüsü](./html-viewer-host-bridge#4-komut-katalogu) bölümüne bakın.
:::

::: info HTML noktaya göre yakınlaştırma
Köprüye `{ type: 'zoom-at', factor, cssX, cssY }` eklenir. Etkin 2B görünümü
yakınlaştırırken CSS pikseli çapası altındaki çizim noktasını sabit tutar.
`factor` sonlu ve pozitif, çapa da tuval içinde olmalıdır. `zoom` kamera
denetim aralığına kısıtlanır; yörüngede `unsupported` döner.
`state.features` listesine `zoom-at` eklenir. Köprü sürümü 1 olarak kalır.
[HTML görüntüleyici ana bilgisayar köprüsü](./html-viewer-host-bridge#4-komut-katalogu) bölümüne bakın.
:::

::: info İsteğe bağlı HTML ana bilgisayar kamera raporlaması
`{ type: 'set-camera-reporting', enabled: true }`, etkin yerleşim kamera
durumunu, CSS pikseli görünüm alanı boyutlarını ve device-pixel ratio değerini,
ayrıca 2B `worldToCss` afin dönüşümünü ve `pixelsPerUnit` bilgisini taşıyan
`camera` iletilerini açar. Etkinleştirildiğinde hemen, kamera / yerleşim /
görünüm alanı değişiklikleri çizildikten sonra kare başına en fazla bir ileti
gönderilir; yinelenen değerler bastırılır. Varsayılan olarak kapalıdır ve
kapalıyken dönüşüm hesabı yapılmaz.
Köprü sürümü 1 olarak kalır.
[HTML görüntüleyici ana bilgisayar köprüsü](./html-viewer-host-bridge#camera-reporting) bölümüne bakın.
:::

## 1.8.5: Katı çevrimdışı yazı tipleri ve ana bilgisayar imleç koordinatları

::: info HTML dışa aktarıcı için katı çevrimdışı yazı tipi modu
`AcExHtmlExporterOptions.fontsMode` (varsayılan `'default'`) artık `'strict-offline'` değerini kabul eder. Bu mod `fontsDir` gerektirir, hiçbir uzak yazı tipi isteği yapmaz (GitHub raw katalog yedeği dahil) ve çizimin ihtiyaç duyduğu yazı tipleri eksikse ya da okunamıyorsa hatayı günlüğe yazıp devam etmek yerine `AcExHtmlFontError` fırlatır; ilgili yazı tiplerini `missingFonts` / `unreadableFonts` ile listeler. Mevcut davranışı korumak için seçeneği belirtmeyin. Dışa aktarıcı yazı tiplerini paketlemez; `fontsDir` değerini kendi yazı tipi kitaplığınıza yönlendirin. Bkz. [Kendi Barındırılan Yazı Tipleri ve Şablonlar](./self-hosted-fonts-and-templates#headless-html-exporter).
:::

::: info HTML ana bilgisayar köprüsünde imleç koordinatları
Güvenilen ana bilgisayarlar `{ type: 'set-cursor-reporting', enabled: true }` göndererek işaretçinin çizim koordinatlarını `{ x, y, z }` olarak taşıyan `cursor` iletileri alabilir; işaretçi tuvalin dışındaysa değer `null` olur. Özellik varsayılan olarak kapalıdır, animasyon karesi başına en fazla bir ileti gönderir ve dokunmatik işaretçileri yok sayar. `x` / `y` etkin yerleşimin uzayındadır (model uzayında WCS, kağıt uzayı yerleşiminde kağıt uzayı birimleri); `z` 2B'de `0`, derinlik seçilmeyen 3B yörüngede `null` değerindedir. Bkz. [HTML Görüntüleyici Ana Bilgisayar Köprüsü](./html-viewer-host-bridge#cursor-coordinates).
:::

## 1.8.4: Canlı görüntüleyici açma yaşam döngüsü

::: info Canlı görüntüleyici belge-okuma olayı ve açma ilişkilendirmesi
`AcApDocManager.events.documentRead`, başarılı bir okuma veya kurtarılabilir kısmi okuma sonrasında ve okuma sonrası düzen kurulumu öncesinde tetiklenir. `recoveredPartialContent` işareti kurtarılan içeriği tam başarılı okumadan ayırır. `documentToBeOpened`, `documentRead` ve ilgili `documentActivated` yükleri bir `operationId` içerir; `open-file-progress` ise ilerleme denetleyicisinin geçerli kimliğini taşır. İlerleme, işlem belirteciyle değil veritabanına göre filtrelenir; bu nedenle aynı veritabanını yeniden kullanan eşzamanlı açma işlemleri kesin olarak ilişkilendirilemez. `documentRead` tek başına sahne hazır veya açma başarısız sinyali değildir; bunlar için `initialSceneReady` / `openFailed` / `openCancelled` kullanın. Açma yolları `operationId` değerini `documentToBeOpened` sırasında yakalar ve aynı değeri karşılık gelen `documentRead` / `documentActivated` içinde yeniden kullanır; böylece sonraki örtüşen bir `reset()` daha önceki açmanın ilişkilendirmesini yeniden etiketleyemez. Dönen yükleyici simgesinin görünürlüğünden başarı ya da hazır olma sonucu çıkarmayın.
:::

::: info Canlı görüntüleyici ilk sahne yaşam döngüsü
Hostlar `AcApDocManager.events` üzerindeki `initialSceneReady`, `openFailed` ve `openCancelled` olaylarını dinleyip `operationId` ile `documentToBeOpened` olayına bağlayabilir. Hazır olayı, ilk düzen onarımı ve çerçeveleme, dönüşüm ve ertelenmiş geometri işlerinin bitmesi ve başarılı bir düzen çiziminden sonra gelir. Tarayıcıda gösterimi, diğer düzenleri, eşzamansız dokuları veya tam doğruluğu garanti etmez. `recoveredPartialContent` başarısız okumadan kurtarılan içeriği; `partialGeometry` algılanan nesne dönüşümü veya ertelenmiş geometri hatalarını belirtir. İkinci işaretin `false` olması tüm nesnelerin desteklendiğini garanti etmez.

Açma yönteminin Promise sonucu, eskisi gibi sahne hazır olmadan okuma sonucunu döndürür. Çakışan URL, dosya ve yeni belge açma işlemleri, önceki ilk sahne hazır olana, başarısız olana veya iptal edilene kadar sıraya alınır. Hostun yükleme katmanı altında görüntüleyiciyi çizilebilir ve sıfır olmayan boyutta tutun: genişlik/yükseklik 0’da kalan bir tuval, kısa bir süre sonra `openFailed` (`phase: 'timeout'`) ile başarısız olur; böylece kuyruktaki sonraki açmalar tam hazır olma zaman aşımı boyunca bloke olmaz. `openFailed.phase` okuma, kurulum, çizim ve zaman aşımı hatalarını; `openCancelled.reason` ise yerine geçme, kapatma, kaldırma veya görünüm değişikliğini ayırır. Yeni bir oturumda içerik kurtarılmışsa okuma sonucu `false` olsa bile oturum açık kalır.
:::

::: info Metinler açılıştan sonra arka planda yüklenebilir
`AcApOpenDatabaseOptions`, `textLoading: 'blocking' | 'background'` seçeneğini (tür `AcApTextLoadingMode`) kazanır. `'blocking'` önceki davranışı korur ve `AcApDocManager`, CLI ve dışa aktarma yolları için varsayılandır. `'background'` ile açılış katmanı, çizgi geometrisi sahneye girer girmez gizlenir ve metinler ardından gelir; yeni olay veri yolu olayı `open-text-loading` önce `{ loading: true, operationId }`, sonra `{ loading: false, operationId }` bildirir (`documentToBeOpened` ile aynı açılış kimliği). **`MlCadViewer` artık varsayılan olarak `textLoading: 'background'` kullanır** ve durum çubuğunda "Metinler yükleniyor" gösterir; eski katmanı korumak için `text-loading="blocking"` geçirin. `progressiveRendering` açıksa yok sayılır. `initialSceneReady` ve açılış kuyruğu hâlâ ertelenmiş metni bekler; yalnızca katman / durum çubuğu erken etkileşime açılır. Metinler ayrıca artık tüm hazır yazı tipi grubunu beklemez, yalnızca metin stillerinin gerçekten kullandığı yazı tiplerini (ve metin bunların kapsamadığı karakterler içeriyorsa yedek yazı tiplerini) bekler. Katman gizlendikten hemen sonra sahneyi okuyan kod bunun yerine `open-text-loading` `{ loading: false }` veya `AcTrView2d.waitUntilIdle()` beklemelidir.
:::

## 1.8.3: Seçenekler, PICKBOX ve varsayılan gezinme kalitesi

::: info İsteğe bağlı markasız dosya açma ilerlemesi
`AcApDocManagerOptions.openFileProgressShowBrand` (varsayılan **`true`**), dosya açma ilerleme katmanında mlightcad logosunun gösterilip gösterilmeyeceğini denetler. Beyaz etiketli hostlar için `false` yapın. Genel meşgul göstergesi değişmez.
:::

::: info Basit UI dil seçicisini sınırlama
`AcUiSimpleUiOptions.localeChoices`, çeviri kataloglarını kaldırmadan veya `AcApI18n.setCurrentLocale` öğesini engellemeden yerleşik dil menüsünü sınırlamanızı sağlar (ör. `simpleUi: { localeChoices: ['en', 'ja'] }`). Atlanırsa yedi yerelin tümü kalır. Geçersiz listeler (boş, yinelenen veya bilinmeyen kodlar) chrome normalizasyonu / `start` sırasında hata fırlatır.
:::

::: info HTML ana bilgisayar görüntüleyici denetimleri ve canlı kısayol eylemleri
HTML ana bilgisayar köprüsü eklemeli `set-orbit`, `set-chrome`, `set-background` komutlarını, `in`/`out` için isteğe bağlı `zoom.step` değerini ve `orbit`, `chrome`, `settings.backgroundColor`, `settings.backgroundOverride` durum alanlarını ekler. Mevcut ana bilgisayarlar çalışmaya devam eder; yörünge, bağımsız arayüz veya RGB arka plan gerektiğinde yeni alanları bağlayın. `toggle-background` doğal düzen rengini değiştirmeye devam eder; RGB geçersiz kılma varken rengi yerinde tersine çevirir. Ayrıntılar için [HTML görüntüleyici ana bilgisayar köprüsü](./html-viewer-host-bridge#4-komut-katalogu) bölümüne bakın.

Canlı gömmeler, `@mlightcad/cad-simple-viewer` içindeki `acapGetShortCutActionState`, `acapRunShortCutAction` ve `acapSubscribeShortCutActionState` ile yerel çubuğu göstermeden kısayol araç çubuğuyla aynı geri al / yinele / sil eylemlerini sürmeye olanak tanır. Silme hâlâ seçili işaretleme/ölçüm katmanlarını tercih eder ve aynı çağrıda CAD varlık silmeyi kuyruğa almaz.
:::

::: info HTML görüntüleyici ana bilgisayar yaşam döngüsü sinyalleri
Güvenilen ana bilgisayar gömmeleri artık başlangıç, erişim kapıları, komut hazırlığı, ilk boyanan sahne ve yükleme hataları için ek `lifecycle` `postMessage` olayları alır (`@mlightcad/cad-html-core` içindeki `AcExHtmlHostLifecycleState`). `hello` geçerli yaşam döngüsünü yeniden oynatır. Sahne hazırlığı diğer düzenleri, OSNAP’i veya zaman uyumsuz dokuları beklemez. iframe’i kaplamanızın altında boyutlu tutun. Mevcut `ready` / komut trafiği değişmez. Bkz. [HTML Görüntüleyici Ana Bilgisayar Köprüsü](./html-viewer-host-bridge#lifecycle-stages).
:::

::: info İsteğe bağlı HTML 3B gezinme
HTML dışa aktarma **`enable3DNavigation`** (varsayılan **`false`**) kazanır. true olduğunda çevrimdışı görüntüleyici 2B’den model alanı yörüngesine geçebilir ve paylaşılan ViewCube/pusulayı kullanır; dosya yine 2B açılır. `AcApHtmlExportOptions` / HTML dışa aktarıcı, `chtml` iletişim kutusunun Görüntüleme sekmesi veya görüntüleyici modundan sonraki yeni `-chtml` Yes/No istemi ile ayarlayın. `-chtml` istemlerine yanıt veren `.scr` betiklerini güncelleyin (`Measure`/`View` sonrasına `No` veya `Yes` ekleyin) — paketlenen CLI örnekleri zaten `No` içerir. Bayrağı atlamak eski yalnızca-2B HTML’yi korur.
:::

::: info İsteğe bağlı HTML görüntüleyici ana bilgisayar köprüsü
Dışa aktarılan çevrimdışı HTML görüntüleyiciler, üst uygulamaya gömmek için origin doğrulamalı bir `postMessage` köprüsüne katılabilir. `AcApHtmlExportOptions` / HTML dışa aktarıcısına `hostBridge: { parentOrigin }` geçirin (yalnızca kesin `http:` / `https:` origin). Tek başına dışa aktarımda seçeneği atlayın; davranış önceki gibi kalır. Ana bilgisayar başarılı bağlantıdan sonra yerleşik çevrimdışı araç çubuğunu gizlemek için `?toolbar=host` ekleyebilir. Bkz. [HTML Görüntüleyici Ana Bilgisayar Köprüsü](./html-viewer-host-bridge).
:::

::: info PDF kağıt Layout çizimi ve model alanı Smart sığdırma
Kağıt alanı PDF sayfaları, sayfa ayarında **kağıt boyutu** varsa AutoCAD Plot Area = Layout gibi işlenir (MediaBox `plotPaperSize`’tan, 1:1 kağıt birimleri, orijin layout `(0,0)`). `LAYOUT.plotsettings` içe aktaran `@mlightcad/libredwg-web` / `@mlightcad/libredwg-converter` gerekir. Kağıt boyutu yoksa kümelenmiş çizilebilir kapsam kullanılır (başlık bloklarını kırpan eski 1,5× görünüm penceresi INSERT süzgeci kaldırıldı).

`AcExPdfExportOptions.modelSpaceFit` artık `'display' | 'extents' | 'smart'`. **`'extents'`** gerçek geometrik birleşimdir (AutoCAD Extents). **`'smart'`** eski aykırı küme davranışıdır ve **varsayılandır** (yanlış adlandırılmış eski varsayılan `'extents'` yerine geçer). Eski `'extents'` adı altında kümeye güveniyorsanız açıkça `'smart'` geçin.
:::

::: info Write modunda Auto, ekran dışı kayıtlı model görünümlerinden geri düşer
`openViewMode` **atlanıp** Write modu Saved’e çözümlendiğinde (demodaki **Auto**), model alanı VPORT `*ACTIVE` dönüştürülmüş çizim sınırlarının **tamamen dışında**ysa geometri hazır olduktan sonra bu sınırlara yeniden çerçevelenir. `openViewMode: AcApOpenViewMode.Saved` açıkça verilirse ekran dışı olsa bile kayıtlı görünüm korunur. Read/Review varsayılanları (Extents) değişmez. Bkz. [Simple CAD Viewer’ı entegre etme](./integrate-simple-cad-viewer.md#viewer-options).
:::

::: info `PICKBOX` AutoCAD yükseklik anlamıyla hizalanır
Bu değişikliği içeren sürümden itibaren (eşleşen `@mlightcad/data-model` gerekir) `PICKBOX`, AutoCAD ile aynı anlamda nesne seçim hedefinin **tam yüksekliğidir** (piksel); yarı boyut değildir. Varsayılan **10**’dan AutoCAD’in **3**’üne değişir (aralık **0–50**). Seçenekler iletişim kutusu önizlemesi, artı imleç seçim kutusu ve seçim isabet yarıçapı (`selectionBoxSize` = `PICKBOX / 2`) bu değeri izler. Eski yarı boyut yorumuyla büyük bir `PICKBOX` kaydettiyseniz yükseltmeden sonra yeniden ayarlayın.
:::

::: info Kaydırma/yörüngenin varsayılanı tam ayrıntıdır
Bu değişikliği içeren sürümden itibaren **`AcApSettings.navigationQuality`** varsayılanı **`quality`**’dir (önceden `performance`); böylece orta düğmeyle kaydırırken tüm ayrıntılar korunur. Performans / Dengeli, hareket sırasında sırasıyla 6 / 3 pikselden küçük nesneleri gizlemeye devam eder. Seçenekler → Görüntü ile durum çubuğu Orbit menüsü aynı üç kademeli denetimi paylaşır.

Eski her zaman sadeleştirme varsayılanına bağlı ana bilgisayarlar:

- `AcApSettingManager.instance` öğesine ilk erişimden önce `configure({ defaults: { navigationQuality: 'performance' } })` çağırın.
- Önizleme derlemesindeki `isNavigationLodEnabled` kullanımını kaldırın; kayıtlı değerler yüklemede temizlenir.
  :::

::: info Yapılandırılabilir fare atamaları
Bu sürüm ayrıca `AcApSettings.mouseBindings` ayarını ekler. Yerleşik hareketler önceki denetimleri korur. Tam bir `AcApSettings` nesnesi oluşturan kod `mouseBindings` eklemelidir; örneğin `mouseBindings: acapDefaultMouseBindings()`. `Partial<AcApSettings>` kullanan kodun değişmesi gerekmez. Ana bilgisayarlar kısmi varsayılanları `configure` öğesine vermeden önce `acapResolveMouseBindings` ile doğrulayabilir. Kaydedilmiş fare tercihleri ana bilgisayar varsayılanlarından önceliklidir; iletişim kutusunda yerleşik varsayılanlar geri yüklenip kaydedildiğinde bunlar kullanıcı tercihi olur.
:::

## 1.8.2: Gezinme ve UCS tercihleri

Bu sürüm `AcApSettings.navigationQuality` tercihini ve `AcApSettingManager.configure({ defaults })` ile ana bilgisayar varsayılanlarını ekler. Mevcut ana bilgisayarlar için geçiş gerekmez: yerleşik varsayılanlar otomatik uygulanır, kullanıcı tercihleri ana bilgisayar varsayılanlarına öncelik verir ve `AcTrView2d` içindeki yeni serbest yörünge yöntemleri eklemelidir. Ana bilgisayar varsayılanlarını `AcApSettingManager.instance` öğesine ilk erişimden önce yapılandırın. Sonraki varsayılan değişikliği için yukarıdaki **Kaydırma/yörüngenin varsayılanı tam ayrıntıdır** notuna da bakın.

::: info Ayar taşıma
Eski mantıksal `navigationPerformance` ayarı otomatik olarak `navigationQuality` ayarına taşınır (`true` → `'performance'`, `false` → `'quality'`) ve kullanımdan kaldırılan `ucsIconVisible` / `ucsIconOpacity` anahtarları kaldırılır. Kullanıcıların `localStorage` verisini elle temizlemesi gerekmez.
:::

::: info ViewCube gezinme, UCS gösterimi ve arayüz komutları
Bu sürüm AutoCAD tarzı ViewCube 3D gezinme (26 tıklanabilir yüz / kenar / köşe, sürükleyerek yörünge, SW izometrik görünüme dönüş) ekler, `AcTrView2d` içine `canOrbit`, `isFreeOrbit` ve `setFreeOrbitEnabled` gibi artımlı API'ler ekler ve görünüm eğikken UCS simgesinde Z eksenini gösterir.

`@mlightcad/cad-simple-viewer` ayrıca `COMMANDLINE` / `COMMANDLINEHIDE`, `RIBBON` / `RIBBONCLOSE` ve `SHORTCUTTOOLBAR` / `SHORTCUTTOOLBARHIDE` komutlarını kaydeder ve salt okunur `RIBBONSTATE` sistem değişkenini ekler (her zaman `isShowRibbon` ile senkron tutulur).

`isShowShortCutToolbar` artık yalnızca el tipi cihazlarda, `isShowViewCubeCompass` ise yalnızca masaüstü tarayıcılarda geçerlidir; ikisi de görüntü alanı genişliği yerine cihaz türüne göre değerlendirilir. Mevcut host'ların taşınması gerekmez.
:::

## 1.8.1: Görsel stiller ve gölgeleme

::: info `SHADEMODE` / `VSCURRENT`
Bu sürüm `SHADEMODE` (takma ad `SHADE`) ve `VSCURRENT` (takma ad `VS`) komutlarını kaydeder; alt ağ çizimini `2Dwireframe` / `3Dwireframe` / `Gouraud` arasında değiştirir ve `@mlightcad/cad-simple-viewer` içine `AcApVisualStyleService` ile `ACAP_MESH_VISUAL_STYLE_PRESETS` ekler. Görsel stil çizimin `ACAD_VISUALSTYLE` sözlüğüne ve etkin görüntü alanının `renderMode` değerine yazılır ve DXF üzerinden gidiş-dönüş yapar.

Tarama arka plan rengi `HPBACKGROUNDCOLOR` artık görüntüleyici, PDF ve HTML dışa aktarımında korunur. Bu sürümde host API'sinde kırıcı değişiklik yoktur; `data-model` / `libredwg-converter` / `libredwg-web` birlikte `1.16.9` / `3.16.9` / `0.9.6` sürümlerine yükseltilir.
:::

## 1.8.0: Eklenti arayüzü, PDF içe/dışa aktarma, gruplar ve diziler

::: info Eklenti arayüzü `AcApUiRegistry` üzerinden gelir
Bu değişikliği içeren sürümden itibaren, bir eklentiye ait şerit grupları, Dosya → Dışa Aktar satırları, basit UI araç çubuğu düğmeleri ve palet sekmeleri o eklentinin `/register` modülü tarafından **`AcApUiRegistry`** ile bildirilir. Barındıran yalnızca kayıtlı olanı çizer. Kurulu olmayan paket arayüz eklemez.

Geçiş:

- `@mlightcad/cad-editor` artık aracı, model ayarları, betik, PDF, HTML veya SVG düğmelerini kendisi tutmaz. `@mlightcad/cad-pdf-plugin/register`, `@mlightcad/cad-html-plugin/register` ve `@mlightcad/cad-svg-plugin/register` paketlerini, aracı / LLM / betik / PaddleOCR gibi dinamik `import()` ile yükler. Düzenleyiciyi paketlerken bu belirteçleri external bırakın.
- `store.features` bayrakları (`agentPlugin`, `llmPlugin`, `paddleOcrPlugin`, `scriptPlugin`) kaldırıldı.
- Eklenti `/register` içinden `AcApUiRegistry.register` çağırır: şerit grupları, `file.export` menü satırları, palet `mount` işlevi ve yerel dizgiler. Düğme `/register` çalışır çalışmaz görünür. Ağır modül komutta yüklenir.
- Basit UI dışa aktarma menüsünü ve ek araç çubuğu düğmelerini aynı kayıttan kurar. Elle yazılmış aracı ve betik düğmelerini kaldırın.
- `setAgentPaletteOpener` ve `setCadScriptPaletteOpener`, kayıt palet kimliklerini açmayan barındıranlar için durur. `cad-editor` ve basit UI bu kimlikleri kendisi açar.
- `chtml` ve `cpdf`, `cad-html-plugin` ile `cad-pdf-plugin` içindeki çerçevesiz iletişim kutularını açar. Tarayıcıda bu komutları `/register` kaydeder; onayda eklenti `-chtml` / `-cpdf` ile yüklenir. Arayüzsüz ana bilgisayarlar `dialog: false` geçirir, böylece `chtml` ve `cpdf` komut satırı istemi olarak kalır. Vue iletişim kutuları `MlExportHtmlDlg` / `MlExportPdfDlg` ve düzenleyicideki komut sınıfları kaldırıldı.
  :::

::: info Basit UI `cad-simple-viewer` içine alındı
Bu değişikliği içeren sürümden itibaren **`@mlightcad/cad-simple-ui-plugin` kaldırıldı**. Araç çubuğu, dock sekmeleri ve varsayılan `AcApPaletteHost` artık **`@mlightcad/cad-simple-viewer`** içindedir. `simpleUi` (varsayılan açık); `cad-editor` / CLI için `simpleUi: false`. `@mlightcad/cad-simple-viewer/find` alt yolu kaldırıldı; bulma API’lerini `@mlightcad/cad-simple-viewer` üzerinden import edin. `/simple-ui` ve `/find` alt yolları kaldırıldı.
:::

::: info Dock paneli chrome’u `cad-simple-viewer`’a taşındı
Düz DOM **dock paneli chrome’u** (`AcUiDockPanel`) **`@mlightcad/cad-simple-viewer`** içindedir. Yerleşik simple UI bu dock’a sekme içeriğini (katmanlar / bul / inceleme / ölçümler) monte eder ve `AcApPaletteHost` kaydeder; `cad-editor` Vue araç paleti host’unu kaydeder.

Geçiş:

- `AcUiDockPanel` vb. `@mlightcad/cad-simple-viewer`’dan import edin.
- i18n anahtarları **`main.dockPanel.*`** altındadır.
- Host yokken `AcApPaletteService.open` gerçek `AcUiDockPanel` kullanır (sağ dock / telefon sheet).
- Adlandırılmış sekmeler: `AcApPaletteService.openNamedTab` / `ACAP_PALETTE_NAMED_TAB` — **kayıtlı host gerekir** (adlandırılmış sekmeler için dock yedek yolu yok). Hostlanan `HTMLElement` panelleri hâlâ `AcApPaletteService.open` kullanır.
  :::

::: info Yerel PaddleOCR (`@mlightcad/cad-paddleocr-plugin`)
Bu değişikliği içeren sürümden itibaren konak uygulamalar, parçalanmış PDF metnini tarayıcıda OCR etmek için **`@mlightcad/cad-paddleocr-plugin`** kurabilir (`pdftext` / PDF içe aktarma OCR). `AcApTextRecognitionService` içinde `paddleocr` tanıyıcısını kaydeder; Wasm ve ONNX modelleri yalnızca ilk OCR isteğinde yüklenir. PDF içe aktarma «Patlatılmış metni tanı» listesi her _kullanılabilir_ OCR seçeneğini gösterir: yerel PaddleOCR ve yapılandırılmış her görüntü destekli LLM **modeli** (ör. `kkidc — model-id`); sağlayıcı başına tek satır değil.

Geçiş:

- `@mlightcad/cad-paddleocr-plugin` kurun ve `registerLazyLlmPlugin` **öncesinde** `registerLazyPaddleOcrPlugin` çağırın; okunamayan satırlar görüntü LLM’ine düşer. Paket kuruluysa `@mlightcad/cad-editor` bunu kendisi yapar.
- ONNX Runtime Web wasm dosyalarını aynı kökenden sunun (demolar `./vendor/onnxruntime/` kullanır) ve `wasmPaths` geçin.
- Belirli bir tanıyıcının kayıtlı olup olmadığını `AcApTextRecognitionService.has(id)` ile kontrol edebilirsiniz (ör. `paddleocr` varken LLM’in «OCR yapılandırılmadı» ipucunu atlayın).

```ts
import { registerLazyPaddleOcrPlugin } from '@mlightcad/cad-paddleocr-plugin/register'
import { registerLazyLlmPlugin } from '@mlightcad/cad-llm-plugin/register'

registerLazyPaddleOcrPlugin(pluginManager, {
  wasmPaths: './vendor/onnxruntime/'
})
registerLazyLlmPlugin(pluginManager)
```

:::

::: info Paylaşılan yapay zekâ modeli ayarları (`@mlightcad/cad-llm-plugin`)
Bu değişikliği içeren sürümden itibaren LLM sağlayıcı ayarları `@mlightcad/cad-agent-plugin` paketinden yeni **`@mlightcad/cad-llm-plugin`** paketine taşınır; böylece CAD Ajanı ve `pdftext` metin tanıma (OCR) aynı yapılandırmayı paylaşır. Yeni paket **LLMSETTINGS** komutunu ve UI çatısından bağımsız bir ayar iletişim kutusunu (`@mlightcad/cad-editor` içindeki AI şerit sekmesinden de açılır) ekler; `@mlightcad/cad-simple-viewer` ise herhangi bir özelliğin iletişim kutusunu açabilmesi veya görüntü destekli bir modelin yapılandırılıp yapılandırılmadığını denetleyebilmesi için `AcApLlmSettingsService` ekler.

Ana uygulamaları taşıma:

- `@mlightcad/cad-llm-plugin` paketini kurun (artık `@mlightcad/cad-agent-plugin` için bir peer bağımlılığıdır) ve `registerLazyAgentPlugin` yanında `registerLazyLlmPlugin` çağırın. Paket kuruluysa `@mlightcad/cad-editor` bunu kendisi yapar.
- `registerLazyAgentPlugin` artık bir metin tanıyıcı kaydetmez. Tanıyıcının kimliği artık `cad-llm` (önceden `cad-agent`) ve `registerLazyLlmPlugin` tarafından kaydedilir. `acapAgentRecognizeText` / `cleanRecognizedText` artık `@mlightcad/cad-llm-plugin` içindeki `acapLlmRecognizeText` / `acapLlmCleanRecognizedText` adlarını taşır.
- Ajan panelindeki gömülü ayar kartının yerini iletişim kutusu alır; dişli düğmesi LLMSETTINGS komutunu açar.
- Kaydedilmiş ayarlar korunur: `localStorage` anahtarı `cad-agent-plugin.llm-config` değişmedi.
- Kullanılan model yalnızca metin destekliyorsa OCR, yapılandırılmış ilk görüntü destekli modeli kullanır.

```ts
import { registerLazyAgentPlugin } from '@mlightcad/cad-agent-plugin/register'
import { registerLazyLlmPlugin } from '@mlightcad/cad-llm-plugin/register'

registerLazyLlmPlugin(pluginManager)
registerLazyAgentPlugin(pluginManager)
```

:::

::: info PDF içe aktarma: `ipdf` artık `PDFIMPORT` / `-PDFIMPORT`
Bu değişikliği içeren sürümden (1.8.0) itibaren `@mlightcad/cad-pdf-plugin` içindeki PDF içe aktarma komutu AutoCAD'deki adları kullanır:

- **PDFIMPORT**, dosya seçildikten sonra bir **PDF İçe Aktar** iletişim kutusu (`AcUiPdfImportDialog`) açar: önizlemeli sayfa, ekleme noktası (X/Y veya ekranda), ölçek ve mod (Çizimi kurtar / PDF görünümünü koru).
- **-PDFIMPORT**, `ipdf` komutunun komut satırı istemlerini (sayfa, **Ölçek** ve **Mod** seçenekli ekleme noktası) korur. Sınıfı `AcApImportPdfPromptCmd`'dir.

Geçiş: `ipdf` artık yok. `executeCommand('ipdf')` çalıştırıp istemleri yanıtlayan betikler `-pdfimport` kullanmalıdır; kendi şeridini çizen ana uygulamalar `pdfimport` kullanmalıdır (cad-editor şerit öğesi kimliği artık `cmd-pdfimport`). Komut açıklamaları `command.ACAD.ipdf` yerine `command.ACAD.pdfimport` / `command.ACAD.-pdfimport`, istem metinleri `jig.ipdf` yerine `jig.pdfimport` altındadır (iletişim kutusu metinleri `jig.pdfimport.dialog` altında). `AcApPdfImportConvertor.importFromFilePicker` artık iletişim kutusunu gösterir; `importFromCommandLine` istem akışıdır.
:::

::: info Akıllı Bloklar: Ara ve Dönüştür (`BSEARCH`)
Bu değişikliği içeren sürümden itibaren `@mlightcad/cad-simple-viewer` **-BSEARCH** komutunu kaydeder; `@mlightcad/cad-editor` araç paletinde Ara ve Dönüştür sekmesi (bulunan örneklerin listesi) ve Bloğa Dönüştür iletişim kutusuyla **BSEARCH** (diğer adı `BCONVERT`) ekler (şeritte Ekle ve AI sekmeleri).

Şekil eşleştirme `@mlightcad/cad-pdf-plugin` paketinden `@mlightcad/cad-simple-viewer` paketine taşındı. İçe aktarmaları taşıyın:

| `@mlightcad/cad-pdf-plugin` (kullanımdan kalktı)                           | `@mlightcad/cad-simple-viewer`                                                   |
| -------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| `findPdfShapeMatches`                                                      | `acedFindShapeMatches`                                                           |
| `applyPdfAffine`                                                           | `acedApplyAffine2d`                                                              |
| `pdfEntityToFeature`                                                       | `acedEntityToShapeFeature(entity, id, { matchLayer: false })`                    |
| `PdfMatchFeature` / `PdfAffine` / `PdfShapeMatch` / `PdfShapeMatchOptions` | `AcEdShapeFeature` / `AcEdAffine2d` / `AcEdShapeMatch` / `AcEdShapeMatchOptions` |

Eski adlar kullanımdan kalkmış diğer adlar olarak çalışmaya devam eder. Metin `kind` alanından `label` alanına taşındı. `@mlightcad/cad-pdf-plugin` içindeki `pdfblock` komutu kaldırıldı; bunun yerine `BSEARCH` / `-BSEARCH` kullanın (PDF içe aktardıktan sonra katman eşleştirmeyi kapatın — PDF katmanları renge göredir).
:::

::: info AutoCAD grupları (`GROUP` / `PICKSTYLE` / `GROUPDISPLAYMODE`)
Bu değişikliği içeren sürümden itibaren `@mlightcad/cad-simple-viewer` **GROUP**, **-GROUP**, **UNGROUP** ve **GROUPEDIT** komutlarını kaydeder; `PICKSTYLE` `1` veya `3` iken seçimi genişletir; seçilebilir gruplar için `GROUPDISPLAYMODE` tutamaçlarını uygular. `@mlightcad/cad-editor` **CLASSICGROUP** (Nesne Gruplama iletişim kutusu) ve Giriş → Gruplar şerit panelini ekler.

`PICKSTYLE` (0–3, varsayılan `1`) ve `GROUPDISPLAYMODE` (0–2, varsayılan `2`) sistem değişkenlerini kaydeden `@mlightcad/data-model` gerekir. İlişkili tarama ortak seçimi (`PICKSTYLE` 2/3), `AcDbHatch` üzerindeki tarama ↔ sınır soft-pointer’larını (DXF 97/330) genişletir.
:::

::: info İlişkili tarama soft-pointer’ları (DXF 71 / 97 / 330)
Bu değişikliği içeren sürümden itibaren `@mlightcad/data-model`, `AcDbHatch` üzerinde yol başına kaynak sınır id’lerini (`pathSourceIds` / `setPathSourceIds`) saklar, DXF grup **71** / **97** / **330** ile gidiş-dönüş yapar ve bağlı sınır değişince `AcDbDatabase.hatchAssociationIndex` ile döngüleri yeniden oluşturur (son kaynak silinince ilişkisizleştirir). `AcApHatchCmd` seçili sınırlardan ilişkili tarama oluştururken kaynak id’lerini ekler; kaynak eşlemesi olmayan nokta seçimi ilişkisiz kalır.
:::

::: info İlişkisel diziler (`ARRAY` / `ARRAYRECT` / `ARRAYPOLAR` / `ARRAYPATH` / `ARRAYEDIT` / `ARRAYCLOSE`)
Bu değişikliği içeren sürümden itibaren `@mlightcad/data-model`, `object/assoc/` altında ObjectARX tarzı bir ilişkisel çerçeve ekler (`AcDbAssocNetwork`, `AcDbAssocAction`, `AcDbAssocDependency`, `AcDbAssocArrayActionBody`, dikdörtgen / kutupsal / yol parametreleri). İlişkisel diziler hâlâ anonim bir `*U` bloğunun `AcDbBlockReference`’ı olarak çizilir; eylem gövdesi parametreleri sahiplenir ve değerlendirmede öğe dönüşümlerini yeniden oluşturur.

`@mlightcad/cad-simple-viewer` **ARRAY**, **-ARRAY**, **ARRAYRECT**, **ARRAYPOLAR**, **ARRAYPATH**, **ARRAYEDIT** ve **ARRAYCLOSE** komutlarını kaydeder (takma ad `AR` → `ARRAY`). Varsayılanlar: **`ARRAYASSOCIATIVITY`** (`0` / `1`, varsayılan `1`), **`ARRAYTYPE`** (`0` dikdörtgen / `1` yol / `2` kutupsal, varsayılan `0`), salt okunur **`ARRAYEDITSTATE`** (`0` / `1`, varsayılan `0`; host `setArrayEditState` kullanır). ARRAYEDIT Source uygulanana kadar ARRAYCLOSE dizi düzenleme durumunda olmadığını bildirir. İlişkisel dizide EXPLODE bağımsız yaprak varlıklar üretir ve eylem grafiğini kaldırır; dizi tutamaçları sütun / satır / öğe sayısını ayarlar. `@mlightcad/cad-editor` Giriş → Değiştir’e **Dizi** açılır menüsü (dikdörtgen / kutupsal / yol) ekler.

Ana bilgisayar geçişi:

- `@mlightcad/data-model`’i (ve DWG açıyorsanız `libredwg-converter`’ı) `@mlightcad/cad-simple-viewer` / `@mlightcad/cad-editor` ile birlikte yükseltin — görüntüleyici yazma komutlarının sonunda `AcDbAssocManager.evaluateTopLevelNetwork` çağırır.
- Yeni genel API’ler: `AcDbAssocArray.createArray` / `AcDbAssocArrayActionBody.createInstance`, `acdbAllocateAnonymousUserBlockName` ve `AcDbCurve` üzerindeki `getPointAtDist` / `getFirstDeriv`.
- **DWG notu:** LibreDWG henüz ilişkisel nesneleri gidiş-dönüş yapamayabilir; DWG’den açılan bir dizi eylem gövdesi olmadan düz INSERT gibi görünebilir. DWG içe aktarma genişletilene kadar ilişkisel dizi kalıcılığı için DXF’yi tercih edin.
  :::

::: info `cad.view.capturePreview` seçim önizlemesi
Bu değişikliği içeren sürümden itibaren `CadSession.capturePreview` tek bir `longSide` sayısı yerine bir seçenek nesnesi alır:

```ts
capturePreview?(options?: {
  longSide?: number
  selection?: boolean
}): Promise<CaptureDrawingPreviewResult>
```

Betikte `cad.view.capturePreview({ longSide?, selection? })` kullanın. `cad.selection.replace(ids)` sonrasında `selection: true` geçmek, seçili nesneleri ENTPREVIEW ile aynı batch önizleme yolundan çıkarır (sahne sınırlarıyla çerçeveleme; veritabanı `geometricExtents` değil) ve PNG’yi araç sonucuna ekler. Boş seçim `reason: 'no-selection'` döner. Görüntüleyici olmayan `createDatabaseSession` önizlemeleri atlamaya devam eder.
:::

::: info `cad.view.capturePreview` katman önizlemesi
Bu değişikliği içeren sürümden itibaren `CadCapturePreviewOptions` içine `layers?: string | string[]`, `CaptureDrawingPreviewFailure` içine `'no-layers'` eklenir:

```ts
cad.view.capturePreview({ layers: ['WALL', 'DOOR'], longSide: 1024 })
```

Yalnızca bu katmanlardaki model alanı geometrisi çizilir (INSERT yalnızca bu katmanlardaki parçalarıyla katkıda bulunur) ve görüntü tüm çizim yerine katmanların birleşik sınırlarına göre kadrajlanır. Katman adları büyük/küçük harf duyarsızdır; bilinmeyen adlar komut dosyası çalışırken hata fırlatır; `layers`, `selection: true` ile birlikte kullanılamaz. `normalizeCadCapturePreviewOptions` artık `NormalizedCadCapturePreviewOptions` döndürür (`layers` yinelenmeyen bir `string[]`). Özel `CadSession.capturePreview` uygulamaları `options.layers` değerini işlemeli ya da `reason: 'no-layers'` döndürmelidir. Görüntüleyici uygulaması yeni `AcApEntityPreviewConvertor.captureLayers(layerNames, longSide)` işlevini kullanır.
:::

::: info Hafif dosya açma giriş ekranı girişi
**1.8.0** sürümünden itibaren `@mlightcad/cad-simple-viewer`, açılış sayfaları için DocManager’sız bir alt yol sunar. **`acuiCreateFileOpenSession`** (tembel `createDocManager` + otomatik açma / `attachSourcesTo`) tercih edin. Çizimleri kendiniz açtığınızda (ör. Vue `MlCadViewer`) `AcUiFileOpenLanding` kullanın:

```ts
import { acuiCreateFileOpenSession } from '@mlightcad/cad-simple-viewer/file-open-panel'
```

Ana sayfa / dosya seçicide kullanın; tam görüntüleyici bir çizim açılana kadar tembel kalsın. Vue düzenleyici karşılığı, `MlCadViewer` mount etmeden i18n için `@mlightcad/cad-editor/locale` yoludur.

Tam anlatım: [Dosya Açma Paneli](./file-open-panel). Bulut kaynağı sözleşmeleri: [Veri Kaynağı Eklentisi](./data-source-plugin).
:::

::: warning Paket adı değişti: `@mlightcad/cad-viewer` → `@mlightcad/cad-editor`
**1.8.0** sürümünden itibaren, adının gerçek işlevini yansıtması için `@mlightcad/cad-viewer` paketinin adı `@mlightcad/cad-editor` olarak değiştirildi.

- **Eski paket artık güncellenmiyor.** `@mlightcad/cad-viewer` 1.7.x'te kalır ve registry'de bundan sonra yeni sürümü yayınlanmaz; bu nedenle `pnpm add @mlightcad/cad-viewer@1.8.0` 404 hatası verir. Bu, projenin durdurulduğu anlamına gelmez — yalnızca yeni adı kullanın.
- **API'de hiçbir değişiklik yok.** Yalnızca paket adı ve üretilen dosya adları değişti; `MlCadViewer`, `i18n` ve diğer dışa aktarımlar ile kullanımları aynıdır.
- **Adı, diğer paketlerle aynı sürüme geçerken bir defada değiştirin:**

```diff
  {
    "dependencies": {
-     "@mlightcad/cad-viewer": "1.7.8",
+     "@mlightcad/cad-editor": "1.8.0",
      "@mlightcad/cad-simple-viewer": "1.8.0"
    }
  }
```

```diff
- import { MlCadViewer, i18n } from '@mlightcad/cad-viewer'
+ import { MlCadViewer, i18n } from '@mlightcad/cad-editor'
```

CDN dosyalarını sürüme göre sabitliyorsanız (jsDelivr, unpkg, …) dosya adlarını da güncelleyin:

```diff
- https://cdn.jsdelivr.net/npm/@mlightcad/cad-viewer@1.7.8/dist/cad-viewer.js
- https://cdn.jsdelivr.net/npm/@mlightcad/cad-viewer@1.7.8/dist/cad-viewer.css
+ https://cdn.jsdelivr.net/npm/@mlightcad/cad-editor@1.8.0/dist/cad-editor.js
+ https://cdn.jsdelivr.net/npm/@mlightcad/cad-editor@1.8.0/dist/cad-editor.css
```

::: tip Depo adı değişmedi
GitHub deposu artık [`mlightcad/mlightcad`](https://github.com/mlightcad/mlightcad) (eski adı `mlightcad/cad-viewer`). Canlı CAD Editor demosu yolu `/mlightcad/cad-editor/` (eski `/mlightcad/cad-viewer/` yönlendirilir). 1.8.0’da yalnızca **npm paket adı** değişti; bu kılavuzdaki depo ve issue bağlantıları güncel depo URL’sini kullanır.
:::
:::

::: warning HTML dışa aktarma genel API’si yeniden adlandırıldı (`AcExHtml` / `acexHtml`)
**1.8.0** sürümünden itibaren `@mlightcad/cad-html-core` (`@mlightcad/cad-html-plugin` tarafından yeniden dışa aktarılır) genel türleri ve işlevleri, monorepodaki diğer katmanlarla aynı adlandırma kuralına uyarak `AcExHtml*` (türler) ve `acexHtml*` (işlevler) katman öneklerini kullanır.

Davranış değişmez; yalnızca sembol adları değişir. 1.7.x’ten yükseltirken import’ları güncelleyin:

```diff
  import {
-   type AcExSnapshot,
-   buildAcExPackage,
-   zipAcExPackageFiles,
-   unzipAcExPackageFiles,
-   packHtml,
-   packHtmlPackage
+   type AcExHtmlSnapshot,
+   acexHtmlBuildPackage,
+   acexHtmlZipPackageFiles,
+   acexHtmlUnzipPackageFiles,
+   acexHtmlPackHtml,
+   acexHtmlPackHtmlPackage
  } from '@mlightcad/cad-html-plugin'
```

Diğer HTML-core yardımcıları da aynı şekilde yeniden adlandırıldı (örneğin `captureAcExSavedViewExtents` → `acexHtmlCaptureSavedViewExtents`, `buildOsnapCatalog` → `acexHtmlBuildOsnapCatalog`). `AcApHtmlConvertor` ile `chtml` / `-chtml` gibi komut düzeyindeki API’ler etkilenmez. Geliştirme kılavuzlarındaki yeni adlar **1.8.0+** içindir; 1.7.x’te eski sembolleri kullanmaya devam edin.
:::

::: tip Betik host’u: gerçek ölçü varlıkları oluşturun (`drawDim*`)
**1.8.0-preview.2** sonrasındaki sürümden itibaren `@mlightcad/cad-script-core` içindeki `cad.edit.transaction` ölçü varlıkları oluşturabilir (önceden yalnızca anlık görüntü okunurdu):

- `drawDimAligned`, `drawDimLinear`, `drawDimDiameter`, `drawDimRadius`
- `drawDimAngular`, `drawDimArc`, `drawDimOrdinate`

Agent / betikler ölçüleri çizgi, ok ve metinle taklit etmemeli; bu API’leri kullanmalıdır. Çap/yarıçap `center` + `radius` kabul eder, böylece çember anlık görüntüsü doğrudan verilebilir. Ayrıntılar: [Betik API](../guide/script/api.md).
:::

::: tip Betik hostu: blok başına özet `cad.blocks` üzerinde
Bu değişikliği içeren sürümden itibaren `cad.blocks` her blok için `entityCount` / `typeCounts` meta verisi verir; tam `entities` dizisi gömmez. Sayımlarda bu alanları veya `count(pred)` kullanın. Anlık görüntüler `where` / `inBlock(id, pred)` ile — tüm uzay anlık görüntüsü ~500’de `too_many_matches` ile durur. `where` / `count` / `inBox` yalnızca model ve kağıt alanını tarar.
:::

::: info SVG File → Open
**1.8.0** sürümünden itibaren `.svg` dosyaları normal File → Open / `openDocument` / `openUrl` ile çizim olarak açılabilir. Dönüştürme yeni [`@mlightcad/cad-svg-converter`](https://github.com/mlightcad/mlightcad/tree/main/packages/cad-svg-converter) paketindedir (yalnızca `@mlightcad/data-model`). `cad-editor` içindeki `initializeCadViewer` otomatik kaydeder; yalnızca `cad-simple-viewer` kullanıyorsanız başlangıçta bir kez `registerSvgConverter()` çağırın. Dışa aktarma hâlâ `cad-svg-plugin` içindeki `csvg`dir.
:::

::: info HTML/PDF dışa aktarma varsayılan olarak boş yerleşimleri atlar
Bu değişikliği içeren sürümden itibaren HTML ve PDF dışa aktarmaya **`exportEmptyLayouts`** (varsayılan **`false`**) eklenir. Yalnızca AutoCAD’in varsayılan `*Paper_Space` görüntü penceresini içeren kağıt alanı yerleşimleri, seçenek `true` yapılmadıkça atlanır. Yerleşimler dışa aktarılırken model alanı her zaman korunur.

Geçiş: Çıktıda boş kağıt sekmeleri istiyorsanız `exportEmptyLayouts: true` geçin (dışa aktarma iletişim kutusu anahtarı, `-chtml` / `-cpdf` istemi, betik `cad.file.saveHtml` / `savePdf` veya dışa aktarıcı CLI’deki `--export-empty-layouts`).
:::

::: info PDF dışa aktarma paylaşılan çekirdeğe ayrıldı (tarayıcı + Node)
**1.8.0** sürümünden itibaren PDF dışa aktarma, HTML dışa aktarma ile aynı katmanlamayı kullanır. Paylaşılan mantık `@mlightcad/cad-pdf-core` içindedir (seçenek modeli ve database → PDF hattı; `cad-simple-viewer` / DOM’a **bağımlı değildir**). Bunu iki ön uç kullanır:

| Paket                         | Rol                                                                             |
| ----------------------------- | ------------------------------------------------------------------------------- |
| `@mlightcad/cad-pdf-plugin`   | Tarayıcıda `cpdf` / `-cpdf` / `pdfimport` (ve Vue dışa aktarma iletişim kutusu) |
| `@mlightcad/cad-pdf-exporter` | Node’da başsız DXF/DWG → PDF — **tarayıcı gerekmez**                            |

**Tarayıcı entegratörleri — büyük ölçüde aynı.** `cpdf` / `-cpdf` / `pdfimport`, `AcApPdfConvertor`, `AcApPdfExportOptions` ve `resolveAcApPdfExportOptions` kullanmaya devam edin. Yeni peer `@mlightcad/cad-pdf-core`’u eklentiyle aynı sürümde ekleyin.

**Kullanıcıyı etkileyen API / davranış farkları:**

- Yeni seçenek `colorMode: 'color' | 'monochrome'` (varsayılan `'color'`). `cpdf` iletişim kutusunda, `-cpdf`’nin **son** isteminde (`Color` / `Monochrome`) ve `AcApPdfExportOptions` üzerinde kullanılabilir. Mevcut `-cpdf` betikleri, metin modu yanıtından sonra bu istemi yanıtlamalıdır (veya varsayılan için boş satır).
- Tarayıcısız sunucu / CI: Playwright ile `cpdf` çalıştırmak yerine `@mlightcad/cad-pdf-exporter` (`exportFileToPdf`, `convertDatabaseToPdf`) kullanın.

```ts
// Tarayıcı (adlar değişmedi)
import {
  AcApPdfConvertor,
  resolveAcApPdfExportOptions
} from '@mlightcad/cad-pdf-plugin'

await new AcApPdfConvertor().convert(
  context,
  resolveAcApPdfExportOptions({ colorMode: 'monochrome' })
)

// Node, tarayıcı yok
import { exportFileToPdf } from '@mlightcad/cad-pdf-exporter'

await exportFileToPdf('drawing.dwg', 'drawing.pdf', {
  colorMode: 'monochrome'
})
```

Paylaşılan hattı doğrudan çağıran ileri düzey kullanım için `@mlightcad/cad-pdf-core` içindeki `acexPdfExportDatabase` / `acexPdfResolveExportOptions`’a bakın. Yazı tipleri, yerleşimler ve metin modu ayrıntıları paket README’lerindedir.
:::
