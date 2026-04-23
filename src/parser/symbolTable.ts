import { Token, TokenKind } from './tokenizer';

export interface SymbolInfo {
    name: string;
    kind: string;
    line: number;
    col: number;
    endLine: number;
    endCol: number;
    children: SymbolInfo[];
    properties: Map<string, { startLine: number; endLine: number }>;
    blockStartIdx: number;
    blockEndIdx: number;
}

export interface SymbolTable {
    symbols: SymbolInfo[];
    matchKinds: Set<string>;
}

const DECLARATION_KEYWORDS = new Set([
    'parser', 'control', 'action', 'table', 'header', 'header_union',
    'struct', 'enum', 'extern', 'const', 'typedef', 'type', 'package', 'match_kind',
]);

const NESTED_KEYWORDS = new Set(['state', 'action', 'table', 'apply']);

const TABLE_PROPERTIES = new Set([
    'key', 'actions', 'default_action', 'entries', 'size',
    'counters', 'meters', 'implementation',
    'largest_priority_wins', 'priority_delta',
]);

export function buildSymbolTable(tokens: Token[]): SymbolTable {
    const symbols: SymbolInfo[] = [];
    const matchKinds = new Set<string>();
    let i = 0;

    function skipWhitespaceAndComments(): void {
        while (i < tokens.length && (
            tokens[i].kind === TokenKind.Whitespace ||
            tokens[i].kind === TokenKind.LineComment ||
            tokens[i].kind === TokenKind.BlockComment
        )) {
            i++;
        }
    }

    function findBlockEnd(startIdx: number): number {
        let depth = 0;
        for (let j = startIdx; j < tokens.length; j++) {
            if (tokens[j].kind === TokenKind.Punctuation) {
                if (tokens[j].text === '{') depth++;
                else if (tokens[j].text === '}') {
                    depth--;
                    if (depth === 0) return j;
                }
            }
        }
        return tokens.length - 1;
    }

    function parseChildren(parentKind: string, startIdx: number, endIdx: number): SymbolInfo[] {
        const children: SymbolInfo[] = [];
        let j = startIdx;

        while (j < endIdx) {
            const tok = tokens[j];
            if (tok.kind === TokenKind.Whitespace || tok.kind === TokenKind.LineComment || tok.kind === TokenKind.BlockComment) {
                j++;
                continue;
            }

            if (tok.kind === TokenKind.Keyword && NESTED_KEYWORDS.has(tok.text)) {
                const keyword = tok.text;
                j++;
                while (j < endIdx && (tokens[j].kind === TokenKind.Whitespace || tokens[j].kind === TokenKind.LineComment || tokens[j].kind === TokenKind.BlockComment)) j++;

                if (keyword === 'apply') {
                    if (j < endIdx && tokens[j].kind === TokenKind.Punctuation && tokens[j].text === '{') {
                        const blockEnd = findBlockEnd(j);
                        children.push({
                            name: 'apply',
                            kind: 'apply',
                            line: tok.line,
                            col: tok.col,
                            endLine: tokens[blockEnd]?.line ?? tok.line,
                            endCol: (tokens[blockEnd]?.col ?? tok.col) + 1,
                            children: [],
                            properties: new Map(),
                            blockStartIdx: j,
                            blockEndIdx: blockEnd,
                        });
                        j = blockEnd + 1;
                    }
                    continue;
                }

                let name = '';
                if (j < endIdx && (tokens[j].kind === TokenKind.Identifier || tokens[j].kind === TokenKind.TypeIdentifier || tokens[j].kind === TokenKind.Keyword)) {
                    name = tokens[j].text;
                    j++;
                }

                while (j < endIdx && (tokens[j].kind === TokenKind.Whitespace || tokens[j].kind === TokenKind.LineComment || tokens[j].kind === TokenKind.BlockComment)) j++;

                if (keyword === 'table' && j < endIdx && tokens[j].kind === TokenKind.Punctuation && tokens[j].text === '{') {
                    const blockEnd = findBlockEnd(j);
                    const props = parseTableProperties(j + 1, blockEnd);
                    children.push({
                        name,
                        kind: keyword,
                        line: tok.line,
                        col: tok.col,
                        endLine: tokens[blockEnd]?.line ?? tok.line,
                        endCol: (tokens[blockEnd]?.col ?? tok.col) + 1,
                        children: [],
                        properties: props,
                        blockStartIdx: j,
                        blockEndIdx: blockEnd,
                    });
                    j = blockEnd + 1;
                    continue;
                }

                while (j < endIdx && !(tokens[j].kind === TokenKind.Punctuation && tokens[j].text === '{')) {
                    j++;
                }
                if (j < endIdx) {
                    const blockEnd = findBlockEnd(j);
                    const child: SymbolInfo = {
                        name,
                        kind: keyword,
                        line: tok.line,
                        col: tok.col,
                        endLine: tokens[blockEnd]?.line ?? tok.line,
                        endCol: (tokens[blockEnd]?.col ?? tok.col) + 1,
                        children: [],
                        properties: new Map(),
                        blockStartIdx: j,
                        blockEndIdx: blockEnd,
                    };
                    if (keyword === 'action') {
                        child.children = parseChildren('action', j + 1, blockEnd);
                    }
                    children.push(child);
                    j = blockEnd + 1;
                }
            } else {
                j++;
            }
        }
        return children;
    }

    function parseTableProperties(startIdx: number, endIdx: number): Map<string, { startLine: number; endLine: number }> {
        const props = new Map<string, { startLine: number; endLine: number }>();
        let j = startIdx;
        while (j < endIdx) {
            const tok = tokens[j];
            if (tok.kind === TokenKind.Keyword && TABLE_PROPERTIES.has(tok.text)) {
                const propName = tok.text;
                const propStartLine = tok.line;
                j++;
                while (j < endIdx && (tokens[j].kind === TokenKind.Whitespace || tokens[j].kind === TokenKind.LineComment || tokens[j].kind === TokenKind.BlockComment)) j++;
                if (j < endIdx && tokens[j].kind === TokenKind.Operator && tokens[j].text === '=') {
                    j++;
                    while (j < endIdx && (tokens[j].kind === TokenKind.Whitespace || tokens[j].kind === TokenKind.LineComment || tokens[j].kind === TokenKind.BlockComment)) j++;
                    if (j < endIdx && tokens[j].kind === TokenKind.Punctuation && tokens[j].text === '{') {
                        const blockEnd = findBlockEnd(j);
                        props.set(propName, { startLine: propStartLine, endLine: tokens[blockEnd]?.line ?? propStartLine });
                        j = blockEnd + 1;
                    } else {
                        let propEndLine = propStartLine;
                        while (j < endIdx && !(tokens[j].kind === TokenKind.Punctuation && tokens[j].text === ';')) {
                            propEndLine = tokens[j].line;
                            j++;
                        }
                        if (j < endIdx) j++;
                        props.set(propName, { startLine: propStartLine, endLine: propEndLine });
                    }
                }
            } else {
                j++;
            }
        }
        return props;
    }

    while (i < tokens.length) {
        skipWhitespaceAndComments();
        if (i >= tokens.length) break;

        const tok = tokens[i];

        if (tok.kind === TokenKind.Keyword && tok.text === 'match_kind') {
            i++;
            skipWhitespaceAndComments();
            if (i < tokens.length && tokens[i].kind === TokenKind.Punctuation && tokens[i].text === '{') {
                const blockEnd = findBlockEnd(i);
                for (let j = i + 1; j < blockEnd; j++) {
                    if (tokens[j].kind === TokenKind.Identifier || tokens[j].kind === TokenKind.TypeIdentifier) {
                        matchKinds.add(tokens[j].text);
                    }
                }
                symbols.push({
                    name: 'match_kind',
                    kind: 'match_kind',
                    line: tok.line,
                    col: tok.col,
                    endLine: tokens[blockEnd]?.line ?? tok.line,
                    endCol: (tokens[blockEnd]?.col ?? tok.col) + 1,
                    children: [],
                    properties: new Map(),
                    blockStartIdx: i,
                    blockEndIdx: blockEnd,
                });
                i = blockEnd + 1;
            }
            continue;
        }

        if (tok.kind === TokenKind.Keyword && DECLARATION_KEYWORDS.has(tok.text)) {
            const keyword = tok.text;
            i++;
            skipWhitespaceAndComments();

            let name = '';
            if (i < tokens.length && (tokens[i].kind === TokenKind.Identifier || tokens[i].kind === TokenKind.TypeIdentifier || tokens[i].kind === TokenKind.Keyword)) {
                name = tokens[i].text;
                i++;
            }

            if (keyword === 'const' || keyword === 'typedef' || keyword === 'type') {
                const startLine = tok.line;
                while (i < tokens.length && !(tokens[i].kind === TokenKind.Punctuation && tokens[i].text === ';')) {
                    if (tokens[i].kind === TokenKind.Identifier || tokens[i].kind === TokenKind.TypeIdentifier) {
                        name = tokens[i].text;
                    }
                    i++;
                }
                if (i < tokens.length) i++;
                symbols.push({
                    name,
                    kind: keyword,
                    line: startLine,
                    col: tok.col,
                    endLine: tokens[i - 1]?.line ?? startLine,
                    endCol: (tokens[i - 1]?.col ?? tok.col) + 1,
                    children: [],
                    properties: new Map(),
                    blockStartIdx: -1,
                    blockEndIdx: -1,
                });
                continue;
            }

            while (i < tokens.length && !(tokens[i].kind === TokenKind.Punctuation && tokens[i].text === '{')) {
                if (tokens[i].kind === TokenKind.Punctuation && tokens[i].text === ';') {
                    break;
                }
                i++;
            }

            if (i < tokens.length && tokens[i].kind === TokenKind.Punctuation && tokens[i].text === '{') {
                const blockStart = i;
                const blockEnd = findBlockEnd(i);
                const children = parseChildren(keyword, blockStart + 1, blockEnd);
                const properties = keyword === 'table'
                    ? parseTableProperties(blockStart + 1, blockEnd)
                    : new Map<string, { startLine: number; endLine: number }>();

                symbols.push({
                    name,
                    kind: keyword,
                    line: tok.line,
                    col: tok.col,
                    endLine: tokens[blockEnd]?.line ?? tok.line,
                    endCol: (tokens[blockEnd]?.col ?? tok.col) + 1,
                    children,
                    properties,
                    blockStartIdx: blockStart,
                    blockEndIdx: blockEnd,
                });
                i = blockEnd + 1;
            }
            continue;
        }

        i++;
    }

    return { symbols, matchKinds };
}
