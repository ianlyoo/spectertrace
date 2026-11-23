// Plain JSON data. Events hold nothing else, so they serialize and parse back unchanged (1.10).

export type JsonValue = null | boolean | number | string | JsonValue[] | { [key: string]: JsonValue };

export type JsonObject = { [key: string]: JsonValue };
