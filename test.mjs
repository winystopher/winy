import assert from 'node:assert/strict';
import { counts, progress, PLATFORMS } from './count.js';
import { diffLines } from './diff.js';

assert.deepEqual(counts(''), { withSpaces: 0, withoutSpaces: 0 });
assert.deepEqual(counts('가 나\n다\r\n라'), { withSpaces: 5, withoutSpaces: 4 });
assert.equal(counts('😀😀').withSpaces, 2); // 코드포인트 단위
assert.equal(counts('a　b\tc').withoutSpaces, 3); // 전각 공백, 탭
assert.equal(counts('a　b\tc').withSpaces, 5);

const text = '가 '.repeat(2000); // 공백 포함 4000, 제외 2000
const p = progress(text, PLATFORMS);
const by = Object.fromEntries(p.map(r => [r.id, r]));
assert.equal(by.munpia.value, 4000); assert.equal(by.munpia.met, true);
assert.equal(by.novelpia.value, 2000); assert.equal(by.novelpia.met, false);
assert.equal(by.norm5000.met, false);
assert.equal(progress('가'.repeat(3999), [PLATFORMS[0]])[0].met, false);
assert.deepEqual(progress('', []), []);

assert.deepEqual(diffLines('a\nb', 'a\nb'), [{ type: 'same', text: 'a' }, { type: 'same', text: 'b' }]);
assert.deepEqual(diffLines('a\nb\nc', 'a\nx\nc'), [
  { type: 'same', text: 'a' }, { type: 'del', text: 'b' }, { type: 'add', text: 'x' }, { type: 'same', text: 'c' }]);
assert.deepEqual(diffLines('', 'a'), [{ type: 'add', text: 'a' }]);
assert.deepEqual(diffLines('a', ''), [{ type: 'del', text: 'a' }]);
assert.deepEqual(diffLines('', ''), []);
const r = diffLines('1\n2\n3', '1\n3\n4');
assert.deepEqual(r.map(d => d.type[0] + d.text), ['s1', 'd2', 's3', 'a4']);
console.log('ok');

import { wordRight, wordLeft, paraUp, paraDown, sentenceRange, paraRange, lineStart, lineEnd } from './textnav.js';
{
  const s = '하준은 문을 밀었다. "누구요?"\n둘째 줄';
  const eq = (a, b, m) => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${m}: ${JSON.stringify(a)} != ${JSON.stringify(b)}`); };
  eq(wordRight(s, 0), 4, 'wordRight word+space');
  eq(wordRight(s, 4), 7, 'wordRight 2');
  eq(wordLeft(s, 7), 4, 'wordLeft');
  eq(wordLeft(s, 4), 0, 'wordLeft to start');
  const nl = s.indexOf('\n');
  eq(wordRight(s, nl), nl + 1, 'wordRight over newline');
  eq(paraDown(s, 3), nl + 1, 'paraDown');
  eq(paraUp(s, nl + 3), nl + 1, 'paraUp to line start');
  eq(paraUp(s, nl + 1), 0, 'paraUp prev para');
  eq(lineStart(s, nl + 2), nl + 1, 'lineStart'); eq(lineEnd(s, 2), nl, 'lineEnd');
  eq(sentenceRange(s, 2), [0, 11], 'sentence 1');
  eq(s.slice(...sentenceRange(s, 14)), '"누구요?"', 'sentence 2 with quote');
  eq(s.slice(...paraRange(s, nl + 2)), '둘째 줄', 'para');
  console.log('textnav ok');
}

import { buildRequest, MODES } from './prompts.js';
{
  const ch = [{ title: '시작', body: '가나다' }, { title: '둘째', body: '라마바\n사' }];
  for (const m of MODES) {
    const r = buildRequest(m.id, '비 오는 찻집', ch);
    if (!r.fileText.includes('=== 2화: 둘째 ===') || !r.fileText.includes('라마바\n사')) throw new Error('manuscript ' + m.id);
    if (!r.fileText.startsWith(`[요청: ${m.label}]`)) throw new Error('header ' + m.id);
    if (/[\/:*?"<>|]/.test(r.fileName)) throw new Error('filename');
  }
  if (!buildRequest('chapter', 'x', ch).fileText.includes('평가 대상은 마지막 2화')) throw new Error('chapter target');
  if (!buildRequest('write', 'x', ch).fileText.includes('3화 초안')) throw new Error('write next');
  console.log('prompts ok');
}
