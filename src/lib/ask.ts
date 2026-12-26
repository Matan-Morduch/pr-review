export const NO_ANSWER = 'The app does not answer. Check your connection and try again'

/** `fetch`, with plain words when nothing answers: the browser itself says only "Failed to fetch". */
export const ask = async (url: string, init?: RequestInit): Promise<Response> => {
  try {
    return await fetch(url, init)
  } catch (failure) {
    throw failure instanceof TypeError ? new Error(NO_ANSWER, { cause: failure }) : failure
  }
}
