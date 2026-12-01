/** Type declarations for time-context.js. Keep in sync with the exports. */
export declare function localTimeZone(): string;
export declare function zoneOffset(date: Date, timeZone: string): string;
export declare function timeContextText(input?: { now?: Date | number | string; timeZone?: string }): string;
