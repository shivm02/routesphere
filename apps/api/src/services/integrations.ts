import crypto from 'crypto';
import nodemailer from 'nodemailer';
import { env } from '../config/env';
import { logger } from '../config/logger';

const CITY_COORDS: Record<string, { lat: number; lng: number }> = {
  'san francisco': { lat: 37.7749, lng: -122.4194 },
  oakland: { lat: 37.8044, lng: -122.2712 },
  'san jose': { lat: 37.3382, lng: -121.8863 },
  'san mateo': { lat: 37.563, lng: -122.3255 },
  'santa clara': { lat: 37.3541, lng: -121.9552 },
  fremont: { lat: 37.5485, lng: -121.9886 },
  cupertino: { lat: 37.323, lng: -122.0322 },
  'palo alto': { lat: 37.4419, lng: -122.143 },
  sacramento: { lat: 38.5816, lng: -121.4944 },
};

async function withRetries<T>(op: string, fn: () => Promise<T>, maxAttempts = 3, baseDelayMs = 80): Promise<T> {
  let lastError: unknown;
  for (let i = 1; i <= maxAttempts; i++) {
    try { return await fn(); } catch (err) {
      lastError = err;
      logger.warn({ op, attempt: i, err }, 'Integration retry');
      if (i < maxAttempts) await new Promise((r) => setTimeout(r, baseDelayMs * Math.pow(2, i - 1)));
    }
  }
  throw lastError;
}

export async function geocodeAddress(address: string, city: string, options?: { simulateFailRate?: number }) {
  const failRate = options?.simulateFailRate ?? env.mapsFailRate;
  return withRetries('maps.geocode', async () => {
    if (failRate > 0 && Math.random() < failRate) throw new Error('MAPS_PROVIDER_RATE_LIMITED (429)');
    const base = CITY_COORDS[city.trim().toLowerCase()] || { lat: 37.75, lng: -122.25 };
    const hash = crypto.createHash('sha256').update(address).digest();
    return {
      latitude: Number((base.lat + ((hash[0] / 255) - 0.5) * 0.04).toFixed(5)),
      longitude: Number((base.lng + ((hash[1] / 255) - 0.5) * 0.04).toFixed(5)),
      provider: 'routesphere-maps-sandbox',
      confidence: 0.94,
    };
  });
}

export async function generateShippingLabel(input: { trackingNumber: string; recipientName: string; destinationCity: string; weightKg: number }) {
  return withRetries('carrier.generateLabel', async () => {
    const barcode = `RS${input.trackingNumber.replace(/[^A-Z0-9]/g, '')}${Date.now().toString().slice(-4)}`;
    const labelCode = `LBL-${input.trackingNumber}`;
    const zplPreview = `^XA^FO40,40^A0N,36,36^FDROUTESPHERE ${input.trackingNumber}^FS^FO40,95^FDTO: ${input.recipientName} (${input.destinationCity})^FS^FO40,145^BY2^BCN,70,Y,N,N^FD${barcode}^FS^XZ`;
    return { labelCode, barcode, zplPreview, provider: 'routesphere-label-sandbox' };
  });
}

export async function sendEmailNotification(input: { to: string; subject: string; text: string; simulateFailRate?: number }) {
  const failRate = input.simulateFailRate ?? env.notificationFailRate;
  return withRetries('notifications.email', async () => {
    if (failRate > 0 && Math.random() < failRate) throw new Error('SMTP_PROVIDER_UNAVAILABLE (503)');
    const transporter = nodemailer.createTransport({ host: env.smtpHost, port: env.smtpPort, secure: false, connectionTimeout: 3000 });
    const info = await transporter.sendMail({ from: env.smtpFrom, to: input.to, subject: input.subject, text: input.text });
    return { delivered: true, messageId: info.messageId || `msg-${Date.now()}` };
  });
}
