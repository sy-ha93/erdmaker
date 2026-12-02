import type { Notice } from '../state/notices';
import { useApp } from './store-context';

// With their particles, as appendix B writes the bands.
const URL_TARGETS = { model: '모델을', area: '주제영역을', entity: '엔터티를' };

/**
 * The bands under the top bar (FR-10), each with its close button. The
 * status region is always there, empty without bands: a live region mounted
 * with its content is often not read out.
 */
export function Notices() {
  const notices = useApp((state) => state.notices);
  return (
    <div className="notices" role="status">
      {notices.map((notice) => (
        <NoticeBand key={notice.kind} notice={notice} />
      ))}
    </div>
  );
}

function NoticeBand({ notice }: { notice: Notice }) {
  const closeNotice = useApp((state) => state.closeNotice);
  const openFolder = useApp((state) => state.openFolder);
  const reopenLost = useApp((state) => state.reopenLost);
  const id = `notice-${notice.kind}`;
  let text: string;
  let actions = null;
  switch (notice.kind) {
    case 'dictionary':
      text = `이 모델은 폴더 밖의 사전(${notice.paths.join(', ')})을 씁니다. 사전까지 보려면 프로젝트 폴더를 여세요.`;
      actions = (
        <button
          type="button"
          className="button"
          data-testid={`${id}-action`}
          // No await before it: the folder picker needs this click's activation.
          onClick={() => void openFolder()}
        >
          폴더 열기
        </button>
      );
      break;
    case 'notation':
      text = 'IDEF1X 표기는 아직 지원하지 않아 IE로 보입니다';
      break;
    case 'reload-error':
      text = `폴더를 다시 읽지 못했다: ${notice.reason}`;
      break;
    case 'folder-lost':
      text = '폴더에 접근할 수 없다';
      actions = (
        <>
          <button
            type="button"
            className="button"
            data-testid={`${id}-action`}
            // No await before it: the permission request needs this click's activation.
            onClick={() => void reopenLost()}
          >
            다시 열기
          </button>
          <button
            type="button"
            className="button"
            onClick={() => void openFolder()}
          >
            폴더 열기
          </button>
        </>
      );
      break;
    case 'model-moved':
      text = `모델 폴더 ${notice.from === '' ? '.' : notice.from}을 찾지 못해 ${notice.to}를 엽니다`;
      break;
    case 'url':
      text = `주소가 가리키는 ${URL_TARGETS[notice.target]} 찾지 못했다`;
      break;
  }
  return (
    <div className="notice" data-testid={id}>
      <span className="notice-text">{text}</span>
      {actions}
      <button
        type="button"
        className="button notice-close"
        data-testid={`${id}-close`}
        aria-label="닫기"
        onClick={() => closeNotice(notice.kind)}
      >
        ×
      </button>
    </div>
  );
}
