import './mock-vscode';

import * as assert from 'assert';

const P4C_DIAG_RE = /^(.+?):(\d+):(\d+):\s*(error|warning|info):\s*(.+)$/;

function parseP4cOutput(output: string, currentFile: string): { line: number; col: number; severity: string; message: string }[] {
    const diags: { line: number; col: number; severity: string; message: string }[] = [];
    const lines = output.split('\n');
    const normalize = (p: string) => p.replace(/\\/g, '/').replace(/\/+$/, '');
    for (const line of lines) {
        const m = line.match(P4C_DIAG_RE);
        if (!m) continue;
        const [, file, lineStr, colStr, severity, message] = m;
        if (normalize(file) !== normalize(currentFile)) continue;
        diags.push({
            line: Math.max(0, parseInt(lineStr, 10) - 1),
            col: Math.max(0, parseInt(colStr, 10) - 1),
            severity,
            message,
        });
    }
    return diags;
}

suite('P4c Output Parser', () => {
    test('parses error line', () => {
        const output = '/home/user/test.p4:10:5: error: expected declaration';
        const diags = parseP4cOutput(output, '/home/user/test.p4');
        assert.strictEqual(diags.length, 1);
        assert.strictEqual(diags[0].line, 9);
        assert.strictEqual(diags[0].col, 4);
        assert.strictEqual(diags[0].severity, 'error');
        assert.strictEqual(diags[0].message, 'expected declaration');
    });

    test('parses warning line', () => {
        const output = '/tmp/foo.p4:42:1: warning: unused variable';
        const diags = parseP4cOutput(output, '/tmp/foo.p4');
        assert.strictEqual(diags.length, 1);
        assert.strictEqual(diags[0].severity, 'warning');
    });

    test('parses info line', () => {
        const output = '/tmp/foo.p4:1:1: info: compiling with p4c-bm2-ss';
        const diags = parseP4cOutput(output, '/tmp/foo.p4');
        assert.strictEqual(diags.length, 1);
        assert.strictEqual(diags[0].severity, 'info');
    });

    test('filters out diagnostics from other files', () => {
        const output = '/other/file.p4:5:1: error: syntax error\n/my/file.p4:10:1: error: type mismatch';
        const diags = parseP4cOutput(output, '/my/file.p4');
        assert.strictEqual(diags.length, 1);
        assert.strictEqual(diags[0].message, 'type mismatch');
    });

    test('parses multiple diagnostics', () => {
        const output = [
            '/test.p4:1:1: error: first error',
            '/test.p4:5:10: warning: a warning',
            '/test.p4:20:3: error: second error',
        ].join('\n');
        const diags = parseP4cOutput(output, '/test.p4');
        assert.strictEqual(diags.length, 3);
    });

    test('handles empty output', () => {
        const diags = parseP4cOutput('', '/test.p4');
        assert.strictEqual(diags.length, 0);
    });

    test('ignores non-diagnostic lines', () => {
        const output = 'some random text\n/test.p4:1:1: error: real error\nmore text';
        const diags = parseP4cOutput(output, '/test.p4');
        assert.strictEqual(diags.length, 1);
    });

    test('handles line/col 1-indexed to 0-indexed', () => {
        const output = '/test.p4:1:1: error: at start';
        const diags = parseP4cOutput(output, '/test.p4');
        assert.strictEqual(diags[0].line, 0);
        assert.strictEqual(diags[0].col, 0);
    });

    test('handles Windows-style paths', () => {
        const output = 'C:\\Users\\test\\file.p4:5:3: error: some error';
        const diags = parseP4cOutput(output, 'C:/Users/test/file.p4');
        assert.strictEqual(diags.length, 1);
    });
});
