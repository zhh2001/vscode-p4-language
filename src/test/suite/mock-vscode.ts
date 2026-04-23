class MockRange {
    constructor(
        public readonly startLine: number,
        public readonly startCharacter: number,
        public readonly endLine: number,
        public readonly endCharacter: number
    ) {}
}

class MockDiagnostic {
    public source?: string;
    public code?: string | number;
    constructor(
        public readonly range: MockRange,
        public readonly message: string,
        public readonly severity: number
    ) {}
}

const MockDiagnosticSeverity = {
    Error: 0,
    Warning: 1,
    Information: 2,
    Hint: 3,
};

const vscodeModule = {
    Range: MockRange,
    Diagnostic: MockDiagnostic,
    DiagnosticSeverity: MockDiagnosticSeverity,
    languages: { createDiagnosticCollection: () => ({}) },
    workspace: { getConfiguration: () => ({ get: () => undefined }) },
    window: {},
};

// Register the mock before any rule files are imported
const Module = require('module');
const originalRequire = Module.prototype.require;
Module.prototype.require = function (id: string) {
    if (id === 'vscode') return vscodeModule;
    return originalRequire.apply(this, arguments);
};

export { MockRange as Range, MockDiagnostic as Diagnostic, MockDiagnosticSeverity as DiagnosticSeverity };
