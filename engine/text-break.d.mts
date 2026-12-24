export type TextUnit = {text: string; space: boolean};
export function hasUnspaced(text: unknown): boolean;
export function textWidth(text: string): number;
export function textUnits(text: unknown, options?: {words?: boolean}): TextUnit[];
export function breakLines(text: unknown, perLine: number, widthOf?: (text: string) => number, space?: number): string[];
export function spaceBetween(before: string, after: string): boolean;
export function joinText(parts: string[]): string;
