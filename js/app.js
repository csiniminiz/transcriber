const WHISPER_URL = 'http://127.0.0.1:8080';
const DIARIZE_URL = 'http://127.0.0.1:8765';

/* Transcriber — standalone, dependency-free local Whisper front-end. */
(function () {
  'use strict';

  // ---------------------------------------------------------------- config
  const SAMPLE_RATE = 16000;
  const LIVE_CHUNK_SECONDS = 6;
  const OVERLAP_SECONDS = 0.5;
  const FILE_CHUNK_SECONDS = 30;
  const STORAGE_KEY = 'transcriber.v1';
  const AUDIO_DB_NAME = 'transcriber.audio';
  const AUDIO_STORE = 'audio';
  const DEFAULT_SPEAKERS = ['Speaker 1', 'Speaker 2'];
  const AI_DEFAULT_MODEL = 'qwen2.5:7b';
  const AI_DOWN_MESSAGE = 'Ollama is not running — start it (ollama serve) and pull a model';
  // Whisper's supported languages (code:name). "auto" lets the backend detect.
  const LANGUAGES = ('en:English,zh:Chinese,de:German,es:Spanish,ru:Russian,ko:Korean,' +
    'fr:French,ja:Japanese,pt:Portuguese,tr:Turkish,pl:Polish,ca:Catalan,nl:Dutch,' +
    'ar:Arabic,sv:Swedish,it:Italian,id:Indonesian,hi:Hindi,fi:Finnish,vi:Vietnamese,' +
    'he:Hebrew,uk:Ukrainian,el:Greek,ms:Malay,cs:Czech,ro:Romanian,da:Danish,hu:Hungarian,' +
    'ta:Tamil,no:Norwegian,th:Thai,ur:Urdu,hr:Croatian,bg:Bulgarian,lt:Lithuanian,la:Latin,' +
    'mi:Maori,ml:Malayalam,cy:Welsh,sk:Slovak,te:Telugu,fa:Persian,lv:Latvian,bn:Bengali,' +
    'sr:Serbian,az:Azerbaijani,sl:Slovenian,kn:Kannada,et:Estonian,mk:Macedonian,br:Breton,' +
    'eu:Basque,is:Icelandic,hy:Armenian,ne:Nepali,mn:Mongolian,bs:Bosnian,kk:Kazakh,sq:Albanian,' +
    'sw:Swahili,gl:Galician,mr:Marathi,pa:Punjabi,si:Sinhala,km:Khmer,sn:Shona,yo:Yoruba,' +
    'so:Somali,af:Afrikaans,oc:Occitan,ka:Georgian,be:Belarusian,tg:Tajik,sd:Sindhi,' +
    'gu:Gujarati,am:Amharic,yi:Yiddish,lo:Lao,uz:Uzbek,fo:Faroese,ht:Haitian Creole,' +
    'ps:Pashto,tk:Turkmen,nn:Nynorsk,mt:Maltese,sa:Sanskrit,lb:Luxembourgish,my:Burmese,' +
    'bo:Tibetan,tl:Tagalog,mg:Malagasy,as:Assamese,tt:Tatar,haw:Hawaiian,ln:Lingala,' +
    'ha:Hausa,ba:Bashkir,jw:Javanese,su:Sundanese,yue:Cantonese')
    .split(',').map(function (pair) {
      const bits = pair.split(':');
      return { code: bits[0], name: bits[1] };
    });
  const DEFAULT_LANGUAGE = 'auto';

  const ZODIAC = [
    { name: 'Aries', glyph: '♈' },
    { name: 'Taurus', glyph: '♉' },
    { name: 'Gemini', glyph: '♊' },
    { name: 'Cancer', glyph: '♋' },
    { name: 'Leo', glyph: '♌' },
    { name: 'Virgo', glyph: '♍' },
    { name: 'Libra', glyph: '♎' },
    { name: 'Scorpio', glyph: '♏' },
    { name: 'Sagittarius', glyph: '♐' },
    { name: 'Capricorn', glyph: '♑' },
    { name: 'Aquarius', glyph: '♒' },
    { name: 'Pisces', glyph: '♓' }
  ];
  const HOROSCOPE_OPENERS = [
    'An unexpected message is about to brighten your day.',
    'Your intuition is sharper than usual today.',
    'A small opportunity is hiding in plain sight.',
    'Someone is quietly appreciating your effort.',
    'The universe is leaving you a helpful sign.',
    'A routine task is about to turn into something surprisingly enjoyable.',
    'You are closer to a breakthrough than you realize.',
    'A small risk today could pay off in a lovely way.'
  ];
  const HOROSCOPE_ADVICE = [
    'Trust your first instinct and keep notes.',
    'Say the brave thing, then make space for yourself.',
    'Double-check the details before making the big decision.',
    'Share the credit; teamwork makes the day smoother.',
    'Take the scenic route — the detour is where the good stuff happens.',
    'Protect your energy like it matters.',
    'Wear the lucky color and let the day surprise you.',
    'Ask for help before you reach your limit.'
  ];
  const HOROSCOPE_COLORS = [
    'hot pink', 'lime green', 'teal', 'tangerine',
    'lavender', 'cherry red', 'bubblegum pink', 'midnight blue'
  ];

  function currentZodiacName() {
    const now = new Date();
    const month = now.getMonth() + 1;
    const day = now.getDate();
    const cuts = [
      [1, 20, 'Aquarius'], [2, 19, 'Pisces'], [3, 21, 'Aries'],
      [4, 20, 'Taurus'], [5, 21, 'Gemini'], [6, 21, 'Cancer'],
      [7, 23, 'Leo'], [8, 23, 'Virgo'], [9, 23, 'Libra'],
      [10, 23, 'Scorpio'], [11, 22, 'Sagittarius'], [12, 22, 'Capricorn']
    ];
    let name = 'Capricorn';
    for (let i = 0; i < cuts.length; i++) {
      if (month > cuts[i][0] || (month === cuts[i][0] && day >= cuts[i][1])) {
        name = cuts[i][2];
      }
    }
    return name;
  }

  function hashString(str) {
    let hash = 2166136261;
    for (let i = 0; i < str.length; i++) {
      hash ^= str.charCodeAt(i);
      hash = Math.imul(hash, 16777619);
    }
    return hash >>> 0;
  }
  const AI_PROMPTS = {
    summarize: 'You are a transcription assistant. Summarize the following transcript concisely, preserving key facts, names, decisions and timestamps.',
    actions: 'You are a transcription assistant. Extract action items, decisions, and follow-ups from the following transcript as a short bulleted list.',
    categorize: 'You are a transcription assistant. Categorize the transcript into a few labelled topic sections and return a short outline.',
    ask: 'You are a transcription assistant answering questions about the transcript.'
  };
  const THEMATIC_CODING_SYSTEM = 'You are a qualitative research assistant performing inductive open coding. ' +
    'Return JSON only, with no markdown. Use the transcript language for code labels and definitions. ' +
    'Copy quotes exactly from the transcript; never invent quotes.';
  const THEMATIC_THEME_SYSTEM = 'You are a qualitative research assistant clustering codes into candidate themes. ' +
    'Return JSON only, with no markdown. Use the transcript language. ' +
    'Only use evidence that appears in the supplied codebook; never invent quotes.';
  const THEMATIC_MERGE_SYSTEM = 'You are a qualitative research assistant tidying an inductive codebook. ' +
    'Return JSON only, with no markdown. Merge only codes that clearly mean the same thing. ' +
    'Never invent code labels.';
  const DIARIZE_DOWN_MESSAGE = 'Diarization service not running — start server/diarize.py';

  // ---------------------------------------------------------------- utility layer
  function el(tag, attrs, children) {
    const parts = String(tag).split(/([.#])/);
    const name = parts.shift() || 'div';
    const node = document.createElement(name);
    let cls = '';
    for (let i = 0; i < parts.length; i += 2) {
      if (parts[i] === '.') cls += ' ' + parts[i + 1];
      else if (parts[i] === '#') node.id = parts[i + 1];
    }
    if (cls) node.className = cls.trim();

    if (attrs && (typeof attrs !== 'object' || attrs.nodeType || Array.isArray(attrs))) {
      children = attrs;
      attrs = null;
    }
    if (attrs) {
      for (const key in attrs) {
        const value = attrs[key];
        if (value === null || value === undefined || value === false) continue;
        if (key === 'class') node.className += ' ' + value;
        else if (key === 'style' && typeof value === 'object') Object.assign(node.style, value);
        else if (key === 'html') node.innerHTML = value;
        else if (key === 'text') node.textContent = value;
        else if (key === 'dataset') Object.assign(node.dataset, value);
        else if (key.startsWith('on') && typeof value === 'function') node.addEventListener(key.slice(2).toLowerCase(), value);
        else if (key === 'value') node.value = value;
        else if (key === 'checked' || key === 'selected' || key === 'disabled') node[key] = !!value;
        else node.setAttribute(key, value === true ? '' : value);
      }
    }
    if (children !== null && children !== undefined) {
      if (!Array.isArray(children)) children = [children];
      for (const child of children.flat(3)) {
        if (child === null || child === undefined || child === false) continue;
        node.appendChild(child.nodeType ? child : document.createTextNode(String(child)));
      }
    }
    return node;
  }

  function svg(id, cls) {
    const ns = 'http://www.w3.org/2000/svg';
    const s = document.createElementNS(ns, 'svg');
    if (cls) s.setAttribute('class', cls);
    const use = document.createElementNS(ns, 'use');
    use.setAttribute('href', '#i-' + id);
    s.appendChild(use);
    return s;
  }

  function esc(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function uid(prefix) {
    return (prefix || 'id') + '_' + Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-3);
  }

  function debounce(fn, ms) {
    let timer;
    const wrapped = function () {
      const args = arguments;
      clearTimeout(timer);
      timer = setTimeout(function () { fn.apply(null, args); }, ms);
    };
    wrapped.cancel = function () { clearTimeout(timer); };
    wrapped.flush = function () { clearTimeout(timer); fn.apply(null, arguments); };
    return wrapped;
  }

  function pad2(n) {
    return String(n).padStart(2, '0');
  }

  function fmtClock(ms) {
    const total = Math.max(0, Math.floor(Number(ms) / 1000) || 0);
    const hours = Math.floor(total / 3600);
    const minutes = Math.floor((total % 3600) / 60);
    const seconds = total % 60;
    if (hours > 0) return hours + ':' + pad2(minutes) + ':' + pad2(seconds);
    return pad2(minutes) + ':' + pad2(seconds);
  }

  function fmtRange(seg) {
    const start = fmtClock(seg.ts);
    if (!seg.end || seg.end <= seg.ts) return start;
    const end = fmtClock(seg.end);
    return end === start ? start : start + '–' + end;
  }

  function fmtDate(ts) {
    const date = new Date(Number(ts) || Date.now());
    return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }) +
      ' · ' + date.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  }

  function fmtRelative(ts) {
    const diff = Date.now() - Number(ts || 0);
    if (diff < 60000) return 'just now';
    if (diff < 3600000) return Math.floor(diff / 60000) + 'm ago';
    if (diff < 86400000) return Math.floor(diff / 3600000) + 'h ago';
    if (diff < 604800000) return Math.floor(diff / 86400000) + 'd ago';
    return new Date(Number(ts)).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  }

  const PALETTE = ['#ff2d95', '#ff7a00', '#00c1c1', '#8ed600', '#c74dff', '#e6007e', '#ffb000', '#00a6a6', '#ff5f7e', '#a400b8'];

  function colorFor(str) {
    let hash = 0;
    str = String(str || '');
    for (let i = 0; i < str.length; i++) hash = (hash * 31 + str.charCodeAt(i)) >>> 0;
    return PALETTE[hash % PALETTE.length];
  }

  function initials(str) {
    const parts = String(str || '?').trim().split(/\s+/).filter(Boolean);
    if (!parts.length) return '?';
    return (parts[0][0] + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase();
  }

  // ---------------------------------------------------------------- persistence
  function seedState() {
    const id = uid('tr');
    const now = Date.now();
    return {
      transcripts: [{
        id: id, title: 'Untitled', created: now, updated: now, segments: [],
        audioDurationMs: 0, audioName: '', audioUpdated: 0
      }],
      speakers: DEFAULT_SPEAKERS.slice(),
      activeSpeaker: DEFAULT_SPEAKERS[0],
      selectedId: id,
      aiModel: AI_DEFAULT_MODEL,
      aiScope: 'current',
      aiOpen: true,
      wsTab: 'transcript',
      railWidth: 320,
      language: DEFAULT_LANGUAGE,
      autoSpeakers: false,
      fastSpeakers: false,
      inputDevice: '',
      notifyDone: true,
      notifyTouched: false,
      theme: 'light',
      zodiac: ''
    };
  }

  function normalizeState(raw) {
    const out = seedState();
    if (!raw || typeof raw !== 'object') return out;

    if (Array.isArray(raw.transcripts)) {
      const transcripts = raw.transcripts.map(function (t) {
        if (!t || typeof t !== 'object') return null;
        const created = Number(t.created) || Date.now();
        const segments = Array.isArray(t.segments) ? t.segments.map(function (s) {
          if (!s || typeof s !== 'object') return null;
          const ts = Number.isFinite(Number(s.ts)) ? Math.max(0, Math.round(Number(s.ts))) : 0;
          const end = Number(s.end);
          const segEnd = Number.isFinite(end) && end > 0 ? Math.max(ts, Math.round(end)) : null;
          const text = String(s.text == null ? '' : s.text);
          const marks = Array.isArray(s.marks) ? s.marks.map(function (m) {
            if (!m || typeof m !== 'object') return null;
            const mTs = Number(m.ts);
            const mEnd = Number(m.end);
            const from = Number(m.from);
            const to = Number(m.to);
            if (!Number.isFinite(mTs) || !Number.isFinite(from) || !Number.isFinite(to)) return null;
            const markFrom = Math.max(0, Math.min(text.length, Math.round(from)));
            const markTo = Math.max(markFrom, Math.min(text.length, Math.round(to)));
            if (markTo <= markFrom) return null;
            return {
              ts: Math.max(0, Math.round(mTs)),
              end: Number.isFinite(mEnd) ? Math.max(0, Math.round(mEnd)) : Math.max(0, Math.round(mTs)),
              from: markFrom,
              to: markTo
            };
          }).filter(Boolean) : [];
          const words = Array.isArray(s.words) ? s.words.map(function (w) {
            if (!w || typeof w !== 'object') return null;
            const wTs = Number(w.ts);
            const wEnd = Number(w.end);
            const from = Number(w.from);
            const to = Number(w.to);
            if (!Number.isFinite(wTs) || !Number.isFinite(from) || !Number.isFinite(to)) return null;
            const wordFrom = Math.max(0, Math.min(text.length, Math.round(from)));
            const wordTo = Math.max(wordFrom, Math.min(text.length, Math.round(to)));
            if (wordTo <= wordFrom) return null;
            return {
              text: String(w.text || text.slice(wordFrom, wordTo)),
              ts: Math.max(0, Math.round(wTs)),
              end: Number.isFinite(wEnd) ? Math.max(0, Math.round(wEnd)) : Math.max(0, Math.round(wTs)),
              from: wordFrom,
              to: wordTo
            };
          }).filter(Boolean) : [];
          return {
            id: typeof s.id === 'string' && s.id ? s.id : uid('seg'),
            ts: ts,
            end: segEnd,
            speaker: String(s.speaker || 'Speaker 1'),
            text: text,
            marks: marks,
            words: words
          };
        }).filter(Boolean) : [];
        const audioDuration = Number(t.audioDurationMs);
        const transcript = {
          id: typeof t.id === 'string' && t.id ? t.id : uid('tr'),
          title: String(t.title || 'Untitled'),
          created: created,
          updated: Number(t.updated) || created,
          segments: segments,
          audioDurationMs: Number.isFinite(audioDuration) && audioDuration > 0
            ? Math.round(audioDuration) : 0,
          audioName: typeof t.audioName === 'string' ? t.audioName : '',
          audioUpdated: Number(t.audioUpdated) || 0
        };
        mergeSpeakerRuns(transcript, 4000);
        return transcript;
      }).filter(Boolean);
      out.transcripts = transcripts;
    }

    const speakers = Array.isArray(raw.speakers) ? raw.speakers
      .filter(function (s) { return typeof s === 'string' && s.trim(); })
      .map(function (s) { return s.trim(); }) : [];
    out.speakers = speakers.length ? Array.from(new Set(speakers)) : DEFAULT_SPEAKERS.slice();
    out.activeSpeaker = out.speakers.indexOf(raw.activeSpeaker) >= 0 ? raw.activeSpeaker : out.speakers[0];
    out.selectedId = out.transcripts.some(function (t) { return t.id === raw.selectedId; })
      ? raw.selectedId
      : (out.transcripts[0] ? out.transcripts[0].id : null);
    out.aiModel = typeof raw.aiModel === 'string' && raw.aiModel.trim() &&
      raw.aiModel.trim() !== 'llama3.2'
      ? raw.aiModel.trim()
      : AI_DEFAULT_MODEL;
    out.aiScope = raw.aiScope === 'all' ? 'all' : 'current';
    out.aiOpen = raw.aiOpen !== false;
    out.wsTab = raw.wsTab === 'ai' ? 'ai' : 'transcript';
    const railWidth = Number(raw.railWidth);
    out.railWidth = Number.isFinite(railWidth)
      ? Math.max(240, Math.min(480, Math.round(railWidth)))
      : 320;
    out.language = typeof raw.language === 'string' && raw.language !== 'auto' &&
      LANGUAGES.some(function (lang) { return lang.code === raw.language; })
      ? raw.language
      : (raw.language === 'auto' ? 'auto' : DEFAULT_LANGUAGE);
    out.autoSpeakers = raw.autoSpeakers === true;
    out.fastSpeakers = raw.fastSpeakers === true;
    out.inputDevice = typeof raw.inputDevice === 'string' ? raw.inputDevice : '';
    out.notifyTouched = raw.notifyTouched === true;
    out.notifyDone = out.notifyTouched ? raw.notifyDone === true : true;
    out.theme = raw.theme === 'dark' ? 'dark' : 'light';
    out.zodiac = typeof raw.zodiac === 'string' ? raw.zodiac : '';
    return out;
  }

  function loadState() {
    let raw = null;
    try { raw = localStorage.getItem(STORAGE_KEY); } catch (e) { raw = null; }
    if (!raw) return seedState();
    try {
      return normalizeState(JSON.parse(raw));
    } catch (e) {
      return seedState();
    }
  }

  let state = loadState();
  let lastSaved = null;
  let searchQuery = '';
  let segCount = 0;
  let editing = false;
  let cancelEditFn = null;
  let editSession = null;
  let suppressSpeakerClick = false;
  let backendOnline = null;
  let fileBusy = false;
  let pendingFile = null;
  let fileTask = null;
  let fileAbortController = null;
  let fileCancelRequested = false;
  let undoStack = [];
  let progressText = '';
  let aiBusy = false;
  let aiReply = '';
  let aiDownloadName = '';
  let aiRun = null;
  let aiProgressTimer = null;
  let aiAbortController = null;
  const playback = {
    tid: null,
    version: -1,
    url: '',
    durationMs: 0,
    activeIndex: -1,
    dragging: false,
    wasPlaying: false,
    follow: false,
    pendingSeek: null,
    windowKey: null
  };
  let audioDbPromise = null;
  let diarizeBusy = false;
  let inputDeviceLabels = false;

  function current() {
    if (!state.selectedId) return null;
    for (let i = 0; i < state.transcripts.length; i++) {
      if (state.transcripts[i].id === state.selectedId) return state.transcripts[i];
    }
    return null;
  }

  function findTranscript(id) {
    for (let i = 0; i < state.transcripts.length; i++) {
      if (state.transcripts[i].id === id) return state.transcripts[i];
    }
    return null;
  }

  const save = debounce(saveNow, 250);

  function saveNow() {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); } catch (e) { /* unavailable */ }
    lastSaved = Date.now();
    paintSaveState();
  }

  // ---------------------------------------------------------------- DOM refs
  const ui = {
    saveText: document.getElementById('saveText'),
    newBtn: document.getElementById('newBtn'),
    searchInput: document.getElementById('searchInput'),
    transcriptList: document.getElementById('transcriptList'),
    sideCount: document.getElementById('sideCount'),
    ws: document.getElementById('ws'),
    wsEmpty: document.getElementById('wsEmpty'),
    wsTabTranscript: document.getElementById('wsTabTranscript'),
    wsTabAi: document.getElementById('wsTabAi'),
    wsViewTranscript: document.getElementById('wsViewTranscript'),
    wsViewAi: document.getElementById('wsViewAi'),
    railWidthBtn: document.getElementById('railWidthBtn'),
    railResizer: document.getElementById('railResizer'),
    emptyNewBtn: document.getElementById('emptyNewBtn'),
    titleInput: document.getElementById('titleInput'),
    wsMeta: document.getElementById('wsMeta'),
    copyBtn: document.getElementById('copyBtn'),
    mdBtn: document.getElementById('mdBtn'),
    docxBtn: document.getElementById('docxBtn'),
    txtBtn: document.getElementById('txtBtn'),
    delBtn: document.getElementById('delBtn'),
    micBtn: document.getElementById('micBtn'),
    sysBtn: document.getElementById('sysBtn'),
    pauseBtn: document.getElementById('pauseBtn'),
    recDot: document.getElementById('recDot'),
    liveStatus: document.getElementById('liveStatus'),
    clock: document.getElementById('clock'),
    backend: document.getElementById('backend'),
    languageSelect: document.getElementById('languageSelect'),
    interim: document.getElementById('interim'),
    fileBtn: document.getElementById('fileBtn'),
    autoSpeakers: document.getElementById('autoSpeakers'),
    fastSpeakers: document.getElementById('fastSpeakers'),
    inputDevice: document.getElementById('inputDevice'),
    notifyDone: document.getElementById('notifyDone'),
    zodiacSign: document.getElementById('zodiacSign'),
    horoscopeText: document.getElementById('horoscopeText'),
    horoscopeDate: document.getElementById('horoscopeDate'),
    themeBtn: document.getElementById('themeBtn'),
    themeIcon: document.getElementById('themeIcon'),
    themeLabel: document.getElementById('themeLabel'),
    dropOverlay: document.getElementById('dropOverlay'),
    progress: document.getElementById('progress'),
    speakers: document.getElementById('speakers'),
    playback: document.getElementById('playback'),
    playbackAudio: document.getElementById('playbackAudio'),
    playbackPlay: document.getElementById('playbackPlay'),
    playbackPlayIcon: document.getElementById('playbackPlayIcon'),
    playbackName: document.getElementById('playbackName'),
    playbackCurrent: document.getElementById('playbackCurrent'),
    playbackDuration: document.getElementById('playbackDuration'),
    playbackTrack: document.getElementById('playbackTrack'),
    playbackFill: document.getElementById('playbackFill'),
    playbackThumb: document.getElementById('playbackThumb'),
    playbackTip: document.getElementById('playbackTip'),
    segments: document.getElementById('segments'),
    addInput: document.getElementById('addInput'),
    addBtn: document.getElementById('addBtn'),
    undoBtn: document.getElementById('undoBtn'),
    aiCard: document.getElementById('aiCard'),
    aiBody: document.getElementById('aiBody'),
    aiModel: document.getElementById('aiModel'),
    aiModels: document.getElementById('aiModels'),
    aiRefresh: document.getElementById('aiRefresh'),
    aiSummarize: document.getElementById('aiSummarize'),
    aiActionItems: document.getElementById('aiActionItems'),
    aiCategorize: document.getElementById('aiCategorize'),
    aiPrompt: document.getElementById('aiPrompt'),
    aiAsk: document.getElementById('aiAsk'),
    aiOutput: document.getElementById('aiOutput'),
    aiCopy: document.getElementById('aiCopy'),
    aiInsert: document.getElementById('aiInsert'),
    aiThematic: document.getElementById('aiThematic'),
    aiScope: document.getElementById('aiScope'),
    aiDownload: document.getElementById('aiDownload'),
    aiContext: document.getElementById('aiContext'),
    aiProgress: document.getElementById('aiProgress'),
    aiProgressStep: document.getElementById('aiProgressStep'),
    aiProgressDetail: document.getElementById('aiProgressDetail'),
    aiProgressTime: document.getElementById('aiProgressTime'),
    aiProgressSteps: document.getElementById('aiProgressSteps'),
    aiProgressFill: document.getElementById('aiProgressFill'),
    aiProgressElapsed: document.getElementById('aiProgressElapsed'),
    aiCancel: document.getElementById('aiCancel'),
    aiResults: document.querySelector('.ai-results'),
    aiStatus: document.getElementById('aiStatus'),
    aiUsed: document.getElementById('aiUsed'),
    aiDot: document.getElementById('aiDot'),
    diarizeBtn: document.getElementById('diarizeBtn'),
    fileInput: document.getElementById('fileInput'),
    fileTask: document.getElementById('fileTask'),
    fileTaskName: document.getElementById('fileTaskName'),
    fileTaskStatus: document.getElementById('fileTaskStatus'),
    fileTaskSettings: document.getElementById('fileTaskSettings'),
    fileStartBtn: document.getElementById('fileStartBtn'),
    fileCancelBtn: document.getElementById('fileCancelBtn'),
    toasts: document.getElementById('toasts'),
    modalRoot: document.getElementById('modalRoot')
  };

  // ---------------------------------------------------------------- toasts / confirm
  function toast(message, opts) {
    opts = opts || {};
    const node = el('div.toast' + (opts.type ? '.' + opts.type : ''));
    if (opts.html) node.innerHTML = message;
    else node.textContent = message;
    node.setAttribute('role', 'status');
    let removed = false;
    const remove = function () {
      if (removed) return;
      removed = true;
      node.classList.add('leaving');
      setTimeout(function () { node.remove(); }, 200);
    };
    node.addEventListener('click', remove);
    ui.toasts.appendChild(node);
    setTimeout(remove, opts.duration || 3200);
  }

  function notifyDone(t, lines, liveMode) {
    if (!state.notifyDone || typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
    const count = Math.max(0, Number(lines) || 0);
    if (!count) return;
    const title = liveMode ? 'Live transcription saved' : 'Transcription complete';
    const name = t && t.title ? t.title : 'Transcript';
    try {
      const note = new Notification(title, {
        body: name + ' — ' + count + ' paragraph' + (count === 1 ? '' : 's'),
        tag: 'transcriber-done'
      });
      note.onclick = function () {
        try { window.focus(); } catch (e) { /* ignore */ }
        note.close();
      };
    } catch (e) { /* notifications unavailable */ }
  }

  function ensureNotifyPermission() {
    if (!state.notifyDone || typeof Notification === 'undefined') return;
    if (Notification.permission !== 'default') return;
    Notification.requestPermission().then(function (permission) {
      if (permission !== 'granted') {
        state.notifyDone = false;
        state.notifyTouched = true;
        if (ui.notifyDone) ui.notifyDone.checked = false;
        save();
        toast('Notification permission was not granted.', { type: 'error' });
      }
    }).catch(function () { /* ignore */ });
  }

  function confirmDialog(opts) {
    opts = opts || {};
    return new Promise(function (resolve) {
      let closed = false;
      const close = function (value) {
        if (closed) return;
        closed = true;
        document.removeEventListener('keydown', onKey, true);
        backdrop.remove();
        resolve(value);
      };
      const onKey = function (e) {
        if (e.key === 'Escape') { e.preventDefault(); close(false); }
      };
      const cancelBtn = el('button.btn', { type: 'button', text: opts.cancel || 'Cancel' });
      const confirmBtn = el('button.btn' + (opts.danger ? '.danger' : '.primary'), {
        type: 'button',
        text: opts.confirm || 'Confirm'
      });
      cancelBtn.addEventListener('click', function () { close(false); });
      confirmBtn.addEventListener('click', function () { close(true); });

      const box = el('div.modal', { role: 'dialog', 'aria-modal': 'true' }, [
        el('h2', { text: opts.title || 'Are you sure?' }),
        el('p', opts.html ? { html: opts.html } : { text: opts.message || '' }),
        el('div.modal-actions', {}, [cancelBtn, confirmBtn])
      ]);
      const backdrop = el('div.modal-backdrop');
      backdrop.appendChild(box);
      backdrop.addEventListener('click', function (e) { if (e.target === backdrop) close(false); });
      ui.modalRoot.appendChild(backdrop);
      document.addEventListener('keydown', onKey, true);
      setTimeout(function () { confirmBtn.focus(); }, 30);
    });
  }

  function chooseFileAction(fileName) {
    return new Promise(function (resolve) {
      let closed = false;
      const close = function (value) {
        if (closed) return;
        closed = true;
        document.removeEventListener('keydown', onKey, true);
        backdrop.remove();
        resolve(value);
      };
      const onKey = function (e) {
        if (e.key === 'Escape') { e.preventDefault(); close(null); }
      };

      const cancelBtn = el('button.btn', { type: 'button', text: 'Cancel' });
      const addBtn = el('button.btn', { type: 'button', text: 'Add to current' });
      const newBtn = el('button.btn.primary', { type: 'button', text: 'Start new' });
      cancelBtn.addEventListener('click', function () { close(null); });
      addBtn.addEventListener('click', function () { close('add'); });
      newBtn.addEventListener('click', function () { close('new'); });

      const box = el('div.modal', { role: 'dialog', 'aria-modal': 'true' }, [
        el('h2', { text: 'Add recording' }),
        el('p', {
          text: '“' + (fileName || 'This file') + '” — do you want to start a new ' +
            'transcript or add it to the current one?'
        }),
        el('p.modal-note', {
          text: 'Starting a new transcript resets speakers, speaker detection and language to Auto-detect.'
        }),
        el('div.modal-actions', {}, [cancelBtn, addBtn, newBtn])
      ]);
      const backdrop = el('div.modal-backdrop');
      backdrop.appendChild(box);
      backdrop.addEventListener('click', function (e) {
        if (e.target === backdrop) close(null);
      });
      ui.modalRoot.appendChild(backdrop);
      document.addEventListener('keydown', onKey, true);
      setTimeout(function () { newBtn.focus(); }, 30);
    });
  }

  // ---------------------------------------------------------------- painting
  function renderHoroscope() {
    if (!ui.horoscopeText) return;
    const sign = ZODIAC.filter(function (z) { return z.name === state.zodiac; })[0] || ZODIAC[0];
    const now = new Date();
    const key = now.getFullYear() + '-' + (now.getMonth() + 1) + '-' + now.getDate();
    // Use independent date-seeded hashes so two consecutive days cannot
    // accidentally repeat because adjacent bits of one hash happened to match.
    const base = sign.name + '|' + key;
    const opener = HOROSCOPE_OPENERS[hashString(base + '|opener') % HOROSCOPE_OPENERS.length];
    const advice = HOROSCOPE_ADVICE[hashString(base + '|advice') % HOROSCOPE_ADVICE.length];
    const color = HOROSCOPE_COLORS[hashString(base + '|color') % HOROSCOPE_COLORS.length];
    const number = (hashString(base + '|number') % 99) + 1;
    const text = sign.name + ': ' + opener + ' ' + advice +
      ' Lucky color: ' + color + '. Lucky number: ' + number + '.';
    ui.horoscopeText.textContent = text;
    ui.horoscopeText.title = text;
    if (ui.horoscopeDate) {
      ui.horoscopeDate.textContent = now.toLocaleDateString(undefined, {
        month: 'short',
        day: 'numeric'
      });
    }
  }

  function scheduleHoroscopeRefresh() {
    const now = new Date();
    const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 2);
    const delay = Math.max(1000, next.getTime() - now.getTime());
    setTimeout(function () {
      renderHoroscope();
      scheduleHoroscopeRefresh();
    }, delay);
  }

  function applyTheme(theme) {
    const dark = theme === 'dark';
    document.documentElement.setAttribute('data-theme', dark ? 'dark' : 'light');
    if (ui.themeIcon) ui.themeIcon.textContent = dark ? '☾' : '☀';
    if (ui.themeLabel) ui.themeLabel.textContent = dark ? 'Dark' : 'Light';
    if (ui.themeBtn) {
      const label = dark ? 'Switch to light mode' : 'Switch to dark mode';
      ui.themeBtn.title = label;
      ui.themeBtn.setAttribute('aria-label', label);
      ui.themeBtn.setAttribute('aria-pressed', dark ? 'true' : 'false');
    }
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', dark ? '#1a0033' : '#e6007e');
    const favicon = document.querySelector('link[rel="icon"]');
    if (favicon) {
      favicon.href = dark ? 'assets/icon-pixel-128.png' : 'assets/icon-pixel-light-128.png';
    }
  }

  function paintSaveState() {
    if (!ui.saveText) return;
    if (!lastSaved) { ui.saveText.textContent = 'Saved'; return; }
    const d = new Date(lastSaved);
    ui.saveText.textContent = 'Saved ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes());
  }

  function paintBackend() {
    if (!ui.backend) return;
    ui.backend.textContent = backendOnline === null ? 'checking…' : backendOnline ? 'connected' : 'offline';
    ui.backend.className = 'backend-state ' + (backendOnline === null ? 'checking' : backendOnline ? 'ok' : 'bad');
  }

  function setInterim(text) {
    live.interim = text || '';
    if (ui.interim) ui.interim.textContent = live.interim;
  }

  function clockText() {
    if (live.recording) return fmtClock(liveElapsed());
    const t = current();
    const segs = t ? t.segments : [];
    return fmtClock(segs.length ? segs[segs.length - 1].ts : 0);
  }

  function paintLive() {
    if (ui.micBtn) {
      ui.micBtn.classList.toggle('rec', live.recording);
      ui.micBtn.classList.toggle('paused', live.recording && live.paused);
      const use = ui.micBtn.querySelector('use');
      if (use) use.setAttribute('href', live.recording ? '#i-mic-off' : '#i-mic');
      const title = live.recording ? 'Stop recording' : 'Start recording';
      ui.micBtn.title = title;
      ui.micBtn.setAttribute('aria-label', title);
    }
    if (ui.recDot) {
      ui.recDot.classList.toggle('on', live.recording);
      ui.recDot.classList.toggle('paused', !!live.paused);
    }
    if (ui.liveStatus) {
      ui.liveStatus.textContent = !live.recording
        ? 'Ready'
        : live.paused
          ? 'Paused'
          : (live.source === 'system' ? 'Listening to computer…' : 'Listening…');
    }
    if (ui.sysBtn) {
      const label = ui.sysBtn.querySelector('span');
      if (label) {
        label.textContent = live.recording && live.source === 'system'
          ? 'Stop computer audio'
          : 'Computer audio';
      }
    }
    if (ui.clock) ui.clock.textContent = clockText();
    if (ui.pauseBtn) {
      ui.pauseBtn.disabled = !live.recording;
      const use = ui.pauseBtn.querySelector('use');
      if (use) use.setAttribute('href', live.paused ? '#i-play' : '#i-pause');
      const label = ui.pauseBtn.querySelector('span');
      if (label) label.textContent = live.paused ? 'Resume' : 'Pause';
      ui.pauseBtn.title = live.paused ? 'Resume recording' : 'Pause recording';
    }
  }

  function paintProgress() {
    if (!ui.progress) return;
    ui.progress.textContent = progressText;
    ui.progress.hidden = !progressText;
  }

  function setProgress(text) {
    progressText = text || '';
    paintProgress();
    if (fileTask && fileTask.running && ui.fileTaskStatus && !fileTask.cancelling) {
      ui.fileTaskStatus.textContent = progressText || 'Working…';
    }
  }

  function paintMeta() {
    if (!ui.wsMeta) return;
    const t = current();
    if (!t) { ui.wsMeta.textContent = ''; return; }
    const count = t.segments.length;
    ui.wsMeta.textContent = count + (count === 1 ? ' paragraph' : ' paragraphs') + ' · Updated ' + fmtRelative(t.updated);
  }

  function paintSidebarCount() {
    if (ui.sideCount) ui.sideCount.textContent = String(state.transcripts.length);
  }

  function paintList() {
    const list = ui.transcriptList;
    if (!list) return;
    paintSidebarCount();
    list.innerHTML = '';

    const q = searchQuery.trim().toLowerCase();
    const items = state.transcripts.filter(function (t) {
      if (!q) return true;
      if (String(t.title || '').toLowerCase().indexOf(q) >= 0) return true;
      return t.segments.some(function (s) { return String(s.text || '').toLowerCase().indexOf(q) >= 0; });
    }).slice().sort(function (a, b) { return (b.updated || 0) - (a.updated || 0); });

    if (!items.length) {
      list.appendChild(el('div.list-empty', {
        text: state.transcripts.length ? 'No transcripts match that search.' : 'No transcripts yet — create one to get started.'
      }));
      return;
    }

    items.forEach(function (t) {
      const del = el('button.t-del', { type: 'button', title: 'Delete transcript', 'aria-label': 'Delete transcript' });
      del.appendChild(svg('trash'));

      const count = t.segments.length;
      const row = el('div.t-item' + (t.id === state.selectedId ? '.active' : ''), {
        role: 'button',
        tabindex: '0',
        title: t.title || 'Untitled'
      }, [
        el('div.t-body', {}, [
          el('span.t-title', { text: t.title || 'Untitled' }),
          el('span.t-meta', { text: count + (count === 1 ? ' paragraph' : ' paragraphs') + ' · ' + fmtRelative(t.updated) })
        ]),
        del
      ]);

      row.addEventListener('click', function () { openTranscript(t.id); });
      row.addEventListener('keydown', function (e) {
        if (e.target !== row) return;
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openTranscript(t.id); }
      });
      del.addEventListener('click', function (e) { e.stopPropagation(); deleteTranscript(t.id); });
      list.appendChild(row);
    });
  }

  function paintSpeakers() {
    const row = ui.speakers;
    if (!row) return;
    row.innerHTML = '';

    state.speakers.forEach(function (name) {
      const chip = el('button.chip' + (name === state.activeSpeaker ? '.on' : ''), {
        type: 'button',
        text: name,
        title: 'Speak as ' + name + '; right-click or use the pencil to rename'
      });
      chip.style.setProperty('--spk', colorFor(name));
      chip.addEventListener('contextmenu', function (e) {
        e.preventDefault();
        renameSpeaker(name);
      });
      chip.addEventListener('pointerdown', function (e) {
        if (editing && editSession) {
          e.preventDefault();
          e.stopPropagation();
          const session = editSession;
          const selection = session.getSelection();
          const seg = session.seg;
          const transcript = session.t;
          armSpeakerClickSuppression();
          state.activeSpeaker = name;
          session.commit();
          if (name !== seg.speaker) assignSpeakerToSelection(transcript, seg, selection, name);
          else { save(); paintSpeakers(); }
          return;
        }
        const found = selectedTranscriptSegment();
        if (!found || found.seg.speaker === name) return;
        e.preventDefault();
        e.stopPropagation();
        armSpeakerClickSuppression();
        state.activeSpeaker = name;
        assignSpeakerToSelection(found.t, found.seg, found.selection, name);
      });
      chip.addEventListener('click', function (e) {
        if (suppressSpeakerClick) { e.preventDefault(); e.stopPropagation(); return; }
        state.activeSpeaker = name;
        save();
        paintSpeakers();
      });
      const unit = el('span.chip-unit', {}, [chip]);
      const edit = el('button.chip-edit', {
        type: 'button',
        title: 'Rename ' + name,
        'aria-label': 'Rename ' + name
      });
      edit.appendChild(svg('pencil'));
      edit.addEventListener('click', function (e) {
        e.stopPropagation();
        renameSpeaker(name);
      });
      unit.appendChild(edit);
      row.appendChild(unit);
    });

    const add = el('button.chip.add', { type: 'button', title: 'Add a speaker' });
    add.appendChild(svg('plus'));
    add.appendChild(el('span', { text: 'add speaker' }));
    add.addEventListener('click', addSpeaker);
    row.appendChild(add);
  }

  function segRow(t, seg) {
    const row = el('div.seg', { dataset: { id: seg.id } });

    const color = colorFor(seg.speaker);
    const chip = el('button.seg-speaker', {
      type: 'button',
      text: seg.speaker || 'Speaker 1',
      title: 'Click to change speaker; select text to assign just that part; right-click to rename'
    });
    chip.style.setProperty('--spk', color);
    chip.addEventListener('contextmenu', function (e) {
      e.preventDefault();
      renameSpeaker(seg.speaker);
    });
    chip.addEventListener('pointerdown', function (e) {
      if (editing && editSession && editSession.seg === seg) {
        e.preventDefault();
        e.stopPropagation();
        const session = editSession;
        const selection = session.getSelection();
        const target = nextSpeakerName(seg.speaker);
        armSpeakerClickSuppression();
        session.commit();
        assignSpeakerToSelection(t, seg, selection, target);
        return;
      }
      const found = selectedTranscriptSegment();
      if (found && found.seg === seg) {
        e.preventDefault();
        e.stopPropagation();
        armSpeakerClickSuppression();
        assignSpeakerToSelection(t, seg, found.selection, nextSpeakerName(seg.speaker));
      }
    });
    chip.addEventListener('click', function (e) {
      if (suppressSpeakerClick) { e.preventDefault(); e.stopPropagation(); return; }
      cycleSpeaker(t, seg);
    });

    const time = el('button.seg-time', {
      type: 'button',
      text: fmtRange(seg),
      title: 'Jump to this point in the audio',
      'aria-label': 'Jump to ' + fmtRange(seg) + ' in the audio'
    });
    time.addEventListener('click', function () { segmentSeek(seg); });

    const speakerUnit = el('span.seg-speaker-unit', {}, [chip]);
    const speakerEdit = el('button.seg-speaker-edit', {
      type: 'button',
      title: 'Rename ' + (seg.speaker || 'Speaker 1'),
      'aria-label': 'Rename ' + (seg.speaker || 'Speaker 1')
    });
    speakerEdit.appendChild(svg('pencil'));
    speakerEdit.addEventListener('click', function (e) {
      e.stopPropagation();
      renameSpeaker(seg.speaker);
    });
    speakerUnit.appendChild(speakerEdit);

    row.appendChild(el('div.seg-meta', {}, [
      speakerUnit,
      el('span.seg-sep', { text: '·', 'aria-hidden': 'true' }),
      time
    ]));

    const text = el('div.seg-text', { text: seg.text || '', title: 'Click to edit' });
    text.addEventListener('click', function (event) { beginEdit(t, seg, text, event); });
    row.appendChild(text);

    const del = el('button.seg-del', { type: 'button', title: 'Remove line', 'aria-label': 'Remove line' });
    del.appendChild(svg('close'));
    del.addEventListener('click', function () {
      pushUndo(t, 'deleting a paragraph');
      t.segments = t.segments.filter(function (s) { return s.id !== seg.id; });
      mergeSpeakerRuns(t);
      t.updated = Date.now();
      save();
      paintSegments();
      paintList();
      paintMeta();
    });
    row.appendChild(del);
    return row;
  }

  function paintSegments(forceBottom) {
    const list = ui.segments;
    if (!list || editing) return;
    clearPlaybackWindow();

    const t = current();
    const nearBottom = list.scrollHeight - list.scrollTop - list.clientHeight < 80;
    const previous = segCount;
    list.innerHTML = '';

    if (!t || !t.segments.length) {
      list.appendChild(el('div.seg-empty', { text: 'Nothing yet — press the mic or type below.' }));
      segCount = 0;
      return;
    }

    t.segments.forEach(function (seg) { list.appendChild(segRow(t, seg)); });
    segCount = t.segments.length;

    const grew = segCount > previous;
    if (forceBottom || (grew && nearBottom)) {
      list.scrollTop = list.scrollHeight;
    }
    if (playback.tid === t.id) {
      playback.activeIndex = -1;
      const currentMs = ui.playbackAudio ? ui.playbackAudio.currentTime * 1000 : 0;
      highlightPlayback(currentMs, false, true);
      highlightPlaybackWindow(currentMs,
        ui.playbackAudio && !ui.playbackAudio.paused ? 'trailing' : 'block');
    }
  }

  function paintWorkspace() {
    cancelActiveEdit();
    const t = current();
    if (!t) {
      ui.ws.hidden = true;
      ui.wsEmpty.hidden = false;
      hidePlayback();
      return;
    }
    ui.ws.hidden = false;
    ui.wsEmpty.hidden = true;
    ui.titleInput.value = t.title || '';
    segCount = 0;
    paintMeta();
    paintSpeakers();
    paintSegments(true);
    paintLive();
    paintAiOpen();
    paintWorkspaceTabs();
    paintRailWidth();
    loadPlaybackForCurrent();
  }

  function renderAll() {
    paintList();
    paintWorkspace();
    paintBackend();
    paintProgress();
    paintSaveState();
    paintAiScope();
    paintUndo();
  }

  // ---------------------------------------------------------------- segment editing
  function textOffsetFromClick(node, event) {
    if (!node || !event) return null;
    let range = null;
    try {
      if (document.caretRangeFromPoint) {
        range = document.caretRangeFromPoint(event.clientX, event.clientY);
      } else if (document.caretPositionFromPoint) {
        const position = document.caretPositionFromPoint(event.clientX, event.clientY);
        if (position) {
          range = document.createRange();
          range.setStart(position.offsetNode, position.offset);
        }
      }
      if (!range || !node.contains(range.startContainer)) return null;
      const before = document.createRange();
      before.selectNodeContents(node);
      before.setEnd(range.startContainer, range.startOffset);
      return before.toString().length;
    } catch (e) {
      return null;
    }
  }

  function selectionOffsetsInNode(node, range) {
    if (!node || !range) return null;
    try {
      if (!node.contains(range.startContainer) || !node.contains(range.endContainer)) return null;
      const startRange = document.createRange();
      startRange.selectNodeContents(node);
      startRange.setEnd(range.startContainer, range.startOffset);
      const endRange = document.createRange();
      endRange.selectNodeContents(node);
      endRange.setEnd(range.endContainer, range.endOffset);
      const start = startRange.toString().length;
      const end = endRange.toString().length;
      return {
        start: Math.min(start, end),
        end: Math.max(start, end),
        collapsed: start === end
      };
    } catch (e) {
      return null;
    }
  }

  function selectedTranscriptSegment() {
    const selection = window.getSelection();
    if (!selection || !selection.rangeCount || selection.isCollapsed) return null;
    const range = selection.getRangeAt(0);
    const container = range.startContainer;
    const element = container.nodeType === 3 ? container.parentElement : container;
    const textEl = element && element.closest ? element.closest('.seg-text') : null;
    if (!textEl) return null;
    const row = textEl.closest('.seg');
    const t = current();
    if (!row || !t) return null;
    const seg = t.segments.filter(function (item) { return item.id === row.dataset.id; })[0];
    if (!seg) return null;
    const offsets = selectionOffsetsInNode(textEl, range);
    if (!offsets || offsets.collapsed) return null;
    return { t: t, seg: seg, selection: offsets };
  }

  function beginEdit(t, seg, node, event) {
    if (editing || !node.isConnected) return;
    if (ui.playbackAudio && !ui.playbackAudio.paused) ui.playbackAudio.pause();
    if (live.recording && !live.paused) pauseRecording();

    editing = true;
    paintUndo();
    clearPlaybackWindow();
    const caret = textOffsetFromClick(node, event);
    const original = node.textContent;
    const previousViewScroll = ui.wsViewTranscript ? ui.wsViewTranscript.scrollTop : 0;
    const previousSegmentsScroll = ui.segments ? ui.segments.scrollTop : 0;
    const previousWindowScroll = window.scrollY;
    node.setAttribute('contenteditable', 'true');
    node.classList.add('editing');
    node.setAttribute('spellcheck', 'false');
    try { node.focus({ preventScroll: true }); } catch (e) { node.focus(); }

    // Put the caret exactly where the user clicked, without replacing the
    // paragraph with a differently sized textarea (which used to cause the
    // page to jump).
    const textNode = node.firstChild;
    if (textNode && textNode.nodeType === 3) {
      const position = caret == null
        ? textNode.length
        : Math.max(0, Math.min(textNode.length, caret));
      try {
        const range = document.createRange();
        range.setStart(textNode, position);
        range.collapse(true);
        const selection = window.getSelection();
        selection.removeAllRanges();
        selection.addRange(range);
      } catch (e) { /* ignore */ }
    }

    const restoreScroll = function () {
      if (ui.wsViewTranscript) ui.wsViewTranscript.scrollTop = previousViewScroll;
      if (ui.segments) ui.segments.scrollTop = previousSegmentsScroll;
      window.scrollTo(0, previousWindowScroll);
    };
    restoreScroll();
    requestAnimationFrame(restoreScroll);
    setTimeout(restoreScroll, 60);

    let done = false;
    const onKey = function (e) {
      if (e.key === 'Escape') {
        e.preventDefault();
        finish(false);
      } else if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        finish(true);
      }
    };
    const onBlur = function () { finish(true); };

    const finish = function (saveIt) {
      if (done) return;
      done = true;
      editing = false;
      cancelEditFn = null;
      paintUndo();
      if (editSession && editSession.node === node) editSession = null;
      node.removeEventListener('keydown', onKey);
      node.removeEventListener('blur', onBlur);
      node.removeAttribute('contenteditable');
      node.classList.remove('editing');
      node.removeAttribute('spellcheck');

      const value = cleanText(node.textContent);
      if (saveIt && value) {
        node.textContent = value;
        if (value !== seg.text) {
          pushUndo(t, 'editing text');
          const oldWords = Array.isArray(seg.words) ? seg.words : [];
          seg.text = value;
          seg.words = buildWordRuns(value, oldWords.map(function (word) {
            return { text: word.text, ts: word.ts, end: word.end };
          }));
          seg.marks = [{
            ts: Math.max(0, Number(seg.ts) || 0),
            end: Math.max(0, Number(seg.end || seg.ts) || 0),
            from: 0,
            to: value.length
          }];
          t.updated = Date.now();
          save();
        }
      } else if (!saveIt) {
        node.textContent = original;
      } else {
        node.textContent = original;
      }

      paintList();
      paintMeta();
      if (playback.tid === t.id && ui.playbackAudio) {
        const ms = ui.playbackAudio.currentTime * 1000;
        playback.activeIndex = -1;
        highlightPlayback(ms, false, true);
        highlightPlaybackWindow(ms, ui.playbackAudio.paused ? 'block' : 'trailing', true);
      }
    };

    editSession = {
      t: t,
      seg: seg,
      node: node,
      getSelection: function () {
        const selection = window.getSelection();
        if (!selection || !selection.rangeCount) return null;
        const range = selection.getRangeAt(0);
        if (!node.contains(range.startContainer) || !node.contains(range.endContainer)) return null;
        const startRange = document.createRange();
        startRange.selectNodeContents(node);
        startRange.setEnd(range.startContainer, range.startOffset);
        const endRange = document.createRange();
        endRange.selectNodeContents(node);
        endRange.setEnd(range.endContainer, range.endOffset);
        const start = startRange.toString().length;
        const end = endRange.toString().length;
        return { start: Math.min(start, end), end: Math.max(start, end), collapsed: start === end };
      },
      getCaret: function () {
        const selection = this.getSelection();
        return selection ? selection.start : null;
      },
      commit: function () { finish(true); }
    };

    cancelEditFn = function () { finish(false); };
    node.addEventListener('keydown', onKey);
    node.addEventListener('blur', onBlur);
  }

  function cancelActiveEdit() {
    if (cancelEditFn) {
      const fn = cancelEditFn;
      cancelEditFn = null;
      fn();
    }
    editing = false;
  }

  function cycleSpeaker(t, seg) {
    if (!state.speakers.length) return;
    const index = state.speakers.indexOf(seg.speaker);
    pushUndo(t, 'changing a speaker');
    seg.speaker = state.speakers[(index + 1) % state.speakers.length];
    mergeSpeakerRuns(t);
    t.updated = Date.now();
    save();
    paintSegments();
    paintList();
    paintMeta();
  }

  function nextSpeakerName(name) {
    if (!state.speakers.length) return name;
    const index = state.speakers.indexOf(name);
    return state.speakers[(index + 1) % state.speakers.length];
  }

  function armSpeakerClickSuppression() {
    suppressSpeakerClick = true;
    setTimeout(function () { suppressSpeakerClick = false; }, 150);
  }

  function timeAtChar(seg, offset) {
    const full = String(seg.text || '');
    const start = Math.max(0, Number(seg.ts) || 0);
    const end = Math.max(start, Number(seg.end) || start);
    let time = start + (end - start) * (Math.max(0, Math.min(full.length, offset)) / Math.max(1, full.length));
    const words = Array.isArray(seg.words) ? seg.words : [];
    let next = null;
    for (let i = 0; i < words.length; i++) {
      if (Number(words[i].to) > offset) { next = words[i]; break; }
    }
    if (next) time = Number(next.ts);
    else if (words.length) time = Number(words[words.length - 1].end) || end;
    return Math.max(start, Math.min(end, Math.round(time)));
  }

  function wordsForRange(seg, fromChar, toChar, partText) {
    const picked = [];
    (Array.isArray(seg.words) ? seg.words : []).forEach(function (word) {
      const from = Math.max(0, Number(word.from) || 0);
      const to = Math.max(from, Number(word.to) || from);
      const middle = (from + to) / 2;
      if (middle >= fromChar && middle <= toChar) {
        picked.push({
          text: word.text,
          ts: word.ts,
          end: word.end
        });
      }
    });
    return buildWordRuns(partText, picked);
  }

  function splitSegmentRaw(seg, cut, afterSpeaker) {
    const full = String(seg.text || '');
    const at = Math.max(0, Math.min(full.length, Math.round(Number(cut) || 0)));
    const beforeText = cleanText(full.slice(0, at));
    const afterText = cleanText(full.slice(at));
    const start = Math.max(0, Number(seg.ts) || 0);
    const end = Math.max(start, Number(seg.end) || start);
    const splitMs = timeAtChar(seg, at);

    const before = beforeText ? {
      id: seg.id,
      ts: start,
      end: splitMs,
      speaker: seg.speaker,
      text: beforeText,
      words: wordsForRange(seg, 0, at, beforeText),
      marks: [{ ts: start, end: splitMs, from: 0, to: beforeText.length }]
    } : null;

    const after = afterText ? {
      id: uid('seg'),
      ts: splitMs,
      end: end > splitMs ? end : splitMs,
      speaker: afterSpeaker || seg.speaker,
      text: afterText,
      words: wordsForRange(seg, at, full.length, afterText),
      marks: [{
        ts: splitMs,
        end: end > splitMs ? end : splitMs,
        from: 0,
        to: afterText.length
      }]
    } : null;

    return { before: before, after: after };
  }

  function applySegmentParts(t, seg, parts, message) {
    const cleanParts = parts.filter(function (part) {
      return part && cleanText(part.text);
    });
    if (!cleanParts.length) return;
    const index = t.segments.indexOf(seg);
    if (index < 0) return;
    pushUndo(t, 'splitting the paragraph');
    t.segments.splice(index, 1, ...cleanParts);
    mergeSpeakerRuns(t);
    t.updated = Date.now();
    save();

    const scrollTop = ui.segments ? ui.segments.scrollTop : 0;
    paintSegments();
    if (ui.segments) ui.segments.scrollTop = scrollTop;
    paintSpeakers();
    paintList();
    paintMeta();
    if (message) toast(message, { type: 'success' });
  }

  function assignSpeakerToSelection(t, seg, selection, speaker) {
    if (!t || !seg || !selection || !speaker) return;
    if (speaker === seg.speaker) {
      toast('Choose a different speaker for the highlighted text.', { duration: 4000 });
      return;
    }
    const full = String(seg.text || '');
    let start = Math.max(0, Math.min(full.length, Math.round(Number(selection.start) || 0)));
    let end = Math.max(start, Math.min(full.length, Math.round(Number(selection.end) || start)));

    if (selection.collapsed || end <= start) {
      if (start <= 0 || start >= full.length) {
        toast('Click inside the paragraph where the speaker changes, then choose the speaker.', {
          duration: 4500
        });
        return;
      }
      const split = splitSegmentRaw(seg, start, speaker);
      state.activeSpeaker = speaker;
      applySegmentParts(t, seg, [split.before, split.after],
        'Paragraph split — the rest is now ' + speaker + '.');
      return;
    }

    while (start < end && /\s/.test(full.charAt(start))) start++;
    while (end > start && /\s/.test(full.charAt(end - 1))) end--;
    if (end <= start) {
      toast('Highlight some text first, then choose the speaker.', { duration: 4500 });
      return;
    }

    // First cut at the end of the selection, then cut the left side at the
    // start. This yields: original text, selected text, original text again.
    const tail = splitSegmentRaw(seg, end, seg.speaker);
    if (!tail.before) return;
    const middle = splitSegmentRaw(tail.before, start, speaker);
    state.activeSpeaker = speaker;
    applySegmentParts(t, seg, [middle.before, middle.after, tail.after],
      'Highlighted text is now ' + speaker + '.');
  }

  function splitSegmentAtCaret(t, seg, caret, speaker) {
    assignSpeakerToSelection(t, seg, {
      start: Number(caret) || 0,
      end: Number(caret) || 0,
      collapsed: true
    }, speaker);
  }

  async function renameSpeaker(oldName) {
    if (!oldName) return;
    const raw = window.prompt('Rename "' + oldName + '" to:', oldName);
    if (raw === null) return;
    const name = raw.trim();
    if (!name || name === oldName) return;

    const exists = state.speakers.indexOf(name) >= 0;
    if (exists) {
      const ok = await confirmDialog({
        title: 'Merge speakers?',
        message: 'A speaker named “' + name + '” already exists. Merge “' + oldName +
          '” into it and combine adjacent sections?',
        confirm: 'Merge'
      });
      if (!ok) return;
    }

    const affected = state.transcripts.filter(function (t) {
      return (t.segments || []).some(function (seg) { return seg.speaker === oldName; });
    });
    undoStack.push({
      kind: 'speakers',
      speakersBefore: state.speakers.slice(),
      activeBefore: state.activeSpeaker,
      transcripts: affected.map(snapshotTranscript),
      label: 'renaming a speaker',
      at: Date.now()
    });
    if (undoStack.length > 50) undoStack.shift();
    paintUndo();

    const index = state.speakers.indexOf(oldName);
    if (exists) {
      state.speakers = state.speakers.filter(function (speaker) { return speaker !== oldName; });
    } else if (index >= 0) {
      state.speakers[index] = name;
    } else {
      state.speakers.push(name);
    }
    if (state.activeSpeaker === oldName) state.activeSpeaker = name;

    let sections = 0;
    affected.forEach(function (t) {
      t.segments.forEach(function (seg) {
        if (seg.speaker === oldName) {
          seg.speaker = name;
          sections++;
        }
      });
      mergeSpeakerRuns(t);
      t.updated = Date.now();
    });

    saveNow();
    paintSpeakers();
    paintSegments();
    paintList();
    paintMeta();
    toast('Renamed ' + oldName + ' to ' + name +
      (sections ? ' in ' + sections + ' section' + (sections === 1 ? '' : 's') + '.' : '.'),
      { type: 'success' });
  }

  function addSpeaker() {
    const raw = window.prompt('Name for the new speaker:');
    if (raw === null) return;
    const name = raw.trim();
    if (!name) { toast('Speaker name cannot be empty.', { type: 'error' }); return; }
    if (state.speakers.indexOf(name) < 0) state.speakers.push(name);
    state.activeSpeaker = name;
    save();
    paintSpeakers();
    toast('Added “' + name + '”.', { type: 'success' });
  }

  // ---------------------------------------------------------------- transcript actions
  function flushPendingTitle() {
    try { saveTitle.flush(); } catch (e) { /* not initialised yet */ }
  }

  function openTranscript(id) {
    if (!findTranscript(id)) return;
    flushPendingTitle();
    if (live.recording && live.transcriptId !== id) stopRecording();
    if (id === state.selectedId) return;
    if (fileTask && !fileTask.running) discardFileTask(true);
    state.selectedId = id;
    save();
    paintList();
    paintWorkspace();
  }

  function resetTranscriptionSettings() {
    state.speakers = DEFAULT_SPEAKERS.slice();
    state.activeSpeaker = DEFAULT_SPEAKERS[0];
    state.autoSpeakers = false;
    state.fastSpeakers = false;
    state.language = 'auto';
    if (ui.autoSpeakers) ui.autoSpeakers.checked = false;
    if (ui.fastSpeakers) ui.fastSpeakers.checked = false;
    if (ui.languageSelect) ui.languageSelect.value = 'auto';
  }

  function newTranscript() {
    flushPendingTitle();
    if (live.recording) stopRecording();
    if (fileTask && !fileTask.running) discardFileTask(true);
    resetTranscriptionSettings();
    searchQuery = '';
    if (ui.searchInput) ui.searchInput.value = '';
    const now = Date.now();
    const t = { id: uid('tr'), title: 'Untitled', created: now, updated: now, segments: [] };
    state.transcripts.unshift(t);
    state.selectedId = t.id;
    saveNow();
    renderAll();
    ui.titleInput.focus();
    ui.titleInput.select();
  }

  async function deleteTranscript(id) {
    flushPendingTitle();
    const t = findTranscript(id);
    if (!t) return;
    const ok = await confirmDialog({
      title: 'Delete transcript?',
      message: '“' + (t.title || 'Untitled') + '” and all of its paragraphs will be deleted. This cannot be undone.',
      confirm: 'Delete',
      danger: true
    });
    if (!ok) return;

    if (live.recording && live.transcriptId === id) stopRecording();
    if (fileTask && fileTask.transcriptId === id) {
      if (fileTask.running) {
        fileCancelRequested = true;
        if (fileAbortController) fileAbortController.abort();
      }
      fileTask = null;
      pendingFile = null;
      paintFileTask();
    }
    audioRemove(id);
    undoStack = undoStack.filter(function (entry) {
      if (entry.transcriptId === id) return false;
      if (entry.kind === 'speakers' && Array.isArray(entry.transcripts)) {
        const had = entry.transcripts.length > 0;
        entry.transcripts = entry.transcripts.filter(function (snapshot) {
          return snapshot.id !== id;
        });
        return !had || entry.transcripts.length > 0;
      }
      return true;
    });
    paintUndo();
    if (playback.tid === id) hidePlayback();
    state.transcripts = state.transcripts.filter(function (x) { return x.id !== id; });
    if (state.selectedId === id) {
      state.selectedId = state.transcripts[0] ? state.transcripts[0].id : null;
    }
    saveNow();
    renderAll();
    toast('Transcript deleted.');
  }

  function addLine() {
    const t = current();
    if (!t) return;
    const text = cleanText(ui.addInput.value);
    if (!text) { ui.addInput.focus(); return; }
    const last = t.segments.length ? t.segments[t.segments.length - 1].ts : 0;
    const ts = live.recording && live.transcriptId === t.id ? liveElapsed() : last;
    pushUndo(t, 'adding a paragraph');
    t.segments.push({
      id: uid('seg'),
      ts: Math.max(0, Math.round(ts)),
      speaker: state.activeSpeaker,
      text: text
    });
    mergeSpeakerRuns(t);
    t.updated = Date.now();
    save();
    ui.addInput.value = '';
    paintSegments(true);
    paintList();
    paintMeta();
    ui.addInput.focus();
  }

  // ---------------------------------------------------------------- backend
  async function checkBackend() {
    let ok = false;
    try {
      const res = await fetch(WHISPER_URL + '/health', { cache: 'no-store' });
      ok = !!(res && res.ok);
    } catch (e) {
      ok = false;
    }
    backendOnline = ok;
    paintBackend();
    return ok;
  }

  // ------------------------------------------------------ first-run setup
  // Packaged desktop builds ship without Whisper. Until the engine and model
  // are downloaded the app is blocked by a setup screen whose checkbox is on
  // by default, because transcription cannot work without Whisper.
  function initSetupGate() {
    const overlay = document.getElementById('setupOverlay');
    if (!overlay) return;
    const accept = document.getElementById('setupAccept');
    const install = document.getElementById('setupInstall');
    const warning = document.getElementById('setupWarning');
    const progress = document.getElementById('setupProgress');
    const fill = document.getElementById('setupFill');
    const stage = document.getElementById('setupStage');
    const detail = document.getElementById('setupDetail');
    const errorEl = document.getElementById('setupError');
    const versionEl = document.getElementById('setupVersion');
    let pollTimer = null;

    function paintAccept() {
      install.disabled = !accept.checked;
      warning.hidden = !!accept.checked;
    }

    function paintStatus(status) {
      if (!status || typeof status !== 'object') return;
      if (versionEl && status.version) versionEl.textContent = status.version;
      if (status.ready) {
        if (pollTimer) { clearInterval(pollTimer); pollTimer = null; }
        overlay.hidden = true;
        checkBackend();
        return;
      }
      if (status.running) {
        progress.hidden = false;
        install.disabled = true;
        accept.disabled = true;
        const pct = Math.max(0, Math.min(100, Number(status.percent) || 0));
        fill.style.width = pct + '%';
        stage.textContent = (status.stage || 'Working') + ' — ' + pct + '%';
        let line = status.detail || '';
        if (status.total) {
          const mb = function (n) { return (Number(n) / 1048576).toFixed(1) + ' MB'; };
          line += (line ? ' · ' : '') + mb(status.downloaded) + ' of ' + mb(status.total);
        }
        detail.textContent = line;
      }
      if (status.error) {
        errorEl.textContent = status.error;
        errorEl.hidden = false;
      }
    }

    function poll() {
      if (pollTimer) return;
      pollTimer = setInterval(function () {
        fetch('/setup/status', { cache: 'no-store' })
          .then(function (res) { return res.json(); })
          .then(paintStatus)
          .catch(function () { /* keep the last known progress */ });
      }, 700);
    }

    function showFailure(message) {
      errorEl.textContent = message;
      errorEl.hidden = false;
    }

    accept.addEventListener('change', paintAccept);
    paintAccept();

    install.addEventListener('click', function () {
      if (!accept.checked) return;
      install.disabled = true;
      errorEl.hidden = true;
      progress.hidden = false;
      fill.style.width = '0%';
      stage.textContent = 'Starting…';
      detail.textContent = '';
      fetch('/setup/install', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ accept: true })
      }).then(function (res) {
        if (!res.ok) throw new Error('setup refused');
        return res.json();
      }).then(function (status) {
        paintStatus(status);
        poll();
      }).catch(function () {
        showFailure('Could not reach the Transcriber service. Restart the app and try again.');
      });
    });

    // Only packaged builds gate the UI; terminal installs manage Whisper themselves.
    fetch('/setup/status', { cache: 'no-store' })
      .then(function (res) { return res.json(); })
      .then(function (status) {
        if (!status || !status.packaged || status.ready) return;
        overlay.hidden = false;
        paintAccept();
        paintStatus(status);
        if (status.running) poll();
      })
      .catch(function () { /* keep the gate hidden when the service is unavailable */ });
  }

  // Optional local AI: shows a one-click download when the packaged app has
  // no Ollama runtime or no qwen2.5:7b model yet. Skipping it only disables
  // the AI tab; transcription keeps working.
  function initAiSetup() {
    const panel = document.getElementById('aiSetup');
    if (!panel) return;
    const lede = document.getElementById('aiSetupLede');
    const label = document.getElementById('aiSetupLabel');
    const accept = document.getElementById('aiAccept');
    const install = document.getElementById('aiInstall');
    const warning = document.getElementById('aiSetupWarning');
    const progress = document.getElementById('aiSetupProgress');
    const fill = document.getElementById('aiSetupFill');
    const stage = document.getElementById('aiSetupStage');
    const detail = document.getElementById('aiSetupDetail');
    const errorEl = document.getElementById('aiSetupError');
    let timer = null;

    function stopPoll() {
      if (timer) { clearInterval(timer); timer = null; }
    }

    function paintAccept() {
      install.disabled = !accept.checked;
      warning.hidden = !!accept.checked;
    }

    function paint(status) {
      if (!status || typeof status !== 'object' || !status.packaged) return;
      if (status.ready) {
        stopPoll();
        panel.hidden = true;
        refreshAiModels();
        return;
      }
      panel.hidden = false;
      if (!status.supported) {
        label.hidden = true;
        install.hidden = true;
        warning.hidden = true;
        lede.textContent = 'The automatic AI setup is not included in the Linux 1.0.0 release. ' +
          'Install Ollama from ollama.com and pull ' + status.model + ', then reopen this tab. ' +
          'Transcription works without AI.';
        return;
      }
      if (status.reachable && !status.model_present) {
        lede.textContent = 'Ollama is already running. The ' + status.model +
          ' model still needs to be downloaded (about 4.7 GB); nothing is sent to a server.';
      }
      if (status.running) {
        progress.hidden = false;
        install.disabled = true;
        accept.disabled = true;
        const pct = Math.max(0, Math.min(100, Number(status.percent) || 0));
        fill.style.width = pct + '%';
        stage.textContent = (status.stage || 'Working') + ' — ' + pct + '%';
        let line = status.detail || '';
        if (status.total) {
          const mb = function (n) { return (Number(n) / 1048576).toFixed(1) + ' MB'; };
          line += (line ? ' · ' : '') + mb(status.downloaded) + ' of ' + mb(status.total);
        }
        detail.textContent = line;
      }
      if (status.error) {
        errorEl.textContent = status.error;
        errorEl.hidden = false;
      }
    }

    function poll() {
      if (timer) return;
      timer = setInterval(function () {
        fetch('/ai/status', { cache: 'no-store' })
          .then(function (res) { return res.json(); })
          .then(paint)
          .catch(function () { /* keep the last known progress */ });
      }, 900);
    }

    accept.addEventListener('change', paintAccept);
    paintAccept();

    install.addEventListener('click', function () {
      if (!accept.checked) return;
      install.disabled = true;
      errorEl.hidden = true;
      progress.hidden = false;
      fill.style.width = '0%';
      stage.textContent = 'Starting…';
      detail.textContent = '';
      fetch('/ai/install', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ accept: true })
      }).then(function (res) {
        if (!res.ok) throw new Error('setup refused');
        return res.json();
      }).then(function (status) {
        paint(status);
        poll();
      }).catch(function () {
        errorEl.textContent = 'Could not reach the Transcriber service. Restart the app and try again.';
        errorEl.hidden = false;
      });
    });

    fetch('/ai/status', { cache: 'no-store' })
      .then(function (res) { return res.json(); })
      .then(function (status) {
        if (!status || !status.packaged) return;
        paint(status);
        if (status.running) poll();
      })
      .catch(function () { /* leave the panel hidden in terminal installs */ });
  }

  async function whisperRequest(wav, responseFormat) {
    let res;
    try {
      const form = new FormData();
      form.append('file', new Blob([wav], { type: 'audio/wav' }), 'chunk.wav');
      form.append('language', state.language || 'auto');
      if (responseFormat) form.append('response_format', responseFormat);
      res = await fetch(WHISPER_URL + '/inference', {
        method: 'POST',
        body: form,
        signal: (fileBusy && fileAbortController) ? fileAbortController.signal : undefined
      });
    } catch (e) {
      if (e && e.name === 'AbortError') throw e;
      backendOnline = false;
      paintBackend();
      throw e;
    }
    if (!res || !res.ok) {
      backendOnline = false;
      paintBackend();
      throw new Error('Whisper HTTP ' + (res ? res.status : '?'));
    }
    let data;
    try {
      data = await res.json();
    } catch (e) {
      backendOnline = false;
      paintBackend();
      throw new Error('Whisper returned invalid JSON');
    }
    backendOnline = true;
    paintBackend();
    return data || {};
  }

  async function whisperTranscribe(wav) {
    const data = await whisperRequest(wav);
    return typeof data.text === 'string' ? data.text : '';
  }

  // Per-sentence timestamps make diarization useful for uploaded files: each
  // sentence becomes its own line instead of one line per 30-second chunk.
  async function whisperTranscribeVerbose(wav) {
    const data = await whisperRequest(wav, 'verbose_json');
    const raw = Array.isArray(data.segments) ? data.segments : [];
    return {
      text: typeof data.text === 'string' ? data.text : '',
      segments: raw.map(function (seg) {
        const words = Array.isArray(seg && seg.words) ? seg.words.map(function (word) {
          return {
            word: String(word && word.word == null ? '' : word.word).trim(),
            start: Number(word && word.start),
            end: Number(word && word.end)
          };
        }).filter(function (word) {
          return word.word && Number.isFinite(word.start) && Number.isFinite(word.end);
        }) : [];
        return {
          start: Number(seg && seg.start),
          end: Number(seg && seg.end),
          text: String(seg && seg.text == null ? '' : seg.text).trim(),
          words: words
        };
      }).filter(function (seg) {
        return Number.isFinite(seg.start) && Number.isFinite(seg.end) && seg.text;
      })
    };
  }

  // Transcribe one speaker turn, sending up to two minutes per request.
  async function transcribeSpan(pcm, startSec, endSec) {
    const pad = 0.15;
    const start = Math.max(0, Math.floor((startSec - pad) * SAMPLE_RATE));
    const end = Math.min(pcm.length, Math.ceil((endSec + pad) * SAMPLE_RATE));
    if (end - start < SAMPLE_RATE * 0.2) return { text: '', words: [] };
    const maxLen = SAMPLE_RATE * 120;
    const parts = [];
    const words = [];
    for (let pos = start; pos < end; pos += maxLen) {
      const slice = pcm.subarray(pos, Math.min(end, pos + maxLen));
      if (!slice.length) continue;
      const wav = encodeWav(floatToInt16(slice), SAMPLE_RATE);
      const result = await whisperTranscribeVerbose(wav);
      const text = String(result.text || '').trim();
      if (text) parts.push(text);
      (result.segments || []).forEach(function (segment) {
        (segment.words || []).forEach(function (word) {
          words.push({
            word: word.word,
            start: pos / SAMPLE_RATE + word.start,
            end: pos / SAMPLE_RATE + word.end
          });
        });
      });
    }
    return { text: parts.join(' '), words: words };
  }

  // Diarize first, then transcribe each speaker's turn as one block.
  async function transcribeTurns(pcm, turns, t, onBackendError, offsetMs) {
    let covered = 0;
    let added = 0;
    const baseMs = Math.max(0, Number(offsetMs) || 0);
    for (let i = 0; i < turns.length; i++) {
      const turn = turns[i];
      const start = Math.max(turn.start, covered);
      const end = turn.end;
      if (end - start < 0.2) continue;
      setProgress('Transcribing speaker ' + (i + 1) + '/' + turns.length + '…');

      let result;
      try {
        result = await transcribeSpan(pcm, start, end);
      } catch (e) {
        if (e && e.name === 'AbortError') throw e;
        onBackendError();
        throw e;
      }
      covered = Math.max(covered, end);

      const clean = cleanText(result.text);
      if (!clean) continue;
      const active = findTranscript(t.id);
      if (!active) break;
      const words = buildWordRuns(clean, (result.words || []).map(function (word) {
        return {
          text: word.word,
          ts: Math.round(baseMs + Number(word.start) * 1000),
          end: Math.round(baseMs + Number(word.end) * 1000)
        };
      }));
      active.segments.push({
        id: uid('seg'),
        ts: Math.max(0, Math.round(baseMs + start * 1000)),
        end: Math.max(0, Math.round(baseMs + end * 1000)),
        speaker: turn.speaker,
        text: clean,
        words: words
      });
      added++;
      active.updated = Date.now();
      save();
      paintSegments();
      paintList();
      paintMeta();
    }
    return added;
  }

  // ---------------------------------------------------------------- audio helpers
  function writeString(view, offset, str) {
    for (let i = 0; i < str.length; i++) view.setUint8(offset + i, str.charCodeAt(i));
  }

  function encodeWav(samplesInt16, sampleRate) {
    const count = samplesInt16.length;
    const buffer = new ArrayBuffer(44 + count * 2);
    const view = new DataView(buffer);
    writeString(view, 0, 'RIFF');
    view.setUint32(4, 36 + count * 2, true);
    writeString(view, 8, 'WAVE');
    writeString(view, 12, 'fmt ');
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);                 // PCM
    view.setUint16(22, 1, true);                 // mono
    view.setUint32(24, sampleRate, true);
    view.setUint32(28, sampleRate * 2, true);    // byte rate
    view.setUint16(32, 2, true);                 // block align
    view.setUint16(34, 16, true);                // bits per sample
    writeString(view, 36, 'data');
    view.setUint32(40, count * 2, true);
    let offset = 44;
    for (let i = 0; i < count; i++, offset += 2) view.setInt16(offset, samplesInt16[i], true);
    return buffer;
  }

  function floatToInt16(input) {
    const out = new Int16Array(input.length);
    for (let i = 0; i < input.length; i++) {
      const s = Math.max(-1, Math.min(1, input[i]));
      out[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
    }
    return out;
  }

  function resampleTo16k(input, fromRate) {
    if (fromRate === SAMPLE_RATE) return input;
    const ratio = fromRate / SAMPLE_RATE;
    const length = Math.max(1, Math.round(input.length / ratio));
    const out = new Float32Array(length);
    for (let i = 0; i < length; i++) {
      const pos = i * ratio;
      const i0 = Math.floor(pos);
      const i1 = Math.min(input.length - 1, i0 + 1);
      const frac = pos - i0;
      out[i] = input[i0] + (input[i1] - input[i0]) * frac;
    }
    return out;
  }

  function concatFloat32(parts) {
    let total = 0;
    parts.forEach(function (p) { total += p.length; });
    const out = new Float32Array(total);
    let offset = 0;
    parts.forEach(function (p) { out.set(p, offset); offset += p.length; });
    return out;
  }

  function audioDbOpen() {
    if (audioDbPromise) return audioDbPromise;
    audioDbPromise = new Promise(function (resolve, reject) {
      if (!window.indexedDB) {
        reject(new Error('Audio storage is not available in this browser'));
        return;
      }
      const request = indexedDB.open(AUDIO_DB_NAME, 1);
      request.onupgradeneeded = function () {
        const db = request.result;
        if (!db.objectStoreNames.contains(AUDIO_STORE)) {
          db.createObjectStore(AUDIO_STORE);
        }
      };
      request.onsuccess = function () { resolve(request.result); };
      request.onerror = function () {
        reject(request.error || new Error('Could not open audio storage'));
      };
    });
    return audioDbPromise;
  }

  function audioPut(id, blob, meta) {
    return audioDbOpen().then(function (db) {
      return new Promise(function (resolve, reject) {
        const tx = db.transaction(AUDIO_STORE, 'readwrite');
        tx.objectStore(AUDIO_STORE).put({
          blob: blob,
          name: meta.name || '',
          durationMs: meta.durationMs || 0,
          updated: Date.now()
        }, id);
        tx.oncomplete = function () { resolve(true); };
        tx.onerror = function () {
          reject(tx.error || new Error('Could not save audio'));
        };
      });
    });
  }

  function audioGet(id) {
    return audioDbOpen().then(function (db) {
      return new Promise(function (resolve, reject) {
        const tx = db.transaction(AUDIO_STORE, 'readonly');
        const request = tx.objectStore(AUDIO_STORE).get(id);
        request.onsuccess = function () { resolve(request.result || null); };
        request.onerror = function () {
          reject(request.error || new Error('Could not read audio'));
        };
      });
    });
  }

  function audioRemove(id) {
    return audioDbOpen().then(function (db) {
      return new Promise(function (resolve) {
        const tx = db.transaction(AUDIO_STORE, 'readwrite');
        tx.objectStore(AUDIO_STORE).delete(id);
        tx.oncomplete = function () { resolve(true); };
        tx.onerror = function () { resolve(false); };
      });
    }).catch(function () { return false; });
  }

  /* Save (or extend) the playback audio for a transcript. `offsetMs` is where
     this file sits on the transcript timeline; appending a second file keeps
     the earlier audio and lines aligned. */
  async function saveTranscriptAudio(t, pcm, name, offsetMs) {
    const active = findTranscript(t.id) || t;
    if (!active || !pcm || !pcm.length) return null;
    const offset = Math.max(0, Math.round(Number(offsetMs) || 0));
    let samples = pcm;
    let previousName = '';

    if (offset > 0) {
      const offsetSamples = Math.round((offset / 1000) * SAMPLE_RATE);
      let oldPcm = null;
      try {
        const existing = await audioGet(active.id);
        if (existing && existing.blob) {
          const AudioCtx = window.AudioContext || window.webkitAudioContext;
          if (AudioCtx) {
            const ctx = new AudioCtx();
            try {
              const decoded = await decodeAudio(ctx, await readFileBuffer(existing.blob));
              oldPcm = resampleTo16k(downmix(decoded), decoded.sampleRate);
            } finally {
              if (ctx.close) ctx.close();
            }
            previousName = active.audioName || '';
          }
        }
      } catch (e) {
        oldPcm = null;
      }

      if (oldPcm && oldPcm.length) {
        if (oldPcm.length < offsetSamples) {
          oldPcm = concatFloat32([oldPcm, new Float32Array(offsetSamples - oldPcm.length)]);
        } else if (oldPcm.length > offsetSamples) {
          oldPcm = oldPcm.subarray(0, offsetSamples);
        }
        samples = concatFloat32([oldPcm, pcm]);
      } else {
        samples = concatFloat32([new Float32Array(offsetSamples), pcm]);
      }
    }

    const wav = encodeWav(floatToInt16(samples), SAMPLE_RATE);
    const durationMs = Math.round((samples.length / SAMPLE_RATE) * 1000);
    await audioPut(active.id, new Blob([wav], { type: 'audio/wav' }), {
      name: name,
      durationMs: durationMs
    });
    active.audioDurationMs = durationMs;
    active.audioUpdated = Date.now();
    active.audioName = previousName ? previousName + ' + ' + name : name;
    active.updated = Date.now();
    saveNow();
    return { durationMs: durationMs, name: active.audioName };
  }

  function playbackDuration() {
    return playback.durationMs ||
      (ui.playbackAudio && Number.isFinite(ui.playbackAudio.duration)
        ? Math.round(ui.playbackAudio.duration * 1000) : 0);
  }

  function setPlaybackIcon(playing) {
    if (ui.playbackPlayIcon) {
      ui.playbackPlayIcon.setAttribute('href', playing ? '#i-pause' : '#i-play');
    }
    if (ui.playbackPlay) {
      const label = playing ? 'Pause' : 'Play';
      ui.playbackPlay.title = label;
      ui.playbackPlay.setAttribute('aria-label', label);
    }
    if (ui.playback) ui.playback.classList.toggle('playing', !!playing);
  }

  function hidePlayback() {
    playback.pending = null;
    playback.tid = null;
    playback.version = -1;
    playback.durationMs = 0;
    playback.activeIndex = -1;
    playback.dragging = false;
    playback.wasPlaying = false;
    playback.follow = false;
    playback.pendingSeek = null;
    clearPlaybackWindow();
    if (playback.url) {
      URL.revokeObjectURL(playback.url);
      playback.url = '';
    }
    if (ui.playbackAudio) {
      ui.playbackAudio.pause();
      ui.playbackAudio.removeAttribute('src');
      ui.playbackAudio.load();
    }
    if (ui.playback) ui.playback.hidden = true;
    if (ui.playbackTip) ui.playbackTip.hidden = true;
    if (ui.playbackFill) ui.playbackFill.style.width = '0%';
    if (ui.playbackThumb) ui.playbackThumb.style.left = '0%';
    if (ui.playbackCurrent) ui.playbackCurrent.textContent = '00:00';
    if (ui.playbackDuration) ui.playbackDuration.textContent = '00:00';
    if (ui.segments) {
      Array.from(ui.segments.querySelectorAll('.seg.playing')).forEach(function (row) {
        row.classList.remove('playing');
      });
    }
    setPlaybackIcon(false);
  }

  async function loadPlaybackForCurrent(force) {
    const t = current();
    if (!t) { hidePlayback(); return; }
    const version = Number(t.audioUpdated) || 0;
    if (!force && playback.tid === t.id && playback.version === version) return;
    hidePlayback();
    if (!t.audioDurationMs) return;

    const token = t.id + '|' + version;
    playback.pending = token;
    let record;
    try {
      record = await audioGet(t.id);
    } catch (e) {
      return;
    }
    if (playback.pending !== token || !current() || current().id !== t.id) return;
    if (!record || !record.blob) { playback.pending = null; return; }

    const url = URL.createObjectURL(record.blob);
    playback.pending = null;
    playback.tid = t.id;
    playback.version = version;
    playback.url = url;
    playback.durationMs = record.durationMs || t.audioDurationMs;
    playback.activeIndex = -1;
    if (ui.playbackAudio) {
      ui.playbackAudio.src = url;
      ui.playbackAudio.load();
    }
    if (ui.playback) ui.playback.hidden = false;
    if (ui.playbackName) ui.playbackName.textContent = t.audioName || record.name || 'Recording';
    if (ui.playbackDuration) ui.playbackDuration.textContent = fmtClock(playback.durationMs);
    paintPlaybackTime(0);
    highlightPlayback(0, false, true);
    highlightPlaybackWindow(0);
  }

  function paintPlaybackTime(ms) {
    const duration = playbackDuration();
    const value = Math.max(0, Math.min(duration || ms, Math.round(Number(ms) || 0)));
    const pct = duration ? (value / duration) * 100 : 0;
    if (ui.playbackFill) ui.playbackFill.style.width = Math.max(0, Math.min(100, pct)) + '%';
    if (ui.playbackThumb) ui.playbackThumb.style.left = Math.max(0, Math.min(100, pct)) + '%';
    if (ui.playbackCurrent) ui.playbackCurrent.textContent = fmtClock(value);
    if (ui.playbackTrack) {
      ui.playbackTrack.setAttribute('aria-valuenow', String(Math.round(pct)));
    }
  }

  function playbackPointerTime(e) {
    if (!ui.playbackTrack) return 0;
    const rect = ui.playbackTrack.getBoundingClientRect();
    const width = Math.max(1, rect.width);
    const fraction = Math.max(0, Math.min(1, (e.clientX - rect.left) / width));
    return Math.round(fraction * playbackDuration());
  }

  function showPlaybackTip(ms, clientX) {
    if (!ui.playbackTip || !ui.playbackTrack) return;
    const rect = ui.playbackTrack.getBoundingClientRect();
    const duration = Math.max(1, playbackDuration());
    const pct = Math.max(0, Math.min(1, ms / duration));
    ui.playbackTip.textContent = fmtClock(ms);
    ui.playbackTip.hidden = false;
    const half = Math.round(ui.playbackTip.offsetWidth / 2) || 24;
    const x = Math.max(half + 2, Math.min(rect.width - half - 2, pct * rect.width));
    ui.playbackTip.style.left = x + 'px';
  }

  function supportsPlaybackHighlight() {
    return !!(window.CSS && CSS.highlights && window.Highlight);
  }

  function clearPlaybackWindow() {
    playback.windowKey = null;
    if (window.CSS && CSS.highlights) {
      CSS.highlights.delete('playback-window');
    }
    if (ui.segments) {
      Array.from(ui.segments.querySelectorAll('.seg.window-hit, .seg.window-near')).forEach(function (row) {
        row.classList.remove('window-hit', 'window-near');
      });
    }
  }

  function scrollTranscriptToWindow(rect) {
    if (!rect || !ui.segments || !ui.wsViewTranscript || ui.wsViewTranscript.hidden) return;
    const listRect = ui.segments.getBoundingClientRect();
    if (rect.top >= listRect.top + 8 && rect.bottom <= listRect.bottom - 8) return;
    const target = ui.segments.scrollTop + (rect.top - listRect.top) -
      Math.max(16, listRect.height / 3);
    ui.segments.scrollTo({ top: target, behavior: 'smooth' });
  }

  /* During playback, highlight the last 30 seconds up to the playhead so the
     highlight never runs ahead of the audio. While dragging/seeking, show the
     30-second block around the target instead. New paragraphs retain hidden
     timing marks from their original Whisper segments, so long paragraphs
     still map the window to the right words. */
  function highlightPlaybackWindow(ms, mode, skipScroll) {
    const t = current();
    if (!t || !t.segments.length || editing || !ui.segments) { clearPlaybackWindow(); return; }
    const duration = playbackDuration() || 0;
    const trailing = mode === 'trailing';
    const raw = Math.max(0, Number(ms) || 0);
    const cursorMs = trailing ? Math.floor(raw / 500) * 500 : Math.floor(raw / 30000) * 30000;
    const windowStart = trailing ? Math.max(0, cursorMs - 30000) : cursorMs;
    const windowEnd = trailing ? cursorMs : windowStart + 30000;
    const windowKey = t.id + '|' + (trailing ? 't' : 'b') + '|' + windowStart + '|' + windowEnd;
    if (playback.windowKey === windowKey) return;
    clearPlaybackWindow();
    playback.windowKey = windowKey;
    const canHighlight = supportsPlaybackHighlight();
    const ranges = [];
    let targetRect = null;
    const rows = ui.segments.querySelectorAll('.seg');

    rows.forEach(function (row, index) {
      const seg = t.segments[index];
      if (!seg) return;
      const start = Math.max(0, Number(seg.ts) || 0);
      let end = Number(seg.end) || 0;
      if (!end || end <= start) {
        const next = t.segments[index + 1];
        end = next ? Math.max(start, Number(next.ts) || start) : Math.max(start, duration);
        if (end <= start) end = start + 30000;
      }
      const overlapStart = Math.max(start, windowStart);
      const overlapEnd = Math.min(end, windowEnd);
      if (overlapEnd <= overlapStart) return;

      if (!canHighlight) {
        row.classList.add('window-hit');
        return;
      }

      const textEl = row.querySelector('.seg-text');
      const node = textEl && textEl.firstChild;
      if (!node || node.nodeType !== 3 || !node.length) return;
      const length = node.length;
      let before = ranges.length;

      // Word timings from Whisper are the best signal when available.
      if (Array.isArray(seg.words) && seg.words.length) {
        seg.words.forEach(function (word) {
          let wordStart = Math.max(0, Number(word.ts) || 0);
          let wordEnd = Number(word.end) || 0;
          if (wordEnd <= wordStart) wordEnd = wordStart + 200;
          if (wordEnd <= windowStart || wordStart >= windowEnd) return;
          const fromChar = Math.max(0, Math.min(length, Number(word.from) || 0));
          const toChar = Math.max(fromChar + 1, Math.min(length, Number(word.to) || length));
          if (toChar <= fromChar) return;
          const range = document.createRange();
          range.setStart(node, fromChar);
          range.setEnd(node, toChar);
          ranges.push(range);
        });
      }

      // Fall back to the original segment marks when there are no word timings.
      if (ranges.length === before && Array.isArray(seg.marks) && seg.marks.length) {
        seg.marks.forEach(function (mark) {
          const markStart = Math.max(0, Number(mark.ts) || 0);
          let markEnd = Number(mark.end) || 0;
          if (!markEnd || markEnd <= markStart) markEnd = markStart + 30000;
          const partStart = Math.max(markStart, windowStart);
          const partEnd = Math.min(markEnd, windowEnd);
          if (partEnd <= partStart) return;
          const fromChar = Math.max(0, Math.min(length, Number(mark.from) || 0));
          const toChar = Math.max(fromChar, Math.min(length, Number(mark.to) || length));
          if (toChar <= fromChar) return;
          const span = markEnd - markStart;
          let from = fromChar + Math.floor((toChar - fromChar) * ((partStart - markStart) / span));
          let to = fromChar + Math.ceil((toChar - fromChar) * ((partEnd - markStart) / span));
          from = Math.max(0, Math.min(length - 1, from));
          to = Math.max(from + 1, Math.min(length, to));
          const range = document.createRange();
          range.setStart(node, from);
          range.setEnd(node, to);
          ranges.push(range);
        });
      }

      if (ranges.length === before) {
        // Older transcripts without marks, or a window in a pause between
        // marks: fall back to a proportional slice of the paragraph.
        let from = Math.floor(length * ((overlapStart - start) / (end - start)));
        let to = Math.ceil(length * ((overlapEnd - start) / (end - start)));
        from = Math.max(0, Math.min(length - 1, from));
        to = Math.max(from + 1, Math.min(length, to));
        const range = document.createRange();
        range.setStart(node, from);
        range.setEnd(node, to);
        ranges.push(range);
      }

      if (!targetRect) {
        for (let i = before; i < ranges.length; i++) {
          const rect = ranges[i].getBoundingClientRect();
          if (rect && (rect.width || rect.height)) {
            targetRect = rect;
            break;
          }
        }
      }
    });

    if (canHighlight && ranges.length) {
      const highlight = new Highlight();
      ranges.forEach(function (range) { highlight.add(range); });
      CSS.highlights.set('playback-window', highlight);
      // While following playback, scroll to the newest part of the trailing
      // window (near the playhead), not the oldest line in it.
      const chosen = trailing ? ranges[ranges.length - 1] : ranges[0];
      const rect = chosen.getBoundingClientRect();
      if (rect && (rect.width || rect.height)) targetRect = rect;
    }

    if (!ranges.length) {
      const nearest = segmentAtTime(windowStart);
      const row = rows[nearest];
      if (row) {
        row.classList.add('window-near');
        targetRect = row.getBoundingClientRect();
      }
    }
    if (!skipScroll) scrollTranscriptToWindow(targetRect);
  }

  function segmentAtTime(ms) {
    const t = current();
    if (!t || !t.segments.length) return -1;
    let index = 0;
    for (let i = 0; i < t.segments.length; i++) {
      if (Number(t.segments[i].ts) <= ms) index = i;
      else break;
    }
    return index;
  }

  function highlightPlayback(ms, scroll, force) {
    const t = current();
    if (!t || playback.tid !== t.id) return;
    const index = segmentAtTime(ms);
    if (!force && index === playback.activeIndex) return;
    playback.activeIndex = index;
    if (!ui.segments) return;
    const rows = ui.segments.querySelectorAll('.seg');
    Array.from(rows).forEach(function (row) { row.classList.remove('playing'); });
    const row = rows[index];
    if (!row) return;
    row.classList.add('playing');
    if (!scroll || !ui.wsViewTranscript || ui.wsViewTranscript.hidden) return;
    const listRect = ui.segments.getBoundingClientRect();
    const rowRect = row.getBoundingClientRect();
    if (rowRect.top < listRect.top + 4 || rowRect.bottom > listRect.bottom - 4) {
      const target = ui.segments.scrollTop + (rowRect.top - listRect.top) -
        Math.max(16, listRect.height / 3);
      ui.segments.scrollTo({ top: target, behavior: 'smooth' });
    }
  }

  function seekPlayback(ms, follow) {
    if (!playback.tid) return;
    const duration = playbackDuration();
    const value = Math.max(0, Math.min(duration, Math.round(Number(ms) || 0)));
    if (ui.playbackAudio && ui.playbackAudio.readyState > 0) {
      try { ui.playbackAudio.currentTime = value / 1000; } catch (e) { /* ignore */ }
    } else {
      playback.pendingSeek = value;
    }
    paintPlaybackTime(value);
    if (follow) playback.follow = true;
    highlightPlayback(value, !!follow, false);
    if (follow) highlightPlaybackWindow(value);
  }

  function segmentSeek(seg) {
    if (!playback.tid) {
      toast('Playback is available for recordings saved with audio.', { duration: 3500 });
      return;
    }
    seekPlayback(seg.ts || 0, true);
  }

  function beginPlaybackDrag(e) {
    if (!playback.tid || !ui.playbackTrack) return;
    e.preventDefault();
    playback.dragging = true;
    playback.wasPlaying = ui.playbackAudio ? !ui.playbackAudio.paused : false;
    if (ui.playbackAudio) ui.playbackAudio.pause();
    playback.follow = true;
    try { ui.playbackTrack.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
    const ms = playbackPointerTime(e);
    seekPlayback(ms, true);
    showPlaybackTip(ms, e.clientX);
  }

  function movePlaybackDrag(e) {
    if (!playback.dragging) return;
    e.preventDefault();
    const ms = playbackPointerTime(e);
    seekPlayback(ms, true);
    showPlaybackTip(ms, e.clientX);
  }

  function endPlaybackDrag(e) {
    if (!playback.dragging) return;
    playback.dragging = false;
    if (ui.playbackTrack) {
      try { ui.playbackTrack.releasePointerCapture(e.pointerId); } catch (err) { /* ignore */ }
    }
    if (playback.wasPlaying && ui.playbackAudio) {
      ui.playbackAudio.play().catch(function () { /* ignore */ });
    }
    playback.wasPlaying = false;
    setTimeout(function () {
      if (!playback.dragging && ui.playbackTip) ui.playbackTip.hidden = true;
    }, 700);
  }

  function togglePlayback() {
    if (!ui.playbackAudio || !playback.tid) return;
    if (ui.playbackAudio.paused) {
      ui.playbackAudio.play().catch(function () {
        toast('Could not play the saved audio.', { type: 'error' });
      });
    } else {
      ui.playbackAudio.pause();
    }
  }

  function downmix(audioBuffer) {
    const channels = audioBuffer.numberOfChannels;
    const length = audioBuffer.length;
    const out = new Float32Array(length);
    for (let c = 0; c < channels; c++) {
      const data = audioBuffer.getChannelData(c);
      for (let i = 0; i < length; i++) out[i] += data[i];
    }
    if (channels > 1) {
      for (let i = 0; i < length; i++) out[i] /= channels;
    }
    return out;
  }

  function wordTokens(s) {
    return String(s || '').match(/\S+/g) || [];
  }

  function normToken(t) {
    return String(t).toLowerCase().replace(/[^\p{L}\p{N}']/gu, '');
  }

  // Removes words at the start of `next` that repeat the tail of `prev`
  // (the 0.5 s audio overlap between live chunks).
  function dedupeOverlap(prev, next) {
    if (!prev || !next) return next;
    const pw = wordTokens(prev).map(normToken);
    const nw = wordTokens(next);
    const nn = nw.map(normToken);
    const max = Math.min(pw.length, nn.length, 10);
    let k = 0;
    for (let n = max; n >= 1; n--) {
      let ok = true;
      for (let i = 0; i < n; i++) {
        if (!nn[i] || pw[pw.length - n + i] !== nn[i]) { ok = false; break; }
      }
      if (ok) { k = n; break; }
    }
    if (!k) return next;
    let seen = 0;
    let idx = 0;
    for (; idx < nw.length; idx++) {
      if (nn[idx]) seen++;
      if (seen >= k) { idx++; break; }
    }
    return nw.slice(idx).join(' ').trim();
  }

  // ---------------------------------------------------------------- live engine
  const live = {
    recording: false,
    paused: false,
    transcriptId: null,
    source: 'mic',
    startedAt: 0,
    resumedAt: 0,
    baseElapsed: 0,
    interim: ''
  };

  const capture = {
    stream: null,
    ctx: null,
    source: null,
    processor: null,
    rate: 0,
    blocks: [],
    overlap: null,
    sinceFlush: 0,
    totalSamples: 0,
    queue: Promise.resolve(),
    session: null,
    fullAudio: [],
    fullRate: 0,
    filePcm: null,
    ephemeral: false
  };

  function liveElapsed() {
    return live.baseElapsed + (live.recording && !live.paused ? Date.now() - live.resumedAt : 0);
  }

  function updateSessionInterim(session) {
    if (!live.recording || capture.session !== session) {
      setInterim('');
      return;
    }
    setInterim(session.pending ? 'Transcribing…' : (session.lastText || ''));
  }

  function pendingInc(session) {
    if (!session) return;
    session.pending = (session.pending || 0) + 1;
    updateSessionInterim(session);
  }

  function pendingDec(session) {
    if (!session) return;
    session.pending = Math.max(0, (session.pending || 0) - 1);
    updateSessionInterim(session);
  }

  function appendChunkText(session, text, ts, speaker) {
    const t = findTranscript(session.id);
    if (!t) return;
    let clean = String(text || '').trim();
    if (!clean) return;
    clean = dedupeOverlap(session.prevText, clean);
    if (!clean) return;

    session.prevText = clean;
    session.lastText = clean;
    t.segments.push({
      id: uid('seg'),
      ts: Math.max(0, Math.round(ts)),
      speaker: speaker || state.activeSpeaker,
      text: cleanText(clean)
    });
    t.updated = Date.now();
    save();
    paintSegments();
    paintList();
    paintMeta();
  }

  function backendFailed() {
    backendOnline = false;
    paintBackend();
    if (live.recording) {
      live.recording = false;
      live.paused = false;
      stopCapture();
      setInterim('');
      paintLive();
    }
    toast('Whisper backend not running — start the server', { type: 'error', duration: 5000 });
  }

  function flushChunk() {
    if (!capture.ctx || !capture.blocks.length || !capture.rate) return;
    const session = capture.session;
    const parts = [];
    if (capture.overlap && capture.overlap.length) parts.push(capture.overlap);
    capture.blocks.forEach(function (b) { parts.push(b); });
    const all = concatFloat32(parts);
    const startSec = Math.max(0, (capture.totalSamples - all.length) / capture.rate);
    const wav = encodeWav(floatToInt16(resampleTo16k(all, capture.rate)), SAMPLE_RATE);

    const keep = Math.max(0, Math.min(Math.round(capture.rate * OVERLAP_SECONDS), all.length));
    capture.overlap = all.slice(all.length - keep);
    capture.blocks = [];
    capture.sinceFlush = 0;

    if (!session) return;
    const speaker = state.activeSpeaker;
    pendingInc(session);
    capture.queue = capture.queue.then(async function () {
      try {
        const text = await whisperTranscribe(wav);
        appendChunkText(session, text, startSec * 1000, speaker);
      } catch (e) {
        backendFailed();
      } finally {
        pendingDec(session);
      }
    });
  }

  function stopCapture() {
    try { if (capture.processor) capture.processor.disconnect(); } catch (e) { /* ignore */ }
    try { if (capture.source) capture.source.disconnect(); } catch (e) { /* ignore */ }
    try {
      if (capture.stream) capture.stream.getTracks().forEach(function (tr) { tr.stop(); });
    } catch (e) { /* ignore */ }
    const ctx = capture.ctx;
    capture.stream = null;
    capture.ctx = null;
    capture.source = null;
    capture.processor = null;
    capture.rate = 0;
    capture.blocks = [];
    capture.overlap = null;
    capture.sinceFlush = 0;
    capture.totalSamples = 0;
    if (ctx && typeof ctx.close === 'function') {
      try { ctx.close(); } catch (e) { /* ignore */ }
    }
  }

  async function startRecording(transcriptId, sourceType) {
    sourceType = sourceType === 'system' ? 'system' : 'mic';
    const t = findTranscript(transcriptId);
    if (!t) return;
    if (fileBusy) { toast('Wait for the file transcription to finish.'); return; }
    if (live.recording) {
      if (live.transcriptId === transcriptId) return;
      stopRecording();
    }

    const media = navigator.mediaDevices;
    if (!media) {
      toast('Audio capture is not available in this browser.', { type: 'error' });
      return;
    }
    if (sourceType === 'system' && typeof media.getDisplayMedia !== 'function') {
      toast('Computer audio capture is not available in this browser.', { type: 'error' });
      return;
    }
    if (sourceType === 'mic' && typeof media.getUserMedia !== 'function') {
      toast('Microphone capture is not available in this browser.', { type: 'error' });
      return;
    }
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) {
      toast('Audio capture is not available in this browser.', { type: 'error' });
      return;
    }

    ensureNotifyPermission();

    // Ask for the stream before any await so the click still counts as a user gesture.
    let streamPromise;
    if (sourceType === 'system') {
      streamPromise = media.getDisplayMedia({
        video: { frameRate: { max: 10 }, width: { max: 1280 }, height: { max: 720 } },
        audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
        systemAudio: 'include'
      });
    } else {
      const audio = state.inputDevice
        ? {
            deviceId: state.inputDevice,
            echoCancellation: false,
            noiseSuppression: false,
            autoGainControl: false
          }
        : true;
      streamPromise = media.getUserMedia({ audio: audio });
    }

    live.transcriptId = transcriptId;
    live.source = sourceType;
    pushUndo(t, 'recording audio');
    live.recording = true;
    live.paused = false;
    paintUndo();
    live.startedAt = Date.now();
    live.resumedAt = live.startedAt;
    live.baseElapsed = 0;
    capture.blocks = [];
    capture.overlap = null;
    capture.sinceFlush = 0;
    capture.totalSamples = 0;
    capture.fullAudio = [];
    capture.fullRate = 0;
    capture.filePcm = null;
    capture.ephemeral = sourceType === 'system';
    capture.queue = Promise.resolve();
    capture.session = {
      id: transcriptId,
      prevText: '',
      lastText: '',
      pending: 0,
      segStart: t.segments.length
    };
    setInterim('');
    paintLive();

    let stream = null;
    let ctx = null;
    try {
      ctx = new AudioCtx();
      if (ctx.state === 'suspended' && typeof ctx.resume === 'function') {
        try { await ctx.resume(); } catch (e) { /* ignore */ }
      }
      stream = await streamPromise;
    } catch (err) {
      try { if (stream) stream.getTracks().forEach(function (tr) { tr.stop(); }); } catch (e) { /* ignore */ }
      try { if (ctx && typeof ctx.close === 'function') ctx.close(); } catch (e) { /* ignore */ }
      live.recording = false;
      live.paused = false;
      live.source = 'mic';
      paintLive();
      if (sourceType === 'system') {
        toast(err && err.name === 'NotAllowedError'
          ? 'Screen/audio sharing was cancelled.'
          : 'Could not capture computer audio.', { type: 'error' });
      } else {
        toast(err && err.name === 'NotAllowedError'
          ? 'Microphone permission denied.'
          : 'Could not access the microphone.', { type: 'error' });
      }
      return;
    }

    if (sourceType === 'system' && !stream.getAudioTracks().length) {
      try { stream.getTracks().forEach(function (tr) { tr.stop(); }); } catch (e) { /* ignore */ }
      try { if (ctx && typeof ctx.close === 'function') ctx.close(); } catch (e) { /* ignore */ }
      live.recording = false;
      live.paused = false;
      live.source = 'mic';
      paintLive();
      toast('No audio was shared. In Chrome, choose “Entire Screen” and enable ' +
        '“Also share system audio” (Chrome 141+). For older browsers, route audio ' +
        'through a virtual device like BlackHole.', {
        type: 'error',
        duration: 9000
      });
      return;
    }

    // Ending the share from the browser bar stops the transcript too.
    try {
      stream.getTracks().forEach(function (track) {
        track.addEventListener('ended', function () {
          if (live.recording && live.transcriptId === transcriptId) stopRecording();
        });
      });
    } catch (e) { /* ignore */ }

    if (!live.recording || live.transcriptId !== transcriptId) {
      try { stream.getTracks().forEach(function (tr) { tr.stop(); }); } catch (e) { /* ignore */ }
      try { if (ctx && typeof ctx.close === 'function') ctx.close(); } catch (e) { /* ignore */ }
      return;
    }

    try {
      const source = ctx.createMediaStreamSource(stream);
      const processor = ctx.createScriptProcessor(4096, 1, 1);
      if (!processor) throw new Error('ScriptProcessor unavailable');

      capture.stream = stream;
      capture.ctx = ctx;
      capture.source = source;
      capture.processor = processor;
      capture.rate = ctx.sampleRate;
      capture.fullRate = ctx.sampleRate;

      processor.onaudioprocess = function (e) {
        if (!live.recording || live.paused || !capture.ctx) return;
        const input = e.inputBuffer;
        const channels = input.numberOfChannels;
        const length = input.length;
        let mono;
        if (channels === 1) {
          mono = new Float32Array(input.getChannelData(0));
        } else {
          mono = new Float32Array(length);
          for (let c = 0; c < channels; c++) {
            const data = input.getChannelData(c);
            for (let i = 0; i < length; i++) mono[i] += data[i];
          }
          for (let i = 0; i < length; i++) mono[i] /= channels;
        }
        capture.blocks.push(mono);
        // Computer audio is ephemeral: stream it, never retain the session.
        if (!capture.ephemeral) capture.fullAudio.push(mono);
        capture.totalSamples += length;
        capture.sinceFlush += length;
        if (capture.sinceFlush >= capture.rate * LIVE_CHUNK_SECONDS) flushChunk();
      };

      source.connect(processor);
      processor.connect(ctx.destination);
      checkBackend();
      if (sourceType === 'mic') {
        inputDeviceLabels = true;
        refreshInputDevices();
      }
      if (sourceType === 'system') {
        toast('Transcribing computer audio locally — the audio is not saved.', {
          type: 'success',
          duration: 4000
        });
      }
    } catch (err) {
      live.recording = false;
      live.paused = false;
      try { stream.getTracks().forEach(function (tr) { tr.stop(); }); } catch (e) { /* ignore */ }
      try { if (ctx && typeof ctx.close === 'function') ctx.close(); } catch (e) { /* ignore */ }
      stopCapture();
      paintLive();
      toast('Could not start audio capture.', { type: 'error' });
    }
  }

  function stopRecording() {
    const wasRecording = live.recording;
    const session = capture.session;
    const micBlocks = capture.fullAudio.slice();
    const micRate = capture.fullRate;
    if (wasRecording && capture.blocks.length) {
      try { flushChunk(); } catch (e) { /* ignore */ }
    }
    const pending = capture.queue;

    live.recording = false;
    live.paused = false;
    live.source = 'mic';
    stopCapture();
    setInterim('');
    paintLive();
    paintMeta();
    paintList();
    paintUndo();

    if (wasRecording && session) {
      const t = findTranscript(session.id);
      if (t) {
        Promise.resolve(pending).then(function () {
          const active = findTranscript(session.id);
          if (active) {
            if (mergeSpeakerRuns(active, 4000)) {
              active.updated = Date.now();
              save();
              paintSegments();
              paintList();
              paintMeta();
            }
            if (micBlocks.length && micRate && !active.audioDurationMs) {
              const pcm = resampleTo16k(concatFloat32(micBlocks), micRate);
              saveTranscriptAudio(active, pcm, 'Microphone recording', 0)
                .then(function () {
                  if (state.selectedId === active.id) loadPlaybackForCurrent(true);
                })
                .catch(function () { /* playback is optional */ });
            }
          }
          notifyDone(active || t, (active || t).segments.length, true);
        }).catch(function () {});
      }
    }
  }

  function pauseRecording() {
    if (!live.recording || live.paused) return;
    live.baseElapsed += Date.now() - live.resumedAt;
    live.paused = true;
    paintLive();
  }

  function resumeRecording() {
    if (!live.recording || !live.paused) return;
    live.resumedAt = Date.now();
    live.paused = false;
    paintLive();
  }

  // ---------------------------------------------------------------- file transcription
  function fileSettingsSummary() {
    const detection = state.autoSpeakers
      ? (state.fastSpeakers ? 'on · fast' : 'on')
      : 'off';
    return 'Language: ' + languageLabel(state.language) +
      ' · Speaker detection: ' + detection +
      ' · Notify: ' + (state.notifyDone ? 'on' : 'off');
  }

  function paintFileTask() {
    if (!ui.fileTask) return;
    if (!fileTask) {
      ui.fileTask.hidden = true;
      return;
    }
    ui.fileTask.hidden = false;
    if (ui.fileTaskName) ui.fileTaskName.textContent = fileTask.file.name || 'Recording';
    if (ui.fileTaskSettings) ui.fileTaskSettings.textContent = fileSettingsSummary();
    const running = !!fileTask.running;
    if (ui.fileStartBtn) {
      ui.fileStartBtn.hidden = running;
      ui.fileStartBtn.disabled = fileBusy;
    }
    if (ui.fileCancelBtn) {
      ui.fileCancelBtn.hidden = false;
      ui.fileCancelBtn.textContent = running
        ? (fileTask.cancelling ? 'Cancelling…' : 'Cancel transcription')
        : 'Cancel';
      ui.fileCancelBtn.disabled = !!fileTask.cancelling;
    }
    if (ui.fileTaskStatus) {
      ui.fileTaskStatus.textContent = running
        ? (fileTask.cancelling ? 'Cancelling…' : (progressText || 'Starting…'))
        : 'Choose settings, then start.';
    }
  }

  function removeEmptyTranscript(id, restoreId) {
    const t = findTranscript(id);
    if (!t || t.segments.length) return false;
    state.transcripts = state.transcripts.filter(function (item) { return item.id !== id; });
    if (state.selectedId === id) {
      state.selectedId = findTranscript(restoreId) ? restoreId
        : (state.transcripts[0] ? state.transcripts[0].id : null);
    }
    saveNow();
    renderAll();
    return true;
  }

  function discardFileTask(quiet) {
    const task = fileTask;
    fileTask = null;
    pendingFile = null;
    fileCancelRequested = false;
    if (task && task.createdNew) {
      removeEmptyTranscript(task.transcriptId, task.previousId);
    }
    paintFileTask();
    if (!quiet) toast('Recording cancelled.');
  }

  function stageFileTranscription(file, createdNew, previousId) {
    if (!file) return;
    if (fileTask && !fileTask.running) {
      const old = fileTask;
      fileTask = null;
      pendingFile = null;
      if (old.createdNew) removeEmptyTranscript(old.transcriptId, old.previousId);
    }
    pendingFile = file;
    state.wsTab = 'transcript';
    paintWorkspaceTabs();
    fileTask = {
      file: file,
      transcriptId: state.selectedId,
      createdNew: !!createdNew,
      previousId: previousId || null,
      running: false,
      cancelling: false
    };
    paintFileTask();
    if (ui.fileTask) {
      setTimeout(function () {
        if (ui.fileTask && !ui.fileTask.hidden) {
          ui.fileTask.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
      }, 50);
    }
  }

  function startPendingFileTranscription() {
    if (!fileTask || fileTask.running || fileBusy || !fileTask.file) return;
    const target = findTranscript(fileTask.transcriptId);
    if (!target) {
      toast('The target transcript is no longer open.', { type: 'error' });
      discardFileTask(true);
      return;
    }
    if (live.recording) {
      toast('Stop the live recorder first.', { type: 'error' });
      return;
    }
    if (state.selectedId !== target.id) {
      state.selectedId = target.id;
      save();
      renderAll();
    }
    pendingFile = null;
    state.wsTab = 'transcript';
    paintWorkspaceTabs();
    fileTask.running = true;
    fileTask.cancelling = false;
    paintFileTask();
    transcribeFile(fileTask.file);
  }

  function cancelFileTask() {
    if (!fileTask) return;
    if (fileTask.running) {
      fileCancelRequested = true;
      fileTask.cancelling = true;
      if (fileAbortController) fileAbortController.abort();
      setProgress('Cancelling…');
      paintFileTask();
      return;
    }
    discardFileTask(false);
  }

  function finishFileTask() {
    fileTask = null;
    pendingFile = null;
    fileCancelRequested = false;
    if (ui.fileTask) ui.fileTask.hidden = true;
  }

  function fileAbortError() {
    const error = new Error('Transcription cancelled');
    error.name = 'AbortError';
    return error;
  }

  function throwIfFileCancelled() {
    if (fileCancelRequested) throw fileAbortError();
  }

  function readFileBuffer(file) {
    if (file.arrayBuffer) return file.arrayBuffer();
    return new Promise(function (resolve, reject) {
      const reader = new FileReader();
      reader.onload = function () { resolve(reader.result); };
      reader.onerror = function () { reject(reader.error || new Error('read failed')); };
      reader.readAsArrayBuffer(file);
    });
  }

  function decodeAudio(ctx, buffer) {
    return new Promise(function (resolve, reject) {
      const maybe = ctx.decodeAudioData(buffer, resolve, reject);
      if (maybe && typeof maybe.then === 'function') maybe.then(resolve, reject);
    });
  }

  async function transcribeFile(file) {
    if (!file || fileBusy) return;
    if (live.recording) { toast('Stop the live recorder first.', { type: 'error' }); return; }
    const t = current();
    if (!t) return;
    const audioOffsetMs = Math.max(0, Number(t.audioDurationMs) || 0);
    let addedTotal = 0;

    fileBusy = true;
    pushUndo(t, 'transcribing a recording');
    paintUndo();
    fileCancelRequested = false;
    fileAbortController = new AbortController();
    if (ui.fileBtn) ui.fileBtn.disabled = true;
    let ctx = null;
    let backendError = false;
    setProgress('Reading file…');

    try {
      const buffer = await readFileBuffer(file);
      capture.filePcm = null;
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) throw new Error('AudioContext unavailable');
      ctx = new AudioCtx();
      const audio = await decodeAudio(ctx, buffer);
      throwIfFileCancelled();
      const mono = downmix(audio);
      const pcm = resampleTo16k(mono, audio.sampleRate);
      if (!pcm.length) throw new Error('empty audio');
      capture.filePcm = pcm;

      // Optionally diarize first, then transcribe each speaker's turn.
      let turns = null;
      let useSpeakers = !!state.autoSpeakers;
      const durationSec = pcm.length / SAMPLE_RATE;
      if (useSpeakers && durationSec > 300) {
        const mins = Math.round(durationSec / 60);
        const factor = state.fastSpeakers ? 0.12 : 0.4;
        const est = Math.max(1, Math.round(durationSec * factor / 60));
        useSpeakers = await confirmDialog({
          title: 'Detect speakers first?',
          message: 'This recording is ' + mins + ' minutes long. Speaker detection runs before ' +
            'transcription and may take about ' + est + ' minutes on this machine. Continue?',
          confirm: 'Detect speakers',
          cancel: 'Skip detection'
        });
      }
      throwIfFileCancelled();
      if (useSpeakers) {
        const started = Date.now();
        setProgress('Detecting speakers… 0s');
        const ticker = setInterval(function () {
          setProgress('Detecting speakers… ' + Math.round((Date.now() - started) / 1000) + 's');
        }, 1000);
        try {
          turns = await diarizeBlob(new Blob(
            [encodeWav(floatToInt16(pcm), SAMPLE_RATE)],
            { type: 'audio/wav' }
          ));
        } catch (e) {
          if (e && e.name === 'AbortError') throw e;
          turns = null;
          toast('Speaker detection failed — transcribing without speaker labels.', {
            type: 'error',
            duration: 7000
          });
        } finally {
          clearInterval(ticker);
        }
      }

      throwIfFileCancelled();
      if (turns && turns.length) {
        addedTotal += await transcribeTurns(pcm, turns, t, function () {
          backendError = true;
          backendOnline = false;
          paintBackend();
        }, audioOffsetMs);
      } else {
        const chunkLength = SAMPLE_RATE * FILE_CHUNK_SECONDS;
        const total = Math.max(1, Math.ceil(pcm.length / chunkLength));

        for (let i = 0; i < total; i++) {
          throwIfFileCancelled();
          const start = i * chunkLength;
          const end = Math.min(pcm.length, start + chunkLength);
          const slice = pcm.subarray(start, end);
          if (!slice.length) continue;

          setProgress('Transcribing ' + (i + 1) + '/' + total + '…');
          const wav = encodeWav(floatToInt16(slice), SAMPLE_RATE);
          let result;
          try {
            result = await whisperTranscribeVerbose(wav);
          } catch (e) {
            if (e && e.name === 'AbortError') throw e;
            backendError = true;
            backendOnline = false;
            paintBackend();
            throw e;
          }

          const active = findTranscript(t.id);
          if (!active) break;
          const baseMs = audioOffsetMs + i * FILE_CHUNK_SECONDS * 1000;
          const lines = result.segments.length
            ? result.segments
            : [{ start: 0, end: 0, text: String(result.text || '').trim() }];
          let added = 0;
          lines.forEach(function (line) {
            if (!line.text) return;
            const ts = Math.max(0, Math.round(baseMs + (line.start || 0) * 1000));
            const end = Math.max(ts, Math.round(baseMs + (line.end || line.start || 0) * 1000));
            const cleaned = cleanText(line.text);
            const words = buildWordRuns(cleaned, (line.words || []).map(function (word) {
              return {
                text: word.word,
                ts: Math.round(baseMs + Number(word.start) * 1000),
                end: Math.round(baseMs + Number(word.end) * 1000)
              };
            }));
            active.segments.push({
              id: uid('seg'),
              ts: ts,
              end: end,
              speaker: state.activeSpeaker,
              text: cleaned,
              words: words
            });
            added++;
          });
          if (added) {
            addedTotal += added;
            active.updated = Date.now();
            save();
            paintSegments();
            paintList();
            paintMeta();
          }
        }
      }

      throwIfFileCancelled();
      const activeTranscript = findTranscript(t.id);
      if (activeTranscript && addedTotal > 0) {
        mergeSpeakerRuns(activeTranscript, 4000);
        activeTranscript.updated = Date.now();
        save();
        paintSegments(true);
        paintList();
        paintMeta();
        setProgress('Saving audio for playback…');
        try {
          await saveTranscriptAudio(activeTranscript, pcm, file.name || 'Recording', audioOffsetMs);
          if (state.selectedId === activeTranscript.id) {
            await loadPlaybackForCurrent(true);
          }
        } catch (playbackError) {
          toast('Audio could not be saved for playback. The transcript is still available.', {
            type: 'error',
            duration: 6000
          });
        }
      }

      if (addedTotal > 0) {
        toast('Transcription complete.', { type: 'success' });
        notifyDone(activeTranscript || t,
          activeTranscript ? activeTranscript.segments.length : addedTotal, false);
      } else {
        toast('No speech recognized — check the recording and the chosen language.', {
          type: 'error',
          duration: 7000
        });
      }
    } catch (e) {
      const cancelled = fileCancelRequested || (e && e.name === 'AbortError');
      if (cancelled) {
        toast('Transcription cancelled.', { duration: 4500 });
      } else if (backendError) {
        toast('Whisper backend not running — start the server', { type: 'error', duration: 5000 });
      } else {
        toast('Could not process that file — ' + (e && e.message ? e.message : 'unsupported audio format?'), {
          type: 'error',
          duration: 7000
        });
      }
    } finally {
      try { if (ctx && typeof ctx.close === 'function') ctx.close(); } catch (e) { /* ignore */ }
      const task = fileTask;
      const wasRunning = !!(task && task.running);
      fileBusy = false;
      fileAbortController = null;
      fileCancelRequested = false;
      if (ui.fileBtn) ui.fileBtn.disabled = false;
      setProgress('');
      paintUndo();
      if (wasRunning && task.createdNew) {
        const target = findTranscript(task.transcriptId);
        if (target && !target.segments.length) {
          removeEmptyTranscript(task.transcriptId, task.previousId);
        }
      }
      if (wasRunning) finishFileTask();
    }
  }

  async function handleFileChosen(file) {
    if (!file) return;
    if (fileBusy) {
      toast('Wait for the current transcription to finish.');
      return;
    }
    if (live.recording) {
      toast('Stop the live recorder first.', { type: 'error' });
      return;
    }

    ensureNotifyPermission();
    const previousId = state.selectedId;
    const choice = await chooseFileAction(file.name || 'recording');
    if (!choice) return;
    let createdNew = false;
    if (choice === 'new' || !current()) {
      newTranscript();
      createdNew = true;
    }
    stageFileTranscription(file, createdNew, previousId);
  }

  function pickFile() {
    if (fileBusy) return;
    if (live.recording) { toast('Stop the live recorder first.', { type: 'error' }); return; }
    ui.fileInput.value = '';
    ui.fileInput.click();
  }

  // ---------------------------------------------------------------- export
  // One paragraph per speaker turn: collapse Whisper's line breaks.
  function cleanText(text) {
    return String(text == null ? '' : text).replace(/\s+/g, ' ').trim();
  }

  function buildWordRuns(text, rawWords) {
    const clean = String(text || '');
    const out = [];
    let cursor = 0;
    (rawWords || []).forEach(function (item) {
      const word = String(item && (item.text || item.word) || '').trim();
      if (!word) return;
      let from = clean.indexOf(word, cursor);
      if (from < 0) from = clean.indexOf(word);
      if (from < 0) return;
      const to = from + word.length;
      out.push({
        text: word,
        ts: Math.max(0, Math.round(Number(item.ts) || 0)),
        end: Math.max(0, Math.round(Number(item.end) || Number(item.ts) || 0)),
        from: from,
        to: to
      });
      cursor = to;
    });
    return out;
  }

  function toText(t) {
    const lines = [t.title || 'Untitled', fmtDate(t.created || Date.now()), ''];
    (t.segments || []).forEach(function (seg) {
      lines.push('[' + fmtRange(seg) + '] ' + (seg.speaker || 'Speaker 1') + ': ' + cleanText(seg.text));
    });
    return lines.join('\n') + '\n';
  }

  function toMarkdown(t) {
    const lines = ['# ' + (t.title || 'Untitled'), '', '_' + fmtDate(t.created || Date.now()) + '_', ''];
    (t.segments || []).forEach(function (seg) {
      lines.push('**' + (seg.speaker || 'Speaker 1') + '** `' + fmtRange(seg) + '` ' + cleanText(seg.text));
    });
    return lines.join('\n') + '\n';
  }

  function slugify(text) {
    return String(text || 'transcript').replace(/[^a-z0-9]+/gi, '-').replace(/^-+|-+$/g, '') || 'transcript';
  }

  function docxFilename(title) {
    const base = String(title || 'transcript').replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'transcript';
    return base + '.docx';
  }

  async function exportDocx() {
    const t = current();
    if (!t) return;
    try {
      const res = await fetch('/export/docx', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: t.title || 'Untitled',
          date: fmtDate(t.created || Date.now()),
          segments: (t.segments || []).map(function (seg) {
            return {
              speaker: seg.speaker || 'Speaker 1',
              time: fmtRange(seg),
              text: cleanText(seg.text)
            };
          })
        })
      });
      if (!res || !res.ok) throw new Error('HTTP ' + (res ? res.status : '?'));
      const blob = await res.blob();
      const a = document.createElement('a');
      const url = URL.createObjectURL(blob);
      a.href = url;
      a.download = docxFilename(t.title);
      document.body.appendChild(a);
      a.click();
      setTimeout(function () { URL.revokeObjectURL(url); a.remove(); }, 1000);
      toast('Word document exported.', { type: 'success' });
    } catch (e) {
      toast('Could not create the .docx file.', { type: 'error' });
    }
  }

  function downloadText(text, filename, mime) {
    const blob = new Blob([text], { type: mime });
    const a = document.createElement('a');
    const url = URL.createObjectURL(blob);
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(url); a.remove(); }, 1000);
  }

  function copyText(text, message) {
    const ok = function () { toast(message || 'Copied to clipboard.', { type: 'success' }); };
    const fallback = function () {
      const ta = el('textarea', { style: { position: 'fixed', left: '-9999px', top: '0', opacity: '0' } });
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      let copied = false;
      try { copied = document.execCommand('copy'); } catch (e) { copied = false; }
      ta.remove();
      toast(copied ? (message || 'Copied to clipboard.') : 'Copy failed — select the text manually.', { type: copied ? 'success' : 'error' });
    };
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      navigator.clipboard.writeText(text).then(ok).catch(fallback);
    } else {
      fallback();
    }
  }

  // ---------------------------------------------------------------- AI assistant
  function aiModelName() {
    return String(state.aiModel || '').trim() || AI_DEFAULT_MODEL;
  }

  function languageLabel(code) {
    if (!code || code === 'auto') return 'Auto-detect';
    for (let i = 0; i < LANGUAGES.length; i++) {
      if (LANGUAGES[i].code === code) return LANGUAGES[i].name;
    }
    return code;
  }

  async function refreshInputDevices() {
    const sel = ui.inputDevice;
    const media = navigator.mediaDevices;
    if (!sel || !media || typeof media.enumerateDevices !== 'function') return;
    let devices = [];
    try { devices = await media.enumerateDevices(); } catch (e) { return; }
    const inputs = devices.filter(function (d) { return d.kind === 'audioinput'; });
    const current = state.inputDevice || '';
    sel.innerHTML = '';
    sel.appendChild(new Option('Default input', ''));
    inputs.forEach(function (d, i) {
      sel.appendChild(new Option(d.label || ('Audio input ' + (i + 1)), d.deviceId));
    });
    sel.value = inputs.some(function (d) { return d.deviceId === current; }) ? current : '';
    state.inputDevice = sel.value;
  }

  async function unlockInputDevices() {
    if (inputDeviceLabels || !navigator.mediaDevices) return;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      stream.getTracks().forEach(function (track) { track.stop(); });
      inputDeviceLabels = true;
    } catch (e) { /* permission denied */ }
    refreshInputDevices();
  }

  function aiTranscriptText(t) {
    return (t.segments || []).map(function (seg) {
      return '[' + fmtRange(seg) + '] ' + (seg.speaker || 'Speaker 1') + ': ' + (seg.text || '');
    }).join('\n');
  }

  function setAiStatus(text, mode) {
    if (ui.aiStatus) {
      ui.aiStatus.textContent = text;
      ui.aiStatus.className = 'ai-status' + (mode ? ' ' + mode : '');
    }
    if (ui.aiDot) ui.aiDot.className = 'ai-dot' + (mode ? ' ' + mode : '');
  }

  function setAiUsed(model) {
    if (ui.aiUsed) ui.aiUsed.textContent = model ? 'model: ' + model : '';
  }

  function setAiContext(text) {
    if (ui.aiContext) ui.aiContext.textContent = text || '';
  }

  function paintAiOpen() {
    if (ui.aiCard) ui.aiCard.classList.add('open');
    if (ui.aiBody) ui.aiBody.hidden = false;
  }

  function snapshotTranscript(t) {
    return {
      id: t.id,
      title: t.title || 'Untitled',
      segments: JSON.parse(JSON.stringify(t.segments || []))
    };
  }

  function pushUndo(t, label) {
    if (!t) return;
    const snapshot = snapshotTranscript(t);
    const top = undoStack[undoStack.length - 1];
    if (top && top.transcriptId === t.id &&
        JSON.stringify(top.before.segments) === JSON.stringify(snapshot.segments)) {
      return;
    }
    undoStack.push({
      transcriptId: t.id,
      before: snapshot,
      label: label || 'change',
      at: Date.now()
    });
    if (undoStack.length > 50) undoStack.shift();
    paintUndo();
  }

  function paintUndo() {
    if (!ui.undoBtn) return;
    const ready = undoStack.length > 0 && !editing && !fileBusy && !live.recording && !diarizeBusy;
    ui.undoBtn.disabled = !ready;
    if (undoStack.length) {
      ui.undoBtn.title = 'Undo ' + undoStack[undoStack.length - 1].label;
    } else {
      ui.undoBtn.title = 'Nothing to undo';
    }
  }

  function undoLast() {
    if (!undoStack.length || editing || fileBusy || live.recording) return;
    const entry = undoStack.pop();
    if (entry.kind === 'speakers') {
      state.speakers = entry.speakersBefore.slice();
      state.activeSpeaker = entry.activeBefore;
      entry.transcripts.forEach(function (snapshot) {
        const restored = findTranscript(snapshot.id);
        if (!restored) return;
        restored.title = snapshot.title;
        restored.segments = JSON.parse(JSON.stringify(snapshot.segments));
        restored.updated = Date.now();
      });
      saveNow();
      renderAll();
      paintUndo();
      toast('Undid renaming a speaker.', { type: 'success', duration: 3000 });
      return;
    }
    const t = findTranscript(entry.transcriptId);
    if (!t) {
      paintUndo();
      toast('That transcript no longer exists.', { type: 'error' });
      return;
    }
    if (state.selectedId !== t.id) {
      if (fileTask && !fileTask.running) discardFileTask(true);
      state.selectedId = t.id;
    }
    t.title = entry.before.title;
    t.segments = JSON.parse(JSON.stringify(entry.before.segments));
    t.updated = Date.now();
    saveNow();
    renderAll();
    paintUndo();
    toast('Undid ' + entry.label + '.', { type: 'success', duration: 3000 });
  }

  function paintWorkspaceTabs() {
    const ai = state.wsTab === 'ai';
    if (ui.wsViewTranscript) ui.wsViewTranscript.hidden = ai;
    if (ui.wsViewAi) ui.wsViewAi.hidden = !ai;
    if (ui.wsTabTranscript) {
      ui.wsTabTranscript.classList.toggle('active', !ai);
      ui.wsTabTranscript.setAttribute('aria-selected', ai ? 'false' : 'true');
    }
    if (ui.wsTabAi) {
      ui.wsTabAi.classList.toggle('active', ai);
      ui.wsTabAi.setAttribute('aria-selected', ai ? 'true' : 'false');
    }
    if (ui.ws) ui.ws.classList.toggle('ai-tab', ai);
  }

  function paintRailWidth() {
    const width = Math.max(240, Math.min(480, Math.round(Number(state.railWidth) || 320)));
    if (ui.wsViewTranscript) {
      ui.wsViewTranscript.style.setProperty('--rail-width', width + 'px');
    }
    if (ui.railWidthBtn) {
      ui.railWidthBtn.title = width >= 360
        ? 'Use a narrower controls column'
        : 'Use a wider controls column';
      ui.railWidthBtn.setAttribute('aria-pressed', width >= 360 ? 'true' : 'false');
    }
  }

  function toggleRailWidth() {
    state.railWidth = (Number(state.railWidth) || 320) >= 360 ? 280 : 420;
    paintRailWidth();
    saveNow();
  }

  function beginRailResize(e) {
    if (!ui.railResizer) return;
    if (window.matchMedia && window.matchMedia('(max-width: 900px)').matches) return;
    e.preventDefault();
    const startX = e.clientX;
    const startWidth = Math.max(240, Math.min(480, Number(state.railWidth) || 320));
    const target = ui.railResizer;
    try { target.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
    document.body.classList.add('resizing-rail');

    const move = function (ev) {
      state.railWidth = Math.max(240, Math.min(480, Math.round(startWidth + ev.clientX - startX)));
      paintRailWidth();
    };
    const up = function () {
      document.body.classList.remove('resizing-rail');
      target.removeEventListener('pointermove', move);
      target.removeEventListener('pointerup', up);
      target.removeEventListener('pointercancel', up);
      saveNow();
    };
    target.addEventListener('pointermove', move);
    target.addEventListener('pointerup', up);
    target.addEventListener('pointercancel', up);
  }

  function setWorkspaceTab(tab) {
    state.wsTab = tab === 'ai' ? 'ai' : 'transcript';
    paintWorkspaceTabs();
    save();
    if (state.wsTab === 'ai' && ui.wsViewAi) ui.wsViewAi.scrollTop = 0;
    if (state.wsTab === 'transcript' && playback.tid && ui.playbackAudio) {
      playback.activeIndex = -1;
      clearPlaybackWindow();
      setTimeout(function () {
        const ms = ui.playbackAudio.currentTime * 1000;
        highlightPlayback(ms, true, true);
        highlightPlaybackWindow(ms, ui.playbackAudio.paused ? 'block' : 'trailing');
      }, 60);
    }
  }

  function revealAiResults() {
    if (state.wsTab !== 'ai' || !ui.aiResults) return;
    setTimeout(function () {
      ui.aiResults.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 250);
  }

  function setAiReply(text, html) {
    aiReply = String(text || '').trim();
    if (!aiReply) setAiContext('');
    if (ui.aiOutput) {
      if (html) {
        ui.aiOutput.innerHTML = html;
        ui.aiOutput.classList.add('report');
      } else {
        ui.aiOutput.textContent = aiReply || 'Run an action or ask a question — results appear here.';
        ui.aiOutput.classList.remove('report');
      }
      ui.aiOutput.classList.toggle('empty', !aiReply);
      ui.aiOutput.classList.toggle('thematic', /^# Thematic analysis/.test(aiReply));
    }
    setAiControls();
  }

  function setAiControls() {
    [ui.aiSummarize, ui.aiActionItems, ui.aiCategorize, ui.aiThematic, ui.aiAsk].forEach(function (btn) {
      if (btn) btn.disabled = aiBusy;
    });
    if (ui.aiCopy) ui.aiCopy.disabled = aiBusy || !aiReply;
    if (ui.aiInsert) ui.aiInsert.disabled = aiBusy || !aiReply;
    if (ui.aiDownload) ui.aiDownload.disabled = aiBusy || !aiReply;
    if (ui.aiScope) ui.aiScope.disabled = aiBusy;
  }

  async function ollamaChat(model, system, user, extra) {
    const payload = {
      model: model,
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: user }
      ],
      stream: false
    };
    if (extra) {
      if (extra.format) payload.format = extra.format;
      if (extra.options) payload.options = extra.options;
    }
    let res;
    try {
      res = await fetch('/ollama/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        signal: aiAbortController ? aiAbortController.signal : undefined
      });
    } catch (e) {
      if (e && e.name === 'AbortError') throw e;
      const err = new Error('network');
      err.network = true;
      throw err;
    }
    if (!res || !res.ok) {
      const err = new Error('HTTP ' + (res ? res.status : '?'));
      err.status = res ? res.status : 0;
      throw err;
    }
    let data;
    try {
      data = await res.json();
    } catch (e) {
      throw new Error('Ollama returned invalid JSON');
    }
    const content = data && data.message && typeof data.message.content === 'string'
      ? data.message.content
      : '';
    if (!content.trim()) throw new Error('Ollama returned an empty reply');
    return content;
  }

  function reportAiFailure(error) {
    const status = error && error.status;
    if ((error && error.network) || status === 502 || status === 503) {
      setAiStatus(AI_DOWN_MESSAGE, 'bad');
      toast(AI_DOWN_MESSAGE, { type: 'error', duration: 6000 });
      return;
    }
    const detail = error && error.message ? error.message : 'request failed';
    setAiStatus('error — ' + detail, 'bad');
    toast('AI request failed: ' + detail, { type: 'error', duration: 5000 });
  }

  async function runAi(kind) {
    if (aiBusy) return;
    const t = current();
    if (!t) return;

    const transcript = aiTranscriptText(t);
    if (!transcript.trim()) {
      toast('Nothing to send yet.');
      return;
    }

    let question = '';
    if (kind === 'ask') {
      question = ui.aiPrompt ? ui.aiPrompt.value.trim() : '';
      if (!question) {
        toast('Type a question first.');
        if (ui.aiPrompt) ui.aiPrompt.focus();
        return;
      }
    }

    const model = aiModelName();
    state.aiModel = model;
    if (ui.aiModel) ui.aiModel.value = model;
    save();

    const system = AI_PROMPTS[kind] || AI_PROMPTS.ask;
    const user = kind === 'ask'
      ? 'Question: ' + question + '\n\nTranscript:\n' + transcript
      : 'Transcript:\n' + transcript;

    aiBusy = true;
    setAiControls();
    setAiStatus('working…', 'busy');
    setAiUsed(model);

    try {
      const reply = await ollamaChat(model, system, user);
      aiDownloadName = t ? slugify(t.title) + '-' + kind : '';
      setAiReply(reply);
      setAiContext('For “' + (t.title || 'Untitled') + '”');
      revealAiResults();
      setAiStatus('Ready');
      toast('Reply ready.', { type: 'success' });
    } catch (e) {
      reportAiFailure(e);
    } finally {
      aiBusy = false;
      setAiControls();
    }
  }

  function chunkTranscript(t, maxChars) {
    const chunks = [];
    let current = '';
    (t.segments || []).forEach(function (seg) {
      const line = '[' + fmtRange(seg) + '] ' + (seg.speaker || 'Speaker 1') + ': ' + (seg.text || '');
      if (current && current.length + line.length + 1 > maxChars) {
        chunks.push(current);
        current = '';
      }
      current += (current ? '\n' : '') + line;
    });
    if (current.trim()) chunks.push(current);
    return chunks;
  }

  function parseJsonLoose(text, key) {
    let s = String(text || '').trim();
    s = s.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim();
    try { return JSON.parse(s); } catch (e) { /* try trimming */ }
    const starts = [s.indexOf('{'), s.indexOf('[')].filter(function (i) { return i >= 0; });
    if (!starts.length) throw new Error('model returned no JSON');
    const start = Math.min.apply(null, starts);
    const end = Math.max(s.lastIndexOf('}'), s.lastIndexOf(']'));
    if (end > start) {
      try { return JSON.parse(s.slice(start, end + 1)); } catch (e) { /* salvage below */ }
    }
    return salvageJsonArray(s.slice(start), key);
  }

  /* Recover all complete objects from a JSON array that the model stopped
     writing halfway through. This turns a truncated "codes"/"themes" array
     into a usable partial result instead of failing the whole analysis. */
  function salvageJsonArray(source, key) {
    const keys = key ? [key] : ['codes', 'themes', 'merge'];
    for (let k = 0; k < keys.length; k++) {
      const name = keys[k];
      let arrayStart = -1;
      if (source.charAt(0) === '[') {
        arrayStart = 0;
      } else {
        const marker = source.indexOf('"' + name + '"');
        if (marker >= 0) {
          const bracket = source.indexOf('[', marker);
          if (bracket >= 0) arrayStart = bracket;
        }
      }
      if (arrayStart < 0) continue;

      const items = [];
      let inString = false;
      let escaped = false;
      let depth = 0;
      let itemStart = -1;
      for (let i = arrayStart + 1; i < source.length; i++) {
        const ch = source.charAt(i);
        if (inString) {
          if (escaped) escaped = false;
          else if (ch === '\\') escaped = true;
          else if (ch === '"') inString = false;
          continue;
        }
        if (ch === '"') {
          inString = true;
          continue;
        }
        if (ch === '{' || ch === '[') {
          if (depth === 0 && ch === '{') itemStart = i;
          depth++;
          continue;
        }
        if (ch === '}' || ch === ']') {
          if (ch === ']' && depth === 0) break;
          depth--;
          if (depth === 0 && ch === '}' && itemStart >= 0) {
            items.push(source.slice(itemStart, i + 1));
            itemStart = -1;
          }
        }
      }
      if (!items.length) continue;
      const repaired = source.charAt(0) === '['
        ? '[' + items.join(',') + ']'
        : '{"' + name + '":[' + items.join(',') + ']}';
      try { return JSON.parse(repaired); } catch (e) { /* try next key */ }
    }
    throw new Error('model returned incomplete JSON');
  }

  function codeKey(label) {
    return normalizedText(label);
  }

  function shortTitle(text) {
    const s = String(text || 'Untitled');
    return s.length > 36 ? s.slice(0, 35) + '…' : s;
  }

  function paintAiScope() {
    const count = state.transcripts.filter(function (t) {
      return (t.segments || []).some(function (s) { return String(s.text || '').trim(); });
    }).length;
    if (ui.aiScope) {
      const all = ui.aiScope.querySelector('option[value="all"]');
      if (all) all.textContent = 'All recordings (' + count + ')';
      ui.aiScope.value = state.aiScope === 'all' ? 'all' : 'current';
      ui.aiScope.disabled = aiBusy;
    }
    if (ui.aiThematic) {
      ui.aiThematic.title = state.aiScope === 'all'
        ? 'Chunked open coding across all recordings, with quotes grouped by recording'
        : 'Chunked open coding and candidate themes for this recording';
    }
  }

  function thematicSources(scope) {
    let list;
    if (scope === 'all') list = state.transcripts.slice();
    else {
      const t = current();
      list = t ? [t] : [];
    }
    list = list.filter(function (t) {
      return (t.segments || []).some(function (s) { return String(s.text || '').trim(); });
    });
    const counts = {};
    list.forEach(function (t) {
      const name = String(t.title || 'Untitled').trim() || 'Untitled';
      counts[name] = (counts[name] || 0) + 1;
    });
    const seen = {};
    return list.map(function (t) {
      const name = String(t.title || 'Untitled').trim() || 'Untitled';
      seen[name] = (seen[name] || 0) + 1;
      return {
        id: t.id,
        title: counts[name] > 1 ? name + ' (' + seen[name] + ')' : name,
        t: t
      };
    });
  }

  function thematicCodingPrompt(title, chunk, index, total, compact) {
    return 'Recording: ' + (title || 'Untitled') + '\n' +
      'Chunk ' + index + '/' + total + '.\n\n' +
      'Return JSON exactly in this shape:\n' +
      '{"codes":[{"code":"short label","definition":"one sentence","quotes":' +
      '[{"timestamp":"00:01:23","speaker":"Speaker 1","text":"exact quote"}]}]}\n\n' +
      'Rules:\n' +
      '- Identify ' + (compact ? '3-5' : '4-8') + ' distinct codes for this chunk.\n' +
      '- Give ' + (compact ? '1' : '1-2') + ' exact quote' + (compact ? '' : 's') +
      ' per code, copied from the transcript.\n' +
      '- Copy the speaker and timestamp from the line; use "" if missing.\n' +
      '- Use the transcript language. Do not summarize the whole interview.\n' +
      '- Keep the JSON compact and do not repeat codes or quotes.\n' +
      (compact ? '- This is a retry: return a short, complete JSON object.\n' : '') +
      '- If nothing is codeable, return {"codes":[]}.\n' +
      '\nTRANSCRIPT CHUNK:\n' + chunk;
  }

  function thematicThemePrompt(label, codebookText, compact) {
    return 'Project: ' + (label || 'Untitled') + '\n\n' +
      'CODEBOOK:\n' + codebookText + '\n\n' +
      'Group these codes into ' + (compact ? '2-4' : '3-6') +
      ' candidate themes for the project. Return JSON exactly in this shape:\n' +
      '{"themes":[{"theme":"theme label","description":"one or two sentences",' +
      '"codes":["exact code label"],"evidence":[{"timestamp":"00:01:23",' +
      '"speaker":"Speaker 1","text":"exact quote from the codebook"}]}]}\n\n' +
      'Rules:\n' +
      '- Use the transcript language.\n' +
      '- Use only code labels from the codebook.\n' +
      '- Use only quotes that appear in the codebook; never invent quotes.\n' +
      '- Give at most ' + (compact ? '2' : '3') + ' evidence quotes per theme.\n' +
      '- Themes should work across all recordings in the codebook.\n' +
      (compact ? '- This is a retry: return a short, complete JSON object.\n' : '') +
      '- No markdown, only JSON.';
  }

  function thematicMergePrompt(codebook) {
    const lines = Array.from(codebook.values()).map(function (entry, index) {
      return (index + 1) + '. "' + entry.code + '" — ' + (entry.definition || 'no definition');
    }).join('\n');
    return 'CODEBOOK:\n' + lines + '\n\n' +
      'Merge only codes that clearly mean the same thing. Return JSON exactly in this shape:\n' +
      '{"merge":[{"keep":"exact code label","merge":["exact code label"]}]}\n\n' +
      'Rules:\n' +
      '- Use exact code labels from the codebook.\n' +
      '- Each label may appear at most once.\n' +
      '- Merge only near-synonyms (for example "funding problems" and "funding challenges").\n' +
      '- Do not merge codes that are merely related, and never merge a specific code into a broad theme.\n' +
      '- Omit codes that should stay on their own.\n' +
      '- No markdown, only JSON.';
  }

  function pushQuote(entry, quote) {
    const text = String(quote.text || '').trim();
    if (!text) return;
    const duplicate = entry.quotes.some(function (q) {
      return q.transcriptId === quote.transcriptId &&
        normalizedText(q.text) === normalizedText(text);
    });
    if (duplicate) return;
    entry.quotes.push({
      text: text,
      speaker: String(quote.speaker || '').trim(),
      timestamp: String(quote.timestamp || '').trim(),
      transcriptId: String(quote.transcriptId || ''),
      transcriptTitle: String(quote.transcriptTitle || '')
    });
  }

  function collectThematicCodes(data, map, source) {
    const list = Array.isArray(data) ? data : (data && Array.isArray(data.codes) ? data.codes : []);
    list.forEach(function (item) {
      const label = String(item && (item.code || item.label) || '').trim();
      if (!label) return;
      const key = codeKey(label);
      let entry = map.get(key);
      if (!entry) {
        entry = { code: label, definition: '', quotes: [], recordings: new Map() };
        map.set(key, entry);
      }
      if (source && source.id) entry.recordings.set(source.id, source.title);
      const definition = String(item.definition || item.description || '').trim();
      if (definition && !entry.definition) entry.definition = definition;
      const quotes = Array.isArray(item.quotes) ? item.quotes : [];
      quotes.forEach(function (q) {
        pushQuote(entry, {
          text: String(q && (q.text || q.quote) || ''),
          speaker: String(q && q.speaker || ''),
          timestamp: String(q && (q.timestamp || q.time) || ''),
          transcriptId: source ? source.id : '',
          transcriptTitle: source ? source.title : ''
        });
      });
    });
  }

  function normalizedText(value) {
    return String(value || '').toLowerCase().normalize('NFC')
      .replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  }

  function findQuoteSource(quote, sources, preferId) {
    const words = normalizedText(quote).split(/\s+/).filter(Boolean).slice(0, 8);
    const probe = words.join(' ');
    if (probe.length < 10) return null;
    const list = (Array.isArray(sources) ? sources.slice() : [sources]).filter(Boolean);
    if (preferId) {
      list.sort(function (a, b) {
        const av = a.id === preferId ? 0 : 1;
        const bv = b.id === preferId ? 0 : 1;
        return av - bv;
      });
    }
    for (let s = 0; s < list.length; s++) {
      const source = list[s];
      const t = source.t || source;
      const segments = t.segments || [];
      for (let i = 0; i < segments.length; i++) {
        if (normalizedText(segments[i].text).indexOf(probe) >= 0) {
          return {
            transcriptId: source.id || t.id || '',
            transcriptTitle: source.title || t.title || '',
            speaker: segments[i].speaker || 'Speaker 1',
            timestamp: fmtRange(segments[i])
          };
        }
      }
    }
    return null;
  }

  function labelTokens(label) {
    const stop = {
      the: 1, and: 1, of: 1, in: 1, to: 1, for: 1, a: 1, an: 1, with: 1,
      on: 1, at: 1, by: 1, from: 1, or: 1,
      challenge: 1, challenges: 1, issue: 1, issues: 1, need: 1, needs: 1,
      activity: 1, activities: 1, support: 1, supports: 1, strategy: 1,
      strategies: 1, factor: 1, factors: 1, experience: 1, experiences: 1,
      community: 1, general: 1, other: 1, various: 1
    };
    return normalizedText(label).split(/\s+/).filter(function (token) {
      return token && !stop[token];
    });
  }

  function codeLabelsRelated(a, b) {
    const left = labelTokens(a);
    const right = labelTokens(b);
    if (!left.length || !right.length) return normalizedText(a) === normalizedText(b);
    const set = new Set(right);
    return left.some(function (token) {
      if (set.has(token)) return true;
      return token.length > 4 && right.some(function (other) {
        return other.length > 4 && (other.indexOf(token) === 0 || token.indexOf(other) === 0);
      });
    });
  }

  function mergeCodebook(codebook, data) {
    const groups = Array.isArray(data) ? data : (data && Array.isArray(data.merge) ? data.merge : []);
    if (!groups.length) return 0;
    let merged = 0;
    const byLabel = new Map();
    codebook.forEach(function (entry) {
      byLabel.set(entry.code.trim().toLowerCase(), entry);
    });
    groups.forEach(function (group) {
      const keep = String(group && (group.keep || group.into) || '').trim().toLowerCase();
      const target = byLabel.get(keep);
      if (!target || !codebook.has(codeKey(target.code))) return;
      const labels = Array.isArray(group.merge) ? group.merge
        : (Array.isArray(group.codes) ? group.codes : []);
      labels.forEach(function (label) {
        const entry = byLabel.get(String(label || '').trim().toLowerCase());
        if (!entry || entry === target || !codebook.has(codeKey(entry.code))) return;
        if (!codeLabelsRelated(target.code, entry.code)) return;
        entry.quotes.forEach(function (q) { pushQuote(target, q); });
        entry.recordings.forEach(function (title, id) { target.recordings.set(id, title); });
        if (!target.definition && entry.definition) target.definition = entry.definition;
        codebook.delete(codeKey(entry.code));
        byLabel.delete(entry.code.trim().toLowerCase());
        merged++;
      });
    });
    return merged;
  }

  function quoteLine(q, sources) {
    const src = findQuoteSource(q.text, sources, q.transcriptId);
    const mark = src ? '✓' : '⚠';
    const meta = src
      ? [src.speaker, src.timestamp].filter(Boolean).join(' · ')
      : [q.speaker, q.timestamp].filter(Boolean).join(' · ');
    return '  - ' + mark + ' “' + q.text + '”' + (meta ? ' — ' + meta : '');
  }

  function renderThematic(sources, themes, codebook, chunkCount) {
    const list = Array.isArray(sources) ? sources : [sources];
    const multi = list.length > 1;
    const heading = multi ? list.length + ' recordings' : (list[0] ? list[0].title : 'Untitled');
    const out = [];
    out.push('# Thematic analysis — ' + heading);
    out.push('');
    out.push('_Generated locally with ' + aiModelName() + ' · ' +
      new Date().toLocaleDateString() + ' · ' + list.length + ' recording' +
      (list.length === 1 ? '' : 's') + ' · ' + chunkCount + ' transcript chunk' +
      (chunkCount === 1 ? '' : 's') + '._');
    out.push('');
    if (multi) {
      out.push('**Recordings:** ' + list.map(function (source) { return source.title; }).join(' · '));
      out.push('');
    }
    out.push('## Candidate themes');
    if (!themes.length) {
      out.push('_No themes were returned; see the codebook below._');
    } else {
      themes.forEach(function (theme, index) {
        const name = String(theme.theme || theme.title || ('Theme ' + (index + 1))).trim();
        out.push('### ' + (index + 1) + '. ' + name);
        if (theme.description) out.push(String(theme.description));
        const codes = Array.isArray(theme.codes) ? theme.codes : [];
        if (codes.length) out.push('- **Codes:** ' + codes.join(', '));
        const evidence = Array.isArray(theme.evidence) ? theme.evidence : [];
        if (evidence.length) {
          out.push('- **Evidence:**');
          const seen = {};
          evidence.forEach(function (e) {
            const text = String(e.text || e.quote || '').trim();
            if (!text) return;
            const key = normalizedText(text);
            if (seen[key]) return;
            seen[key] = true;
            const src = findQuoteSource(text, list);
            const mark = src ? '✓' : '⚠';
            const meta = [];
            if (src) {
              meta.push(src.transcriptTitle, src.speaker, src.timestamp);
            } else {
              if (e.transcript) meta.push(String(e.transcript));
              meta.push(e.speaker, e.timestamp);
            }
            const clean = meta.filter(Boolean).join(' · ');
            out.push('  - ' + mark + ' “' + text + '”' + (clean ? ' — ' + clean : ''));
          });
        }
        out.push('');
      });
    }
    out.push('## Codebook (' + countLabel(codebook.size, 'code', 'codes') + ')');
    Array.from(codebook.values()).forEach(function (entry, index) {
      out.push('### ' + (index + 1) + '. ' + entry.code);
      out.push(entry.definition || '_No definition._');
      const groups = list.map(function (source) {
        const quotes = entry.quotes.filter(function (q) { return q.transcriptId === source.id; });
        return { source: source, quotes: quotes };
      }).filter(function (group) {
        return group.quotes.length || (entry.recordings && entry.recordings.has(group.source.id));
      });
      if (multi && groups.length) {
        const coverage = groups.map(function (group) {
          const count = group.quotes.length;
          return group.source.title + ' (' + count + (count === 1 ? ' quote' : ' quotes') + ')';
        }).join(' · ');
        out.push('**Recordings:** ' + coverage);
      }
      if (!entry.quotes.length) {
        out.push('_No quotes were extracted for this code._');
      } else if (multi) {
        groups.forEach(function (group) {
          if (!group.quotes.length) return;
          out.push('- **' + group.source.title + '**');
          group.quotes.forEach(function (q) {
            out.push(quoteLine(q, list));
          });
        });
      } else {
        entry.quotes.forEach(function (q) {
          out.push(quoteLine(q, list));
        });
      }
      out.push('');
    });
    out.push('## Method notes');
    out.push('- ✓ = quote matched in the transcript' + (multi ? ' named beside it' : '') +
      '; ⚠ = verify the wording against the source.');
    out.push('- LLM codes and themes are drafts for researcher review, not final analytic findings.');
    return out.join('\n');
  }

  function escapeHtml(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (ch) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch];
    });
  }

  function formatDuration(seconds) {
    const total = Math.max(0, Math.round(Number(seconds) || 0));
    if (total < 60) return total + 's';
    const minutes = Math.floor(total / 60);
    const rest = total % 60;
    return minutes + 'm' + (rest ? ' ' + rest + 's' : '');
  }

  function countLabel(count, one, many) {
    return count + ' ' + (count === 1 ? one : many);
  }

  function renderThematicHtml(sources, themes, codebook, chunkCount, elapsedSeconds) {
    const list = Array.isArray(sources) ? sources : [sources];
    const multi = list.length > 1;
    const out = [];
    out.push('<div class="ai-report">');
    out.push('<div class="ai-report-stats">');
    out.push('<div class="ai-stat"><b>' + list.length + '</b><span>recording' +
      (list.length === 1 ? '' : 's') + '</span></div>');
    out.push('<div class="ai-stat"><b>' + codebook.size + '</b><span>' + (codebook.size === 1 ? 'code' : 'codes') + '</span></div>');
    out.push('<div class="ai-stat"><b>' + themes.length + '</b><span>' + (themes.length === 1 ? 'theme' : 'themes') + '</span></div>');
    out.push('<div class="ai-stat"><b>' + formatDuration(elapsedSeconds) + '</b><span>run time</span></div>');
    out.push('</div>');
    out.push('<p class="ai-report-recordings"><b>' + (multi ? 'Recordings:' : 'Recording:') + '</b> ' +
      list.map(function (source) { return escapeHtml(source.title); }).join(' · ') + '</p>');

    out.push('<section class="ai-report-section">');
    out.push('<h3>Candidate themes <span>' + themes.length + '</span></h3>');
    if (!themes.length) {
      out.push('<p class="ai-report-empty">No themes were returned. The codebook is below.</p>');
    } else {
      themes.forEach(function (theme, index) {
        const name = String(theme.theme || theme.title || ('Theme ' + (index + 1))).trim();
        out.push('<article class="ai-theme">');
        out.push('<h4>' + (index + 1) + '. ' + escapeHtml(name) + '</h4>');
        if (theme.description) out.push('<p>' + escapeHtml(theme.description) + '</p>');
        const codes = Array.isArray(theme.codes) ? theme.codes : [];
        if (codes.length) {
          out.push('<div class="ai-theme-codes">');
          codes.forEach(function (code) {
            out.push('<span>' + escapeHtml(code) + '</span>');
          });
          out.push('</div>');
        }
        const evidence = Array.isArray(theme.evidence) ? theme.evidence : [];
        if (evidence.length) {
          out.push('<ul class="ai-evidence">');
          const seen = {};
          evidence.forEach(function (e) {
            const text = String(e.text || e.quote || '').trim();
            if (!text) return;
            const key = normalizedText(text);
            if (seen[key]) return;
            seen[key] = true;
            const src = findQuoteSource(text, list);
            const meta = src
              ? [src.transcriptTitle, src.speaker, src.timestamp]
              : [e.transcript, e.speaker, e.timestamp];
            out.push('<li><span class="ai-check ' + (src ? 'ok' : 'warn') + '">' +
              (src ? '✓' : '⚠') + '</span><p class="ai-quote">“' + escapeHtml(text) +
              '”</p><cite>' + escapeHtml(meta.filter(Boolean).join(' · ')) + '</cite></li>');
          });
          out.push('</ul>');
        }
        out.push('</article>');
      });
    }
    out.push('</section>');

    out.push('<section class="ai-report-section">');
    out.push('<h3>Codebook <span>' + codebook.size + ' codes</span></h3>');
    Array.from(codebook.values()).forEach(function (entry) {
      out.push('<article class="ai-code">');
      out.push('<h4>' + escapeHtml(entry.code) + '</h4>');
      out.push('<p class="ai-code-def">' + escapeHtml(entry.definition || 'No definition.') + '</p>');
      const groups = list.map(function (source) {
        return {
          source: source,
          quotes: entry.quotes.filter(function (q) { return q.transcriptId === source.id; })
        };
      }).filter(function (group) {
        return group.quotes.length || (entry.recordings && entry.recordings.has(group.source.id));
      });
      if (multi && groups.length) {
        out.push('<p class="ai-code-meta">' + groups.map(function (group) {
          return escapeHtml(group.source.title) + ' (' + group.quotes.length + ')';
        }).join(' · ') + '</p>');
      }
      if (!entry.quotes.length) {
        out.push('<p class="ai-code-meta">No quotes were extracted for this code.</p>');
      } else {
        const renderQuote = function (q, withTitle) {
          const src = findQuoteSource(q.text, list, q.transcriptId);
          const meta = src
            ? [src.speaker, src.timestamp]
            : [q.speaker, q.timestamp];
          out.push('<li><span class="ai-check ' + (src ? 'ok' : 'warn') + '">' +
            (src ? '✓' : '⚠') + '</span><span class="ai-quote">“' + escapeHtml(q.text) +
            '”</span><cite>' + escapeHtml(meta.filter(Boolean).join(' · ')) + '</cite></li>');
        };
        if (multi) {
          groups.forEach(function (group) {
            if (!group.quotes.length) return;
            out.push('<div class="ai-code-recording"><h5>' + escapeHtml(group.source.title) + '</h5><ul>');
            group.quotes.forEach(function (q) { renderQuote(q, true); });
            out.push('</ul></div>');
          });
        } else {
          out.push('<ul>');
          entry.quotes.forEach(function (q) { renderQuote(q, false); });
          out.push('</ul>');
        }
      }
      out.push('</article>');
    });
    out.push('</section>');

    out.push('<p class="ai-report-note">✓ quote matched the named recording. ⚠ verify the wording. ' +
      'LLM codes and themes are drafts for researcher review, not final findings.</p>');
    out.push('</div>');
    return out.join('');
  }

  const THEMATIC_PHASES = ['code', 'merge', 'themes', 'report'];

  function markThematicStep(step) {
    if (!ui.aiProgressSteps) return;
    const active = THEMATIC_PHASES.indexOf(step);
    Array.from(ui.aiProgressSteps.children).forEach(function (node) {
      const own = THEMATIC_PHASES.indexOf(node.getAttribute('data-step'));
      const skipped = node.classList.contains('is-skipped');
      node.classList.toggle('is-active', own === active);
      node.classList.toggle('is-done', own < active && !skipped);
    });
  }

  function updateThematicEta() {
    if (!aiRun || !ui.aiProgressTime) return;
    const avg = aiRun.durations.length
      ? aiRun.durations.reduce(function (sum, value) { return sum + value; }, 0) / aiRun.durations.length
      : 12;
    const remainingCalls = Math.max(0, aiRun.totalCalls - aiRun.doneCalls);
    const remaining = remainingCalls * avg * 1.15;
    ui.aiProgressTime.textContent = remainingCalls > 0
      ? 'about ' + formatDuration(Math.max(5, remaining)) + ' left'
      : 'finishing…';
  }

  function updateThematicClock() {
    if (!aiRun) return;
    if (ui.aiProgressElapsed) {
      ui.aiProgressElapsed.textContent =
        formatDuration((Date.now() - aiRun.startedAt) / 1000) + ' elapsed';
    }
    updateThematicEta();
  }

  function updateThematicProgress(label, detail, percent) {
    if (!aiRun) return;
    if (ui.aiProgressStep) ui.aiProgressStep.textContent = label;
    if (ui.aiProgressDetail) ui.aiProgressDetail.textContent = detail;
    if (ui.aiProgressFill) {
      ui.aiProgressFill.style.width = Math.max(0, Math.min(100, percent || 0)) + '%';
    }
    if (ui.aiProgressElapsed) {
      ui.aiProgressElapsed.textContent =
        formatDuration((Date.now() - aiRun.startedAt) / 1000) + ' elapsed';
    }
    updateThematicEta();
  }

  function startThematicProgress(totalChunks, sources) {
    aiRun = {
      startedAt: Date.now(),
      totalChunks: totalChunks,
      doneChunks: 0,
      totalCalls: totalChunks + 2,
      doneCalls: 0,
      durations: [],
      phase: 'code',
      skippedMerge: false
    };
    if (ui.aiProgress) {
      ui.aiProgress.hidden = false;
      setTimeout(function () {
        if (ui.aiProgress && !ui.aiProgress.hidden) {
          ui.aiProgress.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
      }, 60);
    }
    if (ui.aiCancel) {
      ui.aiCancel.disabled = false;
      ui.aiCancel.textContent = 'Cancel';
    }
    if (ui.aiProgressFill) ui.aiProgressFill.style.width = '0%';
    if (ui.aiProgressSteps) {
      Array.from(ui.aiProgressSteps.children).forEach(function (node) {
        node.classList.remove('is-active', 'is-done', 'is-skipped');
      });
    }
    markThematicStep('code');
    updateThematicProgress('Preparing analysis…',
      sources.length + ' recording' + (sources.length === 1 ? '' : 's') + ' · ' +
      totalChunks + ' chunk' + (totalChunks === 1 ? '' : 's'), 0);
    clearInterval(aiProgressTimer);
    aiProgressTimer = setInterval(updateThematicClock, 1000);
  }

  function finishThematicProgress() {
    clearInterval(aiProgressTimer);
    aiProgressTimer = null;
    if (ui.aiCancel) ui.aiCancel.disabled = true;
    if (ui.aiProgressFill) ui.aiProgressFill.style.width = '100%';
    markThematicStep('report');
    if (ui.aiProgressStep) ui.aiProgressStep.textContent = 'Report ready';
    if (ui.aiProgressDetail) ui.aiProgressDetail.textContent = 'Codes, quotes and themes are below';
    if (ui.aiProgressTime) ui.aiProgressTime.textContent = 'done';
    if (ui.aiProgressElapsed) {
      ui.aiProgressElapsed.textContent =
        formatDuration((Date.now() - aiRun.startedAt) / 1000) + ' elapsed';
    }
    const run = aiRun;
    setTimeout(function () {
      if (aiRun === run && ui.aiProgress) ui.aiProgress.hidden = true;
    }, 2600);
  }

  function abortThematicProgress() {
    clearInterval(aiProgressTimer);
    aiProgressTimer = null;
    aiRun = null;
    if (ui.aiProgress) ui.aiProgress.hidden = true;
    if (ui.aiCancel) {
      ui.aiCancel.disabled = true;
      ui.aiCancel.textContent = 'Cancel';
    }
  }

  function cancelThematicRun() {
    if (!aiRun || !aiAbortController) return;
    if (ui.aiCancel) {
      ui.aiCancel.disabled = true;
      ui.aiCancel.textContent = 'Stopping…';
    }
    setAiStatus('stopping…', 'busy');
    aiAbortController.abort();
  }

  async function runThematicAnalysis() {
    if (aiBusy) return;
    const scope = state.aiScope === 'all' ? 'all' : 'current';
    const sources = thematicSources(scope);
    if (!sources.length) {
      toast(scope === 'all' ? 'No recordings with lines to code yet.' : 'Nothing to code yet.');
      return;
    }

    const model = aiModelName();
    state.aiModel = model;
    if (ui.aiModel) ui.aiModel.value = model;
    saveNow();

    const multi = sources.length > 1;
    const maxChars = multi ? 5000 : 6000;
    const workloads = sources.map(function (source) {
      return { source: source, chunks: chunkTranscript(source.t, maxChars) };
    });
    const totalChunks = workloads.reduce(function (sum, item) { return sum + item.chunks.length; }, 0);
    const startedAt = Date.now();

    aiBusy = true;
    aiAbortController = new AbortController();
    setAiControls();
    setAiUsed(model);
    setAiReply('');
    startThematicProgress(totalChunks, sources);
    setAiStatus('analysing…', 'busy');
    let completed = false;

    try {
      const codebook = new Map();
      let doneChunks = 0;
      for (let s = 0; s < workloads.length; s++) {
        const workload = workloads[s];
        for (let i = 0; i < workload.chunks.length; i++) {
          aiRun.phase = 'code';
          markThematicStep('code');
          updateThematicProgress(
            'Coding ' + shortTitle(workload.source.title),
            'Chunk ' + (i + 1) + ' of ' + workload.chunks.length + ' · ' +
              doneChunks + ' of ' + totalChunks + ' chunks done · ' +
              countLabel(codebook.size, 'code', 'codes') + ' so far',
            (aiRun.doneCalls / aiRun.totalCalls) * 100);
          const callStart = Date.now();
          let reply = await ollamaChat(model, THEMATIC_CODING_SYSTEM,
            thematicCodingPrompt(workload.source.title, workload.chunks[i], i + 1,
              workload.chunks.length),
            { format: 'json', options: { temperature: 0.2, num_ctx: 8192, num_predict: 1800 } });
          let parsedCodes;
          try {
            parsedCodes = parseJsonLoose(reply, 'codes');
          } catch (parseError) {
            updateThematicProgress(
              'Coding ' + shortTitle(workload.source.title),
              'The model stopped mid-JSON — retrying this chunk with a shorter request',
              (aiRun.doneCalls / aiRun.totalCalls) * 100);
            reply = await ollamaChat(model, THEMATIC_CODING_SYSTEM,
              thematicCodingPrompt(workload.source.title, workload.chunks[i], i + 1,
                workload.chunks.length, true),
              { format: 'json', options: { temperature: 0.2, num_ctx: 8192, num_predict: 2200 } });
            parsedCodes = parseJsonLoose(reply, 'codes');
          }
          collectThematicCodes(parsedCodes, codebook, workload.source);
          doneChunks++;
          aiRun.doneChunks = doneChunks;
          aiRun.doneCalls++;
          aiRun.durations.push(Math.max(1, (Date.now() - callStart) / 1000));
          updateThematicProgress(
            'Coded ' + shortTitle(workload.source.title),
            doneChunks + ' of ' + totalChunks + ' chunks done · ' +
              countLabel(codebook.size, 'code', 'codes') + ' so far',
            (aiRun.doneCalls / aiRun.totalCalls) * 100);
        }
      }
      if (!codebook.size) throw new Error('the model returned no codes');

      if (codebook.size > 6) {
        aiRun.phase = 'merge';
        markThematicStep('merge');
        updateThematicProgress('Merging similar codes…',
          countLabel(codebook.size, 'code', 'codes') + ' found · keeping near-synonyms together',
          (aiRun.doneCalls / aiRun.totalCalls) * 100);
        const mergeStart = Date.now();
        try {
          const mergeReply = await ollamaChat(model, THEMATIC_MERGE_SYSTEM,
            thematicMergePrompt(codebook),
            { format: 'json', options: { temperature: 0, num_ctx: 8192, num_predict: 1000 } });
          mergeCodebook(codebook, parseJsonLoose(mergeReply, 'merge'));
        } catch (mergeError) {
          if (mergeError && mergeError.name === 'AbortError') throw mergeError;
          /* keep the unmerged codebook if the tidy-up pass fails */
        }
        aiRun.doneCalls++;
        aiRun.durations.push(Math.max(1, (Date.now() - mergeStart) / 1000));
      } else {
        aiRun.skippedMerge = true;
        aiRun.totalCalls = Math.max(1, aiRun.totalCalls - 1);
        if (ui.aiProgressSteps) {
          const mergeNode = ui.aiProgressSteps.querySelector('[data-step="merge"]');
          if (mergeNode) mergeNode.classList.add('is-skipped');
        }
      }

      const codeList = Array.from(codebook.values()).slice(0, 100);
      const codebookText = codeList.map(function (entry, index) {
        const sample = entry.quotes[0];
        const recs = entry.recordings && entry.recordings.size
          ? '; ' + Array.from(entry.recordings.values()).join(', ')
          : '';
        return (index + 1) + '. ' + entry.code + ' — ' + (entry.definition || '') +
          ' (' + entry.quotes.length + ' quotes' + recs + ')' +
          (sample ? ' e.g. “' + sample.text + '” [' + (sample.transcriptTitle || '') + ' ' +
            (sample.speaker || '') + ' ' + (sample.timestamp || '') + ']' : '');
      }).join('\n');

      aiRun.phase = 'themes';
      markThematicStep('themes');
      updateThematicProgress('Finding candidate themes…',
        countLabel(codebook.size, 'code', 'codes') + ' · ' + sources.length + ' recording' +
          (sources.length === 1 ? '' : 's') + ' · grouping evidence',
        (aiRun.doneCalls / aiRun.totalCalls) * 100);
      const themesStart = Date.now();
      const projectLabel = multi ? sources.length + ' recordings' : sources[0].title;
      let themesReply = await ollamaChat(model, THEMATIC_THEME_SYSTEM,
        thematicThemePrompt(projectLabel, codebookText),
        { format: 'json', options: { temperature: 0.2, num_ctx: 8192, num_predict: 1800 } });
      let parsed;
      try {
        parsed = parseJsonLoose(themesReply, 'themes');
      } catch (parseError) {
        updateThematicProgress('Finding candidate themes…',
          'The model stopped mid-JSON — retrying with a shorter theme request',
          (aiRun.doneCalls / aiRun.totalCalls) * 100);
        themesReply = await ollamaChat(model, THEMATIC_THEME_SYSTEM,
          thematicThemePrompt(projectLabel, codebookText, true),
          { format: 'json', options: { temperature: 0.2, num_ctx: 8192, num_predict: 2200 } });
        parsed = parseJsonLoose(themesReply, 'themes');
      }
      const themes = Array.isArray(parsed) ? parsed : (Array.isArray(parsed.themes) ? parsed.themes : []);
      aiRun.doneCalls++;
      aiRun.durations.push(Math.max(1, (Date.now() - themesStart) / 1000));

      aiRun.phase = 'report';
      markThematicStep('report');
      updateThematicProgress('Building the report…', 'Grouping quotes by recording', 96);

      const elapsed = (Date.now() - startedAt) / 1000;
      const md = renderThematic(sources, themes, codebook, totalChunks);
      const html = renderThematicHtml(sources, themes, codebook, totalChunks, elapsed);
      aiDownloadName = multi ? 'all-recordings-thematic-analysis'
        : slugify(sources[0].title) + '-thematic-analysis';
      setAiReply(md, html);
      setAiContext(multi ? 'Across ' + sources.length + ' recordings'
        : 'For “' + sources[0].title + '”');
      revealAiResults();
      finishThematicProgress();
      completed = true;
      setAiStatus('Ready · ' + countLabel(codebook.size, 'code', 'codes') + ' · ' +
        countLabel(themes.length, 'theme', 'themes') + ' · ' + formatDuration(elapsed));
      toast('Thematic analysis ready' +
        (multi ? ' across ' + sources.length + ' recordings' : '') + ' · ' +
        formatDuration(elapsed) + '.',
        { type: 'success', duration: 6000 });
    } catch (e) {
      if (e && e.name === 'AbortError') {
        setAiStatus('cancelled');
        toast('Thematic analysis cancelled.', { duration: 4000 });
      } else {
        reportAiFailure(e);
      }
    } finally {
      if (!completed) abortThematicProgress();
      aiAbortController = null;
      aiBusy = false;
      setAiControls();
    }
  }

  async function refreshAiModels() {
    if (ui.aiRefresh) ui.aiRefresh.disabled = true;
    try {
      let res;
      try {
        res = await fetch('/ollama/api/tags', { cache: 'no-store' });
      } catch (e) {
        const err = new Error('network');
        err.network = true;
        throw err;
      }
      if (!res || !res.ok) {
        const err = new Error('HTTP ' + (res ? res.status : '?'));
        err.status = res ? res.status : 0;
        throw err;
      }
      let data;
      try {
        data = await res.json();
      } catch (e) {
        throw new Error('Ollama returned invalid JSON');
      }

      const names = Array.isArray(data && data.models) ? data.models.map(function (m) {
        return m && typeof m.name === 'string' ? m.name : '';
      }).filter(Boolean) : [];

      if (ui.aiModels) {
        ui.aiModels.innerHTML = '';
        names.forEach(function (name) {
          ui.aiModels.appendChild(el('option', { value: name, text: name }));
        });
      }

      if (names.length) {
        setAiStatus('Ready');
        toast('Found ' + names.length + ' model' + (names.length === 1 ? '' : 's') + '.', { type: 'success' });
      } else {
        setAiStatus('no models installed — pull one (ollama pull ' + aiModelName() + ')', 'bad');
        toast('No models installed. Pull one with: ollama pull ' + aiModelName(), { duration: 6000 });
      }
    } catch (e) {
      reportAiFailure(e);
    } finally {
      if (ui.aiRefresh) ui.aiRefresh.disabled = false;
    }
  }

  function insertAiReply() {
    if (aiBusy || !aiReply) return;
    const t = current();
    if (!t) return;
    const last = t.segments.length ? t.segments[t.segments.length - 1].ts : 0;
    const ts = live.recording && live.transcriptId === t.id ? liveElapsed() : last;
    pushUndo(t, 'inserting the AI reply');
    t.segments.push({
      id: uid('seg'),
      ts: Math.max(0, Math.round(ts)),
      speaker: state.activeSpeaker,
      text: aiReply
    });
    mergeSpeakerRuns(t);
    t.updated = Date.now();
    save();
    paintSegments(true);
    paintList();
    paintMeta();
    toast('AI reply added to the transcript.', { type: 'success' });
  }

  // ---------------------------------------------------------------- speaker diarization
  function paintDiarize() {
    if (!ui.diarizeBtn) return;
    ui.diarizeBtn.disabled = diarizeBusy;
    ui.diarizeBtn.classList.toggle('busy', diarizeBusy);
    const label = ui.diarizeBtn.querySelector('span');
    if (label) label.textContent = diarizeBusy ? 'Detecting speakers…' : 'Auto-detect speakers';
    ui.diarizeBtn.title = diarizeBusy ? 'Detecting speakers…' : 'Detect who spoke when';
  }

  function diarizeSpeakerName(raw) {
    const text = String(raw == null ? '' : raw).trim();
    const match = /^speaker[_\s-]*(\d+)$/i.exec(text);
    if (match) return 'Speaker ' + (parseInt(match[1], 10) + 1);
    return text || 'Speaker 1';
  }

  function diarizeSourceWav() {
    if (capture.fullAudio.length) {
      const mono = concatFloat32(capture.fullAudio);
      if (mono.length) {
        const rate = capture.fullRate || capture.rate || SAMPLE_RATE;
        return new Blob(
          [encodeWav(floatToInt16(resampleTo16k(mono, rate)), SAMPLE_RATE)],
          { type: 'audio/wav' }
        );
      }
    }
    if (capture.filePcm && capture.filePcm.length) {
      return new Blob(
        [encodeWav(floatToInt16(capture.filePcm), SAMPLE_RATE)],
        { type: 'audio/wav' }
      );
    }
    return null;
  }

  // A line belongs to the turn whose [start, end] range contains its timestamp.
  // If it lands just outside every turn (Whisper timestamps and diarization
  // boundaries rarely match exactly), use the nearest turn within 5 seconds.
  function applyDiarization(t, turns) {
    if (!t || !turns.length) return 0;
    const sorted = turns.slice().sort(function (a, b) { return a.start - b.start; });
    const MAX_GAP = 5;
    let changed = 0;
    t.segments.forEach(function (seg) {
      const sec = Math.max(0, Number(seg.ts) || 0) / 1000;
      let match = null;
      for (let i = sorted.length - 1; i >= 0; i--) {
        if (sec >= sorted[i].start && sec <= sorted[i].end) {
          match = sorted[i];
          break;
        }
      }
      if (!match) {
        let best = null;
        let bestGap = Infinity;
        for (let i = 0; i < sorted.length; i++) {
          const turn = sorted[i];
          const gap = sec < turn.start ? turn.start - sec : (sec > turn.end ? sec - turn.end : 0);
          if (gap < bestGap) { bestGap = gap; best = turn; }
        }
        if (best && bestGap <= MAX_GAP) match = best;
      }
      if (match) {
        const turnEnd = Math.max(0, Math.round(Number(match.end) * 1000));
        if (turnEnd > seg.ts && (!seg.end || seg.end < turnEnd)) seg.end = turnEnd;
        if (seg.speaker !== match.speaker) {
          seg.speaker = match.speaker;
          changed++;
        }
      }
    });
    return changed;
  }

  // Collapse consecutive same-speaker lines into one turn:
  // [start–end] Speaker: everything they said until the other one speaks.
  function mergeSpeakerRuns(t, gapMs) {
    if (!t || !t.segments || !t.segments.length) return 0;
    const merged = [];
    t.segments.forEach(function (seg) {
      const text = cleanText(seg.text);
      if (!text) return;
      const prev = merged[merged.length - 1];
      if (prev && prev.speaker === seg.speaker) {
        const addFrom = prev.text.length + (prev.text ? 1 : 0);
        if (!Array.isArray(prev.marks)) prev.marks = [];
        if (!Array.isArray(prev.words)) prev.words = [];
        prev.text = prev.text ? prev.text + ' ' + text : text;
        prev.end = Math.max(Number(prev.end || prev.ts || 0), Number(seg.end || seg.ts || 0));
        if (Array.isArray(seg.words) && seg.words.length) {
          seg.words.forEach(function (word) {
            const from = addFrom + Math.max(0, Math.min(text.length, Number(word.from) || 0));
            const to = addFrom + Math.max(0, Math.min(text.length, Number(word.to) || 0));
            if (to > from) {
              prev.words.push({
                text: word.text,
                ts: word.ts,
                end: word.end,
                from: from,
                to: to
              });
            }
          });
        }
        if (Array.isArray(seg.marks) && seg.marks.length) {
          seg.marks.forEach(function (mark) {
            const from = addFrom + Math.max(0, Math.min(text.length, Number(mark.from) || 0));
            const to = addFrom + Math.max(0, Math.min(text.length, Number(mark.to) || 0));
            if (to > from) {
              prev.marks.push({
                ts: mark.ts,
                end: mark.end,
                from: from,
                to: to
              });
            }
          });
        } else {
          prev.marks.push({
            ts: Math.max(0, Math.round(Number(seg.ts) || 0)),
            end: Math.max(0, Math.round(Number(seg.end || seg.ts) || 0)),
            from: addFrom,
            to: addFrom + text.length
          });
        }
      } else {
        const marks = Array.isArray(seg.marks) && seg.marks.length
          ? seg.marks.map(function (mark) {
              const from = Math.max(0, Math.min(text.length, Number(mark.from) || 0));
              const to = Math.max(0, Math.min(text.length, Number(mark.to) || 0));
              return to > from ? {
                ts: mark.ts,
                end: mark.end,
                from: from,
                to: to
              } : null;
            }).filter(Boolean)
          : [];
        const words = Array.isArray(seg.words) && seg.words.length
          ? seg.words.map(function (word) {
              const from = Math.max(0, Math.min(text.length, Number(word.from) || 0));
              const to = Math.max(0, Math.min(text.length, Number(word.to) || 0));
              return to > from ? {
                text: word.text,
                ts: word.ts,
                end: word.end,
                from: from,
                to: to
              } : null;
            }).filter(Boolean)
          : [];
        merged.push({
          id: seg.id || uid('seg'),
          ts: Math.max(0, Math.round(Number(seg.ts) || 0)),
          end: seg.end ? Math.max(0, Math.round(Number(seg.end))) : null,
          speaker: seg.speaker || 'Speaker 1',
          text: text,
          words: words,
          marks: marks.length ? marks : [{
            ts: Math.max(0, Math.round(Number(seg.ts) || 0)),
            end: Math.max(0, Math.round(Number(seg.end || seg.ts) || 0)),
            from: 0,
            to: text.length
          }]
        });
      }
    });
    for (let i = 0; i < merged.length - 1; i++) {
      // Only infer an end where none exists. Overwriting a real Whisper end
      // with the next paragraph's start would erase the pause and make a
      // later reload merge paragraphs that were deliberately separate.
      if (!merged[i].end) merged[i].end = merged[i + 1].ts;
    }
    const changed = merged.length !== t.segments.length;
    t.segments = merged;
    return changed ? merged.length : 0;
  }

  // Normalize a /diarize response into sorted, non-overlapping speaker turns.
  function turnsFromResponse(data) {
    const raw = data && Array.isArray(data.segments) ? data.segments : [];
    const turns = [];
    raw.forEach(function (item) {
      if (!item) return;
      const start = Number(item.start);
      const end = Number(item.end);
      if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return;
      turns.push({ start: start, end: end, speaker: diarizeSpeakerName(item.speaker) });
    });
    turns.sort(function (a, b) { return a.start - b.start; });

    // Join consecutive turns from the same speaker, including short pauses.
    const merged = [];
    turns.forEach(function (turn) {
      const prev = merged[merged.length - 1];
      if (prev && prev.speaker === turn.speaker && turn.start - prev.end <= 0.6) {
        prev.end = Math.max(prev.end, turn.end);
      } else {
        merged.push({ start: turn.start, end: turn.end, speaker: turn.speaker });
      }
    });
    return merged;
  }

  async function diarizeBlob(blob) {
    const form = new FormData();
    form.append('file', blob, 'audio.wav');
    form.append('mode', state.fastSpeakers ? 'fast' : 'accurate');
    const res = await fetch(DIARIZE_URL + '/diarize', {
      method: 'POST',
      body: form,
      signal: (fileBusy && fileAbortController) ? fileAbortController.signal : undefined
    });
    if (!res || !res.ok) throw new Error('Diarization HTTP ' + (res ? res.status : '?'));
    return turnsFromResponse(await res.json());
  }

  async function detectSpeakers() {
    if (diarizeBusy) return;
    const wav = diarizeSourceWav();
    if (!wav) {
      toast(capture.ephemeral
        ? 'Computer-audio sessions are ephemeral, so the audio is gone. Use a file or microphone recording to detect speakers.'
        : 'Record or transcribe a file first.');
      return;
    }

    const t = current();
    diarizeBusy = true;
    paintDiarize();
    paintUndo();

    try {
      const form = new FormData();
      form.append('file', wav, 'audio.wav');
      form.append('mode', state.fastSpeakers ? 'fast' : 'accurate');

      let res;
      try {
        res = await fetch(DIARIZE_URL + '/diarize', { method: 'POST', body: form });
      } catch (e) {
        toast(DIARIZE_DOWN_MESSAGE, { type: 'error', duration: 6000 });
        return;
      }

      if (!res || !res.ok) {
        let detail = '';
        if (res && res.status >= 400 && res.status < 500) {
          try {
            const body = await res.json();
            detail = body && body.error ? String(body.error) : '';
          } catch (e) { detail = ''; }
        }
        toast(detail ? 'Diarization failed: ' + detail : DIARIZE_DOWN_MESSAGE, {
          type: 'error',
          duration: detail ? 5000 : 6000
        });
        return;
      }

      let data;
      try {
        data = await res.json();
      } catch (e) {
        toast('Diarization service returned invalid JSON.', { type: 'error' });
        return;
      }

      const turns = turnsFromResponse(data);

      if (!turns.length) {
        toast('No speakers detected.');
        return;
      }

      const names = [];
      turns.forEach(function (turn) {
        if (names.indexOf(turn.speaker) < 0) names.push(turn.speaker);
        if (state.speakers.indexOf(turn.speaker) < 0) state.speakers.push(turn.speaker);
      });

      if (t) {
        pushUndo(t, 'detecting speakers');
        const changed = applyDiarization(t, turns);
        const merged = mergeSpeakerRuns(t);
        if (changed || merged) t.updated = Date.now();
      }

      save();
      if (t) {
        cancelActiveEdit();
        paintSpeakers();
        paintSegments();
        paintList();
        paintMeta();
      }

      toast('Detected ' + names.length + ' speaker' + (names.length === 1 ? '' : 's') + '.', { type: 'success' });
    } finally {
      diarizeBusy = false;
      paintDiarize();
      paintUndo();
    }
  }

  // ---------------------------------------------------------------- wiring
  const saveTitle = debounce(function () {
    const t = current();
    if (!t) return;
    const value = ui.titleInput.value.trim() || 'Untitled';
    if (value !== t.title) {
      t.title = value;
      t.updated = Date.now();
      save();
      paintList();
      paintMeta();
    }
  }, 350);

  ui.titleInput.addEventListener('input', saveTitle);
  ui.titleInput.addEventListener('blur', function () {
    saveTitle.flush();
    const t = current();
    if (t) ui.titleInput.value = t.title || 'Untitled';
  });
  ui.titleInput.addEventListener('keydown', function (e) {
    if (e.key === 'Enter') { e.preventDefault(); saveTitle.flush(); ui.titleInput.blur(); }
  });

  ui.searchInput.addEventListener('input', debounce(function () {
    searchQuery = ui.searchInput.value;
    paintList();
  }, 90));

  ui.newBtn.addEventListener('click', newTranscript);
  ui.emptyNewBtn.addEventListener('click', newTranscript);

  ui.micBtn.addEventListener('click', function () {
    if (live.recording) { stopRecording(); return; }
    const t = current();
    if (!t) return;
    startRecording(t.id, 'mic');
  });

  if (ui.sysBtn) {
    ui.sysBtn.addEventListener('click', function () {
      if (live.recording) {
        if (live.source === 'system') stopRecording();
        else toast('Stop the microphone recording first.');
        return;
      }
      const t = current();
      if (!t) return;
      startRecording(t.id, 'system');
    });
  }

  ui.pauseBtn.addEventListener('click', function () {
    if (!live.recording) return;
    if (live.paused) resumeRecording();
    else pauseRecording();
  });

  ui.fileBtn.addEventListener('click', pickFile);
  ui.fileInput.addEventListener('change', function () {
    const file = ui.fileInput.files && ui.fileInput.files[0];
    if (file) handleFileChosen(file);
    ui.fileInput.value = '';
  });

  if (ui.fileStartBtn) ui.fileStartBtn.addEventListener('click', startPendingFileTranscription);
  if (ui.fileCancelBtn) ui.fileCancelBtn.addEventListener('click', cancelFileTask);

  if (ui.playbackPlay) {
    ui.playbackPlay.addEventListener('click', togglePlayback);
  }

  if (ui.playbackTrack) {
    ui.playbackTrack.addEventListener('pointerdown', beginPlaybackDrag);
    ui.playbackTrack.addEventListener('pointermove', movePlaybackDrag);
    ui.playbackTrack.addEventListener('pointerup', endPlaybackDrag);
    ui.playbackTrack.addEventListener('pointercancel', endPlaybackDrag);
    ui.playbackTrack.addEventListener('keydown', function (e) {
      if (!playback.tid) return;
      const step = 5000;
      const current = ui.playbackAudio ? ui.playbackAudio.currentTime * 1000 : 0;
      if (e.key === 'ArrowLeft') { e.preventDefault(); seekPlayback(current - step, true); }
      else if (e.key === 'ArrowRight') { e.preventDefault(); seekPlayback(current + step, true); }
      else if (e.key === 'Home') { e.preventDefault(); seekPlayback(0, true); }
      else if (e.key === 'End') { e.preventDefault(); seekPlayback(playbackDuration(), true); }
    });
  }

  if (ui.playbackAudio) {
    ui.playbackAudio.addEventListener('timeupdate', function () {
      const ms = ui.playbackAudio.currentTime * 1000;
      paintPlaybackTime(ms);
      highlightPlayback(ms, playback.follow && !playback.dragging, false);
      highlightPlaybackWindow(ms, 'trailing');
    });
    ui.playbackAudio.addEventListener('loadedmetadata', function () {
      if (Number.isFinite(ui.playbackAudio.duration) && ui.playbackAudio.duration > 0) {
        playback.durationMs = Math.round(ui.playbackAudio.duration * 1000);
        if (ui.playbackDuration) ui.playbackDuration.textContent = fmtClock(playback.durationMs);
        if (playback.pendingSeek != null) {
          try { ui.playbackAudio.currentTime = playback.pendingSeek / 1000; } catch (e) { /* ignore */ }
          playback.pendingSeek = null;
        }
        paintPlaybackTime(ui.playbackAudio.currentTime * 1000);
      }
    });
    ui.playbackAudio.addEventListener('play', function () {
      playback.follow = true;
      highlightPlaybackWindow(ui.playbackAudio.currentTime * 1000, 'trailing');
      setPlaybackIcon(true);
    });
    ui.playbackAudio.addEventListener('pause', function () {
      playback.follow = false;
      setPlaybackIcon(false);
    });
    ui.playbackAudio.addEventListener('ended', function () {
      playback.follow = false;
      setPlaybackIcon(false);
    });
  }

  if (ui.undoBtn) ui.undoBtn.addEventListener('click', undoLast);

  ui.copyBtn.addEventListener('click', function () {
    const t = current();
    if (!t) return;
    copyText(toText(t), 'Transcript copied to clipboard.');
  });

  ui.mdBtn.addEventListener('click', function () {
    const t = current();
    if (!t) return;
    downloadText(toMarkdown(t), slugify(t.title) + '.md', 'text/markdown;charset=utf-8');
    toast('Markdown exported.', { type: 'success' });
  });

  if (ui.docxBtn) ui.docxBtn.addEventListener('click', exportDocx);

  ui.txtBtn.addEventListener('click', function () {
    const t = current();
    if (!t) return;
    downloadText(toText(t), slugify(t.title) + '.txt', 'text/plain;charset=utf-8');
    toast('Text file exported.', { type: 'success' });
  });

  ui.delBtn.addEventListener('click', function () {
    const t = current();
    if (t) deleteTranscript(t.id);
  });

  ui.addBtn.addEventListener('click', addLine);
  ui.addInput.addEventListener('keydown', function (e) {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); addLine(); }
  });

  if (ui.wsTabTranscript) {
    ui.wsTabTranscript.addEventListener('click', function () { setWorkspaceTab('transcript'); });
  }
  if (ui.wsTabAi) {
    ui.wsTabAi.addEventListener('click', function () { setWorkspaceTab('ai'); });
  }
  if (ui.railWidthBtn) ui.railWidthBtn.addEventListener('click', toggleRailWidth);
  if (ui.railResizer) {
    ui.railResizer.addEventListener('pointerdown', beginRailResize);
    ui.railResizer.addEventListener('keydown', function (e) {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      e.preventDefault();
      state.railWidth = Math.max(240, Math.min(480,
        (Number(state.railWidth) || 320) + (e.key === 'ArrowRight' ? 20 : -20)));
      paintRailWidth();
      saveNow();
    });
  }

  if (ui.aiModel) {
    ui.aiModel.addEventListener('input', function () {
      state.aiModel = ui.aiModel.value;
      save();
    });
    ui.aiModel.addEventListener('blur', function () {
      const model = aiModelName();
      ui.aiModel.value = model;
      state.aiModel = model;
      save();
    });
    ui.aiModel.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { e.preventDefault(); ui.aiModel.blur(); }
    });
  }

  if (ui.aiSummarize) ui.aiSummarize.addEventListener('click', function () { runAi('summarize'); });
  if (ui.aiActionItems) ui.aiActionItems.addEventListener('click', function () { runAi('actions'); });
  if (ui.aiCategorize) ui.aiCategorize.addEventListener('click', function () { runAi('categorize'); });
  if (ui.aiThematic) ui.aiThematic.addEventListener('click', runThematicAnalysis);
  if (ui.aiCancel) ui.aiCancel.addEventListener('click', cancelThematicRun);
  if (ui.aiScope) {
    ui.aiScope.addEventListener('change', function () {
      state.aiScope = ui.aiScope.value === 'all' ? 'all' : 'current';
      save();
      paintAiScope();
    });
  }
  if (ui.aiAsk) ui.aiAsk.addEventListener('click', function () { runAi('ask'); });
  if (ui.aiDownload) ui.aiDownload.addEventListener('click', function () {
    const t = current();
    if (!aiReply) return;
    const name = aiDownloadName || (t ? slugify(t.title) + '-thematic-analysis' : 'thematic-analysis');
    downloadText(aiReply, name + '.md', 'text/markdown;charset=utf-8');
    toast('Analysis downloaded.', { type: 'success' });
  });
  if (ui.aiPrompt) {
    ui.aiPrompt.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); runAi('ask'); }
    });
  }
  if (ui.aiRefresh) ui.aiRefresh.addEventListener('click', refreshAiModels);
  if (ui.aiCopy) ui.aiCopy.addEventListener('click', function () {
    if (aiReply) copyText(aiReply, 'AI reply copied to clipboard.');
  });
  if (ui.aiInsert) ui.aiInsert.addEventListener('click', insertAiReply);
  if (ui.diarizeBtn) ui.diarizeBtn.addEventListener('click', detectSpeakers);

  // ---------------------------------------------------------------- init
  if (!ui.transcriptList) {
    // The markup is missing; there is nothing sensible to do.
    return;
  }

  applyTheme(state.theme);
  if (ui.themeBtn) {
    ui.themeBtn.addEventListener('click', function () {
      state.theme = state.theme === 'dark' ? 'light' : 'dark';
      applyTheme(state.theme);
      saveNow();
    });
  }

  if (ui.zodiacSign) {
    ui.zodiacSign.innerHTML = '';
    ZODIAC.forEach(function (z) {
      ui.zodiacSign.appendChild(new Option(z.name, z.name));
    });
    if (!state.zodiac || !ZODIAC.some(function (z) { return z.name === state.zodiac; })) {
      state.zodiac = currentZodiacName();
    }
    ui.zodiacSign.value = state.zodiac;
    ui.zodiacSign.addEventListener('change', function () {
      state.zodiac = ui.zodiacSign.value;
      save();
      renderHoroscope();
    });
    renderHoroscope();
    scheduleHoroscopeRefresh();
  }

  if (ui.autoSpeakers) {
    ui.autoSpeakers.checked = !!state.autoSpeakers;
    ui.autoSpeakers.addEventListener('change', function () {
      state.autoSpeakers = ui.autoSpeakers.checked;
      save();
      paintFileTask();
    });
  }

  if (ui.fastSpeakers) {
    ui.fastSpeakers.checked = !!state.fastSpeakers;
    ui.fastSpeakers.addEventListener('change', function () {
      state.fastSpeakers = ui.fastSpeakers.checked;
      save();
      paintFileTask();
    });
  }

  // Firefox cannot capture system audio; the input picker (e.g. BlackHole) is
  // the supported route there.
  if (ui.sysBtn && /firefox/i.test(navigator.userAgent)) ui.sysBtn.hidden = true;

  if (ui.inputDevice) {
    refreshInputDevices();
    ui.inputDevice.addEventListener('pointerdown', unlockInputDevices);
    ui.inputDevice.addEventListener('focus', unlockInputDevices);
    ui.inputDevice.addEventListener('change', function () {
      state.inputDevice = ui.inputDevice.value;
      save();
    });
  }

  if (ui.notifyDone) {
    const notifySupported = typeof Notification !== 'undefined';
    if (state.notifyDone && (!notifySupported || Notification.permission === 'denied')) {
      state.notifyDone = false;
      state.notifyTouched = true;
    }
    ui.notifyDone.checked = !!state.notifyDone;
    ui.notifyDone.addEventListener('change', function () {
      state.notifyTouched = true;
      paintFileTask();
      if (!ui.notifyDone.checked) {
        state.notifyDone = false;
        save();
        return;
      }
      if (!notifySupported) {
        ui.notifyDone.checked = false;
        toast('This browser does not support notifications.', { type: 'error' });
        return;
      }
      if (Notification.permission === 'denied') {
        ui.notifyDone.checked = false;
        toast('Notifications are blocked for this site.', { type: 'error' });
        return;
      }
      if (Notification.permission === 'granted') {
        state.notifyDone = true;
        save();
        return;
      }
      Notification.requestPermission().then(function (permission) {
        state.notifyDone = permission === 'granted';
        ui.notifyDone.checked = state.notifyDone;
        save();
        if (!state.notifyDone) toast('Notification permission was not granted.', { type: 'error' });
      }).catch(function () {
        state.notifyDone = false;
        ui.notifyDone.checked = false;
        save();
      });
    });
  }

  // Drag and drop an audio/video file anywhere on the window.
  let dragDepth = 0;
  const showDropOverlay = function (show) {
    if (ui.dropOverlay) ui.dropOverlay.hidden = !show;
  };
  const isFileDrag = function (event) {
    const types = event.dataTransfer && event.dataTransfer.types;
    return !!(types && Array.prototype.indexOf.call(types, 'Files') >= 0);
  };

  window.addEventListener('dragenter', function (event) {
    if (!isFileDrag(event)) return;
    event.preventDefault();
    dragDepth++;
    showDropOverlay(true);
  });

  window.addEventListener('dragover', function (event) {
    if (!isFileDrag(event)) return;
    event.preventDefault();
    try { event.dataTransfer.dropEffect = 'copy'; } catch (e) { /* ignore */ }
  });

  window.addEventListener('dragleave', function (event) {
    if (!dragDepth) return;
    if (!event.relatedTarget) {
      dragDepth = 0;
      showDropOverlay(false);
      return;
    }
    dragDepth = Math.max(0, dragDepth - 1);
    if (!dragDepth) showDropOverlay(false);
  });

  window.addEventListener('drop', function (event) {
    if (!isFileDrag(event)) return;
    event.preventDefault();
    dragDepth = 0;
    showDropOverlay(false);

    const list = event.dataTransfer.files;
    if (!list || !list.length) return;
    if (fileBusy) {
      toast('Wait for the current transcription to finish.');
      return;
    }
    if (live.recording) {
      toast('Stop the live recorder first.', { type: 'error' });
      return;
    }

    const file = list[0];
    const looksLikeMedia = /^(audio|video)\//i.test(file.type || '') ||
      /\.(mp3|m4a|wav|ogg|oga|opus|flac|aac|mp4|mov|webm|mkv|aiff?|caf)$/i.test(file.name || '');
    if (!looksLikeMedia) {
      toast('Drop an audio or video file.', { type: 'error' });
      return;
    }
    if (list.length > 1) toast('Only the first dropped file will be transcribed.');
    handleFileChosen(file);
  });

  if (ui.languageSelect) {
    const autoOption = new Option('Auto-detect', 'auto');
    ui.languageSelect.innerHTML = '';
    ui.languageSelect.appendChild(autoOption);
    for (let i = 0; i < LANGUAGES.length; i++) {
      ui.languageSelect.appendChild(new Option(LANGUAGES[i].name, LANGUAGES[i].code));
    }
    ui.languageSelect.value = state.language;
    ui.languageSelect.addEventListener('change', function () {
      state.language = ui.languageSelect.value;
      save();
      paintFileTask();
      toast('Spoken language: ' + languageLabel(state.language), { type: 'success' });
    });
  }

  // Seed/persist the current shape on first run.
  saveNow();
  renderAll();
  paintLive();
  paintAiOpen();
  if (ui.aiModel) ui.aiModel.value = aiModelName();
  setAiUsed(aiModelName());
  setAiStatus('Ready');
  setAiReply('');
  paintUndo();
  paintDiarize();
  initSetupGate();
  initAiSetup();
  checkBackend();

  // Keep the elapsed clock warm even when nothing else changes.
  setInterval(function () {
    if (ui.clock) ui.clock.textContent = clockText();
  }, 500);

  // Refresh relative timestamps once a minute.
  setInterval(function () {
    if (document.visibilityState === 'visible' && !editing) paintList();
    renderHoroscope();
  }, 60000);

  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'visible') renderHoroscope();
  });
  window.addEventListener('focus', renderHoroscope);

  // Backend availability poll (the only other network call besides inference).
  setInterval(checkBackend, 20000);

  window.addEventListener('beforeunload', function () {
    flushPendingTitle();
    saveNow();
    if (live.recording) {
      live.recording = false;
      try { stopCapture(); } catch (e) { /* ignore */ }
    }
  });
})();
