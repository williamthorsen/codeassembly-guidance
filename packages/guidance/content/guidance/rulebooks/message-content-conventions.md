---
slug: message-content-conventions
description: 'What a message that a program sends to a person contains: the details that let the reader act on it, the test for a detail that degrades the message, a checklist of the standard details, and a link for detail too long to inline. Consult before writing CLI output, an error message, a desktop notification, or a chat or email message that an unattended or scheduled job sends.'
delivery: [skill]
version: '1'
---

# Message content conventions

A message that a program sends to a person is read by someone who must decide what to do next: retry, fix an input, read a log, or leave it alone. When the message omits a detail that the decision needs, the reader investigates before acting, or cannot tell whether to act at all. The reader of a notification or a chat message from an unattended job is often away from the program and cannot ask it anything.

These rules apply on every surface: a command's output and errors, a page's messages, a desktop notification, and a chat or email message that a job sends. The rulebook that owns a surface states the form that each detail takes there.

## Principle

- **Include a detail when it helps the reader act and does not degrade the message.**
- **A detail degrades the message** when it adds noise that the reader must skip on every reading, when it pushes the message past a limit of its surface, such as a notification's truncated body or a chat service's message length, or when it exposes something private to an audience that should not see it, such as a token or a personal path in a shared channel.

## Checklist

Weigh each of these details against the principle:

- **The producer**: the program or the job that sent the message, so that a reader of several sources can tell which one to act on.
- **The input and the output**: the path or the resource that the program read, and the one that it wrote.
- **What failed, and the remedy**: the failure in terms of the reader's input or action, then the command or action that resolves it.
- **The log**: the location of the full record of the run.
- **The next attempt**: for a scheduled job, when it runs again, so that the reader can tell whether to wait or to intervene.
- **Glyphs**: a mark that sets a failure, a warning, or a success apart, so that a reader who scans a list of messages finds the one to act on.

## Long detail

When a detail is too long for the message, link to the documentation or the log that contains it rather than inline it.

## Example

For a scheduled backup job whose run failed, sent as a desktop notification:

- ❌ `Backup failed`
- ✅ `❌ nightly-backup: /Volumes/Archive is not mounted. Mount it before the next run at 02:00. Log: ~/Library/Logs/nightly-backup.log`
