/** ASCII C0 bytes are forbidden in identifiers and request headers. */
export function hasControl(text: string, includeDelete = true) {
  for (let i = 0; i < text.length; i++) {
    const byte = text.charCodeAt(i)
    if (byte < 32 || (includeDelete && byte === 127)) return true
  }
  return false
}
