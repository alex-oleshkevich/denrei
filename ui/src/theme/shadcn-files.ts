/** Installed shadcn components (never edited, so the guards skip them); their stories are ours and stay checked. */
export function isShadcnFile(path: string): boolean {
    return path.includes("/components/ui/") && !path.endsWith(".stories.tsx")
}
