// 글자 수 계산과 플랫폼 기준. 순수 함수만 둔다.
// 기준 수치는 공식 문서가 아니라 커뮤니티 정보라서 바뀔 수 있다.
export const PLATFORMS = [
  { id: 'munpia', label: '문피아 유료', min: 4000, basis: 'withSpaces', note: '비공식 커뮤니티 기준, 직접 확인 필요 (공백 포함)' },
  { id: 'novelpia', label: '노벨피아 PLUS', min: 3000, basis: 'withoutSpaces', note: '비공식 커뮤니티 기준, 직접 확인 필요 (공백 제외)' },
  { id: 'norm5000', label: '카카오·시리즈 관례', min: 5000, basis: 'withSpaces', note: '업계 관례 수치이며 공식 규정 아님, 직접 확인 필요 (공백 포함)' },
  { id: 'custom', label: '내 목표', min: 5000, basis: 'withSpaces', note: '직접 정한 목표 (공백 포함)' },
];

export function counts(text) {
  const s = String(text ?? '');
  return {
    withSpaces: [...s.replace(/[\r\n]/g, '')].length,
    withoutSpaces: [...s.replace(/\s/gu, '')].length,
  };
}

// platforms: PLATFORMS 항목 배열(호출 쪽에서 켜진 것만, custom의 min은 설정값으로 바꿔서 넘긴다)
export function progress(text, platforms) {
  const c = counts(text);
  return platforms.map(({ id, label, min, basis }) => {
    const value = c[basis];
    return { id, label, min, basis, value, met: value >= min };
  });
}
