import crypto from 'crypto';
import { describe, expect, it } from 'vitest';
import { canTransition } from '../src/domain/stateMachine';
import { hashPassword, sanitizeLocationForCustomer, verifyPassword, verifyWebhookSignature } from '../src/domain/security';
import { geocodeAddress, generateShippingLabel } from '../src/services/integrations';

describe('Assessment 04, 07 & 08: Domain Security, State Machine & Integrations', () => {
  it('enforces valid shipment transitions', () => {
    expect(canTransition('CREATED', 'ASSIGNED')).toBe(true);
    expect(canTransition('OUT_FOR_DELIVERY', 'DELIVERED')).toBe(true);
    expect(canTransition('CREATED', 'DELIVERED')).toBe(false);
    expect(canTransition('DELIVERED', 'IN_TRANSIT')).toBe(false);
  });
  it('verifies scrypt passwords', () => {
    const h = hashPassword('RouteSphere123!');
    expect(verifyPassword('RouteSphere123!', h)).toBe(true);
    expect(verifyPassword('WrongPass', h)).toBe(false);
  });
  it('sanitizes GPS precision for customers', () => {
    const out = sanitizeLocationForCustomer({ latitude: 37.786543, longitude: -122.388012, recorded_at: '2026-11-29T10:00:00Z' });
    expect(out.approximate_latitude).toBe(37.79);
    expect(out.approximate_longitude).toBe(-122.39);
  });
  it('verifies HMAC-SHA256 webhook signatures', () => {
    const body = JSON.stringify({ eventType: 'carrier.delay' });
    const sig = crypto.createHmac('sha256', 'dev-webhook-hmac-secret').update(body).digest('hex');
    expect(verifyWebhookSignature(body, `sha256=${sig}`)).toBe(true);
    expect(verifyWebhookSignature(body, 'sha256=bad')).toBe(false);
  });
  it('geocodes and generates ZPL labels', async () => {
    const geo = await geocodeAddress('525 Brannan St', 'San Francisco', { simulateFailRate: 0 });
    expect(geo.latitude).toBeGreaterThan(37.5);
    const lbl = await generateShippingLabel({ trackingNumber: 'RS-2026-9999', recipientName: 'Acme', destinationCity: 'San Francisco', weightKg: 100 });
    expect(lbl.labelCode).toBe('LBL-RS-2026-9999');
  });
});
