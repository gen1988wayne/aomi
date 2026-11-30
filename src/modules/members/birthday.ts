/**
 * Birthday greetings (shared, browser-safe): fill the owner's message and
 * build a WhatsApp link (wa.me) that opens a chat with the text ready to send.
 */
export type BirthdayFill = { name: string; cafe: string; voucher: string; link: string };

export const BIRTHDAY_MESSAGE_MAX = 500;

/** Replace {name}, {cafe}, {voucher} and {link}; tidy spaces left by an empty value. */
export function fillBirthdayMessage(template: string, v: BirthdayFill): string {
  return template
    .replace(/\{(name|cafe|voucher|link)\}/g, (_, k: keyof BirthdayFill) => v[k] ?? "")
    .replace(/[ \t]{2,}/g, " ")
    .trim();
}

/** WhatsApp chat link for an E.164 phone (+60123456789) with the message filled in. */
export function whatsappLink(phoneE164: string, text: string): string {
  return `https://wa.me/${phoneE164.replace(/\D/g, "")}?text=${encodeURIComponent(text)}`;
}

