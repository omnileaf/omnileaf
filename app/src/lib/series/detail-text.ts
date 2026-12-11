export function cleanDetailText(text: string): string {
  return text.replace(/[\n\r\t]/gu, " ").trim();
}
