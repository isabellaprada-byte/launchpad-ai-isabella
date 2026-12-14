// Each person who connects ShareFile gets their own row in `sharefile_tokens`.
// No `account` param => the original portal connection (row 1), unchanged.
const ACCOUNT_ROWS: Record<string, number> = {
  laura: 2,
};

export const DEFAULT_TOKEN_ROW = 1;

/** Returns the token row id for an account name, or null if the name is not allowed. */
export function tokenRowFor(account: string | null | undefined): number | null {
  if (!account) return DEFAULT_TOKEN_ROW;
  return Object.prototype.hasOwnProperty.call(ACCOUNT_ROWS, account) ? ACCOUNT_ROWS[account] : null;
}

// Folders that the read-only items API may expose, per account. Nothing outside
// these folders can be listed or downloaded through /api/sharefile/items.
export const ACCOUNT_FOLDER: Record<string, string> = {
  laura: 'fo517eaf-4c45-48ea-87b9-b76592f5117e',
};
