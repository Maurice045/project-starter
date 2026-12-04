const TOKEN_PATTERN = /\{\{([A-Z0-9_]+)\}\}/g;

export function applyVariables(content: string, variables: Readonly<Record<string, string>>): string {
  return content.replace(TOKEN_PATTERN, (match, key: string) => {
    const value = variables[key];
    return value === undefined ? match : value;
  });
}
