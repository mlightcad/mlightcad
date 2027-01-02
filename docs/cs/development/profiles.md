---
title: 'Produktové profily'
---

# Produktové profily

**Profil** je pojmenovaný balík konfigurace prohlížeče. Hostitel zvolí `viewer`, `gis` nebo `editor` a poté přepíše pole, která mu nevyhovují. Vynechání `profile` zachová dnešní výchozí hodnoty balíčku, takže stávající integrace zůstanou beze změny.

Jde o předvolbu na úrovni produktu, která pokrývá volby konstrukce, výchozí otevírání, výchozí nastavení, simple UI prostředí, sadu příkazů a pozadí plátna. **Není** to přepínač CLI `--open-profile export|viewer`, který pouze sbalí výkon při otevírání a přepínače exportu.

## Vestavěné profily

| | `viewer` | `gis` | `editor` |
| --- | --- | --- | --- |
| Režim otevření | `Read` | `Read` | `Write` |
| Text / progresivní | text na pozadí, progresivní zapnuto | stejné jako viewer | text na pozadí |
| Příkazy | prohlížení / měření / hladina / hledání / export | stejné jako viewer | všechny příkazy |
| Výchozí příkazový řádek / pás | skrytý | skrytý | zobrazený |
| Pozadí modelu / výkresu | obojí černé (`0x000000`) | světlá reference (`0xffffff`) | AutoCAD: model černý, výkres bílý |
| Clear alpha | `1` (neprůhledné) | `0` (průhledné překrytí) | `1` |
| List výkresu | skrytý (`displayPaperBackground: false`) | skrytý (`displayPaperBackground: false`) | zobrazen |
| Prostředí simple-viewer | zúžený panel nástrojů | dok otevřený, panel zaměřený na hladiny | dnešní simple UI |

`viewer` a `gis` neregistrují příkazy kreslení / úprav / `QNEW`. `OPEN`, `ZOOM`, měření a příkazy hladin zůstávají dostupné.

Oba také nastaví `displayPaperBackground: false`, takže výkresový prostor používá stejné celoplátnové pozadí jako modelový prostor a šedý okraj ani list výkresu se nekreslí. Hostitelé mohou list AutoCAD znovu zapnout pomocí `settings: { displayPaperBackground: true }`.

`gis` slouží k překrytí CAD čar přes mapu. Hodnoty RGB jsou referenční barvy ACI 7 (světlá reference kreslí bílé entity černě). Clear alpha `0` udrží WebGL plátno průhledné i po otevření a přepnutí rozvržení. Profil nepřidává projekci ani georeferencování.

`cad-editor` vždy ponechá Vue prostředí (`simpleUi: false`). Volba `profile="viewer"` nebo `profile="gis"` stále změní režim otevření, nastavení, příkazy a pozadí.

`cad-editor-demo` startuje z profilu `editor` a předá `MlCadViewer` hodnotu `profile="editor"`. `cad-simple-viewer-demo` startuje z profilu `viewer` a předá `AcApDocManager.createInstance` hodnotu `profile: 'viewer'`. Obě dál přepisují hostitelské prostředí, workery a volby otevření na úvodní stránce.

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

Pole hostitele mají přednost před profilem. Vnořené objekty jako `simpleUi` se slučují; `simpleUi: false` nahradí celé prostředí profilu. Pole `toolbar.items` se nahrazují, nespojují.

Odvoďte vlastní profil z vestavěného:

```typescript
profile: acapMergeProfile(acapGetProfile('gis'), {
  background: { alpha: 1 },
  settings: { isShowEntityInfo: true }
})
```

`AcApDocManager.instance.profile` je vyřešený balík. `profileCommandSet` je `'all'`, pokud nebyl zvolen žádný profil.

Nasazovací pole (`container`, velikost, workery, `baseUrl`, pluginy) zůstávají ve volání hostitele a nejsou součástí vestavěného profilu.

## cad-editor

```vue
<MlCadViewer profile="viewer" :url="drawingUrl" />
```

Explicitní props mají stále přednost. `<MlCadViewer profile="viewer" :mode="AcEdOpenMode.Write" />` otevře výkres s právem zápisu, ale sada příkazů dál sleduje profil, dokud hostitel nepřepíše `commands`. Vynechání `profile` zachová dnešní výchozí hodnoty editoru (`Write`, kreslení v hlavním vlákně, text na pozadí, bílý výkres).

## Vrstvy nastavení

Pozdější vrstva vyhraje:

1. Vestavěné výchozí hodnoty
2. `settings` profilu
3. Hostitelské `AcApSettingManager.configure({ defaults })`
4. Hostitelské `createInstance({ settings })`
5. Uživatelské `localStorage`
6. Přepsání relace (`persist: false`)

Uložená uživatelská předvolba může příkazový řádek stále skrýt nebo zobrazit i po použití profilu. Dema by měla dál používat vlastní `storageKey`.

## Headless a CLI

**Nenastavujte** CLI, MCP ani headless exportéry ve výchozím stavu na profil `viewer`. Tyto cesty zachovají dnešní výchozí otevírání a export, dokud hostitel profil výslovně nevyžádá.
