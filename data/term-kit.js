// 用語をまとめて追加するための共通の関数（extra12.js 以降で使う）。
// const N = TermKit("ネットワーク");
// N(用語名, 用語のレベル, 説明, くわしい解説, [まぎらわしい用語3つ], 2問目の難易度, 2問目, [正解, 誤答3つ], 2問目の解説, 誤答の理由3つ, { al: 別名 })
// ・1問目「○○の説明として…」は、説明とまぎらわしい用語の説明から自動で作る
// ・2問目の「誤答の理由」を省く（null）と、選択肢を用語名とみなして、その用語の説明を理由にする
// ・まだ用語になっていない語は TermKit.extra に説明だけを書く
window.TermKit = (category) => (name, level, description, explanation, near, qLevel, question, choices, answerText, reasons, opt = {}) => {
  const look = (n) => {
    const t = window.TERMS.find((x) => x.name === n);
    const d = t ? t.description : window.TermKit.extra[n];
    if (!d) console.warn(`term-kit.js: 「${n}」の説明が見つかりません（${name}）`);
    return d || n;
  };
  // 同じ名前の用語がすでにあるときは、2問目だけをその用語に足す
  const same = window.TERMS.find((t) => t.name === name);
  const term = same || { genre: "情報・テクノロジー", category, name, description, explanation, questions: [], aliases: opt.al || [] };
  if (!same) window.TERMS.push(term);
  window.TermKit.pending.push(() => {
    term.questions.push(
      ...(same ? [] : [{
        question: `${name}の説明として、最も適切なものはどれか。`,
        choices: [description, ...near.map(look)], answer: 0, level: [0, 1, 1, 1, 2, 3][level],
        explanation: `${name}：${description}。`,
        choiceExplanations: [`正解。${name}の説明。`, ...near.map((n) => `${n}の説明。`)],
      }]),
      {
        question, choices, answer: 0, level: qLevel, explanation: answerText,
        choiceExplanations: reasons
          ? ["正解。", ...reasons]
          : choices.map((n, i) => `${i ? "" : "正解。"}${n}は、${look(n)}。`),
      }
    );
  });
};
window.TermKit.extra = {};
window.TermKit.pending = [];
// すべての用語を追加した後に呼ぶ（後のファイルの用語も選択肢に使えるように、問題は最後にまとめて作る）
window.TermKit.build = () => { for (const f of window.TermKit.pending.splice(0)) f(); };
