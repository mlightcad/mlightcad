---
title: '제품 프로필'
---

# 제품 프로필

**프로필**은 뷰어 구성을 이름으로 묶은 세트입니다. 호스트는 `viewer`, `gis`, `editor` 중 하나를 고른 뒤 마음에 들지 않는 필드만 덮어씁니다. `profile`을 생략하면 오늘의 패키지 기본값이 유지되므로 기존 연동은 그대로 동작합니다.

이는 제품 수준 프리셋으로, 생성 옵션, 열기 기본값, 설정 기본값, simple UI 셸, 명령 집합, 캔버스 배경을 포함합니다. CLI의 `--open-profile export|viewer`와는 **다릅니다**. 후자는 열기 성능과 내보내기 스위치만 묶습니다.

## 내장 프로필

| | `viewer` | `gis` | `editor` |
| --- | --- | --- | --- |
| 열기 모드 | `Read` | `Read` | `Write` |
| 문자 / 점진 렌더 | 백그라운드 문자, 점진 렌더 켜짐 | viewer와 동일 | 백그라운드 문자 |
| 명령 | 보기 / 측정 / 도면층 / 찾기 / 내보내기 | viewer와 동일 | 모든 명령 |
| 명령행 / 리본 기본값 | 숨김 | 숨김 | 표시 |
| 모형 / 배치 배경 | 둘 다 검정(`0x000000`) | 밝은 참조색(`0xffffff`) | AutoCAD: 모형 검정, 배치 흰색 |
| Clear alpha | `1`(불투명) | `0`(투명 오버레이) | `1` |
| 용지 | 숨김(`displayPaperBackground: false`) | 숨김(`displayPaperBackground: false`) | 표시 |
| simple-viewer 셸 | 축소된 도구 모음 | 도크를 열고 도면층 중심 도구 모음 | 오늘의 simple UI |

`viewer`와 `gis`는 그리기 / 수정 / `QNEW` 명령을 등록하지 않습니다. `OPEN`, `ZOOM`, 측정, 도면층 명령은 유지됩니다.

둘 다 `displayPaperBackground: false`를 설정하므로 배치 공간은 모형 공간과 같은 전체 캔버스 배경을 쓰고, 회색 바깥 영역과 용지는 그리지 않습니다. 호스트는 `settings: { displayPaperBackground: true }`로 AutoCAD 용지를 다시 켤 수 있습니다.

`gis`는 CAD 선형을 지도 위에 겹치기 위한 것입니다. RGB는 ACI 7 참조색입니다(밝은 참조에서는 흰색 객체가 검정으로 그려집니다). Clear alpha가 `0`이면 열기와 배치 전환 뒤에도 WebGL 캔버스가 투명하게 유지됩니다. 이 프로필은 투영이나 지리 참조를 추가하지 않습니다.

`cad-editor`는 항상 Vue 셸을 유지합니다(`simpleUi: false`). `profile="viewer"` 또는 `profile="gis"`를 선택해도 열기 모드, 설정, 명령, 배경은 바뀝니다.

`cad-editor-demo`는 `editor` 프로필로 시작하고 `MlCadViewer`에 `profile="editor"`를 넘깁니다. `cad-simple-viewer-demo`는 `viewer` 프로필로 시작하고 `AcApDocManager.createInstance`에 `profile: 'viewer'`를 넘깁니다. 둘 다 호스트 전용 셸, 워커, 랜딩 열기 옵션은 그대로 덮어씁니다.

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

호스트 필드가 프로필보다 우선합니다. `simpleUi` 같은 중첩 객체는 병합되고, `simpleUi: false`는 프로필 셸 전체를 대체합니다. `toolbar.items` 배열은 이어 붙이지 않고 통째로 바꿉니다.

내장 프로필에서 사용자 구성을 파생할 수 있습니다.

```typescript
profile: acapMergeProfile(acapGetProfile('gis'), {
  background: { alpha: 1 },
  settings: { isShowEntityInfo: true }
})
```

`AcApDocManager.instance.profile`은 해석된 묶음입니다. 프로필을 선택하지 않으면 `profileCommandSet`은 `'all'`입니다.

배포 필드(`container`, 크기, Worker, `baseUrl`, 플러그인)는 호스트 호출에 남고 내장 프로필에 들어가지 않습니다.

## cad-editor

```vue
<MlCadViewer profile="viewer" :url="drawingUrl" />
```

명시한 props가 계속 우선합니다. `<MlCadViewer profile="viewer" :mode="AcEdOpenMode.Write" />`는 쓰기 권한으로 열지만, 호스트가 `commands`를 덮어쓰지 않으면 명령 집합은 프로필을 따릅니다. `profile`을 생략하면 오늘의 편집기 기본값(`Write`, 메인 스레드 그리기, 백그라운드 문자, 흰 배치)을 유지합니다.

## 설정 계층

뒤 계층이 이깁니다.

1. 내장 기본값
2. 프로필 `settings`
3. 호스트 `AcApSettingManager.configure({ defaults })`
4. 호스트 `createInstance({ settings })`
5. 사용자 `localStorage`
6. 세션 재정의(`persist: false`)

프로필을 적용한 뒤에도 저장된 사용자 기본 설정이 명령행을 보이거나 숨길 수 있습니다. 데모는 각자의 `storageKey`를 계속 사용해야 합니다.

## 헤드리스와 CLI

CLI, MCP, 헤드리스 내보내기를 **`viewer` 프로필 기본값으로 두지 마세요**. 호스트가 명시하지 않는 한 이 경로는 오늘의 열기 및 내보내기 기본값을 유지합니다.
