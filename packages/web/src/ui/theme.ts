/**
 * The light theme's colors (CLAUDE.md "Design System"): each is the value
 * of the `styles.css` `:root` token of the same name in kebab case
 * (`mutedForeground` → `--muted-foreground`), and for an `oklch()` or
 * `color-mix()` token the Design System's ≈ hex. `contrast.test.ts` checks
 * both and every pair the screen puts text on.
 */
export const colors = {
  primary: '#1447e6',
  foreground: '#0c0a09',
  mutedForeground: '#79716b',
  /** The secondary text on `muted`, `panel`, `hover` and `selected` (#79716b is under 4.5:1 there). */
  secondaryOnMuted: '#57534e',
  muted: '#f3f4f8',
  panel: '#eef0f4',
  hover: '#eaedf2',
  border: '#e7e5e4',
  destructive: '#e7000b',
  warning: '#ea580c',
  success: '#00a63e',
  white: '#ffffff',
  /** `color-mix(in oklab, var(--primary) 8%, white)`. */
  selected: '#ebf2ff',
  dangerBack: '#fdf2f0',
  dangerText: '#c10007',
  warningBack: '#fff0e0',
  warningText: '#c2410c',
  successBack: '#dcfce7',
  successText: '#008236',
  /** The canvas and its dots. */
  canvasBack: '#fbfcfe',
  canvasDot: '#dde3ee',
  /** The canvas's boxes and lines. */
  erdText: '#1d2738',
  erdMuted: '#5d6b82',
  erdBorder: '#5a6a86',
  erdHead: '#e9effb',
  erdPk: '#b45309',
  erdFk: '#2f5bd3',
  erdLine: '#1f4fbf',
  erdGhostHead: '#e6e8ec',
  erdGhostLine: '#a8b0bd',
} as const;

export type ColorName = keyof typeof colors;

/**
 * The text-on-background pairs the screen uses: [text, background, where]
 * (단계 5 리뷰 1회차: each where as the stylesheet draws it now).
 */
export const textPairs: readonly [ColorName, ColorName, string][] = [
  ['foreground', 'white', '패널·카드·상자·대화상자의 본문, 보조 버튼의 글자'],
  [
    'mutedForeground',
    'white',
    '흰 바탕의 보조 글자(표 머리, 폼의 ID, 검증 목록의 자리), 입력란의 자리 글, React Flow 표시 링크',
  ],
  ['foreground', 'panel', '앱 바탕(`:root`)의 기본 글자'],
  [
    'secondaryOnMuted',
    'panel',
    '캔버스·앱 바탕 위의 보조 글자(상태 덮개, 선 수, 서브타입 글)',
  ],
  [
    'secondaryOnMuted',
    'muted',
    '세그먼트의 고르지 않은 칸, 태그(범위 표시), 속성 표의 키 표시 뱃지',
  ],
  ['foreground', 'hover', 'hover한 목록·트리 줄의 본문'],
  ['secondaryOnMuted', 'hover', 'hover한 트리 줄의 수, 목록 줄의 다른 이름'],
  ['foreground', 'selected', '고른 목록·트리 줄과 고른 속성 행의 본문'],
  [
    'secondaryOnMuted',
    'selected',
    '고른 줄·행의 보조 글자(트리 수, 다른 이름, 물리 타입)',
  ],
  [
    'secondaryOnMuted',
    'white',
    '목록 줄·속성 표의 보조 글자(hover·선택 바탕과 같은 색)',
  ],
  ['primary', 'white', '링크 버튼, 끌어놓기 덮개의 제목(흰 카드)'],
  ['white', 'primary', '주 버튼의 글자'],
  ['white', 'destructive', '위험 버튼의 글자'],
  ['white', 'foreground', '토스트의 글자'],
  ['dangerText', 'dangerBack', '위험 뱃지(문제 수의 오류)'],
  ['warningText', 'warningBack', '주의 뱃지, 알림 띠, 시작 화면의 문제'],
  ['white', 'dangerText', '캔버스의 오류 표시(!)'],
  ['white', 'warningText', '캔버스의 경고 표시(!)'],
  ['successText', 'successBack', '정상 뱃지'],
  [
    'dangerText',
    'white',
    '칸 아래의 입력 오류, 검증 목록의 "오류", 지우기 버튼의 글자',
  ],
  ['warningText', 'white', '검증 목록의 "경고"(검증 탭, 모델 오류 화면)'],
  ['erdText', 'white', '캔버스 상자의 속성 이름'],
  ['erdText', 'erdHead', '캔버스 상자의 머리'],
  ['erdMuted', 'white', '캔버스 상자의 타입'],
  ['erdMuted', 'erdHead', '캔버스 상자 머리의 스키마'],
  ['erdPk', 'white', '상자와 범례의 PK·PF 표시'],
  ['erdFk', 'white', '상자와 범례의 FK 표시'],
  ['secondaryOnMuted', 'erdGhostHead', '다른 주제영역의 상자'],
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
  for (const text of [colors.foreground, colors.white]) {
    if (contrast(text, background) >= 4.5) return text;
  }
  return '#000000';
}
