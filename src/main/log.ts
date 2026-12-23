// What went wrong, kept in a file on this computer: a user can show it and send it to us. Nothing is sent by itself.
import { appendFileSync, mkdirSync, renameSync, statSync } from "node:fs";
import { dirname } from "node:path";
import { formatWithOptions } from "node:util";

/** With the file before it, enough for days of errors. */
const MAX_BYTES = 1_000_000;
/** Of each error: its start says enough. */
const MAX_LENGTH = 8_000;

/**
 * What a link carries (a sign-in code, a file's signature), a token in a header or in an object: whoever
 * reads the log could use them. Each part has a length: a long text would take seconds otherwise.
 */
const withoutSecrets = (text: string) =>
    text
        .replace(/(\b[a-z][a-z-]{0,20}:\/\/[^\s?#'"<>]{1,2000}[?#])[^\s'"<>]+/gi, "$1…")
        .replace(/(\b[\w-]{0,40}(?:code|token|signature|verifier)=)[^&\s'"]+/gi, "$1…")
        .replace(/(Bearer\s+)[\w.~+/=-]+/gi, "$1…")
        .replace(/(\b\w{0,40}(?:token|password|verifier|authorization)["']?\s{0,5}(?:=>|[:=])\s{0,5}["'])[^"']+/gi, "$1…");

const sizeOf = (file: string): number => {
    try {
        return statSync(file).size;
    } catch {
        return 0;
    }
};

/** Writes there everything given to console.error, from now on. `about` starts it: the versions of the app and the system. Gives what stops it. */
export function keepLog({ file, about, maxBytes = MAX_BYTES }: { file: string; about: string; maxBytes?: number }): () => void {
    const show = console.error;
    let last = "";
    const write = (...what: unknown[]) => {
        try {
            const text = withoutSecrets(formatWithOptions({ colors: false }, ...what).slice(0, MAX_LENGTH));
            // The same one again and again would push the others out.
            if (text === last) return;
            last = text;
            if (sizeOf(file) > maxBytes) renameSync(file, `${file}.old`);
            appendFileSync(file, `${new Date().toISOString()} ${text}\n`, { mode: 0o600 });
        } catch {
            // Nowhere left to tell it.
        }
    };
    try {
        mkdirSync(dirname(file), { recursive: true });
    } catch {
        // `write` does without too.
    }
    write(about);
    console.error = (...what: unknown[]) => {
        show(...what);
        write(...what);
    };
    return () => {
        console.error = show;
    };
}
