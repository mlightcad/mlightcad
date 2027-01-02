---
title: 'Ürün Profilleri'
---

# Ürün Profilleri

**Profil**, adlandırılmış bir görüntüleyici yapılandırma paketidir. Konak `viewer`, `gis` veya `editor` seçer, ardından beğenmediği alanları geçersiz kılar. `profile` verilmezse bugünkü paket varsayılanları korunur; mevcut tümleştirmeler değişmeden çalışır.

Bu, oluşturma seçeneklerini, açma varsayılanlarını, ayar varsayılanlarını, simple UI kabuğunu, komut kümesini ve tuval arka planlarını kapsayan ürün düzeyinde bir ön ayardır. CLI'deki `--open-profile export|viewer` bayrağıyla **aynı şey değildir**; o bayrak yalnızca açılış performansı ve dışa aktarma anahtarlarını paketler.

## Yerleşik profiller

| | `viewer` | `gis` | `editor` |
| --- | --- | --- | --- |
| Açma kipi | `Read` | `Read` | `Write` |
| Metin / aşamalı | arka planda metin, aşamalı açık | viewer ile aynı | arka planda metin |
| Komutlar | görüntüleme / ölçü / katman / bul / dışa aktar | viewer ile aynı | tüm komutlar |
| Komut satırı / şerit varsayılanı | gizli | gizli | görünür |
| Model / kağıt arka planı | ikisi de siyah (`0x000000`) | açık referans (`0xffffff`) | AutoCAD: model siyah, kağıt beyaz |
| Clear alpha | `1` (opak) | `0` (saydam kaplama) | `1` |
| Kağıt sayfası | gizlenir (`displayPaperBackground: false`) | gizlenir (`displayPaperBackground: false`) | gösterilir |
| simple-viewer kabuğu | sadeleştirilmiş araç çubuğu | yuva açık, katman odaklı araç çubuğu | bugünkü simple UI |

`viewer` ve `gis`, çizim / değiştirme / `QNEW` komutlarını kaydetmez. `OPEN`, `ZOOM`, ölçü ve katman komutları kalır.

İkisi de `displayPaperBackground: false` ayarlar; böylece kağıt alanı model alanı ile aynı tam tuval arka planını kullanır, gri dış alan ve kağıt sayfası çizilmez. Konaklar `settings: { displayPaperBackground: true }` ile AutoCAD kağıt sayfasını yeniden açabilir.

`gis`, CAD çizgilerini bir haritanın üzerine bindirmek içindir. RGB değerleri ACI 7 referans renkleridir (açık referans, beyaz nesneleri siyah çizer). Clear alpha `0` olduğunda WebGL tuvali açılış ve yerleşim değişiminden sonra da saydam kalır. Profil izdüşüm veya coğrafi referans eklemez.

`cad-editor` her zaman Vue kabuğunu korur (`simpleUi: false`). `profile="viewer"` veya `profile="gis"` seçmek yine açma kipini, ayarları, komutları ve arka planları değiştirir.

`cad-editor-demo`, `editor` profilinden başlar ve `MlCadViewer` bileşenine `profile="editor"` verir. `cad-simple-viewer-demo`, `viewer` profilinden başlar ve `AcApDocManager.createInstance` çağrısına `profile: 'viewer'` verir. İkisi de konağa özgü kabuğu, worker'ları ve açılış sayfası açma seçeneklerini geçersiz kılmaya devam eder.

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

Konak alanları profilin üzerindedir. `simpleUi` gibi iç içe nesneler birleşir; `simpleUi: false` profil kabuğunun tamamını değiştirir. `toolbar.items` dizileri birleştirilmez, yer değiştirir.

Yerleşik bir profilden özel bir profil türetin:

```typescript
profile: acapMergeProfile(acapGetProfile('gis'), {
  background: { alpha: 1 },
  settings: { isShowEntityInfo: true }
})
```

`AcApDocManager.instance.profile` çözümlenmiş pakettir. Profil seçilmediyse `profileCommandSet` değeri `'all'` olur.

Dağıtım alanları (`container`, boyut, worker, `baseUrl`, eklentiler) konak çağrısında kalır ve yerleşik profile girmez.

## cad-editor

```vue
<MlCadViewer profile="viewer" :url="drawingUrl" />
```

Açıkça verilen prop'lar yine kazanır. `<MlCadViewer profile="viewer" :mode="AcEdOpenMode.Write" />` yazma erişimiyle açılır; konak `commands` değerini geçersiz kılmadıkça komut kümesi profile uyar. `profile` verilmezse bugünkü düzenleyici varsayılanları korunur (`Write`, ana iş parçacığında çizim, arka planda metin, beyaz kağıt).

## Ayar katmanları

Sonraki katman kazanır:

1. Yerleşik varsayılanlar
2. Profil `settings`
3. Konak `AcApSettingManager.configure({ defaults })`
4. Konak `createInstance({ settings })`
5. Kullanıcı `localStorage`
6. Oturum geçersiz kılmaları (`persist: false`)

Profil uygulandıktan sonra kayıtlı bir kullanıcı tercihi komut satırını hâlâ gösterebilir veya gizleyebilir. Demolar kendi `storageKey` değerlerini kullanmaya devam etmelidir.

## Başsız ve CLI

CLI, MCP veya başsız dışa aktarıcıları **varsayılan olarak `viewer` profiline almayın**. Konak açıkça istemedikçe bu yollar bugünkü açma ve dışa aktarma varsayılanlarını korur.
