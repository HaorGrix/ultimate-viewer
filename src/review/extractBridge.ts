import * as vscode from 'vscode';
import type { DescribeOutcome, ExtractKind, ExtractLimits, ExtractOutcome, ExtractSettingsSnapshot } from '../extract';
import { readExtractSettings } from '../extract/vscodeSettings';
import { type ExtractPort, REVIEW_EXTRACT_LIMITS } from './compare';

interface ServiceLike {
    extract(input: Uint8Array, selector: Record<string, never>, call: { name: string; kind: ExtractKind; limits: Partial<ExtractLimits> }): Promise<ExtractOutcome>;
    describe(input: Uint8Array, call: { name: string; kind: ExtractKind }): Promise<DescribeOutcome>;
    dispose(): Promise<void>;
}

type ServiceConstructor = new (options: { settings: () => ExtractSettingsSnapshot; workerPath: string }) => ServiceLike;

const UNAVAILABLE = 'Comparing this kind of file needs the desktop version of the editor.';

/**
 * The headless extraction core (worker threads) is built as its own bundle, dist/extract/index.js, and loaded at run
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
            const load = require as (id: string) => { ExtractService: ServiceConstructor };
            const Service = load(vscode.Uri.joinPath(dist, 'index.js').fsPath).ExtractService;
            this.service = new Service({ settings: readExtractSettings, workerPath: vscode.Uri.joinPath(dist, 'worker.js').fsPath });
        } catch (error) {
            this.failure = error instanceof Error ? error.message : String(error);
            this.onProblem(`The extraction service could not start: ${this.failure}`);
        }
        return this.service;
    }

    async text(bytes: Uint8Array, name: string, kind: ExtractKind): Promise<ExtractOutcome> {
        const service = this.start();
        if (!service) return { ok: false, error: { code: 'unsupported', message: this.failure ?? UNAVAILABLE } };
        return service.extract(bytes, {}, { name, kind, limits: REVIEW_EXTRACT_LIMITS });
    }

    async describe(bytes: Uint8Array, name: string, kind: ExtractKind): Promise<DescribeOutcome> {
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
