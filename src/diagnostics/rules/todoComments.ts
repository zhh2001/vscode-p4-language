import * as vscode from 'vscode';
import { Token, TokenKind } from '../../parser/tokenizer';
import { SymbolTable } from '../../parser/symbolTable';

const TODO_RE = /\b(TODO|FIXME|XXX|HACK)\b/g;

export function checkTodoComments(_text: string, tokens: Token[], _symbolTable: SymbolTable): vscode.Diagnostic[] {
    const diags: vscode.Diagnostic[] = [];

    for (const token of tokens) {
        if (token.kind !== TokenKind.LineComment && token.kind !== TokenKind.BlockComment) continue;

        let match: RegExpExecArray | null;
        TODO_RE.lastIndex = 0;
        while ((match = TODO_RE.exec(token.text)) !== null) {
            let offsetInToken = match.index;
            let line = token.line;
            let col = token.col;
            for (let i = 0; i < offsetInToken; i++) {
                if (token.text[i] === '\n') {
                    line++;
                    col = 0;
                } else {
                    col++;
                }
            }
            const range = new vscode.Range(line, col, line, col + match[0].length);
            const diag = new vscode.Diagnostic(range, `${match[0]} comment found`, vscode.DiagnosticSeverity.Information);
            diag.source = 'p4-lint';
            diag.code = 'P4007';
            diags.push(diag);
        }
    }

    return diags;
}
