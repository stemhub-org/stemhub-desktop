// How a branch is called in a sentence, in the pages and in the app core's messages.
import { MAIN_BRANCH, MAIN_BRANCH_LABEL } from "@/lib/branchName";
import { isSameBranchName } from "./projects";

/** "le mix original", or the branch's name. "Le" starts a sentence; "du" is for what belongs to it. */
export function inText(name: string, article: "le" | "Le" | "du" = "le"): string {
    if (name === MAIN_BRANCH) return `${article} mix original`;
    return article === "du" ? `de la variante ${name}` : name;
}

/** Two branches can't look the same on screen: what main is called there is taken too. */
export const isBranchNameTaken = (name: string, names: readonly string[]): boolean => [MAIN_BRANCH_LABEL, ...names].some((other) => isSameBranchName(other, name));
