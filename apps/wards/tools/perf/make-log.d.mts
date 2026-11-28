export function header(): string;
export function footer(): string;
export function call(n: number): string;
export function logOfCalls(count: number): string;
export function generate(options?: { out?: string; calls?: number; sizes?: boolean }): { file: string; bytes: number }[];
