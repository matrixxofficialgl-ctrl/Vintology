/** For the browser too, so this file stays free of the (large) chat rules. */
export const CHAT_LIMITS = {
  message: 2000,
  file: 5 * 1024 * 1024,
  filesPerChat: 10,
  tags: 8,
  page: 100, // messages sent to a browser at once
} as const;
