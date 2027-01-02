---
title: 'ملفات تعريف المنتج'
---

# ملفات تعريف المنتج

**ملف التعريف** هو حزمة مسمّاة من إعدادات العارض. يختار المضيف `viewer` أو `gis` أو `editor` ثم يتجاوز أي حقل لا يناسبه. إغفال `profile` يُبقي القيم الافتراضية الحالية للحزمة، فتظل عمليات التكامل القائمة كما هي.

هذه إعدادات مسبقة على مستوى المنتج تشمل خيارات الإنشاء وافتراضيات الفتح وافتراضيات الإعدادات وهيكل simple UI ومجموعة الأوامر وخلفيات اللوحة. وهي **ليست** علم CLI ‏`--open-profile export|viewer` الذي يحزم فقط أداء الفتح ومفاتيح التصدير.

## ملفات التعريف المدمجة

| | `viewer` | `gis` | `editor` |
| --- | --- | --- | --- |
| وضع الفتح | `Read` | `Read` | `Write` |
| النص / التدريجي | نص في الخلفية، والتدريجي مفعّل | مثل viewer | نص في الخلفية |
| الأوامر | عرض / قياس / طبقة / بحث / تصدير | مثل viewer | كل الأوامر |
| افتراضي سطر الأوامر / الشريط | مخفي | مخفي | ظاهر |
| خلفية النموذج / الورق | كلاهما أسود (`0x000000`) | مرجع فاتح (`0xffffff`) | AutoCAD: النموذج أسود والورق أبيض |
| Clear alpha | `1` (معتم) | `0` (تراكب شفاف) | `1` |
| ورقة الرسم | مخفية (`displayPaperBackground: false`) | مخفية (`displayPaperBackground: false`) | ظاهرة |
| هيكل simple-viewer | شريط أدوات مختصر | الرصيف مفتوح وشريط يركّز على الطبقات | simple UI الحالي |

لا يسجّل `viewer` و`gis` أوامر الرسم / التعديل / `QNEW`. تبقى أوامر `OPEN` و`ZOOM` والقياس والطبقات متاحة.

يضبط كلاهما أيضًا `displayPaperBackground: false`، فيستخدم فراغ الورق نفس خلفية اللوحة الكاملة لفراغ النموذج، ولا يُرسم الإطار الرمادي ولا ورقة الرسم. يمكن للمضيف إعادة ورقة AutoCAD عبر `settings: { displayPaperBackground: true }`.

`gis` مخصّص لتراكب خطوط CAD فوق خريطة. قيم RGB هي ألوان مرجع ACI 7 (المرجع الفاتح يرسم الكيانات البيضاء بالأسود). عندما تكون clear alpha تساوي `0` تبقى لوحة WebGL شفافة بعد الفتح وتبديل التخطيط. لا يضيف ملف التعريف إسقاطًا أو إسنادًا جغرافيًا.

يحتفظ `cad-editor` دائمًا بهيكل Vue ‏(`simpleUi: false`). اختيار `profile="viewer"` أو `profile="gis"` ما زال يغيّر وضع الفتح والإعدادات والأوامر والخلفيات.

يبدأ `cad-editor-demo` من ملف `editor` ويمرّر القيمة `profile="editor"` إلى `MlCadViewer`. ويبدأ `cad-simple-viewer-demo` من ملف `viewer` ويمرّر القيمة `profile: 'viewer'` إلى `AcApDocManager.createInstance`. ويظل كلاهما يتجاوز الهيكل وعمّال التشغيل وخيارات الفتح الخاصة بالمضيف في صفحة البداية.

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

حقول المضيف تتقدّم على ملف التعريف. تُدمج الكائنات المتداخلة مثل `simpleUi`؛ وتستبدل `simpleUi: false` هيكل ملف التعريف بالكامل. مصفوفات `toolbar.items` تُستبدل ولا تُسلسَل.

اشتق ملف تعريف مخصّصًا من ملف مدمج:

```typescript
profile: acapMergeProfile(acapGetProfile('gis'), {
  background: { alpha: 1 },
  settings: { isShowEntityInfo: true }
})
```

`AcApDocManager.instance.profile` هي الحزمة المحلولة. تكون `profileCommandSet` قيمتها `'all'` عندما لا يُختار ملف تعريف.

تبقى حقول النشر (`container` والحجم والعمّال و`baseUrl` والإضافات) في استدعاء المضيف ولا تدخل ملف التعريف المدمج.

## cad-editor

```vue
<MlCadViewer profile="viewer" :url="drawingUrl" />
```

الخصائص الصريحة ما زالت تتقدّم. `<MlCadViewer profile="viewer" :mode="AcEdOpenMode.Write" />` يفتح بصلاحية الكتابة، لكن مجموعة الأوامر تبقى تابعة لملف التعريف ما لم يتجاوز المضيف `commands`. إغفال `profile` يُبقي افتراضيات المحرّر الحالية (`Write` والرسم على الخيط الرئيسي ونص الخلفية والورق الأبيض).

## طبقات الإعدادات

الطبقة اللاحقة تفوز:

1. الافتراضيات المدمجة
2. `settings` لملف التعريف
3. `AcApSettingManager.configure({ defaults })` لدى المضيف
4. `createInstance({ settings })` لدى المضيف
5. `localStorage` للمستخدم
6. تجاوزات الجلسة (`persist: false`)

يمكن لتفضيل مستخدم محفوظ أن يُظهر سطر الأوامر أو يخفيه بعد تطبيق ملف التعريف. يجب أن تواصل العروض التجريبية استخدام `storageKey` الخاص بها.

## بلا واجهة وCLI

**لا** تجعل CLI أو MCP أو المصدّرات بلا واجهة تستخدم ملف `viewer` افتراضيًا. تُبقي هذه المسارات افتراضيات الفتح والتصدير الحالية ما لم يطلب المضيف ملف تعريف صراحة.
