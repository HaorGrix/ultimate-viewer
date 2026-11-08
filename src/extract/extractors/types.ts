import type { Ctx } from '../context';

/** One extractor per format family. `describe` fills structure and metadata only; `read` also writes text to `ctx.sink`. */
export interface Extractor {
    describe(ctx: Ctx): Promise<void>;
    read(ctx: Ctx): Promise<void>;
}
