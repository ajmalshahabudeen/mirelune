import { randomInt } from "node:crypto";

export function generateDeletionCode(): string {
  const digits = ["1", "2", "3", "4", "5", "6"];
  for (let i = digits.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [digits[i], digits[j]] = [digits[j]!, digits[i]!];
  }
  return digits.join("");
}
