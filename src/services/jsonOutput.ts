const CLOSING: Record<string, string> = {
  "{": "}",
  "[": "]",
};

export function extractJson(output: string): unknown {
  const start = output.search(/[\[{]/);
  if (start < 0) {
    throw new Error("The CLI did not return JSON.");
  }
  const stack: string[] = [];
  let inString = false;
  let escaped = false;
  for (let index = start; index < output.length; index += 1) {
    const char = output[index] ?? "";
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (char === "\\") {
        escaped = true;
      } else if (char === "\"") {
        inString = false;
      }
      continue;
    }
    if (char === "\"") {
      inString = true;
      continue;
    }
    if (char === "{" || char === "[") {
      stack.push(CLOSING[char] ?? "");
      continue;
    }
    if (char === "}" || char === "]") {
      const expected = stack.pop();
      if (expected !== char) {
        throw new Error("The CLI returned invalid JSON.");
      }
      if (stack.length === 0) {
        return JSON.parse(output.slice(start, index + 1)) as unknown;
      }
    }
  }
  throw new Error("The CLI returned incomplete JSON.");
}

export function asRecord(value: unknown): Record<string, unknown> | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return undefined;
  }
  return value as Record<string, unknown>;
}

export function readString(record: Record<string, unknown>, ...keys: string[]): string {
  for (const key of keys) {
    const value = record[key];
    if (typeof value === "string" && value.trim().length > 0) {
      return value.trim();
    }
  }
  return "";
}
