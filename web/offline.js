(function (global) {
  'use strict';

  var MODE_NAMES = { 1: '英选中', 2: '中选英', 3: '中文拼写' };
  var STORE_PREFIX = 'cijian.offline.v1:';
  var MAX_QUESTIONS = 10;
  var RETRY_DELAY = 6000;
  var mountSerial = 0;
  var eventSerial = 0;
  var activeMounts = typeof WeakMap === 'function' ? new WeakMap() : null;


  function isMode(mode) {
    return mode === 1 || mode === 2 || mode === 3;
  }

  function trimmed(value) {
    return typeof value === 'string' ? value.trim() : '';
  }

  function normalizeKey(value) {
    return trimmed(value).replace(/\s+/g, ' ').toLowerCase();
  }

  function normalizeSpelling(value) {
    return trimmed(value).toLowerCase();
  }

  function normalizeWords(input) {
    var out = [];
    var seen = new Set();
    var i, raw, en, zh, key;
    if (!Array.isArray(input)) return out;
    for (i = 0; i < input.length; i++) {
      raw = input[i];
      if (!raw || typeof raw !== 'object') continue;
      en = trimmed(raw.en);
      zh = trimmed(raw.zh);
      if (!en || !zh) continue;
      key = normalizeKey(en);
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({
        en: en,
        zh: zh,
        note: typeof raw.note === 'string' ? raw.note.trim() : ''
      });
    }
    return out;
  }

  function normalizeStoredQueue(input) {
    var out = [];
    var seen = new Set();
    var i, raw;
    if (!Array.isArray(input)) return out;
    for (i = 0; i < input.length; i++) {
      raw = input[i];
      if (!raw || typeof raw !== 'object') continue;
      if (typeof raw.event !== 'string' || !raw.event) continue;
      if (typeof raw.en !== 'string' || !raw.en) continue;
      if (!isMode(raw.mode) || typeof raw.answer !== 'string') continue;
      if (seen.has(raw.event)) continue;
      seen.add(raw.event);
      out.push({ event: raw.event, en: raw.en, mode: raw.mode, answer: raw.answer });
    }
    return out;
  }

  function signatureOf(words) {
    return JSON.stringify(words.map(function (word) {
      return [word.en, word.zh, word.note];
    }));
  }

  // 与原型的 substr 规则一致：长词取前两个字符，一至两个字母的短词最多到倒数第二个。
  function prefixFor(en) {
    return en.slice(0, Math.min(2, Math.max(0, en.length - 1)));
  }

  function shuffle(list) {
    var copy = list.slice();
    var i, j, temp;
    for (i = copy.length - 1; i > 0; i--) {
      j = Math.floor(Math.random() * (i + 1));
      temp = copy[i];
      copy[i] = copy[j];
      copy[j] = temp;
    }
    return copy;
  }

  function reverseCollision(word, words) {
    var gloss = normalizeKey(word.zh);
    var prefix = normalizeKey(prefixFor(word.en));
    var i, other;
    for (i = 0; i < words.length; i++) {
      other = words[i];
      if (other === word) continue;
      if (normalizeKey(other.zh) === gloss && normalizeKey(prefixFor(other.en)) === prefix) {
        return true;
      }
    }
    return false;
  }

  function hasOtherGloss(word, words) {
    var gloss = normalizeKey(word.zh);
    var i;
    for (i = 0; i < words.length; i++) {
      if (normalizeKey(words[i].zh) !== gloss) return true;
    }
    return false;
  }

  function eligible(word, mode, words) {
    if (!words.length) return false;
    if (mode === 1) return hasOtherGloss(word, words);
    if (mode === 2) return !reverseCollision(word, words) && hasOtherGloss(word, words);
    return !reverseCollision(word, words);
  }

  function makeQuestion(word, mode, words) {
    var i, other, pool, picks, seenGloss, gloss, options;
    var targetGloss = normalizeKey(word.zh);

    if (mode === 1) {
      pool = shuffle(words.filter(function (candidate) {
        return normalizeKey(candidate.zh) !== targetGloss;
      }));
      seenGloss = new Set();
      picks = [];
      for (i = 0; i < pool.length && picks.length < 3; i++) {
        gloss = normalizeKey(pool[i].zh);
        if (seenGloss.has(gloss)) continue;
        seenGloss.add(gloss);
        picks.push(pool[i]);
      }
      options = [{ label: word.zh, note: word.note, ok: true }];
      for (i = 0; i < picks.length; i++) {
        options.push({ label: picks[i].zh, note: picks[i].note, ok: false });
      }
      return {
        mode: 1,
        en: word.en,
        prompt: word.en,
        prefix: '',
        answerText: word.zh,
        note: word.note,
        options: shuffle(options)
      };
    }

    if (mode === 2) {
      pool = shuffle(words.filter(function (candidate) {
        return normalizeKey(candidate.zh) !== targetGloss;
      })).slice(0, 3);
      options = [{ label: word.en, note: word.note, ok: true }];
      for (i = 0; i < pool.length; i++) {
        other = pool[i];
        options.push({ label: other.en, note: other.note, ok: false });
      }
      return {
        mode: 2,
        en: word.en,
        prompt: word.zh,
        prefix: prefixFor(word.en),
        answerText: word.en,
        note: word.note,
        options: shuffle(options)
      };
    }

    return {
      mode: 3,
      en: word.en,
      prompt: word.zh,
      prefix: prefixFor(word.en),
      answerText: word.en,
      note: word.note
    };
  }

  function buildRound(mode, words) {
    var candidates = words.filter(function (word) { return eligible(word, mode, words); });
    var targets = shuffle(candidates).slice(0, MAX_QUESTIONS);
    return {
      mode: mode,
      sig: signatureOf(words),
      questions: targets.map(function (word) { return makeQuestion(word, mode, words); }),
      index: 0,
      score: 0,
      result: null
    };
  }

  function validSavedQuiz(quiz, sig, words) {
    var n, enSet, i, j, item, options, okCount, seenLabels, label;
    if (!quiz || typeof quiz !== 'object') return false;
    if (quiz.sig !== sig || !isMode(quiz.mode) || !Array.isArray(quiz.questions)) return false;
    if (quiz.questions.length > MAX_QUESTIONS) return false;
    n = quiz.questions.length;
    if (!Number.isInteger(quiz.index) || quiz.index < 0 || quiz.index > n) return false;
    // 已作答但尚未点“下一题”时，index 仍停在当前题，而 score 已可加一。
    if (!Number.isInteger(quiz.score) || quiz.score < 0 ||
        quiz.score > Math.min(n, quiz.index + (quiz.result != null ? 1 : 0))) return false;
    if (quiz.index === n) {
      if (quiz.result != null) return false;
    } else if (quiz.result != null) {
      if (typeof quiz.result !== 'object' ||
          typeof quiz.result.answer !== 'string' ||
          typeof quiz.result.ok !== 'boolean') return false;
    }
    enSet = new Set(words.map(function (word) { return word.en; }));
    for (i = 0; i < quiz.questions.length; i++) {
      item = quiz.questions[i];
      if (!item || typeof item !== 'object' || item.mode !== quiz.mode) return false;
      if (typeof item.en !== 'string' || !enSet.has(item.en)) return false;
      if (typeof item.prompt !== 'string' || !item.prompt ||
          typeof item.answerText !== 'string' || !item.answerText ||
          typeof item.note !== 'string' || typeof item.prefix !== 'string') return false;
      if (item.mode === 3) continue;
      if (!Array.isArray(item.options) || item.options.length < 2 || item.options.length > 4) return false;
      okCount = 0;
      seenLabels = new Set();
      for (j = 0; j < item.options.length; j++) {
        options = item.options[j];
        if (!options || typeof options !== 'object' ||
            typeof options.label !== 'string' || !options.label ||
            typeof options.note !== 'string' || typeof options.ok !== 'boolean') return false;
        label = normalizeKey(options.label);
        if (seenLabels.has(label)) return false;
        seenLabels.add(label);
        if (options.ok) {
          okCount++;
          if (options.label !== item.answerText) return false;
        }
      }
      if (okCount !== 1) return false;
    }
    return true;
  }

  function getStorage(win) {
    try {
      return win.localStorage || null;
    } catch (err) {
      return null;
    }
  }

  function createStore(storage, key) {
    var memory = null;
    var memoryOnly = !storage;

    function blank() {
      return { v: 1, words: [], queue: [], quiz: null };
    }

    function copyRecord(record) {
      return {
        v: 1,
        words: record.words.map(function (word) {
          return { en: word.en, zh: word.zh, note: word.note };
        }),
        queue: record.queue.map(function (item) {
          return { event: item.event, en: item.en, mode: item.mode, answer: item.answer };
        }),
        quiz: record.quiz ? JSON.parse(JSON.stringify(record.quiz)) : null
      };
    }

    function normalizeRecord(raw) {
      var record = blank();
      if (raw && typeof raw === 'object') {
        record.words = normalizeWords(Array.isArray(raw.words) ? raw.words : []);
        record.queue = normalizeStoredQueue(raw.queue);
        record.quiz = raw.quiz && typeof raw.quiz === 'object' ? raw.quiz : null;
      }
      return record;
    }

    function read() {
      var raw, parsed;
      if (memoryOnly) return memory ? copyRecord(memory) : blank();
      try {
        raw = storage.getItem(key);
      } catch (err) {
        memoryOnly = true;
        return memory ? copyRecord(memory) : blank();
      }
      if (raw === null || raw === undefined) return blank();
      try {
        parsed = JSON.parse(raw);
      } catch (err) {
        return blank();
      }
      return normalizeRecord(parsed);
    }

    function write(record) {
      memory = copyRecord(record);
      if (memoryOnly) return false;
      try {
        storage.setItem(key, JSON.stringify(record));
        return true;
      } catch (err) {
        memoryOnly = true;
        return false;
      }
    }

    function isPersistent() {
      return !memoryOnly && !!storage;
    }

    return { read: read, write: write, isPersistent: isPersistent };
  }

  function newEventId(win) {
    var cryptoObject = win && win.crypto;
    var values, out, i, n;
    if (cryptoObject && typeof cryptoObject.randomUUID === 'function') {
      try {
        return 'evt-' + cryptoObject.randomUUID();
      } catch (err) {
        // 继续尝试 getRandomValues 或后备方案。
      }
    }
    if (cryptoObject && typeof cryptoObject.getRandomValues === 'function') {
      try {
        values = new Uint32Array(4);
        cryptoObject.getRandomValues(values);
        out = 'evt-' + Date.now().toString(36) + '-';
        for (i = 0; i < values.length; i++) {
          n = values[i].toString(36);
          out += ('0000000' + n).slice(-7);
        }
        return out;
      } catch (err) {
        // 继续使用不依赖安全上下文的方案。
      }
    }
    eventSerial++;
    return 'evt-' + Date.now().toString(36) + '-' +
      Math.random().toString(36).slice(2) + '-' + eventSerial.toString(36);
  }

  function describeError(err) {
    var message = '';
    try {
      message = err && err.message ? String(err.message) : String(err || '');
    } catch (ignored) {
      message = '';
    }
    return message.slice(0, 160) || '提交失败';
  }

  function clearChildren(node) {
    while (node.firstChild) node.removeChild(node.firstChild);
  }

  function appendNodes(parent) {
    var i;
    for (i = 1; i < arguments.length; i++) parent.appendChild(arguments[i]);
    return parent;
  }

  function mount(root, words, send, identity) {
    if (!root || typeof root.appendChild !== 'function') {
      throw new TypeError('offlineStudy.mount 需要一个 HTML 挂载节点');
    }
    var doc = root.ownerDocument || (typeof document !== 'undefined' ? document : null);
    if (!doc) throw new TypeError('offlineStudy.mount 找不到文档对象');
    var win = doc.defaultView || (typeof window !== 'undefined' ? window : global);

    if (activeMounts && activeMounts.has(root)) {
      var previousMount = activeMounts.get(root);
      if (previousMount && typeof previousMount.destroy === 'function') previousMount.destroy();
    }

    if (typeof identity !== 'string' || !identity) {
      clearChildren(root);
      var missing = doc.createElement('p');
      missing.textContent = '离线练习缺少工作区 ID，无法保存进度。';
      root.appendChild(missing);
      return {
        retry: function () { return Promise.resolve({ sent: 0, remaining: 0 }); },
        flush: function () { return Promise.resolve({ sent: 0, remaining: 0 }); },
        getPending: function () { return 0; },
        destroy: function () {}
      };
    }

    var storageKey;
    try {
      storageKey = STORE_PREFIX + encodeURIComponent(identity);
    } catch (err) {
      clearChildren(root);
      var badId = doc.createElement('p');
      badId.textContent = '离线练习的工作区 ID 无法识别。';
      root.appendChild(badId);
      return {
        retry: function () { return Promise.resolve({ sent: 0, remaining: 0 }); },
        flush: function () { return Promise.resolve({ sent: 0, remaining: 0 }); },
        getPending: function () { return 0; },
        destroy: function () {}
      };
    }

    // 集成页把挂载点放在 .card 中；只保留离线面板自己的边框和内边距。
    if (root.classList) root.classList.add('offline-host');

    var store = createStore(getStorage(win), storageKey);
    var deliver = typeof send === 'function' ? send : null;
    var record = store.read();
    var previousMode = record.quiz && isMode(record.quiz.mode) ? record.quiz.mode : 1;
    var incoming = Array.isArray(words) ? normalizeWords(words) : null;

    if (incoming && signatureOf(incoming) !== signatureOf(record.words)) {
      record = store.read();
      record.words = incoming;
      record.quiz = null;
      store.write(record);
    }

    record = store.read();
    var library = record.words;
    var sig = signatureOf(library);
    var quiz;
    if (record.quiz && validSavedQuiz(record.quiz, sig, library)) {
      quiz = record.quiz;
    } else {
      quiz = buildRound(previousMode, library);
      record = store.read();
      record.quiz = quiz;
      store.write(record);
    }
    var state = { words: library, quiz: quiz };

    var alive = true;
    var flushing = null;
    var retryTimer = null;
    var lastError = '';
    var serial = ++mountSerial;



    var container = doc.createElement('section');
    container.className = 'offline-study card';
    container.setAttribute('aria-label', '离线练习');

    var top = doc.createElement('div');
    top.className = 'offline-bar';
    var mark = doc.createElement('div');
    mark.className = 'offline-mark';
    var dot = doc.createElement('span');
    dot.className = 'offline-dot';
    dot.setAttribute('aria-hidden', 'true');
    var title = doc.createElement('strong');
    title.className = 'offline-title';
    title.textContent = '离线练习';
    var tag = doc.createElement('span');
    tag.className = 'offline-tag';
    tag.textContent = 'LOCAL / OFFLINE';
    var cacheInfo = doc.createElement('span');
    cacheInfo.className = 'offline-cache';
    cacheInfo.textContent = '已缓存 ' + state.words.length + ' 个词条';
    appendNodes(mark, dot, title, tag);
    appendNodes(top, mark, cacheInfo);

    var syncBar = doc.createElement('div');
    syncBar.className = 'offline-syncbar';
    var sync = doc.createElement('p');
    sync.className = 'offline-sync';
    sync.setAttribute('role', 'status');
    sync.setAttribute('aria-live', 'polite');
    var retryBtn = doc.createElement('button');
    retryBtn.type = 'button';
    retryBtn.className = 'offline-retry';
    retryBtn.textContent = '重试补传';
    syncBar.appendChild(sync);
    syncBar.appendChild(retryBtn);

    var modesBar = doc.createElement('div');
    modesBar.className = 'modes offline-modes';
    modesBar.setAttribute('role', 'group');
    modesBar.setAttribute('aria-label', '选择题型');
    var practiceHost = doc.createElement('div');
    practiceHost.className = 'offline-body';
    var modeButtons = [];

    appendNodes(container, top, syncBar, modesBar, practiceHost);
    clearChildren(root);
    root.appendChild(container);

    function onlineNow() {
      try {
        return !win.navigator || win.navigator.onLine !== false;
      } catch (err) {
        return true;
      }
    }

    function clearRetryTimer() {
      if (retryTimer !== null) {
        try { win.clearTimeout(retryTimer); } catch (err) { /* 定时器已经结束。 */ }
        retryTimer = null;
      }
    }

    function handleUnexpected(err) {
      if (!alive) return;
      lastError = describeError(err);
      renderStatus();
      if (onlineNow()) scheduleRetry();
    }

    function scheduleRetry() {
      if (!alive || retryTimer !== null || !deliver) return;
      retryTimer = win.setTimeout(function () {
        retryTimer = null;
        if (!alive) return;
        if (!store.read().queue.length) {
          renderStatus();
          return;
        }
        if (onlineNow() && !flushing) flushQueue(false).catch(handleUnexpected);
      }, RETRY_DELAY);
    }

    function renderStatus() {
      if (!alive) return;
      var queue = store.read().queue;
      var online = onlineNow();
      var text;
      container.dataset.connection = online ? 'online' : 'offline';
      if (flushing) {
        text = (online ? '在线' : '离线') + ' · 正在补传 ' + queue.length + ' 条';
      } else if (online) {
        if (queue.length) {
          text = '在线 · 待补传 ' + queue.length + ' 条' +
            (lastError ? ' · 上次补传失败，可重试' : '');
        } else {
          text = '在线 · 待补传 0 条 · 队列已清空';
        }
      } else {
        text = queue.length
          ? '离线 · 待补传 ' + queue.length + ' 条 · 联网后自动补传'
          : '离线 · 无待补传';
      }
      if (!deliver && queue.length) text += ' · 提交接口不可用';
      if (!store.isPersistent()) text += ' · 本机存储不可用';
      sync.textContent = text;
      retryBtn.disabled = !queue.length || !!flushing || !deliver || !alive;
    }

    function renderModes() {
      var i, button, mode;
      for (i = 0; i < modeButtons.length; i++) {
        button = modeButtons[i];
        mode = i + 1;
        button.setAttribute('aria-pressed', state.quiz && state.quiz.mode === mode ? 'true' : 'false');
        button.disabled = state.words.length === 0;
      }
      container.dataset.mode = state.quiz ? String(state.quiz.mode) : '';
    }

    function noteDisclosure(parent, note, closedLabel, openLabel, emptyText) {
      var box = doc.createElement('div');
      box.className = 'offline-note-box';
      var button = doc.createElement('button');
      button.type = 'button';
      button.className = 'quiet offline-note-toggle';
      button.textContent = closedLabel;
      button.setAttribute('aria-expanded', 'false');
      var panel = doc.createElement('p');
      panel.className = 'offline-note muted';
      panel.hidden = true;
      panel.textContent = note || emptyText;
      button.addEventListener('click', function () {
        var opening = panel.hidden;
        panel.hidden = !opening;
        button.setAttribute('aria-expanded', opening ? 'true' : 'false');
        button.textContent = opening ? openLabel : closedLabel;
      });
      appendNodes(box, button, panel);
      parent.appendChild(box);
    }

    function renderEmpty() {
      var box = doc.createElement('div');
      box.className = 'offline-empty';
      var heading = doc.createElement('h2');
      heading.textContent = '还没有可离线练习的词条';
      var text = doc.createElement('p');
      text.textContent = '请传入已确认的 words，或先在有网络时打开一次，让本工作区保存缓存。';
      appendNodes(box, heading, text);
      practiceHost.appendChild(box);
    }

    function renderNoQuestions(mode) {
      var box = doc.createElement('div');
      box.className = 'offline-empty';
      var heading = doc.createElement('h2');
      heading.textContent = '这一组还出不了题';
      var text = doc.createElement('p');
      if (mode === 1) {
        text.textContent = '英选中至少需要两个不同的中文义项。请补充同库词条，或换一种题型。';
      } else if (mode === 2) {
        text.textContent = '中选英需要至少一个不同义项的同库干扰项，且同一中文义项下没有相同开头的词。请补充词条或换一种题型。';
      } else {
        text.textContent = '同一中文义项下若有相同开头的词，会暂时跳过拼写题。请换一种题型。';
      }
      appendNodes(box, heading, text);
      practiceHost.appendChild(box);
    }

    function renderSpellForm(question) {
      var form = doc.createElement('form');
      form.className = 'offline-spell';
      var label = doc.createElement('label');
      label.className = 'offline-field';
      var caption = doc.createElement('span');
      caption.textContent = '完整拼写';
      var input = doc.createElement('input');
      input.type = 'text';
      input.name = 'answer';
      input.autocomplete = 'off';
      input.spellcheck = false;
      input.maxLength = 400;
      input.placeholder = '输入完整单词或短语';
      input.setAttribute('autocapitalize', 'none');
      input.setAttribute('autocorrect', 'off');
      input.setAttribute('enterkeyhint', 'done');
      appendNodes(label, caption, input);
      var submit = doc.createElement('button');
      submit.type = 'submit';
      submit.className = 'primary';
      submit.textContent = '提交拼写';
      appendNodes(form, label, submit);
      form.addEventListener('submit', function (event) {
        event.preventDefault();
        if (!alive) return;
        var raw = input.value;
        if (!raw.trim()) {
          try { input.focus(); } catch (err) { /* 无焦点时仍给出提示。 */ }
          return;
        }
        submitAnswer(raw.trim(), normalizeSpelling(raw) === normalizeSpelling(question.answerText));
      });
      practiceHost.appendChild(form);
      return input;
    }

    function renderChoices(question, answered) {
      var choices = doc.createElement('div');
      choices.className = 'choices offline-choices';
      question.options.forEach(function (option) {
        var wrap = doc.createElement('div');
        wrap.className = 'offline-choice';
        var button = doc.createElement('button');
        button.type = 'button';
        button.className = 'offline-option';
        button.textContent = option.label;
        if (answered) {
          button.disabled = true;
          if (option.ok) {
            button.classList.add('offline-correct');
            var correctMark = doc.createElement('small');
            correctMark.textContent = '　正确答案';
            button.appendChild(correctMark);
          } else if (state.quiz.result && state.quiz.result.answer === option.label) {
            button.classList.add('offline-wrong');
            var wrongMark = doc.createElement('small');
            wrongMark.textContent = '　你选的';
            button.appendChild(wrongMark);
          }
        } else {
          button.addEventListener('click', function () {
            if (!alive) return;
            submitAnswer(option.label, !!option.ok);
          });
        }

        var hintButton = doc.createElement('button');
        hintButton.type = 'button';
        hintButton.className = 'quiet offline-hint-btn';
        hintButton.textContent = '查看记法';
        hintButton.setAttribute('aria-expanded', 'false');
        var hint = doc.createElement('p');
        hint.className = 'offline-hint muted';
        hint.hidden = true;
        hint.textContent = option.note || '这个选项暂无课堂记法。';
        hintButton.addEventListener('click', function () {
          var opening = hint.hidden;
          hint.hidden = !opening;
          hintButton.setAttribute('aria-expanded', opening ? 'true' : 'false');
          hintButton.textContent = opening ? '收起记法' : '查看记法';
        });
        appendNodes(wrap, button, hintButton, hint);
        choices.appendChild(wrap);
      });
      practiceHost.appendChild(choices);
    }

    function renderResultBlock() {
      var quizNow = state.quiz;
      var question = quizNow.questions[quizNow.index];
      var box = doc.createElement('div');
      box.className = 'offline-result';
      var feedback = doc.createElement('p');
      feedback.className = 'feedback ' + (quizNow.result.ok ? 'offline-feedback-ok' : 'offline-feedback-bad');
      feedback.setAttribute('aria-live', 'polite');
      if (quizNow.result.ok) {
        feedback.textContent = '答对了　正确答案：' + question.answerText;
      } else {
        feedback.textContent = '答错了　正确答案：' + question.answerText +
          '　你的答案：' + quizNow.result.answer;
      }
      box.appendChild(feedback);
      if (question.note) {
        var answerNote = doc.createElement('p');
        answerNote.className = 'offline-answer-note';
        answerNote.textContent = '课堂记法　' + question.note;
        box.appendChild(answerNote);
      }
      var actions = doc.createElement('div');
      actions.className = 'actions';
      var next = doc.createElement('button');
      next.type = 'button';
      next.className = 'primary offline-next';
      next.textContent = quizNow.index === quizNow.questions.length - 1 ? '查看本轮结果' : '下一题';
      next.addEventListener('click', function () {
        if (alive) nextQuestion();
      });
      actions.appendChild(next);
      box.appendChild(actions);
      practiceHost.appendChild(box);
    }

    function renderPractice() {
      if (!alive) return;
      clearChildren(practiceHost);
      var quizNow = state.quiz;
      var total, answered, question, meta, modeLabel, count, newButton, progress;
      var prompt, prefixLine, strong;
      if (!state.words.length) {
        renderEmpty();
        return;
      }
      if (!quizNow) return;
      total = quizNow.questions.length;
      if (!total) {
        renderNoQuestions(quizNow.mode);
        return;
      }
      if (quizNow.index >= total) {
        var heading = doc.createElement('h2');
        heading.textContent = '本轮完成';
        var scoreLine = doc.createElement('p');
        scoreLine.className = 'offline-summary';
        scoreLine.textContent = '答对 ' + quizNow.score + ' / ' + total + ' 题';
        var hint = doc.createElement('p');
        hint.className = 'muted';
        hint.textContent = '可再练一轮，或切换题型。待补传的作答会在联网时重试。';
        var again = doc.createElement('button');
        again.type = 'button';
        again.className = 'primary offline-next';
        again.textContent = '再练一轮';
        again.addEventListener('click', function () {
          if (alive) startNewRound(quizNow.mode);
        });
        appendNodes(practiceHost, heading, scoreLine, hint, again);
        return;
      }

      question = quizNow.questions[quizNow.index];
      answered = quizNow.result != null;

      meta = doc.createElement('div');
      meta.className = 'offline-meta';
      modeLabel = doc.createElement('span');
      modeLabel.className = 'offline-mode-label';
      modeLabel.textContent = MODE_NAMES[quizNow.mode];
      count = doc.createElement('span');
      count.className = 'offline-count';
      count.textContent = '第 ' + (quizNow.index + 1) + ' / ' + total + ' 题';
      newButton = doc.createElement('button');
      newButton.type = 'button';
      newButton.className = 'quiet offline-new';
      newButton.textContent = '换一组';
      newButton.addEventListener('click', function () {
        if (alive) startNewRound(quizNow.mode);
      });
      appendNodes(meta, modeLabel, count, newButton);
      progress = doc.createElement('progress');
      progress.className = 'progress';
      progress.max = total;
      progress.value = quizNow.index + (answered ? 1 : 0);
      progress.setAttribute('aria-label', '本轮进度');
      appendNodes(practiceHost, meta, progress);

      prompt = doc.createElement('div');
      prompt.className = 'question offline-prompt';
      prompt.textContent = question.prompt;
      practiceHost.appendChild(prompt);

      if (quizNow.mode === 2 || quizNow.mode === 3) {
        prefixLine = doc.createElement('p');
        prefixLine.className = 'offline-prefix muted';
        if (question.prefix) {
          prefixLine.appendChild(doc.createTextNode('开头　'));
          strong = doc.createElement('strong');
          strong.textContent = question.prefix;
          prefixLine.appendChild(strong);
          prefixLine.appendChild(doc.createTextNode('…'));
        } else {
          prefixLine.textContent = '开头　（无前缀提示）';
        }
        practiceHost.appendChild(prefixLine);
      }

      if (quizNow.mode === 3) {
        if (!answered) {
          noteDisclosure(practiceHost, question.note, '查看课堂记法', '收起课堂记法', '这个单词暂无课堂记法。');
          renderSpellForm(question);
        } else {
          renderResultBlock();
        }
      } else {
        renderChoices(question, answered);
        if (answered) renderResultBlock();
      }
    }

    function startNewRound(mode) {
      if (!alive || !isMode(mode)) return;
      state.quiz = buildRound(mode, state.words);
      var fresh = store.read();
      fresh.quiz = state.quiz;
      store.write(fresh);
      renderModes();
      renderPractice();
      renderStatus();
    }

    function submitAnswer(answer, ok) {
      if (!alive || !state.quiz) return;
      if (state.quiz.result != null) return;
      if (state.quiz.index >= state.quiz.questions.length) return;
      var question = state.quiz.questions[state.quiz.index];
      var item = {
        event: newEventId(win),
        en: question.en,
        mode: state.quiz.mode,
        answer: answer
      };
      var nextQuiz = {
        mode: state.quiz.mode,
        sig: state.quiz.sig,
        questions: state.quiz.questions,
        index: state.quiz.index,
        score: state.quiz.score + (ok ? 1 : 0),
        result: { answer: answer, ok: !!ok }
      };
      var latest = store.read();
      if (!latest.queue.some(function (queued) { return queued.event === item.event; })) {
        latest.queue.push(item);
      }
      latest.quiz = nextQuiz;
      store.write(latest);
      state.quiz = nextQuiz;
      renderPractice();
      renderStatus();
      if (deliver) {
        flushQueue(false).catch(handleUnexpected);
      } else {
        lastError = '提交接口不可用';
        renderStatus();
      }
    }

    function nextQuestion() {
      if (!alive || !state.quiz || state.quiz.result == null) return;
      if (state.quiz.index >= state.quiz.questions.length) return;
      var nextQuiz = {
        mode: state.quiz.mode,
        sig: state.quiz.sig,
        questions: state.quiz.questions,
        index: state.quiz.index + 1,
        score: state.quiz.score,
        result: null
      };
      var latest = store.read();
      latest.quiz = nextQuiz;
      store.write(latest);
      state.quiz = nextQuiz;
      renderPractice();
      renderStatus();
    }

    function flushQueue(force) {
      if (!deliver) {
        renderStatus();
        return Promise.resolve({ sent: 0, remaining: store.read().queue.length });
      }
      if (!force && !onlineNow()) {
        renderStatus();
        return Promise.resolve({ sent: 0, remaining: store.read().queue.length });
      }
      if (flushing) return flushing;
      clearRetryTimer();
      flushing = (async function () {
        // 让外层先拿到 flushing Promise，再开始真正等待 send。
        await Promise.resolve();
        var sent = 0;
        try {
          while (alive) {
            if (!onlineNow() && !force) break;
            var queue = store.read().queue;
            if (!queue.length) break;
            var item = queue[0];
            try {
              await deliver({
                event: item.event,
                en: item.en,
                mode: item.mode,
                answer: item.answer
              });
            } catch (err) {
              lastError = describeError(err);
              break;
            }
            // send 成功后才移除。若此时崩溃或写入失败，事件会再次发送；
            // 同一 event 由调用方的服务去重，因此满足至少一次。
            var latest = store.read();
            var before = latest.queue.length;
            latest.queue = latest.queue.filter(function (queued) {
              return queued.event !== item.event;
            });
            store.write(latest);
            sent += Math.max(0, before - latest.queue.length);
            lastError = '';
            if (alive) renderStatus();
          }
        } finally {
          flushing = null;
          if (alive) {
            renderStatus();
            if (store.read().queue.length && lastError && onlineNow()) scheduleRetry();
          }
        }
        return { sent: sent, remaining: store.read().queue.length };
      })();
      return flushing;
    }

    function onOnline() {
      if (!alive) return;
      renderStatus();
      flushQueue(false).catch(handleUnexpected);
    }

    function onOffline() {
      if (alive) renderStatus();
    }

    function onWake() {
      if (!alive) return;
      if (doc.hidden) return;
      if (store.read().queue.length) flushQueue(false).catch(handleUnexpected);
      else renderStatus();
    }

    for (var mi = 1; mi <= 3; mi++) {
      (function (mode) {
        var button = doc.createElement('button');
        button.type = 'button';
        button.className = 'offline-mode';
        button.textContent = MODE_NAMES[mode];
        button.setAttribute('data-mode', String(mode));
        button.addEventListener('click', function () {
          if (!alive) return;
          if (state.quiz && state.quiz.mode === mode) return;
          startNewRound(mode);
        });
        modesBar.appendChild(button);
        modeButtons.push(button);
      })(mi);
    }

    retryBtn.addEventListener('click', function () {
      if (!alive || !deliver) return;
      flushQueue(true).catch(handleUnexpected);
    });

    if (win && typeof win.addEventListener === 'function') {
      win.addEventListener('online', onOnline);
      win.addEventListener('offline', onOffline);
      win.addEventListener('focus', onWake);
    }
    if (doc && typeof doc.addEventListener === 'function') {
      doc.addEventListener('visibilitychange', onWake);
    }

    function cleanup() {
      if (!alive) return;
      alive = false;
      clearRetryTimer();
      try {
        if (win && typeof win.removeEventListener === 'function') {
          win.removeEventListener('online', onOnline);
          win.removeEventListener('offline', onOffline);
          win.removeEventListener('focus', onWake);
        }
      } catch (err) { /* 页面销毁时无需抛出。 */ }
      try {
        if (doc && typeof doc.removeEventListener === 'function') {
          doc.removeEventListener('visibilitychange', onWake);
        }
      } catch (err) { /* 页面销毁时无需抛出。 */ }
      if (activeMounts && activeMounts.get(root) === handle) activeMounts.delete(root);
    }

    var handle = {
      retry: function () { return flushQueue(true); },
      flush: function () { return flushQueue(false); },
      getPending: function () { return store.read().queue.length; },
      destroy: cleanup
    };
    if (activeMounts) activeMounts.set(root, handle);

    renderModes();
    renderPractice();
    renderStatus();
    if (store.read().queue.length) flushQueue(false).catch(handleUnexpected);

    return handle;
  }

  global.offlineStudy = { mount: mount };
})(typeof window !== 'undefined' ? window : globalThis);
