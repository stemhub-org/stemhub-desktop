/** The projects on this computer. */
export function LocalHome() {
    return (
        <div className="flex flex-col gap-3 px-10 py-9">
            <h1 className="font-display text-figure leading-[0.95] font-extrabold tracking-[-0.03em] uppercase">Your projects</h1>
            <p className="text-foreground-muted">Save a project in your DAW: StemHub makes a version of it.</p>
        </div>
    );
}
