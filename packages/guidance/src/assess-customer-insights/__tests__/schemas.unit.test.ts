import { describe, expect, it } from 'vitest';

import { LensFindingsSchema } from '../schemas.ts';
import { buildFinding } from '../test-utils/run-fixture.ts';

describe('LensFindingsSchema', () => {
  it('accepts a finding whose ID has the finding format', () => {
    expect(LensFindingsSchema.safeParse({ lens: 'Retention and churn', findings: [buildFinding()] }).success).toBe(
      true,
    );
  });

  it('refuses a finding whose ID has the entry format, stating the finding format', () => {
    const result = LensFindingsSchema.safeParse({
      lens: 'Retention and churn',
      findings: [buildFinding({ id: 'RC03' })],
    });

    expect(result.error?.issues).toEqual([
      expect.objectContaining({ path: ['findings', 0, 'id'], message: 'expected a finding ID such as RC-F03' }),
    ]);
  });
});
