import { Badge } from "@/components/ui/Badge";
import type { AfterSave } from "../../shared/settings";
import { Option } from "./Option";

const CHOICES: readonly { value: AfterSave; title: string; text: string }[] = [
    { value: "box", title: "Show the message box", text: "In a corner of the screen, for a few seconds. Your DAW keeps the keyboard until you click the box." },
    { value: "ask", title: "Ask for a message every time", text: "The box takes the keyboard and waits. Enter adds the message, or skips it when it is empty." },
    { value: "nothing", title: "Nothing", text: "You are only told when a version couldn't go on its branch." },
];

/** What StemHub shows after each save in the DAW. */
export function AfterSaveChoices({ picked, isAdvised = false }: { picked: AfterSave; isAdvised?: boolean }) {
    return CHOICES.map(({ value, title, text }) => (
        <Option key={value} group="after-save" isPicked={picked === value} onPick={() => window.stemhub.settings.change({ afterSave: value })} title={title} text={text} badge={isAdvised && value === "box" && <Badge tone="accent">Recommended</Badge>} />
    ));
}
