import { CAPS, type ChangeItem, type ChangeSummary, clip, emptySummary } from './types';

export interface TableCount {
    readonly name: string;
    readonly rows: number;
}

export interface SqliteFacts {
    /** Schema statements by object key ("table users", "index idx_users"). */
    readonly schema: ReadonlyMap<string, string>;
    readonly tables: readonly TableCount[];
}

/** Reads the schema statements out of the text the extraction core writes for a database ("Schema:" and a blank line). */
export function parseSchemaText(text: string): Map<string, string> {
    const schema = new Map<string, string>();
    const start = text.indexOf('Schema:\n');
    if (start < 0) return schema;
    const rest = text.slice(start + 'Schema:\n'.length);
    const end = rest.indexOf('\n\n');
    const block = end < 0 ? rest : rest.slice(0, end);
    for (const raw of block.split(/;\n(?=CREATE |-- )/)) {
        const statement = raw.replace(/;\s*$/, '').trim();
        if (statement === '') continue;
        const other = /^-- (\w+) (\S+) \(definition, never executed\)/.exec(statement);
        const table = /^CREATE\s+TABLE\s+(?:IF NOT EXISTS\s+)?("(?:[^"]|"")+"|\[[^\]]+\]|`[^`]+`|[^\s(]+)/i.exec(statement);
        const key = other ? `${other[1]} ${other[2]}` : table ? `table ${table[1].replace(/^["[`]|["\]`]$/g, '')}` : `statement ${statement.slice(0, 60)}`;
        schema.set(key, statement);
    }
    return schema;
}

export function compareSqlite(before: SqliteFacts, after: SqliteFacts, sizeBefore: number, sizeAfter: number): ChangeSummary {
    const schemaItems: ChangeItem[] = [];
    let schemaTotal = 0;
    const note = (item: ChangeItem): void => {
        schemaTotal++;
        if (schemaItems.length < CAPS.itemsPerGroup) schemaItems.push(item);
    };
    for (const [key, sql] of before.schema) {
        const next = after.schema.get(key);
        if (next === undefined) note({ change: 'removed', location: key, before: clip(sql) });
        else if (next !== sql) note({ change: 'changed', location: key, before: clip(sql), after: clip(next) });
    }
    for (const [key, sql] of after.schema) if (!before.schema.has(key)) note({ change: 'added', location: key, after: clip(sql) });

    const old = new Map(before.tables.map((t) => [t.name, t.rows]));
    const rowItems: ChangeItem[] = [];
    let rowTotal = 0;
    const count = (item: ChangeItem): void => {
        rowTotal++;
        if (rowItems.length < CAPS.itemsPerGroup) rowItems.push(item);
    };
    for (const t of after.tables) {
        const was = old.get(t.name);
        if (was === undefined) count({ change: 'added', location: t.name, after: `${t.rows} rows` });
        else if (was !== t.rows) count({ change: 'changed', location: t.name, before: `${was} rows`, after: `${t.rows} rows` });
    }
    const now = new Set(after.tables.map((t) => t.name));
    for (const t of before.tables) if (!now.has(t.name)) count({ change: 'removed', location: t.name, before: `${t.rows} rows` });

    const total = schemaTotal + rowTotal;
    if (total === 0) return emptySummary('sqlite', sizeBefore, sizeAfter);
    return {
        status: 'changed',
        engine: 'sqlite',
        headline: { area: rowTotal > 0 && schemaTotal === 0 ? 'tables' : schemaTotal > 0 && rowTotal === 0 ? 'schema' : 'mixed', count: total },
        groups: [
            ...(schemaTotal > 0 ? [{ area: 'schema' as const, total: schemaTotal, items: schemaItems }] : []),
            ...(rowTotal > 0 ? [{ area: 'tables' as const, total: rowTotal, items: rowItems }] : []),
        ],
        sizeBefore,
        sizeAfter,
    };
}
