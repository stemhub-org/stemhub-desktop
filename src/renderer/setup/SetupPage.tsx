import type { ReactNode } from "react";
import { SectionHeading } from "@/components/SectionHeading";

interface Props {
    step: string;
    /** Its last words are the accent. */
    title: { lead: string; accent: string };
    text: string;
    /** How it works, in a few steps. */
    points: readonly string[];
    children: ReactNode;
}

/** A page of the first launch: what it is about, and what to choose beside it. */
export function SetupPage({ step, title, text, points, children }: Props) {
    return (
        <main className="app-page mx-auto flex max-w-[1280px] flex-wrap items-start gap-x-16 gap-y-10 px-10 py-9 xl:px-18 xl:py-13">
            <div className="flex max-w-[380px] min-w-72 flex-1 flex-col gap-5">
                <p className="text-[13px] font-[550] text-foreground-muted">{step}</p>
                <SectionHeading {...title} />
                <p className="leading-relaxed text-foreground-muted">{text}</p>
                <ol className="flex flex-col gap-3 pt-1 text-sm">
                    {points.map((point, index) => (
                        <li key={point} className="flex gap-2">
                            <span aria-hidden="true" className="w-3 shrink-0 text-[13px] font-semibold text-(--focus)">{index + 1}</span>
                            {point}
                        </li>
                    ))}
                </ol>
            </div>
            <div className="flex min-w-96 flex-[1.8] flex-col gap-4">{children}</div>
        </main>
    );
}
