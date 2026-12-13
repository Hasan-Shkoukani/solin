// Set EXPO_PUBLIC_API_URL (see .env.example) to point the app at your backend, e.g. your LAN IP or tunnel URL.
export const SERVER_URL = (process.env.EXPO_PUBLIC_API_URL || "http://localhost:3000").replace(/\/+$/, "");
export const BASE_URL = `${SERVER_URL}/api`;
