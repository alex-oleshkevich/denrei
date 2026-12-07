import { lazyEditor } from "./DocumentEditor"
import { RichTextView } from "./RichTextView"
import type { CommentEditorProps } from "./types"

export function CommentEditor({ onChange, ...props }: CommentEditorProps) {
    return lazyEditor(
        { ...props, variant: "compact", onCommit: onChange },
        <RichTextView
            markdown={props.value}
            renderReference={props.renderReference}
            variant="compact"
            empty={<p className="text-fg-tertiary">{props.placeholder}</p>}
        />,
    )
}
