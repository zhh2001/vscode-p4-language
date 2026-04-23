import * as vscode from 'vscode';
import { tokenize, TokenKind } from '../parser/tokenizer';

export class P4FoldingRangeProvider implements vscode.FoldingRangeProvider {
    provideFoldingRanges(
        document: vscode.TextDocument,
        _context: vscode.FoldingContext,
        _token: vscode.CancellationToken
    ): vscode.FoldingRange[] {
        const text = document.getText();
        const tokens = tokenize(text);
        const ranges: vscode.FoldingRange[] = [];

        this.foldBraceBlocks(tokens, ranges);
        this.foldBlockComments(tokens, ranges);
        this.foldRegionMarkers(document, ranges);
        this.foldConsecutiveIncludes(tokens, ranges);

        return ranges;
    }

    private foldBraceBlocks(tokens: import('../parser/tokenizer').Token[], ranges: vscode.FoldingRange[]): void {
        const stack: number[] = [];
        for (const token of tokens) {
            if (token.kind !== TokenKind.Punctuation) continue;
            if (token.text === '{') {
                stack.push(token.line);
            } else if (token.text === '}') {
                if (stack.length > 0) {
                    const startLine = stack.pop()!;
                    if (token.line > startLine) {
                        ranges.push(new vscode.FoldingRange(startLine, token.line, vscode.FoldingRangeKind.Region));
                    }
                }
            }
        }
    }

    private foldBlockComments(tokens: import('../parser/tokenizer').Token[], ranges: vscode.FoldingRange[]): void {
        for (const token of tokens) {
            if (token.kind !== TokenKind.BlockComment) continue;
            const endLine = token.line + (token.text.match(/\n/g) || []).length;
            if (endLine > token.line) {
                ranges.push(new vscode.FoldingRange(token.line, endLine, vscode.FoldingRangeKind.Comment));
            }
        }
    }

    private foldRegionMarkers(document: vscode.TextDocument, ranges: vscode.FoldingRange[]): void {
        const regionStack: number[] = [];
        for (let i = 0; i < document.lineCount; i++) {
            const lineText = document.lineAt(i).text.trim();
            if (/^\/\/\s*#region\b/.test(lineText)) {
                regionStack.push(i);
            } else if (/^\/\/\s*#endregion\b/.test(lineText)) {
                if (regionStack.length > 0) {
                    const startLine = regionStack.pop()!;
                    ranges.push(new vscode.FoldingRange(startLine, i, vscode.FoldingRangeKind.Region));
                }
            }
        }
    }

    private foldConsecutiveIncludes(tokens: import('../parser/tokenizer').Token[], ranges: vscode.FoldingRange[]): void {
        let includeStart = -1;
        let includeEnd = -1;

        for (const token of tokens) {
            if (token.kind === TokenKind.Whitespace) continue;
            if (token.kind === TokenKind.Preprocessor && token.text.trimStart().startsWith('#include')) {
                if (includeStart === -1) {
                    includeStart = token.line;
                }
                includeEnd = token.line;
            } else {
                if (includeStart !== -1 && includeEnd > includeStart) {
                    ranges.push(new vscode.FoldingRange(includeStart, includeEnd, vscode.FoldingRangeKind.Imports));
                }
                includeStart = -1;
                includeEnd = -1;
            }
        }
        if (includeStart !== -1 && includeEnd > includeStart) {
            ranges.push(new vscode.FoldingRange(includeStart, includeEnd, vscode.FoldingRangeKind.Imports));
        }
    }
}
