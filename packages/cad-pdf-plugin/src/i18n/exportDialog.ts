import type { AcApLocale } from '@mlightcad/cad-simple-viewer'

/** Dialog copy for the pdf export dialog, one record per locale. */
export const pdfExportDialogCopy: Record<AcApLocale, Record<string, string>> = {
  en: {
    title: 'Export to PDF',
    modelSpace: 'Model space',
    modelSpaceDisplay: 'Display',
    modelSpaceDisplayHint: 'Export what is currently shown in the viewport',
    modelSpaceExtents: 'Extents',
    modelSpaceExtentsHint:
      'Export the extents of all objects in the current space',
    modelSpaceSmart: 'Smart',
    modelSpaceSmartHint:
      'Model space only: export the primary drawing area, ignoring far outliers',
    paperSpace: 'Paper space',
    exportLayouts: 'Export layouts',
    exportLayoutsHint:
      'Add each paper-space layout as a PDF page using its plot settings (AutoCAD Layout)',
    exportEmptyLayouts: 'Export empty layouts',
    exportEmptyLayoutsHint:
      'Include paper-space layouts that have no drawing content as blank PDF pages',
    text: 'Text',
    textModeText: 'Text objects',
    textModeTextHint:
      'Keep text selectable/searchable and shrink the file (SHX text stays vector)',
    textModeVector: 'Vector outlines',
    textModeVectorHint:
      'Convert text to lines and fills, matching the screen, but the file is larger',
    color: 'Color',
    colorModeColor: 'Color',
    colorModeColorHint: 'Keep the drawing colors as shown on screen',
    colorModeMonochrome: 'Monochrome',
    colorModeMonochromeHint:
      'White paper with black lines and text; filled areas print in grey',
    plotAreaSection: 'Plot area',
    paperSpaceLayout: 'Layout sheet',
    paperSpaceLayoutHint: 'Plot the white sheet area of each layout at 1:1',
    paperSpaceExtents: 'Paper extents',
    paperSpaceExtentsHint:
      'Fit all paper-space objects onto the page-setup paper',
    orientationSection: 'Drawing orientation',
    orientationDefault: 'Default',
    orientationDefaultHint: 'Use the orientation from each page setup',
    orientationLandscape: 'Landscape',
    orientationPortrait: 'Portrait',
    orientationTurnHint:
      'Pages that do not match are turned. Paper-space content turns with its page; model-space content stays upright',
    layoutsSection: 'Layouts',
    outputSection: 'Output options',
    yes: 'Yes',
    no: 'No'
  },
  zh: {
    title: '导出为 PDF',
    modelSpace: '模型空间',
    modelSpaceDisplay: '显示',
    modelSpaceDisplayHint: '导出当前视口中显示的内容',
    modelSpaceExtents: '范围',
    modelSpaceExtentsHint: '导出当前空间中所有对象的范围',
    modelSpaceSmart: '智能',
    modelSpaceSmartHint: '仅作用于模型空间：过滤离群几何，导出主要图形区域',
    paperSpace: '图纸空间',
    exportLayouts: '导出布局',
    exportLayoutsHint:
      '按各布局的打印设置（AutoCAD 布局出图）将图纸空间导出为额外 PDF 页面',
    exportEmptyLayouts: '导出空布局',
    exportEmptyLayoutsHint:
      '将没有任何图形内容的图纸空间布局导出为空白 PDF 页面',
    text: '文字',
    textModeText: '文字对象',
    textModeTextHint:
      '文字保留为可选中/可搜索的文字对象，文件显著减小（SHX 文字仍按矢量输出）',
    textModeVector: '矢量轮廓',
    textModeVectorHint: '文字转换为线条和填充，与屏幕显示一致，但文件较大',
    color: '颜色',
    colorModeColor: '彩色',
    colorModeColorHint: '保留图纸中的实体颜色',
    colorModeMonochrome: '黑白',
    colorModeMonochromeHint:
      '白色底纸，线条和文字为黑色，填充区域为灰色，适合打印',
    plotAreaSection: '打印区域',
    paperSpaceLayout: '图纸区域',
    paperSpaceLayoutHint: '按 1:1 输出各布局的白色图纸区域',
    paperSpaceExtents: '图纸范围',
    paperSpaceExtentsHint: '将图纸空间中的所有图元缩放并居中到页面设置的纸张上',
    orientationSection: '图形方向',
    orientationDefault: '默认',
    orientationDefaultHint: '使用各页面设置中的方向',
    orientationLandscape: '横向',
    orientationPortrait: '纵向',
    orientationTurnHint:
      '方向不符的页面会旋转：图纸空间内容随页面旋转，模型空间内容保持正向',
    layoutsSection: '布局',
    outputSection: '输出选项',
    yes: '是',
    no: '否'
  },
  ja: {
    title: 'PDF に書き出し',
    modelSpace: 'モデル空間',
    modelSpaceDisplay: '表示',
    modelSpaceDisplayHint: 'ビューポートに現在表示されている内容を書き出します',
    modelSpaceExtents: 'オブジェクト範囲',
    modelSpaceExtentsHint:
      '現在の空間にあるすべてのオブジェクトの範囲を書き出します',
    modelSpaceSmart: 'スマート',
    modelSpaceSmartHint:
      'モデル空間のみ: 離れた外れ値を除外し、主要な作図範囲を書き出します',
    paperSpace: 'ペーパー空間',
    exportLayouts: 'レイアウトを書き出す',
    exportLayoutsHint:
      '各レイアウトの印刷設定（AutoCAD のレイアウト印刷）でペーパー空間を追加の PDF ページとして含めます',
    exportEmptyLayouts: '空のレイアウトを書き出す',
    exportEmptyLayoutsHint:
      '図形のないペーパー空間レイアウトを空白の PDF ページとして含めます',
    text: '文字',
    textModeText: '文字オブジェクト',
    textModeTextHint:
      '文字を選択・検索可能なまま保持し、ファイルを小さくします (SHX 文字はベクトルのまま)',
    textModeVector: 'ベクトル輪郭',
    textModeVectorHint:
      '文字を線と塗り潰しに変換して画面表示と一致させますが、ファイルが大きくなります',
    color: '色',
    colorModeColor: 'カラー',
    colorModeColorHint: '画面に表示されている図面の色を保持します',
    colorModeMonochrome: 'モノクロ',
    colorModeMonochromeHint:
      '白い用紙に黒い線と文字。塗り潰し領域はグレーで印刷されます',
    plotAreaSection: '印刷領域',
    paperSpaceLayout: '用紙領域',
    paperSpaceLayoutHint: '各レイアウトの白い用紙領域を 1:1 で出力します',
    paperSpaceExtents: '図面範囲',
    paperSpaceExtentsHint:
      'ペーパー空間のすべてのオブジェクトをページ設定の用紙に合わせて配置します',
    orientationSection: '図面の方向',
    orientationDefault: '既定',
    orientationDefaultHint: '各ページ設定の方向を使用します',
    orientationLandscape: '横',
    orientationPortrait: '縦',
    orientationTurnHint:
      '方向が異なるページを回転します。ペーパー空間の内容はページと一緒に回転し、モデル空間の内容は正立のままです',
    layoutsSection: 'レイアウト',
    outputSection: '出力オプション',
    yes: 'はい',
    no: 'いいえ'
  },
  ko: {
    title: 'PDF로 내보내기',
    modelSpace: '모형 공간',
    modelSpaceDisplay: '화면표시',
    modelSpaceDisplayHint: '현재 뷰포트에 표시된 내용 내보내기',
    modelSpaceExtents: '범위',
    modelSpaceExtentsHint: '현재 공간에 있는 모든 객체의 범위 내보내기',
    modelSpaceSmart: '스마트',
    modelSpaceSmartHint:
      '모형 공간 전용: 멀리 떨어진 이상 기하를 제외하고 주요 도면 영역 내보내기',
    paperSpace: '도면 공간',
    exportLayouts: '배치 내보내기',
    exportLayoutsHint:
      '각 배치의 플롯 설정(AutoCAD 배치 플롯)으로 도면 공간을 추가 PDF 페이지로 포함',
    exportEmptyLayouts: '빈 배치 내보내기',
    exportEmptyLayoutsHint:
      '도면 내용이 없는 도면 공간 배치를 빈 PDF 페이지로 포함',
    text: '문자',
    textModeText: '문자 객체',
    textModeTextHint:
      '문자를 선택/검색 가능하게 유지하고 파일 크기를 줄입니다(SHX 문자는 벡터로 유지)',
    textModeVector: '벡터 윤곽선',
    textModeVectorHint:
      '문자를 선과 채우기로 변환하여 화면과 일치시키지만 파일이 커집니다',
    color: '색상',
    colorModeColor: '색상',
    colorModeColorHint: '화면에 표시된 도면 색상 유지',
    colorModeMonochrome: '단색',
    colorModeMonochromeHint:
      '흰색 용지에 검은색 선과 문자로 출력하며 채워진 영역은 회색으로 출력합니다',
    plotAreaSection: '플롯 영역',
    paperSpaceLayout: '용지 영역',
    paperSpaceLayoutHint: '각 배치의 흰색 용지 영역을 1:1로 출력',
    paperSpaceExtents: '도면 범위',
    paperSpaceExtentsHint: '도면 공간의 모든 객체를 페이지 설정 용지에 맞춤',
    orientationSection: '도면 방향',
    orientationDefault: '기본값',
    orientationDefaultHint: '각 페이지 설정의 방향 사용',
    orientationLandscape: '가로',
    orientationPortrait: '세로',
    orientationTurnHint:
      '방향이 다른 페이지를 회전합니다. 도면 공간 내용은 페이지와 함께 회전하고 모형 공간 내용은 바로 선 상태를 유지합니다',
    layoutsSection: '배치',
    outputSection: '출력 옵션',
    yes: '예',
    no: '아니요'
  },
  tr: {
    title: 'PDF’e Dışa Aktar',
    modelSpace: 'Model alanı',
    modelSpaceDisplay: 'Görüntü',
    modelSpaceDisplayHint:
      'Görünüm alanında şu an gösterilen içeriği dışa aktar',
    modelSpaceExtents: 'Kapsam',
    modelSpaceExtentsHint:
      'Geçerli alandaki tüm nesnelerin kapsamını dışa aktar',
    modelSpaceSmart: 'Akıllı',
    modelSpaceSmartHint:
      'Yalnızca model alanı: uzak aykırı geometriyi yok sayarak ana çizim alanını dışa aktar',
    paperSpace: 'Kağıt alanı',
    exportLayouts: 'Yerleşimleri dışa aktar',
    exportLayoutsHint:
      'Her yerleşimin çizdirme ayarlarıyla (AutoCAD Yerleşim çizdirme) kağıt alanını ek PDF sayfaları olarak dahil et',
    exportEmptyLayouts: 'Boş yerleşimleri dışa aktar',
    exportEmptyLayoutsHint:
      'Çizim içeriği olmayan kağıt alanı yerleşimlerini boş PDF sayfaları olarak dahil et',
    text: 'Metin',
    textModeText: 'Metin nesneleri',
    textModeTextHint:
      'Metni seçilebilir/aranabilir tutar ve dosyayı küçültür (SHX metin vektör kalır)',
    textModeVector: 'Vektör konturlar',
    textModeVectorHint:
      'Metni çizgi ve dolguya dönüştürür, ekrana uygun, ancak dosya daha büyük',
    color: 'Renk',
    colorModeColor: 'Renkli',
    colorModeColorHint: 'Çizim renklerini ekrandaki gibi korur',
    colorModeMonochrome: 'Siyah-beyaz',
    colorModeMonochromeHint:
      'Beyaz kâğıt, siyah çizgi ve metin; dolu alanlar gri basılır',
    plotAreaSection: 'Çizdirme alanı',
    paperSpaceLayout: 'Kağıt bölgesi',
    paperSpaceLayoutHint:
      'Her yerleşimin beyaz kağıt bölgesini 1:1 ölçekle çizdirir',
    paperSpaceExtents: 'Kağıt kapsamı',
    paperSpaceExtentsHint:
      'Tüm kağıt alanı nesnelerini sayfa düzenindeki kağıda sığdırır',
    orientationSection: 'Çizim yönü',
    orientationDefault: 'Varsayılan',
    orientationDefaultHint: 'Her sayfa düzenindeki yönü kullanır',
    orientationLandscape: 'Yatay',
    orientationPortrait: 'Dikey',
    orientationTurnHint:
      'Yönü uymayan sayfalar döndürülür. Kağıt alanı içeriği sayfayla birlikte döner; model alanı içeriği dik kalır',
    layoutsSection: 'Yerleşimler',
    outputSection: 'Çıktı seçenekleri',
    yes: 'Evet',
    no: 'Hayır'
  },
  cs: {
    title: 'Exportovat do PDF',
    modelSpace: 'Modelový prostor',
    modelSpaceDisplay: 'Zobrazení',
    modelSpaceDisplayHint: 'Exportovat obsah aktuálně zobrazený ve výřezu',
    modelSpaceExtents: 'Rozsah',
    modelSpaceExtentsHint:
      'Exportovat rozsah všech objektů v aktuálním prostoru',
    modelSpaceSmart: 'Chytrý',
    modelSpaceSmartHint:
      'Pouze modelový prostor: exportovat hlavní oblast výkresu a ignorovat odlehlou geometrii',
    paperSpace: 'Výkresový prostor',
    exportLayouts: 'Exportovat rozvržení',
    exportLayoutsHint:
      'Přidat každé rozvržení výkresového prostoru jako stránku PDF podle jeho nastavení tisku (AutoCAD Layout)',
    exportEmptyLayouts: 'Exportovat prázdná rozvržení',
    exportEmptyLayoutsHint:
      'Zahrnout rozvržení výkresového prostoru bez kreslicího obsahu jako prázdné stránky PDF',
    text: 'Text',
    textModeText: 'Textové objekty',
    textModeTextHint:
      'Text zůstane volitelný/vyhledatelný a soubor se zmenší (SHX text zůstane vektorový)',
    textModeVector: 'Vektorové obrysy',
    textModeVectorHint:
      'Převede text na čáry a výplně podle obrazovky, ale soubor je větší',
    color: 'Barvy',
    colorModeColor: 'Barevně',
    colorModeColorHint: 'Zachová barvy výkresu jako na obrazovce',
    colorModeMonochrome: 'Černobíle',
    colorModeMonochromeHint:
      'Bílý papír, čáry a text černě, vyplněné plochy šedě',
    plotAreaSection: 'Oblast vykreslení',
    paperSpaceLayout: 'List rozvržení',
    paperSpaceLayoutHint:
      'Vykreslí bílou plochu listu každého rozvržení v měřítku 1:1',
    paperSpaceExtents: 'Rozsah výkresu',
    paperSpaceExtentsHint:
      'Přizpůsobí všechny objekty výkresového prostoru papíru z nastavení stránky',
    orientationSection: 'Orientace výkresu',
    orientationDefault: 'Výchozí',
    orientationDefaultHint: 'Použije orientaci z nastavení každé stránky',
    orientationLandscape: 'Na šířku',
    orientationPortrait: 'Na výšku',
    orientationTurnHint:
      'Stránky s jinou orientací se otočí. Obsah výkresového prostoru se otočí se stránkou, obsah modelového prostoru zůstane vzpřímený',
    layoutsSection: 'Rozvržení',
    outputSection: 'Možnosti výstupu',
    yes: 'Ano',
    no: 'Ne'
  },
  ar: {
    title: 'تصدير إلى PDF',
    modelSpace: 'مساحة النموذج',
    modelSpaceDisplay: 'العرض',
    modelSpaceDisplayHint: 'تصدير المحتوى المعروض حاليًا في نافذة العرض',
    modelSpaceExtents: 'الامتدادات',
    modelSpaceExtentsHint: 'تصدير امتدادات جميع الكائنات في المساحة الحالية',
    modelSpaceSmart: 'ذكي',
    modelSpaceSmartHint:
      'لمساحة النموذج فقط: تصدير منطقة الرسم الرئيسية مع تجاهل الأشكال الهندسية الشاذة البعيدة',
    paperSpace: 'مساحة الورق',
    exportLayouts: 'تصدير المخططات',
    exportLayoutsHint:
      'إضافة كل مخطط مساحة ورق كصفحة PDF باستخدام إعدادات الطباعة لذلك المخطط (تخطيط AutoCAD)',
    exportEmptyLayouts: 'تصدير المخططات الفارغة',
    exportEmptyLayoutsHint:
      'تضمين مخططات مساحة الورق بلا محتوى رسم كصفحات PDF فارغة',
    text: 'النص',
    textModeText: 'كائنات نصية',
    textModeTextHint:
      'يبقي النص قابلاً للتحديد/البحث ويصغر الملف (نص SHX يبقى متجهًا)',
    textModeVector: 'مخططات متجهة',
    textModeVectorHint:
      'يحوّل النص إلى خطوط وتعبئة مطابقة للشاشة، لكن الملف أكبر',
    color: 'الألوان',
    colorModeColor: 'ملون',
    colorModeColorHint: 'يحتفظ بألوان الرسم كما تظهر على الشاشة',
    colorModeMonochrome: 'أحادي اللون',
    colorModeMonochromeHint:
      'ورق أبيض مع خطوط ونصوص سوداء؛ تُطبع المساحات المعبأة بالرمادي',
    plotAreaSection: 'منطقة الطباعة',
    paperSpaceLayout: 'منطقة الورقة',
    paperSpaceLayoutHint: 'طباعة منطقة الورقة البيضاء لكل مخطط بمقياس 1:1',
    paperSpaceExtents: 'امتدادات الورق',
    paperSpaceExtentsHint:
      'ملاءمة جميع كائنات مساحة الورق مع الورق المحدد في إعداد الصفحة',
    orientationSection: 'اتجاه الرسم',
    orientationDefault: 'افتراضي',
    orientationDefaultHint: 'استخدام الاتجاه المحدد في إعداد كل صفحة',
    orientationLandscape: 'أفقي',
    orientationPortrait: 'عمودي',
    orientationTurnHint:
      'تُدوَّر الصفحات غير المطابقة. يدور محتوى مساحة الورق مع صفحته ويبقى محتوى مساحة النموذج قائمًا',
    layoutsSection: 'المخططات',
    outputSection: 'خيارات الإخراج',
    yes: 'نعم',
    no: 'لا'
  }
}
