import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync, existsSync, statSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { type BuildPlan, type FoundEngine, buildPlan } from './engine';
import type { LatexDiagnostic } from './diagnostics';
import { mergeDiagnostics, parseTectonicOutput, parseTexLog } from './logParser';

export interface BuildResult {
    readonly ok: boolean;
    readonly engine: FoundEngine['id'];
    readonly pdf: string | undefined;
    readonly synctex: string | undefined;
    readonly outDir: string;
    readonly diagnostics: readonly LatexDiagnostic[];
    readonly output: string;
    readonly durationMs: number;
    readonly cancelled: boolean;
    readonly timedOut: boolean;
}

export interface BuildOptions {
    readonly engine: FoundEngine;
    readonly mainFile: string;
    readonly outDir: string;
    readonly timeoutMs: number;
    readonly signal?: AbortSignal;
    readonly onOutput?: (chunk: string) => void;
}

/** Cap on remembered engine output so a runaway log cannot use unbounded memory. */
const MAX_OUTPUT = 2_000_000;

/** Runs one build. Never throws for a TeX failure: the result says what happened. Throws only if the engine cannot be started. */
export async function runBuild(options: BuildOptions): Promise<BuildResult> {
    const { engine, mainFile, outDir } = options;
    mkdirSync(outDir, { recursive: true });
    const plan: BuildPlan = buildPlan(engine, basename(mainFile), outDir);
    const started = Date.now();
    const { code, output, cancelled, timedOut } = await execute(plan, dirname(mainFile), options);
    const stem = basename(mainFile).replace(/\.tex$/i, '');
    const pdf = join(outDir, `${stem}.pdf`);
    const synctexGz = join(outDir, `${stem}.synctex.gz`);
    const logPath = join(outDir, `${stem}.log`);
    const fromLog = existsSync(logPath) ? parseTexLog(readFileSync(logPath, 'utf8'), basename(mainFile)) : [];
    const fromOutput = engine.id === 'tectonic' ? parseTectonicOutput(output) : [];
    const diagnostics = mergeDiagnostics(fromLog, fromOutput);
    const hasPdf = existsSync(pdf) && statSync(pdf).mtimeMs >= started - 1000;
    const failed = code !== 0 || diagnostics.some((d) => d.severity === 'error');
    if (failed && diagnostics.every((d) => d.severity !== 'error') && !cancelled) {
        diagnostics.push({ severity: 'error', message: `The ${engine.id} build stopped (exit code ${code}). See the FileGrix log.`, file: basename(mainFile), line: 0, endLine: 0 });
    }
    return {
        ok: !failed && hasPdf,
        engine: engine.id,
        pdf: hasPdf ? pdf : undefined,
        synctex: existsSync(synctexGz) ? synctexGz : undefined,
        outDir,
        diagnostics,
        output,
        durationMs: Date.now() - started,
        cancelled,
        timedOut,
    };
}

interface Executed { code: number; output: string; cancelled: boolean; timedOut: boolean }

function execute(plan: BuildPlan, cwd: string, options: BuildOptions): Promise<Executed> {
    return new Promise((resolve, reject) => {
        const child = spawn(plan.command, [...plan.args], { cwd, shell: false, windowsHide: true, detached: process.platform !== 'win32', env: { ...process.env, TEXMFOUTPUT: plan.outDir } });
        let output = '';
        let timedOut = false;
        let cancelled = false;
        const collect = (data: Buffer): void => {
            const text = data.toString('utf8');
            if (output.length >= MAX_OUTPUT) return;
            output += text;
            options.onOutput?.(text);
        };
        child.stdout.on('data', collect);
        child.stderr.on('data', collect);
        const signalTree = (signal: NodeJS.Signals): void => {
            if (child.pid === undefined) return;
            if (process.platform === 'win32') { spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { shell: false, windowsHide: true, stdio: 'ignore' }).on('error', () => child.kill(signal)); return; }
            try { process.kill(-child.pid, signal); } catch { child.kill(signal); }
        };
        const kill = (): void => { signalTree('SIGTERM'); setTimeout(() => signalTree('SIGKILL'), 3000).unref(); };
        const timer = setTimeout(() => { timedOut = true; kill(); }, options.timeoutMs);
        const onAbort = (): void => { cancelled = true; kill(); };
        options.signal?.addEventListener('abort', onAbort, { once: true });
        child.on('error', (error) => { clearTimeout(timer); reject(error); });
        child.on('close', (code) => {
            clearTimeout(timer);
            options.signal?.removeEventListener('abort', onAbort);
            resolve({ code: code ?? -1, output, cancelled, timedOut });
        });
    });
}
