import { describe, expect, it } from 'vitest';
import { describeReadError, readErrorKind, type ReadErrorText } from '../src/readError';

const text: ReadErrorText = {
    missing: (n) => `missing ${n}`,
    denied: (n) => `denied ${n}`,
    folder: (n) => `folder ${n}`,
    busy: (n) => `busy ${n}`,
    offline: (n) => `offline ${n}`,
    tooBig: (n) => `big ${n}`,
    other: (n) => `other ${n}`,
};

describe('plain read errors', () => {
    it('names a deleted or renamed file without the system text or the path', () => {
        const error = Object.assign(new Error("ENOENT: no such file or directory, stat '/Users/a/b/x.md'"), { code: 'ENOENT' });
        expect(describeReadError(error, '/Users/a/b/x.md', text)).toBe('missing x.md');
    });

    it.each([
        ['EntryNotFound (FileSystemError): Error: ENOENT', 'missing'],
        ['EACCES: permission denied, open', 'denied'],
        ['NoPermissions (FileSystemError)', 'denied'],
        ['EISDIR: illegal operation on a directory, read', 'folder'],
        ['EBUSY: resource busy or locked', 'busy'],
        ['ETIMEDOUT', 'offline'],
        ['Array buffer allocation failed', 'tooBig'],
        ['something unexpected', 'other'],
    ])('classifies "%s" as %s', (message, kind) => {
        expect(readErrorKind(new Error(message))).toBe(kind);
    });

    it('handles values that are not errors', () => {
        expect(readErrorKind(undefined)).toBe('other');
        expect(readErrorKind('ENOENT')).toBe('other');
        expect(describeReadError(null, 'C:\\dir\\f.txt', text)).toBe('other f.txt');
    });
});
