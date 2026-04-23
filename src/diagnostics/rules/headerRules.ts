import * as vscode from 'vscode';
import { Token, TokenKind } from '../../parser/tokenizer';
import { SymbolTable, SymbolInfo } from '../../parser/symbolTable';

const P4_KEYWORDS = new Set([
    'action', 'table', 'parser', 'control', 'state', 'apply', 'key', 'actions',
    'default_action', 'entries', 'size', 'transition', 'select', 'if', 'else',
    'switch', 'return', 'exit', 'header', 'header_union', 'struct', 'enum',
    'typedef', 'type', 'extern', 'package', 'match_kind', 'in', 'out', 'inout',
    'const', 'abstract', 'default', 'true', 'false', 'accept', 'reject',
    'bit', 'int', 'varbit', 'bool', 'void', 'error', 'string',
]);

const KNOWN_TYPES = new Set(['bit', 'int', 'varbit', 'bool', 'void', 'error', 'string']);

interface FieldInfo {
    typeName: string;
    fieldName: string;
    width: number;
    line: number;
    col: number;
}

function isSkippable(t: Token): boolean {
    return t.kind === TokenKind.Whitespace || t.kind === TokenKind.LineComment || t.kind === TokenKind.BlockComment;
}

function extractHeaderFields(tokens: Token[], sym: SymbolInfo): FieldInfo[] {
    const fields: FieldInfo[] = [];
    if (sym.blockStartIdx < 0) return fields;

    let j = sym.blockStartIdx + 1;
    while (j < sym.blockEndIdx) {
        while (j < sym.blockEndIdx && isSkippable(tokens[j])) j++;
        if (j >= sym.blockEndIdx) break;

        const tok = tokens[j];
        if (tok.kind === TokenKind.Keyword || tok.kind === TokenKind.Identifier || tok.kind === TokenKind.TypeIdentifier) {
            const typeName = tok.text;
            const typeLine = tok.line;
            const typeCol = tok.col;
            let width = 0;
            j++;

            while (j < sym.blockEndIdx && isSkippable(tokens[j])) j++;
            if (j < sym.blockEndIdx && tokens[j].kind === TokenKind.Operator && tokens[j].text === '<') {
                j++;
                while (j < sym.blockEndIdx && isSkippable(tokens[j])) j++;
                if (j < sym.blockEndIdx && tokens[j].kind === TokenKind.NumberLiteral) {
                    width = parseInt(tokens[j].text, 10);
                    j++;
                }
                while (j < sym.blockEndIdx && !(tokens[j].kind === TokenKind.Operator && tokens[j].text === '>')) j++;
                if (j < sym.blockEndIdx) j++;
            }

            while (j < sym.blockEndIdx && isSkippable(tokens[j])) j++;
            let fieldName = '';
            if (j < sym.blockEndIdx && (tokens[j].kind === TokenKind.Identifier || tokens[j].kind === TokenKind.TypeIdentifier || tokens[j].kind === TokenKind.Keyword)) {
                fieldName = tokens[j].text;
                j++;
            }

            while (j < sym.blockEndIdx && !(tokens[j].kind === TokenKind.Punctuation && tokens[j].text === ';')) j++;
            if (j < sym.blockEndIdx) j++;

            if (fieldName) {
                fields.push({ typeName, fieldName, width, line: typeLine, col: typeCol });
            }
        } else {
            j++;
        }
    }
    return fields;
}

export function checkHeaderRules(text: string, tokens: Token[], symbolTable: SymbolTable): vscode.Diagnostic[] {
    const diags: vscode.Diagnostic[] = [];

    const userTypes = new Set<string>();
    for (const sym of symbolTable.symbols) {
        if (sym.kind === 'header' || sym.kind === 'header_union' || sym.kind === 'struct' || sym.kind === 'enum' || sym.kind === 'typedef' || sym.kind === 'type' || sym.kind === 'extern') {
            userTypes.add(sym.name);
        }
    }

    for (const sym of symbolTable.symbols) {
        if (sym.kind !== 'header' && sym.kind !== 'struct' && sym.kind !== 'header_union') continue;

        const fields = extractHeaderFields(tokens, sym);

        // P4301: header total bit width not multiple of 8
        if (sym.kind === 'header') {
            let totalWidth = 0;
            let allKnown = true;
            for (const f of fields) {
                if (f.typeName === 'bit' || f.typeName === 'int') {
                    totalWidth += f.width;
                } else if (f.typeName === 'bool') {
                    totalWidth += 1;
                } else if (f.typeName === 'varbit') {
                    allKnown = false;
                } else {
                    allKnown = false;
                }
            }
            if (allKnown && totalWidth > 0 && totalWidth % 8 !== 0) {
                const range = new vscode.Range(sym.line, sym.col, sym.line, sym.col + ('header ' + sym.name).length);
                const diag = new vscode.Diagnostic(range,
                    `Header '${sym.name}' has total width ${totalWidth} bits, which is not a multiple of 8`,
                    vscode.DiagnosticSeverity.Warning);
                diag.source = 'p4-lint';
                diag.code = 'P4301';
                diags.push(diag);
            }
        }

        // P4302: field type empty or unrecognized
        for (const f of fields) {
            if (!KNOWN_TYPES.has(f.typeName) && !userTypes.has(f.typeName) && f.typeName[0] !== f.typeName[0]?.toUpperCase()) {
                const range = new vscode.Range(f.line, f.col, f.line, f.col + f.typeName.length);
                const diag = new vscode.Diagnostic(range,
                    `Unrecognized type '${f.typeName}' for field '${f.fieldName}' in ${sym.kind} '${sym.name}'`,
                    vscode.DiagnosticSeverity.Error);
                diag.source = 'p4-lint';
                diag.code = 'P4302';
                diags.push(diag);
            }
        }

        // P4303: varbit in header but not used with two-arg extract
        if (sym.kind === 'header') {
            const hasVarbit = fields.some(f => f.typeName === 'varbit');
            if (hasVarbit) {
                const headerName = sym.name;
                const twoArgExtract = new RegExp(`extract\\s*\\([^)]*,`);
                if (!twoArgExtract.test(text) || !text.includes(headerName)) {
                    // heuristic check
                    let found = false;
                    for (let j = 0; j < tokens.length - 4; j++) {
                        if (tokens[j].kind === TokenKind.Identifier && tokens[j].text === 'extract') {
                            let k = j + 1;
                            while (k < tokens.length && isSkippable(tokens[k])) k++;
                            if (k < tokens.length && tokens[k].kind === TokenKind.Punctuation && tokens[k].text === '(') {
                                let depth = 1;
                                let commaCount = 0;
                                let mentionsHeader = false;
                                k++;
                                while (k < tokens.length && depth > 0) {
                                    if (tokens[k].kind === TokenKind.Punctuation && tokens[k].text === '(') depth++;
                                    else if (tokens[k].kind === TokenKind.Punctuation && tokens[k].text === ')') depth--;
                                    else if (tokens[k].kind === TokenKind.Punctuation && tokens[k].text === ',' && depth === 1) commaCount++;
                                    if (tokens[k].text === headerName || tokens[k].text.includes(headerName.replace('_t', ''))) mentionsHeader = true;
                                    k++;
                                }
                                if (commaCount >= 1 && mentionsHeader) { found = true; break; }
                            }
                        }
                    }
                    if (!found) {
                        const vf = fields.find(f => f.typeName === 'varbit')!;
                        const range = new vscode.Range(vf.line, vf.col, vf.line, vf.col + 6);
                        const diag = new vscode.Diagnostic(range,
                            `Header '${sym.name}' uses 'varbit' but no two-argument extract() call found for this header`,
                            vscode.DiagnosticSeverity.Warning);
                        diag.source = 'p4-lint';
                        diag.code = 'P4303';
                        diags.push(diag);
                    }
                }
            }
        }

        // P4304: field name conflicts with P4 keyword
        for (const f of fields) {
            if (P4_KEYWORDS.has(f.fieldName)) {
                const fToken = findFieldNameToken(tokens, sym, f.fieldName, f.line);
                const col = fToken ? fToken.col : f.col;
                const range = new vscode.Range(f.line, col, f.line, col + f.fieldName.length);
                const diag = new vscode.Diagnostic(range,
                    `Field name '${f.fieldName}' in ${sym.kind} '${sym.name}' conflicts with P4 keyword`,
                    vscode.DiagnosticSeverity.Information);
                diag.source = 'p4-lint';
                diag.code = 'P4304';
                diags.push(diag);
            }
        }
    }

    return diags;
}

function findFieldNameToken(tokens: Token[], sym: SymbolInfo, name: string, line: number): Token | null {
    for (let j = sym.blockStartIdx; j <= sym.blockEndIdx; j++) {
        if (tokens[j].line === line && tokens[j].text === name &&
            (tokens[j].kind === TokenKind.Identifier || tokens[j].kind === TokenKind.TypeIdentifier || tokens[j].kind === TokenKind.Keyword)) {
            return tokens[j];
        }
    }
    return null;
}
