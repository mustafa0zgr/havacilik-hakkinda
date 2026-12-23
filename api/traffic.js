// Vercel: GET /api/traffic — Cloudflare fonksiyonunun aynısı (Vercel'de caches.default yok; önbelleği Cache-Control başlığı yapar)
import { onRequestGet } from '../functions/api/traffic.js';
export const GET = request => onRequestGet({ request });
