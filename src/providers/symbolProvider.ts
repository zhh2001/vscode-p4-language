import * as vscode from 'vscode';
import { tokenize } from '../parser/tokenizer';
import { buildSymbolTable, SymbolInfo } from '../parser/symbolTable';

const KIND_MAP: Record<string, vscode.SymbolKind> = {
    parser: vscode.SymbolKind.Class,
    control: vscode.SymbolKind.Class,
    action: vscode.SymbolKind.Method,
    table: vscode.SymbolKind.Struct,
    header: vscode.SymbolKind.Struct,
    header_union: vscode.SymbolKind.Struct,
    struct: vscode.SymbolKind.Struct,
    enum: vscode.SymbolKind.Enum,
    extern: vscode.SymbolKind.Interface,
    const: vscode.SymbolKind.Constant,
    typedef: vscode.SymbolKind.TypeParameter,
    type: vscode.SymbolKind.TypeParameter,
    package: vscode.SymbolKind.Package,
    match_kind: vscode.SymbolKind.Enum,
    state: vscode.SymbolKind.Event,
    apply: vscode.SymbolKind.Function,
};

function symbolInfoToDocSymbol(info: SymbolInfo): vscode.DocumentSymbol {
    const kind = KIND_MAP[info.kind] ?? vscode.SymbolKind.Variable;
    const detail = info.kind;
    const fullRange = new vscode.Range(
        info.line, info.col,
        info.endLine, info.endCol
    );
    const nameRange = new vscode.Range(
        info.line, info.col,
        info.line, info.col + (info.name || info.kind).length
    );

    const sym = new vscode.DocumentSymbol(
        info.name || info.kind,
        detail,
        kind,
        fullRange,
        nameRange
    );

    for (const child of info.children) {
        sym.children.push(symbolInfoToDocSymbol(child));
    }

    return sym;
}

export class P4DocumentSymbolProvider implements vscode.DocumentSymbolProvider {
    provideDocumentSymbols(
        document: vscode.TextDocument,
        _token: vscode.CancellationToken
    ): vscode.DocumentSymbol[] {
        const text = document.getText();
        const tokens = tokenize(text);
        const { symbols } = buildSymbolTable(tokens);
        return symbols.map(symbolInfoToDocSymbol);
    }
}
