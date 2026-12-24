import { Buffer } from 'buffer/';

// isomorphic-git takes Node's `Buffer` from the global object. Imported
// before it, so it is there when its modules run.
(globalThis as { Buffer?: unknown }).Buffer ??= Buffer;
