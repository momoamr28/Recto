import { useMemo, useState } from 'react';
import { SEPARATORS, parseText } from './parse.js';
import { addCards, createDeck, view } from './store.js';
import { CardFront, Text, go, plural } from './ui.jsx';

const PROMPT = `Turn my course notes into flashcards.
Rules:
- One idea per card. Short, precise question. Answer of 1 to 20 words.
- For definitions or lists I must know word for word, use a fill-in card: write the sentence with the key words as {{c1::word}} and leave the second column empty.
- Output only the cards, one per line, as: question<TAB>answer. No numbering, no extra text. Put them in a code block.

My notes:
`;

export default function Import({ deckId }) {
  const { decks } = view();
  const [text, setText] = useState('');
  const [file, setFile] = useState(null); // { name, result }
  const [sep, setSep] = useState('auto');
  const [swap, setSwap] = useState(false);
  const [name, setName] = useState('');
  const [target, setTarget] = useState(deckId || '');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [over, setOver] = useState(false);

  const result = useMemo(() => file?.result || parseText(text, sep), [text, sep, file]);
  const cards = swap ? result.cards.map((c) => (/\{\{c\d+::/.test(c.front) ? c : { front: c.back, back: c.front })) : result.cards;

  const open = async (f) => {
    if (!f) return;
    setError(''); setBusy(true); setSep('auto');
    try {
      if (f.size > 200_000_000) throw new Error('That file is over 200 MB. Export it from Anki without media and try again.');
      if (/\.(apkg|colpkg)$/i.test(f.name)) {
        const { readAnki } = await import('./anki.js');
        setFile({ name: f.name, result: await readAnki(f) });
        setText('');
      } else if (/\.(xlsx?|docx?|pdf|pptx?|ods|zip)$/i.test(f.name)) {
        throw new Error('Recto can’t read this type of file. Save a spreadsheet as CSV, or paste the cards below.');
      } else {
        const t = await f.text();
        const backup = /\.json$/i.test(f.name) && readBackup(t);
        if (backup) { backup.forEach((d) => createDeck(d.name, d.cards)); go('/'); return; }
        setFile(null); setText(t);
      }
      if (!name) setName(f.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' '));
    } catch (e) { setError(e.message || 'That file could not be read.'); } finally { setBusy(false); }
  };

  const save = () => {
    const id = target || createDeck(name, cards);
    if (target) addCards(target, cards);
    go(`/deck/${id}`);
  };

  return (
    <main className="page import">
      <h1>Import flashcards</h1>
      <div className="import-grid">
        <section>
          <label className={`drop ${over ? 'over' : ''}`} onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
            onDrop={(e) => { e.preventDefault(); setOver(false); open(e.dataTransfer.files[0]); }}>
            <input type="file" accept=".csv,.tsv,.txt,.md,.json,.apkg,.colpkg,text/*" onChange={(e) => { open(e.target.files[0]); e.target.value = ''; }} />
            <strong>{busy ? 'Reading the file…' : file ? file.name : 'Choose a file or drop it here'}</strong>
            <span>CSV, text, JSON or Anki (.apkg)</span>
          </label>
          {error && <p className="error" role="alert">{error}</p>}
          {file ? <button className="quiet" onClick={() => setFile(null)}>Paste text instead</button> : (
            <label className="field">Or paste them, one card per line
              <textarea rows={10} dir="auto" value={text} onChange={(e) => setText(e.target.value)} spellCheck="false"
                placeholder={'What is a deadlock?\tProcesses waiting for each other forever\nThe {{c1::heap}} stores {{c2::objects}}'} />
            </label>
          )}
          <details>
            <summary>No flashcards yet? Make them from your course</summary>
            <p>Copy this prompt into Claude or ChatGPT, add your notes under it, and paste the result above.</p>
            <pre>{PROMPT}</pre>
            <button onClick={() => navigator.clipboard.writeText(PROMPT).then(() => setCopied(true), () => setCopied(false))}>{copied ? 'Copied' : 'Copy the prompt'}</button>
          </details>
        </section>
        <section aria-live="polite">
          {cards.length === 0 ? (
            <div className="blank-preview"><h2>Your cards will show up here</h2>
              <p>{text.trim() ? 'No cards found in this text. Put a tab, comma or dash between each question and its answer.' : 'Any common separator works. Write a word as {{c1::word}} to choose the blank yourself.'}</p>
            </div>
          ) : (
            <>
              <h2>{plural(cards.length, 'card')} found</h2>
              {result.skipped > 0 && <p className="note">{plural(result.skipped, 'line')} skipped: empty, repeated or too long.</p>}
              {result.media > 0 && <p className="note">{plural(result.media, 'card')} had pictures. Only their text is imported.</p>}
              <ul className="cards">{cards.slice(0, 6).map((c, i) => <li key={i}><CardFront card={c} /><Text>{c.back}</Text></li>)}</ul>
              {cards.length > 6 && <p className="note">And {plural(cards.length - 6, 'more card', 'more cards')}.</p>}
              <div className="row">
                <label className="check"><input type="checkbox" checked={swap} onChange={(e) => setSwap(e.target.checked)} /> Swap question and answer</label>
              </div>
              <label className="field">Put them in
                <select value={target} onChange={(e) => setTarget(e.target.value)}>
                  <option value="">A new deck</option>{decks.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
                </select>
              </label>
              {!target && <label className="field">Deck name<input dir="auto" value={name} maxLength={120} placeholder="Operating systems, chapter 3" onChange={(e) => setName(e.target.value)} /></label>}
              <button className="primary big" onClick={save}>Import {plural(cards.length, 'card')}</button>
            </>
          )}
          {!file && text.trim() && (
            <label className="field">Separator
              <select value={sep} onChange={(e) => setSep(e.target.value)}>
                <option value="auto">Detect it for me</option>{Object.entries(SEPARATORS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </label>
          )}
        </section>
      </div>
    </main>
  );
}

function readBackup(text) {
  try {
    const { app, decks } = JSON.parse(text);
    if (app !== 'recto' || !Array.isArray(decks)) return null;
    return decks.map((d) => ({
      name: String(d.name || ''),
      cards: d.cards.filter((c) => typeof c.front === 'string' && typeof c.back === 'string' && c.front.length <= 4000 && c.back.length <= 4000)
        .map((c) => ({ front: c.front, back: c.back, hook: String(c.hook || '').slice(0, 1000) })),
    }));
  } catch { return null; }
}
