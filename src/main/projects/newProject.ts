// A project StemHub no longer has, or not for this user, becomes a new one: its files are still here.
import { basename } from "node:path";
import type { ApiClient } from "../api/client";
import type { Project } from "../api/schemas";
import { mainOf, projectNameFor } from "../autosave";
import type { SaveQueue } from "../saves";
import { isFollowed, type WorkingCopy } from "../workingCopies";
import { Refused } from "./refused";

type Api = Pick<ApiClient, "listProjects" | "listBranches" | "createProject">;

export class NewProjects {
    /** Those made by a try that was cut: the next one takes them, rather than making another. */
    private readonly made = new Map<string, Project>();
    private readonly going = new Map<string, Promise<void>>();

    constructor(private readonly queue: Pick<SaveQueue, "save" | "moveToProject">) {}

    /** `copy`: the file whose next version is the new project's first. The project's other files here go with it.
     * `unsent`: how many versions the user agreed to lose. Asked twice at once, it is done once. */
    make(copy: WorkingCopy, unsent: number, api: Api): Promise<void> {
        const key = `${copy.account} ${copy.project_id}`;
        const going = this.going.get(key) ?? this.run(key, copy, unsent, api).finally(() => this.going.delete(key));
        this.going.set(key, going);
        return going;
    }

    private async run(key: string, copy: WorkingCopy, unsent: number, api: Api): Promise<void> {
        const { file, account, project_id: goneId } = copy;
        if (!isFollowed(copy)) throw new Refused(`StemHub n’enregistre pas les versions de ${basename(file)}.`);
        if ((await api.listProjects()).some(({ id }) => id === goneId)) throw new Refused("Ce projet est de nouveau sur StemHub.");
        const project = this.made.get(key) ?? (await api.createProject(projectNameFor(file)));
        this.made.set(key, project);
        const main = mainOf(await api.listBranches(project.id));
        if (!main) throw new Error("The new project has no branch.");
        const isMoved = await this.queue.moveToProject({ account, goneId, projectId: project.id, branchId: main.id, file, unsent });
        if (!isMoved) throw new Refused(`${basename(file)} a été sauvegardé entre-temps. Réessaie.`);
        this.made.delete(key);
        // Now, even if auto-save is paused: the user was told so.
        await this.queue.save({ projectFile: file, message: null });
    }
}
