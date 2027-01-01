import { useEffect, useState } from 'react';
import { account, api, deleteCards, deleteDeck, addCards, editCard, openStore, renameDeck, status, sync, unsynced, useAccount, useStore, view, watchSync, wipe } from './store.js';
import { dateKey, isDue, isNew, streak } from './schedule.js';
import Session, { MODES, Match } from './Session.jsx';
import Import from './Import.jsx';
import { Blanks } from './exercises.jsx';
import { CardFront, Confirm, Dialog, Strip, Text, go, plural } from './ui.jsx';

const route = () => location.hash.slice(1) || '/';

export default function App() {
  useStore();
  const [path, setPath] = useState(route);
  const [ready, setReady] = useState(false);
  const [broken, setBroken] = useState(false);
  useEffect(() => {
    const on = () => { setPath(route()); window.scrollTo(0, 0); };
    window.addEventListener('hashchange', on);
    openStore().then((user) => { setReady(true); watchSync(); if (user) sync(); }, () => setBroken(true));
    return () => window.removeEventListener('hashchange', on);
  }, []);
  if (broken) return <main className="page"><h1>Recto can’t open its storage</h1><p>This browser blocks saved data. Leave private mode or allow site data, then reload.</p></main>;
  if (!ready) return null;
  if (!account()) return <Welcome />;

  const [, page, id, mode] = path.split('/');
  const size = Number(read('size')) || 10;
  if (page === 'review') return <Session mode="review" size={50} />;
  if (page === 'deck' && mode === 'match') return <Match deckId={id} />;
  if (page === 'deck' && MODES[mode]) return <Session key={path} mode={mode} deckId={id} size={size} />;
  return (
    <>
      <TopBar />
      {page === 'import' ? <Import deckId={id} /> : page === 'settings' ? <Settings /> : page === 'deck' ? <Deck key={id} id={id} /> : <Home />}
    </>
  );
}

const read = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
const write = (k, v) => { try { localStorage.setItem(k, v); } catch { /* only a convenience */ } };

function TopBar() {
  const label = { synced: 'Synced', syncing: 'Syncing…', offline: 'Offline, saved on this device', error: status.message, signedout: 'Signed out', idle: '' }[status.state];
  return (
    <header className="top">
      <a href="#/" className="brand"><img src="/icon.svg" alt="" width="28" height="28" />Recto</a>
      <span className={`sync ${status.state}`} role="status">{label}</span>
      <nav><a href="#/import">Import</a><a href="#/settings">Settings</a></nav>
      {status.state === 'signedout' && <SignInAgain />}
    </header>
  );
}

function SignInAgain() {
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  return (
    <form className="banner" onSubmit={async (e) => {
      e.preventDefault();
      try { await api('login', { username: account(), password }); sync(); } catch (err) { setError(err.message); }
    }}>
      <label>Your session ended. Sign in as <b>{account()}</b> to keep syncing.
        <input type="password" autoComplete="current-password" value={password} placeholder="Password" onChange={(e) => setPassword(e.target.value)} /></label>
      <button className="primary">Sign in</button>{error && <span className="error" role="alert">{error}</span>}
    </form>
  );
}

const DEMO = { id: 'demo', front: 'You remember a thing better when you {{c1::recall}} it than when you {{c2::reread}} it.', back: '' };

function Welcome() {
  const [mode, setMode] = useState('login');
  const [needsCode, setNeedsCode] = useState(false);
  const [f, setF] = useState({ username: '', password: '', code: '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [demo, setDemo] = useState(0);
  useEffect(() => {
    api('me').then((m) => { setNeedsCode(m.needsCode); if (m.username) useAccount(m.username); }, () => setError('The server can’t be reached. Check your connection.'));
  }, []);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const submit = async (e) => {
    e.preventDefault();
    setBusy(true); setError('');
    try { const m = await api(mode, f); await useAccount(m.username); } catch (err) { setError(err.status ? err.message : 'The server can’t be reached. Check your connection.'); } finally { setBusy(false); }
  };
  const signup = mode === 'signup';
  return (
    <main className="welcome">
      <div>
        <p className="brand"><img src="/icon.svg" alt="" width="32" height="32" />Recto</p>
        <h1>Flashcards that make you answer</h1>
        <p className="lead">Import your cards, then fill in the gaps, write answers from memory and get asked again right before you forget. Same progress on your phone and your computer.</p>
        <div className="demo">{demo < 2 ? <Blanks key={demo} autoFocus={demo > 0} card={DEMO} onDone={({ ok }) => setDemo(ok ? 2 : demo ? 0 : 1)} /> : <p>That’s the idea. Now do it with your own cards.</p>}</div>
      </div>
      <form className="sign" onSubmit={submit}>
        <h2>{signup ? 'Create your account' : 'Sign in'}</h2>
        <label className="field">Username<input required value={f.username} onChange={set('username')} autoComplete="username" autoCapitalize="off" spellCheck="false" maxLength={32} /></label>
        <label className="field">Password<input required type="password" value={f.password} onChange={set('password')} minLength={signup ? 10 : undefined} maxLength={200} autoComplete={signup ? 'new-password' : 'current-password'} />
          {signup && <small>At least 10 characters. There is no email reset, so keep it in your password manager.</small>}</label>
        {signup && needsCode && <label className="field">Sign-up code<input required value={f.code} onChange={set('code')} autoComplete="off" /><small>The SIGNUP_CODE set on the server.</small></label>}
        {error && <p className="error" role="alert">{error}</p>}
        <button className="primary big" disabled={busy}>{busy ? 'One moment…' : signup ? 'Create account' : 'Sign in'}</button>
        <button type="button" className="quiet" onClick={() => { setMode(signup ? 'login' : 'signup'); setError(''); }}>{signup ? 'I already have an account' : 'Create an account'}</button>
      </form>
    </main>
  );
}

function Home() {
  const v = view();
  const due = v.all.filter((c) => isDue(c.prog));
  const today = v.days.get(dateKey());
  const run = streak(v.days);
  const learned = v.all.some((c) => !isNew(c.prog));
  const next = v.decks.find((d) => v.cards(d.id).some((c) => isNew(c.prog)));
  if (!v.decks.length) {
    return (
      <main className="page"><div className="paper hero"><h1>Start with your first deck</h1>
        <p>Bring cards from Anki, Quizlet, a spreadsheet or plain text.</p>
        <a className="button primary" href="#/import">Import flashcards</a></div></main>
    );
  }
  return (
    <main className="page">
      <div className="paper hero">
        <h1>{due.length ? `${plural(due.length, 'card')} to review today` : learned || !next ? 'Nothing left to review today' : `${plural(v.all.length, 'new card')} to learn`}</h1>
        <p>{due.length ? 'You learned these before. Answer them now, before they fade.' : next ? (learned ? 'A good moment to learn something new.' : 'Ten minutes is enough for a first session.') : 'Every card is scheduled. Come back tomorrow.'}
          {today && ` You answered ${plural(today.n, 'question')} today.`}{run > 1 && ` ${run} days in a row.`}</p>
        {due.length > 0 ? <a className="button primary" href="#/review">Review now</a>
          : next && <a className="button primary" href={`#/deck/${next.id}/learn`}>Learn <span dir="auto">{next.name}</span></a>}
      </div>
      <div className="row between"><h2>Decks</h2><a className="button" href="#/import">Import flashcards</a></div>
      <ul className="decks">{v.decks.map((d) => {
        const cards = v.cards(d.id);
        const n = cards.filter((c) => isDue(c.prog)).length;
        return (
          <li key={d.id}><a href={`#/deck/${d.id}`}><strong dir="auto">{d.name}</strong>
            <span>{plural(cards.length, 'card')}{n > 0 && <b>{n} to review</b>}</span><Strip cards={cards} /></a></li>
        );
      })}</ul>
    </main>
  );
}

function Deck({ id }) {
  const v = view();
  const deck = v.decks.find((d) => d.id === id);
  const [query, setQuery] = useState('');
  const [shown, setShown] = useState(50);
  const [dialog, setDialog] = useState(null);
  if (!deck) return <main className="page"><h1>This deck doesn’t exist</h1><p>It may have been deleted on another device.</p><a className="button" href="#/">My decks</a></main>;
  const cards = v.cards(id);
  const due = cards.filter((c) => isDue(c.prog)).length;
  const fresh = cards.filter((c) => isNew(c.prog)).length;
  const q = query.trim().toLowerCase();
  const list = q ? cards.filter((c) => `${c.front}\n${c.back}`.toLowerCase().includes(q)) : cards;
  const close = () => setDialog(null);
  return (
    <main className="page">
      <div className="row between"><h1 dir="auto">{deck.name}</h1>
        <div className="row"><button className="quiet" onClick={() => setDialog({ type: 'rename' })}>Rename</button><button className="quiet" onClick={() => setDialog({ type: 'delete' })}>Delete</button></div></div>
      <Strip cards={cards} legend />
      {cards.length > 0 && (
        <div className="modes">
          <a href={`#/deck/${id}/learn`} className="main"><strong>{fresh ? 'Learn' : 'Practice'}</strong><span>{fresh ? MODES.learn.text : 'Every card has been learned. Strengthen the weakest ones.'}</span>
            <em>{fresh ? plural(fresh, 'new card') : ''}{fresh && due ? ', ' : ''}{due ? `${due} to review` : ''}</em></a>
          {Object.entries(MODES).filter(([k]) => k !== 'learn').map(([k, m]) => <a key={k} href={`#/deck/${id}/${k}`}><strong>{m.name}</strong><span>{m.text}</span></a>)}
        </div>
      )}
      <div className="row between"><h2>{plural(cards.length, 'card')}</h2>
        <div className="row"><button onClick={() => setDialog({ type: 'card' })}>Add a card</button><a className="button" href={`#/import/${id}`}>Import more</a></div></div>
      {cards.length > 8 && <input type="search" dir="auto" aria-label="Search cards" placeholder="Search cards" value={query} onChange={(e) => setQuery(e.target.value)} />}
      <ul className="cards">{list.slice(0, shown).map((c) => (
        <li key={c.id}><CardFront card={c} /><div><Text>{c.back}</Text>{c.hook && <Text className="note">{c.hook}</Text>}</div>
          <button className="quiet" aria-label={`Edit ${c.front.slice(0, 60)}`} onClick={() => setDialog({ type: 'card', card: c })}>Edit</button></li>
      ))}</ul>
      {q && !list.length && <p>No card contains “{query}”.</p>}
      {list.length > shown && <button onClick={() => setShown(shown + 200)}>Show more</button>}
      {dialog?.type === 'card' && <CardForm deck={id} card={dialog.card} onClose={close} />}
      {dialog?.type === 'rename' && <Rename deck={deck} onClose={close} />}
      {dialog?.type === 'delete' && <Confirm title="Delete this deck?" text={`${plural(cards.length, 'card')} and their progress will be deleted on all your devices. This can’t be undone.`} action="Delete deck" onClose={close} onYes={() => { deleteDeck(id); go('/'); }} />}
    </main>
  );
}

function Rename({ deck, onClose }) {
  const [name, setName] = useState(deck.name);
  return <Dialog title="Rename deck" onClose={onClose}><form onSubmit={(e) => { e.preventDefault(); renameDeck(deck.id, name); onClose(); }}>
    <label className="field">Name<input dir="auto" required maxLength={120} value={name} onChange={(e) => setName(e.target.value)} /></label>
    <div className="row end"><button type="button" onClick={onClose}>Cancel</button><button className="primary">Save</button></div></form></Dialog>;
}

function CardForm({ deck, card, onClose }) {
  const [f, setF] = useState({ front: card?.front || '', back: card?.back || '', hook: card?.hook || '' });
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const cloze = /\{\{c\d+::[\s\S]+?\}\}/.test(f.front);
  const save = (e) => {
    e.preventDefault();
    const d = { front: f.front.trim(), back: f.back.trim(), hook: f.hook.trim() };
    if (card) editCard(card.id, d); else addCards(deck, [d]);
    if (card) onClose(); else setF({ front: '', back: '', hook: '' });
  };
  return (
    <Dialog title={card ? 'Edit card' : 'Add a card'} onClose={onClose}><form onSubmit={save}>
      <label className="field">Question<textarea dir="auto" required rows={3} maxLength={4000} value={f.front} onChange={set('front')} /><small>To pick the blank yourself, write {'{{c1::word}}'} around it.</small></label>
      <label className="field">{cloze ? 'Extra note (optional)' : 'Answer'}<textarea dir="auto" required={!cloze} rows={3} maxLength={4000} value={f.back} onChange={set('back')} /></label>
      <label className="field">Memory hook (optional)<input dir="auto" maxLength={1000} value={f.hook} onChange={set('hook')} /></label>
      <div className="row end">{card && <button type="button" className="danger" onClick={() => { deleteCards([card.id]); onClose(); }}>Delete card</button>}
        <button type="button" onClick={onClose}>{card ? 'Cancel' : 'Close'}</button><button className="primary">{card ? 'Save' : 'Add card'}</button></div>
    </form></Dialog>
  );
}

function Settings() {
  const [size, setSize] = useState(read('size') || '10');
  const [p, setP] = useState({ current: '', next: '' });
  const [msg, setMsg] = useState(null);
  const [dialog, setDialog] = useState(null);
  const download = () => {
    const v = view();
    const data = { app: 'recto', decks: v.decks.map((d) => ({ name: d.name, cards: v.cards(d.id).map(({ front, back, hook }) => ({ front, back, hook })) })) };
    const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(new Blob([JSON.stringify(data, null, 1)], { type: 'application/json' })), download: `recto-cards-${dateKey()}.json` });
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
  const signOut = async () => { await api('logout', {}).catch(() => {}); await wipe(); go('/'); };
  const askSignOut = async () => { await sync(); if (unsynced()) setDialog('signout'); else signOut(); };
  return (
    <main className="page narrow">
      <h1>Settings</h1>
      <section><h2>Studying</h2>
        <label className="field">Cards per session<select value={size} onChange={(e) => { setSize(e.target.value); write('size', e.target.value); }}>{[5, 10, 15, 20, 30].map((n) => <option key={n}>{n}</option>)}</select></label></section>
      <section><h2>Your cards</h2><p>Download every deck as one file. Import it again on the Import page if you ever need it. It holds the cards, not your progress.</p><button onClick={download}>Download my cards</button></section>
      <section><h2>Account</h2><p>Signed in as <b>{account()}</b>.</p>
        <form onSubmit={async (e) => { e.preventDefault(); try { await api('password', p); setP({ current: '', next: '' }); setMsg({ ok: true, text: 'Password changed. Your other devices need to sign in again.' }); } catch (err) { setMsg({ text: err.message }); } }}>
          <label className="field">Current password<input type="password" required autoComplete="current-password" value={p.current} onChange={(e) => setP({ ...p, current: e.target.value })} /></label>
          <label className="field">New password<input type="password" required minLength={10} maxLength={200} autoComplete="new-password" value={p.next} onChange={(e) => setP({ ...p, next: e.target.value })} /></label>
          {msg && <p className={msg.ok ? 'ok' : 'error'} role="alert">{msg.text}</p>}
          <button>Change password</button></form>
        <div className="row"><button onClick={askSignOut}>Sign out</button><button className="danger" onClick={() => setDialog('delete')}>Delete account</button></div></section>
      {dialog === 'signout' && <Confirm title="Sign out without syncing?" text={`${plural(unsynced(), 'change')} on this device haven’t been synced and will be lost.`} action="Sign out" onClose={() => setDialog(null)} onYes={signOut} />}
      {dialog === 'delete' && <DeleteAccount onClose={() => setDialog(null)} />}
    </main>
  );
}

function DeleteAccount({ onClose }) {
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  return <Dialog title="Delete your account?" onClose={onClose}><form onSubmit={async (e) => { e.preventDefault(); try { await api('delete-account', { password }); await wipe(); go('/'); } catch (err) { setError(err.message); } }}>
    <p>All decks and progress are deleted for good. Download your cards first if you want to keep them.</p>
    <label className="field">Password<input type="password" required autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} /></label>
    {error && <p className="error" role="alert">{error}</p>}
    <div className="row end"><button type="button" onClick={onClose}>Cancel</button><button className="danger">Delete account</button></div></form></Dialog>;
}
