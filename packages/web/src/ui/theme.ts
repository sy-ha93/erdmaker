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

/** WCAG 2's relative luminance of `#rrggbb`. */
function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((at) => {
    const channel = parseInt(hex.slice(at, at + 2), 16) / 255;
    return channel <= 0.03928
      ? channel / 12.92
      : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

const contrast = (a: string, b: string): number => {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (light + 0.05) / (dark + 0.05);
};

/**
 * The text color of an entity head drawn in a layout's `color` (FR-16,
 * AC-25): the theme's text when it reaches 4.5:1, else white. Black is the
 * last choice for the mid tones where neither does; one of white and black
 * always reaches 4.5:1.
 */
export function headTextColor(background: string): string {
  for (const text of [colors.text, '#ffffff']) {
    if (contrast(text, background) >= 4.5) return text;
  }
  return '#000000';
}
