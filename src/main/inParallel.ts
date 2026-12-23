/** Runs `work` on every item, a few at a time. The first failure stops the others, and is thrown once they have ended. */
export async function inParallel<T>(items: readonly T[], limit: number, cancelled: AbortSignal | undefined, work: (item: T, signal: AbortSignal) => Promise<void>): Promise<void> {
    const failed = new AbortController();
    const signal = AbortSignal.any([failed.signal, ...(cancelled ? [cancelled] : [])]);
    const waiting = items.values();
    const worker = async () => {
        for (const item of waiting) {
            signal.throwIfAborted();
            await work(item, signal);
        }
    };
    const workers = Array.from({ length: limit }, () => worker().catch((error: unknown) => failed.abort(error)));
    await Promise.all(workers);
    signal.throwIfAborted();
}
