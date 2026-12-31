import process from 'node:process';

// A `git` stand-in: The CLI resolves its project root through `git -C <dir> rev-parse --show-toplevel`, for which the
// stand-in prints `STUB_GIT_TOPLEVEL`; it fails every other invocation.
export const GIT_STUB = String.raw`#!${process.execPath}
const args = process.argv.slice(2);
if (args[0] === '-C' && args[2] === 'rev-parse' && args[3] === '--show-toplevel') {
  process.stdout.write(process.env.STUB_GIT_TOPLEVEL + '\n');
} else {
  process.stderr.write('git stub: unexpected invocation: ' + args.join(' ') + '\n');
  process.exitCode = 128;
}
`;

// A `thor-jira` stand-in: It appends its argv to `STUB_THOR_LOG` as one JSON line, then fails with `STUB_THOR_ERROR` on
// stderr when that is set, and otherwise reports the key as recorded for `widgets`, as `repo set` does.
export const THOR_JIRA_STUB = String.raw`#!${process.execPath}
const fs = require('node:fs');
fs.appendFileSync(process.env.STUB_THOR_LOG, JSON.stringify(process.argv.slice(2)) + '\n');
if (process.env.STUB_THOR_ERROR) {
  process.stderr.write(process.env.STUB_THOR_ERROR + '\n');
  process.exitCode = 1;
} else {
  process.stdout.write('Recorded ' + process.argv[4] + ': widgets.\n');
}
`;

// A `twg` stand-in: It appends its argv, and the content of any `--fields-json-input` (parsed) or `--body-file` (as
// text), to the log as one JSON line, then answers with TWG's JSON envelopes. `access` reports `STUB_SITES`, a JSON
// array of site URLs that defaults to the example site, or fails as a signed-out `twg` when `STUB_SIGNED_OUT` is set;
// `consent --status` reports `STUB_CONSENT`, which defaults to true. `comment query` reports `STUB_COMMENTS`, a JSON
// array of plain-text bodies with ids from 10000, one page per comment when `STUB_COMMENTS_PAGED` is set. `get` reports
// `STUB_STATUS_CATEGORY` and an issue type at `STUB_HIERARCHY_LEVEL`.
export const TWG_STUB = String.raw`#!${process.execPath}
const fs = require('node:fs');
const args = process.argv.slice(2);
const flag = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
const fieldsPath = flag('--fields-json-input');
const bodyPath = flag('--body-file');
const input =
  fieldsPath !== undefined
    ? JSON.parse(fs.readFileSync(fieldsPath, 'utf8'))
    : bodyPath !== undefined
      ? fs.readFileSync(bodyPath, 'utf8')
      : null;
fs.appendFileSync(process.env.STUB_LOG, JSON.stringify({ command: 'twg', args, input }) + '\n');
const write = (value) => process.stdout.write(JSON.stringify(value));
const command = args.slice(0, 4).join(' ');
if (args[0] === 'access') {
  if (process.env.STUB_SIGNED_OUT) {
    write({ ok: false, error: { code: 'AUTH_REQUIRED', summary: 'Not signed in.', remediation: { command: 'twg login --force' } } });
    process.exitCode = 77;
  } else {
    const urls = JSON.parse(process.env.STUB_SITES || '["https://example.atlassian.net"]');
    write({ data: { sites: urls.map((url) => ({ url })) } });
  }
} else if (args[0] === 'consent') {
  write({ accepted: process.env.STUB_CONSENT !== 'false' });
} else if (command === 'jira workitem comment query') {
  const bodies = JSON.parse(process.env.STUB_COMMENTS || '[]');
  const comments = bodies.map((text, index) => ({
    body: { type: 'doc', version: 1, content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] },
    id: String(10000 + index),
  }));
  if (process.env.STUB_COMMENTS_PAGED) {
    const index = Number(flag('--after') || '0');
    const hasNextPage = index + 1 < comments.length;
    write({ data: comments.slice(index, index + 1), pageInfo: { hasNextPage, nextCursor: hasNextPage ? String(index + 1) : null } });
  } else {
    write({ data: comments, pageInfo: { hasNextPage: false, nextCursor: null } });
  }
} else if (command === 'jira workitem comment create') {
  write({ data: { id: '10100' } });
} else if (args[2] === 'get') {
  const category = process.env.STUB_STATUS_CATEGORY || 'new';
  const hierarchyLevel = Number(process.env.STUB_HIERARCHY_LEVEL || '1');
  write({ data: [{ issuetype: { hierarchyLevel }, key: args[3], status: { name: 'Status', statusCategory: { key: category } } }] });
} else if (args[2] === 'create') {
  write({ data: { issue: { key: 'ABC-7' } } });
} else {
  write({ data: {} });
}
`;
