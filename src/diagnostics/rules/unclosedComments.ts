import * as vscode from 'vscode';
import { Token, TokenKind } from '../../parser/tokenizer';
import { SymbolTable } from '../../parser/symbolTable';

export function checkUnclosedComments(_text: string, tokens: Token[], _symbolTable: SymbolTable): vscode.Diagnostic[] {
    const diags: vscode.Diagnostic[] = [];
    for (const token of tokens) {
        if (token.kind === TokenKind.BlockComment && !token.text.endsWith('*/')) {
            const range = new vscode.Range(token.line, token.col, token.line, token.col + 2);
            const diag = new vscode.Diagnostic(range, 'Unclosed block comment', vscode.DiagnosticSeverity.Error);
            diag.source = 'p4-lint';
            diag.code = 'P4002';
            diags.push(diag);
        }
    }
    return diags;
}
