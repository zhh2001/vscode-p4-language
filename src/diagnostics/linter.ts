import * as vscode from 'vscode';
import { tokenize, Token } from '../parser/tokenizer';
import { buildSymbolTable, SymbolTable } from '../parser/symbolTable';
import { checkBrackets } from './rules/brackets';
import { checkUnclosedComments } from './rules/unclosedComments';
import { checkUnclosedStrings } from './rules/unclosedStrings';
import { checkMissingSemicolons } from './rules/missingSemicolons';
import { checkLiterals } from './rules/literalRules';
import { checkTodoComments } from './rules/todoComments';
import { checkParserStates } from './rules/parserStates';
import { checkTableRules } from './rules/tableRules';
import { checkHeaderRules } from './rules/headerRules';
import { checkActionRules } from './rules/actionRules';
import { checkUnusedSymbols } from './rules/unusedSymbols';

type RuleFn = (text: string, tokens: Token[], symbolTable: SymbolTable) => vscode.Diagnostic[];

interface RuleEntry {
    id: string;
    fn: RuleFn;
    level: 'basic' | 'full';
}

const RULES: RuleEntry[] = [
    { id: 'brackets', fn: checkBrackets, level: 'basic' },
    { id: 'unclosedComments', fn: checkUnclosedComments, level: 'basic' },
    { id: 'unclosedStrings', fn: checkUnclosedStrings, level: 'basic' },
    { id: 'missingSemicolons', fn: checkMissingSemicolons, level: 'basic' },
    { id: 'literalRules', fn: checkLiterals, level: 'basic' },
    { id: 'todoComments', fn: checkTodoComments, level: 'basic' },
    { id: 'parserStates', fn: checkParserStates, level: 'full' },
    { id: 'tableRules', fn: checkTableRules, level: 'full' },
    { id: 'headerRules', fn: checkHeaderRules, level: 'full' },
    { id: 'actionRules', fn: checkActionRules, level: 'full' },
    { id: 'unusedSymbols', fn: checkUnusedSymbols, level: 'full' },
];

export class Linter implements vscode.Disposable {
    private readonly diagnostics: vscode.DiagnosticCollection;
    private readonly disposables: vscode.Disposable[] = [];
    private debounceTimer: ReturnType<typeof setTimeout> | undefined;

    constructor(diagnostics: vscode.DiagnosticCollection) {
        this.diagnostics = diagnostics;

        this.disposables.push(
            vscode.workspace.onDidOpenTextDocument(doc => this.onDocEvent(doc)),
            vscode.workspace.onDidSaveTextDocument(doc => this.onDocEvent(doc)),
            vscode.workspace.onDidChangeTextDocument(e => this.onChangeEvent(e)),
            vscode.workspace.onDidCloseTextDocument(doc => this.diagnostics.delete(doc.uri)),
        );
    }

    private onDocEvent(doc: vscode.TextDocument): void {
        if (doc.languageId === 'p4') {
            this.lintDocument(doc);
        }
    }

    private onChangeEvent(e: vscode.TextDocumentChangeEvent): void {
        if (e.document.languageId !== 'p4') return;
        if (this.debounceTimer) clearTimeout(this.debounceTimer);
        this.debounceTimer = setTimeout(() => this.lintDocument(e.document), 500);
    }

    public lintDocument(doc: vscode.TextDocument): void {
        const config = vscode.workspace.getConfiguration('p4');
        const level = config.get<string>('lint.level', 'full');
        if (level === 'off') {
            this.diagnostics.delete(doc.uri);
            return;
        }

        const disabledRules = new Set(config.get<string[]>('lint.disabledRules', []));
        const text = doc.getText();
        const tokens = tokenize(text);
        const symbolTable = buildSymbolTable(tokens);

        const allDiags: vscode.Diagnostic[] = [];

        for (const rule of RULES) {
            if (level === 'basic' && rule.level === 'full') continue;
            try {
                const diags = rule.fn(text, tokens, symbolTable);
                for (const d of diags) {
                    if (d.code && typeof d.code === 'string' && disabledRules.has(d.code)) continue;
                    allDiags.push(d);
                }
            } catch {
                // rule failure should not break other rules
            }
        }

        this.diagnostics.set(doc.uri, allDiags);
    }

    dispose(): void {
        if (this.debounceTimer) clearTimeout(this.debounceTimer);
        for (const d of this.disposables) d.dispose();
    }
}
