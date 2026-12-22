import { describe, expect, it } from 'vitest';

import { adaptIntercomConversation } from '../intercom-conversations.ts';
import { BOT, buildConversation, buildPart, CUSTOMER, STAFF, toEpoch } from '../test-utils/intercom-fixture.ts';

describe(adaptIntercomConversation, () => {
  it('returns undefined for an object that is not a conversation', () => {
    expect(adaptIntercomConversation({ type: 'test', id: 'x' })).toBeUndefined();
    expect(adaptIntercomConversation({ type: 'conversation', id: 7, created_at: 1, source: {} })).toBeUndefined();
  });

  it('keeps the source message, a customer reply that reopens, a staff reply that assigns, and a comment', () => {
    const conversation = adaptIntercomConversation(
      buildConversation({
        parts: [
          buildPart('assignment', STAFF, '<p>Looking into it.</p>', '2026-03-10T09:05:00Z'),
          buildPart('open', CUSTOMER, 'Any news?', '2026-03-11T09:00:00Z'),
          buildPart('comment', BOT, 'Rate this conversation', '2026-03-11T09:01:00Z'),
        ],
      }),
    );

    expect(conversation?.messages).toEqual([
      { role: 'customer', at: toEpoch('2026-03-10T09:00:00Z'), text: 'My invoice is wrong.' },
      { role: 'staff', at: toEpoch('2026-03-10T09:05:00Z'), text: 'Looking into it.' },
      { role: 'customer', at: toEpoch('2026-03-11T09:00:00Z'), text: 'Any news?' },
      { role: 'automated', at: toEpoch('2026-03-11T09:01:00Z'), text: 'Rate this conversation' },
    ]);
    expect(conversation?.partCounts).toEqual({
      kept: { source: 1, assignment: 1, open: 1, comment: 1 },
      leftOut: {},
      unrecognisedAuthor: 0,
    });
  });

  it.each(['note', 'note_and_reopen', 'unknown_participant_for_email_conversation_note'])(
    'leaves out a %s part',
    (partType) => {
      const conversation = adaptIntercomConversation(
        buildConversation({ parts: [buildPart(partType, STAFF, 'Internal remark', '2026-03-10T10:00:00Z')] }),
      );

      expect(conversation?.messages.map((message) => message.text)).toEqual(['My invoice is wrong.']);
      expect(conversation?.partCounts.leftOut).toEqual({ [partType]: 1 });
    },
  );

  it('keeps a part type that contains note only inside a word', () => {
    const conversation = adaptIntercomConversation(
      buildConversation({ parts: [buildPart('notes_sent', STAFF, 'Sent', '2026-03-10T10:00:00Z')] }),
    );

    expect(conversation?.partCounts.kept).toMatchObject({ notes_sent: 1 });
  });

  it('leaves out an event without a body and a message of an unrecognised author type, and counts both', () => {
    const conversation = adaptIntercomConversation(
      buildConversation({
        parts: [
          buildPart('close', STAFF, null, '2026-03-10T10:00:00Z'),
          buildPart('comment', { type: 'visitor', name: 'Ghost' }, 'Hello?', '2026-03-10T10:01:00Z'),
          buildPart('Weird Type!', STAFF, '', '2026-03-10T10:02:00Z'),
        ],
      }),
    );

    expect(conversation?.messages).toHaveLength(1);
    expect(conversation?.partCounts).toEqual({
      kept: { source: 1 },
      leftOut: { close: 1, comment: 1, other: 1 },
      unrecognisedAuthor: 1,
    });
  });

  it('treats an author type and a part type that name an inherited property as any other unknown value', () => {
    const conversation = adaptIntercomConversation(
      buildConversation({
        parts: [
          buildPart('comment', { type: 'constructor', name: 'Ghost' }, 'Hello?', '2026-03-10T10:00:00Z'),
          buildPart('constructor', STAFF, 'Hi there', '2026-03-10T10:01:00Z'),
        ],
      }),
    );

    expect(conversation?.messages.map((message) => message.role)).toEqual(['customer', 'staff']);
    expect(conversation?.partCounts).toEqual({
      kept: { source: 1, constructor: 1 },
      leftOut: { comment: 1 },
      unrecognisedAuthor: 1,
    });
  });

  it('records the subject as plain text, the dates, the part count, and the people who are not bots or teams', () => {
    const conversation = adaptIntercomConversation(
      buildConversation({
        subject: 'Refund &amp; credit',
        updatedAt: '2026-03-12T00:00:00Z',
        parts: [
          buildPart('comment', STAFF, 'Done', '2026-03-10T10:00:00Z'),
          buildPart('comment', STAFF, 'Again', '2026-03-10T10:01:00Z'),
          buildPart('comment', { type: 'team', name: 'Support Team' }, 'Hi', '2026-03-10T10:02:00Z'),
          buildPart('comment', BOT, 'Hi', '2026-03-10T10:03:00Z'),
        ],
      }),
    );

    expect(conversation).toMatchObject({
      exportId: '1001',
      createdAt: toEpoch('2026-03-10T09:00:00Z'),
      updatedAt: toEpoch('2026-03-12T00:00:00Z'),
      subject: 'Refund & credit',
      partCount: 4,
      people: [
        { role: 'customer', name: CUSTOMER.name, email: CUSTOMER.email },
        { role: 'staff', name: STAFF.name, email: STAFF.email },
      ],
    });
  });

  it('records a blank name or email as absent, and leaves out an author who has neither', () => {
    const conversation = adaptIntercomConversation(
      buildConversation({
        author: { type: 'user', name: ' ', email: '' },
        parts: [buildPart('comment', { type: 'admin', name: 'Torvald', email: '' }, 'Hi', '2026-03-10T10:00:00Z')],
      }),
    );

    expect(conversation?.people).toEqual([{ role: 'staff', name: 'Torvald', email: null }]);
  });

  it('records an empty subject as null', () => {
    expect(adaptIntercomConversation(buildConversation({ subject: '' }))?.subject).toBeNull();
  });
});
