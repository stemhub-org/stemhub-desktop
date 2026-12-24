import { Badge } from "@/components/ui/Badge";
import type { AfterSave } from "../../shared/settings";
import { Option } from "./Option";

const choicesWith = (dawName: string): readonly { value: AfterSave; title: string; text: string }[] => [
    { value: "box", title: "Afficher la fenêtre dans le coin", text: `${dawName} garde le clavier : clique sur la fenêtre pour écrire.` },
    { value: "ask", title: "Demander un message à chaque fois", text: "La fenêtre prend le clavier : écris tout de suite, Échap pour passer." },
    { value: "nothing", title: "Rien", text: "Les versions sont enregistrées en silence. StemHub te prévient seulement si une version n’a pas pu aller sur sa variante." },
];

/** What StemHub shows after each save in the DAW. */
export function AfterSaveChoices({ picked, dawName = "Ton logiciel", isAdvised = false }: { picked: AfterSave; dawName?: string; isAdvised?: boolean }) {
    return choicesWith(dawName).map(({ value, title, text }) => (
        <Option key={value} group="after-save" isPicked={picked === value} onPick={() => window.stemhub.settings.change({ afterSave: value })} title={title} text={text} badge={isAdvised && value === "box" && <Badge tone="accent">Recommandé</Badge>} />
    ));
}
