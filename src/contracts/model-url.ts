export function validRepository(input: string) {
  try {
    const url = new URL(input)
    return (
      url.protocol === 'https:' &&
      !url.username &&
      !url.password &&
      !url.search &&
      !url.hash &&
      !url.port &&
      ((url.hostname === 'huggingface.co' && /^\/[a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.-]+\/?$/.test(url.pathname)) ||
        (url.hostname === 'modelscope.cn' &&
          /^\/models\/[a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.-]+\/?$/.test(url.pathname)))
    )
  } catch {
    return false
  }
}
