import { updateRunRecord } from '../run-record.ts';
import { BRIEF_FILE } from './library-content.ts';

/** Records `brief` in the run record of `runDir`, as `init-run` does. */
export function recordBrief(runDir: string, brief: string = BRIEF_FILE): void {
  updateRunRecord(runDir, (record) => ({ ...record, brief }));
}
