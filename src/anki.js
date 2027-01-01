// Reads an Anki .apkg file in the browser. Nothing is uploaded.
import { unzipSync } from 'fflate';
import { decompress } from 'fzstd';
import initSqlJs from 'sql.js/dist/sql-wasm-browser.js';
import wasmUrl from 'sql.js/dist/sql-wasm-browser.wasm?url';
import { plain } from './parse.js';

export async function readAnki(file) {
  const names = ['collection.anki21b', 'collection.anki21', 'collection.anki2'];
  const zip = unzipSync(new Uint8Array(await file.arrayBuffer()), {
    filter: (f) => names.includes(f.name) && f.originalSize < 300_000_000,
  });
  const name = names.find((n) => zip[n]);
  if (!name) throw new Error('This file has no Anki collection inside.');
  const bytes = name.endsWith('b') ? decompress(zip[name]) : zip[name];
  const SQL = await initSqlJs({ locateFile: () => wasmUrl });
  const db = new SQL.Database(bytes);
  let media = 0;
  const cards = [];
  try {
    for (const [fields] of db.exec('select flds from notes order by id')[0]?.values ?? []) {
      const parts = String(fields).split('\x1f');
      if (/<img/i.test(fields)) media++;
      const text = parts.map(plain);
      if (/\{\{c\d+::/.test(text[0])) cards.push({ front: text[0], back: text.slice(1).filter(Boolean).join('\n') });
      else {
        const used = text.filter(Boolean);
        cards.push({ front: used[0] || '', back: used[1] || '' });
      }
    }
  } finally { db.close(); }
  const good = cards.filter((c) => c.front && (c.back || /\{\{c\d+::/.test(c.front)) && c.front.length <= 4000 && c.back.length <= 4000);
  return { cards: good, skipped: cards.length - good.length, media, separator: 'anki' };
}
