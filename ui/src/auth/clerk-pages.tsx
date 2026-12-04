import { SignIn, SignUp } from "@clerk/react"

// Clerk accepts CSS variables as values, so the prebuilt forms follow our theme, light or dark, as it switches.
const appearance = {
    variables: {
        colorBackground: "var(--card-surface)",
        colorForeground: "var(--fg-primary)",
        colorMuted: "var(--band)",
        colorMutedForeground: "var(--fg-tertiary)",
        colorPrimary: "var(--brand)",
        colorPrimaryForeground: "var(--brand-foreground)",
        colorDanger: "var(--error)",
        colorBorder: "var(--border)",
        colorInput: "var(--line-secondary)",
        colorRing: "var(--focus)",
        fontFamily: "inherit",
        borderRadius: "0.5rem",
    },
}

// Hash routing keeps Clerk's multi-step screens (factor, verify) inside our one /sign-in route.
// Both land on `/`, which sends the user to their workspace or to the name step.
export function ClerkSignIn() {
    return (
        <div className="grid min-h-svh place-items-center bg-frame p-card">
            <SignIn appearance={appearance} routing="hash" signUpUrl="/sign-up" forceRedirectUrl="/" />
        </div>
    )
}

export function ClerkSignUp() {
    return (
        <div className="grid min-h-svh place-items-center bg-frame p-card">
            <SignUp appearance={appearance} routing="hash" signInUrl="/sign-in" forceRedirectUrl="/" />
        </div>
    )
}
