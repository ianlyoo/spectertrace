// Plain JSON data. Events hold nothing else, so they serialize and parse back unchanged (1.10).

export type JsonValue = null | boolean | number | string | JsonValue[] | { [key: string]: JsonValue };

export type JsonObject = { [key: string]: JsonValue };

// Maximum nesting of arrays and objects inside one JSON value. The line readers reject deeper records, and the
// validator applies the same cap to each field of an Event (counted from the field's own value), so a record the
// readers accept is never invalid only because it is wrapped in an Event.
export const MAX_JSON_DEPTH = 64;
