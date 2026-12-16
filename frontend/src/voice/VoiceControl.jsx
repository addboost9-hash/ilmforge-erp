/**
 * Voice control for signed-in users, on every admin and portal page.
 *
 * Small on purpose (it is in the main bundle): the shortcut, the floating
 * mic where a page has no header, and the panel loaded when first needed.
 */
import React, { useEffect } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import useAuthStore from '../store/auth.store';
import VoiceMicButton from './VoiceMicButton';
import { useVoice, runtime, speechSupport, toggleVoice } from './store';

// A panel that failed to download shows nothing rather than reloading the page.
const VoiceHud = React.lazy(() => import('./VoiceHud').catch(() => ({ default: () => null })));

/* Sign-in, public and kiosk pages have no voice control. */
const OFF = /^\/(?:$|login|register|verify-phone|forgot-password|reset-password|apply-admission|fee-voucher|s\/|platform-control|suspended|kiosk|change-password-required)/;

const typable = (el) => !!el && (el.isContentEditable || el.tagName === 'TEXTAREA'
  || (el.tagName === 'INPUT' && /^(?:text|search|email|tel|url|number|)$/i.test(el.getAttribute('type') || '')));

export default function VoiceControl() {
  const signedIn = useAuthStore((s) => s.isAuthenticated);
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const anchors = useVoice((s) => s.anchors);
  const open = useVoice((s) => s.hud || !!s.panel);
  const enabled = signedIn && speechSupport().ok && !OFF.test(pathname);

  useEffect(() => {
    runtime.navigate = navigate;
    runtime.queryClient = queryClient;
  }, [navigate, queryClient]);

  useEffect(() => {
    if (!enabled) {
      runtime.engine?.stop({ quiet: true });
      useVoice.setState({ hud: false, panel: null });
      return undefined;
    }
    const onKey = (e) => {
      if (e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && e.code === 'KeyV') {
        e.preventDefault();
        toggleVoice();
      } else if (e.key === 'Escape' && useVoice.getState().status !== 'idle') {
        runtime.engine?.stop();
      }
    };
    // "type …" writes into the last box the user was in.
    const onFocus = (e) => { if (typable(e.target)) runtime.lastField = e.target; };
    window.addEventListener('keydown', onKey);
    document.addEventListener('focusin', onFocus);
    return () => {
      window.removeEventListener('keydown', onKey);
      document.removeEventListener('focusin', onFocus);
    };
  }, [enabled]);

  if (!enabled) return null;
  return (
    <>
      {anchors === 0 && <VoiceMicButton floating />}
      {open && (
        <React.Suspense fallback={null}>
          <VoiceHud />
        </React.Suspense>
      )}
    </>
  );
}
