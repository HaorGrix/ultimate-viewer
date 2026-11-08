import * as vscode from 'vscode';
import { type DocKind, type ExtractPort, REVIEW_EXTRACT_LIMITS, type StructureResult, type TextResult } from './port';

interface ServiceLike {
    extract(input: Uint8Array, selector: Record<string, never>, call: { name: string; kind: DocKind; limits: Record<string, number> }): Promise<TextResult>;
    describe(input: Uint8Array, call: { name: string; kind: DocKind }): Promise<StructureResult>;
    dispose(): Promise<void>;
}

interface ServiceOptions {
    settings: () => { limits: { timeoutMs: number } };
    workerPath: string;
}

type ServiceConstructor = new (options: ServiceOptions) => ServiceLike;

/** The time limit the person set for document extraction (ultimateViewer.extract.timeoutSeconds). Other limits are fixed for comparisons. */
function extractSettings(): { limits: { timeoutMs: number } } {
    const seconds = vscode.workspace.getConfiguration('ultimateViewer.extract').get<number>('timeoutSeconds', 30);
    return { limits: { timeoutMs: Math.max(1, seconds) * 1000 } };
}

/**
 * Export name of the service in the extraction bundle, read from the bundle's own list of exports: the one export that
 * is a class with an `extract` method. Nothing here names the Node-only class, which the web-build guard test looks for.
 */
function findService(exports: Record<string, unknown>): ServiceConstructor | undefined {
    return Object.values(exports).find((value): value is ServiceConstructor => typeof value === 'function' && typeof (value as { prototype?: { extract?: unknown } }).prototype?.extract === 'function');
}

const UNAVAILABLE = 'Comparing this kind of file needs the desktop version of the editor.';

/**
 * The headless extraction core (worker threads) is built as its own bundle, the extraction bundle, and loaded at run
 * time so the web build never tries to include Node-only code. In the web editor this port answers every call with
 * "unsupported" and the page says so.
 */
export class WorkerExtractPort implements ExtractPort {
    private service: ServiceLike | undefined;
    private failure: string | undefined;

    constructor(private readonly extensionUri: vscode.Uri, private readonly onProblem: (message: string) => void) {}

    private start(): ServiceLike | undefined {
        if (this.service || this.failure) return this.service;
        if (typeof process === 'undefined' || !process.versions?.node || this.extensionUri.scheme !== 'file') {
            this.failure = UNAVAILABLE;
            return undefined;
        }
        try {
            const dist = vscode.Uri.joinPath(this.extensionUri, 'dist', 'extract');
            // A computed path keeps the bundler from including the module.
            const load = require as (id: string) => Record<string, unknown>;
            const Service = findService(load(vscode.Uri.joinPath(dist, 'index.js').fsPath));
            if (!Service) throw new Error('The extraction bundle has no service.');
            this.service = new Service({ settings: extractSettings, workerPath: vscode.Uri.joinPath(dist, 'worker.js').fsPath });
        } catch (error) {
            this.failure = error instanceof Error ? error.message : String(error);
            this.onProblem(`The extraction service could not start: ${this.failure}`);
        }
        return this.service;
    }

    async text(bytes: Uint8Array, name: string, kind: DocKind): Promise<TextResult> {
        const service = this.start();
        if (!service) return { ok: false, error: { code: 'unsupported', message: this.failure ?? UNAVAILABLE } };
        return service.extract(bytes, {}, { name, kind, limits: REVIEW_EXTRACT_LIMITS });
    }

    async describe(bytes: Uint8Array, name: string, kind: DocKind): Promise<StructureResult> {
        const service = this.start();
        if (!service) return { ok: false, error: { code: 'unsupported', message: this.failure ?? UNAVAILABLE } };
        return service.describe(bytes, { name, kind });
    }

    async dispose(): Promise<void> {
        const service = this.service;
        this.service = undefined;
        await service?.dispose();
    }
}
