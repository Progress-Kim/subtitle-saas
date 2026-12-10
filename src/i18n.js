/*!
 * CueLingo — UI strings. 7 interface languages, one row per key.
 * Order matches LANGS: en, ko, ja, zh, es, fr, de.
 */
(function (root) {
  'use strict';

  var LANGS = [
    { code: 'en', label: 'English', short: 'EN' },
    { code: 'ko', label: '한국어', short: 'KO' },
    { code: 'ja', label: '日本語', short: 'JA' },
    { code: 'zh', label: '中文', short: 'ZH' },
    { code: 'es', label: 'Español', short: 'ES' },
    { code: 'fr', label: 'Français', short: 'FR' },
    { code: 'de', label: 'Deutsch', short: 'DE' }
  ];

  var D = {
    'app.tagline': [
      'Timestamp-safe subtitle translation studio',
      '타임코드를 지키는 자막 번역 스튜디오',
      'タイムコードを崩さない字幕翻訳スタジオ',
      '不破坏时间轴的字幕翻译工作室',
      'Estudio de traducción de subtítulos sin romper los tiempos',
      'Studio de sous-titres qui ne casse aucun timecode',
      'Untertitelstudio ohne Zeitcode-Verlust'
    ],
    'nav.studio': ['Studio', '스튜디오', 'スタジオ', '工作室', 'Estudio', 'Studio', 'Studio'],
    'nav.pricing': ['Pricing', '요금제', '料金', '价格', 'Precios', 'Tarifs', 'Preise'],
    'theme.label': ['Theme', '테마', 'テーマ', '主题', 'Tema', 'Thème', 'Design'],
    'lang.label': ['Language', '언어', '言語', '语言', 'Idioma', 'Langue', 'Sprache'],

    'hero.eyebrow': ['AI SUBTITLE STUDIO', 'AI 자막 스튜디오', 'AI 字幕スタジオ', 'AI 字幕工作室', 'ESTUDIO DE SUBTÍTULOS IA', 'STUDIO DE SOUS-TITRES IA', 'KI-UNTERTITELSTUDIO'],
    'hero.title1': ['Translate subtitles', '자막을 번역하고', '字幕を翻訳して', '翻译字幕，', 'Traduce subtítulos', 'Traduisez vos sous-titres', 'Untertitel übersetzen'],
    'hero.title2': ['without breaking a timestamp.', '타임코드는 그대로.', 'タイムコードはそのまま。', '时间轴分毫不差。', 'sin romper ni un tiempo.', 'sans casser un timecode.', 'ohne einen Zeitcode zu verlieren.'],
    'hero.sub': [
      'Drop an SRT, VTT, ASS or SBV file, edit cues side by side, shift timing and export clean bilingual subtitles — right in your browser.',
      'SRT·VTT·ASS·SBV 파일을 올리고 원문과 번역을 나란히 고친 뒤, 타이밍을 밀고 깔끔한 이중 자막으로 내보내세요. 모두 브라우저 안에서.',
      'SRT・VTT・ASS・SBV を読み込み、原文と訳文を並べて編集し、タイミングを調整して、きれいな二言語字幕を書き出せます。すべてブラウザ内で。',
      '拖入 SRT、VTT、ASS 或 SBV 文件，左右对照编辑台词，微调时间轴，导出干净的双语字幕——全部在浏览器里完成。',
      'Arrastra un archivo SRT, VTT, ASS o SBV, edita los diálogos en paralelo, ajusta los tiempos y exporta subtítulos bilingües limpios, todo en tu navegador.',
      'Déposez un fichier SRT, VTT, ASS ou SBV, éditez les répliques côte à côte, décalez les temps et exportez des sous-titres bilingues propres, dans votre navigateur.',
      'SRT-, VTT-, ASS- oder SBV-Datei ablegen, Zeilen nebeneinander bearbeiten, Timing verschieben und saubere zweisprachige Untertitel exportieren – direkt im Browser.'
    ],
    'hero.cta': ['Open the studio', '스튜디오 열기', 'スタジオを開く', '打开工作室', 'Abrir el estudio', 'Ouvrir le studio', 'Studio öffnen'],
    'hero.cta2': ['Try a demo file', '데모 파일 불러오기', 'デモを読み込む', '加载示例文件', 'Probar un archivo demo', 'Essayer un fichier démo', 'Demodatei laden'],
    'hero.chip1': ['100% in your browser', '브라우저에서 100%', 'ブラウザ内で完結', '100% 在浏览器内', '100% en tu navegador', '100 % dans le navigateur', '100 % im Browser'],
    'hero.chip2': ['16 target languages', '번역 언어 16종', '16言語に対応', '支持 16 种语言', '16 idiomas de destino', '16 langues cibles', '16 Zielsprachen'],
    'hero.chip3': ['SRT · VTT · ASS · SBV', 'SRT · VTT · ASS · SBV', 'SRT · VTT · ASS · SBV', 'SRT · VTT · ASS · SBV', 'SRT · VTT · ASS · SBV', 'SRT · VTT · ASS · SBV', 'SRT · VTT · ASS · SBV'],

    'studio.title': ['Translation studio', '번역 스튜디오', '翻訳スタジオ', '翻译工作室', 'Estudio de traducción', 'Studio de traduction', 'Übersetzungsstudio'],
    'studio.sub': [
      'Everything runs locally. Only the AI translation request leaves your browser.',
      '모든 처리는 로컬에서. AI 번역 요청만 브라우저를 떠납니다.',
      '処理はすべてローカル。ブラウザの外に出るのは AI 翻訳リクエストだけです。',
      '所有处理都在本地进行，只有 AI 翻译请求会离开浏览器。',
      'Todo se ejecuta en local. Solo la petición de traducción IA sale de tu navegador.',
      'Tout est local. Seule la requête de traduction IA quitte votre navigateur.',
      'Alles läuft lokal. Nur die KI-Übersetzungsanfrage verlässt den Browser.'
    ],
    'how.title': [
      'From file to bilingual subtitles in three steps',
      '파일에서 이중 자막까지, 세 단계',
      'ファイルから二言語字幕まで、3ステップ',
      '三步完成双语字幕',
      'De archivo a subtítulos bilingües en tres pasos',
      'Du fichier aux sous-titres bilingues en trois étapes',
      'Von der Datei zu zweisprachigen Untertiteln in drei Schritten'
    ],
    'how.1t': ['Drop your file', '파일 올리기', 'ファイルを読み込む', '拖入文件', 'Sube tu archivo', 'Déposez votre fichier', 'Datei ablegen'],
    'how.1d': [
      'SRT, VTT, ASS or SBV. Parsed in your browser with tags and timing preserved.',
      'SRT·VTT·ASS·SBV. 태그와 타임코드를 그대로 둔 채 브라우저에서 파싱합니다.',
      'SRT・VTT・ASS・SBV。タグもタイミングも保ったままブラウザで解析します。',
      'SRT、VTT、ASS、SBV，在浏览器中解析，保留标签与时间轴。',
      'SRT, VTT, ASS o SBV. Se analiza en tu navegador conservando etiquetas y tiempos.',
      'SRT, VTT, ASS ou SBV. Analysé dans votre navigateur, tags et temps préservés.',
      'SRT, VTT, ASS oder SBV. Im Browser geparst, Tags und Timing bleiben erhalten.'
    ],
    'how.2t': ['Translate and review', '번역하고 검토', '翻訳して確認', '翻译并校对', 'Traduce y revisa', 'Traduisez et relisez', 'Übersetzen und prüfen'],
    'how.2d': [
      'Cues side by side, glossary lock and live QC for line length and reading speed.',
      '원문과 번역을 나란히 두고, 용어를 고정하고, 줄 길이와 읽기 속도를 실시간으로 점검합니다.',
      '原文と訳文を並べ、用語を固定し、行の長さと読みやすさをリアルタイムで確認します。',
      '左右对照编辑，锁定术语，实时检查行长度与阅读速度。',
      'Diálogos en paralelo, glosario fijo y control en vivo de longitud y velocidad.',
      'Répliques côte à côte, glossaire verrouillé et contrôle en direct longueur/vitesse.',
      'Zeilen nebeneinander, festes Glossar und Live-Prüfung von Länge und Lesetempo.'
    ],
    'how.3t': ['Export clean', '깔끔하게 내보내기', 'きれいに書き出す', '干净导出', 'Exporta limpio', 'Exportez propre', 'Sauber exportieren'],
    'how.3d': [
      'Single-language or bilingual SRT, VTT and ASS — or one file per language in a ZIP.',
      '단일 언어 또는 이중 자막 SRT·VTT·ASS, 또는 언어별 파일을 ZIP 하나로.',
      '単一言語または二言語の SRT・VTT・ASS。言語ごとのファイルを ZIP にまとめて。',
      '单语或双语 SRT、VTT、ASS，也可打包成多语言 ZIP。',
      'SRT, VTT y ASS en un idioma o bilingües, o un ZIP con un archivo por idioma.',
      'SRT, VTT et ASS monolingues ou bilingues, ou un ZIP par langue.',
      'Ein- oder zweisprachige SRT, VTT und ASS – oder eine Datei je Sprache im ZIP.'
    ],
    'src.title': ['Source subtitles', '원본 자막', '元の字幕', '源字幕', 'Subtítulos de origen', 'Sous-titres source', 'Quelluntertitel'],
    'src.dropTitle': ['Drop your subtitle file', '자막 파일을 끌어다 놓으세요', '字幕ファイルをドロップ', '拖入字幕文件', 'Suelta tu archivo de subtítulos', 'Déposez votre fichier', 'Untertiteldatei ablegen'],
    'src.dropHint': ['SRT, VTT, ASS or SBV · up to 5 MB', 'SRT·VTT·ASS·SBV · 최대 5MB', 'SRT・VTT・ASS・SBV・最大5MB', 'SRT、VTT、ASS、SBV · 最大 5MB', 'SRT, VTT, ASS o SBV · hasta 5 MB', 'SRT, VTT, ASS ou SBV · 5 Mo max', 'SRT, VTT, ASS oder SBV · bis 5 MB'],
    'src.browse': ['Choose file', '파일 선택', 'ファイルを選択', '选择文件', 'Elegir archivo', 'Choisir un fichier', 'Datei wählen'],
    'src.paste': ['Paste subtitle text', '텍스트 붙여넣기', 'テキストを貼り付け', '粘贴字幕文本', 'Pegar texto', 'Coller du texte', 'Text einfügen'],
    'src.samples': ['Demo files', '데모 파일', 'デモファイル', '示例文件', 'Archivos demo', 'Fichiers démo', 'Demodateien'],
    'src.sample1': ['Travel vlog · SRT', '여행 브이로그 · SRT', '旅行Vlog · SRT', '旅行 Vlog · SRT', 'Vlog de viaje · SRT', 'Vlog de voyage · SRT', 'Reise-Vlog · SRT'],
    'src.sample2': ['Product tutorial · VTT', '제품 튜토리얼 · VTT', '製品チュートリアル · VTT', '产品教程 · VTT', 'Tutorial de producto · VTT', 'Tutoriel produit · VTT', 'Produkt-Tutorial · VTT'],
    'src.sample3': ['K-drama scene · ASS', '드라마 장면 · ASS', '韓国ドラマ · ASS', '韩剧片段 · ASS', 'Escena de K-drama · ASS', 'Scène de K-drama · ASS', 'K-Drama-Szene · ASS'],
    'src.clear': ['Clear', '비우기', 'クリア', '清空', 'Vaciar', 'Vider', 'Leeren'],
    'src.format': ['Format', '형식', '形式', '格式', 'Formato', 'Format', 'Format'],
    'src.cues': ['Cues', '큐', 'キュー', '字幕条', 'Cues', 'Répliques', 'Zeilen'],
    'src.duration': ['Duration', '길이', '長さ', '时长', 'Duración', 'Durée', 'Dauer'],
    'src.words': ['Words', '단어', '語数', '字数', 'Palabras', 'Mots', 'Wörter'],
    'src.empty': ['No file yet', '아직 파일 없음', 'ファイル未読み込み', '尚未加载文件', 'Sin archivo', 'Aucun fichier', 'Keine Datei'],
    'src.pasteTitle': ['Paste subtitle text', '자막 텍스트 붙여넣기', '字幕テキストを貼り付け', '粘贴字幕文本', 'Pegar texto de subtítulos', 'Coller des sous-titres', 'Untertiteltext einfügen'],
    'src.pasteHint': ['SRT, VTT, ASS or SBV is detected automatically.', 'SRT·VTT·ASS·SBV를 자동으로 인식합니다.', 'SRT・VTT・ASS・SBV を自動判別します。', '自动识别 SRT、VTT、ASS、SBV。', 'Detecta SRT, VTT, ASS o SBV automáticamente.', 'Détecte automatiquement SRT, VTT, ASS ou SBV.', 'SRT, VTT, ASS oder SBV wird automatisch erkannt.'],
    'src.load': ['Load text', '텍스트 불러오기', '読み込む', '载入文本', 'Cargar texto', 'Charger le texte', 'Text laden'],
    'src.replace': ['A new file replaces the current session. Export it first if you need it.', '새 파일을 불러오면 현재 작업이 바뀝니다. 필요하면 먼저 내보내세요.', '新しいファイルを読み込むと現在の作業が置き換わります。必要なら先に書き出してください。', '载入新文件会替换当前内容，如需保留请先导出。', 'Un archivo nuevo reemplaza la sesión actual. Exporta antes si lo necesitas.', 'Un nouveau fichier remplace la session. Exportez avant si besoin.', 'Eine neue Datei ersetzt die Sitzung. Vorher exportieren, falls nötig.'],

    'opt.title': ['Translation', '번역 설정', '翻訳設定', '翻译设置', 'Traducción', 'Traduction', 'Übersetzung'],
    'opt.target': ['Target language', '번역 언어', '翻訳先の言語', '目标语言', 'Idioma de destino', 'Langue cible', 'Zielsprache'],
    'opt.tone': ['Tone', '말투', 'トーン', '语气', 'Tono', 'Ton', 'Ton'],
    'opt.toneNeutral': ['Neutral', '기본', '標準', '中性', 'Neutro', 'Neutre', 'Neutral'],
    'opt.toneFormal': ['Formal', '격식', 'フォーマル', '正式', 'Formal', 'Soutenu', 'Förmlich'],
    'opt.toneCasual': ['Casual', '캐주얼', 'カジュアル', '口语', 'Informal', 'Familier', 'Locker'],
    'opt.engine': ['Engine', '엔진', 'エンジン', '引擎', 'Motor', 'Moteur', 'Engine'],
    'opt.demo': ['Demo', '데모', 'デモ', '演示', 'Demo', 'Démo', 'Demo'],
    'opt.api': ['API key', 'API 키', 'APIキー', 'API 密钥', 'Clave API', 'Clé API', 'API-Schlüssel'],
    'opt.demoNote': [
      'Demo mode translates the bundled sample files in all 6 languages. Add your own OpenAI or Gemini key to translate any file.',
      '데모 모드는 내장 샘플 파일을 6개 언어로 번역합니다. 원하는 파일을 번역하려면 OpenAI 또는 Gemini 키를 넣으세요.',
      'デモモードは同梱サンプルを6言語に翻訳します。任意のファイルは OpenAI か Gemini のキーを追加してください。',
      '演示模式可将内置示例翻译成 6 种语言。翻译自己的文件请添加 OpenAI 或 Gemini 密钥。',
      'El modo demo traduce los archivos de ejemplo en 6 idiomas. Añade tu clave de OpenAI o Gemini para cualquier archivo.',
      'Le mode démo traduit les fichiers d’exemple en 6 langues. Ajoutez une clé OpenAI ou Gemini pour vos propres fichiers.',
      'Der Demo-Modus übersetzt die Beispieldateien in 6 Sprachen. Für eigene Dateien einen OpenAI- oder Gemini-Schlüssel eintragen.'
    ],
    'opt.keySaved': ['Key saved in this browser', '키가 이 브라우저에 저장됨', 'キーはこのブラウザに保存済み', '密钥已保存在此浏览器', 'Clave guardada en este navegador', 'Clé enregistrée dans ce navigateur', 'Schlüssel in diesem Browser gespeichert'],
    'opt.keyNone': ['No key — demo mode', '키 없음 — 데모 모드', 'キーなし — デモモード', '未设置密钥 — 演示模式', 'Sin clave — modo demo', 'Sans clé — mode démo', 'Kein Schlüssel – Demo-Modus'],
    'opt.glossary': ['Glossary', '용어집', '用語集', '术语表', 'Glosario', 'Glossaire', 'Glossar'],
    'opt.terms': ['{n} terms', '용어 {n}개', '{n} 件', '{n} 条', '{n} términos', '{n} termes', '{n} Begriffe'],

    'act.translate': ['Translate', '번역', '翻訳', '翻译', 'Traducir', 'Traduire', 'Übersetzen'],
    'act.translateAll': ['Translate all', '전체 번역', 'すべて翻訳', '全部翻译', 'Traducir todo', 'Tout traduire', 'Alles übersetzen'],
    'act.stop': ['Stop', '중지', '停止', '停止', 'Detener', 'Arrêter', 'Stopp'],
    'act.shift': ['Time shift', '타이밍 이동', 'タイミング調整', '时间偏移', 'Desplazar tiempos', 'Décalage', 'Zeitversatz'],
    'act.cleanup': ['Cleanup', '정리', 'クリーンアップ', '清理', 'Limpiar', 'Nettoyer', 'Bereinigen'],
    'act.export': ['Export', '내보내기', '書き出し', '导出', 'Exportar', 'Exporter', 'Exportieren'],
    'act.retranslate': ['Re-translate', '다시 번역', '再翻訳', '重新翻译', 'Retraducir', 'Retraduire', 'Neu übersetzen'],

    'ed.source': ['Source', '원문', '原文', '原文', 'Original', 'Source', 'Original'],
    'ed.translation': ['Translation', '번역', '訳文', '译文', 'Traducción', 'Traduction', 'Übersetzung'],
    'ed.time': ['Timecode', '타임코드', 'タイムコード', '时间码', 'Tiempo', 'Timecode', 'Zeitcode'],
    'ed.empty': ['No subtitles loaded yet', '아직 자막이 없습니다', '字幕がまだありません', '尚未加载字幕', 'Aún no hay subtítulos', 'Aucun sous-titre chargé', 'Noch keine Untertitel'],
    'ed.emptyHint': ['Drop a file, paste text, or open a demo file to start.', '파일을 놓거나, 텍스트를 붙여넣거나, 데모 파일로 시작하세요.', 'ファイルをドロップするか、テキストを貼り付けるか、デモを開いてください。', '拖入文件、粘贴文本，或打开示例文件开始。', 'Suelta un archivo, pega texto o abre un demo para empezar.', 'Déposez un fichier, collez du texte ou ouvrez une démo.', 'Datei ablegen, Text einfügen oder Demo öffnen.'],
    'ed.search': ['Search cues', '큐 검색', 'キューを検索', '搜索字幕', 'Buscar diálogos', 'Rechercher', 'Zeilen suchen'],
    'ed.all': ['All cues', '전체 큐', 'すべて', '全部', 'Todos', 'Toutes', 'Alle'],
    'ed.selected': ['{n} selected', '{n}개 선택', '{n} 件選択', '已选 {n} 条', '{n} seleccionados', '{n} sélectionnées', '{n} ausgewählt'],
    'ed.add': ['Add cue', '큐 추가', 'キューを追加', '添加字幕', 'Añadir diálogo', 'Ajouter', 'Zeile hinzufügen'],
    'ed.delete': ['Delete', '삭제', '削除', '删除', 'Eliminar', 'Supprimer', 'Löschen'],
    'ed.qc': ['QC', '품질', '品質', '质检', 'Calidad', 'Qualité', 'Qualität'],
    'ed.issues': ['{n} issues', '문제 {n}개', '問題 {n} 件', '{n} 个问题', '{n} avisos', '{n} alertes', '{n} Hinweise'],
    'ed.noIssues': ['No issues', '문제 없음', '問題なし', '没有问题', 'Sin avisos', 'Aucune alerte', 'Keine Hinweise'],
    'ed.jump': ['Jump to cue', '해당 큐로 이동', 'その行へ', '跳转到该行', 'Ir al diálogo', 'Aller à la réplique', 'Zur Zeile'],
    'ed.filter': ['Filter', '필터', '絞り込み', '筛选', 'Filtrar', 'Filtrer', 'Filtern'],
    'ed.stats': ['{cues} cues · {chars} characters · {cps} chars/sec avg', '큐 {cues}개 · {chars}자 · 평균 {cps}자/초', '{cues} 件 · {chars} 文字 · 平均 {cps} 文字/秒', '{cues} 条 · {chars} 字符 · 平均 {cps} 字符/秒', '{cues} diálogos · {chars} caracteres · {cps} car./s', '{cues} répliques · {chars} caractères · {cps} car./s', '{cues} Zeilen · {chars} Zeichen · {cps} Zeichen/s'],

    'qc.cpl': ['line {line}: {value} characters (max {max})', '{line}행 {value}자 (최대 {max}자)', '{line}行目 {value} 文字（最大 {max}）', '第 {line} 行 {value} 字符（上限 {max}）', 'línea {line}: {value} caracteres (máx. {max})', 'ligne {line} : {value} caractères (max {max})', 'Zeile {line}: {value} Zeichen (max. {max})'],
    'qc.lines': ['{value} lines (max {max})', '{value}행 (최대 {max}행)', '{value} 行（最大 {max}）', '{value} 行（上限 {max}）', '{value} líneas (máx. {max})', '{value} lignes (max {max})', '{value} Zeilen (max. {max})'],
    'qc.cps': ['{value} characters/sec — too fast to read', '초당 {value}자 — 읽기엔 너무 빠름', '毎秒 {value} 文字 — 速すぎます', '每秒 {value} 字符 — 阅读过快', '{value} caracteres/s — demasiado rápido', '{value} car./s — trop rapide', '{value} Zeichen/s – zu schnell'],
    'qc.short': ['{ms} ms on screen — too short', '화면 노출 {ms}ms — 너무 짧음', '表示 {ms}ms — 短すぎます', '仅显示 {ms}ms — 过短', '{ms} ms en pantalla — muy corto', '{ms} ms à l’écran — trop court', '{ms} ms sichtbar – zu kurz'],
    'qc.empty': ['Empty cue', '빈 큐', '空のキュー', '空白字幕', 'Diálogo vacío', 'Réplique vide', 'Leere Zeile'],
    'qc.overlap': ['Overlaps the previous cue', '이전 큐와 겹침', '前のキューと重複', '与上一条重叠', 'Se solapa con el anterior', 'Chevauche la réplique précédente', 'Überschneidet die vorherige Zeile'],
    'qc.title': ['Quality checks', '품질 점검', '品質チェック', '质量检查', 'Controles de calidad', 'Contrôles qualité', 'Qualitätsprüfung'],
    'qc.hint': ['Line length, reading speed and overlaps are checked as you type.', '줄 길이·읽기 속도·겹침을 입력하는 대로 확인합니다.', '行の長さ・読みやすさ・重なりを随時チェックします。', '边输入边检查行长度、阅读速度和重叠。', 'Se revisan longitud, velocidad y solapamientos al escribir.', 'Longueur, vitesse de lecture et chevauchements vérifiés en direct.', 'Zeilenlänge, Lesetempo und Überschneidungen werden geprüft.'],

    'shift.title': ['Shift timing', '타이밍 이동', 'タイミングをずらす', '时间偏移', 'Desplazar tiempos', 'Décaler les temps', 'Timing verschieben'],
    'shift.desc': ['Move cues by a fixed offset. Negative values pull subtitles earlier.', '큐를 일정 시간만큼 이동합니다. 음수는 자막을 앞당깁니다.', 'キューを一定時間ずらします。負の値で早くなります。', '按固定偏移移动字幕，负值提前。', 'Mueve los diálogos un tiempo fijo. Los valores negativos los adelantan.', 'Décale les répliques d’un temps fixe. Une valeur négative les avance.', 'Verschiebt Zeilen um einen festen Wert. Negativ = früher.'],
    'shift.scopeAll': ['All cues', '전체 큐', 'すべて', '全部字幕', 'Todos', 'Toutes', 'Alle Zeilen'],
    'shift.scopeSel': ['Selected cues ({n})', '선택한 큐 ({n})', '選択中 ({n})', '已选字幕（{n}）', 'Seleccionados ({n})', 'Sélection ({n})', 'Ausgewählt ({n})'],
    'shift.scope': ['Apply to', '적용 범위', '適用範囲', '应用范围', 'Aplicar a', 'Appliquer à', 'Anwenden auf'],
    'shift.apply': ['Apply shift', '이동 적용', '適用', '应用偏移', 'Aplicar', 'Appliquer', 'Anwenden'],
    'shift.clamped': [
      '{n} cues were clamped at 00:00',
      '큐 {n}개가 00:00에 걸려 더 이상 당겨지지 않았습니다',
      '{n} 件が 00:00 で止まりました',
      '{n} 条在 00:00 处被截断',
      '{n} diálogos quedaron en 00:00',
      '{n} répliques bloquées à 00:00',
      '{n} Zeilen bei 00:00 begrenzt'
    ],
    'shift.result': ['Moved {n} cues by {ms} ms', '큐 {n}개를 {ms}ms 이동했습니다', '{n} 件を {ms}ms ずらしました', '已移动 {n} 条，偏移 {ms}ms', '{n} diálogos movidos {ms} ms', '{n} répliques décalées de {ms} ms', '{n} Zeilen um {ms} ms verschoben'],

    'clean.title': ['Cue cleanup', '큐 정리', 'キュー整理', '字幕清理', 'Limpieza', 'Nettoyage', 'Bereinigen'],
    'clean.desc': ['Fix the small things that break subtitle QC before export.', '내보내기 전에 자막 품질을 깨는 자잘한 것들을 고칩니다.', '書き出し前に品質を下げる細かい問題を直します。', '导出前修掉影响质量的小问题。', 'Corrige los detalles que rompen la calidad antes de exportar.', 'Corrige les détails qui cassent la qualité avant export.', 'Kleine Fehler vor dem Export beheben.'],
    'clean.spaces': ['Collapse extra spaces', '중복 공백 합치기', '余分な空白をまとめる', '合并多余空格', 'Unir espacios extra', 'Réduire les espaces', 'Mehrfache Leerzeichen'],
    'clean.brackets': ['Remove [music] and (laughs)', '[음악]·(웃음) 제거', '[音楽]・(笑) を削除', '删除 [音乐]、(笑声)', 'Quitar [música] y (risas)', 'Retirer [musique] et (rires)', '[Musik] und (lacht) entfernen'],
    'clean.speaker': ['Strip speaker labels (Anna:)', '화자 라벨 제거 (안나:)', '話者ラベルを削除 (アンナ:)', '去掉说话人标签（Anna:）', 'Quitar etiquetas (Anna:)', 'Retirer les étiquettes (Anna :)', 'Sprecher-Labels (Anna:)'],
    'clean.empty': ['Remove empty cues', '빈 큐 제거', '空のキューを削除', '删除空白字幕', 'Quitar diálogos vacíos', 'Supprimer les vides', 'Leere Zeilen entfernen'],
    'clean.fixDur': ['Widen cues shorter than 0.5 s', '0.5초 미만 큐 늘리기', '0.5 秒未満を広げる', '拉长不足 0.5 秒的字幕', 'Ampliar los de menos de 0,5 s', 'Étendre sous 0,5 s', 'Kürzer als 0,5 s verbreitern'],
    'clean.apply': ['Clean up', '정리 실행', '実行', '开始清理', 'Limpiar', 'Nettoyer', 'Bereinigen'],
    'clean.result': ['Cleanup: {n} changes', '정리 완료: {n}건 변경', '整理完了: {n} 件', '清理完成：{n} 处更改', 'Limpieza: {n} cambios', 'Nettoyage : {n} modifications', 'Bereinigt: {n} Änderungen'],

    'export.title': ['Export subtitles', '자막 내보내기', '字幕を書き出す', '导出字幕', 'Exportar subtítulos', 'Exporter les sous-titres', 'Untertitel exportieren'],
    'export.mode': ['Output', '출력', '出力', '输出', 'Salida', 'Sortie', 'Ausgabe'],
    'plan.popular': ['POPULAR', '인기', '人気', '热门', 'POPULAR', 'POPULAIRE', 'BELIEBT'],
    'tab.source': ['Source', '원본', '原文', '原文', 'Origen', 'Source', 'Quelle'],
    'tab.cues': ['Cues', '자막', 'キュー', '字幕', 'Diálogos', 'Répliques', 'Zeilen'],
    'tab.qc': ['QC', '품질', '品質', '质检', 'Calidad', 'Qualité', 'Qualität'],
    'export.format': ['File format', '파일 형식', 'ファイル形式', '文件格式', 'Formato', 'Format', 'Dateiformat'],
    'export.lang': ['Subtitle language', '자막 언어', '字幕の言語', '字幕语言', 'Idioma', 'Langue', 'Sprache'],
    'export.bilingual': ['Bilingual (source + translation)', '이중 자막 (원문 + 번역)', '二言語（原文＋訳文）', '双语（原文＋译文）', 'Bilingüe (original + traducción)', 'Bilingue (source + traduction)', 'Zweisprachig (Original + Übersetzung)'],
    'export.order': ['Line order', '줄 순서', '行の順序', '行顺序', 'Orden', 'Ordre', 'Reihenfolge'],
    'export.top': ['Source on top', '원문 위', '原文が上', '原文在上', 'Original arriba', 'Source en haut', 'Original oben'],
    'export.bottom': ['Translation on top', '번역 위', '訳文が上', '译文在上', 'Traducción arriba', 'Traduction en haut', 'Übersetzung oben'],
    'export.italic': ['Italic second line (ASS)', '둘째 줄 기울임 (ASS)', '2行目を斜体 (ASS)', '第二行斜体（ASS）', 'Segunda línea en cursiva (ASS)', 'Deuxième ligne en italique (ASS)', 'Zweite Zeile kursiv (ASS)'],
    'export.batch': ['Batch: all selected languages', '일괄: 선택한 모든 언어', '一括: 選択した全言語', '批量：所有已选语言', 'Lote: todos los idiomas marcados', 'Lot : toutes les langues cochées', 'Stapel: alle gewählten Sprachen'],
    'export.download': ['Download', '다운로드', 'ダウンロード', '下载', 'Descargar', 'Télécharger', 'Herunterladen'],
    'export.copy': ['Copy', '복사', 'コピー', '复制', 'Copiar', 'Copier', 'Kopieren'],
    'export.name': ['File name', '파일 이름', 'ファイル名', '文件名', 'Nombre de archivo', 'Nom du fichier', 'Dateiname'],
    'export.hint': ['Untranslated cues keep their source text.', '번역이 없는 큐는 원문 그대로 나갑니다.', '未翻訳のキューは原文のまま出力されます。', '未翻译的字幕保留原文。', 'Los diálogos sin traducir conservan el original.', 'Les répliques non traduites gardent la source.', 'Unübersetzte Zeilen behalten den Originaltext.'],
    'export.zip': ['Download ZIP', 'ZIP 다운로드', 'ZIP をダウンロード', '下载 ZIP', 'Descargar ZIP', 'Télécharger le ZIP', 'ZIP herunterladen'],
    'export.proOnly': ['Bilingual and batch export are Pro features.', '이중 자막과 일괄 내보내기는 Pro 기능입니다.', '二言語と一括出力は Pro 機能です。', '双语与批量导出属于 Pro 功能。', 'La exportación bilingüe y por lotes es Pro.', 'L’export bilingue et par lot est réservé à Pro.', 'Zweisprachig und Stapel sind Pro-Funktionen.'],

    'plan.free': ['Free', '무료', '無料', '免费', 'Gratis', 'Gratuit', 'Kostenlos'],
    'plan.pro': ['Pro', 'Pro', 'Pro', 'Pro', 'Pro', 'Pro', 'Pro'],
    'plan.credits': ['Credits', '크레딧', 'クレジット', '点数', 'Créditos', 'Crédits', 'Guthaben'],
    'plan.badgeFree': ['Free plan', '무료 플랜', '無料プラン', '免费方案', 'Plan gratis', 'Offre gratuite', 'Gratis-Tarif'],
    'plan.badgePro': ['Pro plan', 'Pro 플랜', 'Pro プラン', 'Pro 方案', 'Plan Pro', 'Offre Pro', 'Pro-Tarif'],
    'plan.badgeDemo': ['Demo Pro', '데모 Pro', 'デモ Pro', '演示 Pro', 'Pro demo', 'Pro démo', 'Demo-Pro'],
    'plan.upgrade': ['Upgrade', '업그레이드', 'アップグレード', '升级', 'Mejorar', 'Améliorer', 'Upgrade'],
    'plan.title': ['Simple pricing for real workflows', '실제 작업에 맞춘 단순한 요금제', '実務に合わせたシンプルな料金', '为真实工作设计的简单价格', 'Precios simples para trabajo real', 'Des tarifs simples pour le vrai travail', 'Einfache Preise für echte Arbeit'],
    'plan.sub': ['Start free. Upgrade when your files get long.', '무료로 시작하고, 파일이 길어지면 업그레이드하세요.', '無料で始めて、長いファイルでアップグレード。', '免费开始，文件变长时再升级。', 'Empieza gratis. Mejora cuando tus archivos crezcan.', 'Commencez gratuitement, évoluez quand vos fichiers grandissent.', 'Kostenlos starten, bei längeren Dateien upgraden.'],
    'plan.freeP': ['Free · $0', '무료 · $0', '無料 · $0', '免费 · $0', 'Gratis · $0', 'Gratuit · 0 $', 'Kostenlos · 0 $'],
    'plan.freeD': ['Format conversion, time shift, cleanup and a 20-cue AI preview.', '형식 변환·타이밍 이동·정리, 그리고 20큐 AI 미리보기.', '形式変換・タイミング調整・整理と 20 キューの AI プレビュー。', '格式转换、时间偏移、清理，以及 20 条 AI 预览。', 'Conversión, desplazamiento, limpieza y 20 diálogos de IA.', 'Conversion, décalage, nettoyage et 20 répliques IA.', 'Konvertierung, Zeitversatz, Bereinigung und 20 KI-Zeilen.'],
    'plan.proP': ['Pro · $9/mo', 'Pro · 월 $9', 'Pro · 月 $9', 'Pro · $9/月', 'Pro · 9 $/mes', 'Pro · 9 $/mois', 'Pro · 9 $/Monat'],
    'plan.proD': ['Full-file translation, bilingual export, batch languages, glossary lock.', '전체 번역·이중 자막·다국어 일괄·용어 고정.', '全ファイル翻訳・二言語出力・多言語一括・用語固定。', '整篇翻译、双语导出、多语言批量、术语锁定。', 'Traducción completa, bilingüe, lotes y glosario fijo.', 'Traduction complète, bilingue, lots et glossaire verrouillé.', 'Volle Datei, zweisprachig, Stapel, festes Glossar.'],
    'plan.credP': ['Credits · $5', '크레딧 · $5', 'クレジット · $5', '点数 · $5', 'Créditos · 5 $', 'Crédits · 5 $', 'Guthaben · 5 $'],
    'plan.credD': ['1,000 translation credits. No subscription.', '번역 크레딧 1,000개. 구독 없음.', '翻訳クレジット 1,000。サブスクなし。', '1,000 翻译点数，无需订阅。', '1.000 créditos de traducción, sin suscripción.', '1 000 crédits de traduction, sans abonnement.', '1.000 Übersetzungs-Credits, kein Abo.'],
    'plan.ctaFree': ['Current plan', '현재 플랜', '現在のプラン', '当前方案', 'Plan actual', 'Offre actuelle', 'Aktueller Tarif'],
    'plan.ctaPro': ['Go Pro', 'Pro 시작', 'Pro にする', '升级 Pro', 'Pasar a Pro', 'Passer à Pro', 'Pro wählen'],
    'plan.ctaCred': ['Buy credits', '크레딧 구매', 'クレジット購入', '购买点数', 'Comprar créditos', 'Acheter des crédits', 'Guthaben kaufen'],
    'plan.demoNote': ['Payments are not connected in this MVP. Activate a local demo of Pro to explore every feature — nothing is charged.', '이 MVP에는 결제가 연결되어 있지 않습니다. Pro를 로컬 데모로 켜서 모든 기능을 써 보세요. 결제는 없습니다.', 'この MVP に決済は未接続です。Pro をローカルデモで有効にすると全機能を試せます（課金なし）。', '此 MVP 尚未接入支付。可本地启用 Pro 演示体验全部功能，不会扣款。', 'Este MVP no tiene pagos conectados. Activa una demo local de Pro para probarlo todo, sin cargos.', 'Aucun paiement dans ce MVP. Activez une démo locale de Pro pour tout essayer, sans frais.', 'In diesem MVP sind Zahlungen nicht verbunden. Pro lokal als Demo aktivieren – ohne Kosten.'],
    'plan.activate': ['Activate demo Pro', '데모 Pro 켜기', 'デモ Pro を有効化', '启用演示 Pro', 'Activar Pro demo', 'Activer Pro démo', 'Demo-Pro aktivieren'],
    'plan.active': ['Demo Pro is active', '데모 Pro 활성화됨', 'デモ Pro 有効', '演示 Pro 已启用', 'Pro demo activo', 'Pro démo actif', 'Demo-Pro aktiv'],
    'plan.quota': ['{used}/{limit} free cues used', '무료 큐 {used}/{limit} 사용', '無料 {used}/{limit} 使用', '免费额度 {used}/{limit}', '{used}/{limit} diálogos gratis', '{used}/{limit} répliques gratuites', '{used}/{limit} Gratis-Zeilen'],
    'plan.quotaFull': ['Free preview reached — demo Pro unlocks the full file.', '무료 한도에 도달했습니다. 데모 Pro로 전체 파일을 열 수 있습니다.', '無料枠に達しました。デモ Pro で全体を翻訳できます。', '免费额度已用完，演示 Pro 可解锁整份文件。', 'Límite gratuito alcanzado: Pro demo abre el archivo completo.', 'Limite gratuite atteinte : Pro démo ouvre tout le fichier.', 'Gratis-Limit erreicht – Demo-Pro öffnet die ganze Datei.'],

    'key.title': ['Connect an AI translator', 'AI 번역기 연결', 'AI 翻訳を接続', '连接 AI 翻译', 'Conectar un traductor IA', 'Connecter une IA', 'KI-Übersetzer verbinden'],
    'key.provider': ['Provider', '제공사', 'プロバイダー', '服务商', 'Proveedor', 'Fournisseur', 'Anbieter'],
    'key.model': ['Model', '모델', 'モデル', '模型', 'Modelo', 'Modèle', 'Modell'],
    'key.label': ['API key', 'API 키', 'API キー', 'API 密钥', 'Clave API', 'Clé API', 'API-Schlüssel'],
    'key.hint': ['Stored only in this browser and sent straight to the provider.', '이 브라우저에만 저장되고 제공사로 바로 전송됩니다.', 'このブラウザにのみ保存され、提供元へ直接送信されます。', '仅保存在此浏览器，直接发送给服务商。', 'Solo en este navegador; se envía directo al proveedor.', 'Stockée dans ce navigateur, envoyée au fournisseur.', 'Nur in diesem Browser, direkt an den Anbieter.'],
    'key.save': ['Save key', '키 저장', 'キーを保存', '保存密钥', 'Guardar clave', 'Enregistrer', 'Schlüssel speichern'],
    'key.remove': ['Remove key', '키 삭제', 'キーを削除', '删除密钥', 'Quitar clave', 'Supprimer la clé', 'Schlüssel löschen'],
    'key.note': ['Your key never touches our servers. For production, proxy calls through a serverless function.', '키는 저희 서버를 거치지 않습니다. 실제 서비스에서는 서버리스 함수로 중계하세요.', 'キーは当方サーバーを通りません。本番ではサーバーレス関数経由にしてください。', '密钥不会经过我们的服务器。正式环境请通过无服务器函数中转。', 'Tu clave no pasa por nuestros servidores. En producción, usa una función serverless.', 'Votre clé ne passe pas par nos serveurs. En production, passez par une fonction serverless.', 'Der Schlüssel läuft nicht über unsere Server. Für Produktion über eine Serverless-Funktion leiten.'],
    'key.bad': ['That key looks too short.', '키가 너무 짧습니다.', 'キーが短すぎます。', '密钥太短。', 'La clave es demasiado corta.', 'La clé est trop courte.', 'Der Schlüssel ist zu kurz.'],

    'gloss.title': ['Glossary', '용어집', '用語集', '术语表', 'Glosario', 'Glossaire', 'Glossar'],
    'gloss.desc': ['Lock terms so they always translate the same way.', '용어를 고정해 항상 같은 표현으로 번역합니다.', '用語を固定して常に同じ訳にします。', '锁定术语，始终保持同一译法。', 'Fija términos para que siempre se traduzcan igual.', 'Verrouillez des termes pour une traduction constante.', 'Begriffe festlegen, damit sie immer gleich übersetzt werden.'],
    'gloss.term': ['Source term', '원문 용어', '原語の用語', '原文术语', 'Término original', 'Terme source', 'Ausgangsbegriff'],
    'gloss.tr': ['Translation', '번역어', '訳語', '译法', 'Traducción', 'Traduction', 'Übersetzung'],
    'gloss.add': ['Add term', '용어 추가', '用語を追加', '添加术语', 'Añadir término', 'Ajouter', 'Begriff hinzufügen'],
    'gloss.empty': ['No terms yet.', '아직 용어가 없습니다.', '用語はまだありません。', '还没有术语。', 'Aún no hay términos.', 'Aucun terme.', 'Noch keine Begriffe.'],
    'gloss.delete': ['Delete', '삭제', '削除', '删除', 'Eliminar', 'Supprimer', 'Löschen'],

    'toast.loaded': ['Loaded {n} cues from {fmt}', '{fmt} 파일에서 큐 {n}개를 불러왔습니다', '{fmt} から {n} 件読み込みました', '已从 {fmt} 载入 {n} 条', '{n} diálogos cargados de {fmt}', '{n} répliques chargées ({fmt})', '{n} Zeilen aus {fmt} geladen'],
    'toast.parseErr': ['Could not read this file as a subtitle', '이 파일을 자막으로 읽을 수 없습니다', '字幕として読み取れませんでした', '无法将此文件识别为字幕', 'No se pudo leer como subtítulo', 'Impossible de lire ce fichier', 'Datei nicht als Untertitel lesbar'],
    'toast.translated': ['Translated {n} cues', '큐 {n}개를 번역했습니다', '{n} 件を翻訳しました', '已翻译 {n} 条', '{n} diálogos traducidos', '{n} répliques traduites', '{n} Zeilen übersetzt'],
    'toast.stopped': ['Translation stopped', '번역을 중지했습니다', '翻訳を停止しました', '已停止翻译', 'Traducción detenida', 'Traduction arrêtée', 'Übersetzung gestoppt'],
    'toast.copied': ['Copied to clipboard', '클립보드에 복사했습니다', 'コピーしました', '已复制', 'Copiado', 'Copié', 'Kopiert'],
    'toast.exported': ['Exported {name}', '{name} 내보냄', '{name} を書き出しました', '已导出 {name}', 'Exportado {name}', '{name} exporté', '{name} exportiert'],
    'toast.shifted': ['Shifted {n} cues by {ms} ms', '큐 {n}개를 {ms}ms 이동', '{n} 件を {ms}ms ずらしました', '已移动 {n} 条 {ms}ms', '{n} diálogos movidos {ms} ms', '{n} répliques décalées de {ms} ms', '{n} Zeilen um {ms} ms verschoben'],
    'toast.saved': ['Session saved locally', '작업을 로컬에 저장했습니다', 'ローカルに保存しました', '已本地保存', 'Sesión guardada', 'Session enregistrée', 'Sitzung gespeichert'],
    'toast.restored': ['Restored your last session', '이전 작업을 복원했습니다', '前回の作業を復元しました', '已恢复上次会话', 'Sesión anterior restaurada', 'Session précédente restaurée', 'Letzte Sitzung wiederhergestellt'],
    'toast.quota': ['Free preview covers the first {n} cues — demo Pro unlocks the rest', '무료 미리보기는 처음 {n}큐까지입니다. 데모 Pro로 나머지를 여세요', '無料プレビューは最初の {n} 件まで。デモ Pro で解除', '免费预览仅前 {n} 条，演示 Pro 可解锁', 'La vista gratuita cubre {n} diálogos; Pro demo abre el resto', 'L’aperçu gratuit couvre {n} répliques ; Pro démo ouvre le reste', 'Gratis-Vorschau: {n} Zeilen – Demo-Pro öffnet den Rest'],
    'toast.needKey': ['Add an API key, or switch back to demo mode', 'API 키를 넣거나 데모 모드로 돌아가세요', 'API キーを追加するか、デモに戻してください', '请添加 API 密钥或切回演示模式', 'Añade una clave API o vuelve al modo demo', 'Ajoutez une clé API ou revenez en mode démo', 'API-Schlüssel hinzufügen oder Demo-Modus wählen'],
    'toast.apiErr': ['API error: {msg}', 'API 오류: {msg}', 'API エラー: {msg}', 'API 错误：{msg}', 'Error de API: {msg}', 'Erreur API : {msg}', 'API-Fehler: {msg}'],
    'toast.demoPartial': ['Demo phrasebook matched {n} of {total} cues', '데모 문장집이 {total}큐 중 {n}개를 번역했습니다', 'デモ辞書が {total} 件中 {n} 件を翻訳しました', '演示词库翻译了 {total} 条中的 {n} 条', 'La demo tradujo {n} de {total} diálogos', 'La démo a traduit {n} répliques sur {total}', 'Demo-Wörterbuch: {n} von {total} Zeilen'],
    'toast.needSel': ['Select cues first', '먼저 큐를 선택하세요', '先にキューを選択してください', '请先选择字幕', 'Selecciona diálogos primero', 'Sélectionnez d’abord des répliques', 'Zuerst Zeilen auswählen'],
    'toast.noTrans': ['{n} cues have no translation and keep the source', '{n}개 큐는 번역이 없어 원문으로 나갑니다', '{n} 件は未翻訳のまま原文で出力されます', '{n} 条未翻译，将输出原文', '{n} diálogos sin traducción conservan el original', '{n} répliques non traduites gardent la source', '{n} Zeilen ohne Übersetzung behalten das Original'],
    'toast.noApiInDemo': ['Demo mode is on — add a key for your own files', '데모 모드입니다. 내 파일은 API 키가 필요합니다', 'デモモードです。自分のファイルにはキーが必要です', '当前为演示模式，翻译自己的文件需密钥', 'Modo demo: añade una clave para tus archivos', 'Mode démo : ajoutez une clé pour vos fichiers', 'Demo-Modus: Für eigene Dateien einen Schlüssel eintragen'],
    'toast.cancelled': ['Cancelled', '취소했습니다', 'キャンセルしました', '已取消', 'Cancelado', 'Annulé', 'Abgebrochen'],
    'toast.invalidTime': ['Use a timecode like 00:00:01,000', '00:00:01,000 형식으로 입력하세요', '00:00:01,000 の形式で入力してください', '请使用 00:00:01,000 格式', 'Usa un formato como 00:00:01,000', 'Format attendu : 00:00:01,000', 'Format wie 00:00:01,000 verwenden'],

    'prev.title': ['Preview', '미리보기', 'プレビュー', '预览', 'Vista previa', 'Aperçu', 'Vorschau'],
    'prev.play': ['Play', '재생', '再生', '播放', 'Reproducir', 'Lire', 'Abspielen'],
    'prev.pause': ['Pause', '일시정지', '一時停止', '暂停', 'Pausa', 'Pause', 'Pause'],
    'prev.hint': ['Timeline preview of the exported subtitles.', '내보낼 자막의 타임라인 미리보기입니다.', '書き出す字幕のタイムライン確認です。', '导出字幕的时间轴预览。', 'Vista de la línea de tiempo exportada.', 'Aperçu de la timeline exportée.', 'Zeitleisten-Vorschau des Exports.'],

    'common.close': ['Close', '닫기', '閉じる', '关闭', 'Cerrar', 'Fermer', 'Schließen'],
    'common.cancel': ['Cancel', '취소', 'キャンセル', '取消', 'Cancelar', 'Annuler', 'Abbrechen'],
    'common.save': ['Save', '저장', '保存', '保存', 'Guardar', 'Enregistrer', 'Speichern'],
    'common.reset': ['Reset', '초기화', 'リセット', '重置', 'Restablecer', 'Réinitialiser', 'Zurücksetzen'],
    'common.shortcuts': ['Keyboard shortcuts', '키보드 단축키', 'ショートカット', '快捷键', 'Atajos', 'Raccourcis', 'Tastenkürzel'],
    'common.demo': ['Demo', '데모', 'デモ', '演示', 'Demo', 'Démo', 'Demo'],
    'common.free': ['Free', '무료', '無料', '免费', 'Gratis', 'Gratuit', 'Kostenlos'],
    'common.pro': ['Pro', 'Pro', 'Pro', 'Pro', 'Pro', 'Pro', 'Pro'],
    'common.new': ['New', '새 작업', '新規', '新建', 'Nuevo', 'Nouveau', 'Neu'],
    'common.offline': ['Works offline', '오프라인 동작', 'オフライン対応', '可离线使用', 'Funciona sin conexión', 'Fonctionne hors ligne', 'Offline nutzbar'],
    'footer.note': ['CueLingo MVP · runs entirely in your browser · no upload, no account', 'CueLingo MVP · 브라우저에서만 동작 · 업로드 없음 · 계정 없음', 'CueLingo MVP · ブラウザ内で完結 · アップロードなし · アカウント不要', 'CueLingo MVP · 完全在浏览器运行 · 不上传 · 无需账号', 'CueLingo MVP · todo en el navegador · sin subidas ni cuentas', 'CueLingo MVP · tout dans le navigateur · sans envoi ni compte', 'CueLingo MVP · läuft im Browser · kein Upload, kein Konto'],

    'shortcut.title': ['Keyboard shortcuts', '키보드 단축키', 'キーボードショートカット', '键盘快捷键', 'Atajos de teclado', 'Raccourcis clavier', 'Tastenkürzel'],
    'shortcut.translate': ['Translate all', '전체 번역', 'すべて翻訳', '全部翻译', 'Traducir todo', 'Tout traduire', 'Alles übersetzen'],
    'shortcut.export': ['Open export', '내보내기 열기', '書き出しを開く', '打开导出', 'Abrir exportación', 'Ouvrir l’export', 'Export öffnen'],
    'shortcut.undo': ['Undo', '실행 취소', '元に戻す', '撤销', 'Deshacer', 'Annuler', 'Rückgängig'],
    'shortcut.search': ['Search cues', '큐 검색', 'キュー検索', '搜索字幕', 'Buscar', 'Rechercher', 'Suchen'],
    'shortcut.play': ['Play preview', '미리보기 재생', 'プレビュー再生', '播放预览', 'Reproducir', 'Lire l’aperçu', 'Vorschau abspielen']
  };

  function index(lang) {
    for (var i = 0; i < LANGS.length; i++) if (LANGS[i].code === lang) return i;
    return 0;
  }

  function t(lang, key, vars) {
    var row = D[key];
    if (!row) return key;
    var s = row[index(lang)];
    if (s == null) s = row[0];
    if (vars) {
      s = s.replace(/\{(\w+)\}/g, function (m, k) {
        return vars[k] != null ? String(vars[k]) : m;
      });
    }
    return s;
  }

  root.SubI18n = { LANGS: LANGS, D: D, t: t, index: index };
})(typeof globalThis !== 'undefined' ? globalThis : this);
