import type { Page } from '@playwright/test';
import { exampleText, openOpfsText } from './example';

/** The logical-only entity the copy adds to the `catalog` area. */
export const LOGICAL_ONLY = 'wish';

/** The OPFS folder the copy is written to. */
export const LOGICAL_COPY = 'logical-copy';

/**
 * The example's files with one `scope: logical` entity (`wish`) more, listed
 * in the `catalog` area (plan 8.5). The repository's example is not touched.
 */
export function logicalCopyFiles(): Record<string, string> {
  const files = exampleText();
  const area = files['subject-areas/catalog.yaml'];
  if (!area.endsWith('  - tag\n')) {
    throw new Error('The catalog area does not end with tag');
  }
  return {
    ...files,
    'subject-areas/catalog.yaml': `${area}  - ${LOGICAL_ONLY}\n`,
    [`entities/${LOGICAL_ONLY}.yaml`]: [
      `id: ${LOGICAL_ONLY}`,
      'name: 관심상품',
      'scope: logical',
      'attributes:',
      '  - id: wish_no',
      '    name: 관심상품번호',
      '    domain: number',
      '    nullable: false',
      'keys:',
      '  - id: pk',
      '    kind: primary',
      '    attributes:',
      '      - wish_no',
      '',
    ].join('\n'),
  };
}

/** Writes the copy into OPFS and opens it (`__erd.openOpfsFolder`). */
export async function openLogicalCopy(page: Page): Promise<void> {
  await openOpfsText(page, LOGICAL_COPY, logicalCopyFiles());
}
