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
