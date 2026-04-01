/* ============================================================
   AUTH — Supabase Auth flow (magic link + Google OAuth)
   ============================================================ */

import { AppState } from './state.js';
import { SyncManager } from './sync.js';

export const AuthManager = {
  _supabase: null,

  init(supabaseClient) {
    this._supabase = supabaseClient;
    this._bindForm();
    this._listenAuthState();
  },

  _listenAuthState() {
    this._supabase.auth.onAuthStateChange((event, session) => {
      AppState.set('user', session?.user || null);
      AppState.emit('auth:change', { event, user: session?.user });
    });
  },

  async checkSession() {
    const { data: { session } } = await this._supabase.auth.getSession();
    if (session?.user) {
      AppState.set('user', session.user);
      return session.user;
    }
    return null;
  },

  _bindForm() {
    const emailInput = document.getElementById('auth-email');
    const magicBtn = document.getElementById('auth-magic-btn');
    const googleBtn = document.getElementById('auth-google-btn');
    const msgEl = document.getElementById('auth-message');

    magicBtn?.addEventListener('click', async () => {
      const email = emailInput?.value.trim();
      if (!email || !email.includes('@')) {
        this._showMsg('Please enter a valid email address.', 'error');
        return;
      }
      magicBtn.disabled = true;
      magicBtn.textContent = 'Sending…';
      const { error } = await this._supabase.auth.signInWithOtp({ email });
      if (error) {
        this._showMsg('Something went wrong. Please try again.', 'error');
        magicBtn.disabled = false;
        magicBtn.textContent = 'Send magic link';
      } else {
        this._showMsg(`Check ${email} for your sign-in link. No password needed.`);
        magicBtn.textContent = 'Link sent';
      }
    });

    emailInput?.addEventListener('keydown', e => {
      if (e.key === 'Enter') magicBtn?.click();
    });

    googleBtn?.addEventListener('click', async () => {
      const { error } = await this._supabase.auth.signInWithOAuth({
        provider: 'google',
        options: { redirectTo: window.location.origin + window.location.pathname },
      });
      if (error) this._showMsg('Google sign-in failed. Please try again.', 'error');
    });
  },

  _showMsg(text, type = '') {
    const el = document.getElementById('auth-message');
    if (!el) return;
    el.textContent = text;
    el.className = `auth-message${type ? ' ' + type : ''}`;
    el.style.display = 'block';
  },

  async signOut() {
    await this._supabase.auth.signOut();
    AppState.set('user', null);
    window.location.reload();
  },

  showScreen() {
    document.getElementById('auth-screen')?.style.setProperty('display', 'flex');
    document.getElementById('app')?.style.setProperty('display', 'none');
  },

  hideScreen() {
    document.getElementById('auth-screen')?.style.setProperty('display', 'none');
    document.getElementById('app')?.style.setProperty('display', 'flex');
  },
};
