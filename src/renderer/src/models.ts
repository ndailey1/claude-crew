import type { ModelOption } from '../../shared/types'

let cache: Promise<ModelOption[]> | null = null

export function loadModels(): Promise<ModelOption[]> {
  cache ??= window.api.models().then((list) => {
    if (!list.length) cache = null
    return list
  })
  return cache
}
