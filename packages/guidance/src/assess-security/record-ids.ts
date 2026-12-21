/** The IDs that a run's records give to themselves, to the run's observations, and to the chain's findings. */
import { z } from 'zod';

/** A record's ID within its run: `r-{n}`, counted from 1 in the order of `records.jsonl`. */
export const RecordIdSchema = z.string().regex(/^r-[1-9]\d*$/, 'expected r- followed by a number');

/** A finding's ID, unique across the chain: `M` followed by two or more digits. */
export const FindingIdSchema = z.string().regex(/^M\d{2,}$/, 'expected M followed by two or more digits');

/** An observation's ID, unique within its run: `O` followed by two or more digits. */
export const ObservationIdSchema = z.string().regex(/^O\d{2,}$/, 'expected O followed by two or more digits');
