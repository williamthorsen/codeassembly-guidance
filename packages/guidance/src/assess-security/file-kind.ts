import { closeSync, openSync, readSync } from 'node:fs';

/** Returns whether a file contains a NUL byte in its first 8 KiB. */
export function isBinary(file: string): boolean {
  const buffer = Buffer.alloc(8192);
  const descriptor = openSync(file, 'r');
  try {
    const read = readSync(descriptor, buffer, 0, buffer.length, 0);
    return buffer.subarray(0, read).includes(0);
  } finally {
    closeSync(descriptor);
  }
}
