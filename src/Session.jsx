// Runs a study session: picks the cards, orders the questions, repeats what was missed, and updates the schedule.
import { useEffect, useRef, useState } from 'react';
import { Blanks, Choice, Flip, Study, Type } from './exercises.jsx';
import { ask, choices, isCloze, isLong, shuffle } from './text.js';
import { box, isDue, isNew } from './schedule.js';
import { countAnswer, grade, view } from './store.js';
import { Text, go, plural } from './ui.jsx';

export const MODES = {
  learn: { name: 'Learn', text: 'New cards, step by step: see it, recognize it, fill it in, write it.' },
  blanks: { name: 'Fill in the blanks', text: 'Key words go missing from the answer.' },
  type: { name: 'Write it', text: 'The full answer, from memory.' },
  choice: { name: 'Multiple choice', text: 'A quick warm-up.' },
  match: { name: 'Match pairs', text: 'Six pairs against the clock.' },
  flip: { name: 'Flip cards', text: 'The classic way, you grade yourself.' },
  test: { name: 'Mock test', text: 'Mixed questions, no help, score at the end.' },
};

const canChoose = (card, deck) => choices(card, deck).length >= 3;

// The ladder a card climbs, from easy to hard.
function ladder(card, deck) {
  const steps = canChoose(card, deck) ? ['choice'] : [];
  if (isCloze(card)) return [...steps, 'blanks0', 'blanks0'];
  return isLong(card.back) ? [...steps, 'blanks0', 'blanks1', 'type'] : [...steps, 'blanks0', 'type'];
}
function reviewStep(card, i) {
  if (isCloze(card)) return 'blanks2';
  if (box(card.prog) <= 1) return 'blanks1';
  return box(card.prog) === 2 && i % 2 ? 'blanks2' : 'type';
}

const need = (c) => (isDue(c.prog) ? 0 : isNew(c.prog) ? 1 : 2);
const byNeed = (a, b) => need(a) - need(b) || (a.prog?.ivl ?? 0) - (b.prog?.ivl ?? 0);

export function buildSession(mode, cards, size) {
  const deckOf = (c) => cards.filter((x) => x.deck === c.deck);
  if (mode === 'review') {
    return shuffle(cards.filter((c) => isDue(c.prog))).slice(0, 50).map((c, i) => ({ card: c, steps: [reviewStep(c, i)] }));
  }
  if (mode === 'learn') {
    const fresh = cards.filter((c) => isNew(c.prog)).slice(0, size);
    const list = fresh.length ? fresh : [...cards].sort(byNeed).slice(0, size);
    return list.map((c) => ({ card: c, steps: isNew(c.prog) ? ['study', ...ladder(c, deckOf(c))] : ladder(c, deckOf(c)) }));
  }
  const sorted = shuffle(cards).sort(byNeed);
  const list = mode === 'test' ? shuffle(cards) : sorted;
  return shuffle(list.slice(0, Math.max(size, mode === 'test' ? 20 : size))).map((c, i) => {
    if (mode === 'blanks') return { card: c, steps: [`blanks${Math.min(2, box(c.prog))}`] };
    if (mode === 'test') {
      const kinds = isCloze(c) ? ['blanks2'] : isLong(c.back) ? ['blanks1', 'choice'] : ['type', 'choice', 'blanks1'];
      const k = kinds[i % kinds.length];
      return { card: c, steps: [k === 'choice' && !canChoose(c, deckOf(c)) ? 'type' : k] };
    }
    if (mode === 'type' && isCloze(c)) return { card: c, steps: ['blanks2'] };
    return { card: c, steps: [mode] };
  });
}

export default function Session({ mode, deckId, size }) {
  const back = deckId ? `/deck/${deckId}` : '/';
  const [round, setRound] = useState(0);
  return <Run key={round} mode={mode} deckId={deckId} size={size} back={back} again={() => setRound(round + 1)} />;
}

function Run({ mode, deckId, size, back, again }) {
  const silent = mode === 'test';
  const [start] = useState(() => {
    const v = view();
    const cards = deckId ? v.cards(deckId) : v.all;
    return { cards, queue: buildSession(mode, cards, size).map((q, i) => ({ ...q, n: i, at: 0, misses: 0 })) };
  });
  const [queue, setQueue] = useState(start.queue);
  const [turn, setTurn] = useState(0);
  const [log, setLog] = useState([]);
  const graded = useRef(new Set());
  const total = start.queue.length;
  const finished = log.filter((l) => l.done).length;
  const q = queue[0];

  useEffect(() => { window.scrollTo(0, 0); }, [turn]);

  if (!total) {
    return <Shell back={back}><div className="empty"><h1>Nothing to study here yet</h1><p>{mode === 'review' ? 'You are up to date. Learn some new cards, or come back tomorrow.' : 'This deck has no cards.'}</p><a className="button primary" href={`#${back}`}>Go back</a></div></Shell>;
  }

  const step = q?.steps[q.at];
  const done = ({ ok, given }) => {
    const rest = queue.slice(1);
    const { card } = q;
    const studied = step === 'study';
    if (!studied) countAnswer(ok);
    const entry = { card, n: q.n, ok, given, first: !studied && !log.some((l) => l.n === q.n && !l.study), study: studied, done: false };
    let next = null;
    if (silent) entry.done = true;
    else if (ok) {
      if (q.at + 1 < q.steps.length) next = { ...q, at: q.at + 1 };
      else {
        entry.done = true;
        // Recognizing an answer in a list isn't knowing it, so multiple choice alone never delays a review.
        if (mode !== 'choice' && !graded.current.has(card.id)) grade(card.id, 'good');
      }
    } else {
      if (!isNew(card.prog) && !graded.current.has(card.id)) { graded.current.add(card.id); grade(card.id, 'miss'); }
      const steps = mode === 'review' && !isCloze(card) ? ['blanks0', 'type'] : q.steps;
      const first = steps[0] === 'study' ? 1 : 0;
      next = { ...q, steps, at: mode === 'review' ? 0 : Math.max(first, q.at - 1), misses: q.misses + 1 };
    }
    if (next) rest.splice(Math.min(rest.length, ok ? 3 : 2), 0, next);
    setLog([...log, entry]);
    setQueue(rest);
    setTurn(turn + 1);
  };

  if (!q) return <Shell back={back} progress={1}><Summary log={log} mode={mode} total={total} back={back} again={again} deckId={deckId} /></Shell>;

  const level = Number(step.match(/\d$/)?.[0] ?? 0);
  const Kind = { study: Study, choice: Choice, type: Type, flip: Flip }[step] || Blanks;
  // A memory hook written earlier in this session should already show.
  const card = { ...q.card, hook: view().cards(q.card.deck).find((c) => c.id === q.card.id)?.hook ?? q.card.hook };
  const partial = queue.reduce((s, x) => s + x.at / x.steps.length, 0);
  return (
    <Shell back={back} progress={(finished + partial) / total} label={`${finished} of ${total} done`}>
      <Kind key={turn} card={card} level={level} silent={silent} onDone={done}
        deck={deckId ? start.cards : start.cards.filter((c) => c.deck === q.card.deck)} />
    </Shell>
  );
}

export function Shell({ back, progress, label, children }) {
  return (
    <div className="session">
      <header>
        <a href={`#${back}`} className="button quiet">Stop</a>
        {progress !== undefined && <progress value={progress} max="1" aria-label="Session progress" />}
        {label && <span>{label}</span>}
      </header>
      <main>{children}</main>
    </div>
  );
}

function Summary({ log, mode, total, back, again, deckId }) {
  const firsts = log.filter((l) => l.first);
  const right = firsts.filter((l) => l.ok).length;
  const hard = [...new Map(log.filter((l) => !l.ok).map((l) => [l.card.id, l])).values()];
  const v = view();
  const left = mode === 'review' ? v.all.filter((c) => isDue(c.prog) && (!deckId || c.deck === deckId)).length
    : mode === 'learn' ? v.cards(deckId).filter((c) => isNew(c.prog)).length : 0;
  return (
    <div className="summary">
      <h1>{mode === 'test' ? `You scored ${right} out of ${total}` : `${plural(total, 'card')} done`}</h1>
      <p>{mode === 'test' ? 'The test didn’t change your review schedule.' : `${total - hard.length} of ${total} without a mistake.`}
        {mode === 'learn' && ' These cards come back tomorrow for a quick check.'}</p>
      {hard.length > 0 && (
        <>
          <h2>{mode === 'test' ? 'Go over these' : 'Look at these once more'}</h2>
          <ul className="cards">{hard.map(({ card, given }) => {
            const a = ask(card);
            return <li key={card.id}><Text>{a.prompt}</Text><div><Text>{a.answer}</Text>{given !== undefined && <Text className="note">You wrote: {given || 'nothing'}</Text>}{card.hook && <Text className="note">{card.hook}</Text>}</div></li>;
          })}</ul>
        </>
      )}
      <div className="row"><a className="button" href={`#${back}`}>Back to {deckId ? 'the deck' : 'my decks'}</a>
        {(mode !== 'review' && mode !== 'learn') && <button className="primary" onClick={again}>Go again</button>}
        {left > 0 && <button className="primary" onClick={again}>{mode === 'learn' ? 'Learn more new cards' : `Review ${left} more`}</button>}</div>
    </div>
  );
}

export function Match({ deckId }) {
  const [round, setRound] = useState(0);
  return <MatchRun key={round} deckId={deckId} again={() => setRound(round + 1)} />;
}

function MatchRun({ deckId, again }) {
  const [set] = useState(() => {
    const seen = new Set();
    const list = shuffle(view().cards(deckId)).map((c) => ({ id: c.id, ...ask(c) }))
      .sort((a, b) => (a.prompt.length + a.answer.length > 160) - (b.prompt.length + b.answer.length > 160))
      .filter((c) => { const k = [c.prompt, c.answer]; if (k.some((x) => seen.has(x))) return false; k.forEach((x) => seen.add(x)); return true; }).slice(0, 6);
    return { left: shuffle(list), right: shuffle(list) };
  });
  const [pick, setPick] = useState(null);
  const [gone, setGone] = useState([]);
  const [wrong, setWrong] = useState(null);
  const [misses, setMisses] = useState(0);
  const [began] = useState(() => performance.now());
  const [time, setTime] = useState(null);
  const tap = (side, id) => {
    if (!pick || pick.side === side) { setPick(pick?.id === id && pick.side === side ? null : { side, id }); return; }
    if (pick.id === id) {
      countAnswer(true);
      const g = [...gone, id];
      setGone(g);
      if (g.length === set.left.length) setTime((performance.now() - began) / 1000);
    } else {
      countAnswer(false);
      setMisses(misses + 1);
      setWrong([`${pick.side}${pick.id}`, `${side}${id}`]);
      setTimeout(() => setWrong(null), 500);
    }
    setPick(null);
  };
  const back = `/deck/${deckId}`;
  if (set.left.length < 2) return <Shell back={back}><div className="empty"><h1>Add at least two cards to match pairs</h1></div></Shell>;
  if (time !== null) {
    return <Shell back={back} progress={1}><div className="summary"><h1>{time.toFixed(1)} seconds</h1><p>{misses ? `With ${plural(misses, 'wrong pair')}.` : 'Without a single mistake.'}</p><div className="row"><a className="button" href={`#${back}`}>Back to the deck</a><button className="primary" onClick={again}>Play again</button></div></div></Shell>;
  }
  const column = (side, list, field) => (
    <div>{list.map((c) => (
      <button key={c.id} disabled={gone.includes(c.id)} aria-pressed={pick?.side === side && pick.id === c.id}
        className={wrong?.includes(side + c.id) ? 'bad' : ''} onClick={() => tap(side, c.id)}><Text as="span">{c[field]}</Text></button>
    ))}</div>
  );
  return (
    <Shell back={back} progress={gone.length / set.left.length}>
      <p className="task">Tap a question, then its answer.</p>
      <div className="match">{column('l', set.left, 'prompt')}{column('r', set.right, 'answer')}</div>
    </Shell>
  );
}
