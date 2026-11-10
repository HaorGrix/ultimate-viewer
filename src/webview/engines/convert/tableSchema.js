/* Infers a JSON Schema (draft 2020-12) from a table model: one property per column with its types, nullability, a string format
 * (date, date-time) when every value has it, and an enum when a column holds fewer than 20 different values that repeat.
 * The schema describes the rows that were read; it is a starting point, not a guarantee about other data. Pure logic.
 * Classic script (window.UVTableSchema) and CommonJS for the Node tests. Needs UVTableModel. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory(require('./tableModel.js'));
    else root.UVTableSchema = factory(root.UVTableModel);
})(typeof self !== 'undefined' ? self : this, function (M) {
    'use strict';

    const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
    const DATETIME_RE = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?$/;

    /** JSON Schema type of one value, or null for a missing value. */
    function typeOf(v) {
        if (v === null || v === undefined) return 'null';
        if (typeof v === 'boolean') return 'boolean';
        if (typeof v === 'bigint') return 'integer';
        if (typeof v === 'number') return Number.isInteger(v) ? 'integer' : Number.isFinite(v) ? 'number' : 'string';
        if (Array.isArray(v)) return 'array';
        if (v instanceof Map) return 'object';
        if (typeof v === 'object' && !(v instanceof Date) && !(v instanceof Uint8Array) && !(typeof v.count === 'number' && typeof v.unit === 'string')) return 'object';
        return 'string';
    }

    const kindKey = (v) => (typeof v) + ':' + String(v);

    function columnSchema(rows, c, hint) {
        const types = new Set();
        let nonNull = 0;
        let absent = 0;
        let nulls = 0;
        const distinct = new Map();
        let overflow = false;
        let allDate = true;
        let allDateTime = true;
        let strings = 0;
        let itemTypes = null;
        for (const row of rows) {
            const raw = row[c];
            if (raw === undefined) absent++;
            let v = M.plain(raw);
            if (v === null || v === undefined) { nulls++; continue; }
            nonNull++;
            if (hint && (hint.decimalScale != null || hint.timeUnit || hint.durationUnit) && (typeof v === 'number' || typeof v === 'bigint')) v = String(v);
            const t = typeOf(v);
            types.add(t);
            if (t === 'string') {
                strings++;
                if (v instanceof Date) { allDate = false; } else if (typeof v === 'string') { if (!DATE_RE.test(v)) allDate = false; if (!DATETIME_RE.test(v) && !DATE_RE.test(v)) allDateTime = false; } else { allDate = false; allDateTime = false; }
            }
            if (t === 'array') {
                itemTypes = itemTypes || new Set();
                for (const x of v.slice(0, 50)) itemTypes.add(typeOf(x));
            }
            if (!overflow && (t === 'string' || t === 'integer' || t === 'number' || t === 'boolean') && !(v instanceof Date) && !(v instanceof Uint8Array)) {
                distinct.set(kindKey(v), v);
                if (distinct.size > M.LIMITS.ENUM_MAX) overflow = true;
            } else if (t !== 'string' && t !== 'integer' && t !== 'number' && t !== 'boolean') overflow = true;
            else if (v instanceof Date || v instanceof Uint8Array) overflow = true;
        }
        if (types.has('integer') && types.has('number')) types.delete('integer');
        const list = Array.from(types).sort();
        const schema = {};
        const nullable = nulls > 0;
        if (list.length === 0) schema.type = 'null';
        else schema.type = list.length === 1 && !nullable ? list[0] : list.concat(nullable ? ['null'] : []);
        if (list.length === 1 && list[0] === 'string' && strings === nonNull && nonNull > 0) {
            if (allDate) schema.format = 'date';
            else if (allDateTime) schema.format = 'date-time';
        }
        if (list.length === 1 && list[0] === 'array' && itemTypes && itemTypes.size) {
            const it = Array.from(itemTypes).filter((x) => x !== 'null').sort();
            schema.items = it.length === 1 ? { type: it[0] } : it.length > 1 ? { type: it } : {};
        }
        if (!overflow && distinct.size >= 1 && nonNull >= 2 * distinct.size && nonNull >= 4 && !schema.format) {
            const values = Array.from(distinct.values());
            schema.enum = nullable ? values.concat([null]) : values;
        }
        return { schema, required: absent === 0 && nulls === 0 };
    }

    /** JSON text of a value inside a schema (BigInt enum values stay digits when safe, else strings). */
    const lit = (v) => M.jsonText(v, null, M.newStats(), 0);

    function schemaText(schema, indent) {
        const pad = ' '.repeat(indent);
        const parts = [];
        for (const [k, v] of Object.entries(schema)) {
            if (k === 'enum') parts.push(pad + '  "enum": [' + v.map(lit).join(', ') + ']');
            else parts.push(pad + '  ' + JSON.stringify(k) + ': ' + JSON.stringify(v));
        }
        return '{\n' + parts.join(',\n') + '\n' + pad + '}';
    }

    /** The schema for a model as { text, warnings }. */
    function infer(model) {
        const props = [];
        const required = [];
        const warnings = [];
        let bigint = 0;
        let enums = 0;
        model.names.forEach((name, c) => {
            const { schema, required: req } = columnSchema(model.rows, c, model.hints[c]);
            if (req && model.rows.length > 0) required.push(name);
            if (schema.enum) enums++;
            for (const row of model.rows) { if (typeof row[c] === 'bigint' && (row[c] > BigInt(M.SAFE) || row[c] < -BigInt(M.SAFE))) { bigint++; break; } }
            props.push('      ' + JSON.stringify(name) + ': ' + schemaText(schema, 6));
        });
        const text = '{\n  "$schema": "https://json-schema.org/draft/2020-12/schema",\n  "type": "array",\n  "items": {\n    "type": "object",\n    "properties": {\n' + props.join(',\n') + '\n    },\n    "required": ' + JSON.stringify(required) + ',\n    "additionalProperties": true\n  }\n}\n';
        warnings.push('The schema is inferred from the ' + model.rows.length.toLocaleString('en-US') + ' row' + (model.rows.length === 1 ? '' : 's') + ' read. Other data may not fit it. Check it before you rely on it.');
        if (enums) warnings.push(enums + ' column' + (enums === 1 ? ' has' : 's have') + ' an enum, guessed because it holds fewer than 20 different values that repeat. Remove it if the list is not closed.');
        if (bigint) warnings.push(bigint + ' column' + (bigint === 1 ? ' holds' : 's hold') + ' integers beyond 2^53. The type is integer, but JSON readers that use 64-bit floats will lose digits.');
        warnings.push('A column is required only when every row has a non-null value. Minimum, maximum and length limits are not inferred.');
        return { text, warnings };
    }

    return { infer, columnSchema, typeOf };
});
