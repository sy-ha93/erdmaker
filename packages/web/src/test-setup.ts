import { cleanup } from '@testing-library/react';
import { afterEach } from 'vitest';

// Each component test renders into the same document: unmount after every test.
afterEach(() => {
  cleanup();
});
