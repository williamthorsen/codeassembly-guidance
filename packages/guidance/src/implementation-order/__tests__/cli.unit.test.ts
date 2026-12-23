import { describe, expect, it } from 'vitest';

import type { GhRunner } from '../../shared/gh.ts';
import { listImplementationOrder } from '../cli.ts';

interface FakeIssue {
  blockedBy?: string[];
  state?: 'CLOSED' | 'OPEN';
  subIssues?: { completed: number; total: number };
  title?: string;
}

describe(listImplementationOrder, () => {
  it('lists a ticket after its blocker in another repository, with a prefix per repository', async () => {
    const gh = makeGh({ 'acme/site-tools#2': { blockedBy: ['acme/core-lib#1'] }, 'acme/core-lib#1': {} });

    const order = await listImplementationOrder(['--ticket', 'acme/site-tools#2', '--ticket', 'acme/core-lib#1'], gh);

    expect(order.tickets).toMatchObject([
      { blockers: [], label: 'cl.1', ref: 'acme/core-lib#1', stage: 1 },
      { blockerLine: '  ⛔ after cl.1', label: 'st.2', ref: 'acme/site-tools#2', stage: 2 },
    ]);
    expect(order).toMatchObject({ cycle: [], legend: [], omitted: [], proposals: [] });
  });

  it('lists an open native blocker that is not named first, and marks it as in another repository', async () => {
    const gh = makeGh({ 'acme/site-tools#2': { blockedBy: ['acme/core-lib#1'] }, 'acme/core-lib#1': {} });

    const order = await listImplementationOrder(['--ticket', 'acme/site-tools#2'], gh);

    expect(order.tickets).toMatchObject([
      { label: 'cl.1', stage: 1 },
      { blockers: [{ crossRepository: true, label: 'cl.1', ref: 'acme/core-lib#1' }], label: 'st.2', stage: 2 },
    ]);
  });

  it('does not list a native blocker that has sub-issues, and names it on the blocker line', async () => {
    const gh = makeGh({
      'acme/app#2': { blockedBy: ['acme/app#1'] },
      'acme/app#1': { subIssues: { completed: 0, total: 2 } },
    });

    const order = await listImplementationOrder(['--ticket', 'acme/app#2'], gh);

    expect(order.tickets).toMatchObject([{ blockerLine: '  ⛔ after ap.1', label: 'ap.2', stage: 1 }]);
    expect(order.omitted).toEqual([]);
  });

  it('orders an added blocker by its own native blocker when that one is listed, without adding further', async () => {
    const gh = makeGh({
      'acme/app#1': {},
      'acme/app#2': { blockedBy: ['acme/app#1'] },
      'acme/app#3': { blockedBy: ['acme/app#2'] },
    });

    const withBlocker = await listImplementationOrder(['--ticket', 'acme/app#3', '--ticket', 'acme/app#1'], gh);
    const alone = await listImplementationOrder(['--ticket', 'acme/app#3'], gh);

    expect(withBlocker.tickets.map(({ label, stage }) => `${label}@${stage}`)).toEqual(['ap.1@1', 'ap.2@2', 'ap.3@3']);
    expect(alone.tickets).toMatchObject([
      { blockerLine: '  ⛔ after ap.1', label: 'ap.2', stage: 1 },
      { label: 'ap.3', stage: 2 },
    ]);
  });

  it('names every recorded blocker of a ticket on its blocker line', async () => {
    const gh = makeGh({
      'acme/app#1': {},
      'acme/app#2': {},
      'acme/app#3': { blockedBy: ['acme/app#1', 'acme/app#2'] },
    });

    const order = await listImplementationOrder(
      ['--ticket', 'acme/app#1', '--ticket', 'acme/app#2', '--ticket', 'acme/app#3'],
      gh,
    );

    expect(order.tickets.at(-1)).toMatchObject({
      blockerLine: '  ⛔ after ap.1, ap.2',
      blockers: [{ crossRepository: false, label: 'ap.1' }, { label: 'ap.2' }],
      ref: 'acme/app#3',
      stage: 2,
    });
    expect(order.legend).toEqual(['[n] same n: can run in parallel']);
  });

  it('leaves a closed ticket out of the list and out of the blockers', async () => {
    const gh = makeGh({ 'acme/app#1': { state: 'CLOSED' }, 'acme/app#2': { blockedBy: ['acme/app#1'] } });

    const order = await listImplementationOrder(['--ticket', 'acme/app#1', '--ticket', 'acme/app#2'], gh);

    expect(order.omitted).toEqual([{ reason: 'closed', ref: 'acme/app#1' }]);
    expect(order.tickets).toMatchObject([{ blockerLine: null, blockers: [], ref: 'acme/app#2', stage: 1 }]);
  });

  it.each([
    { children: 'open', subIssues: { completed: 0, total: 2 } },
    { children: 'closed', subIssues: { completed: 2, total: 2 } },
  ])('leaves out an umbrella whose children are $children, naming it as an umbrella', async ({ subIssues }) => {
    const gh = makeGh({ 'acme/app#1': { subIssues }, 'acme/app#2': {} });

    const order = await listImplementationOrder(['--ticket', 'acme/app#1', '--ticket', 'acme/app#2'], gh);

    expect(order.omitted).toEqual([{ reason: 'umbrella', ref: 'acme/app#1' }]);
    expect(order.tickets.map(({ ref }) => ref)).toEqual(['acme/app#2']);
  });

  it('names a closed umbrella as closed', async () => {
    const gh = makeGh({ 'acme/app#1': { state: 'CLOSED', subIssues: { completed: 2, total: 2 } } });

    const order = await listImplementationOrder(['--ticket', 'acme/app#1'], gh);

    expect(order.omitted).toEqual([{ reason: 'closed', ref: 'acme/app#1' }]);
  });

  it('lists the children of an omitted umbrella as it lists them without the umbrella', async () => {
    const gh = makeGh({
      'acme/app#1': { subIssues: { completed: 0, total: 3 } },
      'acme/app#2': {},
      'acme/app#3': { blockedBy: ['acme/app#2'] },
      'acme/app#4': { blockedBy: ['acme/app#2', 'acme/core-lib#9'] },
      'acme/core-lib#9': {},
    });
    const children = ['--ticket', 'acme/app#2', '--ticket', 'acme/app#3', '--ticket', 'acme/app#4'];

    const withUmbrella = await listImplementationOrder(['--ticket', 'acme/app#1', ...children], gh);
    const withoutUmbrella = await listImplementationOrder(children, gh);

    expect(withUmbrella.tickets).toEqual(withoutUmbrella.tickets);
  });

  it('orders by a supplied edge, and lists a ticket outside GitHub by its key', async () => {
    const gh = makeGh({ 'acme/app#1': {} });

    const order = await listImplementationOrder(
      ['--external', 'MAC-7=Move the board', '--ticket', 'acme/app#1', '--edge', 'acme/app#1>MAC-7'],
      gh,
    );

    expect(order.tickets).toMatchObject([
      { label: 'ap.1', stage: 1 },
      { label: 'MAC-7', number: null, prefix: null, repository: null, stage: 2, title: 'Move the board' },
    ]);
  });

  it('prefixes a ticket outside GitHub with the prefix of its repository, shared with a GitHub ticket there', async () => {
    const gh = makeGh({ 'acme/macos-config#1': {} });

    const order = await listImplementationOrder(
      ['--ticket', 'acme/macos-config#1', '--external', 'acme/macos-config:MAC-7=Move the board'],
      gh,
    );

    expect(order.tickets).toMatchObject([
      { label: 'mc.1', prefix: 'mc' },
      { label: 'mc.MAC-7', prefix: 'mc', ref: 'MAC-7', repository: 'acme/macos-config' },
    ]);
  });

  it('gives a repository named without its owner the prefix of the GitHub ticket in that repository', async () => {
    const gh = makeGh({ 'acme/macos-config#1': {} });

    const order = await listImplementationOrder(
      [
        '--ticket',
        'acme/macos-config#1',
        '--external',
        'macos-config:MAC-7=Move the board',
        '--edge',
        'acme/macos-config#1>MAC-7',
      ],
      gh,
    );

    expect(order.tickets).toMatchObject([{ label: 'mc.1' }, { label: 'mc.MAC-7', repository: 'acme/macos-config' }]);
  });

  it('marks a ticket outside GitHub as in another repository than its blocker', async () => {
    const gh = makeGh({ 'acme/core-lib#1': {} });

    const order = await listImplementationOrder(
      ['--external', 'warehouse:WB-3=Adopt the helper', '--edge', 'acme/core-lib#1>WB-3'],
      gh,
    );

    expect(order.tickets).toMatchObject([{ blockers: [{ crossRepository: true, label: 'cl.1' }], label: 'wa.WB-3' }]);
  });

  it('reads a supplied blocker that is not listed, to learn whether it is open', async () => {
    const gh = makeGh({ 'acme/app#1': {}, 'acme/app#9': { state: 'CLOSED' }, 'acme/core-lib#4': {} });

    const order = await listImplementationOrder(
      ['--ticket', 'acme/app#1', '--edge', 'acme/app#9>acme/app#1', '--edge', 'acme/core-lib#4>acme/app#1'],
      gh,
    );

    expect(order.tickets[0]?.blockers).toMatchObject([{ ref: 'acme/core-lib#4' }]);
  });

  it('reports tickets that block each other', async () => {
    const gh = makeGh({ 'acme/app#1': { blockedBy: ['acme/app#2'] }, 'acme/app#2': { blockedBy: ['acme/app#1'] } });

    const order = await listImplementationOrder(['--ticket', 'acme/app#1', '--ticket', 'acme/app#2'], gh);

    expect(order.cycle).toEqual(['acme/app#1', 'acme/app#2']);
    expect(order.tickets).toHaveLength(2);
  });

  it('starts each line with its stage and label and leaves the title the rest of 60 characters', async () => {
    const gh = makeGh({ 'acme/app#1': {}, 'acme/app#22': { blockedBy: ['acme/app#1'] } });

    const order = await listImplementationOrder(['--ticket', 'acme/app#1', '--ticket', 'acme/app#22'], gh);

    expect(order.tickets.map(({ lead }) => lead)).toEqual(['[1] ap.1 ', '[2] ap.22 ']);
    expect(order.tickets.map(({ lead, titleBudget }) => lead.length + titleBudget)).toEqual([60, 60]);
  });

  it('names the listed tickets in another repository that a ticket blocks, wherever the list places them', async () => {
    const gh = makeGh({
      'acme/app#2': { blockedBy: ['acme/core-lib#1'] },
      'acme/core-lib#1': {},
      'acme/core-lib#3': { blockedBy: ['acme/core-lib#1'] },
      'acme/site-tools#5': { blockedBy: ['acme/app#2', 'acme/core-lib#1'] },
    });

    const order = await listImplementationOrder(
      [
        '--ticket',
        'acme/core-lib#1',
        '--ticket',
        'acme/app#2',
        '--ticket',
        'acme/core-lib#3',
        '--ticket',
        'acme/site-tools#5',
      ],
      gh,
    );

    expect(order.tickets.find(({ label }) => label === 'cl.1')?.crossRepositoryBlocked).toEqual(['ap.2', 'st.5']);
    expect(order.tickets.find(({ label }) => label === 'ap.2')?.crossRepositoryBlocked).toEqual(['st.5']);
    expect(order.tickets.find(({ label }) => label === 'cl.3')?.crossRepositoryBlocked).toEqual([]);
  });

  it('leaves the gate line the rest of 60 characters after its lead', async () => {
    const gh = makeGh({ 'acme/app#1': {}, 'acme/app#2': { blockedBy: ['acme/app#1'] } });

    const order = await listImplementationOrder(['--ticket', 'acme/app#1', '--ticket', 'acme/app#2'], gh);

    expect(order.tickets.map(({ gateLead }) => gateLead)).toEqual(['  📦 publish ', '  📦 publish ']);
    expect(order.tickets.map(({ gateBudget, gateLead }) => gateLead.length + gateBudget)).toEqual([60, 60]);
  });

  it('fails the whole run, naming the ticket, when one ticket cannot be read', async () => {
    const gh = makeGh({ 'acme/app#1': {} });

    await expect(listImplementationOrder(['--ticket', 'acme/app#1', '--ticket', 'acme/app#404'], gh)).rejects.toThrow(
      'ticket acme/app#404 cannot be read',
    );
  });

  it('keeps the named order of tickets that do not block each other, and orders by a judged edge', async () => {
    const gh = makeGh({ 'acme/app#1': {}, 'acme/app#2': {}, 'acme/app#3': {} }, { 'acme/app': 'PRIVATE' });

    const order = await listImplementationOrder(
      [
        '--ticket',
        'acme/app#3',
        '--ticket',
        'acme/app#1',
        '--ticket',
        'acme/app#2',
        '--unrecorded-edge',
        'acme/app#1>acme/app#3=reads the field',
      ],
      gh,
    );

    expect(order.tickets.map(({ label, stage }) => `${label}@${stage}`)).toEqual(['ap.1@1', 'ap.3@2', 'ap.2@1']);
    expect(order.tickets[1]?.notes).toEqual([
      {
        budget: 60 - '  🔗 after ap.1: '.length,
        kind: 'unrecorded-edge',
        label: 'ap.1',
        lead: '  🔗 after ap.1: ',
        recordable: true,
        ref: 'acme/app#1',
        text: 'reads the field',
      },
    ]);
    expect(order.legend).toEqual(['[n] same n: can run in parallel', '🔗 not recorded on the tracker']);
  });

  it('splits a judged edge and a priority reason on the first =, so that the text may contain = and >', async () => {
    const gh = makeGh({ 'acme/app#1': {}, 'acme/app#2': {} }, { 'acme/app': 'PRIVATE' });

    const order = await listImplementationOrder(
      [
        '--ticket',
        'acme/app#1',
        '--ticket',
        'acme/app#2',
        '--unrecorded-edge',
        'acme/app#1>acme/app#2=needs a=b > c',
        '--reason',
        'acme/app#1=unblocks x=y',
      ],
      gh,
    );

    expect(order.tickets[0]?.notes).toEqual([
      { budget: 60 - '  💡 '.length, kind: 'priority', lead: '  💡 ', text: 'unblocks x=y' },
    ]);
    expect(order.tickets[1]?.notes).toMatchObject([{ text: 'needs a=b > c' }]);
  });

  it('reads a judged blocker that no --ticket names, and proposes the edge to GitHub', async () => {
    const gh = makeGh({ 'acme/app#1': {}, 'acme/lib#4': {} }, { 'acme/app': 'PRIVATE', 'acme/lib': 'PRIVATE' });

    const order = await listImplementationOrder(
      ['--ticket', 'acme/app#1', '--unrecorded-edge', 'acme/lib#4>acme/app#1=calls its API'],
      gh,
    );

    expect(order.tickets).toMatchObject([
      { label: 'ap.1', notes: [{ kind: 'unrecorded-edge', label: 'li.4', recordable: true }] },
    ]);
    expect(order.proposals).toEqual([
      {
        blocked: 'acme/app#1',
        blocker: 'acme/lib#4',
        blockerUrl: 'https://github.com/acme/lib/issues/4',
        number: 1,
        reason: 'calls its API',
        repository: 'acme/app',
        tracker: 'github',
      },
    ]);
  });

  it.each([
    { blocked: 'PRIVATE', blocker: 'PRIVATE', recordable: true },
    { blocked: 'PUBLIC', blocker: 'PUBLIC', recordable: true },
    { blocked: 'PRIVATE', blocker: 'PUBLIC', recordable: true },
    { blocked: 'PUBLIC', blocker: 'PRIVATE', recordable: false },
    { blocked: 'PUBLIC', blocker: 'INTERNAL', recordable: false },
    { blocked: 'PUBLIC', blocker: undefined, recordable: false },
  ] as const)(
    'makes a judged edge into a $blocked ticket from a $blocker blocker recordable: $recordable',
    async ({ blocked, blocker, recordable }) => {
      const visibilities =
        blocker === undefined ? { 'acme/app': blocked } : { 'acme/app': blocked, 'acme/lib': blocker };
      const gh = makeGh({ 'acme/app#1': {}, 'acme/lib#4': {} }, visibilities);

      const order = await listImplementationOrder(
        ['--ticket', 'acme/lib#4', '--ticket', 'acme/app#1', '--unrecorded-edge', 'acme/lib#4>acme/app#1=calls it'],
        gh,
      );

      expect(order.tickets[1]?.notes).toMatchObject([{ kind: 'unrecorded-edge', recordable }]);
      expect(order.proposals).toHaveLength(recordable ? 1 : 0);
    },
  );

  it('proposes a judged edge between two Jira work items, and not one with a ticket kept in a file', async () => {
    const gh = makeGh({});

    const order = await listImplementationOrder(
      [
        '--external',
        'MAC-1=Add the field',
        '--external',
        'MAC-2=Read the field',
        '--external',
        'notes-3=Note it',
        '--jira',
        'MAC-1',
        '--jira',
        'MAC-2',
        '--unrecorded-edge',
        'MAC-1>MAC-2=reads it',
        '--unrecorded-edge',
        'MAC-2>notes-3=documents it',
      ],
      gh,
    );

    const recordable = order.tickets.map(({ notes }) =>
      notes.map((note) => (note.kind === 'unrecorded-edge' ? note.recordable : undefined)),
    );
    expect(recordable).toEqual([[], [true], [false]]);
    expect(order.proposals).toEqual([
      {
        blocked: 'MAC-2',
        blockedKey: 'MAC-2',
        blocker: 'MAC-1',
        blockerKey: 'MAC-1',
        reason: 'reads it',
        tracker: 'jira',
      },
    ]);
  });

  it('does not propose a judged edge between a GitHub ticket and a ticket outside GitHub', async () => {
    const gh = makeGh({ 'acme/app#1': {} }, { 'acme/app': 'PRIVATE' });

    const order = await listImplementationOrder(
      [
        '--ticket',
        'acme/app#1',
        '--external',
        'MAC-7=Move it',
        '--jira',
        'MAC-7',
        '--unrecorded-edge',
        'acme/app#1>MAC-7=moves it',
      ],
      gh,
    );

    expect(order.tickets[1]?.notes).toMatchObject([{ kind: 'unrecorded-edge', recordable: false }]);
    expect(order.proposals).toEqual([]);
  });

  it.each([
    { argv: ['--ticket', 'acme/app#2'], recorded: 'native' },
    {
      argv: ['--ticket', 'acme/app#2', '--ticket', 'acme/app#1', '--edge', 'acme/app#1>acme/app#2'],
      recorded: 'supplied',
    },
  ])(
    'prints the reason of a judged edge that duplicates a $recorded edge on its own line',
    async ({ argv, recorded }) => {
      const gh = makeGh({
        'acme/app#1': {},
        'acme/app#2': { blockedBy: recorded === 'native' ? ['acme/app#1', 'acme/app#3'] : ['acme/app#3'] },
        'acme/app#3': {},
      });

      const order = await listImplementationOrder([...argv, '--unrecorded-edge', 'acme/app#1>acme/app#2=reads it'], gh);

      expect(order.tickets.find(({ label }) => label === 'ap.2')).toMatchObject({
        blockerLine: '  ⛔ after ap.3',
        notes: [{ kind: 'recorded-edge', label: 'ap.1', lead: '  ⛔ after ap.1: ', text: 'reads it' }],
      });
      expect(order.proposals).toEqual([]);
      expect(order.legend).not.toContain('🔗 not recorded on the tracker');
    },
  );

  it.each([
    { argv: ['--ticket', 'app#1'], reason: '--ticket takes OWNER/REPO#N' },
    { argv: ['--external', 'MAC-7'], reason: '--external takes [REPOSITORY:]KEY=Title' },
    { argv: ['--external', 'a/b/c:MAC-7=Move the board'], reason: '--external takes [REPOSITORY:]KEY=Title' },
    { argv: ['--ticket', 'acme/app#1', '--edge', 'MAC-7>acme/app#1'], reason: '--edge takes BLOCKER>BLOCKED' },
    { argv: ['--ticket', 'acme/app#1', '--edge', 'acme/app#1>acme/app#2'], reason: 'as blocked' },
    {
      argv: ['--ticket', 'acme/app#1', '--unrecorded-edge', 'acme/app#1>acme/app#1'],
      reason: '--unrecorded-edge takes BLOCKER>BLOCKED=reason',
    },
    {
      argv: ['--ticket', 'acme/app#1', '--unrecorded-edge', 'acme/app#1>acme/app#1= '],
      reason: '--unrecorded-edge takes BLOCKER>BLOCKED=reason',
    },
    {
      argv: ['--ticket', 'acme/app#1', '--unrecorded-edge', 'MAC-7>acme/app#1=x'],
      reason: '--unrecorded-edge takes BLOCKER>BLOCKED',
    },
    { argv: ['--ticket', 'acme/app#1', '--reason', 'acme/app#2=first'], reason: '--reason takes REF=text' },
    { argv: ['--ticket', 'acme/app#1', '--reason', 'acme/app#1'], reason: '--reason takes REF=text' },
    { argv: ['--ticket', 'acme/app#1', '--reason', 'acme/app#1=a', '--reason', 'acme/app#1=b'], reason: 'twice' },
    { argv: ['--ticket', 'acme/app#1', '--jira', 'MAC-7'], reason: '--jira takes a key that an --external declares' },
  ])('refuses $argv', async ({ argv, reason }) => {
    await expect(listImplementationOrder(argv, makeGh({ 'acme/app#1': {} }))).rejects.toThrow(reason);
  });
});

// region | Helpers

/**
 * Builds a `gh` runner that answers `issue view` from the given issues and `repo view` from the given visibilities, and
 * reports any other issue or repository as not found.
 */
function makeGh(issues: Record<string, FakeIssue>, visibilities: Record<string, string> = {}): GhRunner {
  return (args) => {
    if (args[0] === 'repo') {
      const visibility = visibilities[args[2] ?? ''];
      return Promise.resolve(
        visibility === undefined
          ? { exitCode: 1, stderr: 'GraphQL: Could not resolve to a Repository\n', stdout: '' }
          : { exitCode: 0, stderr: '', stdout: JSON.stringify({ visibility }) },
      );
    }
    const ref = `${args[4] ?? ''}#${args[2] ?? ''}`;
    const issue = issues[ref];
    if (issue === undefined) {
      return Promise.resolve({ exitCode: 1, stderr: 'GraphQL: Could not resolve to an Issue\n', stdout: '' });
    }
    const view = {
      ...toNode(ref, issue),
      blockedBy: { nodes: (issue.blockedBy ?? []).map((blocker) => toNode(blocker, issues[blocker] ?? {})) },
      subIssuesSummary: issue.subIssues ?? { completed: 0, total: 0 },
    };
    return Promise.resolve({ exitCode: 0, stderr: '', stdout: JSON.stringify(view) });
  };
}

/** Builds the fields that `gh` reports for an issue, as the issue itself and as a blocker of another. */
function toNode(ref: string, issue: FakeIssue): { number: number; state: string; title: string; url: string } {
  const [repository = '', number = ''] = ref.split('#', 2);
  return {
    number: Number(number),
    state: issue.state ?? 'OPEN',
    title: issue.title ?? `Title of ${ref}`,
    url: `https://github.com/${repository}/issues/${number}`,
  };
}

// endregion | Helpers
