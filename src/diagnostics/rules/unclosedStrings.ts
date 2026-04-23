import * as vscode from 'vscode';
import { Token, TokenKind } from '../../parser/tokenizer';
import { SymbolTable } from '../../parser/symbolTable';

export function checkUnclosedStrings(_text: string, tokens: Token[], _symbolTable: SymbolTable): vscode.Diagnostic[] {
    const diags: vscode.Diagnostic[] = [];
    for (const token of tokens) {
        if (token.kind === TokenKind.StringLiteral && !token.text.endsWith('"')) {
            const range = new vscode.Range(token.line, token.col, token.line, token.col + token.length);
            const diag = new vscode.Diagnostic(range, 'Unclosed string literal', vscode.DiagnosticSeverity.Error);
            diag.source = 'p4-lint';
            diag.code = 'P4003';
            diags.push(diag);
        }
    }
    return diags;
}
