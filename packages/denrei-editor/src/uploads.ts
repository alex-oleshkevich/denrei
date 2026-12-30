// A placeholder lives in the shared document, but only the tab that runs its upload shows it.
export const uploadsInThisTab = new Set<string>()

export const isUploadingHere = (file_id: string) => uploadsInThisTab.has(file_id)
