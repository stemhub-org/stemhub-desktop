import type { ReactNode } from "react";
import type { LocalProjects } from "../../shared/projects";
import { Sidebar } from "./project/Sidebar";

/** A page beside the list of projects. `current`: the project's id, or "settings". Another one starts anew, at its top. */
export function WithSidebar({ projects, current, children }: { projects: LocalProjects | null; current: string; children: ReactNode }) {
    return (
        <div className="grid h-full grid-cols-[14.5rem_minmax(0,1fr)]">
            <Sidebar projects={projects} current={current} />
            <div key={current} className="min-w-0 overflow-y-auto px-8 py-6">{children}</div>
        </div>
    );
}
