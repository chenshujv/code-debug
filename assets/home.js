/* 首页逻辑：等所有块注入完成后启动（块之间互相依赖 DOM）。 */
function bootHome(){
  /* 缺块兜底：某块没加载出来时，给缺失的元素补空节点，别让脚本中断 */
  ["subline","q","count","groups","termsTitle","b1","b2","aiLine","termsList","termsFoot","footNote","mTitle","mBody","mBody2","mOk","mClose","modal","loc","rgBadge"].forEach(function(id){
    if(!document.getElementById(id)){ var d=document.createElement("div"); d.id=id; d.style.display="none"; document.body.appendChild(d); }
  });
  var T = function(k){ var d = I18N.dict[LOC] || I18N.dict.en; return d[k] !== undefined ? d[k] : (I18N.dict.en[k] || k); };
  var LOC = localStorage.getItem('cd.locale') || 'en';
  if (I18N.order.indexOf(LOC) < 0) LOC = 'en';
  var sel = document.getElementById('loc');
  I18N.order.forEach(function(l){
    var o = document.createElement('option');
    o.value = l; o.textContent = I18N.name[l]; if (l === LOC) o.selected = true;
    sel.appendChild(o);
  });
  sel.onchange = function(){ localStorage.setItem('cd.locale', sel.value); location.reload(); };

  /* 九语界面文案（协议、署名、术语、副标题） */
  var TXT = {
    en: {    mTitle:'Before you continue',
    mBody:'This site is a personal study project made by <b>chenshujv</b> with AI assistance. Content is provided “as is”, without warranty; AI-generated code and text may contain errors. Nothing is uploaded or tracked.',
    mBody2:'By continuing you agree to these terms and to use the material for personal learning only.', ok:'I understand', close:'Close',
    foot:'If a page fails to load, serve the folder over HTTP (file:// blocks some features).', termsTitle:'Terms · Attribution · AI notice', bAuthor:'Author',
    bAI:'AI', aiLine:'Implemented with AI assistance. Generated content may contain errors; verify before relying on it.',
    t1:'Personal study use. Provided “as is”, without warranty of any kind.', t2:'Assembly cores are educational models, not cycle-accurate simulators.',
    t3:'No tracking, no uploads: every interpreter runs inside your browser.', t4:'No watermark is injected by this page; any overlay is added by a downloader.',
    termsFoot:'Continuing to any workbench means you have read and accepted these terms.',
    subline:'45 workbenches · 19 instruction sets · 17 languages · 6 formats · 3 tools', filter:'Filter: python, ARM, JSON, regex…', benches:'benches',
    open:'Open →'},
    zh: {    mTitle:'继续之前', mBody:'本站是 <b>chenshujv</b> 的个人学习项目，制作过程中使用了 AI 辅助。内容按「现状」提供，不附任何担保；AI 生成的代码与文字可能有错。本站不做上传与追踪。', mBody2:'继续访问即表示你同意上述条款，且仅将内容用于个人学习。',
    ok:'我已了解', close:'关闭', foot:'若某个页面打不开，请用 HTTP 方式访问该目录（file:// 会限制部分功能）。', termsTitle:'条款 · 署名 · AI 说明', bAuthor:'作者', bAI:'AI',
    aiLine:'在 AI 辅助下实现。生成内容可能有错，采用前请自行核实。', t1:'仅供个人学习。按「现状」提供，不附任何担保。', t2:'汇编核心是教学模型，不是周期精确的模拟器。', t3:'不追踪、不上传：所有解释器都在你的浏览器内运行。',
    t4:'本页不注入水印；若出现悬浮角标，那是下载器添加的。', termsFoot:'继续进入任一工作台，即表示你已阅读并接受上述条款。', subline:'45 个工作台 · 19 套指令集 · 17 门语言 · 6 种数据格式 · 3 个工具',
    filter:'筛选：python、ARM、JSON、正则…', benches:'个工作台', open:'打开 →'},
    ja: {    mTitle:'続ける前に', mBody:'本サイトは <b>chenshujv</b> の個人学習プロジェクトで、AI の支援を受けて制作されました。内容は「現状のまま」提供され、保証はありません。AI 生成物には誤りがあり得ます。アップロードや追跡は行いません。',
    mBody2:'続行すると、これらの条件に同意し、個人学習の目的でのみ利用することに同意したものとみなされます。', ok:'了解しました', close:'閉じる', foot:'ページが開かない場合は、HTTP でフォルダを配信してください（file:// では一部機能が制限されます）。',
    termsTitle:'条件・クレジット・AI 表記', bAuthor:'作者', bAI:'AI', aiLine:'AI の支援を受けて実装。生成物には誤りがあり得るため、利用前に確認してください。', t1:'個人学習用。「現状のまま」提供され、保証はありません。',
    t2:'アセンブリコアは教育用モデルで、サイクル精度のシミュレータではありません。', t3:'追跡なし、アップロードなし。すべてのインタプリタはブラウザ内で動作します。', t4:'このページは透かしを挿入しません。重なる表示はダウンローダによるものです。',
    termsFoot:'いずれかのワークベンチへ進むと、上記条件を読んで同意したものとみなされます。', subline:'45 ワークベンチ · 19 命令セット · 17 言語 · 6 データ形式 · 3 ツール', filter:'絞り込み：python、ARM、JSON、正規表現…',
    benches:'件', open:'開く →'},
    ko: {    mTitle:'계속하기 전에', mBody:'이 사이트는 <b>chenshujv</b>의 개인 학습 프로젝트이며 AI 지원으로 제작되었습니다. 내용은 “있는 그대로” 제공되며 보증이 없습니다. AI 생성물에는 오류가 있을 수 있습니다. 업로드와 추적은 없습니다.',
    mBody2:'계속하면 본 약관에 동의하며 개인 학습 목적으로만 사용하는 것에 동의합니다.', ok:'확인', close:'닫기', foot:'페이지가 열리지 않으면 HTTP로 폴더를 제공하세요(file:// 는 일부 기능을 제한합니다).',
    termsTitle:'약관 · 출처 · AI 고지', bAuthor:'작성자', bAI:'AI', aiLine:'AI 지원으로 구현했습니다. 생성물에 오류가 있을 수 있으니 사용 전 확인하세요.', t1:'개인 학습용. “있는 그대로” 제공되며 보증이 없습니다.',
    t2:'어셈블리 코어는 교육용 모델이며 사이클 정확한 시뮬레이터가 아닙니다.', t3:'추적 없음, 업로드 없음. 모든 인터프리터는 브라우저에서 실행됩니다.', t4:'이 페이지는 워터마크를 넣지 않습니다. 겹쳐 보이는 표시는 다운로더가 추가한 것입니다.',
    termsFoot:'워크벤치로 이동하면 위 약관을 읽고 동의한 것으로 간주합니다.', subline:'45개 워크벤치 · 19개 명령어 세트 · 17개 언어 · 6개 형식 · 3개 도구', filter:'필터: python, ARM, JSON, 정규식…', benches:'개',
    open:'열기 →'},
    es: {    mTitle:'Antes de continuar',
    mBody:'Este sitio es un proyecto personal de estudio de <b>chenshujv</b>, hecho con asistencia de IA. El contenido se ofrece «tal cual», sin garantía; el material generado por IA puede contener errores. No se sube ni se rastrea nada.',
    mBody2:'Al continuar aceptas estos términos y el uso del material solo para aprendizaje personal.', ok:'Entendido', close:'Cerrar',
    foot:'Si una página no carga, sirve la carpeta por HTTP (file:// bloquea algunas funciones).', termsTitle:'Términos · Autoría · Aviso de IA',
    bAuthor:'Autor', bAI:'IA', aiLine:'Implementado con asistencia de IA. El contenido generado puede tener errores; verifícalo antes de usarlo.',
    t1:'Solo para estudio personal. Se ofrece «tal cual», sin garantía.',
    t2:'Los núcleos ensambladores son modelos didácticos, no simuladores exactos por ciclos.',
    t3:'Sin rastreo ni subidas: todos los intérpretes se ejecutan en tu navegador.',
    t4:'Esta página no inserta marcas de agua; cualquier superposición la añade un descargador.',
    termsFoot:'Al entrar en cualquier banco aceptas haber leído estos términos.',
    subline:'45 bancos · 19 conjuntos de instrucciones · 17 lenguajes · 6 formatos · 3 herramientas', filter:'Filtrar: python, ARM, JSON, regex…',
    benches:'bancos', open:'Abrir →'},
    fr: {    mTitle:'Avant de continuer',
    mBody:'Ce site est un projet personnel d’étude de <b>chenshujv</b>, réalisé avec l’assistance d’une IA. Le contenu est fourni « en l’état », sans garantie ; le contenu généré par IA peut contenir des erreurs. Rien n’est envoyé ni suivi.',
    mBody2:'En continuant, vous acceptez ces conditions et l’usage du matériel pour votre apprentissage personnel uniquement.', ok:'Je comprends',
    close:'Fermer', foot:'Si une page ne s’ouvre pas, servez le dossier en HTTP (file:// bloque certaines fonctions).',
    termsTitle:'Conditions · Attribution · Avis IA', bAuthor:'Auteur', bAI:'IA',
    aiLine:'Implémenté avec l’assistance d’une IA. Le contenu généré peut contenir des erreurs ; vérifiez avant de l’utiliser.',
    t1:'Usage personnel d’étude. Fourni « en l’état », sans garantie.',
    t2:'Les noyaux assembleur sont des modèles pédagogiques, non des simulateurs exacts au cycle.',
    t3:'Aucun suivi, aucun envoi : tous les interpréteurs tournent dans votre navigateur.',
    t4:'Cette page n’insère aucun filigrane ; toute superposition vient du téléchargeur.',
    termsFoot:'Entrer dans un atelier vaut acceptation de ces conditions.', subline:'45 ateliers · 19 jeux d’instructions · 17 langages · 6 formats · 3 outils',
    filter:'Filtrer : python, ARM, JSON, regex…', benches:'ateliers', open:'Ouvrir →'},
    de: {    mTitle:'Bevor es weitergeht',
    mBody:'Diese Seite ist ein persönliches Lernprojekt von <b>chenshujv</b>, mit KI-Unterstützung erstellt. Inhalte werden „wie besehen“ ohne Gewähr bereitgestellt; KI-erzeugte Inhalte können Fehler enthalten. Es wird nichts hochgeladen oder verfolgt.',
    mBody2:'Mit dem Fortfahren akzeptierst du diese Bedingungen und die Nutzung nur zum eigenen Lernen.', ok:'Verstanden', close:'Schließen',
    foot:'Lädt eine Seite nicht, liefere den Ordner über HTTP (file:// blockiert manche Funktionen).', termsTitle:'Bedingungen · Urheber · KI-Hinweis',
    bAuthor:'Autor', bAI:'KI', aiLine:'Mit KI-Unterstützung umgesetzt. Erzeugte Inhalte können Fehler enthalten; vor Nutzung prüfen.',
    t1:'Nur zum eigenen Lernen. Bereitgestellt „wie besehen“, ohne Gewähr.', t2:'Assembler-Kerne sind Lehrmodelle, keine taktgenauen Simulatoren.',
    t3:'Kein Tracking, keine Uploads: alle Interpreter laufen im Browser.', t4:'Diese Seite fügt kein Wasserzeichen ein; Überlagerungen stammen vom Downloader.',
    termsFoot:'Wer einen Arbeitsplatz öffnet, akzeptiert diese Bedingungen.', subline:'45 Werkbänke · 19 Befehlssätze · 17 Sprachen · 6 Formate · 3 Werkzeuge',
    filter:'Filter: python, ARM, JSON, Regex…', benches:'Werkbänke', open:'Öffnen →'},
    ru: {    mTitle:'Прежде чем продолжить',
    mBody:'Этот сайт — личный учебный проект <b>chenshujv</b>, сделанный с помощью ИИ. Содержимое предоставляется «как есть», без гарантий; созданные ИИ тексты и код могут содержать ошибки. Ничего не загружается и не отслеживается.',
    mBody2:'Продолжая, вы принимаете эти условия и обязуетесь использовать материалы только для личного обучения.', ok:'Понятно', close:'Закрыть',
    foot:'Если страница не открывается, отдайте папку по HTTP (file:// блокирует часть функций).', termsTitle:'Условия · Авторство · Уведомление об ИИ',
    bAuthor:'Автор', bAI:'ИИ', aiLine:'Реализовано с помощью ИИ. Созданный контент может содержать ошибки; проверяйте перед использованием.',
    t1:'Только для личного изучения. Предоставляется «как есть», без гарантий.', t2:'Ядра ассемблера — учебные модели, а не такт-точные симуляторы.',
    t3:'Без слежки и загрузок: все интерпретаторы работают в браузере.', t4:'Эта страница не вставляет водяные знаки; наложения добавляет загрузчик.',
    termsFoot:'Переход в любой стенд означает согласие с этими условиями.', subline:'45 стендов · 19 систем команд · 17 языков · 6 форматов · 3 инструмента',
    filter:'Фильтр: python, ARM, JSON, regex…', benches:'стендов', open:'Открыть →'},
    pt: {    mTitle:'Antes de continuar',
    mBody:'Este site é um projeto pessoal de estudo de <b>chenshujv</b>, feito com assistência de IA. O conteúdo é fornecido “como está”, sem garantias; material gerado por IA pode conter erros. Nada é enviado ou rastreado.',
    mBody2:'Ao continuar você aceita estes termos e o uso do material apenas para aprendizado pessoal.', ok:'Entendi', close:'Fechar',
    foot:'Se uma página não abrir, sirva a pasta por HTTP (file:// bloqueia alguns recursos).', termsTitle:'Termos · Autoria · Aviso de IA', bAuthor:'Autor',
    bAI:'IA', aiLine:'Implementado com assistência de IA. Conteúdo gerado pode conter erros; verifique antes de usar.',
    t1:'Apenas para estudo pessoal. Fornecido “como está”, sem garantias.', t2:'Núcleos assembly são modelos didáticos, não simuladores exatos por ciclo.',
    t3:'Sem rastreamento e sem uploads: todos os interpretadores rodam no navegador.', t4:'Esta página não insere marca d’água; sobreposições vêm do baixador.',
    termsFoot:'Entrar em qualquer bancada significa aceitar estes termos.',
    subline:'45 bancadas · 19 conjuntos de instruções · 17 linguagens · 6 formatos · 3 ferramentas', filter:'Filtrar: python, ARM, JSON, regex…',
    benches:'bancadas', open:'Abrir →'}
  };
  var t = TXT[LOC] || TXT.en;

  document.getElementById('subline').textContent = t.subline;
  document.getElementById('q').placeholder = t.filter;
  document.getElementById('termsTitle').textContent = t.termsTitle;
  document.getElementById('b1').textContent = t.bAuthor;
  document.getElementById('b2').textContent = t.bAI;
  document.getElementById('aiLine').textContent = t.aiLine;
  var tl = document.getElementById('termsList');
  tl.innerHTML = '<li>'+t.t1+'</li><li>'+t.t2+'</li><li>'+t.t3+'</li><li>'+t.t4+'</li>';
  document.getElementById('termsFoot').textContent = t.termsFoot;

  var all = [];
  REG.groups.forEach(function(g){
    var list = g.id === 'asm' ? REG.asm : g.id === 'prog' ? REG.prog : g.id === 'data' ? REG.data : REG.tool;
    all.push({ g: g, list: list });
  });

  function desc(x){
    var d = (LOC === 'zh' && x.zh) ? x.zh : (x.zh && LOC === 'zh' ? x.zh : x.en);
    if (LOC === 'zh' && x.zh) return x.zh;
    return x.en || '';
  }
  function render(kw){
    var host = document.getElementById('groups');
    host.innerHTML = '';
    var total = 0;
    all.forEach(function(grp){
      var hits = grp.list.filter(function(x){
        if (!kw) return true;
        return (x.name + ' ' + (x.en || '') + ' ' + (x.zh || '') + ' ' + x.id).toLowerCase().indexOf(kw) >= 0;
      });
      if (!hits.length) return;
      total += hits.length;
      var h2 = document.createElement('div');
      h2.className = 'cf-group-title';
      h2.textContent = grp.g[LOC] || grp.g.en;
      host.appendChild(h2);
      try{ var rb=document.getElementById('rgBadge'); if(rb&&window.CD_ENV){ rb.textContent=(CD_ENV.region==='cn'?'国内通道':'海外通道')+' · '+CD_ENV.regionSource; } }catch(e){}
  var grid = document.createElement('div');
      grid.className = 'cf-grid';
      hits.forEach(function(x){
        var a = document.createElement('a');
        a.className = 'cf-tile';
        a.href = 'lang/' + x.id + '.html';
        a.innerHTML = '<b>' + x.name + '</b><span>' + (desc(x) || '') + '</span><div class="go">' + t.open + '</div>';
        grid.appendChild(a);
      });
      host.appendChild(grid);
    });
    document.getElementById('count').textContent = total + ' / ' + all.reduce(function(n, g){ return n + g.list.length; }, 0) + ' ' + t.benches;
  }
  render('');
  var q = document.getElementById('q');
  q.oninput = function(){ render(q.value.trim().toLowerCase()); };


  document.getElementById('mTitle').textContent = t.mTitle;
  document.getElementById('mBody').innerHTML = t.mBody;
  document.getElementById('mBody2').textContent = t.mBody2;
  document.getElementById('mOk').textContent = t.ok;
  document.getElementById('mClose').textContent = t.close;
  document.getElementById('footNote').textContent = t.foot;

  var modal = document.getElementById('modal');
  if (localStorage.getItem('cd.terms') === '1') modal.classList.add('hide');
  document.getElementById('mOk').onclick = function(){ localStorage.setItem('cd.terms', '1'); modal.classList.add('hide'); };
  document.getElementById('mClose').onclick = function(){ modal.classList.add('hide'); };

}
if (window.CHUNKS && document.readyState !== "complete") {
  document.addEventListener("chunks:all", bootHome, { once:true });
  /* 兜底：块加载失败也启动，页面不至于空白 */
  setTimeout(function(){ try{ bootHome(); }catch(e){} }, 4000);
} else {
  bootHome();
}
