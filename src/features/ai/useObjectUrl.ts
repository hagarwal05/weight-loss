import { useEffect, useState } from 'react'

/**
 * A preview URL for a blob, made while the component is mounted and revoked when it changes or goes
 * away. Creating it in an effect (not in the file-picked handler) means a sheet that closes while a
 * photo is still being resized can never leave an unrevoked URL pinning the blob.
 */
export function useObjectUrl(blob: Blob | null | undefined): string | null {
  const [url, setUrl] = useState<string | null>(null)
  useEffect(() => {
    if (!blob) {
      setUrl(null)
      return
    }
    const next = URL.createObjectURL(blob)
    setUrl(next)
    return () => {
      URL.revokeObjectURL(next)
    }
  }, [blob])
  return url
}
