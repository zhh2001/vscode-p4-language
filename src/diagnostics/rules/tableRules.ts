import * as vscode from 'vscode';
import { Token, TokenKind } from '../../parser/tokenizer';
import { SymbolTable, SymbolInfo } from '../../parser/symbolTable';

const BUILTIN_MATCH_KINDS = new Set(['exact', 'ternary', 'lpm', 'range', 'optional', 'selector']);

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

function extractActionsListNames(tokens: Token[], table: SymbolInfo): string[] {
    const names: string[] = [];
    if (table.blockStartIdx < 0) return names;
    for (let j = table.blockStartIdx; j < table.blockEndIdx; j++) {
        if (tokens[j].kind === TokenKind.Keyword && tokens[j].text === 'actions') {
            let k = j + 1;
            while (k < table.blockEndIdx && isSkippable(tokens[k])) k++;
            if (k < table.blockEndIdx && tokens[k].kind === TokenKind.Operator && tokens[k].text === '=') {
                k++;
                while (k < table.blockEndIdx && isSkippable(tokens[k])) k++;
                if (k < table.blockEndIdx && tokens[k].kind === TokenKind.Punctuation && tokens[k].text === '{') {
                    const blockEnd = findClosingBrace(tokens, k, table.blockEndIdx);
                    for (let m = k + 1; m < blockEnd; m++) {
                        if (tokens[m].kind === TokenKind.Identifier || tokens[m].kind === TokenKind.TypeIdentifier ||
                            (tokens[m].kind === TokenKind.Keyword && tokens[m].text === 'NoAction')) {
                            names.push(tokens[m].text);
                        }
                    }
                }
            }
        }
    }
    return names;
}

function extractDefaultAction(tokens: Token[], table: SymbolInfo): { name: string; line: number; col: number; len: number } | null {
    if (table.blockStartIdx < 0) return null;
    for (let j = table.blockStartIdx; j < table.blockEndIdx; j++) {
        if (tokens[j].kind === TokenKind.Keyword && tokens[j].text === 'default_action') {
            let k = j + 1;
            while (k < table.blockEndIdx && isSkippable(tokens[k])) k++;
            if (k < table.blockEndIdx && tokens[k].kind === TokenKind.Operator && tokens[k].text === '=') {
                k++;
                while (k < table.blockEndIdx && isSkippable(tokens[k])) k++;
                if (k < table.blockEndIdx && (tokens[k].kind === TokenKind.Identifier || tokens[k].kind === TokenKind.TypeIdentifier || tokens[k].kind === TokenKind.Keyword)) {
                    return { name: tokens[k].text, line: tokens[k].line, col: tokens[k].col, len: tokens[k].length };
                }
            }
        }
    }
    return null;
}

function extractKeyMatchTypes(tokens: Token[], table: SymbolInfo): { type: string; line: number; col: number; len: number }[] {
    const types: { type: string; line: number; col: number; len: number }[] = [];
    if (table.blockStartIdx < 0) return types;
    for (let j = table.blockStartIdx; j < table.blockEndIdx; j++) {
        if (tokens[j].kind === TokenKind.Keyword && tokens[j].text === 'key') {
            let k = j + 1;
            while (k < table.blockEndIdx && isSkippable(tokens[k])) k++;
            if (k < table.blockEndIdx && tokens[k].kind === TokenKind.Operator && tokens[k].text === '=') {
                k++;
                while (k < table.blockEndIdx && isSkippable(tokens[k])) k++;
                if (k < table.blockEndIdx && tokens[k].kind === TokenKind.Punctuation && tokens[k].text === '{') {
                    const blockEnd = findClosingBrace(tokens, k, table.blockEndIdx);
                    for (let m = k + 1; m < blockEnd; m++) {
                        if (tokens[m].kind === TokenKind.Operator && tokens[m].text === ':') {
                            let n = m + 1;
                            while (n < blockEnd && isSkippable(tokens[n])) n++;
                            if (n < blockEnd && (tokens[n].kind === TokenKind.Keyword || tokens[n].kind === TokenKind.Identifier || tokens[n].kind === TokenKind.TypeIdentifier)) {
                                types.push({ type: tokens[n].text, line: tokens[n].line, col: tokens[n].col, len: tokens[n].length });
                            }
                        }
                    }
                }
            }
        }
    }
    return types;
}

export function checkTableRules(_text: string, tokens: Token[], symbolTable: SymbolTable): vscode.Diagnostic[] {
    const diags: vscode.Diagnostic[] = [];

    const allTopActions = new Set<string>();
    for (const sym of symbolTable.symbols) {
        if (sym.kind === 'action') allTopActions.add(sym.name);
    }

    for (const sym of symbolTable.symbols) {
        if (sym.kind !== 'control') continue;

        const controlActions = new Set<string>(allTopActions);
        for (const child of sym.children) {
            if (child.kind === 'action') controlActions.add(child.name);
        }
        controlActions.add('NoAction');

        for (const child of sym.children) {
            if (child.kind !== 'table') continue;
            checkOneTable(tokens, child, controlActions, symbolTable, diags);
        }
    }

    for (const sym of symbolTable.symbols) {
        if (sym.kind === 'table') {
            const topActions = new Set<string>(allTopActions);
            topActions.add('NoAction');
            checkOneTable(tokens, sym, topActions, symbolTable, diags);
        }
    }

    return diags;
}

function checkOneTable(tokens: Token[], table: SymbolInfo, availableActions: Set<string>, symbolTable: SymbolTable, diags: vscode.Diagnostic[]): void {
    const hasKey = table.properties.has('key');
    const hasActions = table.properties.has('actions');
    const hasDefaultAction = table.properties.has('default_action');
    const hasConstEntries = table.properties.has('entries');
    const hasSize = table.properties.has('size');

    // P4201: table missing default_action and no const entries
    if (!hasDefaultAction && !hasConstEntries) {
        const range = new vscode.Range(table.line, table.col, table.line, table.col + ('table ' + table.name).length);
        const diag = new vscode.Diagnostic(range,
            `Table '${table.name}' has no 'default_action' and no 'const entries'`,
            vscode.DiagnosticSeverity.Warning);
        diag.source = 'p4-lint';
        diag.code = 'P4201';
        diags.push(diag);
    }

    // P4202: actions list references undefined action
    const actionNames = extractActionsListNames(tokens, table);
    for (const aName of actionNames) {
        if (!availableActions.has(aName)) {
            const loc = findTokenInBlock(tokens, table, aName);
            if (loc) {
                const range = new vscode.Range(loc.line, loc.col, loc.line, loc.col + loc.len);
                const diag = new vscode.Diagnostic(range,
                    `Action '${aName}' referenced in table '${table.name}' is not defined`,
                    vscode.DiagnosticSeverity.Error);
                diag.source = 'p4-lint';
                diag.code = 'P4202';
                diags.push(diag);
            }
        }
    }

    // P4203: default_action not in actions list
    if (hasDefaultAction && actionNames.length > 0) {
        const da = extractDefaultAction(tokens, table);
        if (da && !actionNames.includes(da.name)) {
            const range = new vscode.Range(da.line, da.col, da.line, da.col + da.len);
            const diag = new vscode.Diagnostic(range,
                `Default action '${da.name}' is not in the actions list of table '${table.name}'`,
                vscode.DiagnosticSeverity.Warning);
            diag.source = 'p4-lint';
            diag.code = 'P4203';
            diags.push(diag);
        }
    }

    // P4204: has key but actions empty or only NoAction
    if (hasKey && hasActions) {
        const nonNoAction = actionNames.filter(a => a !== 'NoAction');
        if (nonNoAction.length === 0) {
            const range = new vscode.Range(table.line, table.col, table.line, table.col + ('table ' + table.name).length);
            const diag = new vscode.Diagnostic(range,
                `Table '${table.name}' has keys but no meaningful actions (only NoAction or empty)`,
                vscode.DiagnosticSeverity.Warning);
            diag.source = 'p4-lint';
            diag.code = 'P4204';
            diags.push(diag);
        }
    }

    // P4205: no size property
    if (!hasSize) {
        const range = new vscode.Range(table.line, table.col, table.line, table.col + ('table ' + table.name).length);
        const diag = new vscode.Diagnostic(range,
            `Table '${table.name}' has no explicit 'size' property`,
            vscode.DiagnosticSeverity.Information);
        diag.source = 'p4-lint';
        diag.code = 'P4205';
        diags.push(diag);
    }

    // P4206: unknown match type in key
    const matchTypes = extractKeyMatchTypes(tokens, table);
    const allMatchKinds = new Set([...BUILTIN_MATCH_KINDS, ...symbolTable.matchKinds]);
    for (const mt of matchTypes) {
        if (!allMatchKinds.has(mt.type)) {
            const range = new vscode.Range(mt.line, mt.col, mt.line, mt.col + mt.len);
            const diag = new vscode.Diagnostic(range,
                `Unknown match type '${mt.type}' in table '${table.name}'`,
                vscode.DiagnosticSeverity.Error);
            diag.source = 'p4-lint';
            diag.code = 'P4206';
            diags.push(diag);
        }
    }

    // P4207: mixed lpm and ternary
    const matchTypeNames = matchTypes.map(mt => mt.type);
    if (matchTypeNames.includes('lpm') && matchTypeNames.includes('ternary')) {
        const range = new vscode.Range(table.line, table.col, table.line, table.col + ('table ' + table.name).length);
        const diag = new vscode.Diagnostic(range,
            `Table '${table.name}' mixes 'lpm' and 'ternary' match types (some targets do not support this)`,
            vscode.DiagnosticSeverity.Warning);
        diag.source = 'p4-lint';
        diag.code = 'P4207';
        diags.push(diag);
    }
}

function findTokenInBlock(tokens: Token[], sym: SymbolInfo, name: string): { line: number; col: number; len: number } | null {
    if (sym.blockStartIdx < 0) return null;
    for (let j = sym.blockStartIdx; j <= sym.blockEndIdx; j++) {
        if ((tokens[j].kind === TokenKind.Identifier || tokens[j].kind === TokenKind.TypeIdentifier || tokens[j].kind === TokenKind.Keyword) && tokens[j].text === name) {
            return { line: tokens[j].line, col: tokens[j].col, len: tokens[j].length };
        }
    }
    return null;
}
