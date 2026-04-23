import * as vscode from 'vscode';
import { Token, TokenKind } from '../../parser/tokenizer';
import { SymbolTable, SymbolInfo } from '../../parser/symbolTable';

function isSkippable(t: Token): boolean {
    return t.kind === TokenKind.Whitespace || t.kind === TokenKind.LineComment || t.kind === TokenKind.BlockComment;
}

function findClosingBrace(tokens: Token[], startIdx: number, endIdx: number): number {
    let depth = 0;
    for (let j = startIdx; j < endIdx; j++) {
        if (tokens[j].kind === TokenKind.Punctuation) {
            if (tokens[j].text === '{') depth++;
            else if (tokens[j].text === '}') { depth--; if (depth === 0) return j; }
        }
    }
    return endIdx;
}

function collectTableActionNames(tokens: Token[], symbolTable: SymbolTable): Set<string> {
    const referenced = new Set<string>();
    for (const sym of symbolTable.symbols) {
        collectFromSymbol(tokens, sym, referenced);
    }
    return referenced;
}

function collectFromSymbol(tokens: Token[], sym: SymbolInfo, referenced: Set<string>): void {
    if (sym.kind === 'table' && sym.blockStartIdx >= 0) {
        for (let j = sym.blockStartIdx; j < sym.blockEndIdx; j++) {
            if (tokens[j].kind === TokenKind.Keyword && tokens[j].text === 'actions') {
                let k = j + 1;
                while (k < sym.blockEndIdx && isSkippable(tokens[k])) k++;
                if (k < sym.blockEndIdx && tokens[k].kind === TokenKind.Operator && tokens[k].text === '=') {
                    k++;
                    while (k < sym.blockEndIdx && isSkippable(tokens[k])) k++;
                    if (k < sym.blockEndIdx && tokens[k].kind === TokenKind.Punctuation && tokens[k].text === '{') {
                        const blockEnd = findClosingBrace(tokens, k, sym.blockEndIdx);
                        for (let m = k + 1; m < blockEnd; m++) {
                            if (tokens[m].kind === TokenKind.Identifier || tokens[m].kind === TokenKind.TypeIdentifier ||
                                (tokens[m].kind === TokenKind.Keyword && tokens[m].text === 'NoAction')) {
                                referenced.add(tokens[m].text);
                            }
                        }
                    }
                }
            }
            if (tokens[j].kind === TokenKind.Keyword && tokens[j].text === 'default_action') {
                let k = j + 1;
                while (k < sym.blockEndIdx && isSkippable(tokens[k])) k++;
                if (k < sym.blockEndIdx && tokens[k].kind === TokenKind.Operator && tokens[k].text === '=') {
                    k++;
                    while (k < sym.blockEndIdx && isSkippable(tokens[k])) k++;
                    if (k < sym.blockEndIdx && (tokens[k].kind === TokenKind.Identifier || tokens[k].kind === TokenKind.TypeIdentifier || tokens[k].kind === TokenKind.Keyword)) {
                        referenced.add(tokens[k].text);
                    }
                }
            }
        }
    }
    for (const child of sym.children) {
        collectFromSymbol(tokens, child, referenced);
    }
}

function isActionCalledInApply(tokens: Token[], sym: SymbolInfo, actionName: string): boolean {
    for (const child of sym.children) {
        if (child.kind === 'apply' && child.blockStartIdx >= 0) {
            for (let j = child.blockStartIdx; j <= child.blockEndIdx; j++) {
                if ((tokens[j].kind === TokenKind.Identifier || tokens[j].kind === TokenKind.TypeIdentifier) && tokens[j].text === actionName) {
                    return true;
                }
            }
        }
    }
    return false;
}

function extractActionParams(tokens: Token[], action: SymbolInfo): { name: string; hasDirection: boolean; line: number; col: number; len: number }[] {
    const params: { name: string; hasDirection: boolean; line: number; col: number; len: number }[] = [];
    if (action.blockStartIdx < 0) return params;

    let j = action.blockStartIdx - 1;
    while (j >= 0 && tokens[j].kind !== TokenKind.Punctuation || tokens[j].text !== '(') j--;
    if (j < 0) return params;

    const parenStart = j;
    let parenEnd = j + 1;
    let depth = 1;
    while (parenEnd < tokens.length && depth > 0) {
        if (tokens[parenEnd].kind === TokenKind.Punctuation && tokens[parenEnd].text === '(') depth++;
        else if (tokens[parenEnd].kind === TokenKind.Punctuation && tokens[parenEnd].text === ')') depth--;
        parenEnd++;
    }
    parenEnd--;

    let k = parenStart + 1;
    while (k < parenEnd) {
        while (k < parenEnd && isSkippable(tokens[k])) k++;
        if (k >= parenEnd) break;

        let hasDir = false;
        if (tokens[k].kind === TokenKind.Keyword && (tokens[k].text === 'in' || tokens[k].text === 'out' || tokens[k].text === 'inout')) {
            hasDir = true;
            k++;
            while (k < parenEnd && isSkippable(tokens[k])) k++;
        }

        // skip type
        while (k < parenEnd && !(tokens[k].kind === TokenKind.Punctuation && (tokens[k].text === ',' || tokens[k].text === ')')) && !isSkippable(tokens[k])) {
            k++;
        }
        while (k < parenEnd && isSkippable(tokens[k])) k++;

        if (k < parenEnd && (tokens[k].kind === TokenKind.Identifier || tokens[k].kind === TokenKind.TypeIdentifier)) {
            params.push({ name: tokens[k].text, hasDirection: hasDir, line: tokens[k].line, col: tokens[k].col, len: tokens[k].length });
            k++;
        }

        while (k < parenEnd && !(tokens[k].kind === TokenKind.Punctuation && tokens[k].text === ',')) k++;
        if (k < parenEnd) k++;
    }

    return params;
}

export function checkActionRules(_text: string, tokens: Token[], symbolTable: SymbolTable): vscode.Diagnostic[] {
    const diags: vscode.Diagnostic[] = [];
    const referencedActions = collectTableActionNames(tokens, symbolTable);

    for (const sym of symbolTable.symbols) {
        if (sym.kind === 'control') {
            for (const child of sym.children) {
                if (child.kind !== 'action') continue;
                checkOneAction(tokens, child, sym, referencedActions, diags);
            }
        }
        if (sym.kind === 'action') {
            checkOneAction(tokens, sym, null, referencedActions, diags);
        }
    }

    return diags;
}

function checkOneAction(tokens: Token[], action: SymbolInfo, parent: SymbolInfo | null, referencedActions: Set<string>, diags: vscode.Diagnostic[]): void {
    // P4401: unused action
    if (action.name !== 'NoAction' && !referencedActions.has(action.name)) {
        let calledInApply = false;
        if (parent) {
            calledInApply = isActionCalledInApply(tokens, parent, action.name);
        }
        if (!calledInApply) {
            const range = new vscode.Range(action.line, action.col, action.line, action.col + ('action ' + action.name).length);
            const diag = new vscode.Diagnostic(range,
                `Action '${action.name}' is not referenced in any table or apply block`,
                vscode.DiagnosticSeverity.Warning);
            diag.source = 'p4-lint';
            diag.code = 'P4401';
            diags.push(diag);
        }
    }

    // P4402: directionless parameters info
    const params = extractActionParams(tokens, action);
    for (const p of params) {
        if (!p.hasDirection) {
            const range = new vscode.Range(p.line, p.col, p.line, p.col + p.len);
            const diag = new vscode.Diagnostic(range,
                `Parameter '${p.name}' in action '${action.name}' has no direction modifier (treated as directionless/control-plane parameter)`,
                vscode.DiagnosticSeverity.Information);
            diag.source = 'p4-lint';
            diag.code = 'P4402';
            diags.push(diag);
        }
    }

    // P4403: if/switch inside action body
    if (action.blockStartIdx >= 0) {
        for (let j = action.blockStartIdx + 1; j < action.blockEndIdx; j++) {
            if (tokens[j].kind === TokenKind.Keyword && (tokens[j].text === 'if' || tokens[j].text === 'switch')) {
                const range = new vscode.Range(tokens[j].line, tokens[j].col, tokens[j].line, tokens[j].col + tokens[j].length);
                const diag = new vscode.Diagnostic(range,
                    `Conditional statement '${tokens[j].text}' inside action '${action.name}' is not allowed in P4_16 actions`,
                    vscode.DiagnosticSeverity.Warning);
                diag.source = 'p4-lint';
                diag.code = 'P4403';
                diags.push(diag);
            }
        }
    }
}
