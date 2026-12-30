import React, { useState } from 'react';
import { isSupabaseConfigured, supabase } from '../lib/supabase';

export const AuthGate: React.FC<{ onSignedIn: () => void }> = ({ onSignedIn }) => {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [mode, setMode] = useState<'password' | 'magic'>('password');
  const [loading, setLoading] = useState(false);
  const [msg, setMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  if (!isSupabaseConfigured || !supabase) {
    return (
      <div className="auth-screen">
        <div className="card auth-card card-cream">
          <div className="brand mb-12">
            <img src="/logo.jpg" alt="ตอบโจทย์ประกันภัย" className="brand-logo" />
            <div>
              <div className="brand-title">ตอบโจทย์ประกันภัย (INSURE-HUB)</div>
              <div className="brand-sub">ยังไม่ได้ตั้งค่าการเชื่อมต่อ Supabase</div>
            </div>
          </div>
          <div className="card-flat" style={{ background: '#fff', fontSize: 13.5, lineHeight: 1.65 }}>
            <strong>ขั้นตอนตั้งค่า 2 นาที:</strong>
            <ol style={{ margin: '8px 0 0', paddingLeft: 18 }}>
              <li>คัดลอกไฟล์ <code>.env.example</code> เป็น <code>.env.local</code></li>
              <li>ใส่ค่า <code>VITE_SUPABASE_URL</code> และ <code>VITE_SUPABASE_PUBLISHABLE_KEY</code></li>
              <li>รีสตาร์ทคำสั่ง <code>npm run dev</code> (หรือตั้งค่าใน Vercel Environment Variables)</li>
            </ol>
          </div>
        </div>
      </div>
    );
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!supabase) return;
    setLoading(true);
    setMsg(null);
    try {
      if (mode === 'password') {
        const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
        if (error) throw error;
        onSignedIn();
      } else {
        const { error } = await supabase.auth.signInWithOtp({
          email: email.trim(),
          options: { emailRedirectTo: window.location.origin }
        });
        if (error) throw error;
        setMsg({ type: 'ok', text: 'ส่งลิงก์เข้าสู่ระบบไปยังอีเมลของคุณแล้ว กรุณาเปิดอีเมลเพื่อยืนยัน' });
      }
    } catch (err) {
      setMsg({ type: 'err', text: err instanceof Error ? err.message : 'เข้าสู่ระบบไม่สำเร็จ' });
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="auth-screen">
      <div className="card auth-card" style={{ boxShadow: '8px 8px 0 #111' }}>
        <div className="auth-logo-wrap">
          <img src="/logo.jpg" alt="ตอบโจทย์ประกันภัย" className="auth-logo" />
        </div>
        <div className="brand mb-12" style={{ justifyContent: 'center', textAlign: 'center' }}>
          <div>
            <div className="brand-title">ตอบโจทย์ประกันภัย</div>
            <div className="brand-sub">ระบบส่วนตัว • ป้องกันด้วย Supabase Auth + RLS</div>
          </div>
        </div>

        <div className="chips mb-12">
          <button type="button" className={`chip-btn ${mode === 'password' ? 'active' : ''}`} onClick={() => setMode('password')}>
            อีเมล + รหัสผ่าน
          </button>
          <button type="button" className={`chip-btn ${mode === 'magic' ? 'active' : ''}`} onClick={() => setMode('magic')}>
            รับลิงก์ทางอีเมล (OTP)
          </button>
        </div>

        <form onSubmit={handleSubmit}>
          <div className="field mb-8">
            <label>อีเมลผู้ดูแลระบบ</label>
            <input
              className="input"
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
            />
          </div>

          {mode === 'password' && (
            <div className="field mb-12">
              <label>รหัสผ่าน</label>
              <input
                className="input"
                type="password"
                required
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
              />
            </div>
          )}

          {msg && (
            <div className={`alert-banner ${msg.type === 'ok' ? 'info' : 'danger'} mb-12`} style={{ fontSize: 13 }}>
              {msg.text}
            </div>
          )}

          <button className="btn btn-yellow btn-lg btn-block" type="submit" disabled={loading}>
            {loading ? 'กำลังตรวจสอบ...' : mode === 'password' ? '🔐 เข้าสู่ระบบ' : '📩 ส่งลิงก์เข้าสู่ระบบ'}
          </button>
        </form>

        <div className="text-muted mt-12" style={{ fontSize: 12 }}>
          🔒 ปิดการสมัครสมาชิกสาธารณะแล้ว บัญชีผู้ใช้ถูกสร้างและดูแลโดยเจ้าของระบบเท่านั้น
        </div>
      </div>
    </div>
  );
};
