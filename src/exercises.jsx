// The question types. Each calls onDone({ ok }) once the learner moves on.
import { useEffect, useMemo, useRef, useState } from 'react';
import { ask, choices, compare, isLong, makeBlanks, recall } from './text.js';
import { editCard } from './store.js';
import { Text } from './ui.jsx';

// Keyboard: Enter continues. The short wait stops the Enter that sent the answer from also skipping the feedback.
function useEnter(fn, active = true) {
  const latest = useRef(fn);
  latest.current = fn;
  useEffect(() => {
    if (!active) return undefined;
    const from = performance.now();
    const on = (e) => {
      if (e.key !== 'Enter' || e.repeat || e.isComposing || performance.now() - from < 150) return;
      if (/^(BUTTON|TEXTAREA|A)$/.test(e.target.tagName) || e.target.closest?.('.hook')) return;
      e.preventDefault();
      latest.current();
    };
    window.addEventListener('keydown', on);
    return () => window.removeEventListener('keydown', on);
  }, [active]);
}

const Paper = ({ children }) => <div className="paper">{children}</div>;

function Hook({ card }) {
  const [v, setV] = useState(card.hook || '');
  const save = () => { if (v.trim() !== (card.hook || '')) editCard(card.id, { hook: v.trim() }); };
  return (
    <label className="hook">Memory hook
      <input dir="auto" value={v} maxLength={1000} onChange={(e) => setV(e.target.value)} onBlur={save}
        placeholder="A rhyme, a picture, anything that makes it stick"
        onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} />
    </label>
  );
}

function Feedback({ result, card, answer, onDone }) {
  const { ok, typo } = result;
  const { note, full } = ask(card);
  const go = useRef();
  useEnter(() => onDone({ ok }));
  // Focus left on a disabled option would swallow the Enter key.
  useEffect(() => { const t = setTimeout(() => { if (!document.activeElement?.closest('.hook, .sign')) go.current?.focus({ preventScroll: true }); }, 150); return () => clearTimeout(t); }, []);
  return (
    <div className={`feedback ${ok ? 'good' : 'bad'}`} role="status">
      <div className="feedback-in">
        <strong>{ok ? (typo ? 'Right, but check the spelling' : 'Right') : 'Not yet'}</strong>
        {(!ok || typo) && answer !== false && <Text className="answer">{full || answer}</Text>}
        {note && <Text className="note">{note}</Text>}
        {!ok && <Hook card={card} />}
        <div className="row end">
          {!ok && <button className="quiet" onClick={() => onDone({ ok: true })}>I was right</button>}
          <button ref={go} className="primary" onClick={() => onDone({ ok })}>Continue</button>
        </div>
      </div>
    </div>
  );
}

export function Study({ card, onDone }) {
  const [open, setOpen] = useState(false);
  const { prompt, answer, full, note } = ask(card);
  const next = () => (open ? onDone({ ok: true }) : setOpen(true));
  useEnter(next);
  return (
    <>
      <p className="task">{open ? 'Read it, close your eyes and say it once. Then make a hook for it.' : 'New card. Guess before you look: even a wrong guess helps you remember.'}</p>
      <Paper>
        <Text className="prompt">{open && full ? full : prompt}</Text>
        {open && <Text className="reveal">{full ? <mark>{answer}</mark> : answer}</Text>}
        {open && note && <Text className="note">{note}</Text>}
      </Paper>
      {open && <Hook card={card} />}
      <div className="row end"><button className="primary" onClick={next}>{open ? 'I have it' : 'Show the answer'}</button></div>
    </>
  );
}

export function Flip({ card, onDone }) {
  const [open, setOpen] = useState(false);
  const { prompt, answer, note } = ask(card);
  useEffect(() => {
    const on = (e) => {
      if (e.target.tagName === 'INPUT') return;
      if (e.key === ' ' && !open) { e.preventDefault(); setOpen(true); }
      if (open && e.key === '1') onDone({ ok: false });
      if (open && e.key === '2') onDone({ ok: true });
    };
    window.addEventListener('keydown', on);
    return () => window.removeEventListener('keydown', on);
  });
  return (
    <>
      <p className="task">Say the answer out loud, then check.</p>
      <Paper>
        <Text className="prompt">{prompt}</Text>
        {open && <Text className="reveal">{answer}</Text>}
        {open && (note || card.hook) && <Text className="note">{[note, card.hook].filter(Boolean).join('\n')}</Text>}
      </Paper>
      {open
        ? <div className="row two"><button onClick={() => onDone({ ok: false })}>I didn’t know it</button><button className="primary" onClick={() => onDone({ ok: true })}>I knew it</button></div>
        : <div className="row end"><button className="primary" onClick={() => setOpen(true)}>Show the answer</button></div>}
    </>
  );
}

export function Choice({ card, deck, silent, onDone }) {
  const { prompt, answer } = ask(card);
  const [options] = useState(() => choices(card, deck));
  const [picked, setPicked] = useState(null);
  const pick = (o) => { if (picked !== null) return; if (silent) onDone({ ok: o === answer, given: o }); else setPicked(o); };
  useEffect(() => {
    const on = (e) => { const o = options[Number(e.key) - 1]; if (o !== undefined && e.target.tagName !== 'INPUT') pick(o); };
    window.addEventListener('keydown', on);
    return () => window.removeEventListener('keydown', on);
  });
  return (
    <>
      <p className="task">Choose the answer.</p>
      <Paper><Text className="prompt">{prompt}</Text></Paper>
      <div className="options">
        {options.map((o, i) => (
          <button key={o} disabled={picked !== null} onClick={() => pick(o)}
            className={picked === null ? '' : o === answer ? 'good' : o === picked ? 'bad' : ''}>
            <kbd>{i + 1}</kbd><Text as="span">{o}</Text>
          </button>
        ))}
      </div>
      {picked !== null && <Feedback result={{ ok: picked === answer }} card={card} answer={answer} onDone={onDone} />}
    </>
  );
}

export function Blanks({ card, level = 0, silent, autoFocus = true, onDone }) {
  const { prompt, parts } = useMemo(() => makeBlanks(card, level), [card.id, level]);
  const count = parts.filter((p) => p.blank !== undefined).length;
  const [values, setValues] = useState(() => Array(count).fill(''));
  const [marks, setMarks] = useState(null);
  const refs = useRef([]);
  useEffect(() => { if (autoFocus) refs.current[0]?.focus({ preventScroll: true }); }, []);
  const check = () => {
    const wanted = parts.filter((p) => p.blank !== undefined).map((p) => p.blank);
    const m = wanted.map((w, i) => compare(values[i], w, wanted.filter((_, j) => j !== i)));
    if (silent) onDone({ ok: !m.includes('wrong'), given: values.join(', ') }); else { document.activeElement?.blur(); setMarks(m); }
  };
  let n = -1;
  return (
    <form onSubmit={(e) => { e.preventDefault(); if (!marks) check(); }}>
      <p className="task">{count === 1 ? 'Fill in the blank.' : `Fill in the ${count} blanks.`}</p>
      <Paper>
        {prompt && <Text className="prompt small">{prompt}</Text>}
        <Text className="cloze">
          {parts.map((p, k) => {
            if (p.blank === undefined) return <span key={k}>{p.text}</span>;
            const i = ++n;
            const mark = marks?.[i];
            return (
              <span key={k} className={`slot ${mark || ''}`}>
                <input ref={(el) => { refs.current[i] = el; }} value={values[i]} placeholder={p.hint} readOnly={Boolean(marks)}
                  dir="auto" size={Math.max(4, Math.min(26, p.blank.length + 1))} aria-label={`Blank ${i + 1} of ${count}`}
                  autoComplete="off" autoCapitalize="off" autoCorrect="off" spellCheck="false" enterKeyHint={i < count - 1 ? 'next' : 'done'}
                  onChange={(e) => setValues(values.map((v, j) => (j === i ? e.target.value : v)))}
                  onKeyDown={(e) => {
                    if (e.key !== 'Enter' || marks) return;
                    const empty = values.findIndex((v, j) => j > i && !v.trim());
                    if (empty >= 0) { e.preventDefault(); refs.current[empty].focus(); }
                  }} />
                {mark && mark !== 'exact' && <b>{p.blank}</b>}
              </span>
            );
          })}
        </Text>
      </Paper>
      {marks
        ? <Feedback result={{ ok: !marks.includes('wrong'), typo: marks.includes('typo') }} card={card} answer={false} onDone={onDone} />
        : <div className="row end"><button className="primary">Check</button></div>}
    </form>
  );
}

export function Type({ card, deck, silent, onDone }) {
  const { prompt, answer } = ask(card);
  const long = isLong(answer);
  const [value, setValue] = useState('');
  const [result, setResult] = useState(null);
  const ref = useRef();
  useEffect(() => { ref.current?.focus({ preventScroll: true }); }, []);
  const check = () => {
    let r;
    if (long) { const { marked, score } = recall(value, answer); r = { ok: score >= 0.6, marked, score }; } else {
      const c = compare(value, answer, deck.filter((d) => d.id !== card.id).map((d) => ask(d).answer));
      r = { ok: c !== 'wrong', typo: c === 'typo' };
    }
    if (silent) onDone({ ok: r.ok, given: value }); else { ref.current?.blur(); setResult(r); }
  };
  const shared = {
    ref, value, dir: 'auto', readOnly: Boolean(result), 'aria-label': 'Your answer', autoComplete: 'off', autoCapitalize: 'off', spellCheck: false,
    onChange: (e) => setValue(e.target.value), placeholder: long ? 'Write everything you remember' : 'Type the answer',
  };
  return (
    <form onSubmit={(e) => { e.preventDefault(); if (!result) check(); }}>
      <p className="task">{long ? 'Write it from memory. Your own words are fine, the key words count.' : 'Type it from memory.'}</p>
      <Paper>
        <Text className="prompt">{prompt}</Text>
        {long
          ? <textarea rows={4} {...shared} onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && !result) { e.preventDefault(); check(); } }} />
          : <input {...shared} enterKeyHint="done" />}
        {result?.marked && (
          <div className="recalled">
            <p>You had {Math.round(result.score * 100)}% of the key words. The missing ones are marked.</p>
            <Text>{result.marked.map((m, i) => (m.ok === undefined ? m.text : m.ok ? <b key={i}>{m.text}</b> : <mark key={i}>{m.text}</mark>))}</Text>
          </div>
        )}
      </Paper>
      {result
        ? <Feedback result={result} card={card} answer={long ? false : answer} onDone={onDone} />
        : <div className="row end">{!silent && <button type="button" className="quiet" onClick={check}>I don’t know</button>}<button className="primary">Check</button></div>}
    </form>
  );
}
