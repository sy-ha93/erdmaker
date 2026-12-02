/**
 * The light theme's colors (Design System). `styles.css` writes the same
 * values; `contrast.test.ts` checks every pair the screen puts text on.
 */
export const colors = {
  canvas: '#f6f8fb',
  panel: '#ffffff',
  border: '#dde3ec',
  control: '#c9d2df',
  text: '#1c2433',
  secondary: '#5a6577',
  accent: '#3868e9',
  accentText: '#2f5bd6',
  selected: '#e9effd',
  warningBack: '#fff6e0',
  warningBorder: '#e3c06a',
  warningText: '#6b4500',
} as const;

export type ColorName = keyof typeof colors;

/** The text-on-background pairs the screen uses: [text, background, where]. */
export const textPairs: readonly [ColorName, ColorName, string][] = [
  ['text', 'panel', '패널의 본문'],
  ['text', 'canvas', '캔버스 위의 글'],
  ['text', 'selected', '선택 바탕의 본문'],
  ['secondary', 'panel', '패널의 보조 글자'],
  ['secondary', 'canvas', '캔버스의 보조 글자(상태 화면, 선의 수)'],
  ['secondary', 'selected', '선택된 목록 줄의 보조 글자'],
  ['secondary', 'warningBack', '알림 띠 위의 보조 글자'],
  ['accentText', 'panel', '강조 글자'],
  ['accentText', 'selected', '고른 라디오의 글자'],
  ['panel', 'accentText', '채운 버튼의 글자'],
  ['warningText', 'warningBack', '알림 띠와 문제 줄'],
  ['warningText', 'panel', '검증 탭의 오류 표시'],
  ['secondary', 'panel', 'React Flow 표시 링크(불투명한 흰 바탕)'],
];
