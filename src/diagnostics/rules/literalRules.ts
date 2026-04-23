import * as vscode from 'vscode';
import { Token, TokenKind } from '../../parser/tokenizer';
import { SymbolTable } from '../../parser/symbolTable';

const SIZED_RE = /^(\d+)([ws])(0x[0-9a-fA-F_]+|0b[01_]+|0o[0-7_]+|0d[0-9_]+|[0-9_]+)$/;

function parseValue(valueStr: string, signed: boolean): { value: bigint; valid: boolean } {
    const clean = valueStr.replace(/_/g, '');
    try {
        let value: bigint;
        if (clean.startsWith('0x') || clean.startsWith('0X')) {
            value = BigInt('0x' + clean.substring(2));
        } else if (clean.startsWith('0b') || clean.startsWith('0B')) {
            value = BigInt('0b' + clean.substring(2));
        } else if (clean.startsWith('0o') || clean.startsWith('0O')) {
            value = BigInt('0o' + clean.substring(2));
        } else if (clean.startsWith('0d') || clean.startsWith('0D')) {
            value = BigInt(clean.substring(2));
        } else {
            value = BigInt(clean);
        }
        if (!signed && value < 0n) return { value, valid: false };
        return { value, valid: true };
    } catch {
        return { value: 0n, valid: false };
    }
}

export function checkLiterals(_text: string, tokens: Token[], _symbolTable: SymbolTable): vscode.Diagnostic[] {
    const diags: vscode.Diagnostic[] = [];

    for (const token of tokens) {
        if (token.kind !== TokenKind.SizedLiteral) continue;

        const m = token.text.match(SIZED_RE);
        if (!m) continue;

        const width = parseInt(m[1], 10);
        const signed = m[2] === 's';
        const valueStr = m[3];

        if (width === 0) {
            const range = new vscode.Range(token.line, token.col, token.line, token.col + token.length);
            const diag = new vscode.Diagnostic(range, `Width 0 in sized literal '${token.text}'`, vscode.DiagnosticSeverity.Error);
            diag.source = 'p4-lint';
            diag.code = 'P4502';
            diags.push(diag);
            continue;
        }

        const { value, valid } = parseValue(valueStr, signed);
        if (!valid) continue;

        if (signed) {
            const min = -(1n << BigInt(width - 1));
            const max = (1n << BigInt(width - 1)) - 1n;
            if (value < min || value > max) {
                const range = new vscode.Range(token.line, token.col, token.line, token.col + token.length);
                const diag = new vscode.Diagnostic(range,
                    `Value ${value} exceeds ${width}-bit signed range [${min}, ${max}]`,
                    vscode.DiagnosticSeverity.Error);
                diag.source = 'p4-lint';
                diag.code = 'P4501';
                diags.push(diag);
            }
        } else {
            const max = (1n << BigInt(width)) - 1n;
            if (value > max) {
                const range = new vscode.Range(token.line, token.col, token.line, token.col + token.length);
                const diag = new vscode.Diagnostic(range,
                    `Value ${value} exceeds ${width}-bit unsigned max ${max}`,
                    vscode.DiagnosticSeverity.Error);
                diag.source = 'p4-lint';
                diag.code = 'P4501';
                diags.push(diag);
            }
        }
    }

    return diags;
}
