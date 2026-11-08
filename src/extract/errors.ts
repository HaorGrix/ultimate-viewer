import type { ExtractError, ExtractErrorCode } from './types';

/** The one exception type extractors throw. The service layer converts it to a typed `ExtractFailure`; nothing else escapes. */
export class ExtractFault extends Error {
    readonly code: ExtractErrorCode;

    constructor(code: ExtractErrorCode, message: string) {
        super(message);
        this.name = 'ExtractFault';
        this.code = code;
    }

    toError(): ExtractError {
        return { code: this.code, message: this.message };
    }
}

/** Turns anything thrown by an extractor or a library into a typed error without leaking stack traces or paths. */
export function toExtractError(e: unknown): ExtractError {
    if (e instanceof ExtractFault) return e.toError();
    const message = e instanceof Error ? e.message : String(e);
    if (e instanceof RangeError && /memory|allocation|array length|buffer/i.test(message)) {
        return { code: 'too-large', message: 'The document needs more memory than the extractor allows.' };
    }
    const first = message.split('\n')[0].slice(0, 300);
    return { code: 'corrupt', message: `The document could not be read: ${first}` };
}
