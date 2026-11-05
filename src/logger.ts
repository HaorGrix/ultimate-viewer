import * as vscode from 'vscode';

export class Logger implements vscode.Disposable {
    private readonly channel = vscode.window.createOutputChannel('Ultimate Viewer');

    info(message: string): void {
        this.write('INFO', message);
    }

    warn(message: string): void {
        this.write('WARN', message);
    }

    error(message: string, error?: unknown): void {
        const detail = error instanceof Error ? ` ${error.message}` : error === undefined ? '' : ` ${String(error)}`;
        this.write('ERROR', message + detail);
    }

    show(): void {
        this.channel.show(true);
    }

    dispose(): void {
        this.channel.dispose();
    }

    private write(level: string, message: string): void {
        const line = `${new Date().toISOString()} ${level} ${message}`;
        this.channel.appendLine(line);
        if (typeof process !== 'undefined' && process.env.ULTIMATE_VIEWER_DEBUG) console.log(`[ultimate-viewer] ${line}`);
    }
}
