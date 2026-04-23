import * as vscode from 'vscode';
import { Token } from '../../parser/tokenizer';
import { SymbolTable } from '../../parser/symbolTable';
import { matchBrackets } from '../../parser/blockMatcher';

export function checkBrackets(_text: string, tokens: Token[], _symbolTable: SymbolTable): vscode.Diagnostic[] {
    const errors = matchBrackets(tokens);
    return errors.map(e => {
        const range = new vscode.Range(e.line, e.col, e.line, e.col + e.length);
        const diag = new vscode.Diagnostic(range, e.message, vscode.DiagnosticSeverity.Error);
        diag.source = 'p4-lint';
        diag.code = 'P4001';
        return diag;
    });
}
