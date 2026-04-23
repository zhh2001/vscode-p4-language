import { Token, TokenKind } from './tokenizer';

export interface BracketError {
    line: number;
    col: number;
    length: number;
    message: string;
}

interface BracketInfo {
    char: string;
    line: number;
    col: number;
}

const OPEN_BRACKETS: Record<string, string> = { '{': '}', '(': ')', '[': ']' };
const CLOSE_BRACKETS: Record<string, string> = { '}': '{', ')': '(', ']': '[' };

export function matchBrackets(tokens: Token[]): BracketError[] {
    const errors: BracketError[] = [];
    const stack: BracketInfo[] = [];

    for (const token of tokens) {
        if (token.kind !== TokenKind.Punctuation) continue;
        const ch = token.text;

        if (ch in OPEN_BRACKETS) {
            stack.push({ char: ch, line: token.line, col: token.col });
        } else if (ch in CLOSE_BRACKETS) {
            const expected = CLOSE_BRACKETS[ch];
            if (stack.length === 0) {
                errors.push({
                    line: token.line,
                    col: token.col,
                    length: 1,
                    message: `Unmatched closing '${ch}'`,
                });
            } else if (stack[stack.length - 1].char !== expected) {
                const top = stack.pop()!;
                errors.push({
                    line: token.line,
                    col: token.col,
                    length: 1,
                    message: `Mismatched bracket: expected '${OPEN_BRACKETS[top.char]}' to close '${top.char}' at line ${top.line + 1}, but found '${ch}'`,
                });
            } else {
                stack.pop();
            }
        }
    }

    for (const unclosed of stack) {
        errors.push({
            line: unclosed.line,
            col: unclosed.col,
            length: 1,
            message: `Unclosed '${unclosed.char}'`,
        });
    }

    return errors;
}
