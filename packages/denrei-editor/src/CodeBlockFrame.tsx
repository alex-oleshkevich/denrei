import { CopyButton } from "@denrei/kit/components/app/copy-button"
import { Button } from "@denrei/kit/components/ui/button"
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuTrigger,
} from "@denrei/kit/components/ui/dropdown-menu"
import { memo, type ReactNode } from "react"
import { CODE_LANGUAGES } from "./highlight"

export type CodeBlockFrameProps = {
    code: string | (() => string)
    language?: string | null
    onLanguageChange?: (language: string | null) => void
    children: ReactNode
}

const CodeToolbar = memo(function CodeToolbar({
    code,
    language,
    onLanguageChange,
}: Omit<CodeBlockFrameProps, "children">) {
    return (
        <div
            data-slot="code-toolbar"
            contentEditable={false}
            className="absolute top-3 right-2 flex items-center gap-controls-1"
        >
            {onLanguageChange && (
                <DropdownMenu>
                    <DropdownMenuTrigger
                        render={
                            <Button
                                variant="ghost"
                                size="sm"
                                aria-label={`Code language: ${language || "Plain text"}`}
                                className="max-md:min-w-touch"
                            />
                        }
                    >
                        {language || "Plain text"}
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="max-h-72 w-auto min-w-32">
                        <DropdownMenuItem onClick={() => onLanguageChange(null)}>Plain text</DropdownMenuItem>
                        {CODE_LANGUAGES.map((option) => (
                            <DropdownMenuItem key={option} onClick={() => onLanguageChange(option)}>
                                {option}
                            </DropdownMenuItem>
                        ))}
                    </DropdownMenuContent>
                </DropdownMenu>
            )}
            <CopyButton text={code} what="code" />
        </div>
    )
})

export function CodeBlockFrame({ code, language, onLanguageChange, children }: CodeBlockFrameProps) {
    return (
        <div data-slot="code-block" className="relative">
            <CodeToolbar code={code} language={language} onLanguageChange={onLanguageChange} />
            <pre>{children}</pre>
        </div>
    )
}
