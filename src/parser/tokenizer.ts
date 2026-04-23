export const enum TokenKind {
    Keyword,
    Identifier,
    TypeIdentifier,
    NumberLiteral,
    SizedLiteral,
    StringLiteral,
    Operator,
    Punctuation,
    Preprocessor,
    Annotation,
    LineComment,
    BlockComment,
    Whitespace,
    Unknown,
}

export interface Token {
    kind: TokenKind;
    text: string;
    line: number;
    col: number;
    offset: number;
    length: number;
}

const KEYWORDS = new Set([
    'if', 'else', 'switch', 'return', 'exit', 'for',
    'parser', 'state', 'control', 'action', 'table', 'package',
    'extern', 'match_kind', 'apply', 'select', 'default', 'transition',
    'accept', 'reject', 'key', 'actions', 'default_action', 'entries',
    'size', 'counters', 'meters', 'implementation',
    'largest_priority_wins', 'priority_delta',
    'exact', 'ternary', 'lpm', 'range', 'optional', 'selector',
    'true', 'false', 'NoAction', 'verify',
    'header', 'header_union', 'struct', 'enum', 'typedef', 'type',
    'bit', 'int', 'varbit', 'bool', 'void', 'error', 'string',
    'const', 'in', 'out', 'inout', 'abstract',
    'value_set',
]);

const SIZED_LITERAL_RE = /^(\d+)([ws])(0x[0-9a-fA-F_]+|0b[01_]+|0o[0-7_]+|0d[0-9_]+|[0-9_]+)/;
const HEX_RE = /^0[xX][0-9a-fA-F_]+/;
const BIN_RE = /^0[bB][01_]+/;
const OCT_RE = /^0[oO][0-7_]+/;
const DEC_RE = /^[0-9][0-9_]*/;
const IDENT_RE = /^[a-zA-Z_][a-zA-Z0-9_]*/;

export function tokenize(text: string): Token[] {
    const tokens: Token[] = [];
    let pos = 0;
    let line = 0;
    let col = 0;

    function advance(n: number): void {
        for (let i = 0; i < n; i++) {
            if (text[pos + i] === '\n') {
                line++;
                col = 0;
            } else {
                col++;
            }
        }
        pos += n;
    }

    function push(kind: TokenKind, length: number): void {
        tokens.push({
            kind,
            text: text.substring(pos, pos + length),
            line,
            col,
            offset: pos,
            length,
        });
        advance(length);
    }

    while (pos < text.length) {
        const ch = text[pos];

        if (ch === ' ' || ch === '\t' || ch === '\r' || ch === '\n') {
            const startPos = pos;
            const startLine = line;
            const startCol = col;
            while (pos < text.length && (text[pos] === ' ' || text[pos] === '\t' || text[pos] === '\r' || text[pos] === '\n')) {
                advance(1);
            }
            tokens.push({
                kind: TokenKind.Whitespace,
                text: text.substring(startPos, pos),
                line: startLine,
                col: startCol,
                offset: startPos,
                length: pos - startPos,
            });
            continue;
        }

        if (ch === '/' && pos + 1 < text.length && text[pos + 1] === '/') {
            const startPos = pos;
            const startLine = line;
            const startCol = col;
            while (pos < text.length && text[pos] !== '\n') {
                advance(1);
            }
            tokens.push({
                kind: TokenKind.LineComment,
                text: text.substring(startPos, pos),
                line: startLine,
                col: startCol,
                offset: startPos,
                length: pos - startPos,
            });
            continue;
        }

        if (ch === '/' && pos + 1 < text.length && text[pos + 1] === '*') {
            const startPos = pos;
            const startLine = line;
            const startCol = col;
            advance(2);
            while (pos < text.length) {
                if (text[pos] === '*' && pos + 1 < text.length && text[pos + 1] === '/') {
                    advance(2);
                    break;
                }
                advance(1);
            }
            tokens.push({
                kind: TokenKind.BlockComment,
                text: text.substring(startPos, pos),
                line: startLine,
                col: startCol,
                offset: startPos,
                length: pos - startPos,
            });
            continue;
        }

        if (ch === '"') {
            const startPos = pos;
            const startLine = line;
            const startCol = col;
            advance(1);
            while (pos < text.length && text[pos] !== '"' && text[pos] !== '\n') {
                if (text[pos] === '\\' && pos + 1 < text.length) {
                    advance(2);
                } else {
                    advance(1);
                }
            }
            if (pos < text.length && text[pos] === '"') {
                advance(1);
            }
            tokens.push({
                kind: TokenKind.StringLiteral,
                text: text.substring(startPos, pos),
                line: startLine,
                col: startCol,
                offset: startPos,
                length: pos - startPos,
            });
            continue;
        }

        if (ch === '#') {
            const startPos = pos;
            const startLine = line;
            const startCol = col;
            while (pos < text.length && text[pos] !== '\n') {
                advance(1);
            }
            tokens.push({
                kind: TokenKind.Preprocessor,
                text: text.substring(startPos, pos),
                line: startLine,
                col: startCol,
                offset: startPos,
                length: pos - startPos,
            });
            continue;
        }

        if (ch === '@') {
            const startPos = pos;
            const startLine = line;
            const startCol = col;
            advance(1);
            const m = text.substring(pos).match(IDENT_RE);
            if (m) {
                advance(m[0].length);
            }
            tokens.push({
                kind: TokenKind.Annotation,
                text: text.substring(startPos, pos),
                line: startLine,
                col: startCol,
                offset: startPos,
                length: pos - startPos,
            });
            continue;
        }

        if (ch >= '0' && ch <= '9') {
            const rest = text.substring(pos);
            const sm = rest.match(SIZED_LITERAL_RE);
            if (sm) {
                push(TokenKind.SizedLiteral, sm[0].length);
                continue;
            }
            const hm = rest.match(HEX_RE);
            if (hm) {
                push(TokenKind.NumberLiteral, hm[0].length);
                continue;
            }
            const bm = rest.match(BIN_RE);
            if (bm) {
                push(TokenKind.NumberLiteral, bm[0].length);
                continue;
            }
            const om = rest.match(OCT_RE);
            if (om) {
                push(TokenKind.NumberLiteral, om[0].length);
                continue;
            }
            const dm = rest.match(DEC_RE);
            if (dm) {
                push(TokenKind.NumberLiteral, dm[0].length);
                continue;
            }
        }

        if ((ch >= 'a' && ch <= 'z') || (ch >= 'A' && ch <= 'Z') || ch === '_') {
            const m = text.substring(pos).match(IDENT_RE);
            if (m) {
                const word = m[0];
                if (KEYWORDS.has(word)) {
                    push(TokenKind.Keyword, word.length);
                } else if (word[0] >= 'A' && word[0] <= 'Z') {
                    push(TokenKind.TypeIdentifier, word.length);
                } else {
                    push(TokenKind.Identifier, word.length);
                }
                continue;
            }
        }

        const threeChar = text.substring(pos, pos + 3);
        if (threeChar === '&&&' || threeChar === '|+|' || threeChar === '|-|') {
            push(TokenKind.Operator, 3);
            continue;
        }

        const twoChar = text.substring(pos, pos + 2);
        if (twoChar === '==' || twoChar === '!=' || twoChar === '<=' || twoChar === '>='
            || twoChar === '&&' || twoChar === '||' || twoChar === '<<' || twoChar === '>>'
            || twoChar === '++' || twoChar === '..' || twoChar === '?:') {
            push(TokenKind.Operator, 2);
            continue;
        }

        if ('+-*/%&|^~!<>=?:'.includes(ch)) {
            push(TokenKind.Operator, 1);
            continue;
        }

        if ('{}[]();,.'.includes(ch)) {
            push(TokenKind.Punctuation, 1);
            continue;
        }

        push(TokenKind.Unknown, 1);
    }

    return tokens;
}
