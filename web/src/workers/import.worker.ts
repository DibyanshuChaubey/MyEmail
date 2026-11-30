import { processFiles } from '../lib/processing'

self.onmessage = async (event: MessageEvent<File[]>) => {
  try {
    const batch = await processFiles(event.data)
    self.postMessage({ ok: true, batch })
  } catch (error) {
    self.postMessage({
      ok: false,
      error: error instanceof Error ? error.message : String(error),
    })
  }
}

