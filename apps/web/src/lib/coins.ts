/** Formats a coin or count with thousands separators (fixed locale so server and client agree). */
export const formatCoins = (n: number): string => n.toLocaleString("en-US");
