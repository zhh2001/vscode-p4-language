import * as vscode from 'vscode';
import { Token, TokenKind } from '../../parser/tokenizer';
import { SymbolTable } from '../../parser/symbolTable';

function isSkippable(t: Token): boolean {
    return t.kind === TokenKind.Whitespace || t.kind === TokenKind.LineComment || t.kind === TokenKind.BlockComment;
}

export function checkUnusedSymbols(_text: string, tokens: Token[], symbolTable: SymbolTable): vscode.Diagnostic[] {
    const diags: vscode.Diagnostic[] = [];

    // P4501/P4502: now handled in literalRules.ts (basic level)
    // We handle P4504 (bit<0>) and P4603 (unused const) here

    // P4504: bit<0> type declaration
    for (let j = 0; j < tokens.length - 2; j++) {
        if (tokens[j].kind === TokenKind.Keyword && (tokens[j].text === 'bit' || tokens[j].text === 'int' || tokens[j].text === 'varbit')) {
            let k = j + 1;
            while (k < tokens.length && isSkippable(tokens[k])) k++;
            if (k < tokens.length && tokens[k].kind === TokenKind.Operator && tokens[k].text === '<') {
                let m = k + 1;
                while (m < tokens.length && isSkippable(tokens[m])) m++;
                if (m < tokens.length && tokens[m].kind === TokenKind.NumberLiteral && tokens[m].text === '0') {
                    const range = new vscode.Range(tokens[j].line, tokens[j].col, tokens[m].line, tokens[m].col + 1);
                    const diag = new vscode.Diagnostic(range,
                        `${tokens[j].text}<0> is an illegal type declaration`,
                        vscode.DiagnosticSeverity.Warning);
                    diag.source = 'p4-lint';
                    diag.code = 'P4504';
                    diags.push(diag);
                }
            }
        }
    }

    // P4603: unused const
    for (const sym of symbolTable.symbols) {
        if (sym.kind !== 'const') continue;
        const name = sym.name;
        if (!name) continue;

        // Find the actual name token position in the declaration line
        let declTokenIdx = -1;
        for (let j = 0; j < tokens.length; j++) {
            if ((tokens[j].kind === TokenKind.Identifier || tokens[j].kind === TokenKind.TypeIdentifier) &&
                tokens[j].text === name && tokens[j].line >= sym.line && tokens[j].line <= sym.endLine) {
                declTokenIdx = j;
                break;
            }
        }

        let usageCount = 0;
        for (let j = 0; j < tokens.length; j++) {
            if (j === declTokenIdx) continue;
            if ((tokens[j].kind === TokenKind.Identifier || tokens[j].kind === TokenKind.TypeIdentifier) && tokens[j].text === name) {
                usageCount++;
            }
        }

        if (usageCount === 0) {
            const range = new vscode.Range(sym.line, sym.col, sym.line, sym.col + ('const').length + 1 + name.length);
            const diag = new vscode.Diagnostic(range,
                `Constant '${name}' is declared but never used`,
                vscode.DiagnosticSeverity.Information);
            diag.source = 'p4-lint';
            diag.code = 'P4603';
            diags.push(diag);
        }
    }

    // P4601: apply block calls to undefined table/action
    for (const sym of symbolTable.symbols) {
        if (sym.kind !== 'control') continue;

        const localNames = new Set<string>();
        for (const child of sym.children) {
            if (child.kind === 'action' || child.kind === 'table') {
                localNames.add(child.name);
            }
        }
        // also add top-level actions and extern names
        for (const s of symbolTable.symbols) {
            if (s.kind === 'action' || s.kind === 'extern') localNames.add(s.name);
        }
        localNames.add('NoAction');

        for (const child of sym.children) {
            if (child.kind !== 'apply' || child.blockStartIdx < 0) continue;

            for (let j = child.blockStartIdx + 1; j < child.blockEndIdx; j++) {
                if ((tokens[j].kind === TokenKind.Identifier || tokens[j].kind === TokenKind.TypeIdentifier) &&
                    !isSkippable(tokens[j])) {
                    let k = j + 1;
                    while (k < child.blockEndIdx && isSkippable(tokens[k])) k++;
                    if (k < child.blockEndIdx && tokens[k].kind === TokenKind.Punctuation && tokens[k].text === '.') {
                        k++;
                        while (k < child.blockEndIdx && isSkippable(tokens[k])) k++;
                        if (k < child.blockEndIdx && tokens[k].kind === TokenKind.Keyword && tokens[k].text === 'apply') {
                            if (!localNames.has(tokens[j].text)) {
                                const range = new vscode.Range(tokens[j].line, tokens[j].col, tokens[j].line, tokens[j].col + tokens[j].length);
                                const diag = new vscode.Diagnostic(range,
                                    `'${tokens[j].text}' referenced in apply block is not declared in this control`,
                                    vscode.DiagnosticSeverity.Warning);
                                diag.source = 'p4-lint';
                                diag.code = 'P4601';
                                diags.push(diag);
                            }
                        }
                    }
                }
            }
        }
    }

    // P4701: @name() annotation missing string argument
    for (let j = 0; j < tokens.length; j++) {
        if (tokens[j].kind === TokenKind.Annotation && tokens[j].text === '@name') {
            let k = j + 1;
            while (k < tokens.length && isSkippable(tokens[k])) k++;
            if (k < tokens.length && tokens[k].kind === TokenKind.Punctuation && tokens[k].text === '(') {
                k++;
                while (k < tokens.length && isSkippable(tokens[k])) k++;
                if (k < tokens.length && tokens[k].kind === TokenKind.Punctuation && tokens[k].text === ')') {
                    const range = new vscode.Range(tokens[j].line, tokens[j].col, tokens[k].line, tokens[k].col + 1);
                    const diag = new vscode.Diagnostic(range,
                        `@name() annotation requires a string argument`,
                        vscode.DiagnosticSeverity.Warning);
                    diag.source = 'p4-lint';
                    diag.code = 'P4701';
                    diags.push(diag);
                } else if (k < tokens.length && tokens[k].kind !== TokenKind.StringLiteral) {
                    const range = new vscode.Range(tokens[j].line, tokens[j].col, tokens[k].line, tokens[k].col + tokens[k].length);
                    const diag = new vscode.Diagnostic(range,
                        `@name() annotation argument should be a string literal`,
                        vscode.DiagnosticSeverity.Warning);
                    diag.source = 'p4-lint';
                    diag.code = 'P4701';
                    diags.push(diag);
                }
            }
        }
    }

    // P4702: #include with invalid format
    for (const t of tokens) {
        if (t.kind === TokenKind.Preprocessor && t.text.trimStart().startsWith('#include')) {
            const rest = t.text.replace(/^#\s*include\s*/, '');
            if (rest.length > 0 && !rest.startsWith('<') && !rest.startsWith('"')) {
                const range = new vscode.Range(t.line, t.col, t.line, t.col + t.length);
                const diag = new vscode.Diagnostic(range,
                    `#include filename should be enclosed in <...> or "..."`,
                    vscode.DiagnosticSeverity.Warning);
                diag.source = 'p4-lint';
                diag.code = 'P4702';
                diags.push(diag);
            }
        }
    }

    return diags;
}
