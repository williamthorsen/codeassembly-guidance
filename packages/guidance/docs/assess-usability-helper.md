# Usability report helper

`src/assess-usability/` contains the helper that writes the skeleton of a usability report file, appends stage records to it, validates a report file, and renders it as the detailed report page, as the client report, or as the prototype drawer, bundled to `content/skills/assess-usability/assess-usability.mjs`. Each page is one self-contained HTML file: It does not make any external request, it reads without JavaScript, and its script only filters, regroups, and toggles the rows that the helper rendered. The drawer is one self-contained script, described under [prototype drawer](#prototype-drawer).

## Commands

Every command prints one JSON result to stdout. A result has `ok: true` and the command's fields, or `ok: false` with an `error` code and a `message`, in which case the command exits 1. A value-bearing flag accepts both `--flag value` and `--flag=value`. `--help` or `-h`, on the helper or on a command, prints the usage as text and exits 0.

```bash
assess-usability.mjs init --out <file>
assess-usability.mjs record <report.json> --records <file>
assess-usability.mjs validate <report.json>
assess-usability.mjs render <report.json> --out <file> [--stage <stage>] [--form <detailed|client|drawer>]
assess-usability.mjs render <report.json> --form drawer --page <page.html> [--stage <stage>]
```

- **`init`** writes the skeleton of a report file at `--out`, creating its directory, and returns `out`, the absolute path of the file. The skeleton contains the standard vocabulary of effects, kinds, and reach, `STANDARD_VOCABULARY` in `src/assess-usability/vocabulary.ts`, whose definitions are those that the `usability-assessor` subagent applies; empty subject fields and an empty `method`, which `validate` rejects until they are filled in; and empty lists. When anything exists at `--out`, `init` fails with `file-exists` and leaves it unchanged.
- **`record`** appends the records of `--records`, a JSON array, to a report file that validates, in file order. It skips each record that equals one already in the report or one earlier in the array, comparing content whatever the key order, and validates the result; when the result validates, it replaces the report file and returns `appended`, `skipped`, and the `stage` and `counts` that `validate` returns for the result. A record that differs from an existing one, such as an edited solution, is appended, and the view reads the latest. `record` never edits an earlier record or any other section, and every later stage writes its records through it. When nothing is appended, it leaves the file unchanged.
- **`validate`** checks the report file and returns `stage`, the report's latest stage, and `counts`, the counts of the report's view at that stage: `findings`, `ideas`, `useCases`, and `byEffect`, `byStatus`, and `byOutcome`, each of which lists every id with its count, zero included.
- **`render`** validates the report file, then writes the output of `--form` at `--stage`, creating the output's directory. `--form` is `detailed`, the default, for the [detailed page](#detailed-page), `client` for the [client report](#client-report), or `drawer` for the [prototype drawer](#prototype-drawer); `--stage` defaults to the latest stage. The result contains `out`, the absolute path of the output, `form`, `stage`, and `bytes`. Two runs on one file write identical output. With `--form drawer`, `--page` takes the place of `--out`: `render` inlines the drawer into the page as one `<script data-usability-drawer>` element, which replaces the element that an earlier run inserted or is inserted before the page's last `</body>`, and leaves every other byte of the page unchanged. `out` is then the page's absolute path, `bytes` the page's size, and `replaced` whether an earlier drawer was replaced.

| Error               | Meaning                                                                                                                                    |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| `file-exists`       | `init` found a file or a directory at `--out`.                                                                                             |
| `invalid-args`      | The command, the report file argument, or a flag is missing or unknown, or `--page` comes with `--out` or with a form other than `drawer`. |
| `unreadable-file`   | The report file, the records file, or the page is missing or cannot be read.                                                               |
| `invalid-json`      | The report file, or the records file, is not JSON.                                                                                         |
| `invalid-page`      | The `--page` page has neither `</body>` nor a drawer element, or its drawer element is not closed.                                         |
| `invalid-records`   | The records file is not a JSON array.                                                                                                      |
| `invalid-report`    | The report file, or the result of `record`, does not match the schema; `errors` lists every failing field.                                 |
| `unknown-form`      | `--form` is not `detailed`, `client`, or `drawer`.                                                                                         |
| `unknown-stage`     | `--stage` is not one of the four stages.                                                                                                   |
| `stage-not-reached` | The report's records do not reach `--stage`.                                                                                               |

On any failure, `record` and `render` write nothing. Each entry of `errors` has a `path`, such as `findings[3].effect`, or `(root)` for the file itself, and a `message`. For a record that `record` appends, the path names its position in the records file, such as `--records[2].subject`. A system failure while writing, such as a permission error, ends the helper with exit 1 and a message on stderr.

## Report file

The `assess-usability` skill writes the report file of an assessment at `usability/report.json` in the ticket's artifact directory, as its output, and each later stage appends its records to it with `record`. The report file is one JSON object. `src/assess-usability/schema.ts` defines the exact type of every field; every object is strict, so a key that the schema does not name is an error. The file has these sections:

- **`schema`**: `1`.
- **`subject`**: what was assessed: the product, the target, the medium (such as `browser`), the GitHub repository and the ticket, the commit, the date of the assessment as `YYYY-MM-DD`, and the directory at which evidence paths start. The page's title is derived from the product, as `{product}: Usability report`.
- **`vocabulary`**: the effects, the kinds, and the definition of reach. `effects` lists each of `blocks`, `slows`, `confuses`, and `polish` exactly once, with its label and definition; the order of the list is the order in which the page ranks the effects. `kinds` is an open set of ids, each with a label and a definition.
- **`lenses`**: the lenses that assessed the product, each with an id and a name.
- **`useCases`**: the use cases that the lenses walked, each with its lens, its title, its outcome (`failed`, `friction`, `completed`, or `not-exercised`), and an optional note.
- **`findings`**: each finding's id, effect, kind, product area, optional grouping, title, where it was found, what was observed and expected, its sources, the use cases in whose flow it was reported, and its evidence paths. A finding's lenses are the lenses whose id prefixes one of its sources.
- **`groupings`**: the groups of findings that one change would fix, each with an id and a title.
- **`ideas`**: suggestions from the lenses, each with its lens, the findings to which it relates, and its text.
- **`unknowns`** and **`method`**: what the assessment could not settle, and how it was run.
- **`client`**, optional: the text written for a client, which only the client report shows: `summary`, what the assessment found; `scope`, how it was run, in paragraphs separated by a blank line; and `limits`, a list of what it did not cover. Each field is optional. The assessment writes the section once, and no stage edits it: The client report's counts show how far the changes have come.
- **`records`**: the append-only stage records described below.

Report text may contain backticked spans, which the page renders as code. The helper checks the references between sections after the shape: Ids are unique within each section; a finding, a grouping, and an idea do not share an id, because each id anchors a row of the page, and none of them takes the id of one of the page's own elements, which `PAGE_ELEMENT_IDS` in `src/assess-usability/page-markup.ts` lists; and every effect, kind, grouping, use case, lens, related finding, and record subject that an entry names exists.

## Stages and records

The stages are `assessed`, `triaged`, `prototyped`, and `developed`, in that order. `assessed` is the report file itself and does not have any record. Each later stage appends records, and a report's latest stage is the stage of its latest-staged record, or `assessed` when the file does not have any record. A stage is reached when it is at or before the latest stage.

Every record names a `subject`, a grouping id, an idea id, or the id of a finding outside every grouping, and has one of two types:

- **`disposition`**, at `triaged` only: the triage's decision, `ticket` (with the `ticket` that covers the subject), `deferred`, or `declined`, and an optional `note`.
- **`solution`**, at `triaged`, `prototyped`, or `developed`: the solution's `text`, and an optional `pullRequest`, `files`, and `demo`. At `triaged`, it is the proposed solution; at a later stage, it records what was built. `demo` is the value of the `data-ur-demo` attribute of the element of the host page that shows the solution.

The view of a report at a stage reads only the records at or before that stage, so a record that is appended for a later stage leaves the page at an earlier stage unchanged. It sorts those records by stage, keeping file order within a stage. A subject's status is `open` without any record; its latest disposition then sets `planned` for `ticket`, or `deferred` or `declined`; and its latest solution at `prototyped` or `developed` then sets `prototyped` or `fixed`. A proposed solution leaves the status as it is. A finding takes its grouping's status, so a record cannot name a finding inside a grouping; a finding without a grouping takes its status from its own records.

## Detailed page

The page shows a header with the report's metadata and a "Copy report as JSON" button, a summary strip, the ranked findings, the groupings, the use cases, the ideas, the unknowns, and the method. Findings are ranked by effect, then by reach, the number of use cases that the finding lists, then by id in numeric order. The findings toolbar filters by effect and by status, groups the findings by grouping, product area, lens, kind, or status, expands and collapses every finding, and shows a legend of every mark. A finding of several lenses appears under the first of them when the findings are grouped by lens. Opening the page at a finding's fragment, such as `#F07`, opens that finding and clears a filter that hides it.

A section whose list is empty is omitted. Before triage, the page omits the status column, the status filter and grouping, the status legend, the count of findings not fixed yet, and the disposition, solution, and status columns of the groupings, whose section is titled "Proposed groupings".

The page embeds its view, the report at the rendered stage with the derived rank order, reach, lenses, statuses, solutions, and counts, as JSON in `<script type="application/json" id="report-data">`, and the copy button copies the same object. `src/assess-usability/model.ts` defines the view's shape.

## Client report

The client report is the report for a client, who reads it as a PDF: The browser's print command produces the PDF from the page's print form. It shows a header with the product and the date and medium of the assessment; a summary of the client text and of the counts of the findings, of the changes, and of the findings that a change addresses; the findings table, with a filter by effect; one card per grouping, titled "Change N", with the findings that it addresses and the latest solution; the findings without a change, when any exist; and the effects, the scope, and the limits. A change is numbered by the grouping's position in the file. A part that the `client` section would supply is omitted when the section does not supply it, and before triage the page omits every status.

The page embeds its client view as JSON in `<script type="application/json" id="report-data">`. `src/assess-usability/client-view.ts` defines its shape, and it names each field that it keeps, so that a field added to the report does not reach a client: It does not contain the lenses, the use cases, the sources, the evidence, the repository, the commit, the tickets, the pull requests, the files, the ideas, the unknowns, the method, or the records. A change's `solution` is the text of its latest solution, and its `demo` is the `demo` of the latest of its solutions that has one.

The print form takes the light theme in either screen theme, hides the effect filter and every other screen-only control, shows every finding, and keeps each card, finding, table row, and stat on one page.

## Prototype drawer

The drawer shows a client, on a prototype page, which findings each change on the page addresses. `render --form drawer` writes one script that a prototype page references with `<script src>` or inlines in a `<script>` element, which `render --form drawer --page` does. The script defines the `usability-drawer` element once and mounts one drawer into the page, unless the page already contains one. It embeds the same client view as the [client report](#client-report), so that it does not contain any field that the client report omits.

The drawer is a side panel that a tab at the window's edge opens, and that its close button and Escape close. On a window at least 900px wide it opens on load and pushes the page aside; on a narrower one it starts closed and covers the page when opened. It lists the changes, each with the findings that it addresses, or the findings, each with a link to its change, and filters either list by effect. Before triage it omits every status.

A prototype page shows a change on the element whose `data-ur-demo` attribute is the change's `demo`. The drawer places a marker labelled "Change N" on each such element, which opens the change's card, and a locate button on the card, which highlights the element and scrolls it into view. A marked change's card shows the locate button in place of its status. On a narrow window, where the drawer covers the page, locating also closes the drawer and moves focus to the element's marker. A change whose `demo` does not match an element of the page does not get either.

The drawer's styles live in its shadow root, and each marker has a shadow root of its own, so that the page's styles and the drawer's do not reach each other. The drawer and each marker reset their own elements with an inline `all: initial`, which outranks every rule of the page without `!important` that matches them. The drawer changes the page only through inline styles, the highlight, the page's offset, and `position: relative` on an unpositioned marked element, each restored to its previous value when removed. Its theme follows `prefers-color-scheme`.
