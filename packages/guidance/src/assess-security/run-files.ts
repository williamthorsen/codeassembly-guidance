/** The names of the files and directories that the review's stages write into the run directory. */

/** The file, inside the run directory, in which the refuter writes its verdicts. */
export const REFUTATION_FILE = 'refutation.json';

/** The file, inside the run directory, in which the run writes its recommended dispositions. */
export const RECOMMENDATIONS_FILE = 'recommendations.json';

/** The file, inside the run directory, in which the reviewer writes the dispositions. */
export const DISPOSITIONS_FILE = 'dispositions.json';

/** The client-facing text of each reported finding, which the run writes once the reviewer approves it. */
export const FINDING_TEXTS_FILE = 'finding-texts.json';

/** The file, inside the run directory, in which the run writes its stage 6 judgments. */
export const REPORT_NOTES_FILE = 'report-notes.json';

/** The file, inside the run directory, into which `report` renders the report unless `--out` names another. */
export const REPORT_FILE = 'report.md';

/** The file, inside the run directory, into which `report` writes the SARIF log of the report's final findings. */
export const SARIF_FILE = 'report.sarif';

/** The files, inside the run directory, into which `report` writes the deliverable and its PDF. */
export const DELIVERABLE_HTML_FILE = 'deliverable.html';

export const DELIVERABLE_PDF_FILE = 'deliverable.pdf';

/** The directory in the run directory into which `check-deliverable` writes its result and the deliverable's text. */
export const DELIVERABLE_REVIEW_DIR = 'deliverable-review';

export const DELIVERABLE_CHECK_FILE = `${DELIVERABLE_REVIEW_DIR}/check.json`;

/** The list of the engagement's notes, one absolute path per line, that the agent writes for the deliverable reviewer. */
export const DELIVERABLE_NOTES_FILE = `${DELIVERABLE_REVIEW_DIR}/notes.txt`;

/** The deliverable reviewer's report. */
export const DELIVERABLE_REVIEW_FILE = `${DELIVERABLE_REVIEW_DIR}/review.json`;

export const DELIVERABLE_TEXT_FILE = `${DELIVERABLE_REVIEW_DIR}/text.md`;

/** The files, inside the run directory, into which `queue` writes the queue. */
export const QUEUE_FILE = 'queue.json';

export const QUEUE_HTML_FILE = 'queue.html';

export const QUEUE_MARKDOWN_FILE = 'queue.md';

/** The directory, inside the run directory, that holds the challengers' inputs and outputs. */
export const CHALLENGES_DIR = 'challenges';

/** The directory, inside the run directory, that holds the reading-guide agents' inputs and outputs. */
export const READING_GUIDES_DIR = 'reading-guides';

/** The file, inside the run directory, in which `add` keeps every finding that the reviewer added. */
export const ADDED_FILE = 'added.json';

/** The directory, inside the run directory, that holds each round of additions with its refuter's input and output. */
export const ADDITIONS_DIR = 'additions';
