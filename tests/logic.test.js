import test from 'node:test';
import assert from 'node:assert/strict';
import { ask, choices, compare, makeBlanks, normalize, recall } from '../src/text.js';
import { parseText } from '../src/parse.js';
import { isDue, schedule, streak } from '../src/schedule.js';

test('answers: accents, articles, typos', () => {
  for (const [g, a, want] of [
    ['ecole', 'École', 'exact'], ['the mitochondria', 'Mitochondria', 'exact'], ['mitochondira', 'mitochondria', 'typo'],
    ['مدرسه', 'مَدْرَسَة', 'exact'], ['O(n)', 'O(n log n)', 'wrong'], ['o(n log n)', 'O(n log n)', 'exact'],
    ['C', 'C++', 'wrong'], ['1963', '1962', 'wrong'], ['-5', '5', 'wrong'], ['3,14', '3.14', 'exact'],
    ['hypotension', 'hypertension', 'wrong'], ['car', 'automobile / car', 'exact'], ['', 'x', 'wrong'],
    ['hopital', "l'hôpital", 'exact'], ['O(n2)', 'O(n²)', 'exact'], ['→', '→', 'exact'], ['←', '→', 'wrong'],
    ['deadlock', 'deadlock (interblocage)', 'exact'],
  ]) assert.equal(compare(g, a), want, `${g} vs ${a}`);
  assert.equal(compare('Million', 'Billion', ['Million']), 'wrong');
});

test('blanks rebuild the original answer and hide key words', () => {
  const back = 'A process waits forever for a resource held by another waiting process.';
  for (const level of [0, 1, 2]) {
    const { parts } = makeBlanks({ front: 'Deadlock?', back }, level);
    assert.equal(parts.map((p) => p.blank ?? p.text).join(''), back);
    assert.ok(parts.some((p) => p.blank));
  }
  const n = (l) => makeBlanks({ front: 'x', back }, l).parts.filter((p) => p.blank).length;
  assert.ok(n(0) < n(1) && n(1) < n(2));
  const ar = 'العملية تنتظر موردا تحتجزه عملية أخرى';
  assert.equal(makeBlanks({ front: 'x', back: ar }, 1).parts.map((p) => p.blank ?? p.text).join(''), ar);
});

test('cloze cards', () => {
  const card = { front: 'The {{c1::heap}} stores {{c2::objects::what?}}.', back: 'JVM' };
  assert.deepEqual(ask(card), { prompt: 'The […] stores [what?].', answer: 'heap, objects', full: 'The heap stores objects.', note: 'JVM' });
  assert.equal(makeBlanks(card).parts.filter((p) => p.blank).length, 2);
});

test('recall scores key words', () => {
  const a = 'Mutual exclusion, hold and wait, no preemption, circular wait';
  assert.ok(recall('mutual exclusion hold wait preemption circular', a).score > 0.95);
  assert.ok(recall('mutual exclusion', a).score < 0.5);
  assert.equal(recall('', a).score, 0);
});

test('choices: 4 different options including the right one', () => {
  const deck = ['a1', 'b2', 'c3', 'd4', 'B2'].map((back, i) => ({ front: `q${i}`, back }));
  const o = choices(deck[0], deck);
  assert.equal(o.length, 4);
  assert.ok(o.includes('a1'));
  assert.equal(new Set(o.map(normalize)).size, 4);
});

test('import formats', () => {
  const two = [{ front: 'dog', back: 'chien' }, { front: 'cat', back: 'chat' }];
  for (const t of ['dog\tchien\ncat\tchat', 'dog,chien\ncat,chat', 'Front,Back\r\ndog,chien\r\ncat,chat', 'dog;chien\ncat;chat',
    'dog - chien\ncat - chat', 'dog :: chien\ncat :: chat', 'Q: dog\nA: chien\n\nQ: cat\nA: chat', 'dog: chien\ncat: chat',
    '| Front | Back |\n|---|---|\n| dog | chien |\n| cat | chat |', JSON.stringify(two), '{"cards":[{"question":"dog","answer":"chien"},{"term":"cat","definition":"chat"}]}',
    '#separator:tab\n#html:false\ndog\tchien\ncat\tchat', 'dog,chien\ndog,chien\ncat,chat', 'س: dog\nج: chien\nس: cat\nج: chat']) {
    assert.deepEqual(parseText(t).cards, two, t);
  }
  assert.deepEqual(parseText('"a, b","line 1\nline ""2"""\nc,d').cards[0], { front: 'a, b', back: 'line 1\nline "2"' });
  const long = parseText('What is a stack?\tLIFO, last in, first out\nWhat is a queue?\tFIFO, first in, first out');
  assert.equal(long.separator, '\t');
  assert.equal(long.cards[0].back, 'LIFO, last in, first out');
  assert.equal(parseText('nothing here').cards.length, 0);
});

test('scheduling', () => {
  const day = 86_400_000;
  let now = new Date(2027, 0, 1, 15).getTime();
  const mid = () => 0.5;
  let p = schedule(undefined, 'good', now, mid);
  assert.equal(p.ivl, 1);
  assert.equal(schedule(p, 'good', now + 1000, mid), null); // extra practice
  const seen = [];
  for (let i = 0; i < 4; i++) { now = p.due + 9 * 3600e3; assert.ok(isDue(p, now)); p = schedule(p, 'good', now, mid); seen.push(p.ivl); }
  assert.deepEqual(seen, [3, 8, 20, 50]);
  const m = schedule(p, 'miss', now + day, mid);
  assert.equal(m.ivl, 1);
  assert.equal(m.lapses, 1);
  assert.equal(streak(new Map([['2026-12-31', 1], ['2026-12-30', 1]]), new Date(2027, 0, 1, 9)), 2);
});
