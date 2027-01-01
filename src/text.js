// Comparing answers, making blanks, reading {{c1::cloze}} cards.
const ARABIC_MARKS = /[\u0610-\u061A\u064B-\u065F\u0670\u0640]/g;

export function normalize(s) {
  const out = s.normalize('NFKD').replace(ARABIC_MARKS, '').replace(/\p{M}/gu, '').toLowerCase()
    .replace(/[أإآٱ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه')
    .replace(/[٠-٩]/g, (d) => d.charCodeAt(0) - 0x660)
    .replace(/œ/g, 'oe').replace(/æ/g, 'ae').replace(/[’‘`]/g, "'")
    .replace(/\b(l|d|qu|n|s|c|j)'(?=\p{L})/gu, '')
    .replace(/(\d)[.,](?=\d)/g, '$1\u0001')
    .replace(/(^|\s|[(=*/^<>])[-−](?=\d)/g, '$1\u0002')
    .replace(/[^\p{L}\p{N}+#=<>*/^%\u0001\u0002]+/gu, ' ')
    .replace(/\u0001/g, '.').replace(/\u0002/g, '-')
    .trim();
  return out || s.trim().toLowerCase();
}

const ARTICLES = /^(the|a|an|to|le|la|les|un|une|des|du|el|der|die|das) (?=.)/;
const key = (s) => normalize(s).replace(ARTICLES, '');

// Edit distance where swapping two neighbouring letters counts as one slip.
export function distance(a, b) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i]);
  for (let j = 0; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const same = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + same);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
  }
  return d[a.length][b.length];
}

// One slip per word of 5+ letters. Numbers and symbols must be exact.
function wordsClose(a, b) {
  const x = a.split(' ');
  const y = b.split(' ');
  return x.length === y.length && x.every((w, i) => {
    if (w === y[i]) return true;
    if (w.length < 5 || y[i].length < 5 || /[^\p{L}]/u.test(w + y[i])) return false;
    return distance(w, y[i]) <= 1;
  });
}

// 'exact' | 'typo' | 'wrong'. `others` are different answers that must not pass as a typo of this one.
export function compare(given, answer, others = []) {
  if (!given.trim()) return 'wrong';
  const g = key(given);
  const accepted = [answer, answer.replace(/\s+\([^)]*\)/g, ''), ...answer.split(/\s+\/\s+|\s*;\s*/)]
    .filter((s) => s.trim()).map(key);
  if (accepted.includes(g)) return 'exact';
  if (others.some((o) => key(o) === g)) return 'wrong';
  return accepted.some((a) => wordsClose(g, a)) ? 'typo' : 'wrong';
}

const STOP = new Set((
  'a an and are as at be been but by can do does for from had has have he her his how i if in into is it its may more most '
  + 'no not of on one or our she should so some such than that the their them then there these they this those to was we '
  + 'were what when where which while who why will with would you your also each between used using use '
  + 'au aux avec ce ces cette comme dans de des du elle en est et eux il ils je la le les leur lui ma mais me même mes moi mon '
  + 'ne nos notre nous on ou où par pas pour plus qu que qui sa sans se ses si son sont sur ta te tes toi ton tu un une vos votre vous être '
  + 'من في على الى إلى عن مع هو هي هذا هذه ذلك تلك التي الذي ان أن إن كان كانت ما لا لم او أو ثم قد كل بين و يكون تكون'
).split(' ').map(normalize));

// Splits into words and the text between them, keeping everything so it can be joined back.
export const tokens = (s) => s.match(/[\p{L}\p{N}\p{M}]+(?:['’.,-][\p{L}\p{N}\p{M}]+)*|[^\p{L}\p{N}]+|./gu) || [];
const isWord = (t) => /[\p{L}\p{N}]/u.test(t);
const weight = (t) => (/\d/.test(t) ? 9 : Math.min(t.length, 10)) + (/^\p{Lu}/u.test(t) ? 2 : 0);
export const keyWords = (s) => {
  const words = tokens(s).filter(isWord);
  const good = words.filter((w) => !STOP.has(normalize(w)) && (w.length > 2 || /\d/.test(w)));
  return good.length ? good : words;
};
export const wordCount = (s) => tokens(s).filter(isWord).length;
export const isLong = (s) => wordCount(s) > 9;

const CLOZE = /\{\{c\d+::([\s\S]*?)(?:::([\s\S]*?))?\}\}/g;
export const isCloze = (card) => /\{\{c\d+::[\s\S]*?\}\}/.test(card.front);

export function clozeParts(text) {
  const parts = [];
  let at = 0;
  for (const m of text.matchAll(CLOZE)) {
    if (m.index > at) parts.push({ text: text.slice(at, m.index) });
    parts.push({ blank: m[1], hint: m[2] || '' });
    at = m.index + m[0].length;
  }
  if (at < text.length) parts.push({ text: text.slice(at) });
  return parts;
}

// What to ask and what to expect, the same shape for normal and cloze cards.
export function ask(card) {
  if (!isCloze(card)) return { prompt: card.front, answer: card.back, note: '' };
  const parts = clozeParts(card.front);
  return {
    prompt: parts.map((p) => (p.blank === undefined ? p.text : `[${p.hint || '…'}]`)).join(''),
    answer: parts.filter((p) => p.blank !== undefined).map((p) => p.blank).join(', '),
    full: parts.map((p) => p.blank ?? p.text).join(''),
    note: card.back,
  };
}

const hintFor = (word) => {
  const chars = [...word];
  return chars.length < 3 ? '' : chars[0] + '·'.repeat(Math.min(chars.length - 1, 12));
};

/*
 * Fill-in-the-blanks. `level` 0 hides about a third of the key words, 1 about two thirds, 2 all of them.
 * A one or two word answer becomes a single blank showing its first letter.
 */
export function makeBlanks(card, level = 0, random = Math.random) {
  if (isCloze(card)) return { prompt: '', parts: clozeParts(card.front) };
  const all = tokens(card.back);
  if (all.filter(isWord).length <= 2) {
    return { prompt: card.front, parts: [{ blank: card.back, hint: level === 0 ? hintFor(card.back.trim()) : '' }] };
  }
  const wanted = new Set(keyWords(card.back));
  const candidates = all.map((t, i) => ({ t, i })).filter(({ t }) => wanted.has(t));
  const share = [0.34, 0.67, 1][level] ?? 1;
  const count = Math.max(1, Math.min(level === 2 ? 14 : 8, Math.round(candidates.length * share)));
  const hidden = new Set(candidates
    .map((c) => ({ i: c.i, score: weight(c.t) * (0.5 + random()) }))
    .sort((a, b) => b.score - a.score).slice(0, count).map((c) => c.i));
  const parts = [];
  all.forEach((t, i) => {
    if (hidden.has(i)) parts.push({ blank: t, hint: level === 0 ? hintFor(t) : '' });
    else if (parts.at(-1)?.text !== undefined) parts.at(-1).text += t;
    else parts.push({ text: t });
  });
  return { prompt: card.front, parts };
}

// For long answers written from memory: which key words did they remember?
export function recall(given, answer) {
  const said = normalize(given).split(' ');
  const wanted = new Set(keyWords(answer));
  let hit = 0;
  let total = 0;
  const marked = tokens(answer).map((t) => {
    if (!wanted.has(t)) return { text: t };
    total++;
    const ok = normalize(t).split(' ').every((w) => said.some((s) => s === w || wordsClose(s, w)
      || (w.length > 4 && s.length > 4 && !/\d/.test(w) && (s.startsWith(w.slice(0, -1)) || w.startsWith(s)))));
    if (ok) hit++;
    return { text: t, ok };
  });
  return { marked, score: total ? hit / total : 0 };
}

export function shuffle(list, random = Math.random) {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// Wrong options that look like the right one: similar length, all different.
export function choices(card, deck, random = Math.random) {
  const right = ask(card).answer;
  const seen = new Set([key(right)]);
  const pool = [];
  for (const c of shuffle(deck, random)) {
    const a = ask(c).answer;
    if (!a.trim() || seen.has(key(a))) continue;
    seen.add(key(a));
    pool.push(a);
  }
  const near = (a) => Math.abs(Math.log((a.length + 3) / (right.length + 3))) + (/\d/.test(a) === /\d/.test(right) ? 0 : 0.7);
  return shuffle([right, ...pool.slice(0, 60).sort((a, b) => near(a) - near(b)).slice(0, 3)], random);
}
