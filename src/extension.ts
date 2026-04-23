import * as vscode from 'vscode';
import { Linter } from './diagnostics/linter';
import { P4DocumentSymbolProvider } from './providers/symbolProvider';
import { P4FoldingRangeProvider } from './providers/foldingProvider';
import { P4cIntegration } from './diagnostics/p4cIntegration';

const P4_SELECTOR: vscode.DocumentSelector = [
    { language: 'p4', scheme: 'file' },
    { language: 'p4', scheme: 'untitled' },
];

let linter: Linter | undefined;
let p4cIntegration: P4cIntegration | undefined;

export function activate(context: vscode.ExtensionContext): void {
    const lintDiagnostics = vscode.languages.createDiagnosticCollection('p4-lint');
    context.subscriptions.push(lintDiagnostics);

    linter = new Linter(lintDiagnostics);
    context.subscriptions.push(linter);

    context.subscriptions.push(
        vscode.languages.registerDocumentSymbolProvider(P4_SELECTOR, new P4DocumentSymbolProvider())
    );
    context.subscriptions.push(
        vscode.languages.registerFoldingRangeProvider(P4_SELECTOR, new P4FoldingRangeProvider())
    );

    const p4cDiagnostics = vscode.languages.createDiagnosticCollection('p4c');
    context.subscriptions.push(p4cDiagnostics);

    p4cIntegration = new P4cIntegration(p4cDiagnostics);
    context.subscriptions.push(p4cIntegration);

    if (vscode.window.activeTextEditor?.document.languageId === 'p4') {
        linter.lintDocument(vscode.window.activeTextEditor.document);
    }
}

export function deactivate(): void {
    linter = undefined;
    p4cIntegration = undefined;
}
