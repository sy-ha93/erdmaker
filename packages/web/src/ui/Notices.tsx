import type { Notice } from '../state/notices';
import { CompareBand } from './changes/CompareBand';
import { CloseIcon } from './icons';
import { focusNext } from './right/focus-next';
import { useApp } from './store-context';
import { STOPPED_LABEL } from '../view/stopped-merge';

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
      <CompareBand />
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
  const retrySave = useApp((state) => state.retrySave);
  const setMerging = useApp((state) => state.setMerging);
  const id = `notice-${notice.kind}`;
  let text: string;
  let actions = null;
  switch (notice.kind) {
    case 'dictionary':
      text = `이 모델은 폴더 밖의 사전(${notice.paths.join(', ')})을 씁니다. 사전까지 보려면 프로젝트 폴더를 여세요.`;
      actions = (
        <button
          type="button"
          className="button small"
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
      text = `폴더를 다시 읽지 못했습니다: ${notice.reason}`;
      break;
    case 'folder-lost':
      text = '폴더에 접근할 수 없습니다';
      actions = (
        <>
          <button
            type="button"
            className="button small"
            data-testid={`${id}-action`}
            // No await before it: the permission request needs this click's activation.
            onClick={() => void reopenLost()}
          >
            다시 열기
          </button>
          <button
            type="button"
            className="button small"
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
      text = `주소가 가리키는 ${URL_TARGETS[notice.target]} 찾지 못했습니다`;
      break;
    // F10 appendix E.2; their look is phase 4's.
    case 'permission':
    case 'drop-readonly':
      text =
        notice.kind === 'permission'
          ? '이 폴더에 쓸 권한이 없어 편집하지 못했습니다.'
          : "끌어놓은 폴더는 편집할 수 없습니다. '폴더 열기'로 다시 여세요.";
      actions = (
        <button
          type="button"
          className="button small"
          data-testid={`${id}-action`}
          onClick={() => void openFolder()}
        >
          폴더 열기
        </button>
      );
      break;
    case 'save-failed':
      text = `파일에 쓰지 못했습니다: ${notice.reason}`;
      actions = (
        <button
          type="button"
          className="button small"
          data-testid={`${id}-action`}
          // No await before it: a lost write permission is asked within this click.
          onClick={() => void retrySave()}
        >
          다시 시도
        </button>
      );
      break;
    case 'save-partial':
      text = `파일을 쓰다 멈춰 폴더를 다시 읽었습니다. 저장되지 않은 편집이 있을 수 있습니다: ${notice.reason}`;
      break;
    case 'external-change':
      text =
        '폴더의 파일이 밖에서 바뀌어 다시 읽었습니다. 실행 취소 기록을 비웠습니다.';
      break;
    case 'merge-stopped':
      text = `Git이 ${STOPPED_LABEL[notice.what]} 도중에 멈춰 있습니다. 모델을 여기서 합칠 수 있습니다.`;
      actions = (
        <button
          type="button"
          className="button small"
          data-testid={`${id}-action`}
          onClick={() => setMerging(true)}
        >
          모델 합치기
        </button>
      );
      break;
  }
  return (
    <div className="notice" data-testid={id}>
      <span className="notice-text">{text}</span>
      {actions}
      <button
        type="button"
        className="icon-button notice-close"
        data-testid={`${id}-close`}
        aria-label="닫기"
        title="닫기"
        onClick={() => {
          closeNotice(notice.kind);
          focusNext('canvas');
        }}
      >
        <CloseIcon />
      </button>
    </div>
  );
}
