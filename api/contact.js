// Vercel: POST /api/contact — Cloudflare fonksiyonunun aynısı; ortam değişkenleri Vercel → Settings → Environment Variables'tan gelir
import { onRequestPost } from '../functions/api/contact.js';
export const POST = request => onRequestPost({ request, env: process.env });
