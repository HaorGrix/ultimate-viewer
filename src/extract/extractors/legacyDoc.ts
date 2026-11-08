import { isOle } from '../detect';
import { ExtractFault } from '../errors';
import { hasEncryptionStream } from './officePackage';
import type { Ctx } from '../context';
import type { Extractor } from './types';

function refuse(ctx: Ctx): never {
    if (isOle(ctx.bytes) && hasEncryptionStream(ctx.bytes)) throw new ExtractFault('password-required', 'The document is protected by a password. Passwords are never tried.');
    throw new ExtractFault('unsupported', 'Legacy binary Word (.doc) files are not read: there is no safe text reader for the OLE format yet. Save the file as .docx, .odt or .rtf and open that instead.');
}

export const legacyDocExtractor: Extractor = {
    async describe(ctx) { refuse(ctx); },
    async read(ctx) { refuse(ctx); },
};
