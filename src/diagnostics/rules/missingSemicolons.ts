import * as vscode from 'vscode';
import { Token, TokenKind } from '../../parser/tokenizer';
import { SymbolTable } from '../../parser/symbolTable';

const BLOCK_ENDINGS = new Set(['}']);
const CONTROL_KEYWORDS = new Set(['if', 'else', 'switch', 'for']);
const NO_SEMI_KEYWORDS = new Set([
    'parser', 'control', 'action', 'table', 'state', 'apply',
    'header', 'header_union', 'struct', 'enum', 'extern', 'match_kind',
]);

export function checkMissingSemicolons(text: string, tokens: Token[], symbolTable: SymbolTable): vscode.Diagnostic[] {
    const diags: vscode.Diagnostic[] = [];
    const lines = text.split('\n');

    // Track parenthesis depth per line to skip multi-line call arguments
    const parenDepthAtLineEnd: number[] = new Array(lines.length).fill(0);
    let parenDepth = 0;
    for (const t of tokens) {
        if (t.kind === TokenKind.Punctuation) {
            if (t.text === '(') parenDepth++;
            else if (t.text === ')') parenDepth = Math.max(0, parenDepth - 1);
        }
        parenDepthAtLineEnd[t.line] = parenDepth;
    }

    // Collect line ranges of comma-separated blocks (enum, match_kind)
    const commaSepLines = new Set<number>();
    for (const sym of symbolTable.symbols) {
        if ((sym.kind === 'enum' || sym.kind === 'match_kind') && sym.blockStartIdx >= 0 && sym.blockEndIdx >= 0) {
            const startLine = tokens[sym.blockStartIdx].line;
            const endLine = tokens[sym.blockEndIdx].line;
            for (let l = startLine; l <= endLine; l++) {
                commaSepLines.add(l);
            }
        }
    }

    for (let lineIdx = 0; lineIdx < lines.length; lineIdx++) {
        const line = lines[lineIdx].trim();
        if (line === '' || line.startsWith('//') || line.startsWith('/*') || line.startsWith('*')) continue;
        if (line.startsWith('#')) continue;
        if (line.startsWith('@')) continue;
        if (line.endsWith(':') && !line.includes(';')) continue;
        if (line.endsWith('{') || line.endsWith('}') || line.endsWith('*/')) continue;
        if (line.endsWith(';') || line.endsWith(',')) continue;
        if (line.endsWith('(') || line.endsWith(')')) continue;

        if (parenDepthAtLineEnd[lineIdx] > 0) continue;
        if (commaSepLines.has(lineIdx)) continue;

        const lineTokens = tokens.filter(t => t.line === lineIdx &&
            t.kind !== TokenKind.Whitespace &&
            t.kind !== TokenKind.LineComment &&
            t.kind !== TokenKind.BlockComment);

        if (lineTokens.length === 0) continue;

        const firstToken = lineTokens[0];
        if (firstToken.kind === TokenKind.Keyword && (CONTROL_KEYWORDS.has(firstToken.text) || NO_SEMI_KEYWORDS.has(firstToken.text))) {
            continue;
        }
        if (firstToken.kind === TokenKind.Preprocessor || firstToken.kind === TokenKind.Annotation) continue;

        const lastToken = lineTokens[lineTokens.length - 1];
        if (lastToken.kind === TokenKind.Punctuation && BLOCK_ENDINGS.has(lastToken.text)) continue;

        const nextLineIdx = lineIdx + 1;
        if (nextLineIdx < lines.length) {
            const nextLine = lines[nextLineIdx].trim();
            if (nextLine.startsWith('{') || nextLine.startsWith('.') || nextLine === '') continue;
        }

        const endCol = lastToken.col + lastToken.length;
        const range = new vscode.Range(lineIdx, endCol, lineIdx, endCol);
        const diag = new vscode.Diagnostic(range, 'Missing semicolon', vscode.DiagnosticSeverity.Error);
        diag.source = 'p4-lint';
        diag.code = 'P4004';
        diags.push(diag);
    }

    return diags;
}
