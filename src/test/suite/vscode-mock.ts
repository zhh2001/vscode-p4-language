export class Range {
    constructor(
        public startLine: number,
        public startCharacter: number,
        public endLine: number,
        public endCharacter: number
    ) {}
}

export class Diagnostic {
    public source?: string;
    public code?: string | number;
    constructor(
        public range: Range,
        public message: string,
        public severity: DiagnosticSeverity
    ) {}
}

export enum DiagnosticSeverity {
    Error = 0,
    Warning = 1,
    Information = 2,
    Hint = 3,
}
