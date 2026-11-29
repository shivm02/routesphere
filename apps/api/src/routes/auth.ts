import { Router } from 'express';
import { z } from 'zod';
import { pool } from '../config/db';
import { sha256, signAccessToken, signRefreshToken, verifyPassword, verifyRefreshToken } from '../domain/security';
import { requireAuth } from '../middleware/auth';

export const authRouter = Router();
const loginSchema = z.object({ email: z.string().email(), password: z.string().min(6) });

authRouter.post('/login', async (req, res, next) => {
  try {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: { code: 'VALIDATION_ERROR', details: parsed.error.flatten() } });
    const result = await pool.query(
      'SELECT u.id, u.email, u.password_hash, u.full_name, u.role, u.is_active, d.id AS driver_id FROM users u LEFT JOIN drivers d ON d.user_id = u.id WHERE LOWER(u.email) = LOWER($1)',
      [parsed.data.email]
    );
    const user = result.rows[0];
    if (!user || !user.is_active || !verifyPassword(parsed.data.password, user.password_hash)) {
      return res.status(401).json({ error: { code: 'INVALID_CREDENTIALS', message: 'Invalid email or password' } });
    }
    const accessToken = signAccessToken({ sub: user.id, email: user.email, fullName: user.full_name, role: user.role, driverId: user.driver_id || null });
    const refreshToken = signRefreshToken(user.id);
    await pool.query("INSERT INTO refresh_tokens (user_id, token_hash, expires_at) VALUES ($1,$2,NOW()+INTERVAL '7 days')", [user.id, sha256(refreshToken)]);
    return res.json({ accessToken, refreshToken, user: { id: user.id, email: user.email, fullName: user.full_name, role: user.role, driverId: user.driver_id } });
  } catch (err) { return next(err); }
});

authRouter.post('/refresh', async (req, res) => {
  try {
    const refreshToken = String(req.body?.refreshToken || '');
    const decoded = verifyRefreshToken(refreshToken);
    const existing = await pool.query('SELECT id FROM refresh_tokens WHERE token_hash = $1 AND revoked_at IS NULL AND expires_at > NOW()', [sha256(refreshToken)]);
    if (existing.rows.length === 0) return res.status(401).json({ error: { code: 'REFRESH_REVOKED', message: 'Revoked token' } });
    await pool.query('UPDATE refresh_tokens SET revoked_at = NOW() WHERE id = $1', [existing.rows[0].id]);
    const u = (await pool.query('SELECT u.id, u.email, u.full_name, u.role, d.id AS driver_id FROM users u LEFT JOIN drivers d ON d.user_id = u.id WHERE u.id = $1', [decoded.sub])).rows[0];
    const newAccess = signAccessToken({ sub: u.id, email: u.email, fullName: u.full_name, role: u.role, driverId: u.driver_id || null });
    const newRefresh = signRefreshToken(u.id);
    await pool.query("INSERT INTO refresh_tokens (user_id, token_hash, expires_at) VALUES ($1,$2,NOW()+INTERVAL '7 days')", [u.id, sha256(newRefresh)]);
    return res.json({ accessToken: newAccess, refreshToken: newRefresh });
  } catch { return res.status(401).json({ error: { code: 'REFRESH_INVALID', message: 'Invalid refresh token' } }); }
});

authRouter.post('/logout', async (req, res, next) => {
  try {
    if (req.body?.refreshToken) await pool.query('UPDATE refresh_tokens SET revoked_at = NOW() WHERE token_hash = $1', [sha256(String(req.body.refreshToken))]);
    return res.json({ status: 'logged_out' });
  } catch (err) { return next(err); }
});

authRouter.get('/me', requireAuth, (req, res) => res.json({ user: req.user }));
