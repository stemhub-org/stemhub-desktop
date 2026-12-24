import { formatDate, formatTimeAgo } from "@/lib/time";

/** "17:42", from milliseconds. */
export const timeOf = (ms: number) => new Date(ms).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });

/** After "enregistrée": "il y a 2 min", then "le 09/03/2026". */
export function savedWhen(savedAt: string): string {
    const ago = formatTimeAgo(savedAt);
    return ago === formatDate(savedAt) ? `le ${ago}` : ago;
}
