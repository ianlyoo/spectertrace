export const ALLOWED_URLS: readonly string[];
export function checkText(name: string, text: string): string[];
export function checkDist(dir: string): { problems: string[]; bytes: number; files: number };
export const SAMPLE_CHUNK: RegExp;
