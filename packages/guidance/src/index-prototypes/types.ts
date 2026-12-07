/** One registration of a prototype; a re-registered slug adds an entry with the next version. */
export interface ManifestEntry {
  slug: string;
  /** The prototype's number in the set, shared by every version of its slug. */
  number: number;
  version: number;
  /** ISO-8601 UTC timestamp of the registration. */
  registeredAt: string;
  title: string;
  /** The published page's URL; `null` for a prototype that its set's target does not publish. */
  url: string | null;
  /** Path of the prototype's source file, as the caller gave it. */
  source: string | null;
  lens: string | null;
  inputs: string[];
  description: string | null;
  /** Labelled facts to compare across the set, in display order. */
  notes: Note[];
  /** Path of the stored screenshot, relative to the set directory. */
  shot: string | null;
}

/** The id that the next registration of a slug takes, resolved before the prototype is built. */
export interface PrototypeId {
  slug: string;
  number: number;
  version: number;
  /** `{number}.{version}`, the form in which the developer names a version. */
  id: string;
}

/** One labelled fact about a prototype. */
export interface Note {
  label: string;
  value: string;
}

/** What the prototypes of a set share, what the latest round changed, and what to try in each. */
export interface SetSummary {
  shared: string;
  /** What the latest round revised; `null` in the first round. */
  changes: string | null;
  try: string[];
}

/** The `manifest.json` of one prototype set. */
export interface Manifest {
  title: string;
  /** The publish target that the set's first registration recorded, such as `claude-artifact` or `local`. */
  target: string;
  /** The published index page's URL, once `record-index` has run. */
  indexUrl: string | null;
  summary: SetSummary | null;
  entries: ManifestEntry[];
}

/** Categorical error codes that the helper returns without an unexpected throw. */
export type IndexPrototypesErrorCode =
  | 'band-mismatch'
  | 'band-missing'
  | 'endpoint-unreachable'
  | 'invalid-args'
  | 'invalid-band-data'
  | 'invalid-manifest'
  | 'invalid-slug'
  | 'invalid-summary'
  | 'invalid-target'
  | 'invalid-url'
  | 'invalid-verdicts'
  | 'legacy-band'
  | 'manifest-not-found'
  | 'missing-body'
  | 'missing-set-title'
  | 'not-png'
  | 'number-conflict'
  | 'page-too-large'
  | 'screenshot-not-found'
  | 'source-not-found'
  | 'summary-not-found'
  | 'target-conflict'
  | 'title-mismatch'
  | 'verdicts-file-not-found';

/** The helper's stdout payload on a recoverable failure. */
export interface IndexPrototypesFailure {
  ok: false;
  error: IndexPrototypesErrorCode;
  message: string;
}

/** The stdout payload of a successful `register`. */
export interface RegisterSuccess {
  ok: true;
  command: 'register';
  manifestPath: string;
  entry: ManifestEntry;
}

/** The stdout payload of a successful `band`: the page into which the band was written. */
export interface BandSuccess {
  ok: true;
  command: 'band';
  page: string;
}

/** The stdout payload of a successful `band-data`: the band data embedded in the page. */
export interface BandDataSuccess {
  ok: true;
  command: 'band-data';
  data: unknown;
}

/** The stdout payload of `band-example`: a band data object that uses every field, and a skeleton of the hooks. */
export interface BandExampleSuccess {
  ok: true;
  command: 'band-example';
  data: unknown;
  hooks: string;
}

/** The stdout payload of `copy-probe`: the probe's source, for the Playwright MCP's `browser_evaluate`. */
export interface CopyProbeSuccess {
  ok: true;
  command: 'copy-probe';
  function: string;
}

/** The stdout payload of a successful `describe-set`. */
export interface DescribeSetSuccess {
  ok: true;
  command: 'describe-set';
  manifestPath: string;
  summary: SetSummary;
}

/** A page target that `probe-targets` probed. */
export interface ProbedTarget {
  id: string;
  url: string;
}

/** The stdout payload of a successful `probe-targets`: the targets closed for not answering, and those that answered. */
export interface ProbeTargetsSuccess {
  ok: true;
  command: 'probe-targets';
  closed: ProbedTarget[];
  answered: ProbedTarget[];
}

/** The stdout payload of a successful `record-index`. */
export interface RecordIndexSuccess {
  ok: true;
  command: 'record-index';
  manifestPath: string;
  indexUrl: string;
}

/** The stdout payload of a successful `resolve-ids`: one id per slug given, in the order given. */
export interface ResolveIdsSuccess {
  ok: true;
  command: 'resolve-ids';
  ids: PrototypeId[];
}

/** The stdout payload of a successful `record-verdicts`: the slugs recorded, and those not in the manifest. */
export interface RecordVerdictsSuccess {
  ok: true;
  command: 'record-verdicts';
  path: string;
  recorded: string[];
  stale: string[];
}

/** The stdout payload of a successful `render`. */
export interface RenderSuccess {
  ok: true;
  command: 'render';
  path: string;
  bytes: number;
  cards: number;
  title: string;
  indexUrl: string | null;
  /** Slugs whose recorded screenshot file is missing, rendered with the placeholder. */
  missingShots: string[];
  warning?: string;
}

/** The stdout payload of a successful `serve`: the URL of the running server and the set that it serves. */
export interface ServeSuccess {
  ok: true;
  command: 'serve';
  url: string;
  setDir: string;
}

/** One slug's verdict, as the index page saves it and the verdict file stores it. */
export interface Verdict {
  rejected: boolean;
  /** An integer of at least 1, or `null` when unranked. */
  rank: number | null;
  winner: boolean;
  /** ISO-8601 UTC timestamp of the verdict's last change. */
  updatedAt: string;
}

/** A prototype that a verdict report names, by its latest manifest entry. */
export interface VerdictItem {
  slug: string;
  id: string;
  title: string;
  rank: number | null;
}

/** The stdout payload of a successful `verdicts`. */
export interface VerdictsSuccess {
  ok: true;
  command: 'verdicts';
  /** True when no registered slug has a verdict. */
  undecided: boolean;
  winner: VerdictItem | null;
  /** The unrejected, ranked prototypes other than the winner, in ascending rank. */
  ranking: VerdictItem[];
  rejected: VerdictItem[];
  /** Slugs that have a verdict but are not in the manifest. */
  stale: string[];
}

/** The helper's full stdout payload: a discriminated union on `ok`. */
export type IndexPrototypesResult =
  | BandDataSuccess
  | BandExampleSuccess
  | BandSuccess
  | CopyProbeSuccess
  | DescribeSetSuccess
  | IndexPrototypesFailure
  | ProbeTargetsSuccess
  | RecordIndexSuccess
  | RecordVerdictsSuccess
  | RegisterSuccess
  | RenderSuccess
  | ResolveIdsSuccess
  | ServeSuccess
  | VerdictsSuccess;
