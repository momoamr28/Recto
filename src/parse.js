// Turns pasted text or a file into [{ front, back }].
export const SEPARATORS = {
  '\t': 'Tab', ',': 'Comma', ';': 'Semicolon', '|': 'Vertical bar |', '::': 'Double colon ::', ' - ': 'Dash', ': ': 'Colon', '=': 'Equals =',
};
const FRONT = /^(front|question|q|term|word|prompt|recto|terme|mot|السؤال|سؤال|الكلمة)$/i;
const BACK = /^(back|answer|a|definition|meaning|verso|réponse|reponse|définition|الجواب|جواب|الإجابة|التعريف)$/i;

// CSV rules: "quoted, fields", "" for a quote, line breaks allowed inside quotes.
export function splitRows(text, sep) {
  if (sep.length > 1) {
    return text.split('\n').map((l) => {
      const i = l.indexOf(sep);
      return i < 0 ? [l] : [l.slice(0, i), l.slice(i + sep.length)];
    });
  }
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  let start = true;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch !== '"') field += ch;
      else if (text[i + 1] === '"') { field += '"'; i++; } else quoted = false;
    } else if (ch === '"' && start) { quoted = true; start = false;
    } else if (ch === sep) { row.push(field); field = ''; start = true;
    } else if (ch === '\n') { row.push(field); rows.push(row); row = []; field = ''; start = true;
    } else { field += ch; start = false; }
  }
  // An unclosed quote would swallow the rest of the file: read it line by line instead.
  if (quoted) return text.split('\n').map((l) => l.split(sep));
  row.push(field);
  rows.push(row);
  return rows;
}

const filled = (r) => r.filter((x) => x.trim()).length;

export function guessSeparator(text) {
  let best = ['\t', 0];
  for (const sep of Object.keys(SEPARATORS)) {
    const rows = splitRows(text.slice(0, 20000), sep).filter(filled);
    if (!rows.length) continue;
    const two = rows.filter((r) => filled(r) >= 2).length / rows.length;
    const exact = rows.filter((r) => filled(r) === 2).length / rows.length;
    const score = two + exact * 0.5;
    if (score > best[1] + 0.05) best = [sep, score];
  }
  return best[0];
}

function fromRows(rows) {
  const list = rows.map((r) => r.map((x) => x.trim())).filter((r) => r.some(Boolean) && !r.every((x) => /^:?-{2,}:?$/.test(x) || !x));
  if (!list.length) return [];
  let f = list[0].findIndex((x) => FRONT.test(x));
  let b = list[0].findIndex((x) => BACK.test(x));
  const header = f >= 0 && b >= 0;
  if (!header) { f = 0; b = 1; }
  return list.slice(header ? 1 : 0).map((r) => ({
    front: r[f] || '',
    // Without named columns, keep anything after the second column instead of losing it.
    back: header ? r[b] || '' : r.slice(1).filter(Boolean).join('\n'),
  }));
}

function fromQA(text) {
  const out = [];
  let side = null;
  for (const line of text.split('\n')) {
    const m = line.match(/^\s*(?:\d+[.)]\s*)?\**(Q|Question|Front|A|R|Answer|Réponse|Back|س|ج|السؤال|الجواب)\s*\d*\**\s*[:：]\**\s*(.*)$/i);
    if (m) {
      side = /^(Q|F|س|السؤال)/i.test(m[1]) ? 'front' : 'back';
      if (side === 'front') out.push({ front: m[2], back: '' });
      else if (out.length) out.at(-1).back = m[2];
    } else if (side && out.length && line.trim()) out.at(-1)[side] += `\n${line.trim()}`;
  }
  return out;
}

function fromJson(text) {
  let data;
  try { data = JSON.parse(text); } catch { return null; }
  const list = Array.isArray(data) ? data : data?.cards || data?.flashcards || data?.questions;
  if (!Array.isArray(list)) return null;
  const pick = (o, re) => { const k = Object.keys(o).find((x) => re.test(x)); return k === undefined ? '' : String(o[k] ?? ''); };
  return list.filter((o) => o && typeof o === 'object')
    .map((o) => (Array.isArray(o) ? { front: String(o[0] ?? ''), back: String(o[1] ?? '') } : { front: pick(o, FRONT), back: pick(o, BACK) }));
}

export function parseText(raw, sep = 'auto') {
  let text = raw.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').trim();
  const done = (cards, used) => {
    const seen = new Set();
    const good = [];
    let skipped = 0;
    for (const c of cards) {
      const front = c.front.trim();
      const back = c.back.trim();
      const usable = front && (back || /\{\{c\d+::/.test(front)) && front.length <= 4000 && back.length <= 4000;
      const k = `${front}\u0000${back}`;
      if (!usable || seen.has(k)) { skipped++; continue; }
      seen.add(k);
      good.push({ front, back });
    }
    return { cards: good, skipped, separator: used };
  };
  if (!text) return { cards: [], skipped: 0, separator: 'auto' };
  if (sep === 'auto') {
    const json = /^[[{]/.test(text) && fromJson(text);
    if (json) return done(json, 'json');
    const qa = fromQA(text);
    if (qa.filter((c) => c.back).length >= Math.max(1, qa.length * 0.6)) return done(qa, 'qa');
  }
  // Anki text exports begin with lines such as "#separator:tab".
  const told = text.match(/^#separator:(.+)$/im)?.[1].trim().toLowerCase();
  const anki = /^#(separator|html|tags|columns|notetype|deck|guid)/i.test(text);
  if (anki) text = text.split('\n').filter((l) => !/^#[a-z ]+:/i.test(l)).join('\n');
  const named = { tab: '\t', comma: ',', semicolon: ';', pipe: '|', colon: ': ' }[told];
  const used = sep === 'auto' ? named || guessSeparator(text) : sep;
  let rows = splitRows(text, used);
  if (used === '|') rows = rows.map((r) => (r.length > 2 && !r[0].trim() ? r.slice(1, r.at(-1).trim() ? undefined : -1) : r));
  let cards = fromRows(rows);
  if (anki) cards = cards.map((c) => ({ front: plain(c.front), back: plain(c.back) }));
  return done(cards, used);
}

// HTML to text. DOMParser never runs scripts or loads images.
export function plain(html) {
  if (!/[<&]/.test(html)) return html.replace(/\[sound:[^\]]*\]/g, '').trim();
  const spaced = html.replace(/<br\s*\/?>/gi, '\n').replace(/<\/(div|p|li|tr|h\d)>/gi, '\n$&').replace(/<li[^>]*>/gi, '$&- ');
  const doc = new DOMParser().parseFromString(spaced, 'text/html');
  doc.querySelectorAll('script,style').forEach((n) => n.remove());
  return doc.body.textContent.replace(/\[sound:[^\]]*\]/g, '').replace(/\u00a0/g, ' ').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}
