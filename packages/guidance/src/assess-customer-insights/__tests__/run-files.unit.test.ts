import { describe, expect, it } from 'vitest';

import { listPendingInputs } from '../run-files.ts';
import { InputsSchema } from '../schemas.ts';
import { buildInputsData, RELAY_SOURCE } from '../test-utils/run-fixture.ts';

describe(listPendingInputs, () => {
  it('lists nothing for inputs whose every item is settled and whose relay source states its limit', () => {
    expect(listPendingInputs(InputsSchema.parse(buildInputsData()))).toEqual({ items: [], messageLimits: [] });
  });

  it('lists each pending context item, in checklist order', () => {
    const data = buildInputsData();
    const inputs = InputsSchema.parse({
      ...data,
      context: {
        ...InputsSchema.parse(data).context,
        window: { value: null, source: 'pending' },
        'business-model': { value: null, source: 'pending' },
      },
    });

    expect(listPendingInputs(inputs).items).toEqual(['business-model', 'window']);
  });

  it('lists a relay source without a message limit, and not one whose limit is null', () => {
    const { messageLimit: _messageLimit, ...withoutLimit } = RELAY_SOURCE;
    const inputs = InputsSchema.parse(
      buildInputsData({
        sources: [
          withoutLimit,
          { ...withoutLimit, id: 'support-agent', domain: 'support', messageLimit: null },
          { id: 'app-dump', kind: 'file', domain: 'application', name: 'App dump', access: '~/app.pgsql' },
        ],
      }),
    );

    expect(listPendingInputs(inputs).messageLimits).toEqual(['billing']);
  });
});
