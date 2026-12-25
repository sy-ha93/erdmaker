import { Panel } from '@xyflow/react';
import { useState } from 'react';
import { layoutDisplay } from '../../state/tabs';
import { canEdit } from '../right/editable';
import { useApp } from '../store-context';

/** What the lines and marks mean, in the canvas's lower left; it folds (FR-13 "범례"). */
export function Legend() {
  // Unfolded it covers much of a narrow window's canvas (U-26).
  const [open, setOpen] = useState(() => window.innerWidth >= 1200);
  const outside = useApp((state) => state.outside);
  const setOutside = useApp((state) => state.setOutside);
  return (
    <Panel position="bottom-left" className="legend" data-testid="legend">
      <button
        type="button"
        className="legend-toggle"
        data-testid="legend-toggle"
        aria-expanded={open}
        aria-controls="legend-items"
        onClick={() => setOpen(!open)}
      >
        범례
      </button>
      {open && (
        <ul className="legend-items" id="legend-items">
          <li>
            <svg className="legend-line" width="32" height="8" aria-hidden>
              <path d="M0 4L32 4" />
            </svg>
            식별 관계
          </li>
          <li>
            <svg className="legend-line" width="32" height="8" aria-hidden>
              <path d="M0 4L32 4" strokeDasharray="6 4" />
            </svg>
            비식별 관계
          </li>
          <li>
            <span className="legend-ghost" aria-hidden />
            다른 주제영역의 엔터티
            <button
              type="button"
              className="link-button"
              data-testid="toggle-outside"
              aria-label={`다른 주제영역의 엔터티 ${outside ? '숨기기' : '보이기'}`}
              onClick={() => setOutside(!outside)}
            >
              {outside ? '숨기기' : '보이기'}
            </button>
          </li>
          <li>
            <span className="legend-key pk">PK</span>
            기본 키<span className="legend-key">FK</span>
            외래 키<span className="legend-key pk">PF</span>둘 다
          </li>
          <SaveDisplay />
        </ul>
      )}
    </Panel>
  );
}

/** Offers to make the open tab's names and level the ones its file gives everyone. */
function SaveDisplay() {
  const shown = useApp((state) => {
    if (state.activeTab === null || !canEdit(state)) return false;
    const written = layoutDisplay(state.loaded?.model, state.activeTab);
    return state.names !== written.names || state.level !== written.level;
  });
  const save = useApp((state) => state.saveDisplay);
  if (!shown) return null;
  return (
    <li>
      이 보기는 이 브라우저에만 있습니다
      <button
        type="button"
        className="link-button"
        data-testid="save-display"
        title="모델 파일에 적어 모두가 이 보기로 시작합니다"
        onClick={() =>
          void save().then(() => {
            // This button goes with the difference: the focus stays near.
            if (document.activeElement === document.body)
              document
                .querySelector<HTMLElement>('[data-testid="legend-toggle"]')
                ?.focus();
          })
        }
      >
        기본으로 저장
      </button>
    </li>
  );
}
