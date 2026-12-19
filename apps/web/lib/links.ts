export const siteUrl = "https://mirelune.vercel.app/"

export function absoluteUrl(path: string) {
  return new URL(path, siteUrl).href
}

export const repository = "https://github.com/ajmalshahabudeen/mirelune"
export const androidRelease = repository + "/releases/latest"
export const contribute = repository + "/blob/master/CONTRIBUTING.md"
