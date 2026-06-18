import * as vscode from 'vscode';
import { UltimateViewerProvider } from './viewerProvider';

export function activate(context: vscode.ExtensionContext) {
    console.log('Ultimate Viewer extension is now active!');
    context.subscriptions.push(UltimateViewerProvider.register(context));
}

export function deactivate() {}
