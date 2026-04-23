import * as vscode from 'vscode';
import { Token, TokenKind } from '../../parser/tokenizer';
import { SymbolTable, SymbolInfo } from '../../parser/symbolTable';

function isSkippable(t: Token): boolean {
    return t.kind === TokenKind.Whitespace || t.kind === TokenKind.LineComment || t.kind === TokenKind.BlockComment;
}

export function checkParserStates(_text: string, tokens: Token[], symbolTable: SymbolTable): vscode.Diagnostic[] {
    const diags: vscode.Diagnostic[] = [];

    for (const sym of symbolTable.symbols) {
        if (sym.kind !== 'parser') continue;
        const states = sym.children.filter(c => c.kind === 'state');
        const stateNames = new Set(states.map(s => s.name));

        // P4101: parser must have start state
        if (!stateNames.has('start')) {
            const range = new vscode.Range(sym.line, sym.col, sym.line, sym.col + ('parser ' + sym.name).length);
            const diag = new vscode.Diagnostic(range, `Parser '${sym.name}' is missing a 'start' state`, vscode.DiagnosticSeverity.Error);
            diag.source = 'p4-lint';
            diag.code = 'P4101';
            diags.push(diag);
        }

        const transitionTargets = new Map<string, { line: number; col: number; len: number }[]>();

        for (const state of states) {
            // P4102: state must end with transition/accept/reject
            if (!stateHasTerminal(tokens, state)) {
                const range = new vscode.Range(state.line, state.col, state.line, state.col + ('state ' + state.name).length);
                const diag = new vscode.Diagnostic(range,
                    `State '${state.name}' does not end with a transition, accept, or reject`,
                    vscode.DiagnosticSeverity.Error);
                diag.source = 'p4-lint';
                diag.code = 'P4102';
                diags.push(diag);
            }

            // Collect transition targets
            collectTransitionTargets(tokens, state, transitionTargets);

            // P4105: select without default
            checkSelectDefault(tokens, state, diags);
        }

        // P4103: transition to undefined state
        for (const [target, locs] of transitionTargets) {
            if (target === 'accept' || target === 'reject') continue;
            if (!stateNames.has(target)) {
                for (const loc of locs) {
                    const range = new vscode.Range(loc.line, loc.col, loc.line, loc.col + loc.len);
                    const diag = new vscode.Diagnostic(range,
                        `Transition target '${target}' is not defined in parser '${sym.name}'`,
                        vscode.DiagnosticSeverity.Warning);
                    diag.source = 'p4-lint';
                    diag.code = 'P4103';
                    diags.push(diag);
                }
            }
        }

        // P4104: unreachable states (never transitioned to, except start)
        for (const state of states) {
            if (state.name === 'start') continue;
            if (!transitionTargets.has(state.name)) {
                const range = new vscode.Range(state.line, state.col, state.line, state.col + ('state ' + state.name).length);
                const diag = new vscode.Diagnostic(range,
                    `State '${state.name}' is never reached by any transition`,
                    vscode.DiagnosticSeverity.Warning);
                diag.source = 'p4-lint';
                diag.code = 'P4104';
                diags.push(diag);
            }
        }
    }

    return diags;
}

function stateHasTerminal(tokens: Token[], state: SymbolInfo): boolean {
    if (state.blockStartIdx < 0 || state.blockEndIdx < 0) return false;
    let found = false;
    let braceDepth = 0;
    for (let j = state.blockStartIdx + 1; j < state.blockEndIdx; j++) {
        if (isSkippable(tokens[j])) continue;
        if (tokens[j].kind === TokenKind.Punctuation) {
            if (tokens[j].text === '{') braceDepth++;
            else if (tokens[j].text === '}') braceDepth--;
            continue;
        }
        if (braceDepth === 0 && tokens[j].kind === TokenKind.Keyword &&
            (tokens[j].text === 'transition' || tokens[j].text === 'accept' || tokens[j].text === 'reject' || tokens[j].text === 'return')) {
            found = true;
        }
    }
    return found;
}

function collectTransitionTargets(tokens: Token[], state: SymbolInfo, targets: Map<string, { line: number; col: number; len: number }[]>): void {
    if (state.blockStartIdx < 0 || state.blockEndIdx < 0) return;
    for (let j = state.blockStartIdx; j < state.blockEndIdx; j++) {
        if (tokens[j].kind === TokenKind.Keyword && tokens[j].text === 'transition') {
            let k = j + 1;
            while (k < state.blockEndIdx && isSkippable(tokens[k])) k++;
            if (k < state.blockEndIdx && tokens[k].kind === TokenKind.Keyword && tokens[k].text === 'select') {
                collectSelectTargets(tokens, k, state.blockEndIdx, targets);
            } else if (k < state.blockEndIdx &&
                (tokens[k].kind === TokenKind.Identifier || tokens[k].kind === TokenKind.TypeIdentifier || tokens[k].kind === TokenKind.Keyword)) {
                const name = tokens[k].text;
                if (!targets.has(name)) targets.set(name, []);
                targets.get(name)!.push({ line: tokens[k].line, col: tokens[k].col, len: tokens[k].length });
            }
        }
    }
}

function collectSelectTargets(tokens: Token[], selectIdx: number, endIdx: number, targets: Map<string, { line: number; col: number; len: number }[]>): void {
    let j = selectIdx + 1;
    let depth = 0;
    while (j < endIdx) {
        if (tokens[j].kind === TokenKind.Punctuation && tokens[j].text === '(') { depth++; }
        else if (tokens[j].kind === TokenKind.Punctuation && tokens[j].text === ')') { depth--; }
        if (depth === 0 && tokens[j].kind === TokenKind.Punctuation && tokens[j].text === ')') { j++; break; }
        j++;
    }
    while (j < endIdx && isSkippable(tokens[j])) j++;
    if (j < endIdx && tokens[j].kind === TokenKind.Punctuation && tokens[j].text === '{') {
        const selectEnd = findClosingBrace(tokens, j, endIdx);
        for (let k = j + 1; k < selectEnd; k++) {
            if (tokens[k].kind === TokenKind.Operator && tokens[k].text === ':') {
                let m = k + 1;
                while (m < selectEnd && isSkippable(tokens[m])) m++;
                if (m < selectEnd && (tokens[m].kind === TokenKind.Identifier || tokens[m].kind === TokenKind.TypeIdentifier || tokens[m].kind === TokenKind.Keyword)) {
                    const name = tokens[m].text;
                    if (!targets.has(name)) targets.set(name, []);
                    targets.get(name)!.push({ line: tokens[m].line, col: tokens[m].col, len: tokens[m].length });
                }
            }
        }
    }
}

function checkSelectDefault(tokens: Token[], state: SymbolInfo, diags: vscode.Diagnostic[]): void {
    if (state.blockStartIdx < 0 || state.blockEndIdx < 0) return;
    for (let j = state.blockStartIdx; j < state.blockEndIdx; j++) {
        if (tokens[j].kind === TokenKind.Keyword && tokens[j].text === 'select') {
            let k = j + 1;
            let depth = 0;
            while (k < state.blockEndIdx) {
                if (tokens[k].kind === TokenKind.Punctuation && tokens[k].text === '(') depth++;
                else if (tokens[k].kind === TokenKind.Punctuation && tokens[k].text === ')') { depth--; if (depth === 0) { k++; break; } }
                k++;
            }
            while (k < state.blockEndIdx && isSkippable(tokens[k])) k++;
            if (k < state.blockEndIdx && tokens[k].kind === TokenKind.Punctuation && tokens[k].text === '{') {
                const selectEnd = findClosingBrace(tokens, k, state.blockEndIdx);
                let hasDefault = false;
                for (let m = k + 1; m < selectEnd; m++) {
                    if (tokens[m].kind === TokenKind.Keyword && (tokens[m].text === 'default' || tokens[m].text === '_')) {
                        hasDefault = true;
                        break;
                    }
                    if (tokens[m].kind === TokenKind.Identifier && tokens[m].text === '_') {
                        hasDefault = true;
                        break;
                    }
                }
                if (!hasDefault) {
                    const range = new vscode.Range(tokens[j].line, tokens[j].col, tokens[j].line, tokens[j].col + 6);
                    const diag = new vscode.Diagnostic(range,
                        `select() in state '${state.name}' has no 'default' or '_' case; unmatched values will cause reject`,
                        vscode.DiagnosticSeverity.Warning);
                    diag.source = 'p4-lint';
                    diag.code = 'P4105';
                    diags.push(diag);
                }
            }
        }
    }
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
