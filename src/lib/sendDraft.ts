export const sendDraft = async (text: string, action: (text: string) => unknown, clear: () => void): Promise<boolean> => {
  let sent = false
  try {
    sent = (await action(text)) !== false
  } catch {
    sent = false
  }
  if (sent) clear()
  return sent
}
