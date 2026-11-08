import * as vscode from 'vscode';

/** The part of the built-in Git extension's API (version 1) this feature uses. */
interface GitRepository {
    readonly rootUri: vscode.Uri;
    show?(ref: string, path: string): Promise<string>;
    buffer?(ref: string, path: string): Promise<Uint8Array>;
}

interface GitApi {
    getRepository(uri: vscode.Uri): GitRepository | null;
}

interface GitExtension {
    getAPI(version: 1): GitApi;
}

/** How long Git may take before the baseline is reported as unavailable. */
const GIT_TIMEOUT_MS = 4000;

/** Reads the version of a file at HEAD from the built-in Git extension. Any problem means "not available", never an error for the person. */
export class GitBaseline {
    constructor(private readonly onProblem: (message: string) => void) {}

    private async api(): Promise<GitApi | undefined> {
        const extension = vscode.extensions.getExtension<GitExtension>('vscode.git');
        if (!extension) return undefined;
        const exports = extension.isActive ? extension.exports : await extension.activate();
        return typeof exports?.getAPI === 'function' ? exports.getAPI(1) : undefined;
    }

    /** The bytes of the file at HEAD, or undefined when the file is not in a repository, is not tracked, or Git is absent. */
    async headBytes(uri: vscode.Uri): Promise<Uint8Array | undefined> {
        if (uri.scheme !== 'file') return undefined;
        try {
            const read = (async (): Promise<Uint8Array | undefined> => {
                const api = await this.api();
                const repository = api?.getRepository(uri);
                if (!repository) return undefined;
                if (typeof repository.buffer === 'function') return new Uint8Array(await repository.buffer('HEAD', uri.fsPath));
                if (typeof repository.show === 'function') return new TextEncoder().encode(await repository.show('HEAD', uri.fsPath));
                return undefined;
            })();
            let timer: ReturnType<typeof setTimeout> | undefined;
            const timeout = new Promise<undefined>((resolve) => {
                timer = setTimeout(() => resolve(undefined), GIT_TIMEOUT_MS);
            });
            try {
                return await Promise.race([read, timeout]);
            } finally {
                clearTimeout(timer);
                read.catch(() => undefined);
            }
        } catch (error) {
            // An untracked file or a repository without commits makes Git fail. That only means no Git baseline.
            this.onProblem(`Git baseline unavailable for ${uri.path.split('/').pop() ?? uri.path}: ${error instanceof Error ? error.message : String(error)}`);
            return undefined;
        }
    }
}
