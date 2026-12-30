export type Message = () => string;

export interface WordingByWidth {
  readonly onPhones: Message;
  readonly fromMedium: Message;
}

export function atEveryWidth(message: Message): WordingByWidth {
  return { onPhones: message, fromMedium: message };
}

/** Words that name the device or speak of it, whichever width its window has. */
export interface WordingByDevice {
  readonly onPhones: Message;
  readonly elsewhere: Message;
}

export function onEveryDevice(message: Message): WordingByDevice {
  return { onPhones: message, elsewhere: message };
}
