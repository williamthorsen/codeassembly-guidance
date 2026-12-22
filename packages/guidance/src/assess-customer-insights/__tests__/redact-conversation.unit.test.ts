import { describe, expect, it, vi } from 'vitest';

import * as personalData from '../../assess-security/personal-data.ts';
import type { AdaptedConversation, Person } from '../intercom-conversations.ts';
import { MAX_CONVERSATION_CHARS, redactConversation } from '../redact-conversation.ts';

const CUSTOMER: Person = { role: 'customer', name: 'Søren Quenby-Marlow', email: 'soren.q@mail.example.org' };
const STAFF: Person = { role: 'staff', name: 'Will Pemberly', email: 'will@example.org' };

describe(redactConversation, () => {
  it.each([
    ['email', 'write to x.y@example.org please', 'write to «email» please'],
    ['phone', 'call +1 (604) 555-0147 today', 'call «phone» today'],
    ['payment-card', 'card 4111-1111-1111-1111 ok', 'card «payment-card» ok'],
    ['ip-address', 'from 81.2.69.160 then', 'from «ip-address» then'],
  ] as const)('replaces a match of %s with its placeholder', (dataClass, text, expected) => {
    const result = redactConversation(buildConversation([text]));

    expect(result.messages[0]?.text).toBe(expected);
    expect(result.counts[dataClass]).toBe(1);
  });

  it('replaces a full name, a first name alone, and a name in another case, and leaves a longer word intact', () => {
    const result = redactConversation(
      buildConversation(['Hi Søren Quenby-Marlow, SØREN here.', 'Will says willow and Willis will help.']),
    );

    expect(result.messages.map((message) => message.text)).toEqual([
      'Hi «name», «name» here.',
      '«name» says willow and Willis «name» help.',
    ]);
    expect(result.counts.name).toEqual({ customer: 2, staff: 2 });
  });

  it('leaves a name that is not a person author intact', () => {
    const result = redactConversation(buildConversation(['Helpbot and the Support Team reply.']));

    expect(result.messages[0]?.text).toBe('Helpbot and the Support Team reply.');
  });

  it('replaces an author email that the class pattern does not match, whole and before a name inside it', () => {
    const odd: Person = { role: 'customer', name: 'Quill', email: 'quill@localhost' };
    const result = redactConversation({ ...buildConversation(['reach quill@localhost or Quill']), people: [odd] });

    expect(result.messages[0]?.text).toBe('reach «email» or «name»');
    expect(result.counts).toMatchObject({ email: 1, name: { customer: 1, staff: 0 } });
  });

  it('ignores a blank email, which would otherwise match between every two non-letters', () => {
    const blank: Person = { role: 'customer', name: null, email: ' ' };
    const result = redactConversation({ ...buildConversation(['Hi there! How are you?']), people: [blank] });

    expect(result.messages[0]?.text).toBe('Hi there! How are you?');
    expect(result.counts.email).toBe(0);
  });

  it('does not replace a name inside a placeholder', () => {
    const named: Person = { role: 'staff', name: 'Email Phone', email: null };
    const result = redactConversation({ ...buildConversation(['a@example.org, Email']), people: [named] });

    expect(result.messages[0]?.text).toBe('«email», «name»');
  });

  it('counts a span that matches two classes once, under the class that starts first', () => {
    const result = redactConversation(buildConversation(['ref 4111 1111 1111 1111']));

    expect(result.messages[0]?.text).toBe('ref «payment-card»');
    expect(result.counts).toMatchObject({ 'payment-card': 1, phone: 0 });
  });

  it('replaces a phone that an address before it joined into one digit run', () => {
    const result = redactConversation(buildConversation(['my ip is 81.2.69.160 604 555 0147 thanks']));

    expect(result.messages[0]?.text).toBe('my ip is «ip-address» «phone» thanks');
    expect(result.counts).toMatchObject({ 'ip-address': 1, phone: 1 });
  });

  it('redacts the subject', () => {
    const result = redactConversation({ ...buildConversation(['hello']), subject: 'For Søren' });

    expect(result.subject).toBe('For «name»');
  });

  it('cuts the conversation at the limit, drops later messages, and marks it truncated', () => {
    const long = 'a'.repeat(MAX_CONVERSATION_CHARS - 10);

    const result = redactConversation(buildConversation([long, `${'b'.repeat(5)} «x» ${'c'.repeat(20)}`, 'later']));

    expect(result.truncated).toBe(true);
    expect(result.messages.map((message) => message.text.length)).toEqual([MAX_CONVERSATION_CHARS - 10, 9]);
    expect(redactConversation(buildConversation(['short'])).truncated).toBe(false);
  });

  it('refuses when a class still matches after redaction, without naming the text', () => {
    const findMatches = vi.spyOn(personalData, 'findMatches').mockReturnValue([]);
    try {
      expect(() => redactConversation(buildConversation(['mail x.y@example.org']))).toThrow(
        expect.objectContaining({ code: 'redaction-incomplete', message: expect.not.stringContaining('x.y') }),
      );
    } finally {
      findMatches.mockRestore();
    }
  });
});

// region | Helpers

/** Returns a conversation with one customer message per text, written by the customer and the staff member above. */
function buildConversation(texts: readonly string[]): AdaptedConversation {
  return {
    exportId: '1',
    createdAt: 0,
    updatedAt: 0,
    subject: null,
    messages: texts.map((text, index) => ({ role: 'customer', at: index, text })),
    people: [CUSTOMER, STAFF],
    partCount: texts.length,
    partCounts: { kept: {}, leftOut: {}, unrecognisedAuthor: 0 },
  };
}

// endregion | Helpers
