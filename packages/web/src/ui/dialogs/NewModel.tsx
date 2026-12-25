import { useRef, useState } from 'react';
import { newModel } from '../../view/new-model';
import { Segment } from '../Segment';
import { useApp } from '../store-context';
import { Modal } from './Modal';

const DBMS = [
  { value: 'postgresql', label: 'PostgreSQL' },
  { value: 'mysql', label: 'MySQL' },
  { value: '', label: '정하지 않음' },
] as const;

/** A new, empty model in an empty folder the user picks. */
export function NewModelDialog() {
  const setDdl = useApp((state) => state.setDdl);
  const createModel = useApp((state) => state.createModel);
  const [name, setName] = useState('');
  const [dbms, setDbms] =
    useState<(typeof DBMS)[number]['value']>('postgresql');
  const [problem, setProblem] = useState<string | null>(null);
  const [writing, setWriting] = useState(false);
  const field = useRef<HTMLInputElement>(null);

  const create = async () => {
    if (writing) return;
    if (name.trim() === '') {
      setProblem('모델 이름을 적어 주세요');
      field.current?.focus();
      return;
    }
    setProblem(null);
    setWriting(true);
    // No await before it: the folder picker needs this click's activation.
    const result = await createModel(newModel(name, dbms));
    setWriting(false);
    if (!result.ok && result.reason !== 'cancelled') setProblem(result.message);
  };
  const close = () => {
    if (!writing) setDdl(null);
  };

  return (
    <Modal
      testId="dialog-new-model"
      title="새 모델 만들기"
      initial={field}
      onEscape={close}
    >
      <p className="dialog-text">
        빈 폴더를 고르면 그 안에 모델 파일을 만들고 엽니다. 폴더 고르는 창에서
        새 폴더를 만들 수 있습니다.
      </p>
      <label className="form-field">
        <span className="field-label">모델 이름</span>
        <input
          ref={field}
          className="input"
          data-testid="new-model-name"
          value={name}
          placeholder="예: 학사 관리"
          onChange={(event) => {
            setName(event.target.value);
            setProblem(null);
          }}
        />
      </label>
      <Segment
        label="DBMS"
        prefix="new-model-dbms"
        choices={DBMS.map(({ value, label }) => ({
          value: value || 'none',
          label,
        }))}
        value={dbms || 'none'}
        onChoose={(value) =>
          setDbms(value === 'none' ? '' : (value as 'postgresql' | 'mysql'))
        }
      />
      {problem !== null && (
        <p className="field-error" role="alert" data-testid="new-model-problem">
          {problem}
        </p>
      )}
      <div className="dialog-actions">
        <button
          type="button"
          className="button primary"
          data-testid="new-model-create"
          aria-disabled={writing ? true : undefined}
          onClick={() => void create()}
        >
          {writing ? '만드는 중' : '빈 폴더를 골라 만들기'}
        </button>
        <button
          type="button"
          className="button"
          data-testid="new-model-close"
          aria-disabled={writing ? true : undefined}
          onClick={close}
        >
          닫기
        </button>
      </div>
    </Modal>
  );
}
