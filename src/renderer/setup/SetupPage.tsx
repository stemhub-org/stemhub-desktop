import type { ReactNode } from "react";

interface Props {
    step: string;
    title: string;
    text: string;
    /** How it works, in a few steps. */
    points: readonly string[];
    children: ReactNode;
}

/** A page of the first launch: what it is about, and what to choose beside it. */
export function SetupPage({ step, title, text, points, children }: Props) {
    return (
        <main className="flex flex-wrap items-start gap-x-14 gap-y-10 px-10 py-9 xl:px-18 xl:py-14">
            <div className="flex max-w-md min-w-72 flex-1 flex-col gap-5">
                <p className="caps-label text-foreground-muted">{step}</p>
                <h1 className="font-display text-title font-extrabold uppercase">{title}</h1>
                <p className="leading-relaxed text-foreground-muted">{text}</p>
                <ol className="flex flex-col gap-2.5 pt-2 text-sm">
                    {points.map((point, index) => (
                        <li key={point} className="flex gap-3">
                            <span aria-hidden="true" className="w-4 shrink-0 font-bold dark:text-accent">{index + 1}</span>
                            {point}
                        </li>
                    ))}
                </ol>
            </div>
            <div className="flex min-w-96 flex-[1.6] flex-col gap-5">{children}</div>
        </main>
    );
}
