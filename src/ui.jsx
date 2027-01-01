import { useEffect, useRef } from 'react';
import { BOXES, box } from './schedule.js';
import { clozeParts } from './text.js';

export const go = (path) => { location.hash = path; };
export const plural = (n, one, many = `${one}s`) => `${n.toLocaleString('en')} ${n === 1 ? one : many}`;
export const Text = ({ children, as: Tag = 'div', ...p }) => <Tag dir="auto" {...p} className={`text ${p.className || ''}`}>{children}</Tag>;

// Shows {{c1::word}} as a highlighted word.
export const CardFront = ({ card }) => <Text>{clozeParts(card.front).map((p, i) => (p.blank === undefined ? p.text : <mark key={i}>{p.blank}</mark>))}</Text>;

export function Strip({ cards, legend }) {
  const n = BOXES.map(() => 0);
  cards.forEach((c) => { n[box(c.prog)]++; });
  const label = BOXES.map((b, i) => `${b}: ${n[i]}`).join(', ');
  return (
    <div className="strip-wrap">
      <div className="strip" role="img" aria-label={label}>
        {n.map((v, i) => v > 0 && <span key={BOXES[i]} className={`b${i}`} style={{ flexGrow: v }} />)}
      </div>
      {legend && <ul className="legend">{BOXES.map((b, i) => <li key={b}><i className={`b${i}`} />{b} <b>{n[i]}</b></li>)}</ul>}
    </div>
  );
}

export function Dialog({ title, onClose, children }) {
  const ref = useRef();
  useEffect(() => { const d = ref.current; d.showModal(); return () => d.close(); }, []);
  return (
    <dialog ref={ref} aria-label={title} onCancel={(e) => { e.preventDefault(); onClose(); }}
      onMouseDown={(e) => { if (e.target === ref.current) onClose(); }}>
      <div className="dialog"><h2>{title}</h2>{children}</div>
    </dialog>
  );
}

export function Confirm({ title, text, action, onYes, onClose }) {
  return (
    <Dialog title={title} onClose={onClose}>
      <p>{text}</p>
      <div className="row end"><button onClick={onClose}>Cancel</button><button className="danger" onClick={onYes}>{action}</button></div>
    </Dialog>
  );
}
