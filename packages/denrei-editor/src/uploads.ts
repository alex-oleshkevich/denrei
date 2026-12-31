// A placeholder lives in the shared document, but only the tab that runs its upload shows it.
export const uploadsInThisTab = new Map<string, "pending" | "error">()

export const isUploadingHere = (file_id: string) => uploadsInThisTab.get(file_id) === "pending"
