// 윈도우식 커서 이동 계산. 순수 함수만 둔다.
const isWord = ch => /[\p{L}\p{N}_]/u.test(ch);

// Ctrl+→: 다음 단어 시작 (단어 끝 + 뒤따르는 공백까지 건너뜀)
export function wordRight(s, i) {
  if (i < s.length && s[i] === '\n') return i + 1;
  if (i < s.length && isWord(s[i])) while (i < s.length && isWord(s[i])) i++;
  else if (i < s.length && !/\s/.test(s[i])) i++;
  while (i < s.length && /[ \t　]/.test(s[i])) i++;
  return i;
}
// Ctrl+←: 이전 단어 시작
export function wordLeft(s, i) {
  if (i > 0 && s[i - 1] === '\n') return i - 1;
  while (i > 0 && /[ \t　]/.test(s[i - 1])) i--;
  if (i > 0 && isWord(s[i - 1])) while (i > 0 && isWord(s[i - 1])) i--;
  else if (i > 0 && s[i - 1] !== '\n') i--;
  return i;
}
export const lineStart = (s, i) => s.lastIndexOf('\n', i - 1) + 1;
export const lineEnd = (s, i) => { const j = s.indexOf('\n', i); return j < 0 ? s.length : j; };
// Ctrl+↑/↓: 문단(줄) 단위
export const paraUp = (s, i) => { const a = lineStart(s, i); return a < i ? a : lineStart(s, Math.max(0, a - 1)); };
export const paraDown = (s, i) => { const e = lineEnd(s, i); return e < s.length ? e + 1 : e; };
export const paraRange = (s, i) => [lineStart(s, i), lineEnd(s, i)];
// 문장: 줄 안에서 . ? ! … 。 뒤(닫는 따옴표 포함)로 끊는다
export function sentenceRange(s, i) {
  const [a, b] = paraRange(s, i);
  const line = s.slice(a, b), re = /[^.?!…。]*(?:[.?!…。]+["'”’」』)]*)?\s*/gu;
  let m;
  while ((m = re.exec(line)) && m[0]) {
    const st = a + m.index, en = st + m[0].length;
    if (i < en || en === b) return [st, a + m.index + m[0].trimEnd().length];
  }
  return [a, b];
}
