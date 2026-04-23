import * as vscode from 'vscode';
import { execFile } from 'child_process';

const P4C_DIAG_RE = /^(.+?):(\d+):(\d+):\s*(error|warning|info):\s*(.+)$/;

export class P4cIntegration implements vscode.Disposable {
    private readonly diagnostics: vscode.DiagnosticCollection;
    private readonly disposables: vscode.Disposable[] = [];
    private readonly outputChannel: vscode.OutputChannel;
    private runningProcess: ReturnType<typeof execFile> | undefined;

    constructor(diagnostics: vscode.DiagnosticCollection) {
        this.diagnostics = diagnostics;
        this.outputChannel = vscode.window.createOutputChannel('P4 Language');

        this.disposables.push(
            vscode.workspace.onDidSaveTextDocument(doc => this.onSave(doc)),
        );

        this.detectCompiler();
    }

    private detectCompiler(): void {
        const config = vscode.workspace.getConfiguration('p4');
        const compilerPath = config.get<string>('compilerPath', 'p4c');

        execFile(compilerPath, ['--version'], { timeout: 5000 }, (err, stdout, stderr) => {
            if (err) {
                this.outputChannel.appendLine(`p4c not found at '${compilerPath}'. Compiler diagnostics disabled.`);
                this.outputChannel.appendLine('Install p4c or set p4.compilerPath to enable compiler integration.');
            } else {
                const version = (stdout || stderr).trim().split('\n')[0];
                this.outputChannel.appendLine(`p4c detected: ${version}`);
            }
        });
    }

    private onSave(doc: vscode.TextDocument): void {
        if (doc.languageId !== 'p4') return;

        const config = vscode.workspace.getConfiguration('p4');
        if (!config.get<boolean>('enableCompilerDiagnostics', true)) return;

        this.runCompiler(doc);
    }

    private runCompiler(doc: vscode.TextDocument): void {
        if (this.runningProcess) {
            this.runningProcess.kill();
            this.runningProcess = undefined;
        }

        const config = vscode.workspace.getConfiguration('p4');
        const compilerPath = config.get<string>('compilerPath', 'p4c');
        const extraArgs = config.get<string[]>('compilerArgs', ['--parse-only']);
        const target = config.get<string>('target', 'v1model');
        const timeout = config.get<number>('compilerTimeout', 10000);

        const filePath = doc.uri.fsPath;
        const std = filePath.endsWith('.p4_14') ? 'p4-14' : 'p4-16';

        const args = [
            `--std`, std,
            ...extraArgs,
            filePath,
        ];

        this.outputChannel.appendLine(`Running: ${compilerPath} ${args.join(' ')}`);

        this.runningProcess = execFile(compilerPath, args, { timeout }, (err, _stdout, stderr) => {
            this.runningProcess = undefined;

            if (err && (err as NodeJS.ErrnoException).code === 'ENOENT') {
                return;
            }

            const diags = this.parseOutput(stderr || '', filePath);
            this.diagnostics.set(doc.uri, diags);

            if (diags.length === 0 && !err) {
                this.outputChannel.appendLine('p4c: no errors');
            } else {
                this.outputChannel.appendLine(`p4c: ${diags.length} diagnostic(s)`);
            }
        });
    }

    private parseOutput(output: string, currentFile: string): vscode.Diagnostic[] {
        const diags: vscode.Diagnostic[] = [];
        const lines = output.split('\n');

        for (const line of lines) {
            const m = line.match(P4C_DIAG_RE);
            if (!m) continue;

            const [, file, lineStr, colStr, severity, message] = m;

            if (!this.isSameFile(file, currentFile)) continue;

            const lineNum = Math.max(0, parseInt(lineStr, 10) - 1);
            const colNum = Math.max(0, parseInt(colStr, 10) - 1);

            const range = new vscode.Range(lineNum, colNum, lineNum, colNum + 1);

            let sev: vscode.DiagnosticSeverity;
            switch (severity) {
                case 'error': sev = vscode.DiagnosticSeverity.Error; break;
                case 'warning': sev = vscode.DiagnosticSeverity.Warning; break;
                default: sev = vscode.DiagnosticSeverity.Information; break;
            }

            const diag = new vscode.Diagnostic(range, message, sev);
            diag.source = 'p4c';
            diags.push(diag);
        }

        return diags;
    }

    private isSameFile(a: string, b: string): boolean {
        const normalize = (p: string) => p.replace(/\\/g, '/').replace(/\/+$/, '');
        return normalize(a) === normalize(b);
    }

    dispose(): void {
        if (this.runningProcess) {
            this.runningProcess.kill();
        }
        this.outputChannel.dispose();
        for (const d of this.disposables) d.dispose();
    }
}
