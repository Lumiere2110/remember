(() => {
  "use strict";

  const TERMS = window.TERMS || [];
  const MARKS = ["ア", "イ", "ウ", "エ"];
  const SETTINGS_KEY = "remember.settings";
  const TAGS_KEY = "remember.tags";
  const TAG_NAMES_KEY = "remember.tagNames";
  const FAVORITE = "お気に入り";
  // 最初から用意しているタグ。名前の変更・削除はできない
  const BUILTIN_TAGS = [FAVORITE, "復習"];

  const TIME_OPTIONS = [0, 10, 20, 30, 60]; // 0 = 制限なし

  // 難易度。問題の level に 1〜5 を書く。書いていない問題は「未設定」(0)
  const LEVELS = [
    { value: 1, label: "Lv.1", desc: "ITパスポート" },
    { value: 2, label: "Lv.2", desc: "基本情報技術者" },
    { value: 3, label: "Lv.3", desc: "応用情報技術者" },
    { value: 4, label: "Lv.4", desc: "それ以上の難問" },
    { value: 5, label: "Lv.5", desc: "最難関" },
    { value: 0, label: "未設定", desc: "難易度なし" },
  ];
  // mode: "instant" = 1問ずつ答え合わせ（練習の最初の設定） / "exam" = 最後にまとめて採点（本番形式）
  const DEFAULT_SETTINGS = { timeLimit: 0, count: 0, order: "sequential", mode: "instant" };

  const app = document.getElementById("app");
  const backBtn = document.getElementById("back-btn");

  // 画面の履歴。戻るボタンで一つ前の画面に戻る
  const history = [];
  let timerId = null;
  let searchQuery = "";

  // ---------- ユーティリティ ----------

  function el(tag, attrs = {}, children = []) {
    const node = document.createElement(tag);
    for (const [key, value] of Object.entries(attrs)) {
      if (key === "class") node.className = value;
      else if (key === "text") node.textContent = value;
      else if (key.startsWith("on")) node.addEventListener(key.slice(2), value);
      else if (value === true) node.setAttribute(key, "");
      else if (value !== false && value != null) node.setAttribute(key, value);
    }
    for (const child of [].concat(children)) {
      if (child == null) continue;
      node.append(typeof child === "string" ? document.createTextNode(child) : child);
    }
    return node;
  }

  // replaceChildren は null を "null" という文字で表示してしまうので取り除いてから入れる
  function setChildren(node, ...children) {
    node.replaceChildren(...children.filter((c) => c != null));
  }

  function shuffle(array) {
    const a = array.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  function loadJSON(key, fallback) {
    try {
      return JSON.parse(localStorage.getItem(key)) ?? fallback;
    } catch {
      return fallback;
    }
  }

  function saveJSON(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {
      // 保存できなくてもゲームは続けられる
    }
  }

  function stopTimer() {
    if (timerId) cancelAnimationFrame(timerId);
    timerId = null;
  }

  // ======================================================================
  // 数式の表示
  // データの文字列（例：［1, 2 ／ 3, 4］、q/(4πε₀r²)、2^(n−1)、χ_A、√(x − 1)）を、
  // 教科書のような形（かっこで囲んだ行列・分数・上付き・下付き・根号）にして表示する。
  // 画面に文字が入るたびに自動で変換するので、データは今までの書き方のままでよい。
  // ======================================================================

  // 分数の分子・分母に使える文字（英字・数字・ギリシャ文字・上付き／下付き文字など）
  const MATH_TOKEN = /[A-Za-z0-9α-ωΑ-Ωπ∂√′″‴!⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻ⁿᵏᵗᵢⱼ₀₁₂₃₄₅₆₇₈₉₊₋ₙₖ]/;
  const MATH_SUFFIX = /[⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻ⁿᵏᵗ₀₁₂₃₄₅₆₇₈₉₊₋ₙₖᵢⱼ′]/; // かっこの後ろに付く上付き・下付き
  const MATH_HINT = /[／/^_√]/;
  const OPEN = { ")": "(", "|": "|" };

  // s[end - 1] で終わる分子を探す。見つかれば開始位置、なければ -1
  function fracStart(s, end) {
    let i = end;
    while (i > 0 && MATH_SUFFIX.test(s[i - 1]) && !/[A-Za-z0-9]/.test(s[i - 1])) i--;
    if (i > 0 && (s[i - 1] === ")" || s[i - 1] === "|")) {
      const close = s[i - 1];
      let depth = 0;
      let j = i - 1;
      for (; j >= 0; j--) {
        if (s[j] === close && close === ")") depth++;
        else if (s[j] === OPEN[close] && close === ")") { depth--; if (depth === 0) break; }
        else if (close === "|" && s[j] === "|" && j !== i - 1) break;
      }
      if (j < 0) return -1;
      i = j;
    }
    while (i > 0 && MATH_TOKEN.test(s[i - 1])) i--;
    return i < end ? i : -1;
  }

  // s[start] から始まる分母を探す。見つかれば終わりの位置（含まない）、なければ -1
  function fracEnd(s, start) {
    let i = start;
    if (s[i] === "(" || s[i] === "|") {
      const open = s[i];
      let depth = 0;
      for (; i < s.length; i++) {
        if (open === "(" && s[i] === "(") depth++;
        else if (open === "(" && s[i] === ")") { depth--; if (depth === 0) break; }
        else if (open === "|" && s[i] === "|" && i !== start) break;
      }
      if (i >= s.length) return -1;
      i++;
      while (i < s.length && MATH_SUFFIX.test(s[i]) && !/[A-Za-z0-9]/.test(s[i])) i++;
      // 分母のかっこの後ろに文字が続く（例：(4πε₀)r²）ときも分母に含める
      while (i < s.length && MATH_TOKEN.test(s[i])) i++;
      return i;
    }
    while (i < s.length && MATH_TOKEN.test(s[i])) i++;
    return i > start ? i : -1;
  }

  const stripParens = (t) => {
    if (!/^\(.*\)$/.test(t)) return t;
    let depth = 0;
    for (let i = 0; i < t.length; i++) {
      if (t[i] === "(") depth++;
      else if (t[i] === ")") { depth--; if (depth === 0 && i < t.length - 1) return t; }
    }
    return t.slice(1, -1);
  };
  // 単位（N·m²/C² など）と略語（TCP/IP・CSMA/CD など）は分数にしない
  const UNIT = /^(?:N|C|V|J|F|W|m|s|kg|A|K|Ω|Hz|Pa|mol|T|H)[²³⁴]?(?:·(?:N|C|V|J|F|W|m|s|kg|A|K|Ω)[²³⁴]?)*$/;
  const isUnits = (num, den) => UNIT.test(num) && UNIT.test(den);
  const isAcronyms = (num, den) => /^[A-Z]+$/.test(num) && /^[A-Z]/.test(den);

  // x^(…) のかっこの中にある位置の一覧（この中の / は分数にしない）
  function caretGroups(s) {
    const ranges = [];
    for (let i = s.indexOf("^("); i >= 0; i = s.indexOf("^(", i + 1)) {
      let depth = 0;
      for (let j = i + 1; j < s.length; j++) {
        if (s[j] === "(") depth++;
        else if (s[j] === ")" && --depth === 0) { ranges.push([i, j]); break; }
      }
    }
    return ranges;
  }

  // 分数にしない場合：IPアドレス（10.0.0.0/8）・略語（TCP/IP）・パス（img/a.png）・単位（N/C）・
  // 1/1,000 のような桁区切り・後ろに ^ が続くもの（1/2^n）
  function fracOk(s, a, slash, b, lockEnd) {
    const num = s.slice(a, slash);
    const den = s.slice(slash + 1, b);
    const before = s[a - 1] || "";
    const after = s[b] || "";
    if (/[\d.\/A-Za-z_^]/.test(before) || after === "/" || after === "^" || after === "_") return false;
    if (lockEnd && b === s.length) return false; // 1/2^n の 1/2 の部分（後ろに上付きが続く）
    if (/^[.,]$/.test(after) && /\d/.test(s[b + 1] || "")) return false;
    if (/^[.]/.test(after) && /[A-Za-z]/.test(s[b + 1] || "")) return false; // a.png など
    if (isUnits(num, stripParens(den)) || isAcronyms(num, den)) return false;
    return true;
  }

  // 1行の文字列を、数式の部品（span）と文字に分けて返す
  // lockEnd：文字列の最後で終わる分数を作らない（後ろに上付きが続くとき）
  function mathNodes(s, allowFrac = true, lockEnd = false) {
    // 行列：［a, b ／ c, d］
    const m = s.match(/［([^［］]*／[^［］]*)］/);
    if (m) {
      const rows = m[1].split("／").map((r) => r.split(/[,，]/).map((c) => c.trim()));
      const cols = Math.max(...rows.map((r) => r.length));
      const grid = el("span", { class: "m-grid", style: `grid-template-columns: repeat(${cols}, auto)` },
        rows.flatMap((r) => Array.from({ length: cols }, (_, i) => el("span", { class: "m-cell" }, mathNodes(r[i] || "")))));
      return [...mathNodes(s.slice(0, m.index), allowFrac), el("span", { class: "m-matrix" }, grid), ...mathNodes(s.slice(m.index + m[0].length), allowFrac, lockEnd)];
    }
    // 分数：a/b
    if (allowFrac) {
      const groups = caretGroups(s);
      for (let k = s.indexOf("/"); k >= 0; k = s.indexOf("/", k + 1)) {
        if (groups.some(([x, y]) => x < k && k < y)) continue;
        let a = fracStart(s, k);
        let b = a < 0 ? -1 : fracEnd(s, k + 1);
        if (a < 0 || b < 0 || !fracOk(s, a, k, b, lockEnd)) continue;
        const frac = el("span", { class: "m-frac" }, [
          el("span", { class: "m-num" }, mathNodes(stripParens(s.slice(a, k)))),
          el("span", { class: "m-den" }, mathNodes(stripParens(s.slice(k + 1, b)))),
        ]);
        // (1/2)A のように分数だけを囲むかっこは、分数にすれば要らないので外す（(1/2)² などは残す）
        if (s[a - 1] === "(" && s[b] === ")" && !/[\^⁰¹²³⁴⁵⁶⁷⁸⁹⁻ⁿᵏ]/.test(s[b + 1] || "") && !/[A-Za-z0-9α-ω]/.test(s[a - 2] || "")) { a--; b++; }
        return [...mathNodes(s.slice(0, a)), frac, ...mathNodes(s.slice(b), true, lockEnd)];
      }
    }
    // 上付き：x^(…)、x^{…}、x^（…）、x^n
    const sup = s.match(/\^(\((?:[^()]|\([^()]*\))*\)|\{[^{}]*\}|（[^（）]*）|[−-]?[A-Za-z0-9.α-ωπ]+)/);
    if (sup && sup.index > 0) {
      const inner = sup[1].replace(/^[({（](.*)[)}）]$/, "$1");
      return [...mathNodes(s.slice(0, sup.index), allowFrac, true), el("sup", { class: "m-sup" }, mathNodes(inner, false)), ...mathNodes(s.slice(sup.index + sup[0].length), allowFrac, lockEnd)];
    }
    // 下付き：x_A、x_{…}
    const sub = s.match(/(?<=[^\s_])_(\{(?:[^{}]|\{[^{}]*\})*\}|[A-Za-z0-9α-ω]+)/);
    if (sub) {
      const inner = sub[1].replace(/^\{(.*)\}$/, "$1");
      return [...mathNodes(s.slice(0, sub.index), allowFrac, true), el("sub", { class: "m-sub" }, mathNodes(inner, false)), ...mathNodes(s.slice(sub.index + sub[0].length), allowFrac, lockEnd)];
    }
    // 根号：√(…)、√x
    const root = s.match(/√(\((?:[^()]|\([^()]*\))*\)|[A-Za-z0-9.λπ]+)/);
    if (root) {
      const inner = root[1].replace(/^\((.*)\)$/, "$1");
      return [...mathNodes(s.slice(0, root.index), allowFrac), el("span", { class: "m-root" }, ["√", el("span", { class: "m-radicand" }, mathNodes(inner, allowFrac))]), ...mathNodes(s.slice(root.index + root[0].length), allowFrac, lockEnd)];
    }
    return s ? [s] : [];
  }

  // テキストを数式の表示に変える。読み上げ用に元の文字も残す
  function formatMathText(textNode) {
    const s = textNode.nodeValue;
    if (!MATH_HINT.test(s)) return;
    const nodes = mathNodes(s);
    if (nodes.length === 1 && typeof nodes[0] === "string") return;
    const wrap = el("span", { class: "math" }, [
      el("span", { class: "sr-only", text: s }),
      el("span", { class: "math-view", "aria-hidden": "true" }, nodes),
    ]);
    textNode.replaceWith(wrap);
  }

  const MATH_SKIP = "input, textarea, select, option, script, style, .math, [contenteditable]";
  function formatMathIn(root) {
    if (root.nodeType === Node.TEXT_NODE) {
      if (root.parentElement && !root.parentElement.closest(MATH_SKIP)) formatMathText(root);
      return;
    }
    if (root.nodeType !== Node.ELEMENT_NODE || root.closest(MATH_SKIP)) return;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
      acceptNode: (n) => (MATH_HINT.test(n.nodeValue) && !n.parentElement.closest(MATH_SKIP) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT),
    });
    const list = [];
    while (walker.nextNode()) list.push(walker.currentNode);
    list.forEach(formatMathText);
  }

  // 画面に入った文字を自動で変換する
  new MutationObserver((records) => {
    for (const r of records) {
      if (r.type === "characterData") formatMathIn(r.target);
      else r.addedNodes.forEach(formatMathIn);
    }
  }).observe(app, { childList: true, subtree: true, characterData: true });


  // ---------- データ ----------

  // 問題に用語と識別キーを持たせる。キーは問題文なので、並び替えてもタグが外れない
  for (const term of TERMS) {
    term.items = (term.questions || [])
      .filter((q) => Array.isArray(q.choices) && (q.choices.length === 3 || q.choices.length === 4) && Number.isInteger(q.answer) && q.answer >= 0 && q.answer < q.choices.length)
      .map((q) => ({ ...q, term, key: q.question }));
  }

  // 同じ問題（問題文が同じもの）は1つの用語にだけ入れる。2つ目以降は出題しない
  {
    const owner = new Map(); // 問題文 → 最初に入っていた用語
    for (const term of TERMS) {
      term.items = term.items.filter((i) => {
        const first = owner.get(i.key);
        if (!first) { owner.set(i.key, term); return true; }
        console.warn(`同じ問題が「${first.name}」と「${term.name}」に入っています（「${term.name}」の方は出題しません）：${i.key}`);
        return false;
      });
    }
  }

  // ジャンル → カテゴリ → 用語 の木を、用語に書かれた名前から作る
  // 用語がまだないジャンル・カテゴリは terms.js の CATEGORIES に書いておくと（用語のあるものの後ろに）表示される
  const GENRES = [];
  function findOrAdd(genreName, categoryName) {
    let genre = GENRES.find((g) => g.name === genreName);
    if (!genre) GENRES.push((genre = { name: genreName, categories: [] }));
    let category = genre.categories.find((c) => c.name === categoryName);
    if (!category) genre.categories.push((category = { name: categoryName, terms: [] }));
    return category;
  }
  for (const term of TERMS) findOrAdd(term.genre, term.category).terms.push(term);
  for (const entry of window.CATEGORIES || []) {
    for (const name of entry.categories || []) findOrAdd(entry.genre, name);
  }

  // 並び替え：ジャンル・カテゴリ・用語の一覧を「追加された日」「難易度」「五十音」で並べる。
  // 選んだ並び順は一覧ごとにブラウザに保存する
  const SORT_KEY = "remember.sort";
  const savedSort = loadJSON(SORT_KEY, {});
  const SORT_OPTIONS = [["added", "追加された日"], ["level", "難易度"], ["kana", "五十音"]];
  GENRES.forEach((g, i) => {
    g.origIndex = i;
    g.categories.forEach((c, j) => {
      c.origIndex = j;
      c.terms.forEach((t, k) => { t.origIndex = k; });
    });
  });

  // 難易度：用語は用語のレベル。ジャンル・カテゴリは入っている用語のレベルの平均（低い順）
  const termsUnder = (x) => (x.terms ? x.terms : x.categories ? x.categories.flatMap((c) => c.terms) : [x]);
  function difficultyOf(x) {
    const levels = termsUnder(x).map((t) => t.level).filter(Boolean);
    return levels.length ? levels.reduce((a, b) => a + b, 0) / levels.length : Infinity;
  }

  // 五十音：漢字は data/readings.js の読みを使い、カタカナはひらがなにそろえて比べる
  const READINGS = window.NAME_READINGS || {};
  const toHiragana = (str) => str.replace(/[\u30a1-\u30f6]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0x60));
  // 用語のデータに reading（読み）があればそれを使う（中国語の用語など）
  const readingOf = (x) => toHiragana(x.reading || READINGS[x.name] || x.name);
  const collator = new Intl.Collator("ja", { numeric: true, sensitivity: "base" });
  {
    const names = new Set(GENRES.flatMap((g) => [g.name, ...g.categories.flatMap((c) => [c.name, ...c.terms.filter((t) => !t.reading).map((t) => t.name)])]));
    for (const name of names) {
      if (/[\u4e00-\u9fff]/.test(name) && !READINGS[name]) console.warn(`「${name}」の読みが data/readings.js にありません（五十音の並び替えで使います）`);
    }
  }

  function sortList(list, key) {
    const mode = savedSort[key] || "added";
    const byAdded = (a, b) => a.origIndex - b.origIndex;
    const compare = {
      added: byAdded,
      level: (a, b) => difficultyOf(a) - difficultyOf(b) || byAdded(a, b),
      kana: (a, b) => collator.compare(readingOf(a), readingOf(b)) || byAdded(a, b),
    }[mode] || byAdded;
    list.sort(compare);
  }

  function levelOf(item) {
    return [1, 2, 3, 4, 5].includes(item.level) ? item.level : 0;
  }

  // 難易度の説明（ITパスポート…）は情報・テクノロジーの問題向け。ほかのジャンル（線形代数など）では一般的な言葉にする
  const IT_GENRE = "情報・テクノロジー";
  const GENERIC_LEVEL_DESC = { 1: "基本", 2: "標準", 3: "応用", 4: "発展", 5: "最難関", 0: "難易度なし" };
  const levelDesc = (l, it) => (it ? l.desc : GENERIC_LEVEL_DESC[l.value]);

  function levelBadge(item) {
    const l = LEVELS.find((x) => x.value === levelOf(item));
    if (!l.value) return null;
    return el("span", { class: `level-badge lv${l.value}`, text: `${l.label} ${levelDesc(l, item.term.genre === IT_GENRE)}` });
  }

  // ---------- 用語のレベル（data/levels.js）と「覚えた」 ----------

  const TERM_LEVELS = [
    { value: 1, desc: "だれでも知っていそうな言葉" },
    { value: 2, desc: "かんたんな情報系の用語" },
    { value: 3, desc: "ITパスポートで出る用語" },
    { value: 4, desc: "基本情報・応用情報で出る用語" },
    { value: 5, desc: "それより難しい用語" },
  ];
  for (const term of TERMS) {
    term.level = (window.TERM_LEVELS || {})[term.name] || term.level || 0; // データファイルに level を書いてもよい
    if (!term.level) console.warn(`用語「${term.name}」のレベルが data/levels.js にありません`);
  }

  // 略称の用語の正式名称（data/fullnames.js）。一覧・出題の設定・結果の画面で括弧書きする
  const FULL_NAMES = window.TERM_FULL_NAMES || {};
  for (const term of TERMS) term.fullName = FULL_NAMES[term.name] || term.fullName || ""; // 中国語の用語はピンインを fullName に書く
  for (const name of Object.keys(FULL_NAMES)) {
    if (!TERMS.some((t) => t.name === name)) console.warn(`data/fullnames.js の「${name}」に当たる用語がありません`);
  }
  // 保存した並び順で一覧を並べる（難易度で並べるときに用語のレベルを使うので、レベルを読み込んだ後に行う）
  sortList(GENRES, "genres");
  for (const g of GENRES) {
    sortList(g.categories, `cat:${g.name}`);
    for (const c of g.categories) sortList(c.terms, `term:${g.name}/${c.name}`);
  }
  const termTitle = (term) => (term.fullName ? `${term.name}（${term.fullName}）` : term.name);

  function termLevelBadge(term) {
    const l = TERM_LEVELS.find((x) => x.value === term.level);
    if (!l) return null;
    return el("span", { class: `term-level tl${l.value}`, title: l.desc, text: `レベル${l.value}` });
  }

  // 用語名・別名・説明で検索するときの文字列
  const termSearchText = (t) => [t.name, ...(t.aliases || []), t.description, t.genre, t.category].filter(Boolean).join("\n").toLowerCase();

  const LEARNED_KEY = "remember.learned";
  const learned = new Set(loadJSON(LEARNED_KEY, []));
  const isLearned = (term) => learned.has(term.name);
  function toggleLearned(term) {
    if (learned.has(term.name)) learned.delete(term.name);
    else learned.add(term.name);
    saveJSON(LEARNED_KEY, [...learned]);
  }

  // 全問題。複数の用語に入っている問題は1つにまとめる
  const allItems = () => {
    const seen = new Set();
    return TERMS.flatMap((t) => t.items).filter((i) => !seen.has(i.key) && seen.add(i.key));
  };

  // ---------- タグ ----------
  // ユーザーが付けたタグはブラウザに保存する。terms.js の tags は固定タグとして常に付く

  const userTags = loadJSON(TAGS_KEY, {});

  // 以前のキー「用語名::問題文」で保存されたタグを、問題文だけのキーに移す
  for (const oldKey of Object.keys(userTags)) {
    const sep = oldKey.indexOf("::");
    if (sep < 0) continue;
    const newKey = oldKey.slice(sep + 2);
    userTags[newKey] = [...new Set([...(userTags[newKey] || []), ...userTags[oldKey]])];
    delete userTags[oldKey];
  }

  function tagsOf(item) {
    return [...new Set([...(item.tags || []), ...(userTags[item.key] || [])])];
  }

  function hasTag(item, tag) {
    return tagsOf(item).includes(tag);
  }

  function toggleTag(item, tag) {
    const list = userTags[item.key] || [];
    userTags[item.key] = list.includes(tag) ? list.filter((t) => t !== tag) : [...list, tag];
    if (!userTags[item.key].length) delete userTags[item.key];
    saveJSON(TAGS_KEY, userTags);
    addTagName(tag);
  }

  // 自分で作ったタグの一覧。問題が0問になってもタグが消えないように名前を保存しておく
  const customTagNames = loadJSON(TAG_NAMES_KEY, []);

  function addTagName(tag) {
    if (BUILTIN_TAGS.includes(tag) || customTagNames.includes(tag)) return;
    customTagNames.push(tag);
    saveJSON(TAG_NAMES_KEY, customTagNames);
  }

  // terms.js で問題に書いたタグ（画面からは外せない）
  const isFixedTag = (tag) => allItems().some((i) => (i.tags || []).includes(tag));
  const isEditableTag = (tag) => !BUILTIN_TAGS.includes(tag) && !isFixedTag(tag);

  function renameTag(from, to) {
    for (const name of Object.keys(termTags)) {
      if (termTags[name].includes(from)) termTags[name] = [...new Set(termTags[name].map((t) => (t === from ? to : t)))];
    }
    saveJSON(TERM_TAGS_KEY, termTags);
    if (termView.tag === from) { termView.tag = to; saveTermView(); }
    for (const key of Object.keys(userTags)) {
      if (userTags[key].includes(from)) {
        userTags[key] = [...new Set(userTags[key].map((t) => (t === from ? to : t)))];
      }
    }
    const i = customTagNames.indexOf(from);
    if (i >= 0) customTagNames.splice(i, 1);
    saveJSON(TAGS_KEY, userTags);
    saveJSON(TAG_NAMES_KEY, customTagNames);
    addTagName(to);
  }

  function deleteTag(tag) {
    for (const name of Object.keys(termTags)) {
      termTags[name] = termTags[name].filter((t) => t !== tag);
      if (!termTags[name].length) delete termTags[name];
    }
    saveJSON(TERM_TAGS_KEY, termTags);
    if (termView.tag === tag) { termView.tag = ""; saveTermView(); }
    for (const key of Object.keys(userTags)) {
      userTags[key] = userTags[key].filter((t) => t !== tag);
      if (!userTags[key].length) delete userTags[key];
    }
    const i = customTagNames.indexOf(tag);
    if (i >= 0) customTagNames.splice(i, 1);
    saveJSON(TAGS_KEY, userTags);
    saveJSON(TAG_NAMES_KEY, customTagNames);
  }

  function tagLabel(tag, active = true) {
    return tag === FAVORITE ? `${active ? "★" : "☆"} ${tag}` : `# ${tag}`;
  }

  // 用意したタグ → 自分で作ったタグ → terms.js のタグ の順に並べる
  function allTagNames() {
    const names = new Set([...BUILTIN_TAGS, ...customTagNames]);
    for (const item of allItems()) tagsOf(item).forEach((t) => names.add(t));
    return [...names];
  }

  // 問題に付いているタグの表示と編集。onChange はタグが変わったときに呼ばれる
  function tagEditor(item, onChange) {
    const wrap = el("div", { class: "tag-editor" });

    function render() {
      const fixed = item.tags || [];
      const chips = allTagNames().map((tag) => {
        const active = hasTag(item, tag);
        const locked = fixed.includes(tag);
        return el("button", {
          type: "button",
          class: `tag-chip ${active ? "active" : ""} ${tag === FAVORITE ? "fav" : ""}`,
          disabled: locked,
          title: locked ? "最初から付いているタグ" : active ? "タグを外す" : "タグを付ける",
          text: tagLabel(tag, active),
          onclick: () => { toggleTag(item, tag); render(); onChange?.(); },
        });
      });
      const input = el("input", { type: "text", class: "tag-input", placeholder: "＋ 新しいタグ", maxlength: 20 });
      input.addEventListener("keydown", (e) => {
        if (e.key !== "Enter" || e.isComposing) return;
        const tag = input.value.trim();
        if (tag && !hasTag(item, tag)) {
          toggleTag(item, tag);
          render();
          onChange?.();
          wrap.querySelector(".tag-input").focus();
        }
      });
      wrap.replaceChildren(...chips, input);
    }

    render();
    return wrap;
  }

  // ---------- 解説 ----------

  // 正解の解説と、選択肢ごとの正誤の理由。order は表示順（order[i] = 元の選択肢番号）
  function explanationBlock(q, order = q.choices.map((_, i) => i)) {
    const reasons = Array.isArray(q.choiceExplanations) ? q.choiceExplanations : [];
    if (!q.explanation && !reasons.some(Boolean)) return null;
    return el("div", { class: "explain" }, [
      el("p", { class: "explain-title", text: "解説" }),
      q.explanation ? el("p", { text: q.explanation }) : null,
      reasons.some(Boolean)
        ? el("ul", { class: "choice-reasons" }, order.map((orig, i) => {
            const ok = orig === q.answer;
            return el("li", { class: ok ? "ok" : "ng" }, [
              el("span", { class: "reason-head" }, [
                el("span", { class: "reason-mark", text: ok ? "○" : "×" }),
                `${MARKS[i]}　${q.choices[orig]}`,
              ]),
              reasons[orig] ? el("span", { class: "reason-text", text: reasons[orig] }) : null,
            ]);
          }))
        : null,
    ]);
  }

  // 用語の解説は閉じた状態で出し、クリックで開く
  function termExplanation(term) {
    if (!term || !term.explanation) return null;
    return el("details", { class: "term-explain" }, [
      el("summary", { text: `用語の解説：${term.name}` }),
      el("p", { text: term.explanation }),
    ]);
  }

  // ---------- 画面遷移 ----------

  // ブラウザの履歴とも連動させ、マウスのボタン4・5（戻る・進む）や Alt+←・Alt+→ でも画面を移動できるようにする。
  // ブラウザ側の履歴には「何画面目か」(depth) を持たせておく。
  // 戻った画面は forwardScreens に取っておき、「進む」で復元する
  let forwardScreens = [];

  function go(screen, ...args) {
    history.push([screen, args]);
    forwardScreens = []; // 新しい画面に進んだら、それより先の「進む」先は消える
    window.history.pushState({ depth: history.length }, "");
    show();
  }

  function back() {
    if (history.length > 1) window.history.back(); // 実際に戻すのは popstate
  }

  // 出題の設定画面の1つ前（用語やタグを選んだ画面）まで戻る。戻れたら true
  function backToSelection() {
    const i = history.map(([screen]) => screen).lastIndexOf(settingsScreen);
    if (i < 1) return false;
    window.history.go(i - history.length); // 実際に戻すのは popstate
    return true;
  }

  window.history.replaceState({ depth: 1 }, "");
  window.addEventListener("popstate", (e) => {
    const depth = (e.state && e.state.depth) || 1;
    if (depth === history.length) return;
    if (depth < history.length) {
      forwardScreens = history.splice(Math.max(depth, 1)).concat(forwardScreens);
    } else {
      const need = depth - history.length;
      if (forwardScreens.length < need) {
        // 復元できる画面がない（再読み込みした後など）ときは、進んだのを取り消す
        window.history.go(history.length - depth);
        return;
      }
      history.push(...forwardScreens.splice(0, need));
    }
    show();
  });

  function replace(screen, ...args) {
    history.splice(-1, 1, [screen, args]);
    show();
  }

  function show() {
    stopTimer();
    const [screen, args] = history[history.length - 1];
    backBtn.hidden = history.length <= 1;
    document.body.classList.toggle("on-title", screen === titleScreen); // タイトル画面ではヘッダーを隠す
    app.replaceChildren(screen(...args));
    window.scrollTo(0, 0);
  }

  backBtn.addEventListener("click", back);

  function listItem(label, sub, onclick, { desc, disabled } = {}) {
    return el("button", { class: "list-item", type: "button", disabled, onclick }, [
      el("span", {}, [label, desc ? el("span", { class: "desc", text: desc }) : null]),
      el("span", { class: "sub", text: sub }),
    ]);
  }

  // 用語を選ぶ一覧の1行。右の「覚えた」ボタンで、その場で覚えた用語にできる。
  // onLearnedChange：「覚えた用語を隠す／だけ」で絞っているときに一覧を作り直すための関数
  function termItem(term, showPath, onLearnedChange) {
    const n = term.items.length;
    const label = el("span", { class: "term-label" }, [
      term.name,
      term.fullName ? el("span", { class: "full-name", text: `（${term.fullName}）` }) : null,
      termLevelBadge(term),
    ]);
    const item = listItem(label, `${n}問`, () => go(settingsScreen, { title: term.name, items: term.items, term }), {
      desc: [showPath ? `${term.genre} ／ ${term.category}` : null, term.description].filter(Boolean).join("　"),
      disabled: n === 0,
    });
    const learnedBtn = el("button", { type: "button", class: "small-btn learn-btn" });
    const row = el("div", { class: "term-row" }, [item, learnedBtn]);
    function paint() {
      const on = isLearned(term);
      learnedBtn.classList.toggle("on", on);
      learnedBtn.textContent = on ? "✓ 覚えた" : "覚えた";
      learnedBtn.title = on ? "「覚えた」を外す" : "覚えた用語にする";
      learnedBtn.setAttribute("aria-pressed", on ? "true" : "false");
      row.classList.toggle("is-learned", on);
    }
    learnedBtn.addEventListener("click", () => {
      toggleLearned(term);
      if (termView.show !== "all" && onLearnedChange) onLearnedChange();
      else paint();
    });
    paint();
    return row;
  }

  // ---------- ホーム（検索・ジャンル・タグ） ----------

  function homeScreen() {
    const results = el("div");

    // 検索語を入れたとき、または「表示する用語」を絞り込んだときは、用語の一覧を出す
    function renderResults() {
      const q = searchQuery.trim().toLowerCase();
      if (!q && !termViewActive()) {
        setChildren(results, genreSection(), tagSection());
        return;
      }
      const hits = TERMS.filter((t) => (!q || termSearchText(t).includes(q)) && termVisible(t));
      results.replaceChildren(
        el("h2", { text: q ? "検索結果" : "表示する用語" }),
        el("p", { class: "lead", text: `${q ? `「${searchQuery.trim()}」に一致する` : "条件に合う"}用語：${hits.length}件（${termViewSummary()}）` }),
        hits.length
          ? el("div", { class: "list" }, hits.map((t) => termItem(t, true, renderResults)))
          : el("div", { class: "empty", text: "見つかりませんでした。" })
      );
    }

    const search = el("input", {
      type: "search", class: "search", placeholder: "用語を検索（用語名・別名・説明）", value: searchQuery, "aria-label": "用語を検索",
    });
    search.addEventListener("input", () => { searchQuery = search.value; renderResults(); });

    renderResults();
    return el("section", {}, [search, termViewBar(renderResults), results]);
  }

  // 一覧の見出し。右側に「並び替え」ボタンを付ける（並べるものが2つ以上あるときだけ）
  // 一覧の見出しと、並び替えのプルダウン。並び順を変えたら onChange で一覧を描き直す
  function listHead(text, list, key, onChange) {
    const select = el("select", { class: "sort-select", "aria-label": `${text}の並び順` },
      SORT_OPTIONS.map(([value, label]) => el("option", { value, text: label, selected: (savedSort[key] || "added") === value })));
    select.addEventListener("change", () => {
      savedSort[key] = select.value;
      saveJSON(SORT_KEY, savedSort);
      sortList(list, key);
      onChange();
    });
    return el("div", { class: "list-head" }, [
      el("h2", { text }),
      list.length > 1 ? el("label", { class: "sort-field" }, [el("span", { text: "並び替え" }), select]) : null,
    ]);
  }

  function genreSection() {
    const listArea = el("div");
    const render = () => setChildren(listArea,
      GENRES.length
        ? el("div", { class: "list" }, GENRES.map((g) => {
            const count = g.categories.reduce((n, c) => n + c.terms.length, 0);
            return listItem(g.name, `${g.categories.length}カテゴリ・${count}語`, () => go(categoryScreen, g));
          }))
        : el("div", { class: "empty", text: "用語がまだありません。data/terms.js に追加してください。" })
    );
    render();
    return el("div", {}, [
      listHead("ジャンルを選ぶ", GENRES, "genres", render),
      el("p", { class: "lead", text: "用語のジャンルを選んでください。" }),
      listArea,
    ]);
  }

  function tagSection() {
    const items = allItems();
    if (!items.length) return null;

    const newTag = el("input", { type: "text", class: "text-input", placeholder: "新しいタグの名前", maxlength: 20 });
    function create() {
      const tag = newTag.value.trim();
      if (!tag) return;
      addTagName(tag);
      go(tagScreen, tag);
    }
    newTag.addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.isComposing) create(); });

    return el("div", { class: "section-gap" }, [
      el("h2", { text: "タグ" }),
      el("p", { class: "lead", text: "タグを選ぶと、入っている問題の確認・追加・削除や、まとめて解くことができます。" }),
      el("div", { class: "list" }, allTagNames().map((tag) => {
        const n = items.filter((i) => hasTag(i, tag)).length;
        return listItem(tagLabel(tag), `${n}問`, () => go(tagScreen, tag));
      })),
      el("div", { class: "inline new-tag" }, [
        newTag,
        el("button", { class: "small-btn", type: "button", text: "タグを作る", onclick: create }),
      ]),
    ]);
  }

  // ---------- タグの管理 ----------

  function tagScreen(tag) {
    const root = el("section");
    let addQuery = "";
    let addOpen = false;

    function questionRow(item, action) {
      return el("div", { class: "manage-item" }, [
        el("div", { class: "manage-body" }, [
          el("div", { class: "manage-meta" }, [levelBadge(item), el("span", { text: item.term.name })]),
          el("p", { class: "manage-q", text: item.question }),
        ]),
        action,
      ]);
    }

    function render() {
      const items = allItems();
      const inTag = items.filter((i) => hasTag(i, tag));
      const others = items.filter((i) => !hasTag(i, tag));
      const q = addQuery.trim().toLowerCase();
      const addable = q
        ? others.filter((i) => [i.question, i.term.name].some((s) => s.toLowerCase().includes(q)))
        : others;

      // 名前の変更・削除は自分で作ったタグだけ
      let editArea = null;
      if (isEditableTag(tag)) {
        const nameInput = el("input", { type: "text", class: "text-input", value: tag, maxlength: 20 });
        editArea = el("div", { class: "card tag-settings" }, [
          el("span", { class: "field-label", text: "タグの名前" }),
          el("div", { class: "inline" }, [
            nameInput,
            el("button", {
              class: "small-btn", type: "button", text: "変更",
              onclick: () => {
                const to = nameInput.value.trim();
                if (!to || to === tag) return;
                if (allTagNames().includes(to) && !confirm(`「${to}」はすでにあります。まとめますか？`)) return;
                renameTag(tag, to);
                replace(tagScreen, to);
              },
            }),
            el("button", {
              class: "small-btn danger", type: "button", text: "タグを削除",
              onclick: () => {
                if (!confirm(`タグ「${tag}」を削除しますか？（問題は消えません）`)) return;
                deleteTag(tag);
                back();
              },
            }),
          ]),
        ]);
      }

      const addSearch = el("input", { type: "search", class: "text-input", placeholder: "問題文・用語名で絞り込み", value: addQuery });
      addSearch.addEventListener("input", () => {
        addQuery = addSearch.value;
        render();
        const s = root.querySelector(".add-search");
        s.focus();
        s.setSelectionRange(s.value.length, s.value.length);
      });
      addSearch.classList.add("add-search");

      const addArea = el("details", { class: "add-area", open: addOpen }, [
        el("summary", { text: `問題を追加する（${others.length}問から）` }),
        addSearch,
        addable.length
          ? el("div", { class: "manage-list" }, addable.map((item) =>
              questionRow(item, el("button", {
                class: "small-btn", type: "button", text: "追加",
                onclick: () => { toggleTag(item, tag); render(); },
              }))
            ))
          : el("div", { class: "empty", text: others.length ? "一致する問題がありません。" : "追加できる問題はありません。" }),
      ]);
      addArea.addEventListener("toggle", () => { addOpen = addArea.open; });

      setChildren(
        root,
        el("h2", { text: tagLabel(tag) }),
        el("p", { class: "lead", text: `${inTag.length}問` }),
        el("div", { class: "actions tag-actions" }, [
          el("button", {
            class: "primary-btn", type: "button", text: "このタグの問題を解く", disabled: inTag.length === 0,
            onclick: () => go(settingsScreen, { title: tagLabel(tag), items: inTag, mixed: true }),
          }),
        ]),
        editArea,
        el("h2", { text: "入っている問題", class: "section-gap" }),
        inTag.length
          ? el("div", { class: "manage-list" }, inTag.map((item) => {
              const fixed = (item.tags || []).includes(tag);
              return questionRow(item, el("button", {
                class: "small-btn", type: "button", text: fixed ? "固定" : "外す", disabled: fixed,
                title: fixed ? "terms.js で付けたタグなので外せません" : "このタグから外す",
                onclick: () => { toggleTag(item, tag); render(); },
              }));
            }))
          : el("div", { class: "empty", text: "まだ問題が入っていません。下の「問題を追加する」から追加できます。" }),
        addArea
      );
    }

    render();
    return root;
  }

  // ---------- カテゴリ・用語選択 ----------

  // 「まとめて解く」ボタン。用語を1つずつ選ばずに、ジャンル・カテゴリの問題をまとめて解ける
  function playAllButton(title, terms) {
    const items = terms.flatMap((t) => t.items);
    return el("button", {
      class: "primary-btn play-all", type: "button", disabled: items.length === 0,
      text: `▶ ${title} の問題をまとめて解く（${items.length}問）`,
      onclick: () => go(settingsScreen, { title, items, mixed: true }),
    });
  }

  function categoryScreen(genre) {
    const listArea = el("div");
    const render = () => setChildren(listArea,
      el("div", { class: "list" }, genre.categories.map((c) =>
        listItem(c.name, `${c.terms.length}語`, () => go(termScreen, genre, c))
      ))
    );
    render();
    return el("section", {}, [
      listHead(genre.name, genre.categories, `cat:${genre.name}`, render),
      playAllButton(genre.name, genre.categories.flatMap((c) => c.terms)),
      el("p", { class: "lead", text: "またはカテゴリを選んでください。" }),
      listArea,
    ]);
  }

  function termScreen(genre, category) {
    const listArea = el("div");
    let query = "";
    function render() {
      const q = query.trim().toLowerCase();
      const terms = category.terms.filter((t) => (!q || termSearchText(t).includes(q)) && termVisible(t));
      setChildren(listArea,
        el("p", { class: "lead", text: `${genre.name} ／ 用語を1つ選んで解くこともできます。${terms.length} / ${category.terms.length}語を表示中` }),
        terms.length
          ? el("div", { class: "list" }, terms.map((t) => termItem(t, false, render)))
          : el("div", { class: "empty", text: category.terms.length ? "条件に合う用語がありません。" : "このカテゴリにはまだ用語がありません。" })
      );
    }
    const search = el("input", { type: "search", class: "search", placeholder: "このカテゴリの用語を検索", "aria-label": "このカテゴリの用語を検索" });
    search.addEventListener("input", () => { query = search.value; render(); });
    render();
    return el("section", {}, [
      listHead(category.name, category.terms, `term:${genre.name}/${category.name}`, render),
      playAllButton(category.name, category.terms),
      search,
      termViewBar(render),
      listArea,
    ]);
  }

  // ---------- 設定 ----------
  // source = { title, items, mixed }。mixed は複数の用語の問題が混ざっているとき

  function settingsScreen(source) {
    const settings = { ...DEFAULT_SETTINGS, ...loadJSON(SETTINGS_KEY, {}) };
    let tagFilter = null; // null = すべて
    // 難易度は複数選べる。前回選んだ難易度を引き継ぐ。
    // Lv.5 を追加する前に保存した設定には 5 が入っていないので、そのときは Lv.5 も選んだ状態にする
    const savedLevels = settings.levels && settings.levelsV !== 5 ? [...settings.levels, 5] : settings.levels;
    const levels = new Set(savedLevels || LEVELS.map((l) => l.value));
    const filtered = () =>
      source.items.filter((i) => (!tagFilter || hasTag(i, tagFilter)) && levels.has(levelOf(i)));

    function segmented(options, current, onSelect) {
      const wrap = el("div", { class: "segmented" });
      for (const [value, label] of options) {
        const btn = el("button", { type: "button", class: value === current ? "active" : "", text: label });
        btn.addEventListener("click", () => {
          wrap.querySelectorAll("button").forEach((b) => b.classList.remove("active"));
          btn.classList.add("active");
          onSelect(value);
        });
        wrap.append(btn);
      }
      return wrap;
    }

    const lead = el("p", { class: "lead" });

    // タグで絞り込み（用語から来たときだけ。タグから来たときは絞り込み済み）
    const usedTags = source.mixed ? [] : allTagNames().filter((t) => source.items.some((i) => hasTag(i, t)));
    const tagField = usedTags.length
      ? el("div", { class: "field" }, [
          el("span", { class: "field-label", text: "出題する問題" }),
          segmented(
            [[null, "すべて"], ...usedTags.map((t) => [t, tagLabel(t)])],
            null,
            (v) => { tagFilter = v; updateCount(); }
          ),
        ])
      : null;

    // 難易度（複数選択）。問題がない難易度は押せない。説明は情報・テクノロジーの問題が含まれるときだけ試験名にする
    const itSource = source.items.some((i) => i.term.genre === IT_GENRE);
    const levelWrap = el("div", { class: "segmented" });
    for (const l of LEVELS) {
      const n = source.items.filter((i) => levelOf(i) === l.value).length;
      if (l.value === 0 && n === 0) continue; // 未設定の問題がなければ出さない
      const btn = el("button", {
        type: "button",
        class: levels.has(l.value) && n ? "active" : "",
        disabled: n === 0,
        title: levelDesc(l, itSource),
        text: `${l.label}（${n}）`,
        onclick: () => {
          if (levels.has(l.value)) levels.delete(l.value);
          else levels.add(l.value);
          btn.classList.toggle("active", levels.has(l.value));
          updateCount();
        },
      });
      levelWrap.append(btn);
    }
    const levelField = el("div", { class: "field" }, [
      el("span", { class: "field-label", text: "難易度（複数選べます）" }),
      levelWrap,
      el("p", { class: "field-hint", text: LEVELS.filter((l) => l.value).map((l) => `${l.label}：${levelDesc(l, itSource)}`).join("　") }),
    ]);

    // 回答時間
    const customTime = el("input", {
      type: "number", min: 1, max: 600,
      value: TIME_OPTIONS.includes(settings.timeLimit) ? "" : settings.timeLimit,
      placeholder: "任意",
    });
    const timeSeg = segmented(
      TIME_OPTIONS.map((s) => [s, s === 0 ? "制限なし" : `${s}秒`]),
      settings.timeLimit,
      (v) => { settings.timeLimit = v; customTime.value = ""; }
    );
    customTime.addEventListener("input", () => {
      const v = parseInt(customTime.value, 10);
      if (v > 0) {
        settings.timeLimit = v;
        timeSeg.querySelectorAll("button").forEach((b) => b.classList.remove("active"));
      }
    });

    // 問題数
    const countInput = el("input", { type: "number", min: 1 });
    const countTotal = el("span");
    const allCheck = el("input", { type: "checkbox", checked: settings.count === 0 });
    allCheck.addEventListener("change", () => { countInput.disabled = allCheck.checked; });

    function updateCount() {
      const n = filtered().length;
      lead.textContent = `全${n}問 ／ 出題の設定をしてください。`;
      countInput.max = n;
      countInput.value = Math.min(settings.count || n, n);
      countInput.disabled = allCheck.checked;
      countTotal.textContent = `問 ／ ${n}問`;
      startBtn.disabled = n === 0;
    }

    // 出題順
    const orderSeg = segmented(
      [["sequential", "登録順"], ["random", "ランダム"]],
      settings.order,
      (v) => { settings.order = v; }
    );

    function start() {
      const items = filtered();
      settings.count = allCheck.checked
        ? 0
        : Math.min(items.length, Math.max(1, parseInt(countInput.value, 10) || items.length));
      settings.levels = [...levels];
      settings.levelsV = 5; // Lv.5 がある状態で保存した印
      saveJSON(SETTINGS_KEY, settings);
      go(quizScreen, source, pickQuestions(items, settings), settings);
    }

    const startBtn = el("button", { class: "primary-btn", type: "button", text: "スタート", onclick: start });
    updateCount();

    // 採点のしかた
    const MODE_HINTS = {
      instant: "1問ずつ答え合わせ：答えるとすぐに正解・不正解と解説が出ます。はじめての用語の練習におすすめです。",
      exam: "本番形式：CBT試験のように全問に答えてから「試験終了」で採点。前の問題に戻って答えを変えたり、「後で見直す」を付けたりできます。",
    };
    const modeHint = el("p", { class: "field-hint", text: MODE_HINTS[settings.mode] || MODE_HINTS.instant });
    const modeSeg = segmented(
      [["instant", "1問ずつ答え合わせ"], ["exam", "最後にまとめて採点（本番形式）"]],
      settings.mode,
      (v) => { settings.mode = v; modeHint.textContent = MODE_HINTS[v]; }
    );

    return el("section", {}, [
      el("h2", { text: source.term ? termTitle(source.term) : source.title }),
      lead,
      termExplanation(source.term),
      el("div", { class: "card" }, [
        el("div", { class: "field" }, [
          el("span", { class: "field-label", text: "採点のしかた" }),
          modeSeg,
          modeHint,
        ]),
        tagField,
        levelField,
        el("div", { class: "field" }, [
          el("span", { class: "field-label", text: "回答時間（1問あたり）" }),
          timeSeg,
          el("div", { class: "inline", style: "margin-top:8px" }, [customTime, "秒（自由に入力）"]),
          el("p", { class: "field-hint", text: "本番形式では「1問あたりの時間 × 問題数」が全体の制限時間になります。" }),
        ]),
        el("div", { class: "field" }, [
          el("span", { class: "field-label", text: "問題数" }),
          el("div", { class: "inline" }, [el("label", { class: "check" }, [allCheck, "全問"]), countInput, countTotal]),
        ]),
        el("div", { class: "field" }, [
          el("span", { class: "field-label", text: "出題順" }),
          orderSeg,
          el("p", { class: "field-hint", text: "選択肢の並びは毎回ランダムです。" }),
        ]),
      ]),
      el("div", { class: "actions sticky-start" }, [startBtn]),
    ]);
  }

  function pickQuestions(items, settings) {
    const list = settings.order === "random" ? shuffle(items) : items.slice();
    return settings.count ? list.slice(0, settings.count) : list;
  }

  // ---------- クイズ（CBT方式の画面） ----------
  // settings.mode が "instant" なら1問ずつ答え合わせ、それ以外は最後にまとめて採点（本番形式）

  function quizScreen(source, questions, settings) {
    return settings.mode === "instant"
      ? instantQuiz(source, questions, settings)
      : examQuiz(source, questions, settings);
  }

  function formatTime(ms) {
    const s = Math.max(0, Math.ceil(ms / 1000));
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
  }

  // CBT の画面の枠。上：問題番号・残り時間、中：問題（本番形式では問題一覧も）、下：移動ボタン
  function cbtFrame({ head, body, side, foot, showSide }) {
    return el("div", { class: "cbt" }, [
      el("div", { class: "cbt-head" }, head),
      el("div", { class: `cbt-main${side ? " has-side" : ""}${showSide ? " show-side" : ""}` }, [
        el("div", { class: "cbt-body" }, body),
        side ? el("aside", { class: "cbt-side" }, side) : null,
      ]),
      el("div", { class: "cbt-foot" }, foot),
    ]);
  }

  // 選択肢。○ ア 選択肢の文 の形で表示する
  function choiceButton(i, text, onclick) {
    return el("button", { class: "choice", type: "button", onclick }, [
      el("span", { class: "radio" }),
      el("span", { class: "mark", text: MARKS[i] }),
      el("span", { class: "choice-text", text }),
    ]);
  }

  function navButton(text, onclick, { key, primary, disabled, extraClass } = {}) {
    return el("button", {
      class: `nav-btn${primary ? " primary" : ""}${extraClass ? ` ${extraClass}` : ""}`,
      type: "button", text, onclick, disabled, "data-key": key,
    });
  }

  // 回答中に使うメモ帳。キーボードで書く「テキスト」と、マウスや指で書く「手書き」がある。
  // 1回のクイズの間だけ内容を残し、問題を移動しても消えない（計算用紙のように、クイズを終えると消える）
  function memoPad() {
    let mode = "text";
    let tool = "pen";

    const textarea = el("textarea", { class: "memo-text", placeholder: "計算や気づいたことを自由に書けます", spellcheck: "false" });
    const canvas = el("canvas", { class: "memo-canvas" });
    const ctx = canvas.getContext("2d");
    const canvasWrap = el("div", { class: "memo-canvas-wrap" }, [canvas]);

    // 手書き：キャンバスの大きさを表示サイズに合わせる。描いた内容は引き継ぐ
    function fitCanvas() {
      const ratio = window.devicePixelRatio || 1;
      const w = Math.round(canvasWrap.clientWidth * ratio);
      const h = Math.round(canvasWrap.clientHeight * ratio);
      if (!w || !h || (w === canvas.width && h === canvas.height)) return;
      const copy = document.createElement("canvas");
      copy.width = canvas.width;
      copy.height = canvas.height;
      if (canvas.width && canvas.height) copy.getContext("2d").drawImage(canvas, 0, 0);
      canvas.width = w;
      canvas.height = h;
      ctx.drawImage(copy, 0, 0);
    }
    new ResizeObserver(fitCanvas).observe(canvasWrap);

    let drawing = false;
    function point(e) {
      const r = canvas.getBoundingClientRect();
      return [(e.clientX - r.left) * (canvas.width / r.width), (e.clientY - r.top) * (canvas.height / r.height)];
    }
    canvas.addEventListener("pointerdown", (e) => {
      drawing = true;
      canvas.setPointerCapture(e.pointerId);
      const ratio = window.devicePixelRatio || 1;
      ctx.globalCompositeOperation = tool === "eraser" ? "destination-out" : "source-over";
      ctx.strokeStyle = getComputedStyle(document.documentElement).getPropertyValue("--text").trim() || "#000";
      ctx.lineWidth = (tool === "eraser" ? 18 : 2.5) * ratio;
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.beginPath();
      ctx.moveTo(...point(e));
      ctx.lineTo(...point(e)); // クリックしただけでも点が残るように
      ctx.stroke();
    });
    canvas.addEventListener("pointermove", (e) => {
      if (!drawing) return;
      ctx.lineTo(...point(e));
      ctx.stroke();
    });
    const endDraw = () => { drawing = false; };
    canvas.addEventListener("pointerup", endDraw);
    canvas.addEventListener("pointercancel", endDraw);

    const modeBtns = el("div", { class: "memo-modes" });
    const toolBtns = el("div", { class: "memo-tools" });
    const body = el("div", { class: "memo-body" });

    function renderPanel() {
      setChildren(modeBtns, ...[["text", "テキスト"], ["draw", "手書き"]].map(([value, label]) =>
        el("button", {
          type: "button", class: `memo-mode${mode === value ? " active" : ""}`, text: label,
          onclick: () => { mode = value; renderPanel(); if (mode === "text") textarea.focus(); },
        })
      ));
      setChildren(toolBtns,
        mode === "draw"
          ? el("span", { class: "memo-tool-group" }, [["pen", "ペン"], ["eraser", "消しゴム"]].map(([value, label]) =>
              el("button", {
                type: "button", class: `memo-tool${tool === value ? " active" : ""}`, text: label,
                onclick: () => { tool = value; renderPanel(); },
              })
            ))
          : null,
        el("button", {
          type: "button", class: "memo-tool", text: "全部消す",
          onclick: () => {
            if (mode === "text") { textarea.value = ""; textarea.focus(); }
            else ctx.clearRect(0, 0, canvas.width, canvas.height);
          },
        })
      );
      setChildren(body, mode === "text" ? textarea : canvasWrap);
      if (mode === "draw") fitCanvas();
    }

    return floatingTool({
      name: "メモ",
      headExtra: modeBtns,
      children: [body, toolBtns],
      onOpen: () => {
        renderPanel();
        if (mode === "text") textarea.focus();
      },
    });
  }

  // 回答中に使う電卓。ボタンかキーボードで式を入力し、「=」か Enter で計算する。
  // + − × ÷ のほか、かっこ、べき乗（^）、割った余り（mod）が使える。計算の履歴はクイズの間だけ残る
  function calcPad() {
    const input = el("input", {
      type: "text", class: "calc-input", placeholder: "0", spellcheck: "false", autocomplete: "off",
      "aria-label": "計算式",
    });
    const history = el("div", { class: "calc-history" });

    function insert(text) {
      const start = input.selectionStart ?? input.value.length;
      const end = input.selectionEnd ?? input.value.length;
      input.setRangeText(text, start, end, "end");
      input.focus();
    }

    function calculate() {
      const expr = input.value.trim();
      if (!expr) return;
      try {
        const result = String(Number(evaluateExpression(expr).toPrecision(15)));
        history.classList.remove("error");
        history.textContent = `${expr} =`;
        input.value = result;
      } catch (err) {
        history.classList.add("error");
        history.textContent = err.message;
      }
      input.focus();
    }

    input.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && !e.isComposing) { e.preventDefault(); calculate(); }
    });

    const key = (label, onclick, cls = "") => el("button", { type: "button", class: `calc-key ${cls}`, text: label, onclick });
    const ins = (label, text = label, cls = "") => key(label, () => insert(text), cls);
    const keys = el("div", { class: "calc-keys" }, [
      key("C", () => { input.value = ""; history.textContent = ""; history.classList.remove("error"); input.focus(); }, "fn"),
      key("⌫", () => {
        const start = input.selectionStart ?? input.value.length;
        const end = input.selectionEnd ?? input.value.length;
        if (start === end && start > 0) input.setRangeText("", start - 1, end, "end");
        else input.setRangeText("", start, end, "end");
        input.focus();
      }, "fn"),
      ins("(", "(", "fn"), ins(")", ")", "fn"),
      ins("7"), ins("8"), ins("9"), ins("÷", "÷", "op"),
      ins("4"), ins("5"), ins("6"), ins("×", "×", "op"),
      ins("1"), ins("2"), ins("3"), ins("−", "−", "op"),
      ins("0"), ins("."), ins("^", "^", "op"), ins("+", "+", "op"),
      ins("mod", " mod ", "op"),
      key("=", calculate, "eq"),
    ]);

    return floatingTool({
      name: "電卓",
      children: [el("div", { class: "calc-display" }, [history, input]), keys],
      extraClass: "calc-panel",
      onOpen: () => input.focus(),
    });
  }

  // 電卓の式を計算する（eval は使わない）。優先順位は ^ ＞ 単項の − ＞ × ÷ mod ＞ + −。^ は右から計算する
  function evaluateExpression(text) {
    const src = text.replace(/×/g, "*").replace(/÷/g, "/").replace(/[−–]/g, "-").replace(/\s+/g, "");
    const tokens = src.match(/\d+\.?\d*|\.\d+|mod|[-+*/^()]/gi) || [];
    if (tokens.join("") !== src) throw new Error("使えない文字が入っています");
    let i = 0;
    const peek = () => (tokens[i] || "").toLowerCase();
    const fail = () => { throw new Error("式が正しくありません"); };

    function sum() {
      let v = product();
      while (peek() === "+" || peek() === "-") v = tokens[i++] === "+" ? v + product() : v - product();
      return v;
    }
    function product() {
      let v = unary();
      while (["*", "/", "mod"].includes(peek())) {
        const op = tokens[i++].toLowerCase();
        const r = unary();
        v = op === "*" ? v * r : op === "/" ? v / r : ((v % r) + r) % r;
      }
      return v;
    }
    function unary() {
      if (peek() === "-") { i++; return -unary(); }
      if (peek() === "+") { i++; return unary(); }
      return power();
    }
    function power() {
      const base = primary();
      if (peek() === "^") { i++; return base ** unary(); }
      return base;
    }
    function primary() {
      const t = tokens[i++];
      if (t === "(") {
        const v = sum();
        if (tokens[i++] !== ")") fail();
        return v;
      }
      if (t !== undefined && /^[\d.]/.test(t)) return parseFloat(t);
      return fail();
    }

    const value = sum();
    if (i !== tokens.length) fail();
    if (!Number.isFinite(value)) throw new Error("計算できません（0 で割った など）");
    return value;
  }

  // メモ帳や電卓のように、画面の上に浮かべて使う道具。見出しをドラッグして動かせる。
  // panel は画面を描き直すたびに root に付け直し、button() は下のボタン列に置く
  function floatingTool({ name, headExtra, children, extraClass = "", onOpen }) {
    let open = false;
    let toggleBtn = null;

    const head = el("div", { class: "memo-head" }, [
      el("span", { class: "memo-title", text: name }),
      headExtra,
      el("button", { type: "button", class: "memo-close", title: `${name}を閉じる`, text: "×", onclick: () => toggle() }),
    ]);
    const panel = el("div", { class: `memo-panel ${extraClass}`, hidden: true }, [head, ...children]);
    head.addEventListener("pointerdown", (e) => {
      if (e.target.closest("button")) return;
      const r = panel.getBoundingClientRect();
      const dx = e.clientX - r.left;
      const dy = e.clientY - r.top;
      head.setPointerCapture(e.pointerId);
      const move = (ev) => {
        const left = Math.min(Math.max(0, ev.clientX - dx), window.innerWidth - r.width);
        const top = Math.min(Math.max(0, ev.clientY - dy), window.innerHeight - r.height);
        Object.assign(panel.style, { left: `${left}px`, top: `${top}px`, right: "auto", bottom: "auto" });
      };
      const up = () => {
        head.removeEventListener("pointermove", move);
        head.removeEventListener("pointerup", up);
      };
      head.addEventListener("pointermove", move);
      head.addEventListener("pointerup", up);
    });

    function toggle() {
      open = !open;
      panel.hidden = !open;
      if (toggleBtn) {
        toggleBtn.textContent = open ? `${name}を閉じる` : name;
        toggleBtn.classList.toggle("active", open);
      }
      if (open) onOpen?.();
    }

    return {
      panel,
      button() {
        toggleBtn = navButton(open ? `${name}を閉じる` : name, toggle, { extraClass: `tool-toggle${open ? " active" : ""}` });
        return toggleBtn;
      },
    };
  }

  // 本番形式：全問に答えてから「試験終了」で採点する
  function examQuiz(source, questions, settings) {
    // 選択肢の並びは問題ごとに最初に1回だけ決める（前後に移動しても変わらない）
    const states = questions.map((q) => ({ order: shuffle(q.choices.map((_, i) => i)), selected: null, flag: false }));
    let index = 0;
    let showList = false; // 狭い画面で問題一覧を開いているか
    let finished = false;
    const root = el("section", { class: "cbt-screen" });
    const timeLabel = el("span", { class: "cbt-time" });
    const memo = memoPad();
    const calc = calcPad();

    function finish() {
      if (finished) return;
      finished = true;
      stopTimer();
      playSound("finish");
      const results = questions.map((q, i) => ({
        question: q,
        selected: states[i].selected,
        correct: states[i].selected === q.answer,
        order: states[i].order,
      }));
      // 戻るで結果から試験に戻らないよう、履歴を差し替える
      replace(resultScreen, source, results, settings);
    }

    function confirmFinish() {
      const unanswered = states.filter((s) => s.selected === null).length;
      const flagged = states.filter((s) => s.flag).length;
      const close = () => overlay.remove();
      const overlay = el("div", { class: "modal-backdrop", onclick: (e) => { if (e.target === overlay) close(); } }, [
        el("div", { class: "modal", role: "dialog", "aria-modal": "true" }, [
          el("p", { class: "modal-title", text: "試験を終了して採点しますか？" }),
          unanswered ? el("p", { class: "modal-warn", text: `未回答の問題が ${unanswered}問 あります。` }) : null,
          flagged ? el("p", { class: "modal-warn", text: `「後で見直す」が付いた問題が ${flagged}問 あります。` }) : null,
          !unanswered && !flagged ? el("p", { text: "すべての問題に回答しています。" }) : null,
          el("div", { class: "modal-actions" }, [
            navButton("問題に戻る", close, { extraClass: "modal-cancel" }),
            navButton("終了して採点する", finish, { primary: true }),
          ]),
        ]),
      ]);
      root.append(overlay);
      overlay.querySelector(".modal-cancel").focus();
    }

    function moveTo(i) {
      index = i;
      showList = false;
      render();
    }

    function questionList() {
      const answered = states.filter((s) => s.selected !== null).length;
      return [
        el("p", { class: "q-list-title", text: `問題一覧（回答済み ${answered} / ${questions.length}）` }),
        el("div", { class: "q-grid" }, states.map((s, i) =>
          el("button", {
            type: "button",
            class: ["q-cell", s.selected !== null && "answered", s.flag && "flagged", i === index && "current"].filter(Boolean).join(" "),
            title: `問${i + 1}：${s.selected !== null ? "回答済み" : "未回答"}${s.flag ? "・後で見直す" : ""}`,
            text: String(i + 1),
            onclick: () => moveTo(i),
          })
        )),
        el("div", { class: "q-legend" }, [
          el("span", {}, [el("span", { class: "q-cell mini answered" }), "回答済み"]),
          el("span", {}, [el("span", { class: "q-cell mini" }), "未回答"]),
          el("span", {}, [el("span", { class: "q-cell mini flagged" }), "後で見直す"]),
        ]),
      ];
    }

    function render() {
      const q = questions[index];
      const s = states[index];
      const isFirst = index === 0;
      const isLast = index === questions.length - 1;

      const choiceBtns = s.order.map((orig, i) => {
        const btn = choiceButton(i, q.choices[orig], () => { s.selected = orig; render(); });
        if (s.selected === orig) btn.classList.add("selected");
        return btn;
      });
      const flag = el("input", { type: "checkbox", checked: s.flag });
      flag.addEventListener("change", () => { s.flag = flag.checked; render(); });

      setChildren(root, cbtFrame({
        head: [
          el("span", { class: "cbt-num", text: `問${index + 1}` }),
          el("span", { class: "cbt-count", text: `/ ${questions.length}問` }),
          el("span", { class: "cbt-term", text: source.hideTerm ? source.title : source.mixed ? q.term.name : source.title }),
          el("label", { class: "cbt-flag" }, [flag, "後で見直す"]),
          timeLabel,
        ],
        body: [
          levelBadge(q),
          el("p", { class: "question-text", text: q.question }),
          el("div", { class: "choices" }, choiceBtns),
          tagEditor(q),
        ],
        side: questionList(),
        showSide: showList,
        foot: [
          navButton("◀ 前の問題", () => moveTo(index - 1), { key: "prev", disabled: isFirst }),
          navButton(showList ? "問題一覧を閉じる" : "問題一覧", () => { showList = !showList; render(); }, { extraClass: "list-toggle" }),
          navButton("次の問題 ▶", () => moveTo(index + 1), { key: "next", disabled: isLast, primary: !isLast }),
          memo.button(),
          calc.button(),
          el("span", { class: "spacer" }),
          navButton("試験終了", confirmFinish, { primary: isLast, extraClass: "finish" }),
        ],
      }));
      root.append(memo.panel, calc.panel);
    }

    // 時間。制限ありなら「1問あたりの時間 × 問題数」（テストでは試験ごとの時間）から減らしていき、
    // 0 になったら採点する。制限なしなら経過時間
    const limitMs = settings.totalMs || (settings.timeLimit || 0) * 1000 * questions.length;
    const startAt = performance.now();
    let warned = false;
    playSound("start");
    const tick = (now) => {
      const elapsed = now - startAt;
      if (limitMs) {
        const remain = limitMs - elapsed;
        timeLabel.textContent = `残り ${formatTime(remain)}`;
        const low = remain <= Math.min(5 * 60000, limitMs * 0.1);
        timeLabel.classList.toggle("low", low);
        if (low && !warned) { warned = true; playSound("warn"); }
        if (remain <= 0) { finish(); return; }
      } else {
        timeLabel.textContent = `経過 ${formatTime(elapsed)}`;
      }
      timerId = requestAnimationFrame(tick);
    };
    timerId = requestAnimationFrame(tick);

    render();
    return root;
  }

  // 1問ずつ答え合わせ：選ぶとすぐに正解・解説を表示する
  function instantQuiz(source, questions, settings) {
    const results = [];
    let index = 0;
    let streak = 0; // 連続正解
    const root = el("section", { class: "cbt-screen" });
    // テストで制限時間ありのときは、試験全体の残り時間で管理する（答え合わせを見ている間も減る）
    const quizStart = performance.now();
    const deadline = settings.totalMs ? quizStart + settings.totalMs : 0;
    let warned = false;
    let ended = false;
    const memo = memoPad();
    const calc = calcPad();
    if (settings.exam) playSound("start");

    // 結果画面へ。まだ答えていない問題は未回答（不正解）にする
    function finishNow() {
      if (ended) return;
      ended = true;
      stopTimer();
      for (let i = results.length; i < questions.length; i++) {
        const q = questions[i];
        results.push({ question: q, selected: null, correct: false, order: q.choices.map((_, j) => j), unanswered: true });
      }
      if (settings.exam) playSound("finish");
      replace(resultScreen, source, results, settings); // 戻るで結果からクイズに戻らないよう、履歴を差し替える
    }

    function render() {
      stopTimer();
      const q = questions[index];
      // 選択肢は毎回ランダムに並べる。order[i] = 元の選択肢番号
      const order = shuffle(q.choices.map((_, i) => i));
      const isLast = index === questions.length - 1;
      let answered = false;

      const timerBar = el("div", { class: "timer-bar" });
      const timeLabel = el("span", { class: "cbt-time" });
      const feedbackArea = el("div");
      const nextBtn = navButton(isLast ? "結果を見る ▶" : "次の問題 ▶", () => {
        if (isLast) finishNow();
        else { index++; render(); }
      }, { key: "next", primary: true, disabled: true });
      const choiceBtns = order.map((orig, i) => choiceButton(i, q.choices[orig], () => answer(orig)));

      function answer(selected) {
        if (answered || ended) return;
        answered = true;
        const correct = selected === q.answer;
        results.push({ question: q, selected, correct, order });
        playSound(correct ? "correct" : "wrong");
        streak = correct ? streak + 1 : 0;
        scoreLabel.textContent = scoreText();
        progressFill.style.width = `${(results.length / questions.length) * 100}%`;

        choiceBtns.forEach((btn, i) => {
          btn.disabled = true;
          if (order[i] === selected) btn.classList.add("selected");
          if (order[i] === q.answer) btn.classList.add("correct");
          else if (order[i] === selected) btn.classList.add("wrong");
        });

        const title = correct ? (streak >= 2 ? `正解！ ${streak}問連続` : "正解！") : selected === null ? "時間切れ" : "不正解";
        setChildren(
          feedbackArea,
          el("div", { class: `feedback ${correct ? "correct" : "wrong"}` }, [
            el("p", { class: "feedback-title", text: title }),
            correct ? null : el("p", { text: `正解：${q.choices[q.answer]}` }),
          ]),
          explanationBlock(q, order),
          termExplanation(q.term)
        );
        nextBtn.disabled = false;
        nextBtn.focus({ preventScroll: true });
        // 答え合わせが画面の外にあるとき（スマホなど）は、見えるところまで動かす
        const box = feedbackArea.getBoundingClientRect();
        if (box.top > window.innerHeight - 80) feedbackArea.scrollIntoView({ behavior: "smooth", block: "start" });
      }

      const scoreText = () => {
        const ok = results.filter((r) => r.correct).length;
        return `正解 ${ok}${streak >= 2 ? ` ・ ${streak}連続` : ""}`;
      };
      const scoreLabel = el("span", { class: "cbt-score", text: scoreText() });
      const progressFill = el("div", { class: "progress-fill", style: `width:${(results.length / questions.length) * 100}%` });

      setChildren(root, cbtFrame({
        head: [
          el("span", { class: "cbt-num", text: `問${index + 1}` }),
          el("span", { class: "cbt-count", text: `/ ${questions.length}問` }),
          el("span", { class: "cbt-term", text: source.hideTerm ? source.title : source.mixed ? q.term.name : source.title }),
          settings.exam ? null : scoreLabel,
          timeLabel,
        ],
        body: [
          el("div", { class: "progress", role: "progressbar", "aria-valuemin": 0, "aria-valuemax": questions.length, "aria-valuenow": results.length }, [progressFill]),
          settings.timeLimit ? el("div", { class: "timer" }, [timerBar]) : null,
          levelBadge(q),
          el("p", { class: "question-text", text: q.question }),
          el("div", { class: "choices" }, choiceBtns),
          tagEditor(q),
          feedbackArea,
        ],
        foot: [
          settings.exam
            ? navButton("試験終了", () => {
                if (confirm("試験を終了して採点しますか？\nまだ答えていない問題は不正解になります。")) finishNow();
              }, { extraClass: "finish" })
            : null,
          memo.button(),
          calc.button(),
          el("span", { class: "spacer" }),
          nextBtn,
        ],
      }));
      root.append(memo.panel, calc.panel);

      // 時間。1問ごとの制限時間（練習）、試験全体の制限時間（テスト）、経過時間（制限なしのテスト）
      if (!settings.timeLimit && !deadline && !settings.exam) return;
      const limitMs = settings.timeLimit * 1000;
      const qStart = performance.now();
      const tick = (now) => {
        if (deadline) {
          const remain = deadline - now;
          if (!settings.timeLimit) {
            timeLabel.textContent = `残り ${formatTime(Math.max(0, remain))}`;
            const low = remain <= Math.min(5 * 60000, settings.totalMs * 0.1);
            timeLabel.classList.toggle("low", low);
            if (low && !warned) { warned = true; playSound("warn"); }
          }
          if (remain <= 0) { finishNow(); return; }
        } else if (!settings.timeLimit) {
          timeLabel.textContent = `経過 ${formatTime(now - quizStart)}`;
        }
        if (settings.timeLimit && !answered) {
          const remain = Math.max(0, limitMs - (now - qStart));
          timerBar.style.width = `${(remain / limitMs) * 100}%`;
          timerBar.classList.toggle("low", remain <= Math.min(5000, limitMs * 0.3));
          timeLabel.textContent = `残り ${Math.ceil(remain / 1000)}秒`;
          timeLabel.classList.toggle("low", remain <= Math.min(5000, limitMs * 0.3));
          if (remain <= 0) answer(null);
        }
        // 1問ごとの制限時間だけの練習では、答えたら止める
        if (answered && !deadline && !settings.exam) return;
        timerId = requestAnimationFrame(tick);
      };
      timerId = requestAnimationFrame(tick);
    }

    render();
    return root;
  }

  // 数字キー 1〜4 / A〜D で回答（ア〜エの順。3択ならア〜ウ）、← → で前後の問題、Enter で次へ
  document.addEventListener("keydown", (e) => {
    const modal = app.querySelector(".modal-backdrop");
    if (modal) {
      if (e.key === "Escape") modal.remove(); // 確認画面を閉じる
      return;
    }
    const typing = ["INPUT", "TEXTAREA"].includes(e.target.tagName);
    // Esc で一つ前の画面に戻る（入力欄では入力のじゃまをしない）
    if (e.key === "Escape" && !typing && !backBtn.hidden) {
      back();
      return;
    }
    if (typing) return;
    // Space で単語カードを裏返す
    if (e.key === " ") {
      const card = app.querySelector('[data-key="flip"]');
      if (card) { e.preventDefault(); card.click(); }
      return;
    }
    if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
      const btn = app.querySelector(`[data-key="${e.key === "ArrowLeft" ? "prev" : "next"}"]`);
      if (btn && !btn.disabled) { e.preventDefault(); btn.click(); }
      return;
    }
    if (e.key.length !== 1) return;
    const key = e.key.toUpperCase();
    const i = "1234".includes(key) ? "1234".indexOf(key) : "ABCD".indexOf(key);
    const choices = app.querySelectorAll(".choice");
    if (i >= 0 && choices[i] && !choices[i].disabled) choices[i].click();
  });

  // ---------- 結果 ----------

  // タイトル画面に戻る（ブラウザの履歴もタイトルまで戻す）
  function goTitle() {
    if (history.length > 1) window.history.go(1 - history.length);
  }
  const titleBtn = () => el("button", { class: "secondary-btn", type: "button", text: "タイトルに戻る", onclick: goTitle });

  function resultScreen(source, results, settings) {
    const correctCount = results.filter((r) => r.correct).length;
    const wrongQuestions = results.filter((r) => !r.correct).map((r) => r.question);
    const rate = Math.round((correctCount / results.length) * 100);

    // 振り返りの各問題に、その用語の「覚えた」ボタンを付ける。同じ用語の問題が複数あるときは、どのボタンも同じ状態にそろえる
    const learnButtons = new Map(); // 用語名 → その用語のボタンの一覧
    function paintLearn(term) {
      const on = isLearned(term);
      for (const btn of learnButtons.get(term.name) || []) {
        btn.classList.toggle("on", on);
        btn.textContent = on ? "✓ 覚えた" : "覚えた";
        btn.title = on ? `「${term.name}」の「覚えた」を外す` : `「${term.name}」を覚えた用語にする`;
        btn.setAttribute("aria-pressed", on ? "true" : "false");
      }
    }
    function learnButton(term) {
      const btn = el("button", { type: "button", class: "small-btn learn-btn review-learn" });
      btn.addEventListener("click", () => { toggleLearned(term); paintLearn(term); });
      if (!learnButtons.has(term.name)) learnButtons.set(term.name, []);
      learnButtons.get(term.name).push(btn);
      paintLearn(term);
      return btn;
    }

    const review = results.map((r) => {
      const q = r.question;
      return el("div", { class: `review-item ${r.correct ? "" : "wrong"}` }, [
        el("div", { class: "review-meta" }, [levelBadge(q), el("span", { class: "review-term", text: termTitle(q.term) }), learnButton(q.term)]),
        el("p", { class: "q", text: `${r.correct ? "○" : "×"} ${q.question}` }),
        el("p", {
          class: "a",
          text: r.correct
            ? `正解：${q.choices[q.answer]}`
            : `あなたの回答：${r.selected === null ? (settings.mode === "instant" && !r.unanswered ? "時間切れ" : "未回答") : q.choices[r.selected]} ／ 正解：${q.choices[q.answer]}`,
        }),
        explanationBlock(q)
          ? el("details", { class: "review-explain" }, [el("summary", { text: "解説を見る" }), explanationBlock(q, r.order)])
          : null,
        tagEditor(q),
      ]);
    });

    // テストのときは、間違えた問題を「1問ずつ答え合わせ」で練習できるようにする
    const practiceSettings = settings.exam
      ? { ...DEFAULT_SETTINGS, mode: "instant", timeLimit: 0 }
      : settings;

    return el("section", {}, [
      el("h2", { text: `${source.term ? termTitle(source.term) : source.title} の結果` }),
      settings.exam
        ? examScoreCard(settings.exam, results)
        : el("div", { class: "card score" }, [
            el("div", { class: "score-num", text: `${correctCount} / ${results.length}` }),
            el("div", { class: "score-rate", text: `正答率 ${rate}%` }),
          ]),
      el("div", { class: "actions" }, settings.exam
        ? [
            wrongQuestions.length
              ? el("button", {
                  class: "primary-btn", type: "button", text: `間違えた${wrongQuestions.length}問を練習する（1問ずつ答え合わせ）`,
                  onclick: () => replace(quizScreen, { title: `${source.title}：間違えた問題`, items: wrongQuestions, mixed: true }, wrongQuestions, practiceSettings),
                })
              : null,
            el("button", {
              class: wrongQuestions.length ? "secondary-btn" : "primary-btn", type: "button", text: "もう一度受験する（問題は選び直し）",
              onclick: () => startExam(settings.exam, true),
            }),
            el("button", { class: "secondary-btn", type: "button", text: "試験の説明に戻る", onclick: back }),
            titleBtn(),
          ]
        : [
            wrongQuestions.length
              ? el("button", {
                  class: "primary-btn", type: "button", text: `間違えた${wrongQuestions.length}問をもう一度`,
                  onclick: () => replace(quizScreen, source, wrongQuestions, settings),
                })
              : null,
            el("button", {
              class: wrongQuestions.length ? "secondary-btn" : "primary-btn", type: "button", text: "同じ問題をもう一度",
              onclick: () => replace(quizScreen, source, pickQuestions(results.map((r) => r.question), { ...settings, count: 0 }), settings),
            }),
            source.quick
              ? el("button", { class: "secondary-btn", type: "button", text: "別の10問で遊ぶ", onclick: () => replace(quizScreen, source, quickQuestions(), settings) })
              : el("button", { class: "secondary-btn", type: "button", text: "設定を変える", onclick: back }),
            source.quick
              ? null
              : el("button", {
                  class: "secondary-btn", type: "button", text: source.term ? "用語選択に戻る" : "選択画面に戻る",
                  onclick: () => { if (!backToSelection()) back(); },
                }),
            titleBtn(),
          ]),
      el("h2", { text: "振り返り", class: "section-gap" }),
      el("p", { class: "lead", text: "★やタグを付けると、練習の「タグ」からまとめて解けます。「覚えた」を押すと、その問題の用語を覚えた用語にできます。" }),
      el("div", { class: "review" }, review),
    ]);
  }

  // ======================================================================
  // サウンド
  // 効果音はファイルを使わず、Web Audio API で音を作って鳴らす
  // ======================================================================

  const SOUND_KEY = "remember.sound";
  const sound = { game: 60, click: 40, ...loadJSON(SOUND_KEY, {}) }; // 0〜100
  let audioCtx = null;

  function audio() {
    if (!audioCtx) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return null;
      audioCtx = new Ctx();
    }
    if (audioCtx.state === "suspended") audioCtx.resume();
    return audioCtx;
  }

  // freq の音を start 秒後から dur 秒間鳴らす
  function tone(freq, start, dur, volume, type = "sine") {
    if (volume <= 0) return;
    const ctx = audio();
    if (!ctx) return;
    const t = ctx.currentTime + start;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(volume, t + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(gain).connect(ctx.destination);
    osc.start(t);
    osc.stop(t + dur + 0.05);
  }

  function playSound(name) {
    if (name === "click") {
      tone(1100, 0, 0.05, (sound.click / 100) * 0.2, "triangle");
      return;
    }
    const v = (sound.game / 100) * 0.25;
    switch (name) {
      case "correct": tone(784, 0, 0.12, v); tone(1175, 0.1, 0.3, v); break;
      case "wrong": tone(311, 0, 0.18, v * 0.7, "square"); tone(233, 0.15, 0.35, v * 0.7, "square"); break;
      case "start": tone(523, 0, 0.12, v); tone(659, 0.12, 0.12, v); tone(784, 0.24, 0.3, v); break;
      case "finish": tone(784, 0, 0.15, v); tone(659, 0.15, 0.15, v); tone(1047, 0.3, 0.45, v); break;
      case "warn": tone(988, 0, 0.12, v, "square"); tone(988, 0.2, 0.12, v, "square"); break;
    }
  }

  // ボタンなどを押したときのクリック音
  document.addEventListener("click", (e) => {
    const target = e.target.closest("button, summary, input[type=checkbox], input[type=radio]");
    if (target && !target.disabled && !target.dataset.silent) playSound("click");
  }, true);

  // ======================================================================
  // カラー
  // ======================================================================

  const COLOR_KEY = "remember.color";
  const color = { theme: "auto", accent: "", bg: "", ...loadJSON(COLOR_KEY, {}) };

  function applyColor() {
    const root = document.documentElement;
    if (color.theme === "auto") delete root.dataset.theme;
    else root.dataset.theme = color.theme;
    if (color.accent) {
      root.style.setProperty("--accent", color.accent);
      root.style.setProperty("--accent-soft", `color-mix(in srgb, ${color.accent} 22%, var(--surface))`);
    } else {
      root.style.removeProperty("--accent");
      root.style.removeProperty("--accent-soft");
    }
    if (color.bg) root.style.setProperty("--bg", color.bg);
    else root.style.removeProperty("--bg");
  }
  applyColor();

  // 背景色の明るさ（0〜1）。背景に合わせてライト・ダークを自動で切り替えるのに使う
  function luminance(hex) {
    const n = parseInt(hex.slice(1), 16);
    const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
    return (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  }

  // ======================================================================
  // タイトル画面
  // ======================================================================

  function titleScreen() {
    const menu = [
      ["おまかせ10問", "すぐに遊べる。まだ覚えていない用語からランダムに10問（1問ずつ答え合わせ）", quickPlay],
      ["練習", "ジャンル・カテゴリ・用語・タグを選んで、自分のペースで解く", () => go(homeScreen)],
      ["テスト", "情報処理技術者試験や大学の科目（分野別試験・総合問題）をCBT方式で受ける", () => go(examSelectScreen)],
      ["用語集", "用語を検索・絞り込みして意味を調べる。覚えた用語に印を付ける", () => go(glossaryScreen)],
      ["単語カード", "自分で単語帳を作って、カードをめくって覚える", () => go(wordbookListScreen)],
      ["設定", "サウンド・カラー・問題一覧", () => go(settingsMenuScreen)],
      ["終了", "ゲームを終了する", quit],
    ];
    return el("section", { class: "title-screen" }, [
      el("h1", { class: "title-logo", text: "remember" }),
      el("p", { class: "title-sub", text: "IT用語を覚えるクイズ" }),
      el("div", { class: "title-menu" }, menu.map(([label, desc, onclick], i) =>
        el("button", { class: `title-btn${i === 0 ? " primary" : ""}`, type: "button", title: desc, onclick }, [
          el("span", { class: "title-btn-label", text: label }),
          el("span", { class: "title-btn-desc", text: desc }),
        ])
      )),
    ]);
  }

  // おまかせ10問：覚えた用語の問題をなるべく除いて、ランダムに10問を1問ずつ答え合わせで解く
  const QUICK_COUNT = 10;
  const QUICK_SETTINGS = { ...DEFAULT_SETTINGS, mode: "instant", order: "random", count: QUICK_COUNT, timeLimit: 0 };
  function quickQuestions() {
    const all = allItems();
    const notYet = all.filter((i) => !isLearned(i.term));
    return pickQuestions(notYet.length >= QUICK_COUNT ? notYet : all, QUICK_SETTINGS);
  }
  function quickPlay() {
    go(quizScreen, { title: "おまかせ10問", items: [], mixed: true, quick: true }, quickQuestions(), QUICK_SETTINGS);
  }

  // ブラウザは、ユーザーが自分で開いたタブをページから閉じることを許可していない。
  // 閉じられなかったときは、閉じ方を案内する画面を出す
  function quit() {
    window.close();
    setTimeout(() => { if (!window.closed) go(quitScreen); }, 300);
  }

  function quitScreen() {
    return el("section", { class: "center-screen" }, [
      el("h2", { text: "ゲームを終了します" }),
      el("p", { class: "lead", text: "ブラウザの仕組み上、このページからタブを閉じることができませんでした。" }),
      el("p", { text: "タブの × ボタン、または Ctrl + W（Mac は ⌘ + W）でタブを閉じてください。" }),
      el("div", { class: "actions narrow" }, [
        el("button", { class: "secondary-btn", type: "button", text: "タイトルに戻る", onclick: back }),
      ]),
    ]);
  }

  // ======================================================================
  // テスト（本番と同じ問題数・制限時間で、CBT方式で受験する）
  // ======================================================================

  const EXAMS = [
    {
      id: "ip", name: "ITパスポート試験", level: 1, count: 100, minutes: 120, scoreMax: 1000, pass: 600, irt: true,
      fieldPass: 300,
      rule: "100問・120分。総合評価点が1000点満点中600点以上、かつ ストラテジ系・マネジメント系・テクノロジ系の分野別評価点がそれぞれ1000点満点中300点以上で合格。",
    },
    {
      id: "fe", name: "基本情報技術者試験（科目A）", level: 2, count: 60, minutes: 90, scoreMax: 1000, pass: 600, irt: true,
      rule: "科目A：60問・90分。1000点満点中600点以上が合格基準（本番の合格には科目Bも600点以上が必要）。",
    },
    {
      id: "ap", name: "応用情報技術者試験（午前）", level: 3, count: 80, minutes: 150, scoreMax: 100, pass: 60, irt: true,
      rule: "午前：80問・150分。100点満点中60点以上が合格基準（本番の合格には午後も60点以上が必要）。",
    },
  ];
  const IT_EXAM_GROUP = "情報処理技術者試験";

  // 大学の科目のテスト。科目（ジャンル）ごとに、カテゴリ（分野）ごとの「分野別試験」と、
  // すべての分野からかたよりなく出す「総合問題」の2種類を作る
  const UNIVERSITY_SUBJECTS = ["線形代数", "情報数学", "電磁気学", "中国語"];
  // 授業の確認テスト。資料をもとにした問題に付けたタグ（tag）か、テストの範囲のカテゴリ（categories）で問題を集める
  const LECTURE_EXAMS = [
    { subject: "線形代数", tag: "線形代数2 第9回", name: "線形代数2 第9回 確認テスト（固有値・固有ベクトルから対角化へ）" },
    { subject: "情報数学", categories: ["写像", "2項関係"], count: 15, minutes: 30, name: "情報数学２ 確認テストⅠ 対策（7章 写像・8章 2項関係）" },
    { subject: "情報数学", categories: ["順序集合と束"], count: 15, minutes: 30, name: "情報数学２ 確認テストⅡ 対策（9章 順序集合と束）" },
    { subject: "情報数学", categories: ["同値関係と商集合"], count: 10, minutes: 20, name: "情報数学２ 確認テストⅢ 対策（10章 同値関係と商集合）" },
  ];
  const uniRule = (count, minutes, extra = "") =>
    `${count}問・${minutes}分。100点満点中60点以上で合格（大学の単位の目安）。${extra}`;
  for (const subject of UNIVERSITY_SUBJECTS) {
    const genre = GENRES.find((g) => g.name === subject);
    if (!genre) continue;
    for (const c of genre.categories) {
      EXAMS.push({
        id: `uni:${subject}:${c.name}`, group: subject, kind: "分野別試験", name: `${subject} 分野別試験：${c.name}`,
        count: 10, minutes: 20, scoreMax: 100, pass: 60, rule: uniRule(10, 20, `「${c.name}」の分野だけから出題します。`),
        filter: (i) => i.term.genre === subject && i.term.category === c.name,
      });
    }
    EXAMS.push({
      id: `uni:${subject}:all`, group: subject, kind: "総合問題", name: `${subject} 総合問題`,
      count: 30, minutes: 60, scoreMax: 100, pass: 60, spread: true,
      rule: uniRule(30, 60, "すべての分野から、かたよりがないように出題します。"),
      filter: (i) => i.term.genre === subject,
    });
  }
  for (const l of LECTURE_EXAMS) {
    const count = l.count || 20;
    const minutes = l.minutes || 40;
    EXAMS.push({
      id: `lecture:${l.tag || l.name}`, group: l.subject, kind: "授業の確認テスト", name: l.name,
      count, minutes, scoreMax: 100, pass: 60,
      rule: uniRule(count, minutes, l.tag ? "授業の資料の内容から出題します。" : `${l.categories.join("・")}の範囲から出題します。`),
      filter: l.tag
        ? (i) => (i.tags || []).includes(l.tag)
        : (i) => i.term.genre === l.subject && l.categories.includes(i.term.category),
    });
  }

  // 分野ごとにかたよりなく選ぶ：分野ごとに混ぜてから、1問ずつ順番に取っていく
  function spreadPick(pool, count) {
    const groups = new Map();
    for (const item of shuffle(pool)) {
      const key = item.term.category;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(item);
    }
    const lists = shuffle([...groups.values()]);
    const picked = [];
    while (picked.length < count && lists.some((l) => l.length)) {
      for (const l of lists) if (l.length && picked.length < count) picked.push(l.pop());
    }
    return shuffle(picked);
  }

  // ITパスポートの分野。カテゴリから決める
  const STRATEGY_CATEGORIES = ["企業活動", "経営戦略", "法務", "技術戦略", "システム戦略"];
  const MANAGEMENT_CATEGORIES = ["プロジェクトマネジメント", "サービスマネジメント", "システム監査"];
  const FIELDS = ["ストラテジ系", "マネジメント系", "テクノロジ系"];
  function fieldOf(item) {
    if (STRATEGY_CATEGORIES.includes(item.term.category)) return "ストラテジ系";
    if (MANAGEMENT_CATEGORIES.includes(item.term.category)) return "マネジメント系";
    return "テクノロジ系";
  }

  // その試験に出せる問題（情報・テクノロジーの、その難易度の問題）
  function examPool(exam) {
    if (exam.filter) return allItems().filter(exam.filter);
    return allItems().filter((i) => i.term.genre === IT_GENRE && levelOf(i) === exam.level);
  }

  // 登録問題が本番の問題数より少ないときは、全問を出題し、時間も問題数に合わせて減らす（1問あたりの時間は本番と同じ）
  function examPlan(exam) {
    const pool = examPool(exam);
    const count = Math.min(pool.length, exam.count);
    const minutes = count === exam.count ? exam.minutes : Math.max(1, Math.ceil((exam.minutes * count) / exam.count));
    return { pool, count, minutes };
  }

  // テストの受け方（制限時間のあり・なし、採点のしかた）。受験前の画面で選び、ブラウザに保存する
  const EXAM_OPTIONS_KEY = "remember.examOptions";
  const examOptions = { timed: true, mode: "exam", ...loadJSON(EXAM_OPTIONS_KEY, {}) };

  function startExam(exam, replaceCurrent = false) {
    const { pool, count, minutes } = examPlan(exam);
    const questions = exam.spread ? spreadPick(pool, count) : shuffle(pool).slice(0, count);
    const source = { title: exam.name, items: questions, mixed: true, hideTerm: true };
    const settings = {
      ...DEFAULT_SETTINGS,
      mode: examOptions.mode === "instant" ? "instant" : "exam",
      totalMs: examOptions.timed ? minutes * 60000 : 0,
      exam,
    };
    (replaceCurrent ? replace : go)(quizScreen, source, questions, settings);
  }

  function examSelectScreen() {
    // 情報処理技術者試験、大学の科目（分野別試験・総合問題・授業の確認テスト）の順にまとめて表示する
    const groups = [];
    for (const exam of EXAMS) {
      const name = exam.group || IT_EXAM_GROUP;
      let g = groups.find((x) => x.name === name);
      if (!g) groups.push((g = { name, exams: [] }));
      g.exams.push(exam);
    }
    return el("section", {}, [
      el("h2", { text: "テスト" }),
      el("p", { class: "lead", text: "受験する試験を選んでください。CBT方式で出題します。制限時間のあり・なしと採点のしかたは、次の画面で選べます。" }),
      ...groups.flatMap((g) => [
        el("h3", { class: "exam-group", text: g.name }),
        examCards(g.exams),
      ]),
    ]);
  }

  function examCards(exams) {
    return el("div", { class: "exam-list" }, exams.map((exam) => {
        const { count, minutes } = examPlan(exam);
        const short = count < exam.count;
        return el("div", { class: "card exam-card" }, [
          exam.kind ? el("span", { class: "exam-kind", text: exam.kind }) : null,
          el("h3", { class: "exam-name", text: exam.name }),
          el("p", { class: "exam-rule", text: exam.rule }),
          el("p", {
            class: `exam-plan${short ? " short" : ""}`,
            text: count === 0
              ? "この試験に出せる問題がまだ登録されていないため、受験できません。"
              : short
                ? `登録されている問題が${count}問のため、${count}問・${minutes}分で出題します（1問あたりの時間は同じ）。`
                : `${count}問・${minutes}分で出題します。`,
          }),
          el("button", {
            class: "primary-btn", type: "button", text: "受験する", disabled: count === 0,
            onclick: () => go(examIntroScreen, exam),
          }),
        ]);
      }));
  }

  // 受験前の説明画面
  function examIntroScreen(exam) {
    const { count, minutes } = examPlan(exam);
    const root = el("section");

    function choice(options, current, onSelect) {
      return el("div", { class: "segmented" }, options.map(([value, label]) =>
        el("button", {
          type: "button", class: value === current ? "active" : "", text: label,
          onclick: () => { onSelect(value); saveJSON(EXAM_OPTIONS_KEY, examOptions); render(); },
        })
      ));
    }

    function render() {
      const instant = examOptions.mode === "instant";
      const notes = [
        "問題はランダムに選ばれ、選択肢の並びも毎回変わります。",
        ...(instant
          ? [
              "1問ごとに答えると、すぐに正解と解説が表示されます。答えは変えられません。",
              "最後の問題に答えるか「試験終了」を押すと、点数と合否を表示します。答えていない問題は不正解になります。",
            ]
          : [
              "「前の問題」「次の問題」や問題一覧で自由に移動し、答えを何度でも変えられます。",
              "迷った問題には「後で見直す」を付けておけます。",
              "「試験終了」を押すと採点します。",
            ]),
        examOptions.timed
          ? `制限時間は${minutes}分です。時間が0になると、その時点で採点します。`
          : "制限時間はありません。かかった時間（経過時間）が表示されます。",
        "途中で戻ると、それまでの解答は消えます。",
        exam.irt ? "点数は正答率から計算した目安です（本番は IRT という方式で採点されます）。" : "点数は正答率から計算します。",
      ];

      setChildren(
        root,
        el("h2", { text: exam.name }),
        el("div", { class: "card exam-intro" }, [
          el("dl", { class: "exam-facts" }, [
            el("dt", { text: "問題数" }), el("dd", { text: `${count}問${count < exam.count ? `（本番は${exam.count}問）` : ""}` }),
            el("dt", { text: "試験時間" }), el("dd", { text: `${minutes}分${count < exam.count ? `（本番は${exam.minutes}分）` : ""}` }),
            el("dt", { text: "合格基準" }), el("dd", { text: exam.rule }),
          ]),
        ]),
        el("div", { class: "card exam-options" }, [
          el("div", { class: "field" }, [
            el("span", { class: "field-label", text: "制限時間" }),
            choice([[true, `あり（${minutes}分）`], [false, "なし"]], examOptions.timed, (v) => { examOptions.timed = v; }),
          ]),
          el("div", { class: "field" }, [
            el("span", { class: "field-label", text: "採点のしかた" }),
            choice([["exam", "最後にまとめて採点（本番形式）"], ["instant", "1問ずつ答え合わせ"]], instant ? "instant" : "exam", (v) => { examOptions.mode = v; }),
          ]),
          el("p", { class: "field-hint", text: "選んだ内容は次回も使われます。" }),
        ]),
        el("ul", { class: "exam-notes" }, notes.map((text) => el("li", { text }))),
        el("div", { class: "actions" }, [
          el("button", { class: "primary-btn", type: "button", text: "試験開始", onclick: () => startExam(exam) }),
        ])
      );
    }

    render();
    return root;
  }

  // テストの結果（点数・合否・分野別）
  function examScoreCard(exam, results) {
    const score = (rs) => (rs.length ? Math.round((rs.filter((r) => r.correct).length / rs.length) * exam.scoreMax) : null);
    const total = score(results);
    const fields = exam.fieldPass
      ? FIELDS.map((name) => {
          const rs = results.filter((r) => fieldOf(r.question) === name);
          return { name, count: rs.length, correct: rs.filter((r) => r.correct).length, score: score(rs) };
        })
      : [];
    // 出題がなかった分野は合否の判定に使わない
    const fieldsOk = fields.every((f) => f.score === null || f.score >= exam.fieldPass);
    const passed = total >= exam.pass && fieldsOk;
    const correctCount = results.filter((r) => r.correct).length;

    return el("div", { class: `card exam-score ${passed ? "pass" : "fail"}` }, [
      el("div", { class: "exam-verdict", text: passed ? "合格" : "不合格" }),
      el("div", { class: "score-num", text: `${total}点` }),
      el("div", { class: "score-rate", text: `${exam.scoreMax}点満点（合格基準 ${exam.pass}点）／ ${correctCount} / ${results.length}問 正解` }),
      fields.length
        ? el("table", { class: "field-table" }, [
            el("thead", {}, el("tr", {}, [el("th", { text: "分野" }), el("th", { text: "正解" }), el("th", { text: "評価点" }), el("th", { text: "基準" })])),
            el("tbody", {}, fields.map((f) => el("tr", {}, [
              el("td", { text: f.name }),
              el("td", { text: f.count ? `${f.correct} / ${f.count}` : "出題なし" }),
              el("td", { text: f.score === null ? "－" : `${f.score}点` }),
              el("td", {
                class: f.score === null ? "" : f.score >= exam.fieldPass ? "ok" : "ng",
                text: f.score === null ? "－" : f.score >= exam.fieldPass ? "○" : `× ${exam.fieldPass}点未満`,
              }),
            ]))),
          ])
        : null,
      el("p", { class: "field-hint", text: "※ 点数は正答率から計算した目安です。" }),
    ]);
  }

  // ======================================================================
  // 設定
  // ======================================================================

  function settingsMenuScreen() {
    return el("section", {}, [
      el("h2", { text: "設定" }),
      el("p", { class: "lead", text: "項目を選んでください。" }),
      el("div", { class: "list" }, [
        listItem("サウンド", "", () => go(soundScreen), { desc: "ゲームの音量・ボタンのクリック音の音量" }),
        listItem("カラー", "", () => go(colorScreen), { desc: "画面の色（テーマ・アクセントカラー・背景色）" }),
        listItem("問題一覧", "", () => go(catalogScreen), { desc: "すべての用語と問題を見る" }),
        listItem("実績", "準備中", null, { desc: "これまでの記録", disabled: true }),
        listItem("お問い合わせ", "準備中", null, { desc: "不具合の報告・ご意見", disabled: true }),
      ]),
    ]);
  }

  function soundScreen() {
    function slider(key, label, desc, testSound) {
      const value = el("span", { class: "range-value", text: `${sound[key]}` });
      const input = el("input", { type: "range", min: 0, max: 100, step: 5, value: sound[key], "aria-label": label });
      input.addEventListener("input", () => {
        sound[key] = Number(input.value);
        value.textContent = `${sound[key]}`;
        saveJSON(SOUND_KEY, sound);
      });
      input.addEventListener("change", () => playSound(testSound));
      return el("div", { class: "field" }, [
        el("span", { class: "field-label", text: label }),
        el("div", { class: "range-row" }, [
          input,
          value,
          el("button", { class: "small-btn", type: "button", text: "試しに鳴らす", "data-silent": "1", onclick: () => playSound(testSound) }),
        ]),
        el("p", { class: "field-hint", text: desc }),
      ]);
    }
    return el("section", {}, [
      el("h2", { text: "サウンド" }),
      el("p", { class: "lead", text: "0 にすると音が鳴らなくなります。設定は自動で保存されます。" }),
      el("div", { class: "card" }, [
        slider("game", "ゲームの音量", "正解・不正解、試験の開始・終了、残り時間が少なくなったときの音。", "correct"),
        slider("click", "クリック音の音量", "ボタンなどを押したときの音。", "click"),
      ]),
    ]);
  }

  function colorScreen() {
    const ACCENTS = [
      ["", "標準"], ["#3b6fe0", "青"], ["#1f9d55", "緑"], ["#7c4dff", "紫"],
      ["#e07b1f", "オレンジ"], ["#d64545", "赤"], ["#d6458f", "ピンク"], ["#0e9aa7", "水色"],
    ];
    const BACKGROUNDS = [
      ["", "標準"], ["#ffffff", "白"], ["#f5f6f8", "明るい灰色"], ["#eef6ee", "うすい緑"], ["#eaf1fb", "うすい青"],
      ["#fdf6e3", "クリーム"], ["#15171c", "黒に近い灰色"], ["#0f1626", "紺"], ["#000000", "黒"],
    ];
    const root = el("section");

    function save() {
      saveJSON(COLOR_KEY, color);
      applyColor();
      render();
    }

    function swatches(list, current, onPick) {
      return el("div", { class: "swatches" }, list.map(([value, name]) =>
        el("button", {
          type: "button",
          class: `swatch${value === current ? " active" : ""}${value ? "" : " default"}`,
          title: name,
          "aria-label": name,
          style: value ? `--swatch:${value}` : null,
          onclick: () => onPick(value),
        }, value ? null : el("span", { text: "標準" }))
      ));
    }

    function picker(current, fallback, onPick) {
      const input = el("input", { type: "color", value: current || fallback, class: "color-input" });
      input.addEventListener("change", () => onPick(input.value));
      return el("label", { class: "inline color-pick" }, [input, "自由に選ぶ"]);
    }

    function render() {
      const themeSeg = el("div", { class: "segmented" }, [["auto", "自動（端末に合わせる）"], ["light", "ライト"], ["dark", "ダーク"]].map(([v, label]) =>
        el("button", {
          type: "button", class: color.theme === v ? "active" : "", text: label,
          onclick: () => { color.theme = v; save(); },
        })
      ));
      setChildren(root,
        el("h2", { text: "カラー" }),
        el("p", { class: "lead", text: "画面の色を変えられます。設定は自動で保存されます。" }),
        el("div", { class: "card" }, [
          el("div", { class: "field" }, [
            el("span", { class: "field-label", text: "テーマ" }),
            themeSeg,
            el("p", { class: "field-hint", text: "文字やボタンなど、画面全体の明るさ。" }),
          ]),
          el("div", { class: "field" }, [
            el("span", { class: "field-label", text: "アクセントカラー（ボタン・選択中の項目・CBT画面の帯の色）" }),
            swatches(ACCENTS, color.accent, (v) => { color.accent = v; save(); }),
            picker(color.accent, "#3b6fe0", (v) => { color.accent = v; save(); }),
          ]),
          el("div", { class: "field" }, [
            el("span", { class: "field-label", text: "背景色" }),
            swatches(BACKGROUNDS, color.bg, (v) => {
              color.bg = v;
              if (v) color.theme = luminance(v) < 0.5 ? "dark" : "light"; // 背景に合わせて文字が読める明るさにする
              save();
            }),
            picker(color.bg, "#f5f6f8", (v) => { color.bg = v; color.theme = luminance(v) < 0.5 ? "dark" : "light"; save(); }),
            el("p", { class: "field-hint", text: "背景色を選ぶと、文字が読みやすいようにテーマも自動で切り替わります。" }),
          ]),
          el("div", { class: "color-preview" }, [
            el("span", { class: "field-label", text: "見本" }),
            el("div", { class: "cbt" }, [
              el("div", { class: "cbt-head" }, [el("span", { class: "cbt-num", text: "問1" }), el("span", { class: "cbt-count", text: "/ 10問" })]),
              el("div", { class: "cbt-body preview-body" }, [
                el("div", { class: "choices" }, [
                  (() => { const b = choiceButton(0, "選択中の選択肢", null); b.classList.add("selected"); return b; })(),
                  choiceButton(1, "ほかの選択肢", null),
                ]),
              ]),
            ]),
          ]),
        ]),
        el("div", { class: "actions" }, [
          el("button", {
            class: "secondary-btn", type: "button", text: "標準の色に戻す",
            onclick: () => { color.theme = "auto"; color.accent = ""; color.bg = ""; save(); },
          }),
        ])
      );
    }

    render();
    return root;
  }

  // 問題一覧：すべての用語と、その問題（正解つき）を見る
  function catalogScreen() {
    const listArea = el("div");
    let query = "";

    function termDetail(term) {
      const details = el("details", { class: "catalog-term" }, [
        el("summary", {}, [
          el("span", { class: "catalog-name", text: term.name }),
          el("span", { class: "catalog-count", text: `${term.items.length}問` }),
          term.description ? el("span", { class: "catalog-desc", text: term.description }) : null,
        ]),
      ]);
      // 中身は開いたときに作る（用語が多くても軽く表示するため）
      details.addEventListener("toggle", () => {
        if (!details.open || details.dataset.built) return;
        details.dataset.built = "1";
        details.append(el("div", { class: "catalog-body" }, [
          term.explanation ? el("p", { class: "catalog-explain", text: term.explanation }) : null,
          term.items.length
            ? el("ol", { class: "catalog-questions" }, term.items.map((q) =>
                el("li", {}, [
                  levelBadge(q),
                  el("p", { class: "q", text: q.question }),
                  el("ul", { class: "catalog-choices" }, q.choices.map((c, i) =>
                    el("li", { class: i === q.answer ? "ok" : "" }, [
                      el("span", { class: "reason-mark", text: i === q.answer ? "○" : "" }),
                      `${MARKS[i]}　${c}`,
                    ])
                  )),
                  explanationBlock(q) ? el("details", { class: "review-explain" }, [el("summary", { text: "解説を見る" }), explanationBlock(q)]) : null,
                ])
              ))
            : el("p", { class: "field-hint", text: "この用語の問題はまだありません。" }),
        ]));
      });
      return details;
    }

    function render() {
      const q = query.trim().toLowerCase();
      const match = (t) => !q || termSearchText(t).includes(q) || t.items.some((i) => i.question.toLowerCase().includes(q));
      const blocks = [];
      let termCount = 0;
      let questionCount = 0;
      for (const genre of GENRES) {
        for (const category of genre.categories) {
          const terms = category.terms.filter(match);
          if (!terms.length) continue;
          termCount += terms.length;
          questionCount += terms.reduce((n, t) => n + t.items.length, 0);
          blocks.push(el("div", { class: "catalog-category" }, [
            el("h3", { class: "catalog-heading", text: `${genre.name} ／ ${category.name}` }),
            ...terms.map(termDetail),
          ]));
        }
      }
      setChildren(listArea,
        el("p", { class: "lead", text: `${q ? "検索結果：" : ""}用語 ${termCount}語・問題 ${questionCount}問` }),
        ...(blocks.length ? blocks : [el("div", { class: "empty", text: "見つかりませんでした。" })])
      );
    }

    const search = el("input", { type: "search", class: "search", placeholder: "用語名・説明・問題文で検索", "aria-label": "問題一覧を検索" });
    search.addEventListener("input", () => { query = search.value; render(); });
    render();
    return el("section", {}, [
      el("h2", { text: "問題一覧" }),
      search,
      listArea,
    ]);
  }

  // ---------- 表示する用語の絞り込み（練習・カテゴリの用語一覧・用語集で共通） ----------

  const ALL_TERM_LEVELS = [...TERM_LEVELS.map((l) => l.value), 0];

  // 用語そのものに付けたタグ。用語の問題に付いたタグも、その用語のタグとして扱う
  const TERM_TAGS_KEY = "remember.termTags";
  const termTags = loadJSON(TERM_TAGS_KEY, {});
  const termHasTag = (term, tag) => (termTags[term.name] || []).includes(tag) || term.items.some((i) => hasTag(i, tag));
  function toggleTermTag(term, tag) {
    const list = termTags[term.name] || [];
    termTags[term.name] = list.includes(tag) ? list.filter((t) => t !== tag) : [...list, tag];
    if (!termTags[term.name].length) delete termTags[term.name];
    saveJSON(TERM_TAGS_KEY, termTags);
    addTagName(tag);
  }

  // show: "all" すべて / "notyet" 覚えた用語を隠す / "learned" 覚えた用語だけ。tag: "" ならタグで絞らない
  const TERM_VIEW_KEY = "remember.termView";
  const termView = (() => {
    const old = loadJSON("remember.glossary", {}); // 以前の用語集の設定を引き継ぐ
    const v = { show: old.show || "all", tag: "", levels: old.levels || ALL_TERM_LEVELS, ...loadJSON(TERM_VIEW_KEY, {}) };
    v.levels = v.levels.filter((l) => ALL_TERM_LEVELS.includes(l));
    return v;
  })();
  const saveTermView = () => saveJSON(TERM_VIEW_KEY, termView);

  function termVisible(term) {
    return (termView.show === "all" || (termView.show === "learned") === isLearned(term)) &&
      (!termView.tag || termHasTag(term, termView.tag)) &&
      termView.levels.includes(term.level);
  }
  const termViewActive = () => termView.show !== "all" || !!termView.tag || ALL_TERM_LEVELS.some((l) => !termView.levels.includes(l));
  function termViewSummary() {
    const parts = [];
    if (termView.show === "notyet") parts.push("覚えた用語を隠す");
    if (termView.show === "learned") parts.push("覚えた用語だけ");
    if (termView.tag) parts.push(`タグ：${termView.tag}`);
    if (ALL_TERM_LEVELS.some((l) => !termView.levels.includes(l))) {
      parts.push(`レベル：${termView.levels.filter(Boolean).sort().join("・") || "なし"}`);
    }
    return parts.length ? parts.join("／") : "すべての用語";
  }

  // 「表示する用語」の設定。onChange は設定が変わったときに呼ばれる（一覧を作り直す）
  function termViewBar(onChange) {
    const body = el("div", { class: "card term-view" });
    const wrap = el("details", { class: "add-area term-view-wrap", open: termViewActive() }, [
      el("summary", {}, ["表示する用語", el("span", { class: "term-view-summary" })]),
      body,
    ]);
    const summary = wrap.querySelector(".term-view-summary");

    function segmented(options, current, onSelect) {
      return el("div", { class: "segmented" }, options.map(([value, label]) =>
        el("button", { type: "button", class: value === current ? "active" : "", text: label, onclick: () => onSelect(value) })
      ));
    }

    function render() {
      const update = () => { saveTermView(); render(); onChange(); };
      summary.textContent = `：${termViewSummary()}`;
      const tags = allTagNames();
      const tagSelect = el("select", { class: "text-input", "aria-label": "タグ" }, [
        el("option", { value: "", text: "タグで絞り込まない", selected: !termView.tag }),
        ...tags.map((tag) => el("option", {
          value: tag, selected: tag === termView.tag,
          text: `${tagLabel(tag)}（${TERMS.filter((t) => termHasTag(t, tag)).length}語）`,
        })),
      ]);
      tagSelect.addEventListener("change", () => { termView.tag = tagSelect.value; update(); });

      setChildren(body,
        el("div", { class: "field" }, [
          el("span", { class: "field-label", text: "覚えた用語" }),
          segmented([["all", "すべて表示"], ["notyet", "覚えた用語を隠す"], ["learned", "覚えた用語だけ"]], termView.show,
            (v) => { termView.show = v; update(); }),
        ]),
        el("div", { class: "field" }, [
          el("span", { class: "field-label", text: "タグ" }),
          tagSelect,
          el("p", { class: "field-hint", text: "選んだタグが付いた用語だけを表示します。用語のタグは用語集の「くわしく」から付けられます（問題に付けたタグも、その用語のタグになります）。" }),
        ]),
        el("div", { class: "field" }, [
          el("span", { class: "field-label", text: "レベル（複数選べます）" }),
          el("div", { class: "level-chips" }, [
            ...TERM_LEVELS.map((l) => [l.value, `レベル${l.value}`, l.desc]),
            ...(TERMS.some((t) => !t.level) ? [[0, "未設定", "レベルが決まっていない用語"]] : []),
          ].map(([value, label, desc]) =>
            el("button", {
              type: "button", class: `tag-chip${termView.levels.includes(value) ? " active" : ""}`, title: desc,
              text: `${label}（${TERMS.filter((t) => t.level === value).length}）`,
              onclick: () => {
                termView.levels = termView.levels.includes(value) ? termView.levels.filter((x) => x !== value) : [...termView.levels, value];
                update();
              },
            })
          )),
        ]),
        el("div", { class: "glossary-reset" }, [
          el("button", {
            class: "small-btn", type: "button", text: "すべての用語を表示する", disabled: !termViewActive(),
            onclick: () => { termView.show = "all"; termView.tag = ""; termView.levels = [...ALL_TERM_LEVELS]; update(); },
          }),
        ])
      );
    }

    render();
    return wrap;
  }

  // ======================================================================
  // 用語集（検索・絞り込み・「覚えた」の印・用語のタグ）
  // ======================================================================

  const GLOSSARY_KEY = "remember.glossaryPlace";
  const glossaryPlace = { genre: "", category: "", ...loadJSON(GLOSSARY_KEY, {}) };
  let glossaryQuery = "";

  function glossaryScreen() {
    const listArea = el("div");
    const placeArea = el("div", { class: "inline glossary-selects" });

    const visible = () => {
      const q = glossaryQuery.trim().toLowerCase();
      return TERMS.filter((t) =>
        (!q || termSearchText(t).includes(q) || (t.explanation || "").toLowerCase().includes(q)) &&
        (!glossaryPlace.genre || t.genre === glossaryPlace.genre) &&
        (!glossaryPlace.category || t.category === glossaryPlace.category) &&
        termVisible(t)
      );
    };

    function tagChips(term, onChange) {
      const wrap = el("div", { class: "tag-editor" });
      function render() {
        const own = termTags[term.name] || [];
        const chips = allTagNames().map((tag) => {
          const fromQuestion = !own.includes(tag) && term.items.some((i) => hasTag(i, tag));
          const active = own.includes(tag) || fromQuestion;
          return el("button", {
            type: "button",
            class: `tag-chip ${active ? "active" : ""} ${tag === FAVORITE ? "fav" : ""}`,
            disabled: fromQuestion,
            title: fromQuestion ? "この用語の問題に付いているタグ（問題のタグを外すと外れます）" : active ? "タグを外す" : "タグを付ける",
            text: tagLabel(tag, active),
            onclick: () => { toggleTermTag(term, tag); render(); onChange(); },
          });
        });
        const input = el("input", { type: "text", class: "tag-input", placeholder: "＋ 新しいタグ", maxlength: 20 });
        input.addEventListener("keydown", (e) => {
          if (e.key !== "Enter" || e.isComposing) return;
          const tag = input.value.trim();
          if (tag && !termHasTag(term, tag)) { toggleTermTag(term, tag); render(); onChange(); }
        });
        wrap.replaceChildren(...chips, input);
      }
      render();
      return wrap;
    }

    function termRow(term) {
      const learnedBtn = el("button", {
        type: "button",
        class: `small-btn learn-btn${isLearned(term) ? " on" : ""}`,
        text: isLearned(term) ? "✓ 覚えた" : "覚えた",
        title: isLearned(term) ? "「覚えた」を外す" : "覚えた用語にする",
        "aria-pressed": isLearned(term) ? "true" : "false",
        onclick: () => {
          toggleLearned(term);
          // 「覚えた用語を隠す」「覚えた用語だけ」のときは、一覧から外れる
          if (termView.show !== "all") renderList();
          else {
            learnedBtn.classList.toggle("on", isLearned(term));
            learnedBtn.textContent = isLearned(term) ? "✓ 覚えた" : "覚えた";
            learnedBtn.setAttribute("aria-pressed", isLearned(term) ? "true" : "false");
            row.classList.toggle("is-learned", isLearned(term));
            renderCount();
          }
        },
      });
      const details = el("details", { class: "glossary-detail" }, [
        el("summary", { text: "くわしく・タグ" }),
      ]);
      details.addEventListener("toggle", () => {
        if (!details.open || details.dataset.built) return;
        details.dataset.built = "1";
        details.append(...[
          term.aliases && term.aliases.length ? el("p", { class: "field-hint", text: `別名・関連：${term.aliases.join("、")}` }) : null,
          term.explanation ? el("p", { class: "glossary-explain", text: term.explanation }) : null,
          el("span", { class: "field-label", text: "この用語のタグ" }),
          // タグで絞り込んでいるときにタグを外したら、一覧から外す
          tagChips(term, () => { if (termView.tag && !termHasTag(term, termView.tag)) renderList(); else renderCount(); }),
          term.items.length
            ? el("button", {
                class: "small-btn glossary-play", type: "button", text: `この用語の問題を解く（${term.items.length}問）`,
                onclick: () => go(settingsScreen, { title: term.name, items: term.items, term }),
              })
            : null
        ].filter(Boolean));
      });
      const row = el("div", { class: `glossary-item${isLearned(term) ? " is-learned" : ""}` }, [
        el("div", { class: "glossary-main" }, [
          el("div", { class: "manage-meta" }, [termLevelBadge(term), el("span", { text: `${term.genre} ／ ${term.category}` })]),
          el("p", { class: "glossary-name", text: term.name }),
          term.description ? el("p", { class: "wb-back", text: term.description }) : null,
          details,
        ]),
        learnedBtn,
      ]);
      return row;
    }

    const countLine = el("p", { class: "lead" });
    function renderCount() {
      const terms = visible();
      const total = TERMS.filter((t) => isLearned(t)).length;
      countLine.textContent = `${terms.length}語を表示中（全${TERMS.length}語のうち 覚えた ${total}語）`;
      return terms;
    }

    function renderList() {
      const terms = renderCount();
      setChildren(listArea,
        countLine,
        terms.length
          ? el("div", { class: "glossary-list" }, terms.map(termRow))
          : el("div", { class: "empty", text: "条件に合う用語がありません。" })
      );
    }

    function select(options, current, label, onChange) {
      const s = el("select", { class: "text-input", "aria-label": label }, options.map(([value, text]) =>
        el("option", { value, text, selected: value === current })
      ));
      s.addEventListener("change", () => onChange(s.value));
      return s;
    }

    function renderPlace() {
      const genre = GENRES.find((g) => g.name === glossaryPlace.genre);
      const categories = genre ? genre.categories : GENRES.flatMap((g) => g.categories);
      const update = () => { saveJSON(GLOSSARY_KEY, glossaryPlace); renderPlace(); renderList(); };
      setChildren(placeArea,
        select([["", "すべてのジャンル"], ...GENRES.map((g) => [g.name, g.name])], glossaryPlace.genre, "ジャンル",
          (v) => { glossaryPlace.genre = v; glossaryPlace.category = ""; update(); }),
        select([["", "すべてのカテゴリ"], ...[...new Set(categories.map((c) => c.name))].map((n) => [n, n])], glossaryPlace.category, "カテゴリ",
          (v) => { glossaryPlace.category = v; update(); })
      );
    }

    const search = el("input", {
      type: "search", class: "search", placeholder: "用語を検索（用語名・別名・説明・解説）", value: glossaryQuery, "aria-label": "用語を検索",
    });
    search.addEventListener("input", () => { glossaryQuery = search.value; renderList(); });

    renderPlace();
    renderList();
    return el("section", {}, [
      el("h2", { text: "用語集" }),
      search,
      placeArea,
      termViewBar(renderList),
      listArea,
    ]);
  }

  // ======================================================================
  // 単語カード（自分で作る単語帳。いくつでも作れる）
  // ======================================================================

  // 単語帳: { id, name, cards: [{ id, front, back }], removed: [削除した単語], random, backFirst }
  const WORDBOOKS_KEY = "remember.wordbooks";
  const wordbooks = loadJSON(WORDBOOKS_KEY, []).filter((b) => b && Array.isArray(b.cards));
  wordbooks.forEach((b) => { if (!Array.isArray(b.removed)) b.removed = []; });
  const saveWordbooks = () => saveJSON(WORDBOOKS_KEY, wordbooks);
  const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const findBook = (id) => wordbooks.find((b) => b.id === id);

  // ---------- 意味の自動入力（ゲームの用語データ → Wikipedia の要約の順に探す） ----------

  const normalizeWord = (s) => s.normalize("NFKC").toLowerCase().replace(/\s+/g, "");

  // 長い説明は最初の1〜2文だけにする
  function shortText(text, max = 220) {
    const sentences = text.replace(/\s+/g, " ").trim()
      .replace(/([^\x00-\x7F]) (?=[^\x00-\x7F])/g, "$1") // 読みがなを消した後に残る「ミトコンドリア は」の空白を消す
      .match(/[^。]+。?/g) || [text];
    let out = "";
    for (const sentence of sentences) {
      if (out && (out + sentence).length > max) break;
      out += sentence;
      if (out.length >= 60) break;
    }
    return out.length > max ? out.slice(0, max) + "…" : out;
  }

  async function wikiSummary(title) {
    const res = await fetch(`https://ja.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title)}?redirect=true`);
    if (!res.ok) return null;
    const data = await res.json();
    if (data.type === "disambiguation" || !data.extract) return null; // 曖昧さ回避のページは使わない
    return { text: shortText(data.extract), source: `Wikipedia「${data.title}」` };
  }

  async function lookupMeaning(word) {
    const key = normalizeWord(word);
    const term = TERMS.find((t) => normalizeWord(t.name) === key);
    if (term && (term.description || term.explanation)) {
      return { text: term.description || shortText(term.explanation), source: "ゲームの用語データ" };
    }
    const direct = await wikiSummary(word);
    if (direct) return direct;
    // 同じ名前の記事がないときは検索して、上位の記事から探す
    const res = await fetch(`https://ja.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(word)}&srlimit=3&format=json&origin=*`);
    if (!res.ok) return null;
    const hits = ((await res.json()).query || {}).search || [];
    for (const hit of hits) {
      const found = await wikiSummary(hit.title);
      if (found) return found;
    }
    return null;
  }

  // 「意味を自動入力」ボタン。frontEl の単語を調べて backEl に入れる
  function autoFillButton(frontEl, backEl) {
    const status = el("span", { class: "wb-auto-status", "aria-live": "polite" });
    const button = el("button", {
      class: "small-btn", type: "button", text: "意味を自動入力",
      title: "ゲームの用語データ、なければ Wikipedia から意味を調べて入れる",
    });
    button.addEventListener("click", async () => {
      const word = frontEl.value.trim();
      if (!word) { status.textContent = "先に単語を入力してください"; frontEl.focus(); return; }
      if (backEl.value.trim() && !confirm("入力済みの意味を書きかえますか？")) return;
      button.disabled = true;
      status.textContent = "調べています…";
      try {
        const found = await lookupMeaning(word);
        if (found) {
          backEl.value = found.text;
          status.textContent = `${found.source}から入力しました`;
        } else {
          status.textContent = "見つかりませんでした。自分で入力してください";
        }
      } catch {
        status.textContent = "調べられませんでした（インターネット接続を確認してください）";
      }
      button.disabled = false;
    });
    return el("div", { class: "wb-auto" }, [button, status]);
  }

  function missingBook() {
    return el("section", { class: "center-screen" }, [
      el("h2", { text: "単語帳が見つかりません" }),
      el("p", { class: "lead", text: "削除された可能性があります。" }),
      el("div", { class: "actions narrow" }, [
        el("button", { class: "secondary-btn", type: "button", text: "戻る", onclick: back }),
      ]),
    ]);
  }

  function wordbookListScreen() {
    const nameInput = el("input", { type: "text", class: "text-input", placeholder: "新しい単語帳の名前", maxlength: 30 });
    function create() {
      const name = nameInput.value.trim();
      if (!name) { nameInput.focus(); return; }
      const book = { id: newId(), name, cards: [], removed: [], random: false, backFirst: false };
      wordbooks.push(book);
      saveWordbooks();
      go(wordbookScreen, book.id);
    }
    nameInput.addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.isComposing) create(); });

    return el("section", {}, [
      el("h2", { text: "単語カード" }),
      el("p", { class: "lead", text: "自分で単語を登録して、カードをめくって覚えます。単語帳はいくつでも作れます。" }),
      wordbooks.length
        ? el("div", { class: "list" }, wordbooks.map((b) =>
            listItem(b.name, `${b.cards.length}語（覚えた ${b.cards.filter((c) => c.learned).length}語）`, () => go(wordbookScreen, b.id), {
              desc: b.cards.slice(0, 4).map((c) => c.front).join("・") || "まだ単語がありません",
            })
          ))
        : el("div", { class: "empty", text: "まだ単語帳がありません。下から作ってください。" }),
      el("div", { class: "inline new-tag" }, [
        nameInput,
        el("button", { class: "small-btn", type: "button", text: "単語帳を作る", onclick: create }),
      ]),
      el("p", { class: "field-hint", text: "単語帳はこのブラウザに保存されます（端末・ブラウザごとに別々）。" }),
    ]);
  }

  function wordbookScreen(id) {
    const book = findBook(id);
    if (!book) return missingBook();
    const root = el("section");
    let editingId = null;   // 編集中の単語
    let termQuery = "";
    let termOpen = false;
    let cardQuery = "";     // 登録した単語の検索
    // 覚えた単語の表示："all" すべて / "notyet" 覚えた単語を隠す / "learned" 覚えた単語だけ（単語帳ごとに保存）
    if (!["all", "notyet", "learned"].includes(book.view)) book.view = "all";

    const hasFront = (front) => book.cards.some((c) => c.front === front);
    const viewMatch = (card) => book.view === "all" || (book.view === "learned") === !!card.learned;
    const queryMatch = (card) => {
      const q = cardQuery.trim().toLowerCase();
      return !q || [card.front, card.back].some((s) => (s || "").toLowerCase().includes(q));
    };

    function addCard(front, back) {
      front = front.trim();
      back = back.trim();
      if (!front) return false;
      if (hasFront(front) && !confirm(`「${front}」はすでに登録されています。もう1枚追加しますか？`)) return false;
      book.cards.push({ id: newId(), front, back });
      saveWordbooks();
      return true;
    }

    function cardText(card) {
      return el("div", { class: "manage-body" }, [
        el("p", { class: "wb-front", text: card.front }),
        card.back ? el("p", { class: "wb-back", text: card.back }) : el("p", { class: "wb-back", text: "（意味なし）" }),
      ]);
    }

    function cardRow(card) {
      if (card.id === editingId) {
        const f = el("input", { type: "text", class: "text-input", value: card.front, maxlength: 100, "aria-label": "単語" });
        const b = el("textarea", { class: "text-input", rows: 3, maxlength: 1000, "aria-label": "意味" });
        b.value = card.back;
        const save = () => {
          if (!f.value.trim()) { f.focus(); return; }
          card.front = f.value.trim();
          card.back = b.value.trim();
          saveWordbooks();
          editingId = null;
          render();
        };
        b.addEventListener("keydown", (e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) save(); });
        f.addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.isComposing) save(); });
        setTimeout(() => f.focus());
        return el("div", { class: "manage-item wb-editing" }, [
          el("div", { class: "wb-form manage-body" }, [f, b, autoFillButton(f, b)]),
          el("div", { class: "wb-btns" }, [
            el("button", { class: "small-btn", type: "button", text: "保存", onclick: save }),
            el("button", { class: "small-btn", type: "button", text: "やめる", onclick: () => { editingId = null; render(); } }),
          ]),
        ]);
      }
      return el("div", { class: `manage-item${card.learned ? " is-learned" : ""}` }, [
        cardText(card),
        el("div", { class: "wb-btns" }, [
          el("button", {
            class: `small-btn learn-btn${card.learned ? " on" : ""}`, type: "button",
            text: card.learned ? "✓ 覚えた" : "覚えた",
            title: card.learned ? "「覚えた」を外す" : "覚えた単語にする",
            "aria-pressed": card.learned ? "true" : "false",
            onclick: () => { card.learned = !card.learned; saveWordbooks(); render(); },
          }),
          el("button", { class: "small-btn", type: "button", text: "編集", onclick: () => { editingId = card.id; render(); } }),
          el("button", {
            class: "small-btn danger", type: "button", text: "削除", title: "単語帳から外す（下の「削除した単語」から入れなおせます）",
            onclick: () => {
              book.cards = book.cards.filter((c) => c !== card);
              book.removed.unshift(card);
              saveWordbooks();
              render();
            },
          }),
        ]),
      ]);
    }

    function render() {
      // 名前の変更・単語帳の削除
      const nameInput = el("input", { type: "text", class: "text-input", value: book.name, maxlength: 30 });
      const rename = () => {
        const to = nameInput.value.trim();
        if (!to || to === book.name) return;
        book.name = to;
        saveWordbooks();
        render();
      };
      nameInput.addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.isComposing) rename(); });

      // 単語を追加
      const frontInput = el("input", { type: "text", class: "text-input", placeholder: "単語（カードの表）", maxlength: 100 });
      const backInput = el("textarea", { class: "text-input", rows: 3, placeholder: "意味・説明（カードの裏）", maxlength: 1000 });
      const add = () => {
        if (!frontInput.value.trim()) { frontInput.focus(); return; }
        if (!addCard(frontInput.value, backInput.value)) return;
        render();
        root.querySelector(".wb-new-front").focus();
      };
      frontInput.classList.add("wb-new-front");
      frontInput.addEventListener("keydown", (e) => {
        if (e.key === "Enter" && !e.isComposing) { e.preventDefault(); backInput.focus(); }
      });
      backInput.addEventListener("keydown", (e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) add(); });

      // ゲームの用語から追加
      const q = termQuery.trim().toLowerCase();
      const terms = q ? TERMS.filter((t) => t.name.toLowerCase().includes(q)) : TERMS;
      const termSearch = el("input", { type: "search", class: "text-input wb-term-search", placeholder: "用語名で絞り込み", value: termQuery });
      termSearch.addEventListener("input", () => {
        termQuery = termSearch.value;
        render();
        const s = root.querySelector(".wb-term-search");
        s.focus();
        s.setSelectionRange(s.value.length, s.value.length);
      });
      const termArea = el("details", { class: "add-area", open: termOpen }, [
        el("summary", { text: `ゲームの用語から追加する（${TERMS.length}語から）` }),
        termSearch,
        terms.length
          ? el("div", { class: "manage-list" }, terms.map((t) => {
              const added = hasFront(t.name);
              return el("div", { class: "manage-item" }, [
                el("div", { class: "manage-body" }, [
                  el("div", { class: "manage-meta" }, [el("span", { text: `${t.genre} ／ ${t.category}` })]),
                  el("p", { class: "wb-front", text: t.name }),
                  t.description ? el("p", { class: "wb-back", text: t.description }) : null,
                ]),
                el("button", {
                  class: "small-btn", type: "button", text: added ? "追加済み" : "追加", disabled: added,
                  onclick: () => { addCard(t.name, t.description || t.explanation || ""); render(); },
                }),
              ]);
            }))
          : el("div", { class: "empty", text: "一致する用語がありません。" }),
      ]);
      termArea.addEventListener("toggle", () => { termOpen = termArea.open; });

      const option = (key, label) => {
        const box = el("input", { type: "checkbox", checked: !!book[key] });
        box.addEventListener("change", () => { book[key] = box.checked; saveWordbooks(); });
        return el("label", { class: "check" }, [box, label]);
      };

      // 登録した単語の検索・覚えた単語の表示
      const learnedCount = book.cards.filter((c) => c.learned).length;
      const shown = book.cards.filter((c) => viewMatch(c) && queryMatch(c));
      const studyCards = book.cards.filter(viewMatch); // カードで覚えるのは、表示の設定に合う単語（検索は関係なし）
      const cardSearch = el("input", { type: "search", class: "search wb-card-search", placeholder: "登録した単語を検索（単語・意味）", value: cardQuery, "aria-label": "登録した単語を検索" });
      cardSearch.addEventListener("input", () => {
        cardQuery = cardSearch.value;
        render();
        const s = root.querySelector(".wb-card-search");
        s.focus();
        s.setSelectionRange(s.value.length, s.value.length);
      });
      const viewSeg = el("div", { class: "segmented" }, [["all", "すべて表示"], ["notyet", "覚えた単語を隠す"], ["learned", "覚えた単語だけ"]].map(([v, label]) =>
        el("button", {
          type: "button", class: book.view === v ? "active" : "", text: label,
          onclick: () => { book.view = v; saveWordbooks(); render(); },
        })
      ));
      const studyLabel = book.view === "notyet" ? "覚えていない単語をカードで覚える" : book.view === "learned" ? "覚えた単語をカードで復習する" : "カードで覚える";

      setChildren(
        root,
        el("h2", { text: book.name }),
        el("p", { class: "lead", text: `${book.cards.length}語（覚えた ${learnedCount}語・まだ ${book.cards.length - learnedCount}語）` }),
        el("div", { class: "card" }, [
          el("button", {
            class: "primary-btn", type: "button", text: `${studyLabel}（${studyCards.length}枚）`, disabled: studyCards.length === 0,
            onclick: () => go(flashcardScreen, book.id, book.view === "all" ? null : studyCards.map((c) => c.id)),
          }),
          el("div", { class: "wb-options" }, [
            option("random", "ランダムな順番"),
            option("backFirst", "意味を先に見せる"),
          ]),
        ]),

        el("h2", { text: "単語を追加", class: "section-gap" }),
        el("div", { class: "card wb-form" }, [
          frontInput,
          backInput,
          el("div", { class: "inline wb-add-row" }, [
            autoFillButton(frontInput, backInput),
            el("button", { class: "small-btn", type: "button", text: "追加する", onclick: add }),
          ]),
          el("span", { class: "field-hint", text: "Enter で意味へ、Ctrl + Enter で追加" }),
        ]),
        termArea,

        el("h2", { text: `登録した単語（${book.cards.length}語）`, class: "section-gap" }),
        book.cards.length
          ? el("div", { class: "wb-filter" }, [
              cardSearch,
              viewSeg,
              el("p", { class: "field-hint", text: `${shown.length}語を表示中。「覚えた」はカードで覚えるときの「覚えた」「まだ」でも記録されます。` }),
            ])
          : null,
        book.cards.length
          ? shown.length
            ? el("div", { class: "manage-list" }, shown.map(cardRow))
            : el("div", { class: "empty", text: "条件に合う単語がありません。" })
          : el("div", { class: "empty", text: "まだ単語がありません。上の「単語を追加」から登録できます。" }),

        book.removed.length
          ? el("div", { class: "section-gap" }, [
              el("div", { class: "wb-removed-head" }, [
                el("h2", { text: `削除した単語（${book.removed.length}語）` }),
                el("div", { class: "wb-btns" }, [
                  el("button", {
                    class: "small-btn", type: "button", text: "すべて入れなおす",
                    onclick: () => { book.cards.push(...book.removed); book.removed = []; saveWordbooks(); render(); },
                  }),
                  el("button", {
                    class: "small-btn danger", type: "button", text: "すべて完全に削除",
                    onclick: () => {
                      if (!confirm(`削除した単語${book.removed.length}語を完全に削除しますか？（元に戻せません）`)) return;
                      book.removed = [];
                      saveWordbooks();
                      render();
                    },
                  }),
                ]),
              ]),
              el("p", { class: "lead", text: "「入れなおす」で単語帳に戻せます。" }),
              el("div", { class: "manage-list" }, book.removed.map((card) =>
                el("div", { class: "manage-item wb-removed" }, [
                  cardText(card),
                  el("div", { class: "wb-btns" }, [
                    el("button", {
                      class: "small-btn", type: "button", text: "入れなおす",
                      onclick: () => {
                        book.removed = book.removed.filter((c) => c !== card);
                        book.cards.push(card);
                        saveWordbooks();
                        render();
                      },
                    }),
                    el("button", {
                      class: "small-btn danger", type: "button", text: "完全に削除",
                      onclick: () => {
                        if (!confirm(`「${card.front}」を完全に削除しますか？（元に戻せません）`)) return;
                        book.removed = book.removed.filter((c) => c !== card);
                        saveWordbooks();
                        render();
                      },
                    }),
                  ]),
                ])
              )),
            ])
          : null,

        el("h2", { text: "単語帳の設定", class: "section-gap" }),
        el("div", { class: "card tag-settings" }, [
          el("span", { class: "field-label", text: "単語帳の名前" }),
          el("div", { class: "inline" }, [
            nameInput,
            el("button", { class: "small-btn", type: "button", text: "変更", onclick: rename }),
            el("button", {
              class: "small-btn danger", type: "button", text: "単語帳を削除",
              onclick: () => {
                if (!confirm(`単語帳「${book.name}」を削除しますか？（入っている単語もすべて消え、元に戻せません）`)) return;
                wordbooks.splice(wordbooks.indexOf(book), 1);
                saveWordbooks();
                back();
              },
            }),
          ]),
        ])
      );
    }

    render();
    return root;
  }

  // カードをめくって覚える。onlyIds を渡すとその単語だけ（「まだ」の単語のやり直し）
  function flashcardScreen(id, onlyIds) {
    const book = findBook(id);
    if (!book) return missingBook();
    let deck = onlyIds ? book.cards.filter((c) => onlyIds.includes(c.id)) : book.cards.slice();
    if (book.random) deck = shuffle(deck);
    const known = new Map(); // カードid → true(覚えた) / false(まだ)
    let index = 0;
    let flipped = false;
    const root = el("section");

    function mark(value) {
      known.set(deck[index].id, value);
      deck[index].learned = value; // 単語帳の「覚えた」にも記録する
      saveWordbooks();
      playSound(value ? "correct" : "wrong");
      next();
    }
    function next() {
      if (index < deck.length - 1) { index++; flipped = false; render(); }
      else finish();
    }

    function finish() {
      const notYet = deck.filter((c) => known.get(c.id) !== true);
      const okCount = deck.length - notYet.length;
      playSound("finish");
      setChildren(
        root,
        el("div", { class: "center-screen" }, [
          el("h2", { text: "おつかれさまでした" }),
          el("p", { class: "lead", text: `${deck.length}枚のうち、覚えた ${okCount}枚 ／ まだ ${notYet.length}枚` }),
          notYet.length
            ? el("div", { class: "manage-list wb-result" }, notYet.map((c) =>
                el("div", { class: "manage-item" }, [
                  el("div", { class: "manage-body" }, [
                    el("p", { class: "wb-front", text: c.front }),
                    c.back ? el("p", { class: "wb-back", text: c.back }) : null,
                  ]),
                ])
              ))
            : null,
          el("div", { class: "actions narrow" }, [
            notYet.length
              ? el("button", {
                  class: "primary-btn", type: "button", text: "「まだ」の単語だけもう一度",
                  onclick: () => replace(flashcardScreen, id, notYet.map((c) => c.id)),
                })
              : null,
            el("button", { class: "secondary-btn", type: "button", text: "最初からもう一度", onclick: () => replace(flashcardScreen, id, null) }),
            el("button", { class: "secondary-btn", type: "button", text: "単語帳に戻る", onclick: back }),
          ]),
        ])
      );
    }

    function render() {
      if (!deck.length) { finish(); return; }
      const card = deck[index];
      const showBack = flipped !== !!book.backFirst; // 「意味を先に見せる」なら裏から
      const state = known.get(card.id);
      setChildren(
        root,
        el("div", { class: "flash-top" }, [
          el("span", { text: book.name }),
          el("span", { text: `${index + 1} / ${deck.length}` }),
        ]),
        el("button", {
          class: `flashcard${flipped ? " flipped" : ""}${showBack ? " is-back" : ""}`, type: "button", "data-key": "flip",
          onclick: () => { flipped = !flipped; render(); },
        }, [
          el("span", { class: "flashcard-side", text: showBack ? "意味" : "単語" }),
          el("span", { class: "flashcard-text", text: (showBack ? card.back : card.front) || "（意味なし）" }),
          el("span", { class: "flashcard-hint", text: "クリック（Space）で裏返す" }),
        ]),
        el("div", { class: "flash-mark" }, [
          el("button", { class: `secondary-btn${state === false ? " picked" : ""}`, type: "button", text: "まだ", onclick: () => mark(false) }),
          el("button", { class: `primary-btn${state === true ? " picked" : ""}`, type: "button", text: "覚えた", onclick: () => mark(true) }),
        ]),
        el("div", { class: "flash-nav" }, [
          el("button", {
            class: "small-btn", type: "button", text: "← 前へ", "data-key": "prev", disabled: index === 0,
            onclick: () => { index--; flipped = false; render(); },
          }),
          el("button", { class: "small-btn", type: "button", text: index === deck.length - 1 ? "終わる" : "次へ →", "data-key": "next", onclick: next }),
        ])
      );
    }

    render();
    return root;
  }

  // ヘッダーの「remember」を押すとタイトル画面に戻る
  const headerTitle = document.querySelector(".app-title");
  headerTitle.title = "タイトルに戻る";
  headerTitle.addEventListener("click", goTitle);

  history.push([titleScreen, []]); // 最初の画面（タイトル）はブラウザの履歴に積まない
  show();
})();
