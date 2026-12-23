import {
  createMemoryFileSystem,
  serializeModel,
  type ReadonlyModel,
} from '@erdmaker/core';
import {
  createToolbox,
  type Proposal,
  type Toolbox,
  type ToolboxResult,
  type ToolboxTool,
} from '@erdmaker/mcp/toolbox';

/**
 * Where the chat's tools work: a copy in memory of the model on screen,
 * edits not yet written included. Nothing here reaches the folder; the
 * proposal's commands do, through the editor, when the person applies them.
 */
export interface Workspace {
  readonly tools: readonly ToolboxTool[];
  call(name: string, input: unknown): Promise<ToolboxResult>;
  proposal(): Promise<Proposal | null>;
  discard(): Promise<void>;
}

const randomHex6 = () =>
  [...crypto.getRandomValues(new Uint8Array(3))]
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('');

export function createWorkspace(
  current: () => ReadonlyModel | undefined,
): Workspace {
  const files = createMemoryFileSystem();
  let made: Toolbox | undefined;
  /** Made on first use: its schemas are not for those who never chat. */
  const toolbox = () =>
    (made ??= createToolbox({
      fs: files,
      now: () => new Date(),
      random: randomHex6,
    }));
  let copied: ReadonlyModel | undefined;
  let written = new Map<string, string>();
  let last: Promise<unknown> = Promise.resolve();

  /** Brings the copy up to the model on screen: only files that differ. */
  async function sync(): Promise<void> {
    const model = current();
    if (model === undefined || model === copied) return;
    const next = new Map(
      serializeModel(model).map(({ file, text }) => [file, text]),
    );
    for (const file of written.keys()) {
      if (!next.has(file)) await files.remove(file);
    }
    for (const [file, text] of next) {
      if (written.get(file) !== text) await files.writeText(file, text);
    }
    written = next;
    copied = model;
  }

  /** One at a time, each on the model as it is when its turn comes. */
  const inTurn = <T>(work: () => Promise<T>): Promise<T> => {
    const run = last.then(sync).then(work);
    last = run.catch(() => undefined);
    return run;
  };

  return {
    get tools() {
      return toolbox().tools;
    },
    call: (name, input) => inTurn(() => toolbox().call(name, input)),
    proposal: () => inTurn(() => toolbox().proposal()),
    discard: () => inTurn(() => toolbox().discard()),
  };
}
