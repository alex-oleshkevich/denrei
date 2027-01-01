import { RowTitleLink } from "@denrei/kit/components/app/list"
import { RowMenu, type RowMenuAction } from "@denrei/kit/components/app/row-menu"
import { SettingsRow } from "@denrei/kit/components/app/settings/layout"
import type { ReactElement, ReactNode } from "react"
import { leavesRow } from "@/commands"

export const urlHost = (url: string) => (URL.canParse(url) ? new URL(url).host : url)

export type SettingsLinkRowProps = {
    icon: ReactNode
    title: string
    description: string
    status: ReactNode
    link: ReactElement
    getActions: () => readonly RowMenuAction[]
    /** Tells when focus enters or leaves the row, so its commands act on it. */
    onFocusChange?: (isFocused: boolean) => void
}

export function SettingsLinkRow({
    icon,
    title,
    description,
    status,
    link,
    getActions,
    onFocusChange,
}: SettingsLinkRowProps) {
    return (
        <SettingsRow
            className="relative transition-colors duration-150 hover:bg-band hover:duration-0"
            onFocus={() => onFocusChange?.(true)}
            onBlur={(event) => {
                if (leavesRow(event)) onFocusChange?.(false)
            }}
            icon={icon}
            title={
                <RowTitleLink link={link} className="block truncate text-fg-primary">
                    <span title={title}>{title}</span>
                </RowTitleLink>
            }
            description={
                <span className="block truncate" title={description}>
                    {description}
                </span>
            }
            meta={status}
            menu={<RowMenu className="relative" label={`Actions for ${title}`} getActions={getActions} />}
        />
    )
}
