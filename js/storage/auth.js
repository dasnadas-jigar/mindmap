// Google sign-in (Identity Services token flow). The access token lives only in memory.
import { GOOGLE_CLIENT_ID } from '../config.js';

const SCRIPT = 'https://accounts.google.com/gsi/client', SCOPE = 'https://www.googleapis.com/auth/drive.file';

export class Auth {
  token = null;
  expires = 0;
  get configured() { return /\.apps\.googleusercontent\.com$/.test(GOOGLE_CLIENT_ID); }
  /** Valid token, or null when it has expired (with a minute to spare). */
  current() { return this.token && Date.now() < this.expires - 60_000 ? this.token : null; }
  invalidate(token) { if (token === this.token) this.token = null; }

  load() {
    this.ready ||= new Promise((ok, fail) => {
      if (globalThis.google?.accounts?.oauth2) return ok();
      const s = Object.assign(document.createElement('script'), { src: SCRIPT, async: true });
      s.onload = () => ok();
      s.onerror = () => { this.ready = null; s.remove(); fail(new Error('Google sign-in could not be loaded. Check your connection or ad blocker.')); };
      document.head.append(s);
    });
    return this.ready;
  }
  /** Must run from a click, because Google opens a popup. */
  async signIn(email) {
    await this.load();
    const r = await new Promise((ok, fail) => {
      const client = google.accounts.oauth2.initTokenClient({
        client_id: GOOGLE_CLIENT_ID, scope: SCOPE, login_hint: email || undefined, prompt: email ? '' : 'select_account',
        callback: ok,
        error_callback: (e) => fail(Object.assign(new Error(e.type === 'popup_failed_to_open' ? 'Your browser blocked the Google window. Allow pop-ups for this site and try again.' : 'Sign-in was cancelled.'), { cancelled: e.type === 'popup_closed' })),
      });
      client.requestAccessToken();
    });
    if (r.error) throw new Error(r.error === 'access_denied' ? 'Google Drive access was not granted.' : `Google sign-in failed (${r.error}).`);
    if (!google.accounts.oauth2.hasGrantedAllScopes(r, SCOPE)) throw new Error('Please tick the Google Drive box when signing in, so maps can be saved.');
    this.token = r.access_token;
    this.expires = Date.now() + Number(r.expires_in) * 1000;
  }
  /** Forget the token and withdraw the app's access to Drive. */
  signOut() {
    if (this.token) globalThis.google?.accounts.oauth2.revoke(this.token, () => {});
    this.token = null;
  }
}
