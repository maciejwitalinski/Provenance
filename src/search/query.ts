export const buildMatchExpression = (rawQuery: string): string => {
  const tokens = rawQuery
    .split(/\s+/)
    .map((token) => token.replace(/"/g, '').trim())
    .filter((token) => /[\p{L}\p{N}]/u.test(token));
  return tokens.map((token) => `"${token}"`).join(' OR ');
};